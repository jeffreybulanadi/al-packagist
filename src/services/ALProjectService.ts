import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { ALAppJson, ALDependency } from '../models/types';
import { log } from '../extension';
import { IALProjectService } from './interfaces';

export class ALProjectService implements IALProjectService {
  private appJson: ALAppJson | null = null;
  private appJsonPath: string | null = null;
  private fileWatcher: vscode.FileSystemWatcher | null = null;
  private _onDidChangeProject = new vscode.EventEmitter<ALAppJson | null>();
  readonly onDidChangeProject = this._onDidChangeProject.event;

  constructor() {
    this.setupFileWatcher();
  }

  private setupFileWatcher(): void {
    this.fileWatcher = vscode.workspace.createFileSystemWatcher('**/app.json');

    this.fileWatcher.onDidChange(() => this.reload().catch(err =>
      log(`[ALProjectService] Reload on change failed: ${err instanceof Error ? err.message : String(err)}`)
    ));
    this.fileWatcher.onDidCreate(() => this.reload().catch(err =>
      log(`[ALProjectService] Reload on create failed: ${err instanceof Error ? err.message : String(err)}`)
    ));
    this.fileWatcher.onDidDelete(() => {
      this.appJson = null;
      this.appJsonPath = null;
      this._onDidChangeProject.fire(null);
    });
  }

  async detectALProject(): Promise<boolean> {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders || workspaceFolders.length === 0) {
      return false;
    }

    for (const folder of workspaceFolders) {
      const appJsonPath = path.join(folder.uri.fsPath, 'app.json');
      if (fs.existsSync(appJsonPath)) {
        this.appJsonPath = appJsonPath;
        await this.parseAppJson();
        return true;
      }
    }

    return false;
  }

  private async parseAppJson(): Promise<void> {
    if (!this.appJsonPath) {
      return;
    }

    try {
      const content = fs.readFileSync(this.appJsonPath, 'utf-8');
      this.appJson = JSON.parse(content) as ALAppJson;
    } catch (error) {
      log(`[ALProjectService] Failed to parse app.json: ${error instanceof Error ? error.message : String(error)}`);
      this.appJson = null;
    }
  }

  private async reload(): Promise<void> {
    await this.parseAppJson();
    this._onDidChangeProject.fire(this.appJson);
  }

  isALWorkspace(): boolean {
    return this.appJson !== null;
  }

  getAppJson(): ALAppJson | null {
    return this.appJson;
  }

  getAppJsonPath(): string | null {
    return this.appJsonPath;
  }

  getCurrentDependencies(): ALDependency[] {
    return this.appJson?.dependencies ?? [];
  }

  getDependencyIds(): string[] {
    return this.getCurrentDependencies().map(d => d.id);
  }

  getAppName(): string | undefined {
    return this.appJson?.name;
  }

  getAppVersion(): string | undefined {
    return this.appJson?.version;
  }

  getPlatformVersion(): string | undefined {
    return this.appJson?.platform;
  }

  getRuntimeVersion(): string | undefined {
    return this.appJson?.runtime;
  }

  getApplicationVersion(): string | undefined {
    return this.appJson?.application;
  }

  /**
   * Add a dependency to app.json
   */
  async addDependency(dependency: ALDependency): Promise<boolean> {
    if (!this.appJsonPath || !this.appJson) {
      return false;
    }

    try {
      const content = fs.readFileSync(this.appJsonPath, 'utf-8');
      const appJson = JSON.parse(content);

      if (!appJson.dependencies) {
        appJson.dependencies = [];
      }

      // Check if already exists and update, or add new
      const existingIndex = appJson.dependencies.findIndex(
        (d: ALDependency) => d.id === dependency.id
      );

      if (existingIndex >= 0) {
        appJson.dependencies[existingIndex] = dependency;
      } else {
        appJson.dependencies.push(dependency);
      }

      fs.writeFileSync(this.appJsonPath, JSON.stringify(appJson, null, 2), 'utf-8');
      await this.reload();
      return true;
    } catch (error) {
      log(`[ALProjectService] Failed to update app.json: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  getWorkspaceRoot(): string | undefined {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders || workspaceFolders.length === 0) {
      return undefined;
    }
    return workspaceFolders[0].uri.fsPath;
  }

  dispose(): void {
    this.fileWatcher?.dispose();
    this._onDidChangeProject.dispose();
  }
}
