// Which rich card (if any) belongs under an assistant answer.
const TODO_Q = /\b(to-?dos?|tasks?|due|overdue|what'?s on my (?:plate|list)|my list|reminders?)\b/i;
const MAIL_Q = /\b(e-?mails?|inbox|mail|reply to|needs? (?:a )?reply)\b/i;

export function cardFor(question, r = {}) {
  const q = String(question || '');
  if (r.kind === 'action' || r.kind === 'help' || r.backend === 'clone') return null;
  if (r.kind === 'plan' || r.kind === 'tasks') return 'todos';
  if (r.kind === 'mail') return 'mail';
  if (TODO_Q.test(q) && !MAIL_Q.test(q)) return 'todos';
  if (MAIL_Q.test(q)) return 'mail';
  return null;
}
