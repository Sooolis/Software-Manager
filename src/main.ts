import { invoke } from '@tauri-apps/api/core';
import { version as appVersion } from '../package.json';
import { icon } from './icons';
import { illustration } from './art';
import { readStore, saveStore, esc, uid, dateLabel } from './store';
import type { InstalledApp, NativeUpdate, UpdateInfo, CatalogApp, ResolvedVersion } from './store';

type Page = 'overview' | 'apps' | 'updates' | 'history' | 'settings';
const nav: { id: Page; label: string; icon: string }[] = [
  { id: 'overview', label: 'Vue d’ensemble', icon: 'grid' },
  { id: 'apps', label: 'Applications', icon: 'layers' },
  { id: 'updates', label: 'Mises à jour', icon: 'refresh' },
  { id: 'history', label: 'Historique', icon: 'history' },
  { id: 'settings', label: 'Paramètres', icon: 'settings' }
];
const root = document.querySelector<HTMLDivElement>('#app')!;
const overlay = document.querySelector<HTMLDivElement>('#overlay')!;
const desktop = '__TAURI_INTERNALS__' in window;
const data = readStore();
let page: Page = 'overview';
let query = '';
let apps: InstalledApp[] = [];
let updates: NativeUpdate[] = [];
let catalog: CatalogApp[] = [];
let appCatalog = new Map<string, CatalogApp>();
let resolving = false;
let resolvedCount = 0;
let resolveTotal = 0;
let refreshing = false;
let refreshQueued = false;
let inventoryState: 'loading' | 'done' | 'error' = 'loading';
let updateState: 'loading' | 'done' | 'error' = 'loading';
let inventoryError = '';
let updateError = '';
let release: UpdateInfo | null = null;
let releaseState: 'idle' | 'loading' | 'done' | 'error' = 'idle';
let releaseError = '';
let busy = false;
let timer = 0;
const button = (action: string, label: string, glyph: string, cls = 'button secondary', id = '') =>
  '<button type="button" class="'+cls+'" data-action="'+action+'" data-id="'+esc(id)+'">'+icon(glyph,18)+label+'</button>';
function notify(message: string) {
  const toast = document.querySelector<HTMLElement>('#toast')!;
  toast.textContent = message; toast.classList.add('visible');
  window.clearTimeout(timer); timer = window.setTimeout(() => toast.classList.remove('visible'), 3500);
}
function save() {
  try { saveStore(data); } catch { notify('Stockage local indisponible.'); }
}
function record(name: string, detail: string) {
  data.events.unshift({ id: uid(), appName: name, detail, date: new Date().toISOString() }); save();
}
function navigate(next: Page) { page = next; query = ''; render(); }
function render() {
  root.innerHTML = '<div class="shell"><aside class="sidebar"><div class="brand"><div class="brand-mark">'+icon('layers',26)+'</div><div><strong>VersionHub</strong><small>Gestion des logiciels</small></div></div>'+
    '<div class="nav-caption">ESPACE DE TRAVAIL</div><nav aria-label="Navigation principale">'+nav.slice(0,4).map(n =>
      '<button class="nav-item '+(page === n.id ? 'active' : '')+'" data-action="nav" data-id="'+n.id+'" aria-label="'+n.label+'">'+icon(n.icon)+'<span>'+n.label+'</span>'+
      (n.id === 'updates' && updates.length ? '<b class="nav-count">'+updates.length+'</b>' : '')+'</button>').join('')+
    '</nav><div class="side-bottom"><button class="nav-item '+(page === 'settings' ? 'active' : '')+'" data-action="nav" data-id="settings" aria-label="Paramètres">'+icon('settings')+'<span>Paramètres</span></button>'+
    '<div class="workspace"><div class="workspace-icon">'+icon('monitor')+'</div><div><strong>'+esc(data.workspace)+'</strong><small><i></i> Espace local</small></div></div></div></aside>'+
    '<div class="main-wrap"><header class="topbar"><div class="breadcrumb"><span>Espace de travail</span><em>/</em><strong>'+nav.find(n => n.id === page)!.label+'</strong></div>'+
    '<div class="top-actions"><label class="search">'+icon('search',18)+'<input id="search" type="search" placeholder="Rechercher une application…" value="'+esc(query)+'" aria-label="Rechercher une application"/><kbd>/</kbd></label>'+
    '<button class="icon-button release-indicator" data-action="nav" data-id="settings" title="Mise à jour de VersionHub" aria-label="Mise à jour de VersionHub">'+icon('refresh')+(release?.available ? '<i></i>' : '')+'</button></div></header><main id="content"></main></div></div>';
  renderContent();
  root.querySelector<HTMLInputElement>('#search')!.addEventListener('input', e => {
    query = (e.target as HTMLInputElement).value; renderContent();
  });
}
function normalizeName(name: string) {
  return name.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr').replace(/[^\p{L}\p{N}]/gu, '');
}
function reconcileInventory() {
  appCatalog = new Map();
  const used = new Set<string>();
  const key = (c: CatalogApp) => c.source+':'+c.packageId;
  for (const app of apps) {
    const matches = catalog.filter(c => !used.has(key(c)) && normalizeName(c.name) === normalizeName(app.name));
    const match = matches.find(c => c.current === app.version) || (matches.length === 1 ? matches[0] : undefined);
    if (match) { appCatalog.set(app.id, match); used.add(key(match)); }
  }
  for (const c of catalog) {
    if (used.has(key(c))) continue;
    const app: InstalledApp = { id: 'catalog:'+key(c), name: c.name, version: c.current, publisher: '' };
    apps.push(app); appCatalog.set(app.id, c); used.add(key(c));
  }
  apps.sort((a,b) => a.name.localeCompare(b.name, 'fr'));
  updates = catalog.filter(c => c.updateAvailable && c.latest).map(c => ({
    name: c.name, packageId: c.packageId, current: c.current, latest: c.latest!, source: c.source
  }));
}
function matchUpdate(a: InstalledApp) {
  return appCatalog.get(a.id);
}
function appIcon(name: string) {
  const colors = ['violet','blue','orange','teal','pink','slate'];
  const color = colors[Array.from(name).reduce((n,c) => n+c.charCodeAt(0),0)%colors.length];
  const initials = name.trim().split(/\s+/).slice(0,2).map(s => s[0] || '').join('').toUpperCase();
  return '<span class="app-icon '+color+'">'+esc(initials)+'</span>';
}
function inventoryTable(list: InstalledApp[]) {
  if (inventoryState === 'loading') return '<div class="empty">Lecture de l’inventaire Windows…</div>';
  if (inventoryState === 'error') return '<div class="native-note">'+esc(inventoryError)+'</div>';
  if (!list.length) return '<div class="empty">'+icon('box',28)+'<strong>Aucune application trouvée</strong></div>';
  return '<div class="table-scroll"><table><thead><tr><th>Application</th><th>Version installée</th><th>Dernière version</th><th>Statut</th></tr></thead><tbody>'+
    list.map(a => {
      const u = matchUpdate(a);
      const latest = u?.latest || (u && resolving ? 'Recherche…' : '—');
      const status = !u ? (updateState === 'done' ? 'Non associée' : 'À vérifier') :
        u.updateAvailable ? 'Disponible' : !u.latest ? 'Version inconnue' :
        u.current === u.latest ? 'À jour' : 'À comparer';
      return '<tr><td><div class="app-cell">'+appIcon(a.name)+'<div><strong>'+esc(a.name)+'</strong><small>'+esc(a.publisher || 'Éditeur non renseigné')+'</small></div></div></td>'+
        '<td><span class="version">'+esc(a.version || '—')+'</span></td><td><span class="version">'+esc(latest)+'</span></td>'+
        '<td><span class="badge '+(u?.updateAvailable ? 'pending' : status === 'À jour' ? 'current' : 'neutral')+'"><i></i>'+status+'</span></td></tr>';
    }).join('')+'</tbody></table></div>';
}
function heading(eyebrow: string, title: string, description: string, action = '') {
  return '<div class="page-heading"><div><div class="eyebrow">'+eyebrow+'</div><h1>'+title+'</h1><p>'+description+'</p></div>'+action+'</div>';
}
function renderContent() {
  const el = document.querySelector<HTMLElement>('#content')!;
  const term = query.trim().toLocaleLowerCase('fr');
  const filtered = apps.filter(a => (a.name+' '+a.publisher).toLocaleLowerCase('fr').includes(term));
  const refresh = button('refresh','Actualiser','refresh');
  const catalogNote = updateState === 'error'
    ? '<div class="native-note">'+esc(updateError)+'</div>'
    : resolving ? '<div class="native-note">Recherche des versions WinGet · '+resolvedCount+' / '+resolveTotal+'</div>' : '';
  if (page === 'overview') {
    const stats = [
      { label: 'Applications installées', value: inventoryState === 'done' ? apps.length : '—', glyph: 'box', color: 'violet', sub: 'Inventaire Windows', target: 'apps' },
      { label: 'Mises à jour', value: updateState === 'done' ? updates.length : '—', glyph: 'refresh', color: 'amber', sub: 'Signalées par WinGet', target: 'updates' },
      { label: 'Mises à jour planifiées', value: Object.keys(data.plans).filter(k => updates.some(u => u.packageId === k)).length, glyph: 'clock', color: 'green', sub: 'Dates enregistrées', target: 'updates' }
    ];
    el.innerHTML = heading('CENTRE DE GESTION','Tableau de bord','Votre inventaire réel et les mises à jour disponibles.',refresh)+
      (release?.available ? '<section class="panel update-banner"><div><strong>VersionHub '+esc(release.version)+' est disponible</strong><p>Une nouvelle release est publiée sur GitHub.</p></div>'+button('self-install','Mettre à jour','download','button primary')+'</section>' : '')+
      '<section class="hero"><div class="hero-copy"><div class="hero-tag"><i></i> SUIVI DES VERSIONS</div><h2>Vos logiciels, en un seul endroit.</h2><p>Consultez les applications installées et les mises à jour proposées par WinGet.</p>'+
      button('nav','Voir les mises à jour','arrow','button hero-button','updates')+'</div>'+illustration+'</section>'+
      '<section class="stats">'+stats.map(s => '<button class="stat-card" data-action="nav" data-id="'+s.target+'"><div class="stat-top"><span class="stat-icon '+s.color+'">'+icon(s.glyph,22)+'</span><span class="stat-arrow">'+icon('arrow',16)+'</span></div><div class="stat-value">'+s.value+'</div><strong>'+s.label+'</strong><small>'+s.sub+'</small></button>').join('')+'</section>'+
      '<section class="panel"><div class="panel-heading"><div><h2>Applications installées</h2><p>Inventaire détecté sur ce PC.</p></div>'+button('nav','Tout voir','arrow','button text-button','apps')+'</div>'+catalogNote+inventoryTable(filtered.slice(0,5))+'</section>';
  } else if (page === 'apps') {
    el.innerHTML = heading('INVENTAIRE','Applications','Applications enregistrées dans Windows sur ce PC.',refresh)+
      '<section class="panel"><div class="panel-heading"><div><h2>Inventaire Windows</h2><p>'+filtered.length+' application(s) affichée(s). Versions fournies par WinGet lorsqu’une fiche est associée.</p></div></div>'+catalogNote+inventoryTable(filtered)+'</section>';
  } else if (page === 'updates') {
    const list = updates.filter(u => u.name.toLocaleLowerCase('fr').includes(term));
    el.innerHTML = heading('VERSIONS','Mises à jour','Versions disponibles selon WinGet.',refresh)+
      '<section class="panel"><div class="panel-heading"><div><h2>Disponibles sur ce PC</h2><p>Installation individuelle via WinGet.</p></div></div>'+
      (updateState === 'loading' ? '<div class="empty">Recherche des mises à jour…</div>' :
       updateState === 'error' ? '<div class="native-note">'+esc(updateError)+'</div>' :
       !list.length ? '<div class="empty">'+icon('check',28)+'<strong>Aucune mise à jour signalée</strong></div>' :
       '<div class="native-list">'+list.map(u => '<div class="native-row"><div class="app-cell">'+appIcon(u.name)+'<div><strong>'+esc(u.name)+'</strong><small>'+esc(u.current)+' → '+esc(u.latest)+(data.plans[u.packageId] ? ' · Prévue le '+dateLabel(data.plans[u.packageId]) : '')+'</small></div></div>'+
        '<div class="actions inline">'+button('plan','Planifier','clock','button secondary',u.packageId)+button('install','Installer','download','button primary',u.packageId)+'</div></div>').join('')+'</div>')+'</section>';
  } else if (page === 'history') {
    const events = data.events.filter(e => (e.appName+' '+e.detail).toLowerCase().includes(term));
    el.innerHTML = heading('JOURNAL','Historique','Actions enregistrées sur ce PC.')+'<section class="panel"><div class="panel-heading"><h2>Activité récente</h2></div>'+
      (events.length ? '<div class="event-list">'+events.map(e => '<div class="event"><span class="stat-icon violet">'+icon('history')+'</span><div><strong>'+esc(e.appName)+'</strong><p>'+esc(e.detail)+'</p></div><time>'+dateLabel(e.date)+'</time></div>').join('')+'</div>' : '<div class="empty">Aucune activité enregistrée.</div>')+'</section>';
  } else {
    el.innerHTML = heading('CONFIGURATION','Paramètres','Gérez votre espace et VersionHub.')+
      '<section class="panel settings-panel"><h2>VersionHub</h2><p>Version installée '+esc(appVersion)+' · Mises à jour depuis GitHub.</p>'+
      '<div class="actions">'+button('check-release',releaseState === 'loading' ? 'Vérification…' : 'Vérifier sur GitHub','refresh')+
      (release?.available ? button('self-install','Installer '+esc(release.version),'download','button primary') : '')+'</div>'+
      (releaseState === 'error' ? '<p class="inline-error">'+esc(releaseError)+'</p>' :
       releaseState === 'done' && release ? '<p>'+(release.available ? 'Nouvelle version disponible.' : 'VersionHub est à jour.')+'</p>' : '')+'</section>'+
      '<section class="panel settings-panel"><h2>Espace local</h2><form id="settings-form"><label>Nom de l’espace<input name="workspace" required maxlength="45" value="'+esc(data.workspace)+'"/></label><button class="button primary">Enregistrer</button></form></section>';
  }
}
type CachedVersion = { latest: string; at: number };
const cacheKey = 'versionhub.winget.versions.v1';
function readVersionCache(): Record<string, CachedVersion> {
  try { return JSON.parse(localStorage.getItem(cacheKey) || '{}') as Record<string, CachedVersion>; }
  catch { return {}; }
}
async function resolveCatalog(force: boolean) {
  const cache = readVersionCache();
  const key = (c: { source: string; packageId: string }) => c.source+':'+c.packageId;
  const missing: CatalogApp[] = [];
  for (const c of catalog) {
    if (c.latest) continue;
    const saved = cache[key(c)];
    if (!force && saved && typeof saved.latest === 'string' && Date.now() - saved.at < 6*3600000) {
      c.latest = saved.latest;
    } else missing.push(c);
  }
  resolving = missing.length > 0; resolvedCount = 0; resolveTotal = missing.length;
  renderContent();
  for (let i = 0; i < missing.length; i += 6) {
    const batch = missing.slice(i,i+6);
    try {
      const results = await invoke<ResolvedVersion[]>('resolve_versions', {
        packages: batch.map(c => ({ packageId: c.packageId, source: c.source }))
      });
      for (const result of results) {
        const c = batch.find(x => key(x) === key(result));
        if (c && result.latest) {
          c.latest = result.latest; cache[key(c)] = { latest: result.latest, at: Date.now() };
        }
      }
      try { localStorage.setItem(cacheKey,JSON.stringify(cache)); } catch { /* Cache facultatif. */ }
    } catch { /* Les fiches indisponibles restent sans version. */ }
    resolvedCount += batch.length; renderContent();
  }
  resolving = false; renderContent();
}
async function refresh(force = false) {
  if (refreshing) { if (force) refreshQueued = true; return; }
  refreshing = true;
  inventoryState = 'loading'; updateState = 'loading'; inventoryError = ''; updateError = '';
  apps = []; catalog = []; updates = []; appCatalog.clear(); render();
  try {
    if (!desktop) throw new Error('L’inventaire nécessite VersionHub sur Windows.');
    const [, catalogReady] = await Promise.all([
      (async () => {
        try { apps = await invoke<InstalledApp[]>('scan_inventory'); inventoryState = 'done'; }
        catch (e) { inventoryState = 'error'; inventoryError = String(e); }
      })(),
      (async () => {
        try { catalog = await invoke<CatalogApp[]>('scan_catalog'); updateState = 'done'; return true; }
        catch (e) { updateState = 'error'; updateError = String(e); return false; }
      })()
    ]);
    reconcileInventory(); render();
    if (catalogReady) await resolveCatalog(force);
  } catch (e) {
    inventoryState = 'error'; updateState = 'error'; inventoryError = String(e); updateError = String(e); render();
  } finally {
    refreshing = false;
    if (refreshQueued) { refreshQueued = false; void refresh(true); }
  }
}
async function checkRelease() {
  if (releaseState === 'loading') return;
  releaseState = 'loading'; if (page === 'settings') renderContent();
  try {
    if (!desktop) throw new Error('La mise à jour nécessite l’application de bureau.');
    release = await invoke<UpdateInfo>('check_app_update'); releaseState = 'done';
  } catch (e) { releaseState = 'error'; releaseError = String(e); }
  render();
}
function closeDialog() { overlay.querySelector('dialog')?.close(); overlay.innerHTML = ''; }
function modal(title: string, content: string) {
  closeDialog();
  overlay.innerHTML = '<dialog class="dialog"><div class="dialog-head"><h2>'+esc(title)+'</h2><button class="icon-button" data-action="close" aria-label="Fermer">'+icon('close')+'</button></div>'+content+'</dialog>';
  const d = overlay.querySelector('dialog')!;
  d.addEventListener('close', () => { if (overlay.contains(d)) overlay.innerHTML = ''; });
  d.showModal();
}
async function installPackage(id: string) {
  const u = updates.find(x => x.packageId === id);
  if (!u || busy) return;
  busy = true; closeDialog(); notify('Installation en cours : '+u.name);
  try {
    await invoke('install_update',{ packageId: u.packageId, source: u.source });
    delete data.plans[id]; record(u.name,'Mise à jour installée · '+u.latest);
    notify('Mise à jour terminée.');
    await refresh(true);
  } catch (e) { modal('Installation interrompue','<p>'+esc(String(e))+'</p>'+button('close','Fermer','close')); }
  finally { busy = false; }
}
async function installSelf() {
  if (busy) return;
  busy = true; closeDialog(); notify('Téléchargement de VersionHub en cours…');
  try {
    record('VersionHub','Installation de la nouvelle version demandée');
    await invoke('install_app_update');
  } catch (e) { modal('Mise à jour interrompue','<p>'+esc(String(e))+'</p>'+button('close','Fermer','close')); }
  finally { busy = false; }
}
document.addEventListener('click', e => {
  const b = (e.target as Element).closest<HTMLButtonElement>('button[data-action]');
  if (!b) return;
  const action = b.dataset.action; const id = b.dataset.id || '';
  if (action === 'nav') navigate(id as Page);
  else if (action === 'refresh') void refresh(true);
  else if (action === 'close') closeDialog();
  else if (action === 'check-release') void checkRelease();
  else if (action === 'install') {
    const u = updates.find(x => x.packageId === id);
    if (u) modal('Installer la mise à jour ?', '<p>'+esc(u.name)+' · '+esc(u.latest)+' via WinGet.</p><div class="dialog-actions">'+button('close','Annuler','close')+button('confirm-install','Installer','download','button primary',id)+'</div>');
  } else if (action === 'confirm-install') void installPackage(id);
  else if (action === 'plan') {
    const u = updates.find(x => x.packageId === id);
    if (u) modal('Planifier '+u.name,'<form id="plan-form" data-id="'+esc(id)+'"><label>Date prévue<input type="date" name="date" required value="'+esc(data.plans[id] || '')+'"/></label><div class="dialog-actions">'+button('close','Annuler','close')+'<button class="button primary">Enregistrer</button></div></form>');
  } else if (action === 'self-install' && release?.available) {
    modal('Mettre à jour VersionHub ?', '<p>La version '+esc(release.version)+' sera téléchargée depuis GitHub. VersionHub se fermera pour lancer l’installateur Windows.</p><div class="dialog-actions">'+button('close','Annuler','close')+button('confirm-self','Télécharger et installer','download','button primary')+'</div>');
  } else if (action === 'confirm-self') void installSelf();
});
document.addEventListener('submit', e => {
  const form = e.target as HTMLFormElement;
  if (form.id !== 'settings-form' && form.id !== 'plan-form') return;
  e.preventDefault(); const fd = new FormData(form);
  if (form.id === 'settings-form') {
    const name = String(fd.get('workspace') || '').trim();
    if (name) { data.workspace = name; save(); render(); notify('Paramètres enregistrés.'); }
  } else {
    const date = String(fd.get('date') || '');
    if (date && form.dataset.id) { data.plans[form.dataset.id] = date; record(form.dataset.id,'Mise à jour prévue le '+dateLabel(date)); closeDialog(); render(); notify('Date enregistrée.'); }
  }
});
document.addEventListener('keydown', e => {
  if (e.key === '/' && !overlay.querySelector('dialog[open]') && !(e.target instanceof HTMLInputElement)) {
    e.preventDefault(); root.querySelector<HTMLInputElement>('#search')?.focus();
  }
});
render(); void refresh(); void checkRelease();
