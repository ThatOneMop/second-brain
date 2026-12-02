// Plugin-style importers. importFiles([{name, bytes|text}]) -> {docs, report}
import { blobSource, isZipSource, listZipBlob, jsonItems, ImportError } from './stream.js';
export { ImportError };
import { isSecretPath, redact } from './secrets.js';
import { parseMessage, mboxMessages, threadMessages, threadDoc } from './mail-parse.js';

export const USER = 'Me';
const td = new TextDecoder();
export const REGISTRY = [];
function importer(name, verified, detect, parse, opts = {}) { REGISTRY.push({ name, verified, detect, parse, ...opts }); }

const base = fn => fn.split(/[\\/!]/).filter(Boolean).pop() || fn;
const stemName = fn => base(fn).replace(/\.[^.]+$/, '');

const localDay = d => isNaN(d) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// any export timestamp (unix seconds/ms, ISO, Mongo {$date}) -> local YYYY-MM-DD
export function ts(v) {
  if (v && typeof v === 'object') v = v.$date?.$numberLong ?? v.$date ?? v.seconds ?? '';
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number' || /^\d+(\.\d+)?$/.test(String(v))) { let n = Number(v); if (n > 1e12) n /= 1000; return localDay(new Date(n * 1000)); }
  const s = String(v);
  if (/^\d{4}-\d\d-\d\d$/.test(s)) return s;
  if (/^\d{4}-\d\d-\d\dT\d/.test(s)) { const d = new Date(s); return isNaN(d) ? s.slice(0, 10) : localDay(d); }
  const d = new Date(s); return isNaN(d) ? '' : localDay(d);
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
// conversations.json: a tree of messages (mapping). Follow current_node back to the root, so edited/regenerated
// branches that were abandoned are left out. Skips hidden system/context messages, tool calls and "thinking".
const CG_SKIP = new Set(['thoughts', 'reasoning_recap', 'user_editable_context', 'model_editable_context', 'system_error', 'tether_browsing_display', 'computer_output', 'super_widget']);
const cleanCg = t => String(t || '').replace(/[\ue200-\ue2ff]cite[\ue200-\ue2ff][^\ue200-\ue2ff]*[\ue200-\ue2ff]/g, '').replace(/[\ue200-\ue2ff]/g, '').replace(/【\d+(?::\d+)?†[^】]*】/g, '');
function cgPart(p) {
  if (typeof p === 'string') return p;
  if (!p || typeof p !== 'object') return '';
  if (p.content_type === 'image_asset_pointer') return '[image]';
  if (p.content_type === 'audio_transcription') return p.text || '';
  if (p.content_type === 'audio_asset_pointer' || p.content_type === 'real_time_user_audio_video_asset_pointer') return '';
  return typeof p.text === 'string' ? p.text : '';
}
export function chatgptChain(conv) {
  const mapping = conv.mapping || {};
  let leaf = conv.current_node && mapping[conv.current_node] ? conv.current_node : null;
  if (!leaf) {   // no current_node: take the newest leaf
    let bt = -1;
    for (const [id, n] of Object.entries(mapping)) if (!(n.children || []).length) { const t = n.message?.create_time || 0; if (t >= bt) { bt = t; leaf = id; } }
  }
  const chain = [], seen = new Set();
  for (let id = leaf; id && mapping[id] && !seen.has(id); id = mapping[id].parent) { seen.add(id); chain.push(mapping[id]); }
  return chain.reverse();
}
export function chatgptTurns(conv) {
  const turns = [];
  for (const n of chatgptChain(conv)) {
    const m = n.message; if (!m) continue;
    const role = m.author?.role || '', meta = m.metadata || {}, c = m.content || {}, ct = c.content_type || 'text';
    if (role !== 'user' && role !== 'assistant') continue;                 // system + tool messages
    if (meta.is_visually_hidden_from_conversation || meta.is_user_system_message || CG_SKIP.has(ct)) continue;
    if (role === 'assistant' && m.recipient && m.recipient !== 'all') continue;   // the AI calling a tool (code, browsing)
    let text = '';
    if (ct === 'text' || ct === 'multimodal_text') text = (c.parts || []).map(cgPart).filter(Boolean).join('\n');
    else if (ct === 'code') text = '```' + (c.language && c.language !== 'unknown' ? c.language : '') + '\n' + (c.text || '') + '\n```';
    else if (ct === 'tether_quote') text = `> ${c.title ? c.title + ': ' : ''}${c.text || ''}`;
    else text = typeof c.text === 'string' ? c.text : (c.parts || []).map(cgPart).join('\n');
    text = cleanCg(text).trim();
    if (text) turns.push([role, text]);
  }
  return turns;
}
importer('ChatGPT', true, (o) => first(o) && 'mapping' in first(o), (o, fn) => o.filter(c => c && typeof c === 'object').map(conv => ({
  title: conv.title || 'ChatGPT chat', source: 'ChatGPT', path: fn, created: ts(conv.create_time), updated: ts(conv.update_time),
  extId: (conv.conversation_id || conv.id) ? 'chatgpt:' + (conv.conversation_id || conv.id) : undefined, text: transcript(chatgptTurns(conv), 'ChatGPT'),
})), { stream: true });

// ---- Claude -----------------------------------------------------------------
function claudeText(m) {
  const blocks = Array.isArray(m.content) ? m.content : [];
  let t = blocks.length ? blocks.map(c => {
    if (!c || typeof c !== 'object') return '';
    if (c.type === 'text') return c.text || '';
    if (c.type === 'tool_use') return `[used ${c.name || 'a tool'}]`;
    return '';   // thinking, tool_result, images
  }).filter(Boolean).join('\n') : '';
  if (!t.trim()) t = m.text || '';
  const att = (m.attachments || []).filter(a => a && (a.extracted_content || a.file_name)).map(a => `📎 ${a.file_name || 'attachment'}${a.extracted_content ? ':\n' + String(a.extracted_content).slice(0, 20000) : ''}`);
  const files = (m.files || m.files_v2 || []).filter(f => f && f.file_name).map(f => `[file: ${f.file_name}]`);
  return [t, ...att, ...files].filter(Boolean).join('\n');
}
importer('Claude', true, (o) => first(o) && 'chat_messages' in first(o), (o, fn) => o.filter(c => c && typeof c === 'object').map(conv => ({
  title: conv.name || 'Claude chat', source: 'Claude', path: fn, created: ts(conv.created_at), updated: ts(conv.updated_at), extId: conv.uuid ? 'claude:' + conv.uuid : undefined,
  text: transcript((conv.chat_messages || []).filter(m => m && typeof m === 'object').map(m => [m.sender || '', claudeText(m)]), 'Claude'),
})), { stream: true });
importer('Claude projects', true, (o) => first(o) && 'docs' in first(o) && ('prompt_template' in first(o) || 'uuid' in first(o)), (o, fn) => o.filter(p => p && typeof p === 'object').map(p => ({
  title: `Claude project: ${p.name || 'Untitled'}`, source: 'Claude', path: fn, created: ts(p.created_at), updated: ts(p.updated_at), extId: p.uuid ? 'claude-project:' + p.uuid : undefined,
  text: [p.description, p.prompt_template && `Project instructions:\n${p.prompt_template}`, ...(p.docs || []).map(d => `📄 ${d.filename || 'doc'}:\n${String(d.content || '').slice(0, 50000)}`)].filter(Boolean).join('\n\n'),
})));

// ---- Gemini (Google Takeout "My Activity" → Gemini Apps, JSON or HTML) — unverified ----
const GEM = /Gemini|Bard/;
const gemPrompt = t => String(t || '').replace(/^(Prompted|Asked|Said|Searched for|Typed)\s+/i, '').trim();
function gemDays(rows, fn) {
  const byDay = {};
  for (const r of rows) { if (!r.prompt && !r.reply) continue; (byDay[r.day] = byDay[r.day] || []).push(['user', r.prompt], ['assistant', r.reply]); }
  return Object.keys(byDay).sort().map(day => ({ title: `Gemini activity ${day || '(no date)'}`, source: 'Gemini', path: fn, created: day, extId: day ? `gemini-day${/html$/i.test(fn) ? '-html' : ''}:${day}` : undefined, text: transcript(byDay[day], 'Gemini') }));
}
importer('Gemini', false, (o) => Array.isArray(o) && o.slice(0, 20).some(x => x && typeof x === 'object' && GEM.test(String(x.header || '') + JSON.stringify(x.products || ''))), (o, fn) =>
  gemDays(o.filter(x => x && typeof x === 'object' && GEM.test(String(x.header || '') + JSON.stringify(x.products || '')) && /^(Prompted|Asked|Said|Typed)\b/i.test(String(x.title || '')) || (x && x.safeHtmlItem))
    .map(x => ({ prompt: gemPrompt(x.title), reply: (x.safeHtmlItem || []).map(h => stripHtml(h && h.html)).join('\n') + ((x.attachedFiles || []).length ? `\n[files: ${x.attachedFiles.join(', ')}]` : ''), day: ts(x.time) })), fn));
const MONTH_DATE = /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{1,2}, \d{4}|\b\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{4}/;
export function geminiHtml(html, fn) {
  const cells = String(html).split(/<div class="outer-cell/).slice(1);
  const rows = [];
  for (const cell of cells) {
    if (!GEM.test(cell.slice(0, 600))) continue;
    const content = [...cell.matchAll(/<div class="content-cell[^"]*"[^>]*>([\s\S]*?)<\/div>(?=\s*<div class="content-cell|\s*<\/div>|\s*<div class="mdl)/g)].map(m => m[1]);
    const main = content[0] || '';
    const pieces = main.split(/<br\s*\/?>/i);
    const prompt = gemPrompt(stripHtml(pieces[0] || ''));
    const dateStr = (stripHtml(main).match(MONTH_DATE) || [])[0] || '';
    const d = dateStr ? new Date(dateStr.replace(/,/g, '')) : null;
    const replyHtml = pieces.slice(2).join('<br>') + content.slice(1).join('\n');
    rows.push({ prompt, reply: stripHtml(replyHtml).replace(MONTH_DATE, '').trim(), day: d && !isNaN(d) ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '' });
  }
  return gemDays(rows, fn);
}

// ---- Grok (grok.com prod-grok-backend.json) — unverified --------------------
const grokTime = v => { if (v && typeof v === 'object') v = v.$date?.$numberLong ?? v.$date ?? v.seconds ?? ''; return typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v; };
function grokList(o) {
  if (o && !Array.isArray(o) && typeof o === 'object') o = o.conversations || o.grok_conversations || [];
  return Array.isArray(o) ? o.filter(c => c && typeof c === 'object' && ('responses' in c || 'conversation' in c)) : [];
}
export function grokTurns(c) {
  let rs = (c.responses || c.messages || []).map(r => (r && r.response) || r || {}).filter(r => typeof r === 'object');
  const t = r => { const v = grokTime(r.create_time || r.createTime || r.created_at); return typeof v === 'number' ? v : Date.parse(v) || 0; };
  rs.sort((a, b) => t(a) - t(b));
  const ids = new Map(rs.filter(r => r._id || r.id).map(r => [r._id || r.id, r]));
  if (ids.size && rs.some(r => r.parent_response_id)) {   // branches: follow the newest reply back to the start
    const parents = new Set(rs.map(r => r.parent_response_id).filter(Boolean));
    const leaves = rs.filter(r => !parents.has(r._id || r.id)); const chain = [], seen = new Set();
    for (let r = leaves[leaves.length - 1]; r && !seen.has(r); r = ids.get(r.parent_response_id)) { seen.add(r); chain.push(r); }
    if (chain.length) rs = chain.reverse();
  }
  return rs.map(r => [/^(human|user)$/i.test(String(r.sender || r.role || '')) ? 'user' : 'assistant', textOf(r.message || r.text || r.content)]);
}
importer('Grok', false, (o, fn) => grokList(o).length > 0 && (!Array.isArray(o) || /grok/i.test(fn)), (o, fn) => grokList(o).map(c => {
  const meta = c.conversation || c;
  return { title: meta.title || 'Grok chat', source: 'Grok', path: fn, created: ts(grokTime(meta.create_time || meta.createTime || meta.created_at)), updated: ts(grokTime(meta.modify_time)),
    extId: meta.id ? 'grok:' + meta.id : undefined, text: transcript(grokTurns(c), 'Grok') };
}), { stream: true, streamKey: 'conversations' });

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
// YAML front matter (Obsidian etc.): use its date/title/tags, keep the rest of the note
export function frontMatter(text) {
  const m = /^---\r?\n([\s\S]{0,4000}?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  for (const l of m[1].split(/\r?\n/)) { const kv = /^([A-Za-z_][\w -]*):\s*(.*)$/.exec(l); if (kv) meta[kv[1].trim().toLowerCase()] = kv[2].trim().replace(/^["']|["']$/g, ''); }
  return { meta, body: text.slice(m[0].length) };
}

export function parseMarkdown(text, fn) {
  const fm = frontMatter(text); text = fm.body;
  const fmDate = ts(fm.meta.date || fm.meta.created || fm.meta.updated || '');
  const heading = (text.match(/^#{1,6}\s+(\S.*)$/m) || [])[1];
  const b = stemName(fn);
  let title = heading ? heading.trim() : b;
  if (!heading && /^(script|description|readme|notes|index|credits|summary)$/i.test(b)) {
    const parts = fn.split(/[\\/!]/).filter(Boolean); title = `${parts[parts.length - 2] || ''} — ${b}`;
  }
  if (fm.meta.title) title = fm.meta.title;
  const source = /perplexity/i.test(fn) ? 'Perplexity' : 'Notes';
  const tags = (fm.meta.tags || '').replace(/^\[|\]$/g, '').split(/[,\s]+/).map(t => t.replace(/^#/, '')).filter(Boolean).slice(0, 10);
  return { title, source, path: fn, created: /^\d{4}-\d\d-\d\d$/.test(fmDate) ? fmDate : '', text, ...(tags.length ? { tags } : {}) };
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
export const SUPPORTED = [...TEXT_EXT, 'json', 'html', 'htm', 'csv', 'js', 'zip', 'mbox', 'eml'];
const ext = fn => (base(fn).match(/\.([^.]+)$/) || [])[1]?.toLowerCase() || '';

export function parseText(text, fn) {
  const e = ext(fn);
  if (e === 'js') return /grok/i.test(base(fn)) && text.trimStart().startsWith('window.YTD') ? xArchiveJs(text, fn) : [];
  if (e === 'json') {
    let o; try { o = JSON.parse(text.replace(/^\ufeff/, '')); } catch (e) {
      if (EXPORT_NAME.test(base(fn)) || /^\s*[\[{]/.test(text)) throw new ImportError(jsonError(e, fn, text));
      return [parseMarkdown(text, fn)];
    }
    for (const imp of REGISTRY) { try { if (imp.detect(o, fn)) return imp.parse(o, fn).map(d => ({ ...d, _importer: imp.name })); } catch (e) { /* next */ } }
    return [];
  }
  if (TEXT_EXT.includes(e)) return [parseMarkdown(text, fn)];
  if (e === 'html' || e === 'htm') { if (/myactivity/i.test(base(fn)) || /class="outer-cell/.test(text.slice(0, 20000)) && GEM.test(text.slice(0, 20000))) { const g = geminiHtml(text, fn); if (g.length) return g; } return [parseHtml(text, fn)]; }
  if (e === 'csv') return csvDocs(text, fn);
  return [];
}

function finish(docs) {
  return docs.map(d => d._restored ? d : { ...d, text: redact(d.text || ''), title: redact(d.title || '') }).filter(d => (d.text || '').trim());
}

// ---- Reading files ----------------------------------------------------------
const STREAM_MIN = 12 * 1024 * 1024;     // JSON bigger than this is read one conversation at a time
const FULL_MAX = 400 * 1024 * 1024;      // other files must fit in memory
const ACCOUNT_FILE = /(^|\/)(users?|account|profile|user_settings|billing|subscriptions?|payments?|devices?|sessions?|prod-mc-auth[\w-]*|auth[\w-]*)\.json$/i;
const EXPORT_NAME = /conversations|grok|myactivity|meta_ai|ai_chats|chat_messages|projects/i;
const mb = n => (n / 1048576).toFixed(n > 1e8 ? 0 : 1) + ' MB';
const shortName = fn => base(fn);

function jsonError(e, fn, text) {
  const pos = +((String(e.message).match(/position (\d+)/) || [])[1] || NaN);
  const where = isNaN(pos) ? '' : ` around character ${pos.toLocaleString('en-AU')}`;
  const cut = text && !/[}\]]\s*$/.test(text.slice(-200));
  return cut ? `${shortName(fn)} ends too early — it was probably only partly downloaded. Download the export again.`
    : `${shortName(fn)} isn't valid JSON${where}. If it came from an export zip, import the whole zip instead of this one file.`;
}
function hintFor(fn, siblings) {
  const n = base(fn).toLowerCase();
  if (n === 'chat.html' && siblings.has('conversations.json')) return 'ChatGPT\'s printable copy — the chats come from conversations.json instead';
  if (n === 'message_feedback.json' || n === 'model_comparisons.json' || n === 'shared_conversations.json') return 'export extra, not chats';
  return '';
}

// files: [{name, blob?: Blob/File, bytes?: Uint8Array, text?: string}]
// onProgress(text, fraction 0..1); opts.onDocs(batch) receives docs as they are found (big imports); otherwise they are returned
export async function importFiles(files, onProgress = () => {}, opts = {}) {
  const docs = [], report = [];
  let totalBytes = files.reduce((a, f) => a + (f.blob?.size ?? f.bytes?.length ?? (f.text || '').length), 0) || 1, doneBytes = 0;
  const frac = (extra = 0) => Math.min(0.99, (doneBytes + extra) / totalBytes);
  const emit = (ds) => { const got = finish(ds); if (opts.onDocs) opts.onDocs(got); else docs.push(...got); return got.length; };
  // email: messages from every file are collected, then threaded together at the end
  const mo = opts.mail || {}, now = mo.now || new Date(), months = mo.sinceMonths ?? 12;
  const since = months ? new Date(now.getFullYear(), now.getMonth() - months, now.getDate()).toISOString().slice(0, 10) : '';
  const mailMsgs = []; let mailOld = 0;
  const keepMsg = (m, name) => {
    if (since && m.date && m.date.slice(0, 10) < since) { mailOld++; return; }
    m.text = redact(m.text.slice(0, 6000)); m.subject = redact(m.subject); m.file = name; mailMsgs.push(m);
  };
  async function mailFile(name, src, kind, weight) {
    const label = shortName(name); let n = 0;
    if (kind === 'eml') { keepMsg(parseMessage(new Uint8Array(await (await src.blob()).arrayBuffer())), name); n = 1; }
    else {
      let read = 0; const counted = (async function* () { const r = (await src.stream()).getReader(); for (;;) { const { done, value } = await r.read(); if (done) return; read += value.length; yield value; } })();
      try {
        for await (const raw of mboxMessages(counted)) {
          keepMsg(parseMessage(raw), name); n++;
          if (n % 200 === 0) { onProgress(`${label}: ${n} emails read (${mb(read)} of ${mb(src.size)})…`, frac(weight * Math.min(1, read / (src.size || 1)))); await new Promise(r => setTimeout(r, 0)); }
        }
      } catch (err) { throw new ImportError(`${label}: ${err.message}`); }
      if (!n) throw new ImportError(`${label} has no emails in it.`);
    }
    doneBytes += weight;
    report.push({ name, found: n, as: 'Email', unit: 'emails' });
  }

  async function one(name, src, depth, siblings = new Set(), weight = src.size) {
    const label = shortName(name);
    if (isSecretPath(name)) { report.push({ name, skipped: 'looks like a secret file' }); return; }
    if (ACCOUNT_FILE.test(name) && depth > 0) { report.push({ name, skipped: 'account details, not chats (left out on purpose)' }); return; }
    const hint = hintFor(name, siblings); if (hint) { report.push({ name, skipped: hint }); return; }
    let e = ext(name);
    if (depth === 0 && !SUPPORTED.includes(e) && src.size > 5) { const head = await (await src.blob()).slice(0, 5).text(); if (head === 'From ') e = 'mbox'; }
    if (e === 'mbox' || e === 'eml') { await mailFile(name, src, e, weight); return; }
    const zip = e === 'zip' || (depth === 0 && !SUPPORTED.includes(e) && await isZipSource(src));
    if (!SUPPORTED.includes(e) && !zip) { report.push({ name, skipped: 'file type not supported' }); return; }
    if (zip) {
      if (depth > 1) { report.push({ name, skipped: 'zip inside a zip inside a zip — unzip it first' }); return; }
      const blob = await src.blob();
      const entries = await listZipBlob(blob);
      const names = new Set(entries.map(en => base(en.name).toLowerCase()));
      const useful = entries.filter(en => !en.name.startsWith('__MACOSX/'));
      const sum = useful.reduce((a, en) => a + en.size, 0) || 1;
      let i = 0;
      for (const en of useful) {
        i++; onProgress(`${label}: ${i}/${useful.length} · ${shortName(en.name)}`, frac());
        const share = weight * en.size / sum;
        try { await one(`${label}!/${en.name}`, { size: en.size, stream: en.stream, text: en.text, blob: en.blob }, depth + 1, names, share); }
        catch (err) { report.push({ name: `${label}!/${en.name}`, skipped: err instanceof ImportError ? err.message : `couldn't read it (${err.message})` }); }
      }
      return;
    }
    if (e === 'json' && src.size > STREAM_MIN) { await streamJson(name, src, weight); return; }
    if (src.size > FULL_MAX) { report.push({ name, skipped: `too big to open in a browser (${mb(src.size)}). Split it, or use the desktop app` }); return; }
    const text = await src.text();
    let got;
    try { got = parseText(text, name); }
    catch (err) { report.push({ name, skipped: err instanceof ImportError ? err.message : err.message }); doneBytes += weight; return; }
    const n = emit(got);
    doneBytes += weight; onProgress(`${label}: ${n} notes`, frac());
    if (!n && e === 'json') report.push({ name, skipped: 'no chats or notes found in it' });
    else report.push({ name, found: n, as: got[0]?.source || '-' });
  }

  async function streamJson(name, src, weight) {
    const label = shortName(name);
    let imp = null, batch = [], found = 0, singles = {}, firstKey;
    const flush = () => { if (!batch.length) return; const shaped = imp.streamKey ? { [imp.streamKey]: batch } : batch; found += emit(imp.parse(shaped, name).map(d => ({ ...d, _importer: imp.name }))); batch = []; };
    for await (const { key, value, single } of jsonItems(await src.stream(), chars => onProgress(`${label}: reading ${mb(chars)} of ${mb(src.size)}…`, frac(weight * Math.min(1, chars / src.size))))) {
      if (single) { singles[key] = value; continue; }
      if (!imp) {
        firstKey = key;
        const sample = key === null ? [value] : { ...singles, [key]: [value] };
        imp = REGISTRY.find(r => { try { return r.stream && r.detect(sample, name); } catch { return false; } });
        if (!imp) throw new ImportError(`${label} is a big JSON file the app doesn't recognise as a chat export. If it's from an export zip, import the whole zip.`);
        if (imp.streamKey && key !== imp.streamKey) { imp = null; continue; }
      }
      if (imp.streamKey ? key !== imp.streamKey : key !== firstKey) continue;
      batch.push(value);
      if (batch.length >= 50) { flush(); await new Promise(r => setTimeout(r, 0)); }
    }
    if (imp) flush();
    doneBytes += weight;
    report.push(found ? { name, found, as: imp?.name || '-' } : { name, skipped: 'no chats found in it' });
  }

  for (const f of files) {
    const blob = f.blob || new Blob([f.bytes || new TextEncoder().encode(f.text || '')]);
    try { await one(f.name, blobSource(blob), 0); }
    catch (err) { report.push({ name: f.name, skipped: err instanceof ImportError ? err.message : `couldn't read it (${err.message})` }); }
  }
  if (mailMsgs.length || mailOld) {
    const me = new Set((mo.me || []).map(x => x.toLowerCase()));
    for (const m of mailMsgs) if (m.labels.some(l => /^sent( mail| items)?$/i.test(l)) && m.from.addr) me.add(m.from.addr);
    const threads = threadMessages(mailMsgs, { maxThreads: mo.maxThreads || 5000 });
    const got = emit(threads.map(t => { const d = threadDoc(t, { me: [...me] }); d.mail.me = [...me]; return d; }));
    report.push({ name: 'Email', found: got, as: 'Email', unit: 'threads' });
    if (mailOld) report.push({ name: 'Email', skipped: `${mailOld} emails older than ${months} months left out (change it in Settings → Email)` });
    if (threads.dropped) report.push({ name: 'Email', skipped: `${threads.dropped} older threads left out — only the newest ${mo.maxThreads || 5000} are kept` });
  }
  onProgress('Done', 1);
  return { docs, report };
}

export function platforms() {
  return [...REGISTRY.filter(r => !['Generic JSON', 'Second Brain backup'].includes(r.name)).map(r => ({ name: r.name, verified: r.verified })),
    { name: 'Grok on X (X archive grok-chat-item.js)', verified: false }, { name: 'Copilot (CSV)', verified: false }, { name: 'Perplexity (Markdown)', verified: false },
    { name: 'Any Markdown / text / HTML / CSV / JSON', verified: true }];
}
