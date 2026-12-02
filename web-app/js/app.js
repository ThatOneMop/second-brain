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
import { loadEmbedder } from './embed.js';
import { todos, grouped, board, snapshot, changes, digest, toICS, BUCKETS, areaOf } from './cos.js';
import { isoDay, daysBetween, parseDay } from './dates.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PARA = ['Project', 'Area', 'Resource', 'Archive'];
let store, index, brief, items = [], chatHist = [], emb = null, sem = { state: 'off', msg: '' }, prevSeen = null;
const lib = { para: '', area: '', tag: '', q: '', shown: 60 };

function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), ms); }

function rebuild() {
  index = Index.build(store.docs, emb);
  brief = buildBrief(store.docs, { areas: store.areas() });
  { const ar = store.areas(), byId = new Map(store.docs.map(d => [d.id, d])); for (const x of [...brief.decisions, ...brief.upcoming]) x.area = areaOf(x, ar, byId.get(x.id)); }
  items = todos(brief, store.docs, store.settings.taskState || {}, new Date(), store.areas());
  const has = store.docs.length > 0;
  $('#welcome').classList.toggle('hidden', has);
  $('#suggest').classList.toggle('hidden', !has);
  const areas = [...new Set(store.docs.map(d => d.area))].sort();
  $('#askarea').innerHTML = '<option value="">All</option>' + areas.map(a => `<option>${esc(a)}</option>`).join('');
  $('#mArea').innerHTML = [...new Set([...Object.keys(store.areas()), 'Other', ...areas])].map(a => `<option>${esc(a)}</option>`).join('');
  renderSuggest();
  applyPro();
}

// ---------- Smart search (on-device meaning model) ----------
async function startSmartSearch(force = false) {
  if (store.settings.smartSearch === false) { sem = { state: 'off', msg: 'Off' }; return renderSem(); }
  if (emb) { sem = { state: 'ready', msg: 'On' }; return renderSem(); }
  if (sem.state === 'loading') return;
  if (!force && !localStorage.getItem('sb-model-ok') && navigator.connection?.saveData) { sem = { state: 'paused', msg: 'Paused (data saver is on)' }; return renderSem(); }
  sem = { state: 'loading', msg: 'Downloading 7.6 MB…' }; renderSem();
  try {
    emb = await loadEmbedder();
    await index.useEmbedder(emb);
    localStorage.setItem('sb-model-ok', '1');
    sem = { state: 'ready', msg: 'On' };
  } catch (e) { emb = null; sem = { state: 'error', msg: navigator.onLine ? 'Couldn\'t load — using keyword search' : 'Needs internet once — using keyword search' }; }
  renderSem();
}
function renderSem() { const el = $('#semStatus'); if (el) el.textContent = sem.msg || (store.settings.smartSearch === false ? 'Off' : 'Starts when you add notes'); const c = $('#semOn'); if (c) c.checked = store.settings.smartSearch !== false; }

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
  try { r = await answer(q, { index, docs: store.docs, brief: askBrief(), settings, history: chatHist, filter: { area: $('#askarea').value || undefined }, areas: store.areas() }); }
  catch (e) { r = { answer: 'Something went wrong: ' + e.message, citations: [], backend: 'error' }; }
  let h = fmt(r.answer, r.citations || []);
  if (r.citations?.length) h += '<div class="sources"><b>Sources</b>' + r.citations.map(c => `<button class="src" data-id="${esc(c.id)}">[${c.n}] ${esc(c.title)} <span class="tag">${esc(c.source)}</span><span class="tag">${esc(c.area)}</span></button>`).join('') + '</div>';
  if (r.note) h += `<div class="note">⚠️ ${esc(r.note)}</div>`;
  h += `<div class="meta">${r.backend === 'offline' ? '🔒 offline brain' + (index.semantic ? ' · 🧠 smart search' : '') : r.backend === 'openrouter' ? '✨ OpenRouter · ' + esc(store.settings.openrouterModel) : r.backend === 'ollama' ? '🦙 Ollama · ' + esc(store.settings.ollamaModel) : ''}</div>`;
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
document.addEventListener('keydown', e => { if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') && $('#modal').classList.contains('hidden')) { e.preventDefault(); show('ask'); $('#q').focus(); } });
$('#askform').onsubmit = e => { e.preventDefault(); const q = $('#q').value.trim(); if (q) { $('#q').value = ''; ask(q); } };
document.addEventListener('click', e => { const c = e.target.closest('[data-id]'); if (c && (c.classList.contains('cite') || c.classList.contains('src') || c.classList.contains('doc') || c.dataset.open)) openDoc(c.dataset.id); });

// ---------- Tabs ----------
function show(tab) {
  $$('#tabs button').forEach(b => { b.classList.toggle('on', b.dataset.tab === tab); if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  $$('.tab').forEach(t => t.classList.toggle('on', t.id === tab));
  ({ today: renderToday, board: renderBoard, lib: renderLib, imp: renderImport, set: renderSettings })[tab]?.();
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
  const tcount = openItems().reduce((a, t) => (a[t.area] = (a[t.area] || 0) + 1, a), {});
  $('#glance').innerHTML = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([a, n]) => `<button class="gcard" data-area="${esc(a)}"><b>${esc(a)}</b><small>${n} note${n === 1 ? '' : 's'}${tcount[a] ? ` · ${tcount[a]} task${tcount[a] === 1 ? '' : 's'}` : ''}</small></button>`).join('');
  $$('#glance .gcard').forEach(g => g.onclick = () => { show('ask'); ask(`Summary of ${g.dataset.area}`); });
  const soon = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  renderTodos(); renderChanges();
  $('#upcoming').innerHTML = brief.upcoming.map(t => li(t.text, t, `<span class="when">${t.date <= soon ? '🔥 ' : ''}${new Date(t.date + 'T00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: t.date.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric' })}</span>`)).join('') || '<li class="muted">Nothing dated in the next 6 months.</li>';
  $('#decisions').innerHTML = brief.decisions.map(t => li(t.text, t)).join('') || '<li class="muted">Lines starting with <code>Decision:</code> or <code>Rule:</code> show up here.</li>';
  renderWeekly();
}
// ---------- To-dos ----------
const OPEN_GROUPS = new Set(['overdue', 'today', 'week']);
function renderTodos() {
  const g = grouped(items), open = items.filter(t => !t.done && t.bucket !== 'old');
  $('#ntasks').textContent = open.length;
  const row = t => `<li class="todo ${t.bucket}"><label><input type="checkbox" data-tid="${esc(t.tid)}"${t.done ? ' checked' : ''} aria-label="Done: ${esc(t.text)}"><span class="tt">${esc(t.text)}</span></label>` +
    `<small>${t.when ? `<span class="due ${t.bucket}">${t.bucket === 'overdue' ? '⚠️ ' : ''}${esc(t.when)}</span> · ` : ''}<a data-id="${esc(t.id)}" data-open="1">${esc(t.title)}</a> · ${esc(t.area)}</small></li>`;
  $('#todoGroups').innerHTML = BUCKETS.filter(([k]) => g[k].length).map(([k, label]) => {
    const list = g[k].slice(0, k === 'nodate' ? 25 : 40).map(row).join('');
    return OPEN_GROUPS.has(k) || (k === 'nodate' && !g.overdue.length && !g.today.length && !g.week.length)
      ? `<h4 class="grp ${k}">${label} <span class="pill">${g[k].length}</span></h4><ul class="list todolist">${list}</ul>`
      : `<details class="grp"><summary><h4 class="grp ${k}">${label} <span class="pill">${g[k].length}</span></h4></summary><ul class="list todolist">${list}</ul></details>`;
  }).join('') || '<p class="muted">No to-dos yet. Lines like <code>- [ ] thing</code>, <code>TODO: thing</code> or <code>Remember: thing</code> in your notes show up here — with due dates like "by Friday" or "12 Dec". Or add one above.</p>';
}
document.addEventListener('change', async e => {
  const c = e.target.closest('input[data-tid]'); if (!c) return;
  const st = { ...(store.settings.taskState || {}) };
  if (c.checked) st[c.dataset.tid] = { ...(st[c.dataset.tid] || {}), done: true, doneAt: new Date().toISOString() }; else delete st[c.dataset.tid];
  await store.saveSettings({ taskState: st });
  items = todos(brief, store.docs, st, new Date(), store.areas());
  if (c.checked) toast('Nice — done ✅'); 
  setTimeout(() => { renderTodos(); renderWeekly(); if ($('#board').classList.contains('on')) renderBoard(); }, c.checked ? 450 : 0);
});
$('#todoForm').onsubmit = async e => {
  e.preventDefault(); const t = $('#todoText').value.trim(); if (!t) return;
  await store.addDocs([{ title: `My to-do · ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`, source: 'My to-dos', text: `- [ ] ${t}`, created: isoDay(new Date()) }], { limit: noteRoom(store.settings, store.docs.length) });
  $('#todoText').value = ''; rebuild(); renderToday(); toast('Added to your to-dos');
};
$('#icsBtn').onclick = () => {
  if (!canUse(store.settings, 'calendar')) { toast('Calendar export is part of Pro ⭐', 3500); return; }
  const dated = items.filter(t => t.due && !t.done && t.bucket !== 'old');
  if (!dated.length) { toast('No dated to-dos yet — add a date like "by Friday"'); return; }
  download(`second-brain-todos-${stamp()}.ics`, toICS(dated), 'text/calendar'); toast(`Calendar file with ${dated.length} to-do${dated.length === 1 ? '' : 's'} saved — open it to add them to your calendar`, 4500);
};
function dueSummary() { const g = grouped(items); return { overdue: g.overdue.length, today: g.today.length, first: [...g.overdue, ...g.today][0] }; }
async function notifyDue(manual = false) {
  const d = dueSummary();
  if (!d.overdue && !d.today) { if (manual) toast('Nothing due today 🎉'); return; }
  const body = `${d.today ? `${d.today} due today` : ''}${d.today && d.overdue ? ' · ' : ''}${d.overdue ? `${d.overdue} overdue` : ''}${d.first ? ` — ${d.first.text.slice(0, 80)}` : ''}`;
  try { const reg = await navigator.serviceWorker?.getRegistration(); if (reg?.showNotification) await reg.showNotification('Second Brain to-dos', { body, icon: 'icons/icon-192.png', tag: 'sb-due' }); else new Notification('Second Brain to-dos', { body, icon: 'icons/icon-192.png' }); localStorage.setItem('sb-reminded', isoDay(new Date())); }
  catch { toast(body, 5000); }
}
$('#remindBtn').onclick = async () => {
  if (!('Notification' in window)) { toast('This browser can\'t show notifications — try the calendar export instead', 4500); return; }
  const p = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (p !== 'granted') { toast('Notifications are blocked for this site — you can allow them in the browser settings', 4500); return; }
  await store.saveSettings({ remindOn: true }); notifyDue(true); toast('🔔 I\'ll remind you about due to-dos when you open Second Brain', 4000);
};

// ---------- What changed since last time ----------
function renderChanges() {
  const el = $('#changes'); const c = prevSeen && prevSeen.docs?.length ? changes(prevSeen, store.docs, items, brief) : null;
  const any = c && (c.newDocs.length || c.newTasks.length || c.nowOverdue.length || c.decisions.length || c.finished.length);
  el.classList.toggle('hidden', !any); if (!any) return;
  const when = new Date(c.since), days = daysBetween(when, new Date());
  const label = days === 0 ? `earlier today, ${when.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}` : days === 1 ? 'yesterday' : `${when.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'short' })}`;
  const part = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  el.innerHTML = `<h3 id="chH">🆕 Since your last visit <span class="muted small">(${esc(label)})</span></h3><div class="chg">` +
    (c.newDocs.length ? `<div><b>${part(c.newDocs.length, 'new note')}</b><small>${c.areas.slice(0, 4).map(([a, n]) => `${esc(a)} ${n}`).join(' · ')}</small><ul class="list">${c.newDocs.slice(0, 4).map(d => `<li><a data-id="${esc(d.id)}" data-open="1">${esc(d.title)}</a></li>`).join('')}</ul></div>` : '') +
    (c.newTasks.length ? `<div><b>${part(c.newTasks.length, 'new to-do')}</b><ul class="list">${c.newTasks.slice(0, 4).map(t => li(t.text, t)).join('')}</ul></div>` : '') +
    (c.nowOverdue.length ? `<div><b class="warnc">${part(c.nowOverdue.length, 'to-do')} now overdue</b><ul class="list">${c.nowOverdue.slice(0, 4).map(t => li(t.text, t)).join('')}</ul></div>` : '') +
    (c.decisions.length ? `<div><b>${part(c.decisions.length, 'new decision')}</b><ul class="list">${c.decisions.slice(0, 3).map(x => li(x.text, x)).join('')}</ul></div>` : '') +
    (c.finished.length ? `<div><b>🎉 ${part(c.finished.length, 'to-do')} done</b></div>` : '') + '</div>';
}
// the Chief of Staff answers from the live to-do list: done ones left out, overdue and soonest first
const ORDER = { overdue: 0, today: 1, week: 2, later: 3, nodate: 4 };
const openItems = () => items.filter(t => !t.done && t.bucket !== 'old').sort((a, b) => ORDER[a.bucket] - ORDER[b.bucket] || (a.due || '9').localeCompare(b.due || '9'));
const askBrief = () => ({ ...brief, tasks: openItems() });
const saveSeen = () => { if (store && store.docs.length) store.setKV('lastSeen', snapshot(store.docs, items, brief)).catch(() => {}); };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveSeen(); });
window.addEventListener('pagehide', saveSeen);

// ---------- Status board ----------
function renderBoard() {
  const rows = board(store.docs, brief, items, store.areas());
  const n = s => rows.filter(r => r.status === s).length;
  $('#boardSum').textContent = rows.length ? `${rows.length} areas · ${n('attention')} need attention · ${n('active')} active · ${n('quiet')} quiet` : '';
  const badge = { attention: '🟠 Needs attention', active: '🟢 Active', quiet: '⚪ Quiet' };
  $('#boardGrid').innerHTML = rows.map(b => `<article class="bcard ${b.status}" aria-label="${esc(b.area)}: ${badge[b.status].slice(3)}">
    <header><h3>${esc(b.area)}</h3><span class="bstat ${b.status}">${badge[b.status]}</span></header>
    <div class="bnums"><span><b>${b.notes}</b> notes</span><span><b>${b.open}</b> open</span>${b.overdue ? `<span class="warnc"><b>${b.overdue}</b> overdue</span>` : ''}<span>last note <b>${esc(b.lastWhen)}</b></span></div>
    ${b.next ? `<p><span class="muted small">Next${b.next.when ? ` (<span class="due">${esc(b.next.when)}</span>)` : ''}:</span> ${esc(b.next.text.slice(0, 120))}</p>` : ''}
    ${b.decision ? `<p><span class="muted small">Latest decision:</span> ${esc(b.decision.text.slice(0, 140))}</p>` : ''}
    <div class="row-btns"><button class="ghost small-btn" data-ask-area="${esc(b.area)}">Catch me up</button><button class="ghost small-btn" data-lib-area="${esc(b.area)}">Notes</button></div>
  </article>`).join('') || '<p class="muted">Import some notes (or try the example data) to see your areas here.</p>';
}
document.addEventListener('click', e => {
  const a = e.target.closest('[data-ask-area]'); if (a) { show('ask'); ask(`Summary of ${a.dataset.askArea}`); return; }
  const l = e.target.closest('[data-lib-area]'); if (l) { lib.area = l.dataset.libArea; lib.para = ''; lib.q = ''; show('lib'); }
});

function renderWeekly() {
  const el = $('#weekly');
  if (!canUse(store.settings, 'weekly')) { const w = weeklyReview(store.docs, brief), g = grouped(items); el.innerHTML = `<h3>🗓️ Weekly digest</h3><p class="muted">This week: ${w.newNotes} new notes · ${g.overdue.length} overdue · ${g.today.length + g.week.length} due in 7 days.</p>` + upsell('weekly'); return; }
  const w = weeklyReview(store.docs, brief);
  const day = s => new Date(s + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  el.innerHTML = `<h3>🗓️ Weekly review</h3><div class="grid3">
    <div><div class="stat">${w.newNotes}</div><div class="muted small">new notes this week${w.byArea.length ? ': ' + w.byArea.slice(0, 4).map(([a, n]) => `${esc(a)} ${n}`).join(', ') : ''}</div></div>
    <div><b>Next 14 days</b><ul class="list">${w.soon.slice(0, 5).map(u => li(u.text, u, `<span class="when">${day(u.date)}</span>`)).join('') || '<li class="muted">Nothing dated.</li>'}</ul></div>
    <div><b>Projects going quiet</b> <span class="muted small">(no new notes for 30+ days — finish, or archive?)</span><ul class="list">${w.quiet.map(d => `<li><a data-id="${esc(d.id)}" data-open="1">${esc(d.title)}</a><small>${esc(d.area)}</small></li>`).join('') || '<li class="muted">None — nice.</li>'}</ul></div>
  </div>${w.decisions.length ? `<b>New decisions this week</b><ul class="list">${w.decisions.map(x => li(x.text, x)).join('')}</ul>` : ''}
  <div class="row-btns"><button id="dgCopy" class="ghost small-btn">📋 Copy digest</button><button id="dgDown" class="ghost small-btn">⬇ Download (.md)</button><button id="dgPrint" class="ghost small-btn">🖨️ Print</button></div>`;
  el.querySelector('h3').textContent = '🗓️ Weekly review & digest';
  const md = () => digest({ docs: store.docs, brief, items, boardRows: board(store.docs, brief, items, store.areas()), review: weeklyReview(store.docs, brief), name: store.settings.ownerName });
  $('#dgCopy').onclick = async () => { try { await navigator.clipboard.writeText(md()); toast('Digest copied — paste it anywhere'); } catch { download(`weekly-digest-${stamp()}.md`, md(), 'text/markdown'); } };
  $('#dgDown').onclick = () => download(`weekly-digest-${stamp()}.md`, md(), 'text/markdown');
  $('#dgPrint').onclick = () => { const p = $('#printArea'); p.innerHTML = fmt(md().replace(/^#+ /gm, '**').replace(/^(\*\*.*)$/gm, '$1**').replace(/\*\*\*\*/g, '**').replace(/~~/g, ''), []); document.body.classList.add('printing'); window.print(); document.body.classList.remove('printing'); };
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
// Reads files in a background worker (falls back to this page) and adds notes as they arrive.
function runImport(files, onProgress, onDocs) {
  const inPage = () => importFiles(files, onProgress, { onDocs });
  let w; try { w = new Worker('js/import-worker.js', { type: 'module' }); } catch { return inPage(); }
  return new Promise((resolve, reject) => {
    let started = false;
    w.onmessage = ({ data: m }) => {
      started = true;
      if (m.type === 'progress') onProgress(m.text, m.frac);
      else if (m.type === 'docs') onDocs(m.docs);
      else if (m.type === 'done') { w.terminate(); resolve({ report: m.report }); }
      else if (m.type === 'error') { w.terminate(); reject(new Error(m.message)); }
    };
    w.onerror = (e) => { w.terminate(); if (!started) { e.preventDefault?.(); inPage().then(resolve, reject); } else reject(new Error(e.message || 'Import stopped')); };
    w.postMessage({ files });
  });
}
async function doImport(fileList) {
  if (!fileList.length) return;
  show('imp');
  const bar = $('#pbar'); bar.classList.remove('hidden'); bar.value = 2;
  const size = fileList.reduce((a, f) => a + f.size, 0);
  $('#progress').textContent = `Reading ${fileList.length} file${fileList.length === 1 ? '' : 's'} (${(size / 1048576).toFixed(1)} MB)…`; $('#limitNote').classList.add('hidden');
  const files = fileList.map(f => ({ name: f.webkitRelativePath || f.name, blob: f }));
  const tot = { added: 0, updated: 0, duplicates: 0, overLimit: 0, bySrc: {} };
  let chain = Promise.resolve();
  const onDocs = (docs) => { chain = chain.then(async () => {
    const r = await store.addDocs(docs, { limit: noteRoom(store.settings, store.docs.length) });
    tot.added += r.added; tot.updated += r.updated || 0; tot.duplicates += r.duplicates; tot.overLimit += r.overLimit;
    for (const d of [...r.docs, ...(r.changed || [])]) tot.bySrc[d.source] = (tot.bySrc[d.source] || 0) + 1;
  }); };
  const t0 = performance.now();
  try {
    const { report } = await runImport(files, (text, frac) => { if (frac != null) bar.value = Math.max(bar.value, Math.round(5 + frac * 90)); $('#progress').textContent = text === 'Done' ? 'Saving…' : text; }, onDocs);
    await chain;
    bar.value = 100; setTimeout(() => bar.classList.add('hidden'), 800);
    rebuild(); if (emb) await index.useEmbedder(emb);
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    $('#progress').innerHTML = `<b>✅ Added ${tot.added} notes</b>${tot.updated ? ` · ${tot.updated} updated from a newer export` : ''}${tot.duplicates ? ` · ${tot.duplicates} already there` : ''} · total ${store.docs.length} <span class="muted small">(${secs}s)</span>`;
    if (tot.overLimit) { $('#limitNote').innerHTML = `<div class="card pro">${upsell('unlimited')}<p class="muted small">The free version holds ${FREE_NOTE_LIMIT.toLocaleString()} notes; ${tot.overLimit} weren't added. Nothing is lost — import the same files again after unlocking Pro.</p></div>`; $('#limitNote').classList.remove('hidden'); }
    const skipped = report.filter(x => x.skipped), problems = skipped.filter(x => !/secret|account details|not chats|printable copy|export extra|not supported/.test(x.skipped));
    const quiet = skipped.filter(x => !problems.includes(x));
    $('#report').innerHTML = Object.entries(tot.bySrc).map(([s, n]) => `<li>📄 ${esc(s)}: ${n}</li>`).join('') +
      problems.map(p => `<li class="problem" role="alert">⚠️ <b>${esc(p.name.split(/[\\/!]/).filter(Boolean).pop())}</b>: ${esc(p.skipped)}</li>`).join('') +
      (quiet.length ? `<li class="muted"><details><summary>Left out ${quiet.length} file${quiet.length === 1 ? '' : 's'} on purpose</summary><ul>${quiet.slice(0, 40).map(s => `<li>${esc(s.name.split('/').pop())} — ${esc(s.skipped)}</li>`).join('')}</ul></details></li>` : '');
    if (!tot.added && !tot.updated && !tot.duplicates && !problems.length) $('#report').innerHTML += '<li class="problem">⚠️ No notes found. Check you picked the export file (usually a .zip) — the guides below show where each app puts it.</li>';
    toast(`Added ${tot.added} notes`); startSmartSearch();
  } catch (e) { await chain.catch(() => {}); bar.classList.add('hidden'); rebuild(); $('#progress').textContent = '❌ ' + e.message + (tot.added ? ` (${tot.added} notes were added before it stopped)` : ''); }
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
  const shift = daysBetween(parseDay(b.exported.slice(0, 10)), new Date());   // keep the example dates fresh: same ages as when they were written
  const move = v => { const d = parseDay(v); return d ? isoDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + shift)) : v; };
  b.docs = b.docs.map(d => ({ ...d, created: move(d.created) }));
  const r = await store.restore(b); rebuild(); toast(`Loaded ${r.added} example notes`); startSmartSearch();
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
  renderPro(); renderSem();
  $('#remindOn').checked = !!s.remindOn;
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
$('#semOn').onchange = async e => { await store.saveSettings({ smartSearch: e.target.checked }); if (!e.target.checked) { emb = null; rebuild(); sem = { state: 'off', msg: 'Off' }; renderSem(); } else startSmartSearch(true); };
$('#remindOn').onchange = async e => { if (e.target.checked) { $('#remindBtn').click(); } else await store.saveSettings({ remindOn: false }); };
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
  prevSeen = await store.getKV('lastSeen').catch(() => null);
  if (!prevSeen && store.docs.length) saveSeen();
  if (store.docs.length) startSmartSearch();
  if (store.settings.remindOn && 'Notification' in window && Notification.permission === 'granted' && localStorage.getItem('sb-reminded') !== isoDay(new Date())) setTimeout(() => notifyDue(), 1500);
  if (/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) fetch('./', { method: 'HEAD', cache: 'no-store' }).then(r => r.headers.get('X-Second-Brain-Desktop') || '').then(v => {
    if (!v) return; const t = 'second-brain ' + v;
    $('#deskCard').hidden = false; $('#deskVer').textContent = 'v' + t.split(' ')[1];
    $('#deskQuit').onclick = async () => { if (!confirm('Quit Second Brain? Your notes are saved.')) return; await fetch('/__sb_quit', { method: 'POST', headers: { 'X-Second-Brain': 'quit' } }).catch(() => {}); document.body.innerHTML = '<p style="padding:2rem;font:1.1rem system-ui">Second Brain has quit. You can close this window. 👋</p>'; };
  }).catch(() => {});
  const lk = location.hash.match(/licence=([^&]+)/);
  if (lk) { history.replaceState(null, '', location.pathname); const r = await activateKey(decodeURIComponent(lk[1]), true); if (!r.ok) toast('That Pro link did not work: ' + r.reason, 6000); }
  if (store.docs.length) addMsg('bot', `Hey${store.settings.ownerName ? ' ' + esc(store.settings.ownerName) : ''} 👋 I'm your Chief of Staff. I know <b>${store.docs.length}</b> notes. Ask me anything — I'll show where each answer came from.`);
  const P = new URLSearchParams(location.search);
  const tab = P.get('tab') || location.hash.slice(1);
  if (['today', 'board', 'lib', 'imp', 'set'].includes(tab)) show(tab);
  if (P.get('q')) ask(P.get('q'));
  window.__sb = { store, ready: true, ask, show, get index() { return index; }, get sem() { return sem; }, get items() { return items; }, saveSeen };
})();
