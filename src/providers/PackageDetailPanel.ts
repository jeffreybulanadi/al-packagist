import * as vscode from 'vscode';
import { NuGetService } from '../services/NuGetService';
import { ALProjectService } from '../services/ALProjectService';
import { PackageInstallService } from '../services/PackageInstallService';
import { PackageDetail, WebviewMessage } from '../models/types';

export class PackageDetailPanel {
  public static readonly viewType = 'alPackagist.packageDetail';
  private static instance: PackageDetailPanel | undefined;

  private panel: vscode.WebviewPanel;
  private packageDetail: PackageDetail;
  private disposables: vscode.Disposable[] = [];

  public static createOrShow(
    context: vscode.ExtensionContext,
    nugetService: NuGetService,
    alProjectService: ALProjectService,
    installService: PackageInstallService,
    packageDetail: PackageDetail
  ): void {
    const column = vscode.window.activeTextEditor
      ? vscode.window.activeTextEditor.viewColumn
      : vscode.ViewColumn.One;

    if (PackageDetailPanel.instance) {
      PackageDetailPanel.instance.update(packageDetail);
      PackageDetailPanel.instance.panel.reveal(column);
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      PackageDetailPanel.viewType,
      `${packageDetail.title}`,
      column || vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(context.extensionUri, 'dist'),
          vscode.Uri.joinPath(context.extensionUri, 'resources'),
        ],
      }
    );

    PackageDetailPanel.instance = new PackageDetailPanel(
      panel,
      context,
      nugetService,
      alProjectService,
      installService,
      packageDetail
    );
  }

  private constructor(
    panel: vscode.WebviewPanel,
    private context: vscode.ExtensionContext,
    private nugetService: NuGetService,
    private alProjectService: ALProjectService,
    private installService: PackageInstallService,
    packageDetail: PackageDetail
  ) {
    this.panel = panel;
    this.packageDetail = packageDetail;

    this.panel.webview.html = this.getHtml(this.panel.webview);

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

    this.panel.webview.onDidReceiveMessage(
      (message: WebviewMessage) => this.handleMessage(message),
      null,
      this.disposables
    );

    // Send the detail data once the webview is ready
    // (the webview script will send a 'ready' message)
  }

  private async handleMessage(message: WebviewMessage): Promise<void> {
    switch (message.type) {
      case 'ready':
        this.panel.webview.postMessage({
          type: 'packageDetail',
          payload: this.packageDetail,
        });
        this.sendThemeInfo();
        break;

      case 'install':
        await this.handleInstall(message.payload.packageId, message.payload.version);
        break;

      case 'openExternal':
        vscode.env.openExternal(vscode.Uri.parse(message.payload.url));
        break;
    }
  }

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

  public update(packageDetail: PackageDetail): void {
    this.packageDetail = packageDetail;
    this.panel.title = `${packageDetail.title}`;
    this.panel.webview.postMessage({
      type: 'packageDetail',
      payload: this.packageDetail,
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

  private dispose(): void {
    PackageDetailPanel.instance = undefined;
    this.panel.dispose();
    this.disposables.forEach(d => d.dispose());
    this.disposables = [];
  }

  private getHtml(webview: vscode.Webview): string {
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview', 'detail.js')
    );

    const nonce = getNonce();

    return /*html*/ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src ${webview.cspSource} https:; font-src ${webview.cspSource};">
  <title>Package Detail</title>
  <style>
    :root {
      --bg-primary: var(--vscode-editor-background);
      --bg-secondary: var(--vscode-sideBar-background, #1e1e1e);
      --fg-primary: var(--vscode-foreground);
      --fg-secondary: var(--vscode-descriptionForeground);
      --accent: var(--vscode-button-background, #002050);
      --accent-fg: var(--vscode-button-foreground, #ffffff);
      --accent-hover: var(--vscode-button-hoverBackground, #001a40);
      --border: var(--vscode-widget-border, #30363d);
      --input-bg: var(--vscode-input-background);
      --input-fg: var(--vscode-input-foreground);
      --input-border: var(--vscode-input-border);
      --badge-bg: var(--vscode-badge-background);
      --badge-fg: var(--vscode-badge-foreground);
      --success: #107C10;
      --error: var(--vscode-errorForeground, #A4262C);
      --font-family: var(--vscode-font-family, 'Segoe UI Variable', 'Segoe UI', system-ui, sans-serif);
      --font-size: var(--vscode-font-size, 13px);
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      font-family: var(--font-family);
      font-size: var(--font-size);
      color: var(--fg-primary);
      background: var(--bg-primary);
      padding: 0;
    }

    /* ─── Hero Header ─── */
    .detail-header {
      padding: 24px 32px;
      border-bottom: 1px solid var(--border);
      background: var(--bg-secondary);
    }

    .detail-header-top {
      display: flex;
      align-items: flex-start;
      gap: 16px;
      margin-bottom: 16px;
    }

    .package-icon {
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

    .package-icon img,
    .package-icon svg {
      width: 48px;
      height: 48px;
    }

    .header-info { flex: 1; }

    .header-info h1 {
      font-size: 22px;
      font-weight: 600;
      margin-bottom: 4px;
    }

    .header-info .authors {
      font-size: 13px;
      color: var(--fg-secondary);
      margin-bottom: 6px;
    }

    .header-badges {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 12px;
    }

    .badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      font-size: 11px;
      font-weight: 500;
      background: var(--badge-bg);
      color: var(--badge-fg);
    }

    .badge-green {
      background: var(--success);
      color: #fff;
    }

    .btn-outline {
      background: transparent;
      color: var(--accent);
      border: 1px solid var(--accent);
      cursor: pointer;
      font-size: 12px;
      padding: 4px 12px;
    }

    .btn-outline:hover {
      background: var(--accent);
      color: var(--accent-fg);
    }

    .btn-sm { font-size: 12px; padding: 3px 10px; }

    .btn-success {
      background: var(--success) !important;
      border-color: var(--success) !important;
      color: #fff !important;
    }

    .muted { color: var(--fg-secondary); }

    /* ─── Install Row ─── */
    .install-row {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .install-btn {
      padding: 7px 20px;
      background: var(--accent);
      color: var(--accent-fg);
      border: none;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.15s;
    }

    .install-btn:hover {
      background: var(--accent-hover);
    }

    .install-btn:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }

    .version-select {
      padding: 5px 10px;
      border: 1px solid var(--input-border);
      background: var(--input-bg);
      color: var(--input-fg);
      font-size: 13px;
    }

    /* ─── Tabs ─── */
    .tab-bar {
      display: flex;
      border-bottom: 1px solid var(--border);
      background: var(--bg-secondary);
      padding: 0 32px;
    }

    .tab-btn {
      padding: 10px 16px;
      font-size: 13px;
      font-weight: 500;
      color: var(--fg-secondary);
      cursor: pointer;
      border-bottom: 2px solid transparent;
      transition: all 0.15s;
      background: none;
      border-top: none;
      border-left: none;
      border-right: none;
    }

    .tab-btn:hover {
      color: var(--fg-primary);
    }

    .tab-btn.active {
      color: var(--accent);
      border-bottom-color: var(--accent);
    }

    /* ─── Tab Content ─── */
    .tab-content {
      padding: 20px 32px;
    }

    .tab-pane { display: none; }
    .tab-pane.active { display: block; }

    .description {
      line-height: 1.6;
      margin-bottom: 16px;
    }

    .meta-grid {
      display: grid;
      grid-template-columns: 140px 1fr;
      gap: 8px 16px;
      font-size: 13px;
    }

    .meta-grid dt {
      color: var(--fg-secondary);
      font-weight: 500;
    }

    .meta-grid dd {
      margin: 0;
    }

    .meta-grid a {
      color: var(--accent);
      text-decoration: none;
    }

    .meta-grid a:hover {
      text-decoration: underline;
    }

    .tags {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 12px;
    }

    .tag {
      padding: 2px 8px;
      background: var(--badge-bg);
      color: var(--badge-fg);
      font-size: 11px;
    }

    /* ─── Version Table ─── */
    .version-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }

    .version-table th {
      text-align: left;
      padding: 8px 12px;
      border-bottom: 2px solid var(--border);
      color: var(--fg-secondary);
      font-weight: 600;
    }

    .version-table td {
      padding: 6px 12px;
      border-bottom: 1px solid var(--border);
    }

    .version-table tr:hover td {
      background: var(--vscode-list-hoverBackground);
    }

    /* ─── Dependencies ─── */
    .dep-group {
      margin-bottom: 16px;
    }

    .dep-group h4 {
      font-size: 13px;
      font-weight: 600;
      margin-bottom: 8px;
      color: var(--fg-secondary);
    }

    .dep-group ul {
      list-style: none;
      padding-left: 16px;
    }

    .dep-group li {
      padding: 4px 0;
      font-size: 13px;
    }

    /* ─── Loading ─── */
    .loading-container {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 64px;
    }

    .spinner {
      width: 32px;
      height: 32px;
      border: 3px solid var(--border);
      border-top-color: var(--accent);
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }

    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    .hidden { display: none !important; }
  </style>
</head>
<body>
  <div id="loading" class="loading-container">
    <div class="spinner"></div>
  </div>

  <div id="content" class="hidden">
    <!-- Header -->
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
        <button class="install-btn" id="installBtn">Install</button>
        <select class="version-select" id="versionSel"></select>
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
