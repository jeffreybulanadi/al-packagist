// Detail panel webview — Fluent Design (BC style)
import type { ExtensionMessage, PackageDetail, NuGetDependencyGroup } from '../../models/types';

declare function acquireVsCodeApi(): {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
};

const vscode = acquireVsCodeApi();
let currentDetail: PackageDetail | null = null;

// ─── DOM ───
const loadingEl = document.getElementById('loading')!;
const contentEl = document.getElementById('content')!;
const iconEl = document.getElementById('pkgIcon')!;
const titleEl = document.getElementById('pkgTitle')!;
const authorsEl = document.getElementById('pkgAuthors')!;
const badgesEl = document.getElementById('pkgBadges')!;
const installBtn = document.getElementById('installBtn') as HTMLButtonElement;
const versionSel = document.getElementById('versionSel') as HTMLSelectElement;
const descEl = document.getElementById('descText')!;
const metaEl = document.getElementById('metaGrid')!;
const tagsEl = document.getElementById('tagsArea')!;
const versionsEl = document.getElementById('versionsBody')!;
const depsEl = document.getElementById('depsContent')!;

// ─── Init ───
function init(): void {
  // Tabs
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = (btn as HTMLElement).dataset.tab!;
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`pane-${id}`)?.classList.add('active');
    });
  });

  installBtn.addEventListener('click', () => {
    if (!currentDetail) { return; }
    const version = versionSel.value || currentDetail.version;
    installBtn.disabled = true;
    installBtn.textContent = 'Installing...';
    vscode.postMessage({ type: 'install', payload: { packageId: currentDetail.id, version } });
  });

  // Event delegation for meta links (set once, never re-added)
  metaEl.addEventListener('click', (e) => {
    const link = (e.target as HTMLElement).closest('a[data-url]') as HTMLElement | null;
    if (link) {
      e.preventDefault();
      vscode.postMessage({ type: 'openExternal', payload: { url: link.dataset.url! } });
    }
  });

  // Event delegation for version table install buttons (set once)
  versionsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('.btn-outline') as HTMLButtonElement | null;
    if (btn && currentDetail && btn.dataset.version) {
      btn.disabled = true; btn.textContent = '...';
      vscode.postMessage({ type: 'install', payload: { packageId: currentDetail.id, version: btn.dataset.version } });
    }
  });

  vscode.postMessage({ type: 'ready' });
}

// ─── Messages ───
window.addEventListener('message', (event) => {
  const msg = event.data as ExtensionMessage;
  switch (msg.type) {
    case 'packageDetail': renderDetail(msg.payload); break;
    case 'installed': onInstalled(); break;
    case 'themeChanged': break;
  }
});

// ─── Render ───
function renderDetail(d: PackageDetail): void {
  currentDetail = d;

  iconEl.innerHTML = d.iconUrl
    ? `<img src="${esc(d.iconUrl)}" alt="" style="width:56px;height:56px;" />`
    : d.id.toLowerCase().startsWith('microsoft.')
      ? `<svg viewBox="0 0 23 23" xmlns="http://www.w3.org/2000/svg"><rect x="1" y="1" width="10" height="10" fill="#f25022"/><rect x="12" y="1" width="10" height="10" fill="#7fba00"/><rect x="1" y="12" width="10" height="10" fill="#00a4ef"/><rect x="12" y="12" width="10" height="10" fill="#ffb900"/></svg>`
      : `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none"><rect x="3" y="3" width="18" height="18" rx="2" stroke="currentColor" stroke-width="1.5"/><path d="M7 8h10M7 12h10M7 16h6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`;
  titleEl.textContent = d.title || d.id;
  authorsEl.textContent = d.authors.length ? d.authors.join(', ') : '';

  // Badges — single innerHTML instead of N appendChilds
  const badges: string[] = [];
  badges.push(`<span class="badge">${esc(d.version)}</span>`);
  badges.push(`<span class="badge">↓ ${fmt(d.totalDownloads)}</span>`);
  if (d.countryCode) { badges.push(`<span class="badge">${esc(d.countryCode.toUpperCase())}</span>`); }
  if (d.isInstalled) { badges.push(`<span class="badge badge-green">Installed</span>`); }
  badgesEl.innerHTML = badges.join('');

  // Version select — single innerHTML assignment instead of N appendChilds
  versionSel.innerHTML = d.versions.map(v =>
    `<option value="${esc(v.version)}">${esc(v.version)}</option>`
  ).join('');
  if (d.version && [...versionSel.options].some(o => o.value === d.version)) {
    versionSel.value = d.version;
  }

  installBtn.disabled = false;
  installBtn.textContent = 'Install';

  // Overview
  descEl.textContent = d.description || 'No description available.';
  metaEl.innerHTML = '';
  meta('Package ID', d.id);
  meta('Latest Version', d.version);
  meta('Published', fmtDate(d.published));
  if (d.projectUrl) { metaLink('Project', d.projectUrl, d.projectUrl); }
  if (d.licenseExpression) { meta('License', d.licenseExpression); }
  else if (d.licenseUrl) { metaLink('License', d.licenseUrl, 'View License'); }
  // No per-link listeners needed — event delegation handles clicks

  // Tags — single innerHTML
  tagsEl.innerHTML = d.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('');

  // Versions table — single innerHTML with data attributes (delegation handles clicks)
  versionsEl.innerHTML = d.versions.map(v =>
    `<tr><td>${esc(v.version)}</td><td>${v.published ? fmtDate(v.published) : '—'}</td><td><button class="btn-outline btn-sm" data-version="${esc(v.version)}">Install</button></td></tr>`
  ).join('');

  // Dependencies
  renderDeps(d.dependencies);

  loadingEl.classList.add('hidden');
  contentEl.classList.remove('hidden');
}

function renderDeps(groups: NuGetDependencyGroup[]): void {
  if (!groups || groups.length === 0) {
    depsEl.innerHTML = '<p class="muted">No dependencies.</p>';
    return;
  }
  depsEl.innerHTML = groups.map(g => {
    const deps = (!g.dependencies || g.dependencies.length === 0)
      ? '<p class="muted">None</p>'
      : `<ul>${g.dependencies.map(dep =>
          `<li><strong>${esc(dep.id)}</strong> <span class="muted">${esc(dep.range)}</span></li>`
        ).join('')}</ul>`;
    return `<div class="dep-group"><h4>${esc(g.targetFramework || 'Default')}</h4>${deps}</div>`;
  }).join('');
}

function onInstalled(): void {
  installBtn.disabled = false;
  installBtn.textContent = 'Installed';
  installBtn.classList.add('btn-success');
}

// ─── Helpers ───
function meta(label: string, value: string | HTMLElement): void {
  const dt = document.createElement('dt'); dt.textContent = label;
  const dd = document.createElement('dd');
  if (value instanceof HTMLElement) { dd.appendChild(value); } else { dd.textContent = value; }
  metaEl.append(dt, dd);
}
function metaLink(label: string, href: string, text: string): void {
  const a = document.createElement('a');
  a.href = '#'; a.dataset.url = href; a.textContent = text;
  meta(label, a);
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
function esc(s: string): string {
  const d = document.createElement('div'); d.textContent = s; return d.innerHTML;
}

init();
