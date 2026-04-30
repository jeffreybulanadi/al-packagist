import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { ALProjectService } from '../services/ALProjectService';
import { PackageInstallService } from '../services/PackageInstallService';

export class StatusBarProvider implements vscode.Disposable {
  private item: vscode.StatusBarItem;
  private disposables: vscode.Disposable[] = [];

  constructor(
    private alProjectService: ALProjectService,
    private installService: PackageInstallService,
  ) {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
    this.item.command = 'alPackagist.openBrowser';
    this.item.name = 'AL Packagist';

    // React to project changes + config changes
    this.disposables.push(
      this.alProjectService.onDidChangeProject(() => this.update()),
      vscode.workspace.onDidChangeConfiguration(e => {
        if (e.affectsConfiguration('alPackagist')) { this.update(); }
      }),
    );

    this.update();
  }

  update(): void {
    const appJson = this.alProjectService.getAppJson();
    if (!appJson) {
      this.item.hide();
      return;
    }

    // Determine BC version from platform or application
    const platform = appJson.platform ?? appJson.application;
    const bcMajor = platform ? platform.split('.')[0] : '?';

    // Count installed .app files
    const root = this.alProjectService.getWorkspaceRoot();
    const config = vscode.workspace.getConfiguration('alPackagist');
    const folder = config.get<string>('packagesFolder', '.alpackages');
    let appCount = 0;
    if (root) {
      const dir = path.join(root, folder);
      try {
        if (fs.existsSync(dir)) {
          appCount = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith('.app')).length;
        }
      } catch { /* ignore */ }
    }

    // Count expected: app.json dependencies + core packages (Application, Platform, System, SystemApplication, BaseApplication)
    const depsInAppJson = appJson.dependencies?.length ?? 0;
    const coreCount = 5;
    const depCount = depsInAppJson + coreCount;

    // Determine country from settings
    const country = config.get<string>('defaultCountry', 'w1').toUpperCase();

    const missing = Math.max(0, depCount - appCount);
    this.item.text = missing > 0
      ? `$(package) BC ${bcMajor} - ${country} - ${appCount}/${depCount} symbols`
      : `$(package) BC ${bcMajor} - ${country} - ${appCount} symbols`;

    this.item.tooltip = new vscode.MarkdownString(
      `**AL Packagist**\n\n` +
      `Project: ${appJson.name}\n\n` +
      `BC Version: ${bcMajor}\n\n` +
      `Country: ${country}\n\n` +
      `Symbols: ${appCount} installed` + (missing > 0 ? ` (${missing} missing)` : '') + `\n\n` +
      `_Click to open Package Browser_`
    );

    if (missing > 0) {
      this.item.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
    } else {
      this.item.backgroundColor = undefined;
    }

    this.item.show();
  }

  dispose(): void {
    this.item.dispose();
    this.disposables.forEach(d => d.dispose());
  }
}
