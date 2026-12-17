# h(8)te website rebuild plan

Lane: faithful rebuild. The user confirmed they own and manage h8tee.com.

Scope: all public pages linked from the home, shop, and footer navigation; product details; image, menu, search, cart, currency, and form interactions. `robots.txt` disallows `/track.html`, `/search.html`, `/checkout.html`, and `/api/`; those routes will not be captured from the live site. The project includes a source ZIP with the original static styles, assets, settings, and scripts, so the rebuild keeps the existing HTML/CSS/JS stack and uses those owner-supplied files.

Reference URLs: `/`, `/shop.html`, `/lookbook.html`, `/contact.html`, and one `/product-*.html` page for the shared product template. The sitemap lists ten product details; all ten remain in scope for local route coverage.

Capture widths: 390, 768, and 1440 CSS pixels. Browser capture uses reduced motion and device scale factor 1.

Known tokens from the supplied stylesheet: near-black background (`#050505`), charcoal panels, off-white foreground, muted gray text, Archivo wide sans, Michroma headings, and a 72px base header height. The local CSS contains the site's full responsive layout and named tokens.

Asset rights: user confirms site ownership. Brand text, product photos, lookbook photography, logo, and audio are owner-provided in the site bundle. Google Fonts are third-party hosted fonts; preserve the existing font account/CDN references rather than self-hosting unless the owner's font license permits that.

Restricted capture routes: tracking, search results, checkout, API, and unsubscribe endpoints are excluded because the live `robots.txt` disallows them. Their visible entry points may be retained as existing-site links, but no protected route is fetched or bypassed.

Pass target: preserve routes, layout, content, and behavior at 390, 768, and 1440. Compare source and local screenshots section by section; note remaining deviations in `PARITY.md`.
