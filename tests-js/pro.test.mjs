import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, issueKey, verifyKey, parseKey, isPro, canUse, noteRoom, FREE_NOTE_LIMIT, b64u } from '../web-app/js/licence.js';
import { encryptBackup, decryptBackup, isEncrypted } from '../web-app/js/vault.js';
import { Store } from '../web-app/js/db.js';
import { Index, editDistance } from '../web-app/js/search.js';
import { answer, keyPoints } from '../web-app/js/brain.js';
import { build, weeklyReview } from '../web-app/js/briefing.js';
import { CONFIG } from '../web-app/js/config.js';

test('licence: issue + verify, tamper, wrong key, expiry, garbage', async () => {
  const { privateJwk, publicJwk } = await generateKeyPair();
  const k = await issueKey(privateJwk, { label: 'order 1' });
  assert.match(k, /^SB1\.[\w-]+\.[\w-]+$/);
  const ok = await verifyKey(k, publicJwk);
  assert.equal(ok.ok, true); assert.equal(ok.plan, 'pro'); assert.equal(ok.label, 'order 1');
  assert.equal((await verifyKey('  ' + k.slice(0, 40) + '\n' + k.slice(40) + ' ', publicJwk)).ok, true, 'whitespace/newlines from email are ignored');
  // tamper with payload: claim a different id
  const p = parseKey(k); const forged = 'SB1.' + b64u.enc(new TextEncoder().encode(JSON.stringify({ ...p.payload, id: 'x' }))) + '.' + k.split('.')[2];
  assert.equal((await verifyKey(forged, publicJwk)).ok, false);
  const other = await generateKeyPair();
  assert.equal((await verifyKey(k, other.publicJwk)).ok, false);
  const old = await issueKey(privateJwk, { expires: '2020-01-01' });
  assert.match((await verifyKey(old, publicJwk)).reason, /expired/);
  assert.equal((await verifyKey('hello', publicJwk)).ok, false);
  assert.equal((await verifyKey(k, null)).ok, false);
});

test('licence: the published config has a real public key and no private part', () => {
  assert.equal(CONFIG.licencePublicKey.kty, 'EC'); assert.ok(CONFIG.licencePublicKey.x);
  assert.equal(CONFIG.licencePublicKey.d, undefined, 'private key must never be in config.js');
  assert.equal(CONFIG.checkoutUrl.startsWith('https://') || CONFIG.checkoutUrl === '', true);
});

test('gating: free limit, pro unlimited, core features always free', () => {
  const free = {}, pro = { licence: { plan: 'pro' } };
  assert.equal(isPro(free), false); assert.equal(isPro(pro), true);
  assert.equal(canUse(free, 'ai'), false); assert.equal(canUse(pro, 'ai'), true);
  for (const f of ['import', 'ask', 'backup', 'restore', 'export']) assert.equal(canUse(free, f), true);
  assert.equal(noteRoom(free, 990), 10); assert.equal(noteRoom(free, 2000), 0); assert.equal(noteRoom(pro, 1e6), Infinity);
});

test('store: import limit, wipe keeps licence, restore always restores everything', async () => {
  const s = Store.memory();
  const r = await s.addDocs([1, 2, 3, 4, 5].map(i => ({ title: 'n' + i, text: 'note ' + i })), { limit: 3 });
  assert.equal(r.added, 3); assert.equal(r.overLimit, 2); assert.equal(r.duplicates, 0);
  await s.saveSettings({ licence: { plan: 'pro', key: 'SB1.x.y', id: 'a' } });
  const b = s.backup(); await s.wipe();
  assert.equal(s.docs.length, 0); assert.equal(s.settings.licence.plan, 'pro');
  await s.restore(b); assert.equal(s.docs.length, 3);
  assert.ok(FREE_NOTE_LIMIT >= 1000);
});

test('vault: encrypted backup round trip, wrong password, short password', async () => {
  const data = { format: 'second-brain-backup', docs: [{ title: 'secret plan', text: 'hello' }] };
  const e = await encryptBackup(data, 'correct horse');
  assert.ok(isEncrypted(e)); assert.ok(!JSON.stringify(e).includes('secret plan'));
  assert.deepEqual(await decryptBackup(e, 'correct horse'), data);
  await assert.rejects(decryptBackup(e, 'wrong password'), /Wrong password/);
  await assert.rejects(encryptBackup(data, 'short'), /8 characters/);
});

const DOCS = [
  { id: 'a', title: 'Swim training', source: 'Notes', area: 'Swim', para: 'Area', created: '2026-11-30', text: 'My swim events are 100m backstroke and 200m backstroke. Taper starts two weeks before the club championships on 14 February 2027. Coach says keep the underwater kicks strong off every wall.' },
  { id: 'b', title: 'Backstroke drills', source: 'Notes', area: 'Swim', para: 'Resource', created: '2026-11-20', text: 'Backstroke drills: six-kick switch, single arm backstroke, and underwater kicks off the wall. Do the drills before the main set.' },
  { id: 'c', title: 'Rocket Kart', source: 'Notes', area: 'Game Dev', para: 'Project', created: '2026-09-01', text: 'Rocket Kart is a racing game. Status: driving works and 40 tests pass. Next steps: add a second track with jumps.' },
];

test('search: typo tolerance with a note, related notes', async () => {
  const ix = Index.build(DOCS);
  assert.equal(editDistance('backstrok', 'backstroke'), 1);
  const hits = ix.search('backstoke drils');
  assert.equal(hits[0].id, 'b');
  const r = await answer('backstoke drils', { index: ix, docs: DOCS, brief: build(DOCS, { today: new Date('2026-12-02') }) });
  assert.match(r.note || '', /similar words/);
  const rel = ix.related('a');
  assert.equal(rel[0].doc.id, 'b'); assert.ok(!rel.some(x => x.doc.id === 'c'));
});

test('summary: key points come from the area notes, spread across notes', () => {
  const ix = Index.build(DOCS);
  const pts = keyPoints(DOCS.filter(d => d.area === 'Swim'), ix, 3);
  assert.ok(pts.length >= 2); assert.ok(new Set(pts.map(p => p.id)).size >= 2);
  assert.ok(pts.every(p => ['a', 'b'].includes(p.id)));
});

test('weekly review: new notes, coming up, quiet projects', () => {
  const today = new Date('2026-12-02T09:00:00');
  const docs = [...DOCS, { id: 'd', title: 'Exam', source: 'Notes', area: 'School', para: 'Area', created: '2026-12-01', text: 'Maths exam on 10 December 2026.' }];
  const w = weeklyReview(docs, build(docs, { today }), today);
  assert.equal(w.newNotes, 2);
  assert.ok(w.soon.some(u => /Maths exam/.test(u.text)));
  assert.deepEqual(w.quiet.map(d => d.id), ['c']);
});

test('performance: 5,000 notes index and answer quickly', async () => {
  const words = 'alpha beta gamma delta swim kart race school maths drill coach track jump lap engine sprint'.split(' ');
  const docs = Array.from({ length: 5000 }, (_, i) => ({ id: 'p' + i, title: 'Note ' + i, source: 'Notes', area: 'Other', para: 'Resource', created: '2026-11-01',
    text: Array.from({ length: 120 }, (_, j) => words[(i * 7 + j * 13) % words.length] + (j % 9 ? '' : '.')).join(' ') }));
  const t0 = performance.now(); const ix = Index.build(docs); const t1 = performance.now();
  await answer('coach drill sprint', { index: ix, docs, brief: build(docs) }); const t2 = performance.now();
  ix.search('cooch'); const t3 = performance.now();
  console.log(`index ${Math.round(t1 - t0)} ms, answer ${Math.round(t2 - t1)} ms, typo search ${Math.round(t3 - t2)} ms`);
  assert.ok(t1 - t0 < 4000); assert.ok(t2 - t1 < 1500); assert.ok(t3 - t2 < 1500);
});
