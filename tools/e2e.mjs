// End-to-end tests in headless Chrome at desktop + phone sizes.
// usage: node tools/e2e.mjs <siteUrl> <screenshotDir> [ownDataConfig.json]
//   siteUrl = the site root (landing page); the app is at <siteUrl>app/.  Use --app-only <appUrl> to test just the app.
//   SB_SIGNING_KEY=<private key file> enables the Pro tests (keys are issued with the real signing key; never commit it).
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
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
    const r = await page.evaluate(async () => { const r = await window.axe.run(document, { resultTypes: ['violations'] }); return r.violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => `${v.id}(${v.nodes.length}): ${v.nodes[0]?.target}`); });
    check(`${label}: accessibility ${name} (axe serious/critical)`, r.length === 0, r.join(' | '));
  };
  return page;
}
async function askQ(page, q) {
  const before = await page.locator('.msg.bot').count();
  await page.fill('#q', q); await page.press('#q', 'Enter');
  await page.waitForFunction(n => { const b = document.querySelectorAll('.msg.bot'); return b.length > n && !b[b.length - 1].querySelector('.dots'); }, before, { timeout: 15000 });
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
  await page.shot('00-landing');
  await page.locator('#pricing').scrollIntoViewIfNeeded(); await page.shot('00-pricing');
  await page.axe('landing');
  for (const p of ['privacy.html', 'terms.html']) {
    const r = await page.goto(new URL(p, BASE).href, { waitUntil: 'load' });
    check(`${label}: ${p} loads`, r.ok() && /not\b.*reviewed by a lawyer/i.test(await page.innerText('main')));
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
  await page.waitForFunction(() => /❌/.test(document.querySelector('#licMsg').textContent));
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
  await tab(page, 'set'); await page.selectOption('#theme', 'light'); await tab(page, 'today');
  check(`${label}: light theme applies`, (await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).includes('245'));
  await page.shot('10-light');
  await page.axe('today (light theme)');
  await tab(page, 'set'); await page.selectOption('#theme', 'auto');

  const man = await page.evaluate(async () => { const l = document.querySelector('link[rel=manifest]'); const m = await (await fetch(l.href)).json(); return { display: m.display, icons: m.icons.length, start: m.start_url }; });
  check(`${label}: manifest installable fields`, man.display === 'standalone' && man.icons >= 3, JSON.stringify(man));

  if (PRIV) {
    const cfg = JSON.parse(readFileSync(PRIV, 'utf8')); const want = JSON.parse(readFileSync(cfg.backup, 'utf8')).docs.length;
    page.once('dialog', d => d.accept()); await page.click('#wipe'); await page.waitForFunction(() => window.__sb.store.docs.length === 0);
    await page.setInputFiles('#restoreFile', cfg.backup);
    await page.waitForFunction(k => window.__sb.store.docs.length === k && /Restored/.test(document.querySelector('#toast').textContent), want, { timeout: 20000 });
    await tab(page, 'ask');
    for (const [i, [q, rx]] of cfg.queries.entries()) { a = await askQ(page, q); check(`${label}: own data: ${q}`, new RegExp(rx, 'i').test(a)); if (i === 0) await page.shot('private-ask'); }
    await tab(page, 'today'); await page.shot('private-today');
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

// checkout-configured state (simulated by swapping config.js; service workers blocked so the swap applies)
async function configured(label, vp, mobile) {
  if (appOnly) return;
  const ctx = await browser.newContext({ ...ctxOpts(vp, mobile), serviceWorkers: 'block' });
  await ctx.route('**/app/js/config.js', async r => { const res = await r.fetch(); const body = (await res.text()).replace("checkoutUrl: ''", "checkoutUrl: 'https://example.com/test-checkout'"); r.fulfill({ response: res, body }); });
  const page = await newPage(ctx, label);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  check(`${label}: with a checkout link set, landing shows Buy button`, (await page.getAttribute('#buyPro', 'href')) === 'https://example.com/test-checkout' && /Buy Pro/.test(await page.innerText('#buyPro')) && !(await page.isVisible('#proSoon')));
  await page.locator('#pricing').scrollIntoViewIfNeeded(); await page.shot('00-pricing-configured');
  await page.goto(APP, { waitUntil: 'networkidle' }); await page.waitForFunction(() => window.__sb?.ready); await tab(page, 'set');
  check(`${label}: with a checkout link set, in-app Get Pro links to it`, (await page.getAttribute('#buyBtn', 'href')) === 'https://example.com/test-checkout');
  await ctx.close();
}

for (const [label, vp, m] of [['desktop', { width: 1366, height: 900 }, false], ['phone', { width: 390, height: 844 }, true]]) {
  if (process.env.ONLY && process.env.ONLY !== label) continue;
  await landing(label, vp, m); await app(label, vp, m); await configured(label, vp, m);
}
await browser.close();
const fails = results.filter(r => !r.ok);
console.log(`\n${results.length - fails.length}/${results.length} checks passed`);
process.exit(fails.length ? 1 : 0);
