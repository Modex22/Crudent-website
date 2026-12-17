import 'dotenv/config';
import express from 'express';
import pg from 'pg';
import { Resend } from 'resend';
import { Webhook } from 'svix';
import { createHmac, randomInt, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mountCatalog, setupCatalog } from './catalog.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const { Pool } = pg;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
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
const ORDER_SYNC_SECRET = process.env.ORDER_SYNC_SECRET || '';

function httpError(status, message) { const e = new Error(message); e.status = status; return e; }
function text(x, max = 240) { return typeof x === 'string' ? x.trim().slice(0, max) : ''; }
function validEmail(x) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x) && x.length <= 254; }
function dateValue(x) { if (!x) return null; const d = new Date(x); return Number.isNaN(d.valueOf()) ? null : d.toISOString(); }
function publicAdmin(req, res, next) {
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
  if (!RESEND || !process.env.RESEND_FROM_EMAIL || !APP_URL) {
    await pool.query("UPDATE notification_history SET status='failed',error=$2,updated_at=now() WHERE id=$1", [notificationId, 'Email is not configured (Resend key, sender, or APP_URL is missing).']);
    await pool.query("UPDATE notification_attempts SET status='failed',error=$2,updated_at=now() WHERE id=$1", [attemptId, 'Email is not configured (Resend key, sender, or APP_URL is missing).']);
    return { ok: false };
  }
  const subject = event === 'Tracking number generated' ? `Your CRUDENT order ${record.order_reference} is on its way to tracking` : `CRUDENT delivery update: ${record.status}`;
  const message = `${escapeHtml(record.customer_name ? `Hi ${record.customer_name},` : 'Hello,')}`;
  const html = `<div style="background:#090909;color:#f4f4f4;padding:36px 22px;font-family:Arial,sans-serif"><div style="max-width:560px;margin:auto;border:1px solid #333;padding:28px"><p style="color:#e21d35;letter-spacing:.2em;font-weight:bold">CRUDENT</p><h1 style="font-size:24px">${escapeHtml(event)}</h1><p>${message}</p><p>Order <b>${escapeHtml(record.order_reference)}</b><br>Tracking number <b>${escapeHtml(record.tracking_number)}</b></p><p>Status: <b>${escapeHtml(record.status)}</b></p>${record.current_location ? `<p>Current location: ${escapeHtml(record.current_location)}</p>` : ''}${record.delivery_note ? `<p>Note: ${escapeHtml(record.delivery_note)}</p>` : ''}${record.estimated_delivery ? `<p>Estimated delivery: ${escapeHtml(new Date(record.estimated_delivery).toLocaleDateString('en-GB'))}</p>` : ''}<p style="margin:28px 0"><a href="${escapeHtml(APP_URL)}/track.html" style="background:#e21d35;color:white;text-decoration:none;padding:14px 22px;font-weight:bold">TRACK YOUR ORDER</a></p></div></div>`;
  try {
    const { data, error } = await RESEND.emails.send({
      from: process.env.RESEND_FROM_EMAIL, to: [record.customer_email], subject, html,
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
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
  if (!ADMIN_EMAIL || !process.env.ADMIN_PASSWORD_HASH || SESSION_SECRET.length < 32) throw new Error('Set ADMIN_EMAIL, ADMIN_PASSWORD_HASH, and a SESSION_SECRET with at least 32 characters.');
  await pool.query(await readFile(path.join(__dirname, 'schema.sql'), 'utf8'));
  await setupCatalog(pool);

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    if (req.path.startsWith('/admin/')) {
      const images = /^https?:\/\/[^\s;]+$/.test(APP_URL) ? "img-src 'self' data: " + new URL(APP_URL).origin : "img-src 'self' data:";
      res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; " + images + "; connect-src 'self'; form-action 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'");
    }
    const origin = req.get('origin');
    const allowed = (process.env.CORS_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);
    const serviceOrigin=(process.env.SERVICE_ORIGIN||'').replace(/\/$/,'') || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : '');
    if (origin && (allowed.includes(origin) || origin === APP_URL || origin === serviceOrigin)) {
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
  app.use(express.json({ limit: '1mb' }));
  mountCatalog(app, pool, publicAdmin, APP_URL);

  app.post('/api/admin/login', (req, res, next) => rateLimit(req, res, next, 'login', 8, 60), async (req, res, next) => {
    try {
      const email = text(req.body?.email, 254).toLowerCase();
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const match = email === ADMIN_EMAIL && await checkPassword(password, process.env.ADMIN_PASSWORD_HASH);
      if (!match) return res.status(401).json({ error: 'Email or password was not accepted.' });
      res.json({ token: makeToken(email), expiresIn: 28800, email });
    } catch (e) { next(e); }
  });
  app.get('/api/admin/me', publicAdmin, (req, res) => res.json({ email: req.admin }));

  app.get('/api/admin/tracking', publicAdmin, async (req, res, next) => {
    try {
      const q = text(req.query.q, 180);
      const { rows } = await pool.query(`SELECT * FROM tracking_records
        WHERE $1='' OR order_reference ILIKE '%'||$1||'%' OR tracking_number ILIKE '%'||$1||'%' OR customer_email ILIKE '%'||$1||'%'
        ORDER BY updated_at DESC LIMIT 300`, [q]);
      res.json({ records: rows.map(r => recordView(r)) });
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
