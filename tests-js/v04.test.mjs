import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importFiles, ts } from '../web-app/js/importers.js';
import { jsonItems, listZipBlob } from '../web-app/js/stream.js';
import { findDue, bucket } from '../web-app/js/dates.js';
import { todos, grouped, board, snapshot, changes, digest, toICS } from '../web-app/js/cos.js';
import { build, weeklyReview } from '../web-app/js/briefing.js';
import { Store } from '../web-app/js/db.js';
import { makeAreas } from '../web-app/js/areas.js';

const R = new URL('../tests/fixtures/realistic/', import.meta.url);
const file = (n) => ({ name: n.split('/').pop(), blob: new Blob([readFileSync(new URL(n, R))]) });
const byTitle = (docs, t) => docs.find(d => d.title.includes(t));

test('ChatGPT: follows current_node, drops old branches, hidden context, thinking and tool calls; keeps images/code/quotes', async () => {
  const { docs, report } = await importFiles([file('chatgpt-export.zip')]);
  const d = byTitle(docs, 'Science fair');
  assert.ok(d && d.source === 'ChatGPT' && d.extId === 'chatgpt:ex-cg-1');
  assert.match(d.text, /Me: Example: give me a science fair idea/);
  assert.match(d.text, /honey as model lava\./); assert.doesNotMatch(d.text, /【|\ue200|turn0search/);
  assert.match(d.text, /\[image\]\nExample: here is my poster draft/);
  assert.match(d.text, /```\nTitle: Hot Honey\n```/); assert.match(d.text, /> Example source: Honey flows faster/);
  for (const bad of ['OLD BRANCH', 'hidden reasoning', "print('lava')", 'Example profile', 'Thought for 3s']) assert.ok(!d.text.includes(bad), bad);
  const n = byTitle(docs, 'no current node'); assert.match(n.text, /newest branch answer/); assert.doesNotMatch(n.text, /abandoned/);
  const skipped = report.filter(r => r.skipped).map(r => r.name.split('/').pop() + ': ' + r.skipped).join('\n');
  assert.match(skipped, /chat\.html: ChatGPT's printable copy/); assert.match(skipped, /user\.json: account details/);
  assert.ok(!docs.some(d => /example@example\.com/.test(d.text)), 'account email must not be imported');
});

test('Claude: content blocks, attachments, projects; skips thinking/tool results and users.json', async () => {
  const { docs, report } = await importFiles([file('claude-export.zip')]);
  const c = byTitle(docs, 'Kart physics');
  assert.match(c.text, /lower grip while the drift button is held/); assert.match(c.text, /\[used web_search\]/);
  assert.match(c.text, /📎 kart\.gd:\nvar grip = 1\.2/); assert.match(c.text, /\[file: screenshot\.png\]/);
  assert.doesNotMatch(c.text, /hidden/); assert.equal(c.extId, 'claude:ex-cl-1');
  const p = byTitle(docs, 'Claude project: Example: Rocket Kart'); assert.match(p.text, /three tracks, boost pads/);
  assert.ok(report.some(r => /users\.json/.test(r.name) && /account details/.test(r.skipped)));
});

test('Gemini Takeout: HTML split into entries by day; JSON skips non-prompt activity', async () => {
  const { docs } = await importFiles([file('Takeout/My Activity/Gemini Apps/MyActivity.html'), file('gemini-MyActivity-realistic.json')]);
  const html = docs.filter(d => d.source === 'Gemini' && /MyActivity.html/.test(d.path));
  assert.equal(html.length, 2, docs.map(d => d.title).join(', '));
  assert.match(byTitle(docs, '2026-11-28').text, /Me: Example: what should I eat before a swim meet\?\n\nGemini: Example: a light carb snack/);
  const j = docs.find(d => /stretch/.test(d.text)); assert.match(j.text, /shoulder and lat/); assert.match(j.text, /\[files: plan\.pdf\]/); assert.doesNotMatch(j.text, /Used Gemini Apps/);
});

test('Grok: $date times, newest regenerated reply wins, auth file left out', async () => {
  const { docs, report } = await importFiles([file('grok-export.zip')]);
  const g = byTitle(docs, 'Mech tips');
  assert.match(g.text, /balanced mech with shields/); assert.doesNotMatch(g.text, /OLD answer/); assert.equal(g.created, ts('2026-11-25T08:00:00.000Z'));
  assert.ok(report.some(r => /auth/.test(r.name) && /account details/.test(r.skipped)));
});

test('clear errors: truncated JSON and damaged zip', async () => {
  const { docs, report } = await importFiles([file('conversations-truncated.json'), { name: 'broken.zip', bytes: new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3]) }]);
  assert.equal(docs.length, 0);
  assert.match(report[0].skipped, /ends too early|partly downloaded/);
  assert.match(report[1].skipped, /damaged|partly downloaded/);
});

test('zip64 archives are read', async () => {
  const { docs } = await importFiles([file('zip64-example.zip')]);
  assert.equal(docs[0].title, 'Example zip64 note');
});

test('re-importing a newer export updates the chat in place (keeps your area and tags)', async () => {
  const s = Store.memory();
  const v1 = [{ title: 'Example chat', source: 'ChatGPT', extId: 'chatgpt:x', text: 'Me: hi\n\nChatGPT: hello' }];
  await s.addDocs(v1); await s.updateDoc(s.docs[0].id, { area: 'Swim', tags: ['keep'], areaLocked: true });
  const r = await s.addDocs([{ ...v1[0], text: v1[0].text + '\n\nMe: more\n\nChatGPT: more answer' }]);
  assert.equal(r.added, 0); assert.equal(r.updated, 1); assert.equal(s.docs.length, 1);
  assert.match(s.docs[0].text, /more answer/); assert.equal(s.docs[0].area, 'Swim'); assert.deepEqual(s.docs[0].tags, ['keep']);
});

test('streaming: a 60 MB conversations.json is read one chat at a time', async () => {
  const conv = i => ({ title: `Example big chat ${i}`, create_time: 1795400000 + i, conversation_id: 'big-' + i, current_node: 'b',
    mapping: { r: { id: 'r', message: null, parent: null, children: ['a'] }, a: { id: 'a', parent: 'r', children: ['b'], message: { author: { role: 'user' }, content: { content_type: 'text', parts: [`Example question ${i} ` + 'filler words here '.repeat(200)] } } },
      b: { id: 'b', parent: 'a', children: [], message: { author: { role: 'assistant' }, content: { content_type: 'text', parts: [`Example answer ${i} with "quotes", [brackets] and {braces}`] } } } } });
  const parts = ['['];
  for (let i = 0; i < 15000; i++) parts.push((i ? ',' : '') + JSON.stringify(conv(i)));
  parts.push(']');
  const blob = new Blob(parts); assert.ok(blob.size > 55e6, String(blob.size));
  let batches = 0, n = 0, last = '';
  const t0 = Date.now();
  const { report } = await importFiles([{ name: 'conversations.json', blob }], () => {}, { onDocs: ds => { batches++; n += ds.length; last = ds[ds.length - 1]?.text || last; } });
  console.log(`streamed ${(blob.size / 1e6).toFixed(0)} MB, ${n} chats in ${Date.now() - t0} ms, ${batches} batches`);
  assert.equal(n, 15000); assert.ok(batches > 100); assert.match(last, /Example answer 14999 with "quotes", \[brackets\] and \{braces\}/); assert.equal(report[0].found, 15000);
});

test('due dates: relative to the day the note was written', () => {
  const base = '2026-12-02';   // a Wednesday
  const cases = { 'Email coach by Friday': '2026-12-04', 'photos due tomorrow': '2026-12-03', 'goggles in 3 days': '2026-12-05', 'back up next week': '2026-12-07',
    'trailer back by Monday': '2026-12-07', 'poster due 12 Dec': '2026-12-12', 'race on 5/1': '2027-01-05', 'exam 9 March 2027': '2027-03-09', 'tonight': '2026-12-02', 'by Wed': '2026-12-02' };
  for (const [t, want] of Object.entries(cases)) assert.equal(findDue(t, base)?.due, want, t);
  for (const t of ['fractions 1/2 quiz', 'May 3 people come', 'Sunday ride was fun']) assert.equal(findDue(t, base), null, t);
  const today = new Date(2026, 11, 2);
  assert.equal(bucket('2026-12-01', today), 'overdue'); assert.equal(bucket('2026-12-02', today), 'today'); assert.equal(bucket('2026-12-08', today), 'week');
  assert.equal(bucket('2026-12-20', today), 'later'); assert.equal(bucket('2026-01-01', today, true), 'old');
});

const demo = () => JSON.parse(readFileSync(new URL('../web-app/examples/example-backup.json', import.meta.url))).docs;
test('to-dos, board, changes, digest and calendar on the example data', () => {
  const docs = demo(), today = new Date(2026, 11, 2), areas = makeAreas({ 'Game Dev': ['rocket kart'] });
  const brief = build(docs, { today, areas });
  let items = todos(brief, docs, {}, today);
  const g = grouped(items);
  assert.ok(g.overdue.some(t => /drifting bug/.test(t.text)), 'last week\'s "by Monday" is overdue');
  assert.ok(g.week.some(t => /Coach Riley/.test(t.text) && t.due === '2026-12-04'));
  assert.ok(g.overdue.some(t => /photos/.test(t.text) && t.when === 'yesterday'), 'note of 30 Nov said "due tomorrow"');
  assert.ok(!items.some(t => /Clean the bike chain/.test(t.text)), '[x] lines are done already');
  const done = items.find(t => /goggles/.test(t.text) && t.due);
  items = todos(brief, docs, { [done.tid]: { done: true, doneAt: '2026-12-02T01:00:00Z' } }, today);
  assert.equal(items.find(t => t.tid === done.tid).bucket, 'done');
  const rows = board(docs, brief, items, areas, today);
  assert.ok(rows.length >= 4); assert.equal(rows[0].status, 'attention');
  const moto = rows.find(r => r.area === 'Moto'); assert.ok(moto.notes >= 2);
  const snap = snapshot(docs.slice(0, 5), items.slice(0, 2), { decisions: [] });
  const ch = changes(snap, docs, items, brief);
  assert.equal(ch.newDocs.length, docs.length - 5); assert.ok(ch.newTasks.length > 0); assert.ok(ch.decisions.length > 0);
  const md = digest({ docs, brief, items, boardRows: rows, review: weeklyReview(docs, brief, today), today });
  assert.match(md, /# Weekly digest/); assert.match(md, /## ⚠️ Overdue/); assert.match(md, /## 📋 Areas/);
  const ics = toICS(items.filter(t => t.due && t.bucket !== 'old'));
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/); assert.match(ics, /DTSTART;VALUE=DATE:20261204/); assert.match(ics, /TRIGGER;RELATED=START:PT9H/); assert.ok(ics.split('\r\n').every(l => l.length <= 75));
});

test('to-dos from a mixed note go to the area their own words point to', async () => {
  const { todos } = await import('../web-app/js/cos.js');
  const { makeAreas } = await import('../web-app/js/areas.js');
  const brief = { tasks: [{ id: 'd1', text: 'buy new goggles for the swim meet', area: 'Moto' }, { id: 'd1', text: 'ring the shop about it', area: 'Moto' }] };
  const it = todos(brief, [{ id: 'd1', title: 'This week', text: 'swim meet goggles. bike trailer ride. maths homework.', created: '2026-12-01T00:00:00Z' }], {}, new Date('2026-12-02T10:00:00'), makeAreas());
  assert.equal(it[0].area, 'Swim'); assert.equal(it[1].area, 'Moto'); assert.equal(it[0].text[0], 'B');
});

test('to-dos in a note about one area stay with that area', async () => {
  const { todos } = await import('../web-app/js/cos.js');
  const { makeAreas } = await import('../web-app/js/areas.js');
  const doc = { id: 'g', title: 'Rocket Kart game project', text: 'game level sprite shader playtest. - [ ] add a second track with jumps', created: '2026-12-01T00:00:00Z' };
  const it = todos({ tasks: [{ id: 'g', text: 'add a second track with jumps', area: 'Game Dev' }] }, [doc], {}, new Date('2026-12-02T10:00:00'), makeAreas());
  assert.equal(it[0].area, 'Game Dev');
});
