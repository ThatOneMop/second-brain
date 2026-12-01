const $ = s => document.querySelector(s);
let PASS = localStorage.getItem('sb_pass') || '';
let history = [];
async function api(path, opts = {}) {
  opts.headers = Object.assign({'X-Passcode': PASS}, opts.headers || {});
  const r = await fetch(path, opts);
  if (r.status === 401) { PASS = prompt('Passcode (shown on the computer running Second Brain):') || ''; localStorage.setItem('sb_pass', PASS); return api(path, opts); }
  return r.json();
}
const esc = s => (s || '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function fmt(text, cites) {
  let h = esc(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  h = h.replace(/\[(\d+)\]/g, (m, n) => { const c = cites[n - 1]; return c ? `<a class="cite" onclick="openDoc(${c.id})">[${n}]</a>` : m; });
  const lines = h.split('\n'); let out = '', inl = false;
  for (const l of lines) {
    if (/^\s*[-*•]\s+/.test(l)) { if (!inl) { out += '<ul>'; inl = true; } out += '<li>' + l.replace(/^\s*[-*•]\s+/, '') + '</li>'; }
    else { if (inl) { out += '</ul>'; inl = false; } out += l ? l + '<br>' : '<br>'; }
  }
  return out + (inl ? '</ul>' : '');
}
function addMsg(who, html) { const d = document.createElement('div'); d.className = 'msg ' + who; d.innerHTML = `<div class="bubble">${html}</div>`; $('#chat').appendChild(d); d.scrollIntoView({behavior: 'smooth'}); return d; }
async function ask(q) {
  addMsg('me', esc(q));
  const wait = addMsg('bot', '<span class="muted">Thinking…</span>');
  const r = await api('/api/ask', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({question: q, history, area: $('#askarea').value})});
  let h = fmt(r.answer || r.error || 'Error', r.citations || []);
  if (r.citations && r.citations.length) h += '<div class="sources"><b>Sources</b>' + r.citations.map(c => `<div onclick="openDoc(${c.id})">[${c.n}] ${esc(c.title)} <span class="tag">${esc(c.source)}</span><span class="tag">${esc(c.area)}</span></div>`).join('') + '</div>';
  if (r.note) h += `<div class="muted">${esc(r.note)}</div>`;
  wait.querySelector('.bubble').innerHTML = h + `<div class="muted" style="font-size:11px;margin-top:6px">brain: ${esc(r.backend)}</div>`;
  history.push({role: 'user', content: q}, {role: 'assistant', content: r.answer || ''});
}
$('#askform').onsubmit = e => { e.preventDefault(); const q = $('#q').value.trim(); if (q) { $('#q').value = ''; ask(q); } };
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => {
  document.querySelectorAll('#tabs button,.tab').forEach(x => x.classList.remove('on'));
  b.classList.add('on'); $('#' + b.dataset.tab).classList.add('on');
  ({brief: loadBrief, lib: loadLib, imp: loadImp, set: loadSet})[b.dataset.tab]?.();
});
async function openDoc(id) { const d = await api('/api/doc?id=' + id); $('#dtitle').textContent = d.title; $('#dmeta').textContent = `${d.source} · ${d.area} · ${d.created || ''} · ${d.path}`; $('#dtext').textContent = d.text; $('#docmodal').classList.remove('hidden'); }
function closeDoc() { $('#docmodal').classList.add('hidden'); }
$('#docmodal').onclick = e => { if (e.target.id === 'docmodal') closeDoc(); };
const li = (t, it) => `<li>${esc(t)}<br><small><a class="cite" onclick="openDoc(${it.id})">${esc(it.title)}</a> · ${esc(it.area)}</small></li>`;
async function loadBrief() {
  const b = await api('/api/briefing');
  $('#bdate').textContent = b.today; $('#ntasks').textContent = b.counts.tasks;
  $('#tasks').innerHTML = b.tasks.slice(0, 30).map(t => li(t.text, t)).join('') || '<li class="muted">No open tasks found</li>';
  $('#upcoming').innerHTML = b.upcoming.map(t => li(t.date + ' — ' + t.text, t)).join('') || '<li class="muted">Nothing dated coming up</li>';
  $('#decisions').innerHTML = b.decisions.map(t => li(t.text, t)).join('') || '<li class="muted">None found</li>';
}
let curArea = '';
async function loadLib() {
  const s = await api('/api/stats'); $('#ndocs').textContent = s.docs + ' notes';
  $('#areas').innerHTML = `<span class="chip ${curArea ? '' : 'on'}" onclick="curArea='';loadLib()">All</span>` + Object.entries(s.areas).map(([a, n]) => `<span class="chip ${a === curArea ? 'on' : ''}" onclick="curArea='${a}';loadLib()">${esc(a)} ${n}</span>`).join('');
  const q = $('#libsearch').value.trim();
  const docs = q ? await api('/api/search?q=' + encodeURIComponent(q) + (curArea ? '&area=' + encodeURIComponent(curArea) : '')) : await api('/api/docs?limit=150' + (curArea ? '&area=' + encodeURIComponent(curArea) : ''));
  $('#doclist').innerHTML = docs.map(d => `<div class="doc" onclick="openDoc(${d.id})"><b>${esc(d.title)}</b><span class="tag">${esc(d.source)}</span><span class="tag">${esc(d.area)}</span><p>${esc((d.body || d.preview || '').slice(0, 220))}</p></div>`).join('');
}
let libT; $('#libsearch').oninput = () => { clearTimeout(libT); libT = setTimeout(loadLib, 250); };
async function loadImp() {
  const p = await api('/api/platforms');
  $('#platforms').innerHTML = p.map(x => `<li>${esc(x.name)} ${x.verified ? '' : '<span class="tag">unverified format</span>'}</li>`).join('');
  const s = await api('/api/stats'); $('#foldercard').style.display = s.local ? '' : 'none';
}
$('#files').onchange = async e => {
  for (const f of e.target.files) {
    $('#upres').innerHTML += `<div>⏳ ${esc(f.name)}…</div>`;
    const r = await api('/api/upload', {method: 'POST', headers: {'X-Filename': encodeURIComponent(f.name)}, body: f});
    $('#upres').innerHTML += `<div>✅ ${esc(f.name)}: found ${r.found}, added ${r.added} (total ${r.total})</div>`;
  }
};
$('#folderform').onsubmit = async e => { e.preventDefault(); $('#folderres').textContent = 'Importing…'; const r = await api('/api/import', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({path: $('#folder').value})}); $('#folderres').textContent = r.error || `Found ${r.found}, added ${r.added}. Total notes: ${r.total}`; };
async function loadSet() {
  const s = await api('/api/settings');
  document.querySelectorAll('[name=backend]').forEach(r => r.checked = r.value === s.backend);
  for (const k of ['ollama_model', 'ollama_url', 'openrouter_model', 'owner_name', 'about_me']) $('#' + k).value = s[k] || '';
  $('#keyhint').textContent = s.openrouter_key_set ? 'Key saved ' + s.openrouter_key_hint : 'No key saved';
  $('#lanurl').textContent = s.lan_url; $('#pass').textContent = s.phone_passcode || '(ask on computer)';
}
$('#saveset').onclick = async () => {
  const body = {backend: document.querySelector('[name=backend]:checked')?.value || 'offline'};
  for (const k of ['ollama_model', 'ollama_url', 'openrouter_model', 'openrouter_key', 'owner_name', 'about_me']) body[k] = $('#' + k).value;
  const r = await api('/api/settings', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  $('#openrouter_key').value = ''; $('#saved').textContent = r.error || 'Saved ✓'; loadSet(); showMode();
};
async function showMode() { const s = await api('/api/settings'); $('#mode').textContent = 'brain: ' + s.backend; }
(async () => {
  const s = await api('/api/stats');
  const st = await api('/api/settings'); if (st.owner_name) document.querySelector('#chat .bubble').firstChild.textContent = `Hey ${st.owner_name} 👋 I'm your Chief of Staff. Ask me anything about your projects, training, school or plans and I'll answer from your notes, with sources.`;
  $('#askarea').innerHTML += s.all_areas.map(a => `<option>${esc(a)}</option>`).join('');
  const ex = ["What's the status of my game project?", 'What are my swim events?', 'What did I decide recently?', 'What should I do next?'];
  $('#examples').innerHTML = ex.map(q => `<span class="chip">${esc(q)}</span>`).join('');
  $('#examples').querySelectorAll('.chip').forEach(c => c.onclick = () => ask(c.textContent));
  showMode();
  const P = new URLSearchParams(location.search);
  if (P.get('tab')) document.querySelector(`#tabs button[data-tab="${P.get('tab')}"]`)?.click();
  if (P.get('q')) ask(P.get('q'));
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js');
})();
