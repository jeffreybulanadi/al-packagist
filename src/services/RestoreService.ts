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

    let bcVersion: string | undefined;
    const platformVer = appJson?.platform ?? appJson?.application;
    if (platformVer) {
      const major = parseInt(platformVer.split('.')[0], 10);
      if (!isNaN(major) && major >= 17) { bcVersion = String(major); }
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
    const errors: string[] = [];

    for (const pkg of missing) {
      if (token.isCancellationRequested) {
        return { installed, total: missing.length, cancelled: true, errors };
      }
      progress.report({
        message: `(${installed + 1}/${missing.length}) ${pkg.id}`,
        increment: (1 / missing.length) * 100,
      });
      const result = await this.installService.installPackage(pkg.id, pkg.version);
      if (result.success) {
        installed++;
        log(`[RestoreService] restored: ${pkg.id}@${pkg.version}`);
      } else {
        errors.push(`${pkg.id}: ${result.message}`);
        log(`[RestoreService] failed: ${pkg.id} - ${result.message}`);
      }
    }

    return { installed, total: missing.length, cancelled: false, errors };
  }
}
