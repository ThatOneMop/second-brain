// Snoozing a to-do: push it out of the way until a later day. The original due date is kept.
import { isoDay, addDays } from './dates.js';

// kind: 'tomorrow' | 'week' (the next Monday) | 'YYYY-MM-DD'
export function snoozeDate(kind, today = new Date()) {
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (kind === 'tomorrow') return isoDay(addDays(t, 1));
  if (kind === 'week') { const n = ((8 - t.getDay()) % 7) || 7; return isoDay(addDays(t, n)); }
  return /^\d{4}-\d\d-\d\d$/.test(kind) ? kind : '';
}
