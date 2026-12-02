// Storage: IndexedDB in the browser, memory in tests. Holds docs + settings.
import { classify, guessPara, makeAreas } from './areas.js';

export function hash(str) { // cyrb53
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

class MemoryBackend {
  constructor() { this.docs = new Map(); this.kv = new Map(); }
  async allDocs() { return [...this.docs.values()]; }
  async putDocs(ds) { for (const d of ds) this.docs.set(d.id, structuredClone(d)); }
  async deleteDoc(id) { this.docs.delete(id); }
  async clear() { this.docs.clear(); this.kv.clear(); }
  async get(k) { return this.kv.get(k); }
  async set(k, v) { this.kv.set(k, structuredClone(v)); }
}

class IDBBackend {
  constructor(name) { this.name = name; }
  open() {
    return this.db || (this.db = new Promise((res, rej) => {
      const r = indexedDB.open(this.name, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('docs', { keyPath: 'id' }); r.result.createObjectStore('kv'); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
  }
  async tx(store, mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => { const t = db.transaction(store, mode); const s = t.objectStore(store); const out = fn(s); t.oncomplete = () => res(out && out.result !== undefined ? out.result : out); t.onerror = () => rej(t.error); });
  }
  async allDocs() { const db = await this.open(); return new Promise((res, rej) => { const r = db.transaction('docs').objectStore('docs').getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
  async putDocs(ds) { return this.tx('docs', 'readwrite', s => { for (const d of ds) s.put(d); }); }
  async deleteDoc(id) { return this.tx('docs', 'readwrite', s => s.delete(id)); }
  async clear() { await this.tx('docs', 'readwrite', s => s.clear()); await this.tx('kv', 'readwrite', s => s.clear()); }
  async get(k) { const db = await this.open(); return new Promise((res, rej) => { const r = db.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
  async set(k, v) { return this.tx('kv', 'readwrite', s => s.put(v, k)); }
}

export const DEFAULT_SETTINGS = { backend: 'offline', ollamaUrl: 'http://127.0.0.1:11434', ollamaModel: 'llama3.2', openrouterKey: '', openrouterModel: 'deepseek/deepseek-chat', ownerName: '', aboutMe: '', customAreas: {} };

export class Store {
  constructor(backend) { this.b = backend; this.docs = []; this.settings = { ...DEFAULT_SETTINGS }; }
  static async open(name = 'second-brain') {
    const s = new Store(typeof indexedDB !== 'undefined' ? new IDBBackend(name) : new MemoryBackend());
    await s.load(); return s;
  }
  static memory() { return new Store(new MemoryBackend()); }
  async load() { this.docs = await this.b.allDocs(); this.settings = { ...DEFAULT_SETTINGS, ...((await this.b.get('settings')) || {}) }; return this; }
  areas() { return makeAreas(this.settings.customAreas); }

  // returns {added, duplicates}
  async addDocs(newDocs, { limit = Infinity } = {}) {
    const have = new Set(this.docs.map(d => d.hash));
    const areas = this.areas(), now = new Date().toISOString();
    const add = [], updated = []; let overLimit = 0, notes = 0;
    const byExt = new Map(this.docs.filter(d => d.extId).map(d => [d.extId, d]));
    for (const d of newDocs) {
      const h = d.hash || hash((d.source || '') + '\0' + (d.title || '') + '\0' + (d.text || ''));
      if (have.has(h)) continue;
      const old = d.extId && !d._restored ? byExt.get(d.extId) : null;
      if (old) {   // the same chat from a newer export: update it in place (keeps your area, tags and pin)
        if ((d.text || '').length < (old.text || '').length * 0.5) continue;   // looks like an older/partial copy
        have.add(h); Object.assign(old, { hash: h, title: d.title || old.title, text: d.text || '', updated: d.updated || '', created: d.mail ? d.created || old.created : old.created || d.created || '' });
        if (d.mail) {   // newer copy of an email thread: keep how you sorted it; a new message clears "handled"
          const { userCat, ai } = old.mail || {}, grew = (d.mail.count || 0) > (old.mail?.count || 0);
          old.mail = { ...d.mail, ...(userCat ? { userCat } : {}), ...(ai && !grew ? { ai } : {}), ...(old.mail?.actionDone && !grew ? { actionDone: old.mail.actionDone } : {}) };
        }
        updated.push(old); continue;
      }
      if (d.source !== 'Email' && notes >= limit) { overLimit++; continue; }   // email threads don't count toward the free limit
      if (d.source !== 'Email') notes++;
      have.add(h);
      const doc = { id: d.id && d._restored ? d.id : h, hash: h, title: d.title || 'Untitled', source: d.source || 'Notes', path: d.path || '', created: d.created || '', added: d.added || now, text: d.text || '',
        ...(d.extId ? { extId: d.extId } : {}), ...(d.updated ? { updated: d.updated } : {}), ...(d.mail ? { mail: d.mail } : {}),
        area: d.area || classify(d.text, (d.title || '') + ' ' + (d.path || ''), areas), tags: d.tags || [], para: d.para || null, pinned: !!d.pinned };
      if (!doc.para) doc.para = guessPara(doc);
      if (doc.extId) byExt.set(doc.extId, doc);
      add.push(doc);
    }
    if (add.length || updated.length) await this.b.putDocs([...add, ...updated]);
    this.docs.push(...add);
    return { added: add.length, updated: updated.length, duplicates: newDocs.length - add.length - updated.length - overLimit, overLimit, docs: add, changed: updated };
  }
  async updateDoc(id, patch) { const d = this.docs.find(x => x.id === id); if (!d) return null; Object.assign(d, patch); await this.b.putDocs([d]); return d; }
  async deleteDoc(id) { this.docs = this.docs.filter(d => d.id !== id); await this.b.deleteDoc(id); }
  async getKV(k) { return this.b.get(k); }
  async setKV(k, v) { return this.b.set(k, v); }
  async saveSettings(patch) { Object.assign(this.settings, patch); await this.b.set('settings', this.settings); return this.settings; }
  async wipe() { const { licence, cloneLicence, cloneTrial } = this.settings; await this.b.clear(); this.docs = []; this.settings = { ...DEFAULT_SETTINGS }; const keep = Object.fromEntries(Object.entries({ licence, cloneLicence, cloneTrial }).filter(([, v]) => v)); if (Object.keys(keep).length) await this.saveSettings(keep); }   // keeps your Pro / My Clone keys
  async reclassify() { const a = this.areas(); for (const d of this.docs) if (!d.areaLocked) d.area = classify(d.text, d.title + ' ' + d.path, a); await this.b.putDocs(this.docs); }

  backup({ includeKey = false } = {}) {
    const settings = { ...this.settings }; if (!includeKey) delete settings.openrouterKey;
    return { format: 'second-brain-backup', version: 1, exported: new Date().toISOString(), settings, docs: this.docs };
  }
  async restore(b) {
    if (!b || b.format !== 'second-brain-backup') throw new Error('Not a Second Brain backup file');
    const r = await this.addDocs((b.docs || []).map(d => ({ ...d, _restored: true })));
    const { openrouterKey, licence, ...rest } = b.settings || {};
    await this.saveSettings({ ...rest, ...(openrouterKey && !this.settings.openrouterKey ? { openrouterKey } : {}), ...(licence && !this.settings.licence ? { licence } : {}) });
    if (this.settings.backend === 'openrouter' && !this.settings.openrouterKey) await this.saveSettings({ backend: 'offline' });   // the key never travels in backups
    return r;
  }
}
