export type InstalledApp = { id: string; name: string; version: string; publisher: string };
export type NativeUpdate = { name: string; packageId: string; current: string; latest: string; source: string };
export type CatalogApp = { name: string; packageId: string; current: string; latest: string | null; source: string; updateAvailable: boolean };
export type ResolvedVersion = { packageId: string; source: string; latest: string | null };
export type UpdateInfo = { version: string; current: string; available: boolean; releaseUrl: string };
export type EventItem = { id: string; appName: string; detail: string; date: string };
export type Store = { events: EventItem[]; plans: Record<string,string>; workspace: string };
const key = 'versionhub.local.v2';
export function readStore(): Store {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const data = JSON.parse(raw) as Store;
      if (Array.isArray(data.events) && data.plans && typeof data.workspace === 'string') return data;
    }
    const old = localStorage.getItem('versionhub.store.v1');
    if (old) {
      const previous = JSON.parse(old) as { workspace?: string; events?: EventItem[]; apps?: { name: string; demo?: boolean; id: string; planned: string }[] };
      const demos = new Set((previous.apps || []).filter(a => a.demo).map(a => a.name));
      return {
        workspace: previous.workspace || 'Mon espace', plans: {},
        events: (previous.events || []).filter(e => !demos.has(e.appName) && !e.detail.includes('exemple'))
      };
    }
  } catch { /* Start with an empty workspace when storage is unavailable. */ }
  return { workspace: 'Mon espace', events: [], plans: {} };
}
export function saveStore(data: Store) { localStorage.setItem(key, JSON.stringify(data)); }
export function uid() { return crypto.randomUUID(); }
export function esc(value: string) {
  return value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
}
export function dateLabel(value: string) {
  const d = new Date(value.length === 10 ? value+'T12:00:00' : value);
  return Number.isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}
