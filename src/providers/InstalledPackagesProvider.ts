import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { ALProjectService } from '../services/ALProjectService';
import { PackageInstallService } from '../services/PackageInstallService';
import { InstalledPackageInfo } from '../models/types';

// ─── Tree Item ───

export class InstalledPackageItem extends vscode.TreeItem {
  constructor(
    public readonly fileName: string,
    public readonly filePath: string,
    public readonly fileSize: number,
    public readonly manifest?: InstalledPackageInfo,
  ) {
    super(fileName, vscode.TreeItemCollapsibleState.None);

    // Parse Publisher_Name_Version.app
    const parsed = InstalledPackageItem.parseAppFileName(fileName);
    this.label = parsed.displayName;
    this.description = parsed.version;

    this.tooltip = new vscode.MarkdownString();
    this.tooltip.appendMarkdown(`**${parsed.displayName}**\n\n`);
    this.tooltip.appendMarkdown(`Version: \`${parsed.version}\`\n\n`);
    this.tooltip.appendMarkdown(`Publisher: ${parsed.publisher}\n\n`);
    this.tooltip.appendMarkdown(`Size: ${InstalledPackageItem.formatSize(fileSize)}\n\n`);
    if (manifest) {
      this.tooltip.appendMarkdown(`Package: \`${manifest.packageId}\`\n\n`);
      this.tooltip.appendMarkdown(`Installed: ${new Date(manifest.installedAt).toLocaleDateString()}`);
    }
    this.tooltip.appendMarkdown(`\n\nFile: \`${fileName}\``);

    this.contextValue = 'installedPackage';

    // Microsoft packages get the MS icon, others get a generic one
    this.iconPath = parsed.publisher.toLowerCase() === 'microsoft'
      ? new vscode.ThemeIcon('verified-filled')
      : new vscode.ThemeIcon('package');
  }

  static parseAppFileName(fileName: string): { publisher: string; name: string; version: string; displayName: string } {
    const base = fileName.replace(/\.app$/i, '');
    const parts = base.split('_');
    if (parts.length >= 3) {
      const publisher = parts[0];
      const name = parts.slice(1, -1).join(' ');
      const version = parts[parts.length - 1];
      return { publisher, name, version, displayName: name };
    }
    return { publisher: 'Unknown', name: base, version: '', displayName: base };
  }

  static formatSize(bytes: number): string {
    if (bytes >= 1_048_576) { return `${(bytes / 1_048_576).toFixed(1)} MB`; }
    if (bytes >= 1024) { return `${(bytes / 1024).toFixed(0)} KB`; }
    return `${bytes} B`;
  }
}

// ─── Tree Data Provider ───

export class InstalledPackagesProvider implements vscode.TreeDataProvider<InstalledPackageItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<InstalledPackageItem | undefined | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private watcher: vscode.FileSystemWatcher | undefined;

  constructor(
    private alProjectService: ALProjectService,
    private installService: PackageInstallService,
  ) {
    this.setupWatcher();
  }

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element: InstalledPackageItem): vscode.TreeItem {
    return element;
  }

  getChildren(): InstalledPackageItem[] {
    const root = this.alProjectService.getWorkspaceRoot();
    if (!root) { return []; }

    const config = vscode.workspace.getConfiguration('alPackagist');
    const folder = config.get<string>('packagesFolder', '.alpackages');
    const dir = path.join(root, folder);

    if (!fs.existsSync(dir)) { return []; }

    // Build a lookup from the install manifest (lowercase packageId → info)
    const manifest = this.installService.getInstalledManifest();
    const manifestByFile = new Map<string, InstalledPackageInfo>();
    for (const info of manifest) {
      manifestByFile.set(info.fileName.toLowerCase(), info);
    }

    try {
      const files = fs.readdirSync(dir)
        .filter(f => f.toLowerCase().endsWith('.app'))
        .sort((a, b) => {
          // Microsoft first, then alphabetical
          const aMs = a.toLowerCase().startsWith('microsoft_') ? 0 : 1;
          const bMs = b.toLowerCase().startsWith('microsoft_') ? 0 : 1;
          if (aMs !== bMs) { return aMs - bMs; }
          return a.localeCompare(b);
        });

      return files.map(f => {
        const fullPath = path.join(dir, f);
        let size = 0;
        try { size = fs.statSync(fullPath).size; } catch { /* ignore */ }
        const info = manifestByFile.get(f.toLowerCase());
        return new InstalledPackageItem(f, fullPath, size, info);
      });
    } catch {
      return [];
    }
  }

  /** Remove a package .app file */
  async uninstall(item: InstalledPackageItem): Promise<void> {
    const confirm = await vscode.window.showWarningMessage(
      `Remove "${item.fileName}" from .alpackages?`,
      { modal: true },
      'Remove',
    );
    if (confirm !== 'Remove') { return; }

    try {
      fs.unlinkSync(item.filePath);
      vscode.window.showInformationMessage(`Removed ${item.fileName}`);
      this.refresh();
    } catch (err) {
      vscode.window.showErrorMessage(`Failed to remove: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Reveal file in OS explorer */
  revealInExplorer(item: InstalledPackageItem): void {
    vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(item.filePath));
  }

  private setupWatcher(): void {
    const root = this.alProjectService.getWorkspaceRoot();
    if (!root) { return; }

    const config = vscode.workspace.getConfiguration('alPackagist');
    const folder = config.get<string>('packagesFolder', '.alpackages');
    const pattern = new vscode.RelativePattern(root, `${folder}/*.app`);

    this.watcher = vscode.workspace.createFileSystemWatcher(pattern);
    this.watcher.onDidCreate(() => this.refresh());
    this.watcher.onDidDelete(() => this.refresh());
    this.watcher.onDidChange(() => this.refresh());
  }

  dispose(): void {
    this.watcher?.dispose();
    this._onDidChangeTreeData.dispose();
  }
}
