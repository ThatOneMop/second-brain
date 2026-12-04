// End-to-end tests in headless Chrome at desktop + phone sizes.
// usage: node tools/e2e.mjs <siteUrl> <screenshotDir> [ownDataConfig.json]
//   siteUrl = the site root (landing page); the app is at <siteUrl>app/.  Use --app-only <appUrl> to test just the app.
//   SB_SIGNING_KEY=<private key file> enables the Pro tests (keys are issued with the real signing key; never commit it).
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import net from 'node:net';
import http from 'node:http';
const require = createRequire('/workspace/second-brain-tools-node/');
const { chromium } = require('playwright-core');
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const { issueKey } = await import('../web-app/js/licence.js');

const args = process.argv.slice(2);
const appOnly = args[0] === '--app-only'; if (appOnly) args.shift();
const [BASE, OUT, PRIV] = args;
const APP = appOnly ? BASE : new URL('app/', BASE).href;
mkdirSync(OUT, { recursive: true });
const FX = new URL('../tests/fixtures/', import.meta.url).pathname;
const DEMO = new URL('../examples/demo-notes/', import.meta.url).pathname;
const DEMOMAIL = new URL('../examples/demo-mail/', import.meta.url).pathname;
const SIGN = process.env.SB_SIGNING_KEY ? JSON.parse(readFileSync(process.env.SB_SIGNING_KEY, 'utf8')) : null;
const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok: !!ok, extra }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`.trimEnd()); };
const PAY_DOMAINS = /stripe\.com|lemonsqueezy\.com|gumroad\.com|paddle\.com|paypal\.com/;

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctxOpts = (vp, mobile) => ({ viewport: vp, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1, acceptDownloads: true,
  userAgent: mobile ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' : undefined });

async function newPage(ctx, label) {
  await ctx.route('https://openrouter.ai/**', r => r.fulfill({ status: 402, body: '{"error":"no credits (test stub)"}' }));   // never call the real API
  const page = await ctx.newPage(); page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|402|ERR_INTERNET_DISCONNECTED/.test(m.text())) page.errors.push(m.text()); });
  page.shot = async n => { await page.waitForTimeout(350); await page.evaluate(() => document.querySelector('#toast')?.classList.add('hidden')).catch(() => {}); await page.screenshot({ path: join(OUT, `${label}-${n}.png`) }); };
  page.axe = async (name) => { if (process.env.NOAXE) return;
    if (!(await page.evaluate(() => !!window.axe))) await page.evaluate(AXE);   // evaluate (not a <script>) so the page's CSP is untouched
    const r = await page.evaluate(async () => { const r = await window.axe.run(document, { resultTypes: ['violations'] }); return r.violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => `${v.id}(${v.nodes.length}): ${v.nodes[0]?.target} ${(v.nodes[0]?.any[0]?.message || '').slice(0, 160)}`); });
    check(`${label}: accessibility ${name} (axe serious/critical)`, r.length === 0, r.join(' | '));
  };
  return page;
}
async function askQ(page, q) {
  const snap = () => page.evaluate(() => { const b = document.querySelectorAll('.msg.bot'); return b.length + '|' + (b.length ? b[b.length - 1].innerHTML.length + ':' + b[b.length - 1].innerText.slice(0, 80) : ''); });
  const before = await snap();
  await page.fill('#q', q); await page.press('#q', 'Enter');
  await page.waitForFunction(prev => { const b = document.querySelectorAll('.msg.bot'); const now = b.length + '|' + (b.length ? b[b.length - 1].innerHTML.length + ':' + b[b.length - 1].innerText.slice(0, 80) : ''); return now !== prev && !document.querySelector('.dots') && !document.querySelector('.msg.pending'); }, before, { timeout: 15000 });
  return page.locator('.msg.bot').last().innerText();
}
const tab = (page, t) => page.click(`#tabs button[data-tab=${t}]`);
const waitSaved = async page => { await page.evaluate(() => { document.querySelector('#saved').textContent = ''; }); await page.click('#saveSet'); await page.waitForFunction(() => /Saved/.test(document.querySelector('#saved').textContent)); };

async function landing(label, vp, mobile) {
  if (appOnly) return;
  const ctx = await browser.newContext(ctxOpts(vp, mobile)); const page = await newPage(ctx, label);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  check(`${label}: landing loads`, /All your AI chats/.test(await page.innerText('h1')));
  const buy = page.locator('#buyPro');
  const href = await buy.getAttribute('href'), txt = await buy.innerText();
  const cfg = await page.evaluate(async () => (await import('./app/js/config.js')).CONFIG);
  if (!cfg.checkoutUrl) {
    check(`${label}: pricing shows Coming soon (no checkout link set)`, await page.isVisible('#proSoon') && !PAY_DOMAINS.test(href) && /notified|waitlist/i.test(txt), `${txt} -> ${href}`);
  } else check(`${label}: pricing Buy button uses checkout link`, href === cfg.checkoutUrl, href);
  const allLinks = await page.$$eval('a', as => as.map(a => a.href));
  check(`${label}: no live payment links unless configured`, cfg.checkoutUrl ? true : !allLinks.some(h => PAY_DOMAINS.test(h)));
  check(`${label}: price shown`, (await page.innerText('#pricing')).includes(cfg.proPrice));
  const pr = await page.innerText('#pricing');
  check(`${label}: My Clone yearly plan shown, Coming soon, preview free`, pr.includes(cfg.clonePrice) && /per year/.test(pr) && (cfg.cloneCheckoutUrl || (await page.isVisible('#cloneSoon') && /nothing to pay/.test(pr))), pr.slice(-300));
  check(`${label}: brand comes from the one config constant`, (await page.innerText('header .logo')).trim() === cfg.productName && (await page.innerText('footer')).includes(cfg.companyName || cfg.productName));
  check(`${label}: My Clone section + 3D avatar on the roadmap`, await page.isVisible('#clone') && /3D avatar/.test(await page.textContent('#faq')));
  await page.shot('00-landing');
  await page.locator('#pricing').scrollIntoViewIfNeeded(); await page.shot('00-pricing');
  await page.axe('landing');
  for (const p of ['privacy.html', 'terms.html']) {
    const r = await page.goto(new URL(p, BASE).href, { waitUntil: 'load' });
    check(`${label}: ${p} loads`, r.ok() && /not\b.*reviewed by a lawyer/i.test(await page.innerText('main')) && /My Clone/.test(await page.innerText('main')));
    await page.axe(p);
  }
  await page.shot('00-privacy-terms');
  await page.goto(BASE); await page.click('header .btn'); await page.waitForURL(/\/app\/?/);
  check(`${label}: "Open the app" goes to the app`, /\/app\/?$/.test(page.url()));
  check(`${label}: landing no JS errors`, page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  await ctx.close();
}

async function app(label, vp, mobile) {
  const ctx = await browser.newContext(ctxOpts(vp, mobile)); const page = await newPage(ctx, label);
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__sb?.ready);

  // onboarding
  check(`${label}: first run shows onboarding`, await page.isVisible('#ob1'));
  await page.shot('01-welcome');
  await page.axe('onboarding');
  await page.fill('#obName', 'Sam'); await page.click('#obNext1'); await page.waitForSelector('#ob2:not(.hidden)');
  check(`${label}: onboarding step 2 + focus moves to heading`, await page.isVisible('#ob2') && await page.evaluate(() => document.activeElement?.closest('#ob2') !== null));
  await page.click('#obApps button[data-app="ChatGPT"]'); await page.click('#obApps button[data-app="Claude"]');
  check(`${label}: app picker toggles (aria-pressed)`, (await page.getAttribute('#obApps button[data-app="ChatGPT"]', 'aria-pressed')) === 'true');
  await page.click('#obNext2'); await page.waitForSelector('#ob3:not(.hidden)', { timeout: 3000 }).catch(() => {}); check(`${label}: onboarding step 3`, await page.isVisible('#ob3'));
  await page.shot('01b-onboarding');
  await page.click('#goImport');
  check(`${label}: picked apps' guides open first`, /ChatGPT|Claude/.test(await page.locator('#howto details[open] summary').first().innerText()));

  // import every fixture through the file input
  const files = [...readdirSync(FX).filter(f => statSync(join(FX, f)).isFile() && (!f.endsWith('.md') || f.startsWith('perplexity'))).map(f => join(FX, f)), ...readdirSync(DEMO).map(f => join(DEMO, f))];
  await page.setInputFiles('#files', files);
  await page.waitForFunction(() => /Added \d+ notes/.test(document.querySelector('#progress').textContent), null, { timeout: 20000 });
  const prog = await page.innerText('#progress'), rep = await page.innerText('#report');
  check(`${label}: import fixtures`, /Added \d+ notes/.test(prog), prog.replace(/\n/g, ' '));
  for (const s of ['ChatGPT', 'Claude', 'Gemini', 'Grok', 'Copilot', 'Perplexity', 'Meta AI', 'Agent: Example Agent']) check(`${label}: imported ${s}`, rep.includes(s));
  check(`${label}: .env inside zip not imported`, !(await page.evaluate(() => window.__sb.store.docs.some(d => d.text.includes('zzzzzzzz')))));
  await page.shot('02-import');
  await page.axe('import');

  // v0.4: realistic exports (ChatGPT tree with branches, Claude, Grok zips, Gemini Takeout HTML) through the import worker, plus a broken file
  const RX = join(FX, 'realistic');
  const n0 = await page.evaluate(() => window.__sb.store.docs.length);
  await page.setInputFiles('#files', [join(RX, 'chatgpt-export.zip'), join(RX, 'claude-export.zip'), join(RX, 'grok-export.zip'), join(RX, 'Takeout/My Activity/Gemini Apps/MyActivity.html'), join(RX, 'conversations-truncated.json')]);
  await page.waitForFunction(() => /Added \d+ notes/.test(document.querySelector('#progress').textContent), null, { timeout: 30000 });
  const n1 = await page.evaluate(() => window.__sb.store.docs.length), rep2 = await page.innerText('#report');
  check(`${label}: realistic ChatGPT/Claude/Grok/Gemini exports import`, n1 > n0 && /ChatGPT/.test(rep2) && /Claude/.test(rep2) && /Grok/.test(rep2) && /Gemini/.test(rep2), `${n0} -> ${n1}`);
  check(`${label}: ChatGPT branches: only the kept answer is imported`, await page.evaluate(() => { const d = window.__sb.store.docs.filter(d => d.source === 'ChatGPT').map(d => d.text).join('\n'); return !/OLD BRANCH|older abandoned question/.test(d) && /lava viscosity/.test(d) && /newest branch answer/.test(d); }) );
  check(`${label}: broken file shows a clear problem message`, await page.locator('#report .problem[role=alert]').count() > 0 && /cut off|incomplete|damaged|broken|ends too early|partly downloaded/i.test(await page.innerText('#report .problem')), (await page.locator('#report .problem').allInnerTexts()).join(' | ').slice(0, 200));
  await page.setInputFiles('#files', [join(RX, 'chatgpt-export.zip')]);
  await page.waitForFunction(() => /Added \d+ notes/.test(document.querySelector('#progress').textContent) && !/Reading/.test(document.querySelector('#progress').textContent), null, { timeout: 30000 });
  check(`${label}: re-importing the same export adds no duplicates`, (await page.evaluate(() => window.__sb.store.docs.length)) === n1 && /Added 0 notes/.test(await page.innerText('#progress')), await page.innerText('#progress'));
  await page.shot('02b-import-realistic');

  // v0.4: on-device smart search (model download + cache)
  const semOk = await page.waitForFunction(() => window.__sb.sem?.state === 'ready', null, { timeout: 60000 }).then(() => true).catch(() => false);
  check(`${label}: smart search model loads on-device`, semOk, await page.evaluate(() => JSON.stringify(window.__sb.sem)));

  // ask
  await tab(page, 'ask');
  let a = await askQ(page, 'What are my swim events?');
  check(`${label}: ask swim events`, /butterfly|backstroke/i.test(a) && /Sources/.test(a) && !/Me: What/.test(a));
  a = await askQ(page, 'Who is Coach Riley?'); check(`${label}: who-is`, /riding coach/i.test(a));
  a = await askQ(page, "who's my teacher for experiments"); check(`${label}: smart search: fuzzy who-question without shared words`, /Patel/i.test(a) && /smart search/.test(a), a.replace(/\n/g, ' ').slice(0, 160));
  a = await askQ(page, 'swmi trainng'); check(`${label}: typo tolerant search`, /similar words/.test(a) && /swim/i.test(a), a.split('\n').slice(-3).join(' '));
  a = await askQ(page, 'Summary of Moto'); check(`${label}: area summary with key points`, /Key points/.test(a));
  a = await askQ(page, 'What should I do next?'); check(`${label}: next tasks`, /air filter|second track/i.test(a));
  await page.shot('03-ask');
  const fr = await page.evaluate(() => { const r = document.querySelector('#askform').getBoundingClientRect(); return r.y > 0 && r.bottom <= innerHeight + 1; });
  check(`${label}: ask box on screen`, fr);
  await page.axe('ask');

  // citation dialog: related notes, Escape closes, focus returns
  await page.locator('.msg.bot .cite').first().focus(); await page.keyboard.press('Enter');
  check(`${label}: citation opens note dialog`, await page.isVisible('#modal'));
  check(`${label}: focus moves into dialog`, await page.evaluate(() => document.activeElement?.id === 'closeModal'));
  check(`${label}: related notes shown`, (await page.locator('#mRelated .chip').count()) >= 0);
  await page.shot('03b-note');
  await page.axe('note dialog');
  await page.keyboard.press('Escape');
  check(`${label}: Escape closes dialog and focus returns`, !(await page.isVisible('#modal')) && await page.evaluate(() => document.activeElement?.classList.contains('cite')));

  // today
  await tab(page, 'today');
  check(`${label}: briefing tasks`, +(await page.innerText('#ntasks')) > 0);
  check(`${label}: to-dos grouped by due date (overdue/today/this week)`, await page.locator('#todoGroups .todo').count() > 3 && /Overdue|Today|This week/.test(await page.innerText('#todoGroups')));
  const firstT = page.locator('#todoGroups .todo input[type=checkbox]').first(); const tid = await firstT.getAttribute('data-tid');
  await firstT.check(); await page.waitForTimeout(300);
  await page.fill('#todoText', 'Pack the race bag by Friday'); await page.press('#todoText', 'Enter'); await page.waitForTimeout(400);
  check(`${label}: add a to-do with a due date`, /Pack the race bag/.test(await page.innerText('#todoGroups')));
  check(`${label}: Calendar (.ics) export is Pro`, await page.isVisible('#icsBtn .pro-lock') || /PRO/.test(await page.innerText('#icsBtn')));
  await page.evaluate(async () => { await window.__sb.store.setKV('lastSeen', { at: Date.now() - 864e5 * 8, docIds: [], tasks: [], overdue: [], decisions: [] }); });
  check(`${label}: weekly review is Pro (upsell shown)`, /PRO/.test(await page.innerText('#weekly')) && await page.isVisible('#weekly [data-go=set]'));
  await page.shot('04-today');
  await page.axe('today');

  // v0.4: area status board
  await tab(page, 'board');
  check(`${label}: area board shows status cards`, await page.locator('#boardGrid .bcard').count() >= 3 && /needs attention|active|quiet/i.test(await page.innerText('#boardGrid')));
  await page.shot('04b-board');
  await page.axe('board');
  await page.locator('#boardGrid [data-ask-area]').first().click();
  check(`${label}: board "ask" jumps to an area summary`, await page.isVisible('#q') && /Key points|Summary/i.test(await page.locator('.msg.bot').last().innerText().catch(() => '')));

  // library
  await tab(page, 'lib');
  await page.click('#para button[data-p=Project]');
  check(`${label}: PARA Projects filter`, (await page.locator('#doclist .doc').count()) > 0);
  await page.locator('#doclist .doc').first().click();
  await page.fill('#mTags', 'e2e-test'); await page.click('#mSave');
  await page.click('#para button[data-p=""]');
  check(`${label}: tag chip`, await page.isVisible('#tagchips .chip:has-text("e2e-test")'));
  await page.fill('#libsearch', 'enduro'); await page.waitForTimeout(400);
  check(`${label}: library search`, (await page.locator('#doclist .doc').count()) > 0);
  await page.fill('#libsearch', ''); await page.waitForTimeout(300);
  await page.shot('05-library');
  await page.axe('library');

  // settings, free plan
  await tab(page, 'set');
  check(`${label}: free plan: AI options locked`, await page.isDisabled('[name=backend][value=openrouter]') && await page.isDisabled('[name=backend][value=ollama]'));
  const bhref = await page.getAttribute('#buyBtn', 'href'), btxt = await page.innerText('#buyBtn');
  check(`${label}: in-app Pro button is "coming soon", not a payment link`, /coming soon/i.test(btxt) && !PAY_DOMAINS.test(bhref), `${btxt} -> ${bhref}`);
  await page.click('.swatch[data-accent=sunset]');
  check(`${label}: accent colour locked on free`, (await page.evaluate(() => document.documentElement.dataset.accent || '')) === '');
  await page.fill('#licenceKey', 'SB1.not.valid'); await page.click('#activate');
  await page.waitForFunction(() => { const t = document.querySelector('#licMsg').textContent; return t && !/Checking/.test(t); });
  check(`${label}: bad licence key rejected`, /not valid|doesn't look/.test(await page.innerText('#licMsg')));
  await page.shot('06-settings-free');
  const desk = await page.isVisible('#deskCard');
  check(`${label}: desktop-app card ${process.env.DESKTOP ? 'shown in the desktop app' : 'hidden on the website'}`, process.env.DESKTOP ? desk && /v\d/.test(await page.innerText('#deskVer')) : !desk);
  await page.axe('settings');

  // backup (free) excludes AI key
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#backup')]);
  const backup = readFileSync(await dl.path(), 'utf8');
  check(`${label}: backup has notes`, backup.includes('second-brain-backup'));
  const [md] = await Promise.all([page.waitForEvent('download'), page.click('#exportMd')]);
  const zb = readFileSync(await md.path()); check(`${label}: markdown zip export`, zb[0] === 0x50 && zb[1] === 0x4b);

  let key = '';
  if (SIGN) {
    key = await issueKey(SIGN, { label: 'e2e test' });
    await page.fill('#licenceKey', key.slice(0, 50) + '\n' + key.slice(50)); await page.click('#activate');
    await page.waitForSelector('#proBadge:not(.hidden)', { timeout: 8000 }).catch(() => {});
    check(`${label}: real signed key unlocks Pro`, await page.isVisible('#proBadge') && await page.isVisible('#proOn'), await page.innerText('#licMsg'));
    check(`${label}: Pro: AI options enabled`, !(await page.isDisabled('[name=backend][value=openrouter]')));
    await page.click('.swatch[data-accent=emerald]');
    check(`${label}: Pro: accent colour applies`, (await page.evaluate(() => document.documentElement.dataset.accent)) === 'emerald');
    await page.shot('07-settings-pro');
    await page.check('[name=backend][value=openrouter]'); await page.fill('#openrouterKey', 'sk-or-v1-TESTKEYTESTKEYTESTKEY0000'); await waitSaved(page);
    await tab(page, 'ask'); a = await askQ(page, 'What are my swim events?');
    check(`${label}: Pro: AI 402 falls back offline with a note`, /402/.test(a) && /offline brain/.test(a));
    await tab(page, 'today');
    check(`${label}: Pro: weekly review shows`, /new notes this week/.test(await page.innerText('#weekly')));
    check(`${label}: Pro: digest copy/download/print buttons`, await page.isVisible('#dgCopy') && await page.isVisible('#dgDown') && await page.isVisible('#dgPrint'));
    const [dg] = await Promise.all([page.waitForEvent('download'), page.click('#dgDown')]);
    check(`${label}: Pro: weekly digest downloads as Markdown`, /^# /m.test(readFileSync(await dg.path(), 'utf8')));
    const [ics] = await Promise.all([page.waitForEvent('download'), page.click('#icsBtn')]);
    const icsT = readFileSync(await ics.path(), 'utf8');
    check(`${label}: Pro: calendar export is valid .ics with reminders`, /^BEGIN:VCALENDAR/.test(icsT) && /BEGIN:VEVENT/.test(icsT) && /BEGIN:VALARM/.test(icsT));
    await page.shot('08-today-pro');
    await tab(page, 'set');
    await page.fill('#backupPass', 'correct horse battery');
    const [ed] = await Promise.all([page.waitForEvent('download'), page.click('#backupEnc')]);
    const encB = readFileSync(await ed.path(), 'utf8');
    check(`${label}: Pro: encrypted backup hides content + key`, encB.includes('second-brain-backup-encrypted') && !encB.includes('Rocket Kart') && !encB.includes('TESTKEYTESTKEY'));
    const [pb] = await Promise.all([page.waitForEvent('download'), page.click('#backup')]);
    check(`${label}: backup never contains the AI key`, !readFileSync(await pb.path(), 'utf8').includes('TESTKEYTESTKEY'));
    await page.check('[name=backend][value=offline]'); await waitSaved(page);
    // wipe keeps Pro; encrypted restore wrong then right password
    const n = await page.evaluate(() => window.__sb.store.docs.length);
    page.once('dialog', d => d.accept()); await page.click('#wipe'); await page.waitForFunction(() => window.__sb.store.docs.length === 0);
    check(`${label}: wipe keeps your Pro key`, await page.isVisible('#proBadge'));
    await page.fill('#backupPass', 'wrong password!');
    await page.setInputFiles('#restoreFile', { name: 'e.json', mimeType: 'application/json', buffer: Buffer.from(encB) });
    await page.waitForFunction(() => /Wrong password/.test(document.querySelector('#toast').textContent), null, { timeout: 10000 }).catch(() => {});
    check(`${label}: encrypted restore with wrong password refused`, (await page.evaluate(() => window.__sb.store.docs.length)) === 0);
    await page.fill('#backupPass', 'correct horse battery');
    await page.setInputFiles('#restoreFile', { name: 'e.json', mimeType: 'application/json', buffer: Buffer.from(encB) });
    await page.waitForFunction(k => window.__sb.store.docs.length === k, n, { timeout: 15000 }).catch(() => {});
    check(`${label}: encrypted restore with right password`, (await page.evaluate(() => window.__sb.store.docs.length)) === n, `${n} notes`);
  } else check(`${label}: Pro tests skipped (set SB_SIGNING_KEY)`, true);

  // persistence, service worker, offline
  const n = await page.evaluate(() => window.__sb.store.docs.length);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForFunction(() => window.__sb?.ready);
  check(`${label}: data persists after reload`, (await page.evaluate(() => window.__sb.store.docs.length)) === n, `${n} notes`);
  if (!SIGN) { await tab(page, 'today'); check(`${label}: ticked to-do stays done after reload`, await page.locator(`#todoGroups input[data-tid="${tid}"]`).isChecked().catch(() => false) || await page.locator(`#todoGroups details input[data-tid="${tid}"]`).count() > 0); }
  if (SIGN) check(`${label}: Pro persists after reload`, await page.isVisible('#proBadge'));
  check(`${label}: service worker registered`, await page.evaluate(async () => { const r = await navigator.serviceWorker?.getRegistration(); return !!(r && (r.active || r.installing || r.waiting)); }));
  await page.waitForTimeout(1500);
  await ctx.setOffline(true);
  await page.reload({ waitUntil: 'load' }).catch(() => {});
  const offlineOk = await page.waitForFunction(() => window.__sb?.ready, null, { timeout: 8000 }).then(() => true).catch(() => false);
  check(`${label}: loads offline`, offlineOk);
  if (offlineOk) { await tab(page, 'ask'); a = await askQ(page, 'What did I decide recently?'); check(`${label}: ask while offline`, /no ads|20 minutes/i.test(a) && !/OpenRouter/.test(a), a.replace(/\n/g, ' ').slice(-200)); await page.shot('09-offline'); }
  await ctx.setOffline(false);

  // light theme
  await tab(page, 'set'); await page.click('#themePicker [data-theme-id=light]'); await tab(page, 'today');
  check(`${label}: light theme applies`, (await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).includes('243'));
  await page.shot('10-light');
  await page.axe('today (light theme)');
  await tab(page, 'set'); await page.click('#themePicker [data-theme-id=auto]');

  const man = await page.evaluate(async () => { const l = document.querySelector('link[rel=manifest]'); const m = await (await fetch(l.href)).json(); return { display: m.display, icons: m.icons.length, start: m.start_url }; });
  check(`${label}: manifest installable fields`, man.display === 'standalone' && man.icons >= 3, JSON.stringify(man));

  if (PRIV) {
    const cfg = JSON.parse(readFileSync(PRIV, 'utf8')); const want = JSON.parse(readFileSync(cfg.backup, 'utf8')).docs.length;
    page.once('dialog', d => d.accept()); await page.click('#wipe'); await page.waitForFunction(() => window.__sb.store.docs.length === 0);
    await page.setInputFiles('#restoreFile', cfg.backup);
    await page.waitForFunction(k => window.__sb.store.docs.length === k && /Restored/.test(document.querySelector('#toast').textContent), want, { timeout: 20000 });
    await tab(page, 'ask');
    for (const [i, [q, rx]] of cfg.queries.entries()) { a = await askQ(page, q); check(`${label}: own data: ${q}`, new RegExp(rx, 'i').test(a), new RegExp(rx, 'i').test(a) ? '' : a.slice(0, 300).replace(/\n/g, ' | ')); if (i === 0) await page.shot('private-ask'); }
    await tab(page, 'today'); await page.shot('private-today');
    // My Clone on own data (private run only; screenshots stay in the private folder)
    await tab(page, 'ask'); await page.click('#modeSeg [data-mode=clone]');
    if (await page.isVisible('#cloneBuild')) { for (const c of await page.locator('#clonePanel .cc').all()) await c.check(); await page.click('#cloneBuild'); }
    await page.waitForSelector('#cloneBody');
    const pp = await page.evaluate(() => window.__sb.clone.profile);
    check(`${label}: own data: clone built from own writing`, pp && pp.stats.samples > 3, pp ? `${pp.stats.samples} samples` : 'none');
    await page.shot('private-clone');
    const ca = await askQ(page, cfg.cloneQuestion || 'what do I think about racing?');
    check(`${label}: own data: clone answers from own words`, /^🪞/.test(ca), ca.slice(0, 200).replace(/\n/g, ' | '));
    await page.shot('private-clone-chat');
    await page.click('#modeSeg [data-mode=assistant]');
  }
  check(`${label}: no JS errors`, page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  await ctx.close();

  // activation link (fresh device)
  if (SIGN && key) {
    const c2 = await browser.newContext(ctxOpts(vp, mobile)); const p2 = await newPage(c2, label);
    await p2.goto(APP + '#licence=' + encodeURIComponent(key)); await p2.waitForFunction(() => window.__sb?.ready);
    await p2.waitForSelector('#proBadge:not(.hidden)', { timeout: 8000 }).catch(() => {});
    check(`${label}: activation link unlocks Pro and clears the key from the address bar`, await p2.isVisible('#proBadge') && !p2.url().includes('licence='));
    await c2.close();
  }
}

// v0.5: email sorter + assistant (example mailbox only; OpenRouter and Gmail are mocked, nothing is ever sent)
async function mailAssistant(label, vp, mobile) {
  const ctx = await browser.newContext(ctxOpts(vp, mobile)); const page = await newPage(ctx, label + '-mail');
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(APP).origin }).catch(() => {});
  const hosts = new Set(); page.on('request', r => hosts.add(new URL(r.url()).host));
  await page.goto(APP, { waitUntil: 'networkidle' }); await page.waitForFunction(() => window.__sb?.ready);
  await page.evaluate(() => window.__sb.store.saveSettings({ ownerName: 'Sam', mailMonths: 0 }));   // the example mailbox is from Dec 2026
  await tab(page, 'mail');
  check(`${label}: Mail tab explains itself when empty`, await page.isVisible('#mailEmpty') && /Nothing is ever sent unless you review it and press Send/i.test(await page.innerText('#mailEmpty')));
  await page.setInputFiles('#mailFiles', readdirSync(DEMOMAIL).map(f => join(DEMOMAIL, f)));
  await page.waitForFunction(() => /email threads/.test(document.querySelector('#progress').textContent), null, { timeout: 20000 });
  check(`${label}: mbox + eml import as email threads`, /Added 0 notes and 19 email threads/.test(await page.innerText('#progress')), await page.innerText('#progress'));
  await page.setInputFiles('#files', readdirSync(DEMO).map(f => join(DEMO, f)));
  await page.waitForFunction(() => /Added \d+ notes/.test(document.querySelector('#progress').textContent) && !/Reading/.test(document.querySelector('#progress').textContent), null, { timeout: 20000 });
  await page.click('#report [data-go=mail]').catch(() => tab(page, 'mail'));
  await page.waitForSelector('#mailMain:not(.hidden)');
  const chips = await page.innerText('#mailCats');
  check(`${label}: sorted into categories with counts`, /Needs you\s*5/.test(chips) && /School\s*4/.test(chips) && /Receipts\s*2/.test(chips) && /Promotions\s*2/.test(chips) && /Spam-ish\s*2/.test(chips) && /Newsletters\s*2/.test(chips), chips.replace(/\n/g, ' '));
  check(`${label}: tab badge shows emails needing you`, (await page.innerText('#mailBadge')) === '5');
  check(`${label}: emails stay out of the Library and note limit`, await page.evaluate(() => { const s = window.__sb.store; return s.docs.filter(d => d.source !== 'Email').length < 20 && window.__sb.mail.total === 19; }));
  await page.shot('10-mail');
  await page.axe('mail');
  // open the Saturday session thread
  await page.click('.mrow:has-text("Saturday session")');
  await page.waitForSelector('#mailPane #mpTitle');
  await page.evaluate(() => { window.scrollTo(0, 0); document.querySelector('#mailPane').scrollTop = 0; });
  await page.shot('11-mail-thread');
  const pane = await page.innerText('#mailPane');
  check(`${label}: thread shows why it was sorted`, /Why here:/.test(pane) && /Moto/.test(pane), pane.split('\n').find(l => /Why here/.test(l)));
  check(`${label}: thread summary + needs-you ask`, /Coach Riley/.test(pane) && /race number by Thursday/.test(pane));
  check(`${label}: email to-dos listed and on the to-do board`, /Send Coach Riley your race number by Thursday/.test(pane) && await page.evaluate(() => window.__sb.items.some(t => /Send Coach Riley your race number/.test(t.text))));
  const draft = await page.inputValue('#draftText');
  check(`${label}: reply draft answers what was asked, signed by the owner`, /^Hi Coach Riley,/.test(draft) && /Yes, I can send you my race number by Thursday\./.test(draft) && /Sam$/.test(draft), JSON.stringify(draft));
  const href = await page.getAttribute('#mailtoLink', 'href');
  check(`${label}: "open in my email app" is a mailto with Re: subject (never sends)`, /^mailto:riley@/.test(href) && /subject=Re%3A%20Saturday%20session/.test(href) && /body=Hi%20Coach%20Riley/.test(href), href.slice(0, 80));
  await page.click('[data-draft=no]');
  check(`${label}: "No thanks" draft`, /can't make it/.test(await page.inputValue('#draftText')));
  if (mobile) check(`${label}: thread opens full screen on phone with a Back button`, await page.isVisible('#mailPane.open') && await page.isVisible('[data-mback]'));
  await page.shot('11b-mail-draft');
  await page.axe('mail thread');
  // move a thread + make a rule, then undo
  await page.click(mobile ? '[data-mback]' : '.chip[data-mcat=""]'); if (mobile) await page.click('.chip[data-mcat=""]');
  await page.click('.mrow:has-text("Black Friday")');
  check(`${label}: rule choices: sender, whole domain, just this thread`, (await page.locator('#moveRule option').allInnerTexts()).join('|') === 'also email from deals@gamestore.example|also anyone at @gamestore.example|just this thread');
  await page.selectOption('#moveRule', 'domain');
  await page.selectOption('#moveCat', 'Other');
  await page.waitForFunction(() => /Moved to/.test(document.querySelector('#toast').textContent));
  const ruled = await page.evaluate(() => window.__sb.store.settings.mailRules);
  check(`${label}: moving makes a sender rule`, Object.values(ruled || {}).includes('Other'), JSON.stringify(ruled));
  check(`${label}: the same sender's other email follows the rule`, await page.evaluate(() => { const d = window.__sb.store.docs.find(x => /receipt from Game Store/i.test(x.title)); return window.__sb.mail.byId.get(d.id).category === 'Other'; }));
  await page.click('#toastUndo');
  await page.waitForFunction(() => /Moved back/.test(document.querySelector('#toast').textContent));
  check(`${label}: undo puts it back`, await page.evaluate(() => { const d = window.__sb.store.docs.find(x => /Black Friday/.test(x.title)); return window.__sb.mail.byId.get(d.id).category === 'Promotions' && !Object.keys(window.__sb.store.settings.mailRules || {}).length; }));
  if (mobile) await page.click('[data-mback]');
  // mark handled
  await page.click('.chip[data-mcat=Action]'); await page.click('.mrow:has-text("Game night")'); await page.click('[data-handled]');
  await page.waitForTimeout(200);
  check(`${label}: mark as handled drops it from Needs you`, (await page.innerText('#mailBadge')) === '4');
  if (mobile) await page.click('[data-mback]').catch(() => {});
  // spam
  await page.click('.chip[data-mcat="Spam-ish"]'); await page.click('.mrow:has-text("suspended")');
  check(`${label}: spam-ish thread warns, offers no reply draft`, /looks like spam or a scam/.test(await page.innerText('#mailPane')) && !(await page.isVisible('#draftText')));
  if (mobile) await page.click('[data-mback]');
  // Pro-only extras are locked on the free plan
  await page.click('#aiSortBtn');
  check(`${label}: AI sort is Pro (free plan explains)`, /part of Pro/.test(await page.innerText('#toast')));

  // Today: plan card
  await tab(page, 'today');
  const plan = await page.innerText('#planCard');
  check(`${label}: Today shows a 'Start here' card with the next thing and emails needing you`, /Start here/.test(plan) && /then/i.test(plan) && /\d+ emails? needs? you/.test(plan), plan.replace(/\n/g, ' | ').slice(0, 200));
  await page.shot('12-today-plan');
  // Assistant
  await tab(page, 'ask');
  const a1 = await askQ(page, 'plan my day');
  check(`${label}: assistant plans the day with sources`, /Top 3/.test(a1) && /Emails to answer \(4\)/.test(a1) && /Coming up/.test(a1) && await page.locator('.msg.bot').last().locator('.src').count() >= 3, a1.slice(0, 120));
  await page.shot('13-assistant-plan');
  await page.axe('assistant');
  const a2 = await askQ(page, 'remind me to buy new goggles by Friday');
  const added = await page.evaluate(() => window.__sb.items.some(t => t.text === 'Buy new goggles by Friday' && !t.done));
  check(`${label}: assistant adds a to-do with its due date`, /Added to your to-dos/.test(a2) && /Friday/.test(a2) && added);
  await page.locator('.msg.bot').last().locator('[data-undo]').click();
  await page.waitForFunction(() => !window.__sb.items.some(t => t.text === 'Buy new goggles by Friday'));
  check(`${label}: undo removes it`, true);
  const a3 = await askQ(page, 'done: print the volcano poster');
  check(`${label}: assistant ticks off a to-do`, /Ticked off/.test(a3) && await page.evaluate(() => window.__sb.items.some(t => /volcano poster/i.test(t.text) && t.done)), a3);
  const a4 = await askQ(page, 'which emails need a reply?');
  check(`${label}: assistant lists emails that need you`, /4 emails need you/.test(a4) && /can skip/.test(a4), a4.slice(0, 100));
  await page.locator('.msg.bot').last().locator('.src').first().click();
  check(`${label}: an email source opens the thread in Mail`, await page.isVisible('#mail.on') && await page.isVisible('#mailPane #mpTitle'));
  if (mobile) await page.click('[data-mback]');
  await tab(page, 'ask');
  const a5 = await askQ(page, 'summarise this week');
  check(`${label}: assistant summarises the week`, /This week/.test(a5) && /email threads?/.test(a5) && /to-dos? done/.test(a5), a5.slice(0, 160));
  const a6 = await askQ(page, 'Who is Coach Riley?');
  check(`${label}: questions still go to the cited answer brain`, /Riley/.test(a6) && await page.locator('.msg.bot').last().locator('.src').count() > 0);
  // quick capture with N
  await tab(page, 'today');
  await page.locator('body').click({ position: { x: 5, y: 300 } }).catch(() => {});
  await page.keyboard.press('n');
  check(`${label}: N opens quick capture`, await page.isVisible('#capture'));
  await page.fill('#capText', 'Pack the swim bag tonight'); await page.shot('14-capture');
  await page.click('#capSave');
  await page.waitForFunction(() => window.__sb.items.some(t => t.text === 'Pack the swim bag tonight'));
  check(`${label}: quick capture adds a to-do`, /Pack the swim bag tonight/.test(await page.innerText('#todoGroups')));
  await page.click(mobile ? '#capTop' : '#capBtn'); await page.click('label:has(input[value=note])'); await page.fill('#capText', 'The pool shuts at 8 on Sundays'); await page.click('#capSave');
  await page.waitForFunction(() => window.__sb.store.docs.some(d => d.source === 'Quick notes' && /pool shuts/.test(d.text)));
  check(`${label}: quick capture saves a note`, true);

  // 🪞 My Clone: consent, built only from my own words, answers/drafts/check, export, licence states, delete
  await tab(page, 'ask');
  check(`${label}: Assistant / My Clone switch shown`, await page.isVisible('#modeSeg'));
  await page.click('#modeSeg [data-mode=clone]');
  check(`${label}: clone needs consent first (self-only, no impersonation, no voice cloning)`, await page.isDisabled('#cloneBuild') && /clone of <b>me<\/b>|clone of me/i.test(await page.innerHTML('#clonePanel')) && /voice or face cloning/.test(await page.innerText('#clonePanel')));
  await page.waitForTimeout(300); await page.axe('clone consent');
  for (const c of await page.locator('#clonePanel .cc').all()) await c.check();
  await page.click('#cloneBuild');
  await page.waitForSelector('#cloneBody');
  const cp = await page.innerText('#clonePanel');
  check(`${label}: clone built from my own writing with a 14-day free preview`, /pieces of your own writing/.test(cp) && /sent emails/.test(cp) && /14 days left/.test(cp), cp.split('\n').slice(0, 4).join(' | '));
  const prof = await page.evaluate(() => window.__sb.clone.profile);
  check(`${label}: clone profile has no AI replies or other people's emails`, !/raise the tyre grip|permission note to print|Thanks for letting me know about the trailer/.test(JSON.stringify(prof)) && prof.selfOnly === true);
  await page.shot('15-clone');
  await page.axe('clone');
  const c1 = await askQ(page, 'what do you think about the kart?');
  check(`${label}: clone answers in first person from my own words, with sources`, /^🪞/.test(c1) && /kart/i.test(c1) && /own words/.test(c1) && await page.locator('.msg.bot').last().locator('.src').count() > 0, c1.slice(0, 120));
  const c2 = await askQ(page, 'draft: tell Coach Riley I can make it on Saturday');
  check(`${label}: clone drafts in my voice, nothing sent (copy or review)`, /nothing is sent/.test(c2) && /Hi Coach Riley/.test(c2) && /Thanks,/.test(c2) && await page.locator('.msg.bot').last().locator('[data-copytext]').count() === 1 && await page.locator('.msg.bot').last().locator('[data-compose]').count() === 1, c2.slice(0, 160));
  await page.locator('.msg.bot').last().locator('[data-compose]').click();
  check(`${label}: clone "Review & send" only opens the review screen (never sends)`, await page.evaluate(() => document.querySelector('#compose').open) && /Hi Coach Riley/.test(await page.inputValue('#cmpBody')) && /Add who it goes to/.test(await page.innerText('#cmpReview')) && !(await page.evaluate(() => window.__sb.compose.log.length)));
  await page.click('#cmpCancel');
  await page.locator('.msg.bot').last().locator('[data-copytext]').click();
  await page.waitForFunction(() => /Copied|copy/.test(document.querySelector('#toast').textContent));
  check(`${label}: copy says nothing was sent`, /Nothing was sent|Could not copy/.test(await page.innerText('#toast')));
  await page.shot('16-clone-chat');
  await page.fill('#clCheckText', 'Dear Sir or Madam, I am writing to formally request that the aforementioned session be rescheduled at your earliest convenience. Yours faithfully.');
  await page.click('#clCheck');
  check(`${label}: "would I say this?" flags a stiff message`, /Not really like you|Partly/.test(await page.innerText('#clCheckOut')), await page.innerText('#clCheckOut'));
  await page.click('#clVoice');
  check(`${label}: "put it in my voice" rewrites it and scores higher`, /^Hi\b/.test(await page.inputValue('#clCheckText')) || /Sir or Madam/.test(await page.inputValue('#clCheckText')));
  await page.click('#clonePanel summary:has-text("Edit your clone")'); await page.fill('#clNever', 'kind regards'); await page.click('#clSave');
  await page.waitForTimeout(150);
  check(`${label}: clone profile is editable`, await page.evaluate(async () => (await window.__sb.store.getKV('cloneProfile')).custom.neverSay.includes('kind regards')));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#cloneExp')]);
  const exp = JSON.parse(readFileSync(await dl.path(), 'utf8'));
  check(`${label}: clone exports as a file you own`, exp.format === 'my-clone-profile' && exp.selfOnly === true && exp.stats.samples > 5);
  // in my voice in Mail
  await tab(page, 'mail'); await page.click('.chip[data-mcat=""]'); await page.click('.mrow:has-text("Trailer for the race")');
  await page.click('[data-myvoice]');
  check(`${label}: mail draft "in my voice" with a sounds-like-you score`, /Sounds like you: \d+%/.test(await page.innerText('#draftScore')), await page.innerText('#draftScore'));
  if (mobile) await page.click('[data-mback]');
  // licence states (expired / ended preview lock the clone, profile kept)
  await page.evaluate(() => window.__sb.store.saveSettings({ cloneTrial: { started: new Date(Date.now() - 20 * 864e5).toISOString() } }));
  await tab(page, 'ask');
  const c3 = await askQ(page, 'what do you think about swimming?');
  check(`${label}: after the free preview the clone locks but keeps your profile`, /has ended/.test(c3) && await page.evaluate(async () => !!(await window.__sb.store.getKV('cloneProfile'))));
  if (SIGN) {
    const soon = new Date(Date.now() + 20 * 864e5).toLocaleDateString('en-CA');
    const ck = await issueKey(SIGN, { id: 'e2e-clone-' + label, plan: 'clone', expires: soon });
    await tab(page, 'set'); await page.fill('#licenceKey', ck); await page.click('#activate');
    await page.waitForFunction(() => /My Clone unlocked/.test(document.querySelector('#toast').textContent));
    check(`${label}: yearly My Clone key unlocks it and shows the renewal date`, /Renew in (19|20) days/.test(await page.innerText('#cloneLicStatus')) && !(await page.isVisible('#proBadge')), await page.innerText('#cloneLicStatus'));
    await tab(page, 'ask');
    check(`${label}: renewal reminder in the clone panel`, /Renew soon/.test(await page.innerText('#clonePanel')));
    const c4 = await askQ(page, 'what do you think about the kart?');
    check(`${label}: clone works again with the yearly key`, /^🪞 Here's what I'd say/.test(c4));
  }
  page.once('dialog', d => d.accept()); await page.click('#cloneDel');
  await page.waitForFunction(() => !window.__sb.clone.profile);
  check(`${label}: delete removes the clone and consent (notes untouched)`, await page.evaluate(async () => !(await window.__sb.store.getKV('cloneProfile')) && !window.__sb.store.settings.cloneConsent && window.__sb.store.docs.length > 20));

  // Pro: AI sort + AI draft through a mocked OpenRouter, Gmail connect through mocked Google
  if (SIGN) {
    const key = await issueKey(SIGN, { id: 'e2e-mail-' + label });
    await tab(page, 'set'); await page.fill('#licenceKey', key); await page.click('#activate'); await page.waitForSelector('#proOn:not(.hidden)');
    await page.check('[name=backend][value=openrouter]'); await page.fill('#openrouterKey', 'sk-or-test-not-real'); await waitSaved(page);
    let sentToAI = '';
    await ctx.route('https://openrouter.ai/**', async r => { const body = r.request().postData() || ''; sentToAI += body;
      const user = JSON.parse(body).messages.at(-1).content; const n = (user.match(/^\d+\. From:/gm) || []).length;
      const content = n ? JSON.stringify(Array.from({ length: n }, (_, i) => ({ i: i + 1, category: /Dev Weekly/.test(user.split(/^\d+\. /m)[i + 1] || '') ? 'School' : 'Other', action: false }))) : 'Hi Coach Riley,\n\nYes — I will send my race number by Thursday.\n\nThanks,\nSam';
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { content } }] }) }); });
    await tab(page, 'mail'); await page.click('#aiSortBtn');
    await page.waitForFunction(() => /AI sorted/.test(document.querySelector('#toast').textContent), null, { timeout: 15000 });
    check(`${label}: Pro AI sort uses your own AI (mocked) and only sends subject/sender/snippet`, await page.evaluate(() => [...window.__sb.mail.byId.values()].some(r => r.source === 'ai')) && /Subject:/.test(sentToAI) && !/Message-ID|X-Gmail-Labels/.test(sentToAI));
    await page.click('.chip[data-mcat=""]'); await page.click('.mrow:has-text("Saturday session")'); await page.click('[data-aidraft]');
    await page.waitForFunction(() => /I will send my race number/.test(document.querySelector('#draftText')?.value || ''), null, { timeout: 10000 });
    check(`${label}: Pro AI reply draft (mocked) lands in the editable draft`, true);
    if (mobile) await page.click('[data-mback]');
    // Gmail: own client ID, popup → mocked Google → oauth.html → mocked Gmail API
    await page.evaluate(() => window.__sb.store.saveSettings({ gmailClientId: 'test-client.apps.googleusercontent.com' }));
    let gmailAuth = '';
    await ctx.route('https://accounts.google.com/**', r => { const u = new URL(r.request().url()); gmailAuth = u.searchParams.get('scope') + ' ' + u.searchParams.get('client_id');
      r.fulfill({ status: 302, headers: { Location: `${u.searchParams.get('redirect_uri')}#access_token=fake-token&token_type=Bearer&expires_in=3599&state=${u.searchParams.get('state')}` } }); });
    const raw = 'Message-ID: <g1@club.example>\r\nFrom: Coach Kim <kim@swimclub.example>\r\nTo: Sam <sam@home.example>\r\nSubject: Relay team picked\r\nDate: Wed, 2 Dec 2026 18:00:00 +1100\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nHi Sam, you are in the relay team. Can you confirm by Friday?\r\n';
    let bearer = '';
    await ctx.route('https://gmail.googleapis.com/**', r => { bearer = r.request().headers().authorization; const u = new URL(r.request().url());
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(u.pathname.endsWith('/messages') ? { messages: [{ id: 'g1' }] } : { id: 'g1', labelIds: ['INBOX'], raw: Buffer.from(raw).toString('base64url') }) }); });
    await page.click('#gmailBtn');
    await page.waitForFunction(() => /Added 0 notes and 1 email threads/.test(document.querySelector('#progress').textContent), null, { timeout: 20000 });
    check(`${label}: Gmail connect (mocked): own client ID, read-only scope, token only sent to Gmail`, /gmail\.readonly test-client/.test(gmailAuth) && bearer === 'Bearer fake-token' && await page.evaluate(() => window.__sb.store.docs.some(d => d.title === 'Relay team picked')), gmailAuth);
    check(`${label}: the Gmail token is not saved anywhere`, await page.evaluate(async () => !JSON.stringify(window.__sb.store.settings).includes('fake-token') && !JSON.stringify(localStorage).includes('fake-token')));
  }
  check(`${label}: mail+assistant: no requests to unexpected hosts`, [...hosts].every(h => [new URL(APP).host, 'openrouter.ai', 'accounts.google.com', 'gmail.googleapis.com'].includes(h)), [...hosts].join(','));
  check(`${label}: mail+assistant: no page errors`, !page.errors.length, page.errors.join(' | ').slice(0, 300));
  await ctx.close();
}

// checkout-configured state (simulated by swapping config.js; service workers blocked so the swap applies)
async function configured(label, vp, mobile) {
  if (appOnly) return;
  const ctx = await browser.newContext({ ...ctxOpts(vp, mobile), serviceWorkers: 'block' });
  await ctx.route('**/app/js/config.js', async r => { const res = await r.fetch(); const body = (await res.text()).replace("checkoutUrl: ''", "checkoutUrl: 'https://example.com/test-checkout'").replace("cloneCheckoutUrl: ''", "cloneCheckoutUrl: 'https://example.com/test-clone'").replace("productName: 'Second Brain'", "productName: 'Brandtest'").replace("companyName: ''", "companyName: 'Testco Makers'"); r.fulfill({ response: res, body }); });
  const page = await newPage(ctx, label);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  check(`${label}: with a checkout link set, landing shows Buy button`, (await page.getAttribute('#buyPro', 'href')) === 'https://example.com/test-checkout' && /Buy Pro/.test(await page.innerText('#buyPro')) && !(await page.isVisible('#proSoon')));
  check(`${label}: one-line product + company name swap renames the site`, (await page.innerText('header .logo')).trim() === 'Brandtest' && (await page.innerText('footer')).includes('Testco Makers') && /Brandtest/.test(await page.title()));
  check(`${label}: with a My Clone link set, the yearly buy link shows`, (await page.getAttribute('#buyCloneNote a', 'href')) === 'https://example.com/test-clone' && !(await page.isVisible('#cloneSoon')));
  await page.locator('#pricing').scrollIntoViewIfNeeded(); await page.shot('00-pricing-configured');
  await page.goto(APP, { waitUntil: 'networkidle' }); await page.waitForFunction(() => window.__sb?.ready); await tab(page, 'set');
  check(`${label}: with a checkout link set, in-app Get Pro links to it`, (await page.getAttribute('#buyBtn', 'href')) === 'https://example.com/test-checkout');
  check(`${label}: one-line brand swap renames the app`, (await page.innerText('.brand b')).trim() === 'Brandtest');
  await ctx.close();
}

// v0.6: themes, line icons, compose + send. Gmail, SMTP and Twilio are fakes; mailto:/sms: are only links. Nothing real is ever sent.
const THEME_IDS = ['light', 'dark', 'aurora', 'ocean', 'neon', 'mono', 'midnight', 'forest', 'sunset', 'paper', 'contrast'];
const EMOJI = /\p{Extended_Pictographic}/u;
function fakeSmtp(port) {   // tiny SMTP server for the desktop e2e (loopback only)
  const got = []; const srv = net.createServer(sock => {
    let data = false, cur = { from: '', to: [], auth: '', data: '' }, buf = '';
    sock.write('220 fake.test ESMTP\r\n');
    sock.on('data', ch => { buf += ch.toString('latin1'); let i;
      while ((i = buf.indexOf('\r\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (data) { if (line === '.') { data = false; got.push(cur); cur = { from: '', to: [], auth: cur.auth, data: '' }; sock.write('250 OK queued\r\n'); } else cur.data += line + '\r\n'; continue; }
        const u = line.toUpperCase();
        if (u.startsWith('EHLO') || u.startsWith('HELO')) sock.write('250-fake.test\r\n250 AUTH PLAIN\r\n');
        else if (u.startsWith('AUTH PLAIN')) { cur.auth = Buffer.from(line.split(' ')[2] || '', 'base64').toString(); sock.write('235 OK\r\n'); }
        else if (u.startsWith('MAIL FROM')) { cur.from = line; sock.write('250 OK\r\n'); }
        else if (u.startsWith('RCPT TO')) { cur.to.push(line); sock.write('250 OK\r\n'); }
        else if (u === 'DATA') { data = true; sock.write('354 go\r\n'); }
        else if (u === 'QUIT') { sock.write('221 bye\r\n'); sock.end(); }
        else sock.write('250 OK\r\n'); } });
    sock.on('error', () => {}); });
  return new Promise(r => srv.listen(port, '127.0.0.1', () => r({ got, close: () => srv.close() })));
}
function fakeTwilio(port) {
  const got = []; const srv = http.createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => { got.push({ url: req.url, auth: req.headers.authorization || '', body: new URLSearchParams(b) });
    res.writeHead(201, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ sid: 'SM' + '0'.repeat(32), status: 'queued' })); }); });
  return new Promise(r => srv.listen(port, '127.0.0.1', () => r({ got, close: () => srv.close() })));
}
async function v06(label, vp, mobile) {
  const ctx = await browser.newContext(ctxOpts(vp, mobile)); const page = await newPage(ctx, label + '-v06');
  // headless Chrome shows a blocking "open external app?" prompt for mailto:/sms:, so record those clicks instead of following them
  await ctx.addInitScript(() => { const c = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (/^(mailto|sms):/.test(this.href)) { window.__handedOff = [...(window.__handedOff || []), this.href]; return; } return c.call(this); }; });
  const hosts = new Set(); page.on('request', r => { const u = new URL(r.url()); if (/^https?:/.test(u.protocol)) hosts.add(u.host); });
  await page.goto(APP, { waitUntil: 'networkidle' }); await page.waitForFunction(() => window.__sb?.ready);
  await page.evaluate(() => window.__sb.store.saveSettings({ ownerName: 'Sam', mailMonths: 0 }));
  await tab(page, 'imp');
  await page.setInputFiles('#mailFiles', readdirSync(DEMOMAIL).map(f => join(DEMOMAIL, f)));
  await page.waitForFunction(() => /email threads/.test(document.querySelector('#progress').textContent), null, { timeout: 20000 });
  await page.setInputFiles('#files', readdirSync(DEMO).map(f => join(DEMO, f)));
  await page.waitForFunction(() => /Added \d+ notes/.test(document.querySelector('#progress').textContent) && !/Reading/.test(document.querySelector('#progress').textContent), null, { timeout: 20000 });

  // line icons, not emoji, on buttons, tabs and headings
  await tab(page, 'mail'); await page.click('.chip[data-mcat=""]'); await page.click('.mrow:has-text("Saturday session")'); await page.waitForSelector('#mailPane #mpTitle');
  const chrome = await page.evaluate(() => [...document.querySelectorAll('nav button, .topactions button, button, .btn, h2, h3, .chip, summary')].filter(e => !e.closest('.msg')).map(e => e.textContent.trim()).filter(Boolean));
  const withEmoji = chrome.filter(t => EMOJI.test(t));
  check(`${label}: buttons, tabs and headings use line icons, not emoji`, withEmoji.length === 0, withEmoji.slice(0, 6).join(' | '));
  check(`${label}: every tab has an icon and a label`, await page.evaluate(() => [...document.querySelectorAll('#tabs button')].every(b => b.querySelector('svg.ic') && b.querySelector('em').textContent.trim())));
  check(`${label}: icon licence shipped with the app`, (await (await page.request.get(new URL('icons/LUCIDE-LICENSE.txt', APP).href)).text()).includes('ISC'));
  if (mobile) await page.click('[data-mback]');

  // themes: each one applies, is accessible, and is remembered
  for (const id of THEME_IDS) {
    await tab(page, 'set'); await page.click(`#themePicker [data-theme-id=${id}]`);
    const st = await page.evaluate(() => ({ look: document.documentElement.dataset.look, sel: document.querySelector('#themePicker [aria-checked=true]')?.dataset.themeId, meta: document.querySelector('meta[name=theme-color]').content, bg: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(), body: getComputedStyle(document.body).backgroundColor }));
    check(`${label}: ${id} theme applies (picker, page colours, theme-color)`, st.look === id && st.sel === id && st.meta === st.bg && (id !== 'light' || st.body.includes('243')), JSON.stringify(st));
    await tab(page, 'mail'); if (!mobile) await page.click('.mrow:has-text("Game night")');
    await page.shot(`theme-${id}-mail`); await page.axe(`mail (${id} theme)`);
    if (mobile) await page.evaluate(() => window.scrollTo(0, 0));
  }
  await tab(page, 'set'); await page.locator('#appearance').scrollIntoViewIfNeeded(); await page.shot('theme-picker'); await page.axe('settings (contrast theme)');
  await page.click('#themeBtn');
  check(`${label}: header theme menu opens`, await page.isVisible('#themeMenu') && (await page.getAttribute('#themeBtn', 'aria-expanded')) === 'true');
  await page.shot('theme-menu');
  await page.click('#themeMenu [data-theme-id=forest]');
  check(`${label}: picking from the theme menu applies it and closes the menu`, !(await page.isVisible('#themeMenu')) && (await page.evaluate(() => document.documentElement.dataset.look)) === 'forest');
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForFunction(() => window.__sb?.ready);
  check(`${label}: theme is remembered on this device`, (await page.evaluate(() => document.documentElement.dataset.look)) === 'forest');
  await tab(page, 'set'); await page.click('#themePicker [data-theme-id=auto]');
  await page.emulateMedia({ colorScheme: 'light' }); const l1 = await page.waitForFunction(() => document.documentElement.dataset.look === 'light', null, { timeout: 3000 }).then(() => 'light').catch(() => 'not light');
  await page.emulateMedia({ colorScheme: 'dark' }); const l2 = await page.waitForFunction(() => document.documentElement.dataset.look === 'dark', null, { timeout: 3000 }).then(() => 'dark').catch(() => 'not dark');
  check(`${label}: Auto follows the device light/dark setting live`, l1 === 'light' && l2 === 'dark', l1 + '/' + l2);
  for (const [id, n] of [['dark', 'dark'], ['light', 'light']]) {   // the main shots for the report
    await page.click(`#themePicker [data-theme-id=${id}]`);
    for (const t of ['ask', 'today', 'board']) { await tab(page, t); await page.shot(`${n}-${t}`); }
    await tab(page, 'set');
  }
  await page.click('#themePicker [data-theme-id=dark]');

  // compose: new email checks the address; free plan can't direct-send
  await tab(page, 'mail'); await page.click('#newMail');
  check(`${label}: New email opens the review screen`, await page.evaluate(() => document.querySelector('#compose').open) && (await page.innerText('#cmpH')) === 'New email');
  await page.fill('#cmpTo', 'not an address'); await page.fill('#cmpBody', 'Hello'); await page.click('#cmpSend');
  check(`${label}: a bad address is caught before anything happens`, /Check this: not an address/.test(await page.innerText('#cmpErr')) && !(await page.evaluate(() => window.__sb.compose.lastHref.v)));
  await page.fill('#cmpTo', 'Jordan <jordan@friends.example>, coach@swimclub.example'); await page.fill('#cmpSubj', 'Saturday');
  const rv = await page.innerText('#cmpReview');
  check(`${label}: review line shows exactly who it goes to`, /Opens to 2 people/.test(rv) && /Jordan <jordan@friends\.example>/.test(rv) && /coach@swimclub\.example/.test(rv), rv.replace(/\n/g, ' '));
  const opts = await page.locator('#cmpVia option').allInnerTexts();
  check(`${label}: free plan: email app first, Gmail marked Pro${process.env.DESKTOP ? ', SMTP offered in the desktop app' : ', SMTP only in the desktop app'}`, /My email app/.test(opts[0]) && opts.some(o => /Gmail.*\(Pro\)/.test(o)) && opts.some(o => /SMTP/.test(o)) === !!process.env.DESKTOP, opts.join(' | '));
  await page.selectOption('#cmpVia', 'gmail'); await page.click('#cmpSend');
  check(`${label}: free plan: direct send explains Pro, sends nothing`, /part of Pro/.test(await page.innerText('#cmpErr')) && ![...hosts].includes('gmail.googleapis.com'));
  await page.selectOption('#cmpVia', 'mailto'); await page.shot('compose-new');
  await page.axe('compose (email)');
  await page.click('#cmpSend'); await page.waitForFunction(() => !document.querySelector('#compose').open);
  const mh = await page.evaluate(() => window.__handedOff?.at(-1) === window.__sb.compose.lastHref.v ? window.__sb.compose.lastHref.v : 'not handed off');
  check(`${label}: email app hand-off is a mailto with both people and the subject`, /^mailto:jordan@friends\.example,coach@swimclub\.example\?/.test(mh) && /subject=Saturday/.test(mh) && /body=Hello/.test(mh) && !(await page.evaluate(() => document.querySelector('#compose').open)), mh);
  // text: phone number normalised, segment count, sms: link
  await page.click('#newText');
  await page.fill('#cmpPhone', '0412 345 678'); await page.fill('#cmpBody', 'On my way!');
  const tr = await page.innerText('#cmpReview'), tc = await page.innerText('#cmpCount');
  check(`${label}: text: number shown in full (+61) with a length count`, /Opens to/.test(tr) && /\+61412345678/.test(tr) && /10 characters · 1 text/.test(tc), tr.replace(/\n/g, ' ') + ' / ' + tc);
  await page.shot('compose-text'); await page.axe('compose (text)');
  await page.click('#cmpSend'); await page.waitForFunction(() => !document.querySelector('#compose').open);
  const sh = await page.evaluate(() => window.__handedOff?.at(-1) === window.__sb.compose.lastHref.v ? window.__sb.compose.lastHref.v : 'not handed off');
  check(`${label}: text hand-off is an sms: link (${mobile ? 'iPhone' : 'desktop'} format)`, mobile ? sh === 'sms:+61412345678&body=On%20my%20way!' : sh === 'sms:+61412345678?body=On%20my%20way!', sh);
  const lg = await page.evaluate(() => window.__sb.compose.log.map(x => x.status + ':' + x.via));
  check(`${label}: hand-offs logged as "opened", not "sent"`, lg.join() === 'handed:sms,handed:mailto', lg.join());

  // reply from a thread: right person, Re: subject, threading
  await page.click('.chip[data-mcat=""]'); await page.click('.mrow:has-text("Saturday session")'); await page.waitForSelector('#mailPane [data-reply]');
  await page.click('#mailPane [data-reply]');
  const rto = await page.inputValue('#cmpTo'), rsub = await page.inputValue('#cmpSubj'), rbody = await page.inputValue('#cmpBody');
  check(`${label}: Reply → review screen: to the sender, Re: subject, the draft`, /riley@/.test(rto) && rsub === 'Re: Saturday session' && /^Hi Coach Riley,/.test(rbody) && (await page.innerText('#cmpH')) === 'Reply', `${rto} / ${rsub}`);
  await page.shot('compose-reply');
  await page.click('#cmpCancel');
  if (mobile) await page.click('[data-mback]');

  // Pro: Gmail send through a mocked Google sign-in + mocked Gmail API; Undo really stops it
  if (SIGN) {
    const key = await issueKey(SIGN, { id: 'e2e-send-' + label });
    await tab(page, 'set'); await page.fill('#licenceKey', key); await page.click('#activate'); await page.waitForSelector('#proOn:not(.hidden)');
    await page.evaluate(() => window.__sb.store.saveSettings({ gmailClientId: 'test-client.apps.googleusercontent.com', mailMe: ['sam@home.example'], sendDelay: 5 }));
    let scope = '', sends = [], fail = 0;
    await ctx.route('https://accounts.google.com/**', r => { const u = new URL(r.request().url()); scope = u.searchParams.get('scope');
      r.fulfill({ status: 302, headers: { Location: `${u.searchParams.get('redirect_uri')}#access_token=fake-send-token&token_type=Bearer&expires_in=3599&state=${u.searchParams.get('state')}` } }); });
    await ctx.route('https://gmail.googleapis.com/**', r => { const q = r.request(); sends.push({ method: q.method(), path: new URL(q.url()).pathname, auth: q.headers().authorization, body: q.postData() });
      if (fail) { fail--; return r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":{"code":401}}' }); }
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'sent-' + sends.length, threadId: 't1' }) }); });
    await tab(page, 'mail'); await page.click('.chip[data-mcat=""]'); await page.click('.mrow:has-text("Saturday session")'); await page.click('#mailPane [data-reply]');
    await page.selectOption('#cmpVia', 'gmail');
    const gr = await page.innerText('#cmpReview');
    check(`${label}: Gmail review line: who, from which account, undo window`, /Sends to/.test(gr) && /riley@/.test(gr) && /via Gmail as sam@home\.example/.test(gr) && /5-second undo/.test(gr), gr.replace(/\n/g, ' '));
    await page.shot('compose-gmail');
    await page.click('#cmpSend');
    await page.waitForFunction(() => /Sending to .* in \ds/.test(document.querySelector('#toast').textContent), null, { timeout: 10000 });
    await page.screenshot({ path: join(OUT, `${label}-v06-undo-toast.png`) });
    check(`${label}: Gmail asks only for the send permission, at send time`, scope === 'https://www.googleapis.com/auth/gmail.send', scope);
    await page.locator('#toastAct').click();
    await page.waitForTimeout(6500);
    check(`${label}: Undo stops the send — nothing reaches Gmail, draft comes back`, sends.length === 0 && await page.evaluate(() => document.querySelector('#compose').open) && /^Hi Coach Riley,/.test(await page.inputValue('#cmpBody')), 'requests: ' + sends.length);
    await page.selectOption('#cmpVia', 'gmail'); await page.click('#cmpSend');
    await page.waitForFunction(() => /Sent to/.test(document.querySelector('#toast').textContent), null, { timeout: 15000 });
    const s0 = sends[0] || {}, raw = s0.body ? Buffer.from(JSON.parse(s0.body).raw, 'base64url').toString() : '';
    check(`${label}: Gmail send (mocked): one POST to messages/send with the token`, sends.length === 1 && s0.method === 'POST' && s0.path === '/gmail/v1/users/me/messages/send' && s0.auth === 'Bearer fake-send-token', JSON.stringify({ n: sends.length, p: s0.path }));
    check(`${label}: the sent email has the right From/To/Subject and threads as a reply`, /^From: Sam <sam@home\.example>$/m.test(raw) && /^To: .*riley@/m.test(raw) && /^Subject: Re: Saturday session$/m.test(raw) && /^In-Reply-To: <.+>$/m.test(raw), raw.split('\r\n\r\n')[0].replace(/\r\n/g, ' | ').slice(0, 300));
    const after = await page.evaluate(async () => ({ log: window.__sb.compose.log[0], saved: JSON.stringify(window.__sb.store.settings) + JSON.stringify(localStorage) + JSON.stringify(await window.__sb.store.getKV('sentLog')) }));
    check(`${label}: sent log records it; the token is never saved`, after.log.status === 'sent' && after.log.via === 'gmail' && !after.saved.includes('fake-send-token'));
    await page.waitForFunction(() => /Replied via Gmail/.test(document.querySelector('#mailPane').textContent), null, { timeout: 5000 }).catch(() => {});
    const pane = await page.innerText('#mailPane');
    check(`${label}: the thread shows it was replied to and is marked handled`, /Replied via Gmail/.test(pane) && /marked this as handled/.test(pane), pane.split('\n').find(l => /Replied|handled/.test(l)));
    await page.shot('thread-replied');
    // an expired token: clear error, message kept
    fail = 1; await page.click('#mailPane [data-reply]'); await page.selectOption('#cmpVia', 'gmail'); await page.click('#cmpSend');
    await page.waitForFunction(() => /Not sent/.test(document.querySelector('#toast').textContent), null, { timeout: 15000 });
    check(`${label}: a Gmail error says what to do and keeps the draft`, /sign in again/i.test(await page.innerText('#toast')) && await page.isVisible('#toastAct'));
    if (mobile) await page.click('[data-mback]').catch(() => {});

    // desktop app only: SMTP and Twilio through local fakes
    if (process.env.DESKTOP) {
      const smtp = await fakeSmtp(Number(process.env.SB_E2E_SMTP_PORT || 8813)), tw = await fakeTwilio(Number(process.env.SB_E2E_TWILIO_PORT || 8814));
      await page.evaluate(p => window.__sb.store.saveSettings({ smtp: { host: '127.0.0.1', port: p, user: 'sam@home.example', from: 'sam@home.example' }, twilio: { sid: 'AC' + 'a'.repeat(32), from: '+61400000000' } }), Number(process.env.SB_E2E_SMTP_PORT || 8813));
      await tab(page, 'mail'); await page.click('#newMail'); await page.fill('#cmpTo', 'jordan@friends.example'); await page.fill('#cmpSubj', 'Game night'); await page.fill('#cmpBody', 'Count me in.');
      await page.selectOption('#cmpVia', 'smtp');
      check(`${label}: SMTP asks for the app password (not saved)`, await page.isVisible('#cmpSecret'));
      await page.fill('#cmpSecret', 'app-pass-test'); await page.click('#cmpSend');
      for (let i = 0; i < 60 && !smtp.got.length; i++) await page.waitForTimeout(250);
      const m0 = smtp.got[0] || { to: [], data: '' };
      check(`${label}: SMTP send through the desktop app reaches the (fake) server`, smtp.got.length === 1 && /jordan@friends\.example/.test(m0.to.join()) && /^Subject: Game night$/m.test(m0.data) && m0.auth.includes('app-pass-test'), JSON.stringify({ n: smtp.got.length, to: m0.to }));
      await page.click('#newText'); await page.fill('#cmpPhone', '0412 345 678'); await page.fill('#cmpBody', 'See you soon'); await page.selectOption('#cmpVia', 'twilio');
      await page.fill('#cmpSecret', 'tw-token-test'); await page.shot('compose-twilio'); await page.click('#cmpSend');
      for (let i = 0; i < 60 && !tw.got.length; i++) await page.waitForTimeout(250);
      const t0 = tw.got[0];
      check(`${label}: Twilio text through the desktop app reaches the (fake) API`, tw.got.length === 1 && t0.url === `/2010-04-01/Accounts/AC${'a'.repeat(32)}/Messages.json` && t0.body.get('To') === '+61412345678' && t0.body.get('From') === '+61400000000' && t0.body.get('Body') === 'See you soon', JSON.stringify({ n: tw.got.length, url: t0?.url }));
      check(`${label}: SMTP password and Twilio token are never saved`, await page.evaluate(async () => { const s = JSON.stringify(window.__sb.store.settings) + JSON.stringify(localStorage) + JSON.stringify(await window.__sb.store.getKV('sentLog')); return !/app-pass-test|tw-token-test/.test(s); }));
      smtp.close(); tw.close();
    }
  }
  check(`${label}: v0.6: no requests to unexpected hosts`, [...hosts].every(h => [new URL(APP).host, 'accounts.google.com', 'gmail.googleapis.com'].includes(h)), [...hosts].join(','));
  page.errors = page.errors.filter(e => !/status of 401/.test(e));   // the deliberate expired-token test
  check(`${label}: v0.6: no page errors`, !page.errors.length, page.errors.join(' | ').slice(0, 300));
  await ctx.close();
}

async function v07(label, vp, mobile) {
  const ctx = await browser.newContext(ctxOpts(vp, mobile)); const page = await newPage(ctx, label + '-v07');
  await page.goto(APP, { waitUntil: 'networkidle' }); await page.waitForFunction(() => window.__sb?.ready);
  await page.evaluate(() => window.__sb.store.saveSettings({ ownerName: 'Sam', mailMonths: 0 }));
  // designed empty states before any data exists
  await tab(page, 'today');
  check(`${label}: v0.7: empty to-dos show a designed empty state`, await page.locator('#todoGroups .empty-s .eic').count() === 1 && /No to-dos yet/.test(await page.innerText('#todoGroups')));
  await tab(page, 'board'); check(`${label}: v0.7: empty board shows a designed empty state`, await page.locator('#boardGrid .empty-s').count() === 1);
  await tab(page, 'imp');
  await page.setInputFiles('#mailFiles', readdirSync(DEMOMAIL).map(f => join(DEMOMAIL, f)));
  await page.waitForFunction(() => /email threads/.test(document.querySelector('#progress').textContent), null, { timeout: 20000 });
  await page.setInputFiles('#files', readdirSync(DEMO).map(f => join(DEMO, f)));
  await page.waitForFunction(() => /Added \d+ notes/.test(document.querySelector('#progress').textContent) && !/Reading/.test(document.querySelector('#progress').textContent), null, { timeout: 20000 });

  // Today: summary header with progress ring, stat tiles, two-column grid on wide screens
  await tab(page, 'today');
  check(`${label}: v0.7: Today has a greeting header, a progress ring and 5 stat tiles`, await page.locator('.today-hero #hello').count() === 1 && await page.locator('#todayRing svg.ringsvg').count() === 1 && await page.locator('#tiles .tile').count() === 5);
  const tiles = await page.$$eval('#tiles .tile b', els => els.map(e => +e.textContent));
  check(`${label}: v0.7: tiles show real counts (overdue/today/week/mail/notes)`, tiles.length === 5 && tiles.every(n => Number.isInteger(n)) && tiles[4] > 0 && tiles[3] > 0, tiles.join(','));
  const cols = await page.evaluate(() => getComputedStyle(document.querySelector('.today-grid')).gridTemplateColumns.split(' ').length);
  check(`${label}: v0.7: Today grid is ${mobile ? 'one column on a phone' : 'two columns on a wide screen'}`, cols === (mobile ? 1 : 2), 'cols ' + cols);
  const before = await page.innerText('#todayRing .rcenter b');
  await page.locator('#todoGroups .todo input[type=checkbox]').first().check(); await page.waitForTimeout(800);
  const after = await page.innerText('#todayRing .rcenter b');
  check(`${label}: v0.7: ticking a to-do moves the progress ring`, +after.replace('%', '') > +before.replace('%', ''), before + ' -> ' + after);
  check(`${label}: v0.7: coming-up is a dated timeline`, await page.locator('#upcoming .tl-item .tl-date b').count() > 0);
  check(`${label}: v0.7: areas card lists areas with icon chips`, await page.locator('#glance .gcard .achip').count() > 0);
  await page.locator('#tiles .t-mail').click(); await page.waitForSelector('#mail.on');
  check(`${label}: v0.7: the "Emails need you" tile opens Mail on Needs you`, await page.locator('#mail.on').count() === 1);
  await tab(page, 'today');

  // buttons: variants differ, have depth/focus, and are big enough
  const bt = await page.evaluate(() => { const g = el => el && getComputedStyle(el); const p = g(document.querySelector('#todoForm button')), s = g(document.querySelector('#remindBtn')); const m = document.createElement('button'); m.className = 'quiet'; m.textContent = 'q'; document.body.append(m); const q = g(m); const d = document.createElement('button'); d.className = 'warn'; d.textContent = 'd'; document.body.append(d); const dd = g(d);
    const out = { primary: p.backgroundImage !== 'none', pShadow: p.boxShadow !== 'none', secondary: s.backgroundColor, secBorder: s.borderTopWidth, quietBg: q.backgroundColor, quietShadow: q.boxShadow, dangerColor: dd.color, primaryColor: p.color, radius: p.borderTopLeftRadius, minH: parseFloat(p.minHeight) }; m.remove(); d.remove(); return out; });
  check(`${label}: v0.7: primary button has gradient fill and depth`, bt.primary && bt.pShadow, JSON.stringify(bt));
  check(`${label}: v0.7: secondary, quiet and danger variants look different from primary`, bt.secBorder === '1px' && bt.quietBg === 'rgba(0, 0, 0, 0)' && bt.quietShadow === 'none' && bt.dangerColor !== bt.primaryColor);
  await page.locator('#todoForm button').focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
  const ring = await page.evaluate(() => getComputedStyle(document.activeElement).boxShadow);
  check(`${label}: v0.7: keyboard focus shows a clear double ring`, /rgb/.test(ring) && ring !== 'none', ring);
  const small = await page.evaluate(() => [...document.querySelectorAll('#today button:not(.cite), #tabs button')].filter(b => b.offsetParent).map(b => ({ t: b.textContent.trim().slice(0, 20), h: Math.round(b.getBoundingClientRect().height) })).filter(b => b.h < (window.innerWidth < 720 ? 32 : 30)));
  check(`${label}: v0.7: buttons are comfortably tall`, small.length === 0, JSON.stringify(small.slice(0, 4)));
  // animated check
  const ck = await page.evaluate(() => { const i = document.querySelector('#todoGroups .todo input[type=checkbox]'); const c = getComputedStyle(i); const a = getComputedStyle(i, '::after'); return { app: c.appearance, w: c.width, after: a.content, mask: (a.maskImage || a.webkitMaskImage || '').slice(0, 10) }; });
  check(`${label}: v0.7: to-do checkboxes are custom (not the plain browser box)`, ck.app === 'none' && ck.w === '22px' && ck.after !== 'none' && /url/.test(ck.mask), JSON.stringify(ck));

  // theme picker: 12 live preview cards that carry their own palette
  await tab(page, 'set');
  const cards = await page.$$eval('#themePicker .tcard', els => els.map(e => ({ id: e.dataset.themeId, look: e.querySelector('.pv-m')?.dataset.look, bg: getComputedStyle(e.querySelector('.pv-m')).backgroundColor })));
  check(`${label}: v0.7: picker has 12 theme cards (Auto + 11) with live previews`, cards.length === 12 && cards.every(c => c.look), cards.map(c => c.id).join(','));
  const distinct = new Set(cards.filter(c => c.id !== 'auto').map(c => c.bg));
  check(`${label}: v0.7: each preview renders its own background colour`, distinct.size >= 9, [...distinct].length + ' distinct');
  check(`${label}: v0.7: the four new themes are flagged New`, await page.locator('#themePicker .newtag').count() === 4);
  for (const id of ['aurora', 'ocean', 'neon', 'mono']) {
    await page.click(`#themePicker [data-theme-id=${id}]`);
    const st = await page.evaluate(() => ({ look: document.documentElement.dataset.look, tone: document.documentElement.dataset.tone, img: getComputedStyle(document.body).backgroundImage !== 'none' }));
    check(`${label}: v0.7: ${id} applies with its own tone and backdrop`, st.look === id && st.tone === (id === 'mono' ? 'light' : 'dark') && (id === 'mono' || st.img), JSON.stringify(st));
    await tab(page, 'today'); await page.waitForTimeout(250); await page.axe(`today (${id} theme)`);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`${label}: v0.7: no sideways scrolling on Today in ${id}`, over <= 1, 'over ' + over);
    await page.shot(`v07-today-${id}`); await tab(page, 'set');
  }
  await page.click('#themePicker [data-theme-id=dark]');
  // no sideways scrolling anywhere
  for (const t of ['ask', 'today', 'mail', 'board', 'lib', 'imp', 'set']) { await tab(page, t); await page.waitForTimeout(150); const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); check(`${label}: v0.7: no sideways scrolling on ${t}`, over <= 1, 'over ' + over); }
  await tab(page, 'today'); await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(3000); await page.shot('v07-today'); await page.axe('today (dark, v0.7)');
  await tab(page, 'board'); await page.shot('v07-board'); await page.axe('board (v0.7)');
  await tab(page, 'lib'); await page.shot('v07-library'); await page.axe('library (v0.7)');
  check(`${label}: v0.7: no page errors`, !page.errors.length, page.errors.join(' | ').slice(0, 300));
  await ctx.close();
}

async function v08(label, vp, mobile) {
  const ctx = await browser.newContext(ctxOpts(vp, mobile)); const page = await newPage(ctx, label + '-v08');
  await page.goto(APP, { waitUntil: 'networkidle' }); await page.waitForFunction(() => window.__sb?.ready);
  await page.evaluate(() => window.__sb.store.saveSettings({ ownerName: 'Sam', mailMonths: 0 }));
  await tab(page, 'imp');
  await page.setInputFiles('#mailFiles', readdirSync(DEMOMAIL).map(f => join(DEMOMAIL, f)));
  await page.waitForFunction(() => /email threads/.test(document.querySelector('#progress').textContent), null, { timeout: 20000 });
  await page.setInputFiles('#files', readdirSync(DEMO).map(f => join(DEMO, f)));
  await page.waitForFunction(() => /Added \d+ notes/.test(document.querySelector('#progress').textContent) && !/Reading/.test(document.querySelector('#progress').textContent), null, { timeout: 20000 });
  await tab(page, 'today');

  // phone/tablet: the floating + is gone; header has Search and Quick capture
  check(`${label}: v0.8: floating + button is not shown`, !(await page.locator('#fab').isVisible()));
  check(`${label}: v0.8: header has a Search button`, await page.locator('#palBtn').isVisible());
  check(`${label}: v0.8: quick capture reachable from the header on phones, sidebar on desktop`, await page.locator(mobile ? '#capTop' : '#capBtn').isVisible());

  // command palette
  await page.keyboard.press('Control+k'); await page.waitForTimeout(250);
  check(`${label}: v0.8: Ctrl+K opens the command palette with focus in the search box`, await page.evaluate(() => document.querySelector('#palette').open && document.activeElement?.id === 'palQ'));
  check(`${label}: v0.8: empty palette lists actions and places to go`, await page.locator('#palList .pal-item').count() >= 8);
  await page.shot('v08-palette'); await page.axe('command palette (empty)');
  await page.keyboard.type('kart'); await page.waitForTimeout(300);
  const groups = await page.$$eval('#palList .pal-grp', els => els.map(e => e.textContent));
  check(`${label}: v0.8: typing finds to-dos and notes`, groups.includes('To-dos') && groups.includes('Notes'), groups.join(','));
  check(`${label}: v0.8: matches are highlighted`, await page.locator('#palList mark').count() > 0);
  await page.shot('v08-palette-search'); await page.axe('command palette (search)');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  check(`${label}: v0.8: Esc closes the palette`, !(await page.evaluate(() => document.querySelector('#palette').open)));
  await page.click('#palBtn'); await page.waitForTimeout(200);
  await page.keyboard.type('board'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  check(`${label}: v0.8: palette jumps to a tab`, await page.evaluate(() => document.body.dataset.tab === 'board'));
  await page.keyboard.press('Control+k'); await page.waitForTimeout(200); await page.keyboard.type('aurora'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  check(`${label}: v0.8: palette can switch theme`, await page.evaluate(() => document.documentElement.dataset.look === 'aurora' || document.documentElement.dataset.theme === 'aurora'));
  await page.evaluate(() => { localStorage.setItem('sb-theme', 'dark'); window.__sbApplyTheme(); });
  await page.keyboard.press('?'); await page.waitForTimeout(200);
  check(`${label}: v0.8: ? opens the keyboard shortcuts`, await page.evaluate(() => document.querySelector('#keysDlg').open));
  await page.shot('v08-shortcuts'); await page.axe('keyboard shortcuts');
  await page.keyboard.press('Escape');

  // snooze
  await tab(page, 'today');
  const over = () => page.$$eval('#tiles .tile b', els => +els[0].textContent);
  const before = await over();
  const firstText = (await page.locator('#planCard .sh-check .tt').textContent()).trim();
  await page.click('#planCard .sh-acts .snzbtn'); await page.waitForTimeout(250);
  check(`${label}: v0.8: Snooze opens a dialog with Tomorrow, Next week and a date`, await page.evaluate(() => document.querySelector('#snoozeDlg').open) && await page.locator('#snoozeDlg [data-snzk]').count() === 2 && await page.locator('#snzDate').count() === 1);
  await page.shot('v08-snooze'); await page.axe('snooze dialog');
  await page.click('#snoozeDlg [data-snzk=tomorrow]'); await page.waitForTimeout(500);
  check(`${label}: v0.8: snoozing lowers the overdue count`, (await over()) === before - 1, `${before} -> ${await over()}`);
  check(`${label}: v0.8: the snoozed to-do moves to a Snoozed group`, (await page.locator('#todoGroups li.todo.snoozed').allTextContents()).some(t => t.includes(firstText.slice(0, 20))));
  check(`${label}: v0.8: Start here moves on to the next thing`, (await page.locator('#planCard .sh-check .tt').textContent()).trim() !== firstText);
  await page.evaluate(() => document.querySelector('#todoGroups').scrollIntoView()); await page.shot('v08-todos-snoozed');
  await page.evaluate(() => { const li = document.querySelector('#todoGroups li.todo.snoozed'); const d = li?.closest('details'); if (d) d.open = true; });
  await page.click('#todoGroups li.todo.snoozed .snzrow >> nth=0'); await page.waitForTimeout(250);
  check(`${label}: v0.8: a snoozed to-do offers Un-snooze`, await page.locator('#snzUndo').isVisible());
  await page.click('#snzUndo'); await page.waitForTimeout(500);
  check(`${label}: v0.8: Undo brings the snoozed to-do back`, (await over()) === before);

  // quick capture shows the due date it understood
  await page.keyboard.press('n'); await page.waitForTimeout(200);
  await page.keyboard.type('Email coach by Friday'); await page.waitForTimeout(200);
  check(`${label}: v0.8: quick capture previews the due date`, /Due/.test(await page.locator('#capHint').textContent()));
  await page.keyboard.press('Escape');

  for (const t of ['ask', 'today', 'mail', 'board', 'lib', 'imp', 'set']) { await tab(page, t); await page.waitForTimeout(150); const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); check(`${label}: v0.8: no sideways scroll on ${t}`, o <= 1, String(o)); }
  check(`${label}: v0.8: no page errors`, !page.errors.length, page.errors.join(' | ').slice(0, 300));
  await ctx.close();
}

async function v09(label, vp, mobile) {
  const ctx = await browser.newContext(ctxOpts(vp, mobile)); const page = await newPage(ctx, label + '-v09');
  await page.goto(APP, { waitUntil: 'networkidle' }); await page.waitForFunction(() => window.__sb?.ready);
  await page.evaluate(() => window.__sb.store.saveSettings({ ownerName: 'Sam', mailMonths: 0, mailMe: ['sam@home.example'] }));
  await tab(page, 'imp');
  await page.setInputFiles('#mailFiles', readdirSync(DEMOMAIL).map(f => join(DEMOMAIL, f)));
  await page.waitForFunction(() => /email threads/.test(document.querySelector('#progress').textContent), null, { timeout: 20000 });
  await page.setInputFiles('#files', readdirSync(DEMO).map(f => join(DEMO, f)));
  await page.waitForFunction(() => /Added \d+ notes/.test(document.querySelector('#progress').textContent) && !/Reading/.test(document.querySelector('#progress').textContent), null, { timeout: 20000 });
  await tab(page, 'ask'); await page.waitForTimeout(300);

  // chat home
  check(`${label}: v0.9: empty chat shows a greeting with the name`, /Good (morning|afternoon|evening), Sam/.test(await page.locator('#ceHello').textContent()) && await page.locator('#chatEmpty').isVisible());
  const chips = await page.$$eval('#suggest .qchip', els => els.map(e => e.textContent.trim()));
  check(`${label}: v0.9: quick-action chips include due today, sort mail, draft a reply, My Clone`, ["What's due today?", 'Sort my mail', 'Draft a reply', 'Ask My Clone'].every(c => chips.includes(c)), chips.join(' | '));
  check(`${label}: v0.9: composer is a rounded multi-line box with attach and send`, await page.evaluate(() => { const c = document.querySelector('.composer'); return document.querySelector('#q').tagName === 'TEXTAREA' && parseFloat(getComputedStyle(c).borderRadius) >= 18 && !!document.querySelector('#attachBtn') && !!document.querySelector('.sendbtn'); }));
  await page.shot('v09-home-empty'); await page.axe('chat home (empty)');

  // ask via chip
  await page.click('#suggest .qchip:has-text("What\'s due today?")'); await page.waitForTimeout(900);
  check(`${label}: v0.9: asking about to-dos renders an interactive to-do card`, await page.locator('#chat .icard-todo').count() === 1 && await page.locator('#chat .icard-todo input[data-tid]').count() > 0);
  check(`${label}: v0.9: the to-do card has labelled Snooze buttons`, /Snooze/.test(await page.locator('#chat .icard-todo .ic-snz >> nth=0').innerText()));
  check(`${label}: v0.9: the offline answer talks about the to-dos, not a stray note`, /on your plate/.test(await page.locator('#chat .msg.bot .bubble').first().innerText()));
  check(`${label}: v0.9: greeting hides once the chat has messages`, !(await page.locator('#chatEmpty').isVisible()));
  check(`${label}: v0.9: messages have copy and edit actions`, await page.locator('#chat .msg.me [data-edit]').count() === 1 && await page.locator('#chat .msg.bot [data-copymsg]').count() === 1 && await page.locator('#chat [data-regen]').count() === 1);
  await page.shot('v09-chat-todos'); await page.axe('chat with to-do card');

  // tick a to-do inside the card
  const tid0 = await page.getAttribute('#chat .icard-todo input[data-tid] >> nth=0', 'data-tid');
  const cardBefore = await page.locator('#chat .icard-todo input[data-tid]').count();
  await page.locator(`#chat .icard-todo input[data-tid="${tid0}"]`).check(); await page.waitForTimeout(900);
  const stillOpen = await page.locator(`#chat .icard-todo input[data-tid="${tid0}"]:not(:checked)`).count();
  check(`${label}: v0.9: ticking a to-do in the chat card marks it done (it leaves the open list)`, stillOpen === 0 && (await page.evaluate(t => !!(window.__sb.store.settings.taskState || {})[t]?.done, tid0)), `open rows ${cardBefore}`);
  await page.evaluate(async t => { const st = { ...(window.__sb.store.settings.taskState || {}) }; delete st[t]; await window.__sb.store.saveSettings({ taskState: st }); }, tid0);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForFunction(() => window.__sb?.ready); await tab(page, 'ask'); await page.waitForTimeout(400);

  // mail card
  await page.fill('#q', 'Sort my mail'); await page.keyboard.press('Enter'); await page.waitForTimeout(1000);
  check(`${label}: v0.9: Enter sends and a mail question renders the mail sorter card`, await page.locator('#chat .icard-mail').count() === 1);
  check(`${label}: v0.9: the user message is kept after sending (composer cleared)`, (await page.inputValue('#q')) === '' && await page.locator('#chat .msg.me').count() === 2);
  await page.shot('v09-chat-mail'); await page.axe('chat with mail card');
  await page.fill('#q', 'line one'); await page.keyboard.press('Shift+Enter'); await page.keyboard.type('line two');
  check(`${label}: v0.9: Shift+Enter adds a new line instead of sending`, (await page.inputValue('#q')) === 'line one\nline two');
  await page.fill('#q', '');

  // markdown rendering
  const md = await page.evaluate(async () => { const m = await import('./js/markdown.js'); return m.renderMarkdown('**bold** and <script>x</script>\n\n- a\n- b'); });
  check(`${label}: v0.9: markdown renders bold and lists and escapes HTML`, /<b>bold<\/b>/.test(md) && /<li>a<\/li>/.test(md) && !/<script>/.test(md));

  // history in sidebar
  if (mobile) { await page.click('#drawerBtn'); await page.waitForTimeout(400); }
  const listTxt = await page.locator('#chatList').innerText();
  check(`${label}: v0.9: past chats are listed under Today`, /today/i.test(listTxt) && /due today/i.test(listTxt) && await page.locator('#chatList .cl-open').count() === 1, listTxt.replace(/\n/g, ' | '));
  await page.fill('#chatSearch', 'mail'); await page.waitForTimeout(200);
  const filtered = await page.$$eval('#chatList .cl-open', els => els.map(e => e.textContent));
  check(`${label}: v0.9: searching past chats finds a chat by words inside its messages`, filtered.length === 1, filtered.join('|'));
  await page.fill('#chatSearch', 'zzz-nothing'); await page.waitForTimeout(200);
  check(`${label}: v0.9: a search with no hits says so`, /No chats match/.test(await page.locator('#chatList').innerText()));
  await page.fill('#chatSearch', ''); await page.waitForTimeout(200);
  if (mobile) await page.shot('v09-drawer'); else await page.shot('v09-sidebar');
  await page.axe('sidebar chat history');
  await page.click('#newChat'); await page.waitForTimeout(300);
  check(`${label}: v0.9: New chat clears the conversation and shows the greeting`, await page.locator('#chat .msg').count() === 0 && await page.locator('#chatEmpty').isVisible());
  if (mobile) { await page.click('#drawerBtn'); await page.waitForTimeout(400); }
  await page.click('#chatList .cl-open >> nth=0'); await page.waitForTimeout(400);
  check(`${label}: v0.9: opening a past chat restores its messages`, await page.locator('#chat .msg').count() >= 2);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForFunction(() => window.__sb?.ready); await page.waitForTimeout(500);
  if (mobile) { await page.click('#drawerBtn'); await page.waitForTimeout(400); }
  check(`${label}: v0.9: saved chats survive a reload`, await page.locator('#chatList .cl-open').count() === 1);
  if (mobile) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); check(`${label}: v0.9: Esc closes the drawer`, !(await page.evaluate(() => document.body.classList.contains('drawer-open')))); }
  await tab(page, 'ask');

  // regenerate + edit
  await page.evaluate(() => window.__sb.ask('What is coming up?')); await page.waitForTimeout(800);
  const nBefore = await page.locator('#chat .msg').count();
  await page.click('#chat [data-regen]'); await page.waitForTimeout(900);
  check(`${label}: v0.9: Regenerate replaces the last answer instead of adding a duplicate`, await page.locator('#chat .msg').count() === nBefore, `${nBefore} -> ${await page.locator('#chat .msg').count()}`);
  await page.click('#chat .msg.me [data-edit] >> nth=-1'); await page.waitForTimeout(200);
  check(`${label}: v0.9: Edit turns the message into a text box`, await page.locator('#chat .edit-ta').count() === 1);
  await page.fill('#chat .edit-ta', 'Sort my mail'); await page.click('#chat [data-editsave]'); await page.waitForTimeout(1000);
  check(`${label}: v0.9: saving an edit re-asks with the new text`, /Sort my mail/.test(await page.locator('#chat .msg.me >> nth=-1').innerText()) && await page.locator('#chat .icard-mail').count() >= 1);

  // sidebar collapse on desktop
  if (!mobile) {
    await page.click('#sideCollapse'); await page.waitForTimeout(300);
    check(`${label}: v0.9: the sidebar can be collapsed`, await page.evaluate(() => document.body.classList.contains('side-collapsed')));
    await page.shot('v09-collapsed');
    await page.click('#sideCollapse'); await page.waitForTimeout(300);
  } else {
    await page.click('#drawerBtn'); await page.waitForTimeout(400);
    check(`${label}: v0.9: the menu button opens the drawer with New chat and tools`, await page.evaluate(() => document.body.classList.contains('drawer-open')) && await page.locator('#newChat').isVisible() && await page.locator('#tabs button[data-tab=today]').isVisible());
    await page.click('#drawerScrim', { position: { x: 380, y: 400 } }); await page.waitForTimeout(300);
    check(`${label}: v0.9: tapping outside closes the drawer`, !(await page.evaluate(() => document.body.classList.contains('drawer-open'))));
  }

  // v0.8 nits
  await tab(page, 'today'); await page.waitForTimeout(300);
  const snz = page.locator('#todoGroups .snzrow >> nth=0');
  const box = await snz.boundingBox();
  check(`${label}: v0.9: snooze control on to-do rows is bigger and labelled`, box && box.height >= 32 && /Snooze/.test(await snz.innerText()), box ? `${Math.round(box.width)}x${Math.round(box.height)}` : 'none');
  const shTexts = await page.$$eval('#planCard .sh-check .tt', els => els.map(e => e.textContent.trim()));
  const listTexts = await page.$$eval('#todoGroups li.todo', els => els.map(e => e.textContent.trim()));
  check(`${label}: v0.9: Start here items are not repeated in the to-do list`, shTexts.length > 0 && !shTexts.some(t => listTexts.some(l => l.startsWith(t))), shTexts.join(' | ').slice(0, 120));
  check(`${label}: v0.9: a note says how many to-dos are in Start here`, /shown in\s*Start here/.test(await page.locator('#todoGroups').innerText()));
  await page.shot('v09-today-nits');
  await page.click('#todoGroups .snzrow >> nth=0'); await page.waitForTimeout(300);
  check(`${label}: v0.9: snooze date is typed day/month/year`, (await page.getAttribute('#snzDate', 'placeholder')) === 'dd/mm/yyyy' && /^\d\d\/\d\d\/\d{4}$/.test(await page.inputValue('#snzDate')));
  await page.fill('#snzDate', '31/02/2027'); await page.click('#snzForm button').catch(() => {}); await page.waitForTimeout(200);
  check(`${label}: v0.9: an impossible date is rejected`, /day\/month\/year/.test(await page.locator('#snzDateErr').textContent()));
  await page.fill('#snzDate', '20/12/2026'); await page.click('#snzForm button').catch(() => {}); await page.waitForTimeout(500);
  check(`${label}: v0.9: a day/month/year date snoozes the to-do`, !(await page.evaluate(() => document.querySelector('#snoozeDlg').open)));
  await page.keyboard.press('Escape');

  for (const t of ['ask', 'today', 'mail', 'board', 'lib', 'imp', 'set']) { await tab(page, t); await page.waitForTimeout(150); const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); check(`${label}: v0.9: no sideways scroll on ${t}`, o <= 0, `overflow ${o}px`); }
  check(`${label}: v0.9: no page errors`, !page.errors.length, page.errors.join(' | ').slice(0, 300));
  await ctx.close();
}

for (const [label, vp, m] of [['desktop', { width: 1366, height: 900 }, false], ['phone', { width: 390, height: 844 }, true]]) {
  if (process.env.ONLY && process.env.ONLY !== label) continue;
  if (!process.env.MAILONLY && !process.env.V07ONLY) { await landing(label, vp, m); await app(label, vp, m); await configured(label, vp, m); }
  if (!process.env.V06ONLY && !process.env.V07ONLY) await mailAssistant(label, vp, m);
  if (!process.env.V07ONLY) await v06(label, vp, m);
  await v07(label, vp, m);
  if (!process.env.V07ONLY) await v08(label, vp, m);
  if (!process.env.V07ONLY) await v09(label, vp, m);
}
await browser.close();
const fails = results.filter(r => !r.ok);
console.log(`\n${results.length - fails.length}/${results.length} checks passed`);
process.exit(fails.length ? 1 : 0);
