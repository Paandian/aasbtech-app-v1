/**
 * Screenshot helper for visual checks. Signs in through the real login form, waits for the table, and writes a PNG.
 *
 *   pnpm --filter @aasb/web visual:shot list 1440
 *
 * Requires the API (8080) and web (5173) dev servers, and a local account:
 *   VISUAL_EMAIL / VISUAL_PASSWORD environment variables.
 *
 * Uses the installed Chrome when available, otherwise Playwright's bundled Chromium.
 */
import { chromium } from 'playwright';

const [, , name = 'shot', width = '1440', route = '/'] = process.argv;
const base = process.env.VISUAL_BASE ?? 'http://localhost:5173';
const email = process.env.VISUAL_EMAIL ?? '';
const password = process.env.VISUAL_PASSWORD ?? '';

if (!email || !password) {
  console.error('VISUAL_EMAIL and VISUAL_PASSWORD are required');
  process.exit(1);
}

const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
const context = await browser.newContext({ viewport: { width: Number(width), height: 900 } });
const page = await context.newPage();

const errors = [];
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
page.on('pageerror', (error) => errors.push(String(error)));

await page.goto(`${base}/login`, { waitUntil: 'networkidle' });
await page.fill('input[type=email]', email);
await page.fill('input[type=password]', password);
await Promise.all([page.waitForURL('**/', { timeout: 20000 }), page.click('button[type=submit]')]);
await page.waitForSelector('tbody tr', { timeout: 20000 });

if (route !== '/') {
  await page.goto(`${base}${route}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
}

await page.waitForTimeout(500);

const path = `visual-${name}.png`;
await page.screenshot({ path });
console.log(`wrote ${path} at ${width}px`);

const metrics = await page.evaluate(() => ({
  docScroll: document.documentElement.scrollHeight,
  viewport: window.innerHeight,
  innerScrollers: [...document.querySelectorAll('*')]
    .filter((node) => node.scrollHeight > node.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(node).overflowY))
    .map((node) => `${node.tagName.toLowerCase()}.${node.className}`.slice(0, 80)),
}));
console.log('layout', metrics);

if (errors.length > 0) {
  console.error('console errors:');
  for (const error of errors) console.error(' ', error);
}

await browser.close();
