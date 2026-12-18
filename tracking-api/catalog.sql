CREATE TABLE IF NOT EXISTS catalog_products (
  handle text PRIMARY KEY,
  draft jsonb NOT NULL,
  published jsonb,
  published_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS catalog_products_public_order
  ON catalog_products (published_at DESC, handle) WHERE published IS NOT NULL;

CREATE TABLE IF NOT EXISTS catalog_images (
  id uuid PRIMARY KEY,
  digest text UNIQUE NOT NULL,
  mime text NOT NULL,
  bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 1 AND 5242880)
);

CREATE TABLE IF NOT EXISTS lookbook_submissions (
  id UUID PRIMARY KEY,
  image_id UUID NOT NULL REFERENCES catalog_images(id) ON DELETE CASCADE,
  fan_name TEXT NOT NULL DEFAULT '',
  fan_email TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  consent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reviewed_at TIMESTAMPTZ,
  reviewed_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS lookbook_submissions_status_time ON lookbook_submissions(status, created_at DESC);
CREATE TABLE IF NOT EXISTS studio_media (
  id uuid PRIMARY KEY, name text NOT NULL, folder text NOT NULL, mime text NOT NULL,
  bytes bytea, image_id uuid REFERENCES catalog_images(id), created_at timestamptz NOT NULL DEFAULT now()
);
