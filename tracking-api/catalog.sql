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
