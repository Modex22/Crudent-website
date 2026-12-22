/* Crudent theme */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ============ load-in motion ============
   The entrance animations for everything that is on screen when the page opens are plain CSS (see the end of theme.css).
   This block handles what is further down the page, so it eases in when you scroll to it instead of finishing unseen:
     REVEAL  - elements hidden by CSS until they reach the screen, then eased in one after another
     WAIT    - tiles that already have their own entrance keyframes: those that start off-screen are paused until visible
     images  - lookbook photos fade in once they have really loaded
   It sits at the top of the file on purpose, so a script error further down can never leave anything hidden.
   If this block did not start within 6s (inline snippet in each page <head>) the CSS shows everything normally. */
(function motion() {
  const root = document.documentElement;
  if (root.classList.contains("rv-fail")) return;
  if (!("IntersectionObserver" in window) || !("MutationObserver" in window)) { root.classList.add("rv-fail"); return; }
  root.classList.add("rv-on");

  const REVEAL = ".site-foot .foot-news h2, .site-foot .news-field, .site-foot .foot-row > *, .reveal";
  const WAIT = ".card, .look-i, .pdp-media, .pdp-info > *, .acc-item";
  const STAGGER = ".card, .look-i";                       /* restart their stagger from the first one that appears together */
  const inOrder = (a, b) => (a.target.compareDocumentPosition(b.target) & 4 ? -1 : 1);

  /* reveal on scroll */
  const rio = new IntersectionObserver(es => {
    es.filter(e => e.isIntersecting).sort(inOrder).forEach((e, k) => {
      const el = e.target; rio.unobserve(el);
      el.style.setProperty("--rv-d", k * 90 + "ms");
      el.classList.add("rv-in");
      setTimeout(() => el.classList.add("rv-done"), k * 90 + 3200);   /* hands the element's own transitions back */
    });
  }, { threshold: 0 });

  /* un-pause tiles when they reach the screen */
  const wio = new IntersectionObserver(es => {
    es.filter(e => e.isIntersecting).sort(inOrder).forEach((e, k) => {
      const el = e.target; wio.unobserve(el);
      if (el.matches(STAGGER)) el.style.setProperty("--i", k);
      el.classList.remove("rv-wait");
    });
  }, { threshold: 0 });

  const seen = new WeakSet();
  function adopt(scope) {
    const hits = (sel) => {
      const out = scope.matches && scope.matches(sel) ? [scope] : [];
      return out.concat([...scope.querySelectorAll(sel)]);
    };
    hits(REVEAL).forEach(el => { if (!seen.has(el)) { seen.add(el); rio.observe(el); } });
    hits(".gal-s img").forEach(im => { if (im.complete) im.classList.add("img-ld"); });
    const vh = innerHeight;
    hits(WAIT).forEach(el => {
      if (seen.has(el)) return; seen.add(el);
      if (el.getBoundingClientRect().top <= vh * 0.96) return;   /* already on screen: its CSS animation plays right away */
      el.classList.add("rv-wait"); wio.observe(el);
    });
  }
  adopt(document);
  /* content that is added later: product tiles built for search results, lookbook photos, the next page after a soft navigation */
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) adopt(n); })))
    .observe(document.querySelector("main") || document.body, { childList: true, subtree: true });

  /* photos: fade in after they have really loaded (load events don't bubble, so listen while capturing) */
  const galLoaded = e => { if (e.target && e.target.matches && e.target.matches(".gal-s img")) e.target.classList.add("img-ld"); };
  document.addEventListener("load", galLoaded, true); document.addEventListener("error", galLoaded, true);
  setTimeout(() => $$(".card .pic").forEach(p => p.classList.add("fit-ready")), 12000);   /* if the rest of the script ever stalls, never leave tiles hidden */
  const photoIn = im => { if (im.matches && im.matches(".look-i img") && !im.classList.contains("img-in")) im.classList.add("img-in"); };
  document.addEventListener("load", e => { if (e.target && e.target.tagName === "IMG") photoIn(e.target); }, true);
  $$(".look-i img").forEach(im => { if (im.complete && im.naturalWidth) photoIn(im); });
})();

/* ============ music ============ */
const bgm = $("#bgm"), musicBtn = $("#music"), musicDock = $("#musicDock");
if (bgm && musicBtn && musicDock) {
const MUSIC_VOLUME = 0.55;
const musicTitle = $(".np-t", musicDock);
if (musicTitle) musicTitle.title = musicTitle.textContent;
/* The storefront requests playback on every page load. Browsers that block
   unmuted autoplay are handled by the first user gesture below. */
let wantMusic = true;
let fade = 0;
bgm.autoplay = true;
bgm.preload = "auto";
try { bgm.load(); } catch (e) {}

function paintMusic() {
  const on = !bgm.paused;
  const menuButton = $(".menu-btn");
  musicBtn.classList.toggle("is-on", on);
  musicDock.classList.toggle("is-playing", on);
  document.documentElement.classList.toggle("music-active", on);
  if (menuButton) menuButton.classList.toggle("music-playing", on);
  musicBtn.setAttribute("aria-pressed", String(on));
  musicBtn.setAttribute("aria-label", on ? "Turn music off" : "Turn music on");
}
function fadeVolume(to, ms, done) {
  const from = bgm.volume, t0 = performance.now(), id = ++fade;
  (function step(t) {
    if (id !== fade) return;
    const k = Math.min(1, (t - t0) / ms);
    try { bgm.volume = from + (to - from) * k; } catch (e) {}
    if (k < 1) requestAnimationFrame(step); else if (done) done();
  })(t0);
}
function startMusic() {
  if (window.H8_LOCKED) return Promise.resolve(false);   /* the closed screen has its own sound button (assets/lock.js) */
  if (parent !== window && new URLSearchParams(location.search).has("studio")) return Promise.resolve(false);
  ++fade;
  try { bgm.volume = 0; } catch (e) {}
  return bgm.play().then(() => { fadeVolume(MUSIC_VOLUME, 1400); paintMusic(); return true; }).catch(() => false);
}
function stopMusic() { bgm.autoplay = false; fadeVolume(0, 450, () => { bgm.pause(); paintMusic(); }); }

/* the button only appears once the track has loaded, so a missing file never shows a dead control */
bgm.addEventListener("loadedmetadata", () => { musicBtn.hidden = false; paintMusic(); });
bgm.addEventListener("error", () => { musicBtn.hidden = true; musicDock.classList.remove("is-playing"); });
bgm.addEventListener("pause", paintMusic);
bgm.addEventListener("play", paintMusic);
if (bgm.readyState >= 1) musicBtn.hidden = false;
/* The control belongs to the menu, so show it as soon as a track is configured;
   the error handler above still removes it if the asset cannot be loaded. */
if (bgm.getAttribute("src")) musicBtn.hidden = false;

musicBtn.addEventListener("click", () => {
  if (bgm.paused) {
    wantMusic = true; bgm.autoplay = true; startMusic();
  } else {
    wantMusic = false; stopMusic();
  }
});

/* Start as soon as the page is ready. If the browser refuses sound before any
   touch, the first tap, click or key press starts it instead. */
const GESTURES = ["pointerup", "touchend", "click", "keydown"];
function armFirstGesture() {
  const arm = e => {
    if (e.target && e.target.closest && e.target.closest("#music")) return;
    if (wantMusic && bgm.paused) startMusic();
  };
  GESTURES.forEach(n => window.addEventListener(n, arm, true));
  bgm.addEventListener("playing", () => GESTURES.forEach(n => window.removeEventListener(n, arm, true)), { once: true });
}
function beginMusic() {
  if (!wantMusic) return;
  startMusic().then(ok => { if (!ok) armFirstGesture(); });
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", beginMusic, { once: true });
else beginMusic();

const musicApi = window.CRUDENT_TRACKING_API_BASE || location.origin;
function musicSource(track) {
  if (typeof track.url !== "string" || !track.url) return null;
  try {
    const url = new URL(track.url, track.url.startsWith("/") ? musicApi : location.href);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url;
  } catch (e) { return null; }
}
fetch(new URL("/api/music", musicApi), { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(4500) })
  .then(response => response.ok ? response.json() : null)
  .then(track => {
    if (!track || typeof track.id !== "string" || typeof track.title !== "string") return;
    const url = musicSource(track);
    if (!url) return;
    if (musicTitle) { musicTitle.textContent = track.title; musicTitle.title = track.title; }
    if (new URL(bgm.src, location.href).href === url.href) return;
    ++fade;
    bgm.pause();
    bgm.src = url.href;
    bgm.autoplay = wantMusic;
    bgm.load();
    if (wantMusic) beginMusic();
  }).catch(() => {}); /* The bundled song remains available when the API is offline. */

/* pause when the tab is hidden, resume when it comes back */
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { if (!bgm.paused) { bgm.dataset.resume = "1"; bgm.pause(); } }
  else if (bgm.dataset.resume === "1") { bgm.dataset.resume = ""; if (wantMusic) startMusic(); }
});



/* ---- music keeps its place on full page loads (soft navigation below keeps it playing without any break) ---- */
try {
  const positionKey = () => "h8-pos:" + bgm.getAttribute("src");
  const seek = () => {
    const pos = +sessionStorage.getItem(positionKey()) || 0;
    if (pos > 0 && pos < (bgm.duration || 1e9) - 1) bgm.currentTime = pos;
  };
  if (bgm.readyState >= 1) seek();
  bgm.addEventListener("loadedmetadata", seek);
  let last = 0;
  const save = () => { try { if (bgm.currentTime > 0) sessionStorage.setItem(positionKey(), bgm.currentTime); } catch (e) {} };
  bgm.addEventListener("timeupdate", () => { if (Date.now() - last > 1000) { last = Date.now(); save(); } });
  addEventListener("pagehide", save);
} catch (e) {}
}

/* ---- slide-out menu ---- */
const menuEl = $("#menu"), scrimEl = $("#scrim");
function setMenu(open) {
  menuEl.classList.toggle("on", open); menuEl.classList.toggle("stagger", open);
  document.documentElement.classList.toggle("menu-open", open);
  menuEl.setAttribute("aria-hidden", String(!open)); scrimEl.classList.toggle("on", open);
  const mark = $(".menu-btn .menu-mark");
  if (mark && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    mark.classList.remove("spin-out", "spin-in"); void mark.offsetWidth;
    const motion = open ? "spin-out" : "spin-in";
    mark.classList.add(motion);
    mark.addEventListener("animationend", () => mark.classList.remove(motion), { once: true });
  }
  if (open) setTimeout(() => menuEl.classList.remove("stagger"), 1100);
}
document.addEventListener("click", e => { const b = e.target.closest("[data-menu]"); if (b) setMenu(b.dataset.menu === "open"); });
if (menuEl && scrimEl) {
  let start = null, dx = 0, lock = null;
  const resetSwipe = () => {
    start = null; dx = 0; lock = null;
    menuEl.style.transition = ""; menuEl.style.transform = "";
    scrimEl.style.transition = ""; scrimEl.style.opacity = "";
  };
  menuEl.addEventListener("touchstart", e => {
    if (e.touches.length !== 1 || !menuEl.classList.contains("on")) { resetSwipe(); return; }
    const t = e.touches[0];
    start = { x: t.clientX, y: t.clientY, time: Date.now() }; dx = 0; lock = null;
  }, { passive: true });
  menuEl.addEventListener("touchmove", e => {
    if (!start || lock === "y") return;
    if (e.touches.length !== 1) { resetSwipe(); return; }
    const t = e.touches[0], mx = t.clientX - start.x, my = t.clientY - start.y;
    if (lock === null) {
      if (Math.abs(mx) < 9 && Math.abs(my) < 9) return;
      lock = mx < 0 && Math.abs(mx) > Math.abs(my) * 1.2 ? "x" : "y";
    }
    if (lock !== "x") return;
    if (e.cancelable) e.preventDefault();
    dx = Math.max(0, -mx);
    menuEl.style.transition = "none"; menuEl.style.transform = "translate3d(" + -dx + "px,0,0)";
    scrimEl.style.transition = "none"; scrimEl.style.opacity = String(1 - Math.min(1, dx / (menuEl.offsetWidth || 1)));
  }, { passive: false });
  menuEl.addEventListener("touchend", () => {
    if (!start) return;
    const close = lock === "x" && (dx > menuEl.offsetWidth * .3 || (dx > 40 && dx / Math.max(1, Date.now() - start.time) > .5));
    resetSwipe();
    if (close) setMenu(false);
  });
  menuEl.addEventListener("touchcancel", resetSwipe);
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-back]"); if (!b) return;
  if (menuEl?.classList.contains("on")) { setMenu(false); return; }
  const prior = document.referrer;
  if (prior) { try { if (new URL(prior).origin === location.origin && history.length > 1) { history.back(); return; } } catch (e) {} }
  location.href = "index.html";
});
const catalogBase = window.CRUDENT_CATALOG_API_BASE;

/* Wait for the catalog before initializing code that indexes product and variant IDs. */
function initStorefrontCommerce(catalogUnavailable = false) {
document.addEventListener("keydown", e => { if (e.key !== "Escape") return; if (cartIsOpen()) closeCart(); else if (menuEl?.classList.contains("on")) setMenu(false); });

/* ---- cart: a drawer that slides over whatever page you are on ----
   The cart lives in the visitor's browser (localStorage). Product data comes from assets/products.js, settings from assets/config.js. */
const cartEl = $("#cartDrawer"), cartScrim = $("#cartScrim");
const CFG = window.H8_CONFIG || {}, PRODS = window.H8_PRODUCTS || [];
const VAR = {};
PRODS.forEach(p => p.variants.forEach(v => { if (CFG.limitToStock === false) v.s = null; VAR[v.id] = { p, v }; }));   /* v.en = the admin's own on/off switch for this variant (separate from running out of stock) */
/* A scheduled drop: p.launch is when it opens (the list only sends it while it is still in the future). Until then the product shows as "coming soon" and cannot be added to the cart;
   p.made = days a made-to-order piece takes to ship. The page reloads itself once when a drop opens. */
const dropDate = ms => new Date(ms).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
PRODS.forEach(p => { if (p.launch && p.launch > Date.now()) { p.soon = p.launch; p.variants.forEach(v => { v.a = false; v.soon = p.launch; }); p.available = false; } });
if (PRODS.some(p => p.soon)) { const t = setInterval(() => { if (PRODS.some(p => p.soon && p.soon <= Date.now())) { clearInterval(t); location.reload(); } }, 5000); }
const madeNote = p => p && p.made ? "Made to order · ships in about " + p.made + " days" : "";
const wait = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = c => "₦" + (c / 100).toLocaleString("en-US", { maximumFractionDigits: 0 });
function optText(t, kind) {                       /* "distress-value" -> "Distress value", "non-distressed" -> "Non-distressed", "2xl" -> "2XL" */
  let raw = String(t).trim(); if (kind === "name") raw = raw.replace(/[-_]/g, " ");
  if (kind === "value" && /^(xxs|xs|s|m|l|xl|xxl|2xl|3xl|4xl|5xl)$/i.test(raw)) return raw.toUpperCase();
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}
const CART_KEY = "h8-cart";
let CART = [];
function loadCart() {
  try { CART = (JSON.parse(localStorage.getItem(CART_KEY) || "[]") || []).filter(l => l && VAR[l.id] && l.q > 0); } catch (e) { CART = []; }
  const before = JSON.stringify(CART);
  trimCartToStock();
  if (JSON.stringify(CART) !== before) saveCart();
}
function saveCart() { if (!catalogUnavailable) try { localStorage.setItem(CART_KEY, JSON.stringify(CART)); } catch (e) {} }
const maxFor = id => { const e = VAR[id]; return e && e.v.s !== null && e.v.s !== undefined ? Math.max(0, e.v.s) : 0; };   /* 0 = no limit */
function trimCartToStock() {                              /* drop lines that sold out and cap the rest at what is left */
  CART = CART.filter(l => { const e = VAR[l.id]; return e && !e.p.soldOut && e.v.en !== false && !(e.v.s !== null && e.v.s !== undefined && e.v.s <= 0); });
  CART.forEach(l => { const m = maxFor(l.id); if (m > 0 && l.q > m) l.q = m; });
}
const cartCount = () => CART.reduce((a, l) => a + l.q, 0);
/* the flat service fee added to every order, in kobo (the server decides the real amount at payment) */
let SVC = Math.max(0, Math.floor(Number(window.H8_FEE)) || 0);
const cartTotal = () => CART.reduce((a, l) => a + VAR[l.id].v.p * l.q, 0);
const STG = window.H8_SETTINGS || {};
/* ---- deals: bundle ("buy 2, save 20% + a free gift"), "Complete the set" pairs and sale prices ----
   The browser only previews them; the server (priceOrder in api/_lib/util.js) works out the real price when the shopper pays. */
const BUN = window.H8_BUNDLES && window.H8_BUNDLES.enabled && Array.isArray(window.H8_BUNDLES.tiers) ? window.H8_BUNDLES.tiers.slice().sort((a, b) => a.qty - b.qty) : [];
const tierFor = n => BUN.reduce((best, t) => (n >= t.qty ? t : best), null);
const nextTier = n => BUN.find(t => t.qty > n) || null;
const tierOff = (t, sub) => (t && t.percent ? Math.min(sub, Math.round(sub * t.percent / 100)) : 0);
const tierLabel = t => "Bundle: buy " + t.qty + (t.percent ? ", save " + t.percent + "%" : "");
const tierWords = t => [t.percent ? t.percent + "% off" : "", t.gift ? "a free " + t.gift : ""].filter(Boolean).join(" + ");
const inBundle = l => !VAR[l.id].p.nb;                       /* products the owner left out of bundle deals neither count nor get the discount */
const SETS = []; PRODS.forEach(p => { if (p.set && !SETS.some(s => (s.a === p.handle && s.b === p.set.with) || (s.b === p.handle && s.a === p.set.with))) SETS.push({ a: p.handle, b: p.set.with, pct: p.set.pct }); });
function setCalc() {                                           /* same arithmetic as setDeals in util.js */
  const pool = []; CART.forEach(l => { const e = VAR[l.id]; for (let i = 0; i < l.q; i++) pool.push({ id: l.id, h: e.p.handle, p: e.v.p, used: false }); });
  let off = 0; const used = {};
  SETS.forEach(s => {
    const A = pool.filter(x => !x.used && x.h === s.a), B = pool.filter(x => !x.used && x.h === s.b), n = Math.min(A.length, B.length);
    for (let i = 0; i < n; i++) { [A[i], B[i]].forEach(x => { x.used = true; const r = used[x.id] || (used[x.id] = { q: 0, total: 0 }); r.q++; r.total += x.p; }); off += Math.round((A[i].p + B[i].p) * s.pct / 100); }
  });
  return { off, used };
}
const bundleCount = () => { const u = setCalc().used; return CART.reduce((n, l) => n + (inBundle(l) ? l.q - ((u[l.id] || {}).q || 0) : 0), 0); };
const bundleSub = () => { const u = setCalc().used; return CART.reduce((n, l) => n + (inBundle(l) ? VAR[l.id].v.p * l.q - ((u[l.id] || {}).total || 0) : 0), 0); };
/* what takes money off the cart: the bundle / set or the typed-in code, whichever saves more (never both), plus the bundle's free gift */
function dealFor(sub) {
  let code = null; try { code = coDisc; } catch (e) {}
  const t = tierFor(bundleCount()), so = setCalc().off, to = tierOff(t, bundleSub()), b = Math.min(sub, so + to), c = code ? discOff(sub) : 0;
  const bl = so > 0 ? "Bundle: set discount" + (to > 0 ? ", buy " + t.qty + (t.percent ? ", save " + t.percent + "%" : "") : "") : t ? tierLabel(t) : "";
  return { off: c > b ? c : b, label: c > b ? "Discount (" + code.code + ")" : b > 0 ? bl : "", gift: t && t.gift ? t.gift : "", bundleWins: b > 0 && b >= c, tier: t };
}
const lowN = () => { const n = Math.floor(Number(STG.stock && STG.stock.low)); return n >= 1 ? n : 5; };   /* "Only N left" shows at this many or fewer (Admin → Store settings) */
loadCart();

let cartOpener = null, cartQueue = Promise.resolve(), cartPending = 0, cartHideT = 0, cartMsgT = 0;
function cartIsOpen() { return !!cartEl && cartEl.classList.contains("on"); }

function openCart() {
  if (!cartEl || cartIsOpen()) return;
  clearTimeout(cartHideT);
  setMenu(false);
  cartOpener = document.activeElement;
  const root = document.documentElement;
  if (!root.classList.contains("cart-open")) {            /* lock the page behind without letting it jump when the scrollbar disappears */
    root.style.setProperty("--sbw", Math.max(0, innerWidth - root.clientWidth) + "px");
    root.classList.add("cart-open");
  }
  cartEl.classList.add("on", "stagger"); cartScrim.classList.add("on"); cartEl.setAttribute("aria-hidden", "false");
  setTimeout(() => cartEl.classList.remove("stagger"), 1200);
  const x = $(".cd-x", cartEl); if (x) x.focus({ preventScroll: true });
}
function closeCart(restoreFocus = true) {
  if (!cartIsOpen()) return;
  cartEl.classList.remove("on"); cartEl.setAttribute("aria-hidden", "true"); cartScrim.classList.remove("on");
  cartEl.style.transform = ""; cartScrim.style.opacity = "";
  clearTimeout(cartHideT);
  cartHideT = setTimeout(() => document.documentElement.classList.remove("cart-open"), 480);   /* unlock once it has slid away */
  if (restoreFocus && cartOpener && cartOpener.isConnected && cartOpener.focus) cartOpener.focus({ preventScroll: true });
}
function normalizeHeaderCartIcon() {
  document.querySelectorAll('.hdr-right a[href="#cart"][data-cart="open"]').forEach(link => {
    link.classList.add("shop-cart-icon");
    const svg = link.querySelector("svg");
    if (svg) {
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("width", "26");
      svg.setAttribute("height", "26");
      svg.setAttribute("aria-hidden", "true");
      svg.setAttribute("focusable", "false");
      svg.innerHTML = '<path fill-rule="evenodd" clip-rule="evenodd" d="M7 18c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zM1 2v2h2l3.6 7.59-1.35 2.45c-.16.28-.25.61-.25.96 0 1.1.9 2 2 2h12v-2H7.42c-.14 0-.25-.11-.25-.25l.03-.12L8.9 12h7.45c.75 0 1.41-.41 1.75-1.03L21.7 4H5.21l-.94-2H1zm16 16c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/>';
    }
  });
}
function setBadge(n) {
  const bd = $("#badge"); if (!bd) return;
  const cartLink = bd.closest(".shop-cart-icon");
  const was = +bd.textContent || 0;
  bd.textContent = n; bd.hidden = n < 1;
  if (cartLink) cartLink.classList.toggle("has-items", n > 0);
  if (n > was) { bd.classList.remove("pop"); void bd.offsetWidth; bd.classList.add("pop"); }
}
function showCartMsg(text) {
  const m = $("#cartMsg"); if (!m || !text) return;
  m.textContent = text; m.classList.add("on");
  clearTimeout(cartMsgT); cartMsgT = setTimeout(() => m.classList.remove("on"), 5000);
}
const XSVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>';
function cartMarkup() {
  const n = cartCount();
  let h = '<div class="cd" data-count="' + n + '"><div class="cd-head"><h2 id="cartTitle">Cart' + (n ? '<span class="cd-count" aria-label="' + n + ' items">' + n + '</span>' : "") + '</h2>' +
    '<button class="icon-btn cd-x" type="button" data-cart="close" aria-label="Close cart">' + XSVG + '</button></div><p class="cd-msg" id="cartMsg" role="status" aria-live="polite"></p>';
  if (!n) {
    h += '<div class="cd-empty"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1 12H6L5 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg><p>Your cart is empty.</p><a class="btn" href="shop.html" data-cart="close">Shop all</a></div>';
  } else {
    h += '<div class="cd-body"><ul class="cd-lines">';
    CART.forEach((l, i) => {
      const { p, v } = VAR[l.id], max = maxFor(l.id), key = esc(l.id), tot = v.p * l.q;
      const link = esc('product.html?' + new URLSearchParams({handle:p.handle,variant:v.id}));
      h += '<li class="cd-line" style="--i:' + i + '" data-key="' + key + '" data-max="' + max + '">' +
        '<a class="cd-pic" href="' + link + '" tabindex="-1" aria-hidden="true"><img src="' + esc(variantPhotos(p, v)[0]) + '" alt="" width="96" height="96" loading="lazy"></a>' +
        '<div class="cd-info"><div class="cd-top"><a class="cd-title" href="' + link + '">' + esc(p.title) + '</a><span class="cd-price">' + (v.w ? '<s class="was" data-cents="' + v.w * l.q + '">' + money(v.w * l.q) + '</s> ' : "") + '<span data-cents="' + tot + '">' + money(tot) + '</span></span></div>' +
        (p.options.length ? '<span class="opt-chips">' + p.options.map((o, k) => '<span class="opt-chip"><i>' + esc(optText(o, "name")) + '</i>' + esc(optText(v.o[k], "value")) + '</span>').join("") + '</span>' : "") + (p.made ? '<span class="made-note">' + esc(madeNote(p)) + '</span>' : "") +
        '<div class="cd-ctl"><div class="cd-qty" role="group" aria-label="Quantity for ' + esc(p.title) + '">' +
        '<button type="button" data-cart="dec" data-k="dec:' + key + '" aria-label="Decrease quantity"' + (l.q <= 1 ? ' aria-disabled="true"' : "") + '>&minus;</button>' +
        '<output class="cd-q" aria-live="polite">' + l.q + '</output>' +
        '<button type="button" data-cart="inc" data-k="inc:' + key + '" aria-label="Increase quantity"' + (max > 0 && l.q >= max ? ' aria-disabled="true"' : "") + '>+</button></div>' +
        '<button type="button" class="cd-rm" data-cart="rm" data-k="rm:' + key + '" aria-label="Remove ' + esc(p.title) + ' from cart">Remove</button></div></div></li>';
    });
    const sub = cartTotal(), dl = dealFor(sub), cnt = bundleCount(), nx = nextTier(cnt), mixed = CART.some(l => !inBundle(l));
    let deal = "";
    if (BUN.length && CART.some(inBundle)) {
      const got = dl.tier ? "You unlocked " + tierWords(dl.tier) + ". " : "";
      deal = '<div class="cd-deal' + (nx ? "" : " won") + '"><p>' + esc(nx ? got + "Add " + (nx.qty - cnt) + " more " + (mixed ? "bundle " : "") + "piece" + (nx.qty - cnt > 1 ? "s" : "") + " to get " + tierWords(nx) + "." : got.trim()) + '</p><i><b style="width:' + (nx ? Math.round(100 * cnt / nx.qty) : 100) + '%"></b></i></div>';
    }
    h += '</ul></div><div class="cd-foot">' + deal + '<div class="cd-row cd-sub"><span class="l">Subtotal</span><b data-cents="' + sub + '">' + money(sub) + '</b></div>' +
      (dl.off ? '<div class="cd-row cd-disc"><span class="l">' + esc(dl.label) + '</span><b data-cents="' + (-dl.off) + '">\u2212' + money(dl.off) + '</b></div>' : "") +
      (dl.gift ? '<div class="cd-row cd-gift"><span class="l">Free gift</span><b>' + esc(dl.gift) + '</b></div>' : "") +
      '<p class="cd-note">Shipping' + (SVC ? ' and a ' + money(SVC) + ' service fee are' : ' is') + ' calculated at checkout.</p>' +
      '<a class="btn cd-checkout" href="checkout.html">Checkout<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a>' +
      '<a class="cd-cont" href="shop.html" data-cart="close">Continue shopping</a></div>';
  }
  return h + "</div>";
}
/* swap in a freshly rendered drawer, keeping the scroll position and the focused control */
function paintCart(html) {
  const next = $(".cd", new DOMParser().parseFromString(html, "text/html")), cur = $(".cd", cartEl);
  if (!next || !cur) return;
  const msg = $("#cartMsg", cur), keepMsg = msg && msg.classList.contains("on") ? msg.textContent : "";
  const body = $(".cd-body", cur), top = body ? body.scrollTop : 0;
  const had = document.activeElement && cartEl.contains(document.activeElement) ? document.activeElement : null, key = had && had.dataset.k;
  cur.replaceWith(next);
  const nb = $(".cd-body", next); if (nb) nb.scrollTop = top;
  if (had) {
    const el = key && $('[data-k="' + CSS.escape(key) + '"]', next);
    ((el && el.getAttribute("aria-disabled") !== "true" ? el : $(".cd-x", next)) || next).focus({ preventScroll: true });
  }
  if (keepMsg) showCartMsg(keepMsg);
  setBadge(+next.dataset.count || 0);
  applyCurrency();
}
function renderCart() { if (cartEl) paintCart(cartMarkup()); setBadge(cartCount()); if (typeof renderCheckout === "function") renderCheckout(); }
/* changes run one after another; the drawer is only repainted when the last one finishes, so quick taps on + never flicker */
function cartOp(fn) {
  cartPending++; if (cartEl) cartEl.classList.add("is-busy");
  const p = cartQueue.then(fn);
  cartQueue = p.catch(() => {});
  return p.finally(() => { if (--cartPending === 0 && cartEl) cartEl.classList.remove("is-busy"); });
}
/* resolves with a note to show the shopper when the stock limit trimmed what they asked for */
function addToCart(items) {
  return cartOp(async () => {
    let note = "";
    items.forEach(it => {
      const e = VAR[it.id]; if (!e || !e.v.a) return;
      const max = maxFor(it.id), l = CART.find(x => x.id === it.id), want = (l ? l.q : 0) + it.quantity, q = max > 0 ? Math.min(max, want) : want;
      if (max > 0 && want > max) note = "Only " + max + " available. That’s all in your cart.";
      if (l) l.q = q; else CART.push({ id: it.id, q });
    });
    saveCart(); renderCart();
    return note;
  });
}
function changeLine(key, quantity, removing) {
  return cartOp(async () => {
    if (removing) await wait(340);
    const l = CART.find(x => x.id === key);
    if (l) { if (quantity <= 0) CART = CART.filter(x => x !== l); else l.q = quantity; }
    saveCart();
    if (cartPending === 1) renderCart();
  });
}
function syncQty(li, q) {
  const max = +li.dataset.max || 0;
  $(".cd-q", li).textContent = q;
  $('[data-cart="dec"]', li).setAttribute("aria-disabled", String(q <= 1));
  $('[data-cart="inc"]', li).setAttribute("aria-disabled", String(max > 0 && q >= max));
}
function collapseLine(li) {
  li.style.height = li.offsetHeight + "px"; void li.offsetHeight;
  li.classList.add("is-out");
}
document.addEventListener("click", e => {
  const t = e.target.closest("[data-cart]");
  if (!t) { const a = e.target.closest("#cartDrawer a[href]"); if (a && !e.metaKey && !e.ctrlKey && !e.shiftKey && !a.target) closeCart(false); return; }
  const act = t.dataset.cart;
  if (act === "open") { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); openCart(); return; }
  if (act === "close") { closeCart(!t.matches("a[href]")); return; }
  const li = t.closest(".cd-line"); if (!li) return;
  e.preventDefault();
  if (t.getAttribute("aria-disabled") === "true" || li.classList.contains("is-out")) return;
  let q = +$(".cd-q", li).textContent || 1;
  if (act === "inc") q++; else if (act === "dec") q--; else if (act === "rm") q = 0;
  if (q === 0) collapseLine(li); else syncQty(li, q);
  changeLine(li.dataset.key, q, q === 0);
}, true);
/* the same cart in another tab */
addEventListener("storage", e => { if (e.key === CART_KEY) { loadCart(); renderCart(); } });


/* keep Tab inside the open cart */
document.addEventListener("keydown", e => {
  if (e.key !== "Tab" || !cartIsOpen()) return;
  const f = $$('a[href], button, input, [tabindex]:not([tabindex="-1"])', cartEl).filter(x => !x.disabled && x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (!cartEl.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
  else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

/* swipe the cart to the right to put it away (touch screens) */
if (cartEl) {
  let sx = 0, sy = 0, dx = 0, t0 = 0, lock = null, drag = false;
  cartEl.addEventListener("touchstart", e => {
    if (e.touches.length !== 1) { lock = "y"; return; }
    const t = e.touches[0]; sx = t.clientX; sy = t.clientY; dx = 0; t0 = Date.now(); lock = null; drag = false;
  }, { passive: true });
  cartEl.addEventListener("touchmove", e => {
    if (lock === "y" || !e.touches.length) return;
    const t = e.touches[0], mx = t.clientX - sx, my = t.clientY - sy;
    if (lock === null) { if (Math.abs(mx) < 9 && Math.abs(my) < 9) return; lock = mx > 0 && Math.abs(mx) > Math.abs(my) * 1.2 ? "x" : "y"; }
    if (lock !== "x") return;
    drag = true; dx = Math.max(0, mx);
    cartEl.style.transition = "none"; cartEl.style.transform = "translate3d(" + dx + "px,0,0)";
    cartScrim.style.transition = "none"; cartScrim.style.opacity = String(1 - Math.min(1, dx / (cartEl.offsetWidth || 1)));
  }, { passive: true });
  const release = () => {
    if (!drag) return; drag = false;
    cartEl.style.transition = ""; cartScrim.style.transition = "";
    if (dx > cartEl.offsetWidth * .3 || (dx > 40 && dx / Math.max(1, Date.now() - t0) > .5)) closeCart();
    else { cartEl.style.transform = ""; cartScrim.style.opacity = ""; }
  };
  cartEl.addEventListener("touchend", release); cartEl.addEventListener("touchcancel", release);
}

/* ---- currency dropdown (display only; checkout is charged in the store currency) ---- */
const RATES = { NGN: 1 };
const SYM = { NGN: "₦", USD: "$", GBP: "£", EUR: "€", CAD: "CA$", GHS: "GH₵" };
const shopCur = document.body.dataset.shopCur;
let cur = shopCur; try { cur = localStorage.getItem("h8-cur") || shopCur; } catch (e) {}
if (!Object.hasOwn(SYM, cur)) cur = shopCur;
const day = 86400000;
const rateKey = 'crudent.ngn-rates.v1';
let snapshot, updating, rateTimer, rateUnavailable = false;
function acceptRates(data) {
  if (!data || !Number.isFinite(data.checkedAt) || data.checkedAt > Date.now()+day ||
      !(Date.parse(data.asOf) >= Date.now()-7*day) || Date.parse(data.asOf) > Date.now()+day ||
      data.rates?.NGN !== 1 || !Object.keys(SYM).every(code => Number.isFinite(data.rates[code]) && data.rates[code] > 0)) return false;
  snapshot = data;
  for (const code of Object.keys(SYM)) RATES[code] = data.rates[code];
  return true;
}
try { acceptRates(JSON.parse(localStorage.getItem(rateKey))); } catch {}
async function refreshCurrency() {
  clearTimeout(rateTimer);
  if (cur === shopCur || updating) return;
  if (snapshot && Date.parse(snapshot.asOf) < Date.now()-7*day) {
    snapshot = null;
    for (const code of Object.keys(SYM)) if (code !== shopCur) delete RATES[code];
    applyCurrency();
  }
  const remaining = snapshot && Math.min(snapshot.checkedAt+day, Date.parse(snapshot.asOf)+7*day) - Date.now();
  if (remaining > 0) {
    rateTimer = setTimeout(refreshCurrency, remaining + 1000);
    return;
  }
  updating = true;
  try {
    const {ok, j} = await apiJson('/api/rates', {signal: AbortSignal.timeout(8000)});
    if (!ok || !acceptRates(j)) throw Error('No usable exchange rates');
    rateUnavailable = false;
    try { localStorage.setItem(rateKey, JSON.stringify(snapshot)); } catch {}
  } catch {
    rateUnavailable = true;
  } finally {
    updating = false;
    applyCurrency();
    if (cur !== shopCur) {
      const next = snapshot && Math.min(snapshot.checkedAt+day, Date.parse(snapshot.asOf)+7*day) - Date.now();
      rateTimer = setTimeout(refreshCurrency, next > 0 ? next+1000 : 900000);
    }
  }
}
/* an amount in store-currency cents, written in the currency the shopper picked (the store currency when no other is picked) */
function inCur(cents) {
  if (cur === shopCur || !RATES[cur] || !RATES[shopCur]) return money(cents);
  const raw = cents / 100 * RATES[cur] / RATES[shopCur], a = Math.abs(raw), d = cur === "NGN" ? 0 : 2;
  return (raw < 0 ? "\u2212" : "") + SYM[cur] + a.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}
function paint(el) {
  if (el.dataset.orig === undefined) el.dataset.orig = el.textContent;
  el.textContent = cur !== shopCur && RATES[cur] && RATES[shopCur] ? inCur(+el.dataset.cents) : el.dataset.orig;
}
/* checkout: what an applied discount code takes off right now (the same sum the server does; the server has the final say when you pay).
   A code that needs a minimum order simply stops counting if the cart drops below it. */
function discOff(sub) {
  if (!coDisc || sub < (coDisc.minSubtotal || 0)) return 0;
  const off = coDisc.type === "percent" ? Math.round(sub * Math.min(coDisc.value, 100) / 100) : Math.round(coDisc.value);
  return Math.max(0, Math.min(off, sub));
}
/* checkout: the "Pay" button and the line saying what is really charged follow the chosen currency too */
function paintPay() {
  const f = $("#coForm"), lbl = f && $(".lbl", f); if (!lbl) return;
  const sub = cartTotal(), due = sub - dealFor(sub).off + SVC, ship = coCour ? coCour.kobo : (coShip && coRates && coRates[coShip] ? coRates[coShip].kobo : null);
  if (!f.dataset.busy) lbl.textContent = ship === null ? "Pay now" : "Pay " + inCur(due + ship);
  const ch = $("#coCharge"); if (!ch) return;
  const foreign = cur !== shopCur && RATES[cur] && ship !== null; ch.hidden = !foreign;
  if (foreign) ch.textContent = "Shown in " + cur + " as an estimate. You’ll be charged " + money(due + ship) + " in naira at payment.";
}
function setPrice(el, cents, shown) { el.dataset.cents = cents; el.dataset.orig = shown; paint(el); }
function applyCurrency() {
  $$("[data-cents]:not(.size)").forEach(paint);
  const n = $("#curNote");
  if (n) {
    n.hidden = cur === shopCur;
    n.textContent = snapshot ? "Estimate as of " + snapshot.asOf + ". You pay in NGN at checkout."
      : rateUnavailable ? "Rates unavailable. Prices shown in NGN." : "Updating exchange rates…";
  }
  if ($("#coTotal")) paintPay();
}
const curSel = $("#curSel"), menuCurSel = $("#menuCurSel"), curControls = [curSel, menuCurSel].filter(Boolean);
let syncingCur = false;
function chooseCurrency(source) {
  if (syncingCur) return;
  cur = source.value;
  try { localStorage.setItem("h8-cur", cur); } catch (e) {}
  syncingCur = true;
  curControls.forEach(s => { if (s !== source) { s.value = cur; s.dispatchEvent(new Event("change", { bubbles: true })); } });
  syncingCur = false;
  applyCurrency();
  refreshCurrency();
}
if (STG.currency && STG.currency.on === false) { curControls.forEach(s => { const w = s.closest(".cur-wrap"); if (w) w.remove(); }); cur = shopCur; }   /* switched off in Admin → Store settings */
else refreshCurrency();
if (curControls.length) {
  if (!RATES[shopCur]) curControls.forEach(s => { const w = s.closest(".cur-wrap"); if (w) w.remove(); });
  else curControls.forEach(s => { s.value = cur; s.addEventListener("change", () => chooseCurrency(s)); });
}

/* ---- currency / country picker ----
   The footer <select> stays in the page (it holds the value and is the fallback without JS), but is hidden behind a styled button + list
   that opens upwards. Choosing an item sets the select and fires its normal "change", so nothing else has to know about the picker. */
function enhanceCurrency(wrap) {
  const sel = $("select", wrap); if (!sel || wrap.dataset.enh) return;
  wrap.dataset.enh = "1"; wrap.classList.add("is-enh");
  const NS = "http://www.w3.org/2000/svg";
  const icon = (cls, d) => { const s = document.createElementNS(NS, "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); if (cls) s.setAttribute("class", cls); d.forEach(x => { const e = document.createElementNS(NS, x[0]); for (const k in x[1]) e.setAttribute(k, x[1][k]); s.appendChild(e); }); return s; };
  const fill = (node, text) => {                       /* "NGN ₦" -> bold code + muted symbol; anything else (e.g. "Nigeria (NGN)") is shown as is */
    const m = /^([A-Z]{3})\s+(\S+)$/.exec(text.trim()); node.textContent = "";
    if (m) { const b = document.createElement("b"); b.textContent = m[1]; const sp = document.createElement("span"); sp.textContent = m[2]; node.append(b, sp); }
    else node.textContent = text.trim();
  };
  const btn = document.createElement("button"); btn.type = "button"; btn.className = "cur-btn";
  btn.setAttribute("aria-haspopup", "listbox"); btn.setAttribute("aria-expanded", "false");
  const lab = $("label", wrap); if (lab) btn.setAttribute("aria-label", lab.textContent.trim());
  const val = document.createElement("span"); val.className = "cur-val";
  btn.append(icon("", [["circle", { cx: 12, cy: 12, r: 9 }], ["path", { d: "M3 12h18M12 3c2.6 2.8 3.9 5.8 3.9 9S14.6 18.2 12 21c-2.6-2.8-3.9-5.8-3.9-9S9.4 5.8 12 3z" }]]), val, icon("chev", [["path", { d: "M6 9l6 6 6-6" }]]));
  const menu = document.createElement("ul"); menu.className = "cur-menu"; menu.setAttribute("role", "listbox"); menu.hidden = true;
  const items = [...sel.options].map(o => {
    const li = document.createElement("li"); li.setAttribute("role", "option"); li.tabIndex = -1; li.dataset.v = o.value; fill(li, o.textContent);
    li.append(icon("tick", [["path", { d: "M5 12.5l4.5 4.5L19 7.5" }]]));
    menu.appendChild(li); return li;
  });
  const paint = () => { const o = sel.options[sel.selectedIndex]; if (o) fill(val, o.textContent); items.forEach(li => li.setAttribute("aria-selected", String(li.dataset.v === sel.value))); };
  const isOpen = () => !menu.hidden;
  const close = (back) => { if (!isOpen()) return; menu.hidden = true; menu.classList.remove("on"); wrap.classList.remove("open"); btn.setAttribute("aria-expanded", "false"); if (back) btn.focus(); };
  const open = () => { menu.hidden = false; void menu.offsetWidth; menu.classList.add("on"); wrap.classList.add("open"); btn.setAttribute("aria-expanded", "true"); const on = items.find(li => li.getAttribute("aria-selected") === "true") || items[0]; if (on) { on.focus(); on.scrollIntoView({ block: "nearest" }); } };
  const choose = li => { if (li.dataset.v !== sel.value) { sel.value = li.dataset.v; sel.dispatchEvent(new Event("change", { bubbles: true })); } paint(); close(true); };
  btn.addEventListener("click", () => (isOpen() ? close() : open()));
  btn.addEventListener("keydown", e => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open(); } });
  menu.addEventListener("click", e => { const li = e.target.closest("li"); if (li) choose(li); });
  menu.addEventListener("keydown", e => {
    const i = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); items[Math.min(items.length - 1, i + 1)].focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); items[Math.max(0, i - 1)].focus(); }
    else if (e.key === "Home") { e.preventDefault(); items[0].focus(); }
    else if (e.key === "End") { e.preventDefault(); items[items.length - 1].focus(); }
    else if ((e.key === "Enter" || e.key === " ") && i >= 0) { e.preventDefault(); choose(items[i]); }
    else if (e.key === "Escape") { e.preventDefault(); close(true); }
    else if (e.key === "Tab") close();
  });
  document.addEventListener("pointerdown", e => { if (!wrap.contains(e.target)) close(); });
  const pick = document.createElement("div"); pick.className = "cur-pick"; pick.append(btn, menu);
  sel.after(pick); paint();                              /* sits right after the select, so the "estimates only" note stays underneath */
}
$$(".cur-wrap").forEach(enhanceCurrency);

/* ---- pages ---- */
let heroIO = null, heroEl = null;
function loadHero() {
  const v = $("#heroVideo"); if (!v) { if (heroIO) { heroIO.disconnect(); heroIO = heroEl = null; } return; }
  v.muted = true;
  if (getComputedStyle(v).display === "none") { v.pause(); return; } // logo view: don't download the video
  if (heroEl === v) return;
  if (heroIO) heroIO.disconnect();
  heroEl = v;
  /* the video sits below the slideshow: start loading when it is within ~a screen of view, play only while visible */
  heroIO = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting && !window.H8_LOCKED && getComputedStyle(v).display !== "none") {
      if (!v.getAttribute("src")) v.src = v.dataset.src;
      v.play().catch(() => {});
    } else v.pause();
  }), { rootMargin: "100% 0px" });
  heroIO.observe(v.parentElement);
}
window.addEventListener("h8:wake", () => { heroEl = null; loadHero(); });
window.addEventListener("load", loadHero);
window.addEventListener("resize", loadHero); // rotating a tablet switches views

function variantPhotos(product, variant) {
  const color = variant?.o?.[1]?.trim().toLowerCase();
  const photos = color && product.colorwayImages?.[color];
  return Array.isArray(photos) && photos.length ? photos : product.images;
}
function paintGallery(product, photos) {
  const gal = $("#gal");
  if (!gal) return;
  gal.innerHTML = photos.map(src => '<div class="gal-s"><img src="' + esc(src) + '" alt="' + esc(product.title) + '" width="1400" draggable="false" decoding="async"></div>').join("");
  const dots = $("#dots");
  if (dots) dots.innerHTML = photos.map((_, i) => "<i" + (!i ? ' class="on"' : "") + "></i>").join("");
  gal.style.touchAction = photos.length < 2 ? "pan-y pinch-zoom" : "";
  gal.scrollTo({left:0,behavior:"instant"});
}
function initGallery() {
  const g = $("#gal"); if (!g) return;
  const slides = $$(".gal-s", g);
  const upd = () => { const i = Math.round(g.scrollLeft / (g.clientWidth || 1)); $$("#dots i").forEach((d, k) => d.classList.toggle("on", k === i)); };
  g.addEventListener("scroll", upd, { passive: true }); upd();
  $$("[data-gal]").forEach(b => b.onclick = () => g.scrollBy({ left: (b.dataset.gal === "next" ? 1 : -1) * g.clientWidth, behavior: "smooth" }));
  /* keep the current photo centred if the phone is rotated or the window is resized */
  let w = g.clientWidth;
  addEventListener("resize", () => { if (!g.isConnected || g.clientWidth === w) return; const i = Math.round(g.scrollLeft / (w || 1)); w = g.clientWidth; g.scrollTo({ left: i * w }); });
  /* a single photo has nothing to swipe, so leave the gesture to the page */
  if (slides.length < 2) g.style.touchAction = "pan-y pinch-zoom";
}
/* a product page for something that was removed in the admin (old links, bookmarks, search engines) */
function showGone() {
  const box = $(".pdp"); if (!box) return;
  document.title = "Product unavailable | Crudent";
  const robots = document.createElement("meta"); robots.name = "robots"; robots.content = "noindex"; document.head.appendChild(robots);
  const note = catalogUnavailable ? 'We couldn’t load the catalog. Please refresh and try again.' : 'It may have been removed from the shop.';
  box.innerHTML = '<div class="pdp-gone"><h1>This product isn\u2019t available</h1><p>' + note + '</p><a class="btn" href="shop.html">Back to the shop</a></div>';
}
/* product.html is one shared page for every product added in the admin. On a full page load its own inline script fills it in from ?handle=,
   but clicking a shop card swaps only <main> and never runs page scripts, so the page would keep showing the first product built into it.
   This fills the page in for the product named in the address, whichever way the page was opened. */
function fillProductPage(form, p) {
  if (!form || !p) return;
  document.title = p.title + " | Crudent";
  const h = $(".pdp-info h1"); if (h) h.textContent = p.title;
  form.dataset.handle = p.handle;
  const groups = (p.options || []).map((name, i) => {
    const vals = [...new Set(p.variants.map(v => v.o[i]).filter(Boolean))];
    return '<span class="opt-label" id="optLabel' + i + '">' + esc(name) + '</span><div class="sizes" role="radiogroup" aria-labelledby="optLabel' + i + '" data-opt="' + i + '" data-name="' + esc(name) + '">' +
      vals.map((v, j) => '<button type="button" class="size" role="radio" data-opt="' + i + '" data-val="' + esc(v) + '" aria-checked="' + (!j) + '">' + esc(v) + "</button>").join("") + "</div>";
  }).join("");
  $$(".sizes, .opt-label", form).forEach(x => x.remove());
  const q = $("#qtyInput", form); if (q) q.insertAdjacentHTML("beforebegin", groups);
  const desc = $(".acc-rich"); if (desc) desc.textContent = p.text || "";
  const first = p.variants[0], id = $("#variantId", form), price = $("#pdpPrice");
  if (first) {
    if (id) id.value = first.id;
    if (price) { price.dataset.cents = first.p; price.textContent = money(first.p); }
  }
}
function initProduct() {
  stockHook = null;
  const form = $("#addForm"); if (!form) return;
  /* H8_PRODUCTS is an array whenever the product list loaded (even an empty one); if it did not load at all we leave the page as it is */
  const query = new URLSearchParams(location.search);
  const previewHandle = window.parent !== window && query.has("studio") && PRODS[0]?.handle;
  const wantHandle = query.get("handle") || previewHandle || form.dataset.handle;
  if (Array.isArray(window.H8_PRODUCTS) && !PRODS.some(p => p.handle === wantHandle)) { showGone(); return; }
  if (catalogBase || form.dataset.handle !== wantHandle) fillProductPage(form, PRODS.find(p => p.handle === wantHandle));
  let qty = 1;
  /* every variant (options, price, stock) comes from assets/products.js; the shopper picks one value per option row */
  const prod = PRODS.find(p => p.handle === form.dataset.handle);
  const V = prod ? prod.variants : []; V.forEach(v => { v.m = money(v.p); });   /* the live objects, so /api/stock updates show up here */
  const groups = $$(".sizes[data-opt]", form);
  const sel = groups.map(g => { const c = $('.size[aria-checked="true"]', g); return c ? c.dataset.val : null; });
  const sizeIdx = Math.max(0, groups.findIndex(g => /^size$/i.test(g.dataset.name || "")));
  const addBtn = $('button[name="add"]', form), nowBtn = $('button[name="checkout"]', form), lblEl = $(".lbl", form);
  const same = (o, pick) => pick.every((x, i) => x === null || x === o[i]);
  const find = pick => V.find(v => same(v.o, pick));
  let curV = V.find(v => v.id === new URLSearchParams(location.search).get("variant")) || find(sel) || V.find(v => v.id === $("#variantId").value) || V[0] || null;
  const sc = $("#scarce");
  /* size chart: this product's own (Admin → Products), else the store-wide one (Admin → Store settings → Size chart) */
  (function sizeChart() {
    const txt = (prod && prod.chart) || (STG.info && STG.info.sizes) || "", img = (prod && prod.chartImg) || "", acc = $(".acc"); if (!acc || !(txt || img) || $("#pChart")) return;
    const out = []; let rows = [];
    const flush = () => { if (!rows.length) return; out.push('<div class="tbl"><table><thead><tr>' + rows[0].map(c => "<th>" + esc(c) + "</th>").join("") + "</tr></thead><tbody>" + rows.slice(1).map(r => '<tr data-size="' + esc(r[0]) + '">' + r.map(c => "<td>" + esc(c) + "</td>").join("") + "</tr>").join("") + "</tbody></table></div>"); rows = []; };
    String(txt).split("\n").forEach(line => { const t = line.trim(); if (!t) { flush(); return; } if (t.includes("|")) rows.push(t.replace(/^\||\|$/g, "").split("|").map(c => c.trim())); else { flush(); out.push("<p>" + esc(t) + "</p>"); } });
    flush();
    const det = document.createElement("details"); det.className = "acc-item"; det.id = "pChart";
    det.innerHTML = '<summary><span>Size chart</span><i class="acc-chev" aria-hidden="true"></i></summary><div class="acc-body"><div class="guide chart-body">' + (img ? '<img class="chart-img" src="' + esc(img) + '" alt="Size chart for ' + esc(prod.title) + '" loading="lazy">' : "") + out.join("") + "</div></div>";
    acc.insertBefore(det, acc.children[1] || null);
  })();
  /* stock for the chosen variant, from the stock counts in products.csv (null = not tracked / unlimited) */
  const stock = () => { const n = curV ? curV.s : parseInt(sc && sc.dataset.stock, 10); return Number.isFinite(n) ? n : null; };
  const maxQty = () => { const n = stock(); return n !== null && n > 0 ? Math.min(10, n) : 10; };
  const setQty = n => { qty = Math.max(1, Math.min(maxQty(), n)); $("#qtyOut").textContent = qty; $("#qtyInput").value = qty; };
  const sizeVal = () => (groups.length ? sel[sizeIdx] : null);
  const showStock = () => {
    if (!sc) return;
    const n = stock(), low = (STG.stock && STG.stock.low) ? lowN() : (+sc.dataset.low || 5), sb = groups.length && $('.size[aria-checked="true"]', groups[sizeIdx]), sz = sb ? sb.textContent.trim() : null;
    const on = curV?.a && n !== null && n > 0 && n <= low;
    sc.hidden = !on; if (!on) return;
    $(".txt", sc).textContent = "Only " + n + " left" + (sc.dataset.multi && sz ? " in " + sz : "");
    $$(".pips i", sc).forEach((p, k) => p.classList.toggle("on", k < n));
    sc.classList.remove("tick"); void sc.offsetWidth; sc.classList.add("tick");
  };
  const nz = v => String(v).trim().toLowerCase().replace(/^xxl$/, "2xl");   /* the size chart may say XXL while the variant says 2xl */
  const mark = () => { const sz = sizeVal(); $$(".guide tbody tr").forEach(r => r.classList.toggle("on", !!sz && nz(r.dataset.size) === nz(sz))); };
  /* repaint the buttons: the chosen value of each row is filled in; a value that can't be bought with the other choices is struck through (still clickable) */
  const paintOpts = () => {
    groups.forEach((g, i) => $$(".size", g).forEach(b => {
      const pick = sel.map((x, k) => (k === i ? b.dataset.val : x));
      const v = find(pick);
      b.setAttribute("aria-checked", String(sel[i] === b.dataset.val));
      if (!v || !v.a) b.setAttribute("data-out", "1"); else b.removeAttribute("data-out");
    }));
  };
  const paintBuy = () => {
    const ok = !curV || curV.a, soon = curV && curV.soon, pp = curV && VAR[curV.id] ? VAR[curV.id].p : null;
    if (addBtn) addBtn.disabled = !ok; if (nowBtn) nowBtn.disabled = !ok;
    if (lblEl) lblEl.textContent = soon ? "Coming soon" : ok ? "Add to cart" : "Sold out";
    const note = soon ? "Drops " + dropDate(soon) + "." : madeNote(pp); let mn = $("#madeNote");
    if (note && !mn && addBtn && addBtn.parentNode) { mn = document.createElement("p"); mn.id = "madeNote"; mn.className = "made-note"; (nowBtn || addBtn).parentNode.insertAdjacentElement("afterend", mn); }
    if (mn) { mn.textContent = note; mn.hidden = !note; }
    /* a size that is counted and has run out gets a "Notify me" form (api/_lib/waitlist.js); a size the owner switched off (en = false) does not */
    const out = !!curV && !curV.soon && curV.en !== false && curV.s !== null && curV.s !== undefined && curV.s <= 0, wf = $("#pWait");
    if (wf) {
      wf.hidden = !out;
      if (out) {
        let on = false; try { on = !!localStorage.getItem("h8-wait:" + curV.id); } catch (e) {}
        wf.dataset.id = curV.id;
        $("#pWaitText").textContent = (curV.o && curV.o.length ? curV.o.join(" / ").toUpperCase() + " is sold out. " : "Sold out. ") + (on ? "You are on the list for this one." : "Leave your email and we will tell you when it is back.");
        $("#pWaitMsg").textContent = "";
      }
    }
  };
  /* a product on sale: the regular price struck through and the percent off, above the real price */
  const paintSale = () => {
    const pp = $("#pdpPrice"); if (!pp) return;
    let row = $("#pdpSale");
    if (curV && curV.w && prod && prod.sale) {
      if (!row) { row = document.createElement("div"); row.id = "pdpSale"; row.className = "pdp-sale"; row.innerHTML = '<s class="was" id="pdpWas"></s><span class="sale-tag">-' + prod.sale + '%</span>'; pp.parentNode.insertBefore(row, pp); }
      setPrice($("#pdpWas"), curV.w, money(curV.w)); row.hidden = false;
    } else if (row) row.hidden = true;
  };
  /* "Complete the set": the partner product, a size for each, the set price and one button that puts both in the cart */
  const partner = prod && prod.set ? PRODS.find(x => x.handle === prod.set.with) : null;
  let setBox = null, setPv = "";
  if (partner) { const acc = $(".acc"); if (acc && acc.parentNode) { setBox = document.createElement("div"); setBox.id = "pSet"; setBox.className = "pset"; setBox.hidden = true; acc.parentNode.insertBefore(setBox, acc); } }
  const paintSet = () => {
    if (!setBox) return;
    if (!curV || !partner.variants.some(x => x.a) || !V.some(x => x.a)) { setBox.hidden = true; return; }
    let pv = partner.variants.find(x => x.id === setPv); if (!pv) pv = partner.variants.find(x => x.a); setPv = pv.id;
    const a = curV, full = a.p + pv.p, off = Math.round(full * prod.set.pct / 100), key = [a.id, pv.id, !!a.a, !!pv.a, cur].join("|");
    setBox.hidden = false; if (setBox.dataset.key === key) return; setBox.dataset.key = key;
    const lab = x => x.o.join(" / ") || "One size";
    const pick = (id, pr, chosen) => pr.variants.some(x => x.o.length) ? '<label class="pset-l" for="' + id + '">' + esc((pr.options || []).map(o => optText(o, "name")).join(" / ") || "Size") + '</label><select id="' + id + '">' + pr.variants.map(x => '<option value="' + esc(x.id) + '"' + (x.id === chosen.id ? " selected" : "") + (x.a ? "" : " disabled") + ">" + esc(lab(x)) + (x.a ? "" : " (sold out)") + "</option>").join("") + "</select>" : "";
    const img = pr => '<img src="' + esc(pr.images[0] || "assets/placeholder.svg") + '" alt="' + esc(pr.title) + '" loading="lazy" decoding="async">';
    setBox.innerHTML = '<p class="pset-t">Complete the set</p><p class="pset-s">Pair the ' + esc(prod.title) + " with the " + esc(partner.title) + ".</p>" +
      '<div class="pset-pics">' + img(prod) + "<span>+</span>" + img(partner) + "</div>" + pick("psA", prod, a) + pick("psB", partner, pv) +
      '<p class="pset-tot">Set total <s class="was" data-cents="' + full + '">' + money(full) + '</s> <b data-cents="' + (full - off) + '">' + money(full - off) + "</b></p>" +
      '<p class="pset-save">Save <span data-cents="' + off + '">' + money(off) + "</span> (" + prod.set.pct + "%). Automatic set discount.</p>" +
      '<button type="button" class="btn" id="psAdd"' + (a.a && pv.a ? "" : " disabled") + ">Add set to cart</button>";
    applyCurrency();
  };
  if (setBox) {
    setBox.addEventListener("change", e => {
      if (e.target.id === "psA") { const v = V.find(x => x.id === e.target.value); if (v) { v.o.forEach((x, k) => { sel[k] = x; }); curV = v; refresh(); } }
      else if (e.target.id === "psB") { setPv = e.target.value; paintSet(); }
    });
    setBox.addEventListener("click", e => {
      const b = e.target.closest("#psAdd"); if (!b || b.disabled) return;
      const pv = partner.variants.find(x => x.id === setPv); if (!pv || !curV || !curV.a || !pv.a) return;
      b.disabled = true;
      addToCart([{ id: curV.id, quantity: 1 }, { id: pv.id, quantity: 1 }]).then(note => { openCart(); if (note) showCartMsg(note); }).catch(() => {}).finally(() => { b.disabled = false; });
    });
  }
  let displayedPhotos;
  const refresh = () => {
    if (curV) {
      const photos = variantPhotos(prod, curV);
      if (photos !== displayedPhotos) {
        paintGallery(prod, photos);
        displayedPhotos = photos;
      }
      $("#variantId").value = curV.id;
      setPrice($("#pdpPrice"), curV.p, curV.m);
      // Preserve the Studio preview flag until the storefront bridge has loaded.
      if (!(window.parent !== window && query.has("studio"))) {
        query.set("handle", prod.handle);
        query.set("variant", curV.id);
        try { history.replaceState(null, "", "?" + query); } catch (e) {}
      }
    }
    paintSale(); paintOpts(); paintBuy(); mark(); showStock(); setQty(qty); paintSet();
  };
  $("#qtyDec").onclick = () => setQty(qty - 1); $("#qtyInc").onclick = () => setQty(qty + 1);
  stockHook = () => { curV = V.find(v => v.id === (curV && curV.id)) || curV; refresh(); };
  groups.forEach((g, i) => $$(".size", g).forEach(b => b.addEventListener("click", () => {
    const pick = sel.slice(); pick[i] = b.dataset.val;
    /* exact combination exists -> use it. Otherwise (e.g. that size doesn't come in the chosen distress value) keep the new choice and
       move the other rows to the closest variant that can be bought */
    let v = find(pick);
    if (!v) v = V.filter(x => x.o[i] === b.dataset.val).sort((p, q) => (q.a - p.a) || (pick.filter((z, k) => z === q.o[k]).length - pick.filter((z, k) => z === p.o[k]).length))[0];
    if (!v) return;
    v.o.forEach((x, k) => { sel[k] = x; }); curV = v;
    refresh();
  })));
  if (groups.length) { if (curV) curV.o.forEach((x, k) => { sel[k] = x; }); }
  refresh();
  const waitForm = $("#pWait");
  if (waitForm) waitForm.addEventListener("submit", async e => {
    e.preventDefault();
    const id = waitForm.dataset.id, email = $("#pWaitEmail").value.trim(), msg = $("#pWaitMsg"), btn = $("button", waitForm);
    const say = (t, bad) => { msg.textContent = t; msg.className = "wait-msg" + (bad ? " bad" : ""); };
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { say("Enter a valid email address.", true); return; }
    btn.disabled = true;
    let ok = false, j = {};
    try { const r = await fetch("/api/waitlist", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, email }) }); ok = r.ok; try { j = await r.json(); } catch (x) {} } catch (x) {}
    btn.disabled = false;
    if (ok) { try { localStorage.setItem("h8-wait:" + id, "1"); } catch (x) {} $("#pWaitEmail").value = ""; say("Done. We will email you once, when it is back."); }
    else say(j.error || "That did not go through. Check your connection and try again.", true);
  });
  form.addEventListener("submit", e => {
    e.preventDefault();
    const now = !!(e.submitter && e.submitter.name === "checkout");
    if (form.dataset.busy || (addBtn && addBtn.disabled)) return;
    const lbl = $(".lbl", form), old = lbl.textContent, back = ms => setTimeout(() => { lbl.textContent = old; }, ms);
    form.dataset.busy = "1"; if (!now) lbl.textContent = "Adding";
    addToCart([{ id: $("#variantId").value, quantity: +$("#qtyInput").value }])
      .then(note => {
        if (now) { go("checkout.html", true); return; }
        lbl.textContent = "Added"; openCart(); if (note) showCartMsg(note); back(900);
      })
      .catch(() => { lbl.textContent = "Couldn’t add"; back(1800); })
      .finally(() => { delete form.dataset.busy; });
  });
}
/* ---- shop grid: make every product photo the same visual size ----
   The photos have different amounts of empty space around the item. For each one we find where the item
   actually sits, then zoom and centre the photo so the item fills FIT of its tile, never cropped.
   Full-bleed photos (no empty margin, e.g. model shots) are left as they are. */
const FIT = 0.88, FIT_MAX = 2, FIT_MIN = 0.7; /* FIT_MIN lets photos where the item already fills the whole frame shrink back so nothing touches the tile edge */
function fitPics() {
  /* a tile stays hidden until every photo in it has been measured AND the first photo has downloaded and decoded,
     so it fades in whole, already at its final size */
  $$(".card .pic").forEach(pic => {
    if (pic.classList.contains("fit-ready") || pic.dataset.fitting) return;
    pic.dataset.fitting = "1";
    const imgs = $$("img", pic).filter(i => !i.dataset.fit), main = $("img", pic);
    const show = () => pic.classList.add("fit-ready");
    const fits = imgs.map(img => new Promise(res => {
      img.dataset.fit = "1";
      const src = img.currentSrc || img.src; if (!src) return res();
      const probe = new Image(); probe.crossOrigin = "anonymous";
      probe.onload = () => { try { applyFit(img, probe); } catch (e) {} res(); };
      probe.onerror = res;
      probe.src = src.replace(/([?&])width=\d+/, "$1width=200");
    }));
    const loaded = new Promise(res => {
      if (!main) return res();
      const go = () => (main.decode ? main.decode() : Promise.resolve()).then(res, res);
      if (main.complete) go(); else { main.addEventListener("load", go, { once: true }); main.addEventListener("error", res, { once: true }); }
    });
    Promise.all(fits.concat(loaded)).then(show);
    setTimeout(show, 9000);                              /* never leave a tile hidden if something is very slow */
  });
}
function applyFit(img, im) {
  const iw = im.naturalWidth, ih = im.naturalHeight; if (!iw || !ih) return;
  const cw = iw, ch = ih;
  const c = document.createElement("canvas"); c.width = cw; c.height = ch;
  const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(im, 0, 0, cw, ch);
  const d = g.getImageData(0, 0, cw, ch).data;
  const at = (x, y) => { const i = (y * cw + x) * 4; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; };
  const cs = [at(0, 0), at(cw - 1, 0), at(0, ch - 1), at(cw - 1, ch - 1)];
  let isItem;
  if (cs.every(p => p[3] < 20)) {
    isItem = i => d[i + 3] > 40;                      /* transparent background: the item is whatever is opaque */
  } else if (cs.every(p => p[3] > 240 && Math.max(p[0], p[1], p[2]) < 80)) {
    const bg = [0, 1, 2].map(k => cs.reduce((a, p) => a + p[k], 0) / 4);
    if (cs.some(p => Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2]) > 50)) return;
    isItem = i => d[i + 3] > 40 && Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 45;  /* dark background */
  } else return;                                       /* full-bleed photo: leave it alone */
  const col = new Uint16Array(cw), row = new Uint16Array(ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (isItem((y * cw + x) * 4)) { col[x]++; row[y]++; }
  const first = a => a.findIndex(n => n >= 2), last = a => { for (let i = a.length - 1; i >= 0; i--) if (a[i] >= 2) return i; return -1; };
  const x0 = first(col), x1 = last(col), y0 = first(row), y1 = last(row);
  if (x0 < 0 || y0 < 0 || x1 <= x0 || y1 <= y0) return;
  const fx0 = x0 / cw, fx1 = (x1 + 1) / cw, fy0 = y0 / ch, fy1 = (y1 + 1) / ch;
  if ((fx1 - fx0) < .05 || (fy1 - fy0) < .05) return;
  /* work in tile units (tile = 1 x 1); the photo is letterboxed inside the tile (object-fit: contain) */
  const a = iw / ih, dw = a >= 1 ? 1 : a, dh = a >= 1 ? 1 / a : 1;
  const w = (fx1 - fx0) * dw, h = (fy1 - fy0) * dh;
  const cx = .5 + ((fx0 + fx1) / 2 - .5) * dw, cy = .5 + ((fy0 + fy1) / 2 - .5) * dh;
  const z = Math.min(FIT_MAX, Math.max(FIT_MIN, FIT / Math.max(w, h)));
  img.style.transition = "none";
  img.style.setProperty("--z", z.toFixed(3));
  img.style.setProperty("--tx", (z * (.5 - cx) * 100).toFixed(2) + "%");
  img.style.setProperty("--ty", (z * (.5 - cy) * 100).toFixed(2) + "%");
  void img.offsetWidth; img.style.transition = "";
}
/* ---- Lookbook photo library ---- */
function initLook() { enhanceLookGrid(); loadLookCsv(); }

/* ---- lookbook from assets/lookbook.csv ----
   Columns: order, image, size, alt, show (width, height and note are optional). One row = one photo.
   "image" is a file in the theme assets (looked up next to the CSV) or a full https:// address.
   Photos are sorted by "order" (rows without a number keep their position in the file). show = no hides a row. size = 2 (or wide) = full row. */
function parseCSV(t) {
  t = t.replace(/^﻿/, "");
  const head = t.split(/\r?\n/, 1)[0] || "", d = head.includes(",") ? "," : head.includes(";") ? ";" : head.includes("\t") ? "\t" : ",";
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === d) { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); f = ""; rows.push(row); row = []; }
    else f += c;
  }
  if (f !== "" || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ""));
}
async function loadLookCsv() {
  const g = $("#lookGrid"); if (!g || !g.dataset.csv || g.dataset.csvLoaded) return;
  g.dataset.csvLoaded = "1";
  let rows = [];
  try { const r = await fetch(g.dataset.csv, { credentials: "same-origin" }); if (r.ok) rows = parseCSV(await r.text()); } catch (e) {}
  if (!g.isConnected) return;                            /* the visitor already moved to another page */
  const alias = { image: "image", file: "image", filename: "image", photo: "image", picture: "image", url: "image", src: "image",
    order: "order", position: "order", sort: "order", size: "size", alt: "alt", description: "alt", caption: "alt",
    show: "show", visible: "show", display: "show", width: "width", height: "height" };
  const head = (rows.shift() || []).map(h => alias[h.trim().toLowerCase().replace(/[\s_-]+/g, "")] || "");
  const base = new URL(g.dataset.csv, location.href);
  const list = [];
  rows.forEach((r, k) => {
    const o = {}; head.forEach((h, c) => { if (h && o[h] === undefined) o[h] = (r[c] || "").trim(); });
    if (!o.image) return;
    if (/^(no|n|false|0|hide|hidden|off)$/i.test(o.show || "")) return;
    const ord = parseFloat(o.order);
    list.push({ o, k, key: isNaN(ord) ? k + 1 : ord });
  });
  list.sort((a, b) => a.key - b.key || a.k - b.k);
  let n = $$(".look-i", g).length;
  list.forEach(({ o }) => {
    let src = o.image;
    if (!/^(https?:)?\/\//i.test(src) && src[0] !== "/") { const u = new URL(src, base); u.search = base.search; src = u.href; }
    const w = parseFloat(o.width), h = parseFloat(o.height);
    const fig = document.createElement("figure");
    fig.className = "look-i" + (/^(2|wide)$/i.test(o.size || "") ? " wide" : "");
    fig.style.setProperty("--i", n); fig.style.setProperty("--ar", w > 0 && h > 0 ? (w / h).toFixed(4) : ".8");
    const im = new Image();
    im.alt = o.alt || "Crudent gallery photo"; im.draggable = false; im.decoding = "async";
    im.loading = n < 4 ? "eager" : "lazy"; im.sizes = fig.classList.contains("wide") ? "100vw" : "50vw";
    if (w > 0 && h > 0) { im.width = w; im.height = h; }
    im.src = src;
    fig.appendChild(im); g.appendChild(fig); n++;
  });
  const c = $("#lookCount"); if (c) c.textContent = n + (n === 1 ? " look" : " looks");
  const e = $("#lookEmpty"); if (e) e.hidden = n > 0;
  enhanceLookGrid();
}
function enhanceLookGrid() {
  const grid = $("#lookGrid"), filters = $(".look-filters");
  if (!grid || !filters) return;
  const key = "crudent.lookbook.favorites";
  let saved = new Set();
  try { saved = new Set(JSON.parse(localStorage.getItem(key)) || []); } catch {}
  const photos = $$(".look-i", grid);
  filters.hidden = false;

  function refresh() {
    const onlySaved = filters.dataset.active === "favorites";
    let visible = 0;
    for (const photo of $$(".look-i", grid)) {
      const liked = saved.has(photo.dataset.photo);
      $(".look-heart", photo).setAttribute("aria-pressed", String(liked));
      photo.hidden = onlySaved && !liked;
      if (!photo.hidden) visible++;
    }
    $$(".look-filter", filters).forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.filter === filters.dataset.active));
    });
    $("#lookCount").textContent = visible + (visible === 1 ? " look" : " looks");
    const empty = $("#lookEmpty");
    if (empty) {
      empty.textContent = onlySaved ? "Tap the heart on a look to save it here." : "More looks coming soon.";
      empty.hidden = visible > 0;
    }
  }

  photos.forEach(photo => {
    if ($(".look-open", photo)) return;
    const image = $("img", photo);
    photo.dataset.photo = new URL(image.src).pathname;
    const open = document.createElement("button");
    open.type = "button";
    open.className = "look-open";
    photo.prepend(open);
    open.append(image);
    const heart = document.createElement("button");
    heart.type = "button";
    heart.className = "look-heart";
    heart.setAttribute("aria-label", "Favorite: " + image.alt);
    heart.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.4 4.8a5.3 5.3 0 0 0-7.5 0l-.9.9-.9-.9a5.3 5.3 0 0 0-7.5 7.5L12 21l8.4-8.7a5.3 5.3 0 0 0 0-7.5Z"/></svg>';
    photo.append(heart);
  });
  if (!grid.dataset.libraryReady) {
    grid.dataset.libraryReady = "true";
    filters.addEventListener("click", event => {
      const button = event.target.closest(".look-filter");
      if (!button) return;
      filters.dataset.active = button.dataset.filter;
      refresh();
    });
    grid.addEventListener("click", event => {
      const button = event.target.closest(".look-heart");
      if (!button) return;
      const photo = button.closest(".look-i");
      const id = photo.dataset.photo;
      if (saved.has(id)) saved.delete(id); else saved.add(id);
      try { localStorage.setItem(key, JSON.stringify([...saved])); } catch {}
      refresh();
      if (photo.hidden) ($(".look-i:not([hidden]) .look-heart", grid) || $('[data-filter="favorites"]', filters)).focus();
    });
  }
  refresh();
}

function markNav() {
  const norm = p => p.replace(/\/index\.html$/, "/").replace(/\.html$/, "").replace(/\/$/, "") || "/";
  const path = norm(location.pathname);
  $$(".hdr-nav a").forEach((a, k) => {
    const p = norm(new URL(a.href, location.href).pathname);
    const on = p === path || (k === 1 && /\/product-[^/]*$/.test(path));
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
}
let stockHook = null;                                     /* set by the product page so live stock can repaint it */
let coShip = null, coRates = null, coMode = "form", coDisc = null;       /* checkout: chosen shipping option, rates from /api/config, form or payment-result view */
/* live courier prices (Admin → Live courier rates): quoted from the filled-in address; each option carries a signed token the server checks at payment.
   Any problem falls back to the zone prices, so checkout never gets stuck. */
const COUR = window.H8_COURIER || {};
let coCour = null, coCOpts = null, coCState = "idle", coCTimer = 0, coCSeq = 0;
function courCustomer() {
  const f = $("#coForm"); if (!f) return null;
  const d = Object.fromEntries(new FormData(f)), t = x => String(x || "").trim();
  return { name: [d.first, d.last].map(t).filter(Boolean).join(" "), email: t(d.email), phone: t(d.phone), address: [d.address, d.apt].map(t).filter(Boolean).join(", "), city: t(d.city), state: d.state || "", country: d.country, zip: d.zip || "" };
}
function fetchCourier(now) {
  if (!COUR.on) return;
  clearTimeout(coCTimer); coCour = null; coCOpts = null;
  const d = courCustomer();
  if (!d || d.country !== "Nigeria" || !CART.length || !["name", "email", "phone", "address", "city", "state"].every(k => d[k]) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) { coCState = "idle"; renderShip(); return; }
  coCState = "loading"; renderShip();
  const my = ++coCSeq;
  coCTimer = setTimeout(async () => {
    try {
      const r = await apiJson("/api/courier", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: CART.map(l => ({ id: l.id, q: l.q })), customer: d }) });
      if (my !== coCSeq) return;
      if (r.ok && r.j.options && r.j.options.length) { coCOpts = r.j.options; coCour = coCOpts[0]; coCState = "ready"; } else coCState = "none";
    } catch (e) { if (my !== coCSeq) return; coCState = "none"; }
    renderShip();
  }, now ? 0 : 700);
}
const STATES = ["Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno", "Cross River", "Delta", "Ebonyi", "Edo", "Ekiti", "Enugu", "FCT (Abuja)", "Gombe", "Imo", "Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Kogi", "Kwara", "Lagos", "Nasarawa", "Niger", "Ogun", "Ondo", "Osun", "Oyo", "Plateau", "Rivers", "Sokoto", "Taraba", "Yobe", "Zamfara"];
const COUNTRIES = ["Nigeria", "United States", "Canada"];
const CA_PROVINCES = ["Alberta", "British Columbia", "Manitoba", "New Brunswick", "Newfoundland and Labrador", "Northwest Territories", "Nova Scotia", "Nunavut", "Ontario", "Prince Edward Island", "Quebec", "Saskatchewan", "Yukon"];
const US_STATES = ["Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "District of Columbia", "Florida", "Georgia", "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan", "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire", "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio", "Oklahoma", "Oregon", "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington", "West Virginia", "Wisconsin", "Wyoming"];
/* which shipping prices apply to an address (the server checks this again, so it can't be bent from the browser) */
function coZones(country, state) {
  if (country === "Nigeria") return state === "Lagos" ? ["mainland", "island"] : ["outside"];
  if (country === "United States") return ["usa"];
  if (country === "Canada") return ["canada"];
  return [];
}
function initHeroSwipe() {
  // Studio selects slides by position. Avoid inserting swipe clones while editing.
  if (window.parent !== window && new URLSearchParams(location.search).has("studio")) return;
  const hero = $("#hero"), preview = $("#heroPreview"), track = preview && $(".hero-track", preview);
  if (!hero || !preview || !track || hero.dataset.swipeReady) return;
  hero.dataset.swipeReady = "1";
  let index = 1, start = null, dragged = false, suppressClick = false, slideCount = 0, totalSlides = 0;
  const offset = n => `translate3d(${-n * (100 / totalSlides)}%,0,0)`;
  const prepare = () => {
    if (hero.classList.contains("is-manual")) return;
    const slides = [...track.children];
    if (slides.length < 3) return;
    slideCount = slides.length - 1;
    totalSlides = slideCount + 2;
    track.insertBefore(slides[slideCount - 1].cloneNode(true), slides[0]);
    hero.style.setProperty("--hero-track-width", (totalSlides * 100) + "%");
    hero.style.setProperty("--hero-slide-width", (100 / totalSlides) + "%");
    hero.classList.add("is-manual");
    track.style.transition = "none";
    track.style.transform = offset(index);
    void track.offsetWidth;
    track.style.removeProperty("transition");
  };
  const go = direction => {
    prepare();
    index += direction;
    if (index < 0) index = totalSlides - 1;
    if (index >= totalSlides) index = 0;
    track.style.transform = offset(index);
    preview.setAttribute("aria-label", `Homepage photo preview, image ${((index - 1 + slideCount) % slideCount) + 1} of ${slideCount}`);
  };
  track.addEventListener("transitionend", e => {
    if (e.propertyName !== "transform") return;
    if (index === 0 || index === totalSlides - 1) {
      index = index === 0 ? slideCount : 1;
      track.style.transition = "none";
      track.style.transform = offset(index);
      void track.offsetWidth;
      track.style.removeProperty("transition");
    }
  });
  hero.addEventListener("pointerdown", e => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    dragged = false;
  }, { passive: true });
  hero.addEventListener("pointerup", e => {
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      dragged = true;
      go(dx < 0 ? 1 : -1);
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 500);
    }
    start = null;
  }, { passive: true });
  hero.addEventListener("pointercancel", () => { start = null; }, { passive: true });
  hero.addEventListener("click", e => {
    if (!suppressClick || !dragged) return;
    e.preventDefault(); e.stopPropagation(); dragged = false;
  }, true);
  preview.addEventListener("keydown", e => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); go(e.key === "ArrowRight" ? 1 : -1); }
  });
}
function initNewRelease() {
  const rail = $("#newReleaseRail");
  if (!rail || !Array.isArray(window.H8_PRODUCTS)) return;
  const items = PRODS.slice(0, 5);
  if (!items.length) {
    rail.innerHTML = '<p class="new-release-empty">' + (catalogUnavailable ? 'The catalog is temporarily unavailable.' : 'New pieces are on the way.') + '</p>';
    return;
  }
  rail.innerHTML = items.map((p, i) => '<a class="new-release-card" href="' + esc(p.url) + '" style="--release-i:' + i + '"><span class="new-release-image"><img src="' + esc(p.images[0] || '') + '" alt="' + esc(p.title) + '" width="800" height="800" loading="' + (i < 3 ? 'eager' : 'lazy') + '"' + (i === 0 ? ' fetchpriority="high"' : '') + '></span><span class="new-release-info"><span class="new-release-name">' + esc(p.title) + '</span><span class="new-release-price" data-cents="' + p.pmin + '">' + money(p.pmin) + '</span>' + (p.sale && p.wmin ? '<s class="new-release-was" data-cents="' + p.wmin + '">' + money(p.wmin) + '</s>' : '') + '</span></a>').join('');
  const cards = $$('.new-release-card', rail);
  const markCenter = () => {
    const center = rail.getBoundingClientRect().left + rail.clientWidth / 2;
    let active = null, distance = Infinity;
    cards.forEach(card => { const box=card.getBoundingClientRect(), d=Math.abs(box.left+box.width/2-center); if(d<distance){distance=d;active=card;} });
    cards.forEach(card => card.classList.toggle('is-center', card===active));
  };
  let frame = 0;
  rail.addEventListener('scroll', () => { if(frame)return; frame=requestAnimationFrame(()=>{frame=0;markCenter();}); }, {passive:true});
  rail.addEventListener('keydown', e => {
    if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
    e.preventDefault();
    const active=cards.findIndex(card=>card.classList.contains('is-center'));
    const next=cards[Math.max(0,Math.min(cards.length-1,active+(e.key==='ArrowRight'?1:-1)))];
    if(next)rail.scrollBy({left:(next.offsetLeft+next.offsetWidth/2)-(rail.scrollLeft+rail.clientWidth/2),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  });
  $$('.new-release-control').forEach(button => {
    button.addEventListener('click', () => {
      const active=cards.findIndex(card=>card.classList.contains('is-center'));
      const direction=button.dataset.release==='next'?1:-1;
      const next=cards[Math.max(0,Math.min(cards.length-1,active+direction))];
      if(next)rail.scrollBy({left:(next.offsetLeft+next.offsetWidth/2)-(rail.scrollLeft+rail.clientWidth/2),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
    });
  });
  const center = cards[Math.min(2, cards.length-1)];
  if(center) rail.scrollLeft=center.offsetLeft+center.offsetWidth/2-rail.clientWidth/2;
  markCenter();
}
function initPage() { markNav(); initProduct(); initGallery(); initCheckout(); initSearchPage(); initShop(); initTrack(); initNewRelease(); initHeroSwipe(); setHeroSite(); applyCurrency(); fitPics(); initLook(); if (document.readyState === "complete") loadHero(); }
initPage();

/* ---- order tracking page (track.html). Lives here, not inline in the page, because internal links swap only <main> and never run page scripts ---- */
function initTrack() {
 if (!document.getElementById('trackForm')) return;
 const g=id=>document.getElementById(id), form=g('trackForm'), msg=g('tMsg'), btn=g('tGo'), out=g('trackResult');
 const trackApi=(path)=>String(window.CRUDENT_TRACKING_API_BASE||'').replace(/\/$/,'')+path;
 const esc=x=>String(x==null?'':x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const when=d=>{if(!d)return '';const t=new Date(d);return isNaN(t)?'':t.toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});};
 const q=new URLSearchParams(location.search);
 let last=null;
 const say=(t,bad)=>{msg.textContent=t||'';msg.className='form-msg'+(t?' show':'')+(bad?' bad':'');};
 const HEAD={
  'Order Confirmed':['Order confirmed','We have received your order.'],
  'Processing':['Processing','Your order is being prepared.'],
  'Preparing for Dispatch':['Preparing for dispatch','Your order is getting ready to leave.'],
  'Ready for Pickup':['Ready for pickup','Your parcel is ready for the delivery provider.'],
  'Picked Up':['Picked up','The delivery provider has collected your parcel.'],
  'In Transit':['In transit','Your parcel is moving toward its destination.'],
  'Arrived at Destination':['Arrived at destination','Your parcel has reached its destination area.'],
  'Out for Delivery':['Out for delivery','Your parcel is on its final delivery route.'],
  'Delivered':['Delivered','Your order has been delivered. Thank you.'],
  'Delivery Failed':['Delivery attempt unsuccessful','Please contact us if you need help arranging delivery.'],
  'Cancelled':['Order cancelled','This order has been cancelled. Contact us if you need help.']
 };
 function render(o,stay){
  const h=HEAD[o.status]||HEAD.Processing, sh=o.shipment||{};
  const timeline=Array.isArray(o.steps)?o.steps:[];
  const idx=Math.max(0,timeline.length-1);
  const steps='<ol class="trk-steps">'+timeline.map((s,i)=>'<li class="'+(s.done?'done':'')+(i===idx?' now':'')+'"><span class="dot" aria-hidden="true"></span><b>'+esc(s.label)+'</b><small>'+(s.done?esc(when(s.at)):'')+'</small>'+(s.location?'<small>'+esc(s.location)+'</small>':'')+(s.note?'<small>'+esc(s.note)+'</small>':'')+'</li>').join('')+'</ol>';
  const lines=(o.lines||[]).map(l=>'<div class="trk-line"><div><b>'+esc(l.title)+'</b>'+(l.options&&l.options.length?'<small>'+l.options.map(x=>esc(x.name)+': '+esc(x.value)).join(' \u00b7 ')+'</small>':'')+'<small>Qty '+esc(l.q)+'</small></div></div>').join('')||'<p class="trk-note">Product details are not available.</p>';
  const loc=o.currentLocation||sh.location||'';
  const eta=o.estimatedDelivery||sh.eta||'';
  const orderDate=o.orderDate?new Date(o.orderDate).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'';
  const hasCoords=o.latitude!==null&&o.latitude!==undefined&&o.longitude!==null&&o.longitude!==undefined&&Number.isFinite(Number(o.latitude))&&Number.isFinite(Number(o.longitude));
  const mapLink=hasCoords?'<a class="trk-map-link" target="_blank" rel="noopener noreferrer" href="https://www.openstreetmap.org/?mlat='+encodeURIComponent(o.latitude)+'&mlon='+encodeURIComponent(o.longitude)+'#map=15/'+encodeURIComponent(o.latitude)+'/'+encodeURIComponent(o.longitude)+'">View manually entered coordinates on OpenStreetMap \u2197</a>':'';
  const shipment='<div class="trk-card"><h3>Delivery details</h3><p><span>Provider</span><b>'+esc(sh.carrier||'Not assigned')+'</b></p><p><span>Tracking number</span><b class="trk-num">'+esc(o.trackingNumber||sh.trackingNumber||'Not assigned yet')+'</b></p>'+(loc?'<div class="trk-location"><span class="trk-pin" aria-hidden="true">&#9679;</span><div><b>'+esc(loc)+'</b><small class="trk-muted">Manually reported location</small></div></div>'+mapLink:'<p class="trk-note">A delivery location has not been added yet.</p>')+(eta?'<p><span>Estimated delivery</span><b>'+esc(new Date(eta+'T00:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}))+'</b></p>':'')+'<p><span>Last updated</span><b>'+esc(when(o.lastUpdated||o.updatedAt))+'</b></p>'+(sh.note?'<p class="trk-note">'+esc(sh.note)+'</p>':'')+'</div>';
  out.innerHTML='<section class="trk-box" tabindex="-1"><p class="trk-ref">Order <b>'+esc(o.reference)+'</b>'+(orderDate?' <span>· '+esc(orderDate)+'</span>':'')+'</p><h2>'+esc(h[0])+'</h2><p class="trk-sub">'+esc(h[1])+'</p>'+steps+shipment+
   '<div class="trk-card"><h3>Products ordered</h3>'+lines+'</div>'+retCard(o)+
   '<p class="trk-actions"><button class="btn ghost" type="button" id="tRefresh">Refresh status</button><a href="contact.html">Need help with this order?</a></p></section>';
  const r=g('tRefresh');if(r)r.onclick=()=>last&&lookup(last,true);
  wireReturn(o);
  if(stay){const c=g('retCard');if(c)c.scrollIntoView({behavior:'smooth',block:'center'});}else{out.firstChild.focus({preventScroll:true});out.scrollIntoView({behavior:'smooth',block:'start'});}
 }

 /* returns & exchanges: only shown when the shop has switched them on (or this order already has a request) */
 function retCard(o){
  const R=o.returns; if(!R||(!R.on&&!R.request))return '';
  const rq=R.request, kind=t=>t==='exchange'?'Exchange':'Refund';
  let h='<div class="trk-card" id="retCard"><h3>Returns &amp; exchanges</h3>';
  if(rq){
   h+='<p><span>Your request</span><b>'+esc(kind(rq.type))+' · '+esc(rq.statusLabel)+'</b></p><p class="trk-note">'+rq.items.map(i=>esc(i.title)+' × '+esc(i.q)).join('<br>')+(rq.wanted?'<br>Wanted: '+esc(rq.wanted):'')+'</p>'+
    (rq.message?'<p class="trk-note"><b>From us:</b> '+esc(rq.message)+'</p>':'')+
    (rq.instructions?'<p><b>Send the items to:</b></p><p class="trk-note ret-addr">'+esc(rq.instructions)+'</p><p class="trk-note">Write your order number '+esc(o.reference)+' inside the parcel.</p>':'')+
    (rq.status==='PENDING'?'<p class="trk-note">We read every request and reply by email, usually within a couple of days.</p>':'');
  }
  if(R.canRequest){
   h+='<button class="btn ghost" type="button" id="retOpen">'+(rq?'Ask for another return or exchange':'Ask for a return or exchange')+'</button>'+
    '<form id="retForm" class="ret-form" hidden novalidate>'+
    '<p class="trk-note">You can ask within '+esc(R.days)+' days of delivery. Tell us what is wrong and we will reply by email.</p>'+
    '<fieldset class="ret-set"><legend>What would you like?</legend><label class="ret-opt"><input type="radio" name="rtype" value="exchange" checked> Exchange for a different size or colour</label><label class="ret-opt"><input type="radio" name="rtype" value="refund"> Return for a refund</label></fieldset>'+
    '<fieldset class="ret-set"><legend>Which items?</legend>'+R.items.map(i=>'<div class="ret-item"><label class="ret-opt"><input type="checkbox" name="ritem" value="'+esc(i.i)+'"> '+esc(i.title)+'</label>'+(i.q>1?'<select class="ret-q" data-q="'+esc(i.i)+'" aria-label="How many">'+Array.from({length:i.q},(_,k)=>'<option value="'+(k+1)+'">'+(k+1)+' of '+i.q+'</option>').join('')+'</select>':'')+'</div>').join('')+'</fieldset>'+
    '<div class="fld sel"><select id="retReason" name="reason" required><option value="" selected disabled></option>'+R.reasons.map(x=>'<option>'+esc(x)+'</option>').join('')+'</select><label for="retReason">Reason</label></div>'+
    '<div class="fld" id="retWantedWrap"><input id="retWanted" name="wanted" type="text" maxlength="120" placeholder=" " autocomplete="off"><label for="retWanted">What would you like instead? (size or colour)</label></div>'+
    '<div class="fld"><textarea id="retNote" name="note" rows="3" maxlength="500" placeholder=" "></textarea><label for="retNote">Anything else we should know? (optional)</label></div>'+
    '<p class="trk-note">If something arrived damaged or wrong, reply to our confirmation email with a photo.</p>'+
    '<button class="btn" type="submit" id="retGo"><span class="lbl">Send request</span></button><p class="form-msg" id="retMsg" role="status" aria-live="polite"></p></form>';
  }else if(R.why&&!(rq&&['PENDING','APPROVED','RECEIVED'].includes(rq.status))){h+='<p class="trk-note">'+esc(R.why)+'</p>';}
  return h+'</div>';
 }
 function wireReturn(o){
  const open=g('retOpen'),f=g('retForm'); if(!open||!f)return;
  const wantedWrap=g('retWantedWrap'),rmsg=g('retMsg'),go=g('retGo');
  const sync=()=>{const t=f.querySelector('input[name=rtype]:checked').value;wantedWrap.hidden=t!=='exchange';};
  f.querySelectorAll('input[name=rtype]').forEach(r=>r.addEventListener('change',sync));sync();
  open.onclick=()=>{f.hidden=!f.hidden;open.setAttribute('aria-expanded',String(!f.hidden));if(!f.hidden)f.scrollIntoView({behavior:'smooth',block:'nearest'});};
  f.addEventListener('submit',async e=>{
   e.preventDefault();
   const say2=(t,bad)=>{rmsg.textContent=t||'';rmsg.className='form-msg'+(t?' show':'')+(bad?' bad':'');};
   const type=f.querySelector('input[name=rtype]:checked').value, items=[...f.querySelectorAll('input[name=ritem]:checked')].map(c=>{const sel=f.querySelector('select[data-q="'+c.value+'"]');return {i:Number(c.value),q:sel?Number(sel.value):1};});
   if(!items.length){say2('Tick the item or items you want to send back.',true);return;}
   if(!g('retReason').value){say2('Choose a reason.',true);return;}
   if(type==='exchange'&&!g('retWanted').value.trim()){say2('Tell us what you would like instead.',true);return;}
   go.disabled=true;go.querySelector('.lbl').textContent='Sending…';say2('');
   try{
    const r=await fetch('/api/track',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.assign({},last,{action:'return',type,items,reason:g('retReason').value,wanted:g('retWanted').value.trim(),note:g('retNote').value.trim()}))});
    const j=await r.json().catch(()=>({}));
    if(!r.ok||!j.order){say2(j.error||'We could not send that. Please try again.',true);return;}
    render(j.order,true);
   }catch(x){say2('We could not reach the shop. Check your connection and try again.',true);}
   finally{go.disabled=false;const l=go.querySelector('.lbl');if(l)l.textContent='Send request';}
  });
 }
 async function lookup(body,quiet){
  btn.disabled=true;btn.querySelector('.lbl').textContent='Looking\u2026';say(quiet?'':'');
  try{
    const r=await fetch(trackApi('/api/track'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   const j=await r.json().catch(()=>({}));
   if(!r.ok||!j.order){out.innerHTML='';say(j.error||'We couldn\u2019t look that up right now. Please try again.',true);return;}
   last=body;say('');render(j.order);
   if(history.replaceState&&body.token)history.replaceState(null,'','track.html');   /* keep the private link out of the address bar and history */
  }catch(e){say('We couldn\u2019t reach the shop. Check your connection and try again.',true);}
  finally{btn.disabled=false;btn.querySelector('.lbl').textContent='Track order';}
 }
 form.addEventListener('submit',e=>{e.preventDefault();const reference=g('tRef').value.trim(),email=g('tEmail').value.trim();
  if(!reference||!email){say('Enter your order number and email.',true);return;}lookup({reference,email});});
 if(q.get('o'))g('tRef').value=q.get('o');
 if(q.get('o')&&q.get('t'))lookup({reference:q.get('o'),token:q.get('t')});
 else if(q.get('o'))g('tEmail').focus();
}

/* ---- shop page: the grid in shop.html is only a fallback; the real one is drawn from the live product list, so products added, edited,
   re-ordered or removed in the admin show up here without redeploying ---- */
function initShop() {
  const head = $(".shop-head"), grid = $("main .grid"); if (!head || !grid || !Array.isArray(window.H8_PRODUCTS)) return;
  const q = (new URLSearchParams(location.search).get("q") || "").trim();
  const items = q ? searchProducts(q) : PRODS;
  const empty = catalogUnavailable ? 'We couldn’t load products. Please refresh and try again.' :
    q ? 'No products found. Try another search.' : 'New products are on the way.';
  grid.innerHTML = items.length ? items.map(cardHTML).join("") : '<p class="shop-empty">' + empty + '</p>';
  const h = $("h1", head); if (h) h.textContent = q ? 'search results for “' + q + '”' : 'shop all';
  const c = $(".count", head); if (c) c.textContent = items.length + (items.length === 1 ? " product" : " products");
  const more = $("main .soon"); if (more) more.hidden = !!q;
}

/* ---- product cards, built in the browser for the shop and search results ---- */
function cardHTML(p, i) {
  const alt = p.images.length > 1 && !p.mghg;
  const low = !p.untracked && p.left > 0 && p.left <= lowN();
  return '<article class="card-tile" style="--i:' + i + '"><a class="card' + (p.available ? "" : " is-sold") + (alt ? " has-alt" : "") + '" href="' + esc(p.url) + '"><div class="pic"><div class="pic-track">' +
    '<span class="slide"><img class="main" src="' + esc(p.images[0]) + '" alt="' + esc(p.title) + '" loading="lazy" width="800" height="800"></span>' +
    (alt ? '<span class="slide"><img class="alt" src="' + esc(p.images[1]) + '" alt="" loading="lazy" width="800" height="800" aria-hidden="true"></span>' : "") + '</div>' +
    (alt ? '<span class="pic-dots" aria-hidden="true"><i class="on"></i><i></i></span>' : "") +
    (!p.available ? '<span class="sold"><span class="sr">' + (p.soon ? "Drops " + esc(dropDate(p.soon)) : "Sold out") + '</span><span class="tape" aria-hidden="true"><span class="tape-run">' + ('<b>' + (p.soon ? "Drops " + esc(dropDate(p.soon)) : "Sold out") + '</b><i></i>').repeat(16) + '</span></span></span>' : low ? '<span class="low"><span class="dot"></span>Only ' + p.left + ' left</span>' : "") +
    (p.sale ? '<span class="sale-tag">-' + p.sale + '%</span>' : "") + '</div><h2>' + esc(p.title) + '</h2><span class="price"' + (p.pmin !== p.pmax ? ' data-pre="From "' : "") + ' data-cents="' + p.pmin + '">' + money(p.pmin) + '</span>' + (p.sale && p.wmin ? ' <s class="was" data-cents="' + p.wmin + '">' + money(p.wmin) + '</s>' : "") + '</a>' +
    cardActions(p) + '</article>';
}

function canQuickAdd(variant) {
  return variant.a && variant.en !== false && (variant.s == null || variant.s > 0);
}

function cardActions(product) {
  const title = esc(product.title), handle = esc(product.handle);
  const viewIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/></svg>';
  const bagIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="7" width="14" height="14" rx="2"/><path d="M9 11a3 3 0 0 0 6 0"/></svg>';
  const unavailable = !product.variants.some(canQuickAdd);
  return '<div class="card-actions" data-product="' + handle + '">' +
    '<button type="button" data-quick="view" aria-haspopup="dialog" aria-label="Quick view: ' + title + '" title="Quick view">' + viewIcon + '</button>' +
    '<button type="button" data-quick="add" aria-haspopup="dialog" aria-label="Quick add: ' + title + '" title="Quick add"' + (unavailable ? ' disabled' : '') + '>' + bagIcon + '</button></div>';
}

function showQuickProduct(product, mode, trigger) {
  const dialog = document.createElement("dialog");
  dialog.className = "quick-product h8-modal-card" + (mode === "view" ? " quick-product--view" : "");
  dialog.setAttribute("aria-labelledby", "quickProductTitle");
  const image = esc(product.images[0] || "");
  const options = Array.isArray(product.options) ? product.options : [];
  const optionPrompt = options.length === 1 ? "Select " + options[0].toLowerCase()
    : options.length ? "Select options" : "Select an option";
  const choices = product.variants.map(variant => {
    const label = variant.o.map(value => optText(value, "value")).join(" / ") || "One size";
    return '<label><input type="radio" name="quickVariant" value="' + esc(variant.id) + '" required' +
      (canQuickAdd(variant) ? "" : " disabled") + '><span>' + esc(label) + '</span></label>';
  }).join("");

  dialog.innerHTML = `
    <button class="h8-modal-x" type="button" aria-label="Close" autofocus>&times;</button>
    <div class="quick-product-summary">
      <img src="${image}" alt="" width="120" height="120">
      <div>
        <h2 id="quickProductTitle">${esc(product.title)}</h2>
        <p class="quick-product-price" data-cents="${product.pmin}"${product.pmin !== product.pmax ? ' data-pre="From "' : ''}>${money(product.pmin)}</p>
      </div>
    </div>
    ${mode === "add" ? `
      <form class="quick-product-form">
        <fieldset>
          <legend>${esc(optionPrompt)}</legend>
          <div class="quick-product-options">${choices}</div>
        </fieldset>
        <p class="quick-product-message" aria-live="polite"></p>
        <button class="btn quick-product-submit" type="submit" disabled>Add to cart</button>
      </form>` : `
      ${product.available ? "" : '<p>' + (product.soon ? "Drops " + esc(dropDate(product.soon)) : "Sold out") + '</p>'}
      <a class="btn quick-product-link" href="${esc(product.url)}">View full product</a>`}
  `;

  let adding = false;
  const close = $(".h8-modal-x", dialog);
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", event => {
    if (adding) event.preventDefault();
  });
  dialog.addEventListener("click", event => {
    if (event.target !== dialog || adding) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });

  const form = $(".quick-product-form", dialog);
  if (form) {
    const submit = $(".quick-product-submit", form);
    const message = $(".quick-product-message", form);
    const price = $(".quick-product-price", dialog);
    const selectedVariant = () => {
      const selected = $('input[name="quickVariant"]:checked', form);
      return selected && product.variants.find(variant => variant.id === selected.value);
    };

    form.addEventListener("change", () => {
      const variant = selectedVariant();
      if (!variant) return;
      $(".quick-product-summary img", dialog).src = variantPhotos(product, variant)[0];
      message.textContent = "";
      submit.disabled = !canQuickAdd(variant);
      delete price.dataset.pre;
      price.dataset.cents = variant.p;
      price.dataset.orig = money(variant.p);
      price.textContent = price.dataset.orig;
      applyCurrency();
    });

    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (adding) return;
      const variant = selectedVariant();
      if (!variant || !canQuickAdd(variant)) {
        message.textContent = "That option is unavailable. Choose another.";
        submit.disabled = true;
        return;
      }
      adding = true;
      close.disabled = submit.disabled = true;
      const picker = $("fieldset", form);
      picker.disabled = true;
      try {
        const note = await addToCart([{ id: variant.id, quantity: 1 }]);
        dialog.close();
        trigger.focus({ preventScroll: true });
        openCart();
        if (note) showCartMsg(note);
      } catch {
        message.textContent = "The item could not be added. Try again.";
      } finally {
        adding = false;
        close.disabled = submit.disabled = picker.disabled = false;
      }
    });
  }

  document.body.append(dialog);
  dialog.showModal();
  applyCurrency();
}

document.addEventListener("click", event => {
  const trigger = event.target.closest(".card-actions [data-quick]");
  if (!trigger || trigger.disabled) return;
  const handle = trigger.closest(".card-actions").dataset.product;
  const product = PRODS.find(item => item.handle === handle);
  if (product) showQuickProduct(product, trigger.dataset.quick, trigger);
});

function searchProducts(q) {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  return PRODS.filter(p => { const hay = (p.title + " " + p.handle + " " + p.tags.join(" ") + " " + p.text).toLowerCase(); return terms.every(t => hay.includes(t)); });
}
function initSearchPage() {
  const grid = $("#searchGrid"); if (!grid) return;
  const q = (new URLSearchParams(location.search).get("q") || "").trim();
  const input = $("#bigQ"); if (input) input.value = q;
  const hits = q ? searchProducts(q) : [];
  const c = $("#searchCount"), e = $("#searchEmpty");
  if (c) { c.hidden = !q; c.textContent = hits.length + (hits.length === 1 ? " result" : " results"); }
  grid.innerHTML = hits.map(cardHTML).join("");
  if (e) { e.hidden = !q || hits.length > 0; e.textContent = "Nothing found for “" + q + "”."; }
  fitPics(); applyCurrency();
}

/* ---- checkout: the server prices the order again, then the shopper pays on Paystack (the functions in /api) ---- */
async function apiJson(url, opt) {
  const checkoutApiBase = String(window.CRUDENT_TRACKING_API_BASE || '').replace(/\/$/, '');
  const checkoutPath = /^\/api\/(?:config|checkout|verify|discount|courier|rates|newsletter\/subscribe)(?:$|[?])/i.test(url);
  const target = checkoutApiBase && checkoutPath ? checkoutApiBase + url : url;
  const r = await fetch(target, opt); let j = {};
  try { j = await r.json(); } catch (e) {}
  return { ok: r.ok, status: r.status, j };
}
async function loadRates() {
  if (coRates) return coRates;
  const r = await apiJson("/api/config", { cache: "no-store" }); if (!r.ok || !r.j.shipping) throw 0;
  coRates = {}; r.j.shipping.forEach(x => { coRates[x.key] = x; }); if (typeof r.j.serviceFee === "number") SVC = r.j.serviceFee;
  return coRates;
}
function renderTotals() {
  const t = $("#coTotal"); if (!t) return;
  const sub = cartTotal(), ship = coCour ? coCour.kobo : (coShip && coRates && coRates[coShip] ? coRates[coShip].kobo : null);
  const set = (el, c) => { el.dataset.cents = c; el.dataset.orig = money(c); el.textContent = money(c); };
  set($("#coSub"), sub);
  const fr = $("#coFeeRow"); if (fr) { fr.hidden = !SVC; set($("#coFee"), SVC); }
  const dl = dealFor(sub), off = dl.off, dr = $("#coDiscRow");
  if (dr) {
    dr.hidden = !off;
    if (off) { const da = $("#coDiscAmt"); da.dataset.cents = -off; da.dataset.orig = "\u2212" + money(off); da.textContent = da.dataset.orig; $("#coDiscLbl").textContent = dl.label; }
  }
  const gr = $("#coGiftRow"); if (gr) { gr.hidden = !dl.gift; const gt = $("#coGift"); if (gt) gt.textContent = dl.gift; }
  if (coDisc && dl.bundleWins) discMsg("Your bundle deal saves more than this code, so we used the bundle.", "ok");
  renderDiscount(sub);
  const sa = $("#coShipAmt"); if (ship === null) { sa.removeAttribute("data-cents"); delete sa.dataset.orig; sa.textContent = "Calculated below"; } else set(sa, ship);
  set($("#coGrand"), sub - off + SVC + (ship || 0));
  applyCurrency();                                         /* also redraws the Pay button (paintPay) */
}
/* the "Discount code" box: either the entry field, or the applied code with a Remove link */
function discMsg(text, kind) { const m = $("#coDiscMsg"); if (!m) return; m.textContent = text || ""; m.className = "co-disc-msg" + (kind ? " " + kind : ""); }
function renderDiscount(sub) {
  const form = $("#coDiscForm"), on = $("#coDiscOn"); if (!form || !on) return;
  form.hidden = !!coDisc; on.hidden = !coDisc;
  if (!coDisc) return;
  $("#coDiscTag").textContent = coDisc.code;
  const need = (coDisc.minSubtotal || 0) - (sub == null ? cartTotal() : sub);
  $("#coDiscWhat").textContent = need > 0 ? "Add " + money(need) + " more to use this code" : (coDisc.type === "percent" ? coDisc.value + "% off your items" : money(coDisc.value) + " off your items");
}
function removeDiscount(say) {
  coDisc = null; discMsg(say || "", say ? "err" : ""); renderTotals();
  const i = $("#oDisc"); if (i && !say) i.focus();
}
async function applyDiscount() {
  const inp = $("#oDisc"), go = $("#coDiscGo"); if (!inp || !go || go.dataset.busy) return;
  const code = inp.value.trim();
  if (!code) { discMsg("Enter a discount code.", "err"); inp.focus(); return; }
  if (!CART.length) { discMsg("Your cart is empty.", "err"); return; }
  go.dataset.busy = "1"; go.disabled = true; const was = go.textContent; go.textContent = "Checking…"; discMsg("");
  try {
    const r = await apiJson("/api/discount", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, items: CART.map(l => ({ id: l.id, q: l.q })) }) });
    if (r.ok && r.j.rule) { coDisc = r.j.rule; inp.value = ""; discMsg("Code applied.", "ok"); renderTotals(); }
    else discMsg(r.j.error || "That code didn’t work. Please try again.", "err");
  } catch (err) { discMsg("We couldn’t check that code. Check your connection and try again.", "err"); }
  delete go.dataset.busy; go.disabled = false; go.textContent = was;
}
function renderShip() {
  const box = $("#coShip"), sel = $("#oState"), cty = $("#oCountry"); if (!box || !sel || !cty) return;
  const country = cty.value, needsRegion = ["Nigeria", "Canada", "United States"].includes(country);
  if (needsRegion && !sel.value) { coShip = null; box.innerHTML = '<p class="ship-hint">Choose your ' + (country === "Canada" ? "province" : "state") + ' to see shipping options.</p>'; }
  else if (!coRates) box.innerHTML = '<p class="ship-hint">Loading shipping options…</p>';
  else if (COUR.on && country === "Nigeria" && (coCState === "loading" || (coCState === "ready" && coCOpts))) {
    const keys = coZones(country, sel.value); if (!keys.includes(coShip)) coShip = keys[0];   /* the zone is still sent: the server checks it against the address */
    if (coCState === "loading") box.innerHTML = '<p class="ship-hint">Getting live delivery prices for your address…</p>';
    else box.innerHTML = coCOpts.map((o, i) => '<label class="ship-opt' + (coCour === o ? " on" : "") + (coCOpts.length < 2 ? " solo" : "") + '"><input type="radio" name="courier" value="' + i + '"' + (coCour === o ? " checked" : "") + '><span class="dot" aria-hidden="true"></span><span class="nm">' + esc(o.name) + (o.eta ? ' <small class="eta">' + esc(o.eta) + "</small>" : "") + '</span><b data-cents="' + o.kobo + '">' + money(o.kobo) + "</b></label>").join("") + '<p class="ship-hint">Prices come straight from the courier for your address.</p>';
  }
  else {
    const keys = coZones(country, sel.value);
    if (!keys.includes(coShip)) coShip = keys[0];
    box.innerHTML = keys.map(k => { const r = coRates[k]; return '<label class="ship-opt' + (coShip === k ? " on" : "") + (keys.length < 2 ? " solo" : "") + '"><input type="radio" name="ship" value="' + k + '"' + (coShip === k ? " checked" : "") + '><span class="dot" aria-hidden="true"></span><span class="nm">' + esc(r.label) + '</span><b data-cents="' + r.kobo + '">' + money(r.kobo) + '</b></label>'; }).join("");
  }
  renderTotals();
}
function renderCheckout() {
  const box = $("#coLines"); if (!box || coMode === "result") return;
  const n = cartCount();
  box.innerHTML = n ? CART.map(l => {
    const { p, v } = VAR[l.id], tot = v.p * l.q;
    return '<div class="co-line"><img src="' + esc(variantPhotos(p, v)[0]) + '" alt="" width="76" height="76"><div><b>' + esc(p.title) + '</b><span class="opt-chips">' +
      p.options.map((o, k) => '<span class="opt-chip"><i>' + esc(optText(o, "name")) + '</i>' + esc(optText(v.o[k], "value")) + '</span>').join("") + '</span>' + (p.made ? '<span class="made-note">' + esc(madeNote(p)) + '</span>' : "") + '<span class="co-q">Qty ' + l.q + '</span></div>' +
      '<span class="co-p">' + (v.w ? '<s class="was" data-cents="' + v.w * l.q + '">' + money(v.w * l.q) + '</s> ' : "") + '<span data-cents="' + tot + '">' + money(tot) + '</span></span></div>';
  }).join("") : '<p class="tx">Your cart is empty.</p><a class="btn" href="shop.html">Shop all</a>';
  const t = $("#coTotal"); if (t) t.hidden = !n;
  const f = $("#coForm"); if (f) f.hidden = !n;
  renderTotals();
}
/* the shop said some items are short: trim the cart to what is really left */
function applyShort(short) {
  (short || []).forEach(x => { const e = VAR[x.id]; if (e) { e.v.s = x.available; e.v.a = x.available > 0; } });
  trimCartToStock(); saveCart(); renderCart();
}
async function verifyPayment(ref, tries = 0) {
  const box = $("#coResult"), f = $("#coForm"); if (!box) return;
  $("#coLines").hidden = true; $("#coTotal").hidden = true; f.hidden = true; box.hidden = false;
  if (!tries) box.innerHTML = '<p class="co-wait">Confirming your payment…</p>';
  let r; try { r = await apiJson("/api/verify?reference=" + encodeURIComponent(ref)); } catch (e) { r = { ok: false, j: {} }; }
  if ($("#coResult") !== box) return;                      /* the shopper moved to another page meanwhile */
  const j = r.j || {};
  const money2 = c => money(c);
  if (r.ok && j.status === "success") {
    CART = []; saveCart(); renderCart();
    box.innerHTML = '<div class="co-done"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M7.5 12.5l3 3 6-7"/></svg><h2>Payment received</h2>' +
      '<p>Thank you' + (j.name ? ', ' + esc(String(j.name).split(" ")[0]) : "") + '. Your order is confirmed and we’re getting it ready.</p>' +
      '<p class="co-ref">Order number<b>' + esc(j.reference) + '</b></p>' +
      '<div class="co-done-lines">' + (j.lines || []).map(l => '<div class="co-line slim"><div><b>' + esc(l.title) + '</b><span class="opt-chips">' + (l.options || []).map(o => '<span class="opt-chip"><i>' + esc(o.name) + '</i>' + esc(o.value) + '</span>').join("") + '</span><span class="co-q">Qty ' + l.q + '</span></div><span class="co-p">' + money2(l.total) + '</span></div>').join("") + '</div>' +
      '<div class="co-sum"><div class="co-sum-r"><span>Subtotal</span><b>' + money2(j.subtotal) + '</b></div>' + (j.discount ? '<div class="co-sum-r co-sum-d"><span>' + (/^Bundle:/.test(j.discount.code) ? esc(j.discount.code) : 'Discount (' + esc(j.discount.code) + ')') + '</span><b>\u2212' + money2(j.discount.amount) + '</b></div>' : '') + (j.fee ? '<div class="co-sum-r"><span>Service fee</span><b>' + money2(j.fee) + '</b></div>' : '') + '<div class="co-sum-r"><span>' + esc(j.shippingLabel || "Shipping") + '</span><b>' + money2(j.shipping) + '</b></div><div class="co-sum-r co-sum-t"><span>Total paid</span><b>' + money2(j.total) + '</b></div></div>' +
      '<p class="co-note">Keep your order number. You can follow this order any time.</p><a class="btn" href="' + esc(j.trackPath || "track.html") + '">Track this order</a> <a class="btn ghost" href="shop.html">Continue shopping</a></div>';
    return;
  }
  if (r.ok && /^(abandoned|failed|reversed)$/.test(j.status)) {
    box.innerHTML = '<div class="co-done"><h2>Payment not completed</h2><p>No money was taken. Your cart is still saved, so you can try again.</p><a class="btn" href="checkout.html">Back to checkout</a></div>'; return;
  }
  if (r.ok && tries < 6) { setTimeout(() => verifyPayment(ref, tries + 1), 2500); return; }   /* still processing */
  box.innerHTML = '<div class="co-done"><h2>We’re still confirming your payment</h2><p>If you were charged, don’t worry: your order will come through on its own within a few minutes. Quote reference <b>' + esc(ref) + '</b> if you need to contact us.</p><button class="btn" type="button" id="coRetry">Check again</button></div>';
  const rb = $("#coRetry"); if (rb) rb.addEventListener("click", () => verifyPayment(ref, 0));
}
function initCheckout() {
  const f = $("#coForm"); if (!f) return;
  coShip = null; coMode = "form";
  const q = new URLSearchParams(location.search), ref = q.get("reference") || q.get("trxref");
  if (ref) { coMode = "result"; verifyPayment(ref); return; }
  const sel = $("#oState"), cty = $("#oCountry");
  cty.innerHTML = COUNTRIES.map((x, i) => '<option' + (i === 0 ? " selected" : "") + '>' + esc(x) + '</option>').join("");
  /* The selected country determines which state or province options are available. */
  const fillRegion = () => {
    const c = cty.value;
    const list = c === "Nigeria" ? STATES : c === "Canada" ? CA_PROVINCES : c === "United States" ? US_STATES : null;
    const prev = list && list.includes(sel.value) ? sel.value : "";
    $("#oStateWrap").hidden = !list; sel.required = !!list;
    $("#oRegionWrap").hidden = !!list;
    $("#oStateLbl").textContent = c === "Canada" ? "Province" : "State";
    sel.innerHTML = '<option value="" disabled' + (prev ? "" : " selected") + '></option>' + (list || []).map(x => '<option' + (x === prev ? " selected" : "") + '>' + esc(x) + '</option>').join("");
    const home = c === "Nigeria"; $("#oZip").required = !home; $("#oZipLbl").textContent = home ? "Postal code (optional)" : "Postal / ZIP code";
    $("label", $("#oRegionWrap")).textContent = "State / region (optional)";
  };
  fillRegion();
  renderCheckout();
  cty.addEventListener("change", () => { fillRegion(); coCour = null; renderShip(); });
  sel.addEventListener("change", renderShip);
  $("#coShip").addEventListener("change", e => { if (e.target.name === "ship") { coShip = e.target.value; coCour = null; renderShip(); } else if (e.target.name === "courier") { coCour = coCOpts[+e.target.value]; renderShip(); } });
  f.addEventListener("change", e => { if (COUR.on && ["first", "last", "email", "phone", "address", "apt", "city", "state", "country", "zip"].includes(e.target.name)) fetchCourier(); });
  /* discount code: Enter in the box applies the code (it must never submit the payment form) */
  coDisc = null;
  $("#coDiscGo").addEventListener("click", applyDiscount);
  $("#coDiscX").addEventListener("click", () => removeDiscount());
  $("#oDisc").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); applyDiscount(); } });
  $("#oDisc").addEventListener("input", () => discMsg(""));
  loadRates().then(renderShip).catch(() => { $("#coShip").innerHTML = '<p class="ship-hint err">We couldn’t load the shipping options. Refresh the page to try again.</p>'; });
  f.addEventListener("submit", async e => {
    e.preventDefault();
    if (f.dataset.busy || !CART.length) return;
    const msg = $(".form-msg", f), btn = $('button[type="submit"]', f), lbl = $(".lbl", btn);
    const say = (t, ok) => { msg.textContent = t; msg.classList.toggle("ok", ok); msg.classList.toggle("err", !ok); msg.classList.remove("show"); void msg.offsetWidth; msg.classList.add("show"); };
    const listed = !$("#oStateWrap").hidden;
    if (coCState === "loading") { say("One moment, we are still getting your delivery prices.", false); return; }
    if ((listed && !sel.value) || !coShip) { say(listed ? "Choose your " + (cty.value === "Canada" ? "province" : "state") + " so we can work out shipping." : "Choose your country so we can work out shipping.", false); (listed ? sel : cty).focus(); return; }
    const d = Object.fromEntries(new FormData(f));
    const body = { items: CART.map(l => ({ id: l.id, q: l.q })), shipping: coShip, courier: coCour ? coCour.token : undefined, discountCode: coDisc ? coDisc.code : "", customer: { name: [d.first, d.last].map(x => (x || "").trim()).filter(Boolean).join(" "), email: d.email, phone: d.phone, address: [d.address, d.apt].map(x => (x || "").trim()).filter(Boolean).join(", "), city: d.city, state: listed ? d.state : (d.region || ""), country: d.country, zip: d.zip || "", notes: d.notes } };
    f.dataset.busy = "1"; btn.disabled = true; lbl.textContent = "Taking you to Paystack"; msg.classList.remove("show", "ok", "err"); msg.textContent = "";
    const optIn = Promise.all([
      d.optEmail ? apiJson("/api/newsletter/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: d.email, consent: true, page: "checkout" }) }).catch(() => {}) : null,
      d.optSms ? apiJson("/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "newsletter", page: "checkout", phone: String(d.phone || "").trim() }) }).catch(() => {}) : null
    ]);
    try {
      const r = await apiJson("/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({}, body, { src: window.H8Src ? window.H8Src() : undefined })) });
      if (r.ok && r.j.url) { if (optIn) await Promise.race([optIn, wait(1500)]); location.href = r.j.url; return; }             /* the cart stays until the payment is confirmed */
      if (r.j.short) applyShort(r.j.short);
      if (r.j.discountInvalid) removeDiscount(r.j.error);        /* the code stopped being valid (expired, used up…) since it was applied */
      say(r.j.error || "That didn’t go through. Try again in a moment.", false);
      if (coCour && /delivery option|delivery price|cart or address/i.test(r.j.error || "")) fetchCourier(true);
    } catch (err) { say("We couldn’t reach the shop. Check your connection and try again.", false); }
    delete f.dataset.busy; btn.disabled = false; renderTotals();
  });
}
function setHeroSite() {
    const s = $(".hero-foot .site"); if (s) s.textContent = "crudent.com";
}


/* ---- hero spotlight follows the cursor (mouse devices only; the CSS glow reads --mx / --my) ---- */
(() => {
  if (!matchMedia("(hover:hover) and (pointer:fine)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let tx = 50, ty = 42, x = 50, y = 42, raf = 0;
  const tick = () => {
    x += (tx - x) * .09; y += (ty - y) * .09;
    const st = $(".hero-stage"); if (st) { st.style.setProperty("--mx", x + "%"); st.style.setProperty("--my", y + "%"); }
    raf = Math.abs(tx - x) > .05 || Math.abs(ty - y) > .05 ? requestAnimationFrame(tick) : 0;
  };
  addEventListener("pointermove", e => {
    const st = $(".hero-stage"); if (!st) return;
    const r = st.getBoundingClientRect(); if (!r.width || !r.height) return;
    tx = (e.clientX - r.left) / r.width * 100; ty = (e.clientY - r.top) / r.height * 100;
    if (!raf) raf = requestAnimationFrame(tick);
  }, { passive: true });
})();

/* ---- product image viewer: click a photo to see it large ---- */
(() => {
  let box, img, count, shots = [], idx = 0, openerFocus = null;
  const big = u => u.replace(/([?&])width=\d+/, "$1width=2400");
  /* ---- zoom: pinch or double-tap (touch), click or scroll wheel (mouse), drag to pan while zoomed ---- */
  const Z = { s: 1, x: 0, y: 0 }, MAXZ = 4;
  let noClick = false;
  const apply = live => {
    img.style.transition = live ? "none" : "";
    img.style.setProperty("--zs", Z.s.toFixed(3)); img.style.setProperty("--px", Z.x.toFixed(1) + "px"); img.style.setProperty("--py", Z.y.toFixed(1) + "px");
    box.classList.toggle("zoomed", Z.s > 1.001);
  };
  const clamp = () => {   /* keep the photo covering the screen: it can be dragged, but never off into empty space */
    const mx = Math.max(0, (img.offsetWidth * Z.s - box.clientWidth) / 2), my = Math.max(0, (img.offsetHeight * Z.s - box.clientHeight) / 2);
    Z.x = Math.max(-mx, Math.min(mx, Z.x)); Z.y = Math.max(-my, Math.min(my, Z.y));
  };
  const resetZoom = instant => { Z.s = 1; Z.x = 0; Z.y = 0; apply(!!instant); if (instant) { void img.offsetWidth; img.style.transition = ""; } };
  const zoomAt = (px, py, s2, live) => {   /* zoom so the point under the finger / cursor stays where it is */
    s2 = Math.max(1, Math.min(MAXZ, s2));
    const r = box.getBoundingClientRect(), ux = px - (r.left + r.width / 2), uy = py - (r.top + r.height / 2), k = s2 / Z.s;
    Z.x = ux - (ux - Z.x) * k; Z.y = uy - (uy - Z.y) * k; Z.s = s2;
    if (s2 <= 1.001) { Z.s = 1; Z.x = 0; Z.y = 0; }
    clamp(); apply(live);
  };
  const build = () => {
    box = document.createElement("div"); box.className = "lb"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "Product images");
    box.innerHTML = '<button class="lb-x" type="button" aria-label="Close image"><svg viewBox="0 0 24 24"><path d="M5 5l14 14M19 5L5 19"/></svg></button>' +
      '<button class="lb-nav prev" type="button" aria-label="Previous image">&lsaquo;</button><img class="lb-img" alt="" draggable="false">' +
      '<button class="lb-nav next" type="button" aria-label="Next image">&rsaquo;</button><div class="lb-count" aria-live="polite"></div>';
    document.body.appendChild(box);
    img = $(".lb-img", box); count = $(".lb-count", box);
    box.addEventListener("click", e => {
      if (noClick) { noClick = false; return; }
      if (e.target.closest(".lb-x")) close();
      else if (e.target.closest(".prev")) show(idx - 1);
      else if (e.target.closest(".next")) show(idx + 1);
      else if (e.target !== img) close();
    });
    const pts = new Map(); let g = null, multi = false, lastTap = { t: 0, x: 0, y: 0 };
    const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    box.addEventListener("pointerdown", e => {
      if (e.target.closest("button")) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) g = { x0: e.clientX, y0: e.clientY, lx: e.clientX, ly: e.clientY, moved: false, wasZoomed: Z.s > 1.001 };
      else { multi = true; if (g) g.moved = true; }
    });
    box.addEventListener("pointermove", e => {
      const p = pts.get(e.pointerId); if (!p) return;
      if (pts.size >= 2) {                                   /* pinch */
        const [a, b] = [...pts.values()], d0 = Math.hypot(a.x - b.x, a.y - b.y), m0 = mid(a, b);
        p.x = e.clientX; p.y = e.clientY;
        const d1 = Math.hypot(a.x - b.x, a.y - b.y), m1 = mid(a, b);
        if (d0 > 0) zoomAt(m1.x, m1.y, Z.s * d1 / d0, true);
        Z.x += m1.x - m0.x; Z.y += m1.y - m0.y; clamp(); apply(true);
      } else if (g) {                                        /* one finger / mouse */
        const dx = e.clientX - g.lx, dy = e.clientY - g.ly; g.lx = p.x = e.clientX; g.ly = p.y = e.clientY;
        if (Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > 6) g.moved = true;
        if (Z.s > 1.001 && g.moved) { Z.x += dx; Z.y += dy; clamp(); apply(true); box.classList.add("dragging"); }
      }
    });
    const end = e => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId); box.classList.remove("dragging");
      if (pts.size > 0) return;
      const wasMulti = multi; multi = false;
      if (Z.s < 1.05) resetZoom(false); else apply(false);
      const gg = g; g = null; if (!gg) return;
      if (wasMulti || gg.moved) {
        noClick = true; setTimeout(() => { noClick = false; }, 60);
        const dx = e.clientX - gg.x0, dy = e.clientY - gg.y0;
        if (!wasMulti && !gg.wasZoomed && Z.s <= 1.001 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.2) show(idx + (dx < 0 ? 1 : -1));   /* swipe to the next photo */
        return;
      }
      if (e.target.closest && e.target.closest(".lb-img")) {   /* tap: double-tap (touch) or single click (mouse) toggles zoom */
        const now = Date.now(), dbl = e.pointerType === "mouse" || (now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30);
        lastTap = { t: now, x: e.clientX, y: e.clientY };
        if (dbl) { lastTap.t = 0; if (Z.s > 1.001) resetZoom(false); else zoomAt(e.clientX, e.clientY, 2.5, false); }
      }
    };
    box.addEventListener("pointerup", end); box.addEventListener("pointercancel", end);
    box.addEventListener("wheel", e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Z.s * Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .002)), true); }, { passive: false });
  };
  const show = (i, first) => {
    idx = (i + shots.length) % shots.length;
    resetZoom(true);
    const src = shots[idx];
    if (first) img.src = src;
    else { img.classList.add("swap"); const n = new Image(); n.onload = n.onerror = () => { img.src = src; requestAnimationFrame(() => img.classList.remove("swap")); }; n.src = src; }
    img.alt = (shots.alts && shots.alts[idx]) || "";
    count.textContent = (idx + 1) + " / " + shots.length;
    [idx + 1, idx - 1].forEach(k => { const p = new Image(); p.src = shots[(k + shots.length) % shots.length]; });
  };
  const open = (i, imgs) => {
    imgs = imgs || $$(".gal-s img"); if (!imgs.length) return;
    if (!box) build();
    shots = imgs.map(m => big(m.currentSrc || m.src)); shots.alts = imgs.map(m => m.alt);
    box.classList.toggle("single", shots.length < 2);
    openerFocus = document.activeElement;
    document.documentElement.style.overflow = "hidden";
    show(i, true); box.classList.add("on");
    $(".lb-x", box).focus({ preventScroll: true });
  };
  const close = () => {
    if (!box || !box.classList.contains("on")) return;
    box.classList.remove("on"); document.documentElement.style.overflow = "";
    const g = $("#gal"); if (g && g.clientWidth) g.scrollTo({ left: idx * g.clientWidth }); // gallery follows what you were looking at
    if (openerFocus && openerFocus.focus) openerFocus.focus({ preventScroll: true });
  };
  document.addEventListener("click", e => {
    const tile = e.target.closest(".look-open");
    const im = tile ? $("img", tile) : e.target.closest(".gal-s img, .look-i img"); if (!im) return;
    const set = $$(im.closest(".look-i") ? ".look-i:not([hidden]) img" : ".gal-s img");
    open(set.indexOf(im), set);
  });
  document.addEventListener("keydown", e => {
    if (!box || !box.classList.contains("on")) return;
    if (e.key === "Escape") { e.stopImmediatePropagation(); close(); }
    else if (e.key === "ArrowRight") show(idx + 1);
    else if (e.key === "ArrowLeft") show(idx - 1);
    else if (e.key === "+" || e.key === "=") zoomAt(innerWidth / 2, innerHeight / 2, Z.s * 1.5, false);
    else if (e.key === "-") zoomAt(innerWidth / 2, innerHeight / 2, Z.s / 1.5, false);
    else if (e.key === "0") resetZoom(false);
    else if (e.key === "Tab") { e.preventDefault(); $(".lb-x", box).focus(); }
  }, true);
  addEventListener("popstate", close);
})();

/* ---- cursor: the normal pointer with the logo riding alongside it (mouse devices only) ---- */
(() => {
  const el = $("#curLogo");
  if (!el || !matchMedia("(hover:hover) and (pointer:fine)").matches) return;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let tx = -100, ty = -100, x = -100, y = -100, raf = 0, seen = false;
  const OVER = "a[href], button, [role=button], [role=radio], input, select, label, summary, .card, .gal-s img, .look-i img";
  const tick = () => {
    x += (tx - x) * (calm ? 1 : .3); y += (ty - y) * (calm ? 1 : .3);
    const dx = tx - x, dy = ty - y;
    if (Math.hypot(dx, dy) > .15) el.style.setProperty("--cursor-angle", (Math.atan2(dy, dx) * 180 / Math.PI).toFixed(1) + "deg");
    el.style.transform = "translate3d(" + (x + 13).toFixed(1) + "px," + (y + 15).toFixed(1) + "px,0)";
    raf = Math.abs(tx - x) > .1 || Math.abs(ty - y) > .1 ? requestAnimationFrame(tick) : 0;
  };
  addEventListener("pointermove", e => {
    if (e.pointerType && e.pointerType !== "mouse") return;
    tx = e.clientX; ty = e.clientY;
    if (!seen) { seen = true; x = tx; y = ty; el.classList.add("on"); }
    el.classList.toggle("link", !!(e.target.closest && e.target.closest(OVER)));
    if (!raf) raf = requestAnimationFrame(tick);
  }, { passive: true });
  addEventListener("pointerdown", () => el.classList.add("down"));
  addEventListener("pointerup", () => el.classList.remove("down"));
  document.documentElement.addEventListener("mouseleave", () => el.classList.remove("on"));
  document.documentElement.addEventListener("mouseenter", () => { if (seen) el.classList.add("on"); });
})();

/* ---- shop grid (touch): dots follow the swipe between the front and back photo ---- */
document.addEventListener("scroll", e => {
  const t = e.target; if (!t || !t.classList || !t.classList.contains("pic-track")) return;
  const i = Math.round(t.scrollLeft / (t.clientWidth || 1));
  $$(".pic-dots i", t.parentNode).forEach((d, k) => d.classList.toggle("on", k === i));
}, { capture: true, passive: true });

/* ---- soft navigation: swaps the page content without reloading, so the music never restarts ----
   A real reload only happens if the network request itself fails (or for checkout / account, which leave the site). */
let navId = 0;
async function go(url, push, keepScroll) {
  const id = ++navId;
  let d, finalUrl;
  try {
    const r = await fetch(url, { credentials: "same-origin", cache: keepScroll ? "reload" : "default" });
    if (!(r.headers.get("content-type") || "").includes("text/html")) throw 0;
    d = new DOMParser().parseFromString(await r.text(), "text/html");
    if (!d.querySelector("main")) throw 0;
    finalUrl = r.url;
  } catch (e) { location.href = url; return; }
  if (id !== navId) return;                              /* a newer click replaced this one */
  showPage(d, finalUrl, push, keepScroll);
}
/* put a fetched page into the current one (the music, header and cart stay exactly as they are) */
function showPage(d, finalUrl, push, keepScroll) {
  const y = scrollY;
  $("main").innerHTML = d.querySelector("main").innerHTML;
  const oldSubmit = $(".look-submit");
  const nextSubmit = d.querySelector(".look-submit");
  if (oldSubmit) oldSubmit.remove();
  if (nextSubmit) {
    const footer = $("footer.site-foot");
    if (footer) footer.before(nextSubmit.cloneNode(true));
  }
  document.title = d.title; document.body.dataset.view = d.body.dataset.view;
  setBadge(cartCount());                                  /* the fetched page's badge is always an empty one, so never copy it: show the real cart */
  if (push) { try { history.pushState({}, "", finalUrl); } catch (e) {} }
  setMenu(false); closeCart(false); closeSearch(false);
  { const lb = $(".lb.on"); if (lb) { lb.classList.remove("on"); document.documentElement.style.overflow = ""; } }
  scrollTo(0, keepScroll ? y : 0);
  try { initPage(); window.dispatchEvent(new Event("studio-navigation")); } catch (e) { console.error(e); }   /* a script error on the new page must never cause a reload */
  if (document.body.dataset.view === "lookbook") {
    const oldSubmitScript = document.querySelector('script[data-lookbook-submit-runtime]');
    if (oldSubmitScript) oldSubmitScript.remove();
    const submitScript = document.createElement("script");
    submitScript.src = "js/lookbook-submit.js?v=20261222-photo-controls";
    submitScript.defer = true;
    submitScript.dataset.lookbookSubmitRuntime = "true";
    document.body.appendChild(submitScript);
  }
  loadStock();                                           /* refresh the stock numbers on every page change */
}
document.addEventListener("click", e => {
  const a = e.target.closest("a[href]");
  if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || a.target || a.hasAttribute("download")) return;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin) return;
  if (u.pathname === location.pathname && u.search === location.search && u.hash) return;
  e.preventDefault();
  if (u.href === location.href) { setMenu(false); scrollTo({ top: 0, behavior: "smooth" }); return; }   /* already here */
  go(u.href, true);
});
addEventListener("popstate", () => go(location.href, false));
/* =====================================================================================================
   SEARCH AND FORMS
   ===================================================================================================== */

/* ---- search: a panel that drops over the header, with live results as you type (searches assets/products.js) ---- */
const srchEl = $("#searchPanel"), srchScrim = $("#srchScrim"), srchIn = $("#searchInput"), srchRes = $("#searchResults"), srchBody = $("#searchBody");
let srchOpener = null, srchT = 0, srchLast = "", srchHideT = 0;
const srchIsOpen = () => !!srchEl && srchEl.classList.contains("on");
function openSearch() {
  if (!srchEl || srchIsOpen()) return;
  clearTimeout(srchHideT);
  setMenu(false); if (cartIsOpen()) closeCart(false);
  srchOpener = document.activeElement;
  const root = document.documentElement;
  if (!root.classList.contains("srch-open")) { root.style.setProperty("--sbw", Math.max(0, innerWidth - root.clientWidth) + "px"); root.classList.add("srch-open"); }
  srchEl.classList.add("on"); srchScrim.classList.add("on"); srchEl.setAttribute("aria-hidden", "false");
  setTimeout(() => srchIn.focus({ preventScroll: true }), 80);
}
function closeSearch(restore = true) {
  if (!srchIsOpen()) return;
  srchEl.classList.remove("on"); srchScrim.classList.remove("on"); srchEl.setAttribute("aria-hidden", "true");
  clearTimeout(srchHideT); srchHideT = setTimeout(() => document.documentElement.classList.remove("srch-open"), 480);
  if (restore && srchOpener && srchOpener.isConnected && srchOpener.focus) srchOpener.focus({ preventScroll: true });
}
function predict(q) {
  q = q.trim();
  if (!q) { srchRes.innerHTML = ""; srchLast = ""; return; }
  if (q === srchLast) return;
  srchLast = q;
  const hits = searchProducts(q);
  srchRes.innerHTML = '<div class="ps">' + (hits.length
    ? '<ul class="ps-list">' + hits.slice(0, 6).map((p, i) => '<li style="--i:' + i + '"><a class="ps-item" href="' + p.url + '"><span class="ps-pic"><img src="' + esc(p.images[0]) + '" alt="" width="72" height="72" loading="lazy"></span><span class="ps-t">' + esc(p.title) + '</span><span class="ps-p" data-cents="' + p.pmin + '">' + money(p.pmin) + '</span></a></li>').join("") +
      '</ul><a class="ps-all" href="shop.html?q=' + encodeURIComponent(q) + '">See all results</a>'
    : '<p class="ps-none">Nothing found for “' + esc(q) + '”.</p>') + '</div>';
  applyCurrency();
}
if (srchEl) {
  srchIn.addEventListener("input", () => { clearTimeout(srchT); srchT = setTimeout(() => predict(srchIn.value), 120); });
  $("#searchForm").addEventListener("submit", e => {
    e.preventDefault();
    const q = srchIn.value.trim(); if (!q) { srchIn.focus(); return; }
    closeSearch(false); go("shop.html?q=" + encodeURIComponent(q), true);
  });
  srchEl.addEventListener("keydown", e => {                    /* keep Tab inside the open panel */
    if (e.key !== "Tab") return;
    const f = $$("a[href], button, input", srchEl).filter(x => !x.disabled && x.offsetParent !== null); if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  });
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-search]"); if (!b || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault(); if (b.dataset.search === "close") closeSearch(); else openSearch();
}, true);
document.addEventListener("keydown", e => { if (e.key === "Escape" && srchIsOpen()) closeSearch(); });
addEventListener("pageshow", e => {
  normalizeHeaderCartIcon();
  setBadge(cartCount());
  if (e.persisted) {                                       /* back/forward cache: the page is shown as it was left, so refresh the cart and unstick checkout */
    closeSearch(false); document.documentElement.classList.remove("srch-open");
    loadCart(); renderCart();
    const f = $("#coForm"); if (f && f.dataset.busy) { delete f.dataset.busy; const b = $('button[type="submit"]', f); if (b) b.disabled = false; renderTotals(); }
  }
});

/* the search box on the results page searches in place */
document.addEventListener("submit", e => {
  const f = e.target; if (!f.matches || !f.matches("form[data-soft-form]")) return;
  e.preventDefault();
  const q = (new FormData(f).get("q") || "").toString().trim();
  go("shop.html?q=" + encodeURIComponent(q), true);
});

/* ---- Newsletter signups are saved by the tracking service; contact messages use /api/contact. ---- */
document.querySelectorAll('form.js-ajax-form[data-kind="news"]').forEach(form => {
  const note = document.createElement('p');
  note.className = 'newsletter-consent';
  note.textContent = 'Sign up for CRUDENT email updates.';
  form.append(note);
});
document.addEventListener("submit", async e => {
  const f = e.target; if (!f.matches || !f.matches("form.js-ajax-form")) return;
  e.preventDefault();
  if (f.dataset.busy) return;
  const msg = $(".form-msg", f), btn = $('button[type="submit"]', f), lbl = $(".lbl", btn), old = lbl.textContent;
  const say = (t, ok) => { msg.textContent = t; msg.classList.toggle("ok", ok); msg.classList.toggle("err", !ok); msg.classList.remove("show"); void msg.offsetWidth; msg.classList.add("show"); };
  const contact = f.dataset.kind === "contact", d = Object.fromEntries(new FormData(f));
  const done = () => {
    say(contact ? "Thanks. We got your message and will reply by email. Check your spam or junk folder too, in case our reply lands there." : "Thanks for signing up. Your email has been saved.", true);
    f.classList.add("is-done");
    $$("input:not([type=hidden]), textarea", f).forEach(x => { x.value = ""; });
    lbl.textContent = "Sent"; setTimeout(() => { lbl.textContent = old; btn.disabled = false; f.classList.remove("is-done"); }, 2400);
  };
  f.dataset.busy = "1"; btn.disabled = true; lbl.textContent = "Sending";
  try {
    const r = await apiJson(contact ? "/api/contact" : "/api/newsletter/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({}, d, { kind: contact ? "contact" : "newsletter", page: location.pathname, ...(!contact ? { consent: true } : {}) })) });
    if (!r.ok || (!contact && r.j.ok !== true)) throw new Error(r.j && r.j.error || "We couldn’t save your email. Please try again.");
    done();
  } catch (err) { say(err && err.message ? err.message : "That didn’t go through. Try again in a moment.", false); lbl.textContent = old; btn.disabled = false; }
  delete f.dataset.busy;
});


/* first paint of the cart (after everything above has been defined) */
normalizeHeaderCartIcon();
renderCart();
if (location.hash === "#cart") setTimeout(openCart, 60);

/* ---- live stock: /api/stock = starting stock minus what has been paid for. If it can't be reached the numbers in products.js are used ---- */
let stockAt = Date.now();   /* the product list that arrived with this page already carries live stock, so the first check is skipped */
async function loadStock() {
  if (catalogBase || CFG.limitToStock === false) return;
  /* stock is re-checked at most once every 45 s while browsing (page changes are free), and always fresh on the checkout page; the server checks stock again when the order is paid */
  if (Date.now() - stockAt < 45000 && !/checkout\.html$/i.test(location.pathname)) return;
  stockAt = Date.now();
  try {
    const r = await apiJson("/api/stock.json"); if (!r.ok || !r.j || !r.j.live || !r.j.stock) return;
    Object.keys(r.j.stock).forEach(id => { const e = VAR[id]; if (!e || e.v.s === null || e.v.s === undefined) return; e.v.s = r.j.stock[id]; e.v.a = !e.p.soldOut && e.v.en !== false && r.j.stock[id] > 0; });
    const before = JSON.stringify(CART); trimCartToStock();
    if (JSON.stringify(CART) !== before) saveCart();
    renderCart(); if (stockHook) stockHook();
  } catch (e) {}
}
loadStock();
}

async function bootCatalog() {
  let unavailable = false;
  const localPreview = location.protocol === 'file:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  try {
    const response = await fetch(new URL('/api/catalog/products', catalogBase), {
      signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) throw new Error('Catalog request failed');
    const { products } = await response.json();
    if (!Array.isArray(products)) throw new Error('Catalog response is invalid');
    const photoUrl = src => src.startsWith('/api/catalog/images/') ? new URL(src, catalogBase).href : src;
    products.forEach(product => {
      product.images = product.images.map(photoUrl);
      for (const [color, photos] of Object.entries(product.colorwayImages || {})) {
        product.colorwayImages[color] = photos.map(photoUrl);
      }
    });
    window.H8_PRODUCTS = products;
  } catch (error) {
    console.warn('Could not load the CRUDENT catalog:', error);
    if (!localPreview || !Array.isArray(window.H8_PRODUCTS)) {
      window.H8_PRODUCTS = [];
      unavailable = true;
    }
  }
  initStorefrontCommerce(unavailable);
}

if (catalogBase) bootCatalog();
else initStorefrontCommerce();


/* "made by Choja": the dot on the j hops every 5 to 7 seconds (styles in theme.css; also used on the closed screen) */
(() => {
  if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const next = () => setTimeout(() => {
    if (!document.hidden) document.querySelectorAll(".choja-j i").forEach(d => { d.classList.remove("hop"); void d.offsetWidth; d.classList.add("hop"); });
    next();
  }, 5000 + Math.random() * 2000);
  next();
})();
