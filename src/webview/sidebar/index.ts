// Sidebar webview — BC Symbol Catalog
import type { ExtensionMessage, PackageSummary, DropdownOption, UpdateInfo } from '../../models/types';

declare function acquireVsCodeApi(): {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
};

const vscode = acquireVsCodeApi();

// ─── State ───
let currentSkip = 0;
const PAGE_SIZE = 20;
let packages: PackageSummary[] = [];
let totalHits = 0;
let isLoading = false;
let installingIds = new Set<string>();
let debounce: ReturnType<typeof setTimeout> | null = null;
let focusIndex = -1;
let hasLoaded = false; // tracks whether first results have arrived

// ─── DOM ───
const feedTabs = document.getElementById('feedTabs')!;
const bcVersionSelect = document.getElementById('bcVersionSelect') as HTMLSelectElement;
const countrySelect = document.getElementById('countrySelect') as HTMLSelectElement;
const searchInput = document.getElementById('searchInput') as HTMLInputElement;
const searchWrap = document.getElementById('searchWrap')!;
const filterToggle = document.getElementById('filterToggle') as HTMLButtonElement;
const filterPanel = document.getElementById('filterPanel')!;
const listEl = document.getElementById('packageList')!;
const emptyEl = document.getElementById('empty')!;
const errorEl = document.getElementById('error')!;
const errorMsg = document.getElementById('errorMsg')!;
const retryBtn = document.getElementById('retryBtn')!;
const countEl = document.getElementById('count')!;
const moreEl = document.getElementById('more')!;
const moreBtn = document.getElementById('moreBtn')!;
const installAllBar = document.getElementById('installAllBar')!;
const installAllBtn = document.getElementById('installAllBtn') as HTMLButtonElement;
const installProgress = document.getElementById('installProgress')!;
const progressFill = document.getElementById('progressFill')!;
const progressLabel = document.getElementById('progressLabel')!;
const welcomeEl = document.getElementById('welcome')!;
const skeletonEl = document.getElementById('skeleton')!;

// New: setup project
const setupBar = document.getElementById('setupBar')!;
const setupBtnWrap = document.getElementById('setupBtnWrap')!;
const setupProjectName = document.getElementById('setupProjectName')!;
const setupDepCount = document.getElementById('setupDepCount')!;
const setupBtn = document.getElementById('setupBtn') as HTMLButtonElement;
const setupProgress = document.getElementById('setupProgress')!;
const setupProgressFill = document.getElementById('setupProgressFill')!;
const setupProgressLabel = document.getElementById('setupProgressLabel')!;
// New: updates
const updatesBar = document.getElementById('updatesBar')!;
const updateCount = document.getElementById('updateCount')!;
const updateAllBtn = document.getElementById('updateAllBtn') as HTMLButtonElement;
const updatesList = document.getElementById('updatesList')!;
const checkUpdatesBar = document.getElementById('checkUpdatesBar')!;
const checkUpdatesBtn = document.getElementById('checkUpdatesBtn') as HTMLButtonElement;

let currentUpdates: UpdateInfo[] = [];

// ─── Init ───
function init(): void {
  // Restore filter state
  const saved = vscode.getState() as { filtersOpen?: boolean; feedId?: string } | null;
  if (saved?.filtersOpen === false) {
    filterPanel.classList.remove('open');
  } else {
    // Default: open on first use
    filterPanel.classList.add('open');
    filterToggle.classList.add('active');
  }

  // Restore saved feed tab
  const activeFeed = saved?.feedId || 'ms-symbols';
  if (saved?.feedId) {
    feedTabs.querySelectorAll('.feed-tab').forEach(tab => {
      tab.classList.toggle('active', (tab as HTMLElement).dataset.feed === saved.feedId);
    });
    const activeTab = feedTabs.querySelector('.feed-tab.active') as HTMLElement | null;
    const feedUrl = activeTab?.dataset.url;
    vscode.postMessage({ type: 'feedChanged', payload: { feedId: saved.feedId, feedUrl } });
  }
  updateFiltersForFeed(activeFeed);

  // Feed tab switching
  feedTabs.addEventListener('click', (e) => {
    const tab = (e.target as HTMLElement).closest('.feed-tab') as HTMLElement | null;
    if (!tab) { return; }
    const feedId = tab.dataset.feed!;
    const feedUrl = tab.dataset.url; // custom feeds have data-url attribute
    feedTabs.querySelectorAll('.feed-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    vscode.postMessage({ type: 'feedChanged', payload: { feedId, feedUrl } });
    vscode.setState({ ...(vscode.getState() as object || {}), feedId });
    updateFiltersForFeed(feedId);
    browse();
  });

  // Collapsible filter panel
  filterToggle.addEventListener('click', () => {
    const isOpen = filterPanel.classList.toggle('open');
    filterToggle.classList.toggle('active', isOpen);
    vscode.setState({ ...(vscode.getState() as object || {}), filtersOpen: isOpen });
  });

  bcVersionSelect.addEventListener('change', () => {
    // Notify extension so it can update countries for this version
    vscode.postMessage({
      type: 'versionChanged',
      payload: { bcVersion: bcVersionSelect.value },
    });
    browse();
  });
  countrySelect.addEventListener('change', browse);

  searchInput.addEventListener('input', () => {
    if (debounce) { clearTimeout(debounce); }
    searchWrap.classList.add('busy');
    debounce = setTimeout(() => { searchWrap.classList.remove('busy'); browse(); }, 400);
  });
  searchInput.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      if (debounce) { clearTimeout(debounce); }
      searchWrap.classList.remove('busy');
      browse();
    }
    // Arrow down from search -> focus first card
    if (e.key === 'ArrowDown' && packages.length > 0) {
      e.preventDefault();
      focusCard(0);
    }
  });

  // Retry button
  retryBtn.addEventListener('click', () => {
    hide(errorEl);
    browse();
  });

  moreBtn.addEventListener('click', () => {
    currentSkip += PAGE_SIZE;
    fetchPackages(false);
  });

  installAllBtn.addEventListener('click', () => {
    installAllBtn.disabled = true;
    installAllBtn.textContent = 'Resolving...';
    vscode.postMessage({
      type: 'installAllCore',
      payload: {
        bcVersion: bcVersionSelect.value !== 'latest' ? bcVersionSelect.value : undefined,
        country: countrySelect.value !== 'all' ? countrySelect.value : undefined,
      },
    });
  });

  // Setup Project button
  setupBtn.addEventListener('click', () => {
    setupBtn.disabled = true;
    setupBtn.textContent = 'Setting up...';
    vscode.postMessage({
      type: 'setupProject',
      payload: {
        bcVersion: bcVersionSelect.value !== 'latest' ? bcVersionSelect.value : undefined,
        country: countrySelect.value !== 'all' ? countrySelect.value : undefined,
      },
    });
  });

  // Check for Updates button
  checkUpdatesBtn.addEventListener('click', () => {
    checkUpdatesBtn.disabled = true;
    checkUpdatesBtn.textContent = 'Checking...';
    vscode.postMessage({ type: 'checkUpdates' });
  });

  // Update All button
  updateAllBtn.addEventListener('click', () => {
    updateAllBtn.textContent = 'Updating...';
    updateAllBtn.disabled = true;
    vscode.postMessage({ type: 'updateAll' });
  });

  // Keyboard nav on package list
  listEl.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); focusCard(focusIndex + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); focusCard(focusIndex - 1); }
    else if (e.key === 'Enter' && focusIndex >= 0 && focusIndex < packages.length) {
      e.preventDefault();
      const p = packages[focusIndex];
      vscode.postMessage({ type: 'getPackageDetail', payload: { packageId: p.id, title: p.title, version: p.version, description: p.description, authors: p.authors } });
    }
  });

  vscode.postMessage({ type: 'ready' });
}

function focusCard(idx: number): void {
  if (idx < 0 || idx >= packages.length) { return; }
  focusIndex = idx;
  const cards = listEl.querySelectorAll('.pkg-card');
  cards.forEach((c, i) => c.classList.toggle('focused', i === idx));
  cards[idx]?.scrollIntoView({ block: 'nearest' });
  listEl.focus();
}

/** Show/hide version & region filters based on the active feed. AppSource has no country variants. */
function updateFiltersForFeed(feedId: string): void {
  const isAppSource = feedId === 'appsource-symbols';
  filterPanel.style.display = isAppSource ? 'none' : '';
  filterToggle.style.display = isAppSource ? 'none' : '';
}

function getActiveFeedId(): string {
  const active = feedTabs.querySelector('.feed-tab.active') as HTMLElement | null;
  return active?.dataset.feed || 'ms-symbols';
}

function browse(): void {
  currentSkip = 0;
  packages = [];
  // Only show "Install All Core Symbols" for Microsoft feed
  const isMs = getActiveFeedId() === 'ms-symbols';
  installAllBtn.disabled = false;
  installAllBtn.textContent = 'Install All';
  installProgress.classList.remove('active');
  focusIndex = -1;
  fetchPackages(true);
}

function fetchPackages(reset: boolean): void {
  if (isLoading) { return; }
  if (reset) {
    currentSkip = 0;
    packages = [];
  }
  const isAppSource = getActiveFeedId() === 'appsource-symbols';
  const bcVersion = bcVersionSelect.value;
  const country = countrySelect.value;
  const query = searchInput.value.trim();
  vscode.postMessage({
    type: 'search',
    payload: {
      query,
      skip: currentSkip,
      take: PAGE_SIZE,
      // AppSource packages are universal — no version/country filtering
      bcVersion: !isAppSource && bcVersion !== 'latest' ? bcVersion : undefined,
      country: !isAppSource && country !== 'all' ? country : undefined,
    },
  });
}

function populateSelect(select: HTMLSelectElement, options: DropdownOption[], defaultValue?: string): void {
  const previousValue = select.value;
  select.innerHTML = '';
  for (const opt of options) {
    const el = document.createElement('option');
    el.value = opt.value;
    el.textContent = opt.label;
    select.appendChild(el);
  }
  // Try to restore previous selection, or use default, or first option
  if (options.some(o => o.value === previousValue)) {
    select.value = previousValue;
  } else if (defaultValue && options.some(o => o.value === defaultValue)) {
    select.value = defaultValue;
  }
}

// ─── Skeleton ───
function showSkeleton(): void {
  hide(welcomeEl);
  hide(emptyEl);
  hide(errorEl);
  hide(listEl);
  hide(countEl);

  skeletonEl.innerHTML = Array(8).fill(0).map(() => `
    <div class="skeleton-card">
      <div class="skel-row"><div class="skel-block skel-name"></div><div class="skel-block skel-ver"></div></div>
      <div class="skel-sub"><div class="skel-block skel-id"></div><div class="skel-block skel-btn"></div></div>
    </div>`).join('');
  show(skeletonEl);
}

function hideSkeleton(): void {
  hide(skeletonEl);
}

// ─── Messages ───
window.addEventListener('message', (event) => {
  const msg = event.data as ExtensionMessage;
  switch (msg.type) {
    case 'searchResults': onResults(msg.payload); break;
    case 'loading': onLoading(msg.payload.isLoading); break;
    case 'error': onError(msg.payload.message); break;
    case 'installed': onInstalled(msg.payload.packageId); break;
    case 'feedReady': if (packages.length === 0) { browse(); } break;
    case 'installAllCoreProgress': onInstallAllProgress(msg.payload); break;
    case 'themeChanged': break;
    case 'catalogReady': onCatalogReady(msg.payload); break;
    case 'countriesUpdated': onCountriesUpdated(msg.payload); break;
    case 'alProjectInfo': onAlProjectInfo(msg.payload); break;
    case 'setupProjectProgress': onSetupProgress(msg.payload); break;
    case 'updatesAvailable': onUpdatesAvailable(msg.payload); break;
    case 'updateCheckProgress': onUpdateCheckProgress(msg.payload); break;
  }
});

function onCatalogReady(p: { versions: DropdownOption[]; countries: DropdownOption[] }): void {
  populateSelect(bcVersionSelect, p.versions, '26');
  populateSelect(countrySelect, p.countries, 'w1');
}

function onCountriesUpdated(p: { countries: DropdownOption[] }): void {
  populateSelect(countrySelect, p.countries, 'w1');
}

function onResults(p: { packages: PackageSummary[]; totalHits: number }): void {
  hasLoaded = true;
  hideSkeleton();
  packages = currentSkip === 0 ? p.packages : [...packages, ...p.packages];
  totalHits = p.totalHits;
  render();
  hide(errorEl);
  if (packages.length === 0) {
    emptyEl.textContent = 'No symbols found for this version / country.';
    show(emptyEl);
    hide(installAllBar);
  } else {
    hide(emptyEl);
    if (!searchInput.value.trim() && getActiveFeedId() === 'ms-symbols') {
      show(installAllBar);
    } else {
      hide(installAllBar);
    }
  }
}

function onLoading(loading: boolean): void {
  isLoading = loading;
  if (loading) {
    searchInput.classList.add('searching');
    if (packages.length === 0) { showSkeleton(); }
  } else {
    searchInput.classList.remove('searching');
    hideSkeleton();
  }
}

function onError(msg: string): void {
  hideSkeleton();
  searchInput.classList.remove('searching');
  errorMsg.textContent = msg;
  show(errorEl);
}

function onInstalled(id: string): void {
  installingIds.delete(id);
  const pkg = packages.find(p => p.id === id);
  if (pkg) { pkg.isInstalled = true; }
  render();
}

function onInstallAllProgress(p: {
  status: string; current?: string; installed?: number; total?: number;
}): void {
  if (p.status === 'resolving') {
    installAllBtn.disabled = true;
    installAllBtn.textContent = 'Resolving...';
    installProgress.classList.add('active');
    progressFill.style.width = '0%';
    progressLabel.textContent = 'Discovering core packages...';
  } else if (p.status === 'installing') {
    const name = p.current ? friendlyName(p.current) : '';
    const pct = p.total ? Math.round(((p.installed! + 1) / p.total) * 100) : 0;
    installAllBtn.textContent = `${p.installed! + 1}/${p.total}...`;
    progressFill.style.width = pct + '%';
    progressLabel.textContent = name;
  } else if (p.status === 'done') {
    installAllBtn.disabled = false;
    if (p.installed && p.installed > 0) {
      installAllBtn.textContent = `${p.installed}/${p.total} done`;
      installAllBtn.disabled = true;
      progressFill.style.width = '100%';
      progressLabel.textContent = 'Complete!';
      setTimeout(() => { installProgress.classList.remove('active'); }, 3000);
    } else {
      installAllBtn.textContent = 'Install All';
      installProgress.classList.remove('active');
    }
  }
}

// ─── AL Project / Setup ───
function onAlProjectInfo(p: {
  isALProject: boolean; appName?: string; appVersion?: string;
  platform?: string; application?: string; depCount?: number;
}): void {
  if (p.isALProject && p.appName) {
    setupProjectName.textContent = p.appName;
    const depInfo: string[] = [];
    if (p.platform) { depInfo.push(`platform ${p.platform}`); }
    if (p.depCount && p.depCount > 0) { depInfo.push(`${p.depCount} deps`); }
    setupDepCount.textContent = depInfo.join(' · ');
    show(setupBar);
    show(setupBtnWrap);
  } else {
    hide(setupBar);
    hide(setupBtnWrap);
  }
}

function onSetupProgress(p: {
  status: string; current?: string; installed?: number; total?: number; skipped?: number;
}): void {
  if (p.status === 'resolving') {
    setupBtn.disabled = true;
    setupBtn.textContent = 'Resolving dependencies...';
    setupProgress.classList.add('active');
    setupProgressFill.style.width = '0%';
    setupProgressLabel.textContent = 'Reading app.json...';
  } else if (p.status === 'installing') {
    const name = p.current ? friendlyName(p.current) : '';
    const done = (p.installed || 0) + (p.skipped || 0);
    const pct = p.total ? Math.round(((done + 1) / p.total) * 100) : 0;
    setupBtn.textContent = `Installing ${done + 1}/${p.total}...`;
    setupProgressFill.style.width = pct + '%';
    setupProgressLabel.textContent = name;
  } else if (p.status === 'done') {
    setupBtn.disabled = false;
    if ((p.installed || 0) > 0 || (p.skipped || 0) > 0) {
      setupBtn.textContent = `${p.installed} installed, ${p.skipped || 0} skipped`;
      setupBtn.disabled = true;
      setupProgressFill.style.width = '100%';
      setupProgressLabel.textContent = 'Project setup complete!';
      setTimeout(() => { setupProgress.classList.remove('active'); }, 3000);
    } else {
      setupBtn.textContent = 'Setup';
      setupProgress.classList.remove('active');
    }
  }
}

// ─── Updates ───
function onUpdatesAvailable(p: { updates: UpdateInfo[] }): void {
  currentUpdates = p.updates;
  checkUpdatesBtn.disabled = false;
  checkUpdatesBtn.textContent = 'Check for Updates';

  if (p.updates.length > 0) {
    updateCount.textContent = String(p.updates.length);
    updatesList.innerHTML = '';
    for (const upd of p.updates) {
      const card = document.createElement('div');
      card.className = 'update-card';

      const name = document.createElement('span');
      name.className = 'update-name';
      name.textContent = friendlyName(upd.packageId);
      name.title = upd.packageId;

      const versions = document.createElement('span');
      versions.className = 'update-versions';
      versions.textContent = `${shortVersion(upd.installedVersion)} → ${shortVersion(upd.latestVersion)}`;

      const btn = document.createElement('button');
      btn.className = 'update-btn';
      btn.textContent = 'Update';
      btn.addEventListener('click', () => {
        btn.textContent = '...';
        btn.disabled = true;
        vscode.postMessage({
          type: 'updatePackage',
          payload: { packageId: upd.packageId, version: upd.latestVersion },
        });
      });

      card.appendChild(name);
      card.appendChild(versions);
      card.appendChild(btn);
      updatesList.appendChild(card);
    }
    show(updatesBar);
    hide(checkUpdatesBar);
  } else {
    hide(updatesBar);
    show(checkUpdatesBar);
    checkUpdatesBtn.textContent = 'All packages up to date';
    setTimeout(() => { checkUpdatesBtn.textContent = 'Check for Updates'; }, 3000);
  }
}

function onUpdateCheckProgress(p: { status: string; checked?: number; total?: number }): void {
  if (p.status === 'checking') {
    checkUpdatesBtn.disabled = true;
    checkUpdatesBtn.textContent = `Checking ${p.checked || 0}/${p.total || '?'}...`;
  }
}

function shortVersion(v: string): string {
  const parts = v.split('.');
  return parts.length > 2 ? `${parts[0]}.${parts[1]}` : v;
}

// ─── Render ───
let listDelegated = false;
function render(): void {
  hide(welcomeEl);
  listEl.innerHTML = '';
  show(listEl);

  // Set up event delegation once (not per render)
  if (!listDelegated) {
    listDelegated = true;
    listEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;

      // Install button click
      const btn = target.closest('.install-btn:not(.installed):not(.installing)') as HTMLButtonElement | null;
      if (btn) {
        e.stopPropagation();
        const pkgId = btn.dataset.pkgId;
        const pkgVer = btn.dataset.pkgVersion;
        if (pkgId && pkgVer) {
          installingIds.add(pkgId);
          render();
          vscode.postMessage({ type: 'install', payload: { packageId: pkgId, version: pkgVer } });
        }
        return;
      }

      // Card click → open detail
      const card = target.closest('.pkg-card') as HTMLElement | null;
      if (card && card.dataset.pkgId) {
        vscode.postMessage({
          type: 'getPackageDetail',
          payload: {
            packageId: card.dataset.pkgId,
            title: card.dataset.pkgTitle,
            version: card.dataset.pkgVersion,
            description: card.dataset.pkgDesc,
            authors: card.dataset.pkgAuthors ? card.dataset.pkgAuthors.split('|') : [],
          },
        });
      }
    });
  }

  for (const pkg of packages) {
    const card = document.createElement('div');
    card.className = 'pkg-card';
    card.tabIndex = -1;
    card.dataset.pkgId = pkg.id;
    card.dataset.pkgTitle = pkg.title;
    card.dataset.pkgVersion = pkg.version;
    card.dataset.pkgDesc = pkg.description;
    card.dataset.pkgAuthors = pkg.authors.join('|');

    // Row 1: name + meta (version, country badge, recommended badge)
    const row = document.createElement('div');
    row.className = 'pkg-row';

    const name = document.createElement('span');
    name.className = 'pkg-name';
    name.textContent = friendlyName(pkg.id);

    const meta = document.createElement('span');
    meta.className = 'pkg-meta';

    if (pkg.isRecommended) {
      const badge = document.createElement('span');
      badge.className = 'pkg-badge recommended';
      badge.textContent = 'dep';
      badge.title = 'Matches a dependency in your app.json';
      meta.appendChild(badge);
    }

    if (pkg.countryCode && pkg.countryCode !== 'w1') {
      const cc = document.createElement('span');
      cc.className = 'pkg-country';
      cc.textContent = pkg.countryCode.toUpperCase();
      meta.appendChild(cc);
    }

    const ver = document.createElement('span');
    ver.className = 'pkg-version';
    ver.textContent = 'v' + pkg.version;
    meta.appendChild(ver);

    row.appendChild(name);
    row.appendChild(meta);

    // Row 2: package ID + install button
    const sub = document.createElement('div');
    sub.className = 'pkg-sub';

    const idSpan = document.createElement('span');
    idSpan.className = 'pkg-id';
    idSpan.textContent = pkg.id;

    const installBtn = document.createElement('button');
    installBtn.className = 'install-btn';
    installBtn.dataset.pkgId = pkg.id;
    installBtn.dataset.pkgVersion = pkg.version;

    if (pkg.isInstalled) {
      installBtn.textContent = 'Installed';
      installBtn.classList.add('installed');
      installBtn.disabled = true;
    } else if (installingIds.has(pkg.id)) {
      installBtn.textContent = 'Installing...';
      installBtn.classList.add('installing');
      installBtn.disabled = true;
    } else {
      installBtn.textContent = 'Install';
    }

    sub.appendChild(idSpan);
    sub.appendChild(installBtn);

    card.appendChild(row);
    card.appendChild(sub);
    listEl.appendChild(card);
  }

  if (packages.length > 0) {
    countEl.textContent = `${packages.length} of ${totalHits} packages`;
    show(countEl);
  } else { hide(countEl); }

  if (packages.length < totalHits) { show(moreEl); } else { hide(moreEl); }
}

// ─── Util ───
function friendlyName(id: string): string {
  const parts = id.split('.');
  if (parts.length >= 2 && parts[0].toLowerCase() === 'microsoft') {
    let name = parts[1];
    name = name.replace(/([a-z])([A-Z])/g, '$1 $2');
    return name;
  }
  return id;
}

function show(el: HTMLElement): void { el.classList.remove('hidden'); }
function hide(el: HTMLElement): void { el.classList.add('hidden'); }

init();
