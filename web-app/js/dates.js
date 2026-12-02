// Due dates in plain English, read relative to the day the note was written.
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MRX = `(${MONTHS.map(m => m.slice(0, 3) + (m.length > 3 ? `(?:${m.slice(3)})?` : '')).join('|')}|sept)\\.?`;
const DRX = `(${DAYS.map(d => d.slice(0, 3) + `(?:${d.slice(3)})?`).join('|')}|tues|thurs)`;
const KW = `(?:due|by|on|before|until|till|for|this|next|deadline|ends?)`;

export const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function parseDay(s) { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const daysBetween = (a, b) => Math.round((parseDay(isoDay(b)) - parseDay(isoDay(a))) / 864e5);
const mon = s => { s = s.toLowerCase().replace('.', ''); return s === 'sept' ? 8 : MONTHS.findIndex(m => m.startsWith(s.slice(0, 3))); };
const dow = s => { s = s.toLowerCase(); return DAYS.findIndex(d => d.startsWith(s.slice(0, 3))); };
function valid(y, m, d) { const x = new Date(y, m, d); return x.getMonth() === m && x.getDate() === d ? x : null; }
// a date with no year: the next one on/after (base - 60 days)
function noYear(base, m, d) { let x = valid(base.getFullYear(), m, d); if (x && daysBetween(base, x) < -60) x = valid(base.getFullYear() + 1, m, d); return x; }

// -> {due: 'YYYY-MM-DD', phrase} | null
export function findDue(text, baseIso, today = new Date()) {
  const t = String(text || ''); const base = parseDay(baseIso) || parseDay(isoDay(today));
  let m;
  if ((m = /\b(20\d\d)-(\d\d)-(\d\d)\b/.exec(t))) { const x = valid(+m[1], +m[2] - 1, +m[3]); if (x) return { due: isoDay(x), phrase: m[0] }; }
  if ((m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+${MRX}(?:,?\\s+(20\\d\\d))?\\b`, 'i').exec(t))) {
    const x = m[3] ? valid(+m[3], mon(m[2]), +m[1]) : noYear(base, mon(m[2]), +m[1]); if (x) return { due: isoDay(x), phrase: m[0] };
  }
  if ((m = new RegExp(`\\b${MRX}\\s+(\\d{1,2})(st|nd|rd|th)?(?:,?\\s+(20\\d\\d))?\\b`, 'i').exec(t)) && !(/^may$/i.test(m[1]) && !m[3] && !m[4])) {
    m = [m[0], m[1], m[2], m[4]];
    const x = m[3] ? valid(+m[3], mon(m[1]), +m[2]) : noYear(base, mon(m[1]), +m[2]); if (x) return { due: isoDay(x), phrase: m[0] };
  }
  if ((m = new RegExp(`\\b${KW}\\s+(\\d{1,2})\\/(\\d{1,2})(?:\\/(\\d{2,4}))?\\b`, 'i').exec(t))) {   // Australian day/month
    const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : null;
    const x = y ? valid(y, +m[2] - 1, +m[1]) : noYear(base, +m[2] - 1, +m[1]); if (x) return { due: isoDay(x), phrase: m[0] };
  }
  if ((m = /\b(?:today|tonight|this (?:morning|afternoon|evening))\b/i.exec(t))) return { due: isoDay(base), phrase: m[0] };
  if ((m = /\b(?:the )?day after tomorrow\b/i.exec(t))) return { due: isoDay(addDays(base, 2)), phrase: m[0] };
  if ((m = /\btomorrow\b/i.exec(t))) return { due: isoDay(addDays(base, 1)), phrase: m[0] };
  if ((m = /\bin (\d{1,3}|a|one|two|three|four|five|six|seven) (day|week|fortnight)s?\b/i.exec(t))) {
    const n = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 }[m[1].toLowerCase()] || +m[1];
    return { due: isoDay(addDays(base, n * { day: 1, week: 7, fortnight: 14 }[m[2].toLowerCase()])), phrase: m[0] };
  }
  if ((m = new RegExp(`\\b(${KW})\\s+${DRX}\\b`, 'i').exec(t))) {
    const want = dow(m[2]); let n = (want - base.getDay() + 7) % 7;
    if (/^next$/i.test(m[1])) n = n === 0 ? 7 : n <= 2 ? n + 7 : n;   // "next Friday" said on a Wednesday = a week on Friday
    return { due: isoDay(addDays(base, n)), phrase: m[0] };
  }
  if ((m = /\b(?:by |before |until )?(?:the )?end of (?:the |this )?(week|month)\b/i.exec(t))) {
    const x = m[1].toLowerCase() === 'week' ? addDays(base, (7 - base.getDay()) % 7) : new Date(base.getFullYear(), base.getMonth() + 1, 0);
    return { due: isoDay(x), phrase: m[0] };
  }
  if ((m = /\bnext week\b/i.exec(t))) return { due: isoDay(addDays(base, ((8 - base.getDay()) % 7) || 7)), phrase: m[0] };   // next Monday
  if ((m = /\bthis week(?:end)?\b/i.exec(t))) return { due: isoDay(addDays(base, (6 - base.getDay() + 7) % 7)), phrase: m[0] };
  return null;
}

// Overdue / Today / This week / Later / No date, plus Old for very stale relative dates
export function bucket(due, today = new Date(), relative = false) {
  if (!due) return 'nodate';
  const n = daysBetween(today, parseDay(due));
  if (n < 0) return relative && n < -90 ? 'old' : 'overdue';
  if (n === 0) return 'today';
  if (n <= 7) return 'week';
  return 'later';
}
export function friendly(due, today = new Date()) {
  if (!due) return '';
  const n = daysBetween(today, parseDay(due)), d = parseDay(due);
  if (n === 0) return 'today'; if (n === 1) return 'tomorrow'; if (n === -1) return 'yesterday';
  if (n < 0) return `${-n} days ago`;
  if (n < 7) return d.toLocaleDateString('en-AU', { weekday: 'long' });
  return d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
}
