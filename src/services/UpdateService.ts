import * as vscode from 'vscode';
import { IUpdateService, INuGetService, IPackageInstallService } from './interfaces';
import { UpdateInfo } from '../models/types';
import { log } from '../extension';
import { isNewerVersion } from '../utils/version';
import { UPDATE_CHECK_INTERVAL_MS, LAST_UPDATE_CHECK_KEY } from '../utils/constants';

/**
 * Encapsulates update-checking logic for installed NuGet packages.
 * Extracted from SidebarProvider to keep business logic decoupled from the UI layer.
 */
export class UpdateService implements IUpdateService {
  constructor(
    private readonly nugetService: INuGetService,
    private readonly installService: IPackageInstallService,
  ) {}

  /**
   * Resolve all available updates for the currently installed manifest.
   * Checks all packages concurrently; individual failures are logged and skipped.
   */
  async resolveUpdates(): Promise<UpdateInfo[]> {
    const manifest = this.installService.getInstalledManifest();
    if (manifest.length === 0) { return []; }

    const results = await Promise.allSettled(
      manifest.map(async (pkg) => {
        const latest = await this.nugetService.getLatestVersionForPackage(pkg.packageId);
        return { pkg, latest };
      }),
    );

    const updates: UpdateInfo[] = [];
    for (const result of results) {
      if (result.status === 'rejected') {
        log(`[UpdateService] resolveUpdates: check failed - ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
        continue;
      }
      const { pkg, latest } = result.value;
      if (latest && latest !== pkg.version && isNewerVersion(latest, pkg.version)) {
        updates.push({
          packageId: pkg.packageId,
          installedVersion: pkg.version,
          latestVersion: latest,
          fileName: pkg.fileName,
        });
      }
    }
    return updates;
  }

  /**
   * Run a silent background update check, skipping if the last check was within 24 hours.
   * Returns null when skipped, or the list of available updates.
   */
  async autoCheck(globalState: vscode.Memento): Promise<UpdateInfo[] | null> {
    const lastCheck = globalState.get<number>(LAST_UPDATE_CHECK_KEY, 0);
    if (Date.now() - lastCheck < UPDATE_CHECK_INTERVAL_MS) {
      log('[UpdateService] autoCheck: skipped - last check < 24 h ago');
      return null;
    }
    log('[UpdateService] autoCheck: running daily background update check');
    const updates = await this.resolveUpdates();
    await globalState.update(LAST_UPDATE_CHECK_KEY, Date.now());
    log(`[UpdateService] autoCheck: ${updates.length} update(s) available`);
    return updates;
  }

  /**
   * Run an immediate forced update check (e.g., from command palette).
   * Always records the check timestamp regardless of result.
   */
  async forceCheck(globalState: vscode.Memento): Promise<UpdateInfo[]> {
    log('[UpdateService] forceCheck: manual check triggered');
    const updates = await this.resolveUpdates();
    await globalState.update(LAST_UPDATE_CHECK_KEY, Date.now());
    log(`[UpdateService] forceCheck: ${updates.length} update(s) available`);
    return updates;
  }
}
