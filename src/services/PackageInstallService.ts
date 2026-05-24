import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import AdmZip from 'adm-zip';
import { INuGetService, IPackageInstallService, IALProjectService } from './interfaces';
import { InstalledPackageInfo } from '../models/types';
import { log } from '../extension';

const MANIFEST_KEY = 'alpackagist.installed.v1';

export class PackageInstallService implements IPackageInstallService {
  private manifest: Map<string, InstalledPackageInfo> = new Map();
  private globalState?: vscode.Memento;

  constructor(
    private nugetService: INuGetService,
    private alProjectService: IALProjectService
  ) {}

  initPersistentCache(globalState: vscode.Memento): void {
    this.globalState = globalState;
    const saved = globalState.get<Record<string, InstalledPackageInfo>>(MANIFEST_KEY, {});
    this.manifest = new Map(Object.entries(saved));
  }

  /** Record a successfully installed package in the manifest */
  recordInstall(packageId: string, version: string, fileName: string): void {
    this.manifest.set(packageId.toLowerCase(), {
      packageId, version, fileName, installedAt: Date.now(),
    });
    this.saveManifest();
  }

  /** Get all recorded installs for update checking */
  getInstalledManifest(): InstalledPackageInfo[] {
    return Array.from(this.manifest.values());
  }

  private saveManifest(): void {
    this.globalState?.update(MANIFEST_KEY, Object.fromEntries(this.manifest));
  }

  async installPackage(
    packageId: string,
    version: string
  ): Promise<{ success: boolean; message: string }> {
    const workspaceRoot = this.alProjectService.getWorkspaceRoot();
    if (!workspaceRoot) {
      return { success: false, message: 'No workspace folder open.' };
    }

    const config = vscode.workspace.getConfiguration('alPackagist');
    const packagesFolder = config.get<string>('packagesFolder', '.alpackages');
    const targetDir = path.join(workspaceRoot, packagesFolder);

    return vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `AL Packagist: Installing ${packageId} v${version}`,
        cancellable: true,
      },
      async (progress, token) => {
        progress.report({ increment: 10, message: 'Preparing...' });
        if (!fs.existsSync(targetDir)) {
          fs.mkdirSync(targetDir, { recursive: true });
        }
        if (token.isCancellationRequested) {
          return { success: false, message: 'Installation cancelled.' };
        }
        progress.report({ increment: 20, message: 'Downloading package...' });
        const result = await this.downloadAndExtract(packageId, version, targetDir);
        progress.report({ increment: 70, message: 'Done!' });
        return result;
      }
    );
  }

  /**
   * Install a package without a per-package progress notification.
   * Used by RestoreService for concurrent batch installs where the caller
   * owns the progress bar.
   */
  async installPackageSilent(
    packageId: string,
    version: string,
  ): Promise<{ success: boolean; message: string }> {
    const workspaceRoot = this.alProjectService.getWorkspaceRoot();
    if (!workspaceRoot) {
      return { success: false, message: 'No workspace folder open.' };
    }
    const config = vscode.workspace.getConfiguration('alPackagist');
    const packagesFolder = config.get<string>('packagesFolder', '.alpackages');
    const targetDir = path.join(workspaceRoot, packagesFolder);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    return this.downloadAndExtract(packageId, version, targetDir);
  }

  private async downloadAndExtract(
    packageId: string,
    version: string,
    targetDir: string,
  ): Promise<{ success: boolean; message: string }> {
    const config = vscode.workspace.getConfiguration('alPackagist');
    const packagesFolder = config.get<string>('packagesFolder', '.alpackages');
    try {
      const downloadUrl = this.nugetService.getDownloadUrl(packageId, version);
      log(`Download URL: ${downloadUrl}`);
      const buffer = await this.nugetService.downloadBuffer(downloadUrl);
      log(`Downloaded ${buffer.length} bytes`);

      const extracted = this.extractAppFiles(buffer, targetDir, packageId, version);

      if (extracted.length === 0) {
        const fallbackPath = path.join(targetDir, `${packageId}.${version}.nupkg`);
        fs.writeFileSync(fallbackPath, buffer);
        return {
          success: true,
          message: `No .app found in package. Saved .nupkg to ${packagesFolder}/`,
        };
      }

      const names = extracted.map(f => path.basename(f)).join(', ');
      for (const filePath of extracted) {
        this.recordInstall(packageId, version, path.basename(filePath));
      }
      return {
        success: true,
        message: `Installed ${names} to ${packagesFolder}/`,
      };
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      return { success: false, message: `Failed to install: ${errMsg}` };
    }
  }

  /**
   * Extract .app files from a .nupkg buffer (ZIP archive).
   * Normalizes filenames to Publisher_Name_Version.app format when needed.
   * Returns list of extracted file paths.
   */
  private extractAppFiles(nupkgBuffer: Buffer, targetDir: string, packageId: string, version: string): string[] {
    const zip = new AdmZip(nupkgBuffer);
    const entries = zip.getEntries();
    const extracted: string[] = [];
    const resolvedTargetDir = path.resolve(targetDir);
    const allowedTargetPrefix = resolvedTargetDir.endsWith(path.sep)
      ? resolvedTargetDir
      : `${resolvedTargetDir}${path.sep}`;

    // Derive publisher from packageId (e.g., "Microsoft" from "Microsoft.Platform.symbols")
    const idParts = packageId.split('.');
    const publisher = idParts[0] || 'Unknown';

    log(`ZIP has ${entries.length} entries:`);
    for (const entry of entries) {
      log(`  ${entry.entryName} (${entry.header.size} bytes)`);
      if (entry.isDirectory) { continue; }

      const entryName = entry.entryName;
      if (entryName.toLowerCase().endsWith('.app')) {
        let fileName = path.basename(entryName);

        // Normalize naming: BC expects Publisher_Name_Version.app format.
        // Some nupkgs (e.g. Microsoft.Platform.symbols) contain just "System.app"
        // instead of "Microsoft_System_27.0.45024.0.app"
        if (!fileName.includes('_')) {
          const baseName = path.basename(fileName, '.app');
          fileName = `${publisher}_${baseName}_${version}.app`;
          log(`  -> Renamed to standard format: ${fileName}`);
        }

        const outPath = path.resolve(targetDir, fileName);
        if (!outPath.startsWith(allowedTargetPrefix)) {
          log(`  -> WARNING: Skipped suspicious ZIP entry outside target directory: ${entryName}`);
          continue;
        }

        fs.writeFileSync(outPath, entry.getData());
        extracted.push(outPath);
        log(`  -> Extracted: ${fileName}`);
      }
    }

    return extracted;
  }

  /**
   * Check if a .app file for a package is already in .alpackages/
   */
  isPackageDownloaded(packageId: string, _version: string): boolean {
    const workspaceRoot = this.alProjectService.getWorkspaceRoot();
    if (!workspaceRoot) { return false; }

    const config = vscode.workspace.getConfiguration('alPackagist');
    const packagesFolder = config.get<string>('packagesFolder', '.alpackages');
    const dir = path.join(workspaceRoot, packagesFolder);

    if (!fs.existsSync(dir)) { return false; }

    // Check for .app files that contain the package name pattern
    const idParts = packageId.split('.');
    const publisher = idParts[0] || '';
    const appName = idParts[1] || '';
    const searchPrefix = `${publisher}_${appName}`.toLowerCase();

    try {
      return fs.readdirSync(dir).some(f =>
        f.toLowerCase().endsWith('.app') && f.toLowerCase().startsWith(searchPrefix)
      );
    } catch { return false; }
  }
}
