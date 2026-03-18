import * as vscode from 'vscode';
import { NuGetService } from '../services/NuGetService';
import { ALProjectService } from '../services/ALProjectService';
import { PackageInstallService } from '../services/PackageInstallService';
import { BCArtifactsService } from '../services/BCArtifactsService';
import { WebviewMessage, PackageSummary, PackageDetail, UpdateInfo, NuGetSearchResponse } from '../models/types';
import { log } from '../extension';

export class PackageBrowserPanel {
  public static readonly viewType = 'alPackagist.browser';
  private static instance: PackageBrowserPanel | undefined;

  private panel: vscode.WebviewPanel;
  private currentFeedId = 'ms-symbols';
  private searchGeneration = 0;
  private disposables: vscode.Disposable[] = [];

  public static createOrShow(
    context: vscode.ExtensionContext,
    nugetService: NuGetService,
    alProjectService: ALProjectService,
    installService: PackageInstallService,
    artifactsService: BCArtifactsService,
  ): void {
    if (PackageBrowserPanel.instance) {
      PackageBrowserPanel.instance.panel.reveal(vscode.ViewColumn.One);
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      PackageBrowserPanel.viewType,
      'AL Packagist',
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(context.extensionUri, 'dist'),
          vscode.Uri.joinPath(context.extensionUri, 'resources'),
        ],
      },
    );
    PackageBrowserPanel.instance = new PackageBrowserPanel(
      panel, context, nugetService, alProjectService, installService, artifactsService,
    );
  }

  private constructor(
    panel: vscode.WebviewPanel,
    private context: vscode.ExtensionContext,
    private nugetService: NuGetService,
    private alProjectService: ALProjectService,
    private installService: PackageInstallService,
    private artifactsService: BCArtifactsService,
  ) {
    this.panel = panel;

    this.panel.webview.html = this.getHtml(this.panel.webview);

    this.panel.webview.onDidReceiveMessage(
      (message: WebviewMessage) => this.handleMessage(message),
      null,
      this.disposables,
    );

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

    this.sendThemeInfo();
    const themeDisposable = vscode.window.onDidChangeActiveColorTheme(() => {
      this.sendThemeInfo();
    });
    this.disposables.push(themeDisposable);

    const projectDisposable = this.alProjectService.onDidChangeProject(() => {
      this.sendAlProjectInfo();
    });
    this.disposables.push(projectDisposable);
  }

  // ─── Message Router ───

  private async handleMessage(message: WebviewMessage): Promise<void> {
    switch (message.type) {
      case 'ready':
        this.sendAlProjectInfo();
        this.sendCatalogData();
        break;

      case 'search':
        await this.handleSearch(message.payload);
        break;

      case 'getPackageDetail':
        await this.handleGetPackageDetail(message.payload);
        break;

      case 'install':
        await this.handleInstall(message.payload.packageId, message.payload.version);
        break;

      case 'installAllCore':
        await this.handleInstallAllCore(
          message.payload.bcVersion,
          message.payload.country,
        );
        break;

      case 'openExternal':
        vscode.env.openExternal(vscode.Uri.parse(message.payload.url));
        break;

      case 'versionChanged':
        await this.handleVersionChanged(message.payload.bcVersion);
        break;

      case 'feedChanged': {
        this.currentFeedId = message.payload.feedId;
        if (message.payload.feedUrl) {
          this.nugetService.setFeedUrl(message.payload.feedUrl);
        } else {
          this.nugetService.setActiveFeed(this.currentFeedId);
        }
        log(`[feedChanged] Switched to feed: ${this.currentFeedId}`);
        break;
      }

      case 'setupProject':
        await this.handleSetupProject(
          message.payload?.bcVersion,
          message.payload?.country,
        );
        break;

      case 'checkUpdates':
        await this.handleCheckUpdates();
        break;

      case 'updatePackage':
        await this.handleUpdatePackage(message.payload.packageId, message.payload.version);
        break;

      case 'updateAll':
        await this.handleUpdateAll();
        break;

      case 'refresh':
        this.nugetService.clearCache();
        this.artifactsService.clearCache();
        this.sendCatalogData();
        this.panel.webview.postMessage({ type: 'loading', payload: { isLoading: false } });
        break;
    }
  }

  // ─── Catalog Data ───

  private async sendCatalogData(): Promise<void> {
    const fallbackVersions = [
      { value: 'latest', label: 'Latest' },
      { value: '27', label: 'BC 27 (2025 W2)' },
      { value: '26', label: 'BC 26 (2025 W1)' },
      { value: '25', label: 'BC 25 (2024 W2)' },
      { value: '24', label: 'BC 24 (2024 W1)' },
      { value: '23', label: 'BC 23 (2023 W2)' },
      { value: '22', label: 'BC 22 (2023 W1)' },
      { value: '21', label: 'BC 21 (2022 W2)' },
      { value: '20', label: 'BC 20 (2022 W1)' },
      { value: '19', label: 'BC 19 (2021 W2)' },
      { value: '18', label: 'BC 18 (2021 W1)' },
    ];
    const fallbackCountries = [
      { value: 'all', label: 'All countries' },
      { value: 'w1', label: 'W1 (World)' },
      { value: 'us', label: 'US — United States' },
      { value: 'gb', label: 'GB — United Kingdom' },
      { value: 'au', label: 'AU — Australia' },
      { value: 'ca', label: 'CA — Canada' },
      { value: 'de', label: 'DE — Germany' },
      { value: 'fr', label: 'FR — France' },
      { value: 'nl', label: 'NL — Netherlands' },
      { value: 'dk', label: 'DK — Denmark' },
      { value: 'it', label: 'IT — Italy' },
      { value: 'es', label: 'ES — Spain' },
      { value: 'at', label: 'AT — Austria' },
      { value: 'be', label: 'BE — Belgium' },
      { value: 'ch', label: 'CH — Switzerland' },
      { value: 'nz', label: 'NZ — New Zealand' },
      { value: 'se', label: 'SE — Sweden' },
      { value: 'no', label: 'NO — Norway' },
      { value: 'fi', label: 'FI — Finland' },
    ];

    this.panel.webview.postMessage({
      type: 'catalogReady',
      payload: { versions: fallbackVersions, countries: fallbackCountries },
    });
    this.panel.webview.postMessage({ type: 'feedReady' });

    try {
      const [versions, countries] = await Promise.all([
        this.artifactsService.getVersionOptions(),
        this.artifactsService.getCountryOptions(),
      ]);
      this.panel.webview.postMessage({
        type: 'catalogReady',
        payload: { versions, countries },
      });
    } catch (err) {
      log(`[sendCatalogData] Background catalog fetch failed (fallback still active): ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // ─── Version Changed ───

  private async handleVersionChanged(bcVersion: string): Promise<void> {
    try {
      const major = bcVersion === 'latest' ? undefined : parseInt(bcVersion, 10);
      const countries = await this.artifactsService.getCountryOptions(major);
      this.panel.webview.postMessage({
        type: 'countriesUpdated',
        payload: { countries },
      });
    } catch (err) {
      log(`[handleVersionChanged] Failed to update countries: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // ─── Search (SWR + progressive rendering) ───

  private async handleSearch(payload: {
    query: string;
    skip: number;
    take: number;
    country?: string;
    bcVersion?: string;
  }): Promise<void> {
    const t0 = Date.now();
    const gen = ++this.searchGeneration;
    log(`[handleSearch] START gen=${gen} query="${payload.query}" country=${payload.country ?? 'all'} bcVersion=${payload.bcVersion ?? 'latest'} skip=${payload.skip} feed=${this.currentFeedId}`);

    const config = vscode.workspace.getConfiguration('alPackagist');
    const prerelease = config.get<boolean>('includePrerelease', false);

    const mapResponse = (response: { data: any[]; totalHits: number }, reqCountry?: string): PackageSummary[] => {
      const installedDeps = this.alProjectService.getDependencyIds();
      const appJsonDeps = this.alProjectService.getCurrentDependencies();
      const depGuids = appJsonDeps.map(d => d.id);
      const hasPlatform = !!this.alProjectService.getPlatformVersion();
      const hasApplication = !!this.alProjectService.getApplicationVersion();

      let packages: PackageSummary[] = response.data.map(r => {
        const summary = this.nugetService.mapSearchResultToSummary(
          r, installedDeps, depGuids, hasPlatform, hasApplication,
        );
        if (!summary.isInstalled) {
          summary.isInstalled = this.installService.isPackageDownloaded(summary.id, summary.version);
        }
        return summary;
      });

      if (reqCountry && reqCountry !== 'all') {
        const isW1 = reqCountry === 'w1';
        const countryUpper = reqCountry.toUpperCase();
        const before = packages.length;
        packages = packages.filter(p => {
          const pkgCountry = p.countryCode?.toUpperCase();
          if (isW1) { return !pkgCountry; }
          return pkgCountry === countryUpper;
        });
        if (packages.length !== before) {
          log(`[handleSearch] Country safety filter removed ${before - packages.length} mismatched packages (wanted=${reqCountry})`);
        }
      }
      return packages;
    };

    let swr: { cached: NuGetSearchResponse | null; fresh: Promise<NuGetSearchResponse> };
    if (this.currentFeedId === 'all') {
      swr = this.nugetService.searchAllFeedsSWR(
        payload.query, payload.skip, payload.take, prerelease,
        payload.country, payload.bcVersion,
      );
    } else {
      this.nugetService.setActiveFeed(this.currentFeedId);
      swr = this.nugetService.searchFeedSWR(
        payload.query, payload.skip, payload.take, prerelease,
        payload.country, payload.bcVersion,
      );
    }
    const { cached, fresh } = swr;

    if (cached) {
      if (gen !== this.searchGeneration) { log(`[handleSearch] gen=${gen} stale, skipping`); return; }
      const packages = mapResponse(cached, payload.country);
      this.panel.webview.postMessage({
        type: 'searchResults',
        payload: { packages, totalHits: packages.length, query: payload.query },
      });
      log(`[handleSearch] gen=${gen} served ${packages.length} from CACHE in ${Date.now() - t0}ms`);
    } else {
      log(`[handleSearch] gen=${gen} NO cache hit, showing spinner at +${Date.now() - t0}ms`);
      this.panel.webview.postMessage({ type: 'loading', payload: { isLoading: true } });

      if (!payload.query && payload.country && payload.country !== 'all') {
        this.nugetService.setActiveFeed(this.currentFeedId);
        this.nugetService.searchCoreOnly(payload.country, payload.bcVersion, prerelease).then(quickResult => {
          if (gen !== this.searchGeneration || quickResult.data.length === 0) { return; }
          const packages = mapResponse(quickResult, payload.country);
          this.panel.webview.postMessage({
            type: 'searchResults',
            payload: { packages, totalHits: packages.length, query: payload.query, partial: true },
          });
          log(`[handleSearch] gen=${gen} QUICK core results in ${Date.now() - t0}ms: ${packages.length} packages`);
        }).catch(() => {});
      }
    }

    try {
      const t1 = Date.now();
      const freshResponse = await fresh;
      if (gen !== this.searchGeneration) { log(`[handleSearch] gen=${gen} stale after fetch, skipping`); return; }
      log(`[handleSearch] gen=${gen} FRESH in ${Date.now() - t1}ms (total ${Date.now() - t0}ms), ${freshResponse.data.length} results`);
      const dataChanged = !cached
        || freshResponse.totalHits !== cached.totalHits
        || freshResponse.data.length !== cached.data.length
        || freshResponse.data[0]?.id !== cached.data[0]?.id
        || freshResponse.data[freshResponse.data.length - 1]?.id !== cached.data[cached.data.length - 1]?.id;
      if (dataChanged) {
        const packages = mapResponse(freshResponse, payload.country);
        this.panel.webview.postMessage({
          type: 'searchResults',
          payload: { packages, totalHits: packages.length, query: payload.query },
        });
        if (cached) {
          log(`[handleSearch] gen=${gen} background refresh updated ${packages.length} results`);
        }
      } else {
        log(`[handleSearch] gen=${gen} background refresh — data unchanged`);
      }
    } catch (error) {
      if (gen !== this.searchGeneration) { return; }
      if (!cached) {
        const errMsg = error instanceof Error ? error.message : String(error);
        this.panel.webview.postMessage({
          type: 'error',
          payload: { message: `Failed to load packages: ${errMsg}` },
        });
      } else {
        log(`[handleSearch] gen=${gen} background refresh failed, stale cache shown: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    this.panel.webview.postMessage({ type: 'loading', payload: { isLoading: false } });
  }

  // ─── Package Detail (sends to SAME panel) ───

  private async handleGetPackageDetail(payload: {
    packageId: string; title?: string; version?: string; description?: string; authors?: string[];
  }): Promise<void> {
    const { packageId, title, version, description, authors } = payload;

    const stub: PackageDetail = {
      id: packageId,
      title: title || packageId,
      version: version || '',
      description: description || '',
      authors: authors || [],
      tags: [],
      totalDownloads: 0,
      verified: false,
      published: '',
      versions: [],
      dependencies: [],
      countryCode: undefined,
      isInstalled: false,
    };
    this.panel.webview.postMessage({ type: 'packageDetail', payload: stub });

    try {
      const installedDeps = this.alProjectService.getDependencyIds();
      const detail = await this.nugetService.getPackageDetail(packageId, installedDeps);
      if (detail) {
        if (version && detail.versions.some(v => v.version === version)) {
          detail.version = version;
        }
        this.panel.webview.postMessage({ type: 'packageDetail', payload: detail });
      }
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      vscode.window.showErrorMessage(`AL Packagist: Failed to load package details — ${errMsg}`);
    }
  }

  // ─── Install ───

  private async handleInstall(packageId: string, version: string): Promise<void> {
    const result = await this.installService.installPackage(packageId, version);
    if (result.success) {
      vscode.window.showInformationMessage(result.message);
      this.panel.webview.postMessage({
        type: 'installed',
        payload: { packageId, version },
      });
    } else {
      vscode.window.showErrorMessage(result.message);
    }
  }

  // ─── Install All Core ───

  private async handleInstallAllCore(bcVersion?: string, country?: string): Promise<void> {
    const prerelease = vscode.workspace.getConfiguration('alPackagist')
      .get<boolean>('includePrerelease', false);

    if (!bcVersion) {
      try {
        const catalog = await this.artifactsService.getCatalog();
        if (catalog.majorVersions.length > 0) {
          bcVersion = String(catalog.majorVersions[0]);
          log(`Install All Core — "Latest" resolved to BC ${bcVersion} via CDN catalog`);
        }
      } catch (err) {
        log(`Install All Core — CDN catalog lookup failed, proceeding without version filter: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    log(`Install All Core — version=${bcVersion ?? 'latest'}, country=${country}, prerelease=${prerelease}`);

    this.panel.webview.postMessage({
      type: 'installAllCoreProgress',
      payload: { status: 'resolving' },
    });

    try {
      const appJsonDeps = this.alProjectService.getCurrentDependencies();
      const platformVersion = this.alProjectService.getPlatformVersion();
      const applicationVersion = this.alProjectService.getApplicationVersion();

      const corePackages = await this.nugetService.resolveCorePackages(
        country, bcVersion, prerelease,
        appJsonDeps.length > 0 ? appJsonDeps : undefined,
        platformVersion,
        applicationVersion,
      );

      log(`Resolved ${corePackages.length} core packages:`);
      for (const pkg of corePackages) {
        log(`  ${pkg.id} @ ${pkg.version}`);
      }

      if (corePackages.length === 0) {
        vscode.window.showWarningMessage('No core symbol packages found for this version/country.');
        this.panel.webview.postMessage({
          type: 'installAllCoreProgress',
          payload: { status: 'done', installed: 0, total: 0 },
        });
        return;
      }

      let installed = 0;
      const total = corePackages.length;

      for (const pkg of corePackages) {
        log(`Installing ${pkg.id} @ ${pkg.version}...`);
        this.panel.webview.postMessage({
          type: 'installAllCoreProgress',
          payload: { status: 'installing', current: pkg.id, installed, total },
        });

        const result = await this.installService.installPackage(pkg.id, pkg.version);
        if (result.success) {
          installed++;
          log(`  ✓ ${pkg.id} installed`);
          this.panel.webview.postMessage({
            type: 'installed',
            payload: { packageId: pkg.id, version: pkg.version },
          });
        } else {
          log(`  ✗ ${pkg.id} FAILED: ${result.message}`);
          vscode.window.showWarningMessage(`Failed: ${pkg.id} — ${result.message}`);
        }
      }

      log(`Install All Core complete: ${installed}/${total}`);
      vscode.window.showInformationMessage(
        `Installed ${installed}/${total} core symbol packages to .alpackages/`,
      );
      this.panel.webview.postMessage({
        type: 'installAllCoreProgress',
        payload: { status: 'done', installed, total },
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      log(`Install All Core ERROR: ${msg}`);
      vscode.window.showErrorMessage(`Install All Core failed: ${msg}`);
      this.panel.webview.postMessage({
        type: 'installAllCoreProgress',
        payload: { status: 'done', installed: 0, total: 0 },
      });
    }
  }

  // ─── One-Click Project Setup ───

  private async handleSetupProject(sidebarBcVersion?: string, sidebarCountry?: string): Promise<void> {
    const appJson = this.alProjectService.getAppJson();
    if (!appJson) {
      vscode.window.showWarningMessage('No app.json found in workspace.');
      return;
    }

    let country: string;
    if (sidebarCountry) {
      country = sidebarCountry;
    } else {
      const countries = await this.artifactsService.getCountryOptions();
      const countryPick = await vscode.window.showQuickPick(
        countries.map(c => ({ label: c.label, value: c.value })),
        {
          placeHolder: 'Select target country/localization for this project',
          title: 'AL Packagist — Setup Project',
        },
      );
      if (!countryPick) { return; }
      country = countryPick.value === 'all' ? 'w1' : countryPick.value;
    }

    const platformVer = appJson.platform;
    let bcVersion: string | undefined = sidebarBcVersion;
    if (!bcVersion && platformVer) {
      const major = parseInt(platformVer.split('.')[0], 10);
      if (!isNaN(major) && major >= 17) {
        bcVersion = String(major);
      }
    }

    log(`Setup Project: country=${country}, bcVersion=${bcVersion ?? 'latest'}, platform=${platformVer}, application=${appJson.application}`);

    this.panel.webview.postMessage({
      type: 'setupProjectProgress',
      payload: { status: 'resolving' },
    });

    try {
      const prerelease = vscode.workspace.getConfiguration('alPackagist')
        .get<boolean>('includePrerelease', false);
      const appJsonDeps = this.alProjectService.getCurrentDependencies();

      const corePackages = await this.nugetService.resolveCorePackages(
        country, bcVersion, prerelease,
        appJsonDeps.length > 0 ? appJsonDeps : undefined,
        platformVer,
        appJson.application,
      );

      log(`Setup Project resolved ${corePackages.length} packages`);

      if (corePackages.length === 0) {
        vscode.window.showWarningMessage('No packages found for this project configuration.');
        this.panel.webview.postMessage({
          type: 'setupProjectProgress',
          payload: { status: 'done', installed: 0, total: 0, skipped: 0 },
        });
        return;
      }

      let installed = 0;
      let skipped = 0;
      const total = corePackages.length;

      for (const pkg of corePackages) {
        if (this.installService.isPackageDownloaded(pkg.id, pkg.version)) {
          skipped++;
          log(`  ⊘ ${pkg.id} already installed, skipping`);
          this.panel.webview.postMessage({
            type: 'setupProjectProgress',
            payload: { status: 'installing', current: `${pkg.id} (skipped)`, installed, total, skipped },
          });
          continue;
        }

        this.panel.webview.postMessage({
          type: 'setupProjectProgress',
          payload: { status: 'installing', current: pkg.id, installed, total, skipped },
        });

        const result = await this.installService.installPackage(pkg.id, pkg.version);
        if (result.success) {
          installed++;
          log(`  ✓ ${pkg.id} installed`);
        } else {
          log(`  ✗ ${pkg.id} FAILED: ${result.message}`);
          vscode.window.showWarningMessage(`Failed: ${pkg.id} — ${result.message}`);
        }
      }

      log(`Setup Project complete: ${installed} installed, ${skipped} skipped, ${total} total`);
      vscode.window.showInformationMessage(
        `Project setup complete! ${installed} installed, ${skipped} skipped.`,
      );
      this.panel.webview.postMessage({
        type: 'setupProjectProgress',
        payload: { status: 'done', installed, total, skipped },
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      log(`Setup Project ERROR: ${msg}`);
      vscode.window.showErrorMessage(`Setup Project failed: ${msg}`);
      this.panel.webview.postMessage({
        type: 'setupProjectProgress',
        payload: { status: 'done', installed: 0, total: 0, skipped: 0 },
      });
    }
  }

  // ─── Auto-Update Detection ───

  private async handleCheckUpdates(): Promise<void> {
    const manifest = this.installService.getInstalledManifest();
    if (manifest.length === 0) {
      vscode.window.showInformationMessage('No installed packages found. Install some packages first.');
      this.panel.webview.postMessage({
        type: 'updatesAvailable', payload: { updates: [] },
      });
      return;
    }

    log(`Checking updates for ${manifest.length} installed packages...`);
    this.panel.webview.postMessage({
      type: 'updateCheckProgress',
      payload: { status: 'checking', checked: 0, total: manifest.length },
    });

    const updates: UpdateInfo[] = [];
    let checked = 0;

    for (const pkg of manifest) {
      try {
        const latest = await this.nugetService.getLatestVersionForPackage(pkg.packageId);
        if (latest && latest !== pkg.version && this.isNewerVersion(latest, pkg.version)) {
          updates.push({
            packageId: pkg.packageId,
            installedVersion: pkg.version,
            latestVersion: latest,
            fileName: pkg.fileName,
          });
        }
      } catch (err) {
        log(`  Update check failed for ${pkg.packageId}: ${err instanceof Error ? err.message : String(err)}`);
      }

      checked++;
      this.panel.webview.postMessage({
        type: 'updateCheckProgress',
        payload: { status: 'checking', checked, total: manifest.length },
      });
    }

    log(`Update check complete: ${updates.length} updates available`);
    this.panel.webview.postMessage({
      type: 'updatesAvailable', payload: { updates },
    });
  }

  private isNewerVersion(latest: string, installed: string): boolean {
    const l = latest.split('.').map(Number);
    const i = installed.split('.').map(Number);
    for (let idx = 0; idx < Math.max(l.length, i.length); idx++) {
      const lv = l[idx] || 0;
      const iv = i[idx] || 0;
      if (lv > iv) { return true; }
      if (lv < iv) { return false; }
    }
    return false;
  }

  private async handleUpdatePackage(packageId: string, version: string): Promise<void> {
    log(`Updating ${packageId} to v${version}`);
    const result = await this.installService.installPackage(packageId, version);
    if (result.success) {
      vscode.window.showInformationMessage(`Updated ${packageId} to v${version}`);
      await this.handleCheckUpdates();
    } else {
      vscode.window.showErrorMessage(`Update failed: ${result.message}`);
    }
  }

  private async handleUpdateAll(): Promise<void> {
    const manifest = this.installService.getInstalledManifest();
    const updates: { packageId: string; version: string }[] = [];

    for (const pkg of manifest) {
      try {
        const latest = await this.nugetService.getLatestVersionForPackage(pkg.packageId);
        if (latest && latest !== pkg.version && this.isNewerVersion(latest, pkg.version)) {
          updates.push({ packageId: pkg.packageId, version: latest });
        }
      } catch { /* skip */ }
    }

    if (updates.length === 0) {
      vscode.window.showInformationMessage('All packages are up to date!');
      return;
    }

    log(`Updating all: ${updates.length} packages`);
    let success = 0;
    for (const upd of updates) {
      const result = await this.installService.installPackage(upd.packageId, upd.version);
      if (result.success) { success++; }
    }
    vscode.window.showInformationMessage(`Updated ${success}/${updates.length} packages.`);
    await this.handleCheckUpdates();
  }

  // ─── Info Helpers ───

  private sendAlProjectInfo(): void {
    const isAL = this.alProjectService.isALWorkspace();
    const deps = this.alProjectService.getCurrentDependencies();
    this.panel.webview.postMessage({
      type: 'alProjectInfo',
      payload: {
        isALProject: isAL,
        appName: this.alProjectService.getAppName(),
        appVersion: this.alProjectService.getAppVersion(),
        platform: this.alProjectService.getPlatformVersion(),
        application: this.alProjectService.getApplicationVersion(),
        depCount: deps.length,
      },
    });
  }

  private sendThemeInfo(): void {
    const theme = vscode.window.activeColorTheme;
    let kind: 'light' | 'dark' | 'highContrast' = 'dark';
    if (theme.kind === vscode.ColorThemeKind.Light) {
      kind = 'light';
    } else if (theme.kind === vscode.ColorThemeKind.HighContrast || theme.kind === vscode.ColorThemeKind.HighContrastLight) {
      kind = 'highContrast';
    }
    this.panel.webview.postMessage({ type: 'themeChanged', payload: { kind } });
  }

  refresh(): void {
    this.nugetService.clearCache();
    this.panel.webview.postMessage({ type: 'loading', payload: { isLoading: false } });
  }

  public static refresh(): void {
    PackageBrowserPanel.instance?.refresh();
  }

  // ─── Feed Tabs ───

  private getCustomFeedTabs(): string {
    const config = vscode.workspace.getConfiguration('alPackagist');
    const customFeeds = config.get<Array<{ name: string; url: string }>>('customFeeds', []);
    return customFeeds.map((f, i) =>
      `<button class="feed-tab" data-feed="custom-${i}" data-url="${this.escapeHtml(f.url)}">${this.escapeHtml(f.name)}</button>`
    ).join('\n    ');
  }

  private escapeHtml(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ─── Dispose ───

  private dispose(): void {
    PackageBrowserPanel.instance = undefined;
    this.panel.dispose();
    this.disposables.forEach(d => d.dispose());
    this.disposables = [];
  }

  // ─── HTML Template ───

  private getHtml(webview: vscode.Webview): string {
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview', 'browser.js'),
    );

    const nonce = getNonce();

    return /*html*/ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src ${webview.cspSource} https:; font-src ${webview.cspSource};">
  <title>AL Packagist</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      font-family: 'Segoe UI Variable', 'Segoe UI', system-ui, -apple-system, sans-serif;
      font-size: 13px;
      color: var(--vscode-foreground);
      background: var(--vscode-editor-background);
      overflow: hidden;
      line-height: 1.4;
      margin: 0;
      padding: 0;
    }

    /* ─── Full-Width Layout ─── */
    .app-layout {
      display: flex;
      flex-direction: column;
      height: 100vh;
      overflow: hidden;
    }
    .browser-scroll {
      flex: 1;
      overflow-y: auto;
    }

    /* ─── Browser Column: Header / Filters ─── */
    .toolbar {
      padding: 12px 14px 10px;
      border-bottom: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.15));
    }

    .search-row {
      display: flex;
      gap: 4px;
      margin-bottom: 6px;
    }

    .search-wrap {
      flex: 1;
      position: relative;
      min-width: 0;
    }

    .search-input {
      width: 100%;
      padding: 5px 28px 5px 8px;
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      border: 1px solid var(--vscode-input-border, transparent);
      font: inherit;
      font-size: 12px;
      outline: none;
      transition: border-color 0.15s;
    }
    .search-input:focus { border-color: var(--vscode-focusBorder, #002050); }
    .search-input::placeholder { color: var(--vscode-input-placeholderForeground); }
    .search-input.searching { border-color: var(--vscode-progressBar-background, #0078D4); }

    .search-spinner {
      position: absolute;
      right: 7px;
      top: 50%;
      transform: translateY(-50%);
      width: 12px; height: 12px;
      border: 1.5px solid transparent;
      border-top-color: var(--vscode-progressBar-background, #0078D4);
      border-radius: 50%;
      animation: spin 0.6s linear infinite;
      display: none;
    }
    .search-wrap.busy .search-spinner { display: block; }

    .filter-toggle {
      padding: 4px 7px;
      background: transparent;
      color: var(--vscode-descriptionForeground);
      border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.3));
      cursor: pointer;
      font-size: 13px;
      line-height: 1;
      flex-shrink: 0;
      transition: background 0.1s, color 0.1s;
    }
    .filter-toggle:hover { background: var(--vscode-list-hoverBackground); }
    .filter-toggle.active {
      background: var(--vscode-button-background, #002050);
      color: var(--vscode-button-foreground, #fff);
      border-color: transparent;
    }

    .filter-panel {
      display: none;
      flex-direction: column;
      gap: 4px;
    }
    .filter-panel.open { display: flex; }

    .filter-row {
      display: flex;
      gap: 4px;
    }

    .toolbar select {
      flex: 1;
      min-width: 0;
      padding: 4px 6px;
      background: var(--vscode-dropdown-background, var(--vscode-input-background));
      color: var(--vscode-dropdown-foreground, var(--vscode-input-foreground));
      border: 1px solid var(--vscode-dropdown-border, var(--vscode-input-border, transparent));
      font: inherit;
      font-size: 11px;
      outline: none;
      cursor: pointer;
    }
    .toolbar select:focus { border-color: var(--vscode-focusBorder, #002050); }

    .filter-label {
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      color: var(--vscode-descriptionForeground);
      opacity: 0.7;
      padding: 2px 0 1px;
    }

    /* ─── Browser Column: Welcome State ─── */
    .welcome {
      padding: 28px 18px;
      text-align: center;
      color: var(--vscode-descriptionForeground);
    }
    .welcome-icon {
      width: 48px; height: 48px;
      margin: 0 auto 12px;
      background: var(--vscode-button-background, #002050);
      display: flex; align-items: center; justify-content: center;
    }
    .welcome-icon svg { width: 28px; height: 28px; }
    .welcome h2 {
      font-size: 14px;
      font-weight: 600;
      color: var(--vscode-foreground);
      margin-bottom: 6px;
    }
    .welcome p { font-size: 11.5px; line-height: 1.5; margin-bottom: 10px; }
    .welcome-tips {
      text-align: left;
      font-size: 11px;
      line-height: 1.7;
      padding: 10px 12px;
      background: var(--vscode-textBlockQuote-background, rgba(128,128,128,0.08));
      border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.12));
    }
    .welcome-tips strong { color: var(--vscode-foreground); }
    .welcome-kbd {
      display: inline-block;
      padding: 0 4px;
      font-size: 10px;
      font-family: 'Cascadia Code', 'Fira Code', Consolas, monospace;
      background: var(--vscode-keybindingLabel-background, rgba(128,128,128,0.15));
      border: 1px solid var(--vscode-keybindingLabel-border, rgba(128,128,128,0.2));
      color: var(--vscode-keybindingLabel-foreground, var(--vscode-foreground));
    }

    /* ─── Browser Column: Install All Core ─── */
    .install-all-bar {
      padding: 8px 12px;
      border-bottom: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.15));
    }
    .install-all-btn {
      width: 100%;
      padding: 6px 0;
      font: inherit;
      font-size: 11.5px;
      font-weight: 600;
      background: var(--vscode-button-background, #002050);
      color: var(--vscode-button-foreground, #fff);
      border: none;
      cursor: pointer;
      transition: opacity 0.15s;
    }
    .install-all-btn:hover { opacity: 0.85; }
    .install-all-btn:disabled { opacity: 0.5; cursor: wait; }

    .install-progress {
      margin-top: 6px;
      display: none;
    }
    .install-progress.active { display: block; }
    .progress-track {
      width: 100%;
      height: 3px;
      background: var(--vscode-widget-border, rgba(128,128,128,0.2));
      overflow: hidden;
    }
    .progress-fill {
      height: 100%;
      background: var(--vscode-progressBar-background, #0078D4);
      transition: width 0.3s ease;
      width: 0%;
    }
    .progress-label {
      font-size: 10px;
      color: var(--vscode-descriptionForeground);
      margin-top: 3px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* ─── Browser Column: Package Cards ─── */
    .count-bar {
      font-size: 10px;
      color: var(--vscode-descriptionForeground);
      padding: 5px 12px 3px;
      opacity: 0.7;
    }

    .pkg-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
      gap: 1px;
      padding: 0;
      outline: none;
    }

    .pkg-card {
      padding: 12px 16px;
      border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.12));
      cursor: pointer;
      transition: background 0.1s;
      outline: none;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .pkg-card:hover,
    .pkg-card.focused { background: var(--vscode-list-hoverBackground); }
    .pkg-card.focused { outline: 1px solid var(--vscode-focusBorder, #002050); outline-offset: -1px; }

    .pkg-row {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .pkg-name {
      font-size: 12.5px;
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
      min-width: 0;
    }

    .pkg-meta {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }

    .pkg-version {
      font-size: 10px;
      color: var(--vscode-descriptionForeground);
      white-space: nowrap;
    }

    .pkg-country {
      font-size: 9px;
      padding: 0 4px;
      background: var(--vscode-badge-background, rgba(128,128,128,0.2));
      color: var(--vscode-badge-foreground, var(--vscode-descriptionForeground));
      white-space: nowrap;
      line-height: 1.6;
    }

    .pkg-badge {
      font-size: 9px;
      padding: 0 5px;
      white-space: nowrap;
      line-height: 1.6;
    }
    .pkg-badge.recommended {
      background: var(--vscode-button-background, #002050);
      color: var(--vscode-button-foreground, #fff);
    }

    .pkg-sub {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-top: 2px;
    }

    .pkg-id {
      font-size: 10px;
      color: var(--vscode-descriptionForeground);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      opacity: 0.55;
      flex: 1;
      min-width: 0;
    }

    .install-btn {
      padding: 2px 10px;
      font-size: 10.5px;
      font-weight: 500;
      border: none;
      cursor: pointer;
      background: var(--vscode-button-background, #002050);
      color: var(--vscode-button-foreground, #fff);
      transition: opacity 0.15s;
      white-space: nowrap;
      flex-shrink: 0;
      margin-left: 8px;
    }
    .install-btn:hover { opacity: 0.85; }
    .install-btn:disabled { opacity: 0.5; cursor: default; }
    .install-btn.installed {
      background: #107c10;
      cursor: default;
    }
    .install-btn.installing {
      background: var(--vscode-button-secondaryBackground, #3a3d41);
      color: var(--vscode-button-secondaryForeground, #ccc);
      cursor: wait;
    }

    /* ─── Browser Column: Skeleton Loading ─── */
    .skeleton-list { padding: 0; }
    .skeleton-card {
      padding: 7px 12px;
      border-bottom: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.07));
    }
    .skel-row { display: flex; align-items: center; gap: 6px; }
    .skel-block {
      background: var(--vscode-widget-border, rgba(128,128,128,0.15));
      animation: shimmer 1.5s infinite;
    }
    .skel-name { width: 55%; height: 14px; }
    .skel-ver { width: 40px; height: 12px; margin-left: auto; }
    .skel-sub { display: flex; align-items: center; margin-top: 4px; gap: 6px; }
    .skel-id { width: 70%; height: 10px; }
    .skel-btn { width: 52px; height: 18px; margin-left: auto; }
    @keyframes shimmer {
      0%, 100% { opacity: 0.3; }
      50% { opacity: 0.6; }
    }

    /* ─── Browser Column: States ─── */
    .state {
      display: flex; flex-direction: column; align-items: center;
      padding: 32px 16px; text-align: center;
      color: var(--vscode-descriptionForeground); font-size: 12px; gap: 8px;
    }
    .state .spinner {
      width: 18px; height: 18px;
      border: 2px solid var(--vscode-widget-border, rgba(128,128,128,0.3));
      border-top-color: var(--vscode-progressBar-background, #0078D4);
      border-radius: 50%;
      animation: spin 0.7s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }

    .more-area { padding: 6px 12px 12px; }
    .more-btn {
      width: 100%; padding: 4px 0;
      background: transparent;
      color: var(--vscode-textLink-foreground, #0078D4);
      border: 1px solid var(--vscode-textLink-foreground, #0078D4);
      font: inherit; font-size: 11px; cursor: pointer;
    }
    .more-btn:hover { background: var(--vscode-textLink-foreground, #0078D4); color: #fff; }

    .error-box {
      padding: 14px 16px;
      text-align: center;
      color: var(--vscode-errorForeground, #A4262C);
      font-size: 12px;
    }
    .error-box p { margin-bottom: 8px; }
    .retry-btn {
      padding: 4px 16px;
      font: inherit; font-size: 11px; font-weight: 500;
      background: var(--vscode-button-background, #002050);
      color: var(--vscode-button-foreground, #fff);
      border: none; cursor: pointer;
    }
    .retry-btn:hover { opacity: 0.85; }

    .hidden { display: none !important; }

    /* ─── Browser Column: Setup Project ─── */
    .setup-bar {
      padding: 8px 12px;
      border-bottom: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.15));
    }
    .setup-info {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 4px;
      font-size: 11px;
    }
    .setup-project-name {
      font-weight: 600;
      color: var(--vscode-foreground);
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .setup-dep-count {
      color: var(--vscode-descriptionForeground);
      font-size: 10px;
      flex-shrink: 0;
    }
    .setup-btn {
      width: 100%;
      padding: 6px 0;
      font: inherit; font-size: 11.5px; font-weight: 600;
      background: #107c10;
      color: #fff;
      border: none;
      cursor: pointer; transition: opacity 0.15s;
    }
    .setup-btn:hover { opacity: 0.85; }
    .setup-btn:disabled { opacity: 0.5; cursor: wait; }

    /* ─── Browser Column: Updates Section ─── */
    .updates-bar {
      padding: 8px 12px;
      border-bottom: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.15));
    }
    .updates-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 4px;
      font-size: 11px;
      font-weight: 600;
    }
    .check-updates-btn {
      width: 100%;
      padding: 4px 0;
      font: inherit; font-size: 10.5px; font-weight: 500;
      background: transparent;
      color: var(--vscode-textLink-foreground, #0078D4);
      border: 1px solid var(--vscode-textLink-foreground, #0078D4);
      cursor: pointer;
    }
    .check-updates-btn:hover {
      background: var(--vscode-textLink-foreground, #0078D4);
      color: #fff;
    }
    .check-updates-btn:disabled { opacity: 0.5; cursor: wait; }
    .update-all-btn {
      padding: 2px 8px;
      font: inherit; font-size: 10px; font-weight: 500;
      background: var(--vscode-button-background, #002050);
      color: var(--vscode-button-foreground, #fff);
      border: none; cursor: pointer;
    }
    .update-all-btn:hover { opacity: 0.85; }
    .update-card {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 3px 0;
      font-size: 10.5px;
      border-bottom: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.06));
    }
    .update-card:last-child { border-bottom: none; }
    .update-name {
      flex: 1; min-width: 0;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      font-weight: 500;
    }
    .update-versions {
      font-size: 9.5px;
      color: var(--vscode-descriptionForeground);
      margin: 0 6px;
      white-space: nowrap;
    }
    .update-btn {
      padding: 1px 6px;
      font: inherit; font-size: 9.5px;
      background: var(--vscode-button-background, #002050);
      color: var(--vscode-button-foreground, #fff);
      border: none; cursor: pointer; flex-shrink: 0;
    }
    .update-btn:hover { opacity: 0.85; }

    /* ─── Browser Column: Feed Tabs ─── */
    .feed-tabs {
      display: flex;
      border-bottom: 1px solid var(--vscode-widget-border, #e0e0e0);
      margin: 0;
      padding: 0;
    }
    .feed-tab {
      flex: 1;
      padding: 7px 0;
      font: inherit;
      font-size: 11px;
      font-weight: 400;
      text-align: center;
      background: none;
      border: none;
      border-bottom: 2px solid transparent;
      color: var(--vscode-descriptionForeground, #666);
      cursor: pointer;
      transition: color 0.15s, border-color 0.15s;
      letter-spacing: 0.01em;
    }
    .feed-tab:hover {
      color: var(--vscode-foreground, #1a1a1a);
    }
    .feed-tab.active {
      color: var(--vscode-foreground, #1a1a1a);
      font-weight: 600;
      border-bottom-color: var(--vscode-button-background, #002050);
    }

    /* ═══════════════════════════════════════════
       Modal Overlay
       ═══════════════════════════════════════════ */

    .modal-backdrop {
      position: fixed;
      top: 0; left: 0; right: 0; bottom: 0;
      background: rgba(0, 0, 0, 0.5);
      z-index: 100;
      animation: fadeIn 0.15s ease;
    }

    .modal-panel {
      position: fixed;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: 90vw;
      max-width: 720px;
      max-height: 85vh;
      background: var(--vscode-editor-background);
      border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.3));
      box-shadow: 0 8px 32px rgba(0,0,0,0.3);
      z-index: 101;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      animation: slideUp 0.2s ease;
    }

    .modal-close {
      position: absolute;
      top: 12px;
      right: 16px;
      background: none;
      border: none;
      color: var(--vscode-foreground);
      font-size: 20px;
      cursor: pointer;
      z-index: 102;
      padding: 4px 8px;
      opacity: 0.7;
      transition: opacity 0.1s;
    }
    .modal-close:hover { opacity: 1; }

    @keyframes fadeIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }

    @keyframes slideUp {
      from { opacity: 0; transform: translate(-50%, -48%); }
      to { opacity: 1; transform: translate(-50%, -50%); }
    }

    /* ═══════════════════════════════════════════
       Detail (inside Modal) CSS
       ═══════════════════════════════════════════ */

    .modal-panel .detail-header {
      padding: 20px 24px;
      border-bottom: 1px solid var(--vscode-widget-border, #30363d);
      background: var(--vscode-sideBar-background, #1e1e1e);
      flex-shrink: 0;
    }

    .modal-panel .detail-header-top {
      display: flex;
      align-items: flex-start;
      gap: 16px;
      margin-bottom: 16px;
    }

    .modal-panel .package-icon {
      width: 64px;
      height: 64px;
      background: var(--vscode-editor-background, #1e1e1e);
      border: 1px solid var(--vscode-panel-border, #333);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 32px;
      flex-shrink: 0;
    }

    .modal-panel .package-icon img,
    .modal-panel .package-icon svg {
      width: 48px;
      height: 48px;
    }

    .modal-panel .header-info { flex: 1; }

    .modal-panel .header-info h1 {
      font-size: 22px;
      font-weight: 600;
      margin-bottom: 4px;
    }

    .modal-panel .header-info .authors {
      font-size: 13px;
      color: var(--vscode-descriptionForeground);
      margin-bottom: 6px;
    }

    .modal-panel .header-badges {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 12px;
    }

    .modal-panel .badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      font-size: 11px;
      font-weight: 500;
      background: var(--vscode-badge-background);
      color: var(--vscode-badge-foreground);
    }

    .modal-panel .badge-green {
      background: #107C10;
      color: #fff;
    }

    .modal-panel .btn-outline {
      background: transparent;
      color: var(--vscode-button-background, #002050);
      border: 1px solid var(--vscode-button-background, #002050);
      cursor: pointer;
      font-size: 12px;
      padding: 4px 12px;
    }

    .modal-panel .btn-outline:hover {
      background: var(--vscode-button-background, #002050);
      color: var(--vscode-button-foreground, #ffffff);
    }

    .modal-panel .btn-sm { font-size: 12px; padding: 3px 10px; }

    .modal-panel .btn-success {
      background: #107C10 !important;
      border-color: #107C10 !important;
      color: #fff !important;
    }

    .modal-panel .muted { color: var(--vscode-descriptionForeground); }

    /* ─── Detail: Install Row ─── */
    .modal-panel .install-row {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .modal-panel .detail-install-btn {
      padding: 7px 20px;
      background: var(--vscode-button-background, #002050);
      color: var(--vscode-button-foreground, #ffffff);
      border: none;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.15s;
    }

    .modal-panel .detail-install-btn:hover {
      background: var(--vscode-button-hoverBackground, #001a40);
    }

    .modal-panel .detail-install-btn:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }

    .modal-panel .version-select {
      padding: 5px 10px;
      border: 1px solid var(--vscode-input-border);
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      font-size: 13px;
    }

    /* ─── Detail: Tabs ─── */
    .modal-panel .tab-bar {
      display: flex;
      border-bottom: 1px solid var(--vscode-widget-border, #30363d);
      padding: 0 24px;
      flex-shrink: 0;
    }

    .modal-panel .tab-btn {
      padding: 10px 16px;
      font-size: 13px;
      font-weight: 500;
      color: var(--vscode-descriptionForeground);
      cursor: pointer;
      border-bottom: 2px solid transparent;
      transition: all 0.15s;
      background: none;
      border-top: none;
      border-left: none;
      border-right: none;
    }

    .modal-panel .tab-btn:hover {
      color: var(--vscode-foreground);
    }

    .modal-panel .tab-btn.active {
      color: var(--vscode-button-background, #002050);
      border-bottom-color: var(--vscode-button-background, #002050);
    }

    /* ─── Detail: Tab Content ─── */
    .modal-panel .tab-content {
      padding: 16px 24px;
      overflow-y: auto;
      flex: 1;
    }

    .modal-panel .tab-pane { display: none; }
    .modal-panel .tab-pane.active { display: block; }

    .modal-panel .description {
      line-height: 1.6;
      margin-bottom: 16px;
    }

    .modal-panel .meta-grid {
      display: grid;
      grid-template-columns: 140px 1fr;
      gap: 8px 16px;
      font-size: 13px;
    }

    .modal-panel .meta-grid dt {
      color: var(--vscode-descriptionForeground);
      font-weight: 500;
    }

    .modal-panel .meta-grid dd {
      margin: 0;
    }

    .modal-panel .meta-grid a {
      color: var(--vscode-button-background, #002050);
      text-decoration: none;
    }

    .modal-panel .meta-grid a:hover {
      text-decoration: underline;
    }

    .modal-panel .tags {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 12px;
    }

    .modal-panel .tag {
      padding: 2px 8px;
      background: var(--vscode-badge-background);
      color: var(--vscode-badge-foreground);
      font-size: 11px;
    }

    /* ─── Detail: Version Table ─── */
    .modal-panel .version-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }

    .modal-panel .version-table th {
      text-align: left;
      padding: 8px 12px;
      border-bottom: 2px solid var(--vscode-widget-border, #30363d);
      color: var(--vscode-descriptionForeground);
      font-weight: 600;
    }

    .modal-panel .version-table td {
      padding: 6px 12px;
      border-bottom: 1px solid var(--vscode-widget-border, #30363d);
    }

    .modal-panel .version-table tr:hover td {
      background: var(--vscode-list-hoverBackground);
    }

    /* ─── Detail: Dependencies ─── */
    .modal-panel .dep-group {
      margin-bottom: 16px;
    }

    .modal-panel .dep-group h4 {
      font-size: 13px;
      font-weight: 600;
      margin-bottom: 8px;
      color: var(--vscode-descriptionForeground);
    }

    .modal-panel .dep-group ul {
      list-style: none;
      padding-left: 16px;
    }

    .modal-panel .dep-group li {
      padding: 4px 0;
      font-size: 13px;
    }

    /* ─── Detail: Loading ─── */
    .modal-panel .loading-container {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 64px;
      flex: 1;
    }

    .modal-panel .spinner {
      width: 32px;
      height: 32px;
      border: 3px solid var(--vscode-widget-border, #30363d);
      border-top-color: var(--vscode-button-background, #002050);
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }
  </style>
</head>
<body>
  <div class="app-layout">
    <div class="feed-tabs" id="feedTabs">
      <button class="feed-tab active" data-feed="ms-symbols">Microsoft</button>
      <button class="feed-tab" data-feed="appsource-symbols">AppSource</button>
      ${this.getCustomFeedTabs()}
    </div>
    <div class="toolbar">
      <div class="search-row">
        <div class="search-wrap" id="searchWrap">
          <input type="text" class="search-input" id="searchInput" placeholder="Search symbols..." />
          <div class="search-spinner"></div>
        </div>
        <button class="filter-toggle" id="filterToggle" title="Show filters">&#x2699;</button>
      </div>
      <div class="filter-panel open" id="filterPanel">
        <div class="filter-label">Version &amp; Region</div>
        <div class="filter-row">
          <select id="bcVersionSelect">
            <option value="latest">Loading versions...</option>
          </select>
          <select id="countrySelect">
            <option value="w1">Loading...</option>
          </select>
        </div>
      </div>
    </div>

    <!-- Setup Project (shown when AL project detected) -->
    <div id="setupBar" class="setup-bar hidden">
      <div class="setup-info">
        <span class="setup-project-name" id="setupProjectName"></span>
        <span class="setup-dep-count" id="setupDepCount"></span>
      </div>
      <button class="setup-btn" id="setupBtn">Setup Project</button>
      <div class="install-progress" id="setupProgress">
        <div class="progress-track"><div class="progress-fill" id="setupProgressFill"></div></div>
        <div class="progress-label" id="setupProgressLabel"></div>
      </div>
    </div>

    <!-- Auto-Update Detection -->
    <div id="updatesBar" class="updates-bar hidden">
      <div class="updates-header" id="updatesHeader">
        <span>Updates Available (<span id="updateCount">0</span>)</span>
        <button class="update-all-btn" id="updateAllBtn">Update All</button>
      </div>
      <div id="updatesList" class="updates-list"></div>
    </div>

    <div id="checkUpdatesBar" class="updates-bar">
      <button class="check-updates-btn" id="checkUpdatesBtn">Check for Updates</button>
    </div>

    <div class="browser-scroll">
      <!-- Welcome state (first load) -->
      <div id="welcome" class="welcome">
        <div class="welcome-icon">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">
            <path d="M6 8h12v2H6zm0 3h12v2H6zm0 3h8v2H6z" fill="#ffffff" opacity="0.9"/>
            <path d="M17 14l2 2-2 2" stroke="#ffffff" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
        <h2>AL Packagist</h2>
        <p>Browse and install Business Central symbol packages directly in VS Code.</p>
      </div>

      <!-- Skeleton loading -->
      <div id="skeleton" class="skeleton-list hidden"></div>

      <!-- Error with retry -->
      <div id="error" class="error-box hidden">
        <p id="errorMsg"></p>
        <button class="retry-btn" id="retryBtn">Retry</button>
      </div>

      <div id="empty" class="state hidden">No packages found.</div>

      <div id="installAllBar" class="install-all-bar hidden">
        <button class="install-all-btn" id="installAllBtn">Install All Core Symbols</button>
        <div class="install-progress" id="installProgress">
          <div class="progress-track"><div class="progress-fill" id="progressFill"></div></div>
          <div class="progress-label" id="progressLabel"></div>
        </div>
      </div>

      <div id="count" class="count-bar hidden"></div>
      <div id="packageList" class="pkg-grid" tabindex="0"></div>
      <div id="more" class="more-area hidden"><button class="more-btn" id="moreBtn">Load more</button></div>
    </div>
  </div>

  <!-- Detail Modal -->
  <div class="modal-backdrop hidden" id="modalBackdrop"></div>
  <div class="modal-panel hidden" id="modalPanel">
    <button class="modal-close" id="modalClose" title="Close">&times;</button>
    <div id="detailLoading" class="loading-container hidden">
      <div class="spinner"></div>
    </div>
    <div id="detailContent" class="hidden">
      <div class="detail-header">
        <div class="detail-header-top">
          <div class="package-icon" id="pkgIcon">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="48" height="48">
              <rect width="24" height="24" rx="4" fill="#0078D4"/>
              <path d="M6 8h12v2H6zm0 3h12v2H6zm0 3h8v2H6z" fill="#ffffff" opacity="0.9"/>
              <path d="M17 14l2 2-2 2" stroke="#ffffff" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </div>
          <div class="header-info">
            <h1 id="pkgTitle"></h1>
            <div class="authors" id="pkgAuthors"></div>
            <div class="header-badges" id="pkgBadges"></div>
          </div>
        </div>
        <div class="install-row">
          <button class="detail-install-btn" id="detailInstallBtn">Install</button>
          <select class="version-select" id="detailVersionSel"></select>
        </div>
      </div>

      <!-- Tabs -->
      <div class="tab-bar">
        <button class="tab-btn active" data-tab="overview">Overview</button>
        <button class="tab-btn" data-tab="versions">Versions</button>
        <button class="tab-btn" data-tab="deps">Dependencies</button>
      </div>

      <!-- Tab Content -->
      <div class="tab-content">
        <div class="tab-pane active" id="pane-overview">
          <div class="description" id="descText"></div>
          <dl class="meta-grid" id="metaGrid"></dl>
          <div class="tags" id="tagsArea"></div>
        </div>

        <div class="tab-pane" id="pane-versions">
          <table class="version-table">
            <thead>
              <tr>
                <th>Version</th>
                <th>Published</th>
                <th></th>
              </tr>
            </thead>
            <tbody id="versionsBody"></tbody>
          </table>
        </div>

        <div class="tab-pane" id="pane-deps">
          <div id="depsContent"></div>
        </div>
      </div>
    </div>
  </div>

  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}

function getNonce(): string {
  let text = '';
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 32; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}
