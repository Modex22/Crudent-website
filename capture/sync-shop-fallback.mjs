import fs from 'node:fs';

const source = fs.readFileSync('api/products.js', 'utf8');
const start = source.indexOf('window.H8_PRODUCTS=') + 'window.H8_PRODUCTS='.length;
const end = source.indexOf(';window.H8_FEE', start);
const products = JSON.parse(source.slice(start, end));
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
const money = cents => '₦' + (cents / 100).toLocaleString('en-US', { maximumFractionDigits: 0 });
const cards = products.map((p, i) => {
  const sold = p.available ? '' : '<span class="sold"><span class="sr">Sold out</span><span class="tape" aria-hidden="true"><span class="tape-run">' + ('<b>Sold out</b><i></i>').repeat(16) + '</span></span></span>';
  const sale = p.sale ? '<span class="sale-tag">-' + p.sale + '%</span>' : '';
  const was = p.wmin ? ' <s class="was" data-cents="' + p.wmin + '">' + money(p.wmin) + '</s>' : '';
  return '<a class="card' + (p.available ? '' : ' is-sold') + '" href="' + escapeHtml(p.url) + '" style="--i:' + i + '"><div class="pic"><div class="pic-track"><span class="slide"><img class="main" src="' + escapeHtml(p.images[0]) + '" alt="' + escapeHtml(p.title) + '" loading="lazy" width="800" height="800"></span></div>' + sold + sale + '</div><h2>' + escapeHtml(p.title) + '</h2><span class="price" data-cents="' + p.pmin + '">' + money(p.pmin) + '</span>' + was + '</a>';
}).join('');

let html = fs.readFileSync('shop.html', 'utf8');
const gridStart = html.indexOf('<div class="grid">');
const cardsStart = gridStart + '<div class="grid">'.length;
const gridEnd = html.indexOf('</div><p class="soon">', cardsStart);
if (gridStart < 0 || gridEnd < 0) throw new Error('Could not find the static shop grid.');
html = html.slice(0, cardsStart) + cards + html.slice(gridEnd);
html = html.replace(/(<span class="count">)[^<]*(<\/span>)/, '$1' + products.length + ' products$2');
fs.writeFileSync('shop.html', html);
console.log('Updated the static shop fallback with ' + products.length + ' products.');
