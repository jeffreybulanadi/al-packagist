import * as vscode from 'vscode';
import { INuGetService, IALProjectService, IPackageInstallService, IBCArtifactsService, IUpdateService } from '../services/interfaces';
import { WebviewMessage, PackageSummary, PackageDetail, NuGetSearchResponse, UpdateInfo } from '../models/types';
import { PackageDetailPanel } from './PackageDetailPanel';
import { log } from '../extension';
import { getNonce } from '../utils/nonce';
import { FALLBACK_VERSIONS, FALLBACK_COUNTRIES, LAST_UPDATE_CHECK_KEY } from '../utils/constants';
import { validateWebviewMessage } from '../utils/validation';

export class SidebarProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  public static readonly viewType = 'alPackagist.sidebar';

  private view?: vscode.WebviewView;
  private extensionUri: vscode.Uri;
  private currentFeedId = 'ms-symbols';
  private searchGeneration = 0;
  private disposables: vscode.Disposable[] = [];

  constructor(
    private context: vscode.ExtensionContext,
    private nugetService: INuGetService,
    private alProjectService: IALProjectService,
    private installService: IPackageInstallService,
    private artifactsService: IBCArtifactsService,
    private readonly updateService: IUpdateService,
  ) {
    this.extensionUri = context.extensionUri;

    this.disposables.push(
      this.alProjectService.onDidChangeProject(() => {
        this.sendAlProjectInfo();
      }),
    );
  }

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ): void {
    this.view = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extensionUri, 'dist'),
        vscode.Uri.joinPath(this.extensionUri, 'resources'),
      ],
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (webviewView as any).options = { retainContextWhenHidden: true };

    webviewView.webview.html = this.getHtml(webviewView.webview);

    webviewView.webview.onDidReceiveMessage(
      (message: unknown) => this.handleMessage(message),
      undefined,
      this.context.subscriptions
    );

    this.sendThemeInfo();
    this.disposables.push(
      vscode.window.onDidChangeActiveColorTheme(() => this.sendThemeInfo())
    );
  }

  private async handleMessage(rawMessage: unknown): Promise<void> {
    const validationResult = validateWebviewMessage(rawMessage);
    if (!validationResult.valid) {
      log(`[handleMessage] WARNING: Rejected invalid webview message: ${validationResult.reason}`);
      return;
    }

    const message = validationResult.message;
    switch (message.type) {
      case 'ready':
        this.sendAlProjectInfo();
        this.sendCatalogData();
        // Auto-check for updates once per day
        this.autoCheckUpdates().catch(err => log(`[autoCheckUpdates] Failed: ${err instanceof Error ? err.message : String(err)}`));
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
        // Custom feeds pass their URL; set it on the NuGet service
        if (message.payload.feedUrl) {
          this.nugetService.setFeedUrl(message.payload.feedUrl);
        } else {
          this.nugetService.setActiveFeed(this.currentFeedId);
        }
        log(`[feedChanged] Switched to feed: ${this.currentFeedId}`);
        break;
      }

      case 'setupProject':
        await this.handleSetupProject();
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
        this.view?.webview.postMessage({ type: 'loading', payload: { isLoading: false } });
        break;
    }
  }

  /**
   * Fetch version + country catalog from BC Artifacts CDN and send to webview.
   * This populates the dropdowns with real data instead of hardcoded values.
   */
  private async sendCatalogData(): Promise<void> {
    // Send hardcoded fallback IMMEDIATELY so the UI is usable within milliseconds
    this.view?.webview.postMessage({
      type: 'catalogReady',
      payload: { versions: FALLBACK_VERSIONS, countries: FALLBACK_COUNTRIES },
    });
    this.view?.webview.postMessage({ type: 'feedReady' });

    // Fetch real catalog in background and silently update dropdowns
    try {
      const [versions, countries] = await Promise.all([
        this.artifactsService.getVersionOptions(),
        this.artifactsService.getCountryOptions(),
      ]);
      this.view?.webview.postMessage({
        type: 'catalogReady',
        payload: { versions, countries },
      });
    } catch (err) {
      log(`[sendCatalogData] Background catalog fetch failed (fallback still active): ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * When user changes the BC version dropdown, update the country dropdown
   * with countries available for that specific version.
   */
  private async handleVersionChanged(bcVersion: string): Promise<void> {
    try {
      const major = bcVersion === 'latest' ? undefined : parseInt(bcVersion, 10);
      const countries = await this.artifactsService.getCountryOptions(major);
      this.view?.webview.postMessage({
        type: 'countriesUpdated',
        payload: { countries },
      });
    } catch (err) {
      log(`[handleVersionChanged] Failed to update countries: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async handleSearch(payload: {
    query: string;
    publisher?: string;
    extensionName?: string;
    skip: number;
    take: number;
    country?: string;
    bcVersion?: string;
  }): Promise<void> {
    const t0 = Date.now();
    const gen = ++this.searchGeneration;

    // BC NuGet package IDs are camelCase without spaces (e.g. "ProfessionalAdvantage.Name.symbols").
    // Stripping spaces from AppSource search fields makes "Professional Advantage" match the same
    // token as "ProfessionalAdvantage", aligning with how the NuGet search index tokenizes IDs.
    const publisherClean = payload.publisher?.trim().replace(/\s+/g, '') ?? '';
    const extensionNameClean = payload.extensionName?.trim().replace(/\s+/g, '') ?? '';
    const effectiveQuery = (publisherClean || extensionNameClean)
      ? [extensionNameClean, publisherClean].filter(Boolean).join(' ').trim()
      : payload.query;

    log(`[handleSearch] START gen=${gen} query="${effectiveQuery}" country=${payload.country ?? 'all'} bcVersion=${payload.bcVersion ?? 'latest'} skip=${payload.skip} feed=${this.currentFeedId}`);

    const config = vscode.workspace.getConfiguration('alPackagist');
    const prerelease = config.get<boolean>('includePrerelease', false);

    // Publisher filter applied client-side after API results arrive
    const publisherFilter = payload.publisher?.toLowerCase().trim() || '';

    const mapResponse = (response: NuGetSearchResponse, reqCountry?: string): PackageSummary[] => {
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

      // Defense-in-depth: ensure version matches what was requested
      const reqVersion = payload.bcVersion;
      if (reqVersion && reqVersion !== 'latest') {
        const prefix = `${reqVersion}.`;
        const before = packages.length;
        packages = packages.filter(p => p.version.startsWith(prefix));
        if (packages.length !== before) {
          log(`[handleSearch] Version safety filter removed ${before - packages.length} mismatched packages (wanted v${reqVersion})`);
        }
      }

      // Defense-in-depth: ensure country filter matches what was requested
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

    const applyPublisherFilter = (pkgs: PackageSummary[]): PackageSummary[] => {
      if (!publisherFilter) { return pkgs; }
      return pkgs.filter(p =>
        p.authors.some(a => a.toLowerCase().includes(publisherFilter)) ||
        p.id.toLowerCase().replace(/\./g, '').includes(publisherFilter.replace(/\s+/g, ''))
      );
    };

    // Use stale-while-revalidate: show cached data instantly, refresh silently
    let swr: { cached: NuGetSearchResponse | null; fresh: Promise<NuGetSearchResponse> };
    if (this.currentFeedId === 'all') {
      swr = this.nugetService.searchAllFeedsSWR(
        effectiveQuery, payload.skip, payload.take, prerelease,
        payload.country, payload.bcVersion,
      );
    } else {
      // Set the active feed before searching
      this.nugetService.setActiveFeed(this.currentFeedId);
      swr = this.nugetService.searchFeedSWR(
        effectiveQuery, payload.skip, payload.take, prerelease,
        payload.country, payload.bcVersion,
      );
    }
    const { cached, fresh } = swr;

    // Declared here (outer scope) so the searchCoreOnly .then() closure and the
    // await-fresh block below can both read/write it without a ReferenceError.
    let fullResultsPosted = false;

    if (cached) {
      if (gen !== this.searchGeneration) { log(`[handleSearch] gen=${gen} stale, skipping`); return; }
      const packages = applyPublisherFilter(mapResponse(cached, payload.country));
      this.view?.webview.postMessage({
        type: 'searchResults',
        payload: { packages, totalHits: cached.totalHits, query: effectiveQuery },
      });
      log(`[handleSearch] gen=${gen} served ${packages.length} from CACHE in ${Date.now() - t0}ms`);
    } else {
      log(`[handleSearch] gen=${gen} NO cache hit, showing spinner at +${Date.now() - t0}ms`);
      this.view?.webview.postMessage({ type: 'loading', payload: { isLoading: true } });

      // Progressive rendering: show core packages quickly (~1.5s) while full list loads.
      // Guard: if the full results arrive faster (e.g. from disk cache) we must NOT let
      // the slower searchCoreOnly callback overwrite the already-complete list.
      if (!effectiveQuery && payload.country && payload.country !== 'all') {
        this.nugetService.setActiveFeed(this.currentFeedId);
        this.nugetService.searchCoreOnly(payload.country, payload.bcVersion, prerelease).then(quickResult => {
          if (gen !== this.searchGeneration || quickResult.data.length === 0 || fullResultsPosted) { return; }
          const packages = applyPublisherFilter(mapResponse(quickResult, payload.country));
          this.view?.webview.postMessage({
            type: 'searchResults',
            payload: { packages, totalHits: quickResult.totalHits, query: effectiveQuery, partial: true },
          });
          log(`[handleSearch] gen=${gen} QUICK core results in ${Date.now() - t0}ms: ${packages.length} packages`);
        }).catch(() => {});
      }
    }

    // Wait for fresh data in background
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
        const packages = applyPublisherFilter(mapResponse(freshResponse, payload.country));
        // Mark full results as posted BEFORE sending — the searchCoreOnly .then() may still
        // be running and must not overwrite with its shorter partial list.
        fullResultsPosted = true;
        this.view?.webview.postMessage({
          type: 'searchResults',
          payload: { packages, totalHits: freshResponse.totalHits, query: effectiveQuery },
        });
        if (cached) {
          log(`[handleSearch] gen=${gen} background refresh updated ${packages.length} results`);
        }
      } else {
        log(`[handleSearch] gen=${gen} background refresh - data unchanged`);
      }
    } catch (error) {
      if (gen !== this.searchGeneration) { return; }
      if (!cached) {
        const errMsg = error instanceof Error ? error.message : String(error);
        this.view?.webview.postMessage({
          type: 'error',
          payload: { message: `Failed to load packages: ${errMsg}` },
        });
      } else {
        log(`[handleSearch] gen=${gen} background refresh failed, stale cache shown: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    this.view?.webview.postMessage({ type: 'loading', payload: { isLoading: false } });
  }

  private async handleGetPackageDetail(payload: {
    packageId: string; title?: string; version?: string; description?: string; authors?: string[];
  }): Promise<void> {
    const { packageId, title, version, description, authors } = payload;

    // Open the panel immediately with a lightweight stub so the user sees it instantly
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
      versions: [],           // filled after fetch
      dependencies: [],       // filled after fetch
      countryCode: undefined,
      isInstalled: false,
    };

    PackageDetailPanel.createOrShow(
      this.context, this.nugetService, this.alProjectService, this.installService, stub,
    );

    // Fetch full detail in the background and update the already-visible panel
    try {
      const installedDeps = this.alProjectService.getDependencyIds();
      const detail = await this.nugetService.getPackageDetail(packageId, installedDeps);
      if (detail) {
        // Preserve the version the user was browsing (from sidebar filter),
        // so the detail panel pre-selects it instead of jumping to absolute latest
        if (version && detail.versions.some(v => v.version === version)) {
          detail.version = version;
        }
        PackageDetailPanel.createOrShow(
          this.context, this.nugetService, this.alProjectService, this.installService, detail,
        );
      }
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      vscode.window.showErrorMessage(`AL Packagist: Failed to load package details - ${errMsg}`);
    }
  }

  private async handleInstall(packageId: string, version: string): Promise<void> {
    const result = await this.installService.installPackage(packageId, version);
    if (result.success) {
      vscode.window.showInformationMessage(result.message);
      this.view?.webview.postMessage({
        type: 'installed',
        payload: { packageId, version },
      });
    } else {
      vscode.window.showErrorMessage(result.message);
    }
  }

  private async handleInstallAllCore(bcVersion?: string, country?: string): Promise<void> {
    const prerelease = vscode.workspace.getConfiguration('alPackagist')
      .get<boolean>('includePrerelease', false);

    // Resolve "Latest" to actual latest major version from CDN catalog
    if (!bcVersion) {
      try {
        const catalog = await this.artifactsService.getCatalog();
        if (catalog.majorVersions.length > 0) {
          bcVersion = String(catalog.majorVersions[0]);
          log(`Install All Core - "Latest" resolved to BC ${bcVersion} via CDN catalog`);
        }
      } catch (err) {
        log(`Install All Core - CDN catalog lookup failed, proceeding without version filter: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    log(`Install All Core - version=${bcVersion ?? 'latest'}, country=${country}, prerelease=${prerelease}`);

    this.view?.webview.postMessage({
      type: 'installAllCoreProgress',
      payload: { status: 'resolving' },
    });

    try {
      // Use app.json dependencies if available for smart detection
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
        this.view?.webview.postMessage({
          type: 'installAllCoreProgress',
          payload: { status: 'done', installed: 0, total: 0 },
        });
        return;
      }

      const total = corePackages.length;
      this.view?.webview.postMessage({
        type: 'installAllCoreProgress',
        payload: { status: 'installing', current: `Installing ${total} packages...`, installed: 0, total },
      });

      const installResults = await Promise.allSettled(
        corePackages.map(async pkg => {
          log(`Installing ${pkg.id} @ ${pkg.version}...`);
          const result = await this.installService.installPackage(pkg.id, pkg.version);
          if (result.success) {
            log(`  ✓ ${pkg.id} installed`);
            this.view?.webview.postMessage({
              type: 'installed',
              payload: { packageId: pkg.id, version: pkg.version },
            });
          } else {
            log(`  ✗ ${pkg.id} FAILED: ${result.message}`);
            vscode.window.showWarningMessage(`Failed: ${pkg.id} - ${result.message}`);
          }
          return result;
        })
      );

      const installed = installResults.filter(
        r => r.status === 'fulfilled' && r.value.success
      ).length;

      log(`Install All Core complete: ${installed}/${total}`);
      vscode.window.showInformationMessage(
        `Installed ${installed}/${total} core symbol packages to .alpackages/`,
      );
      this.view?.webview.postMessage({
        type: 'installAllCoreProgress',
        payload: { status: 'done', installed, total },
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      log(`Install All Core ERROR: ${msg}`);
      vscode.window.showErrorMessage(`Install All Core failed: ${msg}`);
      this.view?.webview.postMessage({
        type: 'installAllCoreProgress',
        payload: { status: 'done', installed: 0, total: 0 },
      });
    }
  }

  // One-Click Project Setup

  private async handleSetupProject(): Promise<void> {
    const appJson = this.alProjectService.getAppJson();
    if (!appJson) {
      vscode.window.showWarningMessage('No app.json found in workspace.');
      return;
    }

    // Derive BC version from app.json application version
    const applicationVer = appJson.application;
    let bcVersion: string | undefined;
    if (applicationVer) {
      const major = parseInt(applicationVer.split('.')[0], 10);
      if (!isNaN(major) && major >= 17) {
        bcVersion = String(major);
      }
    }

    // Always ask the user for the target country
    const countries = await this.artifactsService.getCountryOptions();
    const countryPick = await vscode.window.showQuickPick(
      countries.filter(c => c.value !== 'all').map(c => ({ label: c.label, value: c.value })),
      {
        placeHolder: `Select target country/localization (BC ${bcVersion ?? 'latest'})`,
        title: 'AL Packagist - Setup Project',
      },
    );
    if (!countryPick) { return; }
    const country = countryPick.value;

    log(`Setup Project: country=${country}, bcVersion=${bcVersion ?? 'latest'}, application=${applicationVer}, platform=${appJson.platform}`);

    this.view?.webview.postMessage({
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
        appJson.platform,
        appJson.application,
      );

      log(`Setup Project resolved ${corePackages.length} packages`);

      if (corePackages.length === 0) {
        vscode.window.showWarningMessage('No packages found for this project configuration.');
        this.view?.webview.postMessage({
          type: 'setupProjectProgress',
          payload: { status: 'done', installed: 0, total: 0, skipped: 0 },
        });
        return;
      }

      const total = corePackages.length;
      this.view?.webview.postMessage({
        type: 'setupProjectProgress',
        payload: { status: 'installing', current: `Setting up ${total} packages...`, installed: 0, total, skipped: 0 },
      });

      const setupResults = await Promise.allSettled(
        corePackages.map(async pkg => {
          if (this.installService.isPackageDownloaded(pkg.id, pkg.version)) {
            log(`  ⊘ ${pkg.id} already installed, skipping`);
            return { skipped: true as const, pkg };
          }
          const result = await this.installService.installPackage(pkg.id, pkg.version);
          if (result.success) {
            log(`  ✓ ${pkg.id} installed`);
          } else {
            log(`  ✗ ${pkg.id} FAILED: ${result.message}`);
            vscode.window.showWarningMessage(`Failed: ${pkg.id} - ${result.message}`);
          }
          return { skipped: false as const, pkg, result };
        })
      );

      let installed = 0;
      let skipped = 0;
      for (const r of setupResults) {
        if (r.status === 'rejected') { continue; }
        if (r.value.skipped) { skipped++; }
        else if (r.value.result?.success) { installed++; }
      }

      log(`Setup Project complete: ${installed} installed, ${skipped} skipped, ${total} total`);
      vscode.window.showInformationMessage(
        `Project setup complete! ${installed} installed, ${skipped} skipped.`,
      );
      this.view?.webview.postMessage({
        type: 'setupProjectProgress',
        payload: { status: 'done', installed, total, skipped },
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      log(`Setup Project ERROR: ${msg}`);
      vscode.window.showErrorMessage(`Setup Project failed: ${msg}`);
      this.view?.webview.postMessage({
        type: 'setupProjectProgress',
        payload: { status: 'done', installed: 0, total: 0, skipped: 0 },
      });
    }
  }

  // Auto-Update Detection

  /** Run auto-check silently - skips if checked within the last 24 hours. */
  async autoCheckUpdates(): Promise<void> {
    const updates = await this.updateService.autoCheck(this.context.globalState);
    if (updates !== null) {
      this.view?.webview.postMessage({ type: 'updatesAvailable', payload: { updates } });
    }
  }

  /** Force check from command palette - always runs, shows info message. */
  async forceCheckUpdates(): Promise<void> {
    const updates = await this.updateService.forceCheck(this.context.globalState);
    this.notifyUpdates(updates);
  }

  notifyUpdates(updates: UpdateInfo[]): void {
    this.view?.webview.postMessage({ type: 'updatesAvailable', payload: { updates } });
    if (updates.length === 0) {
      vscode.window.showInformationMessage('All packages are up to date!');
    }
  }

  private async handleCheckUpdates(silent = false): Promise<void> {
    const manifest = this.installService.getInstalledManifest();
    if (manifest.length === 0) {
      if (!silent) { vscode.window.showInformationMessage('No installed packages found. Install some packages first.'); }
      this.view?.webview.postMessage({
        type: 'updatesAvailable', payload: { updates: [] },
      });
      return;
    }

    log(`Checking updates for ${manifest.length} installed packages...`);
    this.view?.webview.postMessage({
      type: 'updateCheckProgress',
      payload: { status: 'checking', checked: 0, total: manifest.length },
    });

    const updates = await this.updateService.resolveUpdates();

    log(`Update check complete: ${updates.length} updates available`);
    await this.context.globalState.update(LAST_UPDATE_CHECK_KEY, Date.now());
    this.view?.webview.postMessage({
      type: 'updatesAvailable', payload: { updates },
    });

    if (!silent && updates.length === 0) {
      vscode.window.showInformationMessage('All packages are up to date!');
    }
  }

  private async handleUpdatePackage(packageId: string, version: string): Promise<void> {
    log(`Updating ${packageId} to v${version}`);
    const result = await this.installService.installPackage(packageId, version);
    if (result.success) {
      vscode.window.showInformationMessage(`Updated ${packageId} to v${version}`);
      // Re-check updates after individual update
      await this.handleCheckUpdates();
    } else {
      vscode.window.showErrorMessage(`Update failed: ${result.message}`);
    }
  }

  private async handleUpdateAll(): Promise<void> {
    const updates = await this.updateService.resolveUpdates();

    if (updates.length === 0) {
      vscode.window.showInformationMessage('All packages are up to date!');
      return;
    }

    log(`Updating all: ${updates.length} packages`);
    const updateResults = await Promise.allSettled(
      updates.map(upd => this.installService.installPackage(upd.packageId, upd.latestVersion))
    );
    const success = updateResults.filter(r => r.status === 'fulfilled' && r.value.success).length;
    vscode.window.showInformationMessage(`Updated ${success}/${updates.length} packages.`);
    await this.handleCheckUpdates();
  }

  private sendAlProjectInfo(): void {
    const isAL = this.alProjectService.isALWorkspace();
    const deps = this.alProjectService.getCurrentDependencies();
    this.view?.webview.postMessage({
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
    this.view?.webview.postMessage({ type: 'themeChanged', payload: { kind } });
  }

  refresh(): void {
    this.nugetService.clearCache();
    this.view?.webview.postMessage({ type: 'loading', payload: { isLoading: false } });
  }

  dispose(): void {
    while (this.disposables.length > 0) {
      this.disposables.pop()?.dispose();
    }
  }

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

  private getHtml(webview: vscode.Webview): string {
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview', 'sidebar.js')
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
      background: var(--vscode-sideBar-background);
      overflow: hidden;
      line-height: 1.4;
      display: flex;
      flex-direction: column;
      height: 100vh;
    }

    /* Header / Filters */
    .toolbar {
      padding: 10px 12px 8px;
      border-bottom: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.15));
    }

    .search-row {
      display: flex;
      gap: 4px;
      align-items: center;
      position: relative;
    }

    .search-wrap {
      position: relative;
      flex: 1;
      height: 28px;
      min-width: 0;
    }

    .search-icon {
      position: absolute;
      left: 7px;
      top: 50%;
      transform: translateY(-50%);
      width: 14px; height: 14px;
      color: var(--vscode-descriptionForeground);
      pointer-events: none;
      opacity: 0.4;
    }

    .search-input {
      width: 100%;
      height: 100%;
      padding: 5px 28px 5px 26px;
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      border: 1px solid var(--vscode-input-border, transparent);
      border-radius: 3px;
      font: inherit;
      font-size: 12px;
      outline: none;
      cursor: text;
      transition: border-color 0.15s;
    }
    .search-input:focus { border-color: var(--vscode-focusBorder, #002050); }
    .search-input::placeholder { color: var(--vscode-input-placeholderForeground); }
    .search-input.searching { border-color: var(--vscode-progressBar-background, #0078D4); }

    .appsource-search {
      display: flex;
      flex-direction: column;
      gap: 4px;
      flex: 1;
    }
    .appsource-field {
      position: relative;
      display: flex;
      align-items: center;
      height: 28px;
    }
    .appsource-field .search-input {
      padding-left: 8px;
      padding-right: 22px;
    }
    .appsource-clear {
      position: absolute;
      right: 5px;
      top: 50%;
      transform: translateY(-50%);
      background: none;
      border: none;
      color: var(--vscode-input-foreground, #333);
      cursor: pointer;
      font-size: 11px;
      line-height: 1;
      padding: 0 2px;
      opacity: 0.4;
      font-family: inherit;
    }
    .appsource-clear:hover { opacity: 0.9; }
    .pkg-publisher {
      font-size: 10px;
      color: var(--vscode-descriptionForeground);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      margin-top: 1px;
    }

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

    .inline-select {
      flex: 1;
      min-width: 0;
    }

    .filter-panel {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .filter-action {
      margin-top: 4px;
      padding-top: 6px;
      border-top: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.12));
    }

    select {
      min-width: 0;
      padding: 4px 6px;
      background: var(--vscode-dropdown-background, var(--vscode-input-background));
      color: var(--vscode-dropdown-foreground, var(--vscode-input-foreground));
      border: 1px solid var(--vscode-dropdown-border, var(--vscode-input-border, transparent));
      border-radius: 3px;
      font: inherit;
      font-size: 11px;
      outline: none;
      cursor: pointer;
    }
    select:focus { border-color: var(--vscode-focusBorder, #002050); }

    /* Welcome State */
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

    /* Action Buttons Row */
    .action-row {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      margin-top: 6px;
      align-items: center;
    }
    .action-row .install-progress {
      width: 100%;
    }

    .setup-btn {
      padding: 5px 10px;
      font: inherit; font-size: 11px; font-weight: 600;
      background: #107c10;
      color: #fff;
      border: none; border-radius: 3px;
      cursor: pointer; transition: opacity 0.15s;
    }
    .setup-btn:hover { opacity: 0.85; }
    .setup-btn:disabled { opacity: 0.5; cursor: wait; }

    .install-all-btn {
      padding: 5px 10px;
      font: inherit;
      font-size: 11px;
      font-weight: 600;
      background: var(--vscode-button-background, #002050);
      color: var(--vscode-button-foreground, #fff);
      border: none; border-radius: 3px;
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

    /* Package Cards */
    .count-bar {
      font-size: 10px;
      color: var(--vscode-descriptionForeground);
      padding: 5px 12px 3px;
      opacity: 0.7;
    }

    @keyframes results-fade-in {
      from { opacity: 0.4; transform: translateY(2px); }
      to   { opacity: 1;   transform: translateY(0); }
    }
    .results-refreshed { animation: results-fade-in 0.25s ease-out; }

    .pkg-list { padding: 0; outline: none; }

    .pkg-card {
      padding: 7px 12px;
      border-bottom: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.07));
      cursor: pointer;
      transition: background 0.1s;
      outline: none;
      content-visibility: auto;
      contain-intrinsic-size: auto 70px;
      contain: layout style;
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
      border-radius: 2px;
      background: var(--vscode-badge-background, rgba(128,128,128,0.2));
      color: var(--vscode-badge-foreground, var(--vscode-descriptionForeground));
      white-space: nowrap;
      line-height: 1.6;
    }

    .pkg-badge {
      font-size: 9px;
      padding: 0 5px;
      border-radius: 2px;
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

    .pkg-desc {
      font-size: 10.5px;
      color: var(--vscode-descriptionForeground);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      margin-top: 1px;
      opacity: 0.75;
    }

    .pkg-id {
      font-size: 10px;
      color: var(--vscode-descriptionForeground);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      opacity: 0.65;
      flex: 1;
      min-width: 0;
    }

    .install-btn {
      padding: 2px 10px;
      font-size: 10.5px;
      font-weight: 500;
      border: none;
      border-radius: 3px;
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
      padding: 2px 6px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .install-btn.installing {
      background: var(--vscode-button-secondaryBackground, #3a3d41);
      color: var(--vscode-button-secondaryForeground, #ccc);
      cursor: wait;
    }

    /* Skeleton Loading */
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

    /* States */
    .state {
      display: flex; flex-direction: column; align-items: center;
      padding: 32px 16px; text-align: center;
      color: var(--vscode-descriptionForeground); font-size: 12px; gap: 8px;
    }
    .spinner {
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
      background: var(--vscode-button-secondaryBackground, transparent);
      color: var(--vscode-button-secondaryForeground, var(--vscode-foreground));
      border: 1px solid var(--vscode-widget-border, rgba(128,128,128,0.3));
      border-radius: 3px;
      font: inherit; font-size: 11px; cursor: pointer;
      transition: background 0.1s;
    }
    .more-btn:hover { background: var(--vscode-list-hoverBackground); }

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
      border: none; border-radius: 3px; cursor: pointer;
    }
    .retry-btn:hover { opacity: 0.85; }

    .hidden { display: none !important; }

    /* Fade-in applied when content regions become visible after the skeleton
       so the skeleton-to-results swap looks like a crossfade instead of a jump. */
    #packageList:not(.hidden) { animation: fadeIn 0.12s ease; }
    #empty:not(.hidden)       { animation: fadeIn 0.12s ease; }
    @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }



    /* Updates Section */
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

    .update-all-btn {
      padding: 2px 8px;
      font: inherit; font-size: 10px; font-weight: 500;
      background: var(--vscode-button-background, #002050);
      color: var(--vscode-button-foreground, #fff);
      border: none; border-radius: 3px; cursor: pointer;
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
      border: none; border-radius: 3px; cursor: pointer; flex-shrink: 0;
    }
    .update-btn:hover { opacity: 0.85; }

    /* Feed Tabs */
    .feed-tabs {
      display: flex;
      border-bottom: 1px solid var(--vscode-widget-border, #e0e0e0);
      margin: 0;
      padding: 0;
      background: var(--vscode-sideBar-background);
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

    .scroll-area {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      overflow-x: hidden;
    }
  </style>
</head>
<body>
  <div class="feed-tabs" id="feedTabs">
    <button class="feed-tab active" data-feed="ms-symbols">Microsoft</button>
    <button class="feed-tab" data-feed="appsource-symbols">AppSource</button>
    ${this.getCustomFeedTabs()}
  </div>
  <div class="toolbar">
    <div class="search-row" id="searchRow">
      <select id="bcVersionSelect" class="inline-select" title="BC Version">
        <option value="latest">Loading...</option>
      </select>
      <select id="countrySelect" class="inline-select" title="Region">
        <option value="w1">Loading...</option>
      </select>
    </div>
    <div class="filter-panel" id="filterPanel">
      <div id="actionRow" class="action-row">
        <div class="search-wrap" id="searchWrap">
          <svg class="search-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="6.5" cy="6.5" r="5"/><line x1="10" y1="10" x2="14.5" y2="14.5"/></svg>
          <input type="text" class="search-input" id="searchInput" placeholder="Search symbols..." />
          <div class="search-spinner"></div>
        </div>
        <div class="appsource-search hidden" id="appsourceSearch">
          <div class="appsource-field">
            <input type="text" class="search-input" id="publisherInput" placeholder="Publisher" autocomplete="off" />
            <button class="appsource-clear hidden" id="publisherClear" tabindex="-1" title="Clear">x</button>
          </div>
          <div class="appsource-field">
            <input type="text" class="search-input" id="extensionNameInput" placeholder="Extension name" autocomplete="off" />
            <button class="appsource-clear hidden" id="extensionNameClear" tabindex="-1" title="Clear">x</button>
          </div>
        </div>
        <button class="setup-btn hidden" id="setupBtn">Setup Project</button>
        <button class="install-all-btn" id="installAllBtn" style="display:none">Install All Core</button>
        <div class="install-progress" id="setupProgress">
          <div class="progress-track"><div class="progress-fill" id="setupProgressFill"></div></div>
          <div class="progress-label" id="setupProgressLabel"></div>
        </div>
        <div class="install-progress" id="installProgress">
          <div class="progress-track"><div class="progress-fill" id="progressFill"></div></div>
          <div class="progress-label" id="progressLabel"></div>
        </div>
      </div>

      <div id="updatesBar" class="updates-bar hidden">
        <div class="updates-header" id="updatesHeader">
          <span>Updates Available (<span id="updateCount">0</span>)</span>
          <button class="update-all-btn" id="updateAllBtn">Update All</button>
        </div>
        <div id="updatesList" class="updates-list"></div>
      </div>
    </div>
  </div>

  <div class="scroll-area">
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

  <div id="empty" class="state hidden">
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.4"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
    <span id="emptyMsg">No packages found.</span>
  </div>

  <div id="count" class="count-bar hidden"></div>
  <div id="packageList" class="pkg-list" tabindex="0"></div>
  <div id="more" class="more-area hidden"><button class="more-btn" id="moreBtn">Load more</button></div>
  </div>

  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}

