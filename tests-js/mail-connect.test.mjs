import test from 'node:test';
import assert from 'node:assert/strict';
import { gmailAuthUrl, parseOAuthReturn, gmailFetch, imapFetch, GMAIL_SCOPE } from '../web-app/js/mail-connect.js';
import { importFiles } from '../web-app/js/importers.js';

const b64url = s => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const raw = (id, subj) => `Message-ID: <${id}@x.example>\r\nFrom: Coach Kim <kim@swim.example>\r\nTo: Sam <sam@home.example>\r\nSubject: ${subj}\r\nDate: Tue, 1 Dec 2026 09:15:00 +1100\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nPlease confirm your events by Wednesday. Café 🏊\r\n`;
const json = (o, status = 200) => ({ ok: status < 300, status, json: async () => o, text: async () => JSON.stringify(o) });

test('auth URL: read-only scope, token flow, state, own client id; return parsing checks state', () => {
  const u = new URL(gmailAuthUrl({ clientId: 'abc.apps.googleusercontent.com', redirectUri: 'https://h.example/app/oauth.html', state: 's123' }));
  assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(u.searchParams.get('scope'), GMAIL_SCOPE);
  assert.equal(GMAIL_SCOPE, 'https://www.googleapis.com/auth/gmail.readonly');
  assert.equal(u.searchParams.get('response_type'), 'token');
  assert.equal(u.searchParams.get('state'), 's123');
  assert.equal(u.searchParams.get('client_id'), 'abc.apps.googleusercontent.com');
  assert.throws(() => gmailAuthUrl({ clientId: '', redirectUri: 'x', state: 's' }), /client ID/);
  assert.deepEqual(parseOAuthReturn('#access_token=tok&token_type=Bearer&expires_in=3599&state=s123&scope=x', 's123'), { token: 'tok', expiresIn: 3599 });
  assert.throws(() => parseOAuthReturn('#access_token=tok&state=evil', 's123'), /didn't match/);
  assert.throws(() => parseOAuthReturn('#error=access_denied&state=s123', 's123'), /access_denied/);
});

test('gmailFetch: pages through the list, fetches raw, adds labels, sends the bearer token only to Gmail, imports as email', async () => {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url: String(url), auth: init?.headers?.Authorization });
    const u = new URL(url);
    assert.equal(u.origin, 'https://gmail.googleapis.com');
    if (u.pathname.endsWith('/messages')) {
      return u.searchParams.get('pageToken') ? json({ messages: [{ id: 'm3' }] }) : json({ messages: [{ id: 'm1' }, { id: 'm2' }], nextPageToken: 'p2' });
    }
    const id = u.pathname.split('/').pop();
    assert.equal(u.searchParams.get('format'), 'raw');
    return json({ id, labelIds: id === 'm2' ? ['INBOX', 'CATEGORY_PROMOTIONS'] : ['INBOX', 'IMPORTANT'], raw: b64url(raw(id, 'Entries ' + id)) });
  };
  const progress = [];
  const files = await gmailFetch('tok', { months: 6, fetchFn, onProgress: (d, t) => progress.push([d, t]) });
  assert.equal(files.length, 3);
  assert.ok(calls.every(c => c.auth === 'Bearer tok'));
  assert.match(new URL(calls[0].url).searchParams.get('q'), /newer_than:6m/);
  assert.ok(progress.length >= 3);
  const text = new TextDecoder().decode(files[1].bytes);
  assert.match(text, /^X-Gmail-Labels: Inbox,Category Promotions\r\n/);
  const { docs } = await importFiles(files, () => {}, { mail: { now: new Date('2026-12-02T12:00:00+11:00') } });
  assert.equal(docs.length, 3);
  assert.equal(docs[0].source, 'Email');
  assert.match(docs[0].text, /Café 🏊/);
  assert.deepEqual(docs.find(d => /m2/.test(d.title)).mail.labels, ['Inbox', 'Category Promotions']);
});

test('gmailFetch: expired token and no-mail errors are friendly; max limits downloads', async () => {
  await assert.rejects(gmailFetch('bad', { fetchFn: async () => json({ error: {} }, 401) }), /sign-in has expired/);
  await assert.rejects(gmailFetch('tok', { fetchFn: async () => json({ resultSizeEstimate: 0 }) }), /No emails/);
  let gets = 0;
  const fetchFn = async url => { const u = new URL(url); if (u.pathname.endsWith('/messages')) return json({ messages: Array.from({ length: 50 }, (_, i) => ({ id: 'x' + i })), nextPageToken: 'more' }); gets++; return json({ id: 'x', labelIds: [], raw: b64url(raw('x' + gets, 'Hi')) }); };
  const files = await gmailFetch('tok', { fetchFn, max: 20 });
  assert.equal(files.length, 20); assert.equal(gets, 20);
});

test('imapFetch: posts to the desktop app with its header, never to another host; password not kept', async () => {
  let seen;
  const fetchFn = async (url, init) => { seen = { url, init }; return json({ messages: [Buffer.from(raw('i1', 'IMAP one')).toString('base64')], skipped: 0 }); };
  const acct = { host: 'imap.mail.example', port: 993, user: 'sam@home.example', password: 'pw-123' };
  const files = await imapFetch(acct, { months: 3, fetchFn });
  assert.equal(seen.url, './__sb_imap');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers['X-Second-Brain'], 'imap');
  assert.deepEqual(JSON.parse(seen.init.body), { host: 'imap.mail.example', port: 993, user: 'sam@home.example', password: 'pw-123', months: 3, max: 5000, mailbox: 'INBOX' });
  assert.equal(files.length, 1);
  assert.match(new TextDecoder().decode(files[0].bytes), /Subject: IMAP one/);
  await assert.rejects(imapFetch(acct, { fetchFn: async () => json({ error: 'login failed: check your app password' }, 401) }), /login failed/);
  await assert.rejects(imapFetch(acct, { fetchFn: async () => { throw new TypeError('Failed to fetch'); } }), /desktop app/);
});
