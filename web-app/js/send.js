// Sending helpers (pure, no DOM). Nothing here sends on its own: the compose screen calls these only after
// the user presses Send, and after the undo-send delay.
const EMAIL = /^[^\s@<>(),;:"\[\]\\]+@[^\s@<>(),;:"\[\]\\]+\.[^\s@<>(),;:"\[\]\\]{2,}$/;
const enc = s => new TextEncoder().encode(s);
function b64(str) { let bin = ''; for (const b of enc(str)) bin += String.fromCharCode(b); return btoa(bin); }
export const b64url = s => b64(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// "Name <a@b>, c@d; "Last, First" <e@f>" -> {ok:[{name,email}], bad:[text]}
export function parseAddresses(text) {
  const parts = []; let cur = '', q = false, ang = false;
  for (const ch of String(text || '')) {
    if (ch === '"') q = !q; else if (ch === '<') ang = true; else if (ch === '>') ang = false;
    if ((ch === ',' || ch === ';') && !q && !ang) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  const ok = [], bad = [];
  for (const p of parts.map(x => x.trim()).filter(Boolean)) {
    const m = p.match(/^(?:"?([^"<]*?)"?\s*)?<([^>]+)>$/), email = (m ? m[2] : p).trim(), name = m ? (m[1] || '').trim() : '';
    if (EMAIL.test(email)) ok.push({ name, email }); else bad.push(p);
  }
  return { ok, bad };
}
export const showAddress = a => a.name ? `${a.name} <${a.email}>` : a.email;
const fmtAddr = a => a.name ? `${/^[\w .'-]+$/.test(a.name) ? a.name : `"${a.name.replace(/["\\]/g, '')}"`} <${a.email}>` : a.email;
function addrHeader(list) {
  const out = [];
  for (const x of [].concat(list || [])) {
    if (/[\r\n]/.test(String(x))) throw new Error('That email address has a line break in it');
    const r = typeof x === 'string' ? parseAddresses(x) : { ok: [x], bad: [] };
    if (r.bad.length || !r.ok.length) throw new Error(`That doesn't look like an email address: ${x}`);
    out.push(...r.ok.map(fmtAddr));
  }
  return out.join(', ');
}
const encWord = s => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`;
const oneLine = s => String(s || '').replace(/[\r\n]+/g, ' ').trim();

// RFC 5322 message, UTF-8, base64 body (wrapped at 76)
// message ids as <id@host>, whether or not the stored copy kept the brackets
const ids = s => oneLine(s).split(/[\s,]+/).map(x => x.replace(/^<|>$/g, '')).filter(x => /^[^<>\s@]+@[^<>\s@]+$/.test(x)).map(x => `<${x}>`);
export function buildMime({ from, to, cc, subject, body, inReplyTo, references, date = new Date(), messageId }) {
  const h = [`From: ${addrHeader([from])}`, `To: ${addrHeader(to)}`];
  if (cc && [].concat(cc).length) h.push(`Cc: ${addrHeader(cc)}`);
  h.push(`Subject: ${encWord(oneLine(subject))}`, `Date: ${date.toUTCString().replace('GMT', '+0000')}`);
  if (messageId) h.push(`Message-ID: ${oneLine(messageId)}`);
  const irt = ids(inReplyTo).slice(-1), refs = ids(references || inReplyTo);
  if (irt.length) h.push(`In-Reply-To: ${irt[0]}`);
  if (refs.length) h.push(`References: ${refs.join(' ')}`);
  h.push('MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64');
  const text = String(body || '').replace(/\r?\n/g, '\r\n');
  return h.join('\r\n') + '\r\n\r\n' + (b64(text).match(/.{1,76}/g) || ['']).join('\r\n') + '\r\n';
}

export function mailtoHref({ to = [], cc = [], subject = '', body = '' }) {
  const e = encodeURIComponent, q = [];
  if (cc.length) q.push('cc=' + e(cc.join(',')));
  if (subject) q.push('subject=' + e(subject));
  if (body) q.push('body=' + e(String(body).replace(/\r?\n/g, '\r\n')));
  return 'mailto:' + to.map(x => (typeof x === 'string' ? x : x.email)).join(',') + (q.length ? '?' + q.join('&') : '');
}

// phone numbers: Australian numbers without a country code get +61
export function normPhone(s, cc = '61') {
  let t = String(s || '').replace(/[\s().-]/g, '');
  if (!/^\+?\d+$/.test(t)) return null;
  if (t.startsWith('+')) return t.length >= 9 && t.length <= 16 ? t : null;
  if (t.startsWith('00')) t = t.slice(2); else if (t.startsWith('0')) t = cc + t.slice(1); else if (t.length === 9) t = cc + t;
  return t.length >= 8 && t.length <= 15 ? '+' + t : null;
}
export const platform = (ua = (globalThis.navigator?.userAgent || '')) => /iPhone|iPad|iPod|Macintosh.*Mobile/.test(ua) ? 'ios' : /Android/.test(ua) ? 'android' : 'other';
export function smsHref(numbers, body, plat = platform()) {
  return `sms:${[].concat(numbers).join(',')}${body ? (plat === 'ios' ? '&' : '?') + 'body=' + encodeURIComponent(body) : ''}`;
}
export function smsSegments(text) {
  const t = String(text || ''), unicode = /[^\n\r\x20-\x7e£¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉÄÖÑÜ§¿äöñüà@$]/.test(t), chars = [...t].length;
  const one = unicode ? 70 : 160, many = unicode ? 67 : 153;
  return { chars, segments: chars <= one ? 1 : Math.ceil(chars / many), unicode };
}

async function jsonOrEmpty(r) { try { return await r.json(); } catch { return {}; } }
export async function gmailSend({ token, mime, threadId }, fetchFn = fetch) {
  const r = await fetchFn('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: b64url(mime), ...(threadId ? { threadId } : {}) }) });
  const j = await jsonOrEmpty(r);
  if (r.ok) return { id: j.id, threadId: j.threadId };
  if (r.status === 401) throw new Error('Google sign-in ran out — sign in again to send.');
  if (r.status === 403) throw new Error("Google didn't give permission to send email — sign in again and allow sending.");
  if (r.status === 429) throw new Error('Gmail is busy (too many requests) — try again in a minute.');
  throw new Error((j.error && j.error.message) || 'Gmail error ' + r.status);
}
async function desktop(path, kind, payload, fetchFn) {
  let r;
  try { r = await fetchFn(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Second-Brain': kind }, body: JSON.stringify(payload) }); }
  catch { throw new Error(`Sending by ${kind === 'smtp' ? 'SMTP' : 'Twilio'} needs the desktop app running on this computer.`); }
  const j = await jsonOrEmpty(r);
  if (!r.ok || j.ok === false) throw new Error(j.error || (r.status === 404 ? 'This needs the desktop app (v0.6 or newer).' : 'Send failed (' + r.status + ')'));
  return j;
}
export const smtpSend = ({ host, port, user, pass, from, to, mime }, fetchFn = fetch) => desktop('./__sb_smtp', 'smtp', { host, port: Number(port) || 587, user, pass, from, to, mime }, fetchFn);
export async function smsSend({ sid, token, from, to, body }, fetchFn = fetch) {
  if (!/^AC[0-9a-f]{32}$/i.test(sid || '')) throw new Error('That Twilio Account SID should start with AC and have 34 characters.');
  return desktop('./__sb_sms', 'sms', { sid, token, from, to, body }, fetchFn);
}

// undo-send: wait `ms`, telling onTick the seconds left; cancel() before it fires stops it
export function delayedSend(fn, ms, { tick = 1000, onTick } = {}) {
  let state = 'waiting', timer, iv, resolve;
  const done = new Promise(r => { resolve = r; });
  const end = Date.now() + ms;
  if (onTick) { onTick(Math.ceil(ms / 1000)); iv = setInterval(() => onTick(Math.max(0, Math.ceil((end - Date.now()) / 1000))), tick); }
  timer = setTimeout(async () => { clearInterval(iv); if (state !== 'waiting') return; state = 'sending'; try { resolve(await fn()); } catch (e) { resolve(Promise.reject(e)); } state = 'done'; }, ms);
  return { done, cancel() { if (state !== 'waiting') return false; state = 'cancelled'; clearTimeout(timer); clearInterval(iv); resolve('cancelled'); return true; }, get state() { return state; } };
}
