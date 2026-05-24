import * as https from 'https';
import * as vscode from 'vscode';
import { log } from '../extension';
import { compareVersions } from '../utils/version';
import { IBCArtifactsService } from './interfaces';

const agent = new https.Agent({ keepAlive: true, maxSockets: 6, timeout: 15_000 });

// Types

export interface ArtifactVersion {
  /** Full version string, e.g. "27.0.38460.43409" */
  version: string;
  /** Major version number, e.g. 27 */
  major: number;
  /** Available country codes for this version (lowercase) */
  countries: string[];
}

export interface ArtifactCatalog {
  /** Available major versions (descending) */
  majorVersions: number[];
  /** Sub-versions grouped by major version */
  versions: Map<number, ArtifactVersion[]>;
  /** Union of all country codes across all versions */
  allCountries: string[];
}

// Country labels for display
const COUNTRY_LABELS: Record<string, string> = {
  w1: 'W1 (World)',
  at: 'Austria', au: 'Australia', be: 'Belgium', bg: 'Bulgaria',
  br: 'Brazil', ca: 'Canada', ch: 'Switzerland', co: 'Colombia',
  cz: 'Czech Republic', de: 'Germany', dk: 'Denmark', ee: 'Estonia',
  es: 'Spain', fi: 'Finland', fr: 'France', gb: 'United Kingdom',
  hr: 'Croatia', hu: 'Hungary', id: 'Indonesia', in: 'India',
  is: 'Iceland', it: 'Italy', jp: 'Japan', kr: 'South Korea',
  lt: 'Lithuania', lv: 'Latvia', mx: 'Mexico', my: 'Malaysia',
  nl: 'Netherlands', no: 'Norway', nz: 'New Zealand', pe: 'Peru',
  ph: 'Philippines', pl: 'Poland', pt: 'Portugal', ro: 'Romania',
  sa: 'Saudi Arabia', se: 'Sweden', sg: 'Singapore', si: 'Slovenia',
  sk: 'Slovakia', th: 'Thailand', tw: 'Taiwan', us: 'United States',
  vn: 'Vietnam', za: 'South Africa', ae: 'United Arab Emirates',
  ar: 'Argentina', cl: 'Chile', hk: 'Hong Kong',
};

const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour - versions change rarely
// v1=CDN, v2=NuGet feed, v3=bumped when BC17 became the floor (BC14-16 never existed in NuGet)
const CACHE_KEY = 'bcartifacts.catalog.v3';

/**
 * Service for discovering available Business Central versions and country
 * localizations via the NuGet flat container (package version listing) API.
 *
 * Uses the MSSymbols NuGet feed directly - lightweight JSON requests, no auth.
 */
export class BCArtifactsService implements IBCArtifactsService {
  /** NuGet V3 flat container base URL for the MSSymbols feed */
  private static readonly FLAT2_BASE =
    'https://dynamicssmb2.pkgs.visualstudio.com/DynamicsBCPublicFeeds/_packaging/MSSymbols/nuget/v3/flat2';

  /** NuGet V3 search API for the MSSymbols feed */
  private static readonly SEARCH_BASE =
    'https://dynamicssmb2.pkgs.visualstudio.com/DynamicsBCPublicFeeds/_packaging/MSSymbols/nuget/v3/query2';

  private persistentCache?: vscode.Memento;
  private catalogCache?: { data: SerializedCatalog; timestamp: number };

  initPersistentCache(globalState: vscode.Memento): void {
    this.persistentCache = globalState;
    // Clean up old cache keys from previous versions
    globalState.update('bcartifacts.catalog', undefined);
    globalState.update('bcartifacts.catalog.v2', undefined);
    const stored = globalState.get<{ data: SerializedCatalog; timestamp: number }>(CACHE_KEY);
    if (stored && Date.now() - stored.timestamp < CACHE_TTL_MS) {
      this.catalogCache = stored;
      log('[BCArtifacts] Restored catalog from persistent cache');
    }
  }

  /**
   * Get the full artifact catalog - all available versions and countries.
   * Results are cached aggressively (1 hour TTL).
   */
  async getCatalog(): Promise<ArtifactCatalog> {
    // Check in-memory / persistent cache
    if (this.catalogCache && Date.now() - this.catalogCache.timestamp < CACHE_TTL_MS) {
      return deserializeCatalog(this.catalogCache.data);
    }

    log('[BCArtifacts] Fetching catalog from NuGet flat container...');

    // 1. Fetch all versions of the W1 Application package
    const allVersionStrings = await this.fetchPackageVersions('microsoft.application.symbols');
    log(`[BCArtifacts] Found ${allVersionStrings.length} total version strings`);

    // 2. Group by major version
    const versionsByMajor = new Map<number, ArtifactVersion[]>();
    for (const ver of allVersionStrings) {
      const major = parseInt(ver.split('.')[0], 10);
      // NuGet symbol packages for BC start at v17 (2020 Wave 2).
      // Earlier versions were never published to the MSSymbols feed.
      if (isNaN(major) || major < 17) { continue; }
      let list = versionsByMajor.get(major);
      if (!list) { list = []; versionsByMajor.set(major, list); }
      list.push({ version: ver, major, countries: [] });
    }

    // Sort each group ascending by version
    for (const [, list] of versionsByMajor) {
      list.sort((a, b) => compareVersions(a.version, b.version));
    }

    // 3. Discover available countries from NuGet search
    const countries = await this.discoverCountries();
    log(`[BCArtifacts] Discovered ${countries.length} countries`);

    // Apply countries to all versions (same set across all BC versions)
    for (const [, list] of versionsByMajor) {
      for (const v of list) { v.countries = countries; }
    }

    const majorVersions = [...versionsByMajor.keys()].sort((a, b) => b - a);

    const catalog: ArtifactCatalog = {
      majorVersions,
      versions: versionsByMajor,
      allCountries: countries,
    };

    // Persist
    const serialized = serializeCatalog(catalog);
    this.catalogCache = { data: serialized, timestamp: Date.now() };
    if (this.persistentCache) {
      this.persistentCache.update(CACHE_KEY, this.catalogCache);
    }

    log(`[BCArtifacts] Catalog: ${majorVersions.length} major versions (${majorVersions.join(', ')}), ${countries.length} countries`);
    return catalog;
  }

  /**
   * Get countries available for a specific major version.
   */
  async getCountriesForVersion(majorVersion: number): Promise<string[]> {
    const catalog = await this.getCatalog();
    return catalog.allCountries;
  }

  /**
   * Build version dropdown options from catalog.
   */
  async getVersionOptions(): Promise<Array<{ value: string; label: string }>> {
    const catalog = await this.getCatalog();
    const options: Array<{ value: string; label: string }> = [
      { value: 'latest', label: 'Latest' },
    ];

    for (const major of catalog.majorVersions) {
      const wave = getWaveLabel(major);
      options.push({ value: String(major), label: `BC ${major}${wave ? ` (${wave})` : ''}` });
    }
    return options;
  }

  /**
   * Build country dropdown options for a specific major version.
   * If no major version specified, returns union of all known countries.
   */
  async getCountryOptions(majorVersion?: number): Promise<Array<{ value: string; label: string }>> {
    const catalog = await this.getCatalog();
    const countries = catalog.allCountries;

    const options: Array<{ value: string; label: string }> = [
      { value: 'all', label: 'All countries' },
      { value: 'w1', label: 'W1 (World)' },
    ];

    for (const code of countries) {
      const label = COUNTRY_LABELS[code] ?? code.toUpperCase();
      const display = COUNTRY_LABELS[code] ? `${code.toUpperCase()} - ${label}` : code.toUpperCase();
      options.push({ value: code, label: display });
    }
    return options;
  }

  /**
   * Get the latest full version string for a major version.
   */
  async getLatestFullVersion(majorVersion: number): Promise<string | undefined> {
    const catalog = await this.getCatalog();
    const versionList = catalog.versions.get(majorVersion);
    if (!versionList || versionList.length === 0) { return undefined; }
    return versionList[versionList.length - 1].version;
  }

  /** Clear all caches */
  clearCache(): void {
    this.catalogCache = undefined;
    if (this.persistentCache) {
      this.persistentCache.update(CACHE_KEY, undefined);
    }
  }

  // Internal: NuGet API

  /**
   * Fetch all published versions of a NuGet package via the flat container API.
   * Returns the raw version strings array.
   */
  private async fetchPackageVersions(packageId: string): Promise<string[]> {
    const url = `${BCArtifactsService.FLAT2_BASE}/${packageId.toLowerCase()}/index.json`;
    const data = await this.httpGetJson<{ versions: string[] }>(url);
    return data.versions ?? [];
  }

  /**
   * Discover available country localizations by searching NuGet for
   * country-specific Application symbol packages.
   */
  private async discoverCountries(): Promise<string[]> {
    const url = `${BCArtifactsService.SEARCH_BASE}/?q=Microsoft.Application&take=200&prerelease=false&semVerLevel=2.0.0`;
    const data = await this.httpGetJson<{ data: Array<{ id: string }> }>(url);
    const countries = new Set<string>();
    for (const pkg of data.data) {
      const match = pkg.id.match(/Microsoft\.Application\.([A-Z]{2})\.symbols/i);
      if (match) { countries.add(match[1].toLowerCase()); }
    }
    return [...countries].sort();
  }

  /**
   * HTTPS GET returning parsed JSON, with exponential-backoff retry on transient errors.
   */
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
          const delay = Math.min(4000, 500 * (2 ** attempt)) + Math.floor(Math.random() * 250);
          log(`[BCArtifacts] HTTP retry ${attempt + 1}/${retries} for ${url} in ${delay}ms - ${msg}`);
          await new Promise(r => setTimeout(r, delay));
          continue;
        }
        throw err;
      }
    }
    throw new Error(`[BCArtifacts] Failed after ${retries + 1} attempts: ${url}`);
  }

  private httpGetJsonOnce<T>(url: string): Promise<T> {
    return new Promise((resolve, reject) => {
      const request = https.get(url, { agent, headers: { Accept: 'application/json' } }, (res) => {
        // Follow redirects
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          this.httpGetJsonOnce<T>(res.headers.location).then(resolve).catch(reject);
          return;
        }
        if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
          reject(new Error(`HTTP ${res.statusCode} from ${url}`));
          return;
        }
        let data = '';
        res.on('data', chunk => { data += chunk; });
        res.on('end', () => {
          try { resolve(JSON.parse(data)); }
          catch { reject(new Error(`Failed to parse JSON from ${url}`)); }
        });
      });
      request.on('error', reject);
      request.setTimeout(12000, () => {
        request.destroy();
        reject(new Error(`Request timeout for ${url}`));
      });
    });
  }
}

// Helpers

/** Map BC major version to release wave label */
function getWaveLabel(major: number): string | undefined {
  if (major < 17) { return undefined; }
  // Known named waves
  const namedWaves: Record<number, string> = {
    17: '2020 W2', 18: '2021 W1', 19: '2021 W2',
    20: '2022 W1', 21: '2022 W2', 22: '2023 W1', 23: '2023 W2',
    24: '2024 W1', 25: '2024 W2', 26: '2025 W1', 27: '2025 W2',
    28: '2026 W1', 29: '2026 W2', 30: '2027 W1',
  };
  if (namedWaves[major]) { return namedWaves[major]; }
  // Auto-derive future waves: BC31=2027W2, BC32=2028W1, BC33=2028W2 ...
  // Pattern: even majors = W1, odd majors (>=19) = W2
  // Starting year: BC30 = 2027 W1, so BC31 = 2027 W2, BC32 = 2028 W1 ...
  const baseYear = 2027 + Math.floor((major - 30) / 2);
  const wave = (major % 2 === 0) ? 'W1' : 'W2';
  return `${baseYear} ${wave}`;
}

// Serialization (Map doesn't serialize to JSON)

interface SerializedCatalog {
  majorVersions: number[];
  versions: Record<number, ArtifactVersion[]>;
  allCountries: string[];
}

function serializeCatalog(catalog: ArtifactCatalog): SerializedCatalog {
  const versions: Record<number, ArtifactVersion[]> = {};
  for (const [key, val] of catalog.versions) { versions[key] = val; }
  return { majorVersions: catalog.majorVersions, versions, allCountries: catalog.allCountries };
}

function deserializeCatalog(data: SerializedCatalog): ArtifactCatalog {
  const versions = new Map<number, ArtifactVersion[]>();
  for (const [key, val] of Object.entries(data.versions)) { versions.set(Number(key), val); }
  return { majorVersions: data.majorVersions, versions, allCountries: data.allCountries };
}
