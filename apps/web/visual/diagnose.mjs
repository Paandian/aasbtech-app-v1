import { chromium } from 'playwright';

const base = process.env.VISUAL_BASE ?? 'http://localhost:5174';
const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();

await page.goto(`${base}/login`, { waitUntil: 'networkidle' });
await page.fill('input[type=email]', process.env.VISUAL_EMAIL ?? '');
await page.fill('input[type=password]', process.env.VISUAL_PASSWORD ?? '');
await Promise.all([page.waitForURL('**/', { timeout: 20000 }), page.click('button[type=submit]')]);
await page.waitForSelector('tbody tr', { timeout: 20000 });

const report = await page.evaluate(() => {
  const rect = (selector) => {
    const node = document.querySelector(selector);
    if (!node) return null;
    const box = node.getBoundingClientRect();
    return {
      selector,
      left: Math.round(box.left),
      right: Math.round(box.right),
      width: Math.round(box.width),
      overflowX: getComputedStyle(node).overflowX,
      overflowY: getComputedStyle(node).overflowY,
      position: getComputedStyle(node).position,
      zIndex: getComputedStyle(node).zIndex,
    };
  };

  const chain = [];
  let node = document.querySelector('table');
  while (node && node !== document.body) {
    chain.push(`${node.tagName.toLowerCase()}.${node.className}`);
    node = node.parentElement;
  }

  const stage = document.querySelector('.stage');
  const main = document.querySelector('main');
  const parent = stage?.parentElement ?? null;

  const info = (el) =>
    el
      ? {
          el: `${el.tagName.toLowerCase()}.${el.className}`,
          display: getComputedStyle(el).display,
          flexDirection: getComputedStyle(el).flexDirection,
          alignItems: getComputedStyle(el).alignItems,
          width: Math.round(el.getBoundingClientRect().width),
          children: [...el.children].map((c) => `${c.tagName.toLowerCase()}.${c.className}`),
        }
      : null;

  const before = stage ? getComputedStyle(stage, '::before') : null;

  const stageInfo = stage
    ? {
        cssWidth: getComputedStyle(stage).width,
        display: getComputedStyle(stage).display,
        float: getComputedStyle(stage).float,
        minWidth: getComputedStyle(stage).minWidth,
        maxWidth: getComputedStyle(stage).maxWidth,
        margin: getComputedStyle(stage).margin,
        rect: Math.round(stage.getBoundingClientRect().width),
      }
    : null;

  return {
    viewport: window.innerWidth,
    docScrollWidth: document.documentElement.scrollWidth,
    stageInfo,
    main: info(main),
    stageParent: info(parent),
    rects: [
      rect('.page-container'),
      rect('.page-head'),
      rect('.stage'),
      rect('.window'),
      rect('.table-wrap'),
      rect('table'),
    ],
    chain,
    aurora: before
      ? {
          background: before.backgroundImage.slice(0, 60),
          height: before.height,
          opacity: before.opacity,
          mask: before.maskImage?.slice(0, 40),
        }
      : null,
  };
});

console.log(JSON.stringify(report, null, 2));
await browser.close();
