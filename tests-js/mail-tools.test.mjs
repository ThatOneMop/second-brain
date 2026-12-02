import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importFiles } from '../web-app/js/importers.js';
import { summarise, mailTasks, draftReply, mailto, greetingName, aiDraft, aiSummary } from '../web-app/js/mail-tools.js';
import { build } from '../web-app/js/briefing.js';
import { classifyThread } from '../web-app/js/mail-sort.js';

const EX = new URL('../examples/demo-mail/', import.meta.url).pathname;
const NOW = new Date('2026-12-02T12:00:00+11:00');
const docs = (await importFiles([{ name: 'a.mbox', bytes: readFileSync(EX + 'example-mailbox.mbox') }, { name: 'n.eml', bytes: readFileSync(EX + 'example-permission-note.eml') }], () => {}, { mail: { now: NOW } }))
  .docs.filter(d => d.source === 'Email').map((d, i) => ({ ...d, id: 'm' + i }));
const by = rx => docs.find(x => rx.test(x.title));

test('summaries: receipts show the total, newsletters/promos are one line, people get their latest point', () => {
  assert.match(summarise(by(/order #10457/)), /Receipt from Gear Shop.*A\$89\.95/);
  assert.match(summarise(by(/receipt from Game Store/)), /\$4\.99/);
  assert.match(summarise(by(/game dev: physics/)), /^Newsletter from Dev Weekly/);
  assert.match(summarise(by(/40% off helmets/)), /^Offer from Helmet Hub/);
  const s = summarise(by(/permission note/i));
  assert.match(s, /Anita/); assert.match(s, /Return it by Friday/); assert.match(s, /1 attachment/);
  assert.match(summarise(by(/Saturday session/)), /race number by Thursday/);
  assert.ok(summarise(by(/Saturday session/)).length < 260);
});

test('to-dos from asks: imperative, "can you", questions become replies; nothing from promos or answered threads', () => {
  const t = mailTasks(by(/permission note/i)).map(x => x.text);
  assert.ok(t.some(x => /^Bring the signed permission note by Friday$/.test(x)), t.join(' | '));
  assert.ok(t.some(x => /^Reply to Ms Patel: .*packed lunch/.test(x)), t.join(' | '));
  assert.ok(!t.some(x => /^Return it/.test(x)), '"Return it by Friday" repeats "Bring the signed permission note by Friday": ' + t.join(' | '));
  const vague = mailTasks({ title: 'Swim photos', mail: { from: { name: 'Coach Kim', addr: 'kim@club.example' }, count: 1, messages: [{ from: { name: 'Coach Kim', addr: 'kim@club.example' }, text: 'Hi Sam,\nPlease send them to me by Sunday.\nThanks' }], lastIn: { from: { addr: 'kim@club.example' } } } }).map(x => x.text);
  assert.ok(vague.includes('Send them to Coach Kim by Sunday (Swim photos)'), 'vague "them" gets the subject: ' + vague.join(' | '));
  const r = mailTasks(by(/Saturday session/)).map(x => x.text);
  assert.ok(r.some(x => /^Send Coach Riley your race number by Thursday$/.test(x)), r.join(' | '));
  assert.ok(!r.some(x => /8am/.test(x)), 'already answered in my reply: ' + r.join(' | '));
  const k = mailTasks(by(/championships entries/)).map(x => x.text);
  assert.ok(k.includes('Confirm your events by Wednesday: 100 free, 50 fly and 200 IM'), k.join(' | '));
  assert.ok(k.includes('Pack goggles and a spare race cap'), k.join(' | '));
  assert.ok(mailTasks(by(/Trailer for the race/)).some(x => /^Reply to Uncle Dave: Does 10am suit\?$/.test(x.text)));
  assert.equal(mailTasks(by(/40% off helmets/)).length, 0);
  assert.equal(mailTasks(by(/tutor time/)).length, 0);
});

test('greeting names use titles from the signature or display name', () => {
  assert.equal(greetingName(by(/permission note/i)), 'Ms Patel');
  assert.equal(greetingName(by(/Saturday session/)), 'Coach Riley');
  assert.equal(greetingName(by(/Game night/)), 'Jordan');
  assert.equal(greetingName(by(/Trailer/)), 'Uncle Dave');
});

test('reply drafts: yes / no / question / thanks, signed with your name, restating simple asks', () => {
  const y = draftReply(by(/permission note/i), 'yes', 'Sam');
  assert.match(y, /^Hi Ms Patel,\n\n/); assert.match(y, /I'll bring the signed permission note by Friday\./); assert.match(y, /packed lunch/); assert.match(y, /\nSam$/);
  assert.match(draftReply(by(/Trailer/), 'yes', 'Sam'), /Yes, that suits me/);
  assert.match(draftReply(by(/Saturday session/), 'yes', 'Sam'), /I'll bring my gloves and goggles\.\nYes, I can send you my race number by Thursday\./);
  assert.match(draftReply(by(/Game night/), 'no', 'Sam'), /can't make it/);
  assert.match(draftReply(by(/Game night/), 'question', 'Sam'), /Game night/);
  assert.match(draftReply(by(/Maths test moved/), 'thanks', ''), /Thanks for letting me know/);
  const m = mailto(by(/Trailer/), 'Hello there');
  assert.match(m, /^mailto:dave@family\.example\?subject=Re%3A%20Trailer%20for%20the%20race&body=Hello%20there$/);
});

test('AI summary and AI draft (own key, mocked) send the thread, never the key, and report errors', async () => {
  let body = '';
  const ok = async (u, init) => { body = init.body; return { ok: true, json: async () => ({ choices: [{ message: { content: 'Hi Uncle Dave, Sunday 10am is great. Thanks! Sam' } }] }) }; };
  const s = { backend: 'openrouter', openrouterKey: 'sk-secret-test', ownerName: 'Sam' };
  assert.match(await aiDraft(by(/Trailer/), 'yes', s, ok), /10am/);
  assert.match(body, /drop the bike trailer/); assert.doesNotMatch(body, /sk-secret-test/); assert.match(body, /never send/i);
  assert.match(await aiSummary(by(/Trailer/), s, ok), /Uncle Dave/);
  await assert.rejects(aiDraft(by(/Trailer/), 'yes', s, async () => ({ ok: false, status: 402 })), /402|credits/);
});

test('briefing: email to-dos join the to-do list; promos and newsletters add nothing', () => {
  const mail = new Map(docs.map(d => { const c = classifyThread(d); const keep = ['School', 'Sport', 'Moto', 'Other'].includes(c.category); return [d.id, { keep, tasks: keep ? mailTasks(d).map(t => t.text) : [] }]; }));
  const b = build(docs, { mail, today: NOW });
  assert.ok(b.tasks.some(t => /permission note/.test(t.text) && t.source === 'Email'));
  assert.ok(!b.tasks.some(t => /helmet|Black Friday|unsubscribe/i.test(t.text)));
  assert.ok(b.upcoming.some(u => /concert/.test(u.text)), JSON.stringify(b.upcoming.map(u => u.text)));
  assert.ok(!b.upcoming.some(u => /Offer ends/i.test(u.text)));
  const noMap = build(docs, { today: NOW });
  assert.equal(noMap.tasks.filter(t => t.source === 'Email').length, 0, 'without sorting info, emails add no to-dos');
});
