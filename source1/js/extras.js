/* Shop extras that the owner switches on in Admin → Store settings (they arrive in window.H8_SETTINGS with the product list):
   - a slim top bar, optionally opening the Delivery info or Returns & refunds pop-up
   - "Delivery info" and "Returns & refunds" links in the footer (shown once there is text for them)
   - a newsletter pop-up (email and/or phone number for text alerts)
   - an optional phone box under every "stay in the loop" sign-up
   Loaded (deferred) on every page, after settings.js. Nothing here touches the cart or prices. */
(function () {
  'use strict';
  var S = window.H8_SETTINGS;
  if (!S || !S.ui) return;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var para = function (t) { return String(t || '').split(/\n{2,}/).map(function (x) { return x.trim(); }).filter(Boolean).map(function (x) { return '<p>' + esc(x).replace(/\n/g, '<br>') + '</p>'; }).join(''); };
  var naira = function (k) { return '₦' + (k / 100).toLocaleString('en-NG', { maximumFractionDigits: 0 }); };
  var info = S.info || {}, contact = S.contact || {};

  /* ---- one shared pop-up ---- */
  var modal = null, lastFocus = null;
  function closeModal() { if (!modal || modal.hidden) return; modal.hidden = true; document.documentElement.style.overflow = ''; if (lastFocus && lastFocus.focus) lastFocus.focus(); }
  function openModal(title, html) {
    if (!modal) {
      modal = document.createElement('div'); modal.className = 'h8-modal'; modal.hidden = true;
      modal.innerHTML = '<div class="h8-modal-card" role="dialog" aria-modal="true" aria-labelledby="h8ModalT"><button type="button" class="h8-modal-x" aria-label="Close">&times;</button><h2 id="h8ModalT"></h2><div id="h8ModalB"></div></div>';
      document.body.appendChild(modal);
      modal.addEventListener('click', function (e) { if (e.target === modal || e.target.closest('.h8-modal-x')) closeModal(); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });
    }
    lastFocus = document.activeElement;
    $('#h8ModalT', modal).textContent = title; $('#h8ModalB', modal).innerHTML = html;
    modal.hidden = false; document.documentElement.style.overflow = 'hidden';
    $('.h8-modal-x', modal).focus();
    return $('#h8ModalB', modal);
  }

  function contactHow() {
    return contact.instagram ? 'message us on Instagram @' + contact.instagram : contact.tiktok ? 'message us on TikTok @' + contact.tiktok
      : contact.snapchat ? 'message us on Snapchat @' + contact.snapchat : contact.whatsapp ? 'message us on WhatsApp' : contact.email ? 'email ' + contact.email : 'get in touch through the contact page';
  }
  function openInfo(kind) {
    var del = kind === 'delivery';
    var body = del ? (para(info.delivery) || '<p>We deliver across Nigeria and worldwide. The delivery fee depends on where you are and is added at checkout.</p>')
      : (para(info.returns) || '<p>Our returns and refunds policy is not published here yet. If something is wrong with your order, ' + esc(contactHow()) + ' and we will sort it out.</p>');
    var box = openModal(del ? 'Delivery info' : 'Returns & refunds', body);
    if (del) {
      fetch('/api/config').then(function (r) { return r.json(); }).then(function (j) {
        var keys = ['mainland', 'island', 'abuja', 'ph', 'outside'], by = {}; (j.shipping || []).forEach(function (x) { by[x.key] = x; });
        var rows = keys.filter(function (k) { return by[k]; });
        if (rows.length && !modal.hidden) box.insertAdjacentHTML('beforeend', '<h3>Delivery fees</h3><ul class="fees">' + rows.map(function (k) { return '<li><span>' + esc(by[k].label) + '</span><b>' + naira(by[k].kobo) + '</b></li>'; }).join('') + '</ul>');
      }).catch(function () {});
    }
  }
  document.addEventListener('click', function (e) { var b = e.target.closest('[data-h8-info]'); if (b) { e.preventDefault(); openInfo(b.getAttribute('data-h8-info')); } });

  function ready(fn) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn); else fn(); }
  ready(function () {
    /* ---- top bar ---- */
    var bar = S.bar || {};
    if (bar.on && bar.text) {
      var el = document.createElement('div'); el.className = 'topbar';
      var btn = document.createElement('button'); btn.type = 'button'; btn.textContent = bar.text;
      if (bar.action === 'delivery' || bar.action === 'returns') btn.addEventListener('click', function () { openInfo(bar.action); }); else btn.disabled = true;
      el.appendChild(btn); document.body.insertBefore(el, document.body.firstChild);
    }

    /* ---- footer links ---- */
    var foot = $('.foot-links');
    if (foot && !foot.querySelector('[data-h8-info]')) {
      [['delivery', 'Delivery info', info.delivery], ['returns', 'Returns & refunds', info.returns]].forEach(function (x) {
        if (!x[2]) return;
        var a = document.createElement('a'); a.className = 'foot-contact'; a.href = '#'; a.setAttribute('data-h8-info', x[0]); a.textContent = x[1];
        foot.insertBefore(a, foot.firstChild);
      });
    }

    /* ---- optional phone box under the footer sign-up (the same form also takes just a phone number) ---- */
    var smsOn = !!(S.sms && S.sms.on);
    var fn = $('#footerNews');
    if (!smsOn) { var os = document.querySelector('[name="optSms"]'); if (os) { var ol = os.closest('label'); if (ol) ol.remove(); } }
    if (smsOn && fn && !fn.querySelector('[name="phone"]')) {
      var field = $('.news-field', fn), email = $('[name="email"]', fn);
      if (email) email.required = false;
      var ph = document.createElement('input'); ph.type = 'tel'; ph.name = 'phone'; ph.className = 'news-phone'; ph.setAttribute('autocomplete', 'tel'); ph.setAttribute('inputmode', 'tel'); ph.placeholder = 'Phone (optional)'; ph.setAttribute('aria-label', 'Phone number for text alerts');
      var note = document.createElement('p'); note.className = 'news-note'; note.textContent = 'Add your number and we will also text you when a drop is live. Every text has a link to stop.';
      if (field) { field.insertAdjacentElement('afterend', note); field.insertAdjacentElement('afterend', ph); }
      fn.addEventListener('submit', function (e) {
        var em = email ? email.value.trim() : '', p = ph.value.replace(/[\s().-]/g, '');
        var bad = !em && !p ? 'Enter your email or phone number to sign up.' : em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em) ? 'That email address does not look right.' : p && !/^\+?\d{10,15}$/.test(p) ? 'That phone number does not look right.' : '';
        if (!bad) return;
        e.preventDefault(); e.stopImmediatePropagation();
        var m = $('.form-msg', fn); if (m) { m.textContent = bad; m.className = 'form-msg err show'; }
      }, true);
    }

    /* ---- newsletter pop-up: a few seconds in, once; if closed, not again for 14 days; if signed up, never ---- */
    if (!(S.popups && S.popups.newsletter)) return;
    if (/checkout\.html$/i.test(location.pathname)) return;
    var KEY = 'h8-news', seen = function () { try { var v = localStorage.getItem(KEY); return v === 'done' || (!!v && Date.now() - Number(v) < 14 * 864e5); } catch (e) { return true; } };
    if (seen()) return;
    var tries = 0;
    function tryShow() {
      if (seen() || ++tries > 30) return;
      var locked = window.H8_LOCK && window.H8_LOCK.on, busy = document.hidden || (modal && !modal.hidden) || document.querySelector('.cart-drawer.on, #cartDrawer.on, .menu.on');
      if (locked || busy) { setTimeout(tryShow, 6000); return; }
      try { localStorage.setItem(KEY, String(Date.now())); } catch (e) {}
      var box = openModal('Hear about new drops first',
        '<form class="h8-pop-form" novalidate><input class="hp" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">' +
        '<input type="email" name="email" autocomplete="email" placeholder="Your email" aria-label="Email address">' +
        (smsOn ? '<input type="tel" name="phone" autocomplete="tel" inputmode="tel" placeholder="Phone (optional)" aria-label="Phone number for text alerts">' : '') +
        '<button class="btn" type="submit"><span class="lbl">Sign up</span></button>' +
        '<p class="h8-pop-msg" role="status" aria-live="polite">' + (smsOn ? 'Add your number and we will also text you when a drop is live. Every text has a link to stop.' : 'We will email you when a drop is live.') + '</p></form>');
      var f = $('form', box), msg = $('.h8-pop-msg', f);
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var d = {}; new FormData(f).forEach(function (v, k) { d[k] = v; });
        var em = String(d.email || '').trim(), p = String(d.phone || '').replace(/[\s().-]/g, '');
        var bad = !em && !p ? (smsOn ? 'Enter your email or phone number to sign up.' : 'Enter your email to sign up.') : em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em) ? 'That email address does not look right.' : p && !/^\+?\d{10,15}$/.test(p) ? 'That phone number does not look right.' : '';
        if (bad) { msg.className = 'h8-pop-msg err'; msg.textContent = bad; return; }
        var b = $('button', f); b.disabled = true;
        d.kind = 'newsletter'; d.page = location.pathname;
        fetch('/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) })
          .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || ''); }); })
          .then(function () { try { localStorage.setItem(KEY, 'done'); } catch (x) {} msg.className = 'h8-pop-msg ok'; msg.textContent = 'You are on the list.'; f.reset(); setTimeout(closeModal, 1600); })
          .catch(function (err) { msg.className = 'h8-pop-msg err'; msg.textContent = err.message || 'Sign-up did not go through. Try again in a moment.'; b.disabled = false; });
      });
    }
    setTimeout(tryShow, 12000);
  });
})();
