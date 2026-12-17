# Interaction capture

Checked locally at 390px wide with a browser session. The matching reference behavior is present in the supplied `theme.js` and markup.

| Control | Trigger | Observed result |
|---|---|---|
| Mobile menu | Open, then close | Drawer exposes `aria-hidden=false`, scrim fades in, close button restores the page. |
| Search | Open and type `M.G.H.G`; press Enter | Search overlay focuses the field; the local shop route filters to 6 matching products. |
| Currency | Open picker and choose USD | Picker opens with `aria-expanded=true`; selected currency label updates to USD. |
| Product gallery | Click next | Active dot moves from image 1 to image 2 after the smooth scroll settles. |
| Product options | Choose distressed | Variant id updates to `h8te-tee-copy--s-distressed`; price updates to ₦32,500. |
| Quantity and cart | Increment quantity, then Add to cart | Quantity 2 is added; cart badge shows 2 and cart drawer opens. |
| Checkout | Not submitted | Checkout is a restricted route and the supplied bundle has no payment API. |
| Forms | Newsletter/contact forms not submitted | The supplied bundle references `/api/contact`, which is not included. |

Motion: drawer and gallery transitions, product/card entrance transitions, and scroll reveals. The home hero video is kept on the page and masked only in screenshot comparisons so its changing frame does not skew pixel diffs.

Console errors during the local interaction capture: none.
