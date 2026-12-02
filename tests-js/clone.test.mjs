import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { importFiles } from '../web-app/js/importers.js';
import { ownWriting, buildProfile, styleCheck, inVoice, answerAsMe, aiAsMe } from '../web-app/js/clone.js';
import { Index } from '../web-app/js/search.js';

const NOW = new Date('2026-12-02T12:00:00+11:00');
const dir = p => new URL(p, import.meta.url).pathname;
const files = ['../examples/demo-notes/', '../examples/demo-mail/'].flatMap(p => readdirSync(dir(p)).map(f => ({ name: f, bytes: readFileSync(dir(p) + f) })));
const docs = (await importFiles(files, () => {}, { mail: { now: NOW, sinceMonths: 0, me: ['sam@home.example'] } })).docs.map((d, i) => ({ ...d, id: 'd' + i, area: d.area || 'Other' }));

test('own writing only: my chat turns, my notes, emails I sent — never the AI, never other people', () => {
  const w = ownWriting(docs);
  const all = w.map(x => x.text).join('\n');
  assert.match(all, /my kart slides too much on corners/);          // my ChatGPT turn
  assert.match(all, /can we move tutoring to 4pm on Tuesday/);       // my sent email
  assert.match(all, /Dirt bike practice went well/);                 // my note
  assert.doesNotMatch(all, /raise the tyre grip value/);             // ChatGPT's reply
  assert.doesNotMatch(all, /permission note to print and sign/);     // a teacher's email
  assert.doesNotMatch(all, /Coach says/);                            // quoting someone else
  assert.doesNotMatch(all, /EXAMPLE DATA/);
  assert.ok(w.every(x => x.docId && ['chat', 'note', 'email'].includes(x.kind)));
});

test('profile: style numbers, greetings, sign-offs, phrases, interests, opinions — editable and self-only', () => {
  const p = buildProfile(docs, { ownerName: 'Sam', now: NOW });
  assert.equal(p.selfOnly, true);
  assert.equal(p.name, 'Sam');
  assert.ok(p.stats.samples >= 10 && p.stats.words > 100, JSON.stringify(p.stats));
  assert.ok(p.stats.bySource.email >= 3 && p.stats.bySource.chat >= 3 && p.stats.bySource.note >= 5, JSON.stringify(p.stats.bySource));
  assert.ok(p.style.avgSentenceWords > 3 && p.style.avgSentenceWords < 25);
  assert.ok(p.greetings.some(g => /^Hi\b/.test(g.text)), JSON.stringify(p.greetings));
  assert.ok(p.signoffs.some(s => /Thanks/.test(s.text)), JSON.stringify(p.signoffs));
  assert.ok(p.interests.length >= 3 && p.interests.some(i => /Moto|Swim|Game/.test(i.name)), JSON.stringify(p.interests));
  assert.ok(Array.isArray(p.opinions) && Array.isArray(p.phrases) && Array.isArray(p.words));
  assert.deepEqual(p.custom, { about: '', alwaysSay: [], neverSay: [], tone: '' });
  assert.ok(p.examples.length >= 5 && p.examples.every(e => e.text && e.docId));
});

test('would I say this? scores my own style high and a stiff formal one low, with reasons', () => {
  const p = buildProfile(docs, { ownerName: 'Sam', now: NOW });
  const mine = styleCheck('Hi Coach, can we move Saturday to 9am? Thanks, Sam', p);
  const stiff = styleCheck('Dear Sir or Madam, I am writing to formally request that the aforementioned session be rescheduled at your earliest convenience, notwithstanding any inconvenience this may cause. Yours faithfully.', p);
  assert.ok(mine.score > stiff.score + 20, `${mine.score} vs ${stiff.score}`);
  assert.match(mine.verdict, /sounds like you/i);
  assert.match(stiff.verdict, /not (much|really) like you/i);
  assert.ok(stiff.notes.some(n => /longer|formal|Dear/i.test(n)), stiff.notes.join(' | '));
  const banned = styleCheck('Hi Coach, cheers mate', { ...p, custom: { ...p.custom, neverSay: ['mate'] } });
  assert.ok(banned.notes.some(n => /never say.*mate/i.test(n)));
});

test('in my voice: uses my greeting and sign-off, contractions, keeps the meaning', () => {
  const p = buildProfile(docs, { ownerName: 'Sam', now: NOW });
  const out = inVoice('Dear Coach Riley,\n\nThank you for your email. I am able to send my race number by Thursday. I do not have my gloves yet.\n\nKind regards,\nSam', p);
  assert.match(out, /^Hi Coach Riley,/);
  assert.match(out, /I'm able to send my race number by Thursday/);
  assert.match(out, /I don't have my gloves yet/);
  assert.match(out, /Thanks,?\s*\n?Sam\s*$/);
  assert.doesNotMatch(out, /Kind regards|Dear/);
});

test('answer as me (offline): first person, quotes only my own writing, cites it; says when it does not know', () => {
  const p = buildProfile(docs, { ownerName: 'Sam', now: NOW });
  const index = Index.build(docs);
  const r = answerAsMe('what do you think about the kart?', { profile: p, docs, index });
  assert.match(r.answer, /^🪞/);
  assert.ok(r.citations.length >= 1 && r.citations.every(c => c.id && c.n));
  assert.doesNotMatch(r.answer, /raise the tyre grip value/);
  const none = answerAsMe('what is your opinion of quantum chromodynamics?', { profile: p, docs, index });
  assert.match(none.answer, /haven't written about that|don't know/i);
});

test('AI clone (Pro, mocked): prompt says self-only, copy-only, built from own samples; no other people\'s text', async () => {
  const p = buildProfile(docs, { ownerName: 'Sam', now: NOW });
  let sent;
  const fetchFn = async (url, init) => { sent = JSON.parse(init.body); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'Yeah I reckon the kart needs more grip.' } }] }) }; };
  const out = await aiAsMe('what do you think about the kart?', p, { backend: 'openrouter', openrouterKey: 'sk-test', openrouterModel: 'x' }, fetchFn);
  assert.equal(out, 'Yeah I reckon the kart needs more grip.');
  const sys = sent.messages[0].content;
  assert.match(sys, /only from Sam's own writing/i);
  assert.match(sys, /never pretend to be anyone else/i);
  assert.match(sys, /never send/i);
  assert.doesNotMatch(JSON.stringify(sent), /permission note to print and sign|raise the tyre grip/);
});

test('My Clone yearly licence: signed key with an expiry, trial, renewal reminder, separate from Pro', async () => {
  const L = await import('../web-app/js/licence.js');
  const { privateJwk, publicJwk } = await L.generateKeyPair();
  const now = new Date('2026-12-03T09:00:00+11:00');
  const k = await L.issueKey(privateJwk, { plan: 'clone', expires: '2027-12-03' });
  const v = await L.verifyKey(k, publicJwk, now);
  assert.equal(v.ok, true); assert.equal(v.plan, 'clone'); assert.equal(v.expires, '2027-12-03');
  await assert.rejects(L.issueKey(privateJwk, { plan: 'clone' }), /expiry/, 'a yearly key must have an expiry date');
  const forever = await L.issueKey(privateJwk, { plan: 'clone', expires: '2099-01-01' });
  assert.match((await L.verifyKey(forever, publicJwk, now)).reason || '', /more than a year|too long/i);
  // status
  const S = (extra) => L.cloneStatus({ ...extra }, now);
  assert.equal(S({}).state, 'none');
  assert.equal(L.canUse({}, 'clone'), false);
  const trial = S({ cloneTrial: { started: '2026-11-25T09:00:00+11:00' } });
  assert.equal(trial.state, 'trial'); assert.equal(trial.daysLeft, L.CLONE_TRIAL_DAYS - 8);
  assert.equal(S({ cloneTrial: { started: '2026-11-01T09:00:00+11:00' } }).state, 'trial-ended');
  assert.equal(S({ cloneLicence: { plan: 'clone', expires: '2027-12-03' } }).state, 'active');
  const soon = S({ cloneLicence: { plan: 'clone', expires: '2026-12-20' } });
  assert.equal(soon.state, 'renew-soon'); assert.equal(soon.daysLeft, 17);
  assert.equal(S({ cloneLicence: { plan: 'clone', expires: '2026-12-01' } }).state, 'expired');
  assert.equal(L.canUse({ cloneLicence: { plan: 'clone', expires: '2026-12-20' } }, 'clone', now), true);
  assert.equal(L.canUse({ cloneLicence: { plan: 'clone', expires: '2026-12-01' } }, 'clone', now), false);
  // Pro and Clone don't unlock each other
  assert.equal(L.canUse({ licence: { plan: 'pro' } }, 'clone', now), false);
  assert.equal(L.isPro({ cloneLicence: { plan: 'clone', expires: '2027-12-03' } }), false);
  const proKey = await L.issueKey(privateJwk, {});
  assert.equal((await L.verifyKey(proKey, publicJwk, now)).plan, 'pro');
});
