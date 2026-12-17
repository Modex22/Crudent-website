/* ---------------------------------------------------------------------------------------------
   h(8)te site settings (the browser side). Your secrets (Paystack key, email login) do NOT go here.
   They are environment variables in Vercel, listed in .env.example.

   limitToStock  true: a shopper can't add more than what is in stock (the live count comes from /api/stock).
                 false: no limit, and "Only N left" messages on product pages are hidden.
   --------------------------------------------------------------------------------------------- */
window.H8_CONFIG = {
  site: 'h8te',        /* tells the Customize screen which page layout to restyle */
  limitToStock: true
};

/* Choja hub page-view counter (chojare.xyz/admin): cookie-free, loaded after the page so it never slows it down. Add "data-site" with the site's ch_ key if you want it. */
(function () { try { var s = document.createElement('script'); s.src = 'https://chojare.xyz/c.js'; s.defer = true; (document.head || document.documentElement).appendChild(s); } catch (e) {} })();

/* Product photos: ask Shopify's CDN for a 1000px copy instead of the original upload (2-8 MB each). Runs whenever the product list is set, so every page benefits. */
(function () { try { var v; function rw(u) { return typeof u === 'string' && /^https:\/\/cdn\.shopify\.com\//.test(u) && !/[?&]width=/.test(u) ? u + (u.indexOf('?') < 0 ? '?' : '&') + 'width=1000' : u; }
  Object.defineProperty(window, 'H8_PRODUCTS', { configurable: true, enumerable: true, get: function () { return v; }, set: function (a) { try { if (Array.isArray(a)) a.forEach(function (p) { if (p && Array.isArray(p.images)) p.images = p.images.map(rw); }); } catch (e) {} v = a; } });
} catch (e) {} })();
