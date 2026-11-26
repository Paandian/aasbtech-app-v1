import { chromium } from 'playwright';

const root = 'file:///D:/GitHub/aasbtech-app-v1/HTML';
const pages = [
  ['design-04-list', `${root}/Design-04/Design-04-Casefile.html`],
  ['design-04-detail', `${root}/Design-04/Design-04-Casefile-Detail.html`],
  ['design-03-list', `${root}/Design-03/Design-03-Casefile.html`],
];

const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();

const errors = [];
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});
page.on('pageerror', (error) => errors.push(String(error)));

for (const [name, url] of pages) {
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `visual-${name}.png`, fullPage: true });
  console.log(name, '→', await page.title());
}

console.log('console errors:', errors);
await browser.close();
