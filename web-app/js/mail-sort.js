// On-device email sorting: your rules → Gmail labels → clear rules → topic words (+ smart search model) → bulk/other.
// Every result carries a plain-English reason so you can see why a thread is where it is.
import { cosine } from './embed.js';
import { findDue } from './dates.js';
import { chatLLM } from './brain.js';

export const CATEGORIES = [
  { id: 'Action', ic: 'zap', label: 'Important / Action', icon: '⚡', view: true },
  { id: 'School', ic: 'school', label: 'School', icon: '🏫' }, { id: 'Sport', ic: 'waves', label: 'Sport / Swim', icon: '🏊' }, { id: 'Moto', ic: 'bike', label: 'Moto', icon: '🏍️' },
  { id: 'Other', ic: 'user-round', label: 'Personal & other', icon: '✉️' }, { id: 'Receipts', ic: 'receipt', label: 'Receipts', icon: '🧾' },
  { id: 'Newsletters', ic: 'newspaper', label: 'Newsletters', icon: '📰' }, { id: 'Promotions', ic: 'tag', label: 'Promotions', icon: '🏷️' }, { id: 'Spam-ish', ic: 'shield-alert', label: 'Spam-ish', icon: '🚫' },
];
export const SORTABLE = CATEGORIES.filter(c => !c.view).map(c => c.id);
const TOPICS = {
  School: ['school', 'teacher', 'homework', 'assignment', 'excursion', 'permission note', 'term', 'year 7', 'year 8', 'maths', 'math', 'exam', 'test', 'tutor', 'tutoring', 'classroom', 'report card', 'parent-teacher', 'uniform', 'canteen', 'principal', 'semester', 'revise', 'lesson', 'class'],
  Sport: ['swim', 'swimming', 'pool', 'squad', 'lane', 'lanes', 'carnival', 'championships', 'freestyle', 'butterfly', 'backstroke', 'breaststroke', 'fly', 'im', 'goggles', 'race cap', 'meet', 'heats', 'personal best', 'pb', 'club', 'training'],
  Moto: ['moto', 'motocross', 'enduro', 'dirt bike', 'bike', 'riding', 'ride', 'rider', 'track', 'trailer', 'corners', 'gloves', 'race number', 'helmet', 'mx', 'ktm', 'husqvarna', 'air filter', 'service'],
};
const DOMAIN_HINT = { School: /school|\.edu\b|college|academy|learn/, Sport: /swim|sport|athletic|aquatic/, Moto: /moto|bike|mx|enduro|ride/ };
const PROTOS = {
  School: 'school teacher class homework lesson excursion exam students parents term',
  Sport: 'swimming training squad coach race relay medley team carnival pool meet',
  Moto: 'motorbike dirt bike riding track motocross helmet race practice',
};
const SPAM_RE = /you('ve| have) (won|been selected)|congratulations!+|claim (your|now)|\bgift card\b|verify your (account|identity)|account (will be|has been) (suspended|locked|closed)|unusual activity|enter your password|act (fast|now)|wire transfer|\bbitcoin\b|\blottery\b|inheritance|click here to claim|expires in 24 hours/gi;
const LOOKALIKE = /(paypa1|amaz0n|g00gle|app1e|micros0ft|netf1ix|faceb00k)/i;
const RECEIPT_RE = /\b(receipt|tax invoice|invoice|order (#|no\.?|number)\s*\w*|order confirmation|your order|payment (received|confirmation)|amount paid|total paid)\b/i;
const MONEY_RE = /(A\$|AU\$|US\$|\$|AUD|USD|€|£)\s?\d+(?:[.,]\d{2})?/;
const PROMO_RE = /\b(\d+% off|sale|discount|deals?|save up to|shop now|limited time|offer ends|promo code|use code|coupon|black friday|cyber monday|free shipping|buy now|exclusive offer)\b/gi;
const NOREPLY = /^(no-?reply|do-?not-?reply|donotreply|notifications?|mailer-daemon|bounce|news(letter)?|deals|offers|marketing|hello|info|updates)[@+.]/i;
export const ASK_RE = /\b(please|could you|can you|would you|will you|let me know|rsvp|reply by|confirm|send me|remember to|don't forget|need you to|are you (free|able|coming|keen)|does .{1,40} suit|is .{1,30} ok)\b|\?/i;

const kw = new Map();
const rx = w => { if (!kw.has(w)) kw.set(w, new RegExp('(?<![a-z])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![a-z])', 'gi')); return kw.get(w); };
const count = (t, re) => (t.match(re) || []).length;
const lower = s => (s || '').toLowerCase();
export const senderKey = (doc) => lower(doc.mail?.from?.addr || '');
const domainOf = a => (a.split('@')[1] || '');
const short = (s, n = 70) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const protoCache = new WeakMap();

function topicScores(doc) {
  const t = lower(doc.title + ' ' + doc.title + ' ' + (doc.mail?.messages || []).map(m => m.text).join(' ').slice(0, 6000)), dom = domainOf(senderKey(doc));
  const out = {};
  for (const [k, words] of Object.entries(TOPICS)) {
    let s = 0; const hits = [];
    for (const w of words) { const n = count(t, rx(w)); if (n) { s += Math.min(n, 3) * (w.includes(' ') ? 2 : 1); hits.push(w); } }
    if (DOMAIN_HINT[k].test(dom)) { s += 2; hits.push('sender ' + dom); }
    if (s) out[k] = { s, hits };
  }
  return out;
}

// Is there something in the latest message from someone else that you need to do or answer?
export function findAsk(doc) {
  const m = doc.mail?.lastIn; if (!m) return null;
  const sents = String(m.text || '').split(/\n+|(?<=[.!?])\s+/).map(s => s.trim()).filter(s => s.length > 3 && !/^(hi|hey|hello|dear|thanks|thank you|cheers|regards|kind regards)\b[ ,!]*\w*[,!.]?$/i.test(s));
  return sents.find(s => ASK_RE.test(s)) || sents.find(s => findDue(s, (m.date || '').slice(0, 10))) || null;
}

function actionFor(doc, category, bulk, auto) {
  const m = doc.mail || {};
  if (m.actionDone) return { action: false, why: 'you marked it done' };
  if (['Receipts', 'Newsletters', 'Promotions', 'Spam-ish'].includes(category) || bulk || auto) return { action: false };
  if (m.fromMeLast) return { action: false, why: 'you replied last' };
  const me = new Set(m.me || []);
  if (me.size && m.lastIn && ![...(m.lastIn.to || []), ...(m.lastIn.cc || [])].some(a => me.has(a.addr))) return { action: false, why: 'sent to a group, not just you' };
  const ask = findAsk(doc);
  return ask ? { action: true, ask, why: `asks: “${short(ask)}”` } : { action: false };
}

export function classifyThread(doc, { rules = {}, emb = null } = {}) {
  const m = doc.mail || {}, sk = senderKey(doc), dom = '@' + domainOf(sk), labels = (m.labels || []).map(lower);
  const txt = (doc.title || '') + '\n' + (m.messages || []).map(x => x.text).join('\n');
  const bulk = !!m.bulk, autoSent = NOREPLY.test(sk) || !!m.auto;
  const done = (category, reason, src) => { const a = actionFor(doc, category, bulk, autoSent); return { category, action: a.action, ask: a.ask || '', reason: a.why && a.action ? `${reason} · ${a.why}` : reason, source: src }; };
  if (m.userCat && SORTABLE.includes(m.userCat)) return done(m.userCat, 'you moved it here', 'you');
  const rule = rules[sk] || rules[dom];
  if (rule && SORTABLE.includes(rule)) return done(rule, `your rule for ${rules[sk] ? sk : dom}`, 'rule');
  if (m.ai && SORTABLE.includes(m.ai.category)) { const r = done(m.ai.category, 'sorted by your AI', 'ai'); if (typeof m.ai.action === 'boolean' && !m.actionDone && !m.fromMeLast) r.action = m.ai.action && !['Receipts', 'Newsletters', 'Promotions', 'Spam-ish'].includes(r.category); return r; }
  if (labels.includes('spam')) return done('Spam-ish', 'Gmail marked it as spam', 'label');
  const spamHits = count(txt, SPAM_RE), shouty = /!!|[A-Z]{5,}.*[A-Z]{4,}/.test(doc.title || '');
  if (LOOKALIKE.test(sk)) return done('Spam-ish', `the sender ${sk} pretends to be a well-known company`, 'rules');
  if (spamHits >= 2 || (spamHits && shouty)) return done('Spam-ish', 'looks like a scam (prize / “verify your account” wording)', 'rules');
  if (RECEIPT_RE.test(doc.title) || (RECEIPT_RE.test(txt) && MONEY_RE.test(txt))) { const amt = txt.match(new RegExp('(?:total[^\\n$€£A]{0,20})?' + MONEY_RE.source, 'i')); return done('Receipts', `a receipt or order${amt ? ` (${amt[0].replace(/\s+/g, ' ')})` : ''}`, 'rules'); }
  const promo = count(doc.title || '', PROMO_RE) + count(txt, PROMO_RE) / 2;
  if (labels.includes('category promotions') || ((bulk || autoSent) && promo >= 1)) return done('Promotions', labels.includes('category promotions') ? 'Gmail put it in Promotions' : 'a sale or offer from a mailing list', labels.includes('category promotions') ? 'label' : 'rules');
  const ts = topicScores(doc), best = Object.entries(ts).sort((a, b) => b[1].s - a[1].s)[0];
  if (best && best[1].s >= 2) return done(best[0], `mentions ${best[1].hits.slice(0, 3).join(', ')}`, 'topic');
  if (emb) {
    let p = protoCache.get(emb); if (!p) { p = Object.fromEntries(Object.entries(PROTOS).map(([k, v]) => [k, emb.encode(v)])); protoCache.set(emb, p); }
    const v = emb.encode(txt.slice(0, 3000)); let bk = null, bs = 0;
    for (const [k, pv] of Object.entries(p)) { const c = cosine(v, pv); if (c > bs) { bs = c; bk = k; } }
    if (bk && bs >= 0.42) return done(bk, `reads like ${bk === 'Sport' ? 'sport' : bk.toLowerCase()} mail (smart sort)`, 'smart');
  }
  if (best && !bulk) return done(best[0], `mentions ${best[1].hits.join(', ')}`, 'topic');
  if (labels.includes('category social')) return done('Other', 'Gmail put it in Social', 'label');
  if (bulk) return done('Newsletters', 'from a mailing list (has an unsubscribe link)', 'rules');
  return done('Other', autoSent ? 'an automatic message' : `from ${m.from?.name || sk || 'someone'}`, 'rules');
}

export function sortAll(docs, opts = {}) {
  const byId = new Map(), counts = Object.fromEntries(CATEGORIES.map(c => [c.id, 0]));
  for (const d of docs) { if (d.source !== 'Email') continue; const r = classifyThread(d, opts); byId.set(d.id, r); counts[r.category]++; if (r.action) counts.Action++; }
  counts.action = counts.Action;
  return { byId, counts };
}

// Pro: ask the user's own AI to sort. Only subject, sender and a short snippet are sent.
export async function aiSort(docs, settings, fetchFn = fetch, onProgress = () => {}) {
  const results = new Map(); let error = '';
  for (let i = 0; i < docs.length; i += 25) {
    const batch = docs.slice(i, i + 25);
    const list = batch.map((d, j) => `${j + 1}. From: ${d.mail?.from?.name || ''} <${senderKey(d)}>\n   Subject: ${d.title}\n   Snippet: ${short((d.mail?.lastIn || d.mail?.latest || {}).text, 220)}`).join('\n');
    const messages = [{ role: 'system', content: `You sort a teenager's emails. Categories: ${SORTABLE.join(', ')}. "action" is true only if a real person asks them to do or answer something. Reply with ONLY a JSON array like [{"i":1,"category":"School","action":false}].` },
      { role: 'user', content: list }];
    try {
      const out = await chatLLM(messages, settings, fetchFn);
      const arr = JSON.parse((String(out).match(/\[[\s\S]*\]/) || ['[]'])[0]);
      for (const x of Array.isArray(arr) ? arr : []) { const d = batch[(x.i | 0) - 1]; if (d && SORTABLE.includes(x.category)) results.set(d.id, { category: x.category, action: !!x.action, at: new Date().toISOString() }); }
    } catch (e) { error = e.message; break; }
    onProgress(Math.min(docs.length, i + 25), docs.length);
  }
  return { results, sorted: results.size, error };
}
