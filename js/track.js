/* Storefront visit tracker for Admin → Analytics.
   Sends small, anonymous events to /api/collect: a page was opened, a product was looked at, something went into the cart, checkout was started,
   which part of the home page was seen, and where the visit came from. No names, emails or addresses are sent, and the server never stores an IP address:
   it keeps only the country and city that Vercel works out for the request.
   Skipped for bots, and for any browser where the owner pressed "Don't count my visits on this device" in the admin. */
(function () {
  'use strict';
  if (window.H8Track || !window.fetch) return;
  try { if (localStorage.getItem('h8-noan') === '1') return; } catch (e) {}
  if (/bot|crawl|spider|slurp|preview|lighthouse|headless|facebookexternalhit/i.test(navigator.userAgent || '')) return;
  const rnd = n => { let s = ''; try { const a = new Uint8Array(n); crypto.getRandomValues(a); a.forEach(b => { s += (b % 16).toString(16); }); } catch (e) { while (s.length < n) s += Math.floor(Math.random() * 16).toString(16); } return s; };
  const get = (st, k) => { try { return st.getItem(k) || ''; } catch (e) { return ''; } };
  const put = (st, k, v) => { try { st.setItem(k, v); } catch (e) {} };
  let sid = get(sessionStorage, 'h8-sid'), ns = false;
  if (!/^[a-f0-9]{10}$/.test(sid)) { sid = rnd(10); put(sessionStorage, 'h8-sid', sid); ns = true; }
  let vid = get(localStorage, 'h8-av');
  if (!/^[a-f0-9]{12}$/.test(vid)) { vid = rnd(12); put(localStorage, 'h8-av', vid); }
  const today = new Date().toISOString().slice(0, 10);
  let first = get(localStorage, 'h8-first'); if (!first) { first = today; put(localStorage, 'h8-first', first); }
  const returning = first < today;
  const seen = new Set();                       /* things already reported in this visit */
  const SLUG = /^[a-z0-9][a-z0-9-_]{0,59}$/i;
  /* what brought this shopper (the last visit that came from somewhere, within 30 days): the shop sends it with the order so Analytics can show what each source earned */
  window.H8Src = () => { try { const s = JSON.parse(get(localStorage, 'h8-src') || 'null'); if (s && Date.now() - Number(s.t) < 30 * 864e5) return { ref: String(s.ref || '').slice(0, 60), utm: String(s.utm || '').slice(0, 30) }; } catch (e) {} return { ref: '', utm: '' }; };

  function productNow() {
    const h = (location.hash || '').match(/^#p\/([a-z0-9-_]+)$/i); if (h) return h[1].toLowerCase();
    const q = new URLSearchParams(location.search).get('handle'); if (q && SLUG.test(q)) return q.toLowerCase();
    const f = /\/product/i.test(location.pathname) && document.getElementById('addForm'), d = f && f.dataset && f.dataset.handle;   /* Crudent product pages carry their handle on the add-to-cart form */
    if (d && SLUG.test(d)) return d.toLowerCase();
    const m = location.pathname.match(/\/products\/([a-z0-9-_]+)/i); return m ? m[1].toLowerCase() : '';
  }
  /* Events are collected for a few seconds and sent together, so a whole visit costs the server one or two calls instead of one per event */
  let queue = [], timer = 0;
  function post(list) {
    if (!list.length) return;
    const body = JSON.stringify({ b: list });
    try { if (navigator.sendBeacon && navigator.sendBeacon('/api/collect', new Blob([body], { type: 'text/plain' }))) return; } catch (x) {}
    try { fetch('/api/collect', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body, keepalive: true }).catch(() => {}); } catch (x) {}
  }
  function flush() {
    clearTimeout(timer); timer = 0;
    const now = Date.now(), list = queue.splice(0, 20);
    post(list.map(q => { const o = q.x; o.a = Math.max(0, Math.min(600000, now - q.at)); return o; }));
    if (queue.length) timer = setTimeout(flush, 500);
  }
  function send(e, extra) {
    queue.push({ at: Date.now(), x: Object.assign({ e, sid, v: vid }, extra || {}) });
    if (queue.length >= 12) flush(); else if (!timer) timer = setTimeout(flush, 5000);
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  addEventListener('pagehide', flush);
  const once = (k, fn) => { if (seen.has(k)) return; seen.add(k); fn(); };
  const cleanPath = () => { let p = location.pathname.replace(/index\.html$/i, '').replace(/\.html$/i, '') || '/'; if (p.length > 1) p = p.replace(/\/$/, ''); return p.slice(0, 80); };

  let lastPv = '', lastAt = 0;
  function pageView() {
    const p = cleanPath(), t = Date.now();
    if (p === lastPv && t - lastAt < 1500) return; lastPv = p; lastAt = t;
    const x = { p, rt: returning ? 1 : 0 };
    if (ns) {
      let ref = ''; try { const r = new URL(document.referrer); if (r.host && r.host !== location.host) ref = r.host.replace(/^www\./, '').slice(0, 60); } catch (e) {}
      const u = new URLSearchParams(location.search), utm = (u.get('utm_source') || u.get('ref') || u.get('source') || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 30);
      x.ns = 1; if (ref) x.ref = ref; if (utm) x.utm = utm; ns = false;
      if (ref || utm) put(localStorage, 'h8-src', JSON.stringify({ ref, utm, t: Date.now() }));   /* remembered for 30 days so checkout can say what brought the buyer */
    }
    send('pv', x);
    if (/^\/checkout$/i.test(p)) once('co', () => send('co', { p }));
    const pr = productNow(); if (pr) productSeen(pr);
  }
  function productSeen(pr) { if (SLUG.test(pr)) once('pw:' + pr, () => send('pw', { pr })); }

  /* soft navigation (pushState) and the back button */
  ['pushState', 'replaceState'].forEach(k => { const o = history[k]; if (typeof o !== 'function') return; history[k] = function () { const before = location.pathname + location.search; const r = o.apply(this, arguments); if (k === 'pushState' && before !== location.pathname + location.search) setTimeout(pageView, 60); else if (productNow()) productSeen(productNow()); return r; }; });
  addEventListener('popstate', () => setTimeout(pageView, 60));
  addEventListener('hashchange', () => { const pr = productNow(); if (pr) productSeen(pr); });

  /* add to cart and checkout */
  document.addEventListener('click', e => {
    const t = e.target && e.target.closest ? e.target.closest('#addBtn, #goCheckout, a[href$="checkout.html"], a[href="/checkout"]') : null; if (!t) return;
    if (t.id === 'addBtn') { if (t.disabled) return; const pr = productNow(); if (pr) send('ac', { pr }); }
    else once('co', () => send('co', { p: cleanPath() }));
  }, true);
  document.addEventListener('submit', e => {
    const f = e.target; if (!f || !f.getAttribute || f.getAttribute('id') !== 'addForm') return;
    const pr = (f.dataset && f.dataset.handle || productNow() || '').toLowerCase(); if (!SLUG.test(pr)) return;
    const b = e.submitter; if (b && b.disabled) return; send('ac', { pr });
  }, true);

  /* which parts of the home page were actually on screen */
  function watchSections() {
    if (!('IntersectionObserver' in window)) return;
    const names = new Map(), seenOn = [];
    const pick = () => Array.from(document.querySelectorAll('main [data-view="home"], main [data-view="shop"], main [data-view="about"], main [data-view="gallery"], main [data-view="contact"], main > section[id], main > section[aria-label]'));
    const io = new IntersectionObserver(list => list.forEach(en => {
      if (!en.isIntersecting) return; const n = names.get(en.target); if (!n || seenOn.indexOf(n) > -1) return;
      seenOn.push(n); once('sec:' + n, () => send('sec', { sec: n })); io.unobserve(en.target);
    }), { threshold: 0.35 });
    pick().forEach(s => { const n = (s.dataset.view || s.id || s.getAttribute('aria-label') || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24); if (n && !names.has(s)) { names.set(s, n); io.observe(s); } });
    /* sections that appear later (the page is swapped without a reload, or hidden panels open) */
    let mt = 0; new MutationObserver(() => { if (mt) return; mt = setTimeout(() => { mt = 0; scan(); }, 400); }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    function scan() { pick().forEach(s => { if (names.has(s)) return; const n = (s.dataset.view || s.id || s.getAttribute('aria-label') || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24); if (n) { names.set(s, n); io.observe(s); } }); }
  }

  window.H8Track = { send };
  const start = () => { pageView(); watchSections(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
