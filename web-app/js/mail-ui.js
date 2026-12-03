// The Mail tab: sorted threads, why each is where it is, summaries, to-dos and reply drafts.
// Nothing is sent from here: Reply opens the compose screen, where you review it and press Send yourself.
import { PRODUCT_NAME } from './config.js';
import { classifyThread, aiSort, CATEGORIES, SORTABLE, senderKey } from './mail-sort.js';
import { summarise, mailTasks, draftReply, mailto, aiSummary, aiDraft } from './mail-tools.js';
import { gmailFetch, imapFetch } from './mail-connect.js';
import { googleSignIn, redirectUri } from './google-auth.js';
import { icon } from './icons.js';

export const KEEP = new Set(['School', 'Sport', 'Moto', 'Other']);   // categories whose to-dos and dates join your brief
export const QUIET = new Set(['Spam-ish', 'Promotions']);            // left out of answers
const PEOPLE = new Set(['School', 'Sport', 'Moto', 'Other']);
const cat = id => CATEGORIES.find(c => c.id === id) || { id, label: id, icon: '✉️', ic: 'mail' };
const cache = new Map();
const FREEMAIL = /^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|aol|proton|protonmail|pm|gmx|mail|zoho|bigpond|optusnet|tpg|iinet)\.|^(outlook|hotmail|yahoo|live)\.com\.au$/i;
const domainOf = d => { const dom = senderKey(d).split('@')[1] || ''; return dom && !FREEMAIL.test(dom) ? dom : ''; };

// Sorting is worked out from your rules every time (cached per thread), so a new rule re-sorts everything at once.
export function computeMail(docs, settings = {}, emb = null) {
  const rules = settings.mailRules || {}, rv = JSON.stringify(rules), meExtra = (settings.mailMe || []).map(s => s.toLowerCase());
  const byId = new Map(), info = new Map(), counts = Object.fromEntries(CATEGORIES.map(c => [c.id, 0])); let total = 0;
  for (const d0 of docs) {
    if (d0.source !== 'Email') continue;
    const m = d0.mail || {}, k = [d0.hash, rv, meExtra.join(','), m.userCat || '', m.ai?.at || '', m.actionDone ? 1 : 0, emb ? 1 : 0, m.count].join('|');
    let c = cache.get(d0.id);
    if (!c || c.k !== k) {
      const d = meExtra.length ? { ...d0, mail: { ...m, me: [...new Set([...(m.me || []), ...meExtra])] } } : d0;
      const r = classifyThread(d, { rules, emb });
      c = { k, r, tasks: KEEP.has(r.category) ? mailTasks(d).map(t => t.text) : [], summary: summarise(d, r.category) };
      cache.set(d0.id, c);
    }
    byId.set(d0.id, c.r); info.set(d0.id, { keep: KEEP.has(c.r.category), tasks: c.tasks, summary: c.summary });
    counts[c.r.category]++; if (c.r.action) counts.Action++; total++;
  }
  return { byId, info, counts, total };
}

// Example mailbox dates move with the calendar (whole weeks, so "by Friday" stays a Friday).
export function shiftDoc(d, days) {
  if (!days) return d;
  const mv = v => { if (!v) return v; const t = new Date(v); if (isNaN(t)) return v; t.setDate(t.getDate() + days); return /T/.test(v) ? localIso(t) : localIso(t).slice(0, 10); };
  const out = { ...d, created: mv(d.created) };
  if (d.mail) { const mm = x => x && { ...x, date: mv(x.date) }; out.mail = { ...d.mail, messages: (d.mail.messages || []).map(mm), latest: mm(d.mail.latest), lastIn: mm(d.mail.lastIn) }; }
  return out;
}
function localIso(t) { const p = n => String(n).padStart(2, '0'), o = -t.getTimezoneOffset(); return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}T${p(t.getHours())}:${p(t.getMinutes())}:00${o >= 0 ? '+' : '-'}${p(Math.floor(Math.abs(o) / 60))}:${p(Math.abs(o) % 60)}`; }

export function initMail(app) {
  const { $, $$, esc, toast } = app;
  const view = { cat: null, q: '', open: null, shown: 60, draft: '' };
  const emails = () => app.store.docs.filter(d => d.source === 'Email');
  const when = iso => { if (!iso) return ''; const d = new Date(iso), now = new Date(); return d.toDateString() === now.toDateString() ? d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) }); };
  const viaName = v => ({ gmail: 'Gmail', smtp: 'SMTP', twilio: 'Twilio', mailto: 'your email app', sms: 'your messages app' })[v] || v;
  const fromName = d => d.mail?.from?.name || d.mail?.from?.addr || 'Unknown';

  function render() {
    const all = emails(), M = app.mail();
    $('#mailEmpty').classList.toggle('hidden', !!all.length);
    $('#mailMain').classList.toggle('hidden', !all.length);
    if (!all.length) { $('#mailSum').textContent = ''; return; }
    if (view.cat === null) view.cat = M.counts.Action ? 'Action' : '';
    $('#mailSum').textContent = `${all.length} thread${all.length === 1 ? '' : 's'} · ${M.counts.Action} need${M.counts.Action === 1 ? 's' : ''} you`;
    const chips = [['Action', 'Needs you', M.counts.Action, 'zap'], ['', 'All', all.length, 'inbox'], ...SORTABLE.map(id => [id, cat(id).label, M.counts[id], cat(id).ic]).filter(x => x[2])];
    $('#mailCats').innerHTML = chips.map(([id, l, n, ic]) => `<button class="chip ${view.cat === id ? 'on' : ''}" data-mcat="${esc(id)}" aria-pressed="${view.cat === id}">${icon(ic)}${esc(l)} <span class="n">${n}</span></button>`).join('');
    const q = view.q.trim().toLowerCase();
    let list = all.filter(d => { const r = M.byId.get(d.id); return view.cat === 'Action' ? r?.action : !view.cat || r?.category === view.cat; });
    if (q) list = list.filter(d => (d.title + ' ' + fromName(d) + ' ' + (d.mail?.from?.addr || '') + ' ' + d.text).toLowerCase().includes(q));
    list.sort((a, b) => (b.mail?.latest?.date || b.created || '').localeCompare(a.mail?.latest?.date || a.created || ''));
    $('#mailList').innerHTML = list.slice(0, view.shown).map(d => {
      const r = M.byId.get(d.id), s = M.info.get(d.id)?.summary || '';
      return `<li><button class="mrow${r?.action ? ' act' : ''}${view.open === d.id ? ' on' : ''}" data-mid="${esc(d.id)}" aria-current="${view.open === d.id}">
        <span class="mfrom">${r?.action ? `<span class="bolt" role="img" aria-label="Needs you">${icon('zap')}</span>` : ''}${esc(fromName(d))}${d.mail?.count > 1 ? ` <span class="pill">${d.mail.count}</span>` : ''}</span><time>${esc(when(d.mail?.latest?.date || d.created))}</time>
        <span class="msubj">${esc(d.title)}</span>
        <span class="msnip">${view.cat ? '' : `<span class="tag">${icon(cat(r?.category).ic)}${esc(cat(r?.category).label)}</span> `}${esc(s.replace(/^[^:]{1,60}:\s*/, '').slice(0, 140))}</span></button></li>`;
    }).join('') || `<li class="muted mnone">${view.cat === 'Action' ? 'Nothing needs you right now — nice.' : 'No emails here.'}</li>`;
    $('#mailMore').classList.toggle('hidden', list.length <= view.shown);
    if (view.open && !all.some(d => d.id === view.open)) view.open = null;
    if (!view.open && window.matchMedia('(min-width: 900px)').matches && list[0]) view.open = list[0].id;
    pane();
  }

  function pane() {
    const el = $('#mailPane'), d = view.open && app.store.docs.find(x => x.id === view.open);
    el.classList.toggle('open', !!d && !!view.focus);
    if (!d) { el.innerHTML = '<p class="muted">Pick an email to see its summary, to-dos and a reply draft.</p>'; return; }
    const M = app.mail(), r = M.byId.get(d.id), inf = M.info.get(d.id) || {}, m = d.mail || {}, c = cat(r.category), people = PEOPLE.has(r.category) && !m.auto && !m.bulk;
    const msgs = (m.messages || []), sent = (app.sentFor ? app.sentFor(d.id) : []);
    el.innerHTML = `<div class="phead"><button class="ghost small-btn mback" data-mback>${icon('chevron-left')} Back</button><h3 id="mpTitle" tabindex="-1">${esc(d.title)}</h3>
      <p class="muted small">${esc(fromName(d))} &lt;${esc(m.from?.addr || '')}&gt; · ${esc(when(m.latest?.date || d.created))} · ${m.count || 1} message${m.count === 1 ? '' : 's'}${m.attachments ? ` · ${icon('paperclip', 'xs')} ${m.attachments}` : ''}</p></div>
      <p class="why"><span class="tag catg">${icon(c.ic)}${esc(c.label)}</span> <span class="muted small">Why here: ${esc(r.reason)}</span></p>
      ${r.action ? `<div class="needs"><b>${icon('zap')} Needs you</b> — ${esc(r.ask || '')}<div class="row-btns tight"><button class="ghost small-btn" data-handled>${icon('check')} Mark as handled</button></div></div>` : m.actionDone ? `<p class="muted small">${icon('check', 'xs')} You marked this as handled. <button class="ghost small-btn" data-unhandle>Undo</button></p>` : ''}
      ${r.category === 'Spam-ish' ? `<div class="needs warnbox">${icon('shield-alert')} This looks like spam or a scam. Don\'t click its links, open attachments or reply. If it says it\'s from a company you use, go to their website yourself.</div>` : ''}
      <div class="msum"><b>Summary</b><p>${esc(inf.summary || '')}</p>${m.ai?.summary ? `<p class="ais">${icon('sparkles', 'xs')} ${esc(m.ai.summary)}</p>` : ''}
        <button class="ghost small-btn" data-aisum>${icon('sparkles')} AI summary${app.canUse('aimail') ? '' : ' <span class="lock">PRO</span>'}</button></div>
      ${inf.tasks?.length ? `<div class="mtasks"><b>${icon('list-checks')} Added to your to-dos</b><ul class="list">${inf.tasks.map(t => `<li>${esc(t)}</li>`).join('')}</ul><button class="ghost small-btn" data-go="today">See my to-dos</button></div>` : ''}
      ${(r.category === 'Newsletters' || r.category === 'Promotions') && m.listUnsubscribe ? `<p class="muted small">${icon('info', 'xs')} This is a mailing list. To stop it, use the "unsubscribe" link at the bottom of the email in your email app.</p>` : ''}
      ${people ? `<div class="draft"><b>${icon('pen-line')} Reply</b> <span class="muted small">Pick a starting point, edit it, then <b>Review &amp; send</b> — nothing goes out until you press Send.</span>${sent.length ? `<p class="sentnote small">${icon('check-check', 'xs')} ${sent.map(x => esc(`${x.status === 'handed' ? 'Opened in your ' + (x.via === 'mailto' ? 'email app' : 'messages app') : 'Replied via ' + viaName(x.via)} · ${when(x.at)}`)).join(' · ')}</p>` : ''}
        <div class="row-btns tight" role="group" aria-label="Reply type"><button class="ghost small-btn" data-draft="yes">${icon('thumbs-up')} Yes</button><button class="ghost small-btn" data-draft="no">${icon('thumbs-down')} No thanks</button><button class="ghost small-btn" data-draft="question">${icon('circle-help')} Ask a question</button><button class="ghost small-btn" data-draft="thanks">${icon('heart-handshake')} Thanks</button>${app.clone?.profile && app.store.settings.cloneConsent ? `<button class="ghost small-btn" data-myvoice>${icon('scan-face')} In my voice</button>` : ''}<button class="ghost small-btn" data-aidraft>${icon('sparkles')} AI draft${app.canUse('aimail') ? '' : ' <span class="lock">PRO</span>'}</button></div>
        <textarea id="draftText" rows="7" aria-label="Reply draft">${esc(view.draft)}</textarea><div id="draftScore" class="small muted" role="status"></div>
        <div class="row-btns tight"><button class="small-btn" data-reply>${icon('send')} Review &amp; send</button><button class="ghost small-btn" data-copy>${icon('copy')} Copy</button><a class="btn ghost small-btn" id="mailtoLink" href="${esc(mailto(d, view.draft))}">${icon('mail-open')} Open in my email app</a></div></div>` : ''}
      <div class="mmove"><label class="field"><span>Move to</span><select id="moveCat">${SORTABLE.map(id => `<option value="${id}"${id === r.category ? ' selected' : ''}>${esc(cat(id).label)}</option>`).join('')}</select></label>
        <label class="field"><span>…and from now on</span><select id="moveRule"><option value="sender">also email from ${esc(senderKey(d))}</option>${domainOf(d) ? `<option value="domain">also anyone at @${esc(domainOf(d))}</option>` : ''}<option value="none">just this thread</option></select></label></div>
      <details class="msgs"${msgs.length <= 1 ? ' open' : ''}><summary>${msgs.length} message${msgs.length === 1 ? '' : 's'}${m.count > msgs.length ? ` (latest ${msgs.length} of ${m.count})` : ''}</summary>
        ${msgs.map(x => `<article class="mmsg"><p class="small"><b>${esc(x.from?.name || x.from?.addr || '')}</b> <span class="muted">${esc(when(x.date))}</span></p><div class="mtext">${esc(x.text || '')}</div></article>`).join('')}</details>`;
    if (!view.draft && people) { view.draft = draftReply(d, 'yes', app.store.settings.ownerName || ''); $('#draftText').value = view.draft; $('#mailtoLink').href = mailto(d, view.draft); }
  }

  function open(id, focus = true) {
    if (view.open !== id) view.draft = '';
    view.open = id; view.focus = true; render();
    if (focus) $('#mpTitle')?.focus();
  }
  function closePane() { const id = view.open; view.focus = false; $('#mailPane').classList.remove('open'); if (!window.matchMedia('(min-width: 900px)').matches) view.open = null; render(); $(`[data-mid="${CSS.escape(id || '')}"]`)?.focus(); }
  const cur = () => app.store.docs.find(x => x.id === view.open);
  const save = async (d, patch) => { await app.store.updateDoc(d.id, { mail: { ...d.mail, ...patch } }); app.rebuild(); render(); };

  $('#mailCats').onclick = e => { const b = e.target.closest('[data-mcat]'); if (!b) return; view.cat = b.dataset.mcat; view.shown = 60; if (!window.matchMedia('(min-width: 900px)').matches) view.open = null; render(); };
  let qT; $('#mailSearch').oninput = e => { clearTimeout(qT); qT = setTimeout(() => { view.q = e.target.value; render(); }, 150); };
  $('#mailMore').onclick = () => { view.shown += 60; render(); };
  $('#mailList').onclick = e => { const b = e.target.closest('[data-mid]'); if (b) open(b.dataset.mid); };
  $('#mailPane').addEventListener('keydown', e => { if (e.key === 'Escape' && $('#mailPane').classList.contains('open')) { e.stopPropagation(); closePane(); } });
  $('#mailPane').addEventListener('input', e => { if (e.target.id === 'draftText') { view.draft = e.target.value; const d = cur(); if (d) $('#mailtoLink').href = mailto(d, view.draft); } });
  $('#mailPane').addEventListener('change', async e => {
    if (e.target.id !== 'moveCat') return;
    if (e.target.id === 'moveRule') return;
    const d = cur(), to = e.target.value, how = $('#moveRule').value, sk = how === 'domain' ? '@' + domainOf(d) : how === 'sender' ? senderKey(d) : '', rule = !!sk;
    const beforeRules = { ...(app.store.settings.mailRules || {}) }, beforeCat = d.mail.userCat;
    if (rule && sk) await app.store.saveSettings({ mailRules: { ...beforeRules, [sk]: to } });
    await save(d, { userCat: to });
    app.toastUndo(`Moved to ${cat(to).label}${rule ? ` — and future email from ${sk}` : ''}`, async () => {
      await app.store.saveSettings({ mailRules: beforeRules }); const x = app.store.docs.find(y => y.id === d.id); await save(x, { userCat: beforeCat || undefined }); toast('Moved back');
    });
  });
  $('#mailPane').addEventListener('click', async e => {
    const t = e.target.closest('button'); if (!t) return; const d = cur(); if (!d) return;
    if (t.hasAttribute('data-mback')) return closePane();
    if (t.hasAttribute('data-handled')) { await save(d, { actionDone: new Date().toISOString() }); app.toastUndo('Marked as handled', async () => save(app.store.docs.find(y => y.id === d.id), { actionDone: undefined })); return; }
    if (t.hasAttribute('data-unhandle')) return save(d, { actionDone: undefined });
    if (t.dataset.draft) { view.draft = draftReply(d, t.dataset.draft, app.store.settings.ownerName || ''); $('#draftText').value = view.draft; $('#mailtoLink').href = mailto(d, view.draft); $('#draftText').focus(); return; }
    if (t.hasAttribute('data-myvoice')) {
      if (!app.clone.active()) return toast('My Clone has ended — renew it to write in your voice', 4000);
      view.draft = app.clone.inVoice($('#draftText').value); $('#draftText').value = view.draft; $('#mailtoLink').href = mailto(d, view.draft);
      const r = app.clone.check(view.draft); $('#draftScore').textContent = `Sounds like you: ${r.score}% · ${r.verdict}`; return;
    }
    if (t.hasAttribute('data-reply')) return app.compose.reply(d, $('#draftText').value);
    if (t.hasAttribute('data-copy')) { try { await navigator.clipboard.writeText($('#draftText').value); toast('Draft copied — paste it into your email app'); } catch { $('#draftText').select(); toast('Press Ctrl+C (or ⌘C) to copy'); } return; }
    if (t.hasAttribute('data-aisum') || t.hasAttribute('data-aidraft')) {
      if (!app.canUse('aimail')) return toast('AI summaries and drafts are part of Pro', 3500);
      if (!app.aiReady()) return toast('Pick OpenRouter or Ollama in Settings → Brain first', 4000);
      t.disabled = true; const old = t.innerHTML; t.textContent = 'Thinking…';
      try {
        if (t.hasAttribute('data-aisum')) { const s = await aiSummary(d, app.store.settings); await save(d, { ai: { ...(d.mail.ai || {}), summary: s } }); }
        else { view.draft = String(await aiDraft(d, 'yes', app.store.settings)).trim(); $('#draftText').value = view.draft; $('#mailtoLink').href = mailto(d, view.draft); }
      } catch (err) { toast('AI: ' + err.message, 5000); }
      t.disabled = false; t.innerHTML = old;
    }
  });

  // Pro: AI sorting with your own key (only subject, sender and a short snippet are sent)
  $('#aiSortBtn').onclick = async () => {
    if (!app.canUse('aimail')) return toast('AI sorting is part of Pro — the on-device sorter is free', 4000);
    if (!app.aiReady()) return toast('Pick OpenRouter or Ollama in Settings → Brain first', 4000);
    const docs = emails().filter(d => !d.mail?.userCat).slice(0, 500), b = $('#aiSortBtn'); b.disabled = true;
    const { results, error } = await aiSort(docs, app.store.settings, fetch, (n, t) => { b.textContent = `Sorting ${n}/${t}…`; });
    for (const [id, r] of results) { const d = app.store.docs.find(x => x.id === id); await app.store.updateDoc(id, { mail: { ...d.mail, ai: { ...(d.mail.ai || {}), ...r } } }); }
    b.disabled = false; b.innerHTML = `${icon('sparkles')} AI sort <span class="lock pro-lock">PRO</span>`; app.rebuild(); render();
    toast(error ? `AI sorted ${results.size} — then stopped: ${error}` : `AI sorted ${results.size} thread${results.size === 1 ? '' : 's'}. Moving one yourself always wins.`, 5000);
  };

  // Pro: Gmail with the user's own OAuth client ID. The token stays in memory and only goes to gmail.googleapis.com.
  $('#gmailBtn').onclick = async () => {
    if (!app.canUse('mailconnect')) return toast('Connecting Gmail is part of Pro — importing a Gmail Takeout file is free', 4500);
    const clientId = app.store.settings.gmailClientId;
    if (!clientId) { app.show('set'); $('#mailSet').scrollIntoView({ block: 'start' }); $('#gmailClient').focus(); return toast('Add your Google OAuth client ID first (see the steps here)', 5000); }
    let token; try { token = await googleSignIn(clientId); } catch (err) { return toast(err.message, 5000); }
    $('#mailSum').textContent = 'Downloading from Gmail…';
    try {
      const files = await gmailFetch(token, { months: app.store.settings.mailMonths ?? 12, onProgress: (n, t) => { $('#mailSum').textContent = n ? `Downloading from Gmail… ${n}/${t}` : `Finding emails… ${t}`; } });
      token = null;
      await app.doImport(files.map(f => new File([f.bytes], f.name, { type: 'message/rfc822' })));
    } catch (err) { toast(err.message, 6000); render(); }
  };
  $('#imapGo').onclick = async () => {
    if (!app.canUse('mailconnect')) return toast('IMAP is part of Pro', 3500);
    const acct = { host: $('#imapHost').value.trim(), port: $('#imapPort').value, user: $('#imapUser').value.trim(), password: $('#imapPass').value };
    if (!acct.host || !acct.user || !acct.password) return toast('Fill in the server, username and app password', 4000);
    await app.store.saveSettings({ imap: { host: acct.host, port: acct.port, user: acct.user } });   // never the password
    $('#imapMsg').textContent = 'Connecting…';
    try { const files = await imapFetch(acct, { months: app.store.settings.mailMonths ?? 12 }); $('#imapPass').value = ''; $('#imapMsg').textContent = `Got ${files.length} emails`; await app.doImport(files.map(f => new File([f.bytes], f.name, { type: 'message/rfc822' }))); }
    catch (err) { $('#imapMsg').textContent = err.message; }
    acct.password = '';
  };
  $('#mailExample').onclick = () => app.loadExampleMail();
  $('#mailImport').onclick = $('#mailImport2').onclick = () => $('#mailFiles').click();
  $('#mailFiles').onchange = e => { app.doImport([...e.target.files]); e.target.value = ''; };

  function renderSettings() {
    const s = app.store.settings;
    $('#mailMonths').value = String(s.mailMonths ?? 12);
    $('#mailMe').value = (s.mailMe || []).join(', ');
    $('#gmailClient').value = s.gmailClientId || '';
    $('#gmailRedirect').textContent = redirectUri();
    const rules = Object.entries(s.mailRules || {});
    $('#mailRules').innerHTML = rules.length ? `<p class="small muted">Your sorting rules</p><ul class="list">${rules.map(([k, v]) => `<li>${esc(k)} → ${esc(cat(v).label)} <button class="ghost small-btn iconbtn" data-delrule="${esc(k)}" aria-label="Remove rule for ${esc(k)}">${icon('x')}</button></li>`).join('')}</ul>` : '<p class="small muted">No sorting rules yet — move an email in Mail to make one.</p>';
    $('#sendDelay').value = String(s.sendDelay ?? 10);
    const sm = s.smtp || {}; $('#smtpHost').value = sm.host || ''; $('#smtpPort').value = sm.port || 587; $('#smtpUser').value = sm.user || ''; $('#smtpFrom').value = sm.from || '';
    const tw = s.twilio || {}; $('#twilioSid').value = tw.sid || ''; $('#twilioFrom').value = tw.from || '';
    if (s.imap) { $('#imapHost').value = s.imap.host || ''; $('#imapPort').value = s.imap.port || 993; $('#imapUser').value = s.imap.user || ''; }
  }
  $('#mailRules').onclick = async e => { const b = e.target.closest('[data-delrule]'); if (!b) return; const r = { ...(app.store.settings.mailRules || {}) }; delete r[b.dataset.delrule]; await app.store.saveSettings({ mailRules: r }); app.rebuild(); renderSettings(); toast('Rule removed'); };
  $('#saveMail').onclick = async () => {
    const me = $('#mailMe').value.split(/[,\s]+/).map(s => s.trim().toLowerCase()).filter(s => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s));
    await app.store.saveSettings({ mailMonths: Number($('#mailMonths').value), mailMe: me, gmailClientId: $('#gmailClient').value.trim(),
      sendDelay: Number($('#sendDelay').value) || 10,
      smtp: { host: $('#smtpHost').value.trim(), port: Number($('#smtpPort').value) || 587, user: $('#smtpUser').value.trim(), from: $('#smtpFrom').value.trim() },
      twilio: { sid: $('#twilioSid').value.trim(), from: $('#twilioFrom').value.trim() } });
    app.rebuild(); renderSettings(); toast('Email settings saved');
  };
  async function markHandled(id) { const d = app.store.docs.find(x => x.id === id); if (d?.mail && !d.mail.actionDone) await save(d, { actionDone: new Date().toISOString() }); else render(); }
  return { render, renderSettings, open, view, markHandled };
}
