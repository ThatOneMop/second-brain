// Search quality on the example data: keyword-only vs hybrid (keywords + meaning). usage: node tools/eval-search.mjs [--verbose]
import { readFileSync } from 'node:fs';
import { Index } from '../web-app/js/search.js';
import { answer } from '../web-app/js/brain.js';
import { build } from '../web-app/js/briefing.js';
import { loadEmbedder } from '../web-app/js/embed.js';
import { makeAreas } from '../web-app/js/areas.js';
const dir = new URL('../web-app/models/potion-base-8M/', import.meta.url);
const fsFetch = async (u) => { const b = readFileSync(new URL(u, dir)); return { ok: true, json: async () => JSON.parse(b), text: async () => b.toString('utf8'), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; };
export async function evaluate({ verbose = false } = {}) {
  const docs = JSON.parse(readFileSync(new URL('../web-app/examples/example-backup.json', import.meta.url))).docs;
  const Q = JSON.parse(readFileSync(new URL('../tests-js/eval/example-questions.json', import.meta.url)));
  const areas = makeAreas({ 'Game Dev': ['rocket kart'] }), brief = build(docs, { areas, today: new Date('2026-12-02') });
  const emb = await loadEmbedder('', fsFetch);
  const out = {};
  for (const mode of ['keywords', 'hybrid']) {
    const ix = Index.build(docs); if (mode === 'hybrid') await ix.useEmbedder(emb);
    let ans = 0, top3 = 0; const miss = [];
    for (const [q, want] of Q) {
      const rx = new RegExp(want, 'i');
      const hits = ix.search(q, 10);
      if (hits.slice(0, 3).some(h => rx.test(h.body))) top3++;
      const r = await answer(q, { index: ix, docs, brief, settings: { backend: 'offline' }, areas, filter: {} });
      if (rx.test(r.answer)) ans++; else miss.push(`${q} -> ${r.answer.replace(/\n/g, ' ').slice(0, 110)}`);
    }
    out[mode] = { questions: Q.length, top3, answered: ans, miss };
    if (verbose) { console.log(`\n${mode}: top-3 ${top3}/${Q.length}, answer has it ${ans}/${Q.length}`); miss.forEach(m => console.log('  miss:', m)); }
  }
  return out;
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) await evaluate({ verbose: true });
