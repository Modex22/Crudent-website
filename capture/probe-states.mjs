import fs from 'node:fs';
import { chromium } from 'playwright';

const outFile = process.argv[2] || 'capture/states.local.json';
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
await page.route(/\/(?:api\/collect|_vercel\/insights)(?:\/|$)/, (route) => route.abort());
const report = {};
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
const settle = async () => page.evaluate(async () => {
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  for (const a of document.getAnimations()) if (a instanceof CSSTransition && a.playState === 'running') a.finish();
});

await page.goto('http://127.0.0.1:3000/index.html', { waitUntil: 'load' });
await page.locator('[data-menu="open"]').click(); await settle();
report.menu = await page.locator('#menu').evaluate((el) => ({ open: el.getAttribute('aria-hidden') === 'false', transform: getComputedStyle(el).transform, scrim: getComputedStyle(document.querySelector('#scrim')).opacity }));
await page.locator('#menu [data-menu="close"]').click(); await settle();

await page.locator('[data-search="open"]').click(); await settle();
await page.waitForFunction(() => document.activeElement?.id === 'searchInput', { timeout: 1500 }).catch(() => {});
report.search = await page.locator('#searchPanel').evaluate((el) => ({ open: el.getAttribute('aria-hidden') === 'false', focused: el.contains(document.activeElement) }));
await page.locator('#searchInput').fill('M.G.H.G');
await page.locator('#searchInput').press('Enter');
await page.waitForURL(/shop\.html\?q=/);
report.searchResults = { url: page.url(), count: await page.locator('.shop-head .count').textContent(), visibleCards: await page.locator('.card:visible').count() };
const currency = page.locator('.cur-btn');
if (await currency.count()) {
  await currency.click(); await settle();
  report.currencyMenu = { expanded: await currency.getAttribute('aria-expanded'), options: await page.locator('[role="option"]').allTextContents() };
  const usd = page.locator('[role="option"]').filter({ hasText: 'USD' }).first();
  if (await usd.count()) await usd.click();
  report.currencyAfterSelect = await page.locator('.cur-btn').innerText();
}

await page.goto('http://127.0.0.1:3000/product-h8te-tee-copy.html?variant=h8te-tee-copy--s-non-distressed', { waitUntil: 'load' });
await page.locator('[data-gal="next"]').click(); await settle();
await page.waitForFunction(() => document.querySelector('#gal')?.scrollLeft >= document.querySelector('#gal')?.clientWidth - 1, { timeout: 3000 }).catch(() => {});
report.gallery = await page.locator('#dots i').evaluateAll((els) => els.findIndex((el) => el.classList.contains('on')));
await page.locator('.sizes[data-opt="1"] [data-val="distressed"]').click();
await page.locator('#qtyInc').click(); await settle();
report.variantAndQuantity = { variant: await page.locator('#variantId').inputValue(), price: await page.locator('#pdpPrice').innerText(), quantity: await page.locator('#qtyOut').innerText() };
await page.locator('#addForm button[name="add"]').click(); await settle();
report.cartAfterAdd = { count: await page.locator('#badge').innerText(), drawerOpen: await page.locator('#cartDrawer').getAttribute('aria-hidden') === 'false' };
report.consoleErrors = errors;
fs.mkdirSync('capture', { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(report, null, 2));
await browser.close();
