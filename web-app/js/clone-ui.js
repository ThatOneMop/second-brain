// 🪞 My Clone panel (inside the Assistant tab) + clone chat mode.
import { buildProfile, styleCheck, inVoice, answerAsMe, aiAsMe } from './clone.js';
import { cloneStatus, CLONE_TRIAL_DAYS } from './licence.js';
import { CONFIG } from './config.js';
import { icon } from './icons.js';

export function initClone(app) {
  const { $, esc, toast } = app;
  let profile = null;
  const st = () => cloneStatus(app.store.settings);
  const active = () => ['active', 'renew-soon', 'trial'].includes(st().state);
  const fmtDate = d => !d ? '' : new Date(d + (d.length === 10 ? 'T12:00' : '')).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
  async function load() { profile = (await app.store.getKV('cloneProfile').catch(() => null)) || null; }
  async function save(p) { profile = p; await app.store.setKV('cloneProfile', p); }

  function statusHtml() {
    const s = st(), buy = CONFIG.cloneCheckoutUrl ? `<a class="btn small-btn" href="${esc(CONFIG.cloneCheckoutUrl)}" target="_blank" rel="noopener">${s.state === 'none' || s.state === 'trial' ? 'Get' : 'Renew'} My Clone — ${esc(CONFIG.clonePrice)}/year</a>` : `<span class="muted small">My Clone yearly (${esc(CONFIG.clonePrice)}/year) is coming soon — nothing to pay yet.</span>`;
    const line = { none: `Free preview: ${CLONE_TRIAL_DAYS} days, starts when you build your clone.`, trial: `Free preview — <b>${s.daysLeft} day${s.daysLeft === 1 ? '' : 's'} left</b>.`, 'trial-ended': '<b>Your free preview has ended.</b> Your clone profile is kept — export or delete it any time.',
      active: `My Clone yearly — active until <b>${esc(fmtDate(s.expires))}</b>.`, 'renew-soon': `${icon('clock', 'xs')} <b>Renew soon:</b> My Clone ends on ${esc(fmtDate(s.expires))} (${s.daysLeft} day${s.daysLeft === 1 ? '' : 's'}).`, expired: `<b>My Clone ended on ${esc(fmtDate(s.expires))}.</b> Renew to keep using it — your profile is kept.` }[s.state];
    return `<div class="clstatus ${s.state}"><span>${line}</span>${s.state === 'active' ? '' : buy}</div>`;
  }

  function render() {
    const el = $('#clonePanel'), c = app.store.settings.cloneConsent;
    if (!c) {
      el.innerHTML = `<h3>${icon('scan-face')} My Clone — an AI version of <i>you</i></h3>
        <p>My Clone learns how <b>you</b> write — your tone, the phrases you use, what you're into and what you think — <b>only from your own words</b>: your side of AI chats, your own notes, and emails <i>you</i> sent. Other people's messages and AI replies are left out. It stays on this device.</p>
        <ul class="small"><li>Ask it things and it answers as you, quoting what you've written.</li><li>It drafts messages and replies in your voice — <b>never sends anything itself</b> — you copy a draft or check it on the review screen and press Send.</li><li>"Would I say this?" checks if a message sounds like you.</li><li>You can see and edit everything it learned, export it, or delete it.</li></ul>
        <fieldset class="consent"><legend class="small muted">Before you start</legend>
          <label class="radio"><input type="checkbox" class="cc"> <span>This is a clone of <b>me</b>, built only from my own data. I won't make a clone of anyone else.</span></label>
          <label class="radio"><input type="checkbox" class="cc"> <span>I won't use it to trick people into thinking it's me talking. It drafts; <b>I</b> decide what to send.</span></label>
          <label class="radio"><input type="checkbox" class="cc"> <span>I understand there's no voice or face cloning, and I can delete my clone any time.</span></label>
        </fieldset>
        ${statusHtml()}
        <div class="row-btns"><button id="cloneBuild" disabled>${icon('scan-face')} Build my clone</button></div>`;
      const boxes = [...el.querySelectorAll('.cc')];
      boxes.forEach(b => b.onchange = () => { $('#cloneBuild').disabled = !boxes.every(x => x.checked); });
      $('#cloneBuild').onclick = async () => {
        const s = st().state;
        if (s === 'expired' || s === 'trial-ended') return toast('Your My Clone time has ended — renew to build it again', 4000);
        const patch = { cloneConsent: { at: new Date().toISOString(), selfOnly: true } };
        if (s === 'none') patch.cloneTrial = { started: new Date().toISOString() };
        await app.store.saveSettings(patch); await rebuildProfile(); render(); toast(s === 'none' ? `Clone built — your ${CLONE_TRIAL_DAYS}-day free preview has started` : 'Clone built');
      };
      return;
    }
    const p = profile;
    if (!p) { el.innerHTML = `<h3>${icon('scan-face')} My Clone</h3>${statusHtml()}<div class="row-btns"><button id="cloneRe" ${active() ? '' : 'disabled'}>${icon('refresh-cw')} Build from my data</button><button id="cloneDel" class="warn small-btn">${icon('trash-2')} Delete my clone</button></div>`; wire(); return; }
    const chips = a => a.map(x => `<span class="chip static">${esc(x)}</span>`).join(' ');
    el.innerHTML = `<div class="clhead"><h3>${icon('scan-face')} My Clone <small class="muted">· ${esc(p.name || 'you')}</small></h3><button class="ghost small-btn" id="cloneHide" aria-expanded="true">Hide profile</button></div>
      ${statusHtml()}
      <div id="cloneBody">
      <p class="muted small">Learned from <b>${p.stats.samples}</b> pieces of your own writing (${p.stats.words.toLocaleString()} words): ${p.stats.bySource.chat} chat turns · ${p.stats.bySource.note} notes · ${p.stats.bySource.email} sent emails. Built ${esc(new Date(p.built).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))}.${p.stats.words < 300 ? ' <b>Add more of your own writing for a better clone.</b>' : ''}</p>
      <div class="clgrid">
        <div><b class="small">Style</b><div class="chips">${chips([`~${Math.round(p.style.avgSentenceWords)} words a sentence`, `starts “${p.greetings[0]?.text || 'Hi'}”`, `signs off “${p.signoffs[0]?.text || 'Thanks'}”`, p.style.contractionsPer100 > 1 ? 'uses I’m / don’t' : 'few short forms', p.style.emojiPer100 > 1 ? `emoji ${p.style.topEmojis.join(' ')}` : 'rarely uses emoji', p.style.exclaimRate > 0.15 ? 'lots of !' : 'calm punctuation'])}</div></div>
        <div><b class="small">Into</b><div class="chips">${chips(p.interests.map(i => i.name)) || '<span class="muted small">—</span>'}</div></div>
        <div><b class="small">Phrases you use</b><div class="chips">${chips(p.phrases.slice(0, 8).map(x => x.text)) || '<span class="muted small">— (needs more writing)</span>'}</div></div>
      </div>
      ${p.opinions.length ? `<details><summary class="small"><b>What you think</b> (${p.opinions.length})</summary><ul class="list small">${p.opinions.map(o => `<li>“${esc(o.text)}”</li>`).join('')}</ul></details>` : ''}
      <details><summary class="small"><b>Edit your clone</b></summary>
        <label class="field"><span>About me (the clone can say this)</span><input id="clAbout" value="${esc(p.custom.about)}" placeholder="e.g. Year 8, swim and motocross, making a kart game"></label>
        <label class="field"><span>My tone</span><input id="clTone" value="${esc(p.custom.tone)}" placeholder="e.g. friendly, short, a bit funny"></label>
        <label class="field"><span>Phrases I like (comma separated)</span><input id="clAlways" value="${esc(p.custom.alwaysSay.join(', '))}" placeholder="e.g. keen, sounds good"></label>
        <label class="field"><span>Never say (comma separated)</span><input id="clNever" value="${esc(p.custom.neverSay.join(', '))}" placeholder="e.g. kind regards"></label>
        <div class="row-btns"><button id="clSave" class="ghost small-btn">Save</button></div></details>
      <div class="clcheck"><label class="field"><span><b>Would I say this?</b></span><textarea id="clCheckText" rows="2" placeholder="Paste a message to see if it sounds like you"></textarea></label>
        <div class="row-btns tight"><button id="clCheck" class="ghost small-btn">Check</button><button id="clVoice" class="ghost small-btn">${icon('pen-line')} Put it in my voice</button></div><div id="clCheckOut" role="status"></div></div>
      <div class="row-btns tight"><button id="cloneRe" class="ghost small-btn">${icon('refresh-cw')} Rebuild from my data</button><button id="cloneExp" class="ghost small-btn">${icon('file-down')} Export my clone</button><button id="cloneDel" class="warn small-btn">${icon('trash-2')} Delete my clone</button></div>
      </div>`;
    wire();
  }
  function wire() {
    const on = (id, fn) => { const b = $('#' + id); if (b) b.onclick = fn; };
    on('cloneHide', () => { const b = $('#cloneBody'), h = !b.hidden; b.hidden = h; $('#cloneHide').textContent = h ? 'Show profile' : 'Hide profile'; $('#cloneHide').setAttribute('aria-expanded', String(!h)); });
    on('cloneRe', async () => { if (!active()) return toast('Renew My Clone to rebuild it', 3500); await rebuildProfile(); render(); toast('Clone rebuilt from your latest data'); });
    on('cloneExp', () => app.download(`my-clone-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ format: 'my-clone-profile', note: 'Your clone profile, built only from your own writing.', ...profile }, null, 1), 'application/json'));
    on('cloneDel', async () => { if (!confirm('Delete your clone? This removes the profile it learned and your consent. Your notes, chats and emails are not touched.')) return; await app.store.setKV('cloneProfile', null); profile = null; await app.store.saveSettings({ cloneConsent: null }); app.setMode('assistant'); render(); toast('Clone deleted'); });
    on('clSave', async () => { const split = v => v.split(',').map(x => x.trim()).filter(Boolean); await save({ ...profile, custom: { about: $('#clAbout').value.trim(), tone: $('#clTone').value.trim(), alwaysSay: split($('#clAlways').value), neverSay: split($('#clNever').value) } }); toast('Clone saved'); });
    on('clCheck', () => { if (!active()) return locked(); const r = styleCheck($('#clCheckText').value, profile); $('#clCheckOut').innerHTML = scoreHtml(r); });
    on('clVoice', () => { if (!active()) return locked(); const t = inVoice($('#clCheckText').value, profile); $('#clCheckText').value = t; $('#clCheckOut').innerHTML = scoreHtml(styleCheck(t, profile)); });
  }
  const locked = () => toast(st().state === 'none' ? 'Build your clone first (free 14-day preview)' : 'My Clone has ended — renew to use it (your profile is kept)', 4000);
  const scoreHtml = r => `<div class="score"><div class="bar"><i style="width:${r.score}%"></i></div><b>${r.score}% · ${esc(r.verdict)}</b></div><ul class="list small">${r.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>`;
  async function rebuildProfile() {
    const old = profile?.custom;
    const p = buildProfile(app.store.docs, { ownerName: app.store.settings.ownerName || '', me: app.store.settings.mailMe || [], areas: app.store.areas() });
    if (old) p.custom = old;
    await save(p);
  }

  // Clone chat: questions answered as you; "draft: …" writes in your voice; "check: …" = would I say this?
  async function handle(q) {
    if (!app.store.settings.cloneConsent || !profile) return { answer: '🪞 Set up My Clone first (the panel above).', citations: [] };
    if (!active()) return { answer: '🪞 My Clone has ended. Renew it to keep chatting — your profile is kept, and you can export or delete it any time.', citations: [] };
    let m;
    if ((m = q.match(/^(?:check|would i say(?: this)?)\s*[:?]\s*([\s\S]+)$/i))) { const r = styleCheck(m[1], profile); return { answer: `🪞 **${r.score}% · ${r.verdict}**\n${r.notes.map(n => '- ' + n).join('\n')}`, citations: [] }; }
    const ai = app.aiReady();
    if ((m = q.match(/^(?:draft|write|reply|message)(?: (?:a )?(?:reply|message|email))?(?: in my voice)?\s*:\s*([\s\S]+)$/i))) {
      let text;
      if (ai) { try { text = await aiAsMe(`Write this message in my voice, ready for me to copy (don't add anything I didn't ask for): ${m[1]}`, profile, app.store.settings); } catch (e) { text = ''; } }
      if (!text) { const body = m[1].trim().replace(/^(tell|ask)\s+(\w+(?:\s\w+)?)\s+(that\s+)?/i, ''); const to = (m[1].match(/^(?:tell|ask)\s+([A-Z]\w+(?:\s[A-Z]\w+)?)/) || [])[1] || ''; text = inVoice(`Hi${to ? ' ' + to : ''},\n\n${body[0].toUpperCase() + body.slice(1).replace(/[.\s]*$/, '.')}`, profile); }
      return { answer: `Draft in my voice — nothing is sent. Copy it, or press Review & send to check who it goes to first:\n\n${text}`, copy: text, compose: { kind: 'email', ctx: { from: 'clone' } }, citations: [], backend: ai ? app.store.settings.backend : 'clone' };
    }
    if (ai) { try { const a = await aiAsMe(q, profile, app.store.settings); return { answer: a, copy: a, citations: [], backend: app.store.settings.backend }; } catch (e) { const r = answerAsMe(q, { profile, docs: app.store.docs }); return { ...r, note: 'AI unavailable (' + e.message + '); answered from your own words instead.' }; } }
    return { ...answerAsMe(q, { profile, docs: app.store.docs }), backend: 'clone' };
  }
  return { load, render, handle, active, get profile() { return profile; }, status: st, inVoice: t => inVoice(t, profile), check: t => styleCheck(t, profile) };
}
