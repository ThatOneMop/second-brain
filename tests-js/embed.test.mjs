import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadEmbedder, cosine } from '../web-app/js/embed.js';

const dir = new URL('../web-app/models/potion-base-8M/', import.meta.url);
export const fsFetch = async (u) => { const b = readFileSync(new URL(u, dir)); return { ok: true, json: async () => JSON.parse(b), text: async () => b.toString('utf8'), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; };
const G = JSON.parse(readFileSync(new URL('./golden/potion-golden.json', import.meta.url)));

test('tokenizer matches the reference model2vec tokenizer', async () => {
  const e = await loadEmbedder('', fsFetch);
  G.sentences.forEach((s, i) => assert.deepEqual(e.tokenize(s), G.tokens[i], s));
});

test('vectors match the reference model (int8 quantised, cosine > 0.995)', async () => {
  const e = await loadEmbedder('', fsFetch);
  G.sentences.forEach((s, i) => {
    const v = e.encode(s);
    if (!G.tokens[i].length) return assert.equal(v, null);
    const c = cosine(v, Float32Array.from(G.vectors[i]));
    assert.ok(c > 0.995, `${s}: ${c}`);
  });
});

test('meaning beats words: paraphrases are closer than unrelated text', async () => {
  const e = await loadEmbedder('', fsFetch);
  const q = e.encode('who teaches me to ride the motorbike');
  assert.ok(cosine(q, e.encode('Coach Riley runs my dirt bike riding lessons')) > cosine(q, e.encode('The science poster about volcanoes is due Friday')));
  const t0 = performance.now(); for (let i = 0; i < 2000; i++) e.encode('Pack goggles and race cap the night before the meet, and check the air filter before the next ride ' + i);
  const ms = performance.now() - t0; console.log(`2,000 chunk encodes: ${ms.toFixed(0)} ms`); assert.ok(ms < 4000);
});

test('search quality on the example questions: smart search beats keywords', async () => {
  const { evaluate } = await import('../tools/eval-search.mjs');
  const r = await evaluate();
  console.log(`keywords ${r.keywords.answered}/${r.keywords.questions} · smart ${r.hybrid.answered}/${r.hybrid.questions} answered`);
  assert.ok(r.hybrid.answered >= 13 && r.hybrid.answered > r.keywords.answered);
  assert.ok(r.hybrid.top3 >= r.keywords.top3);
});

test('smart search ignores unrelated questions (no made-up matches)', async () => {
  const { Index } = await import('../web-app/js/search.js');
  const e = await loadEmbedder('', fsFetch);
  const docs = JSON.parse(readFileSync(new URL('../web-app/examples/example-backup.json', import.meta.url))).docs;
  const ix = Index.build(docs, e);
  assert.equal(ix.search('pizza recipe with mushrooms', 5).filter(h => h.semOnly).length, 0);
  const t0 = performance.now(); const big = Index.build(Array.from({ length: 5000 }, (_, i) => ({ ...docs[i % docs.length], id: 'd' + i, text: docs[i % docs.length].text + ' extra ' + i })), e);
  const ms = performance.now() - t0; const t1 = performance.now(); big.search('who helps me with corners', 10); const q = performance.now() - t1;
  console.log(`5,000 notes with smart search: index ${ms.toFixed(0)} ms, search ${q.toFixed(0)} ms`);
  assert.ok(ms < 8000 && q < 1500);
});
