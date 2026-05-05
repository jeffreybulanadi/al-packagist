import * as vscode from 'vscode';
import { IALProjectService, IPackageInstallService } from '../services/interfaces';
import { ALAppJson, ALDependency, InstalledPackageInfo } from '../models/types';
import { log } from '../extension';

/**
 * CodeLens provider for app.json - shows Installed / Outdated / Missing
 * badges above each dependency entry.
 */
export class AppJsonCodeLensProvider implements vscode.CodeLensProvider {
  private _onDidChangeCodeLenses = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this._onDidChangeCodeLenses.event;

  private disposables: vscode.Disposable[] = [];

  constructor(
    private alProjectService: IALProjectService,
    private installService: IPackageInstallService,
  ) {
    // Store the watcher itself so it gets disposed along with the provider
    const watcher = vscode.workspace.createFileSystemWatcher('**/.alpackages/*.app');
    this.disposables.push(
      this.alProjectService.onDidChangeProject(() => this._onDidChangeCodeLenses.fire()),
      watcher,
      watcher.onDidCreate(() => this._onDidChangeCodeLenses.fire()),
      watcher.onDidDelete(() => this._onDidChangeCodeLenses.fire()),
    );
    const dirWatcher = vscode.workspace.createFileSystemWatcher('**/.alpackages/');
    this.disposables.push(
      dirWatcher,
      dirWatcher.onDidCreate(() => this._onDidChangeCodeLenses.fire()),
      dirWatcher.onDidDelete(() => this._onDidChangeCodeLenses.fire()),
      dirWatcher.onDidChange(() => this._onDidChangeCodeLenses.fire()),
    );
  }

  refresh(): void {
    this._onDidChangeCodeLenses.fire();
  }

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    // Only apply to app.json
    if (!document.fileName.endsWith('app.json')) { return []; }

    const lenses: vscode.CodeLens[] = [];
    const text = document.getText();

    let appJson: ALAppJson;
    try {
      appJson = JSON.parse(text);
    } catch { return []; }

    if (!appJson.dependencies || appJson.dependencies.length === 0) { return []; }

    const manifest = this.installService.getInstalledManifest();
    const manifestMap = new Map<string, InstalledPackageInfo>();
    for (const info of manifest) {
      manifestMap.set(info.packageId.toLowerCase(), info);
    }

    // Compute all dependency statuses once - reused for per-dep lenses and the summary
    type DepStatus = ReturnType<typeof this.getDependencyStatus>;
    const statuses = new Map<string, DepStatus>(
      appJson.dependencies.map(dep => [dep.id, this.getDependencyStatus(dep, manifestMap)])
    );

    // Find each dependency block in the JSON text
    for (const dep of appJson.dependencies) {
      const range = this.findDependencyRange(document, dep);
      if (!range) { continue; }

      const status = statuses.get(dep.id)!;

      if (status.state === 'installed') {
        lenses.push(new vscode.CodeLens(range, {
          title: `$(check) Installed - v${status.installedVersion}`,
          command: '',
        }));
      } else if (status.state === 'outdated') {
        lenses.push(new vscode.CodeLens(range, {
          title: `$(arrow-up) Outdated - v${status.installedVersion} -> v${status.latestVersion}`,
          command: 'alPackagist.openBrowser',
          tooltip: 'Open AL Packagist to update',
        }));
      } else {
        lenses.push(new vscode.CodeLens(range, {
          title: '$(circle-slash) Missing - Click to restore',
          command: 'alPackagist.restorePackages',
          tooltip: 'Restore all missing packages',
        }));
      }
    }

    // Summary lens at the top of dependencies array
    const depsKeyMatch = text.match(/"dependencies"\s*:/);
    if (depsKeyMatch && depsKeyMatch.index !== undefined) {
      const pos = document.positionAt(depsKeyMatch.index);
      const summaryRange = new vscode.Range(pos, pos);
      const total = appJson.dependencies.length;
      let installed = 0;
      let outdated = 0;
      let missing = 0;

      for (const dep of appJson.dependencies) {
        const s = statuses.get(dep.id)!;
        if (s.state === 'installed') { installed++; }
        else if (s.state === 'outdated') { outdated++; }
        else { missing++; }
      }

      let summaryText = `$(package) ${installed}/${total} dependencies installed`;
      if (outdated > 0) { summaryText += ` · ${outdated} outdated`; }
      if (missing > 0) { summaryText += ` · ${missing} missing`; }

      lenses.push(new vscode.CodeLens(summaryRange, {
        title: summaryText,
        command: missing > 0 ? 'alPackagist.restorePackages' : '',
        tooltip: missing > 0 ? 'Click to restore missing packages' : undefined,
      }));
    }

    return lenses;
  }

  private getDependencyStatus(
    dep: ALDependency,
    manifestMap: Map<string, InstalledPackageInfo>,
  ): { state: 'installed' | 'outdated' | 'missing'; installedVersion?: string; latestVersion?: string } {
    // Check manifest for installed info
    // NuGet package IDs contain the dep name and sometimes the GUID
    const depGuid = dep.id.toLowerCase();

    for (const [pkgId, info] of manifestMap) {
      const depName = dep.name.toLowerCase().replace(/\s+/g, '');
      if (pkgId.includes(depGuid) || pkgId.includes(depName)) {
        // Verify the file is actually present - manifest may be stale after deletion
        const pkgIdForCheck = `${info.packageId.split('.')[0]}.${dep.name.replace(/\s+/g, '')}.symbols`;
        const fileExists = this.installService.isPackageDownloaded(pkgIdForCheck, info.version);
        if (!fileExists) { break; }  // File gone - fall through to missing
        const depMajor = parseInt(dep.version.split('.')[0], 10);
        const installedMajor = parseInt(info.version.split('.')[0], 10);
        if (installedMajor < depMajor) {
          return { state: 'outdated', installedVersion: info.version, latestVersion: dep.version };
        }
        return { state: 'installed', installedVersion: info.version };
      }
    }

    // Also check by name pattern in .alpackages folder
    const isDownloaded = this.installService.isPackageDownloaded(
      `Microsoft.${dep.name.replace(/\s+/g, '')}.symbols`, dep.version
    );
    if (isDownloaded) {
      return { state: 'installed', installedVersion: dep.version };
    }

    return { state: 'missing' };
  }

  private findDependencyRange(document: vscode.TextDocument, dep: ALDependency): vscode.Range | null {
    const text = document.getText();
    // Find the dependency by its GUID (most unique identifier)
    const guidPattern = new RegExp(`"id"\\s*:\\s*"${this.escapeRegex(dep.id)}"`, 'i');
    const match = text.match(guidPattern);
    if (!match || match.index === undefined) { return null; }

    // Find the opening { before this id
    let bracePos = match.index;
    while (bracePos > 0 && text[bracePos] !== '{') { bracePos--; }

    const pos = document.positionAt(bracePos);
    return new vscode.Range(pos, pos);
  }

  private escapeRegex(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  dispose(): void {
    this._onDidChangeCodeLenses.dispose();
    this.disposables.forEach(d => d.dispose());
  }
}
