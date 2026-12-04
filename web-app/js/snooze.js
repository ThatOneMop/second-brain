// Snoozing a to-do: push it out of the way until a later day. The original due date is kept.
import { isoDay, addDays } from './dates.js';

// kind: 'tomorrow' | 'week' (the next Monday) | 'YYYY-MM-DD'
export function snoozeDate(kind, today = new Date()) {
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (kind === 'tomorrow') return isoDay(addDays(t, 1));
  if (kind === 'week') { const n = ((8 - t.getDay()) % 7) || 7; return isoDay(addDays(t, n)); }
  return /^\d{4}-\d\d-\d\d$/.test(kind) ? kind : '';
}

// Parse an Australian day/month/year date typed by the user: "5/12/2026", "05-12-2026", "5.12.26". -> 'YYYY-MM-DD' | ''
export function parseAuDate(s) {
  const m = /^\s*(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{2}|\d{4})\s*$/.exec(String(s || ''));
  if (!m) return '';
  const d = +m[1], mo = +m[2], y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
  const x = new Date(y, mo - 1, d);
  if (x.getFullYear() !== y || x.getMonth() !== mo - 1 || x.getDate() !== d) return '';
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
export function formatAuDate(iso) { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; }
