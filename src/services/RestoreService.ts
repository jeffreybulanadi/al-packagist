import * as vscode from 'vscode';
import { INuGetService, IPackageInstallService, IALProjectService, IBCArtifactsService } from './interfaces';
import { log } from '../extension';

export interface RestoreOptions {
  bcVersion?: string;
  country: string;
  prerelease: boolean;
}

export interface RestoreResult {
  installed: number;
  total: number;
  cancelled: boolean;
  errors: string[];
}

const RESTORE_CONCURRENCY = 6;

export class RestoreService {
  constructor(
    private readonly nugetService: INuGetService,
    private readonly installService: IPackageInstallService,
    private readonly alProjectService: IALProjectService,
    private readonly artifactsService: IBCArtifactsService,
  ) {}

  async resolveOptions(): Promise<RestoreOptions> {
    const appJson = this.alProjectService.getAppJson();
    const config = vscode.workspace.getConfiguration('alPackagist');
    const country = config.get<string>('defaultCountry', 'w1');
    const prerelease = config.get<boolean>('includePrerelease', false);

    // BC NuGet packages are versioned by BC release major (e.g. 27.x.x.x for BC 27).
    // The application field in app.json carries the BC application version and is the
    // authoritative source. The platform field may be set to a low compatibility value
    // (e.g. "1.0.0.0") for on-prem targets, making it unsuitable as the primary source.
    const tryExtractBCMajor = (ver: string | undefined): number | undefined => {
      if (!ver) { return undefined; }
      const major = parseInt(ver.split('.')[0], 10);
      // BC NuGet symbol packages were introduced in BC 17.
      return (!isNaN(major) && major >= 17) ? major : undefined;
    };

    let bcVersion: string | undefined;
    const resolvedMajor = tryExtractBCMajor(appJson?.application) ?? tryExtractBCMajor(appJson?.platform);
    if (resolvedMajor !== undefined) {
      bcVersion = String(resolvedMajor);
    }

    if (!bcVersion) {
      try {
        const catalog = await this.artifactsService.getCatalog();
        if (catalog.majorVersions.length > 0) {
          bcVersion = String(catalog.majorVersions[0]);
        }
      } catch { /* proceed without version filter */ }
    }

    return { bcVersion, country, prerelease };
  }

  async restore(
    options: RestoreOptions,
    progress: vscode.Progress<{ message?: string; increment?: number }>,
    token: vscode.CancellationToken,
  ): Promise<RestoreResult> {
    const appJson = this.alProjectService.getAppJson();
    if (!appJson) {
      return { installed: 0, total: 0, cancelled: false, errors: ['No app.json found'] };
    }

    const appJsonDeps = this.alProjectService.getCurrentDependencies();
    const corePackages = await this.nugetService.resolveCorePackages(
      options.country === 'all' ? undefined : options.country,
      options.bcVersion, options.prerelease,
      appJsonDeps.length > 0 ? appJsonDeps : undefined,
      appJson.platform, appJson.application,
    );

    const missing = corePackages.filter(
      pkg => !this.installService.isPackageDownloaded(pkg.id, pkg.version)
    );

    if (missing.length === 0) {
      return { installed: 0, total: 0, cancelled: false, errors: [] };
    }

    log(`[RestoreService] restore: ${missing.length} missing out of ${corePackages.length} total`);
    progress.report({ message: `Installing ${missing.length} missing packages...` });

    let installed = 0;
    let completed = 0;
    const errors: string[] = [];
    let wasCancelled = false;

    await this.runConcurrent(missing, RESTORE_CONCURRENCY, async (pkg) => {
      if (token.isCancellationRequested) {
        wasCancelled = true;
        return;
      }
      const result = await this.installService.installPackageSilent(pkg.id, pkg.version);
      completed++;
      progress.report({
        message: `(${completed}/${missing.length}) ${pkg.id}`,
        increment: (1 / missing.length) * 100,
      });
      if (result.success) {
        installed++;
        log(`[RestoreService] restored: ${pkg.id}@${pkg.version}`);
      } else {
        errors.push(`${pkg.id}: ${result.message}`);
        log(`[RestoreService] failed: ${pkg.id} - ${result.message}`);
      }
    });

    return { installed, total: missing.length, cancelled: wasCancelled, errors };
  }

  /**
   * Run async tasks over items with bounded concurrency.
   * Up to `limit` tasks run at the same time; new ones start as slots free up.
   */
  private async runConcurrent<T>(
    items: T[],
    limit: number,
    fn: (item: T) => Promise<void>,
  ): Promise<void> {
    const queue = [...items];
    const workers = Array.from(
      { length: Math.min(limit, items.length) },
      async () => {
        while (queue.length > 0) {
          const item = queue.shift()!;
          await fn(item);
        }
      },
    );
    await Promise.all(workers);
  }
}
