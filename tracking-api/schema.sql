CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE CHECK (email=lower(email) AND length(email)<=254),
  source_page TEXT NOT NULL DEFAULT '',
  consent_text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  unsubscribed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS newsletter_subscribers_created ON newsletter_subscribers(created_at DESC,id DESC);

CREATE TABLE IF NOT EXISTS studio_design (
  id integer PRIMARY KEY CHECK (id=1),
  draft jsonb,
  published jsonb,
  version integer NOT NULL DEFAULT 0,
  history jsonb NOT NULL DEFAULT '[]'
);
INSERT INTO studio_design(id) VALUES(1) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  admin_email TEXT NOT NULL,
  auth_version TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS admin_sessions_expiry ON admin_sessions(expires_at);

CREATE TABLE IF NOT EXISTS tracking_records (
  id BIGSERIAL PRIMARY KEY,
  order_reference TEXT NOT NULL UNIQUE,
  tracking_number TEXT UNIQUE,
  customer_email TEXT NOT NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  order_date TIMESTAMPTZ,
  products JSONB NOT NULL DEFAULT '[]'::jsonb,
  provider TEXT NOT NULL DEFAULT 'Other',
  rider_name TEXT NOT NULL DEFAULT '',
  rider_phone TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Order Confirmed',
  current_location TEXT NOT NULL DEFAULT '',
  delivery_note TEXT NOT NULL DEFAULT '',
  estimated_delivery DATE,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tracking_status_valid CHECK (status IN (
    'Order Confirmed','Processing','Preparing for Dispatch','Ready for Pickup',
    'Picked Up','In Transit','Arrived at Destination','Out for Delivery',
    'Delivered','Delivery Failed','Cancelled'
  )),
  CONSTRAINT tracking_provider_valid CHECK (provider IN (
    'Uber','Independent Dispatch Rider','GIG Logistics','DHL','FedEx','Other'
  )),
  CONSTRAINT tracking_coordinates_pair CHECK ((latitude IS NULL) = (longitude IS NULL))
);

CREATE TABLE IF NOT EXISTS tracking_history (
  id BIGSERIAL PRIMARY KEY,
  tracking_id BIGINT NOT NULL REFERENCES tracking_records(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  estimated_delivery DATE,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  admin_email TEXT NOT NULL,
  change_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE tracking_history ADD COLUMN IF NOT EXISTS change_data JSONB NOT NULL DEFAULT '{}'::jsonb;
CREATE INDEX IF NOT EXISTS tracking_history_record_time ON tracking_history(tracking_id, created_at);

CREATE TABLE IF NOT EXISTS notification_history (
  id BIGSERIAL PRIMARY KEY,
  tracking_id BIGINT NOT NULL REFERENCES tracking_records(id) ON DELETE CASCADE,
  event TEXT NOT NULL,
  recipient TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','delivered','bounced','failed','complained')),
  provider_message_id TEXT,
  error TEXT NOT NULL DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS notification_history_record_time ON notification_history(tracking_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notification_provider_message ON notification_history(provider_message_id);

CREATE TABLE IF NOT EXISTS notification_attempts (
  id BIGSERIAL PRIMARY KEY,
  notification_id BIGINT NOT NULL REFERENCES notification_history(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','delivered','bounced','failed','complained')),
  provider_message_id TEXT,
  error TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(notification_id,attempt_number)
);
CREATE INDEX IF NOT EXISTS notification_attempt_message ON notification_attempts(provider_message_id);

CREATE TABLE IF NOT EXISTS api_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  window_start TIMESTAMPTZ NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0
);

-- Paystack checkout records.  Prices and stock are copied at checkout so a
-- later catalog edit cannot change an order that is already being paid for.
CREATE TABLE IF NOT EXISTS checkout_orders (
  id UUID PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  customer JSONB NOT NULL DEFAULT '{}'::jsonb,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  fee INTEGER NOT NULL DEFAULT 0,
  shipping INTEGER NOT NULL DEFAULT 0,
  shipping_label TEXT NOT NULL DEFAULT 'Shipping',
  total INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'NGN',
  status TEXT NOT NULL DEFAULT 'initialized' CHECK (status IN ('initialized','pending','success','failed','abandoned','reversed')),
  paystack_status TEXT NOT NULL DEFAULT '',
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS checkout_orders_email_time ON checkout_orders(email, created_at DESC);

CREATE TABLE IF NOT EXISTS studio_pushes (sha text PRIMARY KEY, received_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS studio_settings (id integer PRIMARY KEY CHECK(id=1), value jsonb NOT NULL, version integer NOT NULL);
CREATE TABLE IF NOT EXISTS studio_music (id integer PRIMARY KEY CHECK(id=1), selected text NOT NULL);
INSERT INTO studio_music(id,selected) VALUES(1,'aux-man') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS storefront_rates (
  id integer PRIMARY KEY CHECK (id = 1),
  snapshot jsonb NOT NULL
);
