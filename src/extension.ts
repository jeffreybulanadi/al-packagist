import * as vscode from 'vscode';
import { NuGetService } from './services/NuGetService';
import { ALProjectService } from './services/ALProjectService';
import { PackageInstallService } from './services/PackageInstallService';
import { BCArtifactsService } from './services/BCArtifactsService';
import { SidebarProvider } from './providers/SidebarProvider';
import { InstalledPackagesProvider } from './providers/InstalledPackagesProvider';
import { StatusBarProvider } from './providers/StatusBarProvider';
import { AppJsonCodeLensProvider } from './providers/AppJsonCodeLensProvider';

let alProjectService: ALProjectService;
let outputChannel: vscode.OutputChannel;

/** Shared logger — writes to the "AL Packagist" Output channel */
export function log(msg: string): void {
  const ts = new Date().toLocaleTimeString();
  outputChannel?.appendLine(`[${ts}] ${msg}`);
}

export function activate(context: vscode.ExtensionContext): void {
  outputChannel = vscode.window.createOutputChannel('AL Packagist');
  context.subscriptions.push(outputChannel);
  log('Activating...');

  // Initialize services
  const nugetService = new NuGetService();
  nugetService.initPersistentCache(context.globalState);
  alProjectService = new ALProjectService();
  const installService = new PackageInstallService(nugetService, alProjectService);
  installService.initPersistentCache(context.globalState);

  // BC Artifacts CDN service for dynamic version/country discovery
  const artifactsService = new BCArtifactsService();
  artifactsService.initPersistentCache(context.globalState);

  // ─── Status Bar ───
  const statusBar = new StatusBarProvider(alProjectService, installService);
  context.subscriptions.push(statusBar);

  // ─── Sidebar Webview (package browser in activity bar) ───
  const sidebarProvider = new SidebarProvider(context, nugetService, alProjectService, installService, artifactsService);

  // ─── Installed Packages Tree ───
  const installedProvider = new InstalledPackagesProvider(alProjectService, installService);
  context.subscriptions.push(installedProvider);

  // Refresh status bar when installed packages change
  installedProvider.onDidChangeTreeData(() => statusBar.update());

  // ─── CodeLens for app.json ───
  const codeLensProvider = new AppJsonCodeLensProvider(alProjectService, installService);
  context.subscriptions.push(
    vscode.languages.registerCodeLensProvider(
      { pattern: '**/app.json' },
      codeLensProvider,
    ),
    codeLensProvider,
  );

  // Refresh CodeLens when packages change
  installedProvider.onDidChangeTreeData(() => codeLensProvider.refresh());

  // Detect AL project
  alProjectService.detectALProject().then(isAL => {
    if (isAL) {
      log(`Detected AL project "${alProjectService.getAppName()}"`);
      statusBar.update();

      // ─── Auto-restore: check for missing deps on startup ───
      checkMissingDepsOnStartup(alProjectService, installService);
    } else {
      log('No AL project detected in workspace');
    }
  });

  // ─── Sidebar Registration ───
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(SidebarProvider.viewType, sidebarProvider),
  );

  // ─── Installed Packages Tree View ───
  const treeView = vscode.window.createTreeView('alPackagist.installedPackages', {
    treeDataProvider: installedProvider,
  });
  context.subscriptions.push(treeView);

  // ─── Commands ───
  context.subscriptions.push(
    vscode.commands.registerCommand('alPackagist.openBrowser', () => {
      // Focus the sidebar
      vscode.commands.executeCommand('alPackagist.sidebar.focus');
    }),

    vscode.commands.registerCommand('alPackagist.refreshPackages', () => {
      nugetService.clearCache();
      artifactsService.clearCache();
    }),

    vscode.commands.registerCommand('alPackagist.refreshInstalled', () => {
      installedProvider.refresh();
    }),

    vscode.commands.registerCommand('alPackagist.uninstallPackage', (item) => {
      if (item) { installedProvider.uninstall(item); }
    }),

    vscode.commands.registerCommand('alPackagist.revealPackage', (item) => {
      if (item) { installedProvider.revealInExplorer(item); }
    }),

    vscode.commands.registerCommand('alPackagist.searchPackages', async () => {
      const query = await vscode.window.showInputBox({
        prompt: 'Search for BC NuGet packages',
        placeHolder: 'e.g., Microsoft.Application',
      });
      if (query !== undefined) {
        vscode.commands.executeCommand('alPackagist.sidebar.focus');
      }
    }),

    // ─── Restore Packages Command ───
    vscode.commands.registerCommand('alPackagist.restorePackages', async () => {
      await restorePackages(nugetService, alProjectService, installService, artifactsService, installedProvider, statusBar);
    }),

    // ─── Check for Updates Command ───
    vscode.commands.registerCommand('alPackagist.checkUpdates', async () => {
      await sidebarProvider.forceCheckUpdates();
    }),
  );

  log('Activated successfully.');
}

// ─── Restore Packages ───

async function restorePackages(
  nugetService: NuGetService,
  alProjectService: ALProjectService,
  installService: PackageInstallService,
  artifactsService: BCArtifactsService,
  installedProvider: InstalledPackagesProvider,
  statusBar: StatusBarProvider,
): Promise<void> {
  const appJson = alProjectService.getAppJson();
  if (!appJson) {
    vscode.window.showWarningMessage('No app.json found in workspace.');
    return;
  }

  // Determine BC version from app.json
  const platformVer = appJson.platform ?? appJson.application;
  let bcVersion: string | undefined;
  if (platformVer) {
    const major = parseInt(platformVer.split('.')[0], 10);
    if (!isNaN(major) && major >= 17) { bcVersion = String(major); }
  }

  // If no bcVersion from app.json, resolve from CDN catalog
  if (!bcVersion) {
    try {
      const catalog = await artifactsService.getCatalog();
      if (catalog.majorVersions.length > 0) {
        bcVersion = String(catalog.majorVersions[0]);
      }
    } catch { /* proceed without */ }
  }

  // Determine country from settings
  const config = vscode.workspace.getConfiguration('alPackagist');
  const country = config.get<string>('defaultCountry', 'w1');
  const prerelease = config.get<boolean>('includePrerelease', false);

  log(`Restore: bcVersion=${bcVersion ?? 'latest'}, country=${country}`);

  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: 'AL Packagist: Restoring packages',
      cancellable: true,
    },
    async (progress, token) => {
      progress.report({ message: 'Resolving dependency tree...' });

      const appJsonDeps = alProjectService.getCurrentDependencies();
      try {
        const corePackages = await nugetService.resolveCorePackages(
          country === 'all' ? undefined : country,
          bcVersion, prerelease,
          appJsonDeps.length > 0 ? appJsonDeps : undefined,
          appJson.platform, appJson.application,
        );

        if (corePackages.length === 0) {
          vscode.window.showWarningMessage('No packages resolved for this project.');
          return;
        }

        // Filter to only missing packages
        const missing = corePackages.filter(
          pkg => !installService.isPackageDownloaded(pkg.id, pkg.version)
        );

        if (missing.length === 0) {
          vscode.window.showInformationMessage('All packages are already installed.');
          return;
        }

        log(`Restore: ${missing.length} missing out of ${corePackages.length} total`);
        progress.report({ message: `Installing ${missing.length} missing packages...` });

        let installed = 0;
        for (const pkg of missing) {
          if (token.isCancellationRequested) {
            vscode.window.showWarningMessage(`Restore cancelled. ${installed}/${missing.length} installed.`);
            break;
          }

          progress.report({
            message: `(${installed + 1}/${missing.length}) ${pkg.id}`,
            increment: (1 / missing.length) * 100,
          });

          const result = await installService.installPackage(pkg.id, pkg.version);
          if (result.success) {
            installed++;
            log(`  Restored: ${pkg.id} @ ${pkg.version}`);
          } else {
            log(`  Failed: ${pkg.id} — ${result.message}`);
          }
        }

        installedProvider.refresh();
        statusBar.update();

        vscode.window.showInformationMessage(
          `Restored ${installed}/${missing.length} packages to .alpackages/`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        vscode.window.showErrorMessage(`Restore failed: ${msg}`);
        log(`Restore ERROR: ${msg}`);
      }
    },
  );
}

// ─── Auto-Restore Check on Startup ───

function checkMissingDepsOnStartup(
  alProjectService: ALProjectService,
  installService: PackageInstallService,
): void {
  const config = vscode.workspace.getConfiguration('alPackagist');
  if (!config.get<boolean>('autoRestoreOnOpen', true)) { return; }

  const appJson = alProjectService.getAppJson();
  if (!appJson?.dependencies || appJson.dependencies.length === 0) { return; }

  // Count how many deps are missing
  let missing = 0;
  for (const dep of appJson.dependencies) {
    const pkgId = `Microsoft.${dep.name.replace(/\s+/g, '')}.symbols`;
    if (!installService.isPackageDownloaded(pkgId, dep.version)) {
      missing++;
    }
  }

  if (missing === 0) { return; }

  log(`Auto-restore: ${missing} dependencies missing on startup`);
  vscode.window.showInformationMessage(
    `AL Packagist: ${missing} symbol package${missing > 1 ? 's' : ''} missing from .alpackages. Restore now?`,
    'Restore',
    'Dismiss',
  ).then(choice => {
    if (choice === 'Restore') {
      vscode.commands.executeCommand('alPackagist.restorePackages');
    }
  });
}

export function deactivate(): void {
  alProjectService?.dispose();
  log('Deactivated.');
}
