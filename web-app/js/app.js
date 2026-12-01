// UI wiring for Second Brain (no framework).
import { Store } from './db.js';
import { Index } from './search.js';
import { build as buildBrief, weeklyReview } from './briefing.js';
import { verifyKey, isPro, canUse, noteRoom, PRO_FEATURES, FREE_NOTE_LIMIT } from './licence.js';
import { encryptBackup, decryptBackup, isEncrypted } from './vault.js';
import { CONFIG } from './config.js';
import { answer } from './brain.js';
import { importFiles, platforms } from './importers.js';
import { makeZip } from './zip.js';
import { HOWTO } from './howto.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PARA = ['Project', 'Area', 'Resource', 'Archive'];
let store, index, brief, chatHist = [];
const lib = { para: '', area: '', tag: '', q: '', shown: 60 };

function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), ms); }

function rebuild() {
  index = Index.build(store.docs);
  brief = buildBrief(store.docs, { areas: store.areas() });
  const has = store.docs.length > 0;
  $('#welcome').classList.toggle('hidden', has);
  $('#suggest').classList.toggle('hidden', !has);
  const areas = [...new Set(store.docs.map(d => d.area))].sort();
  $('#askarea').innerHTML = '<option value="">All</option>' + areas.map(a => `<option>${esc(a)}</option>`).join('');
  $('#mArea').innerHTML = [...new Set([...Object.keys(store.areas()), 'Other', ...areas])].map(a => `<option>${esc(a)}</option>`).join('');
  renderSuggest();
  applyPro();
}

// ---------- Pro ----------
const pro = () => isPro(store.settings);
function applyPro() {
  const on = pro();
  $('#proBadge').classList.toggle('hidden', !on);
  $$('.pro-lock').forEach(l => l.classList.toggle('hidden', on));
  $$('.radio.ai').forEach(r => { r.classList.toggle('locked', !on); r.querySelector('input').disabled = !on; });
  $('#backupEnc').disabled = false;
}
function upsell(feature) { return `<div class="upsell"><p><span class="lock">PRO</span> <b>${esc(PRO_FEATURES[feature] || 'This')}</b> is part of Second Brain Pro (${esc(CONFIG.proPrice)}, ${esc(CONFIG.proPriceNote)}).</p><button class="ghost" data-go="set">See Pro</button></div>`; }
document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) { show(g.dataset.go); if (g.dataset.go === 'set') $('#procard').scrollIntoView({ block: 'start' }); } });
async function activateKey(key, quiet = false) {
  const r = await verifyKey(key);
  if (!r.ok) { if (!quiet) $('#licMsg').textContent = '❌ ' + r.reason; return r; }
  await store.saveSettings({ licence: { plan: r.plan, id: r.id, key: key.trim().replace(/\s+/g, ''), activated: new Date().toISOString() } });
  rebuild(); renderSettings(); toast('⭐ Pro unlocked — thank you!');
  return r;
}

// ---------- Ask ----------
function fmt(text, cites) {
  let h = esc(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  h = h.replace(/\[(\d+)\]/g, (m, n) => { const c = cites[n - 1]; return c ? `<button type="button" class="cite" data-id="${esc(c.id)}" aria-label="Source ${n}: ${esc(c.title)}">[${n}]</button>` : m; });
  let out = '', inList = false;
  for (const l of h.split('\n')) {
    if (/^\s*[-*•]\s+/.test(l)) { if (!inList) { out += '<ul>'; inList = true; } out += '<li>' + l.replace(/^\s*[-*•]\s+/, '') + '</li>'; }
    else { if (inList) { out += '</ul>'; inList = false; } out += l ? l + '<br>' : ''; }
  }
  return out + (inList ? '</ul>' : '');
}
function addMsg(who, html) {
  const d = document.createElement('div'); d.className = 'msg ' + who; d.innerHTML = `<div class="bubble">${html}</div>`;
  $('#chat').appendChild(d); d.scrollIntoView({ behavior: 'smooth', block: 'end' }); return d;
}
async function ask(q) {
  if (!store.docs.length) { toast('Import some data first (or try the example data)'); return; }
  addMsg('me', esc(q));
  const wait = addMsg('bot', '<span class="dots"><span></span><span></span><span></span></span>');
  let r;
  const settings = canUse(store.settings, 'ai') ? store.settings : { ...store.settings, backend: 'offline' };
  try { r = await answer(q, { index, docs: store.docs, brief, settings, history: chatHist, filter: { area: $('#askarea').value || undefined }, areas: store.areas() }); }
  catch (e) { r = { answer: 'Something went wrong: ' + e.message, citations: [], backend: 'error' }; }
  let h = fmt(r.answer, r.citations || []);
  if (r.citations?.length) h += '<div class="sources"><b>Sources</b>' + r.citations.map(c => `<button class="src" data-id="${esc(c.id)}">[${c.n}] ${esc(c.title)} <span class="tag">${esc(c.source)}</span><span class="tag">${esc(c.area)}</span></button>`).join('') + '</div>';
  if (r.note) h += `<div class="note">⚠️ ${esc(r.note)}</div>`;
  h += `<div class="meta">${r.backend === 'offline' ? '🔒 offline brain' : r.backend === 'openrouter' ? '✨ OpenRouter · ' + esc(store.settings.openrouterModel) : r.backend === 'ollama' ? '🦙 Ollama · ' + esc(store.settings.ollamaModel) : ''}</div>`;
  wait.querySelector('.bubble').innerHTML = h;
  wait.scrollIntoView({ behavior: 'smooth', block: 'end' });
  chatHist.push({ role: 'user', content: q }, { role: 'assistant', content: r.answer });
}
function renderSuggest() {
  const areas = Object.entries(store.docs.reduce((a, d) => (a[d.area] = (a[d.area] || 0) + 1, a), {})).sort((a, b) => b[1] - a[1]).map(([a]) => a).filter(a => a !== 'Other');
  const ex = ['What should I do next?', 'What did I decide recently?', ...(areas[0] ? [`Summary of ${areas[0]}`] : []), ...(areas[1] ? [`What's the status of my ${areas[1].toLowerCase()} stuff?`] : []), 'What is coming up?'];
  $('#suggest').innerHTML = ex.map(q => `<button class="chip">${esc(q)}</button>`).join('');
  $$('#suggest .chip').forEach(c => c.onclick = () => ask(c.textContent));
}
$('#askform').onsubmit = e => { e.preventDefault(); const q = $('#q').value.trim(); if (q) { $('#q').value = ''; ask(q); } };
document.addEventListener('click', e => { const c = e.target.closest('[data-id]'); if (c && (c.classList.contains('cite') || c.classList.contains('src') || c.classList.contains('doc') || c.dataset.open)) openDoc(c.dataset.id); });

// ---------- Tabs ----------
function show(tab) {
  $$('#tabs button').forEach(b => { b.classList.toggle('on', b.dataset.tab === tab); if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  $$('.tab').forEach(t => t.classList.toggle('on', t.id === tab));
  ({ today: renderToday, lib: renderLib, imp: renderImport, set: renderSettings })[tab]?.();
  if (tab !== 'ask') window.scrollTo(0, 0);
  window.history.replaceState(null, '', tab === 'ask' ? location.pathname : '#' + tab);
}
$$('#tabs button').forEach(b => b.onclick = () => show(b.dataset.tab));

// ---------- Today ----------
function li(text, it, pre = '') { return `<li>${pre}${esc(text)}<small><a data-id="${esc(it.id)}" data-open="1">${esc(it.title)}</a> · ${esc(it.area)}</small></li>`; }
function renderToday() {
  const hr = new Date().getHours();
  const name = store.settings.ownerName ? ', ' + store.settings.ownerName : '';
  $('#hello').textContent = `${hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening'}${name} · ${new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}`;
  const counts = store.docs.reduce((a, d) => (a[d.area] = (a[d.area] || 0) + 1, a), {});
  const tcount = brief.tasks.reduce((a, t) => (a[t.area] = (a[t.area] || 0) + 1, a), {});
  $('#glance').innerHTML = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([a, n]) => `<button class="gcard" data-area="${esc(a)}"><b>${esc(a)}</b><small>${n} note${n === 1 ? '' : 's'}${tcount[a] ? ` · ${tcount[a]} task${tcount[a] === 1 ? '' : 's'}` : ''}</small></button>`).join('');
  $$('#glance .gcard').forEach(g => g.onclick = () => { show('ask'); ask(`Summary of ${g.dataset.area}`); });
  $('#ntasks').textContent = brief.counts.tasks;
  const soon = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  $('#tasks').innerHTML = brief.tasks.slice(0, 40).map(t => li(t.text, t)).join('') || '<li class="muted">No open tasks found. Lines like <code>- [ ] thing</code> or <code>TODO: thing</code> show up here.</li>';
  $('#upcoming').innerHTML = brief.upcoming.map(t => li(t.text, t, `<span class="when">${t.date <= soon ? '🔥 ' : ''}${new Date(t.date + 'T00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: t.date.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric' })}</span>`)).join('') || '<li class="muted">Nothing dated in the next 6 months.</li>';
  $('#decisions').innerHTML = brief.decisions.map(t => li(t.text, t)).join('') || '<li class="muted">Lines starting with <code>Decision:</code> or <code>Rule:</code> show up here.</li>';
  renderWeekly();
}
function renderWeekly() {
  const el = $('#weekly');
  if (!canUse(store.settings, 'weekly')) { el.innerHTML = '<h3>🗓️ Weekly review</h3>' + upsell('weekly'); return; }
  const w = weeklyReview(store.docs, brief);
  const day = s => new Date(s + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  el.innerHTML = `<h3>🗓️ Weekly review</h3><div class="grid3">
    <div><div class="stat">${w.newNotes}</div><div class="muted small">new notes this week${w.byArea.length ? ': ' + w.byArea.slice(0, 4).map(([a, n]) => `${esc(a)} ${n}`).join(', ') : ''}</div></div>
    <div><b>Next 14 days</b><ul class="list">${w.soon.slice(0, 5).map(u => li(u.text, u, `<span class="when">${day(u.date)}</span>`)).join('') || '<li class="muted">Nothing dated.</li>'}</ul></div>
    <div><b>Projects going quiet</b> <span class="muted small">(no new notes for 30+ days — finish, or archive?)</span><ul class="list">${w.quiet.map(d => `<li><a data-id="${esc(d.id)}" data-open="1">${esc(d.title)}</a><small>${esc(d.area)}</small></li>`).join('') || '<li class="muted">None — nice.</li>'}</ul></div>
  </div>${w.decisions.length ? `<b>New decisions this week</b><ul class="list">${w.decisions.map(x => li(x.text, x)).join('')}</ul>` : ''}`;
}

// ---------- Library ----------
function renderLib() {
  const all = store.docs;
  $('#ndocs').textContent = `${all.length} notes`;
  const pc = PARA.reduce((a, p) => (a[p] = all.filter(d => d.para === p).length, a), {});
  $('#para').innerHTML = [['', `All ${all.length}`], ...PARA.map(p => [p, `${p === 'Archive' ? 'Archive' : p + 's'} ${pc[p]}`])].map(([p, l]) => `<button data-p="${p}" class="${lib.para === p ? 'on' : ''}">${l}</button>`).join('');
  $$('#para button').forEach(b => b.onclick = () => { lib.para = b.dataset.p; lib.shown = 60; renderLib(); });
  const inPara = all.filter(d => !lib.para || d.para === lib.para);
  const ac = inPara.reduce((a, d) => (a[d.area] = (a[d.area] || 0) + 1, a), {});
  $('#areachips').innerHTML = `<button class="chip ${lib.area ? '' : 'on'}" data-a="">All areas</button>` + Object.entries(ac).sort((a, b) => b[1] - a[1]).map(([a, n]) => `<button class="chip ${lib.area === a ? 'on' : ''}" data-a="${esc(a)}">${esc(a)} ${n}</button>`).join('');
  $$('#areachips .chip').forEach(c => c.onclick = () => { lib.area = c.dataset.a; lib.shown = 60; renderLib(); });
  const tc = {}; for (const d of inPara) for (const t of d.tags || []) tc[t] = (tc[t] || 0) + 1;
  $('#tagchips').innerHTML = Object.keys(tc).length ? Object.entries(tc).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([t, n]) => `<button class="chip ${lib.tag === t ? 'on' : ''}" data-t="${esc(t)}">#${esc(t)} ${n}</button>`).join('') : '';
  $$('#tagchips .chip').forEach(c => c.onclick = () => { lib.tag = lib.tag === c.dataset.t ? '' : c.dataset.t; renderLib(); });
  let q = lib.q.trim(), tagQ = (q.match(/#([\w-]+)/) || [])[1]; q = q.replace(/#[\w-]+/, '').trim();
  const filter = { para: lib.para || undefined, area: lib.area || undefined, tag: lib.tag || tagQ || undefined };
  let list;
  if (q) list = index.search(q, 100, filter).map(h => ({ ...store.docs.find(d => d.id === h.id), _snip: h.body }));
  else list = all.filter(d => (!filter.para || d.para === filter.para) && (!filter.area || d.area === filter.area) && (!filter.tag || (d.tags || []).includes(filter.tag)))
    .sort((a, b) => (b.pinned - a.pinned) || (b.created || b.added || '').localeCompare(a.created || a.added || ''));
  $('#doclist').innerHTML = list.slice(0, lib.shown).map(d => `<button class="doc" data-id="${esc(d.id)}">${d.pinned ? '<span class="pin">📌</span>' : ''}<b>${esc(d.title)}</b><span class="tag ${esc(d.para)}">${esc(d.para)}</span><span class="tag">${esc(d.area)}</span><span class="tag">${esc(d.source)}</span>${(d.tags || []).map(t => `<span class="tag">#${esc(t)}</span>`).join('')}<p>${esc((d._snip || d.text || '').slice(0, 240))}</p></button>`).join('') || '<p class="muted">Nothing here yet.</p>';
  $('#more').classList.toggle('hidden', list.length <= lib.shown);
}
let libT; $('#libsearch').oninput = e => { clearTimeout(libT); libT = setTimeout(() => { lib.q = e.target.value; lib.shown = 60; renderLib(); }, 200); };
$('#more').onclick = () => { lib.shown += 60; renderLib(); };

// ---------- Doc modal ----------
let cur = null;
function openDoc(id) {
  const d = store.docs.find(x => x.id === id); if (!d) return; cur = d;
  $('#mTitle').textContent = d.title;
  $('#mMeta').textContent = [d.source, d.created, d.path].filter(Boolean).join(' · ');
  $('#mArea').value = d.area; $('#mPara').value = d.para; $('#mTags').value = (d.tags || []).join(', ');
  $('#mText').textContent = d.text;
  const rel = index.related(d.id, 5);
  $('#mRelated').innerHTML = rel.length ? '<span class="muted small">Related: </span>' + rel.map(r => `<button class="chip" data-id="${esc(r.doc.id)}" data-open="1">${esc(r.doc.title.slice(0, 60))}</button>`).join(' ') : '';
  lastFocus = lastFocus || document.activeElement;
  $('#modal').classList.remove('hidden');
  $('#closeModal').focus();
}
let lastFocus = null;
const closeModal = () => { if ($('#modal').classList.contains('hidden')) return; $('#modal').classList.add('hidden'); lastFocus?.focus?.(); lastFocus = null; };
$('#modal').addEventListener('keydown', e => {   // keep Tab inside the dialog
  if (e.key !== 'Tab') return;
  const f = $$('button, input, select, textarea, [tabindex="0"]', $('#modal')).filter(x => !x.disabled && x.offsetParent !== null);
  if (!f.length) return;
  if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
  else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
});
$('#closeModal').onclick = closeModal;
$('#modal').onclick = e => { if (e.target.id === 'modal') closeModal(); };
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
$('#mSave').onclick = async () => {
  const tags = $('#mTags').value.split(',').map(t => t.trim().replace(/^#/, '').toLowerCase()).filter(Boolean);
  await store.updateDoc(cur.id, { area: $('#mArea').value, para: $('#mPara').value, tags, areaLocked: true });
  rebuild(); renderLib(); toast('Saved'); closeModal();
};
$('#mDelete').onclick = async () => { if (!confirm(`Delete "${cur.title}" from your second brain?`)) return; await store.deleteDoc(cur.id); rebuild(); renderLib(); closeModal(); toast('Deleted'); };

// ---------- Import ----------
function renderImport() {
  const ver = Object.fromEntries(platforms().map(p => [p.name, p.verified]));
  const picked = new Set(store.settings.apps || []);
  const list = [...HOWTO].sort((a, b) => picked.has(b.name) - picked.has(a.name));
  $('#howto').innerHTML = list.map(h => `<details${picked.has(h.name) ? ' open' : ''}><summary>${h.icon} ${esc(h.name)} ${h.verified ? '<span class="tag Area">supported</span>' : '<span class="tag">unverified format</span>'}</summary><ol>${h.steps.map(s => `<li>${s}</li>`).join('')}</ol></details>`).join('');
}
async function readFiles(fileList) {
  const files = [];
  for (const f of fileList) files.push({ name: f.webkitRelativePath || f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  return files;
}
async function doImport(fileList) {
  if (!fileList.length) return;
  show('imp');
  const bar = $('#pbar'); bar.classList.remove('hidden'); bar.value = 5;
  $('#progress').textContent = `Reading ${fileList.length} file(s)…`; $('#limitNote').classList.add('hidden');
  try {
    const files = await readFiles(fileList);
    let n = 0;
    const { docs, report } = await importFiles(files, p => { n++; bar.value = Math.min(90, 10 + n * 80 / Math.max(files.length, n + 1)); $('#progress').textContent = 'Reading ' + p; });
    const r = await store.addDocs(docs, { limit: noteRoom(store.settings, store.docs.length) });
    bar.value = 100; setTimeout(() => bar.classList.add('hidden'), 800);
    rebuild();
    $('#progress').innerHTML = `<b>✅ Added ${r.added} notes</b>${r.duplicates ? ` · ${r.duplicates} already there` : ''} · total ${store.docs.length}`;
    if (r.overLimit) { $('#limitNote').innerHTML = `<div class="card pro">${upsell('unlimited')}<p class="muted small">The free version holds ${FREE_NOTE_LIMIT.toLocaleString()} notes; ${r.overLimit} weren't added. Nothing is lost — import the same files again after unlocking Pro.</p></div>`; $('#limitNote').classList.remove('hidden'); }
    const bySrc = {}; for (const d of r.docs) bySrc[d.source] = (bySrc[d.source] || 0) + 1;
    const skipped = report.filter(x => x.skipped);
    $('#report').innerHTML = Object.entries(bySrc).map(([s, n]) => `<li>📄 ${esc(s)}: ${n}</li>`).join('') +
      (skipped.length ? `<li class="muted">Skipped ${skipped.length}: ${skipped.slice(0, 6).map(s => esc(s.name.split('/').pop()) + ' (' + esc(s.skipped) + ')').join(', ')}${skipped.length > 6 ? '…' : ''}</li>` : '');
    toast(`Added ${r.added} notes`);
  } catch (e) { bar.classList.add('hidden'); $('#progress').textContent = '❌ ' + e.message; }
}
$('#files').onchange = e => { doImport([...e.target.files]); e.target.value = ''; };
$('#folder').onchange = e => { doImport([...e.target.files]); e.target.value = ''; };
const drop = $('#drop');
['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => { e.stopPropagation(); hideOverlay(); doImport([...e.dataTransfer.files]); });
let dragN = 0; const ov = $('#dropOverlay'); const hideOverlay = () => { dragN = 0; ov.classList.add('hidden'); };
const isFileDrag = e => [...(e.dataTransfer?.types || [])].includes('Files');
window.addEventListener('dragenter', e => { if (!isFileDrag(e)) return; e.preventDefault(); dragN++; ov.classList.remove('hidden'); });
window.addEventListener('dragleave', e => { if (!isFileDrag(e)) return; if (--dragN <= 0) hideOverlay(); });
window.addEventListener('dragover', e => { if (isFileDrag(e)) e.preventDefault(); });
window.addEventListener('drop', e => { if (!isFileDrag(e)) return; e.preventDefault(); hideOverlay(); doImport([...e.dataTransfer.files]); });
$('#goImport').onclick = () => show('imp');
const APPS = ['ChatGPT', 'Claude', 'Grok Bot agents', 'Google Gemini', 'Grok (grok.com)', 'Grok in the X app', 'Microsoft Copilot', 'Perplexity', 'Meta AI', 'Anything else'];
function obStep(n) { [1, 2, 3].forEach(i => $('#ob' + i).classList.toggle('hidden', i !== n)); $$('#welcome .steps i').forEach((s, i) => s.classList.toggle('on', i < n)); $(`#ob${n} h2`).setAttribute('tabindex', '-1'); $(`#ob${n} h2`).focus(); }
$('#obApps').innerHTML = APPS.map(a => `<button type="button" aria-pressed="false" data-app="${esc(a)}">${esc(a)}</button>`).join('');
$$('#obApps button').forEach(b => b.onclick = () => b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'));
$('#obNext1').onclick = async () => { const n = $('#obName').value.trim(); if (n) await store.saveSettings({ ownerName: n }); obStep(2); };
$('#obBack2').onclick = () => obStep(1); $('#obBack3').onclick = () => obStep(2);
$('#obNext2').onclick = async () => { const picked = $$('#obApps button[aria-pressed=true]').map(b => b.dataset.app); await store.saveSettings({ apps: picked }); obStep(3); };
$('#loadDemo2').onclick = () => $('#loadDemo').click();
$('#loadDemo').onclick = async () => {
  const b = await (await fetch('examples/example-backup.json')).json();
  const r = await store.restore(b); rebuild(); toast(`Loaded ${r.added} example notes`);
  ask('What should I do next?');
};

// ---------- Settings ----------
function areasText() { return Object.entries(store.settings.customAreas || {}).map(([a, w]) => `${a}: ${w.join(', ')}`).join('\n'); }
function renderSettings() {
  const s = store.settings;
  $('#ownerName').value = s.ownerName || ''; $('#aboutMe').value = s.aboutMe || '';
  $$('[name=backend]').forEach(r => r.checked = r.value === s.backend);
  $('#openrouterModel').value = s.openrouterModel; $('#ollamaUrl').value = s.ollamaUrl; $('#ollamaModel').value = s.ollamaModel;
  $('#openrouterKey').value = '';
  $('#keyhint').textContent = s.openrouterKey ? `Key saved on this device (…${s.openrouterKey.slice(-4)}). Leave blank to keep it.` : 'No key saved. Get one at openrouter.ai/keys (needs credits).';
  $('#customAreas').value = areasText();
  toggleBoxes();
  renderPro();
  $('#theme').value = localStorage.getItem('sb-theme') || 'auto';
  const acc = document.documentElement.dataset.accent || '';
  $$('.swatch').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.accent === acc)));
  navigator.storage?.estimate?.().then(e => { $('#storage').textContent = `Using ${(e.usage / 1e6).toFixed(1)} MB on this device · ${store.docs.length} notes`; });
}
function renderPro() {
  const on = pro(), s = store.settings;
  $('#proStatus').textContent = on ? 'Unlocked' : 'Free plan';
  $('#proFree').classList.toggle('hidden', on); $('#proOn').classList.toggle('hidden', !on);
  $('#proFeatures').innerHTML = Object.values(PRO_FEATURES).map(f => `<li>${esc(f)}</li>`).join('');
  const buy = $('#buyBtn');
  if (CONFIG.checkoutUrl) { buy.href = CONFIG.checkoutUrl; buy.textContent = `Get Pro — ${CONFIG.proPrice}`; $('#buyNote').textContent = CONFIG.proPriceNote + ' · your key arrives by email'; }
  else { buy.href = CONFIG.waitlistUrl || CONFIG.repoUrl; buy.textContent = 'Pro is coming soon — get notified'; $('#buyNote').textContent = `Planned price ${CONFIG.proPrice} (${CONFIG.proPriceNote}). Nothing to pay yet.${CONFIG.waitlistUrl ? '' : ' On GitHub, tap Watch → Custom → Releases to hear when it launches.'}`; }
  if (on) $('#proKeyInfo').textContent = `Key ${s.licence.id}${s.licence.activated ? ' · unlocked ' + new Date(s.licence.activated).toLocaleDateString() : ''}. Your key also comes back when you restore a backup.`;
}
$('#activate').onclick = async () => { const k = $('#licenceKey').value; if (!k.trim()) { $('#licMsg').textContent = 'Paste your key first.'; return; } $('#licMsg').textContent = 'Checking…'; const r = await activateKey(k); if (r.ok) { $('#licenceKey').value = ''; $('#licMsg').textContent = ''; } };
$('#deactivate').onclick = async () => { if (!confirm('Remove Pro from this device? You can paste your key again any time.')) return; await store.saveSettings({ licence: null, backend: 'offline' }); rebuild(); renderSettings(); toast('Pro removed from this device'); };
$('#theme').onchange = e => { localStorage.setItem('sb-theme', e.target.value); document.documentElement.dataset.theme = e.target.value; };
$$('.swatch').forEach(b => b.onclick = () => {
  if (!canUse(store.settings, 'accent') && b.dataset.accent) { toast('Accent colours are part of Pro ⭐'); return; }
  if (b.dataset.accent) { document.documentElement.dataset.accent = b.dataset.accent; localStorage.setItem('sb-accent', b.dataset.accent); } else { delete document.documentElement.dataset.accent; localStorage.removeItem('sb-accent'); }
  $$('.swatch').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
});
function toggleBoxes() { const b = $('[name=backend]:checked')?.value; $('#orbox').classList.toggle('hidden', b !== 'openrouter'); $('#olbox').classList.toggle('hidden', b !== 'ollama'); }
$$('[name=backend]').forEach(r => r.onchange = toggleBoxes);
$('#saveSet').onclick = async () => {
  const patch = { ownerName: $('#ownerName').value.trim(), aboutMe: $('#aboutMe').value.trim(), backend: $('[name=backend]:checked')?.value || 'offline',
    openrouterModel: $('#openrouterModel').value.trim() || 'deepseek/deepseek-chat', ollamaUrl: $('#ollamaUrl').value.trim(), ollamaModel: $('#ollamaModel').value.trim() };
  const k = $('#openrouterKey').value.trim(); if (k) patch.openrouterKey = k;
  await store.saveSettings(patch); renderSettings(); $('#saved').textContent = 'Saved ✓'; setTimeout(() => $('#saved').textContent = '', 2000);
};
$('#testAI').onclick = async () => {
  $('#saved').textContent = 'Testing…';
  const r = await answer('What should I do next?', { index, docs: store.docs.length ? store.docs : [{ id: 'x', title: 'Test', source: 'Notes', area: 'Other', text: 'Test note: the brain works.' }], brief, settings: store.settings, areas: store.areas() }).catch(e => ({ note: e.message }));
  $('#saved').textContent = r.note ? '⚠️ ' + r.note : `✅ ${r.backend} brain answered`;
};
$('#saveAreas').onclick = async () => {
  const custom = {};
  for (const line of $('#customAreas').value.split('\n')) { const m = line.match(/^\s*([^:]+):\s*(.+)$/); if (m) custom[m[1].trim()] = m[2].split(',').map(w => w.trim().toLowerCase()).filter(Boolean); }
  await store.saveSettings({ customAreas: custom }); await store.reclassify(); rebuild(); toast('Areas saved and notes re-sorted');
};
function download(name, data, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }
const stamp = () => new Date().toISOString().slice(0, 10);
$('#backup').onclick = () => download(`second-brain-backup-${stamp()}.json`, JSON.stringify(store.backup()), 'application/json');
$('#backupEnc').onclick = async () => {
  if (!canUse(store.settings, 'encrypt')) { toast('Encrypted backups are part of Pro ⭐'); return; }
  try { const e = await encryptBackup(store.backup(), $('#backupPass').value); download(`second-brain-backup-${stamp()}-encrypted.json`, JSON.stringify(e), 'application/json'); toast('Encrypted backup saved. Keep the password safe — it cannot be recovered.', 4500); }
  catch (err) { toast(err.message, 4000); }
};
$('#restoreFile').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    let b = JSON.parse(await f.text());
    if (isEncrypted(b)) { if (!$('#backupPass').value) throw new Error('This backup is encrypted. Type its password in "Backup password", then restore again.'); b = await decryptBackup(b, $('#backupPass').value); }
    const r = await store.restore(b); if (store.settings.licence) { const v = await verifyKey(store.settings.licence.key); if (!v.ok) await store.saveSettings({ licence: null }); }
    rebuild(); renderSettings(); toast(`Restored ${r.added} notes (${r.duplicates} already here)`); }
  catch (err) { toast('Restore failed: ' + err.message, 5000); }
  e.target.value = '';
};
$('#exportMd').onclick = () => {
  const used = new Set();
  const files = store.docs.map(d => {
    let n = `${d.para}s/${d.area}/${(d.title || 'note').replace(/[\\/:*?"<>|#]+/g, ' ').trim().slice(0, 80) || 'note'}`;
    let k = n, i = 2; while (used.has(k)) k = `${n} ${i++}`; used.add(k);
    const fm = `---\ntitle: "${(d.title || '').replace(/"/g, "'")}"\nsource: ${d.source}\narea: ${d.area}\npara: ${d.para}\ncreated: ${d.created || ''}\ntags: [${(d.tags || []).join(', ')}]\n---\n\n`;
    return { name: k + '.md', data: fm + d.text };
  });
  download(`second-brain-markdown-${stamp()}.zip`, makeZip(files), 'application/zip');
};
$('#wipe').onclick = async () => { if (!confirm('Delete ALL notes and settings from this device? (Download a backup first!)')) return; await store.wipe(); rebuild(); renderSettings(); toast('Everything deleted from this device'); };

// ---------- Install / offline ----------
let deferred;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; $('#installBtn').classList.remove('hidden'); });
$('#installBtn').onclick = async () => { if (deferred) { deferred.prompt(); await deferred.userChoice; deferred = null; $('#installBtn').classList.add('hidden'); } };
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  navigator.serviceWorker.register('sw.js').then(reg => {
    reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) $('#updateBar').classList.remove('hidden'); }); });
  }).catch(() => {});
}
$('#reloadBtn').onclick = () => location.reload();
{ const site = CONFIG.appUrl.replace(/app\/?$/, ''); const onSite = location.href.startsWith(site) || /\/app\/?/.test(location.pathname);
  const base = onSite ? '../' : site;
  $('#links').innerHTML = `<a href="${base}">About</a>·<a href="${base}#pricing">Pricing</a>·<a href="${base}privacy.html">Privacy</a>·<a href="${base}terms.html">Terms</a>·<a href="${esc(CONFIG.repoUrl)}" target="_blank" rel="noopener">Source code</a>`; }

// ---------- Start ----------
(async () => {
  store = await Store.open();
  navigator.storage?.persist?.();
  if (store.settings.licence) { const v = await verifyKey(store.settings.licence.key); if (!v.ok) await store.saveSettings({ licence: null }); }
  rebuild();
  const lk = location.hash.match(/licence=([^&]+)/);
  if (lk) { history.replaceState(null, '', location.pathname); const r = await activateKey(decodeURIComponent(lk[1]), true); if (!r.ok) toast('That Pro link did not work: ' + r.reason, 6000); }
  if (store.docs.length) addMsg('bot', `Hey${store.settings.ownerName ? ' ' + esc(store.settings.ownerName) : ''} 👋 I'm your Chief of Staff. I know <b>${store.docs.length}</b> notes. Ask me anything — I'll show where each answer came from.`);
  const P = new URLSearchParams(location.search);
  const tab = P.get('tab') || location.hash.slice(1);
  if (['today', 'lib', 'imp', 'set'].includes(tab)) show(tab);
  if (P.get('q')) ask(P.get('q'));
  window.__sb = { store, ready: true, ask, show };
})();
