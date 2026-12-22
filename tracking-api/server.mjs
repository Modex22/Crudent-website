import 'dotenv/config';
import express from 'express';
import {mountStudio,storeSettings} from './studio.mjs';
import {mountGit,gitWebhook} from './studio-git.mjs';
import pg from 'pg';
import { Resend } from 'resend';
import { Webhook } from 'svix';
import { createHash, createHmac, randomInt, randomUUID, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mountCatalog, setupCatalog } from './catalog.mjs';
import { publicFeed } from './public-feed.mjs';
import { exchangeRates } from './exchange-rates.mjs';
import {adminSessions,missingEmailSettings} from './admin-sessions.mjs';
import {mountSubscribers} from './subscribers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const { Pool } = pg;
const databaseUrl = process.env.DATABASE_PRIVATE_URL || process.env.DATABASE_URL;
const pool = new Pool({
  connectionString: databaseUrl,
  ssl: process.env.PGSSLMODE === 'require' ? { rejectUnauthorized: false } : undefined,
  max: 8,
  idleTimeoutMillis: 30_000
});
const scrypt = promisify(scryptCb);
const STATUSES = ['Order Confirmed','Processing','Preparing for Dispatch','Ready for Pickup','Picked Up','In Transit','Arrived at Destination','Out for Delivery','Delivered','Delivery Failed','Cancelled'];
const PROVIDERS = ['Uber','Independent Dispatch Rider','GIG Logistics','DHL','FedEx','Other'];
const IMPORTANT = new Set(['Picked Up','In Transit','Out for Delivery','Delivered','Delivery Failed']);
const RESEND = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
const APP_URL = (process.env.APP_URL || '').replace(/\/$/, '');
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const SESSION_SECRET = process.env.SESSION_SECRET || '';
const sessions=adminSessions(pool,{email:ADMIN_EMAIL,passwordHash:process.env.ADMIN_PASSWORD_HASH,secret:SESSION_SECRET});
const ORDER_SYNC_SECRET = process.env.ORDER_SYNC_SECRET || '';
const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY || '';
const PAYSTACK_CALLBACK_URL = process.env.PAYSTACK_CALLBACK_URL || (APP_URL ? `${APP_URL}/checkout.html` : '');
const PAYSTACK_CURRENCY = 'NGN';
const LOOKBOOK_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_LOOKBOOK_IMAGE_BYTES = 5 * 1024 * 1024;

function koboEnv(name, fallback = 0) {
  const value = Number.parseInt(process.env[name] || '', 10);
  return Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}
function shippingKoboEnv(name, fallback) {
  const value = Number.parseInt(process.env[name] || '', 10);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}
const SHIPPING_RATES = [
  { key: 'mainland', label: 'Lagos mainland', kobo: shippingKoboEnv('SHIPPING_MAINLAND_KOBO', 350000) },
  { key: 'island', label: 'Lagos Island', kobo: shippingKoboEnv('SHIPPING_ISLAND_KOBO', 350000) },
  { key: 'abuja', label: 'Abuja', kobo: shippingKoboEnv('SHIPPING_ABUJA_KOBO', 680000) },
  { key: 'ph', label: 'Port Harcourt', kobo: shippingKoboEnv('SHIPPING_PH_KOBO', 680000) },
  { key: 'outside', label: 'Outside Lagos', kobo: shippingKoboEnv('SHIPPING_OUTSIDE_KOBO', 680000) },
  { key: 'usa', label: 'USA', kobo: shippingKoboEnv('SHIPPING_USA_KOBO', 4750000) },
  { key: 'canada', label: 'Canada', kobo: shippingKoboEnv('SHIPPING_CANADA_KOBO', 4950000) },
  { key: 'canada_sk', label: 'Canada (Saskatchewan)', kobo: shippingKoboEnv('SHIPPING_CANADA_SK_KOBO', 4950000) },
  { key: 'intl', label: 'International delivery', kobo: shippingKoboEnv('SHIPPING_INTL_KOBO', 4950000) }
];

const defaults = { shipping:SHIPPING_RATES, serviceFee:koboEnv('SERVICE_FEE_KOBO'), channels:['card','bank_transfer'], maintenance:false, emailFooter:'' };

function httpError(status, message) { const e = new Error(message); e.status = status; return e; }
function text(x, max = 240) { return typeof x === 'string' ? x.trim().slice(0, max) : ''; }
function validEmail(x) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x) && x.length <= 254; }
function dateValue(x) { if (!x) return null; const d = new Date(x); return Number.isNaN(d.valueOf()) ? null : d.toISOString(); }
function fanImage(value, declaredMime = '') {
  const match = typeof value === 'string' && value.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match || (declaredMime && declaredMime !== match[1])) throw httpError(400, 'Choose a JPG, PNG, or WebP photo.');
  const mime = match[1];
  if (!LOOKBOOK_IMAGE_TYPES.has(mime)) throw httpError(400, 'Choose a JPG, PNG, or WebP photo.');
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > MAX_LOOKBOOK_IMAGE_BYTES) throw httpError(400, 'Photo must be 5 MB or smaller.');
  const valid = mime === 'image/png'
    ? bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
    : mime === 'image/jpeg'
      ? bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))
      : bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  if (!valid) throw httpError(400, 'The uploaded photo is not a valid image.');
  return { mime, bytes };
}
function lookbookView(row) {
  return {
    id: row.id, imageUrl: '/api/catalog/images/' + row.image_id,
    name: row.fan_name, email: row.fan_email, caption: row.caption,
    status: row.status, createdAt: row.created_at, reviewedAt: row.reviewed_at, reviewedBy: row.reviewed_by
  };
}
async function publicAdmin(req, res, next) {
  if (!req.get('authorization')) {
    try {
      const email=await sessions.authenticate(req);
      if(!email)return res.status(401).json({error:'Please sign in again.'});
      req.admin=email;return next();
    } catch(error) {return next(error);}
  }
  try {
    const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const [payload, signature] = token.split('.');
    if (!payload || !signature || !SESSION_SECRET) throw new Error('invalid token');
    const expected = createHmac('sha256', SESSION_SECRET).update(payload).digest();
    const supplied = Buffer.from(signature, 'base64url');
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) throw new Error('bad signature');
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (data.sub !== ADMIN_EMAIL || data.exp < Date.now()) throw new Error('expired');
    req.admin = data.sub; next();
  } catch { res.status(401).json({ error: 'Please sign in again.' }); }
}
function makeToken(email) {
  const payload = Buffer.from(JSON.stringify({ sub: email, exp: Date.now() + 8 * 60 * 60 * 1000 })).toString('base64url');
  const sig = createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
function secretMatches(candidate, expected) {
  if (!candidate || !expected) return false;
  const a=Buffer.from(candidate), b=Buffer.from(expected);
  return a.length===b.length&&timingSafeEqual(a,b);
}
function checkoutShippingKeys(country, state) {
  if (country === 'Nigeria') return state === 'Lagos' ? ['mainland', 'island'] : ['outside'];
  if (country === 'United States') return ['usa'];
  if (country === 'Canada') return ['canada'];
  return [];
}
function checkoutView(order) {
  const customer = order.customer || {};
  const items = Array.isArray(order.items) ? order.items : [];
  return {
    status: order.status, reference: order.reference, name: text(customer.name, 140),
    lines: items.map(item => ({ title: text(item.title, 160), options: Array.isArray(item.options) ? item.options : [], q: item.q, total: item.total })),
    subtotal: order.subtotal, discount: order.discount ? { code: order.discount_code || 'Discount', amount: order.discount } : null,
    fee: order.fee, shipping: order.shipping, shippingLabel: order.shipping_label, total: order.total,
    trackPath: 'track.html'
  };
}
async function catalogCart(items) {
  if (!Array.isArray(items) || !items.length || items.length > 60) throw httpError(400, 'Your cart is empty or too large.');
  const { rows } = await pool.query('SELECT published FROM catalog_products WHERE published IS NOT NULL');
  const variants = new Map();
  for (const row of rows) {
    const product = row.published || {};
    for (const variant of Array.isArray(product.variants) ? product.variants : []) variants.set(variant.id, { product, variant });
  }
  const lines = [];
  for (const line of items) {
    const id = text(line?.id, 180);
    const q = Number(line?.q);
    if (!Number.isSafeInteger(q) || q < 1 || q > 99) throw httpError(400, 'Choose a valid quantity.');
    const match = variants.get(id);
    if (!match || match.product.soldOut === true || match.variant.en === false || (match.variant.s !== null && match.variant.s !== undefined && match.variant.s < q)) {
      throw httpError(409, 'One of the items in your cart is no longer available.');
    }
    const price = Number(match.variant.p);
    if (!Number.isSafeInteger(price) || price <= 0) throw httpError(409, 'One of the items in your cart has an invalid price.');
    lines.push({ id, handle: match.product.handle, title: text(match.product.title, 160), options: (match.variant.o || []).map((value, index) => ({ name: text(match.product.options?.[index] || 'Option', 40), value: text(value, 40) })), q, unitPrice: price, total: price * q });
  }
  return { lines, subtotal: lines.reduce((total, line) => total + line.total, 0) };
}
async function syncCheckoutOrder(order) {
  const customer = order.customer || {};
  const products = (Array.isArray(order.items) ? order.items : []).map(item => ({ title: text([item.title, ...(item.options || []).map(option => option.value)].filter(Boolean).join(' / '), 240), quantity: Math.max(1, Math.min(99, Number(item.q || 1))) })).filter(item => item.title);
  const before = await pool.query('SELECT id FROM tracking_records WHERE order_reference=$1', [order.reference]);
  const { rows } = await pool.query(`INSERT INTO tracking_records(order_reference,customer_email,customer_name,order_date,products,status)
    VALUES($1,$2,$3,$4,$5::jsonb,'Order Confirmed')
    ON CONFLICT(order_reference) DO UPDATE SET customer_email=EXCLUDED.customer_email,customer_name=EXCLUDED.customer_name,order_date=COALESCE(EXCLUDED.order_date,tracking_records.order_date),products=CASE WHEN EXCLUDED.products='[]'::jsonb THEN tracking_records.products ELSE EXCLUDED.products END,updated_at=now()
    RETURNING *`, [order.reference, text(customer.email || order.email, 254).toLowerCase(), text(customer.name, 140), dateValue(order.created_at), JSON.stringify(products)]);
  if (!before.rows.length) await pool.query(`INSERT INTO tracking_history(tracking_id,status,location,note,admin_email,change_data) VALUES($1,$2,'','Paid order synced from Paystack','checkout-sync','{}'::jsonb)`, [rows[0].id, rows[0].status]);
  return rows[0];
}
async function paystackRequest(pathname, options = {}) {
  if (!PAYSTACK_SECRET_KEY) throw httpError(503, 'Paystack is not configured yet. Add PAYSTACK_SECRET_KEY in Railway.');
  const response = await fetch(`https://api.paystack.co${pathname}`, {
    ...options,
    headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  let body = {};
  try { body = await response.json(); } catch { /* Paystack returned no JSON */ }
  if (!response.ok || body.status === false) throw httpError(502, text(body.message, 240) || 'Paystack could not process the request.');
  return body.data;
}
async function verifyCheckoutReference(reference) {
  const { rows: [existing] } = await pool.query('SELECT * FROM checkout_orders WHERE reference=$1', [reference]);
  if (!existing) throw httpError(404, 'Order reference not found.');
  if (existing.status === 'success') return existing;
  const payment = await paystackRequest(`/transaction/verify/${encodeURIComponent(reference)}`);
  const paymentStatus = text(payment?.status, 40).toLowerCase();
  const terminal = ['success', 'failed', 'abandoned', 'reversed'].includes(paymentStatus);
  if (paymentStatus === 'success' && (Number(payment.amount) !== existing.total || payment.currency !== PAYSTACK_CURRENCY)) {
    await pool.query("UPDATE checkout_orders SET status='failed',paystack_status='amount_mismatch',updated_at=now() WHERE reference=$1", [reference]);
    throw httpError(400, 'Paystack returned an amount that does not match this order.');
  }
  const nextStatus = paymentStatus === 'success' ? 'success' : terminal ? paymentStatus : 'pending';
  const { rows: [updated] } = await pool.query(`UPDATE checkout_orders SET status=$2,paystack_status=$3,paid_at=CASE WHEN $2='success' THEN COALESCE(paid_at,now()) ELSE paid_at END,updated_at=now() WHERE reference=$1 RETURNING *`, [reference, nextStatus, paymentStatus]);
  if (updated.status === 'success') await syncCheckoutOrder(updated);
  return updated;
}
async function createTrackingNumber() {
  for (let i=0;i<12;i++) {
    const value=`TRK-${String(randomInt(0,1_000_000)).padStart(6,'0')}`;
    const { rows }=await pool.query('SELECT 1 FROM tracking_records WHERE tracking_number=$1',[value]);
    if(!rows.length)return value;
  }
  throw httpError(503,'Could not allocate a unique tracking number. Try again.');
}
async function checkPassword(value, encoded) {
  const [algorithm, salt, hash] = (encoded || '').split('$');
  if (algorithm !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const actual = await scrypt(value, Buffer.from(salt, 'base64url'), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
async function rateLimit(req, res, next, key, limit, windowSeconds) {
  try {
    const ip = text(req.ip || req.socket.remoteAddress || 'unknown', 100);
    const bucket = `${key}:${ip}`;
    const { rows } = await pool.query(`INSERT INTO api_rate_limits(bucket_key,window_start,hits)
      VALUES($1,date_trunc('minute',now()),1)
      ON CONFLICT(bucket_key) DO UPDATE SET
        hits=CASE WHEN api_rate_limits.window_start < date_trunc('minute',now()) THEN 1 ELSE api_rate_limits.hits+1 END,
        window_start=CASE WHEN api_rate_limits.window_start < date_trunc('minute',now()) THEN date_trunc('minute',now()) ELSE api_rate_limits.window_start END
      RETURNING hits`, [bucket]);
    if (rows[0].hits > limit) return res.status(429).json({ error: 'Too many attempts. Please wait a minute and try again.' });
    if (randomInt(100) === 0) pool.query("DELETE FROM api_rate_limits WHERE window_start < now() - interval '1 day'").catch(() => {});
    next();
  } catch (e) { next(e); }
}
function recordView(row, history = []) {
  return {
    id: row.id, orderReference: row.order_reference, trackingNumber: row.tracking_number,
    customerEmail: row.customer_email, customerName: row.customer_name, orderDate: row.order_date,
    products: row.products || [], provider: row.provider, riderName: row.rider_name, riderPhone: row.rider_phone,
    status: row.status, location: row.current_location, note: row.delivery_note,
    estimatedDelivery: row.estimated_delivery, latitude: row.latitude, longitude: row.longitude,
    createdAt: row.created_at, updatedAt: row.updated_at, history
  };
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[ch]);
}
async function emailCustomer(record, event, notificationId) {
  const previous = await pool.query('SELECT attempts FROM notification_history WHERE id=$1', [notificationId]);
  const attemptNumber = previous.rows[0]?.attempts || 1;
  const attempt = await pool.query('INSERT INTO notification_attempts(notification_id,attempt_number) VALUES($1,$2) RETURNING id', [notificationId, attemptNumber]);
  const attemptId = attempt.rows[0].id;
  const missing=missingEmailSettings();
  if (missing.length) {
    const error='Email is not configured. Add '+missing.join(', ')+' in Railway → Tracking API → Variables, redeploy, then retry this email.';
    await pool.query("UPDATE notification_history SET status='failed',error=$2,updated_at=now() WHERE id=$1", [notificationId, error]);
    await pool.query("UPDATE notification_attempts SET status='failed',error=$2,updated_at=now() WHERE id=$1", [attemptId, error]);
    return { ok: false };
  }
  const subject = event === 'Tracking number generated' ? `Your CRUDENT order ${record.order_reference} is on its way to tracking` : `CRUDENT delivery update: ${record.status}`;
  const message = `${escapeHtml(record.customer_name ? `Hi ${record.customer_name},` : 'Hello,')}`;
  const html = `<div style="background:#090909;color:#f4f4f4;padding:36px 22px;font-family:Arial,sans-serif"><div style="max-width:560px;margin:auto;border:1px solid #333;padding:28px"><p style="color:#e21d35;letter-spacing:.2em;font-weight:bold">CRUDENT</p><h1 style="font-size:24px">${escapeHtml(event)}</h1><p>${message}</p><p>Order <b>${escapeHtml(record.order_reference)}</b><br>Tracking number <b>${escapeHtml(record.tracking_number)}</b></p><p>Status: <b>${escapeHtml(record.status)}</b></p>${record.current_location ? `<p>Current location: ${escapeHtml(record.current_location)}</p>` : ''}${record.delivery_note ? `<p>Note: ${escapeHtml(record.delivery_note)}</p>` : ''}${record.estimated_delivery ? `<p>Estimated delivery: ${escapeHtml(new Date(record.estimated_delivery).toLocaleDateString('en-GB'))}</p>` : ''}<p style="margin:28px 0"><a href="${escapeHtml(APP_URL)}/track.html" style="background:#e21d35;color:white;text-decoration:none;padding:14px 22px;font-weight:bold">TRACK YOUR ORDER</a></p></div></div>`;
  try {
    const { data, error } = await RESEND.emails.send({
      from: process.env.RESEND_FROM_EMAIL, to: [record.customer_email], subject, html:html + '<p>' + escapeHtml((await storeSettings(pool,defaults)).emailFooter) + '</p>',
      idempotencyKey: `tracking-${notificationId}-${attemptNumber}`
    });
    if (error) throw new Error(error.message || 'Resend rejected the email.');
    await pool.query("UPDATE notification_history SET status='sent',provider_message_id=$2,error='',updated_at=now() WHERE id=$1", [notificationId, data?.id || null]);
    await pool.query("UPDATE notification_attempts SET status='sent',provider_message_id=$2,error='',updated_at=now() WHERE id=$1", [attemptId, data?.id || null]);
    return { ok: true };
  } catch (error) {
    await pool.query("UPDATE notification_history SET status='failed',error=$2,updated_at=now() WHERE id=$1", [notificationId, text(error.message, 500)]);
    await pool.query("UPDATE notification_attempts SET status='failed',error=$2,updated_at=now() WHERE id=$1", [attemptId, text(error.message, 500)]);
    return { ok: false };
  }
}
async function queueEmail(record, event) {
  const { rows } = await pool.query("INSERT INTO notification_history(tracking_id,event,recipient) VALUES($1,$2,$3) RETURNING id", [record.id, event, record.customer_email]);
  return emailCustomer(record, event, rows[0].id);
}
async function getHistory(id) {
  const { rows } = await pool.query('SELECT * FROM tracking_history WHERE tracking_id=$1 ORDER BY created_at ASC,id ASC', [id]);
  return rows;
}
function toPublic(row, history) {
  const steps = history.map(h => ({ label: h.status, done: true, at: h.created_at, location: h.location, note: h.note }));
  const publicRecord = {
    reference: row.order_reference, trackingNumber: row.tracking_number,
    orderDate: row.order_date, status: row.status, currentLocation: row.current_location,
    estimatedDelivery: row.estimated_delivery, lastUpdated: row.updated_at,
    latitude: row.latitude, longitude: row.longitude,
    lines: (row.products || []).map(p => ({ title: text(p.title || p.name, 120), options: [], q: Math.max(1, Math.min(99, Number(p.quantity || p.q || 1))) })),
    shipment: { carrier: row.provider, trackingNumber: row.tracking_number, note: row.delivery_note, location: row.current_location, eta: row.estimated_delivery },
    steps: steps.length ? steps : [{ label: row.status, done: true, at: row.updated_at }]
  };
  return publicRecord;
}

async function start() {
  if (!databaseUrl) throw new Error('DATABASE_URL or DATABASE_PRIVATE_URL is required.');
  if (process.env.RAILWAY_ENVIRONMENT_ID && !new URL(databaseUrl).hostname.endsWith('.railway.internal')) {
    console.warn('Database host is outside railway.internal. For Railway Postgres, reference the private DATABASE_URL to avoid public network charges.');
  }
  if (!ADMIN_EMAIL || !process.env.ADMIN_PASSWORD_HASH || SESSION_SECRET.length < 32) throw new Error('Set ADMIN_EMAIL, ADMIN_PASSWORD_HASH, and a SESSION_SECRET with at least 32 characters.');
  await pool.query(await readFile(path.join(__dirname, 'schema.sql'), 'utf8'));
  await setupCatalog(pool);

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    // Deny caching by default, including errors. Public feeds and assets opt in.
    if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
    if (req.path.startsWith('/admin/')) {
      const images = /^https?:\/\/[^\s;]+$/.test(APP_URL) ? "img-src 'self' data: " + new URL(APP_URL).origin : "img-src 'self' data:";
      res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-src 'self' " + (APP_URL ? new URL(APP_URL).origin : "'none'") + "; " + images + "; connect-src 'self'; form-action 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'");
    }
    const origin = req.get('origin');
    const allowed = (process.env.CORS_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);
    const serviceOrigin=(process.env.SERVICE_ORIGIN||'').replace(/\/$/,'') || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : '');
    const publicCatalogRead = (req.method === 'GET' || req.method === 'HEAD') && (req.path === '/api/catalog/products' || req.path === '/api/lookbook' || req.path === '/api/config' || req.path === '/api/music' || req.path === '/api/verify' || /^\/api\/catalog\/images\/[\da-f-]+$/i.test(req.path) || /^\/api\/media\/[\da-f-]+$/i.test(req.path));
    if (publicCatalogRead || (req.method === 'GET' && ['/api/storefront','/api/rates'].includes(req.path))) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else if (origin && (allowed.includes(origin) || origin === APP_URL || origin === serviceOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, svix-id, svix-timestamp, svix-signature');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
    } else if (origin) return res.status(403).json({ error: 'This website is not allowed to use the tracking service.' });
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  app.get('/health', async (_req, res) => {
    try { await pool.query('SELECT 1'); res.json({ ok: true }); }
    catch { res.status(503).json({ ok: false }); }
  });
  app.get('/admin/tracking', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
  app.get('/admin/tracking.js', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.js')));
  app.get('/admin/tracking.css', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.css')));
  app.get('/admin/lookbook.js', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'lookbook.js')));

  app.post('/api/resend/webhook', express.raw({ type: 'application/json', limit: '256kb' }), async (req, res, next) => {
    try {
      if (!process.env.RESEND_WEBHOOK_SECRET) return res.status(503).json({ error: 'Webhook is not configured.' });
      const wh = new Webhook(process.env.RESEND_WEBHOOK_SECRET);
      const event = wh.verify(req.body, {
        'svix-id': req.get('svix-id'), 'svix-timestamp': req.get('svix-timestamp'), 'svix-signature': req.get('svix-signature')
      });
      const statusMap = { 'email.delivered':'delivered', 'email.bounced':'bounced', 'email.failed':'failed', 'email.complained':'complained' };
      const status = statusMap[event.type];
      const id = event.data?.email_id;
      if (status && id) await Promise.all([
        pool.query('UPDATE notification_history SET status=$2,updated_at=now() WHERE provider_message_id=$1', [id, status]),
        pool.query('UPDATE notification_attempts SET status=$2,updated_at=now() WHERE provider_message_id=$1', [id, status])
      ]);
      res.json({ received: true });
    } catch (e) { next(httpError(400, 'Webhook signature could not be verified.')); }
  });
  /* Paystack signs the raw request body with the secret key. Keep this route
     before express.json() so the signature can be checked safely. */
  gitWebhook(app,pool);
  app.post('/api/paystack/webhook', express.raw({ type: 'application/json', limit: '256kb' }), async (req, res, next) => {
    try {
      if (!PAYSTACK_SECRET_KEY) return res.status(503).json({ error: 'Paystack is not configured.' });
      const signature = req.get('x-paystack-signature') || '';
      const expected = createHmac('sha512', PAYSTACK_SECRET_KEY).update(req.body).digest('hex');
      if (!signature || signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return res.status(401).json({ error: 'Invalid webhook signature.' });
      const event = JSON.parse(req.body.toString('utf8'));
      if (event.event === 'charge.success' && event.data?.reference) await verifyCheckoutReference(text(event.data.reference, 120));
      res.json({ received: true });
    } catch (e) { next(e); }
  });
  app.use(express.json({ limit: '8mb' }));
  mountSubscribers(app, pool, publicAdmin, (req,res,next)=>rateLimit(req,res,next,'newsletter',10,60));
  mountCatalog(app, pool, publicAdmin, APP_URL);
  app.get('/api/rates', exchangeRates(pool));
  const limitStudio=(req,res,next)=>rateLimit(req,res,next,'studio',30,60);
  mountGit(app,pool,publicAdmin,limitStudio);
  mountStudio(app,pool,publicAdmin,defaults,APP_URL,limitStudio);
  app.get('/admin/studio',(_req,res)=>res.redirect('/admin/tracking'));
  app.use('/admin/studio-assets',express.static(path.join(__dirname,'public/studio')));
  app.use('/admin/ace',express.static(path.join(__dirname,'node_modules/ace-builds/src-min-noconflict')));
  app.get('/admin/sw.js',(_req,res)=>res.sendFile(path.join(__dirname,'public/studio/sw.js')));

  app.get('/api/config', async (_req,res)=>{const {shipping,serviceFee,maintenance}=await storeSettings(pool,defaults);res.set('Cache-Control','no-store').json({currency:PAYSTACK_CURRENCY,shipping,serviceFee,maintenance});});

  app.post('/api/checkout', (req, res, next) => rateLimit(req, res, next, 'checkout', 20, 60), async (req, res, next) => {
    try {
      if (!PAYSTACK_SECRET_KEY) throw httpError(503, 'Paystack is not configured yet. Add PAYSTACK_SECRET_KEY in Railway.');
      const customer = req.body?.customer || {};
      const email = text(customer.email, 254).toLowerCase();
      const name = text(customer.name, 140);
      const country = text(customer.country, 80);
      const state = text(customer.state, 100);
      if (!validEmail(email)) throw httpError(400, 'Enter a valid email address.');
      if (!name || !country) throw httpError(400, 'Enter your name and country.');
      if (['Nigeria', 'United States', 'Canada'].includes(country) && !state) throw httpError(400, country === 'Canada' ? 'Choose your province.' : 'Choose your state.');
      const { lines, subtotal } = await catalogCart(req.body?.items);
      const allowedShipping = checkoutShippingKeys(country, state);
      const shippingKey = text(req.body?.shipping, 40);
      if (!allowedShipping.includes(shippingKey)) throw httpError(400, 'Choose a valid delivery option for this address.');
      const settings = await storeSettings(pool,defaults);
      if(settings.maintenance)throw httpError(503,'Checkout is temporarily paused.');
      const rate = settings.shipping.find(r=>r.key===shippingKey);
      if (!rate) throw httpError(400, 'Choose a valid delivery option.');
      if (text(req.body?.discountCode, 100)) throw httpError(400, 'Discount codes are not configured yet.');
      const reference = `CRU-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 8).toUpperCase()}`;
      const shippingLabel = rate.label;
      const total = subtotal + settings.serviceFee + rate.kobo;
      const order = { id: randomUUID(), reference, email, customer: { name, email, phone: text(customer.phone, 50), address: text(customer.address, 300), city: text(customer.city, 100), state, country, zip: text(customer.zip, 40), notes: text(customer.notes, 1000) }, items: lines, subtotal, discount: 0, fee: settings.serviceFee, shipping: rate.kobo, shipping_label: shippingLabel, total, currency: PAYSTACK_CURRENCY };
      await pool.query(`INSERT INTO checkout_orders(id,reference,email,customer,items,subtotal,discount,fee,shipping,shipping_label,total,currency,status)
        VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6,0,$7,$8,$9,$10,$11,'initialized')`, [order.id, order.reference, order.email, JSON.stringify(order.customer), JSON.stringify(order.items), order.subtotal, order.fee, order.shipping, order.shipping_label, order.total, order.currency]);
      let payment;
      try {
        payment = await paystackRequest('/transaction/initialize', { method: 'POST', body: JSON.stringify({ email, amount: total, currency: PAYSTACK_CURRENCY, reference, callback_url: PAYSTACK_CALLBACK_URL || undefined, channels: settings.channels, metadata: { orderReference: reference } }) });
      } catch (error) {
        await pool.query("UPDATE checkout_orders SET status='failed',updated_at=now() WHERE reference=$1", [reference]);
        throw error;
      }
      await pool.query("UPDATE checkout_orders SET status='pending',updated_at=now() WHERE reference=$1", [reference]);
      res.status(201).json({ url: payment.authorization_url, reference });
    } catch (e) { next(e); }
  });

  app.post('/api/discount', (_req, res) => res.status(400).json({ error: 'Discount codes are not configured yet.' }));

  app.get('/api/verify', async (req, res, next) => {
    try {
      const reference = text(req.query.reference, 120);
      if (!reference) throw httpError(400, 'Missing payment reference.');
      const order = await verifyCheckoutReference(reference);
      res.set('Cache-Control', 'no-store').json(checkoutView(order));
    } catch (e) { next(e); }
  });

  const lookbook = publicFeed(async () => {
    const { rows } = await pool.query(`
      SELECT id, image_id, fan_name, caption, created_at
      FROM lookbook_submissions
      WHERE status='approved'
      ORDER BY reviewed_at DESC NULLS LAST, created_at DESC
      LIMIT 200
    `);
    return { photos: rows.map(row => ({
      id: row.id, imageUrl: '/api/catalog/images/' + row.image_id,
      name: row.fan_name, caption: row.caption, createdAt: row.created_at
    })) };
  });
  app.get('/api/lookbook', lookbook.serve);

  app.post('/api/lookbook/submissions', (req, res, next) => rateLimit(req, res, next, 'lookbook-submit', 5, 3600), async (req, res, next) => {
    try {
      const name = text(req.body?.name, 80);
      const email = text(req.body?.email, 254).toLowerCase();
      const caption = text(req.body?.caption, 240);
      if (!validEmail(email)) throw httpError(400, 'Enter a valid email address.');
      if (req.body?.consent !== true) throw httpError(400, 'Confirm that you own the photo and allow Crudent to feature it.');
      const photo = fanImage(req.body?.image?.data, text(req.body?.image?.mime, 40));
      const digest = createHash('sha256').update(photo.bytes).digest('hex');
      const { rows: [image] } = await pool.query(`
        INSERT INTO catalog_images(id, digest, mime, bytes) VALUES($1,$2,$3,$4)
        ON CONFLICT (digest) DO UPDATE SET digest=EXCLUDED.digest RETURNING id
      `, [randomUUID(), digest, photo.mime, photo.bytes]);
      const { rows: [submission] } = await pool.query(`
        INSERT INTO lookbook_submissions(id, image_id, fan_name, fan_email, caption)
        VALUES($1,$2,$3,$4,$5) RETURNING *
      `, [randomUUID(), image.id, name, email, caption]);
      res.status(202).json({ received: true, submissionId: submission.id });
    } catch (e) { next(e); }
  });

  app.post('/api/admin/login', (req, res, next) => rateLimit(req, res, next, 'login', 8, 60), async (req, res, next) => {
    try {
      const email = text(req.body?.email, 254).toLowerCase();
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const match = email === ADMIN_EMAIL && await checkPassword(password, process.env.ADMIN_PASSWORD_HASH);
      if (!match) return res.status(401).json({ error: 'Email or password was not accepted.' });
      if(req.body?.remember === true){
        await sessions.issue(req,res);
        return res.json({email,expiresIn:30*24*60*60});
      }
      res.json({ token: makeToken(email), expiresIn: 28800, email });
    } catch (e) { next(e); }
  });
  app.get('/api/admin/me', publicAdmin, (req, res) => res.json({ email: req.admin,missingEmailSettings:missingEmailSettings() }));
  app.post('/api/admin/logout', publicAdmin, async(req,res)=>{
    await sessions.revoke(req,res);res.json({ok:true});
  });

  app.get('/api/admin/lookbook', publicAdmin, async (req, res, next) => {
    try {
      const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
      const { rows } = await pool.query(`
        SELECT id, image_id, fan_name, fan_email, caption, status, reviewed_at, reviewed_by, created_at
        FROM lookbook_submissions WHERE status=$1 ORDER BY created_at DESC LIMIT 300
      `, [status]);
      res.set('Cache-Control', 'no-store').json({ submissions: rows.map(lookbookView) });
    } catch (e) { next(e); }
  });

  app.patch('/api/admin/lookbook/:id', publicAdmin, async (req, res, next) => {
    try {
      if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) throw httpError(400, 'Submission not found.');
      const action = req.body?.action;
      if (!['approve', 'reject'].includes(action)) throw httpError(400, 'Choose approve or reject.');
      const status = action === 'approve' ? 'approved' : 'rejected';
      const { rows: [row] } = await pool.query(`
        UPDATE lookbook_submissions
        SET status=$2, reviewed_at=now(), reviewed_by=$3, updated_at=now()
        WHERE id=$1 RETURNING id, image_id, fan_name, fan_email, caption, status, reviewed_at, reviewed_by, created_at
      `, [req.params.id, status, req.admin]);
      if (!row) throw httpError(404, 'Submission not found.');
      lookbook.invalidate();
      res.json({ submission: lookbookView(row) });
    } catch (e) { next(e); }
  });

  app.get('/api/admin/tracking', publicAdmin, async (req, res, next) => {
    try {
      const q = text(req.query.q, 180);
      const summary = req.query.summary === '1';
      const columns = summary ? 'id, order_reference, tracking_number, customer_email, status' : '*';
      const { rows } = await pool.query(`SELECT ${columns} FROM tracking_records
        WHERE $1='' OR order_reference ILIKE '%'||$1||'%' OR tracking_number ILIKE '%'||$1||'%' OR customer_email ILIKE '%'||$1||'%'
        ORDER BY updated_at DESC LIMIT 300`, [q]);
      res.json({ records: rows.map(r => summary ? ({
        id: r.id, orderReference: r.order_reference, trackingNumber: r.tracking_number,
        customerEmail: r.customer_email, status: r.status
      }) : recordView(r)) });
    } catch (e) { next(e); }
  });
  app.get('/api/admin/tracking/:id', publicAdmin, async (req, res, next) => {
    try {
      const { rows } = await pool.query('SELECT * FROM tracking_records WHERE id=$1', [req.params.id]);
      if (!rows[0]) return res.status(404).json({ error: 'Tracking record not found.' });
      const [history, notifications, attempts] = await Promise.all([
        getHistory(rows[0].id),
        pool.query('SELECT id,event,recipient,status,error,attempts,provider_message_id,created_at,updated_at FROM notification_history WHERE tracking_id=$1 ORDER BY created_at DESC', [rows[0].id]),
        pool.query('SELECT a.id,a.notification_id,a.attempt_number,a.status,a.error,a.provider_message_id,a.created_at,a.updated_at FROM notification_attempts a JOIN notification_history n ON n.id=a.notification_id WHERE n.tracking_id=$1 ORDER BY a.created_at DESC', [rows[0].id])
      ]);
      res.json({ record: recordView(rows[0], history), notifications: notifications.rows, attempts: attempts.rows });
    } catch (e) { next(e); }
  });

  /* Call only from the existing checkout server after payment verification. This mirrors the minimum customer/order data needed for tracking. */
  app.post('/api/internal/orders/sync', async (req, res, next) => {
    if (!secretMatches((req.get('authorization') || '').replace(/^Bearer\s+/i,''), ORDER_SYNC_SECRET)) return res.status(401).json({ error: 'Not authorized.' });
    try {
      const incoming=Array.isArray(req.body?.orders)?req.body.orders:[req.body?.order||req.body];
      if(!incoming.length||incoming.length>100)return res.status(400).json({error:'Send between 1 and 100 paid orders.'});
      const results=[];
      for(const raw of incoming){
        const reference=text(raw?.orderReference||raw?.reference,120), email=text(raw?.customerEmail||raw?.email,254).toLowerCase();
        if(reference.length<3||!validEmail(email))return res.status(400).json({error:'Each paid order needs an order reference and valid customer email.'});
        const name=text(raw?.customerName||raw?.name,140);
        const products=Array.isArray(raw?.products)?raw.products.slice(0,60).map(p=>({title:text(p?.title||p?.name,120),quantity:Math.max(1,Math.min(99,Number(p?.quantity||p?.q||1)))})).filter(p=>p.title):[];
        const before=await pool.query('SELECT id FROM tracking_records WHERE order_reference=$1',[reference]);
        const {rows}=await pool.query(`INSERT INTO tracking_records(order_reference,customer_email,customer_name,order_date,products,status)
          VALUES($1,$2,$3,$4,$5::jsonb,'Order Confirmed')
          ON CONFLICT(order_reference) DO UPDATE SET customer_email=EXCLUDED.customer_email,customer_name=EXCLUDED.customer_name,order_date=COALESCE(EXCLUDED.order_date,tracking_records.order_date),products=CASE WHEN EXCLUDED.products='[]'::jsonb THEN tracking_records.products ELSE EXCLUDED.products END,updated_at=now()
          RETURNING *`,[reference,email,name,dateValue(raw?.orderDate),JSON.stringify(products)]);
        if(!before.rows.length)await pool.query(`INSERT INTO tracking_history(tracking_id,status,location,note,admin_email,change_data) VALUES($1,$2,'','Paid order synced from checkout','checkout-sync','{}'::jsonb)`,[rows[0].id,rows[0].status]);
        results.push({orderReference:rows[0].order_reference,trackingRecordId:rows[0].id,synced:true});
      }
      res.status(202).json({synced:results.length,orders:results});
    }catch(e){next(e);}
  });

  app.post('/api/admin/tracking', publicAdmin, async (req, res, next) => {
    try {
      const reference = text(req.body?.orderReference, 120);
      const email = text(req.body?.customerEmail, 254).toLowerCase();
      const name = text(req.body?.customerName, 140);
      const provider = PROVIDERS.includes(req.body?.provider) ? req.body.provider : 'Other';
      const products = Array.isArray(req.body?.products) ? req.body.products.slice(0, 60).map(p => ({ title: text(p?.title, 120), quantity: Math.max(1, Math.min(99, Number(p?.quantity || 1))) })).filter(p => p.title) : [];
      if (reference.length < 3 || !validEmail(email)) throw httpError(400, 'Enter a valid order number and customer email.');
      let row;
      for (let i = 0; i < 8; i++) {
        const trackingNumber = await createTrackingNumber();
        try {
          const result = await pool.query(`INSERT INTO tracking_records(order_reference,tracking_number,customer_email,customer_name,order_date,products,provider,status)
            VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,'Order Confirmed') RETURNING *`, [reference, trackingNumber, email, name, dateValue(req.body?.orderDate), JSON.stringify(products), provider]);
          row = result.rows[0]; break;
        } catch (e) { if (e.code === '23505' && e.constraint === 'tracking_records_tracking_number_key') continue; throw e; }
      }
      if (!row) throw httpError(503, 'Could not allocate a unique tracking number. Try again.');
      await pool.query(`INSERT INTO tracking_history(tracking_id,status,location,note,admin_email,change_data) VALUES($1,$2,'','Tracking record created',$3,$4::jsonb)`, [row.id, row.status, req.admin, JSON.stringify({trackingNumber:row.tracking_number,provider:row.provider})]);
      if (req.body?.notify) await queueEmail(row, 'Tracking number generated');
      res.status(201).json({ record: recordView(row, await getHistory(row.id)) });
    } catch (e) { if (e.code === '23505') return res.status(409).json({ error: 'That order already has a tracking record.' }); next(e); }
  });

  app.post('/api/admin/tracking/:id/generate', publicAdmin, async (req, res, next) => {
    try {
      const before=await pool.query('SELECT * FROM tracking_records WHERE id=$1',[req.params.id]);
      if(!before.rows[0])return res.status(404).json({error:'Tracking record not found.'});
      if(before.rows[0].tracking_number)return res.status(409).json({error:'This order already has a tracking number.'});
      let row;
      for(let i=0;i<8;i++){
        const code=await createTrackingNumber();
        try { const update=await pool.query('UPDATE tracking_records SET tracking_number=$2,updated_at=now() WHERE id=$1 AND tracking_number IS NULL RETURNING *',[req.params.id,code]); if(update.rows[0]){row=update.rows[0];break;} }
        catch(e){if(e.code==='23505')continue;throw e;}
      }
      if(!row)return res.status(409).json({error:'Tracking number could not be generated. Refresh and try again.'});
      await pool.query(`INSERT INTO tracking_history(tracking_id,status,location,note,admin_email,change_data) VALUES($1,$2,$3,'Tracking number generated',$4,$5::jsonb)`,[row.id,row.status,row.current_location,req.admin,JSON.stringify({trackingNumber:row.tracking_number})]);
      if(req.body?.notify)await queueEmail(row,'Tracking number generated');
      res.json({record:recordView(row,await getHistory(row.id))});
    }catch(e){next(e);}
  });

  app.patch('/api/admin/tracking/:id', publicAdmin, async (req, res, next) => {
    let client;
    try {
      client = await pool.connect();
      const id = req.params.id;
      await client.query('BEGIN');
      const found = await client.query('SELECT * FROM tracking_records WHERE id=$1 FOR UPDATE', [id]);
      const old = found.rows[0];
      if (!old) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Tracking record not found.' }); }
      const body = req.body || {};
      const status = body.status === undefined ? old.status : text(body.status, 60);
      const provider = body.provider === undefined ? old.provider : text(body.provider, 60);
      if (!STATUSES.includes(status) || !PROVIDERS.includes(provider)) throw httpError(400, 'Choose a valid delivery status and provider.');
      const location = body.location === undefined ? old.current_location : text(body.location, 240);
      const note = body.note === undefined ? old.delivery_note : text(body.note, 1200);
      const eta = body.estimatedDelivery === undefined ? old.estimated_delivery : (body.estimatedDelivery ? text(body.estimatedDelivery, 10) : null);
      if (eta && !/^\d{4}-\d{2}-\d{2}$/.test(eta)) throw httpError(400, 'Enter the estimated delivery date as YYYY-MM-DD.');
      const riderName = body.riderName === undefined ? old.rider_name : text(body.riderName, 140);
      const riderPhone = body.riderPhone === undefined ? old.rider_phone : text(body.riderPhone, 50);
      const lat = body.latitude === undefined ? old.latitude : (body.latitude === '' || body.latitude === null ? null : Number(body.latitude));
      const lon = body.longitude === undefined ? old.longitude : (body.longitude === '' || body.longitude === null ? null : Number(body.longitude));
      if ((lat === null) !== (lon === null) || (lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180))) throw httpError(400, 'Enter both valid map coordinates or leave both blank.');
      const result = await client.query(`UPDATE tracking_records SET provider=$2,rider_name=$3,rider_phone=$4,status=$5,current_location=$6,delivery_note=$7,estimated_delivery=$8,latitude=$9,longitude=$10,updated_at=now() WHERE id=$1 RETURNING *`, [id,provider,riderName,riderPhone,status,location,note,eta,lat,lon]);
      const row = result.rows[0];
      const changes={};
      for(const [key,before,after] of [['status',old.status,status],['provider',old.provider,provider],['riderName',old.rider_name,riderName],['riderPhone',old.rider_phone,riderPhone],['location',old.current_location,location],['note',old.delivery_note,note],['estimatedDelivery',old.estimated_delivery,eta],['latitude',old.latitude,lat],['longitude',old.longitude,lon]])if(String(before??'')!==String(after??''))changes[key]={from:before??null,to:after??null};
      await client.query(`INSERT INTO tracking_history(tracking_id,status,location,note,estimated_delivery,latitude,longitude,admin_email,change_data) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`, [id,status,location,note,eta,lat,lon,req.admin,JSON.stringify(changes)]);
      await client.query('COMMIT');
      const changed = status !== old.status || location !== old.current_location || note !== old.delivery_note || eta !== old.estimated_delivery;
      if (req.body?.notify && changed) await queueEmail(row, `Tracking update: ${status}`);
      res.json({ record: recordView(row, await getHistory(id)) });
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); next(e); }
    finally { client?.release(); }
  });

  app.post('/api/admin/notifications/:id/retry', publicAdmin, async (req, res, next) => {
    try {
      const { rows } = await pool.query(`SELECT n.id AS notification_id,n.tracking_id,n.event,n.recipient,n.status AS notification_status,n.error,n.attempts,r.* FROM notification_history n JOIN tracking_records r ON r.id=n.tracking_id WHERE n.id=$1`, [req.params.id]);
      const row = rows[0];
      if (!row) return res.status(404).json({ error: 'Notification not found.' });
      if (!['failed','bounced'].includes(row.notification_status)) return res.status(409).json({ error: 'Only failed or bounced notifications can be retried.' });
      const upd = await pool.query("UPDATE notification_history SET status='pending',error='',attempts=attempts+1,updated_at=now() WHERE id=$1 RETURNING id", [req.params.id]);
      const result = await emailCustomer(row, row.event, upd.rows[0].id);
      res.json({ ok: result.ok, status: result.ok ? 'sent' : 'failed' });
    } catch (e) { next(e); }
  });

  app.post('/api/track', (req, res, next) => rateLimit(req, res, next, 'lookup', 12, 60), async (req, res, next) => {
    try {
      const reference = text(req.body?.trackingNumber || req.body?.reference, 120);
      const email = text(req.body?.email, 254).toLowerCase();
      if (reference.length < 3 || !validEmail(email)) return res.status(400).json({ error: 'Enter a valid tracking number and email.' });
      const { rows } = await pool.query(`SELECT * FROM tracking_records WHERE lower(customer_email)=$1 AND (lower(tracking_number)=$2 OR lower(order_reference)=$2) LIMIT 1`, [email, reference.toLowerCase()]);
      if (!rows[0]) return res.status(404).json({ error: 'We could not find that tracking number and email combination.' });
      res.setHeader('Cache-Control', 'no-store');
      res.json({ order: toPublic(rows[0], await getHistory(rows[0].id)) });
    } catch (e) { next(e); }
  });

  app.use((req, res) => res.status(404).json({ error: 'Route not found.' }));
  app.use((err, _req, res, _next) => {
    console.error(err.status ? err.message : 'Tracking API error:', err.status ? '' : err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'The tracking service could not complete that request.' });
  });
  const port = Number(process.env.PORT || 8080);
  app.listen(port, '0.0.0.0', () => console.log(`CRUDENT tracking service listening on ${port}`));
}

start().catch(error => { console.error(error.message); process.exit(1); });
