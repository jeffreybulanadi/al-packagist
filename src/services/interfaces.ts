// Service contracts - providers depend on these, not concrete classes.
// This enables testing with mock implementations and future alternative implementations.

import * as vscode from 'vscode';
import {
  PackageSummary, PackageDetail,
  InstalledPackageInfo, UpdateInfo,
  ALDependency, NuGetSearchResult, NuGetSearchResponse,
  ALAppJson,
} from '../models/types';

export interface INuGetSearchService {
  searchAllFeedsSWR(
    query: string, skip: number, take: number,
    prerelease: boolean, country?: string, bcVersion?: string,
  ): { cached: NuGetSearchResponse | null; fresh: Promise<NuGetSearchResponse> };
  searchFeedSWR(
    query: string, skip: number, take: number,
    prerelease: boolean, country?: string, bcVersion?: string,
  ): { cached: NuGetSearchResponse | null; fresh: Promise<NuGetSearchResponse> };
  searchCoreOnly(country?: string, bcVersion?: string, prerelease?: boolean): Promise<NuGetSearchResponse>;
  mapSearchResultToSummary(
    result: NuGetSearchResult,
    installedDeps?: string[],
    appJsonDepGuids?: string[],
    hasPlatformDep?: boolean,
    hasApplicationDep?: boolean,
  ): PackageSummary;
}

export interface INuGetDownloadService {
  getDownloadUrl(packageId: string, version: string): string;
  downloadBuffer(url: string, retries?: number): Promise<Buffer>;
}

export interface INuGetRegistryService {
  resolveCorePackages(
    country?: string,
    bcVersion?: string,
    prerelease?: boolean,
    appJsonDeps?: Array<{ id: string; name: string; publisher: string; version: string }>,
    platformVersion?: string,
    applicationVersion?: string,
  ): Promise<Array<{ id: string; version: string }>>;
  getPackageDetail(packageId: string, installedDeps?: string[]): Promise<PackageDetail | null>;
  getLatestVersionForPackage(packageId: string, feedUrl?: string): Promise<string | undefined>;
}

export interface INuGetFeedService {
  setActiveFeed(feedId: string): void;
  setFeedUrl(url: string): void;
  clearCache(): void;
  dispose(): void;
}

export interface INuGetService extends INuGetSearchService, INuGetDownloadService, INuGetRegistryService, INuGetFeedService {}

export interface IPackageInstallService {
  initPersistentCache(globalState: vscode.Memento): void;
  installPackage(packageId: string, version: string): Promise<{ success: boolean; message: string }>;
  installPackageSilent(packageId: string, version: string): Promise<{ success: boolean; message: string }>;
  isPackageDownloaded(packageId: string, version: string): boolean;
  getInstalledManifest(): InstalledPackageInfo[];
  recordInstall(packageId: string, version: string, fileName: string): void;
}

export interface IUpdateService {
  resolveUpdates(): Promise<UpdateInfo[]>;
  autoCheck(globalState: vscode.Memento): Promise<UpdateInfo[] | null>;
  forceCheck(globalState: vscode.Memento): Promise<UpdateInfo[]>;
}

export interface IALProjectService {
  readonly onDidChangeProject: vscode.Event<ALAppJson | null>;
  detectALProject(): Promise<boolean>;
  getAppJson(): ALAppJson | null;
  getAppName(): string | undefined;
  getAppVersion(): string | undefined;
  getPlatformVersion(): string | undefined;
  getApplicationVersion(): string | undefined;
  getCurrentDependencies(): ALDependency[];
  getDependencyIds(): string[];
  getWorkspaceRoot(): string | undefined;
  isALWorkspace(): boolean;
  dispose(): void;
}

export interface IBCArtifactsService {
  getCatalog(): Promise<{ majorVersions: number[] }>;
  getVersionOptions(): Promise<Array<{ value: string; label: string }>>;
  getCountryOptions(majorVersion?: number): Promise<Array<{ value: string; label: string }>>;
  clearCache(): void;
}
