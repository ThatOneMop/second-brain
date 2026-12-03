// Optional live email connect. Everything runs in your browser (or your own desktop app for IMAP):
// - Gmail: you create your own Google OAuth client ID; the read-only token lives in memory only and goes only to gmail.googleapis.com.
// - IMAP: only the Second Brain desktop app can do it (browsers can't speak IMAP). Your password is sent to the app on your own
//   computer for that one download and is never saved.
// Both just produce .eml files for the normal importer, so nothing new can go wrong in parsing.
import { PRODUCT_NAME } from './config.js';
export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';   // asked for only when you send
const API = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';
const LABELS = { INBOX: 'Inbox', SENT: 'Sent', SPAM: 'Spam', TRASH: 'Trash', IMPORTANT: 'Important', STARRED: 'Starred', DRAFT: 'Drafts', CHAT: 'Chat',
  CATEGORY_PROMOTIONS: 'Category Promotions', CATEGORY_SOCIAL: 'Category Social', CATEGORY_UPDATES: 'Category Updates', CATEGORY_FORUMS: 'Category Forums', CATEGORY_PERSONAL: 'Category Personal' };

export function gmailAuthUrl({ clientId, redirectUri, state, scope = GMAIL_SCOPE }) {
  if (!clientId || !/\S/.test(clientId)) throw new Error('Add your own Google OAuth client ID in Settings → Email first.');
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  for (const [k, v] of Object.entries({ client_id: clientId.trim(), redirect_uri: redirectUri, response_type: 'token', scope, state, include_granted_scopes: 'true', prompt: 'consent' })) u.searchParams.set(k, v);
  return u.toString();
}

export function parseOAuthReturn(hash, expectedState) {
  const p = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  if (!expectedState || p.get('state') !== expectedState) throw new Error("The Google sign-in reply didn't match this request — please try again.");
  if (p.get('error')) throw new Error('Google sign-in was cancelled (' + p.get('error') + ').');
  if (!p.get('access_token')) throw new Error('Google sign-in did not return a token.');
  return { token: p.get('access_token'), expiresIn: Number(p.get('expires_in')) || 3600 };
}

const enc = new TextEncoder();
function fromB64(s) {
  const bin = atob(String(s).replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out;
}
function withHeader(bytes, header) {
  if (!header) return bytes;
  const h = enc.encode(header + '\r\n'), out = new Uint8Array(h.length + bytes.length); out.set(h); out.set(bytes, h.length); return out;
}

async function gget(url, token, fetchFn, tries = 3) {
  for (let i = 0; ; i++) {
    const r = await fetchFn(url, { headers: { Authorization: 'Bearer ' + token } });
    if (r.status === 401) throw new Error('Your Gmail sign-in has expired — press Connect Gmail again.');
    if (r.status === 403) throw new Error("Gmail said no (403). Check the Gmail API is turned on for your client ID's project.");
    if ((r.status === 429 || r.status >= 500) && i < tries - 1) { await new Promise(res => setTimeout(res, 500 * 2 ** i)); continue; }
    if (!r.ok) throw new Error('Gmail error ' + r.status);
    return r.json();
  }
}

// -> [{ name, bytes }] (.eml files) for importFiles
export async function gmailFetch(token, { months = 12, max = 5000, fetchFn = fetch, onProgress = () => {}, parallel = 5 } = {}) {
  const ids = []; let page = '';
  do {
    const u = new URL(API); u.searchParams.set('maxResults', '100');
    if (months > 0) u.searchParams.set('q', `newer_than:${months}m -in:chats`);
    if (page) u.searchParams.set('pageToken', page);
    const j = await gget(u.toString(), token, fetchFn);
    for (const m of j.messages || []) if (ids.length < max) ids.push(m.id);
    page = ids.length < max ? j.nextPageToken : '';
    onProgress(0, ids.length);
  } while (page);
  if (!ids.length) throw new Error('No emails found in Gmail for that time window.');
  const files = new Array(ids.length); let next = 0, done = 0;
  const worker = async () => {
    while (next < ids.length) {
      const i = next++, id = ids[i];
      const j = await gget(`${API}/${encodeURIComponent(id)}?format=raw`, token, fetchFn);
      const labels = (j.labelIds || []).map(l => LABELS[l] || (/^Label_/.test(l) ? '' : l)).filter(Boolean);
      files[i] = { name: `gmail-${id}.eml`, bytes: withHeader(fromB64(j.raw || ''), labels.length ? 'X-Gmail-Labels: ' + labels.join(',') : '') };
      onProgress(++done, ids.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, ids.length) }, worker));
  return files;
}

// IMAP through the desktop app's local endpoint (same origin, 127.0.0.1 only).
export async function imapFetch(acct, { months = 12, max = 5000, mailbox = 'INBOX', fetchFn = fetch } = {}) {
  let r;
  try {
    r = await fetchFn('./__sb_imap', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Second-Brain': 'imap' },
      body: JSON.stringify({ host: acct.host, port: Number(acct.port) || 993, user: acct.user, password: acct.password, months, max, mailbox }) });
  } catch { throw new Error(`IMAP needs the ${PRODUCT_NAME} desktop app running on this computer.`); }
  let j = {}; try { j = await r.json(); } catch {}
  if (!r.ok) throw new Error(j.error || (r.status === 404 ? `IMAP needs the ${PRODUCT_NAME} desktop app (v0.5 or newer).` : 'IMAP error ' + r.status));
  return (j.messages || []).map((m, i) => ({ name: `imap-${i + 1}.eml`, bytes: fromB64(m) }));
}
