// Saved conversations (kept on this device in the kv store). Pure helpers + a tiny store wrapper.
export const newId = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export function titleFrom(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return 'New chat';
  return t.length > 48 ? t.slice(0, 47).replace(/\s+\S*$/, '') + '…' : t;
}

const dayStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

// -> [{label, chats}] newest first, empty groups removed
export function groupChats(chats, now = new Date(), q = '') {
  const nq = q.trim().toLowerCase();
  const list = chats.filter(c => !nq || (c.title || '').toLowerCase().includes(nq) || (c.messages || []).some(m => String(m.text || '').toLowerCase().includes(nq)))
    .sort((a, b) => (b.updated || 0) - (a.updated || 0));
  const t0 = dayStart(now), day = 864e5;
  const groups = [['Today', c => c.updated >= t0], ['Yesterday', c => c.updated >= t0 - day], ['Previous 7 days', c => c.updated >= t0 - 7 * day], ['Older', () => true]];
  const out = [], seen = new Set();
  for (const [label, test] of groups) {
    const g = list.filter(c => !seen.has(c.id) && test(c)); g.forEach(c => seen.add(c.id));
    if (g.length) out.push({ label, chats: g });
  }
  return out;
}

export function createChatStore(kv, key = 'chats') {
  let chats = [];
  return {
    async load() { chats = (await kv.getKV(key)) || []; return chats; },
    all: () => chats,
    get: id => chats.find(c => c.id === id) || null,
    async save() { await kv.setKV(key, chats); },
    async put(chat) { const i = chats.findIndex(c => c.id === chat.id); if (i >= 0) chats[i] = chat; else chats.push(chat); await this.save(); },
    async remove(id) { chats = chats.filter(c => c.id !== id); await this.save(); },
    async clear() { chats = []; await this.save(); },
  };
}
