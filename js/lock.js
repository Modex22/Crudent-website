/* Closed screen. When the owner has closed the shop (Admin → Store lock) the product feed carries
   window.H8_LOCK = { on, msg, title, opensAt, pw, v, now }. Visitors who have not been let in see this full-screen box over the page:
   - closed until the owner opens it: the message, and a password box if the owner set a password;
   - a drop: the drop name, a live countdown to `opensAt`, and the message. The shop opens by itself at that moment, and the screen goes away
     without a reload. A password (if set) lets chosen people in early, under "Have a password?".
   - if the site can send email (L.rm), a "Remind me" box: the visitor leaves an email and gets ONE email the moment the shop opens (api/_lib/dropremind.js).
   While the screen is up, the page behind it stays quiet: no hero video, and no music unless the visitor presses "Play sound".
   When the shop opens the page reloads, so the visitor sees current products and stock.
   The right password sets a signed cookie that /api/checkout checks, so nothing can be bought round the screen.
   The feed is cached for a few seconds, so the screen asks /api/lockstate (never cached) for the true clock and to see when the shop opens.
   Loaded right after /api/products.js on every storefront page. */
(function () {
  'use strict';
  var L = window.H8_LOCK;
  /* every page starts hidden (the h8-wait class set in its <head>) so a closed shop is never seen behind this screen: show it once we know */
  function uncover() { document.documentElement.classList.remove('h8-wait'); }
  if (!L) { uncover(); return; }
  var OPENED = 'h8-opened';
  /* The server already checked this visitor's cookie when it made the feed: `ok` means they were let in, and only then did it send the products. */
  if (L.on && L.ok) { L.on = false; uncover(); return; }
  /* "just reloaded" marker: kept in sessionStorage, or in window.name when the browser will not allow storage, so a reload can never repeat forever */
  function markOpened() { var v = L.v + ':' + Date.now(); try { sessionStorage.setItem(OPENED, v); return true; } catch (e) {} try { window.name = OPENED + '=' + v; return true; } catch (e) {} return false; }
  function openedMark() { var r = ''; try { r = sessionStorage.getItem(OPENED) || ''; } catch (e) {} if (!r) { var m = String(window.name || '').match(/h8-opened=(\d+:\d+)/); r = m ? m[1] : ''; } return r; }
  /* A closing the owner scheduled: the page is open now, so wait for the moment, ask the server's clock (never cached) and, if the shop really is
     closed by then, put the closed screen up without a reload. The feed is cached for a minute or two, so a page loaded just after the closing
     time can still say "open": the same check catches it at once. Checkout refuses on the server either way. */
  if (!L.on) {
    /* a scheduled closing whose time has already come stays covered until the server has answered */
    if (!L.closesAt || L.closesAt > Date.now()) uncover();
    if (!L.closesAt) return;
    var wOffset = 0, wTimer = null;
    var watch = function () {
      var t0 = Date.now();
      fetch('/api/lockstate?sched=1', { cache: 'no-store', credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (!j || j.ok === false) { uncover(); return; }
          if (j.now) wOffset = j.now - (t0 + Date.now()) / 2;
          if (j.on) { L.on = true; L.opensAt = j.opensAt || 0; run(); return; }
          uncover();
          if (j.closesAt) {
            var ms = j.closesAt - (Date.now() + wOffset);
            wTimer = setTimeout(watch, Math.min(Math.max(ms + 500, 1000), 2147000000));
          }
        })
        .catch(function () { uncover(); wTimer = setTimeout(watch, 60000); });
    };
    watch();
    return;
  }
  /* Just reloaded because the shop opened? The product feed is cached for up to a few minutes and may still say "closed", so ask the server first. */
  var justOpened = false;
  try { var seen = String(openedMark()).split(':'); justOpened = seen[0] === String(L.v) && Date.now() - Number(seen[1]) < 5 * 60 * 1000; } catch (e) {}
  if (!justOpened) { run(); return; }
  window.H8_LOCKED = true;
  fetch('/api/lockstate', { cache: 'no-store', credentials: 'same-origin' })
    .then(function (r) { return r.json(); })
    .then(function (j) {
      if (j && j.ok !== false && !j.on) { window.H8_LOCKED = false; L.on = false; uncover(); wake(); return; }
      run();
    })
    .catch(function () { run(); });
  /* the page held its video back while we were asking: nudge it to look again */
  function wake() { try { window.dispatchEvent(new Event('h8:wake')); } catch (e) {} }

  function run() {
  var done = false, offset = 0, timer = null, poll = null;
  window.H8_LOCKED = true;
  var DEFAULT_MSG = 'We are closed for now. Check back soon.';
  /* the same photos, order and timing as the slideshow at the front of the homepage (the last one repeats the first so the loop has no jump) */
  var SLIDES = [3, 1, 2, 4, 3].map(function (n) { return '/assets/slide-' + n + '.jpg'; });

  var css = document.createElement('style');
  var T = 'var(--f-title,"Michroma","Archivo",sans-serif)', W = 'var(--f-wide,"Archivo","Helvetica Neue",Arial,sans-serif)', RED = 'var(--signal,#d4162f)';
  css.textContent = [
    'html.h8-lock-on,html.h8-lock-on body{height:100%!important;min-height:0!important;overflow:hidden!important}',
    '.h8lock{position:fixed;top:0;left:0;right:0;height:100%;height:100dvh;z-index:2147483000;display:flex;flex-direction:column;overflow:hidden;background:var(--black,#050505);color:var(--fg,#f6f6f7);text-align:center;font-family:' + W + '}',
    '.h8lock *{box-sizing:border-box}',
    '.h8lock [hidden]{display:none!important}',
    '.h8lock .ph{position:relative;flex:1 1 0;min-height:72px;overflow:hidden}',   /* the photo takes whatever height the rest leaves */
    '.h8lock .lk-track{position:absolute;top:0;bottom:0;left:0;display:flex;width:500%;animation:lk-slides 24.8s infinite;will-change:transform}',
    '.h8lock .lk-track img{flex:0 0 20%;width:20%;max-width:none;height:100%;object-fit:cover;object-position:50% 30%;filter:brightness(.84) contrast(1.05)}',
    '@keyframes lk-slides{0%{transform:translate3d(0,0,0);animation-timing-function:linear}20.16%{transform:translate3d(0,0,0);animation-timing-function:cubic-bezier(.65,0,.25,1)}25%{transform:translate3d(-20%,0,0);animation-timing-function:linear}45.16%{transform:translate3d(-20%,0,0);animation-timing-function:cubic-bezier(.65,0,.25,1)}50%{transform:translate3d(-40%,0,0);animation-timing-function:linear}70.16%{transform:translate3d(-40%,0,0);animation-timing-function:cubic-bezier(.65,0,.25,1)}75%{transform:translate3d(-60%,0,0);animation-timing-function:linear}95.16%{transform:translate3d(-60%,0,0);animation-timing-function:cubic-bezier(.65,0,.25,1)}100%{transform:translate3d(-80%,0,0)}}',
    '@media (prefers-reduced-motion:reduce){.h8lock .lk-track{animation:none}}',
    '.h8lock .ph:after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(rgba(5,5,5,.6),rgba(5,5,5,0) 24%,rgba(5,5,5,0) 60%,var(--black,#050505))}',
    '.h8lock.nophoto .ph{min-height:76px}',
    '.h8lock.nophoto .ph:after{display:none}',
    '.h8lock .bar{position:absolute;z-index:1;left:22px;right:18px;top:18px;top:max(18px,env(safe-area-inset-top));display:flex;justify-content:space-between;align-items:center}',
    '.h8lock .wm{font-family:' + W + ';font-weight:800;font-stretch:125%;font-size:24px;line-height:1}',
    '.h8lock .wm b{color:' + RED + ';font-weight:800}',
    '.h8lock .snd{min-height:36px;padding:0 14px;border:1px solid rgba(255,255,255,.4);border-radius:20px;background:rgba(0,0,0,.55);color:#fff;font:500 12px ' + W + ';cursor:pointer}',
    '.h8lock .side{flex:0 1 auto;min-height:0;display:flex;flex-direction:column;padding:0 22px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none}',
    '.h8lock .side::-webkit-scrollbar{display:none}',
    '.h8lock .side>*{flex-shrink:0}',
    '.h8lock .h8lock-in{width:100%;max-width:440px;margin:0 auto;padding:4px 0 20px}',
    '.h8lock .ttl{display:flex;align-items:center;justify-content:center;gap:10px;margin:0 0 16px;font-family:' + T + ';font-weight:400;font-size:13px;line-height:1.5;letter-spacing:.14em;text-transform:uppercase}',
    '.h8lock .ttl:before{content:"";flex:none;width:7px;height:7px;border-radius:50%;background:' + RED + '}',
    '.h8lock.shut .ttl{display:block;font-size:clamp(19px,5.4vw,28px);letter-spacing:.06em;margin-bottom:14px;text-wrap:balance}',
    '.h8lock.shut .ttl:before{display:block;width:36px;height:2px;border-radius:0;margin:0 auto 18px}',
    '.h8lock .lk-cd{display:flex;justify-content:center;margin:0 0 12px}',
    '.h8lock .lk-cd>div{flex:1;max-width:92px;min-width:0}',
    '.h8lock .lk-cd>div+div{border-left:1px solid ' + RED + '}',
    '.h8lock .lk-cd>div.first{border-left:0}',
    '.h8lock .lk-cd b{display:block;font-family:' + T + ';font-weight:400;font-size:clamp(26px,7.8vw,38px);line-height:1.1;font-variant-numeric:tabular-nums}',
    '.h8lock .lk-cd span{display:block;margin-top:6px;font-size:11px;opacity:.55}',
    '.h8lock p{margin:0 0 14px;font-size:16px;line-height:1.5;opacity:.88}',
    '.h8lock p.when{font-size:13px;opacity:.65;margin-bottom:18px}',
    '.h8lock form{display:grid;gap:10px;max-width:440px;margin:0 auto}',
    '.h8lock input{width:100%;height:50px;margin:0;padding:0 14px;border:1px solid rgba(255,255,255,.34);background:rgba(255,255,255,.04);color:inherit;font:inherit;font-size:16px;border-radius:0;text-align:left}',
    '.h8lock input:focus{outline:2px solid var(--fg,#f6f6f7);outline-offset:2px}',
    '.h8lock button.go{height:50px;padding:0 20px;border:1px solid ' + RED + ';background:' + RED + ';color:#fff;font-family:' + W + ';font-weight:800;font-size:13px;line-height:1;letter-spacing:.1em;text-transform:uppercase;cursor:pointer;border-radius:0}',
    '.h8lock button:disabled{opacity:.55;cursor:wait}',
    '.h8lock .lk-rm-row{display:flex;gap:8px}',
    '.h8lock .lk-rm input{flex:1;min-width:0}',
    '.h8lock .lk-rm button.go{flex:none}',
    '.h8lock.shut .lk-rm-row{flex-direction:column}',
    '.h8lock.shut .lk-rm input{flex:none;text-align:center}',
    '.h8lock .lk-g{display:flex;flex-direction:column;align-items:center;gap:6px;margin-top:2px}.h8lock .lk-g .or{font-family:' + W + ';font-size:10px;letter-spacing:.18em;text-transform:uppercase;opacity:.55}.h8lock .lk-gb{min-height:40px;display:flex;justify-content:center;color-scheme:light}',
    '.h8lock .lk-rm p.lk-ok{margin:0;padding:14px;border:1px solid rgba(255,255,255,.22);font-size:14px;opacity:.95}',
    '.h8lock .cal{display:flex;align-items:center;justify-content:center;height:46px;margin-top:8px;border:1px solid rgba(255,255,255,.28);color:inherit;font-size:13px;text-decoration:none}',
    '.h8lock p.note{margin:12px 0 0;font-size:12px;opacity:.5}',
    '.h8lock p.lk-err{min-height:0;margin:8px 0 0;font-size:14px;color:#ff8a8a;opacity:1}',
    '.h8lock p.lk-err:empty{display:none}',
    '.h8lock .pwf{margin-top:6px}',
    '.h8lock .pwf input{text-align:center;letter-spacing:.08em}',
    '.h8lock .pwf button.go{background:transparent;border-color:rgba(255,255,255,.45)}',
    '.h8lock .ft{display:flex;justify-content:center;flex-wrap:wrap;gap:8px 36px;width:100%;max-width:440px;margin:auto auto 0;padding:12px 0 4px;border-top:1px solid rgba(255,255,255,.13)}',
    '.h8lock .made{width:100%;padding:10px 0 20px;padding-bottom:max(20px,env(safe-area-inset-bottom));text-align:center}',
    '.h8lock .made .choja-tag{transform-origin:center}',
    '.h8lock .made .credit-txt{font-size:11px}',
    '.h8lock .made .choja{font-size:22px;margin-left:3px}',
    '.h8lock button.early{margin:0;padding:8px 2px;border:0;background:none;color:inherit;font:inherit;font-size:13px;opacity:.75;cursor:pointer}',
    '.h8lock button.early:hover,.h8lock button.early:focus-visible{opacity:1;text-decoration:underline;text-underline-offset:3px}',
    '.h8lock .trk{margin:0}',
    '.h8lock .trk .res{margin-top:14px;padding:16px;border:1px solid rgba(255,255,255,.22);text-align:left;font-size:15px;line-height:1.45}',
    '.h8lock .trk .res h3{margin:2px 0 4px;font-family:' + T + ';font-weight:400;font-size:14px}',
    '.h8lock .trk .res .lk-sub{margin:0 0 12px;font-size:14px;opacity:.8}',
    '.h8lock .trk .res ol{list-style:none;margin:0 0 12px;padding:0}',
    '.h8lock .trk .res li{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-top:1px solid rgba(255,255,255,.12);opacity:.5}',
    '.h8lock .trk .res li.done{opacity:1}',
    '.h8lock .trk .res li small{font-size:12px;opacity:.7}',
    '.h8lock .trk .res .box{margin-top:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,.12);font-size:14px}',
    '.h8lock .trk .res .box b{display:block;font-weight:600}',
    '.h8lock .trk .res a{color:inherit}',
    '.h8lock.lk-panel .lk-rm,.h8lock.lk-panel .cal{display:none}',
    '.h8lock.lk-res .ttl,.h8lock.lk-res .lk-cd,.h8lock.lk-res .h8lock-in>p,.h8lock.lk-res .trk form{display:none}',
    '.h8lock.lk-res .ph{flex:0 0 72px}',
    '.h8lock.lk-res .side{flex:1 1 0}',
    '.h8lock .lk-lead{margin:0 0 10px}.h8lock .lk-lead p{margin:0}.h8lock .lk-lead .lk-h{font-family:' + T + ';font-size:12px;letter-spacing:.14em;text-transform:uppercase;opacity:1}.h8lock .lk-lead .lk-s{margin-top:6px;font-size:14px;opacity:.7}',
    '.h8lock .lk-rm-row.gh{display:none}.h8lock .lk-alt{display:block;margin:6px auto 0;padding:10px 12px;background:none;border:0;color:inherit;font:inherit;font-size:13px;opacity:.65;text-decoration:underline;cursor:pointer}',
    '@media (max-height:470px){.h8lock .lk-lead{margin-bottom:2px}.h8lock .lk-lead .lk-h{font-size:11px;line-height:1.1}.h8lock p.note{margin-top:2px;line-height:1.25}.h8lock .lk-g,.h8lock .lk-alt{display:none}.h8lock .lk-rm-row.gh{display:flex}}',
    '@media (max-height:760px){.h8lock .lk-lead{margin-bottom:6px}.h8lock .lk-lead .lk-s{display:none}.h8lock .ttl{margin-bottom:10px}.h8lock.shut .ttl{margin-bottom:8px}.h8lock.shut .ttl:before{margin-bottom:8px}.h8lock .lk-cd{margin-bottom:8px}.h8lock .lk-cd b{font-size:clamp(24px,7vw,32px)}.h8lock .lk-cd span{margin-top:2px}.h8lock p{margin-bottom:8px;font-size:14px}.h8lock p.when{margin-bottom:10px}.h8lock form{gap:8px}.h8lock input,.h8lock button.go{height:44px}.h8lock p.note{margin:6px 0 0;font-size:11px}.h8lock .cal{height:40px;margin-top:6px}.h8lock .h8lock-in{padding-bottom:10px}.h8lock .ft{padding:4px 0 0}.h8lock .made{padding:2px 0 8px;padding-bottom:max(8px,env(safe-area-inset-bottom))}}',
    '@media (min-width:900px),(orientation:landscape) and (min-width:560px) and (max-height:560px){.h8lock{flex-direction:row}.h8lock .ph,.h8lock.nophoto .ph,.h8lock.lk-res .ph{flex:1 1 50%;min-height:0}.h8lock .ph:after{background:linear-gradient(rgba(5,5,5,.55),rgba(5,5,5,0) 22%),linear-gradient(90deg,rgba(5,5,5,0) 70%,var(--black,#050505))}.h8lock .side,.h8lock.lk-res .side{flex:1 1 50%}.h8lock .h8lock-in{margin:auto;padding:min(40px,3vh) 0}.h8lock .ft{margin:0 auto}}'
  ].join('');
  document.head.appendChild(css);

  var box = document.createElement('div');
  box.className = 'h8lock' + (L.opensAt ? '' : ' shut'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', L.title || (L.opensAt ? 'Opening soon' : 'Closed'));
  function el(tag, cls, text) { var x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; }
  var ph = el('div', 'ph'), bar = el('div', 'bar'), wm = el('div', 'wm');
  wm.innerHTML = 'h(<b>8</b>)te';
  var track = el('div', 'lk-track'); track.setAttribute('aria-hidden', 'true');
  SLIDES.forEach(function (src) {
    var img = new Image(); img.alt = ''; img.onerror = function () { track.remove(); box.classList.add('nophoto'); }; img.src = src; track.appendChild(img);
  });
  bar.appendChild(wm); ph.appendChild(track); ph.appendChild(bar); box.appendChild(ph);

  /* music stays off while the shop is closed unless the visitor asks for it */
  var bgm = document.getElementById('bgm'), soundOn = false;
  if (bgm) {
    var snd = el('button', 'snd', 'Play sound'); snd.type = 'button'; snd.setAttribute('aria-pressed', 'false');
    var paintSnd = function () { var on = soundOn && !bgm.paused; snd.textContent = on ? 'Sound off' : 'Play sound'; snd.setAttribute('aria-pressed', String(on)); };
    snd.addEventListener('click', function () {
      if (soundOn && !bgm.paused) { soundOn = false; bgm.pause(); }
      else { soundOn = true; try { bgm.volume = 0.6; } catch (e) {} var p = bgm.play(); if (p && p.catch) p.catch(function () { soundOn = false; paintSnd(); }); }
      paintSnd();
    });
    bgm.addEventListener('playing', paintSnd); bgm.addEventListener('pause', paintSnd);
    bar.appendChild(snd);
  }
  /* anything else on the page that tries to play behind the screen is paused straight away */
  function allowed(m) { return m === bgm && soundOn; }
  function guard(e) { var m = e.target; if (!done && m && m.pause && !allowed(m)) m.pause(); }
  function hush() { if (done) return; [].forEach.call(document.querySelectorAll('video,audio'), function (m) { if (!allowed(m)) m.pause(); }); }
  document.addEventListener('play', guard, true);
  window.addEventListener('load', hush);

  var side = el('div', 'side'), inner = el('div', 'h8lock-in');
  var custom = L.msg && L.msg !== DEFAULT_MSG;
  inner.appendChild(el('h2', 'ttl', L.title || (L.opensAt ? 'Next drop' : (custom ? 'Closed for now' : 'Back soon'))));

  var cdEls = null, when = null;
  if (L.opensAt) {
    var cd = el('div', 'lk-cd'); cd.setAttribute('role', 'timer'); cd.setAttribute('aria-label', 'Time until the shop opens');
    cdEls = {};
    [['d', 'days'], ['h', 'hours'], ['m', 'mins'], ['s', 'secs']].forEach(function (x) {
      var cell = el('div'), n = el('b', '', '--'), l = el('span', '', x[1]);
      cell.appendChild(n); cell.appendChild(l); cd.appendChild(cell); cdEls[x[0]] = n;
    });
    inner.appendChild(cd);
    if (custom) inner.appendChild(el('p', '', L.msg));
    when = el('p', 'when');
    try { when.textContent = 'Opens ' + new Date(L.opensAt).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short' }); inner.appendChild(when); } catch (e) {}
  } else inner.appendChild(el('p', '', L.msg || DEFAULT_MSG));

  /* "Sign up for updates": the opening email, plus any news the owner sends about the drop (Admin → Store lock) */
  if (L.rm) {
    var rm = el('div', 'lk-rm'), rmKey = 'h8-remind', joined = false;
    try { joined = localStorage.getItem(rmKey) === String(L.v); } catch (e) {}
    var rmOk = function () { rm.textContent = ''; rm.appendChild(el('p', 'lk-ok', L.opensAt ? 'You are signed up. We will email you about this drop and when it opens.' : 'You are signed up. We will email you when we are back.')); };
    if (joined) rmOk();
    else {
      var rf = el('form'), row = el('div', 'lk-rm-row'), em = el('input'), rb = el('button', 'go', 'Sign up'), re = el('p', 'lk-err');
      rf.setAttribute('novalidate', '');
      var lead = el('div', 'lk-lead'); lead.appendChild(el('p', 'lk-h', 'Sign up for updates')); lead.appendChild(el('p', 'lk-s', L.opensAt ? 'Get an email when the shop opens, plus news about the drop.' : 'Get an email when we’re back, plus news about the next drop.'));
      em.type = 'email'; em.inputMode = 'email'; em.autocomplete = 'email'; em.placeholder = 'Your email'; em.setAttribute('aria-label', 'Your email'); em.maxLength = 120;
      rb.type = 'submit'; re.setAttribute('role', 'alert');
      row.appendChild(em); row.appendChild(rb);
      /* Google is the main way in: its button comes first and the typed-email box waits behind "Use your email instead". Instagram, TikTok and Facebook's own browsers
         do not let Google sign-in work, so people there get the email box straight away, and so does anyone whose Google button cannot load. */
      var inApp = /Instagram|FBAN|FBAV|FB_IAB|FBIOS|musical_ly|TikTok|Bytedance|Snapchat|MicroMessenger|Line\//i.test(navigator.userAgent || '');
      var gw = null, alt = null;
      if (L.gid && !inApp) {
        gw = el('div', 'lk-g'); alt = el('button', 'lk-alt', 'Sign up with your email instead'); alt.type = 'button'; alt.hidden = true;
        row.className += ' gh';
        rf.appendChild(lead); rf.appendChild(gw); rf.appendChild(alt);
        alt.addEventListener('click', function () { row.className = 'lk-rm-row'; alt.hidden = true; try { em.focus(); } catch (e) {} });
      }
      if (!lead.parentNode) rf.appendChild(lead);
      rf.appendChild(row); rf.appendChild(re);
      rf.appendChild(el('p', 'note', 'We only email you about this shop. You can unsubscribe any time.'));
      rm.appendChild(rf);
      /* typed email, or the token Google gave the page: the server checks it and uses only the verified address */
      var sendRemind = function (payload) {
        if (done) return;
        rb.disabled = true; re.textContent = '';
        fetch('/api/remind', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
          .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
          .then(function (x) {
            if (!x.ok) { re.textContent = x.j.error || 'That did not go through. Please try again.'; rb.disabled = false; return; }
            if (x.j.open) { open(); return; }
            try { localStorage.setItem(rmKey, String(L.v)); } catch (e) {}
            rmOk();
          })
          .catch(function () { re.textContent = 'Could not reach the shop. Check your connection and try again.'; rb.disabled = false; });
      };
      rf.addEventListener('submit', function (e) {
        e.preventDefault(); if (done) return;
        var v = em.value.trim();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { re.textContent = 'Enter a valid email address.'; return; }
        sendRemind({ email: v });
      });
      /* "Continue with Google": Google's own button, loaded after the screen is up. If the script cannot load (blocked, offline) the button simply never appears. */
      if (gw) {
        var showEmail = function () { if (!gw.hidden && !gw.getAttribute('data-wait')) return; gw.hidden = true; alt.hidden = true; row.className = 'lk-rm-row'; };
        gw.setAttribute('data-wait', '1'); gw.style.minHeight = '44px';
        var gTimer = setTimeout(showEmail, 3500);
        var gs = document.createElement('script'); gs.src = 'https://accounts.google.com/gsi/client'; gs.async = true;
        gs.onerror = function () { clearTimeout(gTimer); showEmail(); };
        gs.onload = function () {
          try {
            window.google.accounts.id.initialize({ client_id: L.gid, callback: function (resp) { if (resp && resp.credential) sendRemind({ credential: resp.credential }); }, auto_select: false, cancel_on_tap_outside: true });
            var holder = el('div', 'lk-gb'); gw.appendChild(holder);
            window.google.accounts.id.renderButton(holder, { type: 'standard', theme: 'filled_black', size: 'large', text: 'signup_with', shape: 'rectangular', logo_alignment: 'left', width: Math.min(300, Math.max(200, (inner.clientWidth || 300) - 40)) });
            clearTimeout(gTimer); gw.removeAttribute('data-wait'); gw.style.minHeight = ''; gw.hidden = false; alt.hidden = row.className.indexOf('gh') < 0;
          } catch (e) { clearTimeout(gTimer); showEmail(); }
        };
        document.head.appendChild(gs);
      }
    }
    inner.appendChild(rm);
  }
  if (L.opensAt) { var cal = el('a', 'cal', 'Add to calendar'); cal.href = '/api/lockstate?ics=1'; inner.appendChild(cal); }

  var ft = el('div', 'ft');
  var form = null, pw = null, btn = null, err = null, early = null;
  if (L.pw) {
    form = el('form', 'pwf'); form.setAttribute('novalidate', '');
    pw = el('input'); pw.type = 'password'; pw.autocomplete = 'current-password'; pw.placeholder = 'Password'; pw.setAttribute('aria-label', 'Password'); pw.maxLength = 80;
    btn = el('button', 'go', 'Enter'); btn.type = 'submit';
    err = el('p', 'lk-err'); err.setAttribute('role', 'alert');
    form.appendChild(pw); form.appendChild(btn); form.appendChild(err);
    if (L.opensAt || L.rm) {
      form.hidden = true;
      early = el('button', 'early', 'Have a password?'); early.type = 'button';
      early.addEventListener('click', function () { view('pw'); try { pw.focus({ preventScroll: true }); } catch (e) {} });
      ft.appendChild(early);
    }
    inner.appendChild(form);
  }

  /* "Track an order": people who already paid can look their order up while the shop is closed. Same lookup as the track page (/api/track),
     and the one-tap link in the order email (track.html?o=…&t=…) lands here too, so it keeps working through a closing. */
  var tk = document.createElement('div'); tk.className = 'trk';
  var tkOpen = document.createElement('button'); tkOpen.type = 'button'; tkOpen.className = 'early'; tkOpen.textContent = 'Track an order';
  var tkForm = document.createElement('form'), tkRef = document.createElement('input'), tkMail = document.createElement('input'), tkGo = document.createElement('button'), tkErr = document.createElement('p'), tkRes = document.createElement('div');
  tkForm.hidden = true; tkForm.setAttribute('novalidate', ''); tkRes.setAttribute('aria-live', 'polite');
  tkRef.type = 'text'; tkRef.placeholder = 'Order number (H8-XXXXXXXX-XXXXXX)'; tkRef.setAttribute('aria-label', 'Order number'); tkRef.autocomplete = 'off'; tkRef.autocapitalize = 'characters'; tkRef.spellcheck = false; tkRef.maxLength = 100;
  tkMail.type = 'email'; tkMail.inputMode = 'email'; tkMail.autocomplete = 'email'; tkMail.placeholder = 'Email used at checkout'; tkMail.setAttribute('aria-label', 'Email used at checkout'); tkMail.maxLength = 160;
  tkGo.type = 'submit'; tkGo.className = 'go'; tkGo.textContent = 'Track order';
  tkErr.className = 'lk-err'; tkErr.setAttribute('role', 'alert');
  tkForm.appendChild(tkRef); tkForm.appendChild(tkMail); tkForm.appendChild(tkGo); tkForm.appendChild(tkErr);
  tk.appendChild(tkForm); tk.appendChild(tkRes); inner.appendChild(tk); ft.appendChild(tkOpen);
  /* everything stays on one screen: opening the password box or the order lookup puts it where the sign-up was */
  var back = el('button', 'early', 'Back'); back.type = 'button'; back.hidden = true; ft.insertBefore(back, ft.firstChild);
  function view(name) {
    box.classList.toggle('lk-panel', !!name); box.classList.remove('lk-res');
    if (early) { form.hidden = name !== 'pw'; early.hidden = name === 'pw'; err.textContent = ''; }
    tkForm.hidden = name !== 'trk'; tkOpen.hidden = name === 'trk'; tkRes.textContent = ''; tkErr.textContent = '';
    back.hidden = !name;
  }
  back.addEventListener('click', function () { view(''); });
  function tkShow() { view('trk'); }
  tkOpen.addEventListener('click', function () { tkShow(); try { tkRef.focus({ preventScroll: true }); } catch (e) {} });
  function tkEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function tkWhen(d) { if (!d) return ''; var t = new Date(d); return isNaN(t) ? '' : t.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
  var TKHEAD = { PROCESSING: ['We are preparing your order', 'Payment received. We will email you the moment it ships.'], SHIPPED: ['Your order is on its way', 'It has left us and is on the way to you.'], DELIVERED: ['Delivered', 'Your order has been delivered. Thank you.'] };
  function tkRender(o) {
    if (tkForm.hidden) return;   /* they pressed Back while it was loading */
    box.classList.add('lk-res');
    var h = TKHEAD[o.status] || TKHEAD.PROCESSING, sh = o.shipment, s = '<p class="lk-sub">Order <b>' + tkEsc(o.reference) + '</b></p><h3>' + tkEsc(h[0]) + '</h3><p class="lk-sub">' + tkEsc(h[1]) + '</p><ol>';
    (o.steps || []).forEach(function (st) { s += '<li class="' + (st.done ? 'done' : '') + '"><span>' + tkEsc(st.label) + '</span><small>' + (st.done ? tkEsc(tkWhen(st.at)) : '') + '</small></li>'; });
    s += '</ol>';
    if (sh && (sh.carrier || sh.trackingNumber || sh.trackingUrl || sh.note)) {
      s += '<div class="box"><b>Shipment</b>' + (sh.carrier ? tkEsc(sh.carrier) + '<br>' : '') + (sh.trackingNumber ? 'Tracking number: ' + tkEsc(sh.trackingNumber) + '<br>' : '') + (sh.note ? tkEsc(sh.note) + '<br>' : '') +
        (/^https:\/\//i.test(sh.trackingUrl || '') ? '<a target="_blank" rel="noopener noreferrer" href="' + tkEsc(sh.trackingUrl) + '">Track with the carrier</a>' : '') + '</div>';
    }
    s += '<div class="box"><b>Your items</b>' + (o.lines || []).map(function (l) { return tkEsc(l.title) + (l.options && l.options.length ? ' (' + l.options.map(function (x) { return tkEsc(x.value); }).join(', ') + ')' : '') + ' × ' + tkEsc(l.q); }).join('<br>') + '</div>';
    if (o.shipTo) s += '<div class="box"><b>Delivering to</b>' + tkEsc((o.name ? o.name + ' · ' : '') + o.shipTo) + '</div>';
    tkRes.innerHTML = '<div class="res">' + s + '</div>';
  }
  function tkLookup(body) {
    tkGo.disabled = true; tkErr.textContent = ''; tkRes.textContent = ''; box.classList.remove('lk-res');
    fetch('/api/track', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        if (!x.ok || !x.j.order) { tkErr.textContent = x.j.error || 'We could not look that up right now. Please try again.'; return; }
        tkRender(x.j.order);
        try { if (body.token && history.replaceState) history.replaceState(null, '', location.pathname); } catch (e) {}   /* keep the private link out of the address bar */
      })
      .catch(function () { tkErr.textContent = 'Could not reach the shop. Check your connection and try again.'; })
      .then(function () { tkGo.disabled = false; });
  }
  tkForm.addEventListener('submit', function (e) {
    e.preventDefault(); var r = tkRef.value.trim(), m = tkMail.value.trim();
    if (!r || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m)) { tkErr.textContent = 'Enter your order number and the email you used at checkout.'; return; }
    tkLookup({ reference: r, email: m });
  });
  try {
    var qs = new URLSearchParams(location.search), qo = qs.get('o'), qt = qs.get('t');
    if (qo && (/track/i.test(location.pathname) || qt)) { tkShow(); tkRef.value = qo; if (qt) tkLookup({ reference: qo, token: qt }); }
  } catch (e) {}

  /* the maker's tag, same as in the site footer (styles and the jumping dot come from theme.css and theme.js) */
  var made = el('div', 'made');
  made.innerHTML = '<a class="choja-tag modex-credit" href="https://modexart.com" target="_blank" rel="noopener noreferrer" aria-label="Visit Modex"><span class="modex-label">powered by</span><img class="modex-logo" src="images/modex.svg" alt="Modex"></a>';
  side.appendChild(inner); side.appendChild(ft); side.appendChild(made); box.appendChild(side);

  var root = document.documentElement, prevOverflow = root.style.overflow;
  root.style.overflow = 'hidden'; root.classList.add('h8-lock-on');
  function mount() {
    if (!document.body) return setTimeout(mount, 20);
    document.body.appendChild(box); uncover(); hush();
    if (L.pw && !L.opensAt && !L.rm && window.matchMedia && matchMedia('(hover: hover)').matches) { try { pw.focus({ preventScroll: true }); } catch (e) {} }
  }
  mount();

  function stop() {
    if (done) return false; done = true;
    clearInterval(timer); clearTimeout(poll);
    document.removeEventListener('play', guard, true);
    return true;
  }
  function say(text) { var t = inner.querySelector('.ttl'); if (t) t.textContent = text; }
  /* the shop opened: reload, so the visitor gets current products and stock. The small random wait spreads out everyone who was waiting. */
  function open() {
    if (!stop()) return;
    markOpened();
    say('We’re open');
    setTimeout(function () { location.reload(); }, 600 + Math.random() * 900);
  }
  function two(n) { return n < 10 ? '0' + n : String(n); }
  function tick() {
    var left = Math.max(0, Math.floor((L.opensAt - (Date.now() + offset)) / 1000)), days = Math.floor(left / 86400);
    cdEls.d.textContent = two(days); cdEls.h.textContent = two(Math.floor(left % 86400 / 3600));
    cdEls.m.textContent = two(Math.floor(left % 3600 / 60)); cdEls.s.textContent = two(left % 60);
    cdEls.d.parentNode.hidden = !days; cdEls.h.parentNode.className = days ? '' : 'first';   /* under a day left: no "00 days" */
    return left;
  }
  /* ask the server (never cached): its clock, and whether the shop is still closed. Re-asks every minute, and every second once the time has come. */
  function check() {
    if (done) return;
    var t0 = Date.now();
    fetch('/api/lockstate', { cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (done || !j || j.ok === false) return;
        if (!j.on) { open(); return; }
        if (j.now) offset = j.now - (t0 + Date.now()) / 2;
        if (j.opensAt && j.opensAt !== L.opensAt) { L.opensAt = j.opensAt; }
      })
      .catch(function () {})
      .then(function () { if (done) return; var soon = L.opensAt && L.opensAt - (Date.now() + offset) <= 2000; poll = setTimeout(check, soon ? 1000 : 60000); });
  }
  var ringing = false;
  if (cdEls) { tick(); timer = setInterval(function () { if (tick() === 0 && !ringing) { ringing = true; clearTimeout(poll); check(); } }, 1000); }   /* time is up: ask right away, then every second until the shop is open */
  check();

  if (form) form.addEventListener('submit', function (e) {
    e.preventDefault(); if (done || !pw.value) return;
    btn.disabled = true; err.textContent = '';
    fetch('/api/unlock', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw.value }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        if (!x.ok) { err.textContent = x.j.error || 'That password is not right.'; btn.disabled = false; pw.select(); return; }
        if (!stop()) return;
        location.reload();        /* the page asks for the products again, and this time the cookie gets them */
      })
      .catch(function () { err.textContent = 'Could not reach the shop. Check your connection and try again.'; btn.disabled = false; });
  });
  }
})();
