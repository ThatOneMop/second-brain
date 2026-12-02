// Daily briefing: open tasks, upcoming dates, decisions & rules.
import { cleanMd } from './text.js';
import { classify, BASE_AREAS } from './areas.js';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MON = MONTHS.map(m => m.slice(0, 3));
const MRX = `(${MONTHS.join('|')}|${MON.join('|')})`;
const DATE_RES = [
  [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:-|–|to)?\\s*(?:\\d{1,2}\\s*)?${MRX}\\.?,?\\s+(20\\d\\d)\\b`, 'gi'), 'dmy'],
  [new RegExp(`\\b${MRX}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d\\d)\\b`, 'gi'), 'mdy'],
  [/\b(20\d\d)-(\d\d)-(\d\d)\b/g, 'iso'],
];
const TASK_RES = [/^\s*[-*]\s*\[ \]\s*(.+)$/, /^\s*(?:[-*]\s*)?(?:\*\*)?(?:TODO|To do|To-do|Next action|Next step|Remember|Reminder|Don't forget)s?(?:\*\*)?\s*[:\-]\s*(.+)$/i];
const DONE = /\b(done|complete|completed|closed|cancelled|canceled|superseded)\b/i;
const DECISION = /^\s*[-*]?\s*(?:\*\*)?(Decision|Decided|Agreed|Rule|We will|I decided|[A-Z][a-z]+ wants|[A-Z][a-z]+ approved)\b(?:\*\*)?\s*[:\-]\s*(.{12,})$/i;
const SKIP_DATE = /\b(export(ed)?|snapshot|as of|asked|saved|written|updated|generated)\b/i;

const monthNum = m => { m = m.toLowerCase(); const i = MONTHS.indexOf(m); return (i >= 0 ? i : MON.indexOf(m.slice(0, 3))) + 1; };
function toDate(m, kind) {
  let y, mo, d;
  if (kind === 'dmy') { d = +m[1]; mo = monthNum(m[2]); y = +m[3]; }
  else if (kind === 'mdy') { mo = monthNum(m[1]); d = +m[2]; y = +m[3]; }
  else { y = +m[1]; mo = +m[2]; d = +m[3]; }
  if (!mo || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const clean = t => cleanMd(t).replace(/^[\s\-*>#|]+|[\s|]+$/g, '').replace(/^[0-9a-f]{12,}\s+(?:assistant|user)\s*:\s*/i, '').replace(/^[A-Z][\w ]{1,24}:\s+(?=I |I'|Here|Your|The )/, '');

export function build(docs, { today = new Date(), horizonDays = 180, areas = BASE_AREAS, limit = 40 } = {}) {
  const t0 = iso(today), t1 = iso(new Date(today.getTime() + horizonDays * 864e5));
  const tasks = [], upcoming = [], decisions = [], seen = new Set();
  for (const d of docs) {
    if (d.para === 'Archive') continue;
    let section = '';
    const item = (text) => {
      const a = classify(text, section, areas);
      return { text: clean(text), id: d.id, title: d.title, source: d.source, section, area: a !== 'Other' ? a : d.area };
    };
    for (let line of (d.text || '').split('\n')) {
      line = line.trim();
      if (!line || line.length > 1200) continue;
      if (/^#{1,6}\s/.test(line)) { section = clean(line); continue; }
      const tl = line.match(/(?:^|\| )title: ([^|]+)/), st = line.match(/(?:^|\| )status: ([^|]+)/);
      if (tl && st) {
        if (!DONE.test(st[1]) && !seen.has(tl[1].toLowerCase())) {
          seen.add(tl[1].toLowerCase()); const nx = line.match(/(?:^|\| )next_action: ([^|]+)/);
          tasks.push(item(`${tl[1].trim()} (${st[1].trim()})` + (nx ? ` → ${nx[1].trim().slice(0, 140)}` : '')));
        }
        continue;
      }
      if (line.length > 400) continue;
      for (const rx of TASK_RES) {
        const m = line.match(rx);
        if (m) { const t = clean(m[1]); if (!seen.has(t.toLowerCase()) && !DONE.test(t.split(' ')[0])) { seen.add(t.toLowerCase()); tasks.push(item(t)); } }
      }
      const m = line.match(DECISION);
      if (m) {
        const t = /^(rule|[a-z]+ wants|[a-z]+ approved)$/i.test(m[1]) ? `${m[1]}: ${m[2]}` : m[2];
        if (!seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); decisions.push({ ...item(t), created: d.created }); }
      }
      if (SKIP_DATE.test(line)) continue;
      for (const [rx, kind] of DATE_RES) {
        rx.lastIndex = 0; let mm;
        while ((mm = rx.exec(line))) {
          const day = toDate(mm, kind);
          if (day && day >= t0 && day <= t1) {
            const key = day + clean(line).slice(0, 80).toLowerCase();
            if (!seen.has(key)) { seen.add(key); upcoming.push({ date: day, ...item(line.slice(0, 260)) }); }
          }
        }
      }
    }
  }
  upcoming.sort((a, b) => a.date.localeCompare(b.date));
  decisions.sort((a, b) => (b.created || '').localeCompare(a.created || ''));
  return { today: t0, tasks: tasks.slice(0, limit * 2), upcoming: upcoming.slice(0, limit), decisions: decisions.slice(0, limit),
    counts: { tasks: tasks.length, upcoming: upcoming.length, decisions: decisions.length } };
}

// Weekly review (Pro): what changed in the last 7 days, what's coming in the next 14, and projects going quiet.
export function weeklyReview(docs, brief, today = new Date()) {
  const day = 864e5, t0 = today.getTime();
  const when = d => Date.parse(d.created || d.added || '') || 0;
  const recent = docs.filter(d => t0 - when(d) <= 7 * day && when(d) <= t0 + day);
  const byArea = {}; for (const d of recent) byArea[d.area] = (byArea[d.area] || 0) + 1;
  const soon = brief.upcoming.filter(u => { const x = Date.parse(u.date); return x >= t0 - day && x - t0 <= 14 * day; });
  const quiet = docs.filter(d => d.para === 'Project' && t0 - when(d) > 30 * day && when(d) > 0);
  const recentIds = new Set(recent.map(d => d.id));
  return {
    newNotes: recent.length, byArea: Object.entries(byArea).sort((a, b) => b[1] - a[1]),
    decisions: brief.decisions.filter(x => recentIds.has(x.id)).slice(0, 8),
    tasks: brief.tasks.slice(0, 8), soon, quiet: quiet.slice(0, 6),
  };
}
