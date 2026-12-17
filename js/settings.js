/* Store settings on the shop pages. The product feed carries window.H8_SETTINGS = { notice:{on,text}, contact:{instagram,tiktok,snapchat,whatsapp,email} }
   from Admin → Store settings. The page was built with the values from the site's settings file; this puts the owner's later changes on top,
   so the announcement line and the contact links change without a redeploy. Loaded (deferred) after /api/products.js on every page. */
(function () {
  'use strict';
  var S = window.H8_SETTINGS;
  if (!S) return;
  function href(k, v) {
    return k === 'instagram' ? 'https://instagram.com/' + encodeURIComponent(v)
      : k === 'tiktok' ? 'https://www.tiktok.com/@' + encodeURIComponent(v)
      : k === 'snapchat' ? 'https://www.snapchat.com/add/' + encodeURIComponent(v)
      : k === 'whatsapp' ? 'https://wa.me/' + v
      : 'mailto:' + v;
  }
  function apply() {
    var n = S.notice || {};
    [].forEach.call(document.querySelectorAll('[data-h8-notice]'), function (el) {
      var bar = el.closest('#notice');
      if (n.on === false) { el.textContent = ''; if (bar) bar.hidden = true; }
      else if (n.text) { el.textContent = n.text; if (bar) bar.hidden = false; }
    });
    var c = S.contact || {};
    /* Snapchat has no link in the page markup: add one beside TikTok in every footer when the owner sets it */
    if (c.snapchat) [].forEach.call(document.querySelectorAll('.foot-links'), function (box) {
      if (box.querySelector('[data-h8-contact="snapchat"]')) return;
      var a = document.createElement('a'); a.className = 'foot-contact'; a.setAttribute('data-h8-contact', 'snapchat'); a.textContent = 'Snapchat';
      var tt = box.querySelector('[data-h8-contact="tiktok"]'); if (tt && tt.nextSibling) box.insertBefore(a, tt.nextSibling); else box.appendChild(a);
    });
    [].forEach.call(document.querySelectorAll('[data-h8-contact]'), function (a) {
      var k = a.getAttribute('data-h8-contact'), v = c[k];
      if (!v) { a.hidden = true; return; }
      a.hidden = false; a.setAttribute('href', href(k, v));
      if (k === 'email') { a.removeAttribute('target'); a.removeAttribute('rel'); } else { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener'); }
      if (a.hasAttribute('data-h8-text')) a.textContent = v;
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply); else apply();
})();
