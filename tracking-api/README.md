# CRUDENT tracking service

This is a standalone Node.js + PostgreSQL service for customer delivery lookup, private shipment administration, audit history, and Resend notifications. It is designed to deploy as a separate Railway service from this static storefront.

## Current storefront integration

The storefront in the repository is static HTML/CSS/JS. It calls `/api/checkout` and `/api/verify`, but their implementations and the live order database are not present here. The tracking service therefore stores shipment records keyed by the existing `order_reference`; it does not create or replace checkout orders. Once the sync call below is added to the checkout server, paid orders appear in the admin list. Until that integration is connected, an admin can enter a paid order reference, customer email/name, and product names manually. Customers can look up by generated tracking number or by order reference plus the checkout email.

The service includes a server-to-server sync endpoint at `POST /api/internal/orders/sync`. The existing checkout backend should call it only after Paystack (or the configured provider) confirms payment, using `Authorization: Bearer $ORDER_SYNC_SECRET`. It accepts `{ "order": { "orderReference", "customerEmail", "customerName", "orderDate", "products": [{"title","quantity"}] } }`, and is idempotent by order reference. This makes synced paid orders appear in the private dashboard without issuing tracking numbers yet. You can also send `{ "orders": [...] }` to import historical paid orders. The current checkout service source and its order schema are not in this workspace, so the post-payment call still needs to be added in that Railway service.

Do not point a replacement Railway deployment at the storefront root: it would replace the currently deployed app/API. Deploy this folder as its own service.

## Local setup

1. Create a PostgreSQL database and copy its connection string into `DATABASE_URL`.
2. Copy `.env.example` to `.env` (do not commit it), set `APP_URL`, `ADMIN_EMAIL`, and a random `SESSION_SECRET` of at least 32 characters.
3. Run `npm install` in this folder.
4. Run `npm run admin:hash` in an interactive terminal and paste the resulting hash into `ADMIN_PASSWORD_HASH` in your local environment / Railway Variables.
5. Set the Resend variables after adding and verifying your sending domain.
6. Start with `npm start`. The schema is installed at startup. Admin is at `/admin/tracking`; health is at `/health`.

## Railway deployment

1. In the existing Railway project, add a service from this repository and set its **Root Directory** to `/tracking-api`.
2. Add a Railway PostgreSQL service. Set the API service's `DATABASE_URL` to a reference to that database's `DATABASE_URL` variable.
3. Add `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH`, `SESSION_SECRET`, `ORDER_SYNC_SECRET`, `APP_URL`, `SERVICE_ORIGIN`, `CORS_ORIGINS`, and the Resend variables from `.env.example` in the API service's Variables tab.
4. Generate a Railway domain for this service or add a subdomain such as `tracking-api.yourdomain.com`. The admin dashboard is available at that service's `/admin/tracking` route.
5. Set `window.CRUDENT_TRACKING_API_BASE` in `js/config.js` to the API service's public HTTPS origin (for example `https://tracking-api.example.com`), then deploy the storefront update to its existing host. Set `CORS_ORIGINS` to the exact storefront origins, comma separated.
6. In Resend, register `POST https://<tracking-api-domain>/api/resend/webhook` for delivered, bounced, failed, and complained events; save the webhook signing secret as `RESEND_WEBHOOK_SECRET`.

After payment verification in the existing checkout server, the integration call can look like this (server-side only):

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

## Security and records

- Admin authentication uses an eight-hour signed bearer session and a scrypt password hash. Login and customer lookup attempt limits are stored in PostgreSQL so they also apply across service restarts.
- Public lookup requires both tracking/order reference and the matching customer email. It returns delivery/product information only, never the stored email or rider phone.
- Customer tracking is read-only. Admin changes create an append-only history entry with the admin email and update time.
- Resend send attempts are stored as sent/failed; webhook events update them to delivered/bounced/failed/complained. Failed or bounced attempts can be retried in the admin.
- Location is manual. Optional coordinates produce a link to OpenStreetMap; there is no live GPS.
- Never put API keys, password hashes, or session secrets in storefront JavaScript or commit them to Git.

## Product CMS

The existing `/admin/tracking` login also opens the **Products** tab. On startup, the service creates the catalog tables and imports the bundled 34 products once by handle. It keeps their existing links, photos, variant IDs, prices, and stock values. Restarts preserve edits and unpublished state.

- **Save draft** saves changes privately. **Publish** updates the public catalog. **Unpublish** retains the saved draft and hides the product from the catalog feed.
- Set `APP_URL` to the storefront origin so existing photo paths preview in admin. New JPG, PNG, and WebP uploads are stored in PostgreSQL (up to 5 MB each), so they survive redeploys with the rest of the catalog. Uploaded files have public, unlisted URLs for storefront use. Back up the database to preserve both products and uploads.
- Confirm the existing 34 products appear in admin. Save a draft and check that its changes are absent from `GET /api/catalog/products` until you publish. An unpublished test product can be kept as a draft.

### Connect the storefront and checkout

1. Deploy the updated `/tracking-api` service and set `CORS_ORIGINS` to the exact storefront origin(s).
2. Connect the actual checkout server to the authoritative catalog before switching the storefront. `GET https://<service>/api/catalog/products` returns only published products. Match cart line IDs to `variants[].id`, use `p` as the selling price in kobo, and check `en` and `s` (null means untracked). Use server-side availability checks and atomic stock reservation/deduction in the authoritative inventory database. The existing `/api/checkout` implementation and order database are outside this checkout, so the CMS does not reserve stock or change what Paystack charges on its own.
3. In a preview of the storefront, set `window.CRUDENT_CATALOG_API_BASE` in `js/config.js` to the tracking/catalog service's HTTPS origin. Check Shop All, a product page, search, New Release, and checkout with a test product. Confirm new photos load and an updated price matches the server-side payment amount.
4. Once checkout is aligned, deploy the storefront with the catalog URL configured. Leaving the URL blank uses the current bundled catalog. With the CMS enabled, visitors load the published catalog at page startup and the legacy stock poll is disabled.
