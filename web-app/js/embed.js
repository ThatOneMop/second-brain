// On-device meaning search: model2vec static embeddings (potion-base-8M, MIT licence).
// Text -> BERT WordPiece tokens -> average of the tokens' vectors -> unit length. No AI service, no runtime.
const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ufffd]/g;
const CJK = /([\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff\u{20000}-\u{2a6df}\u{2a700}-\u{2ebef}\u{2f800}-\u{2fa1f}])/gu;
const PUNCT = /([\p{P}!-\/:-@\[-`{-~])/gu;

export function basicTokens(text) {
  let s = String(text || '').replace(CTRL, '').replace(/\s/g, ' ').replace(CJK, ' $1 ');
  s = s.toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '');
  return s.replace(PUNCT, ' $1 ').split(' ').filter(Boolean);
}

export class Embedder {
  // vocab: string[], emb: Int8Array (rows*dim), scales: Float32Array (rows), meta: {dim, unk, maxCharsPerWord, normalize}
  constructor({ vocab, emb, scales, meta }) {
    this.meta = meta; this.dim = meta.dim; this.emb = emb; this.scales = scales;
    this.ids = new Map(vocab.map((w, i) => [w, i]));
    this.unk = this.ids.get(meta.unk ?? '[UNK]'); this.cache = new Map();
  }

  wordIds(w) {
    let got = this.cache.get(w); if (got) return got;
    got = [];
    if ([...w].length > (this.meta.maxCharsPerWord || 100)) got = [this.unk];
    else {
      const chars = [...w]; let start = 0;
      while (start < chars.length) {
        let end = chars.length, id;
        while (start < end) { const sub = (start ? '##' : '') + chars.slice(start, end).join(''); id = this.ids.get(sub); if (id !== undefined) break; end--; }
        if (id === undefined) { got = [this.unk]; break; }
        got.push(id); start = end;
      }
    }
    if (this.cache.size > 200000) this.cache.clear();
    this.cache.set(w, got); return got;
  }

  tokenize(text) { const out = []; for (const w of basicTokens(text)) for (const id of this.wordIds(w)) if (id !== this.unk) out.push(id); return out; }

  // unit vector (Float32Array) or null when nothing is known about the text
  encode(text, maxTokens = 2048) {
    const ids = this.tokenize(text); if (!ids.length) return null;
    const n = Math.min(ids.length, maxTokens), d = this.dim, v = new Float32Array(d), E = this.emb, S = this.scales;
    for (let k = 0; k < n; k++) { const r = ids[k], s = S[r], o = r * d; for (let j = 0; j < d; j++) v[j] += E[o + j] * s; }
    let norm = 0; for (let j = 0; j < d; j++) { v[j] /= n; norm += v[j] * v[j]; }
    norm = Math.sqrt(norm) || 1; if (this.meta.normalize !== false) for (let j = 0; j < d; j++) v[j] /= norm;
    return v;
  }
}

export function cosine(a, b) { if (!a || !b) return 0; let s = 0; for (let j = 0; j < a.length; j++) s += a[j] * b[j]; return s; }

export const MODEL_DIR = 'models/potion-base-8M/';
// fetchFn(name) -> Response-like; in the browser this goes through the service worker cache
export async function loadEmbedder(base = MODEL_DIR, fetchFn = (u) => fetch(u)) {
  const get = async (f) => { const r = await fetchFn(base + f); if (!r.ok) throw new Error(`Couldn't download the search model (${f}: HTTP ${r.status})`); return r; };
  const meta = await (await get('meta.json')).json();
  const [vocabTxt, emb, scales] = await Promise.all([get('vocab.txt').then(r => r.text()), get('emb.i8').then(r => r.arrayBuffer()), get('scales.f32').then(r => r.arrayBuffer())]);
  const vocab = vocabTxt.split('\n'); if (vocab[vocab.length - 1] === '') vocab.pop();
  if (vocab.length !== meta.vocab || emb.byteLength !== meta.vocab * meta.dim || scales.byteLength !== meta.vocab * 4) throw new Error('The search model download is incomplete — it will retry next time.');
  return new Embedder({ vocab, emb: new Int8Array(emb), scales: new Float32Array(scales), meta });
}
