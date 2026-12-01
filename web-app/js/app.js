// UI wiring for Second Brain (no framework).
import { Store } from './db.js';
import { Index } from './search.js';
import { build as buildBrief } from './briefing.js';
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
}

// ---------- Ask ----------
function fmt(text, cites) {
  let h = esc(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  h = h.replace(/\[(\d+)\]/g, (m, n) => { const c = cites[n - 1]; return c ? `<a class="cite" data-id="${esc(c.id)}">[${n}]</a>` : m; });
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
  try { r = await answer(q, { index, docs: store.docs, brief, settings: store.settings, history: chatHist, filter: { area: $('#askarea').value || undefined }, areas: store.areas() }); }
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
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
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
  $('#glance').innerHTML = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([a, n]) => `<button class="gcard" data-area="${esc(a)}"><b>${esc(a)}</b><small>${n} notes${tcount[a] ? ` · ${tcount[a]} tasks` : ''}</small></button>`).join('');
  $$('#glance .gcard').forEach(g => g.onclick = () => { show('ask'); ask(`Summary of ${g.dataset.area}`); });
  $('#ntasks').textContent = brief.counts.tasks;
  const soon = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  $('#tasks').innerHTML = brief.tasks.slice(0, 40).map(t => li(t.text, t)).join('') || '<li class="muted">No open tasks found. Lines like <code>- [ ] thing</code> or <code>TODO: thing</code> show up here.</li>';
  $('#upcoming').innerHTML = brief.upcoming.map(t => li(t.text, t, `<span class="when">${t.date <= soon ? '🔥 ' : ''}${new Date(t.date + 'T00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: t.date.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric' })}</span>`)).join('') || '<li class="muted">Nothing dated in the next 6 months.</li>';
  $('#decisions').innerHTML = brief.decisions.map(t => li(t.text, t)).join('') || '<li class="muted">Lines starting with <code>Decision:</code> or <code>Rule:</code> show up here.</li>';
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
  $('#modal').classList.remove('hidden');
}
const closeModal = () => $('#modal').classList.add('hidden');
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
  $('#howto').innerHTML = HOWTO.map(h => `<details><summary>${h.icon} ${esc(h.name)} ${h.verified ? '<span class="tag Area">supported</span>' : '<span class="tag">unverified format</span>'}</summary><ol>${h.steps.map(s => `<li>${s}</li>`).join('')}</ol></details>`).join('');
}
async function readFiles(fileList) {
  const files = [];
  for (const f of fileList) files.push({ name: f.webkitRelativePath || f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  return files;
}
async function doImport(fileList) {
  if (!fileList.length) return;
  $('#progress').textContent = `Reading ${fileList.length} file(s)…`;
  try {
    const files = await readFiles(fileList);
    const { docs, report } = await importFiles(files, p => { $('#progress').textContent = 'Reading ' + p; });
    const r = await store.addDocs(docs);
    rebuild();
    $('#progress').innerHTML = `<b>✅ Added ${r.added} notes</b>${r.duplicates ? ` · ${r.duplicates} already there` : ''} · total ${store.docs.length}`;
    const bySrc = {}; for (const d of r.docs) bySrc[d.source] = (bySrc[d.source] || 0) + 1;
    const skipped = report.filter(x => x.skipped);
    $('#report').innerHTML = Object.entries(bySrc).map(([s, n]) => `<li>📄 ${esc(s)}: ${n}</li>`).join('') +
      (skipped.length ? `<li class="muted">Skipped ${skipped.length}: ${skipped.slice(0, 6).map(s => esc(s.name.split('/').pop()) + ' (' + esc(s.skipped) + ')').join(', ')}${skipped.length > 6 ? '…' : ''}</li>` : '');
    toast(`Added ${r.added} notes`);
  } catch (e) { $('#progress').textContent = '❌ ' + e.message; }
}
$('#files').onchange = e => { doImport([...e.target.files]); e.target.value = ''; };
$('#folder').onchange = e => { doImport([...e.target.files]); e.target.value = ''; };
const drop = $('#drop');
['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => doImport([...e.dataTransfer.files]));
$('#goImport').onclick = () => show('imp');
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
  navigator.storage?.estimate?.().then(e => { $('#storage').textContent = `Using ${(e.usage / 1e6).toFixed(1)} MB on this device · ${store.docs.length} notes`; });
}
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
$('#restoreFile').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try { const r = await store.restore(JSON.parse(await f.text())); rebuild(); renderSettings(); toast(`Restored ${r.added} notes (${r.duplicates} already here)`); }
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
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) navigator.serviceWorker.register('sw.js').catch(() => {});

// ---------- Start ----------
(async () => {
  store = await Store.open();
  navigator.storage?.persist?.();
  rebuild();
  if (store.docs.length) addMsg('bot', `Hey${store.settings.ownerName ? ' ' + esc(store.settings.ownerName) : ''} 👋 I'm your Chief of Staff. I know <b>${store.docs.length}</b> notes. Ask me anything — I'll show where each answer came from.`);
  const P = new URLSearchParams(location.search);
  const tab = P.get('tab') || location.hash.slice(1);
  if (['today', 'lib', 'imp', 'set'].includes(tab)) show(tab);
  if (P.get('q')) ask(P.get('q'));
  window.__sb = { store, ready: true, ask, show };
})();
