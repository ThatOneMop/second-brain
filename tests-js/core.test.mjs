import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { importFiles, parseCsv } from '../web-app/js/importers.js';
import { redact, isSecretPath } from '../web-app/js/secrets.js';
import { classify, guessPara } from '../web-app/js/areas.js';
import { listZip, makeZip, crc32 } from '../web-app/js/zip.js';
import { Index } from '../web-app/js/search.js';
import { Store } from '../web-app/js/db.js';
import { build } from '../web-app/js/briefing.js';
import { answer, whoIs } from '../web-app/js/brain.js';
import { stem, terms, sentences } from '../web-app/js/text.js';

const FX = new URL('../tests/fixtures/', import.meta.url);
const fx = (n) => ({ name: n, bytes: new Uint8Array(readFileSync(new URL(n, FX))) });

test('secrets: skip files and redact', () => {
  for (const n of ['.env', 'prod.env', 'id_rsa', 'box-secrets.json', 'key.pem', 'cookies.txt', 'a/.git/config']) assert.ok(isSecretPath(n), n);
  for (const n of ['notes.md', 'TASKS.csv', 'conversations.json']) assert.ok(!isSecretPath(n), n);
  const r = redact('key sk-or-v1-abcdef1234567890abcdef1234567890 ROOT_PASSWORD=hunter2xyz card 4111 1111 1111 1111 id 1234567890123');
  assert.ok(!r.includes('abcdef1234567890') && !r.includes('hunter2xyz') && !r.includes('4111 1111'));
  assert.ok(r.includes('1234567890123'), 'non-card long numbers kept');
  assert.equal(redact('Swim 100m backstroke on Saturday'), 'Swim 100m backstroke on Saturday');
});

test('text: stemming makes word families match', () => {
  assert.equal(stem('decided'), stem('decide'));
  assert.equal(stem('events'), stem('event'));
  assert.deepEqual(terms('What are my swim events?'), ['swim', 'event']);
  assert.equal(sentences('Coach Riley — riding coach. Helps with corners and starts.').length, 1);   // short lines keep their subject
  assert.equal(sentences('Hello there friend, this is a long line about many things. '.repeat(5) + 'Second sentence is here!').length, 6);
  assert.equal(sentences('# A heading line\nA normal line with enough words.').length, 1);
});

test('areas + PARA guess', () => {
  assert.equal(classify('KTM 85SX enduro race at the MX track'), 'Moto');
  assert.equal(classify('backstroke swim meet open water'), 'Swim');
  assert.equal(classify('Year 7 maths exam homework'), 'School');
  assert.equal(classify('hello there'), 'Other');
  assert.equal(guessPara({ text: '- [ ] do it', source: 'Notes' }), 'Project');
  assert.equal(guessPara({ text: 'Status: stopped on 28 Nov', source: 'Notes' }), 'Archive');
  assert.equal(guessPara({ text: 'chat', source: 'Claude' }), 'Resource');
});

test('zip: write then read back (stored) and CRC', async () => {
  assert.equal(crc32(new TextEncoder().encode('hello')), 0x3610a686);
  const z = makeZip([{ name: 'a/one.md', data: '# One\nhi' }, { name: 'two.txt', data: 'two' }]);
  const e = listZip(z);
  assert.deepEqual(e.map(x => x.name), ['a/one.md', 'two.txt']);
  assert.equal(new TextDecoder().decode(await e[0].read()), '# One\nhi');
});

test('zip: reads real deflate zips (made by Python)', async () => {
  const z = new Uint8Array(readFileSync(new URL('deflate-example.zip', FX)));
  const { docs } = await importFiles([{ name: 'chatgpt-export.zip', bytes: z }]);
  assert.equal(docs[0].source, 'ChatGPT');
  assert.ok(docs[0].text.includes('Me: What are my swim events?'));
  assert.ok(!docs.some(d => d.text.includes('zzzzzzzz')), '.env inside zip skipped');
});

test('importers: every platform fixture', async () => {
  const want = { 'claude-conversations.json': 'Claude', 'gemini-MyActivity.json': 'Gemini', 'gemini-MyActivity.html': 'Gemini', 'grok-export.json': 'Grok',
    'copilot-activity.csv': 'Copilot', 'copilot-prompts-example.csv': 'Copilot', 'perplexity-thread.md': 'Perplexity', 'meta_ai_chats.json': 'Meta AI', 'grok-chat-item.js': 'Grok',
    'agent-session-example.json': 'Agent: Example Agent', 'chatgpt-conversations.json': 'ChatGPT' };
  for (const [f, src] of Object.entries(want)) {
    const { docs } = await importFiles([fx(f)]);
    assert.ok(docs.length, f); assert.equal(docs[0].source, src, f);
  }
  const c = (await importFiles([fx('claude-conversations.json')])).docs[0];
  assert.ok(c.text.includes('Me: Example: is a Husqvarna') && c.text.includes('Claude: Example: they share an engine'));
  assert.equal(c.created, '2026-10-01');
  const g = (await importFiles([fx('grok-chat-item.js')])).docs[0];
  assert.ok(g.text.includes('Grok: Example: Luke Clout'));
});

test('importers: generic fallbacks and report', async () => {
  const { docs, report } = await importFiles([{ name: 'x.json', text: '{"title":"Plan","items":["buy goggles for the meet"]}' }, { name: 'pic.png', text: 'x' }, { name: '.env', text: 'A=B' }]);
  assert.equal(docs[0].source, 'JSON file'); assert.ok(docs[0].text.includes('buy goggles'));
  assert.equal(report.find(r => r.name === 'pic.png').skipped, 'file type not supported');
  assert.ok(report.find(r => r.name === '.env').skipped);
  assert.equal(parseCsv('a,b\n"x, y",2\n')[0].a, 'x, y');
});

async function demoStore() {
  const s = Store.memory();
  await s.addDocs([
    { title: 'Swim', source: 'Notes', path: 'swim.md', created: '2026-11-01', text: 'My swim events are 100m backstroke and 5 km open water. Nationals are the goal.\nCoach Rory is my swim agent and handles taper and race plans.' },
    { title: 'Rocket Kart', source: 'Notes', path: 'b.md', created: '2026-11-28', text: '# Rocket Kart\nRocket Kart status: core rules built, 375 tests pass. Not yet on a headset.\n- [ ] Add a second track\n- [x] Old thing\nTODO: ask a parent about the dev account\nDecision: keep the game free with no ads.\nLaunch party on 20 December 2026.' },
    { title: 'Rory chat', source: 'Agent: Rory', path: 'l.json', created: '', text: 'Rory: Love it, lets lock in.\n\nRory: Mate, great swim today, the turn cost you time.' },
  ]);
  return s;
}
const ctx = (s, extra = {}) => { const docs = s.docs; return { index: Index.build(docs), docs, brief: build(docs, { today: new Date('2026-12-02T08:00:00') }), ...extra }; };

test('store: dedupe, area, para, backup/restore without key', async () => {
  const s = await demoStore();
  const again = await s.addDocs([{ title: 'Swim', source: 'Notes', text: s.docs[0].text }]);
  assert.equal(again.added, 0);
  assert.equal(s.docs.find(d => d.title === 'Swim').area, 'Swim');
  assert.equal(s.docs.find(d => d.title === 'Rocket Kart').para, 'Project');
  await s.saveSettings({ openrouterKey: 'sk-or-v1-secretsecretsecret', ownerName: 'Sam' });
  const b = s.backup();
  assert.ok(!JSON.stringify(b).includes('secretsecret'));
  const t = Store.memory(); const r = await t.restore(JSON.parse(JSON.stringify(b)));
  assert.equal(r.added, 3); assert.equal(t.settings.ownerName, 'Sam'); assert.equal(t.settings.openrouterKey, '');
});

test('search: BM25 ranks the right doc and filters', async () => {
  const s = await demoStore(); const ix = Index.build(s.docs);
  assert.equal(ix.search('swim events')[0].title, 'Swim');
  assert.equal(ix.search('swim', 5, { area: 'Game Dev' }).length, 0);
});

test('brain: status answer with citation', async () => {
  const s = await demoStore();
  const r = await answer("What's the status of Rocket Kart?", ctx(s));
  assert.ok(r.answer.includes('375 tests')); assert.equal(r.citations[0].title, 'Rocket Kart'); assert.equal(r.backend, 'offline');
});

test('brain: who-is prefers definitions over chat lines', async () => {
  const s = await demoStore();
  const r = await answer('Who is Rory?', ctx(s));
  assert.equal(r.kind, 'who');
  assert.ok(r.answer.split('\n')[1].includes('swim agent'), r.answer);
});

test('brain: tasks, decisions, summary, no-match', async () => {
  const s = await demoStore();
  const t = await answer('What should I do next?', ctx(s));
  assert.ok(t.answer.includes('Add a second track') && t.answer.includes('dev account') && !t.answer.includes('Old thing'));
  const d = await answer('What did I decide about the game?', ctx(s));
  assert.ok(d.answer.includes('free with no ads'), d.answer);
  const sm = await answer('Summary of Swim', ctx(s));
  assert.equal(sm.kind, 'summary'); assert.ok(sm.answer.includes('Swim'));
  const n = await answer('zebra quantum', ctx(s));
  assert.equal(n.citations.length, 0);
});

test('brain: AI backends (fake fetch) and fallback', async () => {
  const s = await demoStore();
  let seen;
  const fakeFetch = async (url, opt) => { seen = { url, opt }; return { ok: true, json: async () => url.includes('openrouter') ? { choices: [{ message: { content: 'You swim backstroke [1].' } }] } : { message: { content: 'Backstroke [1]' } } }; };
  const r = await answer('swim events', ctx(s, { settings: { backend: 'openrouter', openrouterKey: 'sk-or-v1-fake' }, fetchFn: fakeFetch }));
  assert.equal(r.backend, 'openrouter'); assert.equal(seen.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.ok(JSON.parse(seen.opt.body).messages.at(-1).content.includes('[1] Swim'));
  const o = await answer('swim events', ctx(s, { settings: { backend: 'ollama', ollamaUrl: 'http://x:1' }, fetchFn: fakeFetch }));
  assert.equal(o.backend, 'ollama'); assert.ok(seen.url.endsWith('/api/chat'));
  const f = await answer('swim events', ctx(s, { settings: { backend: 'openrouter', openrouterKey: 'k' }, fetchFn: async () => ({ ok: false, status: 402 }) }));
  assert.equal(f.backend, 'offline'); assert.ok(f.note.includes('402')); assert.ok(f.answer.includes('backstroke'));
});

test('briefing: tasks, decisions, upcoming, archive excluded', async () => {
  const s = await demoStore();
  await s.addDocs([{ title: 'Old', source: 'Notes', text: 'Project stopped.\n- [ ] archived task', para: 'Archive' }]);
  const b = build(s.docs, { today: new Date('2026-12-02T08:00:00') });
  const tasks = b.tasks.map(t => t.text);
  assert.ok(tasks.includes('Add a second track')); assert.ok(!tasks.includes('archived task'));
  assert.ok(b.upcoming.some(e => e.date === '2026-12-20'));
  assert.ok(b.decisions.some(d => d.text.includes('no ads')));
});
