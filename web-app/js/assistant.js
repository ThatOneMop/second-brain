// The assistant: a small, predictable intent router runs first (works offline and with AI), so actions are safe.
// Actions only change things inside this app (to-dos, notes). It never sends messages or emails.
import { findDue, friendly, isoDay, addDays, parseDay, daysBetween } from './dates.js';
import { terms } from './text.js';
import { summarise, greetingName } from './mail-tools.js';
import { CATEGORIES } from './mail-sort.js';

const R = {
  todo: /^(?:please\s+)?(?:remind me (?:to|that i need to)|remind me|add (?:a |an )?(?:to-?do|task|reminder)(?: to| for)?:?|(?:to-?do|todo|task):|new (?:to-?do|task):?|make (?:a )?(?:to-?do|task)(?: to)?:?|put (.+?) on my (?:to-?do )?list)\s*(.*)$/i,
  done: /^(?:done:?|done with|finished:?|tick off|tick|i(?:'ve| have)? (?:just )?(?:finished|done|completed|did))\s+(.+)$/i,
  doneMark: /^mark (.+?) (?:as )?(?:done|finished|complete)$/i,
  note: /^(?:note:|quick note:?|remember that|remember:|save (?:a )?note:?|jot down:?)\s*(.+)$/i,
  plan: /\b(plan my day|daily plan|day plan|plan for today|what should i (?:do|focus on) today|what'?s my day|today'?s plan|morning briefing|brief me|my briefing|plan today)\b/i,
  week: /\b(summar(?:y|ise|ize)|recap|review|round-?up)\b.*\b(this|last|past|previous) week\b|\bweek(?:ly)? (?:summary|recap|review)\b|what happened (this|last) week/i,
  mail: /\b(e-?mails?|inbox|mail)\b.*\b(need|reply|answer|important|action|summar|new|today|waiting)|\bsummar\w* (?:my )?(?:e-?mails?|inbox|mail)\b|who (?:do i need to|should i) (?:reply|email|get back)|\bsort (?:my )?(?:e-?mails?|inbox|mail)\b/i,
  find: /^(?:find|search(?: for)?|look (?:for|up)|show me|where did i (?:put|write|save|mention))\s+(.+?)\??$/i,
  help: /^(?:help|what can you do\??|commands|\?)$/i,
};
export function route(text) {
  const t = String(text || '').trim(); let m;
  if ((m = t.match(R.todo))) { const arg = (m[1] || m[2] || '').trim(); if (arg) return { intent: 'todo', arg }; }
  if ((m = t.match(R.doneMark))) return { intent: 'done', arg: m[1].trim() };
  if ((m = t.match(R.done))) return { intent: 'done', arg: m[1].trim() };
  if ((m = t.match(R.note))) return { intent: 'note', arg: m[1].trim() };
  if (R.plan.test(t)) return { intent: 'plan' };
  if (R.week.test(t)) return { intent: 'week', arg: /\b(last|past|previous)\b/i.test(t) ? 'last' : 'this' };
  if (R.mail.test(t)) return { intent: 'mail' };
  if ((m = t.match(R.find))) return { intent: 'find', arg: m[1].trim() };
  if (R.help.test(t)) return { intent: 'help' };
  return { intent: 'ask', arg: t };
}

const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const tidy = s => cap(String(s).trim().replace(/[.\s]+$/, ''));
function citer(docs) {
  const byId = new Map(docs.map(d => [d.id, d])), order = [];
  const ref = id => { if (!id || !byId.has(id)) return ''; let i = order.indexOf(id); if (i < 0) { order.push(id); i = order.length - 1; } return ` [${i + 1}]`; };
  const list = () => order.map((id, i) => { const d = byId.get(id); return { n: i + 1, id, title: d.title, source: d.source, area: d.area, snippet: String(d.text || '').slice(0, 280) }; });
  return { ref, list };
}
const dayName = d => d.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'short' });
const open = items => items.filter(t => !t.done && t.bucket !== 'old' && t.bucket !== 'snoozed');
const actionMail = ctx => ctx.docs.filter(d => d.source === 'Email' && ctx.mail?.get(d.id)?.action).sort((a, b) => (a.created || '').localeCompare(b.created || ''));

export async function run({ intent, arg }, ctx) {
  const today = ctx.today || new Date();
  if (intent === 'todo') {
    const text = tidy(arg), due = findDue(text, isoDay(today), today);
    const id = await ctx.addTodo(text);
    return { answer: `✅ Added to your to-dos: **${text}**${due ? ` — due ${friendly(due.due, today)}` : ''}.`, citations: [], undo: { type: 'delete', id, label: 'Undo' }, kind: 'action' };
  }
  if (intent === 'done') {
    const want = new Set(terms(arg)); let best = null, bs = 0;
    for (const t of open(ctx.items)) { const have = new Set(terms(t.text)); let hit = 0; for (const w of want) if (have.has(w)) hit++; const s = hit / Math.max(1, want.size); if (s > bs) { bs = s; best = t; } }
    if (!best || bs < 0.6) return { answer: `I couldn't find an open to-do like “${arg}”. Your open ones:\n${open(ctx.items).slice(0, 5).map(t => `- ${t.text}`).join('\n') || '- none 🎉'}`, citations: [], kind: 'action' };
    await ctx.setDone(best.tid, true);
    return { answer: `🎉 Ticked off: **${best.text}**`, citations: [], undo: { type: 'undone', tid: best.tid, label: 'Undo' }, kind: 'action' };
  }
  if (intent === 'note') {
    const text = tidy(arg), id = await ctx.addNote(text);
    return { answer: `📝 Saved a note: “${text}”. Ask me about it any time.`, citations: [], undo: { type: 'delete', id, label: 'Undo' }, kind: 'action' };
  }
  if (intent === 'plan') return dailyPlan(ctx, today);
  if (intent === 'week') return weekSummary(ctx, arg, today);
  if (intent === 'mail') return mailDigest(ctx);
  if (intent === 'find') {
    const hits = ctx.index.search(arg, 10), c = citer(ctx.docs);
    if (!hits.length) return { answer: `Nothing found for “${arg}”.`, citations: [], kind: 'find' };
    const lines = hits.map(h => { const d = h.doc || ctx.docs.find(x => x.id === h.id); return `- **${d.title}** · ${d.source}${d.area ? ' · ' + d.area : ''}${d.created ? ' · ' + String(d.created).slice(0, 10) : ''}${c.ref(d.id)}`; });
    return { answer: `Found ${hits.length} for “${arg}”:\n${lines.join('\n')}`, citations: c.list(), kind: 'find' };
  }
  if (intent === 'help') return { answer: HELP, citations: [], kind: 'help' };
  return ctx.answer(arg);
}

const HELP = `Here's what I can do — just type:
- **plan my day** — your top 3, emails to answer and what's coming up
- **remind me to email coach by Friday** — adds a to-do with a due date
- **done: air filter** — ticks off a to-do
- **note: Coach Kim likes early starts** — saves a quick note
- **summarise this week** (or last week)
- **which emails need a reply?**
- **find trailer** — searches notes, chats and emails
- or ask any question about your notes, e.g. *Who is Coach Riley?*`;

export function dailyPlan(ctx, today = ctx.today || new Date()) {
  const c = citer(ctx.docs), it = open(ctx.items), mails = actionMail(ctx);
  const by = b => it.filter(t => t.bucket === b).sort((a, b2) => (a.due || '').localeCompare(b2.due || ''));
  const overdue = by('overdue'), due0 = by('today'), soon = by('week').filter(t => daysBetween(today, parseDay(t.due)) <= 3);
  const todo = t => `${t.text} — ${t.bucket === 'overdue' ? `**overdue** (${t.when})` : t.bucket === 'today' ? '**due today**' : `due ${t.when}`}${c.ref(t.id)}`;
  const mailLine = d => `Reply to ${greetingName(d) || d.mail?.from?.name || 'them'} about “${d.title}”${c.ref(d.id)}`;
  const top = [...overdue.map(todo), ...due0.map(todo), ...mails.map(mailLine), ...soon.map(todo)].slice(0, 3);
  const used = new Set(top);
  const rest = [...overdue, ...due0].map(todo).filter(l => !used.has(l));
  const mailRest = mails.map(d => `- **${d.mail?.from?.name || d.mail?.from?.addr}** · ${d.title}: ${ctx.mail.get(d.id).ask || summarise(d, ctx.mail.get(d.id).category).replace(/^[^:]+:\s*/, '')}${c.ref(d.id)}`);
  const horizon = isoDay(addDays(today, 3));
  const dates = (ctx.brief.upcoming || []).filter(u => u.date >= isoDay(today) && u.date <= horizon).map(u => `- ${friendly(u.date, today)}: ${u.text}${c.ref(u.id)}`);
  const soonLines = soon.map(todo).filter(l => !used.has(l)).map(l => `- ${l}`);
  let a = `**Your plan for ${dayName(today)}**\n\n**Top 3**\n${top.length ? top.map((l, i) => `${i + 1}. ${l}`).join('\n') : '1. Nothing urgent — pick something you enjoy 🎉'}`;
  if (rest.length) a += `\n\n**Also due**\n${rest.map(l => `- ${l}`).join('\n')}`;
  a += `\n\n**Emails to answer (${mails.length})**\n${mailRest.join('\n') || '- none — inbox zero for action 🙌'}`;
  a += `\n\n**Coming up (next 3 days)**\n${[...soonLines, ...dates].join('\n') || '- nothing else in the next 3 days'}`;
  return { answer: a, citations: c.list(), kind: 'plan' };
}

export function weekSummary(ctx, which = 'this', today = ctx.today || new Date()) {
  const dow = (today.getDay() + 6) % 7, mon = addDays(today, -dow - (which === 'last' ? 7 : 0)), end = which === 'last' ? addDays(mon, 6) : today;
  const a0 = isoDay(mon), a1 = isoDay(end), inR = s => { const d = String(s || '').slice(0, 10); return d >= a0 && d <= a1; };
  const c = citer(ctx.docs);
  const notes = ctx.docs.filter(d => d.source !== 'Email' && inR(d.created)), mails = ctx.docs.filter(d => d.source === 'Email' && inR(d.created));
  const byArea = {}; for (const d of notes) byArea[d.area || 'Other'] = (byArea[d.area || 'Other'] || 0) + 1;
  const byCat = {}; for (const d of mails) { const k = ctx.mail?.get(d.id)?.category || 'Other'; byCat[k] = (byCat[k] || 0) + 1; }
  const decisions = (ctx.brief.decisions || []).filter(x => inR(x.created));
  const done = ctx.items.filter(t => t.done && inR(t.doneAt)), newT = ctx.items.filter(t => !t.done && inR(t.noteDate));
  const label = c2 => CATEGORIES.find(x => x.id === c2)?.label || c2;
  let a = `**${which === 'last' ? 'Last week' : 'This week'}** (${mon.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })} – ${end.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })})\n\n`;
  a += `- 📝 ${notes.length} new note${notes.length === 1 ? '' : 's'}${notes.length ? ': ' + Object.entries(byArea).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${v}`).join(', ') : ''}\n`;
  a += `- 📬 ${mails.length} email thread${mails.length === 1 ? '' : 's'}${mails.length ? ': ' + Object.entries(byCat).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${label(k)} ${v}`).join(', ') : ''}\n`;
  a += `- ✅ ${done.length} to-do${done.length === 1 ? '' : 's'} done, ${newT.length} new\n`;
  if (decisions.length) a += `\n**Decisions**\n${decisions.slice(0, 5).map(x => `- ${x.text}${c.ref(x.id)}`).join('\n')}\n`;
  if (done.length) a += `\n**Finished**\n${done.slice(0, 8).map(t => `- ${t.text}${c.ref(t.id)}`).join('\n')}\n`;
  const am = actionMail(ctx); if (am.length) a += `\n**Still waiting on you**\n${am.slice(0, 5).map(d => `- ${d.mail?.from?.name || d.mail?.from?.addr}: ${d.title}${c.ref(d.id)}`).join('\n')}\n`;
  return { answer: a.trim(), citations: c.list(), kind: 'week' };
}

export function mailDigest(ctx) {
  const c = citer(ctx.docs), mails = actionMail(ctx), all = ctx.docs.filter(d => d.source === 'Email');
  const skip = all.filter(d => ['Newsletters', 'Promotions', 'Spam-ish'].includes(ctx.mail?.get(d.id)?.category)).length;
  if (!all.length) return { answer: 'No emails yet — import a mailbox in 📬 Mail (an .mbox, .eml files or a Gmail Takeout zip).', citations: [], kind: 'mail' };
  let a = `**${mails.length} email${mails.length === 1 ? '' : 's'} need${mails.length === 1 ? 's' : ''} you**\n`;
  a += mails.map(d => `- **${d.mail?.from?.name || d.mail?.from?.addr}** — ${d.title}: ${(ctx.mail.get(d.id).ask || '').slice(0, 140)}${c.ref(d.id)}`).join('\n') || '- nothing waiting on you 🙌';
  a += `\n\nYou can skip ${skip} newsletter, promotion or spam-ish email${skip === 1 ? '' : 's'}. Open 📬 Mail for drafts.`;
  return { answer: a, citations: c.list(), kind: 'mail' };
}
