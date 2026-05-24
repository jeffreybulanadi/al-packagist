import * as vscode from 'vscode';
import * as https from 'https';
import * as http from 'http';
import * as zlib from 'zlib';
import * as fs from 'fs';
import * as path from 'path';
import {
  NuGetServiceIndex,
  NuGetSearchResponse,
  NuGetSearchResult,
  NuGetCatalogEntry,
  NuGetRegistrationIndex,
  NuGetRegistrationPage,
  NuGetRegistrationLeaf,
  PackageSummary,
  PackageDetail,
  PackageVersionEntry,
  NuGetDependencyGroup,
  BCNuGetFeed,
  BC_DEFAULT_FEEDS,
} from '../models/types';
import { log } from '../extension';
import { compareVersions } from '../utils/version';
import { INuGetService } from './interfaces';

interface CachedEndpoints {
  searchQueryService: string;
  registrationsBaseUrl: string;
  packageBaseAddress: string;
  timestamp: number;
}

const CACHE_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours - BC packages rarely change

// HTTP tuning constants
const MAX_SOCKETS = 48;              // sized for RESTORE_CONCURRENCY * MAX_CHUNK_WORKERS
const SOCKET_TIMEOUT_MS = 15_000;
const REQUEST_TIMEOUT_MS = 25_000;
const DOWNLOAD_IDLE_TIMEOUT_MS = 30_000;
const HTTP_RETRY_BASE_MS = 500;
const DOWNLOAD_RETRY_BASE_MS = 1_500;
const MAX_REDIRECT_DEPTH = 5;
const CACHE_MAX_REGISTRATION_ENTRIES = 200;
const CACHE_MAX_ENDPOINT_ENTRIES = 50;

// Parallel download constants
const PARALLEL_CHUNK_SIZE = 2 * 1024 * 1024;   // 2 MB per chunk - smaller = more parallel granularity
const MIN_PARALLEL_BYTES = 512 * 1024;          // 512 KB threshold - more files get parallel treatment
const MAX_CHUNK_WORKERS = 8;                    // concurrent byte-range requests per file in pool

// Known BC Azure DevOps CDN hosts - these always support byte-range requests,
// so we skip the HEAD probe and use the first range response headers instead.
const KNOWN_BC_CDN_HOSTS = [
  'dynamicssmb2.pkgs.visualstudio.com',
  'pkgs.dev.azure.com',
];

// Reuse TCP connections across requests (massive speedup for sequential calls).
// keepAliveMsecs keeps connections warm between bursts of chunk requests.
const keepAliveAgent = new https.Agent({
  keepAlive: true,
  maxSockets: MAX_SOCKETS,
  timeout: SOCKET_TIMEOUT_MS,
  keepAliveMsecs: 30_000,
});

// Known BC package prefixes - used only for nuget.org filtering
const BC_PACKAGE_PREFIXES = [
  'microsoft.application',
  'microsoft.platform',
  'microsoft.businesscentral',
  'microsoft.dynamics.businesscentral',
  'microsoft.dynamics.nav',
];

const BC_KEYWORDS = [
  'businesscentral',
  'business central',
  'dynamics 365 bc',
  'dynamics nav',
  'al language',
  '.symbols.',
  'bccontainerhelper',
  'altpgen',
];

// W1 package catalog
const W1_CATALOG_KEY = 'nuget.w1catalog.v1';
const W1_CATALOG_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

interface W1Catalog {
  names: string[];
  timestamp: number;
}

/**
 * Bootstrap seed for cold start only; overridden by auto-discovered catalog once built.
 * Used when: fresh install (catalog doesn't exist yet), or catalog still being built
 * during this session. Do NOT expand manually - the background scan keeps this current.
 */
const W1_BOOTSTRAP_SEED: string[] = [
  // Core framework
  'Microsoft.Application',
  'Microsoft.BaseApplication',
  'Microsoft.Platform',
  'Microsoft.SystemApplication',
  'Microsoft.BusinessFoundation',
  // AI & Copilot
  'Microsoft.AITestToolkit',
  'Microsoft.BankAccountReconciliationWithAI',
  'Microsoft.BusinessCentralAgentBuilder',
  'Microsoft.BusinessCentralAgentPlayground',
  'Microsoft.CalculateSustainabilityEmissionwithCopilot',
  'Microsoft.CreateProductInformationWithCopilot',
  'Microsoft.ImageAnalyzer',
  'Microsoft.LatePaymentPrediction',
  'Microsoft.PayablesAgent',
  'Microsoft.SalesandInventoryForecast',
  'Microsoft.SalesLinesSuggestions',
  'Microsoft.SalesOrderAgent',
  // Integration & connectivity
  'Microsoft.BusinessCentralIntelligentCloud',
  'Microsoft.CompanyHub',
  'Microsoft.DataArchive',
  'Microsoft.DataSearch',
  'Microsoft.FieldServiceIntegration',
  'Microsoft.IntelligentCloudBase',
  'Microsoft.MCPAPI',
  'Microsoft.ShopifyConnector',
  'Microsoft.SubscriptionBilling',
  'Microsoft.UniversalPrintIntegration',
  // Standards & compliance
  'Microsoft.EssentialBusinessHeadlines',
  'Microsoft.IntrastatCore',
  'Microsoft.PEPPOL',
  'Microsoft.SAF-T',
  'Microsoft.ServiceDeclaration',
  'Microsoft.VATGroupManagement',
  // Operations
  'Microsoft.Manufacturing',
  'Microsoft.QualityManagement',
  'Microsoft.ReviewGeneralLedgerEntries',
  'Microsoft.ServiceManagement',
  // Analytics & reporting
  'Microsoft.PowerBIReports',
  'Microsoft.RecommendedApps',
  // Demo & developer tools
  'Microsoft.ContosoCoffeeDemoDataset',
  'Microsoft.PerformanceToolkit',
];

export class NuGetService implements INuGetService {
  private currentFeed: BCNuGetFeed;
  private endpointCache = new Map<string, CachedEndpoints>();
  private searchCache = new Map<string, { data: NuGetSearchResponse; timestamp: number }>();
  private registrationCache = new Map<string, { data: NuGetRegistrationIndex; timestamp: number }>();
  private persistentCache?: vscode.Memento;
  private diskCachePath?: string;
  private persistTimer?: NodeJS.Timeout;
  /** Flat-container version list cache: packageId → all published versions. */
  private versionListCache = new Map<string, { versions: string[]; timestamp: number }>();
  /** In-memory W1 package catalog; null until populated from cache or discovery. */
  private w1CatalogNames: string[] | null = null;
  /** Deduplicates simultaneous fetchTargetedPackages calls with identical params. */
  private pendingFetches = new Map<string, Promise<NuGetSearchResult[]>>();

  /** Pre-warm promise - resolves when background endpoint discovery completes */
  private warmupPromise?: Promise<void>;

  constructor(feedIdOrUrl?: string) {
    // Resolve the starting feed - default to MS Symbols
    this.currentFeed = this.resolveFeed(feedIdOrUrl) ?? BC_DEFAULT_FEEDS[0];
  }

  /**
   * Initialize persistent caching + background pre-warming.
   * Call once during extension activation with VS Code globalState.
   */
  initPersistentCache(globalState: vscode.Memento, globalStorageUri?: vscode.Uri): void {
    this.persistentCache = globalState;

    // Evict old globalState search cache keys — these could be up to 82 MB
    globalState.update('nuget.searchCache', undefined);    // evict old v1 key
    globalState.update('nuget.searchCache.v2', undefined); // evict old v2 key
    globalState.update('nuget.searchCache.v3', undefined); // evict old v3 key (moved to disk)

    // Restore cached endpoints from previous session
    const stored = globalState.get<Record<string, CachedEndpoints>>('nuget.endpoints');
    if (stored) {
      for (const [key, val] of Object.entries(stored)) {
        if (Date.now() - val.timestamp < CACHE_TTL_MS) {
          this.endpointCache.set(key, val);
        }
      }
    }

    // Restore cached registration indexes from previous session
    const storedReg = globalState.get<Record<string, { data: NuGetRegistrationIndex; timestamp: number }>>('nuget.registrations');
    if (storedReg) {
      for (const [key, val] of Object.entries(storedReg)) {
        if (Date.now() - val.timestamp < CACHE_TTL_MS) {
          this.registrationCache.set(key, val);
        }
      }
    }

    // Set up disk cache for search results (replaces globalState search cache)
    if (globalStorageUri) {
      try {
        fs.mkdirSync(globalStorageUri.fsPath, { recursive: true });
        this.diskCachePath = path.join(globalStorageUri.fsPath, 'search-cache.v3.json');
        this.loadDiskCache();
      } catch (err) {
        log(`[cache] Failed to setup disk cache: ${err}`);
      }
    }

    // Restore W1 package catalog from previous session
    const storedCatalog = globalState.get<W1Catalog>(W1_CATALOG_KEY);
    if (storedCatalog && storedCatalog.names.length > 0) {
      this.w1CatalogNames = storedCatalog.names;
      log(`[catalog] Restored ${storedCatalog.names.length} W1 packages from cache`);
    }

    // Pre-warm: discover endpoints for all default feeds in background
    this.warmupPromise = this.prewarm();
  }

  private loadDiskCache(): void {
    if (!this.diskCachePath) { return; }
    try {
      if (!fs.existsSync(this.diskCachePath)) { return; }
      const raw = fs.readFileSync(this.diskCachePath, 'utf8');
      const parsed = JSON.parse(raw) as { entries?: Record<string, { data: NuGetSearchResponse; timestamp: number }> };
      if (!parsed?.entries) { return; }
      let restored = 0;
      for (const [key, val] of Object.entries(parsed.entries)) {
        if (Date.now() - val.timestamp < CACHE_TTL_MS) {
          this.searchCache.set(key, val);
          restored++;
        }
      }
      if (restored > 0) { log(`[cache] Restored ${restored} search entries from disk`); }
    } catch (err) {
      log(`[cache] Disk cache read error: ${err}`);
    }
  }

  /** Background pre-warm: pre-fetch default browse + popular countries for instant loading */
  private async prewarm(): Promise<void> {
    try {
      // Phase 1: Pre-fetch W1 Latest browse (the most common default view).
      // This is the path every user sees on first open — warm it first so the
      // sidebar loads instantly from cache rather than staring at a skeleton.
      this.setActiveFeed('ms-symbols');
      const w1BrowseKey = `browse|ms-symbols|false|w1|`;
      if (!this.searchCache.has(w1BrowseKey)) {
        await this.searchPackages('', 0, 20, false, 'w1');
        log('[prewarm] W1 Latest browse cached');
      }

      // Phase 2: Pre-warm user's default country (from settings)
      const config = vscode.workspace.getConfiguration('alPackagist');
      const defaultCountry = config.get<string>('defaultCountry', '');
      if (defaultCountry && defaultCountry !== 'w1' && defaultCountry !== 'all') {
        const browseKey = `browse|ms-symbols|false|${defaultCountry}|`;
        if (!this.searchCache.has(browseKey)) {
          await this.searchPackages('', 0, 20, false, defaultCountry);
          log(`[prewarm] Default country '${defaultCountry}' cached`);
        }
      }

      // Phase 3: Refresh W1 package catalog in background (auto-discovers new packages)
      this.refreshW1Catalog().catch(() => {}); // fire-and-forget

      // Phase 4: Pre-warm popular countries in parallel (low priority background work)
      const popular = ['us', 'au', 'gb', 'ca', 'de', 'nl'];
      const toWarm = popular.filter(cc =>
        cc !== defaultCountry && !this.searchCache.has(`browse|ms-symbols|false|${cc}|`)
      );
      if (toWarm.length > 0) {
        await Promise.allSettled(
          toWarm.map(cc =>
            this.searchPackages('', 0, 20, false, cc)
              .then(() => log(`[prewarm] Country '${cc}' cached`))
              .catch(() => {})
          )
        );
      }
    } catch { /* non-critical */ }
  }

  /** Wait for pre-warm to complete (instant if already done or cached) */
  async ensureReady(): Promise<void> {
    if (this.warmupPromise) { await this.warmupPromise; }
  }

  // Feed Management

  get activeFeed(): BCNuGetFeed { return this.currentFeed; }

  getFeeds(): BCNuGetFeed[] { return [...BC_DEFAULT_FEEDS]; }

  setActiveFeed(feedId: string): void {
    const feed = BC_DEFAULT_FEEDS.find(f => f.id === feedId);
    if (feed) {
      this.currentFeed = feed;
      // Cache keys include feed ID - no need to clear
    }
  }

  setFeedUrl(url: string): void {
    const existing = BC_DEFAULT_FEEDS.find(f => f.url === url);
    if (existing) {
      this.currentFeed = existing;
    } else {
      this.currentFeed = {
        id: 'custom',
        name: 'Custom Feed',
        owner: '',
        url,
        description: 'User-configured feed',
        isBCDedicated: false,
      };
    }
    // Cache keys include feed ID/URL - no need to clear
  }

  private resolveFeed(idOrUrl?: string): BCNuGetFeed | undefined {
    if (!idOrUrl) { return undefined; }
    return BC_DEFAULT_FEEDS.find(f => f.id === idOrUrl)
      ?? BC_DEFAULT_FEEDS.find(f => f.url === idOrUrl);
  }

  /** Returns true if the package looks BC-related (only used for non-dedicated feeds like nuget.org) */
  private isBCPackage(pkg: NuGetSearchResult): boolean {
    const idLower = pkg.id.toLowerCase();
    for (const prefix of BC_PACKAGE_PREFIXES) {
      if (idLower.startsWith(prefix)) { return true; }
    }
    for (const kw of BC_KEYWORDS) {
      if (idLower.includes(kw)) { return true; }
    }
    const tagsLower = (pkg.tags || []).map(t => t.toLowerCase());
    if (tagsLower.some(t => t.includes('businesscentral') || t.includes('al-language') || t.includes('dynamics365bc'))) {
      return true;
    }
    const descLower = (pkg.description || '').toLowerCase();
    if (descLower.includes('business central') || descLower.includes('dynamics 365 business central')) {
      return true;
    }
    return false;
  }

  // Endpoint Discovery

  private async discoverEndpoints(feedUrl?: string): Promise<CachedEndpoints> {
    const url = feedUrl ?? this.currentFeed.url;
    const cached = this.endpointCache.get(url);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached;
    }

    // Hardcoded endpoints for known BC feeds - skip the service index HTTP call entirely
    const hardcoded = this.getHardcodedEndpoints(url);
    if (hardcoded) {
      this.endpointCache.set(url, hardcoded);
      this.persistEndpoints();
      return hardcoded;
    }

    try {
      const index = await this.httpGetJson<NuGetServiceIndex>(url);

      const findResource = (typePrefix: string): string => {
        const resource = index.resources.find(r => r['@type'].startsWith(typePrefix));
        if (!resource) {
          throw new Error(`NuGet resource '${typePrefix}' not found in service index`);
        }
        return resource['@id'];
      };

      const endpoints: CachedEndpoints = {
        searchQueryService: findResource('SearchQueryService'),
        registrationsBaseUrl: findResource('RegistrationsBaseUrl'),
        packageBaseAddress: findResource('PackageBaseAddress'),
        timestamp: Date.now(),
      };

      this.endpointCache.set(url, endpoints);
      this.persistEndpoints();
      return endpoints;
    } catch (err) {
      throw err;
    }
  }

  /** Hardcoded endpoints for known BC feeds - eliminates service index HTTP call */
  private getHardcodedEndpoints(feedUrl: string): CachedEndpoints | null {
    const bases: Record<string, string> = {
      'MSSymbols': 'https://dynamicssmb2.pkgs.visualstudio.com/DynamicsBCPublicFeeds/_packaging/MSSymbols/nuget/v3',
      'AppSourceSymbols': 'https://dynamicssmb2.pkgs.visualstudio.com/DynamicsBCPublicFeeds/_packaging/AppSourceSymbols/nuget/v3',
    };
    for (const [key, base] of Object.entries(bases)) {
      if (feedUrl.includes(key)) {
        return {
          searchQueryService: `${base}/query2/`,
          registrationsBaseUrl: `${base}/registrations2/`,
          packageBaseAddress: `${base}/flat2/`,
          timestamp: Date.now(),
        };
      }
    }
    return null;
  }

  /** Persist endpoint cache to VS Code globalState for cross-session reuse */
  private persistEndpoints(): void {
    if (!this.persistentCache) { return; }
    const obj: Record<string, CachedEndpoints> = {};
    for (const [k, v] of this.endpointCache) { obj[k] = v; }
    this.persistentCache.update('nuget.endpoints', obj);
  }

  /** Persist registration cache to VS Code globalState */
  private persistRegistrations(): void {
    if (!this.persistentCache) { return; }
    const obj: Record<string, { data: NuGetRegistrationIndex; timestamp: number }> = {};
    for (const [k, v] of this.registrationCache) { obj[k] = v; }
    this.persistentCache.update('nuget.registrations', obj);
  }

  /** Debounced write — coalesces rapid back-to-back calls into a single disk write after 3 s. */
  private persistSearchCache(): void {
    if (this.persistTimer) { clearTimeout(this.persistTimer); }
    this.persistTimer = setTimeout(() => {
      this.persistTimer = undefined;
      this.flushSearchCacheToDisk();
    }, 3_000);
  }

  private flushSearchCacheToDisk(): void {
    if (!this.diskCachePath) { return; }
    const entries = [...this.searchCache.entries()]
      .sort((a, b) => b[1].timestamp - a[1].timestamp)
      .slice(0, 60);
    const obj: Record<string, { data: NuGetSearchResponse; timestamp: number }> = {};
    for (const [k, v] of entries) {
      // Strip versions[] before writing: ~90KB/package × 41 packages would be 82 MB.
      // In-memory cache retains full versions for fast-path filtering within this session.
      const stripped = v.data.data.map(p => ({ ...p, versions: [] as typeof p.versions }));
      obj[k] = { data: { totalHits: v.data.totalHits, data: stripped }, timestamp: v.timestamp };
    }
    fs.writeFile(this.diskCachePath!, JSON.stringify({ entries: obj }), 'utf8', err => {
      if (err) { log(`[cache] Disk cache write error: ${err}`); }
    });
  }

  /**
   * Stale-while-revalidate search across all feeds.
   * Returns stale cached data immediately (if available), plus a promise that
   * resolves with fresh data from the network. Caller can show cached results
   * first, then update the UI when fresh data arrives.
   */
  searchAllFeedsSWR(
    query: string, skip: number, take: number,
    prerelease: boolean, country?: string, bcVersion?: string,
  ): { cached: NuGetSearchResponse | null; fresh: Promise<NuGetSearchResponse> } {
    const cacheKey = `allfeeds|${query}|${skip}|${take}|${prerelease}|${country ?? ''}|${bcVersion ?? ''}`;
    const entry = this.searchCache.get(cacheKey);
    const cachedData = entry ? entry.data : null;
    const isStale = !entry || (Date.now() - entry.timestamp > CACHE_TTL_MS);

    const freshPromise = (async (): Promise<NuGetSearchResponse> => {
      // If cache is still fresh, just return it without a network call
      if (!isStale && cachedData) { return cachedData; }
      const result = await this.searchAllFeeds(query, skip, take, prerelease, country, bcVersion);
      // Cache the merged result under the SWR key
      this.searchCache.set(cacheKey, { data: result, timestamp: Date.now() });
      this.persistSearchCache();
      return result;
    })();

    return { cached: cachedData, fresh: freshPromise };
  }

  /**
   * Stale-while-revalidate search for a single feed.
   * Same pattern as searchAllFeedsSWR but targets the currently active feed.
   */
  searchFeedSWR(
    query: string, skip: number, take: number,
    prerelease: boolean, country?: string, bcVersion?: string,
  ): { cached: NuGetSearchResponse | null; fresh: Promise<NuGetSearchResponse> } {
    const feed = this.currentFeed;
    const cacheKey = `${feed.id}|${query}|${skip}|${take}|${prerelease}|${country ?? ''}|${bcVersion ?? ''}`;
    const entry = this.searchCache.get(cacheKey);
    const cachedData = entry ? entry.data : null;
    const isStale = !entry || (Date.now() - entry.timestamp > CACHE_TTL_MS);

    const freshPromise = (async (): Promise<NuGetSearchResponse> => {
      if (!isStale && cachedData) { return cachedData; }
      const result = await this.searchPackages(query, skip, take, prerelease, country, bcVersion);
      // Cache the result under the SWR key so repeat visits show cached data instantly
      this.searchCache.set(cacheKey, { data: result, timestamp: Date.now() });
      this.persistSearchCache();
      return result;
    })();

    return { cached: cachedData, fresh: freshPromise };
  }

  // Search

  /**
   * Resolve core symbol packages by walking the NuGet dependency tree.
   * Starts from Microsoft.Application.symbols (the root) and recursively
   * discovers all dependencies via the Registration API - no hardcoded list.
   *
   * If app.json dependencies are provided, those are resolved as additional
   * packages on top of the dynamic tree.
   */
  async resolveCorePackages(
    country?: string,
    bcVersion?: string,
    prerelease: boolean = false,
    appJsonDeps?: Array<{ id: string; name: string; publisher: string; version: string }>,
    platformVersion?: string,
    applicationVersion?: string,
  ): Promise<Array<{ id: string; version: string }>> {
    const endpoints = await this.discoverEndpoints();
    const isW1 = !country || country === 'all' || country === 'w1';
    const countryUpper = (!isW1 && country) ? country.toUpperCase() : undefined;

    // Build the root package ID
    const rootId = countryUpper
      ? `Microsoft.Application.${countryUpper}.symbols`
      : 'Microsoft.Application.symbols';

    // Recursively walk the dependency tree from the root
    const resolved = new Map<string, string>(); // packageId -> version
    const inFlight = new Set<string>();
    try {
      await this.resolveDepTree(endpoints.registrationsBaseUrl, rootId, bcVersion, resolved, inFlight, true);
    } catch (err) {
      // Root fetch failed - log but continue (app.json deps may still resolve below)
      log(`Root tree walk failed: ${err instanceof Error ? err.message : String(err)}`);
    }

    // Also resolve app.json dependencies that aren't already in the tree
    if (appJsonDeps && appJsonDeps.length > 0) {
      const extraPromises: Promise<void>[] = [];
      for (const dep of appJsonDeps) {
        // Build NuGet package ID from app.json dependency
        const cleanName = dep.name.replace(/\s+/g, '');
        const baseName = countryUpper
          ? `${dep.publisher}.${cleanName}.${countryUpper}.symbols`
          : `${dep.publisher}.${cleanName}.symbols`;
        // Also try with GUID suffix (more common pattern)
        const withGuid = `${baseName}.${dep.id}`;

        // Skip if already resolved by the tree walk
        const alreadyResolved = resolved.has(baseName.toLowerCase())
          || resolved.has(withGuid.toLowerCase())
          || [...resolved.keys()].some(k => k.includes(dep.id.toLowerCase()));
        if (!alreadyResolved) {
          // Try with GUID first (more specific), fall back to without
          extraPromises.push(
            this.resolveDepTree(endpoints.registrationsBaseUrl, withGuid, bcVersion, resolved, inFlight)
              .catch(() =>
                this.resolveDepTree(endpoints.registrationsBaseUrl, baseName, bcVersion, resolved, inFlight)
              )
              .catch(() => { /* not found - skip silently */ })
          );
        }
      }
      await Promise.all(extraPromises);
    }

    // Guarantee root Application is always included - use flat container API as fallback
    const hasRoot = resolved.has(rootId.toLowerCase());
    if (!hasRoot) {
      log(`Root ${rootId} missing - resolving via flat container fallback`);
      const fallbackVersion = await this.resolveVersionViaFlatContainer(
        endpoints.packageBaseAddress, rootId, bcVersion,
      );
      if (fallbackVersion) {
        resolved.set(rootId.toLowerCase(), fallbackVersion);
        log(`Root ${rootId} resolved via flat container: ${fallbackVersion}`);
      } else {
        log(`Root ${rootId} could not be resolved by any method`);
      }
    }

    log(`resolveCorePackages: ${resolved.size} packages resolved`);
    this.persistRegistrations(); // Batch: persist once after full tree is resolved
    return [...resolved.entries()].map(([id, version]) => ({ id, version }));
  }

  /**
   * Fallback version resolution using the flat container (PackageBaseAddress) API.
   * Uses a different endpoint than Registration, so it may succeed when registration fails.
   * Returns the latest version matching bcVersion, or undefined.
   */
  private async resolveVersionViaFlatContainer(
    packageBaseAddress: string,
    packageId: string,
    bcVersion?: string,
  ): Promise<string | undefined> {
    const versions = await this.fetchVersionList(packageBaseAddress, packageId);
    if (versions.length === 0) { return undefined; }
    if (bcVersion && bcVersion !== 'latest') {
      const prefix = bcVersion + '.';
      const matching = versions.filter(v => v.startsWith(prefix));
      return matching.length > 0 ? matching[matching.length - 1] : undefined;
    }
    return versions[versions.length - 1];
  }

  /**
   * Fetch the complete published version list for a package from the flat container.
   * Results are cached in-memory for the duration of the session (versions are immutable once published).
   */
  private async fetchVersionList(packageBaseAddress: string, packageId: string): Promise<string[]> {
    const key = packageId.toLowerCase();
    const entry = this.versionListCache.get(key);
    if (entry && Date.now() - entry.timestamp < CACHE_TTL_MS) { return entry.versions; }
    try {
      const url = `${packageBaseAddress}${key}/index.json`;
      const data = await this.httpGetJson<{ versions: string[] }>(url);
      const versions = data.versions ?? [];
      this.versionListCache.set(key, { versions, timestamp: Date.now() });
      return versions;
    } catch (err) {
      log(`fetchVersionList failed for ${packageId}: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }

  /**
   * Recursively resolves a package and its NuGet dependencies via the Registration API.
   * Populates `resolved` map with { packageId -> version } for all discovered packages.
   */
  private async resolveDepTree(
    registrationsBaseUrl: string,
    packageId: string,
    bcVersion: string | undefined,
    resolved: Map<string, string>,
    inFlight: Set<string>,
    isRoot: boolean = false,
    depth: number = 0,
  ): Promise<void> {
    const key = packageId.toLowerCase();
    // Skip if already resolved or currently being fetched by another branch
    if (resolved.has(key) || inFlight.has(key)) { return; }
    if (depth > 20) {
      log(`resolveDepTree: depth limit reached for ${packageId}`);
      return;
    }
    inFlight.add(key);

    const regUrl = `${registrationsBaseUrl}${packageId.toLowerCase()}/index.json`;

    // Check registration cache first
    let index: NuGetRegistrationIndex;
    const cachedReg = this.registrationCache.get(regUrl);
    if (cachedReg && Date.now() - cachedReg.timestamp < CACHE_TTL_MS) {
      index = cachedReg.data;
    } else {
      try {
        index = await this.httpGetJson<NuGetRegistrationIndex>(regUrl);
        this.registrationCache.set(regUrl, { data: index, timestamp: Date.now() });
        this.evictOldestIfNeeded(this.registrationCache, CACHE_MAX_REGISTRATION_ENTRIES);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        log(`resolveDepTree: failed to fetch ${packageId} - ${msg}`);
        if (isRoot) {
          throw new Error(`Failed to fetch root package "${packageId}": ${msg}`);
        }
        return;
      }
    }

    if (!index.items || index.items.length === 0) {
      log(`resolveDepTree: no registration pages for ${packageId}`);
      return;
    }

    // Find the right version entry
    const entry = await this.findVersionEntry(index, bcVersion, registrationsBaseUrl);
    if (!entry) {
      log(`resolveDepTree: no v${bcVersion ?? 'latest'} entry for ${packageId}`);
      return;
    }

    // Record this package (lowercase key for consistent O(1) lookups)
    resolved.set(entry.catalogEntry.id.toLowerCase(), entry.catalogEntry.version);
    log(`resolveDepTree: resolved ${entry.catalogEntry.id} @ ${entry.catalogEntry.version}`);

    // Recurse into dependencies
    const deps = entry.catalogEntry.dependencyGroups?.[0]?.dependencies ?? [];
    const childPromises = deps.map(dep =>
      this.resolveDepTree(registrationsBaseUrl, dep.id, bcVersion, resolved, inFlight, false, depth + 1)
    );
    await Promise.all(childPromises);
  }

  /**
   * Finds the best matching version leaf from a registration index.
   * If bcVersion is specified (e.g. "26"), finds the latest version starting with "26.".
   * Otherwise returns the absolute latest version.
   */
  private async findVersionEntry(
    index: NuGetRegistrationIndex,
    bcVersion: string | undefined,
    registrationsBaseUrl: string,
  ): Promise<NuGetRegistrationLeaf | undefined> {
    // Collect inlined leaves immediately; fetch non-inlined pages in parallel
    const inlinedLeaves = index.items
      .filter(p => p.items && p.items.length > 0)
      .flatMap(p => p.items!);

    const nonInlinedIds = index.items
      .filter(p => !(p.items && p.items.length > 0) && p['@id'])
      .map(p => p['@id'] as string);

    const fetchedResults = await Promise.allSettled(
      nonInlinedIds.map(id => this.httpGetJson<NuGetRegistrationPage>(id))
    );
    const fetchedLeaves = fetchedResults
      .filter((r): r is PromiseFulfilledResult<NuGetRegistrationPage> => r.status === 'fulfilled')
      .flatMap(r => r.value.items ?? []);

    const allLeaves = [...inlinedLeaves, ...fetchedLeaves];

    if (allLeaves.length === 0) { return undefined; }

    if (bcVersion && bcVersion !== 'latest') {
      // Find the latest version matching the major version
      const prefix = bcVersion + '.';
      const matching = allLeaves.filter(l =>
        l.catalogEntry.version.startsWith(prefix)
      );
      if (matching.length > 0) {
        // Sort descending by version and return the highest match
        matching.sort((a, b) => {
          const va = a.catalogEntry.version.split('.').map(Number);
          const vb = b.catalogEntry.version.split('.').map(Number);
          for (let i = 0; i < Math.max(va.length, vb.length); i++) {
            const diff = (vb[i] || 0) - (va[i] || 0);
            if (diff !== 0) { return diff; }
          }
          return 0;
        });
        return matching[0]; // highest matching version
      }
      // No exact major match - return undefined
      return undefined;
    }

    // Sort by version descending (defense against out-of-order or skipped pages)
    allLeaves.sort((a, b) => {
      const va = a.catalogEntry.version.split('.').map(Number);
      const vb = b.catalogEntry.version.split('.').map(Number);
      for (let i = 0; i < Math.max(va.length, vb.length); i++) {
        const diff = (vb[i] || 0) - (va[i] || 0);
        if (diff !== 0) { return diff; }
      }
      return 0;
    });
    return allLeaves[0]; // highest version
  }

  async searchPackages(
    query: string,
    skip: number = 0,
    take: number = 20,
    prerelease: boolean = false,
    country?: string,
    bcVersion?: string
  ): Promise<NuGetSearchResponse> {
    const feed = this.currentFeed;
    const cacheKey = `${feed.id}|${query}|${skip}|${take}|${prerelease}|${country ?? ''}|${bcVersion ?? ''}`;
    const cached = this.searchCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
    }

    const endpoints = await this.discoverEndpoints();

    let searchQuery = query.trim();

    if (feed.isBCDedicated) {
      const isW1 = country === 'w1';
      const isAll = !country || country === 'all';
      const isSpecificCountry = !isW1 && !isAll && !!country;
      const countryUpper = country ? country.toUpperCase() : '';

      // For targeted browse (no query + W1 or specific country), use a shared cache
      // so pagination (skip/take) works against the full result set
      const browseCacheKey = `browse|${feed.id}|${prerelease}|${country ?? ''}|${bcVersion ?? ''}`;

      let data: NuGetSearchResult[];

      if ((isW1 || isSpecificCountry) && !searchQuery) {
        // Check if we already have the full browse results cached
        const cached = this.searchCache.get(browseCacheKey);
        if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
          const allData = cached.data.data;
          const page = allData.slice(skip, skip + take);
          const result = { totalHits: allData.length, data: page };
          // Also populate the regular cache key so SWR can show cached data instantly
          this.searchCache.set(cacheKey, { data: result, timestamp: cached.timestamp });
          return result;
        }

        // Fast path: version-specific browse can be derived from the Latest browse cache
        // without any network calls. When user switches BC version, this turns what was
        // a full re-fetch (~500ms) into an instant in-memory filter (<1ms).
        if (bcVersion && bcVersion !== 'latest') {
          const latestKey = `browse|${feed.id}|${prerelease}|${country ?? ''}|`;
          const latestCached = this.searchCache.get(latestKey);
          if (latestCached && Date.now() - latestCached.timestamp < CACHE_TTL_MS) {
            // Only use the fast path when versions arrays are populated (in-memory, from network).
            // Disk-restored cache has versions stripped; falling through to fetchTargetedPackages
            // gets fresh data with complete version lists, making hasMatchingVersion reliable.
            const hasVersionData = latestCached.data.data.some(p => p.versions && p.versions.length > 0);
            if (hasVersionData) {
              let filtered = latestCached.data.data
                .filter(pkg => this.hasMatchingVersion(pkg, bcVersion))
                .map(pkg => {
                  const match = this.bestVersionMatch(pkg, bcVersion);
                  return match ? { ...pkg, version: match } : pkg;
                });
              filtered = this.sortCoreFirst(filtered);
              this.searchCache.set(browseCacheKey, {
                data: { totalHits: filtered.length, data: filtered },
                timestamp: Date.now(),
              });
              this.persistSearchCache();
              log(`[searchPackages] BC${bcVersion} derived from Latest cache: ${filtered.length} pkgs`);
              return { totalHits: filtered.length, data: filtered.slice(skip, skip + take) };
            }
          }
        }

        // Fetch all matching packages via parallel targeted queries
        data = await this.fetchTargetedPackages(
          endpoints.searchQueryService, prerelease, isW1 ? undefined : countryUpper,
        );

        // Filter by BC major version if specified.
        // The versions array in search results is complete; hasMatchingVersion is reliable.
        if (bcVersion && bcVersion !== 'latest') {
          data = data
            .filter(pkg => this.hasMatchingVersion(pkg, bcVersion))
            .map(pkg => {
              const match = this.bestVersionMatch(pkg, bcVersion);
              return match ? { ...pkg, version: match } : pkg;
            });
        }

        // Sort: core packages first, then alphabetically
        data = this.sortCoreFirst(data);

        // Cache the FULL result set
        this.searchCache.set(browseCacheKey, {
          data: { totalHits: data.length, data },
          timestamp: Date.now(),
        });
        this.persistSearchCache();

        // Return the requested page (also cached under regular key by SWR layer)
        return { totalHits: data.length, data: data.slice(skip, skip + take) };

      } else if (isSpecificCountry && searchQuery) {
        const countryQuery = `${searchQuery} ${countryUpper}`;
        const params = new URLSearchParams({
          q: countryQuery, skip: skip.toString(),
          take: Math.max(take * 5, 100).toString(),
          prerelease: prerelease.toString(), semVerLevel: '2.0.0',
        });
        const raw = await this.httpGetJson<NuGetSearchResponse>(
          `${endpoints.searchQueryService}?${params.toString()}`,
        );
        data = raw.data.filter(pkg => this.getCountryFromId(pkg.id) === countryUpper);
      } else if (isW1 && searchQuery) {
        const params = new URLSearchParams({
          q: searchQuery, skip: skip.toString(),
          take: Math.max(take * 5, 100).toString(),
          prerelease: prerelease.toString(), semVerLevel: '2.0.0',
        });
        const raw = await this.httpGetJson<NuGetSearchResponse>(
          `${endpoints.searchQueryService}?${params.toString()}`,
        );
        data = raw.data.filter(pkg => !this.hasCountryInId(pkg.id));
      } else {
        // "All countries" - oversample when searching so ranked results are not truncated by a small take
        const sampleSize = searchQuery ? Math.max(take * 5, 100) : take;
        const params = new URLSearchParams({
          q: searchQuery, skip: skip.toString(), take: sampleSize.toString(),
          prerelease: prerelease.toString(), semVerLevel: '2.0.0',
        });
        const raw = await this.httpGetJson<NuGetSearchResponse>(
          `${endpoints.searchQueryService}?${params.toString()}`,
        );
        data = raw.data;
      }

      // Filter by BC major version if specified.
      // The versions array in search results is complete; hasMatchingVersion is reliable.
      if (bcVersion && bcVersion !== 'latest') {
        data = data
          .filter(pkg => this.hasMatchingVersion(pkg, bcVersion))
          .map(pkg => {
            const match = this.bestVersionMatch(pkg, bcVersion);
            return match ? { ...pkg, version: match } : pkg;
          });
      }

      // Sort: core packages first, then alphabetically
      data = this.sortCoreFirst(data);

      const response: NuGetSearchResponse = {
        totalHits: data.length,
        data: data.slice(0, take),
      };

      this.searchCache.set(cacheKey, { data: response, timestamp: Date.now() });
      this.persistSearchCache();
      return response;
    }

    // nuget.org - scope to BC packages using owner filter + post-filter
    const queryLower = searchQuery.toLowerCase();
    const alreadyScoped = BC_PACKAGE_PREFIXES.some(p => queryLower.startsWith(p))
      || queryLower.includes('businesscentral')
      || queryLower.includes('dynamics');

    if (!alreadyScoped && searchQuery.length > 0) {
      searchQuery = `owner:DynamicsBusinessCentral ${searchQuery}`;
    } else if (searchQuery.length === 0) {
      searchQuery = 'owner:DynamicsBusinessCentral';
    }

    if (country && country !== 'all') {
      searchQuery = `${searchQuery} ${country}`.trim();
    }

    const oversample = take * 3;
    const params = new URLSearchParams({
      q: searchQuery,
      skip: skip.toString(),
      take: oversample.toString(),
      prerelease: prerelease.toString(),
      semVerLevel: '2.0.0',
    });

    const url = `${endpoints.searchQueryService}?${params.toString()}`;
    const raw = await this.httpGetJson<NuGetSearchResponse>(url);

    // Post-filter for BC packages
    let filtered = raw.data.filter(pkg => this.isBCPackage(pkg));

    // Apply BC version filter
    if (bcVersion && bcVersion !== 'latest') {
      filtered = filtered.filter(pkg => this.hasMatchingVersion(pkg, bcVersion));
      for (const pkg of filtered) {
        const match = this.bestVersionMatch(pkg, bcVersion);
        if (match) { pkg.version = match; }
      }
    }

    const response: NuGetSearchResponse = {
      totalHits: filtered.length,
      data: filtered.slice(0, take),
    };

    this.searchCache.set(cacheKey, { data: response, timestamp: Date.now() });
    this.persistSearchCache();
    return response;
  }

  // Package Versions

  /** Fetch all registration leaves for a package, loading pages in parallel. */
  private async fetchAllLeaves(
    packageId: string,
  ): Promise<{ registration: { items: Array<{ items?: NuGetRegistrationLeaf[]; '@id': string }> }; allLeaves: NuGetRegistrationLeaf[] }> {
    const endpoints = await this.discoverEndpoints();
    const url = `${endpoints.registrationsBaseUrl}${packageId.toLowerCase()}/index.json`;
    const registration = await this.httpGetJson<{ items: Array<{ items?: NuGetRegistrationLeaf[]; '@id': string }> }>(url);

    // Fetch non-inlined pages in parallel
    const leafArrays = await Promise.all(
      registration.items.map(async (page) => {
        if (page.items && page.items.length > 0) { return page.items; }
        if (page['@id']) {
          try {
            const pageData = await this.httpGetJson<{ items: NuGetRegistrationLeaf[] }>(page['@id']);
            return pageData.items ?? [];
          } catch { return []; }
        }
        return [];
      })
    );
    return { registration, allLeaves: leafArrays.flat() };
  }

  /**
   * Sort registration leaves by published date descending (newest first).
   * Excludes unlisted (yanked) entries. Falls back to version comparison for ties
   * or when published date is absent.
   */
  private sortLeavesByDateDesc(leaves: NuGetRegistrationLeaf[]): NuGetRegistrationLeaf[] {
    return leaves
      .filter(l => l.catalogEntry.listed !== false)
      .sort((a, b) => {
        const da = a.catalogEntry.published ? Date.parse(a.catalogEntry.published) : 0;
        const db = b.catalogEntry.published ? Date.parse(b.catalogEntry.published) : 0;
        if (db !== da) { return db - da; }
        return compareVersions(b.catalogEntry.version, a.catalogEntry.version);
      });
  }

  /**
   * Returns the highest-versioned listed leaf - used as the canonical "latest" entry
   * for the package detail header. Sorting by version is more reliable than relying
   * on registration page order, which reflects insertion order, not version order.
   */
  private findLatestLeaf(leaves: NuGetRegistrationLeaf[]): NuGetRegistrationLeaf | undefined {
    const listed = leaves.filter(l => l.catalogEntry.listed !== false);
    if (listed.length === 0) { return undefined; }
    return listed.reduce((best, curr) =>
      compareVersions(curr.catalogEntry.version, best.catalogEntry.version) > 0 ? curr : best
    );
  }

  async getPackageVersions(packageId: string): Promise<PackageVersionEntry[]> {
    try {
      const { allLeaves } = await this.fetchAllLeaves(packageId);
      return this.sortLeavesByDateDesc(allLeaves).map(leaf => ({
        version: leaf.catalogEntry.version,
        downloads: 0,
        published: leaf.catalogEntry.published,
      }));
    } catch {
      return [];
    }
  }

  // Package Detail

  async getPackageDetail(
    packageId: string,
    installedDeps: string[] = []
  ): Promise<PackageDetail | null> {
    try {
      // Single fetch - extract both latest entry AND all versions from the same data
      const { allLeaves } = await this.fetchAllLeaves(packageId);
      if (allLeaves.length === 0) { return null; }

      const latestLeaf = this.findLatestLeaf(allLeaves);
      if (!latestLeaf) { return null; }
      const entry = latestLeaf.catalogEntry;

      const versions: PackageVersionEntry[] = this.sortLeavesByDateDesc(allLeaves).map(leaf => ({
        version: leaf.catalogEntry.version,
        downloads: 0,
        published: leaf.catalogEntry.published,
      }));

      return {
        id: entry.id,
        title: entry.title || entry.id,
        version: entry.version,
        description: entry.description || '',
        summary: entry.summary,
        authors: entry.authors ? entry.authors.split(',').map(a => a.trim()) : [],
        iconUrl: entry.iconUrl,
        projectUrl: entry.projectUrl,
        licenseUrl: entry.licenseUrl,
        licenseExpression: entry.licenseExpression,
        tags: entry.tags || [],
        totalDownloads: 0,
        verified: false,
        published: entry.published,
        versions,
        dependencies: entry.dependencyGroups || [],
        countryCode: this.extractCountryCode(entry.id),
        isInstalled: installedDeps.some(d => d.toLowerCase() === packageId.toLowerCase()),
      };
    } catch {
      return null;
    }
  }

  // Download URL

  getDownloadUrl(packageId: string, version: string): string {
    const lowerPkgId = packageId.toLowerCase();
    const lowerVersion = version.toLowerCase();

    if (this.currentFeed.isBCDedicated) {
      // Azure DevOps flat container - use the discovered packageBaseAddress
      const cached = this.endpointCache.get(this.currentFeed.url);
      if (cached) {
        return `${cached.packageBaseAddress}${lowerPkgId}/${lowerVersion}/${lowerPkgId}.${lowerVersion}.nupkg`;
      }
    }

    // Fallback / nuget.org
    return `https://api.nuget.org/v3-flatcontainer/${lowerPkgId}/${lowerVersion}/${lowerPkgId}.${lowerVersion}.nupkg`;
  }

  // Helpers

  mapSearchResultToSummary(
    result: NuGetSearchResult,
    installedDeps: string[] = [],
    appJsonDepGuids: string[] = [],
    hasPlatformDep: boolean = false,
    hasApplicationDep: boolean = false,
  ): PackageSummary {
    // Check if this package matches an app.json dependency by GUID
    const lower = result.id.toLowerCase();
    let isRecommended = false;

    if (appJsonDepGuids.length > 0 || hasPlatformDep || hasApplicationDep) {
      // Match by GUID embedded in the NuGet package ID
      for (const guid of appJsonDepGuids) {
        if (lower.includes(guid.toLowerCase())) {
          isRecommended = true;
          break;
        }
      }
      // Platform and Application don't have GUIDs in their IDs - match by name
      if (!isRecommended && hasPlatformDep && lower.startsWith('microsoft.platform.')) {
        isRecommended = true;
      }
      if (!isRecommended && hasApplicationDep && lower.startsWith('microsoft.application.')) {
        isRecommended = true;
      }
    }

    return {
      id: result.id,
      title: result.title || result.id,
      version: result.version,
      description: result.description || '',
      authors: result.authors || [],
      iconUrl: result.iconUrl,
      totalDownloads: result.totalDownloads,
      verified: result.verified,
      tags: result.tags || [],
      countryCode: this.extractCountryCode(result.id),
      isInstalled: installedDeps.some(d => d.toLowerCase() === result.id.toLowerCase()),
      isRecommended,
    };
  }

  /** Check if a search result has any version matching the BC major version */
  private hasMatchingVersion(pkg: NuGetSearchResult, bcMajor: string): boolean {
    if (pkg.versions && pkg.versions.length > 0) {
      return pkg.versions.some(v => v.version.startsWith(`${bcMajor}.`));
    }
    return pkg.version.startsWith(`${bcMajor}.`);
  }

  /** Get the latest version that matches a BC major version */
  private bestVersionMatch(pkg: NuGetSearchResult, bcMajor: string): string | undefined {
    if (!pkg.versions || pkg.versions.length === 0) {
      return pkg.version.startsWith(`${bcMajor}.`) ? pkg.version : undefined;
    }
    const matches = pkg.versions.filter(v => v.version.startsWith(`${bcMajor}.`));
    return matches.length > 0 ? matches[matches.length - 1].version : undefined;
  }

  /** Check if a package ID contains a 2-letter country code segment */
  private hasCountryInId(packageId: string): boolean {
    return this.getCountryFromId(packageId) !== undefined;
  }

  /** Extract the 2-letter country code from a package ID, or undefined if none */
  private getCountryFromId(packageId: string): string | undefined {
    const parts = packageId.split('.');
    // Country code is typically the 3rd segment: Microsoft.Application.US.symbols
    for (let i = 2; i < parts.length - 1; i++) {
      if (parts[i].length === 2 && /^[A-Z]{2}$/i.test(parts[i])) {
        return parts[i].toUpperCase();
      }
    }
    return undefined;
  }

  /** Well-known core package base names, used only for sorting (not discovery). */
  private static readonly CORE_SORT_NAMES = new Set([
    'microsoft.application',
    'microsoft.baseapplication',
    'microsoft.platform',
    'microsoft.systemapplication',
    'microsoft.businessfoundation',
    'microsoft.system',
  ]);

  /** Sort packages with core BC packages first */
  private sortCoreFirst(data: NuGetSearchResult[]): NuGetSearchResult[] {
    return data.sort((a, b) => {
      const aCoreIdx = this.coreIndex(a.id);
      const bCoreIdx = this.coreIndex(b.id);
      if (aCoreIdx !== bCoreIdx) { return aCoreIdx - bCoreIdx; }
      // Within non-core: newer BC major versions first (BC28 before BC27 before BC26),
      // then alphabetical. This prevents older stale packages from being buried mid-list.
      if (aCoreIdx === 1) {
        const aMajor = parseInt(a.version.split('.')[0], 10);
        const bMajor = parseInt(b.version.split('.')[0], 10);
        if (!isNaN(aMajor) && !isNaN(bMajor) && aMajor !== bMajor) {
          return bMajor - aMajor; // higher major first
        }
      }
      return a.id.localeCompare(b.id);
    });
  }

  private coreIndex(id: string): number {
    const lower = id.toLowerCase();
    const parts = lower.split('.');
    const prefix = parts.length >= 2 ? `${parts[0]}.${parts[1]}` : lower;
    if (NuGetService.CORE_SORT_NAMES.has(prefix)) { return 0; }
    return 1;
  }

  private extractCountryCode(packageId: string): string | undefined {
    // Reuse the same logic as getCountryFromId to ensure consistency
    const upper = this.getCountryFromId(packageId);
    return upper ? upper.toLowerCase() : undefined;
  }

  clearCache(): void {
    this.searchCache.clear();
    this.endpointCache.clear();
    this.registrationCache.clear();
    this.w1CatalogNames = null;
    if (this.persistentCache) {
      this.persistentCache.update('nuget.endpoints', undefined);
      this.persistentCache.update('nuget.registrations', undefined);
      this.persistentCache.update(W1_CATALOG_KEY, undefined);
    }
    if (this.diskCachePath) {
      try { fs.unlinkSync(this.diskCachePath); } catch { /* file may not exist */ }
    }
  }

  dispose(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.flushSearchCacheToDisk();  // flush any pending writes before shutdown
    }
    keepAliveAgent.destroy();
  }

  private evictOldestIfNeeded<V extends { timestamp: number }>(
    cache: Map<string, V>,
    maxSize: number,
  ): void {
    if (cache.size <= maxSize) { return; }
    const oldest = [...cache.entries()]
      .sort((a, b) => a[1].timestamp - b[1].timestamp)
      .slice(0, cache.size - maxSize);
    for (const [key] of oldest) { cache.delete(key); }
  }

  /**
   * Extract base package name from a symbols package ID.
   * "Microsoft.ShopifyConnector.symbols.ec255f57-..." → "Microsoft.ShopifyConnector"
   * Returns null if ".symbols" is not present.
   */
  private extractPackageBaseName(packageId: string): string | null {
    const idx = packageId.indexOf('.symbols');
    if (idx === -1) { return null; }
    return packageId.substring(0, idx);
  }

  /**
   * Returns the current W1 catalog names (auto-discovered), or the bootstrap seed
   * when the catalog has not been built yet this session.
   */
  private getW1PackageNames(): string[] {
    return this.w1CatalogNames ?? W1_BOOTSTRAP_SEED;
  }

  /**
   * Background W1 catalog discovery — runs once per 24h on extension activation.
   * Fires 26 parallel letter-prefix queries (q=Microsoft.A … q=Microsoft.Z) with
   * adaptive pagination: letters that return a full page of 50 fire additional pages
   * sequentially until a short page arrives, with a 50 ms delay between pages.
   *
   * On completion, updates the in-memory catalog and persists to globalState.
   * Never throws — individual letter failures are silently skipped via Promise.allSettled.
   */
  private async refreshW1Catalog(): Promise<void> {
    // If catalog is still fresh, ensure in-memory field is populated and return
    if (this.persistentCache) {
      const stored = this.persistentCache.get<W1Catalog>(W1_CATALOG_KEY);
      if (stored && stored.names.length > 0 && Date.now() - stored.timestamp < W1_CATALOG_TTL_MS) {
        if (!this.w1CatalogNames) {
          this.w1CatalogNames = stored.names;
        }
        return;
      }
    }

    const t0 = Date.now();
    let endpoints: Awaited<ReturnType<typeof this.discoverEndpoints>>;
    try {
      endpoints = await this.discoverEndpoints();
    } catch {
      return; // Can't reach the feed - skip silently
    }
    const searchBaseUrl = endpoints.searchQueryService;
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

    const letterResults = await Promise.allSettled(
      letters.map(async (letter) => {
        const names: string[] = [];
        let skip = 0;
        const take = 50;

        while (true) {
          const params = new URLSearchParams({
            q: `Microsoft.${letter}`,
            skip: skip.toString(),
            take: take.toString(),
            prerelease: 'false',
            semVerLevel: '2.0.0',
          });

          let page: NuGetSearchResponse;
          try {
            page = await this.httpGetJson<NuGetSearchResponse>(
              `${searchBaseUrl}?${params.toString()}`,
            );
          } catch {
            break; // letter query failed - stop paginating this letter
          }

          for (const pkg of page.data) {
            if (this.getCountryFromId(pkg.id) !== undefined) { continue; }
            if (!pkg.id.includes('.symbols')) { continue; }
            const baseName = this.extractPackageBaseName(pkg.id);
            if (baseName) { names.push(baseName); }
          }

          // Page was not full - no more results for this letter
          if (page.data.length < take) { break; }

          skip += take;
          // Small delay between additional pages to avoid hammering the API
          await new Promise(r => setTimeout(r, 50));
        }

        return names;
      }),
    );

    // Merge results, deduplicating by lowercase key
    const seen = new Set<string>();
    const allNames: string[] = [];
    for (const result of letterResults) {
      if (result.status !== 'fulfilled') { continue; }
      for (const name of result.value) {
        const lower = name.toLowerCase();
        if (!seen.has(lower)) {
          seen.add(lower);
          allNames.push(name);
        }
      }
    }

    const ms = Date.now() - t0;
    log(`[catalog] Discovered ${allNames.length} W1 packages in ${ms}ms`);

    // Update in-memory catalog and persist
    this.w1CatalogNames = allNames;
    if (this.persistentCache) {
      const catalog: W1Catalog = { names: allNames, timestamp: Date.now() };
      this.persistentCache.update(W1_CATALOG_KEY, catalog);
    }
  }

  /**
   * Get the latest available version for a specific package ID.
   * Uses the flat container API for speed.
   */
  async getLatestVersionForPackage(packageId: string, feedUrl?: string): Promise<string | undefined> {
    try {
      const endpoints = await this.discoverEndpoints(feedUrl);
      const url = `${endpoints.packageBaseAddress}${packageId.toLowerCase()}/index.json`;
      const data = await this.httpGetJson<{ versions: string[] }>(url);
      if (!data.versions || data.versions.length === 0) { return undefined; }
      return data.versions[data.versions.length - 1];
    } catch {
      return undefined;
    }
  }

  /**
   * Search across ALL default feeds and merge results.
   * Used when feed selector is set to "All Feeds".
   */
  async searchAllFeeds(
    query: string, skip: number, take: number,
    prerelease: boolean, country?: string, bcVersion?: string,
  ): Promise<NuGetSearchResponse> {
    const originalFeed = this.currentFeed;
    const seen = new Set<string>();

    try {
      // Search ALL feeds in parallel instead of sequentially
      const feedResults = await Promise.all(
        BC_DEFAULT_FEEDS.map(async (feed) => {
          // Each parallel branch uses its own feed context via a temporary clone
          const svc = Object.create(this) as NuGetService;
          svc.currentFeed = feed;
          try {
            return await this.searchPackages.call(svc, query, 0, 100, prerelease, country, bcVersion);
          } catch (err) {
            log(`searchAllFeeds: feed ${feed.id} failed - ${err instanceof Error ? err.message : String(err)}`);
            return { data: [], totalHits: 0 } as NuGetSearchResponse;
          }
        })
      );

      const allResults: NuGetSearchResult[] = [];
      for (const response of feedResults) {
        for (const pkg of response.data) {
          if (!seen.has(pkg.id.toLowerCase())) {
            seen.add(pkg.id.toLowerCase());
            allResults.push(pkg);
          }
        }
      }

      const sorted = this.sortCoreFirst(allResults);
      return {
        totalHits: sorted.length,
        data: sorted.slice(skip, skip + take),
      };
    } finally {
      this.currentFeed = originalFeed;
    }
  }

  /**
   * Quick core-only search: fires 5 targeted queries for well-known BC packages.
   * Returns in ~1.5s - used for progressive rendering before full results arrive.
   */
  async searchCoreOnly(
    country?: string, bcVersion?: string, prerelease: boolean = false,
  ): Promise<NuGetSearchResponse> {
    const endpoints = await this.discoverEndpoints();
    const searchBaseUrl = endpoints.searchQueryService;
    const isW1 = !country || country === 'all' || country === 'w1';
    const countryCode = !isW1 ? country!.toUpperCase() : undefined;

    const coreNames = [
      'Microsoft.Application', 'Microsoft.BaseApplication',
      'Microsoft.Platform', 'Microsoft.SystemApplication',
      'Microsoft.BusinessFoundation',
    ];
    const coreQueries = coreNames.map(name =>
      countryCode ? `${name}.${countryCode}.symbols` : `${name}.symbols`,
    );
    const results = await Promise.all(coreQueries.map(q => {
      const params = new URLSearchParams({
        q, skip: '0', take: '10',
        prerelease: prerelease.toString(), semVerLevel: '2.0.0',
      });
      return this.httpGetJson<NuGetSearchResponse>(
        `${searchBaseUrl}?${params.toString()}`,
      ).catch(() => ({ data: [], totalHits: 0 }) as NuGetSearchResponse);
    }));

    const seen = new Set<string>();
    let data: NuGetSearchResult[] = [];
    for (const res of results) {
      for (const pkg of res.data) {
        if (seen.has(pkg.id)) { continue; }
        const pkgCountry = this.getCountryFromId(pkg.id);
        if (countryCode) {
          if (pkgCountry !== countryCode) { continue; }
        } else {
          if (pkgCountry !== undefined) { continue; }
        }
        seen.add(pkg.id);
        data.push(pkg);
      }
    }

    if (bcVersion && bcVersion !== 'latest') {
      data = data.filter(pkg => this.hasMatchingVersion(pkg, bcVersion));
      for (const pkg of data) {
        const match = this.bestVersionMatch(pkg, bcVersion);
        if (match) { pkg.version = match; }
      }
    }

    return { totalHits: data.length, data: this.sortCoreFirst(data) };
  }

  /**
   * Fetch all symbol packages for a specific country (or W1) using parallel pagination.
   * Fires multiple page requests in parallel, filters by country, and accumulates results.
   *
   * Simultaneous calls with identical parameters share a single in-flight Promise so the
   * prewarm and the sidebar's first browse never fire duplicate sets of queries.
   */
  private fetchTargetedPackages(
    searchBaseUrl: string,
    prerelease: boolean,
    countryCode?: string,
  ): Promise<NuGetSearchResult[]> {
    const key = `${searchBaseUrl}|${prerelease}|${countryCode ?? ''}`;
    const existing = this.pendingFetches.get(key);
    if (existing) { return existing; }
    const promise = this.doFetchTargetedPackages(searchBaseUrl, prerelease, countryCode)
      .finally(() => this.pendingFetches.delete(key));
    this.pendingFetches.set(key, promise);
    return promise;
  }

  private async doFetchTargetedPackages(
    searchBaseUrl: string,
    prerelease: boolean,
    countryCode?: string,
  ): Promise<NuGetSearchResult[]> {
    const t0 = Date.now();

    if (countryCode) {
      // Country-specific: 5 core queries + 2 pages of take=50, ALL in parallel
      // Core queries are fast (~1-2s each), pages are slower (~6s each)
      // Total wall-clock: ~6-8s (limited by the slowest page)
      const coreNames = [
        'Microsoft.Application', 'Microsoft.BaseApplication',
        'Microsoft.Platform', 'Microsoft.SystemApplication',
        'Microsoft.BusinessFoundation',
      ];
      const corePromises = coreNames.map(name => {
        const params = new URLSearchParams({
          q: `${name}.${countryCode}.symbols`,
          skip: '0', take: '10',
          prerelease: prerelease.toString(), semVerLevel: '2.0.0',
        });
        return this.httpGetJson<NuGetSearchResponse>(
          `${searchBaseUrl}?${params.toString()}`,
        ).catch(() => ({ data: [], totalHits: 0 }) as NuGetSearchResponse);
      });

      // 2 browse pages to discover non-core country packages
      const pagePromises = [0, 50].map(skip => {
        const params = new URLSearchParams({
          q: `${countryCode}.symbols`,
          skip: skip.toString(), take: '50',
          prerelease: prerelease.toString(), semVerLevel: '2.0.0',
        });
        return this.httpGetJson<NuGetSearchResponse>(
          `${searchBaseUrl}?${params.toString()}`,
        ).catch(() => ({ data: [], totalHits: 0 }) as NuGetSearchResponse);
      });

      const [coreResults, pageResults] = await Promise.all([
        Promise.all(corePromises),
        Promise.all(pagePromises),
      ]);

      const seen = new Set<string>();
      const all: NuGetSearchResult[] = [];
      const addPkg = (pkg: NuGetSearchResult) => {
        if (seen.has(pkg.id)) { return; }
        if (this.getCountryFromId(pkg.id) !== countryCode) { return; }
        seen.add(pkg.id);
        all.push(pkg);
      };
      for (const res of coreResults) { for (const pkg of res.data) { addPkg(pkg); } }
      for (const res of pageResults) { for (const pkg of res.data) { addPkg(pkg); } }

      log(`[fetchTargetedPackages] country=${countryCode} done in ${Date.now() - t0}ms, kept=${all.length}`);
      return all;
    }

    // W1 mode: fire targeted queries for all catalog-discovered W1 packages.
    // Names come from the auto-discovered catalog (refreshed every 24h in background)
    // or from the bootstrap seed on cold start. Both code paths use the same query
    // structure: one targeted query per package, all fired in parallel.
    const allW1Names = this.getW1PackageNames();
    const allTargetedQueries = allW1Names.map(name => `${name}.symbols`);
    const corePromises = allTargetedQueries.map(q => {
      const params = new URLSearchParams({
        q, skip: '0', take: '10',
        prerelease: prerelease.toString(), semVerLevel: '2.0.0',
      });
      return this.httpGetJson<NuGetSearchResponse>(
        `${searchBaseUrl}?${params.toString()}`,
      ).catch(() => ({ data: [], totalHits: 0 }) as NuGetSearchResponse);
    });

    const coreResults = await Promise.all(corePromises);

    const seen = new Set<string>();
    const all: NuGetSearchResult[] = [];
    let skippedCountry = 0;

    const addPkg = (pkg: NuGetSearchResult) => {
      if (seen.has(pkg.id)) { return; }
      const pkgCountry = this.getCountryFromId(pkg.id);
      if (pkgCountry !== undefined) { skippedCountry++; return; }
      seen.add(pkg.id);
      all.push(pkg);
    };

    for (const res of coreResults) {
      for (const pkg of res.data) { addPkg(pkg); }
    }

    // Deduplicate by package base name (strip GUID suffix).
    // Microsoft sometimes re-publishes a package under a new GUID for a new BC generation
    // (e.g. BC17-27 under one GUID, BC28+ under another). Both pass the W1 filter and
    // both appear in the raw results. Keep only the entry with the highest version.
    const baseMap = new Map<string, NuGetSearchResult>();
    for (const pkg of all) {
      const base = this.extractPackageBaseName(pkg.id).toLowerCase();
      const existing = baseMap.get(base);
      if (!existing || compareVersions(pkg.version, existing.version) > 0) {
        baseMap.set(base, pkg);
      }
    }
    const deduped = [...baseMap.values()];

    log(`[fetchTargetedPackages] W1 done in ${Date.now() - t0}ms, kept=${deduped.length} (deduped from ${all.length}), skipped=${skippedCountry}`);
    return deduped;
  }

  // HTTP Client

  private async httpGetJson<T>(url: string, retries = 3): Promise<T> {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await this.httpGetJsonOnce<T>(url);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        const isRetryable = msg.includes('EAI_AGAIN') || msg.includes('ECONNRESET')
          || msg.includes('ETIMEDOUT') || msg.includes('ENOTFOUND')
          || msg.includes('timeout');
        if (isRetryable && attempt < retries) {
          const delay = Math.min(4000, HTTP_RETRY_BASE_MS * (2 ** attempt)) + Math.floor(Math.random() * 250);
          log(`HTTP retry ${attempt + 1}/${retries} for ${url} in ${delay}ms - ${msg}`);
          await new Promise(r => setTimeout(r, delay));
          continue;
        }
        throw err;
      }
    }
    throw new Error(`Failed after ${retries + 1} attempts: ${url}`);
  }

  private httpGetJsonOnce<T>(url: string, redirectsLeft = MAX_REDIRECT_DEPTH): Promise<T> {
    return new Promise((resolve, reject) => {
      const isHttps = url.startsWith('https');
      const client = isHttps ? https : http;
      const options = isHttps
        ? { agent: keepAliveAgent, headers: { 'Accept': 'application/json', 'Accept-Encoding': 'gzip, deflate' } }
        : { headers: { 'Accept': 'application/json', 'Accept-Encoding': 'gzip, deflate' } };
      const request = client.get(url, options, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          if (redirectsLeft <= 0) {
            reject(new Error(`Too many redirects for ${url}`));
            return;
          }
          this.httpGetJsonOnce<T>(res.headers.location, redirectsLeft - 1).then(resolve).catch(reject);
          return;
        }
        if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
          reject(new Error(`HTTP ${res.statusCode} from ${url}`));
          return;
        }

        // Decompress response if needed
        const encoding = (res.headers['content-encoding'] ?? '').toLowerCase();
        let stream: NodeJS.ReadableStream = res;
        if (encoding === 'gzip') {
          const gunzip = zlib.createGunzip();
          res.pipe(gunzip);
          stream = gunzip;
        } else if (encoding === 'deflate') {
          const inflate = zlib.createInflate();
          res.pipe(inflate);
          stream = inflate;
        }

        const chunks: Buffer[] = [];
        stream.on('data', (chunk: Buffer | string) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        stream.on('end', () => {
          try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as T); }
          catch { reject(new Error(`Failed to parse JSON from ${url}`)); }
        });
        stream.on('error', reject);
      });
      request.on('error', reject);
      request.setTimeout(REQUEST_TIMEOUT_MS, () => {
        request.destroy();
        reject(new Error(`Request timeout for ${url}`));
      });
    });
  }

  async downloadBuffer(url: string, retries = 2): Promise<Buffer> {
    // Known BC CDN feeds always support byte-range requests. Use the fast path that
    // eliminates the HEAD probe: the first range response headers carry Content-Range
    // with the total file size, letting us fire all remaining chunks immediately
    // while the first chunk body is still downloading.
    if (KNOWN_BC_CDN_HOSTS.some(h => url.includes(h))) {
      try {
        return await this.downloadBufferFastPath(url, retries, MAX_REDIRECT_DEPTH);
      } catch {
        // Fast path failed - fall through to stream download
      }
      return this.downloadBufferStream(url, retries);
    }

    // Generic HEAD-probe path for nuget.org and other feeds.
    try {
      const meta = await this.httpHead(url, MAX_REDIRECT_DEPTH);
      const contentLength = parseInt((meta.headers['content-length'] as string) || '0', 10);
      const acceptsRanges = (meta.headers['accept-ranges'] as string) === 'bytes';

      if (acceptsRanges && contentLength >= MIN_PARALLEL_BYTES) {
        const chunkCount = Math.min(
          MAX_CHUNK_WORKERS,
          Math.ceil(contentLength / PARALLEL_CHUNK_SIZE),
        );
        const chunkSize = Math.ceil(contentLength / chunkCount);
        const resolvedUrl = meta.resolvedUrl;

        const chunkBuffers = await Promise.all(
          Array.from({ length: chunkCount }, (_, i) => {
            const start = i * chunkSize;
            const end = Math.min(start + chunkSize - 1, contentLength - 1);
            return this.downloadBufferRange(resolvedUrl, start, end, retries);
          }),
        );
        return Buffer.concat(chunkBuffers);
      }
    } catch {
      // HEAD failed or range probing errored - continue to single stream
    }
    return this.downloadBufferStream(url, retries);
  }

  /**
   * Fast download for known BC Azure DevOps CDN hosts.
   *
   * Sends Range: bytes=0-{CHUNK_SIZE-1} immediately - no separate HEAD request.
   * The 206 response carries Content-Range: bytes 0-N/TOTAL in its headers, giving
   * us the total file size before the body even starts arriving. The moment those
   * headers land we fire all remaining chunks concurrently, overlapping with the
   * first chunk body transfer. Effective timeline:
   *
   *   first-chunk-headers (~150ms) + max(first-chunk-body, remaining-chunks) = ~350ms
   *   vs OLD: HEAD (~150ms) + all-chunks-parallel (~400ms) = ~550ms
   */
  private downloadBufferFastPath(url: string, retries: number, redirectsLeft: number): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const isHttps = url.startsWith('https');
      const client = isHttps ? https : http;
      const options = isHttps
        ? { agent: keepAliveAgent, headers: { 'Range': `bytes=0-${PARALLEL_CHUNK_SIZE - 1}` } }
        : { headers: { 'Range': `bytes=0-${PARALLEL_CHUNK_SIZE - 1}` } };

      const request = client.get(url, options, (res) => {
        // Follow redirects
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          if (redirectsLeft <= 0) { reject(new Error('Too many redirects')); return; }
          res.resume();
          this.downloadBufferFastPath(res.headers.location, retries, redirectsLeft - 1)
            .then(resolve).catch(reject);
          return;
        }

        // Server returned 200 (does not support byte ranges) - collect full body
        if (res.statusCode === 200) {
          const pieces: Buffer[] = [];
          let idleTimerFull = setTimeout(onIdleFull, DOWNLOAD_IDLE_TIMEOUT_MS);
          function onIdleFull() { request.destroy(); reject(new Error(`Download stalled for ${url}`)); }
          res.on('data', c => { pieces.push(c); clearTimeout(idleTimerFull); idleTimerFull = setTimeout(onIdleFull, DOWNLOAD_IDLE_TIMEOUT_MS); });
          res.on('end', () => { clearTimeout(idleTimerFull); resolve(Buffer.concat(pieces)); });
          res.on('error', (e) => { clearTimeout(idleTimerFull); reject(e); });
          return;
        }

        if (res.statusCode !== 206) {
          reject(new Error(`HTTP ${res.statusCode} on fast-path range for ${url}`));
          return;
        }

        // Parse total file size from Content-Range: bytes 0-N/TOTAL
        const contentRange = res.headers['content-range'] as string | undefined;
        let totalSize: number | undefined;
        if (contentRange) {
          const m = contentRange.match(/\/(\d+)$/);
          if (m) { totalSize = parseInt(m[1], 10); }
        }

        // Collect first chunk body
        const firstPieces: Buffer[] = [];
        let idleTimer = setTimeout(onIdle, DOWNLOAD_IDLE_TIMEOUT_MS);
        function onIdle() { request.destroy(); reject(new Error(`Fast-path first chunk stalled for ${url}`)); }
        res.on('data', c => {
          firstPieces.push(c);
          clearTimeout(idleTimer);
          idleTimer = setTimeout(onIdle, DOWNLOAD_IDLE_TIMEOUT_MS);
        });

        // Fire remaining chunks RIGHT NOW - concurrent with the first chunk body.
        // Workers start immediately (before res 'end' fires), so they download
        // in parallel while this response body is still arriving.
        let remainingPromise: Promise<Buffer[]> = Promise.resolve([]);
        if (totalSize !== undefined && totalSize > PARALLEL_CHUNK_SIZE) {
          const numChunks = Math.ceil(totalSize / PARALLEL_CHUNK_SIZE);
          const tasks = Array.from({ length: numChunks - 1 }, (_, i): () => Promise<Buffer> => {
            const start = (i + 1) * PARALLEL_CHUNK_SIZE;
            const end = Math.min(start + PARALLEL_CHUNK_SIZE - 1, totalSize! - 1);
            return () => this.downloadBufferRange(url, start, end, retries);
          });
          remainingPromise = this.runChunkPool(tasks, MAX_CHUNK_WORKERS);
        }

        res.on('end', () => {
          clearTimeout(idleTimer);
          const firstChunk = Buffer.concat(firstPieces);
          if (totalSize === undefined || totalSize <= PARALLEL_CHUNK_SIZE) {
            resolve(firstChunk);
            return;
          }
          remainingPromise
            .then(rest => resolve(Buffer.concat([firstChunk, ...rest])))
            .catch(reject);
        });

        res.on('error', (e) => { clearTimeout(idleTimer); reject(e); });
      });

      request.on('error', (err) => {
        const msg = err.message;
        const isRetryable = msg.includes('EAI_AGAIN') || msg.includes('ECONNRESET')
          || msg.includes('ETIMEDOUT') || msg.includes('ENOTFOUND');
        if (isRetryable && retries > 0) {
          setTimeout(
            () => this.downloadBufferFastPath(url, retries - 1, redirectsLeft).then(resolve).catch(reject),
            DOWNLOAD_RETRY_BASE_MS,
          );
        } else {
          reject(err);
        }
      });

      request.setTimeout(45_000, () => {
        request.destroy();
        reject(new Error(`Fast-path download timeout for ${url}`));
      });
    });
  }

  /**
   * Bounded concurrency pool for chunk downloads.
   * Starts up to `concurrency` tasks simultaneously; refills slots as tasks finish.
   * Results are returned in the original task order regardless of completion order.
   */
  private async runChunkPool(tasks: Array<() => Promise<Buffer>>, concurrency: number): Promise<Buffer[]> {
    const results: Buffer[] = new Array(tasks.length);
    const queue = tasks.map((fn, i) => ({ fn, i }));
    const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
      while (queue.length > 0) {
        const item = queue.shift()!;
        results[item.i] = await item.fn();
      }
    });
    await Promise.all(workers);
    return results;
  }

  private async downloadBufferStream(url: string, retries = 2): Promise<Buffer> {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await this.downloadBufferOnce(url);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        const isRetryable = msg.includes('EAI_AGAIN') || msg.includes('ECONNRESET')
          || msg.includes('ETIMEDOUT') || msg.includes('ENOTFOUND')
          || msg.includes('timeout');
        if (isRetryable && attempt < retries) {
          log(`Download retry ${attempt + 1}/${retries} for ${url.substring(0, 80)}... - ${msg}`);
          await new Promise(r => setTimeout(r, DOWNLOAD_RETRY_BASE_MS * (attempt + 1)));
          continue;
        }
        throw err;
      }
    }
    throw new Error(`Download failed after ${retries + 1} attempts: ${url}`);
  }

  private async downloadBufferRange(url: string, start: number, end: number, retries = 2): Promise<Buffer> {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await this.downloadBufferRangeOnce(url, start, end);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        const isRetryable = msg.includes('EAI_AGAIN') || msg.includes('ECONNRESET')
          || msg.includes('ETIMEDOUT') || msg.includes('ENOTFOUND')
          || msg.includes('timeout');
        if (isRetryable && attempt < retries) {
          log(`Range retry ${attempt + 1}/${retries} [${start}-${end}] - ${msg}`);
          await new Promise(r => setTimeout(r, DOWNLOAD_RETRY_BASE_MS * (attempt + 1)));
          continue;
        }
        throw err;
      }
    }
    throw new Error(`Range download failed after ${retries + 1} attempts`);
  }

  private downloadBufferRangeOnce(url: string, start: number, end: number): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const isHttps = url.startsWith('https');
      const client = isHttps ? https : http;
      const options = isHttps
        ? { agent: keepAliveAgent, headers: { 'Range': `bytes=${start}-${end}` } }
        : { headers: { 'Range': `bytes=${start}-${end}` } };

      const request = client.get(url, options, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          this.downloadBufferRangeOnce(res.headers.location, start, end).then(resolve).catch(reject);
          return;
        }
        // 206 Partial Content is the expected response; 200 means server ignored the Range header
        if (!res.statusCode || (res.statusCode !== 206 && res.statusCode !== 200)) {
          reject(new Error(`HTTP ${res.statusCode} on range request [${start}-${end}] for ${url}`));
          return;
        }
        const chunks: Buffer[] = [];
        let idleTimer = setTimeout(onIdle, DOWNLOAD_IDLE_TIMEOUT_MS);
        function onIdle() {
          request.destroy();
          reject(new Error(`Range download stalled [${start}-${end}] for ${url}`));
        }
        res.on('data', chunk => {
          chunks.push(chunk);
          clearTimeout(idleTimer);
          idleTimer = setTimeout(onIdle, DOWNLOAD_IDLE_TIMEOUT_MS);
        });
        res.on('end', () => {
          clearTimeout(idleTimer);
          resolve(Buffer.concat(chunks));
        });
      });
      request.on('error', reject);
      request.setTimeout(45_000, () => {
        request.destroy();
        reject(new Error(`Range download timeout [${start}-${end}] for ${url}`));
      });
    });
  }

  private httpHead(
    url: string,
    redirectsLeft = MAX_REDIRECT_DEPTH,
  ): Promise<{ statusCode: number; headers: Record<string, string | string[] | undefined>; resolvedUrl: string }> {
    return new Promise((resolve, reject) => {
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        reject(new Error(`Invalid URL for HEAD: ${url}`));
        return;
      }
      const isHttps = parsed.protocol === 'https:';
      const client = isHttps ? https : http;
      const options = {
        method: 'HEAD' as const,
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: parsed.pathname + parsed.search,
        agent: isHttps ? keepAliveAgent : undefined,
      };
      const request = client.request(options, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          if (redirectsLeft <= 0) {
            reject(new Error(`Too many redirects for HEAD ${url}`));
            return;
          }
          this.httpHead(res.headers.location, redirectsLeft - 1).then(resolve).catch(reject);
          return;
        }
        resolve({
          statusCode: res.statusCode ?? 0,
          headers: res.headers as Record<string, string | string[] | undefined>,
          resolvedUrl: url,
        });
      });
      request.on('error', reject);
      request.setTimeout(REQUEST_TIMEOUT_MS, () => {
        request.destroy();
        reject(new Error(`HEAD timeout for ${url}`));
      });
      request.end();
    });
  }

  private downloadBufferOnce(url: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const client = url.startsWith('https') ? https : http;
      const request = client.get(url, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          this.downloadBufferOnce(res.headers.location).then(resolve).catch(reject);
          return;
        }
        if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
          reject(new Error(`HTTP ${res.statusCode} downloading ${url}`));
          return;
        }
        const chunks: Buffer[] = [];
        let idleTimer = setTimeout(onIdle, DOWNLOAD_IDLE_TIMEOUT_MS);
        function onIdle() {
          request.destroy();
          reject(new Error(`Download stalled (no data for 30s) for ${url}`));
        }
        res.on('data', chunk => {
          chunks.push(chunk);
          clearTimeout(idleTimer);
          idleTimer = setTimeout(onIdle, DOWNLOAD_IDLE_TIMEOUT_MS);
        });
        res.on('end', () => {
          clearTimeout(idleTimer);
          resolve(Buffer.concat(chunks));
        });
      });
      request.on('error', reject);
      request.setTimeout(45_000, () => {
        request.destroy();
        reject(new Error(`Download connection timeout for ${url}`));
      });
    });
  }
}
