import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importFiles } from '../web-app/js/importers.js';
import { classifyThread, sortAll, CATEGORIES, aiSort, senderKey } from '../web-app/js/mail-sort.js';

const EX = new URL('../examples/demo-mail/', import.meta.url).pathname;
const NOW = new Date('2026-12-02T12:00:00+11:00');
const load = async () => (await importFiles([{ name: 'example-mailbox.mbox', bytes: readFileSync(EX + 'example-mailbox.mbox') }, { name: 'n.eml', bytes: readFileSync(EX + 'example-permission-note.eml') }], () => {}, { mail: { now: NOW } })).docs.filter(d => d.source === 'Email').map((d, i) => ({ ...d, id: 'm' + i }));
const by = (docs, rx) => { const d = docs.find(x => rx.test(x.title)); assert.ok(d, 'no thread ' + rx); return d; };

const EXPECT = [
  [/permission note/i, 'School', true], [/Maths test moved/, 'School', false], [/Term 4 newsletter/, 'School', false], [/tutor time/, 'School', false],
  [/championships entries/, 'Sport', true], [/Swim club news/, 'Sport', false],
  [/Saturday session/, 'Moto', true], [/Trailer for the race/, 'Moto', true], [/bike service/, 'Moto', false],
  [/order #10457/, 'Receipts', false], [/receipt from Game Store/, 'Receipts', false],
  [/40% off helmets/, 'Promotions', false], [/Black Friday/, 'Promotions', false],
  [/game dev: physics/, 'Newsletters', false], [/Science café/, 'Newsletters', false],
  [/WON a \$1000/, 'Spam-ish', false], [/account will be suspended/, 'Spam-ish', false],
  [/Game night/, 'Other', true], [/password was changed/, 'Other', false],
];

test('every example thread lands in its intended category with the right action flag and a reason', async () => {
  const docs = await load();
  for (const [rx, cat, action] of EXPECT) {
    const r = classifyThread(by(docs, rx));
    assert.equal(r.category, cat, `${rx}: got ${r.category} (${r.reason})`);
    assert.equal(r.action, action, `${rx} action: got ${r.action} (${r.reason})`);
    assert.ok(r.reason && r.reason.length > 5, `${rx}: reason`);
    assert.ok(CATEGORIES.some(c => c.id === r.category));
  }
});

test('your rule for a sender beats everything; your move of one thread beats your rule', async () => {
  const docs = await load(); const d = by(docs, /Game night/);
  assert.equal(classifyThread(d, { rules: { [senderKey(d)]: 'Sport' } }).category, 'Sport');
  assert.match(classifyThread(d, { rules: { [senderKey(d)]: 'Sport' } }).reason, /your rule/i);
  assert.equal(classifyThread(d, { rules: { '@friends.example': 'Moto' } }).category, 'Moto');
  assert.equal(classifyThread({ ...d, mail: { ...d.mail, userCat: 'School' } }, { rules: { [senderKey(d)]: 'Sport' } }).category, 'School');
  const done = classifyThread({ ...d, mail: { ...d.mail, actionDone: true } });
  assert.equal(done.action, false);
});

test('Gmail Spam label wins over topic words; sortAll counts categories', async () => {
  const docs = await load();
  const d = by(docs, /Saturday session/);
  assert.equal(classifyThread({ ...d, mail: { ...d.mail, labels: ['Spam'] } }).category, 'Spam-ish');
  const { counts, byId } = sortAll(docs);
  assert.equal(counts.Receipts, 2); assert.equal(counts.Promotions, 2); assert.equal(counts['Spam-ish'], 2);
  assert.equal(counts.action, 5);
  assert.equal(byId.size, docs.length);
});

test('AI sorting (own key, mocked): parses JSON, keeps your rules, falls back on errors', async () => {
  const docs = (await load()).slice(0, 4);
  let sent = '';
  const fake = async (url, init) => { sent = init.body; return { ok: true, json: async () => ({ choices: [{ message: { content: 'Sure!\n```json\n' + JSON.stringify(docs.map((d, i) => ({ i: i + 1, category: i === 0 ? 'Sport' : 'Other', action: i === 0 }))) + '\n```' } }] }) }; };
  const settings = { backend: 'openrouter', openrouterKey: 'sk-test' };
  const r = await aiSort(docs, settings, fake);
  assert.equal(r.sorted, 4); assert.equal(r.results.get(docs[0].id).category, 'Sport');
  assert.doesNotMatch(sent, /sk-test/); assert.match(JSON.parse(sent).messages[1].content, /1\. From:/);
  const withAi = classifyThread({ ...docs[0], mail: { ...docs[0].mail, ai: r.results.get(docs[0].id) } });
  assert.equal(withAi.category, 'Sport'); assert.match(withAi.reason, /AI/);
  const bad = await aiSort(docs, settings, async () => ({ ok: false, status: 402 }));
  assert.equal(bad.sorted, 0); assert.match(bad.error, /402|credits/);
  const junk = await aiSort(docs, settings, async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: 'no idea' } }] }) }));
  assert.equal(junk.sorted, 0);
});

test('smart sort: with the on-device model, a topic email without keywords still finds its category', async () => {
  const { loadEmbedder } = await import('../web-app/js/embed.js');
  const emb = await loadEmbedder(new URL('../web-app/models/potion-base-8M/', import.meta.url).pathname, async p => { const b = readFileSync(p); return { ok: true, json: async () => JSON.parse(b), text: async () => b.toString(), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; });
  const docs = await load(); const base = by(docs, /Game night/);
  const t = 'The relay team for the medley is picked. Warm up in the diving end before your leg, and wear the team cap.';
  const msg = { ...base.mail.messages[0], text: t };
  const d = { ...base, id: 'x', title: 'Relay team picked', text: t, mail: { ...base.mail, labels: [], messages: [msg], lastIn: msg, latest: msg } };
  assert.equal(classifyThread(d).category, 'Other');
  const r = classifyThread(d, { emb });
  assert.equal(r.category, 'Sport', r.reason);
});
