// v0.7: every theme has a full palette and meets WCAG AA contrast. Parses web-app/themes.css (no browser needed).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { THEMES } from '../web-app/js/themes.js';

const css = fs.readFileSync(new URL('../web-app/themes.css', import.meta.url), 'utf8');
const blocks = {};
for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  const sel = m[1]; const id = (sel.match(/^\s*(?::root)?\[data-look=(\w+)\]/m) || sel.match(/\[data-look=(\w+)\]\s*$/) || [])[1];
  if (!id || /data-accent|data-tone/.test(sel)) continue;
  const t = {}; for (const d of m[2].matchAll(/--([\w-]+)\s*:\s*([^;]+);?/g)) t[d[1]] = d[2].trim();
  blocks[id] = { ...(blocks[id] || {}), ...t };
}
// the base (dark) tokens come from :root; other looks override them
const base = (() => { const m = css.match(/:root\s*,\s*\[data-look=dark\]\s*\{([^{}]*)\}/); const t = {}; if (m) for (const d of m[1].matchAll(/--([\w-]+)\s*:\s*([^;]+);?/g)) t[d[1]] = d[2].trim(); return t; })();
const look = id => ({ ...(id === 'dark' ? {} : base), ...(blocks[id] || {}), ...(id === 'dark' ? base : {}) });

const lum = hex => { const c = hex.replace('#', ''), f = c.length === 3 ? [...c].map(x => x + x).join('') : c.slice(0, 6); const v = [0, 2, 4].map(i => parseInt(f.slice(i, i + 2), 16) / 255).map(u => u <= .03928 ? u / 12.92 : ((u + .055) / 1.055) ** 2.4); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
const isHex = v => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v || '');

const NEW = ['aurora', 'ocean', 'neon', 'mono'];
const REQUIRED = ['bg', 'bg2', 'panel', 'card', 'field', 'ink', 'muted', 'acc', 'acc2', 'on-acc', 'ok', 'warn', 'gold'];
const ids = THEMES.filter(t => t.id !== 'auto').map(t => t.id);

test('theme list: Auto + the 7 originals + 4 new standouts, unique ids', () => {
  assert.equal(new Set(THEMES.map(t => t.id)).size, THEMES.length);
  for (const id of ['auto', 'light', 'dark', 'midnight', 'forest', 'sunset', 'paper', 'contrast', ...NEW]) assert.ok(THEMES.some(t => t.id === id), id);
});
test('every theme has a name, a one-line note and a tone', () => {
  for (const t of THEMES) { assert.ok(t.name && t.note, t.id); if (t.id !== 'auto') assert.match(t.tone, /^(light|dark)$/, t.id); }
});
for (const id of ids) {
  test(`${id}: full palette of solid colours`, () => {
    const t = look(id);
    for (const k of REQUIRED) assert.ok(isHex(t[k]), `${id} --${k} should be a hex colour, got ${t[k]}`);
    assert.ok(t['glow1'] && t['glow2'], `${id} needs ambient glows`);
  });
  test(`${id}: WCAG AA contrast`, () => {
    const t = look(id), bad = [];
    const need = (fg, bg, min) => { const r = ratio(t[fg], t[bg]); if (r < min) bad.push(`${fg} on ${bg} = ${r.toFixed(2)} (< ${min})`); };
    for (const s of ['bg', 'bg2', 'panel', 'card', 'field']) { need('ink', s, 7); need('muted', s, 4.5); }
    for (const s of ['bg', 'card', 'panel']) { for (const f of ['acc', 'acc2', 'ok', 'warn', 'gold']) need(f, s, 4.5); }
    need('on-acc', 'acc', 4.5); need('on-acc', 'acc2', 4.5);
    assert.deepEqual(bad, []);
  });
}
test('new themes are distinct: no two share a background and an accent', () => {
  const seen = new Set();
  for (const id of ids) { const t = look(id), k = t.bg + t.acc; assert.ok(!seen.has(k), id + ' duplicates another theme'); seen.add(k); }
});
test('theme.js knows every theme id', () => {
  const js = fs.readFileSync(new URL('../web-app/js/theme.js', import.meta.url), 'utf8');
  for (const id of ids) assert.ok(js.includes("'" + id + "'") || js.includes(id + ':'), id);
});
