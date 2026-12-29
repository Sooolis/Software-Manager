export type AppItem = { id: string; name: string; category: string; current: string; latest: string; planned: string; color: string; demo?: boolean };
export type EventItem = { id: string; appName: string; detail: string; date: string };
export type Store = { apps: AppItem[]; events: EventItem[]; checked: string | null; workspace: string };
const key = 'versionhub.store.v1';
export const categories = ['Productivité', 'Développement', 'Création', 'Navigateur', 'Autre'];
export const colors = ['violet', 'blue', 'orange', 'teal', 'pink', 'slate'];
export function uid(): string { return crypto.randomUUID(); }
function seed(): Store {
  const now = new Date();
  const ago = (days: number) => new Date(now.getTime() - days * 86400000).toISOString();
  return {
    workspace: 'Mon espace', checked: null,
    apps: [
      { id: uid(), name: 'Visual Studio Code', category: 'Développement', current: '1.94.0', latest: '1.95.0', planned: '', color: 'blue' },
      { id: uid(), name: 'Mozilla Firefox', category: 'Navigateur', current: '131.0', latest: '132.0', planned: '', color: 'orange' },
      { id: uid(), name: 'Figma', category: 'Création', current: '124.2', latest: '125.0', planned: '', color: 'pink' },
      { id: uid(), name: 'Notion', category: 'Productivité', current: '3.12.0', latest: '3.12.0', planned: '', color: 'slate' },
      { id: uid(), name: 'Obsidian', category: 'Productivité', current: '1.7.4', latest: '1.7.4', planned: '', color: 'violet' }
    ].map(a => ({ ...a, demo: true })),
    events: [{ id: uid(), appName: 'Obsidian', detail: 'Version 1.7.4 enregistrée · exemple', date: ago(1) }]
  };
}
export function readStore(): Store {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const data = JSON.parse(raw) as Store;
      if (Array.isArray(data.apps) && Array.isArray(data.events) && typeof data.workspace === 'string') return data;
    }
  } catch { /* Start with examples if local data cannot be read. */ }
  return seed();
}
export function saveStore(data: Store): void { localStorage.setItem(key, JSON.stringify(data)); }
export function status(app: AppItem): 'current' | 'pending' | 'planned' {
  return app.current === app.latest ? 'current' : app.planned ? 'planned' : 'pending';
}
export const labels = { current: 'À jour', pending: 'Disponible', planned: 'Planifiée' };
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
}
export function dateLabel(value: string, time = false): string {
  const date = new Date(value.length === 10 ? value + 'T12:00:00' : value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', ...(time ? { hour: '2-digit', minute: '2-digit' } : {}) }).format(date);
}
