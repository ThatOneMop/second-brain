// Small, safe Markdown renderer for chat messages. Everything is HTML-escaped first; only our own tags are added.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function inline(s, cites) {
  const codes = [];
  let h = esc(s).replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  h = h.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  h = h.replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)\*(?!\w)/g, '$1<i>$2</i>');
  h = h.replace(/(^|[^_\w])_(?!\s)([^_\n]+?)_(?!\w)/g, '$1<i>$2</i>');
  h = h.replace(/\[(\d+)\]/g, (m, n) => { const c = cites[+n - 1]; return c ? `<button type="button" class="cite" data-id="${esc(c.id)}" aria-label="Source ${n}: ${esc(c.title)}">[${n}]</button>` : m; });
  return h.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[+i]}</code>`);
}

export function renderMarkdown(text, cites = []) {
  const lines = String(text ?? '').replace(/\r/g, '').split('\n');
  let out = '', list = null, para = [], code = null;
  const flushPara = () => { if (para.length) { out += `<p>${para.map(l => inline(l, cites)).join('<br>')}</p>`; para = []; } };
  const closeList = () => { if (list) { out += `</${list}>`; list = null; } };
  for (const raw of lines) {
    if (code !== null) { if (/^\s*```/.test(raw)) { out += `<pre class="md-code"><code>${esc(code.join('\n'))}</code></pre>`; code = null; } else code.push(raw); continue; }
    if (/^\s*```/.test(raw)) { flushPara(); closeList(); code = []; continue; }
    const line = raw.trimEnd();
    if (!line.trim()) { flushPara(); closeList(); continue; }
    let m;
    if ((m = /^(#{1,4})\s+(.*)$/.exec(line))) { flushPara(); closeList(); const n = Math.min(m[1].length + 2, 6); out += `<h${n} class="md-h">${inline(m[2], cites)}</h${n}>`; continue; }
    if ((m = /^\s*[-*•]\s+(.*)$/.exec(line))) { flushPara(); if (list !== 'ul') { closeList(); out += '<ul>'; list = 'ul'; } out += `<li>${inline(m[1], cites)}</li>`; continue; }
    if ((m = /^\s*(\d{1,3})[.)]\s+(.*)$/.exec(line))) { flushPara(); if (list !== 'ol') { closeList(); out += `<ol${m[1] !== '1' ? ` start="${+m[1]}"` : ''}>`; list = 'ol'; } out += `<li>${inline(m[2], cites)}</li>`; continue; }
    if (/^\s*>\s?/.test(line)) { flushPara(); closeList(); out += `<blockquote>${inline(line.replace(/^\s*>\s?/, ''), cites)}</blockquote>`; continue; }
    closeList(); para.push(line);
  }
  if (code !== null) out += `<pre class="md-code"><code>${esc(code.join('\n'))}</code></pre>`;
  flushPara(); closeList();
  return out;
}
