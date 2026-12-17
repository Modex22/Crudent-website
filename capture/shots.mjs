import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const [url, outDir, mapFile, ...widthArgs] = process.argv.slice(2);
if (!url || !outDir || !mapFile || !widthArgs.length) {
  throw new Error('Usage: node capture/shots.mjs <url> <output-dir> <sections.json> <width...>');
}
const sections = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
for (const width of widthArgs.map(Number)) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.route(/\/(?:api\/collect|_vercel\/insights)(?:\/|$)/, (route) => route.abort());
  await page.goto(url, { waitUntil: 'load' });
  await page.evaluate(async () => {
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    const settle = async () => {
      await frame(); await frame();
      while (true) {
        const running = document.getAnimations().filter((a) => a instanceof CSSTransition && a.playState === 'running');
        if (!running.length) break;
        await Promise.allSettled(running.map((a) => a.finished));
      }
    };
    await document.fonts.ready;
    for (let y = 0; y < document.documentElement.scrollHeight; y += 420) {
      scrollTo(0, y);
      await settle();
    }
    await Promise.all([...document.images].map((img) => img.decode().catch(() => {})));
    for (const video of document.querySelectorAll('video')) {
      if (video.currentSrc && video.readyState < 2) {
        await Promise.race([
          new Promise((resolve) => video.addEventListener('loadeddata', resolve, { once: true })),
          new Promise((resolve) => setTimeout(resolve, 5000))
        ]);
      }
      video.pause();
      if (video.currentTime > 0.05) {
        const seeked = new Promise((resolve) => video.addEventListener('seeked', resolve, { once: true }));
        try { video.currentTime = 0; } catch {}
        await Promise.race([
          seeked,
          new Promise((resolve) => setTimeout(resolve, 1500))
        ]);
      }
    }
    scrollTo(0, 0);
    await settle();
  });
  const videoMask = await page.locator('video').count() ? [page.locator('video')] : [];
  await page.screenshot({ path: path.join(outDir, `page-${width}.png`), fullPage: true, animations: 'disabled', mask: videoMask, maskColor: '#050505' });
  const boxes = {};
  for (const [name, selector] of Object.entries(sections)) {
    const block = page.locator(selector).first();
    if (!await block.count()) continue;
    boxes[name] = await block.evaluate((el) => ({ top: Math.round(el.getBoundingClientRect().top + scrollY), height: Math.round(el.offsetHeight) }));
    await block.scrollIntoViewIfNeeded().catch(() => {});
    const box = await block.boundingBox();
    if (box && box.width > 0 && box.height > 0) {
      const clip = { x: Math.max(0, box.x), y: Math.max(0, box.y), width: Math.min(box.width, width - Math.max(0, box.x)), height: Math.min(box.height, 10000) };
      if (clip.width > 0 && clip.height > 0) {
        await page.screenshot({ path: path.join(outDir, `${name}-${width}.png`), clip, animations: 'disabled', mask: videoMask, maskColor: '#050505' }).catch(() => {});
      }
    }
  }
  fs.writeFileSync(path.join(outDir, `boxes-${width}.json`), JSON.stringify(boxes, null, 2));
  await context.close();
}
await browser.close();
