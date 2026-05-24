// Sidebar webview - BC Symbol Catalog
import type { ExtensionMessage, PackageSummary, DropdownOption, UpdateInfo } from '../../models/types';

declare function acquireVsCodeApi(): {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
};

const vscode = acquireVsCodeApi();

// State
let currentSkip = 0;
const PAGE_SIZE = 50;
let packages: PackageSummary[] = [];
let totalHits = 0;
let isLoading = false;
const installingIds = new Set<string>();
let debounce: ReturnType<typeof setTimeout> | null = null;
let focusIndex = -1;
let hasLoaded = false; // tracks whether first results have arrived

// DOM
const feedTabs = document.getElementById('feedTabs')!;
const bcVersionSelect = document.getElementById('bcVersionSelect') as HTMLSelectElement;
const countrySelect = document.getElementById('countrySelect') as HTMLSelectElement;
const searchInput = document.getElementById('searchInput') as HTMLInputElement;
const searchWrap = document.getElementById('searchWrap')!;
const appsourceSearch = document.getElementById('appsourceSearch')!;
const publisherInput = document.getElementById('publisherInput') as HTMLInputElement;
const extensionNameInput = document.getElementById('extensionNameInput') as HTMLInputElement;
const publisherClear = document.getElementById('publisherClear') as HTMLButtonElement;
const extensionNameClear = document.getElementById('extensionNameClear') as HTMLButtonElement;
const listEl = document.getElementById('packageList')!;
const emptyEl = document.getElementById('empty')!;
const emptyMsg = document.getElementById('emptyMsg')!;
const errorEl = document.getElementById('error')!;
const errorMsg = document.getElementById('errorMsg')!;
const retryBtn = document.getElementById('retryBtn')!;
const countEl = document.getElementById('count')!;
const moreEl = document.getElementById('more')!;
const moreBtn = document.getElementById('moreBtn')!;
const scrollArea = document.querySelector('.scroll-area') as HTMLElement;
const actionRow = document.getElementById('actionRow')!;
const installAllBtn = document.getElementById('installAllBtn') as HTMLButtonElement;
const installProgress = document.getElementById('installProgress')!;
const progressFill = document.getElementById('progressFill')!;
const progressLabel = document.getElementById('progressLabel')!;
const welcomeEl = document.getElementById('welcome')!;
const skeletonEl = document.getElementById('skeleton')!;

// New: setup project
const setupBtn = document.getElementById('setupBtn') as HTMLButtonElement;
const setupProgress = document.getElementById('setupProgress')!;
const setupProgressFill = document.getElementById('setupProgressFill')!;
const setupProgressLabel = document.getElementById('setupProgressLabel')!;
// New: updates
const updatesBar = document.getElementById('updatesBar')!;
const updateCount = document.getElementById('updateCount')!;
const updateAllBtn = document.getElementById('updateAllBtn') as HTMLButtonElement;
const updatesList = document.getElementById('updatesList')!;
let currentUpdates: UpdateInfo[] = [];

// Init
function init(): void {
  const saved = vscode.getState() as { feedId?: string } | null;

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

  bcVersionSelect.addEventListener('change', () => {
    // Notify extension so it can update countries for this version
    vscode.postMessage({
      type: 'versionChanged',
      payload: { bcVersion: bcVersionSelect.value },
    });
    browse();
  });
  countrySelect.addEventListener('change', browse);

  // Ctrl+F / Cmd+F to focus search
  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
      e.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
  });

  searchInput.addEventListener('input', () => {
    if (debounce) { clearTimeout(debounce); }
    searchWrap.classList.add('busy');
    debounce = setTimeout(() => { searchWrap.classList.remove('busy'); browse(); }, 300);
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

  // AppSource split search: publisher + extension name
  function appsourceTrigger(): void {
    if (debounce) { clearTimeout(debounce); }
    debounce = setTimeout(() => { browse(); }, 300);
  }

  publisherInput.addEventListener('input', () => {
    publisherClear.classList.toggle('hidden', !publisherInput.value);
    appsourceTrigger();
  });
  publisherInput.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter') { if (debounce) { clearTimeout(debounce); } browse(); }
    if (e.key === 'ArrowDown' && packages.length > 0) { e.preventDefault(); focusCard(0); }
  });

  extensionNameInput.addEventListener('input', () => {
    extensionNameClear.classList.toggle('hidden', !extensionNameInput.value);
    appsourceTrigger();
  });
  extensionNameInput.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter') { if (debounce) { clearTimeout(debounce); } browse(); }
    if (e.key === 'ArrowDown' && packages.length > 0) { e.preventDefault(); focusCard(0); }
  });

  publisherClear.addEventListener('click', () => {
    publisherInput.value = '';
    publisherClear.classList.add('hidden');
    publisherInput.focus();
    browse();
  });
  extensionNameClear.addEventListener('click', () => {
    extensionNameInput.value = '';
    extensionNameClear.classList.add('hidden');
    extensionNameInput.focus();
    browse();
  });

  // Retry button
  retryBtn.addEventListener('click', () => {
    hide(errorEl);
    browse();
  });

  // IntersectionObserver auto-loads next page when sentinel enters viewport
  const loadMoreObserver = new IntersectionObserver((entries) => {
    if (entries[0].isIntersecting && !isLoading && packages.length < totalHits) {
      currentSkip += PAGE_SIZE;
      fetchPackages(false);
    }
  }, { threshold: 0, rootMargin: '300px 0px', root: scrollArea });
  loadMoreObserver.observe(moreEl);

  // Keep manual button as fallback
  moreBtn.addEventListener('click', () => {
    if (!isLoading && packages.length < totalHits) {
      currentSkip += PAGE_SIZE;
      fetchPackages(false);
    }
  });

  installAllBtn.addEventListener('click', () => {
    installAllBtn.disabled = true;
    installAllBtn.textContent = 'Resolving packages...';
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
    vscode.postMessage({ type: 'setupProject' });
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
  const isMs = feedId === 'ms-symbols';
  bcVersionSelect.style.display = isAppSource ? 'none' : '';
  countrySelect.style.display = isAppSource ? 'none' : '';
  (document.getElementById('searchRow') as HTMLElement).style.display = isAppSource ? 'none' : '';
  setupBtn.style.display = isMs ? '' : 'none';
  installAllBtn.style.display = isMs ? '' : 'none';

  if (isAppSource) {
    searchWrap.classList.add('hidden');
    appsourceSearch.classList.remove('hidden');
  } else {
    searchWrap.classList.remove('hidden');
    appsourceSearch.classList.add('hidden');
    publisherInput.value = '';
    extensionNameInput.value = '';
    publisherClear.classList.add('hidden');
    extensionNameClear.classList.add('hidden');
  }
}

function getActiveFeedId(): string {
  const active = feedTabs.querySelector('.feed-tab.active') as HTMLElement | null;
  return active?.dataset.feed || 'ms-symbols';
}

function browse(): void {
  currentSkip = 0;
  packages = [];
  totalHits = 0;
  hasLoaded = false;
  // Reset loading flag so that any in-flight search from a prior browse does not
  // block the new request. The server-side generation guard handles cancellation
  // of superseded in-flight responses, so it is safe to clear this here.
  isLoading = false;
  installAllBtn.disabled = false;
  installAllBtn.textContent = 'Install All Core';
  installProgress.classList.remove('active');
  focusIndex = -1;
  // Show skeleton immediately so the user never sees a flash of empty list or
  // a stale "no results" message between the user action and the first result.
  showSkeleton();
  // Clear the card DOM while it is hidden so the layout cost is invisible.
  listEl.innerHTML = '';
  fetchPackages(true);
}

function fetchPackages(reset: boolean): void {
  if (isLoading) { return; }
  if (reset) {
    currentSkip = 0;
    packages = [];
  }
  const feedId = getActiveFeedId();
  const isAppSource = feedId === 'appsource-symbols';
  const bcVersion = bcVersionSelect.value;
  const country = countrySelect.value;
  vscode.postMessage({
    type: 'search',
    payload: {
      query: isAppSource ? '' : searchInput.value.trim(),
      publisher: isAppSource ? publisherInput.value.trim() || undefined : undefined,
      extensionName: isAppSource ? extensionNameInput.value.trim() || undefined : undefined,
      skip: currentSkip,
      take: PAGE_SIZE,
      // AppSource packages are universal - no version/country filtering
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

// Skeleton - HTML built once and reused to avoid repeated string allocation.
let _skeletonHtml: string | null = null;
function getSkeletonHtml(): string {
  if (!_skeletonHtml) {
    _skeletonHtml = Array(8).fill(0).map(() => `
    <div class="skeleton-card">
      <div class="skel-row"><div class="skel-block skel-name"></div><div class="skel-block skel-ver"></div></div>
      <div class="skel-sub"><div class="skel-block skel-id"></div><div class="skel-block skel-btn"></div></div>
    </div>`).join('');
  }
  return _skeletonHtml;
}

function showSkeleton(): void {
  hide(welcomeEl);
  hide(emptyEl);
  hide(errorEl);
  hide(listEl);
  hide(countEl);
  hide(moreEl);
  // Only write innerHTML when the skeleton has no existing cards to avoid
  // redundant DOM work on back-to-back showSkeleton calls.
  if (!skeletonEl.children.length) {
    skeletonEl.innerHTML = getSkeletonHtml();
  }
  show(skeletonEl);
}

function hideSkeleton(): void {
  hide(skeletonEl);
}

// Messages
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
  // Use the first (latest) version from catalog rather than a hardcoded default
  const defaultVersion = p.versions.length > 0 ? p.versions[0].value : undefined;
  populateSelect(bcVersionSelect, p.versions, defaultVersion);
  populateSelect(countrySelect, p.countries, 'w1');
}

function onCountriesUpdated(p: { countries: DropdownOption[] }): void {
  populateSelect(countrySelect, p.countries, 'w1');
}

function onResults(p: { packages: PackageSummary[]; totalHits: number }): void {
  hasLoaded = true;
  hideSkeleton();
  // Capture how many cards are already shown before merging the new page.
  // appendFrom > 0 means we are adding more results to an existing list (load-more),
  // so render() should only append the new cards instead of rebuilding everything.
  const appendFrom = currentSkip > 0 ? packages.length : 0;
  packages = currentSkip === 0 ? p.packages : [...packages, ...p.packages];
  totalHits = p.totalHits;
  render(appendFrom);
  // Pulse the list briefly on a fresh browse so it's visually clear results changed
  if (appendFrom === 0) {
    listEl.classList.remove('results-refreshed');
    void listEl.offsetWidth; // force reflow to restart animation
    listEl.classList.add('results-refreshed');
  }
  hide(errorEl);
  const feedId = getActiveFeedId();
  const isMs = feedId === 'ms-symbols';
  if (packages.length === 0 && !isLoading) {
    const isAppSource = feedId === 'appsource-symbols';
    const hasQuery = isAppSource
      ? (publisherInput.value.trim() || extensionNameInput.value.trim())
      : searchInput.value.trim();
    emptyMsg.textContent = hasQuery
      ? 'No results found. Try a different publisher or extension name.'
      : isMs ? 'No symbols found for this version / region.' : 'No AppSource symbols found.';
    show(emptyEl);
  } else {
    hide(emptyEl);
  }
  // Buttons only relevant on Microsoft feed when browsing (no search query)
  const showBtns = isMs && !searchInput.value.trim() && packages.length > 0;
  setupBtn.classList.toggle('hidden', !showBtns || setupBtn.dataset.visible !== 'true');
  installAllBtn.style.display = showBtns ? '' : 'none';
}

function onLoading(loading: boolean): void {
  isLoading = loading;
  if (loading) {
    searchInput.classList.add('searching');
    publisherInput.classList.add('searching');
    extensionNameInput.classList.add('searching');
    // Only show the skeleton when there is nothing in the list yet.
    // A load-more request (packages already visible) should not flash the skeleton.
    if (packages.length === 0 && !hasLoaded) { showSkeleton(); }
  } else {
    searchInput.classList.remove('searching');
    publisherInput.classList.remove('searching');
    extensionNameInput.classList.remove('searching');
    // Guard: only dismiss the skeleton once results (or an error) have actually
    // arrived. Without this a stale loading:false from a superseded search would
    // remove the skeleton while the new search is still in-flight, leaving the
    // user staring at an empty list until the new results come in.
    if (hasLoaded) { hideSkeleton(); }
  }
}

function onError(msg: string): void {
  hasLoaded = true; // allow the loading:false guard in onLoading to work correctly
  hideSkeleton();
  searchInput.classList.remove('searching');
  errorMsg.textContent = msg;
  show(errorEl);
}

function onInstalled(id: string): void {
  installingIds.delete(id);
  const pkg = packages.find(p => p.id === id);
  if (pkg) { pkg.isInstalled = true; }
  // Update only the affected install button - avoids a full list repaint for a single state change.
  const escaped = CSS.escape(id);
  const btn = listEl.querySelector(`.install-btn[data-pkg-id="${escaped}"]`) as HTMLButtonElement | null;
  if (btn) {
    btn.innerHTML = INSTALLED_SVG;
    btn.classList.remove('installing');
    btn.classList.add('installed');
    btn.title = 'Already installed';
    btn.disabled = true;
  }
}

function onInstallAllProgress(p: {
  status: string; current?: string; installed?: number; total?: number;
}): void {
  if (p.status === 'resolving') {
    installAllBtn.disabled = true;
    installAllBtn.textContent = 'Resolving dependency tree...';
    installProgress.classList.add('active');
    progressFill.style.width = '0%';
    progressLabel.textContent = 'Discovering core packages...';
  } else if (p.status === 'installing') {
    const name = p.current ? friendlyName(p.current) : '';
    const pct = p.total ? Math.round(((p.installed! + 1) / p.total) * 100) : 0;
    installAllBtn.textContent = `Installing ${p.installed! + 1}/${p.total}...`;
    progressFill.style.width = pct + '%';
    progressLabel.textContent = name;
  } else if (p.status === 'done') {
    installAllBtn.disabled = false;
    if (p.installed && p.installed > 0) {
      installAllBtn.textContent = `${p.installed}/${p.total} core symbols installed`;
      installAllBtn.disabled = true;
      progressFill.style.width = '100%';
      progressLabel.textContent = 'Complete!';
      setTimeout(() => { installProgress.classList.remove('active'); }, 3000);
    } else {
      installAllBtn.textContent = 'Install All Core';
      installProgress.classList.remove('active');
    }
  }
}

// AL Project / Setup
function onAlProjectInfo(p: {
  isALProject: boolean; appName?: string; appVersion?: string;
  platform?: string; application?: string; depCount?: number;
}): void {
  if (p.isALProject && p.appName) {
    setupBtn.title = `${p.appName}${p.platform ? ' · platform ' + p.platform : ''}${p.depCount ? ' · ' + p.depCount + ' deps' : ''}`;
    setupBtn.dataset.visible = 'true';
  } else {
    setupBtn.dataset.visible = '';
    hide(setupBtn);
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
      setupBtn.textContent = 'Setup Project';
      setupProgress.classList.remove('active');
    }
  }
}

// Updates
function onUpdatesAvailable(p: { updates: UpdateInfo[] }): void {
  currentUpdates = p.updates;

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
      versions.textContent = `${shortVersion(upd.installedVersion)} -> ${shortVersion(upd.latestVersion)}`;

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
  } else {
    hide(updatesBar);
  }
}

function onUpdateCheckProgress(_p: { status: string; checked?: number; total?: number }): void {
  // Progress is now silent - auto-check runs in background
}

function shortVersion(v: string): string {
  const parts = v.split('.');
  return parts.length > 2 ? `${parts[0]}.${parts[1]}` : v;
}

// Render

/** SVG checkmark reused for installed button state and onInstalled targeted update. */
const INSTALLED_SVG = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3.5 8.5 6.5 11.5 12.5 4.5"/></svg>';

/** Build a single package card element without touching the DOM. */
function createCard(pkg: PackageSummary, isAppSource: boolean): HTMLElement {
  const card = document.createElement('div');
  card.className = 'pkg-card';
  card.tabIndex = -1;
  card.dataset.pkgId = pkg.id;
  card.dataset.pkgTitle = pkg.title;
  card.dataset.pkgVersion = pkg.version;
  card.dataset.pkgDesc = pkg.description;
  card.dataset.pkgAuthors = pkg.authors.join('|');

  // Row 1: display name + badges/version
  const row = document.createElement('div');
  row.className = 'pkg-row';

  const name = document.createElement('span');
  name.className = 'pkg-name';
  name.textContent = isAppSource ? (pkg.title || friendlyName(pkg.id)) : friendlyName(pkg.id);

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
  card.appendChild(row);

  // Publisher line (AppSource only)
  if (isAppSource && pkg.authors.length > 0) {
    const pub = document.createElement('div');
    pub.className = 'pkg-publisher';
    pub.textContent = pkg.authors[0];
    pub.title = pkg.authors.join(', ');
    card.appendChild(pub);
  }

  // Description snippet
  if (pkg.description) {
    const desc = document.createElement('div');
    desc.className = 'pkg-desc';
    desc.textContent = pkg.description.length > 120 ? pkg.description.slice(0, 120) + '\u2026' : pkg.description;
    desc.title = pkg.description;
    card.appendChild(desc);
  }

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
    installBtn.innerHTML = INSTALLED_SVG;
    installBtn.classList.add('installed');
    installBtn.title = 'Already installed';
    installBtn.disabled = true;
  } else if (installingIds.has(pkg.id)) {
    installBtn.textContent = '...';
    installBtn.classList.add('installing');
    installBtn.disabled = true;
  } else {
    installBtn.textContent = 'Install';
  }

  sub.appendChild(idSpan);
  sub.appendChild(installBtn);
  card.appendChild(sub);

  return card;
}

let listDelegated = false;

/**
 * Render the package list.
 *
 * appendFrom === 0  --> full rebuild: clears the list and renders all packages.
 * appendFrom  >  0  --> incremental: only appends packages[appendFrom..] to the
 *                       existing DOM, avoiding the full repaint that causes scroll jitter.
 *
 * All DOM writes for a given call are batched into a DocumentFragment so the
 * browser performs a single layout pass rather than one per card.
 */
function render(appendFrom: number = 0): void {
  if (appendFrom === 0) {
    hide(welcomeEl);
    listEl.innerHTML = '';
    show(listEl);

    // Wire event delegation once; it persists across incremental appends because
    // new cards are children of the same listEl the listener is attached to.
    if (!listDelegated) {
      listDelegated = true;
      listEl.addEventListener('click', (e) => {
        const target = e.target as HTMLElement;

        // Install button click - update button in-place, no full list rebuild
        const btn = target.closest('.install-btn:not(.installed):not(.installing)') as HTMLButtonElement | null;
        if (btn) {
          e.stopPropagation();
          const pkgId = btn.dataset.pkgId;
          const pkgVer = btn.dataset.pkgVersion;
          if (pkgId && pkgVer) {
            installingIds.add(pkgId);
            btn.textContent = '...';
            btn.classList.add('installing');
            btn.disabled = true;
            vscode.postMessage({ type: 'install', payload: { packageId: pkgId, version: pkgVer } });
          }
          return;
        }

        // Card click -> open detail panel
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
  }

  const isAppSource = getActiveFeedId() === 'appsource-symbols';
  const toRender = appendFrom > 0 ? packages.slice(appendFrom) : packages;

  // Batch all new nodes into a DocumentFragment for a single DOM insertion
  const fragment = document.createDocumentFragment();
  for (const pkg of toRender) {
    fragment.appendChild(createCard(pkg, isAppSource));
  }
  listEl.appendChild(fragment);

  // Update count label and load-more sentinel
  if (packages.length > 0) {
    const feedId = getActiveFeedId();
    const filterTag = feedId !== 'appsource-symbols'
      ? ` · ${bcVersionSelect.value === 'latest' ? 'Latest' : `BC ${bcVersionSelect.value}`} · ${countrySelect.value === 'all' ? 'All' : countrySelect.value.toUpperCase()}`
      : '';
    countEl.textContent = packages.length < totalHits
      ? `Showing ${packages.length} of ${totalHits}${filterTag}`
      : `${packages.length} packages${filterTag}`;
    show(countEl);
  } else {
    hide(countEl);
  }

  if (packages.length < totalHits) { show(moreEl); } else { hide(moreEl); }
}

// Util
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
