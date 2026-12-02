// Makes the landing-page screenshots from the built-in example notes (dark theme).
// usage: node tools/marketing-shots.mjs <appUrl> <outDir>
import { createRequire } from 'node:module';
import { join } from 'node:path';
const require = createRequire('/workspace/second-brain-tools-node/');
const { chromium } = require('playwright-core');
const [APP, OUT] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
async function shot(vp, mobile, name, tabName, q) {
  const ctx = await browser.newContext({ viewport: vp, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1, colorScheme: 'dark', serviceWorkers: 'block' });
  await ctx.route('https://openrouter.ai/**', r => r.abort());
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem('sb-theme', 'dark'));
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__sb?.ready);
  await page.click('#loadDemo');
  await page.waitForFunction(() => window.__sb.store.docs.length > 5);
  await page.waitForFunction(() => window.__sb.sem?.state === 'ready', null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(500);
  await page.click(`#tabs button[data-tab=${tabName}]`);
  if (q) { await page.fill('#q', q); await page.press('#q', 'Enter');
    await page.waitForFunction(() => { const b = document.querySelectorAll('.msg.bot'); return b.length && !b[b.length - 1].querySelector('.dots'); }); }
  await page.waitForTimeout(600);
  await page.evaluate(() => document.querySelector('#toast')?.classList.add('hidden'));
  await page.screenshot({ path: join(OUT, name) });
  await ctx.close();
}
await shot({ width: 1366, height: 900 }, false, 'desktop-ask.png', 'ask', 'who helps me with corners?');
await shot({ width: 1366, height: 900 }, false, 'desktop-board.png', 'board');
await shot({ width: 390, height: 844 }, true, 'phone-today.png', 'today');
await browser.close();
