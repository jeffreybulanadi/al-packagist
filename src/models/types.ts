// ─── NuGet API Types ───

export interface NuGetServiceIndex {
  version: string;
  resources: NuGetResource[];
}

export interface NuGetResource {
  '@id': string;
  '@type': string;
  comment?: string;
}

export interface NuGetSearchResponse {
  totalHits: number;
  data: NuGetSearchResult[];
}

export interface NuGetSearchResult {
  id: string;
  version: string;
  description: string;
  summary?: string;
  title?: string;
  iconUrl?: string;
  projectUrl?: string;
  licenseUrl?: string;
  tags: string[];
  authors: string[];
  totalDownloads: number;
  verified: boolean;
  versions: NuGetVersionInfo[];
  packageTypes?: NuGetPackageType[];
}

export interface NuGetVersionInfo {
  version: string;
  downloads: number;
  '@id': string;
}

export interface NuGetPackageType {
  name: string;
}

export interface NuGetRegistrationIndex {
  count: number;
  items: NuGetRegistrationPage[];
}

export interface NuGetRegistrationPage {
  '@id': string;
  count: number;
  items: NuGetRegistrationLeaf[];
  lower: string;
  upper: string;
}

export interface NuGetRegistrationLeaf {
  '@id': string;
  catalogEntry: NuGetCatalogEntry;
  packageContent: string;
}

export interface NuGetCatalogEntry {
  '@id': string;
  id: string;
  version: string;
  description: string;
  summary?: string;
  title?: string;
  iconUrl?: string;
  projectUrl?: string;
  licenseUrl?: string;
  licenseExpression?: string;
  tags: string[];
  authors: string;
  dependencyGroups?: NuGetDependencyGroup[];
  published: string;
  listed?: boolean;
}

export interface NuGetDependencyGroup {
  targetFramework?: string;
  dependencies?: NuGetDependency[];
}

export interface NuGetDependency {
  id: string;
  range: string;
  registration?: string;
}

// ─── AL Project Types ───

export interface ALAppJson {
  id: string;
  name: string;
  publisher: string;
  version: string;
  platform?: string;
  runtime?: string;
  application?: string;
  dependencies?: ALDependency[];
  target?: string;
  idRanges?: ALIdRange[];
}

export interface ALDependency {
  id: string;
  name: string;
  publisher: string;
  version: string;
}

export interface ALIdRange {
  from: number;
  to: number;
}

// ─── Extension Internal Types ───

export interface PackageSummary {
  id: string;
  title: string;
  version: string;
  description: string;
  authors: string[];
  iconUrl?: string;
  totalDownloads: number;
  verified: boolean;
  tags: string[];
  countryCode?: string;
  isInstalled: boolean;
  /** True if this package matches a dependency in the current app.json */
  isRecommended: boolean;
}

export interface PackageDetail {
  id: string;
  title: string;
  version: string;
  description: string;
  summary?: string;
  authors: string[];
  iconUrl?: string;
  projectUrl?: string;
  licenseUrl?: string;
  licenseExpression?: string;
  tags: string[];
  totalDownloads: number;
  verified: boolean;
  published: string;
  versions: PackageVersionEntry[];
  dependencies: NuGetDependencyGroup[];
  countryCode?: string;
  isInstalled: boolean;
}

export interface PackageVersionEntry {
  version: string;
  downloads: number;
  published?: string;
}

// ─── Country/Region Constants ───

export const BC_COUNTRIES: Record<string, string> = {
  w1: 'W1 (Worldwide)',
  us: 'United States',
  ca: 'Canada',
  mx: 'Mexico',
  gb: 'United Kingdom',
  au: 'Australia',
  nz: 'New Zealand',
  de: 'Germany',
  at: 'Austria',
  ch: 'Switzerland',
  fr: 'France',
  be: 'Belgium',
  nl: 'Netherlands',
  it: 'Italy',
  es: 'Spain',
  dk: 'Denmark',
  se: 'Sweden',
  no: 'Norway',
  fi: 'Finland',
  is: 'Iceland',
  cz: 'Czech Republic',
  pl: 'Poland',
  hu: 'Hungary',
  ro: 'Romania',
  bg: 'Bulgaria',
  hr: 'Croatia',
  si: 'Slovenia',
  sk: 'Slovakia',
  ee: 'Estonia',
  lv: 'Latvia',
  lt: 'Lithuania',
  pt: 'Portugal',
  in: 'India',
  za: 'South Africa',
  ae: 'United Arab Emirates',
  sa: 'Saudi Arabia',
  sg: 'Singapore',
  hk: 'Hong Kong',
  jp: 'Japan',
  kr: 'South Korea',
  tw: 'Taiwan',
  th: 'Thailand',
  my: 'Malaysia',
  id: 'Indonesia',
  ph: 'Philippines',
  vn: 'Vietnam',
  br: 'Brazil',
  ar: 'Argentina',
  cl: 'Chile',
  co: 'Colombia',
  pe: 'Peru',
};

// ─── BC Version Constants ───

export const BC_VERSIONS = [
  { id: 'latest', label: 'Latest' },
  { id: '28', label: 'BC 28 (2026 Wave 1)' },
  { id: '27', label: 'BC 27 (2025 Wave 2)' },
  { id: '26', label: 'BC 26 (2025 Wave 1)' },
  { id: '25', label: 'BC 25 (2024 Wave 2)' },
  { id: '24', label: 'BC 24 (2024 Wave 1)' },
  { id: '23', label: 'BC 23 (2023 Wave 2)' },
  { id: '22', label: 'BC 22 (2023 Wave 1)' },
  { id: '21', label: 'BC 21 (2022 Wave 2)' },
  { id: '20', label: 'BC 20 (2022 Wave 1)' },
  { id: '19', label: 'BC 19 (2021 Wave 2)' },
  { id: '18', label: 'BC 18 (2021 Wave 1)' },
];

// ─── NuGet Feed Definitions ───

export interface BCNuGetFeed {
  id: string;
  name: string;
  owner: string;
  url: string;
  description: string;
  /** True if every package in this feed is BC-related (no filtering needed) */
  isBCDedicated: boolean;
}

export const BC_DEFAULT_FEEDS: BCNuGetFeed[] = [
  {
    id: 'ms-symbols',
    name: 'MS Symbols',
    owner: 'Microsoft',
    url: 'https://dynamicssmb2.pkgs.visualstudio.com/DynamicsBCPublicFeeds/_packaging/MSSymbols/nuget/v3/index.json',
    description: 'Official Microsoft Business Central symbol packages',
    isBCDedicated: true,
  },
  {
    id: 'appsource-symbols',
    name: 'AppSource',
    owner: 'Microsoft (ISV/Partner)',
    url: 'https://dynamicssmb2.pkgs.visualstudio.com/DynamicsBCPublicFeeds/_packaging/AppSourceSymbols/nuget/v3/index.json',
    description: 'AppSource ISV and partner extension symbol packages',
    isBCDedicated: true,
  },
];

// ─── Installed Package Manifest ───

export interface InstalledPackageInfo {
  packageId: string;
  version: string;
  fileName: string;
  installedAt: number;
}

export interface UpdateInfo {
  packageId: string;
  installedVersion: string;
  latestVersion: string;
  fileName: string;
}

// ─── Webview Message Protocol ───

export interface DropdownOption {
  value: string;
  label: string;
}

export type ExtensionMessage =
  | { type: 'searchResults'; payload: { packages: PackageSummary[]; totalHits: number; query: string } }
  | { type: 'packageDetail'; payload: PackageDetail }
  | { type: 'loading'; payload: { isLoading: boolean } }
  | { type: 'error'; payload: { message: string } }
  | { type: 'installed'; payload: { packageId: string; version: string } }
  | { type: 'alProjectInfo'; payload: { isALProject: boolean; appName?: string; appVersion?: string; platform?: string; application?: string; depCount?: number } }
  | { type: 'feedReady' }
  | { type: 'installAllCoreProgress'; payload: { status: string; current?: string; installed?: number; total?: number } }
  | { type: 'themeChanged'; payload: { kind: 'light' | 'dark' | 'highContrast' } }
  | { type: 'catalogReady'; payload: { versions: DropdownOption[]; countries: DropdownOption[] } }
  | { type: 'countriesUpdated'; payload: { countries: DropdownOption[] } }
  | { type: 'setupProjectProgress'; payload: { status: string; current?: string; installed?: number; total?: number; skipped?: number } }
  | { type: 'updatesAvailable'; payload: { updates: UpdateInfo[] } }
  | { type: 'updateCheckProgress'; payload: { status: string; checked?: number; total?: number } };

export type WebviewMessage =
  | { type: 'search'; payload: { query: string; skip: number; take: number; country?: string; bcVersion?: string } }
  | { type: 'getPackageDetail'; payload: { packageId: string; title?: string; version?: string; description?: string; authors?: string[] } }
  | { type: 'install'; payload: { packageId: string; version: string } }
  | { type: 'installAllCore'; payload: { bcVersion?: string; country?: string } }
  | { type: 'openExternal'; payload: { url: string } }
  | { type: 'versionChanged'; payload: { bcVersion: string } }
  | { type: 'feedChanged'; payload: { feedId: string; feedUrl?: string } }
  | { type: 'refresh' }
  | { type: 'ready' }
  | { type: 'setupProject'; payload?: { bcVersion?: string; country?: string } }
  | { type: 'checkUpdates' }
  | { type: 'updatePackage'; payload: { packageId: string; version: string } }
  | { type: 'updateAll' };
