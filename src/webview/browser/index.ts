// Browser webview -- Full-width grid + detail modal
import type { ExtensionMessage, PackageSummary, PackageDetail, DropdownOption, UpdateInfo, NuGetDependencyGroup } from '../../models/types';

declare function acquireVsCodeApi(): {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
};

const vscode = acquireVsCodeApi();

// State
let currentSkip = 0;
const PAGE_SIZE = 20;
let packages: PackageSummary[] = [];
let totalHits = 0;
let isLoading = false;
const installingIds = new Set<string>();
let debounce: ReturnType<typeof setTimeout> | null = null;
let focusIndex = -1;
let hasLoaded = false;
let currentUpdates: UpdateInfo[] = [];
let currentDetail: PackageDetail | null = null;

// DOM: Left Column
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

const setupBar = document.getElementById('setupBar')!;
const setupProjectName = document.getElementById('setupProjectName')!;
const setupDepCount = document.getElementById('setupDepCount')!;
const setupBtn = document.getElementById('setupBtn') as HTMLButtonElement;
const setupProgress = document.getElementById('setupProgress')!;
const setupProgressFill = document.getElementById('setupProgressFill')!;
const setupProgressLabel = document.getElementById('setupProgressLabel')!;

const updatesBar = document.getElementById('updatesBar')!;
const updateCount = document.getElementById('updateCount')!;
const updateAllBtn = document.getElementById('updateAllBtn') as HTMLButtonElement;
const updatesList = document.getElementById('updatesList')!;
const checkUpdatesBar = document.getElementById('checkUpdatesBar')!;
const checkUpdatesBtn = document.getElementById('checkUpdatesBtn') as HTMLButtonElement;

// DOM: Detail Modal
const modalBackdrop = document.getElementById('modalBackdrop')!;
const modalPanel = document.getElementById('modalPanel')!;
const modalClose = document.getElementById('modalClose')!;
const detailLoading = document.getElementById('detailLoading')!;
const detailContent = document.getElementById('detailContent')!;
const detailIcon = document.getElementById('pkgIcon')!;
const detailTitle = document.getElementById('pkgTitle')!;
const detailAuthors = document.getElementById('pkgAuthors')!;
const detailBadges = document.getElementById('pkgBadges')!;
const detailInstallBtn = document.getElementById('detailInstallBtn') as HTMLButtonElement;
const detailVersionSel = document.getElementById('detailVersionSel') as HTMLSelectElement;
const detailDesc = document.getElementById('descText')!;
const detailMeta = document.getElementById('metaGrid')!;
const detailTags = document.getElementById('tagsArea')!;
const detailVersionsBody = document.getElementById('versionsBody')!;
const detailDeps = document.getElementById('depsContent')!;

// Init
function init(): void {
  // Restore filter state
  const saved = vscode.getState() as { filtersOpen?: boolean; feedId?: string } | null;
  if (saved?.filtersOpen === false) {
    filterPanel.classList.remove('open');
  } else {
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
    const feedUrl = tab.dataset.url;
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
    debounce = setTimeout(() => { searchWrap.classList.remove('busy'); browse(); }, 300);
  });
  searchInput.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      if (debounce) { clearTimeout(debounce); }
      searchWrap.classList.remove('busy');
      browse();
    }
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

  moreBtn.addEventListener('click', () => {
    currentSkip += PAGE_SIZE;
    fetchPackages(false);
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

      openModal();
      vscode.postMessage({ type: 'getPackageDetail', payload: { packageId: p.id, title: p.title, version: p.version, description: p.description, authors: p.authors } });
    }
  });

  // Modal Close Handlers
  modalClose.addEventListener('click', closeModal);
  modalBackdrop.addEventListener('click', closeModal);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeModal(); }
  });

  // Detail Panel Init

  // Tab buttons (Overview / Versions / Dependencies)
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = (btn as HTMLElement).dataset.tab!;
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`pane-${id}`)?.classList.add('active');
    });
  });

  // Detail install button
  detailInstallBtn.addEventListener('click', () => {
    if (!currentDetail) { return; }
    const version = detailVersionSel.value || currentDetail.version;
    detailInstallBtn.disabled = true;
    detailInstallBtn.textContent = 'Installing...';
    vscode.postMessage({ type: 'install', payload: { packageId: currentDetail.id, version } });
  });

  // Event delegation for meta links
  detailMeta.addEventListener('click', (e) => {
    const link = (e.target as HTMLElement).closest('a[data-url]') as HTMLElement | null;
    if (link) {
      e.preventDefault();
      vscode.postMessage({ type: 'openExternal', payload: { url: link.dataset.url! } });
    }
  });

  // Event delegation for version table install buttons
  detailVersionsBody.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('.btn-outline') as HTMLButtonElement | null;
    if (btn && currentDetail && btn.dataset.version) {
      btn.disabled = true; btn.textContent = '...';
      vscode.postMessage({ type: 'install', payload: { packageId: currentDetail.id, version: btn.dataset.version } });
    }
  });

  vscode.postMessage({ type: 'ready' });
}

// Messages
window.addEventListener('message', (event) => {
  const msg = event.data as ExtensionMessage;
  switch (msg.type) {
    // Left column messages
    case 'searchResults': onResults(msg.payload); break;
    case 'loading': onLoading(msg.payload.isLoading); break;
    case 'error': onError(msg.payload.message); break;
    case 'installed': onInstalled(msg.payload.packageId, msg.payload.version); break;
    case 'feedReady': if (packages.length === 0) { browse(); } break;
    case 'installAllCoreProgress': onInstallAllProgress(msg.payload); break;
    case 'catalogReady': onCatalogReady(msg.payload); break;
    case 'countriesUpdated': onCountriesUpdated(msg.payload); break;
    case 'alProjectInfo': onAlProjectInfo(msg.payload); break;
    case 'setupProjectProgress': onSetupProgress(msg.payload); break;
    case 'updatesAvailable': onUpdatesAvailable(msg.payload); break;
    case 'updateCheckProgress': onUpdateCheckProgress(msg.payload); break;
    // Right column messages
    case 'packageDetail': renderDetail(msg.payload); break;
    case 'themeChanged': break;
  }
});

// Left Column: Focus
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
  const isMs = getActiveFeedId() === 'ms-symbols';
  installAllBtn.disabled = false;
  installAllBtn.textContent = 'Install All Core Symbols';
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
  if (options.some(o => o.value === previousValue)) {
    select.value = previousValue;
  } else if (defaultValue && options.some(o => o.value === defaultValue)) {
    select.value = defaultValue;
  }
}

// Skeleton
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

// Left Column: Message Handlers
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
  const feedId = getActiveFeedId();
  const isAppSource = feedId === 'appsource-symbols';
  if (packages.length === 0) {
    const hasQuery = isAppSource
      ? (publisherInput.value.trim() || extensionNameInput.value.trim())
      : searchInput.value.trim();
    emptyEl.textContent = hasQuery
      ? 'No results found. Try a different publisher or extension name.'
      : isAppSource ? 'No AppSource symbols found.' : 'No symbols found for this version / country.';
    show(emptyEl);
    hide(installAllBar);
  } else {
    hide(emptyEl);
    if (!searchInput.value.trim() && feedId === 'ms-symbols') {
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
    publisherInput.classList.add('searching');
    extensionNameInput.classList.add('searching');
    if (packages.length === 0) { showSkeleton(); }
  } else {
    searchInput.classList.remove('searching');
    publisherInput.classList.remove('searching');
    extensionNameInput.classList.remove('searching');
    hideSkeleton();
  }
}

function onError(msg: string): void {
  hideSkeleton();
  searchInput.classList.remove('searching');
  errorMsg.textContent = msg;
  show(errorEl);
}

function onInstalled(id: string, version?: string): void {
  // Update left column
  installingIds.delete(id);
  const pkg = packages.find(p => p.id === id);
  if (pkg) { pkg.isInstalled = true; }
  render();

  // Update right column if showing this package
  if (currentDetail && currentDetail.id === id) {
    detailInstallBtn.disabled = false;
    detailInstallBtn.textContent = 'Installed';
    detailInstallBtn.classList.add('btn-success');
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
      installAllBtn.textContent = 'Install All Core Symbols';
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
    setupProjectName.textContent = p.appName;
    const depInfo: string[] = [];
    if (p.platform) { depInfo.push(`platform ${p.platform}`); }
    if (p.depCount && p.depCount > 0) { depInfo.push(`${p.depCount} deps`); }
    setupDepCount.textContent = depInfo.join(' · ');
    show(setupBar);
  } else {
    hide(setupBar);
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

// Left Column: Render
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

      // Card click -> show detail in right column
      const card = target.closest('.pkg-card') as HTMLElement | null;
      if (card && card.dataset.pkgId) {
        // Highlight selected card
        listEl.querySelectorAll('.pkg-card').forEach(c => c.classList.remove('selected'));
        card.classList.add('selected');

        // Show loading in detail column
        hide(detailWelcome);
        show(detailLoading);
        hide(detailContent);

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
    const isAppSource = getActiveFeedId() === 'appsource-symbols';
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

    // Row 2: package ID + install button
    const sub = document.createElement('div');
    sub.className = 'pkg-sub';

    const idSpan = document.createElement('span');
    idSpan.className = 'pkg-id';
    idSpan.textContent = pkg.id;

    const cardInstallBtn = document.createElement('button');
    cardInstallBtn.className = 'install-btn';
    cardInstallBtn.dataset.pkgId = pkg.id;
    cardInstallBtn.dataset.pkgVersion = pkg.version;

    if (pkg.isInstalled) {
      cardInstallBtn.textContent = 'Installed';
      cardInstallBtn.classList.add('installed');
      cardInstallBtn.disabled = true;
    } else if (installingIds.has(pkg.id)) {
      cardInstallBtn.textContent = 'Installing...';
      cardInstallBtn.classList.add('installing');
      cardInstallBtn.disabled = true;
    } else {
      cardInstallBtn.textContent = 'Install';
    }

    sub.appendChild(idSpan);
    sub.appendChild(cardInstallBtn);

    card.appendChild(sub);
    listEl.appendChild(card);
  }

  if (packages.length > 0) {
    countEl.textContent = `${packages.length} of ${totalHits} packages`;
    show(countEl);
  } else { hide(countEl); }

  if (packages.length < totalHits) { show(moreEl); } else { hide(moreEl); }
}

// Right Column: Render Detail
function renderDetail(d: PackageDetail): void {
  currentDetail = d;

  detailIcon.innerHTML = d.iconUrl
    ? `<img src="${esc(d.iconUrl)}" alt="" style="width:56px;height:56px;" />`
    : d.id.toLowerCase().startsWith('microsoft.')
      ? `<svg viewBox="0 0 23 23" xmlns="http://www.w3.org/2000/svg"><rect x="1" y="1" width="10" height="10" fill="#f25022"/><rect x="12" y="1" width="10" height="10" fill="#7fba00"/><rect x="1" y="12" width="10" height="10" fill="#00a4ef"/><rect x="12" y="12" width="10" height="10" fill="#ffb900"/></svg>`
      : `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none"><rect x="3" y="3" width="18" height="18" rx="2" stroke="currentColor" stroke-width="1.5"/><path d="M7 8h10M7 12h10M7 16h6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`;
  detailTitle.textContent = d.title || d.id;
  detailAuthors.textContent = d.authors.length ? d.authors.join(', ') : '';

  // Badges
  const badges: string[] = [];
  badges.push(`<span class="badge">${esc(d.version)}</span>`);
  badges.push(`<span class="badge">↓ ${fmt(d.totalDownloads)}</span>`);
  if (d.countryCode) { badges.push(`<span class="badge">${esc(d.countryCode.toUpperCase())}</span>`); }
  if (d.isInstalled) { badges.push(`<span class="badge badge-green">Installed</span>`); }
  detailBadges.innerHTML = badges.join('');

  // Version select
  detailVersionSel.innerHTML = d.versions.map(v =>
    `<option value="${esc(v.version)}">${esc(v.version)}</option>`
  ).join('');
  if (d.version && [...detailVersionSel.options].some(o => o.value === d.version)) {
    detailVersionSel.value = d.version;
  }

  detailInstallBtn.disabled = false;
  detailInstallBtn.textContent = 'Install';
  detailInstallBtn.classList.remove('btn-success');

  // Overview
  detailDesc.textContent = d.description || 'No description available.';
  detailMeta.innerHTML = '';
  meta('Package ID', d.id);
  meta('Latest Version', d.version);
  meta('Published', fmtDate(d.published));
  if (d.projectUrl) { meta('Project', `<a href="#" data-url="${esc(d.projectUrl)}">${esc(d.projectUrl)}</a>`); }
  if (d.licenseExpression) { meta('License', d.licenseExpression); }
  else if (d.licenseUrl) { meta('License', `<a href="#" data-url="${esc(d.licenseUrl)}">View License</a>`); }

  // Tags
  detailTags.innerHTML = d.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('');

  // Versions table
  detailVersionsBody.innerHTML = d.versions.map(v =>
    `<tr><td>${esc(v.version)}</td><td>${v.published ? fmtDate(v.published) : '-'}</td><td><button class="btn-outline btn-sm" data-version="${esc(v.version)}">Install</button></td></tr>`
  ).join('');

  // Dependencies
  renderDeps(d.dependencies);

  hide(detailLoading);
  hide(detailWelcome);
  show(detailContent);
}

function renderDeps(groups: NuGetDependencyGroup[]): void {
  if (!groups || groups.length === 0) {
    detailDeps.innerHTML = '<p class="muted">No dependencies.</p>';
    return;
  }
  detailDeps.innerHTML = groups.map(g => {
    const deps = (!g.dependencies || g.dependencies.length === 0)
      ? '<p class="muted">None</p>'
      : `<ul>${g.dependencies.map(dep =>
          `<li><strong>${esc(dep.id)}</strong> <span class="muted">${esc(dep.range)}</span></li>`
        ).join('')}</ul>`;
    return `<div class="dep-group"><h4>${esc(g.targetFramework || 'Default')}</h4>${deps}</div>`;
  }).join('');
}

function meta(label: string, value: string): void {
  const dt = document.createElement('dt'); dt.textContent = label;
  const dd = document.createElement('dd'); dd.innerHTML = value;
  detailMeta.append(dt, dd);
}

// Shared Utilities
function friendlyName(id: string): string {
  const parts = id.split('.');
  if (parts.length >= 2 && parts[0].toLowerCase() === 'microsoft') {
    let name = parts[1];
    name = name.replace(/([a-z])([A-Z])/g, '$1 $2');
    return name;
  }
  return id;
}

function esc(s: string): string {
  const d = document.createElement('div'); d.textContent = s; return d.innerHTML;
}

function fmt(n: number): string {
  if (n >= 1e6) { return `${(n / 1e6).toFixed(1)}M`; }
  if (n >= 1e3) { return `${(n / 1e3).toFixed(1)}K`; }
  return n.toString();
}

function fmtDate(s: string): string {
  try { return new Date(s).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }); }
  catch { return s; }
}

function show(el: HTMLElement): void { el.classList.remove('hidden'); }
function hide(el: HTMLElement): void { el.classList.add('hidden'); }

init();
