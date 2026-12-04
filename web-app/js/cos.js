// Chief-of-staff views: to-dos with due dates, area status board, "what changed", weekly digest, calendar export.
import { PRODUCT_NAME } from './config.js';
import { hash } from './db.js';
import { classify, scores } from './areas.js';
import { findDue, bucket, friendly, isoDay, parseDay, addDays, daysBetween } from './dates.js';

export const taskId = (t) => hash((t.id || '') + '|' + String(t.text || '').toLowerCase());
const dayOf = d => (d && (d.created || d.added || '').slice(0, 10)) || '';
const ABSOLUTE = /\d{4}|\d{1,2}\s*[a-z]{3}|[a-z]{3}\w*\.?\s+\d|\d\/\d/i;

// a to-do / decision / date in a mixed note (e.g. "this week": swim + school + bikes) belongs to the area its own
// words point to; in a note that is clearly about one area it stays with the note
const mixedCache = new WeakMap();
function isMixed(d, areas) {
  if (!d) return false; if (mixedCache.has(d)) return mixedCache.get(d);
  const sc = Object.values(scores((d.title || '') + ' ' + (d.text || '').slice(0, 20000), areas)), tot = sc.reduce((a, b) => a + b, 0);
  const m = sc.length > 1 && Math.max(...sc) / tot < 0.6; mixedCache.set(d, m); return m;
}
export const areaOf = (t, areas, d) => { if (!areas || (d && !isMixed(d, areas))) return t.area; const a = classify(t.text || '', '', areas); return a === 'Other' ? t.area : a; };

// brief.tasks + per-task state {done, doneAt, due} -> to-do items
export function todos(brief, docs, state = {}, today = new Date(), areas = null) {
  const byId = new Map(docs.map(d => [d.id, d]));
  return brief.tasks.map(t => {
    const tid = taskId(t), st = state[tid] || {}, d = byId.get(t.id);
    const found = findDue(t.text, dayOf(d), today);
    const due = st.due || found?.due || '';
    const relative = !st.due && found && !ABSOLUTE.test(found.phrase);
    const area = areaOf(t, areas, d);
    const snooze = !st.done && st.snooze && st.snooze > isoDay(today) ? st.snooze : '';
    return { ...t, area, text: t.text.charAt(0).toUpperCase() + t.text.slice(1), tid, due, phrase: found?.phrase || '', done: !!st.done, doneAt: st.doneAt || '', snooze, bucket: st.done ? 'done' : snooze ? 'snoozed' : bucket(due, today, relative), when: friendly(due, today), noteDate: dayOf(d) };
  });
}

export const BUCKETS = [['overdue', 'Overdue'], ['today', 'Today'], ['week', 'Next 7 days'], ['later', 'Later'], ['nodate', 'No date'], ['snoozed', 'Snoozed'], ['old', 'Old (from notes over 3 months back)'], ['done', 'Done']];
export function grouped(items) {
  const g = Object.fromEntries(BUCKETS.map(([k]) => [k, []]));
  for (const t of items) g[t.bucket].push(t);
  for (const k of Object.keys(g)) g[k].sort((a, b) => (a.due || '9').localeCompare(b.due || '9') || (b.noteDate || '').localeCompare(a.noteDate || ''));
  g.done.sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
  return g;
}

// Per-area status board
export function board(docs, brief, items, areas, today = new Date()) {
  const out = new Map(), byId = new Map(docs.map(d => [d.id, d]));
  const get = a => { if (!out.has(a)) out.set(a, { area: a, notes: 0, last: '', open: 0, overdue: 0, next: null, decision: null, projects: 0 }); return out.get(a); };
  for (const d of docs) { if (d.para === 'Archive') continue; const b = get(d.area || 'Other'); b.notes++; const day = dayOf(d); if (day > b.last) b.last = day; if (d.para === 'Project') b.projects++; }
  for (const t of items) {
    if (t.done || t.bucket === 'old') continue; const b = get(t.area || 'Other'); b.open++;
    if (t.bucket === 'overdue') b.overdue++;
    if (t.due && t.bucket !== 'overdue' && (!b.next || t.due < b.next.due)) b.next = t;
  }
  for (const x of brief.decisions) { const b = out.get(areaOf(x, areas, byId.get(x.id))); if (b && (!b.decision || (x.created || '') > (b.decision.created || ''))) b.decision = x; }
  for (const u of brief.upcoming) { const b = out.get(areaOf(u, areas, byId.get(u.id))); if (b && (!b.next || u.date < b.next.due)) b.next = { text: u.text, due: u.date, id: u.id, when: friendly(u.date, today) }; }
  const rank = { attention: 0, active: 1, quiet: 2 };
  return [...out.values()].filter(b => b.area !== 'Other' || b.open || b.next).map(b => {
    const age = b.last ? daysBetween(parseDay(b.last), today) : 999;
    const status = b.overdue ? 'attention' : age <= 14 ? 'active' : 'quiet';
    return { ...b, age, status, lastWhen: b.last ? (age <= 0 ? 'today' : age === 1 ? 'yesterday' : `${age} days ago`) : 'no dates' };
  }).sort((a, b) => rank[a.status] - rank[b.status] || b.open - a.open || b.notes - a.notes);
}

// What changed since the last visit. snapshot() is saved when you leave the app.
export function snapshot(docs, items, brief, at = new Date()) {
  return { at: at.toISOString(), docs: docs.map(d => d.id), open: items.filter(t => !t.done).map(t => t.tid), overdue: items.filter(t => t.bucket === 'overdue').map(t => t.tid),
    decisions: brief.decisions.map(x => hash(x.id + x.text)) };
}
export function changes(prev, docs, items, brief) {
  if (!prev || !prev.at) return null;
  const has = new Set(prev.docs || []), open = new Set(prev.open || []), od = new Set(prev.overdue || []), dec = new Set(prev.decisions || []);
  const newDocs = docs.filter(d => !has.has(d.id));
  const areas = {}; for (const d of newDocs) areas[d.area] = (areas[d.area] || 0) + 1;
  return {
    since: prev.at, newDocs, areas: Object.entries(areas).sort((a, b) => b[1] - a[1]),
    newTasks: items.filter(t => !t.done && t.bucket !== 'old' && !open.has(t.tid)),
    nowOverdue: items.filter(t => t.bucket === 'overdue' && !od.has(t.tid)),
    finished: items.filter(t => t.done && t.doneAt && t.doneAt > prev.at),
    decisions: brief.decisions.filter(x => !dec.has(hash(x.id + x.text))),
  };
}

// Weekly digest as Markdown (Pro)
export function digest({ docs, brief, items, boardRows, review, name = '', today = new Date() }) {
  const g = grouped(items);
  const line = t => `- ${t.text}${t.when ? ` — **${t.when}**` : ''} _(${t.title})_`;
  let md = `# Weekly digest${name ? ` for ${name}` : ''} — ${today.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}\n\n`;
  md += `**This week:** ${review.newNotes} new note${review.newNotes === 1 ? '' : 's'}${review.byArea.length ? ' (' + review.byArea.map(([a, n]) => `${a} ${n}`).join(', ') + ')' : ''}, ` +
        `${g.overdue.length} overdue, ${g.today.length + g.week.length} due in the next 7 days.\n`;
  if (g.overdue.length) md += `\n## ⚠️ Overdue\n${g.overdue.slice(0, 10).map(line).join('\n')}\n`;
  const soon = [...g.today, ...g.week];
  if (soon.length) md += `\n## 📅 Due in the next 7 days\n${soon.slice(0, 12).map(line).join('\n')}\n`;
  const ups = brief.upcoming.filter(u => u.date <= isoDay(addDays(today, 14)));
  if (ups.length) md += `\n## 🗓️ Coming up (14 days)\n${ups.slice(0, 8).map(u => `- **${friendly(u.date, today)}** — ${u.text}`).join('\n')}\n`;
  if (review.decisions.length) md += `\n## ✅ Decisions this week\n${review.decisions.map(d => `- ${d.text}`).join('\n')}\n`;
  md += `\n## 📋 Areas\n${boardRows.map(b => `- **${b.area}** — ${{ attention: '🟠 needs attention', active: '🟢 active', quiet: '⚪ quiet' }[b.status]} · ${b.open} open${b.overdue ? `, ${b.overdue} overdue` : ''} · last note ${b.lastWhen}`).join('\n')}\n`;
  if (review.quiet.length) md += `\n## 💤 Projects gone quiet (30+ days)\n${review.quiet.map(d => `- ${d.title}`).join('\n')}\n`;
  if (g.done.length) md += `\n## 🎉 Done recently\n${g.done.slice(0, 8).map(t => `- ~~${t.text}~~`).join('\n')}\n`;
  return md + `\n_Made by ${PRODUCT_NAME} on this device._\n`;
}

// Calendar file (Pro): one all-day event per dated to-do, with a 9am reminder
export function toICS(items, now = new Date()) {
  const esc = s => String(s).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const fold = l => { const out = []; while (l.length > 74) { out.push(l.slice(0, 74)); l = ' ' + l.slice(74); } out.push(l); return out.join('\r\n'); };
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const ev = items.filter(t => t.due && !t.done).map(t => {
    const d = t.due.replace(/-/g, ''), d2 = isoDay(addDays(parseDay(t.due), 1)).replace(/-/g, '');
    return ['BEGIN:VEVENT', `UID:${t.tid}@second-brain`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${d2}`, `SUMMARY:${esc(t.text)}`,
      `DESCRIPTION:${esc(`From your note "${t.title}" (${PRODUCT_NAME})`)}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(t.text)}`, 'TRIGGER;RELATED=START:PT9H', 'END:VALARM', 'END:VEVENT'].map(fold).join('\r\n');
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${PRODUCT_NAME}//To-dos//EN`, 'CALSCALE:GREGORIAN', ...ev, 'END:VCALENDAR', ''].join('\r\n');
}
