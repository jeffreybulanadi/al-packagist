import * as vscode from 'vscode';
import { NuGetService } from './services/NuGetService';
import { ALProjectService } from './services/ALProjectService';
import { PackageInstallService } from './services/PackageInstallService';
import { BCArtifactsService } from './services/BCArtifactsService';
import { UpdateService } from './services/UpdateService';
import { RestoreService } from './services/RestoreService';
import { SidebarProvider } from './providers/SidebarProvider';
import { InstalledPackagesProvider } from './providers/InstalledPackagesProvider';
import { StatusBarProvider } from './providers/StatusBarProvider';
import { AppJsonCodeLensProvider } from './providers/AppJsonCodeLensProvider';
import { ReleaseNotesPanel } from './providers/ReleaseNotesPanel';

let alProjectService: ALProjectService;
let outputChannel: vscode.OutputChannel;

/** Shared logger - writes to the "AL Packagist" Output channel */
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
  nugetService.initPersistentCache(context.globalState, context.globalStorageUri);
  alProjectService = new ALProjectService();
  const installService = new PackageInstallService(nugetService, alProjectService);
  installService.initPersistentCache(context.globalState);

  // BC Artifacts CDN service for dynamic version/country discovery
  const artifactsService = new BCArtifactsService();
  artifactsService.initPersistentCache(context.globalState);

  // Update service shared across providers
  const updateService = new UpdateService(nugetService, installService);

  // Status Bar
  const statusBar = new StatusBarProvider(alProjectService, installService);
  context.subscriptions.push(statusBar);

  // Sidebar Webview (package browser in activity bar)
  const sidebarProvider = new SidebarProvider(context, nugetService, alProjectService, installService, artifactsService, updateService);
  context.subscriptions.push(sidebarProvider);

  // Installed Packages Tree
  const installedProvider = new InstalledPackagesProvider(alProjectService, installService);
  context.subscriptions.push(installedProvider);

  // Refresh status bar when installed packages change
  installedProvider.onDidChangeTreeData(() => statusBar.update());

  // CodeLens for app.json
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

      // Auto-restore: check for missing deps on startup
      checkMissingDepsOnStartup(alProjectService, installService);
    } else {
      log('No AL project detected in workspace');
    }
  });

  // Sidebar Registration
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(SidebarProvider.viewType, sidebarProvider),
  );

  // Installed Packages Tree View
  const treeView = vscode.window.createTreeView('alPackagist.installedPackages', {
    treeDataProvider: installedProvider,
  });
  context.subscriptions.push(treeView);

  // Commands
  context.subscriptions.push(
    vscode.commands.registerCommand('alPackagist.openBrowser', () => {
      // Focus the sidebar
      vscode.commands.executeCommand('alPackagist.sidebar.focus');
    }),

    vscode.commands.registerCommand('alPackagist.refreshPackages', () => {
      nugetService.clearCache();
      artifactsService.clearCache();
      installedProvider.refresh();
      codeLensProvider.refresh();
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

    // Restore Packages Command
    vscode.commands.registerCommand('alPackagist.restorePackages', async () => {
      const restoreService = new RestoreService(nugetService, installService, alProjectService, artifactsService);
      const options = await restoreService.resolveOptions();

      if (!alProjectService.getAppJson()) {
        vscode.window.showWarningMessage('No app.json found in workspace.');
        return;
      }

      log(`Restore: bcVersion=${options.bcVersion ?? 'latest'}, country=${options.country}`);

      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: 'AL Packagist: Restoring packages',
          cancellable: true,
        },
        async (progress, token) => {
          progress.report({ message: 'Resolving dependency tree...' });
          try {
            const result = await restoreService.restore(options, progress, token);
            installedProvider.refresh();
            statusBar.update();
            codeLensProvider.refresh();
            if (result.cancelled) {
              vscode.window.showWarningMessage(`Restore cancelled. ${result.installed}/${result.total} installed.`);
            } else if (result.total === 0) {
              vscode.window.showInformationMessage('All packages are already installed.');
            } else {
              vscode.window.showInformationMessage(
                `Restored ${result.installed}/${result.total} packages to .alpackages/`
              );
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            vscode.window.showErrorMessage(`Restore failed: ${msg}`);
            log(`Restore ERROR: ${msg}`);
          }
        },
      );
    }),

    // Check for Updates Command
    vscode.commands.registerCommand('alPackagist.checkUpdates', async () => {
      const updates = await updateService.forceCheck(context.globalState);
      sidebarProvider.notifyUpdates(updates);
    }),

    vscode.commands.registerCommand('alPackagist.showReleaseNotes', () => {
      ReleaseNotesPanel.init(context);
      ReleaseNotesPanel.show();
    }),
  );

  log('Activated successfully.');

  // Show release notes automatically on first launch after an update.
  ReleaseNotesPanel.showIfUpdated(context);
}

// Auto-Restore Check on Startup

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
