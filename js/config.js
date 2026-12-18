/* ---------------------------------------------------------------------------------------------
   Crudent site settings (the browser side). Your secrets (Paystack key, email login) do NOT go here.
   They are environment variables in Vercel, listed in .env.example.

   limitToStock  true: a shopper can't add more than what is in stock (the live count comes from /api/stock).
                 false: no limit, and "Only N left" messages on product pages are hidden.
   --------------------------------------------------------------------------------------------- */
window.H8_CONFIG = {
  site: 'h8te',        /* tells the Customize screen which page layout to restyle */
  limitToStock: true
};

/* Public URL of the separately deployed Railway tracking API. Keep this blank when the API shares this site's origin. */
window.CRUDENT_TRACKING_API_BASE = 'https://tracking-api-production-c89e57af.up.railway.app';
document.addEventListener('DOMContentLoaded', () => {
  const script = document.createElement('script');
  script.src = 'js/studio-content.js';
  document.head.append(script);
});

/* Enable with the catalog service's public HTTPS origin after checkout uses the same catalog. */
window.CRUDENT_CATALOG_API_BASE = 'https://tracking-api-production-c89e57af.up.railway.app';



/* Product photos: ask Shopify's CDN for a 1000px copy instead of the original upload (2-8 MB each). Runs whenever the product list is set, so every page benefits. */
(function () { try { var v; function rw(u) { return typeof u === 'string' && /^https:\/\/cdn\.shopify\.com\//.test(u) && !/[?&]width=/.test(u) ? u + (u.indexOf('?') < 0 ? '?' : '&') + 'width=1000' : u; }
Object.defineProperty(window, 'H8_PRODUCTS', { configurable: true, enumerable: true, get: function () { return v; }, set: function (a) { try { if (Array.isArray(a)) a.forEach(function (p) { if (!p) return; if (Array.isArray(p.images)) p.images = p.images.map(rw); if (p.handle && p.variants && p.variants[0]) p.url = 'product.html?handle=' + encodeURIComponent(p.handle) + '&variant=' + encodeURIComponent(p.variants[0].id); }); } catch (e) {} v = a; } });
} catch (e) {} })();

