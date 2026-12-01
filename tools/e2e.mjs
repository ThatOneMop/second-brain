// End-to-end test of the web app in headless Chrome (desktop + phone).
// usage: node tools/e2e.mjs <baseUrl> <screenshotDir> [ownDataConfig.json]
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const require = createRequire('/workspace/second-brain-tools-node/');
const { chromium } = require('playwright-core');
const [BASE, OUT, PRIV] = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const FX = new URL('../tests/fixtures/', import.meta.url).pathname;
const DEMO = new URL('../examples/demo-notes/', import.meta.url).pathname;
const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok: !!ok, extra }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`); };

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
async function run(label, viewport, isMobile) {
  const ctx = await browser.newContext({ viewport, isMobile, hasTouch: isMobile, deviceScaleFactor: isMobile ? 2 : 1, acceptDownloads: true,
    userAgent: isMobile ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' : undefined });
  await ctx.route('https://openrouter.ai/**', r => r.fulfill({ status: 402, body: '{"error":"no credits (test stub)"}' }));   // never call the real API
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|402/.test(m.text())) errors.push(m.text()); });
  const shot = async n => { await page.waitForTimeout(350); await page.evaluate(() => document.querySelector('#toast')?.classList.add('hidden')); return page.screenshot({ path: join(OUT, `${label}-${n}.png`), fullPage: false }); };
  const askQ = async (q) => {
    const before = await page.locator('.msg.bot').count();
    await page.fill('#q', q); await page.press('#q', 'Enter');
    await page.waitForFunction(n => { const b = document.querySelectorAll('.msg.bot'); return b.length > n && !b[b.length - 1].querySelector('.dots'); }, before, { timeout: 15000 })
      .catch(async e => { await page.screenshot({ path: join(OUT, `${label}-TIMEOUT.png`) }); console.log('TIMEOUT toast=', await page.innerText('#toast').catch(() => ''), 'errors=', errors.join(' | ')); throw e; });
    return page.locator('.msg.bot').last().innerText();
  };

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__sb?.ready);
  check(`${label}: first run shows welcome`, await page.isVisible('#welcome'));
  await shot('01-welcome');

  // import every platform fixture + example notes through the real file input
  await page.click('#tabs button[data-tab=imp]');
  const files = [...readdirSync(FX).filter(f => !f.endsWith('.md') || f.startsWith('perplexity')).map(f => join(FX, f)), ...readdirSync(DEMO).map(f => join(DEMO, f))];
  await page.setInputFiles('#files', files);
  await page.waitForFunction(() => /Added \d+ notes/.test(document.querySelector('#progress').textContent), null, { timeout: 20000 });
  const prog = await page.innerText('#progress'); const rep = await page.innerText('#report');
  check(`${label}: import fixtures`, /Added \d+ notes/.test(prog), prog.replace(/\n/g, ' '));
  for (const s of ['ChatGPT', 'Claude', 'Gemini', 'Grok', 'Copilot', 'Perplexity', 'Meta AI', 'Agent: Example Agent']) check(`${label}: imported ${s}`, rep.includes(s));
  check(`${label}: .env inside zip not imported`, !(await page.evaluate(() => window.__sb.store.docs.some(d => d.text.includes('zzzzzzzz')))));
  await page.click('details summary >> nth=0');
  await shot('02-import');

  // ask
  await page.click('#tabs button[data-tab=ask]');
  let a = await askQ('What are my swim events?');
  check(`${label}: ask swim events`, /butterfly|backstroke/i.test(a) && /Sources/.test(a), a.split('\n')[1]);
  a = await askQ('Who is Coach Riley?');
  check(`${label}: who-is`, /riding coach/i.test(a), a.split('\n')[1]);
  a = await askQ('What should I do next?');
  check(`${label}: next tasks`, /air filter|second track/i.test(a));
  const fr = await page.evaluate(() => { const r = document.querySelector('#askform').getBoundingClientRect(); return { y: r.y, h: r.height, vh: innerHeight, sy: scrollY, dh: document.documentElement.scrollHeight, sw: document.documentElement.scrollWidth }; });
  check(`${label}: ask box visible on screen`, fr.y > 0 && fr.y + fr.h <= fr.vh + 1, JSON.stringify(fr));
  await shot('03-ask');
  await page.locator('.msg.bot .cite').first().click();
  check(`${label}: citation opens note`, await page.isVisible('#modal'));
  await page.click('#closeModal');

  // today
  await page.click('#tabs button[data-tab=today]');
  const nt = +(await page.innerText('#ntasks'));
  check(`${label}: briefing tasks`, nt > 0, `${nt} tasks`);
  check(`${label}: briefing upcoming`, (await page.locator('#upcoming li').count()) > 0);
  await shot('04-today');

  // library: PARA + tag
  await page.click('#tabs button[data-tab=lib]');
  await page.click('#para button[data-p=Project]');
  const nProj = await page.locator('#doclist .doc').count();
  check(`${label}: PARA Projects filter`, nProj > 0, `${nProj} projects`);
  await page.locator('#doclist .doc').first().click();
  await page.fill('#mTags', 'e2e-test'); await page.click('#mSave');
  await page.click('#para button[data-p=""]');
  check(`${label}: tag chip`, await page.isVisible('#tagchips .chip:has-text("e2e-test")'));
  await page.fill('#libsearch', 'enduro'); await page.waitForTimeout(400);
  check(`${label}: library search`, (await page.locator('#doclist .doc').count()) > 0);
  await page.fill('#libsearch', '');
  await page.waitForTimeout(300);
  await shot('05-library');

  // settings: AI fallback (stubbed 402), backup excludes key, markdown export
  await page.click('#tabs button[data-tab=set]');
  await page.check('[name=backend][value=openrouter]');
  await page.fill('#openrouterKey', 'sk-or-v1-TESTKEYTESTKEYTESTKEY0000');
  await page.click('#saveSet');
  await shot('06-settings');
  await page.click('#tabs button[data-tab=ask]');
  a = await askQ('What are my swim events?');
  check(`${label}: AI 402 falls back offline with note`, /402/.test(a) && /offline brain/.test(a));
  await page.click('#tabs button[data-tab=set]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#backup')]);
  const backup = readFileSync(await dl.path(), 'utf8');
  check(`${label}: backup has notes, no key`, backup.includes('second-brain-backup') && !backup.includes('TESTKEYTESTKEY'));
  const [md] = await Promise.all([page.waitForEvent('download'), page.click('#exportMd')]);
  const zb = readFileSync(await md.path());
  check(`${label}: markdown zip export`, zb[0] === 0x50 && zb[1] === 0x4b, `${zb.length} bytes`);
  await page.check('[name=backend][value=offline]'); await page.evaluate(() => { document.querySelector('#saved').textContent = ''; }); await page.click('#saveSet');
  await page.waitForFunction(() => /Saved/.test(document.querySelector('#saved').textContent), null, { timeout: 5000 }).catch(() => {});   // saved to IndexedDB
  check(`${label}: switch back to offline brain`, (await page.evaluate(() => window.__sb.store.settings.backend)) === 'offline', await page.evaluate(() => window.__sb.store.settings.backend));

  // persistence + offline (service worker)
  const n = await page.evaluate(() => window.__sb.store.docs.length);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForFunction(() => window.__sb?.ready);
  check(`${label}: settings persist after reload`, (await page.evaluate(() => window.__sb.store.settings.backend)) === 'offline', await page.evaluate(() => window.__sb.store.settings.backend));
  check(`${label}: data persists after reload`, (await page.evaluate(() => window.__sb.store.docs.length)) === n, `${n} notes`);
  const sw = await page.evaluate(async () => { const r = await navigator.serviceWorker?.getRegistration(); return !!(r && (r.active || r.installing || r.waiting)); });
  check(`${label}: service worker registered`, sw);
  await page.waitForTimeout(1500);
  await ctx.setOffline(true);
  await page.reload({ waitUntil: 'load' }).catch(() => {});
  const offlineOk = await page.waitForFunction(() => window.__sb?.ready, null, { timeout: 8000 }).then(() => true).catch(() => false);
  check(`${label}: loads offline`, offlineOk);
  if (offlineOk) { await page.click('#tabs button[data-tab=ask]'); a = await askQ('What did I decide recently?'); check(`${label}: ask while offline`, /no ads|20 minutes/i.test(a) && !/OpenRouter/.test(a), a.replace(/\n/g, " ").slice(0, 300)); await shot('07-offline'); }
  await ctx.setOffline(false);

  // restore into a wiped app
  page.once('dialog', d => d.accept());
  await page.click('#tabs button[data-tab=set]'); await page.click('#wipe');
  await page.waitForFunction(() => window.__sb.store.docs.length === 0);
  await page.setInputFiles('#restoreFile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
  await page.waitForFunction(k => window.__sb.store.docs.length === k, n, { timeout: 10000 }).catch(() => {});
  check(`${label}: wipe + restore`, (await page.evaluate(() => window.__sb.store.docs.length)) === n);

  // manifest / installability basics
  const man = await page.evaluate(async () => { const l = document.querySelector('link[rel=manifest]'); const m = await (await fetch(l.href)).json(); return { name: m.name, icons: m.icons.length, display: m.display }; });
  check(`${label}: manifest installable fields`, man.display === 'standalone' && man.icons >= 3, JSON.stringify(man));

  if (PRIV) {   // optional: your own backup + questions, kept outside the repo. JSON: {"backup": "path.json", "queries": [["question", "expected regex"]]}
    const cfg = JSON.parse(readFileSync(PRIV, 'utf8'));
    const want = JSON.parse(readFileSync(cfg.backup, 'utf8')).docs.length;
    page.once('dialog', d => d.accept()); await page.click('#wipe');
    await page.waitForFunction(() => window.__sb.store.docs.length === 0);
    await page.setInputFiles('#restoreFile', cfg.backup);
    await page.waitForFunction(k => window.__sb.store.docs.length === k && /Restored/.test(document.querySelector('#toast').textContent), want, { timeout: 20000 });
    await page.click('#tabs button[data-tab=ask]');
    for (const [i, [q, rx]] of cfg.queries.entries()) {
      a = await askQ(q); check(`${label}: own data: ${q}`, new RegExp(rx, 'i').test(a)); if (i === 0) await shot('private-ask');
    }
    await page.click('#tabs button[data-tab=today]'); await shot('private-today');
    await page.click('#tabs button[data-tab=lib]'); await shot('private-library');
  }
  check(`${label}: no JS errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();
}
if (process.env.ONLY !== 'phone') await run('desktop', { width: 1366, height: 900 }, false);
await run('phone', { width: 390, height: 844 }, true);
await browser.close();
const fails = results.filter(r => !r.ok);
console.log(`\n${results.length - fails.length}/${results.length} checks passed`);
process.exit(fails.length ? 1 : 0);
