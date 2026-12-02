// 🪞 My Clone: an on-device profile of how YOU write, built only from your own words —
// your side of AI chats, your own notes, and emails you sent. Never other people's messages, never AI replies.
// It's a clone of yourself only. It drafts text for you to copy; it never sends anything. No voice cloning.
import { terms, STOP } from './text.js';
import { Index } from './search.js';
import { chatLLM } from './brain.js';
import { classify, BASE_AREAS } from './areas.js';

const ME_TURN = /^(?:me|you|user|human|i)\s*:\s*/i;
const TURN = /^([A-Z][\w .'-]{0,30}):\s/;
const NOTE_SRC = new Set(['Notes', 'Quick notes', 'My to-dos', 'Markdown', 'Text', 'Obsidian']);
const OTHER_VOICE = /^(?:[-*•]\s*)?(?:coach|mum|mom|mother|father|parent|teacher|mr|mrs|ms|miss|he|she|they|[A-Z][a-z]+)\s+(?:says?|said|told me|thinks?)\b|^>|^["“]/i;
const EMOJI = /\p{Extended_Pictographic}/gu;
const FORMAL = ['dear', 'sincerely', 'faithfully', 'aforementioned', 'notwithstanding', 'hereby', 'kindly', 'regards', 'furthermore', 'therefore', 'convenience', 'whom', 'pursuant', 'herewith', 'henceforth', 'endeavour', 'request that'];
const CONTRACT = [[/\bI am\b/g, "I'm"], [/\bdo not\b/gi, "don't"], [/\bcannot\b/gi, "can't"], [/\bcan not\b/gi, "can't"], [/\bI will\b/g, "I'll"], [/\bit is\b/gi, "it's"], [/\bthat is\b/gi, "that's"], [/\bwe are\b/gi, "we're"], [/\byou are\b/gi, "you're"], [/\bdoes not\b/gi, "doesn't"], [/\bis not\b/gi, "isn't"], [/\bwill not\b/gi, "won't"], [/\bI would\b/g, "I'd"], [/\bdid not\b/gi, "didn't"], [/\bare not\b/gi, "aren't"], [/\bwas not\b/gi, "wasn't"]];
const GREET = /^(hi|hey|hello|dear|g'day|yo|good (?:morning|afternoon|evening))\b/i;
const SIGN = /(?:^|[.!?]\s+|\n)(thanks(?: so much| heaps)?|thank you|cheers|see (?:you|ya)(?: then| there| soon)?|regards|kind regards|best|love|talk soon|later|bye)\s*[!,.]*\s*(?:\n?\s*[A-Z][a-z]+)?\s*$/i;
const OPINION = /\b(I think|I reckon|I love|I like|I hate|I prefer|my favourite|I want|I'd rather|I don't like|I'm not a fan|the best|the worst|I wish|I'm keen)\b/i;

const sents = t => String(t || '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/).map(s => s.trim()).filter(s => s.length > 2);
const words = t => String(t || '').toLowerCase().match(/[a-z][a-z']*/g) || [];
const clean = l => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*(?:\[[ xX]\]\s*)?/, '').replace(/^(?:TODO|Remember|Note|Example)\s*:\s*/i, '').trim();

// Your own words only.
export function ownWriting(docs, { me = [] } = {}) {
  const out = [], meSet = new Set(me.map(x => x.toLowerCase()));
  for (const d of docs) {
    if (d.source === 'Email') {
      const mine = new Set([...(d.mail?.me || []), ...meSet]);
      for (const m of d.mail?.messages || []) if (m.from?.addr && mine.has(m.from.addr.toLowerCase()) && m.text) out.push({ text: m.text.trim(), docId: d.id, kind: 'email', date: m.date || d.created || '' });
      continue;
    }
    const paras = String(d.text || '').split(/\n\s*\n/);
    if (paras.some(p => TURN.test(p.trim()))) {   // a chat: keep only my turns
      let who = '';
      for (const p0 of paras) {
        const p = p0.trim(), t = p.match(TURN);
        if (t) who = t[1];
        if (!ME_TURN.test(who + ':')) continue;
        const txt = p.replace(TURN, '').replace(/^Example:\s*/i, '').trim();
        if (txt.length > 2) out.push({ text: txt, docId: d.id, kind: 'chat', date: d.created || '' });
      }
      continue;
    }
    if (!NOTE_SRC.has(d.source)) continue;
    const lines = String(d.text || '').split('\n').map(l => l.trim()).filter(l => l && !/^#/.test(l) && !/EXAMPLE DATA|^---$|^\w+:\s*$/.test(l) && !OTHER_VOICE.test(clean(l)));
    const txt = lines.map(clean).filter(l => l.length > 3).join('\n');
    if (txt) out.push({ text: txt, docId: d.id, kind: 'note', date: d.created || '' });
  }
  return out;
}

const topN = (m, n, min = 1) => [...m.entries()].filter(([, c]) => c >= min).sort((a, b) => b[1] - a[1]).slice(0, n).map(([text, count]) => ({ text, count }));
const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);

// phrase/word filter: no single letters, numbers, file/size jargon or link bits
const NOISE = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'pdf', 'txt', 'json', 'csv', 'zip', 'kb', 'mb', 'gb', 'px', 'http', 'https', 'www', 'com', 'html', 'id', 'md']);
const okWord = x => x.length > 1 && /^[a-z][a-z'’-]*$/.test(x) && !NOISE.has(x);
// habits, not one-off pastes: a phrase must turn up in 2+ different pieces of writing, and a shorter phrase that only
// ever appears inside a longer one is dropped
function phraseList(grams, gdocs) {
  const ok = new Map([...grams].filter(([g, c]) => c >= 2 && (gdocs.get(g)?.size || 0) >= 2));
  for (const [g, c] of ok) if (g.split(' ').length === 2) for (const [h, d] of ok) if (h !== g && d === c && h.includes(g)) { ok.delete(g); break; }
  return topN(ok, 15, 2);
}
export function buildProfile(docs, { ownerName = '', me = [], now = new Date(), areas: AR = BASE_AREAS } = {}) {
  const samples = ownWriting(docs, { me }), byId = new Map(docs.map(d => [d.id, d]));
  const bySource = { email: 0, chat: 0, note: 0 }; let nWords = 0, nSent = 0, sentWords = 0, emoji = 0, excl = 0, ques = 0, contr = 0, lowerStart = 0;
  const greet = new Map(), sign = new Map(), grams = new Map(), gdocs = new Map(), wc = new Map(), emo = new Map(), areas = new Map(), opinions = [];
  for (const s of samples) {
    bySource[s.kind]++;
    const w = words(s.text); nWords += w.length;
    contr += w.filter(x => /'(m|re|ll|ve|d|s|t)$/.test(x) || /n't$/.test(x)).length;
    for (const e of s.text.match(EMOJI) || []) { emoji++; bump(emo, e); }
    for (const se of sents(s.text.replace(/\n/g, '. '))) {
      nSent++; sentWords += words(se).length;
      if (/!$/.test(se)) excl++; if (/\?$/.test(se)) ques++; if (/^[a-z]/.test(se)) lowerStart++;
      if (OPINION.test(se) && se.length < 220) opinions.push({ text: se.replace(/\.$/, ''), docId: s.docId });
    }
    if (s.kind === 'email') {
      const first = s.text.split('\n')[0].trim(), g = first.match(GREET); if (g) bump(greet, g[1][0].toUpperCase() + g[1].slice(1).toLowerCase());
      const sg = s.text.trim().match(SIGN); if (sg) { const t = sg[1].toLowerCase(); bump(sign, t[0].toUpperCase() + t.slice(1)); }
    }
    const gram = g => { bump(grams, g); if (!gdocs.has(g)) gdocs.set(g, new Set()); gdocs.get(g).add(s.docId || s.text.slice(0, 40)); };
    const cw = w.filter(x => !STOP.has(x) && x.length > 2 && okWord(x));
    cw.forEach(x => bump(wc, x));
    for (let i = 0; i + 1 < w.length; i++) { const a = w[i], b = w[i + 1]; if (STOP.has(a) || !okWord(a) || !okWord(b) || (w[i + 2] && !okWord(w[i + 2]) && STOP.has(b))) continue; if (!STOP.has(b)) gram(a + ' ' + b); const c = w[i + 2]; if (c && okWord(c) && !STOP.has(c)) gram(a + ' ' + b + ' ' + c); }
    const area = classify(s.text, '', AR); if (area && area !== 'Other') areas.set(area, (areas.get(area) || 0) + w.length);
  }
  const seenOp = new Set();
  return {
    version: 1, selfOnly: true, name: ownerName, built: now.toISOString(),
    stats: { samples: samples.length, words: nWords, bySource },
    style: { avgSentenceWords: nSent ? +(sentWords / nSent).toFixed(1) : 12, emojiPer100: nWords ? +(emoji * 100 / nWords).toFixed(2) : 0, exclaimRate: nSent ? +(excl / nSent).toFixed(2) : 0,
      questionRate: nSent ? +(ques / nSent).toFixed(2) : 0, contractionsPer100: nWords ? +(contr * 100 / nWords).toFixed(2) : 0, lowercaseStartRate: nSent ? +(lowerStart / nSent).toFixed(2) : 0, topEmojis: topN(emo, 5).map(x => x.text) },
    greetings: topN(greet, 4), signoffs: topN(sign, 4),
    phrases: phraseList(grams, gdocs), words: topN(wc, 25, 2),
    interests: [...areas.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, w]) => ({ name, words: w })),
    opinions: opinions.filter(o => !seenOp.has(o.text.toLowerCase()) && seenOp.add(o.text.toLowerCase())).slice(0, 20),
    examples: samples.filter(s => s.text.length >= 12).sort((a, b) => Math.abs(a.text.length - 140) - Math.abs(b.text.length - 140)).slice(0, 30).map(s => ({ text: s.text.slice(0, 400), docId: s.docId, kind: s.kind })),
    custom: { about: '', alwaysSay: [], neverSay: [], tone: '' },
  };
}

// "Would I say this?"
export function styleCheck(text, p) {
  const notes = [], w = words(text), ss = sents(text.replace(/\n+/g, '. '));
  if (!w.length) return { score: 0, verdict: 'Type something to check', notes };
  let score = 85;
  const avg = w.length / Math.max(1, ss.length), mine = p.style?.avgSentenceWords || 12, r = avg / mine;
  if (r > 1.6) { score -= Math.min(35, Math.round((r - 1) * 18)); notes.push(`Longer sentences than you usually write (you average about ${Math.round(mine)} words).`); }
  else if (r < 0.35 && w.length > 12) { score -= 8; notes.push('Shorter and choppier than you usually write.'); }
  const low = ' ' + w.join(' ') + ' ', formal = FORMAL.filter(f => low.includes(' ' + f + ' '));
  if (formal.length) { score -= Math.min(40, formal.length * 10); notes.push(`More formal than you: you rarely say ${formal.slice(0, 3).map(f => `“${f}”`).join(', ')}.`); }
  const g = text.trim().match(GREET), myG = (p.greetings || []).map(x => x.text.toLowerCase());
  if (g && myG.length && !myG.includes(g[1].toLowerCase())) { score -= 8; notes.push(`You usually start with “${p.greetings[0].text}”, not “${g[1]}”.`); }
  if ((p.style?.contractionsPer100 || 0) > 1 && /\b(I am|do not|cannot|I will|it is|does not)\b/.test(text)) { score -= 6; notes.push('You usually use short forms like “I’m” and “don’t”.'); }
  if ((p.style?.emojiPer100 || 0) > 2 && !EMOJI.test(text)) { score -= 4; notes.push('You often add an emoji.'); }
  for (const n of p.custom?.neverSay || []) if (n && low.includes(' ' + n.toLowerCase() + ' ')) { score -= 15; notes.push(`You said you never say “${n}”.`); }
  const vocab = new Set([...(p.words || []).map(x => x.text), ...(p.phrases || []).flatMap(x => x.text.split(' '))]);
  const cw = w.filter(x => !STOP.has(x) && x.length > 2), hit = cw.filter(x => vocab.has(x)).length;
  if (cw.length) score += Math.min(10, Math.round(hit / cw.length * 20));
  for (const a of p.custom?.alwaysSay || []) if (a && low.includes(' ' + a.toLowerCase() + ' ')) score += 5;
  score = Math.max(0, Math.min(100, score));
  if (!notes.length) notes.push('Same length, tone and words you usually use.');
  return { score, verdict: score >= 70 ? 'Sounds like you ✅' : score >= 45 ? 'Partly like you' : 'Not really like you', notes };
}

// Re-word a draft the way you write (offline): your greeting, short forms, your sign-off.
export function inVoice(draft, p) {
  let t = String(draft || '').replace(/\r/g, '');
  const g = p.greetings?.[0]?.text || 'Hi', sign = p.signoffs?.[0]?.text || 'Thanks', name = p.name || '';
  t = t.replace(/^(?:dear|hello|hi|hey|good (?:morning|afternoon|evening))\s+([^,\n]+),?/i, (m, who) => `${g} ${who.trim()},`);
  if (!((p.stats?.words || 0) > 500 && (p.style?.contractionsPer100 || 0) < 0.1)) for (const [re, s] of CONTRACT) t = t.replace(re, m => m[0] === m[0].toUpperCase() && s[0] !== 'I' ? s[0].toUpperCase() + s.slice(1) : s);
  t = t.replace(/\bThank you for your (email|message)\b/g, 'Thanks for your $1');
  t = t.replace(/\n*(?:kind regards|best regards|warm regards|regards|yours sincerely|yours faithfully|sincerely|best wishes|many thanks|thanks|cheers|sorry again)\s*,?\s*(?:\n\s*[^\n]*)?\s*$/i, '');
  return `${t.trimEnd()}\n\n${sign},${name ? '\n' + name : ''}`;
}

const ownIdx = new WeakMap();
function ownIndex(p, docs) {
  let x = ownIdx.get(p); if (x) return x;
  const samples = ownWriting(docs, {});
  const sd = samples.map((s, i) => ({ id: 'own' + i, title: s.kind, source: s.kind, text: s.text, area: '', _doc: s.docId }));
  x = { index: Index.build(sd), byId: new Map(sd.map(d => [d.id, d])) }; ownIdx.set(p, x); return x;
}

// Offline "ask my clone": answers only with things you've written yourself, quoted and cited.
export function answerAsMe(question, { profile: p, docs }) {
  const { index, byId } = ownIndex(p, docs), want = new Set(terms(question).filter(t => !['think', 'opinion', 'feel', 'say', 'you', 'your'].includes(t)));
  if (!want.size) return { answer: "🪞 Ask me something about what I'm into — I only know what I've written.", citations: [] };
  const hits = index.search(question, 8).filter(h => terms(h.body).some(t => want.has(t)));
  if (!hits.length) return { answer: "🪞 I haven't written about that, so I don't know what I'd say. (Your clone only knows what you've written yourself.)", citations: [] };
  const cites = [], ref = id => { let i = cites.findIndex(c => c.id === id); if (i < 0) { const d = docs.find(x => x.id === id); cites.push({ n: cites.length + 1, id, title: d?.title || '', source: d?.source || '', area: d?.area || '', snippet: '' }); i = cites.length - 1; } return ` [${i + 1}]`; };
  const lines = [], seen = new Set();
  for (const op of p.opinions || []) if (terms(op.text).some(t => want.has(t)) && !seen.has(op.text)) { seen.add(op.text); lines.push(`- “${op.text}”${ref(op.docId)}`); }
  for (const h of hits) {
    const s = sents(h.body.replace(/\n/g, '. ')).find(x => terms(x).some(t => want.has(t)));
    if (s && !seen.has(s) && lines.length < 5) { seen.add(s); lines.push(`- “${s.replace(/\.$/, '')}”${ref(byId.get(h.id)._doc)}`); }
  }
  if (!lines.length) return { answer: "🪞 I haven't written about that, so I don't know what I'd say.", citations: [] };
  return { answer: `🪞 Here's what I'd say, in my own words:\n${lines.join('\n')}\n\nFrom your own notes, chats and sent emails only.`, citations: cites };
}

export function clonePrompt(p) {
  const n = p.name || 'the user';
  return [`You are ${n}'s personal clone, built only from ${n}'s own writing (their notes, their side of AI chats and emails they sent), on their own device, with their consent.`,
    `Answer as ${n} in the first person, in their style: about ${Math.round(p.style?.avgSentenceWords || 12)} words per sentence; greeting "${p.greetings?.[0]?.text || 'Hi'}"; sign-off "${p.signoffs?.[0]?.text || 'Thanks'}"; ${p.style?.contractionsPer100 > 1 ? 'uses short forms (I\'m, don\'t)' : 'plain'}; ${p.style?.emojiPer100 > 1 ? 'sometimes uses emoji' : 'rarely uses emoji'}.`,
    p.custom?.about ? `About ${n}: ${p.custom.about}` : '', p.custom?.tone ? `Tone: ${p.custom.tone}` : '',
    p.custom?.alwaysSay?.length ? `Phrases ${n} likes: ${p.custom.alwaysSay.join(', ')}` : '', p.custom?.neverSay?.length ? `Never say: ${p.custom.neverSay.join(', ')}` : '',
    `Interests: ${(p.interests || []).map(i => i.name).join(', ')}. Opinions they've written: ${(p.opinions || []).slice(0, 10).map(o => `"${o.text}"`).join('; ')}`,
    `Examples of how ${n} writes:\n${(p.examples || []).slice(0, 15).map(e => '- ' + e.text.slice(0, 220).replace(/\n/g, ' ')).join('\n')}`,
    `Rules: if ${n} hasn't written about something, say you don't know rather than inventing opinions. Never pretend to be anyone else, and never claim to be a real person other than ${n}. You only draft text for ${n} to read and copy — you never send messages or emails.`].filter(Boolean).join('\n');
}
export async function aiAsMe(question, p, settings, fetchFn = fetch) {
  return String(await chatLLM([{ role: 'system', content: clonePrompt(p) }, { role: 'user', content: question }], settings, fetchFn)).trim();
}
