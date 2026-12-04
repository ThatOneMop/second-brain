// Command palette: pure matching / ranking helpers (the UI lives in app.js).
const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');


// 0 = no match. Higher is better.
export function scoreText(q, text) {
  q = norm(q).trim(); const t = norm(text);
  if (!q) return 1;
  if (t === q) return 100;
  if (t.startsWith(q)) return 80;
  const words = t.split(/[^\p{L}\p{N}]+/u);
  if (words.some(w => w.startsWith(q))) return 60;
  const at = t.indexOf(q);
  if (at >= 0) return 40 - Math.min(at, 20) / 4;
  return 0;
}

// Every word of the query must match the title or the keywords. Title matches weigh more.
export function rankCommands(query, cmds) {
  const words = norm(query).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return cmds.slice();
  const out = [];
  for (const c of cmds) {
    let total = 0, ok = true;
    for (const w of words) {
      const s = Math.max(scoreText(w, c.title), scoreText(w, c.keys) * 0.8);
      if (!s) { ok = false; break; }
      total += s;
    }
    if (ok) out.push({ c, s: total });
  }
  return out.sort((a, b) => b.s - a.s).map(x => x.c);
}

const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
export function highlight(text, q) {
  const t = String(text || ''), n = norm(q).trim();
  if (!n) return esc(t);
  const i = norm(t).indexOf(n);
  if (i < 0 || norm(t).length !== t.length) return esc(t);
  return esc(t.slice(0, i)) + '<mark>' + esc(t.slice(i, i + n.length)) + '</mark>' + esc(t.slice(i + n.length));
}
