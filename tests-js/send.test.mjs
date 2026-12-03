import { test } from 'node:test';
import assert from 'node:assert/strict';
const S = await import('../web-app/js/send.js');

const b64d = s => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');

test('addresses: parse, validate, display', () => {
  const r = S.parseAddresses('Coach Riley <coach@club.example>, sam@home.example; bad@, "Smith, Jo" <jo@x.example>');
  assert.deepEqual(r.ok.map(a => a.email), ['coach@club.example', 'sam@home.example', 'jo@x.example']);
  assert.equal(r.ok[0].name, 'Coach Riley'); assert.equal(r.ok[2].name, 'Smith, Jo');
  assert.deepEqual(r.bad, ['bad@']);
  assert.equal(S.showAddress(r.ok[0]), 'Coach Riley <coach@club.example>');
  assert.equal(S.parseAddresses('').ok.length, 0);
});

test('MIME: headers, UTF-8 subject, reply threading, no header injection', () => {
  const m = S.buildMime({ from: 'Sam <sam@home.example>', to: ['Coach Riley <coach@club.example>'], cc: ['mum@home.example'], subject: 'Re: Saturday — ok? 🏁', body: 'Hi Coach,\nI can make it.\nThanks', inReplyTo: '<abc@club.example>', references: '<root@club.example> <abc@club.example>', date: new Date('2026-12-03T01:00:00Z'), messageId: '<t1@home.example>' });
  assert.match(m, /^From: Sam <sam@home\.example>\r\n/m);
  assert.match(m, /\r\nTo: Coach Riley <coach@club\.example>\r\n/);
  assert.match(m, /\r\nCc: mum@home\.example\r\n/);
  assert.match(m, /\r\nSubject: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=\r\n/);
  assert.match(m, /\r\nIn-Reply-To: <abc@club\.example>\r\n/);
  assert.match(m, /\r\nReferences: <root@club\.example> <abc@club\.example>\r\n/);
  assert.match(m, /\r\nMIME-Version: 1\.0\r\n/); assert.match(m, /Content-Transfer-Encoding: base64/);
  const subj = m.match(/Subject: =\?UTF-8\?B\?([^?]+)\?=/)[1]; assert.equal(Buffer.from(subj, 'base64').toString(), 'Re: Saturday — ok? 🏁');
  const body = m.split('\r\n\r\n')[1].replace(/\r\n/g, ''); assert.equal(Buffer.from(body, 'base64').toString(), 'Hi Coach,\r\nI can make it.\r\nThanks');
  assert.throws(() => S.buildMime({ from: 'a@b.example', to: ['x@y.example\r\nBcc: evil@z.example'], subject: 'x', body: 'y' }), /address/i);
  const inj = S.buildMime({ from: 'a@b.example', to: ['x@y.example'], subject: 'hi\r\nBcc: evil@z.example', body: 'y' });
  assert.doesNotMatch(inj, /\r\nBcc:/);
});

test('base64url round trip for the Gmail API', () => {
  const raw = S.b64url('Hi — ✓ ok?>>'); assert.doesNotMatch(raw, /[+/=]/); assert.equal(b64d(raw), 'Hi — ✓ ok?>>');
});

test('phones: AU-friendly E.164 and sms: links', () => {
  assert.equal(S.normPhone('0412 345 678'), '+61412345678');
  assert.equal(S.normPhone('+1 (415) 555-0100'), '+14155550100');
  assert.equal(S.normPhone('412345678'), '+61412345678');
  assert.equal(S.normPhone('hello'), null); assert.equal(S.normPhone('123'), null);
  assert.equal(S.smsHref(['+61412345678'], 'See you at 8 & bring water', 'ios'), 'sms:+61412345678&body=See%20you%20at%208%20%26%20bring%20water');
  assert.equal(S.smsHref(['+61412345678', '+61400000001'], 'Hi', 'android'), 'sms:+61412345678,+61400000001?body=Hi');
  assert.deepEqual(S.smsSegments('a'.repeat(160)), { chars: 160, segments: 1, unicode: false });
  assert.equal(S.smsSegments('a'.repeat(161)).segments, 2);
  assert.equal(S.smsSegments('hi 👋').unicode, true);
});

test('mailto fallback keeps line breaks and all recipients', () => {
  const h = S.mailtoHref({ to: ['a@x.example', 'b@y.example'], cc: ['c@z.example'], subject: 'Re: Hi & bye', body: 'Line 1\nLine 2' });
  assert.equal(h, 'mailto:a@x.example,b@y.example?cc=c%40z.example&subject=Re%3A%20Hi%20%26%20bye&body=Line%201%0D%0ALine%202');
});

test('Gmail send request: raw message + thread id, bearer token, errors explained', async () => {
  let seen;
  const fetchFn = async (url, opt) => { seen = { url, opt }; return { ok: true, status: 200, json: async () => ({ id: 'm1', threadId: 't9' }) }; };
  const r = await S.gmailSend({ token: 'TOKEN123', mime: 'To: a@x.example\r\n\r\nhi', threadId: 't9' }, fetchFn);
  assert.equal(seen.url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
  assert.equal(seen.opt.method, 'POST'); assert.equal(seen.opt.headers.Authorization, 'Bearer TOKEN123');
  const j = JSON.parse(seen.opt.body); assert.equal(j.threadId, 't9'); assert.equal(b64d(j.raw), 'To: a@x.example\r\n\r\nhi');
  assert.deepEqual(r, { id: 'm1', threadId: 't9' });
  const f401 = async () => ({ ok: false, status: 401, json: async () => ({}) });
  await assert.rejects(S.gmailSend({ token: 'x', mime: 'y' }, f401), /sign in again/i);
  const f403 = async () => ({ ok: false, status: 403, json: async () => ({ error: { message: 'Insufficient Permission' } }) });
  await assert.rejects(S.gmailSend({ token: 'x', mime: 'y' }, f403), /permission to send/i);
});

test('desktop SMTP and SMS requests carry the guard header and never the password in the URL', async () => {
  const calls = [];
  const fetchFn = async (url, opt) => { calls.push({ url, opt }); return { ok: true, status: 200, json: async () => ({ ok: true, id: 'SM1' }) }; };
  await S.smtpSend({ host: 'smtp.example.com', port: 587, user: 'sam', pass: 'pw-secret', from: 'sam@home.example', to: ['a@x.example'], mime: 'X' }, fetchFn);
  await S.smsSend({ sid: 'AC' + '0'.repeat(32), token: 'tok-secret', from: '+61400000000', to: '+61412345678', body: 'hi' }, fetchFn);
  assert.equal(calls[0].url, './__sb_smtp'); assert.equal(calls[1].url, './__sb_sms');
  assert.equal(calls[0].opt.headers['X-Second-Brain'], 'smtp'); assert.equal(calls[1].opt.headers['X-Second-Brain'], 'sms');
  assert.ok(!calls[0].url.includes('pw-secret') && !calls[1].url.includes('tok-secret'));
  await assert.rejects(S.smsSend({ sid: 'nope', token: 't', from: '+61400000000', to: '+61412345678', body: 'hi' }, fetchFn), /Account SID/);
  const f404 = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(S.smtpSend({ host: 'h', port: 587, user: 'u', pass: 'p', from: 'a@b.example', to: ['c@d.example'], mime: 'X' }, f404), /desktop app/);
});

test('undo-send queue: waits, ticks, can be cancelled, runs once', async () => {
  let ran = 0; const ticks = [];
  const q = S.delayedSend(async () => { ran++; return 'sent'; }, 60, { tick: 20, onTick: s => ticks.push(s) });
  assert.equal(q.cancel(), true); await new Promise(r => setTimeout(r, 100)); assert.equal(ran, 0);
  const q2 = S.delayedSend(async () => { ran++; return 'sent'; }, 50, { tick: 20, onTick: s => ticks.push(s) });
  assert.equal(await q2.done, 'sent'); assert.equal(ran, 1); assert.equal(q2.cancel(), false);
  const q3 = S.delayedSend(async () => { ran++; }, 30); q3.cancel(); assert.equal(await q3.done, 'cancelled');
});

test('message ids are always written in <angle brackets> (stored ids may lack them)', () => {
  const m = S.buildMime({ from: 'sam@home.example', to: ['a@b.example'], subject: 'Re: x', body: 'hi', inReplyTo: 'ride3@moto.example', references: 'ride2@home.example <ride3@moto.example>' });
  assert.match(m, /^In-Reply-To: <ride3@moto\.example>$/m);
  assert.match(m, /^References: <ride2@home\.example> <ride3@moto\.example>$/m);
});
