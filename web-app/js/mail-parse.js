// Email parsing on the device: RFC 822/MIME messages, mbox streams, threads. No DOM (runs in the import worker).
// Messages are handled as "binary strings" (one char per byte) so every part can be decoded with its own charset.

const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", copy: '©', reg: '®', hellip: '…', mdash: '—', ndash: '–',
  rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', bull: '•', trade: '™', euro: '€', pound: '£', middot: '·', zwnj: '', zwj: '', shy: '' };

export const toBinary = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return s; };
const toBytes = (bin) => { const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i) & 255; return u; };
const isBinary = (s) => !/[^\x00-\xff]/.test(s);

function decodeBytes(bin, charset) {
  const cs = (charset || '').toLowerCase().replace(/^(x-|cp)(?=\d)/, 'windows-').trim();
  const bytes = toBytes(bin);
  if (cs) { try { return new TextDecoder(cs === 'us-ascii' || cs === 'ascii' ? 'utf-8' : cs).decode(bytes); } catch { /* unknown label */ } }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}
const b64bin = (s) => { try { return atob(s.replace(/[^A-Za-z0-9+/=]/g, '').replace(/=+$/, m => m.slice(0, 2))); } catch { try { const t = s.replace(/[^A-Za-z0-9+/]/g, ''); return atob(t.slice(0, t.length - (t.length % 4))); } catch { return ''; } } };
const qpbin = (s, header = false) => (header ? s.replace(/_/g, ' ') : s.replace(/=\r?\n/g, '')).replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

// RFC 2047 encoded words; whitespace between two encoded words is dropped
export function decodeWords(s) {
  if (!s) return '';
  let out = String(s).replace(/(=\?[^?]+\?[BbQq]\?[^?]*\?=)\s+(?==\?[^?]+\?[BbQq]\?[^?]*\?=)/g, '$1');
  out = out.replace(/=\?([^?*]+)(?:\*[^?]*)?\?([BbQq])\?([^?]*)\?=/g, (_, cs, enc, txt) => decodeBytes(enc.toUpperCase() === 'B' ? b64bin(txt) : qpbin(txt, true), cs));
  return out;
}
// raw 8-bit header bytes (often UTF-8) -> text
const hdrText = (v, bin) => decodeWords(bin && /[\x80-\xff]/.test(v) ? decodeBytes(v, 'utf-8') : v).replace(/\s+/g, ' ').trim();

function splitHead(raw) {
  const m = raw.match(/\r?\n\r?\n/);
  return m ? [raw.slice(0, m.index), raw.slice(m.index + m[0].length)] : [raw, ''];
}
function parseHeaders(head) {
  const h = {};
  for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = line.indexOf(':'); if (i <= 0) continue;
    const k = line.slice(0, i).trim().toLowerCase(); (h[k] ||= []).push(line.slice(i + 1).trim());
  }
  return h;
}
function params(v) {
  const [main, ...rest] = splitOutside(v || '', ';');
  const p = {}, cont = {};
  for (const part of rest) {
    const i = part.indexOf('='); if (i < 0) continue;
    let k = part.slice(0, i).trim().toLowerCase(), val = part.slice(i + 1).trim().replace(/^"(.*)"$/s, '$1').replace(/\\(.)/g, '$1');
    const m = k.match(/^(.+?)\*(\d+)?(\*)?$/);
    if (m) { // RFC 2231
      if (m[3] || (!m[2] && k.endsWith('*'))) { const e = val.match(/^([^']*)'[^']*'(.*)$/); val = e ? pct(e[2], e[1]) : pct(val, 'utf-8'); }
      if (m[2] !== undefined) { (cont[m[1]] ||= [])[+m[2]] = val; continue; }
      k = m[1];
    }
    p[k] = val;
  }
  for (const [k, arr] of Object.entries(cont)) p[k] = arr.join('');
  return { value: main.trim().toLowerCase(), ...p };
}
const pct = (s, cs) => decodeBytes(s.replace(/%([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), cs || 'utf-8');
function splitOutside(s, sep) {
  const out = []; let cur = '', q = false, angle = 0;
  for (let i = 0; i < s.length; i++) { const c = s[i];
    if (c === '"' && s[i - 1] !== '\\') q = !q; else if (!q && c === '<') angle++; else if (!q && c === '>') angle = Math.max(0, angle - 1);
    if (c === sep && !q && !angle) { out.push(cur); cur = ''; } else cur += c; }
  out.push(cur); return out;
}

export function parseAddresses(v) {
  if (!v) return [];
  return splitOutside(v, ',').map(a => a.trim()).filter(Boolean).map(a => {
    let m = a.match(/^(.*?)<([^>]+)>/), name = '', addr = '';
    if (m) { name = m[1]; addr = m[2]; } else if ((m = a.match(/^([^\s()]+@[^\s()]+)\s*\((.*)\)$/))) { addr = m[1]; name = m[2]; } else addr = a;
    name = name.trim().replace(/^"(.*)"$/s, '$1').replace(/\\(.)/g, '$1').trim();
    const c = name.match(/^([^,]+),\s*([^,]+)$/); if (c && !/@/.test(name)) name = `${c[2]} ${c[1]}`;
    return { name, addr: addr.trim().toLowerCase() };
  }).filter(x => x.addr.includes('@') || x.name);
}
const ids = (v) => (v || '').match(/<[^<>\s]+>/g)?.map(x => x.slice(1, -1)) || [];

function parseDate(v) {
  if (!v) return '';
  const t = Date.parse(v.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim());
  return isNaN(t) ? '' : new Date(t).toISOString();
}

export function htmlToText(html) {
  return String(html)
    .replace(/<!--[\s\S]*?-->/g, '').replace(/<(head|style|script|title)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<li\b[^>]*>/gi, '\n- ').replace(/<\/(p|div|tr|h[1-6]|li|table|ul|ol|blockquote|section|article|header|footer)>/gi, '\n')
    .replace(/<(td|th)\b[^>]*>/gi, ' ').replace(/<img\b[^>]*alt="([^"]+)"[^>]*>/gi, ' $1 ').replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);?/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, n) => n.toLowerCase() in ENTITIES ? ENTITIES[n.toLowerCase()] : m)
    .replace(/[ \t\u00a0\u200b]+/g, ' ').split('\n').map(l => l.trim()).filter(Boolean).join('\n');
}

// drop quoted replies, forwarded history and signatures, keep what this message actually says
export function stripQuoted(text) {
  const L = String(text || '').replace(/\r/g, '').split('\n'), out = [];
  for (let i = 0; i < L.length; i++) {
    const l = L[i], t = l.trim();
    if (/^-- ?$/.test(l) || /^_{6,}$/.test(t) || /^-{2,}\s*(original message|forwarded message)\s*-{2,}$/i.test(t)) break;
    if (/^On\b.{6,200}\bwrote:$/i.test(t) || (/^On\b.{6,200}$/i.test(t) && /^.{0,80}wrote:$/i.test((L[i + 1] || '').trim()))) break;
    if (/^From:\s.+/i.test(t) && L.slice(i + 1, i + 5).some(x => /^(Sent|Date|To|Subject):\s/i.test(x.trim()))) break;
    if (/^>/.test(t)) continue;
    if (/^Sent from my (iPhone|iPad|Android|phone|mobile)/i.test(t) || /^Get Outlook for /i.test(t)) continue;
    out.push(l.replace(/\s+$/, ''));
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function walk(raw, bin, acc, depth = 0) {
  const [head, body] = splitHead(raw); const h = parseHeaders(head);
  const ct = params(h['content-type']?.[0] || 'text/plain'), cd = params(h['content-disposition']?.[0] || '');
  const enc = (h['content-transfer-encoding']?.[0] || '').toLowerCase().trim();
  const name = hdrText(cd.filename || ct.name || '', bin);
  if (ct.value.startsWith('multipart/') && ct.boundary && depth < 12) {
    const parts = splitParts(body, ct.boundary);
    if (ct.value === 'multipart/alternative') {
      const kids = parts.map(p => { const a = { text: [], html: [], attachments: [] }; walk(p, bin, a, depth + 1); return a; });
      const plain = kids.find(k => k.text.join('').trim()), html = kids.find(k => k.html.join('').trim());
      if (plain) acc.text.push(...plain.text); else if (html) acc.html.push(...html.html);
      for (const k of kids) acc.attachments.push(...k.attachments);
    } else for (const p of parts) walk(p, bin, acc, depth + 1);
    return h;
  }
  const decoded = () => { const b = enc === 'base64' ? b64bin(body) : enc === 'quoted-printable' ? qpbin(body) : body; return bin || enc === 'base64' || enc === 'quoted-printable' ? decodeBytes(b, ct.charset) : b; };
  const attach = cd.value === 'attachment' || (name && !ct.value.startsWith('text/')) || (!ct.value.startsWith('text/') && !ct.value.startsWith('multipart/') && ct.value !== 'message/rfc822');
  if (attach || (cd.value === 'attachment' && name)) { acc.attachments.push({ name: name || ct.value, type: ct.value, size: enc === 'base64' ? Math.round(body.replace(/\s/g, '').length * 0.75) : body.length }); return h; }
  if (ct.value === 'message/rfc822') { const m = parseMessage(body); acc.text.push(`\n[Forwarded: ${m.subject}]\n${m.text}`); return h; }
  if (ct.value === 'text/html') acc.html.push(decoded()); else acc.text.push(decoded());
  return h;
}
function splitParts(body, boundary) {
  const parts = [], lines = body.split(/\r?\n/), b = '--' + boundary; let cur = null;
  for (const l of lines) {
    if (l === b || l.startsWith(b) && l.slice(b.length).trim() === '') { if (cur) parts.push(cur.join('\r\n')); cur = []; continue; }
    if (l.startsWith(b + '--')) { if (cur) parts.push(cur.join('\r\n')); cur = null; break; }
    if (cur) cur.push(l);
  }
  if (cur && cur.length) parts.push(cur.join('\r\n'));
  return parts;
}

export function parseMessage(input) {
  const raw = input instanceof Uint8Array ? toBinary(input) : String(input), bin = isBinary(raw);
  const acc = { text: [], html: [], attachments: [] };
  const h = walk(raw, bin, acc);
  const g = k => h[k]?.[0] || '';
  const text = acc.text.join('\n').trim() || htmlToText(acc.html.join('\n'));
  return {
    messageId: ids(g('message-id'))[0] || '', inReplyTo: ids(g('in-reply-to'))[0] || '', references: ids((h.references || []).join(' ')),
    subject: hdrText(g('subject'), bin), from: parseAddresses(hdrText(g('from'), bin))[0] || { name: '', addr: '' },
    to: parseAddresses(hdrText(g('to'), bin)), cc: parseAddresses(hdrText(g('cc'), bin)), replyTo: parseAddresses(hdrText(g('reply-to'), bin))[0] || null,
    date: parseDate(g('date')), labels: g('x-gmail-labels') ? splitOutside(hdrText(g('x-gmail-labels'), bin), ',').map(x => x.trim().replace(/^"(.*)"$/, '$1')).filter(Boolean) : [],
    listUnsubscribe: !!g('list-unsubscribe'), listId: g('list-id'), precedence: g('precedence').toLowerCase(), autoSubmitted: g('auto-submitted').toLowerCase(),
    text: text.replace(/\r/g, ''), htmlOnly: !acc.text.join('').trim() && !!acc.html.length, attachments: acc.attachments,
  };
}

// ---------- mbox ----------
const FROM_LINE = /^From \S*.*(\d{4}|\d\d:\d\d)/;
async function* iterate(src) {
  if (src && typeof src.getReader === 'function') { const r = src.getReader(); for (;;) { const { done, value } = await r.read(); if (done) return; yield value; } }
  else for await (const c of src) yield c;
}
const finish = (m) => m.replace(/^From [^\n]*\n/, '').replace(/^>(>*From )/gm, '$1').replace(/\r?\n$/, '');
export async function* mboxMessages(byteStream) {
  let buf = '', from = 1, started = false;
  for await (const chunk of iterate(byteStream)) {
    buf += typeof chunk === 'string' ? chunk : toBinary(chunk);
    if (!started) { const s = buf.search(/(^|\n)From /); if (s < 0) { if (buf.length > 4096) throw new Error('This does not look like an mbox mail file (no "From " lines).'); continue; } buf = buf.slice(s && s + 1); started = true; }
    for (;;) {
      const i = buf.indexOf('\nFrom ', from);
      if (i < 0) { from = Math.max(1, buf.length - 6); break; }
      const eol = buf.indexOf('\n', i + 1); if (eol < 0) { from = i; break; }
      if (!FROM_LINE.test(buf.slice(i + 1, eol))) { from = i + 1; continue; }
      yield finish(buf.slice(0, i + 1)); buf = buf.slice(i + 1); from = 1;
    }
  }
  if (started && buf.trim()) yield finish(buf);
  else if (!started && buf.trim()) throw new Error('This does not look like an mbox mail file (no "From " lines).');
}

// ---------- threads ----------
const SKIP_LABELS = /^(trash|chat|bin|deleted items)$/i;
export const baseSubject = (s) => { let t = String(s || '').trim(), p; do { p = t; t = t.replace(/^\s*((re|fw|fwd|aw|sv|antw)(\[\d+\])?\s*:\s*|\[[^\]]{1,30}\]\s*)/i, ''); } while (t !== p); return t.trim(); };
const subjKey = (s) => baseSubject(s).toLowerCase().replace(/\s+/g, ' ');
const addrs = (m) => [m.from, ...m.to, ...m.cc].map(a => a && a.addr).filter(Boolean);

export function threadMessages(msgs, { since = '', maxThreads = 5000, me = [] } = {}) {
  const keep = msgs.filter(m => !m.labels.some(l => SKIP_LABELS.test(l)) && (!since || !m.date || m.date.slice(0, 10) >= since))
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const byId = new Map(), bySubj = new Map(), threads = [];
  for (const m of keep) {
    let t = null;
    for (const r of [m.inReplyTo, ...m.references.slice().reverse()]) if (r && byId.has(r)) { t = byId.get(r); break; }
    const sk = subjKey(m.subject);
    if (!t && sk) {
      const c = bySubj.get(sk), mine = new Set(addrs(m));
      if (c && (!m.date || !c.last || (Date.parse(m.date) - Date.parse(c.last)) < 60 * 864e5) && addrs(c.messages[0]).concat(...c.messages.map(addrs)).some(a => mine.has(a))) t = c;
    }
    if (!t) { t = { key: m.messageId || `${sk}|${m.from.addr}|${m.date}`, messages: [], labels: new Set(), last: '' }; threads.push(t); }
    t.messages.push(m); m.labels.forEach(l => t.labels.add(l)); if (m.date) t.last = m.date;
    if (m.messageId) byId.set(m.messageId, t); if (sk) bySubj.set(sk, t);
  }
  threads.sort((a, b) => (b.last || '').localeCompare(a.last || ''));
  const out = threads.slice(0, maxThreads).map(t => ({ ...t, labels: [...t.labels], subject: baseSubject(t.messages[0].subject) || '(no subject)' }));
  out.dropped = Math.max(0, threads.length - maxThreads);
  void me; return out;
}

const pad = n => String(n).padStart(2, '0');
export const localIso = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const who = a => a ? (a.name ? `${a.name} <${a.addr}>` : a.addr) : '';

const lastInRaw = (raw, isMe) => [...raw].reverse().find(m => !isMe(m.from)) || null;
export function threadDoc(thread, { me = [] } = {}) {
  const mine = new Set(me.map(x => x.toLowerCase())), isMe = a => a && mine.has(a.addr);
  const ms = thread.messages.slice(-20).map(m => ({ from: m.from, to: m.to, cc: m.cc, date: m.date ? localIso(m.date) : '', subject: m.subject,
    text: stripQuoted(m.text).slice(0, 4000), attachments: m.attachments.map(a => a.name), ...(m.messageId ? { messageId: m.messageId, refs: m.references.slice(-10) } : {}) }));
  const raw = thread.messages, first = raw.find(m => !isMe(m.from)) || raw[0], last = ms[ms.length - 1];
  const lastIn = [...ms].reverse().find(m => !isMe(m.from)) || null;
  const people = new Map(); for (const m of raw) for (const a of [m.from, ...m.to, ...m.cc]) if (a?.addr && !people.has(a.addr)) people.set(a.addr, a);
  const bulk = raw.some(m => m.listUnsubscribe || m.listId || /bulk|list|junk/.test(m.precedence));
  const auto = !!lastInRaw(raw, isMe) && ((a => a.autoSubmitted && a.autoSubmitted !== 'no' || /auto_reply/.test(a.precedence))(lastInRaw(raw, isMe)));
  const text = `From: ${who(first.from)}\nTo: ${first.to.map(who).join(', ')}\nSubject: ${thread.subject}\n\n` +
    ms.map(m => `${m.from.name || m.from.addr} (${m.date.replace('T', ' ')}):\n${m.text}${m.attachments.length ? `\n[attachments: ${m.attachments.join(', ')}]` : ''}`).join('\n\n');
  return {
    title: thread.subject, source: 'Email', created: last.date || localIso(thread.last) || '', text, extId: 'mail:' + thread.key, para: 'Resource',
    mail: { key: thread.key, from: first.from, participants: [...people.values()].slice(0, 20), count: raw.length, latest: last, lastIn,
      fromMeLast: isMe(raw[raw.length - 1].from), messages: ms, labels: thread.labels, bulk, auto, listUnsubscribe: raw.some(m => m.listUnsubscribe),
      htmlOnly: raw.every(m => m.htmlOnly), attachments: ms.reduce((n, m) => n + m.attachments.length, 0) },
  };
}
