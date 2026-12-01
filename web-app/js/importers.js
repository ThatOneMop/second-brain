// Plugin-style importers. importFiles([{name, bytes|text}]) -> {docs, report}
import { isZip, listZip } from './zip.js';
import { isSecretPath, redact } from './secrets.js';

export const USER = 'Me';
const td = new TextDecoder();
export const REGISTRY = [];
function importer(name, verified, detect, parse) { REGISTRY.push({ name, verified, detect, parse }); }

const base = fn => fn.split(/[\\/!]/).filter(Boolean).pop() || fn;
const stemName = fn => base(fn).replace(/\.[^.]+$/, '');

export function ts(v) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number' || /^\d+(\.\d+)?$/.test(String(v))) {
    let n = Number(v); if (n > 1e12) n /= 1000;
    const d = new Date(n * 1000); return isNaN(d) ? '' : d.toISOString().slice(0, 10);
  }
  return String(v).slice(0, 10);
}

const ASSISTANT_ROLES = new Set(['assistant', 'model', 'bot', 'ai', 'chatbot', 'copilot', 'grok', 'gemini', 'agent']);
export function transcript(turns, assistant) {
  return turns.map(([role, text]) => {
    text = (text || '').trim(); if (!text) return null;
    const r = (role || '').toLowerCase();
    const who = ['user', 'human', 'you', 'me'].includes(r) ? USER : (ASSISTANT_ROLES.has(r) || !r ? assistant : role.charAt(0).toUpperCase() + role.slice(1));
    return `${who}: ${text}`;
  }).filter(Boolean).join('\n\n');
}

export function textOf(c) {
  if (c == null) return '';
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map(textOf).filter(Boolean).join('\n');
  if (typeof c === 'object') for (const k of ['parts', 'text', 'content', 'message', 'body', 'value']) if (k in c) return textOf(c[k]);
  return '';
}

export function stripHtml(html) {
  let s = String(html || '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ');
  s = s.replace(/<(br|p|div|li|tr|h[1-6])\b[^>]*>/gi, '\n').replace(/<\/(p|div|li|tr)>/gi, '\n').replace(/<[^>]+>/g, '');
  s = s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
       .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n));
  return s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const first = (o) => (Array.isArray(o) && o.length && typeof o[0] === 'object' && o[0]) ? o[0] : null;

// ---- Second Brain backup (restore) -----------------------------------------
importer('Second Brain backup', true,
  (o) => o && typeof o === 'object' && !Array.isArray(o) && o.format === 'second-brain-backup',
  (o) => (o.docs || []).map(d => ({ ...d, _restored: true })));

// ---- ChatGPT ----------------------------------------------------------------
importer('ChatGPT', true, (o) => first(o) && 'mapping' in first(o), (o, fn) => o.map(conv => {
  const mapping = conv.mapping || {};
  let node = conv.current_node, chain = [], seen = new Set();
  while (node && mapping[node] && !seen.has(node)) { seen.add(node); chain.push(mapping[node]); node = mapping[node].parent; }
  chain = chain.length ? chain.reverse() : Object.values(mapping);
  const turns = [];
  for (const n of chain) {
    const m = n.message || {}; const role = (m.author || {}).role || '';
    if (role !== 'user' && role !== 'assistant') continue;
    const c = m.content || {};
    const parts = c.parts || (c.text ? [c.text] : []);
    turns.push([role, parts.filter(p => typeof p === 'string').join('\n')]);
  }
  return { title: conv.title || 'ChatGPT chat', source: 'ChatGPT', path: fn, created: ts(conv.create_time), text: transcript(turns, 'ChatGPT') };
}));

// ---- Claude -----------------------------------------------------------------
importer('Claude', true, (o) => first(o) && 'chat_messages' in first(o), (o, fn) => o.map(conv => ({
  title: conv.name || 'Claude chat', source: 'Claude', path: fn, created: ts(conv.created_at),
  text: transcript((conv.chat_messages || []).map(m => [m.sender || '', m.text || textOf((m.content || []).filter(c => c && c.type === 'text'))]), 'Claude'),
})));

// ---- Gemini (Google Takeout My Activity JSON) — unverified ------------------
importer('Gemini', false, (o) => Array.isArray(o) && o.slice(0, 20).some(x => x && typeof x === 'object' && /Gemini/.test(String(x.header || '') + JSON.stringify(x.products || ''))), (o, fn) => {
  const byDay = {};
  for (const x of o) {
    if (!x || typeof x !== 'object') continue;
    const prompt = String(x.title || '').replace(/^(Prompted|Asked)\s+/, '');
    const reply = (x.safeHtmlItem || []).map(h => stripHtml(h && h.html)).join('\n');
    const day = ts(x.time);
    (byDay[day] = byDay[day] || []).push(['user', prompt], ['assistant', reply]);
  }
  return Object.keys(byDay).sort().map(day => ({ title: `Gemini activity ${day}`, source: 'Gemini', path: fn, created: day, text: transcript(byDay[day], 'Gemini') }));
});

// ---- Grok (grok.com prod-grok-backend.json) — unverified --------------------
function grokList(o) {
  if (o && !Array.isArray(o) && typeof o === 'object') o = o.conversations || o.grok_conversations || [];
  return Array.isArray(o) ? o.filter(c => c && typeof c === 'object' && ('responses' in c || 'conversation' in c)) : [];
}
importer('Grok', false, (o, fn) => grokList(o).length > 0 && (!Array.isArray(o) || /grok/i.test(fn)), (o, fn) => grokList(o).map(c => {
  const meta = c.conversation || c;
  const turns = (c.responses || c.messages || []).map(r => { r = (r && r.response) || r || {}; return [String(r.sender || r.role || ''), textOf(r.message || r.text || r.content)]; });
  return { title: meta.title || 'Grok chat', source: 'Grok', path: fn, created: ts(meta.create_time || meta.createTime || meta.created_at), text: transcript(turns, 'Grok') };
}));

// ---- Meta AI (Download Your Information) — unverified -----------------------
importer('Meta AI', false, (o, fn) => /meta_ai|ai_chats|meta-ai/i.test(fn) && o && typeof o === 'object', (o, fn) => {
  const convs = Array.isArray(o) ? o : (Object.values(o).find(Array.isArray) || []);
  return convs.filter(c => c && typeof c === 'object').map((c, i) => ({
    title: c.title || `Meta AI chat ${i + 1}`, source: 'Meta AI', path: fn, created: ts(c.timestamp || c.created_at),
    text: transcript((c.messages || c.conversation || []).filter(m => m && typeof m === 'object').map(m => [String(m.sender_name || m.author || m.role || ''), textOf(m.content || m.text)]), 'Meta AI'),
  }));
});

// ---- Grok Bot / agent session exports ---------------------------------------
importer('Grok Bot agent', true, (o) => o && !Array.isArray(o) && Array.isArray(o.messages) && (!o.messages.length || typeof o.messages[0] === 'object'), (o, fn) => {
  const src = (o.source && typeof o.source === 'object') ? o.source : {};
  const agent = src.agent || o.agent || o.title || stemName(fn);
  return [{ title: `${agent} chat log (${base(fn)})`, source: `Agent: ${agent}`, path: fn, created: ts(o.created || src.date),
    text: transcript(o.messages.map(m => [m.role || m.sender || '', textOf(m.text || m.content)]), agent) }];
});

// ---- Generic JSON -----------------------------------------------------------
function* walk(o, d = 0) {
  if (d > 12) return;
  if (typeof o === 'string') { if (o.length > 2 && !/^[0-9a-f\-]{16,}$/.test(o)) yield o; }
  else if (Array.isArray(o)) for (const v of o) yield* walk(v, d + 1);
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string' && v.length < 200 && ['title', 'name', 'status', 'category'].includes(k.toLowerCase())) yield `${k}: ${v}`;
    else yield* walk(v, d + 1);
  }
}
importer('Generic JSON', true, (o) => o != null, (o, fn) => {
  const f = first(o);
  if (f) {
    const key = ['messages', 'chat_messages', 'turns', 'conversation'].find(k => k in f);
    if (key) return o.map((c, i) => ({ title: c.title || c.name || `Chat ${i + 1}`, source: 'Chat export', path: fn, created: ts(c.created_at || c.create_time),
      text: transcript((c[key] || []).filter(m => m && typeof m === 'object').map(m => [String(m.role || m.sender || m.author || ''), textOf(m.content || m.text)]), 'AI') }));
  }
  return [{ title: base(fn), source: 'JSON file', path: fn, created: '', text: [...walk(o)].join('\n') }];
});

// ---- Text-ish files ---------------------------------------------------------
export function parseMarkdown(text, fn) {
  const heading = (text.match(/^#{1,6}\s+(\S.*)$/m) || [])[1];
  const b = stemName(fn);
  let title = heading ? heading.trim() : b;
  if (!heading && /^(script|description|readme|notes|index|credits|summary)$/i.test(b)) {
    const parts = fn.split(/[\\/!]/).filter(Boolean); title = `${parts[parts.length - 2] || ''} — ${b}`;
  }
  const source = /perplexity/i.test(fn) ? 'Perplexity' : 'Notes';
  return { title, source, path: fn, created: '', text };
}

export function parseHtml(text, fn) {
  const body = stripHtml(text);
  const source = /gemini/i.test(fn) || /gemini apps/i.test(body.slice(0, 3000)) ? 'Gemini' : /copilot/i.test(fn) ? 'Copilot' : /perplexity/i.test(fn) ? 'Perplexity' : /chatgpt|chat\.html/i.test(fn) ? 'ChatGPT' : 'Web page';
  const t = (text.match(/<title>([\s\S]*?)<\/title>/i) || [])[1];
  return { title: (t && stripHtml(t).trim()) || base(fn), source, path: fn, created: '', text: body };
}

export function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  const head = (rows.shift() || []).map(h => h.trim());
  return rows.filter(r => r.some(x => x.trim())).map(r => Object.fromEntries(head.map((h, i) => [h, r[i] || ''])));
}

function csvDocs(text, fn) {
  const rows = parseCsv(text);
  if (!rows.length) return [];
  const cols = {}; for (const c of Object.keys(rows[0])) if (c) cols[c.toLowerCase()] = c;
  const find = (pred) => { const k = Object.keys(cols).find(pred); return k ? cols[k] : null; };
  const conv = find(c => c.includes('conversation') || c.includes('thread'));
  const msg = find(c => ['message', 'text', 'content', 'prompt', 'body'].includes(c));
  const role = find(c => ['author', 'role', 'sender', 'speaker', 'from'].includes(c));
  const pc = find(c => ['prompt', 'question', 'user message', 'request'].includes(c));
  const rc = find(c => ['response', 'answer', 'ai response', 'copilot response', 'reply'].includes(c));
  const src = /copilot/i.test(fn) ? 'Copilot' : 'Chat export';
  const group = (fnTurns) => { const g = {}; for (const r of rows) { const k = conv ? r[conv] || 'Chat' : 'Chat'; (g[k] = g[k] || []).push(...fnTurns(r)); } return g; };
  let g = null;
  if (pc && rc) g = group(r => [['user', r[pc]], ['assistant', r[rc]]]);
  else if (msg && (role || src === 'Copilot')) g = group(r => [[role ? r[role] : '', r[msg]]]);
  if (g) return Object.entries(g).map(([k, v]) => ({ title: `${src}: ${k}`.slice(0, 120), source: src, path: fn, created: '', text: transcript(v, src) }));
  return [{ title: base(fn), source: 'Spreadsheet', path: fn, created: '', text: rows.map(r => Object.entries(r).filter(([k, v]) => k && v).map(([k, v]) => `${k}: ${v}`).join(' | ')).join('\n') }];
}

function xArchiveJs(text, fn) {
  let o; try { o = JSON.parse(text.slice(text.indexOf('=') + 1).trim().replace(/;$/, '')); } catch { return []; }
  const chats = {};
  for (const it of o) {
    if (!it || typeof it !== 'object') continue;
    const vals = Object.values(it); const m = vals.length === 1 && typeof vals[0] === 'object' ? vals[0] : it;
    const id = String(m.chatId || m.conversationId || 'chat');
    (chats[id] = chats[id] || []).push([String(m.sender || m.role || ''), textOf(m.message || m.text), m.createdAt || '']);
  }
  return Object.entries(chats).map(([id, t]) => {
    t.sort((a, b) => String(a[2]).localeCompare(String(b[2])));
    return { title: `Grok on X chat ${id.slice(-6)}`, source: 'Grok', path: fn, created: ts(t[0][2]), text: transcript(t.map(x => [/^(user|human)$/i.test(x[0]) ? 'user' : 'assistant', x[1]]), 'Grok') };
  });
}

export const TEXT_EXT = ['md', 'markdown', 'txt', 'org', 'rst'];
export const SUPPORTED = [...TEXT_EXT, 'json', 'html', 'htm', 'csv', 'js', 'zip'];
const ext = fn => (base(fn).match(/\.([^.]+)$/) || [])[1]?.toLowerCase() || '';

export function parseText(text, fn) {
  const e = ext(fn);
  if (e === 'js') return /grok/i.test(base(fn)) && text.trimStart().startsWith('window.YTD') ? xArchiveJs(text, fn) : [];
  if (e === 'json') {
    let o; try { o = JSON.parse(text); } catch { return [parseMarkdown(text, fn)]; }
    for (const imp of REGISTRY) { try { if (imp.detect(o, fn)) return imp.parse(o, fn).map(d => ({ ...d, _importer: imp.name })); } catch (e) { /* next */ } }
    return [];
  }
  if (TEXT_EXT.includes(e)) return [parseMarkdown(text, fn)];
  if (e === 'html' || e === 'htm') return [parseHtml(text, fn)];
  if (e === 'csv') return csvDocs(text, fn);
  return [];
}

function finish(docs) {
  return docs.map(d => d._restored ? d : { ...d, text: redact(d.text || ''), title: redact(d.title || '') }).filter(d => (d.text || '').trim());
}

const MAX = 80 * 1024 * 1024;
// files: [{name, bytes?: Uint8Array, text?: string}]
export async function importFiles(files, onProgress = () => {}) {
  const docs = [], report = [];
  async function one(name, bytes, depth) {
    if (isSecretPath(name)) { report.push({ name, skipped: 'looks like a secret file' }); return; }
    const e = ext(name);
    if (!SUPPORTED.includes(e)) { report.push({ name, skipped: 'file type not supported' }); return; }
    if (bytes.length > MAX) { report.push({ name, skipped: 'too big (over 80 MB)' }); return; }
    if (e === 'zip' || isZip(bytes)) {
      if (depth > 1) return;
      let entries;
      try { entries = listZip(bytes); } catch (err) { report.push({ name, skipped: err.message }); return; }
      let i = 0;
      for (const en of entries) {
        i++; onProgress(`${base(name)}: ${i}/${entries.length}`);
        const label = `${base(name)}!/${en.name}`;
        if (isSecretPath(en.name) || !SUPPORTED.includes(ext(en.name))) continue;
        try { await one(label, await en.read(), depth + 1); } catch (err) { report.push({ name: label, skipped: err.message }); }
      }
      return;
    }
    const got = finish(parseText(td.decode(bytes), name));
    docs.push(...got);
    report.push({ name, found: got.length, as: got[0]?.source || '-' });
  }
  for (const f of files) {
    const bytes = f.bytes || new TextEncoder().encode(f.text || '');
    await one(f.name, bytes, 0);
  }
  return { docs, report };
}

export function platforms() {
  return [...REGISTRY.filter(r => !['Generic JSON', 'Second Brain backup'].includes(r.name)).map(r => ({ name: r.name, verified: r.verified })),
    { name: 'Grok on X (X archive grok-chat-item.js)', verified: false }, { name: 'Copilot (CSV)', verified: false }, { name: 'Perplexity (Markdown)', verified: false },
    { name: 'Any Markdown / text / HTML / CSV / JSON', verified: true }];
}
