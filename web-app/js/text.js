// Tokenising, stemming, sentence splitting shared by search and brain.
export const STOP = new Set(('a an and are as at be by can did do does for from has have how i in is it its me my of on or our so that the this to was what whats ' +
  'when where which who why will with you your about any there their them they get got im ive id we us been being were would could should just also than then ' +
  'into out up down over more most some such only own same very s t don now tell know').split(' '));

export function stem(w) {
  if (w.length <= 4) return w;
  for (const suf of ['ations', 'ation', 'ings', 'ing', 'ions', 'ion', 'ies', 'ers', 'er', 'ed', 'es', 'ly', 's']) {
    if (w.length > suf.length + 3 && w.endsWith(suf)) {
      let r = w.slice(0, -suf.length);
      if (['ing', 'ed', 'er', 'ers', 'ings'].includes(suf) && /([b-df-hj-km-np-tv-z])\1$/.test(r) && !/(ll|ss|zz)$/.test(r)) r = r.slice(0, -1);
      return r;
    }
  }
  if (w.length > 5 && w.endsWith('e')) return w.slice(0, -1);
  return w;
}

export function tokens(text) {
  return (String(text || '').toLowerCase().match(/[a-z0-9]+(?:'[a-z]+)?/g) || []).map(t => t.replace(/'[a-z]+$/, ''));
}

export function terms(text) {
  return tokens(text).filter(t => !STOP.has(t) && t.length > 1).map(stem);
}

export function cleanMd(t) {
  return String(t || '').replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1').replace(/\*\*|__|`/g, '').replace(/https?:\/\/\S+/g, m => m.length > 60 ? m.slice(0, 57) + '…' : m);
}

export function sentences(text) {
  const t = cleanMd(text).replace(/[ \t]+/g, ' ');
  // a short line (a bullet, a chat turn) stays whole so it keeps its subject; long lines split into sentences; headings are skipped
  const parts = t.split(/\n+/).filter(l => !/^\s*#{1,6}\s/.test(l)).flatMap(l => l.length <= 240 ? [l] : l.split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/));
  return parts.map(s => s.trim().replace(/^[-*#|>\s]+/, '').replace(/^[0-9a-f]{12,}\s+(?:assistant|user)\s*:\s*/i, '').replace(/\s*\|\s*$/, '')).filter(s => s.length >= 15 && s.length <= 450);
}

export function chunk(text, size = 900) {
  const pieces = [];
  for (let p of String(text || '').split(/\n\s*\n/)) {
    p = p.trim();
    while (p.length > size) { let cut = p.lastIndexOf('\n', size); if (cut < size / 2) cut = p.lastIndexOf('. ', size) + 1; if (cut < size / 2) cut = size; pieces.push(p.slice(0, cut)); p = p.slice(cut).trim(); }
    if (p) pieces.push(p);
  }
  const out = []; let cur = '';
  for (const p of pieces) { if (cur && cur.length + p.length + 2 > size) { out.push(cur); cur = p; } else cur = cur ? cur + '\n\n' + p : p; }
  if (cur) out.push(cur);
  return out.length ? out : [''];
}
