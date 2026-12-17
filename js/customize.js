/* The owner's look on the shop pages (Admin → Customize). The product feed carries the saved look as <settings>.theme; this puts it on top of the
   site's own stylesheet: colours, fonts, the hero line and button, the number of products per row, prices on the cards, the waitlist form, and the
   Privacy / Terms pop-ups. It only ever sets CSS variables and adds one <style>, so removing a value brings the original look straight back.
   The Customize screen also drives it live: its preview frame posts { h8preview: theme } and this script re-applies it without a reload.
   Loaded (deferred) after the product feed on every page. */
(function () {
  'use strict';
  var NORE = !window.H8_SETTINGS && !!window.NORE_SETTINGS, S = window.H8_SETTINGS || window.NORE_SETTINGS;
  var H8TE = !NORE && (window.H8_CONFIG || {}).site === 'h8te', MULTI = NORE || H8TE;   /* Crudent: several pages like NORE, but with its own sold-out form on the product page */
  /* what differs between the two sites */
  var SITE = H8TE ? {
    heading: ['--f-title'], body: ['--f-wide'], prices: '.card .price, .card .pr',
    grid: function (d, m) { return (d ? '@media (min-width:820px){.grid{grid-template-columns:repeat(' + d + ',minmax(0,1fr))!important}}' : '') + (m ? '@media (max-width:819px){.grid{grid-template-columns:repeat(' + m + ',minmax(0,1fr))!important}}' : ''); },
    tag: '.hero-tag', btn: '.hero-cta', box: '#hero', waitSel: '#pWait', policies: 'modal'
  } : NORE ? {
    heading: ['--f-title'], body: ['--f-wide'], prices: '.card .price, .card .pr',
    grid: function (d, m) { return (d ? '@media (min-width:820px){.grid{grid-template-columns:repeat(' + d + ',minmax(0,1fr))!important}}' : '') + (m ? '@media (max-width:819px){.grid{grid-template-columns:repeat(' + m + ',minmax(0,1fr))!important}}' : ''); },
    tag: '.hero-tag', btn: '.hero-cta-t', box: '.hero-media', waitSel: '#h8Wait', policies: 'modal'
  } : {
    heading: ['--f-display'], body: ['--f-body'], prices: '#grid .card p',
    grid: function (d, m) { return (d ? '@media (min-width:760px){#grid .card{flex-basis:calc(100% / ' + d + ')!important}}' : '') + (m ? '@media (max-width:759px){#grid .card{flex-basis:calc(100% / ' + m + ')!important}}' : ''); },
    tag: '.gate-tag', btn: '#enter', box: '.bg', waitSel: '#pWait', policies: 'native'
  };
  var orig = {}, T = null;

  function el(id, tag, parent) { var x = document.getElementById(id); if (!x) { x = document.createElement(tag); x.id = id; (parent || document.head).appendChild(x); } return x; }

  function vars(t) {
    var c = t.colors || {}, f = t.fonts || {}, v = [];
    if (c.accent) v.push('--signal:' + c.accent);
    if (c.bg) v.push('--black:' + c.bg, '--ink:' + c.bg);
    if (c.text) v.push('--fg:' + c.text);
    if (c.bg || c.text) v.push('--panel:color-mix(in srgb,var(--fg) 6%,var(--black))', '--panel-2:color-mix(in srgb,var(--fg) 11%,var(--black))', '--line:color-mix(in srgb,var(--fg) 18%,transparent)', '--line-hi:color-mix(in srgb,var(--fg) 32%,transparent)', '--muted:color-mix(in srgb,var(--fg) 62%,var(--black))');
    if (f.heading) SITE.heading.forEach(function (n) { v.push(n + ':' + f.heading.css); });
    if (f.body) SITE.body.forEach(function (n) { v.push(n + ':' + f.body.css); });
    return v.length ? ':root{' + v.join(';') + '}' : '';
  }

  function fonts(t) {
    var f = t.fonts || {}, fam = [f.heading, f.body].filter(function (x) { return x && x.gf; }).map(function (x) { return 'family=' + x.gf; });
    var l = document.getElementById('h8-fonts');
    if (!fam.length) { if (l) l.parentNode.removeChild(l); return; }
    var href = 'https://fonts.googleapis.com/css2?' + fam.join('&') + '&display=swap';
    if (!l) { l = document.createElement('link'); l.id = 'h8-fonts'; l.rel = 'stylesheet'; document.head.appendChild(l); }
    if (l.getAttribute('href') !== href) l.setAttribute('href', href);
  }

  function css(t) {
    var g = t.grid || {}, h = t.hero || {}, w = t.waitlist || {}, out = vars(t);
    out += SITE.grid(g.desktop, g.mobile);
    if (g.prices === false) out += SITE.prices + '{display:none!important}';
    if (w.on === false) out += SITE.waitSel + '{display:none!important}';
    out += '.h8-dim{position:absolute;inset:0;pointer-events:none;z-index:1;background:#000;opacity:' + ((h.dim || 0) / 100) + '}';
    if (MULTI) out += '.hero-tag{margin:0;font:500 12px/1.4 var(--f-wide);letter-spacing:.26em;text-transform:uppercase;color:color-mix(in srgb,var(--fg) 78%,transparent);text-align:center}'
      + '.h8pol{position:fixed;inset:0;z-index:300;display:grid;place-items:center;padding:16px;background:rgba(0,0,0,.72)}.h8pol[hidden]{display:none}'
      + '.h8pol-box{width:min(620px,100%);max-height:min(80vh,720px);display:flex;flex-direction:column;background:var(--panel,#0e0f11);color:var(--fg);border:1px solid var(--line,#2a2c30);border-radius:18px}'
      + '.h8pol-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 20px;border-bottom:1px solid var(--line,#2a2c30)}.h8pol-head h2{margin:0;font:600 18px var(--f-title);text-transform:lowercase}'
      + '.h8pol-x{border:0;background:none;color:inherit;font:600 14px var(--f-wide);cursor:pointer;padding:6px}.h8pol-body{overflow:auto;padding:16px 20px 22px;font-size:14.5px;line-height:1.6}.h8pol-body p{margin:0 0 12px}'
      + '.h8-wait{margin-top:16px;padding:14px;border:1px solid var(--line);border-radius:14px}.h8-wait p{margin:0 0 10px;font-size:14px}.h8-wait-row{display:flex;gap:8px}.h8-wait-row input{flex:1;min-width:0;padding:12px;border:1px solid var(--line-hi,#50545b);border-radius:10px;background:transparent;color:var(--fg);font:inherit}'
      + '.h8-wait-row button{padding:12px 16px;border:0;border-radius:10px;background:var(--fg);color:var(--black);font:600 13px var(--f-wide);cursor:pointer}.h8-wait .wait-msg{margin:8px 0 0;font-size:13px;color:var(--muted)}.h8-wait .wait-msg.bad{color:#ff7a6e}';
    return out;
  }

  /* a line or button the owner has written replaces the original wording; blank brings the original back */
  function setText(node, key, val) {
    if (!node) return;
    if (!(key in orig)) orig[key] = node.textContent;
    node.textContent = val || orig[key];
  }

  function hero(t) {
    var h = t.hero || {};
    var tag = document.querySelector(SITE.tag);
    if (!tag && MULTI && h.tagline) { var c = document.querySelector('.hero-center'), name = c && (c.querySelector('.hero-name') || c.querySelector('.hero-logo-wrap')); if (c) { tag = document.createElement('p'); tag.className = 'hero-tag'; c.insertBefore(tag, name ? name.nextSibling : null); orig.tagN = ''; } }
    if (tag) { if (MULTI) { tag.textContent = h.tagline || ''; tag.hidden = !h.tagline; } else setText(tag, 'tag', h.tagline); }
    setText(document.querySelector(SITE.btn), 'btn', h.button);
    var box = document.querySelector(SITE.box);
    if (box) { var d = box.querySelector('.h8-dim'); if (!d) { d = document.createElement('div'); d.className = 'h8-dim'; d.setAttribute('aria-hidden', 'true'); box.appendChild(d); } }
  }

  function apply(t) {
    T = t; window.H8_THEME = t;
    el('h8-theme', 'style').textContent = css(t);
    fonts(t); hero(t); policies(t);
    var m = document.querySelector('meta[name="theme-color"]'); if (m && t.colors && t.colors.bg) m.setAttribute('content', t.colors.bg);
  }

  /* ---- Nore only: footer links and a pop-up for the Privacy policy and Terms of sale (Froid's pop-ups live in gate.js) */
  var panel = null;
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function para(t) { return String(t || '').split(/\n{2,}/).map(function (x) { return x.trim(); }).filter(Boolean).map(function (x) { return '<p>' + esc(x).replace(/\n/g, '<br>') + '</p>'; }).join(''); }
  function openPolicy(kind) {
    var p = ((T || {}).policies || {})[kind]; if (!p) return;
    if (!panel) {
      panel = document.createElement('div'); panel.className = 'h8pol'; panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-labelledby', 'h8polT');
      panel.innerHTML = '<div class="h8pol-box"><div class="h8pol-head"><h2 id="h8polT"></h2><button type="button" class="h8pol-x">Close</button></div><div class="h8pol-body"></div></div>';
      document.body.appendChild(panel);
      panel.addEventListener('click', function (e) { if (e.target === panel || e.target.closest('.h8pol-x')) panel.hidden = true; });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') panel.hidden = true; });
    }
    panel.querySelector('#h8polT').textContent = kind === 'privacy' ? 'Privacy policy' : 'Terms of sale';
    panel.querySelector('.h8pol-body').innerHTML = para(p); panel.hidden = false; panel.querySelector('.h8pol-x').focus();
  }
  function policies(t) {
    if (SITE.policies !== 'modal') return;
    var wrap = document.querySelector('.foot-links'); if (!wrap) return;
    [['privacy', 'Privacy'], ['terms', 'Terms']].forEach(function (k) {
      var a = wrap.querySelector('[data-h8-policy="' + k[0] + '"]'), has = !!((t.policies || {})[k[0]] || '').trim();
      if (has && !a) { a = document.createElement('a'); a.className = 'foot-contact'; a.href = '#' + k[0]; a.setAttribute('data-h8-policy', k[0]); a.textContent = k[1]; a.addEventListener('click', function (e) { e.preventDefault(); openPolicy(k[0]); }); wrap.appendChild(a); }
      if (a) a.hidden = !has;
    });
  }

  /* ---- Nore only: the "Notify me" form on a sold-out size. theme.js calls H8Wait.paint(variant) whenever the chosen size changes. */
  if (NORE) window.H8Wait = {
    paint: function (v) {
      var w = (T && T.waitlist) || {}, box = document.getElementById('h8Wait'), btn = document.querySelector('button[name="add"]');
      if (!btn) return;
      if (!v || w.on === false || S.mail === false) { if (box) box.hidden = true; return; }
      if (!box) {
        box = document.createElement('form'); box.id = 'h8Wait'; box.className = 'h8-wait'; box.noValidate = true;
        box.innerHTML = '<p class="h8-wait-t"></p><div class="h8-wait-row"><input type="email" inputmode="email" autocomplete="email" placeholder="Your email" aria-label="Your email"><button type="submit">Notify me</button></div><p class="wait-msg" role="status"></p>';
        var anchor = btn.closest('form') || btn.parentNode; anchor.parentNode.insertBefore(box, anchor.nextSibling);
        box.addEventListener('submit', function (e) {
          e.preventDefault();
          var inp = box.querySelector('input'), msg = box.querySelector('.wait-msg'), b = box.querySelector('button'), say = function (t, bad) { msg.textContent = t; msg.className = 'wait-msg' + (bad ? ' bad' : ''); };
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inp.value.trim())) return say('Please enter a valid email address.', true);
          b.disabled = true;
          fetch('/api/waitlist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: box.dataset.id, email: inp.value.trim() }) })
            .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
            .then(function (r) { b.disabled = false; if (r.ok) { try { localStorage.setItem('nore-wait:' + box.dataset.id, '1'); } catch (x) {} inp.value = ''; say('Done. We will email you once, when it is back.'); } else say((r.j && r.j.error) || 'Something went wrong. Please try again.', true); })
            .catch(function () { b.disabled = false; say('Something went wrong. Please try again.', true); });
        });
      }
      box.hidden = false; box.dataset.id = v.id;
      var on = false; try { on = !!localStorage.getItem('nore-wait:' + v.id); } catch (x) {}
      box.querySelector('.h8-wait-t').textContent = (v.o && v.o.length ? v.o.join(' / ') + ' is sold out. ' : 'Sold out. ') + (w.text || 'Leave your email and we will tell you when it is back.');
      box.querySelector('.wait-msg').textContent = on ? 'You are on the list. We will email you once.' : ''; box.querySelector('.wait-msg').className = 'wait-msg';
    }
  };

  /* turns the admin's raw theme (font keys) into the public shape, for the live preview */
  function resolve(raw, list) {
    var by = {}; (list || []).forEach(function (f) { by[f.key] = f; });
    var f = raw.fonts || {}, pick = function (k) { return k && by[k] ? { css: by[k].css, gf: by[k].gf } : null; };
    return { colors: raw.colors || {}, fonts: { heading: pick(f.heading), body: pick(f.body) }, hero: raw.hero || {}, grid: raw.grid || {}, waitlist: raw.waitlist || {}, policies: raw.policies || {} };
  }
  window.addEventListener('message', function (e) {
    if (e.origin !== location.origin || !e.data || !e.data.h8preview) return;
    try { apply(resolve(e.data.h8preview, e.data.fonts)); } catch (x) {}
  });

  function start() { if (S && S.theme) apply(S.theme); else { T = {}; window.H8_THEME = {}; } }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
