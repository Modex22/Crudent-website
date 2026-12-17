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
