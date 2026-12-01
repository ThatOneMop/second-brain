// In-memory BM25 over chunks, with title boost, synonyms and filters.
import { terms, chunk, stem } from './text.js';

const SYN_WORDS = {
  decide: ['decision', 'rule', 'agreed', 'approved'], decided: ['decision', 'rule'], decision: ['decided', 'rule'], next: ['todo'], todo: ['next'],
  events: ['race'], event: ['race'], swim: ['backstroke', 'freestyle'], status: ['built', 'progress'], plan: ['roadmap'],
};
export const SYN = {};
for (const [k, v] of Object.entries(SYN_WORDS)) SYN[stem(k)] = [...new Set([...(SYN[stem(k)] || []), ...v.map(stem)])];

export class Index {
  constructor() { this.chunks = []; this.df = new Map(); this.docs = new Map(); this.avg = 1; }

  static build(docs) { const ix = new Index(); for (const d of docs) ix.add(d); ix.finish(); return ix; }

  add(doc) {
    this.docs.set(doc.id, doc);
    const titleTerms = terms(doc.title + ' ' + (doc.tags || []).join(' '));
    for (const body of chunk(doc.text)) {
      const tf = new Map();
      const bt = terms(body);
      for (const t of bt) tf.set(t, (tf.get(t) || 0) + 1);
      for (const t of titleTerms) tf.set(t, (tf.get(t) || 0) + 2);   // title boost
      const len = bt.length + titleTerms.length * 2;
      for (const t of tf.keys()) this.df.set(t, (this.df.get(t) || 0) + 1);
      this.chunks.push({ doc: doc.id, body, tf, len });
    }
  }

  finish() { this.avg = this.chunks.reduce((a, c) => a + c.len, 0) / (this.chunks.length || 1) || 1; }

  remove(id) { this.docs.delete(id); this.chunks = this.chunks.filter(c => c.doc !== id); this.recount(); }
  recount() { this.df = new Map(); for (const c of this.chunks) for (const t of c.tf.keys()) this.df.set(t, (this.df.get(t) || 0) + 1); this.finish(); }

  idf(t) { const n = this.chunks.length, df = this.df.get(t) || 0; return Math.log(1 + (n - df + 0.5) / (df + 0.5)); }

  queryTerms(q) {
    const base = [...new Set(terms(q))];
    const out = base.map(t => ({ t, w: 1 }));
    for (const t of base) for (const s of SYN[t] || []) if (!base.includes(s)) out.push({ t: s, w: 0.4 });
    return out;
  }

  // filter: {area, para, tag, source}
  search(q, limit = 10, filter = {}) {
    const qt = this.queryTerms(q);
    if (!qt.length) return [];
    const k1 = 1.4, b = 0.7;
    const best = new Map();
    for (const c of this.chunks) {
      const d = this.docs.get(c.doc);
      if (!d || !pass(d, filter)) continue;
      let s = 0, hit = 0;
      for (const { t, w } of qt) {
        const f = c.tf.get(t); if (!f) continue;
        hit += w === 1 ? 1 : 0;
        s += w * this.idf(t) * (f * (k1 + 1)) / (f + k1 * (1 - b + b * c.len / this.avg));
      }
      if (!s) continue;
      const nBase = qt.filter(x => x.w === 1).length;
      if (nBase > 1) s *= 1 + 0.5 * (hit / nBase);   // reward covering more of the question
      const prev = best.get(c.doc);
      if (!prev || s > prev.score) best.set(c.doc, { score: s, body: c.body, doc: d });
    }
    return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit)
      .map(r => ({ id: r.doc.id, title: r.doc.title, source: r.doc.source, area: r.doc.area, para: r.doc.para, tags: r.doc.tags || [], created: r.doc.created, path: r.doc.path, body: r.body, score: r.score }));
  }
}

export function pass(d, f = {}) {
  if (f.area && d.area !== f.area) return false;
  if (f.para && d.para !== f.para) return false;
  if (f.source && d.source !== f.source) return false;
  if (f.tag && !(d.tags || []).includes(f.tag)) return false;
  if (!f.archived && f.para !== 'Archive' && d.para === 'Archive' && f.includeArchive === false) return false;
  return true;
}
