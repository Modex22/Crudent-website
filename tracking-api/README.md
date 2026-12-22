# CRUDENT tracking service

This is a standalone Node.js + PostgreSQL service for customer delivery lookup, private shipment administration, audit history, and Resend notifications. It is designed to deploy as a separate Railway service from this static storefront.

## Current storefront integration

The storefront in the repository is static HTML/CSS/JS. This service now implements `/api/config`, `/api/checkout`, `/api/verify`, and `/api/paystack/webhook` for a Paystack test/live checkout. It prices every cart line from the published CMS catalog, creates an order record, and only syncs a paid order into tracking after Paystack verification. Customers can look up by generated tracking number or by order reference plus the checkout email.

Checkout delivery is available in Nigeria, the USA, and Canada. The destination rates are NGN 3,500 for Lagos mainland and Island, NGN 6,800 outside Lagos, NGN 47,500 for the USA, and NGN 49,500 for Canada. Customers see the applicable fee before paying; rates can be changed in store settings.

The service includes a server-to-server sync endpoint at `POST /api/internal/orders/sync`. The existing checkout backend should call it only after Paystack (or the configured provider) confirms payment, using `Authorization: Bearer $ORDER_SYNC_SECRET`. It accepts `{ "order": { "orderReference", "customerEmail", "customerName", "orderDate", "products": [{"title","quantity"}] } }`, and is idempotent by order reference. This makes synced paid orders appear in the private dashboard without issuing tracking numbers yet. You can also send `{ "orders": [...] }` to import historical paid orders. The current checkout service source and its order schema are not in this workspace, so the post-payment call still needs to be added in that Railway service.

Do not point a replacement Railway deployment at the storefront root: it would replace the currently deployed app/API. Deploy this folder as its own service.

## Storefront music

Open **Admin → Music** to choose the storefront song and select **Save song**. The bundled choices are **Osime, Luwa - AUX MAN** (the default, provided as a browser-compatible MP3 converted from the supplied M4A) and **gxthestallion - TRAPJUMP**. Upload MP3, M4A, WAV, OGG or AAC files up to 20 MB each from Music or Media; uploaded tracks are immediately available in the picker and are stored in PostgreSQL. The selected track is shared across storefront pages and persists across API redeploys. The public `/api/music` endpoint exposes only the selected track; the admin library and upload require sign-in. The bundled default still works if the API is unavailable. Reload an already open storefront page to pick up a newly saved selection. Upload only audio you are authorized to use.

## Newsletter subscriber storage

The storefront signup forms and checkout email opt-in save addresses to PostgreSQL through `POST /api/newsletter/subscribe`. No Resend key or verified sending domain is required to collect signups. Addresses are normalized and deduplicated; the database records the signup date, source page, consent wording, and unsubscribe status. Repeated signups do not reactivate unsubscribed addresses. Only people who submit the signup form or select email updates at checkout are added.

Open **Admin → Subscribers** to see counts, search emails, page through the list, or unsubscribe an address. Subscriber data is available only through authenticated admin endpoints. Public signups use the existing per-IP rate limiter and a honeypot; they do not reveal whether an address already exists. This is a single opt-in list: addresses are not email-verified, and campaign sending and public unsubscribe links are not implemented yet.

Deploy the Tracking API first (the table is created automatically on startup), then the storefront. Keep `CRUDENT_TRACKING_API_BASE` in `js/config.js` pointing to the API and `APP_URL` or `CORS_ORIGINS` set to the storefront's origin. Test by submitting your email in the footer, checking **Subscribers**, and submitting it again to confirm the count does not increase. Storage uses the existing database and survives API restarts; retain your normal PostgreSQL backups. No subscriber data is stored in the repository.

## Fan lookbook submissions

The public lookbook includes a photo submission form. `POST /api/lookbook/submissions` accepts a JPG, PNG, or WebP data URL up to 5 MB, a fan name, email, caption, and consent. Submissions are stored as `pending` and do not appear publicly. The admin dashboard's **Fan lookbook** tab can approve or reject them. Approved photos are returned by `GET /api/lookbook` and are added to the storefront lookbook automatically. The table and image storage are created when the service starts, so redeploy the API once after pulling these changes.

## Local setup

1. Create a PostgreSQL database and copy its connection string into `DATABASE_URL`.
2. Copy `.env.example` to `.env` (do not commit it), set `APP_URL`, `ADMIN_EMAIL`, and a random `SESSION_SECRET` of at least 32 characters.
3. Run `npm install` in this folder.
4. Run `npm run admin:hash` in an interactive terminal and paste the resulting hash into `ADMIN_PASSWORD_HASH` in your local environment / Railway Variables.
5. Set the Resend variables after adding and verifying your sending domain.
6. Start with `npm start`. The schema is installed at startup. Admin is at `/admin/tracking`; health is at `/health`.

## Public caching and Railway usage

The product catalog and approved lookbook each share one 15-second cache per API process. Concurrent reads share one database query. Browsers and CDNs can reuse the response for the remaining time, then revalidate it using its ETag. Large JSON responses support gzip. Publishing, unpublishing or moderating clears the relevant cache in the process handling the write. Other processes and browsers may still show the previous response for up to 15 seconds. An already open page needs a new load to see changes.

Checkout always queries the published catalog and store settings directly. Keep checkout, payment verification, customer tracking and admin APIs out of shared caches. Leave any CDN configured to respect the API's Cache-Control and Vary headers.

### Currency estimates

The storefront requests `GET /api/rates` from the Tracking API when a shopper selects a foreign currency. The first request after 24 hours refreshes USD, GBP, EUR, CAD and GHS from [Frankfurter](https://frankfurter.dev/). Each rate is the amount of that currency for one naira. The service saves the last complete set in PostgreSQL and shares it across shoppers. The browser also caches it for the rest of that period. During an outage, the API retries on demand after 15 minutes and the storefront falls back to NGN if no quote from the last seven days is available. Checkout is always priced and charged in NGN.

Deploy the API first, then the static storefront. The database table is created on startup. No API key or scheduled job is needed. Check the public endpoint's `asOf` date after deployment.

The root `railpack.json` selects the static storefront. In Railway check **Crudent-website → Deployments** for Website mode or **Switch to Website** if available. This is the storefront only. See [Railway Websites](https://docs.railway.com/websites).

In **Tracking API → Variables**, a `DATABASE_URL` referencing `${{Postgres.DATABASE_URL}}` normally uses the private network. Verify the host ends in `.railway.internal` without sharing credentials. If the existing URL uses a public proxy, you can set `DATABASE_PRIVATE_URL` to the private reference for the same database. The API prefers this override. Leave it unset if already using the private host. After deployment, check `/health` and compare CPU, RAM and outbound traffic per service in Railway Usage.

## Railway deployment

1. In the existing Railway project, add a service from this repository and set its **Root Directory** to `/tracking-api`.
2. Add a Railway PostgreSQL service. Set the API service's `DATABASE_URL` to a reference to that database's `DATABASE_URL` variable.
3. Add `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH`, `SESSION_SECRET`, `ORDER_SYNC_SECRET`, `APP_URL`, `SERVICE_ORIGIN`, `CORS_ORIGINS`, `PAYSTACK_SECRET_KEY`, `PAYSTACK_CALLBACK_URL`, and the shipping/service-fee variables from `.env.example` in the API service's Variables tab. Use `sk_test_...` while testing. Never put this key in storefront JavaScript.
4. Generate a Railway domain for this service or add a subdomain such as `tracking-api.yourdomain.com`. The admin dashboard is available at that service's `/admin/tracking` route.
5. Set `window.CRUDENT_TRACKING_API_BASE` in `js/config.js` to the API service's public HTTPS origin (for example `https://tracking-api.example.com`), then deploy the storefront update to its existing host. Set `CORS_ORIGINS` to the exact storefront origins, comma separated.
6. In Resend, register `POST https://<tracking-api-domain>/api/resend/webhook` for delivered, bounced, failed, and complained events; save the webhook signing secret as `RESEND_WEBHOOK_SECRET`.
7. In Paystack, set the webhook URL to `POST https://<tracking-api-domain>/api/paystack/webhook`. Paystack will sign the request; the service verifies it and then re-checks the transaction server-side.

For a transfer test in Paystack test mode, leave `channels` enabled as configured by the service (`card` and `bank_transfer`). Shipping values are in kobo; set them in Railway or update them in the admin store settings. A zero value means free delivery.

The internal sync endpoint remains available for importing orders from another checkout provider (server-side only):

```js
await fetch(`${process.env.TRACKING_SERVICE_URL}/api/internal/orders/sync`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${process.env.ORDER_SYNC_SECRET}`
  },
  body: JSON.stringify({
    order: {
      orderReference: paidOrder.reference,
      customerEmail: paidOrder.customer.email,
      customerName: paidOrder.customer.name,
      orderDate: paidOrder.createdAt,
      products: paidOrder.items.map(item => ({ title: item.title, quantity: item.quantity }))
    }
  })
});
```

## Remembered login and failed email setup

Browser sign-in now remembers this browser for 30 days using an HttpOnly, SameSite=Strict cookie (Secure on HTTPS). Sessions persist in PostgreSQL across deploys. Sign out revokes the session. Changing the admin email, password hash or SESSION_SECRET invalidates remembered sessions. The session table is created automatically at startup. After deploying this change, sign in once to enable remembered login. CLI product-sync logins still use eight-hour bearer tokens.

If email history reports missing configuration, open Railway → **Tracking API** → **Variables** and set `RESEND_API_KEY`, `RESEND_FROM_EMAIL` (for example `CRUDENT <orders@your-verified-domain.com>`), and `APP_URL` (the public storefront origin, without `/index.html`). Verify the sending domain in Resend first. Redeploy the Tracking API, then use **Retry email** on the failed notification. The admin tracking screen and future failures identify missing variable names without exposing their values. Configured values alone do not prove domain verification or delivery; inspect the retry result.

## Security and records

- Admin authentication uses an eight-hour signed bearer session and a scrypt password hash. Login and customer lookup attempt limits are stored in PostgreSQL so they also apply across service restarts.
- Public lookup requires both tracking/order reference and the matching customer email. It returns delivery/product information only, never the stored email or rider phone.
- Customer tracking is read-only. Admin changes create an append-only history entry with the admin email and update time.
- Resend send attempts are stored as sent/failed; webhook events update them to delivered/bounced/failed/complained. Failed or bounced attempts can be retried in the admin.
- Location is manual. Optional coordinates produce a link to OpenStreetMap; there is no live GPS.
- Never put API keys, password hashes, or session secrets in storefront JavaScript or commit them to Git.

## Product CMS

### Studio, analytics, colorways and sold out

The existing `/admin/tracking` address opens Studio after sign-in. Navigation scrolls horizontally on phones. The CMS uses the storefront logo, locally served Anton font, and Crudent red/black styling.

### Visual editor

Deploy both the storefront and Tracking API for the initial setup. Include `public/studio/visual.js` and `public/studio/visual.css` in the API deployment. Set `APP_URL` on the API to the final public storefront origin, without a page path. In the storefront's `js/config.js`, set `CRUDENT_TRACKING_API_BASE` to the origin where you open Studio. The preview checks both addresses. Only the separate code workspace needs `STUDIO_GITHUB_TOKEN`.

1. Open **Editor**, select a page and choose a preview size. Click a highlighted element or choose it from **Sections**. On phones, use **Show panel** to see the list.
2. Use **Save draft** to keep changes private in PostgreSQL. **Publish** updates the entire design. Refresh the storefront after 15 seconds. Future edits through the visual editor need no redeploy.
3. Use **History** to load one of the last 20 published backups for review. Publish again to make the restored design live. Backups cover design settings and references to images. Products, orders and image files are managed separately.

The storefront uses the published design from `/api/storefront` and falls back to `content/site.json` if there is no published design or the service is unavailable.

### Product controls

- **Analytics:** choose 7, 30 or 90 days for verified payment totals, paid orders, average order, items sold, daily sales and best sellers. Dates use Lagos time. Successful NGN payments count by payment date, with creation date as a fallback for older records. Payment totals include delivery/service fees. Recorded test payments are included; visitor analytics and profit are not measured. Checkout status counts use checkout creation date.
- In **Products**, add sizes once, then name each colorway and choose its shade. Each size and color combination has its own price, stock and availability. New sizes and colors copy prices and start with blank stock. Leave colorways unused for a size-only product.
- Under **Colorway photos**, select **+ Add photos** to upload up to 12 photos per color. Reorder with the arrows. The first photo appears in quick add, cart and checkout. The product gallery switches when the shopper changes color and stays in place when they change size. Colors without photos use **Shared photos**. If every color has photos, you can leave the shared gallery empty and the first color supplies the shop cover.
- Select **Save draft** or **Publish**. The product sync file stores galleries in `colorwayImages`, keyed by lowercase color name. Deploy the updated Tracking API and storefront together. The galleries use the existing product JSON and catalog image storage.
- **Sold out:** check “Mark entire product sold out” and Publish. The product remains visible but cannot be purchased. Stock values are retained. Uncheck and Publish to reopen sales; individual zero-stock/disabled variants remain unavailable. Set one variant's stock to 0 to sell out only that combination.
- **Code sync:** downloaded `products-local.json` now includes product-level `soldOut` and variant-level `colorway`. Keep existing IDs. Upload saves drafts; publish in the CMS as before.

Deploy the updated Tracking API for the CMS changes. Deploy the storefront change too so previously saved carts drop manually sold-out products. No new environment variables or database migration are required.

Verification: run `npm test` inside `tracking-api` for catalog rules and analytics SQL using an isolated in-memory PostgreSQL (PGlite). From the repository root, after installing its Playwright dependency and Chromium, run `node tracking-api/test/cms-browser.mjs` for local browser checks. The browser test uses an isolated database and test authentication; it does not contact the production API or initiate payments.

### Edit products in code

From the `tracking-api` folder, run `npm run products:download` and sign in with the existing CMS admin email and password. This writes `products-local.json` and a private sync state file in that folder. The file contains CMS drafts, including unpublished products. Password input is hidden and neither the password nor session token is saved.

Edit `products-local.json`. Prices are in naira, stock is a whole number or `null` for untracked stock, and `available` controls whether a size is offered. Keep existing product handles and size IDs. For a new product, choose a unique lowercase handle, leave size IDs blank, and use existing `images/...` paths or image paths already uploaded through the CMS. For a new size on an existing product, leave its ID blank. Removing entries from the file does not delete or unpublish products.

Run `npm run products:upload` and sign in again. Only changed products are saved as **drafts**. Visit the Products tab and publish each draft to update the shop. The command compares CMS versions and stops on conflicts. If that happens, save a copy of your local edits, download the current CMS data, and reapply the edits you want to keep. Download refuses to overwrite unsent edits. If an upload stops partway through, successfully saved products are reported and the command can be retried after fixing the error.

The default API is the Tracking API Railway domain configured for this project. To target a different API, set `CRUDENT_CMS_URL` in the terminal before running either command. Sync files are ignored by Git to avoid committing private drafts. Deploy the updated tracking service and storefront for local preview access; changes made with this tool do not require a redeploy to appear after publishing.

The existing `/admin/tracking` login also opens the **Products** tab. On startup, the service creates the catalog tables and imports the bundled 34 products once by handle. It keeps their existing links, photos, variant IDs, prices, and stock values. Restarts preserve edits and unpublished state.

- **Save draft** saves changes privately. **Publish** updates the public catalog. **Unpublish** retains the saved draft and hides the product from the catalog feed.
- Set `APP_URL` to the storefront origin so existing photo paths preview in admin. New JPG, PNG, and WebP uploads are stored in PostgreSQL (up to 5 MB each), so they survive redeploys with the rest of the catalog. Uploaded files have public, unlisted URLs for storefront use. Back up the database to preserve both products and uploads.
- Confirm the existing 34 products appear in admin. Save a draft and check that its changes are absent from `GET /api/catalog/products` until you publish. An unpublished test product can be kept as a draft.

### Connect the storefront and checkout

1. Deploy the updated `/tracking-api` service and set `CORS_ORIGINS` to the exact storefront origin(s).
2. `POST /api/checkout` is the checkout server. It reads the authoritative published catalog, checks `en` and `s` (null means untracked), and stores the amount that Paystack must charge. The CMS does not reserve stock; if you later add inventory reservation, do it in this service before initializing payment.
3. In a preview of the storefront, set `window.CRUDENT_CATALOG_API_BASE` in `js/config.js` to the tracking/catalog service's HTTPS origin. Check Shop All, a product page, search, New Release, and checkout with a test product. Confirm new photos load and an updated price matches the server-side payment amount.
4. Once checkout is aligned, deploy the storefront with the catalog URL configured. Leaving the URL blank uses the current bundled catalog. With the CMS enabled, visitors load the published catalog at page startup and the legacy stock poll is disabled.
