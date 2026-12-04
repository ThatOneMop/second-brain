// UI wiring for Second Brain (no framework).
import { Store } from './db.js';
import { Index } from './search.js';
import { build as buildBrief, weeklyReview } from './briefing.js';
import { verifyKey, isPro, canUse, noteRoom, PRO_FEATURES, FREE_NOTE_LIMIT, cloneStatus } from './licence.js';
import { initClone } from './clone-ui.js';
import { encryptBackup, decryptBackup, isEncrypted } from './vault.js';
import { CONFIG } from './config.js';
import { answer } from './brain.js';
import { importFiles, platforms } from './importers.js';
import { makeZip } from './zip.js';
import { HOWTO } from './howto.js';
import { loadEmbedder } from './embed.js';
import { todos, grouped, board, snapshot, changes, digest, toICS, BUCKETS, areaOf } from './cos.js';
import { isoDay, daysBetween, parseDay, findDue, friendly } from './dates.js';
import { route, run as runAssistant, dailyPlan } from './assistant.js';
import { computeMail, initMail, shiftDoc, QUIET } from './mail-ui.js';
import { icon, hydrateIcons } from './icons.js';
import { initCompose } from './compose-ui.js';
import { THEMES, currentTheme, setTheme } from './themes.js';
import { snoozeDate, parseAuDate, formatAuDate } from './snooze.js';
import { rankCommands, highlight } from './palette.js';
import { renderMarkdown } from './markdown.js';
import { newId, titleFrom, groupChats, createChatStore } from './chats.js';
import { cardFor } from './chatcards.js';
import { CATEGORIES } from './mail-sort.js';
hydrateIcons(document);

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PARA = ['Project', 'Area', 'Resource', 'Archive'];
let mode = 'assistant', compose, desktop = false, cloneUI, store, index, brief, mailState = { byId: new Map(), info: new Map(), counts: { Action: 0 }, total: 0 }, mailUI, items = [], chatHist = [], emb = null, sem = { state: 'off', msg: '' }, prevSeen = null;
const lib = { para: '', area: '', tag: '', q: '', shown: 60 };

function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), ms); }

const noteDocs = () => store.docs.filter(d => d.source !== 'Email');   // email threads live in 📬 Mail, not the Library or note counts
const noteCount = () => store.docs.length - mailState.total;
function rebuild() {
  mailState = computeMail(store.docs, store.settings, emb);
  index = Index.build(store.docs.filter(d => d.source !== 'Email' || !QUIET.has(mailState.byId.get(d.id)?.category)), emb);   // spam and promos stay out of answers
  brief = buildBrief(store.docs, { areas: store.areas(), mail: mailState.info });
  { const ar = store.areas(), byId = new Map(store.docs.map(d => [d.id, d])); for (const x of [...brief.decisions, ...brief.upcoming]) x.area = areaOf(x, ar, byId.get(x.id)); }
  items = todos(brief, store.docs, store.settings.taskState || {}, new Date(), store.areas());
  const has = store.docs.length > 0;
  $('#welcome').classList.toggle('hidden', has); document.body.classList.toggle('ob', !has);
  $('#suggest').classList.toggle('hidden', !has || mode === 'clone');
  $('#modeSeg').classList.toggle('hidden', !has);
  const areas = [...new Set(noteDocs().map(d => d.area))].sort();
  const mb = $('#mailBadge'); mb.textContent = mailState.counts.Action || ''; mb.classList.toggle('hidden', !mailState.counts.Action); mb.setAttribute('aria-label', `${mailState.counts.Action} need you`);
  $('#askarea').innerHTML = '<option value="">All areas</option>' + areas.map(a => `<option>${esc(a)}</option>`).join('');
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
    rebuild(); await index.useEmbedder(emb);   // re-sorts email with the meaning model too
    if ($('#mail').classList.contains('on')) mailUI.render();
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
function upsell(feature) { return `<div class="upsell"><p><span class="lock">PRO</span> <b>${esc(PRO_FEATURES[feature] || 'This')}</b> is part of ${esc(CONFIG.productName)} Pro (${esc(CONFIG.proPrice)}, ${esc(CONFIG.proPriceNote)}).</p><button class="ghost" data-go="set">See Pro</button></div>`; }
document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) { show(g.dataset.go); if (g.dataset.go === 'set') $('#procard').scrollIntoView({ block: 'start' }); } });
async function activateKey(key, quiet = false) {
  const r = await verifyKey(key);
  if (!r.ok) { if (!quiet) $('#licMsg').textContent = r.reason; return r; }
  const rec = { plan: r.plan, id: r.id, key: key.trim().replace(/\s+/g, ''), activated: new Date().toISOString(), ...(r.expires ? { expires: r.expires } : {}) };
  if (r.plan === 'clone') { await store.saveSettings({ cloneLicence: rec }); rebuild(); renderSettings(); cloneUI.render(); toast(`My Clone unlocked until ${new Date(r.expires + 'T12:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })} — thank you!`, 4500); return r; }
  await store.saveSettings({ licence: rec });
  rebuild(); renderSettings(); toast('Pro unlocked — thank you!');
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
  show('ask'); document.body.classList.remove('chat-empty-on'); $('#chatEmpty').classList.add('hidden'); $('#chat').style.display = '';
  const pend = document.createElement('div'); pend.className = 'msg me pending'; pend.innerHTML = `<div class="bubble">${esc(q)}</div>`; $('#chat').appendChild(pend);
  const wait = addMsg('bot', '<span class="dots"><span></span><span></span><span></span></span>');
  let r;
  const settings = canUse(store.settings, 'ai') ? store.settings : { ...store.settings, backend: 'offline' };
  const rt = mode === 'clone' ? { intent: 'clone' } : route(q);
  if (rt.intent === 'clone') { try { r = await cloneUI.handle(q); r.backend = r.backend || 'clone'; } catch (e) { r = { answer: 'Something went wrong: ' + e.message, citations: [], backend: 'error' }; } }
  else if (rt.intent !== 'ask') {
    try { r = await runAssistant(rt, assistantCtx()); r.backend = 'assistant'; } catch (e) { r = { answer: 'Something went wrong: ' + e.message, citations: [], backend: 'error' }; }
    if (r.kind === 'action') { rebuild(); if ($('#today').classList.contains('on')) renderToday(); }
  } else try { r = await answer(q, { index, docs: store.docs, brief: askBrief(), settings, history: chatHist, filter: { area: $('#askarea').value || undefined }, areas: store.areas() }); }
  catch (e) { r = { answer: 'Something went wrong: ' + e.message, citations: [], backend: 'error' }; }
  const chat = ensureChat(q);
  chat.messages.push({ role: 'user', text: q, ts: Date.now() });
  let card = cardFor(q, r);
  if (card === 'todos' && r.backend === 'offline' && /^Here's what your notes say:/.test(r.answer)) {
    const g = grouped(items), n = g.overdue.length + g.today.length;
    r = { ...r, answer: n ? `Here's what's on your plate: **${g.overdue.length} overdue** and **${g.today.length} due today**. Tick one off or snooze it below.` : "Nothing is overdue or due today. 🎉 Here's the rest of your week below.", citations: [] };
  }
  chat.messages.push({ role: 'bot', text: r.answer, cites: r.citations || [], note: r.note || '', copy: r.copy || '', compose: r.compose || null, undo: r.undo || null, backend: r.backend || '', card, ts: Date.now() });
  chat.updated = Date.now(); if (!chat.titled) { chat.title = titleFrom(q); chat.titled = true; }
  chats.put(chat).then(renderChatList);
  pend.remove(); wait.remove();
  renderChat(true);
  chatHist.push({ role: 'user', content: q }, { role: 'assistant', content: r.answer });
  return;
}
// ---------- Assistant actions (only ever change things inside this app) ----------
function assistantCtx() {
  return { docs: store.docs, brief: askBrief(), today: new Date(), index, mail: mailState.byId, settings: store.settings, get items() { return items; },
    addTodo, addNote, setDone,
    answer: async q => { const settings = canUse(store.settings, 'ai') ? store.settings : { ...store.settings, backend: 'offline' }; return answer(q, { index, docs: store.docs, brief: askBrief(), settings, history: chatHist, areas: store.areas() }); } };
}
async function addTodo(text) {
  const r = await store.addDocs([{ title: `My to-do · ${new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}`, source: 'My to-dos', text: `- [ ] ${text}`, created: isoDay(new Date()) }], { limit: noteRoom(store.settings, noteCount()) });
  if (r.overLimit) throw new Error(`the free version holds ${FREE_NOTE_LIMIT.toLocaleString()} notes`);
  rebuild(); return r.docs[0]?.id || null;
}
async function addNote(text) {
  const r = await store.addDocs([{ title: `Quick note · ${text.slice(0, 50)}`, source: 'Quick notes', text, created: isoDay(new Date()) }], { limit: noteRoom(store.settings, noteCount()) });
  if (r.overLimit) throw new Error(`the free version holds ${FREE_NOTE_LIMIT.toLocaleString()} notes`);
  rebuild(); return r.docs[0]?.id || null;
}
async function setDone(tid, done) {
  const st = { ...(store.settings.taskState || {}) };
  if (done) st[tid] = { ...(st[tid] || {}), done: true, doneAt: new Date().toISOString() }; else delete st[tid];
  await store.saveSettings({ taskState: st }); items = todos(brief, store.docs, st, new Date(), store.areas());
}
async function undo(u) {
  if (u.type === 'delete' && u.id) await store.deleteDoc(u.id);
  if (u.type === 'undone' && u.tid) await setDone(u.tid, false);
  rebuild(); if ($('#today').classList.contains('on')) renderToday();
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-undo]'); if (!b) return;
  b.disabled = true; await undo(JSON.parse(b.dataset.undo)); b.textContent = 'Undone ✓';
});
document.addEventListener('click', async e => { const b = e.target.closest('[data-copytext]'); if (!b) return; try { await navigator.clipboard.writeText(b.dataset.copytext); toast('Copied — paste it where you want. Nothing was sent.'); } catch { toast('Could not copy — select the text and copy it'); } });
function setMode(m) {
  mode = m; $$('#modeSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
  $('#clonePanel').classList.toggle('hidden', m !== 'clone'); $('#suggest').classList.toggle('hidden', m === 'clone' || !store.docs.length);
  $('#q').placeholder = m === 'clone' ? 'Ask my clone… · draft: tell Coach I can make it · check: …' : 'Ask, or tell me: plan my day · remind me to… · note: …';
  if (m === 'clone') cloneUI.render();
}
$$('#modeSeg button').forEach(b => b.onclick = () => setMode(b.dataset.mode));
function toastAction(html, label, fn, ms = 6000) {
  const t = $('#toast'); t.innerHTML = html + (label ? ` <button class="ghost small-btn" id="toastAct">${esc(label)}</button>` : ''); t.classList.remove('hidden');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), ms);
  if (label) $('#toastAct').onclick = () => { t.classList.add('hidden'); fn?.(); };
}
function toastUndo(msg, fn) {
  const t = $('#toast'); t.innerHTML = `${esc(msg)} <button class="ghost small-btn" id="toastUndo">${icon('undo-2')} Undo</button>`; t.classList.remove('hidden');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 7000);
  $('#toastUndo').onclick = async () => { t.classList.add('hidden'); await fn(); };
}
// Quick capture: the ＋ button or the N key, from anywhere
function openCapture() { if (!store) return; const d = $('#capture'); $('#capText').value = ''; capHint(); d.showModal(); $('#capText').focus(); }
$('#fab').onclick = openCapture;

const CAP_TIP = 'Tip: add a day like “by Friday” or “tomorrow” to give it a due date.';
function capHint() {
  const kind = $('[name=capKind]:checked')?.value, text = $('#capText').value.trim(), el = $('#capHint');
  if (kind !== 'todo' || !text) { el.textContent = CAP_TIP; el.classList.remove('has'); return; }
  const due = findDue(text, isoDay(new Date()), new Date());
  if (due) { el.innerHTML = `${icon('calendar-check', 'xs')} Due <b>${esc(friendly(due.due, new Date()))}</b> <span class="muted">(${esc(due.phrase)})</span>`; el.classList.add('has'); }
  else { el.textContent = CAP_TIP; el.classList.remove('has'); }
}
$('#capText').addEventListener('input', capHint);
document.querySelectorAll('[name=capKind]').forEach(r => r.addEventListener('change', capHint));

$('#capCancel').onclick = () => $('#capture').close();
$('#capForm').onsubmit = async e => {
  e.preventDefault(); const text = $('#capText').value.trim(); if (!text) return;
  const kind = $('[name=capKind]:checked').value; $('#capture').close();
  try {
    const r = await runAssistant({ intent: kind, arg: text }, assistantCtx());
    if ($('#today').classList.contains('on')) renderToday(); if ($('#lib').classList.contains('on')) renderLib();
    toastUndo(kind === 'todo' ? 'Added to your to-dos' : 'Note saved', () => undo(r.undo));
  } catch (err) { toast('Could not save: ' + err.message, 4000); }
};
document.addEventListener('keydown', e => { if ((e.key === 'n' || e.key === 'N') && !e.ctrlKey && !e.metaKey && !e.altKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') && !document.activeElement?.isContentEditable && $('#modal').classList.contains('hidden') && !$('#capture').open) { e.preventDefault(); openCapture(); } });

const CHIP_ICON = { 'Plan my day': 'calendar-check', "What's due today?": 'list-checks', 'Sort my mail': 'inbox', 'Draft a reply': 'reply', 'Ask My Clone': 'scan-face', 'What is coming up?': 'calendar-days' };
function renderSuggest() {
  const ex = ['Plan my day', "What's due today?", ...(mailState.total ? ['Sort my mail', 'Draft a reply'] : []), 'Ask My Clone', 'What is coming up?'];
  $('#suggest').innerHTML = ex.map(q => `<button type="button" class="chip qchip">${icon(CHIP_ICON[q] || 'sparkles', 'xs')} <span>${esc(q)}</span></button>`).join('');
  $$('#suggest .chip').forEach(c => c.onclick = () => {
    const q = c.textContent.trim();
    if (q === 'Ask My Clone') { setMode('clone'); $('#q').placeholder = 'Ask my clone…'; $('#q').focus(); return; }
    if (q === 'Draft a reply') { show('mail'); mailUI.view.cat = 'Action'; mailUI.render(); toast('Pick an email that needs you, then choose a reply starter', 4000); return; }
    ask(q === "What's due today?" ? "What's due today?" : q);
  });
}
document.addEventListener('keydown', e => { if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') && $('#modal').classList.contains('hidden')) { e.preventDefault(); show('ask'); $('#q').focus(); } });
$('#askform').onsubmit = e => { e.preventDefault(); const q = $('#q').value.trim(); if (q) { $('#q').value = ''; ask(q); } };
document.addEventListener('click', e => { const c = e.target.closest('[data-id]'); if (c && (c.classList.contains('cite') || c.classList.contains('src') || c.classList.contains('doc') || c.dataset.open)) openDoc(c.dataset.id); });

// ---------- Tabs ----------
function show(tab) {
  $$('#tabs button').forEach(b => { b.classList.toggle('on', b.dataset.tab === tab); if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  $$('.tab').forEach(t => t.classList.toggle('on', t.id === tab));
  document.body.dataset.tab = tab;
  ({ today: renderToday, mail: () => mailUI.render(), board: renderBoard, lib: renderLib, imp: renderImport, set: renderSettings })[tab]?.();
  if (tab !== 'ask') window.scrollTo(0, 0); else updateEmptyState();
  window.history.replaceState(null, '', tab === 'ask' ? location.pathname : '#' + tab);
}
$$('#tabs button').forEach(b => b.onclick = () => show(b.dataset.tab));

// ---------- Today ----------
function li(text, it, pre = '') { return `<li>${pre}${esc(text)}<small><a data-id="${esc(it.id)}" data-open="1">${esc(it.title)}</a> · ${esc(it.area)}</small></li>`; }
// Areas get a stable icon and hue so the board, areas card and tiles feel like one family.
const AREA_ICON = { 'Game Dev': 'gamepad-2', Moto: 'bike', Swim: 'waves', School: 'school', Fitness: 'zap', 'Mech Arena': 'bot', 'Side Hustles': 'sparkles', Planner: 'calendar', 'AI Setup': 'brain', News: 'newspaper' };
const areaHue = a => { let h = 0; for (const c of String(a)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const areaChip = a => `<span class="achip" style="--h:${areaHue(a)}" aria-hidden="true">${icon(AREA_ICON[a] || 'notebook')}</span>`;
const emptyState = (ic, title, text, extra = '') => `<div class="empty-s"><span class="eic" aria-hidden="true">${icon(ic)}</span><b>${title}</b><p>${text}</p>${extra}</div>`;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function ringSvg(pct) {
  const R = 44, C = 2 * Math.PI * R, off = C * (1 - pct / 100);
  return `<svg viewBox="0 0 112 112" class="ringsvg" aria-hidden="true"><defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--acc)"/><stop offset="1" stop-color="var(--acc2)"/></linearGradient></defs>
    <circle cx="56" cy="56" r="${R}" class="rtrack"/><circle cx="56" cy="56" r="${R}" class="rfill" stroke="url(#rg)" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/></svg>`;
}
function renderSummary() {
  const g = grouped(items), open = items.filter(t => !t.done && t.bucket !== 'old'), done = items.filter(t => t.done).length, total = open.length + done;
  const pct = total ? Math.round(done / total * 100) : 0, needYou = mailState.counts.Action || 0;
  const hr = new Date().getHours(), name = store.settings.ownerName ? ', ' + store.settings.ownerName : '';
  $('#hello').textContent = `${hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening'}${name}`;
  $('#helloDate').textContent = new Date().toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' });
  const hot = g.overdue.length + g.today.length;
  $('#helloSub').textContent = !total ? 'Nothing on your list yet. Add a to-do, or import some notes.' : hot ? `${plural(g.overdue.length, 'thing')} overdue and ${g.today.length} due today. Start with the first one.` : open.length ? `Nothing urgent. ${plural(open.length, 'to-do')} open.` : 'All caught up. Enjoy it.';
  const ring = $('#todayRing'); ring.innerHTML = ringSvg(pct) + `<div class="rcenter"><b>${pct}%</b><span>${done} of ${total} done</span></div>`;
  ring.setAttribute('aria-label', `To-do progress: ${done} of ${total} done`);
  const tile = (cls, ic, n, label, attrs) => `<button type="button" class="tile ${cls}" ${attrs}><span class="tic">${icon(ic)}</span><b>${n}</b><span class="tl">${label}</span></button>`;
  $('#tiles').innerHTML = tile('t-over', 'triangle-alert', g.overdue.length, 'Overdue', 'data-jump="overdue"') + tile('t-today', 'sun', g.today.length, 'Due today', 'data-jump="today"') +
    tile('t-week', 'calendar-days', g.week.length, 'Next 7 days', 'data-jump="week"') + tile('t-mail', 'mail', needYou, 'Emails need you', 'data-jump="mail"') + tile('t-notes', 'notebook', noteDocs().length, 'Notes', 'data-jump="lib"');
}
$('#tiles').addEventListener('click', e => {
  const b = e.target.closest('[data-jump]'); if (!b) return; const k = b.dataset.jump;
  if (k === 'mail') { mailUI.view.cat = 'Action'; show('mail'); return; } if (k === 'lib') { show('lib'); return; }
  const el = $(`#todoGroups .grp.${k}`); const d = el?.closest('details'); if (d) d.open = true; (el || $('#todoGroups')).scrollIntoView({ behavior: 'smooth', block: 'start' });
});
function renderTimeline() {
  const now = new Date(), t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()), dayN = d => Math.round((new Date(d + 'T00:00') - t0) / 864e5);
  const gs = [['This week', x => dayN(x.date) <= 7], ['Next two weeks', x => dayN(x.date) <= 21], ['Later', () => true]], seen = new Set(), out = [];
  for (const [label, test] of gs) {
    const list = brief.upcoming.filter(x => !seen.has(x) && test(x)); list.forEach(x => seen.add(x)); if (!list.length) continue;
    out.push(`<div class="tl-grp"><h4>${label}</h4><ol class="tl-list">${list.slice(0, label === 'Later' ? 3 : 4).map(x => { const d = new Date(x.date + 'T00:00'), n = dayN(x.date);
      return `<li class="tl-item${n <= 7 ? ' soon' : ''}"><span class="tl-date"><b>${d.getDate()}</b><small>${d.toLocaleDateString('en-AU', { month: 'short' })}</small></span><div class="tl-body"><p>${esc(x.text)}</p><small><a data-id="${esc(x.id)}" data-open="1">${esc(x.title)}</a> · ${esc(x.area)}</small></div></li>`; }).join('')}</ol></div>`);
  }
  $('#upcoming').innerHTML = out.join('') || emptyState('calendar', 'Nothing dated yet', 'Dates in your notes, like “by 12 Dec”, show up here.');
}
function renderToday() {
  renderSummary(); renderPlan();
  const counts = noteDocs().reduce((a, d) => (a[d.area] = (a[d.area] || 0) + 1, a), {});
  const tcount = openItems().reduce((a, t) => (a[t.area] = (a[t.area] || 0) + 1, a), {});
  $('#glance').innerHTML = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([a, n]) => `<button class="gcard" data-area="${esc(a)}">${areaChip(a)}<span class="gt"><b>${esc(a)}</b><small>${n} note${n === 1 ? '' : 's'}${tcount[a] ? ` · ${tcount[a]} task${tcount[a] === 1 ? '' : 's'}` : ''}</small></span>${icon('chevron-right')}</button>`).join('') || emptyState('layers', 'No areas yet', 'Import notes and they sort themselves into areas.');
  $$('#glance .gcard').forEach(g => g.onclick = () => { show('ask'); ask(`Summary of ${g.dataset.area}`); });
  renderTodos(); renderChanges(); renderTimeline();
  $('#decisions').innerHTML = brief.decisions.map(t => li(t.text, t)).join('') || `<li class="none">${emptyState('compass', 'No decisions yet', 'Lines starting with <code>Decision:</code> or <code>Rule:</code> show up here.')}</li>`;
  renderWeekly();
}
// "Start here": the one best next thing (oldest overdue, else due today, else an email that needs you), with Done / Snooze.
function actionMails() { return store.docs.filter(d => d.source === 'Email' && mailState.byId.get(d.id)?.action).sort((a, b) => (b.created || '').localeCompare(a.created || '')); }
function startHereList() {
  const g = grouped(items), out = [];
  for (const t of [...g.overdue, ...g.today]) out.push({ type: 'todo', t });
  for (const d of actionMails()) out.push({ type: 'mail', d });
  if (!out.length) for (const t of g.week) out.push({ type: 'todo', t });
  return out;
}
const dueWord = t => t.bucket === 'overdue' ? `overdue (${t.when})` : t.bucket === 'today' ? 'due today' : t.due ? `due ${t.when}` : 'no date';
function renderPlan() {
  const el = $('#planCard'); el.classList.toggle('hidden', !store.docs.length); if (!store.docs.length) return;
  const list = startHereList(), n = mailState.counts.Action || 0, [first, ...rest] = list;
  const snz = x => x.type === 'todo' ? `<button type="button" class="quiet small-btn snzbtn" data-snz="${esc(x.t.tid)}" aria-haspopup="dialog" aria-label="Snooze: ${esc(x.t.text)}">${icon('clock')} <span>Snooze</span></button>` : '';
  let body;
  if (!first) body = `<div class="sh-empty">${emptyState('circle-check', 'Nothing needs you right now', 'No overdue or due-today to-dos and no emails waiting. Enjoy it.')}</div>`;
  else if (first.type === 'todo') {
    const t = first.t;
    body = `<div class="sh-main"><label class="sh-check"><input type="checkbox" data-tid="${esc(t.tid)}" aria-label="Done: ${esc(t.text)}"><span class="tt">${esc(t.text)}</span></label>
      <div class="sh-meta"><span class="due ${t.bucket}">${t.bucket === 'overdue' ? icon('triangle-alert', 'xs') + ' ' : ''}${esc(dueWord(t))}</span><span class="sh-src"><a data-id="${esc(t.id)}" data-open="1">${esc(t.title)}</a> · ${esc(t.area)}</span></div>
      <div class="row-btns tight sh-acts">${snz(first)}</div></div>`;
  } else {
    const d = first.d, r = mailState.byId.get(d.id) || {};
    body = `<div class="sh-main"><div class="sh-mail"><span class="tt">${icon('mail')} Reply to ${esc(d.mail?.from?.name || d.mail?.from?.addr || 'them')}: ${esc(d.title)}</span></div>
      ${r.ask ? `<div class="sh-meta">${esc(String(r.ask).slice(0, 160))}</div>` : ''}
      <div class="row-btns tight sh-acts"><button type="button" class="ghost small-btn" data-shmail="${esc(d.id)}">${icon('mail-open')} Open email</button></div></div>`;
  }
  const nxt = rest.slice(0, 2).map(x => x.type === 'todo'
    ? `<li><div class="nx-b"><span class="nx-t">${esc(x.t.text)}</span><span class="due ${x.t.bucket}">${x.t.bucket === 'overdue' ? icon('triangle-alert', 'xs') + ' ' : ''}${esc(dueWord(x.t))}</span></div>${snz(x)}</li>`
    : `<li><button type="button" class="quiet nx-mail" data-shmail="${esc(x.d.id)}">${icon('mail')} Reply to ${esc(x.d.mail?.from?.name || 'them')}: ${esc(x.d.title)}</button></li>`).join('');
  el.innerHTML = `<h3 id="planH">${icon('flag')} Start here</h3>${body}
    ${nxt ? `<div class="sh-next"><h4>Then</h4><ul class="nx-list">${nxt}</ul></div>` : ''}
    <div class="row-btns tight sh-foot">${n ? `<button class="ghost small-btn" id="planMail">${icon('mail')} ${n} email${n === 1 ? '' : 's'} need${n === 1 ? 's' : ''} you</button>` : ''}<button class="ghost small-btn" id="planFull">${icon('message-square')} Full plan</button></div>`;
  $('#planFull').onclick = () => { show('ask'); ask('Plan my day'); };
  if (n) $('#planMail').onclick = () => { mailUI.view.cat = 'Action'; show('mail'); };
}

// ---------- Snooze ----------
let snzTid = null;
const dayLabel = iso => new Date(iso + 'T00:00').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' });
async function setSnooze(tid, iso) {
  const st = { ...(store.settings.taskState || {}) }, prev = st[tid]?.snooze;
  st[tid] = { ...(st[tid] || {}) }; if (iso) st[tid].snooze = iso; else delete st[tid].snooze;
  await store.saveSettings({ taskState: st }); items = todos(brief, store.docs, st, new Date(), store.areas());
  refreshTodos();
  toastUndo(iso ? `Snoozed until ${dayLabel(iso)}` : 'Back on your list', async () => { await setSnooze(tid, prev || ''); });
}
function refreshTodos() { renderTodos(); renderPlan(); renderWeekly(); if ($('#board').classList.contains('on')) renderBoard(); refreshChatCards(); }
function openSnooze(tid) {
  const t = items.find(x => x.tid === tid); if (!t) return; snzTid = tid;
  $('#snzText').textContent = t.text;
  const now = new Date(), tm = snoozeDate('tomorrow', now), wk = snoozeDate('week', now);
  $('#snoozeDlg [data-snzk=tomorrow]').innerHTML = `${icon('sun')} <span>Tomorrow</span><small>${esc(dayLabel(tm))}</small>`;
  $('#snoozeDlg [data-snzk=week]').innerHTML = `${icon('calendar-days')} <span>Next week</span><small>Monday ${esc(dayLabel(wk).replace(/^\w+,\s*/, ''))}`;
  const inp = $('#snzDate'); inp.value = formatAuDate(tm); $('#snzDateErr').textContent = '';
  $('#snzUndo').classList.toggle('hidden', !t.snooze);
  $('#snoozeDlg').showModal();
}
$('#snoozeDlg').addEventListener('click', async e => {
  const b = e.target.closest('[data-snzk]'); if (b) { $('#snoozeDlg').close(); await setSnooze(snzTid, snoozeDate(b.dataset.snzk)); }
});
$('#snzForm').onsubmit = async e => {
  e.preventDefault(); const v = parseAuDate($('#snzDate').value);
  if (!v) { $('#snzDateErr').textContent = 'Use day/month/year, e.g. 05/12/2026.'; $('#snzDate').focus(); return; }
  if (v <= isoDay(new Date())) { $('#snzDateErr').textContent = 'Pick a date after today.'; $('#snzDate').focus(); return; }
  $('#snoozeDlg').close(); await setSnooze(snzTid, v);
};
$('#snzUndo').onclick = async () => { $('#snoozeDlg').close(); await setSnooze(snzTid, ''); };
$('#snzClose').onclick = () => $('#snoozeDlg').close();
document.addEventListener('click', e => {
  const b = e.target.closest('[data-snz]'); if (b) { openSnooze(b.dataset.snz); return; }
  const m = e.target.closest('[data-shmail]'); if (m) { mailUI.view.cat = ''; show('mail'); mailUI.open(m.dataset.shmail); }
});

// ---------- To-dos ----------
const OPEN_GROUPS = new Set(['overdue', 'today', 'week']);
function renderTodos() {
  const g = grouped(items), open = items.filter(t => !t.done && t.bucket !== 'old');
  $('#ntasks').textContent = open.length; if ($('#today').classList.contains('on')) renderSummary();
  // rows already shown in the Start here card are not repeated in the list below
  const shown = new Set(store.docs.length ? startHereList().slice(0, 3).filter(x => x.type === 'todo').map(x => x.t.tid) : []);
  let hiddenN = 0;
  const row = t => { if (shown.has(t.tid)) return ''; return `<li class="todo ${t.bucket}"><label><input type="checkbox" data-tid="${esc(t.tid)}"${t.done ? ' checked' : ''} aria-label="Done: ${esc(t.text)}"><span class="tt">${esc(t.text)}</span></label>` +
    `<small><span class="tmeta">${t.snooze ? `<span class="due snoozed">${icon('clock', 'xs')} Snoozed until ${esc(dayLabel(t.snooze))}</span>${t.due ? ` · was due ${esc(t.when)}` : ''} · ` : t.when ? `<span class="due ${t.bucket}">${t.bucket === 'overdue' ? icon('triangle-alert', 'xs') + ' ' : ''}${esc(t.when)}</span> · ` : ''}<a data-id="${esc(t.id)}" data-open="1">${esc(t.title)}</a> · ${esc(t.area)}</span>` +
    (t.done ? '' : `<button type="button" class="quiet snzrow" data-snz="${esc(t.tid)}" aria-haspopup="dialog" aria-label="Snooze: ${esc(t.text)}" title="Snooze">${icon(t.snooze ? 'rotate-ccw' : 'clock')}<span>${t.snooze ? 'Change' : 'Snooze'}</span></button>`) + `</small></li>` };
  const parts = BUCKETS.filter(([k]) => g[k].length).map(([k, label]) => {
    const kept = g[k].filter(t => !shown.has(t.tid)), rows = kept.slice(0, k === 'nodate' ? 25 : 40).map(row).filter(Boolean), list = rows.join('');
    hiddenN += g[k].length - kept.length;
    if (!rows.length) return '';
    return OPEN_GROUPS.has(k) || (k === 'nodate' && !g.overdue.length && !g.today.length && !g.week.length)
      ? `<h4 class="grp ${k}">${label} <span class="pill">${kept.length}</span></h4><ul class="list todolist">${list}</ul>`
      : `<details class="grp"><summary><h4 class="grp ${k}">${label} <span class="pill">${kept.length}</span></h4></summary><ul class="list todolist">${list}</ul></details>`;
  });
  $('#todoGroups').innerHTML = parts.join('') + (hiddenN ? `<p class="muted small sh-note">${icon('flag', 'xs')} ${hiddenN} ${hiddenN === 1 ? 'to-do is' : 'to-dos are'} shown in <b>Start here</b> above.</p>` : '') || emptyState('clipboard-check', 'No to-dos yet', 'Lines like <code>- [ ] thing</code>, <code>TODO: thing</code> or <code>Remember: thing</code> in your notes show up here, with due dates like “by Friday”. Or add one above.');
}
document.addEventListener('change', async e => {
  const c = e.target.closest('input[data-tid]'); if (!c) return;
  const st = { ...(store.settings.taskState || {}) };
  if (c.checked) st[c.dataset.tid] = { ...(st[c.dataset.tid] || {}), done: true, doneAt: new Date().toISOString() }; else delete st[c.dataset.tid];
  await store.saveSettings({ taskState: st });
  items = todos(brief, store.docs, st, new Date(), store.areas());
  if (c.checked) toast('Nice — done'); 
  setTimeout(() => { renderTodos(); renderPlan(); renderWeekly(); if ($('#board').classList.contains('on')) renderBoard(); refreshChatCards(); }, c.checked ? 450 : 0);
});
$('#todoForm').onsubmit = async e => {
  e.preventDefault(); const t = $('#todoText').value.trim(); if (!t) return;
  try { await addTodo(t); } catch (err) { toast(err.message, 4000); return; }
  $('#todoText').value = ''; renderToday(); toast('Added to your to-dos');
};
$('#icsBtn').onclick = () => {
  if (!canUse(store.settings, 'calendar')) { toast('Calendar export is part of Pro', 3500); return; }
  const dated = items.filter(t => t.due && !t.done && t.bucket !== 'old');
  if (!dated.length) { toast('No dated to-dos yet — add a date like "by Friday"'); return; }
  download(`second-brain-todos-${stamp()}.ics`, toICS(dated), 'text/calendar'); toast(`Calendar file with ${dated.length} to-do${dated.length === 1 ? '' : 's'} saved — open it to add them to your calendar`, 4500);
};
function dueSummary() { const g = grouped(items); return { overdue: g.overdue.length, today: g.today.length, first: [...g.overdue, ...g.today][0] }; }
async function notifyDue(manual = false) {
  const d = dueSummary();
  if (!d.overdue && !d.today) { if (manual) toast('Nothing due today'); return; }
  const body = `${d.today ? `${d.today} due today` : ''}${d.today && d.overdue ? ' · ' : ''}${d.overdue ? `${d.overdue} overdue` : ''}${d.first ? ` — ${d.first.text.slice(0, 80)}` : ''}`;
  try { const reg = await navigator.serviceWorker?.getRegistration(); if (reg?.showNotification) await reg.showNotification(`${CONFIG.productName} to-dos`, { body, icon: 'icons/icon-192.png', tag: 'sb-due' }); else new Notification('Second Brain to-dos', { body, icon: 'icons/icon-192.png' }); localStorage.setItem('sb-reminded', isoDay(new Date())); }
  catch { toast(body, 5000); }
}
$('#remindBtn').onclick = async () => {
  if (!('Notification' in window)) { toast('This browser can\'t show notifications — try the calendar export instead', 4500); return; }
  const p = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (p !== 'granted') { toast('Notifications are blocked for this site — you can allow them in the browser settings', 4500); return; }
  await store.saveSettings({ remindOn: true }); notifyDue(true); toast('I\'ll remind you about due to-dos when you open ' + CONFIG.productName, 4000);
};

// ---------- What changed since last time ----------
function renderChanges() {
  const el = $('#changes'); const c = prevSeen && prevSeen.docs?.length ? changes(prevSeen, noteDocs(), items, brief) : null;
  const any = c && (c.newDocs.length || c.newTasks.length || c.nowOverdue.length || c.decisions.length || c.finished.length);
  el.classList.toggle('hidden', !any); if (!any) return;
  const when = new Date(c.since), days = daysBetween(when, new Date());
  const label = days === 0 ? `earlier today, ${when.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}` : days === 1 ? 'yesterday' : `${when.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'short' })}`;
  const part = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  el.innerHTML = `<h3 id="chH">${icon('sparkles')} Since your last visit <span class="muted small">(${esc(label)})</span></h3><div class="chg">` +
    (c.newDocs.length ? `<div><b>${part(c.newDocs.length, 'new note')}</b><small>${c.areas.slice(0, 4).map(([a, n]) => `${esc(a)} ${n}`).join(' · ')}</small><ul class="list">${c.newDocs.slice(0, 4).map(d => `<li><a data-id="${esc(d.id)}" data-open="1">${esc(d.title)}</a></li>`).join('')}</ul></div>` : '') +
    (c.newTasks.length ? `<div><b>${part(c.newTasks.length, 'new to-do')}</b><ul class="list">${c.newTasks.slice(0, 4).map(t => li(t.text, t)).join('')}</ul></div>` : '') +
    (c.nowOverdue.length ? `<div><b class="warnc">${part(c.nowOverdue.length, 'to-do')} now overdue</b><ul class="list">${c.nowOverdue.slice(0, 4).map(t => li(t.text, t)).join('')}</ul></div>` : '') +
    (c.decisions.length ? `<div><b>${part(c.decisions.length, 'new decision')}</b><ul class="list">${c.decisions.slice(0, 3).map(x => li(x.text, x)).join('')}</ul></div>` : '') +
    (c.finished.length ? `<div><b>${icon('party-popper', 'xs')} ${part(c.finished.length, 'to-do')} done</b></div>` : '') + '</div>';
}
// the Chief of Staff answers from the live to-do list: done ones left out, overdue and soonest first
const ORDER = { overdue: 0, today: 1, week: 2, later: 3, nodate: 4, snoozed: 5 };
const openItems = () => items.filter(t => !t.done && t.bucket !== 'old').sort((a, b) => ORDER[a.bucket] - ORDER[b.bucket] || (a.due || '9').localeCompare(b.due || '9'));
const askBrief = () => ({ ...brief, tasks: openItems() });
const saveSeen = () => { if (store && store.docs.length) store.setKV('lastSeen', snapshot(noteDocs(), items, brief)).catch(() => {}); };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveSeen(); });
window.addEventListener('pagehide', saveSeen);

// ---------- Status board ----------
function renderBoard() {
  const rows = board(noteDocs(), brief, items, store.areas());
  const n = s => rows.filter(r => r.status === s).length;
  $('#boardSum').textContent = rows.length ? `${rows.length} areas · ${n('attention')} need attention · ${n('active')} active · ${n('quiet')} quiet` : '';
  const badge = { attention: 'Needs attention', active: 'Active', quiet: 'Quiet' };
  $('#boardGrid').innerHTML = rows.map(b => `<article class="bcard ${b.status}" aria-label="${esc(b.area)}: ${badge[b.status]}">
    <header><h3>${areaChip(b.area)}${esc(b.area)}</h3><span class="bstat ${b.status}"><i class="dot ${b.status}"></i>${badge[b.status]}</span></header>
    <div class="bnums"><span><b>${b.notes}</b> notes</span><span><b>${b.open}</b> open</span>${b.overdue ? `<span class="warnc"><b>${b.overdue}</b> overdue</span>` : ''}<span>last note <b>${esc(b.lastWhen)}</b></span></div>
    ${b.next ? `<p class="bnext"><span class="blabel">Next</span>${b.next.when ? `<span class="due">${esc(b.next.when)}</span>` : ''} ${esc(b.next.text.slice(0, 120))}</p>` : ''}
    ${b.decision ? `<p class="bnext"><span class="blabel">Decision</span> ${esc(b.decision.text.slice(0, 140))}</p>` : ''}
    <div class="row-btns"><button class="ghost small-btn" data-ask-area="${esc(b.area)}">Catch me up</button><button class="ghost small-btn" data-lib-area="${esc(b.area)}">Notes</button></div>
  </article>`).join('') || emptyState('layout-dashboard', 'No areas yet', 'Import some notes (or try the example data) to see every area at a glance.');
}
document.addEventListener('click', e => {
  const a = e.target.closest('[data-ask-area]'); if (a) { show('ask'); ask(`Summary of ${a.dataset.askArea}`); return; }
  const l = e.target.closest('[data-lib-area]'); if (l) { lib.area = l.dataset.libArea; lib.para = ''; lib.q = ''; show('lib'); }
});

function renderWeekly() {
  const el = $('#weekly');
  if (!canUse(store.settings, 'weekly')) { const w = weeklyReview(noteDocs(), brief), g = grouped(items); el.innerHTML = `<h3>${icon('calendar')} Weekly digest</h3><p class="muted">This week: ${w.newNotes} new notes · ${g.overdue.length} overdue · ${g.today.length + g.week.length} due in 7 days.</p>` + upsell('weekly'); return; }
  const w = weeklyReview(noteDocs(), brief);
  const day = s => new Date(s + 'T00:00').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' });
  el.innerHTML = `<h3>${icon('calendar')} Weekly review</h3><div class="grid3">
    <div><div class="stat">${w.newNotes}</div><div class="muted small">new notes this week${w.byArea.length ? ': ' + w.byArea.slice(0, 4).map(([a, n]) => `${esc(a)} ${n}`).join(', ') : ''}</div></div>
    <div><b>Next 14 days</b><ul class="list">${w.soon.slice(0, 5).map(u => li(u.text, u, `<span class="when">${day(u.date)}</span>`)).join('') || '<li class="muted">Nothing dated.</li>'}</ul></div>
    <div><b>Projects going quiet</b> <span class="muted small">(no new notes for 30+ days — finish, or archive?)</span><ul class="list">${w.quiet.map(d => `<li><a data-id="${esc(d.id)}" data-open="1">${esc(d.title)}</a><small>${esc(d.area)}</small></li>`).join('') || '<li class="muted">None — nice.</li>'}</ul></div>
  </div>${w.decisions.length ? `<b>New decisions this week</b><ul class="list">${w.decisions.map(x => li(x.text, x)).join('')}</ul>` : ''}
  <div class="row-btns"><button id="dgCopy" class="ghost small-btn">${icon('copy')} Copy digest</button><button id="dgDown" class="ghost small-btn">${icon('file-down')} Download (.md)</button><button id="dgPrint" class="ghost small-btn">${icon('printer')} Print</button></div>`;
  el.querySelector('h3').innerHTML = icon('calendar') + ' Weekly review &amp; digest';
  const md = () => digest({ docs: noteDocs(), brief, items, boardRows: board(noteDocs(), brief, items, store.areas()), review: weeklyReview(noteDocs(), brief), name: store.settings.ownerName });
  $('#dgCopy').onclick = async () => { try { await navigator.clipboard.writeText(md()); toast('Digest copied — paste it anywhere'); } catch { download(`weekly-digest-${stamp()}.md`, md(), 'text/markdown'); } };
  $('#dgDown').onclick = () => download(`weekly-digest-${stamp()}.md`, md(), 'text/markdown');
  $('#dgPrint').onclick = () => { const p = $('#printArea'); p.innerHTML = fmt(md().replace(/^#+ /gm, '**').replace(/^(\*\*.*)$/gm, '$1**').replace(/\*\*\*\*/g, '**').replace(/~~/g, ''), []); document.body.classList.add('printing'); window.print(); document.body.classList.remove('printing'); };
}

// ---------- Library ----------
function renderLib() {
  const all = noteDocs();
  $('#ndocs').textContent = `${all.length} notes${mailState.total ? ` · ${mailState.total} email threads are in Mail` : ''}`;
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
  if (q) list = index.search(q, 100, filter).map(h => ({ ...store.docs.find(d => d.id === h.id), _snip: h.body })).filter(d => d.source !== 'Email');
  else list = all.filter(d => (!filter.para || d.para === filter.para) && (!filter.area || d.area === filter.area) && (!filter.tag || (d.tags || []).includes(filter.tag)))
    .sort((a, b) => (b.pinned - a.pinned) || (b.created || b.added || '').localeCompare(a.created || a.added || ''));
  $('#doclist').innerHTML = list.slice(0, lib.shown).map(d => `<button class="doc" data-id="${esc(d.id)}">${areaChip(d.area)}<span class="dbody"><span class="dtop">${d.pinned ? `<span class="pin">${icon('pin', 'xs')}</span>` : ''}<b>${esc(d.title)}</b></span><span class="dtags"><span class="tag ${esc(d.para)}">${esc(d.para)}</span><span class="tag">${esc(d.area)}</span><span class="tag">${esc(d.source)}</span>${(d.tags || []).map(t => `<span class="tag">#${esc(t)}</span>`).join('')}</span><p>${esc((d._snip || d.text || '').slice(0, 240))}</p></span></button>`).join('') || emptyState('search-x', 'Nothing here yet', lib.q || lib.area || lib.para || lib.tag ? 'No notes match. Try fewer filters.' : 'Import your notes and chats to fill your library.');
  $('#more').classList.toggle('hidden', list.length <= lib.shown);
}
let libT; $('#libsearch').oninput = e => { clearTimeout(libT); libT = setTimeout(() => { lib.q = e.target.value; lib.shown = 60; renderLib(); }, 200); };
$('#more').onclick = () => { lib.shown += 60; renderLib(); };

// ---------- Doc modal ----------
let cur = null;
function openDoc(id) {
  const d = store.docs.find(x => x.id === id); if (!d) return;
  if (d.source === 'Email') { mailUI.view.cat = ''; show('mail'); mailUI.open(id); return; }
  cur = d;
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
  $('#howto').innerHTML = list.map(h => `<details${picked.has(h.name) ? ' open' : ''}><summary><span class="mono" aria-hidden="true">${esc(h.name[0])}</span> ${esc(h.name)} ${h.verified ? '<span class="tag Area">supported</span>' : '<span class="tag">unverified format</span>'}</summary><ol>${h.steps.map(s => `<li>${s}</li>`).join('')}</ol></details>`).join('');
}
// Reads files in a background worker (falls back to this page) and adds notes as they arrive.
function runImport(files, onProgress, onDocs) {
  const mail = { sinceMonths: store.settings.mailMonths ?? 12, me: store.settings.mailMe || [] };
  const inPage = () => importFiles(files, onProgress, { onDocs, mail });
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
    w.postMessage({ files, mail });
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
    const r = await store.addDocs(docs, { limit: noteRoom(store.settings, noteCount()) });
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
    const em = tot.bySrc.Email || 0;
    $('#progress').innerHTML = `<b>${icon('circle-check')} Added ${tot.added - em} notes${em ? ` and ${em} email threads` : ''}</b>${tot.updated ? ` · ${tot.updated} updated from a newer export` : ''}${tot.duplicates ? ` · ${tot.duplicates} already there` : ''} · total ${store.docs.length} <span class="muted small">(${secs}s)</span>`;
    if (tot.overLimit) { $('#limitNote').innerHTML = `<div class="card pro">${upsell('unlimited')}<p class="muted small">The free version holds ${FREE_NOTE_LIMIT.toLocaleString()} notes; ${tot.overLimit} weren't added. Nothing is lost — import the same files again after unlocking Pro.</p></div>`; $('#limitNote').classList.remove('hidden'); }
    const skipped = report.filter(x => x.skipped), problems = skipped.filter(x => !/secret|account details|not chats|printable copy|export extra|not supported|left out \(change it|older threads left out/.test(x.skipped));
    const quiet = skipped.filter(x => !problems.includes(x));
    $('#report').innerHTML = Object.entries(tot.bySrc).map(([s, n]) => `<li>${icon('file-text', 'xs')} ${esc(s)}: ${n}</li>`).join('') +
      problems.map(p => `<li class="problem" role="alert">${icon('triangle-alert', 'xs')} <b>${esc(p.name.split(/[\\/!]/).filter(Boolean).pop())}</b>: ${esc(p.skipped)}</li>`).join('') +
      (quiet.length ? `<li class="muted"><details><summary>Left out ${quiet.length} file${quiet.length === 1 ? '' : 's'} on purpose</summary><ul>${quiet.slice(0, 40).map(s => `<li>${esc(s.name.split('/').pop())} — ${esc(s.skipped)}</li>`).join('')}</ul></details></li>` : '');
    if (!tot.added && !tot.updated && !tot.duplicates && !problems.length) $('#report').innerHTML += '<li class="problem">' + icon('triangle-alert', 'xs') + ' No notes found. Check you picked the export file (usually a .zip) — the guides below show where each app puts it.</li>';
    if (em) $('#report').innerHTML = `<li>${icon('mail', 'xs')} <b>${em} email threads</b> sorted on this device <button class="small-btn" data-go="mail">Open Mail →</button></li>` + $('#report').innerHTML;
    toast(em ? `Added ${em} email threads${tot.added - em ? ` and ${tot.added - em} notes` : ''}` : `Added ${tot.added} notes`); startSmartSearch();
  } catch (e) { await chain.catch(() => {}); bar.classList.add('hidden'); rebuild(); $('#progress').textContent = 'Stopped: ' + e.message + (tot.added ? ` (${tot.added} notes were added before it stopped)` : ''); }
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
  const shift = demoShift(b);
  b.docs = b.docs.map(d => shiftDoc(d, shift));
  const r = await store.restore(b); rebuild(); toast(`Loaded ${r.added} example notes`); startSmartSearch();
  ask('What should I do next?');
};

// keep the example dates fresh (whole weeks, so "by Friday" in an example email is still a Friday)
const demoShift = b => Math.round(daysBetween(parseDay(b.exported.slice(0, 10)), new Date()) / 7) * 7;
async function loadExampleMail() {
  const b = await (await fetch('examples/example-backup.json')).json(), shift = demoShift(b);
  const r = await store.addDocs(b.docs.filter(d => d.source === 'Email').map(d => ({ ...shiftDoc(d, shift), _restored: true })));
  rebuild(); mailUI.render(); toast(`Loaded ${r.added} example email threads`);
}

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
  renderThemes();
  const acc = document.documentElement.dataset.accent || '';
  $$('.swatch').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.accent === acc)));
  navigator.storage?.estimate?.().then(e => { $('#storage').textContent = `Using ${(e.usage / 1e6).toFixed(1)} MB on this device · ${noteCount()} notes${mailState.total ? ` · ${mailState.total} email threads` : ''}`; });
  mailUI.renderSettings();
}
function renderPro() {
  const on = pro(), s = store.settings;
  $('#proStatus').textContent = on ? 'Unlocked' : 'Free plan';
  $('#proFree').classList.toggle('hidden', on); $('#proOn').classList.toggle('hidden', !on);
  $('#proFeatures').innerHTML = Object.values(PRO_FEATURES).map(f => `<li>${esc(f)}</li>`).join('');
  const buy = $('#buyBtn');
  if (CONFIG.checkoutUrl) { buy.href = CONFIG.checkoutUrl; buy.textContent = `Get Pro — ${CONFIG.proPrice}`; $('#buyNote').textContent = CONFIG.proPriceNote + ' · your key arrives by email'; }
  else { buy.href = CONFIG.waitlistUrl || CONFIG.repoUrl; buy.textContent = 'Pro is coming soon — get notified'; $('#buyNote').textContent = `Planned price ${CONFIG.proPrice} (${CONFIG.proPriceNote}). Nothing to pay yet.${CONFIG.waitlistUrl ? '' : ' On GitHub, tap Watch → Custom → Releases to hear when it launches.'}`; }
  const cs = cloneStatus(s);
  $('#cloneLicStatus').textContent = { none: 'Not started', trial: `Free preview · ${cs.daysLeft} days left`, 'trial-ended': 'Preview ended', active: 'Active', 'renew-soon': `Renew in ${cs.daysLeft} days`, expired: 'Ended' }[cs.state];
  $('#clonePriceTxt').textContent = `${CONFIG.clonePrice} ${CONFIG.clonePriceNote}`;
  $('#cloneLicInfo').textContent = s.cloneLicence ? `Key ${s.cloneLicence.id} · ${cs.state === 'expired' ? 'ended' : 'renews'} ${new Date(s.cloneLicence.expires + 'T12:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}. Renewing gives you a new key for the next year.` : (CONFIG.cloneCheckoutUrl ? '' : 'Buying My Clone is coming soon — nothing to pay yet.');
  if (on) $('#proKeyInfo').textContent = `Key ${s.licence.id}${s.licence.activated ? ' · unlocked ' + new Date(s.licence.activated).toLocaleDateString('en-AU') : ''}. Your key also comes back when you restore a backup.`;
}
$('#activate').onclick = async () => { const k = $('#licenceKey').value; if (!k.trim()) { $('#licMsg').textContent = 'Paste your key first.'; return; } $('#licMsg').textContent = 'Checking…'; const r = await activateKey(k); if (r.ok) { $('#licenceKey').value = ''; $('#licMsg').textContent = ''; } };
$('#deactivate').onclick = async () => { if (!confirm('Remove Pro from this device? You can paste your key again any time.')) return; await store.saveSettings({ licence: null, backend: 'offline' }); rebuild(); renderSettings(); toast('Pro removed from this device'); };
$('#semOn').onchange = async e => { await store.saveSettings({ smartSearch: e.target.checked }); if (!e.target.checked) { emb = null; rebuild(); sem = { state: 'off', msg: 'Off' }; renderSem(); } else startSmartSearch(true); };
$('#remindOn').onchange = async e => { if (e.target.checked) { $('#remindBtn').click(); } else await store.saveSettings({ remindOn: false }); };
// ---------- Themes (free) ----------
const mini = id => `<span class="pv-m" data-look="${id}"><i class="pv-side"><b></b><b></b><b></b></i><span class="pv-main"><i class="pv-h"></i><span class="pv-card"><i class="pv-l1"></i><i class="pv-l2"></i><span class="pv-row"><i class="pv-b1"></i><i class="pv-b2"></i></span></span><span class="pv-card sm"><i class="pv-ck"></i><i class="pv-l2"></i></span></span></span>`;
const preview = t => t.id === 'auto' ? `<span class="pv pv-auto">${mini('light')}${mini('dark')}</span>` : `<span class="pv">${mini(t.id)}</span>`;
function renderThemes() {
  const cur = currentTheme();
  $('#themePicker').innerHTML = THEMES.map(t => `<button type="button" class="tcard" role="radio" aria-checked="${t.id === cur}" data-theme-id="${t.id}">${preview(t)}<span class="tn">${esc(t.name)}${t.isNew ? '<em class="newtag">New</em>' : ''}${icon('check')}</span><small>${esc(t.note)}</small></button>`).join('');
  $('#themeMenu').innerHTML = THEMES.map(t => `<button type="button" role="menuitemradio" aria-checked="${t.id === cur}" data-theme-id="${t.id}"><span class="sw" style="background:linear-gradient(135deg,${t.sw[0]} 0 45%,${t.sw[1]} 45% 75%,${t.sw[2]} 75%)"></span>${esc(t.name)}${t.isNew ? '<em class="newtag">New</em>' : ''}${t.id === cur ? `<span class="ck">${icon('check')}</span>` : ''}</button>`).join('');
}
function pickTheme(id) { setTheme(id); renderThemes(); }
document.addEventListener('click', e => {
  const b = e.target.closest('[data-theme-id]');
  if (b) { const inMenu = !!b.closest('#themeMenu'); pickTheme(b.dataset.themeId); if (inMenu) { closeThemeMenu(); $('#themeBtn').focus(); } return; }
  if (!e.target.closest('#themeMenu,#themeBtn')) closeThemeMenu();
});
function closeThemeMenu() { $('#themeMenu').classList.add('hidden'); $('#themeBtn').setAttribute('aria-expanded', 'false'); }
$('#themeBtn').onclick = () => { const m = $('#themeMenu'); const open = m.classList.contains('hidden'); renderThemes(); m.classList.toggle('hidden', !open); $('#themeBtn').setAttribute('aria-expanded', String(open)); if (open) m.querySelector('[aria-checked=true]')?.focus(); };
$('#themeMenu').addEventListener('keydown', e => {
  const items = $$('#themeMenu button'), i = items.indexOf(document.activeElement);
  if (e.key === 'Escape') { closeThemeMenu(); $('#themeBtn').focus(); }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus(); }
});
$('#themePicker').addEventListener('keydown', e => {
  if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
  e.preventDefault(); const ids = THEMES.map(t => t.id), i = ids.indexOf(currentTheme()), n = ids[(i + (/Right|Down/.test(e.key) ? 1 : ids.length - 1)) % ids.length];
  pickTheme(n); $(`#themePicker [data-theme-id="${n}"]`).focus();
});
setTheme(currentTheme());
$$('.swatch').forEach(b => b.onclick = () => {
  if (!canUse(store.settings, 'accent') && b.dataset.accent) { toast('Accent colours are part of Pro'); return; }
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
  $('#saved').textContent = r.note ? r.note : `${r.backend} brain answered`;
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
  if (!canUse(store.settings, 'encrypt')) { toast('Encrypted backups are part of Pro'); return; }
  try { const e = await encryptBackup(store.backup(), $('#backupPass').value); download(`second-brain-backup-${stamp()}-encrypted.json`, JSON.stringify(e), 'application/json'); toast('Encrypted backup saved. Keep the password safe — it cannot be recovered.', 4500); }
  catch (err) { toast(err.message, 4000); }
};
$('#restoreFile').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    let b = JSON.parse(await f.text());
    if (isEncrypted(b)) { if (!$('#backupPass').value) throw new Error('This backup is encrypted. Type its password in "Backup password", then restore again.'); b = await decryptBackup(b, $('#backupPass').value); }
    const r = await store.restore(b); if (store.settings.licence) { const v = await verifyKey(store.settings.licence.key); if (!v.ok) await store.saveSettings({ licence: null }); }
    if (store.settings.cloneLicence) { const v = await verifyKey(store.settings.cloneLicence.key); if (!v.ok && !/expired/.test(v.reason)) await store.saveSettings({ cloneLicence: null }); }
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
  await chats.load();
  renderChatList(); updateEmptyState();
  cloneUI = initClone({ $, esc, toast, download, setMode, get store() { return store; }, aiReady: () => canUse(store.settings, 'ai') && store.settings.backend !== 'offline' });
  await cloneUI.load();
  compose = initCompose({ $, esc, toast, toastAction, get store() { return store; }, canUse: f => canUse(store.settings, f), isDesktop: () => desktop, onSent: sentDone });
  await compose.loadLog();
  mailUI = initMail({ get clone() { return cloneUI; }, get compose() { return compose; }, sentFor: id => compose.sentFor(id), $, $$, esc, toast, toastUndo, show, rebuild: () => rebuild(), doImport, loadExampleMail, get store() { return store; }, mail: () => mailState,
    canUse: f => canUse(store.settings, f), aiReady: () => canUse(store.settings, 'ai') && store.settings.backend !== 'offline' });
  navigator.storage?.persist?.();
  if (store.settings.licence) { const v = await verifyKey(store.settings.licence.key); if (!v.ok) await store.saveSettings({ licence: null }); }
  if (store.settings.cloneLicence) { const v = await verifyKey(store.settings.cloneLicence.key); if (!v.ok && !/expired/.test(v.reason)) await store.saveSettings({ cloneLicence: null }); }
  rebuild();
  { const cs = cloneStatus(store.settings); if (['renew-soon', 'expired'].includes(cs.state) && localStorage.getItem('sb-clone-reminded') !== isoDay(new Date())) { localStorage.setItem('sb-clone-reminded', isoDay(new Date())); setTimeout(() => toast(cs.state === 'expired' ? 'My Clone has ended — renew it to keep using it (your profile is kept)' : `My Clone renews in ${cs.daysLeft} day${cs.daysLeft === 1 ? '' : 's'} — renew to keep it going`, 6000), 1200); } }
  prevSeen = await store.getKV('lastSeen').catch(() => null);
  if (!prevSeen && store.docs.length) saveSeen();
  if (store.docs.length) startSmartSearch();
  if (store.settings.remindOn && 'Notification' in window && Notification.permission === 'granted' && localStorage.getItem('sb-reminded') !== isoDay(new Date())) setTimeout(() => notifyDue(), 1500);
  if (/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) fetch('./', { method: 'HEAD', cache: 'no-store' }).then(r => r.headers.get('X-Second-Brain-Desktop') || '').then(v => {
    if (!v) return; const t = 'second-brain ' + v;
    desktop = true; $('#deskCard').hidden = false; $('#imapBox').hidden = false; $('#smtpBox').hidden = false; $('#twilioBox').hidden = false; $('#deskVer').textContent = 'v' + t.split(' ')[1];
    $('#deskQuit').onclick = async () => { if (!confirm(`Quit ${CONFIG.productName}? Your notes are saved.`)) return; await fetch('/__sb_quit', { method: 'POST', headers: { 'X-Second-Brain': 'quit' } }).catch(() => {}); document.body.innerHTML = `<p style="padding:2rem;font:1.1rem system-ui">${esc(CONFIG.productName)} has quit. You can close this window. 👋</p>`; };
  }).catch(() => {});
  const lk = location.hash.match(/licence=([^&]+)/);
  if (lk) { history.replaceState(null, '', location.pathname); const r = await activateKey(decodeURIComponent(lk[1]), true); if (!r.ok) toast('That Pro link did not work: ' + r.reason, 6000); }
  const P = new URLSearchParams(location.search);
  const tab = P.get('tab') || location.hash.slice(1);
  if (['today', 'mail', 'board', 'lib', 'imp', 'set'].includes(tab)) show(tab);
  if (P.get('q')) ask(P.get('q'));
  for (const el of document.querySelectorAll('[data-brand]')) el.textContent = CONFIG.productName;   // product name: config.js only
for (const el of document.querySelectorAll('[data-company]')) el.textContent = CONFIG.companyName || CONFIG.productName;
if (CONFIG.productName !== 'Second Brain') document.title = document.title.replace('Second Brain', CONFIG.productName);
window.__sb = { store, ready: true, compose, get desktop() { return desktop; }, ask, show, setMode, get clone() { return cloneUI; }, get mail() { return mailState; }, mailUI, get index() { return index; }, get sem() { return sem; }, get items() { return items; }, saveSeen };
  { const last = chats.all().filter(c => c.messages.length).sort((a, b) => b.updated - a.updated)[0];
    if (last) { curChatId = last.id; chatHist = last.messages.map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text })); renderChat(); } }
})();

// ---------- Sending (always through the review screen) ----------
async function sentDone(p, status) {
  if (status !== 'sent') return;   // handing to the email/messages app doesn't mean it was sent
  if (p.ctx?.docId) await mailUI.markHandled(p.ctx.docId);
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-compose]'); if (!b) return;
  let o = {}; try { o = JSON.parse(b.dataset.compose); } catch {}
  compose.open({ kind: o.kind || 'email', to: o.to || '', subject: o.subject || '', body: o.body || '', ctx: o.ctx || { from: 'assistant' } });
});
$('#capBtn').onclick = () => openCapture();
$('#newMail').onclick = () => compose.open({ kind: 'email' });
$('#newText').onclick = () => compose.open({ kind: 'text' });

// ---------- Command palette (Ctrl/Cmd+K) ----------
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || '');
let palItems = [], palSel = 0, palReturn = null;
function palCommands() {
  const c = [
    { id: 'plan', group: 'Actions', ic: 'calendar-check', title: 'Plan my day', keys: 'plan briefing today assistant', run: () => { show('ask'); ask('Plan my day'); } },
    { id: 'cap', group: 'Actions', ic: 'plus', title: 'Quick capture', keys: 'add todo note new capture', hint: 'N', run: () => openCapture() },
    { id: 'mail', group: 'Actions', ic: 'square-pen', title: 'New email', keys: 'compose write mail', run: () => compose.open({ kind: 'email' }) },
    { id: 'text', group: 'Actions', ic: 'message-circle', title: 'New text', keys: 'sms message compose', run: () => compose.open({ kind: 'text' }) },
    { id: 'keys', group: 'Actions', ic: 'info', title: 'Keyboard shortcuts', keys: 'keys help shortcuts', hint: '?', run: () => openKeys() },
  ];
  const tabs = [['ask', 'Assistant', 'message-square', 'chat ask'], ['today', 'Today', 'sun', 'dashboard home'], ['mail', 'Mail', 'mail', 'email inbox'], ['board', 'Board', 'layout-dashboard', 'status areas'], ['lib', 'Library', 'library', 'notes search'], ['imp', 'Import', 'download', 'add data upload'], ['set', 'Settings', 'settings', 'preferences']];
  for (const [id, name, ic, keys] of tabs) c.push({ id: 'go-' + id, group: 'Go to', ic, title: name, keys: 'go to open ' + keys, run: () => show(id) });
  for (const t of THEMES) c.push({ id: 'th-' + t.id, group: 'Themes', ic: 'palette', title: 'Theme: ' + t.name, keys: 'theme look colour appearance ' + t.name, run: () => { setTheme(t.id); toast('Theme: ' + t.name); } });
  return c;
}
function palResults(q) {
  const out = [];
  const cmds = palCommands();
  const matched = q.trim() ? rankCommands(q, cmds) : cmds.filter(c => c.group !== 'Themes');
  for (const c of matched.slice(0, q.trim() ? 6 : 12)) out.push({ kind: 'cmd', ...c });
  if (q.trim().length >= 2) {
    const ql = q.trim().toLowerCase();
    const todosHit = items.filter(t => !t.done && t.bucket !== 'old' && t.text.toLowerCase().includes(ql)).slice(0, 4);
    for (const t of todosHit) out.push({ kind: 'todo', group: 'To-dos', ic: 'list-checks', title: t.text, sub: t.snooze ? 'Snoozed' : t.when ? dueWord(t) : '', run: () => { show('today'); setTimeout(() => { const el = $(`#todoGroups input[data-tid="${CSS.escape(t.tid)}"]`); el?.closest('details')?.setAttribute('open', ''); el?.closest('li')?.scrollIntoView({ block: 'center' }); el?.focus(); }, 60); } });
    const hits = index.search(q, 12);
    const notes = [], mails = [];
    for (const h of hits) { const d = h.doc || store.docs.find(x => x.id === h.id); if (!d) continue; (d.source === 'Email' ? mails : notes).push({ d, body: h.body }); }
    for (const { d, body } of notes.slice(0, 5)) out.push({ kind: 'note', group: 'Notes', ic: 'notebook', title: d.title, sub: [d.area, d.source].filter(Boolean).join(' · '), snip: body, run: () => openDoc(d.id) });
    for (const { d, body } of mails.slice(0, 4)) out.push({ kind: 'mail', group: 'Emails', ic: 'mail', title: d.title, sub: d.mail?.from?.name || d.mail?.from?.addr || '', snip: body, run: () => { mailUI.view.cat = ''; show('mail'); mailUI.open(d.id); } });
  }
  return out;
}
function renderPalette() {
  const q = $('#palQ').value;
  palItems = palResults(q); palSel = Math.min(palSel, Math.max(0, palItems.length - 1));
  let html = '', grp = '';
  palItems.forEach((it, i) => {
    if (it.group !== grp) { grp = it.group; html += `<div class="pal-grp" role="presentation">${esc(grp)}</div>`; }
    html += `<div class="pal-item${i === palSel ? ' on' : ''}" role="option" id="pal-o${i}" aria-selected="${i === palSel}" data-pi="${i}"><span class="pal-ic">${icon(it.ic)}</span><span class="pal-tx"><b>${highlight(it.title, q)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}${it.snip ? `<small class="pal-snip">${esc(String(it.snip).replace(/\s+/g, ' ').slice(0, 110))}</small>` : ''}</span>${it.hint ? `<kbd>${esc(it.hint)}</kbd>` : ''}</div>`;
  });
  if (!palItems.length) html = `<div class="pal-none">${emptyState('search-x', 'No matches', 'Try a different word, or press Esc.')}</div>`;
  $('#palList').innerHTML = html;
  $('#palQ').setAttribute('aria-activedescendant', palItems.length ? 'pal-o' + palSel : '');
  $('#palList .pal-item.on')?.scrollIntoView({ block: 'nearest' });
}
function openPalette() {
  if (!store || $('#palette').open) return;
  palReturn = document.activeElement; palSel = 0; $('#palQ').value = '';
  $('#palette').showModal(); renderPalette(); $('#palQ').focus();
}
function closePalette() { if ($('#palette').open) $('#palette').close(); }
function palRun(i) { const it = palItems[i]; if (!it) return; closePalette(); it.run(); }
$('#palette').addEventListener('close', () => { if (palReturn && document.contains(palReturn) && palReturn !== document.body) palReturn.focus?.(); palReturn = null; });
$('#palQ').addEventListener('input', () => { palSel = 0; renderPalette(); });
$('#palQ').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { e.preventDefault(); palSel = Math.min(palSel + 1, palItems.length - 1); renderPalette(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); palSel = Math.max(palSel - 1, 0); renderPalette(); }
  else if (e.key === 'Enter') { e.preventDefault(); palRun(palSel); }
});
$('#palList').addEventListener('click', e => { const r = e.target.closest('[data-pi]'); if (r) palRun(+r.dataset.pi); });
$('#palList').addEventListener('mousemove', e => { const r = e.target.closest('[data-pi]'); if (r && +r.dataset.pi !== palSel) { palSel = +r.dataset.pi; renderPalette(); } });
$('#palBtn').onclick = openPalette;
$('#capTop').onclick = () => openCapture();
function openKeys() { const d = $('#keysDlg'); if (!d.open) d.showModal(); }
$('#keysClose').onclick = () => $('#keysDlg').close();
document.addEventListener('keydown', e => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') || document.activeElement?.isContentEditable;
  if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) { e.preventDefault(); $('#palette').open ? closePalette() : openPalette(); return; }
  if (e.key === '?' && !typing && !e.ctrlKey && !e.metaKey && $('#modal').classList.contains('hidden') && !$('#palette').open && !$('#capture').open) { e.preventDefault(); openKeys(); }
});
if (isMac) { const k = $('#palBtn kbd'); if (k) k.textContent = '⌘K'; }

// ======================= v0.9: chat-first home, saved conversations, in-chat cards =======================
const chats = createChatStore({ getKV: k => store.getKV(k), setKV: (k, v) => store.setKV(k, v) });
let curChatId = null;
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
function ensureChat() {
  let c = curChatId && chats.get(curChatId);
  if (!c) { c = { id: newId(), title: 'New chat', titled: false, created: Date.now(), updated: Date.now(), messages: [], mode: 'assistant' }; curChatId = c.id; chats.put(c); }
  return c;
}
function greetingWord() { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; }
function updateEmptyState() {
  const c = curChatId && chats.get(curChatId), empty = !c || !c.messages.length;
  const has = store && store.docs.length > 0;
  $('#chatEmpty').classList.toggle('hidden', !empty || !has);
  document.body.classList.toggle('chat-empty-on', empty && has);
  const name = store?.settings.ownerName ? ', ' + store.settings.ownerName : '';
  $('#ceHello').textContent = `${greetingWord()}${name}`;
  $('#suggest').classList.toggle('hidden', !has || mode === 'clone' || !empty);
}
const backendLabel = m => m.backend === 'offline' ? icon('lock') + ' offline brain' + (index.semantic ? ' · smart search' : '') : m.backend === 'openrouter' ? icon('sparkles') + ' OpenRouter' : m.backend === 'ollama' ? icon('hard-drive') + ' Ollama' : m.backend === 'assistant' ? icon('bot') + ' assistant · on this device' : m.backend === 'clone' ? icon('scan-face') + ' your clone · only from your own words · on this device' : '';

// ---- in-chat cards ----
function todoCardHtml() {
  const g = grouped(items), list = [...g.overdue, ...g.today, ...g.week].slice(0, 6);
  if (!list.length) return `<div class="icard"><div class="icard-h">${icon('clipboard-check')} <b>To-dos</b></div><p class="muted small">Nothing overdue or due in the next 7 days. 🎉</p></div>`;
  const rows = list.map(t => `<li class="ic-row ${t.bucket}"><label><input type="checkbox" data-tid="${esc(t.tid)}" aria-label="Done: ${esc(t.text)}"><span class="tt">${esc(t.text)}</span></label>
    <span class="due ${t.bucket}">${t.bucket === 'overdue' ? icon('triangle-alert', 'xs') + ' ' : ''}${esc(dueWord(t))}</span>
    <button type="button" class="quiet ic-snz" data-snz="${esc(t.tid)}" aria-haspopup="dialog" aria-label="Snooze: ${esc(t.text)}">${icon('clock', 'xs')} <span>Snooze</span></button></li>`).join('');
  const more = g.overdue.length + g.today.length + g.week.length - list.length;
  return `<div class="icard icard-todo"><div class="icard-h">${icon('list-checks')} <b>Your to-dos</b><span class="pill">${g.overdue.length} overdue · ${g.today.length} today</span><button type="button" class="quiet small-btn ic-open" data-goto="today">Open Today ${icon('chevron-right', 'xs')}</button></div><ul class="ic-list">${rows}</ul>${more > 0 ? `<p class="muted small">+${more} more in Today</p>` : ''}</div>`;
}
function mailCardHtml() {
  const counts = mailState.counts || {}, need = actionMails();
  if (!mailState.total) return `<div class="icard"><div class="icard-h">${icon('mail')} <b>Mail</b></div><p class="muted small">No emails yet. <button type="button" class="quiet small-btn" data-goto="mail">Add emails</button></p></div>`;
  const chips = CATEGORIES.filter(c => counts[c.id]).map(c => `<button type="button" class="chip ic-cat" data-mcat-jump="${esc(c.id)}">${icon(c.ic, 'xs')} ${esc(c.label)} <b>${counts[c.id]}</b></button>`).join('');
  const rows = need.slice(0, 4).map(d => { const r = mailState.byId.get(d.id) || {}; return `<li class="ic-mail"><button type="button" class="ic-mailbtn" data-openmail="${esc(d.id)}"><span class="ic-from">${icon('zap', 'xs')} ${esc(d.mail?.from?.name || d.mail?.from?.addr || 'Unknown')}</span><b>${esc(d.title)}</b>${r.ask ? `<small>${esc(String(r.ask).slice(0, 120))}</small>` : ''}</button></li>`; }).join('');
  return `<div class="icard icard-mail"><div class="icard-h">${icon('inbox')} <b>Mail sorter</b><span class="pill">${counts.Action || 0} need you · ${mailState.total} threads</span><button type="button" class="quiet small-btn ic-open" data-goto="mail">Open Mail ${icon('chevron-right', 'xs')}</button></div>
    <div class="chips ic-cats">${chips}</div>${rows ? `<p class="ic-sub">Needs you</p><ul class="ic-list">${rows}</ul>` : '<p class="muted small">Nothing is waiting on you. 🙌</p>'}</div>`;
}


// ---- rendering a conversation ----
function msgHtml(m, i, last) {
  if (m.role === 'user') return `<div class="msg me" data-mi="${i}"><div class="bubble">${esc(m.text).replace(/\n/g, '<br>')}</div><div class="macts"><button type="button" class="mact" data-edit="${i}" aria-label="Edit message" title="Edit">${icon('pencil')}</button><button type="button" class="mact" data-copymsg="${i}" aria-label="Copy message" title="Copy">${icon('copy')}</button></div></div>`;
  let h = renderMarkdown(m.text, m.cites || []);
  if (m.cites?.length) h += '<div class="sources"><b>Sources</b>' + m.cites.map(c => `<button class="src" data-id="${esc(c.id)}">[${c.n}] ${esc(c.title)} <span class="tag">${esc(c.source)}</span><span class="tag">${esc(c.area)}</span></button>`).join('') + '</div>';
  if (m.note) h += `<div class="note">${icon('info')} ${esc(m.note)}</div>`;
  if (m.card === 'todos') h += todoCardHtml(); else if (m.card === 'mail') h += mailCardHtml();
  if (m.copy) h += `<div class="row-btns tight">${m.compose ? `<button class="small-btn" data-compose="${esc(JSON.stringify({ ...m.compose, body: m.copy }))}">${icon('send')} Review &amp; send</button>` : ''}<button class="ghost small-btn" data-copytext="${esc(m.copy)}">${icon('copy')} Copy draft</button></div>`;
  if (m.undo) h += `<div class="row-btns tight"><button class="ghost small-btn" data-undo="${esc(JSON.stringify(m.undo))}">${icon('undo-2')} Undo</button></div>`;
  const meta = backendLabel(m);
  return `<div class="msg bot" data-mi="${i}"><div class="bubble">${h}<div class="macts bot-acts"><button type="button" class="mact" data-copymsg="${i}" aria-label="Copy answer" title="Copy">${icon('copy')}</button>${last ? `<button type="button" class="mact" data-regen="${i}" aria-label="Regenerate answer" title="Regenerate">${icon('refresh-cw')}</button>` : ''}${meta ? `<span class="meta">${meta}</span>` : ''}</div></div></div>`;
}
function renderChat(animate = false) {
  const c = curChatId && chats.get(curChatId), msgs = c ? c.messages : [];
  const lastBot = msgs.map(m => m.role).lastIndexOf('bot');
  $('#chat').innerHTML = msgs.map((m, i) => msgHtml(m, i, i === lastBot)).join('');
  updateEmptyState();
  const last = $('#chat').lastElementChild;
  if (animate && last && !reduceMotion()) {
    last.classList.add('reveal');
    if (last.classList.contains('bot')) streamIn(last.querySelector('.bubble'));
  }
  if (last) last.scrollIntoView({ behavior: 'smooth', block: 'end' });
}
function renderChatList() {
  const q = $('#chatSearch')?.value || '';
  const groups = groupChats(chats.all().filter(c => c.messages.length), new Date(), q);
  $('#chatList').innerHTML = groups.map(g => `<div class="cl-grp"><h4>${esc(g.label)}</h4>${g.chats.map(c => `<div class="cl-item${c.id === curChatId ? ' on' : ''}"><button type="button" class="cl-open" data-chat="${esc(c.id)}" title="${esc(c.title)}">${esc(c.title)}</button><button type="button" class="cl-del" data-chatdel="${esc(c.id)}" aria-label="Delete chat: ${esc(c.title)}" title="Delete chat">${icon('trash-2')}</button></div>`).join('')}</div>`).join('')
    || `<p class="muted small cl-none">${q ? 'No chats match.' : 'Your chats will appear here.'}</p>`;
}
function openChat(id) {
  const c = chats.get(id); if (!c) return; curChatId = id; chatHist = c.messages.filter(m => m.role === 'user' || m.role === 'bot').map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text }));
  show('ask'); renderChat(); renderChatList(); closeDrawer();
}
function newChat() { curChatId = null; chatHist = []; show('ask'); renderChat(); renderChatList(); closeDrawer(); $('#q').focus(); }
$('#newChat').onclick = newChat;
$('#chatSearch').addEventListener('input', renderChatList);
$('#chatList').addEventListener('click', async e => {
  const del = e.target.closest('[data-chatdel]');
  if (del) { const id = del.dataset.chatdel; await chats.remove(id); if (id === curChatId) { curChatId = null; chatHist = []; renderChat(); } renderChatList(); toast('Chat deleted'); return; }
  const b = e.target.closest('[data-chat]'); if (b) openChat(b.dataset.chat);
});

// ---- message actions: copy / edit / regenerate ----
function curMessages() { const c = curChatId && chats.get(curChatId); return c ? c.messages : []; }
async function rerun(q) { $('#q').value = ''; await ask(q); }
$('#chat').addEventListener('click', async e => {
  const cp = e.target.closest('[data-copymsg]');
  if (cp) { const m = curMessages()[+cp.dataset.copymsg]; try { await navigator.clipboard.writeText(m.text); toast('Copied'); } catch { toast('Could not copy'); } return; }
  const ed = e.target.closest('[data-edit]');
  if (ed) {
    const c = chats.get(curChatId), i = +ed.dataset.edit, m = c.messages[i];
    const box = ed.closest('.msg'); box.querySelector('.bubble').innerHTML = `<textarea class="edit-ta" rows="3" aria-label="Edit your message">${esc(m.text)}</textarea><div class="row-btns tight"><button type="button" class="small-btn" data-editsave="${i}">Save &amp; send</button><button type="button" class="ghost small-btn" data-editcancel>Cancel</button></div>`;
    box.querySelector('.macts')?.remove(); box.querySelector('textarea').focus(); return;
  }
  if (e.target.closest('[data-editcancel]')) { renderChat(); return; }
  const sv = e.target.closest('[data-editsave]');
  if (sv) {
    const c = chats.get(curChatId), i = +sv.dataset.editsave, text = sv.closest('.msg').querySelector('textarea').value.trim(); if (!text) return;
    c.messages = c.messages.slice(0, i); await chats.put(c); chatHist = c.messages.map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text })); renderChat(); await rerun(text); return;
  }
  const rg = e.target.closest('[data-regen]');
  if (rg) {
    const c = chats.get(curChatId), i = +rg.dataset.regen; let u = i - 1; while (u >= 0 && c.messages[u].role !== 'user') u--;
    if (u < 0) return; const q = c.messages[u].text; c.messages = c.messages.slice(0, u); await chats.put(c); chatHist = c.messages.map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text })); renderChat(); await rerun(q); return;
  }
  const go = e.target.closest('[data-goto]'); if (go) { show(go.dataset.goto); return; }
  const om = e.target.closest('[data-openmail]'); if (om) { mailUI.view.cat = ''; show('mail'); mailUI.open(om.dataset.openmail); return; }
  const cj = e.target.closest('[data-mcat-jump]'); if (cj) { mailUI.view.cat = cj.dataset.mcatJump; show('mail'); return; }
});

// ---- sidebar collapse (desktop) and drawer (phone) ----
function setCollapsed(on) { document.body.classList.toggle('side-collapsed', on); $('#sideCollapse').setAttribute('aria-expanded', String(!on)); try { localStorage.setItem('sb-side', on ? '1' : '0'); } catch {} }
$('#sideCollapse').onclick = () => setCollapsed(!document.body.classList.contains('side-collapsed'));
try { if (localStorage.getItem('sb-side') === '1') setCollapsed(true); } catch {}
function openDrawer() { document.body.classList.add('drawer-open'); $('#drawerBtn').setAttribute('aria-expanded', 'true'); }
function closeDrawer() { document.body.classList.remove('drawer-open'); $('#drawerBtn')?.setAttribute('aria-expanded', 'false'); }
$('#drawerBtn').onclick = () => document.body.classList.contains('drawer-open') ? closeDrawer() : openDrawer();
$('#side').addEventListener('click', e => { if (e.target.closest('#tabs button')) closeDrawer(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDrawer(); });
$('#attachBtn').onclick = () => show('imp');

$('#q').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#askform').requestSubmit(); } });
const growQ = () => { const q = $('#q'); q.style.height = 'auto'; q.style.height = Math.min(q.scrollHeight, 200) + 'px'; };
$('#q').addEventListener('input', growQ);

function refreshChatCards() { if (curChatId && chats.get(curChatId)?.messages.some(m => m.card)) { const y = window.scrollY; renderChat(); window.scrollTo(0, y); } }
$('#drawerScrim').onclick = closeDrawer;

// streaming-style reveal: fade the answer's words in one after another. The text itself is complete
// in the DOM from the start (screen readers and copy get all of it); skipped for reduced motion.
function streamIn(root) {
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = [];
  let n; while ((n = walker.nextNode())) { if (n.nodeValue.trim() && !n.parentElement.closest('.macts,.sources,.icard,pre,code')) nodes.push(n); }
  const total = nodes.reduce((a, nd) => a + nd.nodeValue.length, 0);
  if (!total || total > 6000) return;
  const step = Math.min(28, 1200 / Math.max(1, nodes.reduce((a, nd) => a + nd.nodeValue.split(/\s+/).length, 0)));
  let i = 0;
  for (const nd of nodes) {
    const frag = document.createDocumentFragment();
    for (const part of nd.nodeValue.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); continue; }
      const sp = document.createElement('span'); sp.className = 'streamw'; sp.textContent = part; sp.style.animationDelay = (i++ * step).toFixed(0) + 'ms'; frag.appendChild(sp);
    }
    nd.parentNode.replaceChild(frag, nd);
  }
}
