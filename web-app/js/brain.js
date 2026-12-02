// The Chief of Staff: offline answers (BM25 + extractive + intents) and optional AI with sources.
import { terms, sentences, stem, cleanMd, tokens } from './text.js';
import { SYN } from './search.js';
import { classify, BASE_AREAS } from './areas.js';
import { cosine } from './embed.js';

const INTENTS = [
  [/\b(next|todo|to do|should i|need to|plan)\b/i, /\b(TODO|next|need to|should|to do)\b/i],
  [/\b(decide|decided|decision|rule|agree)/i, /\b(Decision|Decided|Rule|approved|agreed|keep|never|always)\b/i],
  [/\b(status|progress|done|up to)\b/i, /\b(status|built|pass|done|complete|working|not yet|blocked|next)\b/i],
  [/\b(when|date|upcoming)\b/i, /\b(\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)|20\d\d)/i],
];
export const TASK_Q = /\b(do next|to do|todo|to-do|tasks?|open jobs|need to do)\b/i;
const GENERIC = new Set(['next', 'todo', 'task', 'should', 'need', 'list', 'open', 'job', 'today', 'now', 'doing', 'thing', 'stuff']);
export const WHO_Q = /^\s*(?:who|what)\s*(?:'s|is|are|was|were|does|do)\s+(?:a |an |the |my )?(.+?)(?:\s+do|\s+for me|\s+mean)?\s*\??\s*$/i;
export const UPCOMING_Q = /\b(coming up|upcoming|what'?s on|this week|next week|this month|calendar|my schedule|dates?)\b/i;
export const SUMMARY_Q = /^\s*(?:summar(?:y|ise|ize)|overview|tell me (?:everything )?about|everything about|catch me up on)\s*(?:of|on|about)?\s*(?:my |the )?(.+?)\s*\??$/i;

function weights(q, index) {
  const out = new Map();
  for (const t of new Set(terms(q))) {
    const forms = [t, ...(SYN[t] || [])];
    if (index && !index.df.has(t)) {   // a word no note uses: score it by the words it stands for, or ignore it
      const known = forms.filter(f => index.df.has(f));
      if (!known.length) continue;
      out.set(t, { idf: Math.max(...known.map(f => index.idf(f)), 0.2), forms: [t, ...known] }); continue;
    }
    out.set(t, { idf: index ? Math.max(index.idf(t), 0.2) : 1, forms });
  }
  return out;
}

export function scoreSentence(s, wts, boosts = []) {
  const st = new Set(terms(s));
  let sc = 0, covered = 0;
  for (const [, { idf, forms }] of wts) {
    if (st.has(forms[0])) { sc += idf; covered++; }
    else if (forms.slice(1).some(f => st.has(f))) { sc += idf * 0.5; covered++; }
  }
  if (!covered) return 0;
  if (covered === wts.size && wts.size > 1) sc *= 1.6;
  for (const rx of boosts) if (rx.test(s)) sc += 1.5;
  return sc;
}

const cite = (hits) => hits.map((h, i) => ({ n: i + 1, id: h.id, title: h.title, source: h.source, area: h.area, snippet: (h.body || h.text || '').slice(0, 280) }));
const SPEAKER = /^(?:[A-Z][\w ]{0,24}:\s+)+(?:Example:\s*)?/;
export let SENT_COS = 0.3, SENT_W = 3;
export const tuneSentences = (c, w) => { SENT_COS = c; SENT_W = w; };
const NONE = "I couldn't find anything about that in your second brain yet. Try importing more data, or use different words.";

export function extractive(question, hits, index, areas = BASE_AREAS, maxSents = 6, owner = '') {
  if (!hits.length) return { answer: NONE, used: [] };
  const wts = weights(question, index);
  const total = [...wts.values()].reduce((a, b) => a + b.idf, 0) || 1;
  const boosts = INTENTS.filter(([a]) => a.test(question)).map(([, b]) => b);
  const qArea = classify(question, '', areas);
  const qv = index?.emb ? index.emb.encode(question) : null;
  const scored = [];
  hits.forEach((h, i) => { let carry = 0, left = 0; sentences(h.body).forEach((s, j) => {
    const ask = /\?\s*$/.test(s) || /^(me|user|question|q)\s*:/i.test(s);
    if (!ask && s.split(/\s+/).length < (qv ? 4 : 6)) return;
    let sc = scoreSentence(s, wts, boosts);
    if (qv) sc += total * Math.max(0, cosine(qv, index.emb.encode(s.replace(SPEAKER, ''))) - SENT_COS) * SENT_W;   // meaning, not just shared words
    if (ask) { if (sc >= 0.4 * total) { carry = sc; left = 2; } return; }   // your own questions are not answers, but the reply after a matching question is
    if (left > 0) { sc = Math.max(sc, carry * (left === 2 ? 0.9 : 0.6)); left--; }
    if (sc < 0.4 * total) return;
    if (qArea !== 'Other' && (h.area === qArea || classify(s, '', areas) === qArea)) sc *= 1.35;
    if (/\b(my|i|me)\b/i.test(question) && (owner && new RegExp(`\\b${owner}\\b`, 'i').test(s) || /^(my|i|i'm|i am)\b/i.test(s))) sc += 1.5;
    scored.push([sc - i * 0.25 - j * 0.01, i, s]);
  }); });
  scored.sort((a, b) => b[0] - a[0]);
  const picked = [], seen = new Set();
  for (const [, i, s] of scored) {
    const key = s.toLowerCase().replace(/\W+/g, '').slice(0, 50);
    if (seen.has(key)) continue; seen.add(key); picked.push([i, s]);
    if (picked.length >= maxSents) break;
  }
  if (!picked.length) return { answer: 'I found notes that might be related (see sources), but nothing that answers it directly.', used: [0, 1, 2].filter(i => i < hits.length) };
  const order = []; for (const [i] of picked) if (!order.includes(i)) order.push(i);
  return { answer: "Here's what your notes say:\n" + picked.map(([i, s]) => `- ${s} [${order.indexOf(i) + 1}]`).join('\n'), used: order };
}

const CHAT_SRC = /^(Agent:|ChatGPT|Claude|Gemini|Grok|Copilot|Meta AI|Perplexity|Chat export)/;

// "Who is Rory?" / "What is Rocket Kart?"
export function whoIs(entity, index, areas) {
  const ent = entity.trim().replace(/[?.!]+$/, '');
  const et = terms(ent);
  if (!et.length || et.length > 5) return null;
  const hits = index.search(ent, 25, { keywordsOnly: true });   // a name is a keyword job: meaning-search can push the defining line out
  const low = ent.toLowerCase();
  const esc = low.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const def = new RegExp(`^(?:the |my )?${esc}(?:'s)?\\s*(?:\\(([^)]*)\\))?\\s*(?:is|are|was|=|—|–|-|handles|helps|does|runs)\\s`, 'i');
  const colonDef = new RegExp(`^(?:the |my )?${esc}\\s*(?:\\([^)]*\\))?\\s*:\\s`, 'i');
  const mention = new RegExp(`\\b${esc}\\b`, 'i');
  const scored = [];
  hits.forEach((h, i) => sentences(h.body).forEach(s => {
    if (!mention.test(s) || s.split(/\s+/).length < 5) return;
    let sc = 1;
    const chat = CHAT_SRC.test(h.source || '');
    if (def.test(s) || (!chat && colonDef.test(s))) sc += 6;
    else if (!chat && new RegExp(`^(?:the |my )?${esc}\\s*\\([^)]{8,}\\)\\s*$`, 'i').test(s)) sc += 5;
    if (new RegExp(`\\b${esc}\\s+(?:is|are|was|handles|helps)\\b`, 'i').test(s)) sc += 3;
    if (/^[A-Z][\w ]{0,30}:\s/.test(s) && !def.test(s) && (chat || !colonDef.test(s))) sc -= 2.5;   // chat lines like "Rory: Love it"
    scored.push([sc - i * 0.05, i, s]);
  }));
  scored.sort((a, b) => b[0] - a[0]);
  if (!scored.length || scored[0][0] < 3) return null;
  const picked = [], seen = new Set();
  for (const [sc, i, s] of scored) {
    if (sc < 2) break;
    const k = s.toLowerCase().slice(0, 50); if (seen.has(k)) continue; seen.add(k); picked.push([i, s]);
    if (picked.length >= 5) break;
  }
  const order = []; for (const [i] of picked) if (!order.includes(i)) order.push(i);
  return { answer: `About **${ent}**:\n` + picked.map(([i, s]) => `- ${s} [${order.indexOf(i) + 1}]`).join('\n'), citations: cite(order.map(i => hits[i])) };
}

export function taskAnswer(question, brief, docsById, area) {
  const topic = terms(question).filter(t => !GENERIC.has(t) && !['do', 'need'].includes(t));
  let items = brief.tasks;
  if (area) items = items.filter(t => t.area === area);
  if (topic.length) items = items.filter(t => { const s = new Set(terms(t.text + ' ' + t.title + ' ' + t.section)); return topic.some(w => s.has(w)); });
  if (!items.length) return null;
  const order = [], lines = [];
  for (const t of items.slice(0, 10)) { if (!order.includes(t.id)) order.push(t.id); lines.push(`- ${t.text}${t.due && t.when ? ` (${t.bucket === 'overdue' ? 'overdue — ' : ''}${t.when})` : ''} [${order.indexOf(t.id) + 1}]`); }
  const cites = order.map((id, n) => { const d = docsById.get(id); return { n: n + 1, id, title: d.title, source: d.source, area: d.area, snippet: d.text.slice(0, 280) }; });
  return { answer: `Your open tasks${topic.length ? '' : ''}:\n` + lines.join('\n'), citations: cites };
}

export function upcomingAnswer(question, brief, docsById) {
  const topic = terms(question).filter(t => !['come', 'coming', 'upcom', 'week', 'month', 'calendar', 'schedul', 'date', 'next', 'race', 'event', 'meet', 'important', 'big', 'thing'].includes(t));
  let items = brief.upcoming;
  if (topic.length) items = items.filter(t => { const s = new Set(terms(t.text + ' ' + t.title + ' ' + t.section)); return topic.some(w => s.has(w)); });
  if (!items.length) return null;
  const order = [], lines = [];
  for (const t of items.slice(0, 10)) { if (!order.includes(t.id)) order.push(t.id); lines.push(`- **${t.date}** — ${t.text} [${order.indexOf(t.id) + 1}]`); }
  return { answer: 'Coming up:\n' + lines.join('\n'), citations: order.map((id, n) => { const d = docsById.get(id); return { n: n + 1, id, title: d.title, source: d.source, area: d.area, snippet: d.text.slice(0, 280) }; }) };
}

export function areaSummary(area, docs, brief, index) {
  const ds = docs.filter(d => d.area === area);
  if (!ds.length) return null;
  const src = {}; for (const d of ds) src[d.source] = (src[d.source] || 0) + 1;
  const tf = new Map();
  for (const d of ds) for (const t of new Set(terms(d.title + ' ' + d.text.slice(0, 4000)))) tf.set(t, (tf.get(t) || 0) + 1);
  const raw = new Map(); for (const d of ds) for (const w of tokens(d.title + ' ' + d.text.slice(0, 4000))) { const s = stem(w); if (!raw.has(s) || w.length < raw.get(s).length) raw.set(s, w); }
  const key = [...tf.entries()].filter(([t, n]) => n >= 2 && t.length > 3 && !/^\d+$/.test(t)).map(([t, n]) => [t, n * (index ? index.idf(t) : 1)])
    .sort((a, b) => b[1] - a[1]).slice(0, 10).map(([t]) => raw.get(t) || t);
  const points = keyPoints(ds, index, 3);
  const tasks = brief.tasks.filter(t => t.area === area).slice(0, 5);
  const decs = brief.decisions.filter(t => t.area === area).slice(0, 3);
  const ups = brief.upcoming.filter(t => t.area === area).slice(0, 3);
  const recent = [...ds].sort((a, b) => (b.created || b.added || '').localeCompare(a.created || a.added || '')).slice(0, 4);
  const order = []; const ref = id => { if (!order.includes(id)) order.push(id); return `[${order.indexOf(id) + 1}]`; };
  let out = `**${area}** — ${ds.length} notes (${Object.entries(src).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${v} ${k}`).join(', ')}).\nKey topics: ${key.join(', ') || '—'}.`;
  if (points.length) out += '\n\n**Key points**\n' + points.map(p => `- ${p.s} ${ref(p.id)}`).join('\n');
  if (tasks.length) out += '\n\n**Open tasks**\n' + tasks.map(t => `- ${t.text} ${ref(t.id)}`).join('\n');
  if (ups.length) out += '\n\n**Coming up**\n' + ups.map(t => `- ${t.date}: ${t.text} ${ref(t.id)}`).join('\n');
  if (decs.length) out += '\n\n**Decisions & rules**\n' + decs.map(t => `- ${t.text} ${ref(t.id)}`).join('\n');
  out += '\n\n**Latest notes**\n' + recent.map(d => `- ${d.title} ${ref(d.id)}`).join('\n');
  const byId = new Map(docs.map(d => [d.id, d]));
  return { answer: out, citations: order.map((id, n) => { const d = byId.get(id); return { n: n + 1, id, title: d.title, source: d.source, area: d.area, snippet: d.text.slice(0, 280) }; }) };
}

// The sentences that best represent a group of notes: closest to the group's TF-IDF centre.
export function keyPoints(ds, index, n = 3) {
  const centre = new Map(), cands = [];
  for (const d of ds) for (const s of sentences(d.text.slice(0, 6000))) {
    const w = s.split(/\s+/).length;
    if (w < 7 || w > 45 || /\?\s*$/.test(s) || /^[A-Z][\w ]{0,30}:\s/.test(s) && /^(me|user|assistant|chatgpt|claude|gemini|grok|copilot)\b/i.test(s)) continue;
    const ts = [...new Set(terms(s))]; cands.push({ s: s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[\[\]]/g, ''), id: d.id, ts, w: /^(Notes|Grok Bot)/.test(d.source) ? 1.2 : /^(Agent|ChatGPT|Claude|Gemini|Grok|Copilot|Meta|Perplexity)/.test(d.source) ? 0.75 : 1 });
    for (const t of ts) centre.set(t, (centre.get(t) || 0) + (index ? index.idf(t) : 1));
  }
  const scored = cands.map(c => ({ ...c, sc: c.w * c.ts.reduce((a, t) => a + (centre.get(t) || 0), 0) / Math.sqrt(c.ts.length + 4) }))
    .sort((a, b) => b.sc - a.sc);
  const out = [], seenDoc = new Map(), seen = new Set();
  for (const c of scored) {
    const k = c.s.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40); if (seen.has(k)) continue;
    if ((seenDoc.get(c.id) || 0) >= 1 && ds.length > 1) continue;   // spread across notes
    seen.add(k); seenDoc.set(c.id, (seenDoc.get(c.id) || 0) + 1); out.push(c);
    if (out.length >= n) break;
  }
  return out;
}

export function matchArea(text, areas, loose = false) {
  const t = text.toLowerCase().trim().replace(/^(my|the)\s+/, '');
  return Object.keys(areas).concat(['Other']).find(a => { a = a.toLowerCase(); return t === a || t === a + 's' || t === a + 'ming' || (loose && (t.startsWith(a + ' ') || t.startsWith(a + 'ming'))); }) || null;
}

// ---------- AI backends ----------
export function systemPrompt(s) {
  return `You are ${s.ownerName ? s.ownerName + "'s" : 'the user\'s'} Chief of Staff. ${s.aboutMe || ''} Answer ONLY from the numbered notes. ` +
    'Cite notes like [1] or [2] after each fact. If the notes do not say, say you do not know yet. Be short, friendly and practical. Use bullet points.';
}

export async function callLLM(question, hits, s, history = [], fetchFn = fetch) {
  const ctx = hits.map((h, i) => `[${i + 1}] ${h.title} (${h.source}, ${h.area}):\n${h.body}`).join('\n\n');
  return chatLLM([{ role: 'system', content: systemPrompt(s) }, ...history.slice(-6), { role: 'user', content: `Notes:\n${ctx}\n\nQuestion: ${question}` }], s, fetchFn);
}

// one chat call to the user's own AI (Ollama on their computer, or OpenRouter with their key)
export async function chatLLM(messages, s, fetchFn = fetch) {
  if (s.backend === 'ollama') {
    const r = await fetchFn((s.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/$/, '') + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: s.ollamaModel || 'llama3.2', messages, stream: false }) });
    if (!r.ok) throw new Error('Ollama HTTP ' + r.status);
    return (await r.json()).message.content;
  }
  if (s.backend === 'openrouter') {
    if (!s.openrouterKey) throw new Error('No OpenRouter key saved');
    const r = await fetchFn('https://openrouter.ai/api/v1/chat/completions', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.openrouterKey, 'X-Title': 'Second Brain' },
      body: JSON.stringify({ model: s.openrouterModel || 'deepseek/deepseek-chat', messages }) });
    if (!r.ok) throw new Error(r.status === 402 ? 'OpenRouter has no credits (402)' : 'OpenRouter HTTP ' + r.status);
    return (await r.json()).choices[0].message.content;
  }
  throw new Error('offline');
}

// ctx: {index, docs, brief, settings, history, filter, areas, fetchFn}
// the real word in `text` whose stem is `st`, so notes read "decision", not the stem "decis"
function surface(text, st) {
  for (const w of text.match(/[\p{L}\p{N}']+/gu) || []) if (terms(w)[0] === st) return w.toLowerCase();
  return st;
}

export async function answer(question, ctx) {
  const { index, docs, brief, settings = { backend: 'offline' }, history = [], filter = {}, areas = BASE_AREAS, fetchFn } = ctx;
  const ai = settings.backend === 'ollama' || settings.backend === 'openrouter';
  const out = { question, backend: 'offline', citations: [] };
  const docsById = new Map(docs.map(d => [d.id, d]));
  if (!ai) {
    const sm = question.match(SUMMARY_Q); const areaQ = sm ? matchArea(sm[1], areas, true) : matchArea(question.replace(/\?$/, ''), areas);
    if (areaQ) { const r = areaSummary(areaQ, docs, brief, index); if (r) return { ...out, ...r, kind: 'summary' }; }
    if (UPCOMING_Q.test(question) && !/\bwhen\b/i.test(question)) { const r = upcomingAnswer(question, brief, docsById); if (r) return { ...out, ...r, kind: 'upcoming' }; }
    if (TASK_Q.test(question)) { const r = taskAnswer(question, brief, docsById, filter.area); if (r) return { ...out, ...r, kind: 'tasks' }; }
    const w = question.match(WHO_Q);
    if (w && !/\b(status|plan|happening|next)\b/i.test(question)) { const r = whoIs(w[1], index, areas); if (r) return { ...out, ...r, kind: 'who' }; }
  }
  const hits = index.search(question, 10, filter);
  const fixes = index.corrections || [];
  if (!hits.length) return { ...out, answer: NONE };
  const q2 = fixes.length ? question + ' ' + fixes.map(f => f[1]).join(' ') : question;
  const fixNote = fixes.length ? { note: `Also searched for similar words (${fixes.map(f => `${surface(question, f[0])} → ${surface(hits.map(h => h.doc?.text || '').join(' ').slice(0, 20000), f[1])}`).join(', ')}).` } : {};
  if (ai) {
    try {
      const top = hits.slice(0, 6);
      return { ...out, answer: await callLLM(question, top, settings, history, fetchFn), backend: settings.backend, citations: cite(top), kind: 'ai' };
    } catch (e) {
      const r = await answer(question, { ...ctx, settings: { ...settings, backend: 'offline' } });
      return { ...r, note: `${settings.backend === 'ollama' ? 'Ollama' : 'OpenRouter'} unavailable (${e.message}); answered offline instead.` };
    }
  }
  const { answer: a, used } = extractive(q2, hits, index, areas, 6, (settings.ownerName || '').replace(/[^\w ]/g, ''));
  return { ...out, ...fixNote, answer: a, citations: cite(used.map(i => hits[i])), kind: 'search' };
}
