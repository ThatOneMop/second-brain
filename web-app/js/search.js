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
    this.corrections = [];
    for (const t of base) {   // typo tolerance: unknown word -> closest known word
      if (this.df.has(t) || t.length < 4 || /\d/.test(t) || (SYN[t] || []).some(x => this.df.has(x))) continue;   // a known synonym means it isn't a typo
      const fix = this.closest(t);
      if (fix) { out.push({ t: fix, w: 0.9, fix: true }); this.corrections.push([t, fix]); }
    }
    return out;
  }

  closest(t) {
    const max = t.length >= 7 ? 2 : 1;
    let best = null, bd = max + 1, bdf = 0;
    for (const [v, df] of this.df) {
      if (Math.abs(v.length - t.length) > max || v[0] !== t[0] && max === 1) continue;
      const d = editDistance(t, v, max);
      if (d < bd || (d === bd && df > bdf)) { best = v; bd = d; bdf = df; }
    }
    return bd <= max ? best : null;
  }

  // TF-IDF vector of a document (top terms), cached
  vector(id) {
    this.vecs ||= new Map();
    if (this.vecs.has(id)) return this.vecs.get(id);
    const tf = new Map();
    for (const c of this.chunks) if (c.doc === id) for (const [t, f] of c.tf) tf.set(t, (tf.get(t) || 0) + f);
    const v = [...tf].map(([t, f]) => [t, (1 + Math.log(f)) * this.idf(t)]).sort((a, b) => b[1] - a[1]).slice(0, 60);
    const norm = Math.hypot(...v.map(x => x[1])) || 1;
    const m = new Map(v.map(([t, w]) => [t, w / norm]));
    this.vecs.set(id, m); return m;
  }

  // notes that talk about the same things (cosine similarity of TF-IDF vectors)
  related(id, limit = 5) {
    const a = this.vector(id); const out = [];
    for (const other of this.docs.keys()) {
      if (other === id) continue;
      const b = this.vector(other); let s = 0;
      for (const [t, w] of a) { const x = b.get(t); if (x) s += w * x; }
      if (s > 0.08) out.push([s, other]);
    }
    return out.sort((x, y) => y[0] - x[0]).slice(0, limit).map(([score, d]) => ({ score, doc: this.docs.get(d) }));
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
    let res = [...best.values()].sort((a, b) => b.score - a.score);
    if (res.length < 3 && !filter._prf && res.length) {   // few hits: expand with words from the best match (pseudo-relevance feedback)
      const top = res[0].body, extra = [...new Set(terms(top))].filter(x => !qt.some(q => q.t === x)).map(x => [x, this.idf(x)]).sort((a, b) => b[1] - a[1]).slice(0, 5).map(x => x[0]);
      const more = this.search(q + ' ' + extra.join(' '), limit, { ...filter, _prf: true });
      for (const m of more) if (!res.some(r => r.doc.id === m.id)) res.push({ score: m.score * 0.3, body: m.body, doc: this.docs.get(m.id) });
    }
    return res.slice(0, limit)
      .map(r => ({ id: r.doc.id, title: r.doc.title, source: r.doc.source, area: r.doc.area, para: r.doc.para, tags: r.doc.tags || [], created: r.doc.created, path: r.doc.path, body: r.body, score: r.score }));
  }
}

// Damerau (optimal string alignment) distance, stops early once it is over `max`
export function editDistance(a, b, max = 2) {
  if (a === b) return 0;
  let pp = null, prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (pp && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], pp[j - 2] + 1);
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return max + 1;
    pp = prev; prev = cur;
  }
  return prev[b.length];
}

export function pass(d, f = {}) {
  if (f.area && d.area !== f.area) return false;
  if (f.para && d.para !== f.para) return false;
  if (f.source && d.source !== f.source) return false;
  if (f.tag && !(d.tags || []).includes(f.tag)) return false;
  if (!f.archived && f.para !== 'Archive' && d.para === 'Archive' && f.includeArchive === false) return false;
  return true;
}
