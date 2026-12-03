// The compose / review screen — the ONLY place anything is sent from. Nothing is sent automatically:
// you see who it goes to, press Send, and direct sends (Gmail / SMTP / Twilio) wait for an undo window first.
import { parseAddresses, showAddress, buildMime, mailtoHref, normPhone, smsHref, smsSegments, gmailSend, smtpSend, smsSend, delayedSend } from './send.js';
import { googleSignIn } from './google-auth.js';
import { GMAIL_SEND_SCOPE } from './mail-connect.js';
import { icon } from './icons.js';

export const VIA = {
  mailto: { kind: 'email', label: 'My email app (opens a draft there)', name: 'your email app', link: true },
  gmail: { kind: 'email', label: 'Gmail — send directly', name: 'Gmail', pro: true },
  smtp: { kind: 'email', label: 'SMTP — through the desktop app', name: 'SMTP', pro: true, desktop: true },
  sms: { kind: 'text', label: "My phone's messages app", name: 'your messages app', link: true },
  twilio: { kind: 'text', label: 'Twilio — through the desktop app', name: 'Twilio', pro: true, desktop: true },
};

export function initCompose(app) {
  const { $, esc, toast } = app;
  const dlg = $('#compose');
  const mem = { gmail: null, gmailAt: 0, smtpPass: '', twilioToken: '' };   // this tab only, never saved
  let st = { kind: 'email', ctx: null }, log = [];
  const S = () => app.store.settings;
  const lastHref = { v: '' };

  async function loadLog() { log = (await app.store.getKV('sentLog').catch(() => null)) || []; }
  async function record(r) { log = [{ ...r, at: new Date().toISOString() }, ...log].slice(0, 300); await app.store.setKV('sentLog', log); }
  const sentFor = docId => log.filter(x => x.docId === docId && x.status !== 'failed');

  const vias = kind => Object.entries(VIA).filter(([, v]) => v.kind === kind && (!v.desktop || app.isDesktop()));
  function pickVia(kind) {
    const want = (S().sendVia || {})[kind], ok = vias(kind).map(([k]) => k);
    return ok.includes(want) ? want : kind === 'email' ? 'mailto' : 'sms';
  }

  function open({ kind = 'email', to = '', cc = '', subject = '', body = '', ctx = null } = {}) {
    st = { kind, ctx };
    $('#cmpTo').value = Array.isArray(to) ? to.join(', ') : to; $('#cmpCc').value = cc; $('#cmpSubj').value = subject;
    $('#cmpPhone').value = kind === 'text' ? (Array.isArray(to) ? to.join(', ') : to) : '';
    $('#cmpBody').value = body; $('#cmpErr').textContent = ''; $('#cmpSecret').value = '';
    setKind(kind, true);
    if (!dlg.open) dlg.showModal();
    (kind === 'text' ? ($('#cmpPhone').value ? $('#cmpBody') : $('#cmpPhone')) : ($('#cmpTo').value ? $('#cmpBody') : $('#cmpTo'))).focus();
  }
  function setKind(kind, keepVia) {
    st.kind = kind;
    for (const b of dlg.querySelectorAll('[data-kind]')) b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
    $('#cmpEmail').hidden = kind !== 'email'; $('#cmpTextBox').hidden = kind !== 'text';
    $('#cmpH').textContent = st.ctx?.reply ? 'Reply' : kind === 'email' ? 'New email' : 'New text';
    $('#cmpVia').innerHTML = vias(kind).map(([k, v]) => `<option value="${k}">${esc(v.label)}${v.pro && !app.canUse('mailconnect') ? ' (Pro)' : ''}</option>`).join('');
    $('#cmpVia').value = keepVia && st.via && VIA[st.via]?.kind === kind ? st.via : pickVia(kind);
    update();
  }

  // the review line: exactly who it goes to, how, and when
  function recipients() {
    if (st.kind === 'email') { const a = parseAddresses($('#cmpTo').value), c = parseAddresses($('#cmpCc').value); return { to: a.ok, cc: c.ok, bad: [...a.bad, ...c.bad] }; }
    const parts = $('#cmpPhone').value.split(/[,;]/).map(x => x.trim()).filter(Boolean), nums = parts.map(p => normPhone(p));
    return { to: nums.filter(Boolean), bad: parts.filter((p, i) => !nums[i]) };
  }
  function update() {
    st.via = $('#cmpVia').value; const v = VIA[st.via] || {}, r = recipients(), delay = Number(S().sendDelay ?? 10);
    const who = st.kind === 'email' ? [...r.to, ...(r.cc || [])].map(showAddress) : r.to;
    const sec = st.via === 'smtp' ? ['App password for SMTP (kept in this tab only, never saved)', mem.smtpPass] : st.via === 'twilio' ? ['Twilio auth token (kept in this tab only, never saved)', mem.twilioToken] : null;
    $('#cmpSecretBox').hidden = !sec || !!sec[1]; if (sec) $('#cmpSecretLabel').textContent = sec[0];
    const seg = st.kind === 'text' ? smsSegments($('#cmpBody').value) : null;
    $('#cmpCount').textContent = seg ? `${seg.chars} characters · ${seg.segments} text${seg.segments === 1 ? '' : 's'}${seg.unicode ? ' (emoji make texts shorter)' : ''}` : '';
    $('#cmpReview').innerHTML = who.length
      ? `${icon(v.link ? 'arrow-right' : 'send')}<div><b>${v.link ? 'Opens' : 'Sends'} to ${who.length === 1 ? '' : who.length + ' people: '}</b>${who.map(w => `<span class="who">${esc(w)}</span>`).join(' ')}<br><span class="muted small">${v.link
        ? `in ${esc(v.name)} — you press send there.` : `via ${esc(v.name)}${st.via === 'gmail' ? ` as ${esc(S().mailMe?.[0] || 'your Gmail')}` : ''}, after a ${delay}-second undo window.`}</span></div>`
      : `${icon('info')}<span class="muted">Add who it goes to.</span>`;
    $('#cmpReview').classList.toggle('ready', !!who.length);
    $('#cmpSendLabel').textContent = v.link ? (st.kind === 'email' ? 'Open in email app' : 'Open in messages') : 'Send';
    $('#cmpViaNote').innerHTML = v.pro && !app.canUse('mailconnect') ? `<span class="lock">PRO</span> Sending directly is part of Pro — your email app and messages app work for free.`
      : st.via === 'gmail' && !S().gmailClientId ? 'Needs your Google OAuth client ID (Settings → Email). Google asks you to allow sending the first time.'
      : st.via === 'smtp' && !(S().smtp?.host) ? 'Fill in your SMTP server in Settings → Email → Sending first.'
      : st.via === 'twilio' && !(S().twilio?.sid) ? 'Fill in your Twilio Account SID and number in Settings → Email → Sending first.'
      : st.via === 'sms' ? 'Works on phones (and Macs with Messages).' : '';
  }

  function payload() {
    const r = recipients(), body = $('#cmpBody').value;
    if (r.bad.length) throw new Error(`Check ${r.bad.length === 1 ? 'this' : 'these'}: ${r.bad.join(', ')}`);
    if (!r.to.length) throw new Error(st.kind === 'email' ? 'Add an email address to send to' : 'Add a mobile number to send to');
    if (!body.trim()) throw new Error('Write a message first');
    return { kind: st.kind, via: st.via, to: r.to, cc: r.cc || [], subject: $('#cmpSubj').value.trim(), body, ctx: st.ctx };
  }
  const draftBack = p => open({ kind: p.kind, to: p.kind === 'email' ? p.to.map(showAddress).join(', ') : p.to.join(', '), cc: (p.cc || []).map(showAddress).join(', '), subject: p.subject, body: p.body, ctx: p.ctx });
  const whoText = p => p.kind === 'email' ? (p.to[0].name || p.to[0].email) + (p.to.length + p.cc.length > 1 ? ` +${p.to.length + p.cc.length - 1}` : '') : p.to[0] + (p.to.length > 1 ? ` +${p.to.length - 1}` : '');
  const meta = p => ({ kind: p.kind, via: p.via, to: p.kind === 'email' ? [...p.to, ...p.cc].map(showAddress) : p.to, subject: p.subject, docId: p.ctx?.docId || null });

  function handOff(href) { lastHref.v = href; const a = document.createElement('a'); a.href = href; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }

  async function send() {
    $('#cmpErr').textContent = '';
    let p; try { p = payload(); } catch (e) { $('#cmpErr').textContent = e.message; return; }
    const v = VIA[p.via];
    if (v.pro && !app.canUse('mailconnect')) { $('#cmpErr').textContent = 'Sending directly is part of Pro. Pick "My email app" or "My phone\'s messages app" to send for free.'; return; }
    await app.store.saveSettings({ sendVia: { ...(S().sendVia || {}), [p.kind]: p.via } });
    if (v.link) {
      handOff(p.kind === 'email' ? mailtoHref({ to: p.to.map(a => a.email), cc: p.cc.map(a => a.email), subject: p.subject, body: p.body }) : smsHref(p.to, p.body));
      await record({ ...meta(p), status: 'handed' }); dlg.close(); app.onSent?.(p, 'handed');
      toast(p.kind === 'email' ? 'Opened in your email app — press send there' : 'Opened in your messages app — press send there', 4500); return;
    }
    // direct send: get what it needs now (sign-in / secret), then wait the undo window
    let job;
    try {
      if (p.via === 'gmail') {
        const from = S().mailMe?.[0]; if (!from) throw new Error('Add your Gmail address in Settings → Email → "My email addresses" first.');
        if (!S().gmailClientId) throw new Error('Add your Google OAuth client ID in Settings → Email first.');
        if (!mem.gmail || Date.now() - mem.gmailAt > 50 * 60e3) { $('#cmpSend').disabled = true; try { mem.gmail = await googleSignIn(S().gmailClientId, GMAIL_SEND_SCOPE); mem.gmailAt = Date.now(); } finally { $('#cmpSend').disabled = false; } }
        const mime = buildMime({ from: S().ownerName ? { name: S().ownerName, email: from } : from, to: p.to, cc: p.cc, subject: p.subject, body: p.body, inReplyTo: p.ctx?.inReplyTo, references: p.ctx?.references });
        job = () => gmailSend({ token: mem.gmail, mime, threadId: p.ctx?.gmailThreadId }).catch(e => { if (/sign in again/.test(e.message)) mem.gmail = null; throw e; });
      } else if (p.via === 'smtp') {
        const c = S().smtp || {}; if (!c.host || !c.from) throw new Error('Fill in your SMTP server and From address in Settings → Email → Sending first.');
        if (!mem.smtpPass) { mem.smtpPass = $('#cmpSecret').value; if (!mem.smtpPass && c.user) throw new Error('Type your SMTP app password'); }
        const mime = buildMime({ from: S().ownerName ? { name: S().ownerName, email: c.from } : c.from, to: p.to, cc: p.cc, subject: p.subject, body: p.body, inReplyTo: p.ctx?.inReplyTo, references: p.ctx?.references });
        job = () => smtpSend({ ...c, pass: mem.smtpPass, to: [...p.to, ...p.cc].map(a => a.email), mime }).catch(e => { if (/login failed/i.test(e.message)) mem.smtpPass = ''; throw e; });
      } else if (p.via === 'twilio') {
        const c = S().twilio || {}; if (!c.sid || !c.from) throw new Error('Fill in your Twilio Account SID and number in Settings → Email → Sending first.');
        if (!mem.twilioToken) { mem.twilioToken = $('#cmpSecret').value; if (!mem.twilioToken) throw new Error('Type your Twilio auth token'); }
        job = async () => { const out = []; for (const to of p.to) out.push(await smsSend({ sid: c.sid, token: mem.twilioToken, from: normPhone(c.from), to, body: p.body }).catch(e => { if (/accept your Account SID/.test(e.message)) mem.twilioToken = ''; throw e; })); return out; };
      }
    } catch (e) { $('#cmpErr').textContent = e.message; return; }
    dlg.close();
    const delay = Number(S().sendDelay ?? 10) * 1000, who = whoText(p);
    const q = delayedSend(job, delay, { onTick: s => app.toastAction(`${icon('timer')} Sending to ${esc(who)} in ${s}s…`, 'Undo', () => { if (q.cancel()) { app.toastAction('Not sent — your message is back so you can change it.'); draftBack(p); } }) });
    app.pendingSend = q;
    try {
      const r = await q.done; if (r === 'cancelled') return;
      await record({ ...meta(p), status: 'sent', id: Array.isArray(r) ? r.map(x => x.id).join(',') : r?.id || '' });
      app.onSent?.(p, 'sent');
      app.toastAction(`${icon('check-check')} Sent to ${esc(who)} via ${esc(v.name)}`);
    } catch (e) {
      await record({ ...meta(p), status: 'failed', error: e.message });
      app.toastAction(`${icon('triangle-alert')} Not sent: ${esc(e.message)}`, 'Open draft', () => draftBack(p), 12000);
    }
  }

  // reply to a mail thread: to the last person who wrote, Re: subject, threaded headers
  function reply(d, body) {
    const m = d.mail || {}, me = new Set((S().mailMe || []).map(x => x.toLowerCase())), last = m.lastIn || m.latest || {}, who = last.from || m.from || {};
    const msgs = m.messages || [], lastMsg = [...msgs].reverse().find(x => x.messageId) || null;
    const subject = /^re:/i.test(d.title) ? d.title : 'Re: ' + d.title;
    const to = who.addr && !me.has(who.addr) ? showAddress({ name: who.name || '', email: who.addr }) : '';
    open({ kind: 'email', to, subject, body, ctx: { reply: true, docId: d.id, inReplyTo: lastMsg?.messageId || '', references: lastMsg ? [...(lastMsg.refs || []), lastMsg.messageId].join(' ') : '' } });
  }

  // wiring
  for (const b of dlg.querySelectorAll('[data-kind]')) b.onclick = () => setKind(b.dataset.kind);
  for (const id of ['#cmpTo', '#cmpCc', '#cmpPhone', '#cmpBody', '#cmpSubj']) $(id).addEventListener('input', update);
  $('#cmpVia').onchange = update;
  $('#cmpSend').onclick = send;
  $('#cmpCancel').onclick = $('#cmpClose').onclick = () => dlg.close();
  $('#cmpCopy').onclick = async () => { try { await navigator.clipboard.writeText($('#cmpBody').value); toast('Copied — nothing was sent'); } catch { $('#cmpBody').select(); toast('Press Ctrl+C (or ⌘C) to copy'); } };
  dlg.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } });

  return { open, reply, loadLog, sentFor, get log() { return log; }, lastHref, forget() { mem.gmail = null; mem.smtpPass = ''; mem.twilioToken = ''; } };
}
