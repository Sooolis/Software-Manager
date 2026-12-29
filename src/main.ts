import { icon } from './icons';
import { invoke } from '@tauri-apps/api/core';
import { illustration } from './art';
import { readStore, saveStore, status, labels, categories, colors, uid, escapeHtml as esc, dateLabel } from './store';
import type { AppItem } from './store';

type Page = 'overview' | 'apps' | 'updates' | 'history' | 'settings';
type Filter = 'all' | 'current' | 'pending' | 'planned';
const nav: { id: Page; label: string; icon: string }[] = [
  { id: 'overview', label: 'Vue d’ensemble', icon: 'grid' },
  { id: 'apps', label: 'Applications', icon: 'layers' },
  { id: 'updates', label: 'Mises à jour', icon: 'refresh' },
  { id: 'history', label: 'Historique', icon: 'history' },
  { id: 'settings', label: 'Paramètres', icon: 'settings' }
];
let data = readStore();
let page: Page = 'overview';
let filter: Filter = 'all';
let query = '';
let toastTimer = 0;
type NativeUpdate = { name: string; packageId: string; current: string; latest: string; source: string };
let detected: NativeUpdate[] = [];
let scanState: 'idle' | 'loading' | 'done' | 'error' = 'idle';
let scanError = '';
let installing = false;
const desktop = '__TAURI_INTERNALS__' in window;
const root = document.querySelector<HTMLDivElement>('#app')!;
const overlay = document.querySelector<HTMLDivElement>('#overlay')!;
const btn = (action: string, label: string, glyph: string, cls = 'button secondary', id = '') =>
  '<button class="'+cls+'" data-action="'+action+'" data-id="'+esc(id)+'">'+icon(glyph, 18)+label+'</button>';

function notify(message: string) {
  const toast = document.querySelector<HTMLElement>('#toast')!;
  toast.textContent = message;
  toast.classList.add('visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('visible'), 3200);
}
function persist() {
  try { saveStore(data); } catch { notify('Stockage local indisponible.'); }
}
function record(name: string, detail: string) {
  data.events.unshift({ id: uid(), appName: name, detail, date: new Date().toISOString() });
}
function go(next: Page, nextFilter: Filter = 'all') {
  page = next; filter = nextFilter; query = ''; render();
}
function render() {
  const pending = data.apps.filter(a => status(a) !== 'current').length;
  const title = nav.find(n => n.id === page)!.label;
  root.innerHTML = '<div class="shell"><aside class="sidebar">' +
    '<div class="brand"><div class="brand-mark">'+icon('layers', 26)+'</div><div><strong>VersionHub</strong><small>Gestion des logiciels</small></div></div>' +
    '<div class="nav-caption">ESPACE DE TRAVAIL</div><nav aria-label="Navigation principale">' +
    nav.slice(0,4).map(n => '<button class="nav-item '+(page === n.id ? 'active' : '')+'" data-action="nav" data-id="'+n.id+'" '+(page === n.id ? 'aria-current="page"' : '')+'>'+icon(n.icon)+'<span>'+n.label+'</span>'+(n.id === 'updates' && pending ? '<b class="nav-count">'+pending+'</b>' : '')+'</button>').join('') +
    '</nav><div class="side-bottom"><button class="nav-item '+(page === 'settings' ? 'active' : '')+'" data-action="nav" data-id="settings">'+icon('settings')+'<span>Paramètres</span></button>' +
    '<div class="workspace"><div class="workspace-icon">'+icon('monitor', 20)+'</div><div><strong>'+esc(data.workspace)+'</strong><small><i></i> Espace local</small></div></div></div></aside>' +
    '<div class="main-wrap"><header class="topbar"><div class="breadcrumb"><span>Espace de travail</span><em>/</em><strong>'+title+'</strong></div>' +
    '<label class="search">'+icon('search', 18)+'<input id="search" type="search" placeholder="Rechercher une application…" value="'+esc(query)+'" aria-label="Rechercher une application"/><kbd>/</kbd></label></header>' +
    '<main id="content"></main></div></div>';
  renderContent();
  root.querySelector<HTMLInputElement>('#search')!.addEventListener('input', e => {
    query = (e.target as HTMLInputElement).value;
    if (page === 'settings') {
      page = 'apps'; filter = 'all'; render();
      root.querySelector<HTMLInputElement>('#search')?.focus();
      return;
    }
    renderContent();
  });
}
function appIcon(a: AppItem) {
  const color = colors.includes(a.color) ? a.color : 'slate';
  const initials = a.name.trim().split(/\s+/).slice(0,2).map(s => s[0] || '').join('').toUpperCase();
  return '<span class="app-icon '+color+'">'+esc(initials)+'</span>';
}
function badge(a: AppItem) {
  const s = status(a);
  return '<span class="badge '+s+'"><i></i>'+labels[s]+'</span>';
}
function table(items: AppItem[], compact = false) {
  if (!items.length) return '<div class="empty">'+icon('box', 28)+'<strong>Aucune application à afficher</strong><span>Ajoutez une application ou modifiez vos filtres.</span></div>';
  return '<div class="table-scroll"><table><thead><tr><th>Application</th><th>Version installée</th><th>Dernière version</th><th>Statut</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>' +
    items.map(a => '<tr><td><div class="app-cell">'+appIcon(a)+'<div><strong>'+esc(a.name)+'</strong><small>'+esc(a.category)+(a.demo ? ' · Exemple' : '')+'</small></div></div></td>' +
      '<td><span class="version">'+esc(a.current)+'</span></td><td><span class="version">'+esc(a.latest)+'</span></td><td>'+badge(a)+(a.planned && status(a) === 'planned' && !compact ? '<small class="planned-date">'+dateLabel(a.planned)+'</small>' : '')+'</td>' +
      '<td><button class="icon-button" data-action="edit" data-id="'+esc(a.id)+'" aria-label="Modifier '+esc(a.name)+'" title="Modifier">'+icon('more')+'</button></td></tr>').join('') +
    '</tbody></table></div>';
}
function filtered() {
  return data.apps.filter(a => (page !== 'updates' || status(a) !== 'current') &&
    (filter === 'all' || status(a) === filter) &&
    (a.name+' '+a.category).toLocaleLowerCase('fr').includes(query.toLocaleLowerCase('fr').trim()));
}
function nativePanel() {
  const rows = detected.filter(a => a.name.toLowerCase().includes(query.toLowerCase()));
  return '<section class="panel native-panel"><div class="panel-heading"><div><h2>Détection Windows</h2><p>Rechercher les mises à jour proposées par WinGet.</p></div>' +
    (scanState === 'loading' ? '<span class="result-count">Recherche en cours…</span>' : btn('scan','Rechercher','refresh','button secondary')) + '</div>' +
    (scanState === 'error' ? '<div class="native-note">'+esc(scanError)+'</div>' : '') +
    (scanState === 'done' && !rows.length ? '<div class="native-note">Aucune mise à jour détectée pour cette recherche.</div>' : '') +
    (rows.length ? '<div class="native-list">'+rows.map(a => '<div class="native-row"><div><strong>'+esc(a.name)+'</strong><small>'+esc(a.current)+' → '+esc(a.latest)+' · '+esc(a.source)+'</small></div>' +
      btn('install-prompt','Installer','download','button secondary',String(detected.indexOf(a)))+'</div>').join('')+'</div>' : '') + '</section>';
}
async function scanNative() {
  if (!desktop) { scanState = 'error'; scanError = 'La détection WinGet nécessite l’application de bureau sous Windows.'; renderContent(); return; }
  if (scanState === 'loading' || installing) return;
  scanState = 'loading'; scanError = ''; detected = []; renderContent();
  try { detected = await invoke<NativeUpdate[]>('scan_updates'); scanState = 'done'; }
  catch (error) { scanState = 'error'; scanError = String(error) || 'La recherche a échoué.'; }
  if (page === 'updates') renderContent();
}
async function installNative(index: number) {
  const item = detected[index];
  if (!item || installing) return;
  installing = true; closeDialog(); notify('Installation en cours : '+item.name);
  try {
    await invoke('install_update', { packageId: item.packageId, source: item.source });
    detected = detected.filter(a => a !== item);
    record(item.name, 'Mise à jour WinGet terminée · '+item.latest);
    persist(); notify('Mise à jour terminée : '+item.name);
  } catch (error) {
    dialog('<div class="dialog-head"><h2>Installation interrompue</h2><button class="icon-button" data-action="close" aria-label="Fermer">'+icon('close')+'</button></div><p>'+esc(String(error))+'</p><div class="dialog-actions">'+btn('close','Fermer','close')+'</div>');
  } finally { installing = false; if (page === 'updates') renderContent(); }
}
function renderContent() {
  const el = document.querySelector<HTMLElement>('#content')!;
  const pending = data.apps.filter(a => status(a) !== 'current').length;
  const current = data.apps.length - pending;
  if (page === 'overview') {
    const stats = [
      { label: 'Applications suivies', value: data.apps.length, icon: 'box', color: 'violet', sub: 'Dans votre espace', target: 'apps' },
      { label: 'Mises à jour', value: pending, icon: 'refresh', color: 'amber', sub: 'À traiter', target: 'updates' },
      { label: 'Applications à jour', value: current, icon: 'check', color: 'green', sub: 'Versions synchronisées', target: 'current' }
    ];
    const items = filtered();
    el.innerHTML = '<div class="page-heading"><div><div class="eyebrow">CENTRE DE GESTION</div><h1>Tableau de bord</h1><p>Une vue claire de vos applications et de leurs versions.</p></div>' +
      btn('add', 'Ajouter une application', 'plus', 'button primary')+'</div>' +
      '<section class="hero"><div class="hero-copy"><div class="hero-tag"><i></i> SUIVI DES VERSIONS</div><h2>Gardez vos logiciels à jour.</h2><p>Retrouvez les versions disponibles et planifiez vos prochaines mises à jour.</p>' +
      btn('show-updates', 'Voir les mises à jour', 'arrow', 'button hero-button')+'</div>'+illustration+'</section>' +
      '<section class="stats" aria-label="Résumé">' + stats.map(s => '<button class="stat-card" data-action="stat" data-id="'+s.target+'"><div class="stat-top"><span class="stat-icon '+s.color+'">'+icon(s.icon, 22)+'</span><span class="stat-arrow">'+icon('arrow', 16)+'</span></div><div class="stat-value">'+s.value+'</div><strong>'+s.label+'</strong><small>'+s.sub+'</small></button>').join('')+'</section>' +
      '<section class="panel"><div class="panel-heading"><div><h2>Applications récentes</h2><p>'+(data.apps.some(a => a.demo) ? 'Inventaire local avec des exemples modifiables.' : 'Versions et statuts de votre inventaire.')+'</p></div>' +
      btn('all-apps', 'Tout voir', 'arrow', 'button text-button')+'</div>'+table(items.slice(0,5), true)+'</section>';
  } else if (page === 'apps' || page === 'updates') {
    const updatePage = page === 'updates';
    const choices: Filter[] = updatePage ? ['all','pending','planned'] : ['all','current','pending','planned'];
    const names: Record<Filter,string> = { all: 'Tous', current: 'À jour', pending: 'Disponible', planned: 'Planifiée' };
    el.innerHTML = '<div class="page-heading"><div><div class="eyebrow">ESPACE DE TRAVAIL</div><h1>'+(updatePage ? 'Mises à jour' : 'Applications')+'</h1><p>'+(updatePage ? 'Suivez les versions disponibles et planifiez leur installation.' : 'Gérez les applications et leurs versions enregistrées.')+'</p></div>'+
      btn('add','Ajouter une application','plus','button primary')+'</div>'+(updatePage ? nativePanel() : '')+'<section class="panel"><div class="filter-bar"><div class="tabs">'+
      choices.map(f => '<button class="tab '+(filter === f ? 'selected' : '')+'" data-action="filter" data-id="'+f+'">'+names[f]+'</button>').join('')+
      '</div><span class="result-count">'+filtered().length+' résultat(s)</span></div>'+table(filtered())+'</section>';
  } else if (page === 'history') {
    const events = data.events.filter(e => (e.appName+' '+e.detail).toLowerCase().includes(query.toLowerCase()));
    el.innerHTML = '<div class="page-heading"><div><div class="eyebrow">JOURNAL</div><h1>Historique</h1><p>Les modifications enregistrées dans votre espace.</p></div></div><section class="panel"><div class="panel-heading"><div><h2>Activité récente</h2><p>Événements classés du plus récent au plus ancien.</p></div></div>'+
      (events.length ? '<div class="event-list">'+events.map(e => '<div class="event"><span class="stat-icon violet">'+icon('history')+'</span><div><strong>'+esc(e.appName)+'</strong><p>'+esc(e.detail)+'</p></div><time>'+dateLabel(e.date,true)+'</time></div>').join('')+'</div>' : '<div class="empty">Aucun événement enregistré.</div>')+'</section>';
  } else {
    el.innerHTML = '<div class="page-heading"><div><div class="eyebrow">CONFIGURATION</div><h1>Paramètres</h1><p>Personnalisez votre espace local et vos données.</p></div></div>'+
      '<section class="panel settings-panel"><h2>Espace de travail</h2><form id="settings-form"><label>Nom de l’espace<input name="workspace" required maxlength="45" value="'+esc(data.workspace)+'"/></label><button class="button primary" type="submit">Enregistrer</button></form></section>'+
      '<section class="panel settings-panel"><h2>Données locales</h2><p>Exportez votre inventaire et votre historique au format JSON.</p><div class="actions">'+btn('export','Exporter les données','download')+btn('clear','Effacer les données','trash','button danger')+'</div></section>';
  }
}

function closeDialog() {
  overlay.querySelector('dialog')?.close();
  overlay.innerHTML = '';
}
function dialog(content: string) {
  closeDialog();
  overlay.innerHTML = '<dialog class="dialog">'+content+'</dialog>';
  const d = overlay.querySelector('dialog')!;
  d.addEventListener('close', () => { if (overlay.contains(d)) overlay.innerHTML = ''; });
  d.showModal();
}
function editApp(id = '') {
  const app = data.apps.find(a => a.id === id);
  const a: AppItem = app || { id: uid(), name: '', category: categories[0], current: '', latest: '', planned: '', color: 'violet' };
  dialog('<div class="dialog-head"><div><div class="eyebrow">APPLICATION</div><h2>'+(app ? 'Modifier l’application' : 'Ajouter une application')+'</h2></div><button class="icon-button" data-action="close" aria-label="Fermer">'+icon('close')+'</button></div>'+
    '<form id="app-form" data-id="'+esc(a.id)+'"><label>Nom de l’application<input name="name" required maxlength="70" value="'+esc(a.name)+'" placeholder="Ex. Blender"/></label>'+
    '<label>Catégorie<select name="category">'+categories.map(c => '<option '+(c === a.category ? 'selected' : '')+'>'+c+'</option>').join('')+'</select></label>'+
    '<div class="form-row"><label>Version installée<input name="current" required maxlength="40" value="'+esc(a.current)+'" placeholder="Ex. 1.0"/></label>'+
    '<label>Dernière version<input name="latest" required maxlength="40" value="'+esc(a.latest)+'" placeholder="Ex. 1.1"/></label></div>'+
    '<label>Date prévue <span class="optional">facultatif</span><input type="date" name="planned" value="'+esc(a.planned)+'"/></label>'+
    '<label>Couleur<select name="color">'+colors.map((c,i) => '<option value="'+c+'" '+(a.color === c ? 'selected' : '')+'>'+['Violet','Bleu','Orange','Turquoise','Rose','Ardoise'][i]+'</option>').join('')+'</select></label>'+
    '<div class="dialog-actions">'+(app ? btn('delete','Supprimer','trash','button danger',a.id) : '')+
    (app && status(app) !== 'current' ? btn('complete','Marquer à jour','check','button secondary',a.id) : '')+
    '<button type="submit" class="button primary">Enregistrer</button></div></form>');
  overlay.querySelector<HTMLButtonElement>('[data-action="delete"]')?.setAttribute('type','button');
  overlay.querySelector<HTMLButtonElement>('[data-action="complete"]')?.setAttribute('type','button');
}
function confirmAction(title: string, message: string, action: string, id = '') {
  dialog('<div class="dialog-head"><h2>'+title+'</h2><button class="icon-button" data-action="close" aria-label="Fermer">'+icon('close')+'</button></div><p>'+message+'</p><div class="dialog-actions">'+
    btn('close','Annuler','close')+btn(action,'Confirmer','trash','button danger',id)+'</div>');
}
document.addEventListener('click', e => {
  const b = (e.target as Element).closest<HTMLButtonElement>('button[data-action]');
  if (!b) return;
  const action = b.dataset.action;
  const id = b.dataset.id || '';
  if (action === 'nav') go(id as Page);
  else if (action === 'show-updates') go('updates');
  else if (action === 'all-apps') go('apps');
  else if (action === 'stat') {
    if (id === 'current') go('apps','current');
    else go(id as Page);
  }
  else if (action === 'filter') { filter = id as Filter; renderContent(); }
  else if (action === 'add') editApp();
  else if (action === 'scan') void scanNative();
  else if (action === 'install-prompt') {
    const item = detected[Number(id)];
    if (item && !installing) dialog('<div class="dialog-head"><h2>Installer la mise à jour ?</h2><button class="icon-button" data-action="close" aria-label="Fermer">'+icon('close')+'</button></div><p>'+esc(item.name)+' sera mis à jour vers '+esc(item.latest)+' via WinGet. Une demande d’autorisation Windows peut apparaître.</p><div class="dialog-actions">'+btn('close','Annuler','close')+btn('install-confirm','Installer','download','button primary',id)+'</div>');
  }
  else if (action === 'install-confirm') void installNative(Number(id));
  else if (action === 'edit') editApp(id);
  else if (action === 'close') closeDialog();
  else if (action === 'delete') confirmAction('Supprimer l’application ?', 'Cette application sera retirée de votre inventaire.', 'confirm-delete', id);
  else if (action === 'confirm-delete') {
    const a = data.apps.find(x => x.id === id);
    if (a) { data.apps = data.apps.filter(x => x.id !== id); record(a.name,'Application supprimée'); persist(); }
    closeDialog(); render(); notify('Application supprimée.');
  }
  else if (action === 'complete') {
    const a = data.apps.find(x => x.id === id);
    if (a) { a.current = a.latest; a.planned = ''; record(a.name,'Version '+a.current+' marquée à jour'); persist(); }
    closeDialog(); render(); notify('Version marquée à jour.');
  }
  else if (action === 'clear') confirmAction('Effacer les données ?', 'Toutes les applications et tout l’historique local seront supprimés.', 'confirm-clear');
  else if (action === 'confirm-clear') {
    data.apps = []; data.events = []; data.checked = null; persist(); closeDialog(); render(); notify('Données effacées.');
  }
  else if (action === 'export') {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'versionhub-export.json'; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
});
document.addEventListener('submit', e => {
  const form = e.target as HTMLFormElement;
  if (form.id !== 'app-form' && form.id !== 'settings-form') return;
  e.preventDefault();
  const fd = new FormData(form);
  const val = (key: string) => String(fd.get(key) || '').trim();
  if (form.id === 'settings-form') {
    if (!val('workspace')) return;
    data.workspace = val('workspace'); persist(); render(); notify('Paramètres enregistrés.'); return;
  }
  if (!val('name') || !val('current') || !val('latest')) return;
  const a: AppItem = { id: form.dataset.id!, name: val('name'), category: val('category'), current: val('current'), latest: val('latest'), planned: val('planned'), color: val('color') };
  if (a.current === a.latest) a.planned = '';
  const index = data.apps.findIndex(x => x.id === a.id);
  if (index >= 0) data.apps[index] = a; else data.apps.unshift(a);
  record(a.name, index >= 0 ? 'Informations mises à jour' : 'Application ajoutée · version '+a.current);
  persist(); closeDialog(); render(); notify('Application enregistrée.');
});
document.addEventListener('keydown', e => {
  if (e.key === '/' && !overlay.querySelector('dialog[open]') && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLSelectElement) && !(e.target instanceof HTMLTextAreaElement)) {
    e.preventDefault(); root.querySelector<HTMLInputElement>('#search')?.focus();
  }
});
render();
