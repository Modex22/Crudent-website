import fs from 'node:fs';
import { chromium } from 'playwright';

const [url, outFile] = process.argv.slice(2);
if (!url || !outFile) throw new Error('Usage: node capture/survey.mjs <url> <output.json>');
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
await page.route(/\/(?:api\/collect|_vercel\/insights)(?:\/|$)/, (route) => route.abort());
await page.goto(url, { waitUntil: 'load' });
const survey = await page.evaluate(() => {
  const tally = (map, key) => key && map.set(key, (map.get(key) || 0) + 1);
  const seen = Object.fromEntries(['text','fill','family','type','space','radius','shadow','maxWidth'].map(k => [k, new Map()]));
  const assets = [];
  for (const el of document.body.querySelectorAll('*')) {
    const box = el.getBoundingClientRect(); if (!box.width || !box.height) continue;
    const cs = getComputedStyle(el);
    if ([...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) {
      tally(seen.text, cs.color); tally(seen.family, cs.fontFamily); tally(seen.type, `${cs.fontSize} / ${cs.lineHeight} / ${cs.fontWeight}`);
    }
    for (const gap of [cs.paddingTop,cs.paddingLeft,cs.rowGap,cs.columnGap]) if (/^[1-9]/.test(gap)) tally(seen.space,gap);
    if (cs.backgroundColor !== 'rgba(0, 0, 0, 0)') tally(seen.fill,cs.backgroundColor);
    if (cs.borderTopLeftRadius !== '0px') tally(seen.radius,cs.borderTopLeftRadius);
    if (cs.boxShadow !== 'none') tally(seen.shadow,cs.boxShadow);
    if (cs.maxWidth !== 'none') tally(seen.maxWidth,cs.maxWidth);
    for (const m of cs.backgroundImage.matchAll(/url\("([^"]+)"\)/g)) assets.push({kind:'background',url:m[1],rights:'owner'});
  }
  for (const img of document.images) assets.push({kind:'img',url:img.currentSrc,alt:img.alt,natural:`${img.naturalWidth}x${img.naturalHeight}`,shown:`${img.clientWidth}x${img.clientHeight}`,rights:'owner'});
  for (const media of document.querySelectorAll('video,audio')) assets.push({kind:media.tagName.toLowerCase(),url:media.currentSrc,poster:media.poster,rights:'owner'});
  const variables = {}, breakpoints = new Set(), unreadable = [];
  const walk = rules => { for (const rule of rules) { if (rule instanceof CSSMediaRule) for (const m of rule.conditionText.matchAll(/width[^)]*?([\d.]+(?:px|em|rem))/g)) breakpoints.add(m[1]); if (rule instanceof CSSStyleRule && /(^|,)\s*(:root|html|body)\s*(,|$)/.test(rule.selectorText)) for (const name of rule.style) if (name.startsWith('--')) variables[name] = rule.style.getPropertyValue(name).trim(); if (rule.cssRules) walk(rule.cssRules); } };
  for (const sheet of document.styleSheets) { try { walk(sheet.cssRules); } catch { unreadable.push(sheet.href); } }
  const ranked = Object.fromEntries(Object.entries(seen).map(([k,m]) => [k,[...m].sort((a,b)=>b[1]-a[1]).slice(0,12)]));
  return {variables,breakpoints:[...breakpoints],unreadable,fonts:[...document.fonts].filter(f=>f.status==='loaded').map(f=>`${f.family} ${f.weight} ${f.style}`),...ranked,assets};
});
fs.mkdirSync(new URL('.', `file://${process.cwd().replaceAll('\\','/')}/capture/`), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(survey, null, 2));
await browser.close();
