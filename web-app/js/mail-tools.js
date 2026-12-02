// Per-thread helpers: one-line summaries, to-dos from what people ask you, and reply drafts you copy yourself.
// Nothing here ever sends an email.
import { classifyThread, ASK_RE } from './mail-sort.js';
import { findDue } from './dates.js';
import { chatLLM } from './brain.js';

const TITLE = /^(Ms|Mr|Mrs|Miss|Mx|Dr|Coach|Uncle|Aunt|Aunty|Auntie|Prof|Sir|Nan|Grandma|Grandpa|Pop)\.?\s+[A-Z][\w'-]+$/;
const GREETING = /^(hi|hey|hello|dear|g'?day|thanks|thank you|cheers|regards|kind regards|best|great|sure|ok|okay)\b[\s,!.]*([A-Z][\w'-]*)?[\s,!.]*$/i;
const NOREPLY = /^(no-?reply|do-?not-?reply|donotreply|notifications?|mailer-daemon)[@+.]/i;
const DUE_PHRASE = /\b(?:by|before|due|on|until)\s+(?:the\s+)?[\w]+(?:\s+\d{1,2})?/i;
const VERBS = /^(bring|send|pack|return|confirm|sign|print|book|pay|email|call|ring|reply|submit|finish|revise|wear|check|read|fill in|complete|buy|order|register|enter|update|upload|share|tell|ask|meet|come|arrive)\b/i;
const MONEY = /(A\$|AU\$|US\$|\$|AUD|USD|€|£)\s?\d+(?:[.,]\d{2})?/;
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const lc = s => s ? s[0].toLowerCase() + s.slice(1) : s;
const nameOf = a => (a && (a.name || a.addr.split('@')[0])) || 'someone';

export function sentencesOf(text) {
  return String(text || '').split(/\n+/).flatMap(l => l.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)).map(s => s.trim()).filter(s => s.length > 2);
}
// messages from other people since your last reply (newest last)
function pending(doc) {
  const m = doc.mail || {}, me = new Set(m.me || []), out = [];
  for (const x of m.messages || []) { if (me.has(x.from?.addr)) out.length = 0; else out.push(x); }
  return out;
}

export function greetingName(doc) {
  const m = doc.mail || {}, me = new Set(m.me || []);
  const incoming = (m.messages || []).filter(x => !me.has(x.from?.addr)).reverse();
  for (const x of incoming) {
    const lines = String(x.text || '').split('\n').map(l => l.trim()).filter(Boolean).slice(-3);
    const t = lines.find(l => TITLE.test(l)); if (t) return t.replace(/\./, '');
  }
  const n = (incoming[0] || m.lastIn || {}).from?.name || m.from?.name || '';
  if (TITLE.test(n)) return n;
  return n.split(/\s+/)[0] || '';
}

export function summarise(doc, category = classifyThread(doc).category) {
  const m = doc.mail || {}, who = nameOf(m.from), txt = (m.messages || []).map(x => x.text).join('\n');
  if (category === 'Receipts') {
    const line = txt.split('\n').find(l => /total/i.test(l) && MONEY.test(l)) || txt.split('\n').find(l => MONEY.test(l)) || '';
    const amt = line.match(MONEY); return `Receipt from ${who}${amt ? ` — total ${amt[0]}` : ''}: ${doc.title}`;
  }
  if (category === 'Newsletters') return `Newsletter from ${who}: ${doc.title}`;
  if (category === 'Promotions') return `Offer from ${who}: ${doc.title}`;
  if (category === 'Spam-ish') return `Looks like spam from ${m.from?.addr || who} — don't click its links or reply.`;
  const src = m.lastIn || m.latest || {}, base = (src.date || '').slice(0, 10);
  const ss = sentencesOf(src.text).filter(s => !GREETING.test(s) && !TITLE.test(s) && s.split(/\s+/).length >= 3);
  const scored = ss.map((s, i) => ({ s, i, v: (ASK_RE.test(s) ? 2 : 0) + (findDue(s, base) ? 1 : 0) + (i === 0 ? 0.5 : 0) }));
  const pick = scored.sort((a, b) => b.v - a.v || a.i - b.i).slice(0, 2).sort((a, b) => a.i - b.i).map(x => x.s);
  let out = `${nameOf(src.from)}: ${pick.join(' ') || doc.title}`;
  if (out.length > 200) out = out.slice(0, 199) + '…';
  const extra = [m.count > 1 ? `${m.count} messages` : '', m.fromMeLast ? 'you replied last' : '', m.attachments ? `${m.attachments} attachment${m.attachments > 1 ? 's' : ''}` : ''].filter(Boolean);
  return out + (extra.length ? ' · ' + extra.join(' · ') : '');
}

// turn one sentence someone wrote to you into a to-do, or null
function toTask(s, name) {
  let t = s.trim().replace(/\s+/g, ' ');
  const q = /\?$/.test(t); t = t.replace(/[\s.!]+$/, '').replace(/,?\s*(please|pls|thanks|thank you)[.!]*$/i, '');
  const me = v => v.replace(/\bme\b/, name || 'them');
  let m;
  if ((m = t.match(/^(?:and\s+)?(?:please|pls|kindly|remember to|don't forget to|do not forget to|make sure (?:you |to )?)\s*(.+)$/i))) return cap(me(m[1]).replace(/\?$/, ''));
  if (q && /\blet me know\b/i.test(t)) return `Reply to ${name || 'them'}: ${s.trim()}`;
  if ((m = t.match(/^(?:hey[,!]?\s*)?(?:can|could|would|will) you (?:please |also |pls |maybe )*(.+?)\??$/i)) && VERBS.test(m[1])) return cap(me(m[1]));
  if (q) return `Reply to ${name || 'them'}: ${s.trim()}`;
  if (VERBS.test(t) && /\b(by|before|on|this|next|tomorrow|tonight|today)\b|\byour\b/i.test(t) || (VERBS.test(t) && /please\s*[.!]*$/i.test(s))) return cap(me(t));
  if ((m = t.match(/\byou (?:need to|'ll need to|will need to|must|have to|should)\s+(.+)$/i))) return cap(me(m[1]));
  return null;
}

export function mailTasks(doc) {
  const m = doc.mail || {};
  if (m.bulk || m.auto || m.fromMeLast || NOREPLY.test(m.from?.addr || '')) return [];
  const name = greetingName(doc), out = [], seen = new Set();
  for (const msg of pending(doc)) {
    for (const s of sentencesOf(msg.text)) {
      if (GREETING.test(s) || TITLE.test(s)) continue;
      let t = toTask(s, name); if (!t || t.length < 6 || seen.has(t.toLowerCase())) continue;
      // "Return it by Friday" means nothing on a to-do list; say what "it" is.
      if (!/^Reply to /.test(t) && /\b(it|this|that|them|these|those)\b/i.test(t)) {
        const due = (t.match(DUE_PHRASE) || [])[0]?.toLowerCase();
        if (due && out.some(o => o.text.toLowerCase().includes(due))) continue;   // "Return it by Friday" after "Bring the note by Friday" is the same job
        t += ` (${doc.title})`;
      }
      seen.add(t.toLowerCase()); out.push({ text: t, date: msg.date, from: msg.from });
    }
  }
  return out.slice(0, 4);
}

const mine = v => v.replace(/\byours\b/gi, 'mine').replace(/\byour\b/gi, 'my');
export function draftReply(doc, kind = 'yes', owner = '') {
  const name = greetingName(doc), lines = [];
  const asks = pending(doc).flatMap(x => sentencesOf(x.text)).filter(s => !GREETING.test(s) && !TITLE.test(s));
  if (kind === 'yes') {
    for (const s of asks) {
      const t = s.replace(/[\s.!]+$/, '').replace(/,?\s*(please|pls)$/i, ''); let m;
      if ((m = t.match(/^(?:please|pls|kindly|remember to|don't forget to)\s+(.+)$/i)) || (VERBS.test(t) && !/\?$/.test(t) && (m = [t, t]))) lines.push(`I'll ${lc(mine(m[1].replace(/\?$/, '')))}.`);
      else if (/\?$/.test(t) && /\blet me know\b/i.test(t)) lines.push(`[Your answer to: “${s.trim()}”]`);
      else if ((m = t.match(/^(?:can|could|would|will) you (?:please |also |pls )*(.+?)\??$/i)) && VERBS.test(m[1])) lines.push(`Yes, I can ${lc(mine(m[1].replace(/\bme\b/, 'you')))}.`);
      else if (/\?$/.test(t)) lines.push(/\bsuit/i.test(t) ? 'Yes, that suits me.' : /\bfree\b/i.test(t) ? "Yes, I'm free — count me in!" : 'Yes, that works for me.');
    }
    if (!lines.length) lines.push('Sounds good — thanks for letting me know.');
    else lines.unshift('Thanks for your email.');
  } else if (kind === 'no') lines.push("Thanks for asking, but I can't make it this time. Sorry!");
  else if (kind === 'question') lines.push(`Thanks for your email about “${doc.title}”. Could you tell me a bit more?`);
  else lines.push('Thanks for letting me know!');
  const sign = { yes: 'Thanks', no: 'Sorry again', question: 'Thanks', thanks: 'Cheers' }[kind] || 'Thanks';
  return `Hi${name ? ' ' + name : ''},\n\n${[...new Set(lines)].join('\n')}\n\n${sign},${owner ? '\n' + owner : ''}`.replace(/,$/, '');
}

export function mailto(doc, body) {
  const to = (doc.mail?.lastIn || doc.mail?.latest || {}).from?.addr || doc.mail?.from?.addr || '';
  const subject = /^re:/i.test(doc.title) ? doc.title : 'Re: ' + doc.title;
  return `mailto:${encodeURIComponent(to).replace('%40', '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(String(body).replace(/\r?\n/g, '\r\n'))}`;
}

const thread = doc => String(doc.text || '').slice(0, 6000);
export async function aiSummary(doc, settings, fetchFn = fetch) {
  return String(await chatLLM([{ role: 'system', content: 'Summarise this email thread in one or two short sentences for a busy teenager. Mention any deadline or anything they must do.' }, { role: 'user', content: thread(doc) }], settings, fetchFn)).trim();
}
export async function aiDraft(doc, kind, settings, fetchFn = fetch) {
  const want = { yes: 'say yes / agree', no: 'politely say no', question: 'ask for more details', thanks: 'say thanks' }[kind] || 'reply';
  return String(await chatLLM([{ role: 'system', content: `You draft short, friendly email replies for ${settings.ownerName || 'the user'}. Never send anything — the user will read, edit and send it themselves. Reply with only the email body, signed ${settings.ownerName || ''}.` },
    { role: 'user', content: `Email thread:\n${thread(doc)}\n\nThey want to ${want}.` }], settings, fetchFn)).trim();
}
