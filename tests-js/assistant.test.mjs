import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { importFiles } from '../web-app/js/importers.js';
import { Index } from '../web-app/js/search.js';
import { build } from '../web-app/js/briefing.js';
import { todos } from '../web-app/js/cos.js';
import { sortAll } from '../web-app/js/mail-sort.js';
import { mailTasks } from '../web-app/js/mail-tools.js';
import { route, run } from '../web-app/js/assistant.js';

const NOW = new Date('2026-12-02T12:00:00+11:00');
const DEMO = new URL('../examples/demo-notes/', import.meta.url).pathname, MAIL = new URL('../examples/demo-mail/', import.meta.url).pathname;
const files = [...readdirSync(DEMO).map(f => ({ name: f, bytes: readFileSync(DEMO + f) })), ...readdirSync(MAIL).map(f => ({ name: f, bytes: readFileSync(MAIL + f) }))];
const docs = (await importFiles(files, () => {}, { mail: { now: NOW } })).docs.map((d, i) => ({ ...d, id: 'd' + i, area: d.area || 'Other' }));

function makeCtx() {
  const state = {}, added = [], notes = [];
  const sorted = sortAll(docs);
  const mailInfo = new Map(docs.filter(d => d.source === 'Email').map(d => { const c = sorted.byId.get(d.id); const keep = ['School', 'Sport', 'Moto', 'Other'].includes(c.category); return [d.id, { keep, tasks: keep ? mailTasks(d).map(t => t.text) : [] }]; }));
  const brief = build(docs, { mail: mailInfo, today: NOW });
  const ctx = {
    docs, brief, today: NOW, index: Index.build(docs), mail: sorted.byId, settings: { ownerName: 'Sam' },
    get items() { return todos(brief, docs, state, NOW); },
    addTodo: async (text) => { added.push(text); return 'new-' + added.length; },
    addNote: async (text) => { notes.push(text); return 'note-' + notes.length; },
    setDone: async (tid, done) => { state[tid] = done ? { done: true, doneAt: NOW.toISOString() } : undefined; },
    answer: async (q) => ({ answer: 'ANSWER:' + q, citations: [] }),
  };
  return { ctx, added, notes, state };
}

test('router: actions, plans, summaries, find, mail, help, and everything else is a question', () => {
  const T = [['remind me to email coach by Friday', 'todo', 'email coach by Friday'], ['add a to-do: buy goggles', 'todo', 'buy goggles'], ['todo: pack the race bag', 'todo', 'pack the race bag'],
    ['done: print the volcano poster', 'done', 'print the volcano poster'], ['I finished the air filter', 'done', 'the air filter'], ['note: Coach Kim likes early starts', 'note', 'Coach Kim likes early starts'],
    ['remember that the pool shuts at 8', 'note', 'the pool shuts at 8'], ['plan my day', 'plan'], ['What should I do today?', 'plan'], ['summarise this week', 'week'], ['recap of last week', 'week'],
    ['which emails need a reply?', 'mail'], ['summarise my emails', 'mail'], ['find trailer', 'find', 'trailer'], ['search for volcano', 'find', 'volcano'], ['help', 'help'],
    ['Who is Coach Riley?', 'ask'], ['What did I decide recently?', 'ask']];
  for (const [t, intent, arg] of T) { const r = route(t); assert.equal(r.intent, intent, t); if (arg) assert.equal(r.arg, arg, t); }
});

test('add a to-do: saved with its due date, offers undo', async () => {
  const { ctx, added } = makeCtx();
  const r = await run(route('remind me to email coach by Friday'), ctx);
  assert.deepEqual(added, ['Email coach by Friday']);
  assert.match(r.answer, /Added to your to-dos/); assert.match(r.answer, /Friday/);
  assert.deepEqual(r.undo, { type: 'delete', id: 'new-1', label: 'Undo' });
});

test('done: ticks the best-matching open to-do (undo un-ticks); unknown ones list what is open', async () => {
  const { ctx, state } = makeCtx();
  const r = await run(route('done: print the volcano poster'), ctx);
  const tid = Object.keys(state)[0]; assert.ok(tid && state[tid].done, r.answer);
  assert.match(r.answer, /Ticked off/i); assert.match(r.answer, /volcano poster/i); assert.deepEqual(r.undo, { type: 'undone', tid, label: 'Undo' });
  const n = await run(route('done: fly to the moon'), ctx);
  assert.match(n.answer, /couldn't find/i); assert.equal(Object.keys(state).length, 1);
});

test('quick note via the assistant', async () => {
  const { ctx, notes } = makeCtx();
  const r = await run(route('note: Coach Kim likes early starts'), ctx);
  assert.deepEqual(notes, ['Coach Kim likes early starts']); assert.match(r.answer, /Saved a note/); assert.equal(r.undo.type, 'delete');
});

test('daily plan: top 3 starts with overdue, includes emails needing action and what is coming up, with sources', async () => {
  const { ctx } = makeCtx();
  const r = await run(route('plan my day'), ctx);
  assert.match(r.answer, /Top 3/); assert.match(r.answer, /Emails to answer/); assert.match(r.answer, /Coming up/);
  const top = r.answer.split('\n').filter(l => /^1\. /.test(l))[0];
  assert.match(top, /overdue/i, top);
  assert.match(r.answer, /Ms Patel|Patel/);
  assert.ok(r.citations.length >= 3 && r.citations.every(c => c.id && c.n));
  assert.ok(r.answer.split('\n').filter(l => /\[\d+\]/.test(l)).every(l => { const n = +l.match(/\[(\d+)\]/)[1]; return r.citations.some(c => c.n === n); }));
});

test('week summary counts notes, emails, decisions and to-dos', async () => {
  const { ctx } = makeCtx();
  const r = await run(route('summarise this week'), ctx);
  assert.match(r.answer, /This week/); assert.match(r.answer, /new notes?/); assert.match(r.answer, /emails?/i); assert.match(r.answer, /to-dos?/i);
  const l = await run(route('recap of last week'), ctx); assert.match(l.answer, /Last week/);
});

test('email digest lists threads needing action with summaries and what you can skip', async () => {
  const { ctx } = makeCtx();
  const r = await run(route('which emails need a reply?'), ctx);
  assert.match(r.answer, /5 emails? need/); assert.match(r.answer, /Coach Kim|Coach Riley/); assert.match(r.answer, /can skip/);
});

test('find searches notes and emails together', async () => {
  const { ctx } = makeCtx();
  const r = await run(route('find trailer'), ctx);
  assert.ok(r.citations.some(c => c.source === 'Email') && r.citations.some(c => c.source !== 'Email'), JSON.stringify(r.citations.map(c => c.source)));
});

test('anything else goes to the normal question answering', async () => {
  const { ctx } = makeCtx();
  assert.equal((await run(route('Who is Coach Riley?'), ctx)).answer, 'ANSWER:Who is Coach Riley?');
  assert.match((await run(route('help'), ctx)).answer, /plan my day/);
});

test('who-is looks names up by keyword even when smart search is on', async () => {
  const { whoIs } = await import('../web-app/js/brain.js');
  let seen = null;
  const fake = { search: (q, n, f) => { seen = f; return [{ id: 'a', doc: { id: 'a', title: 'Agents', source: 'Notes', area: 'Swim' }, body: 'Riley: moto coach, helps with corners and starts on Saturdays.', title: 'Agents', source: 'Notes', area: 'Swim' }]; } };
  whoIs('Riley', fake);
  assert.equal(seen?.keywordsOnly, true);
});
