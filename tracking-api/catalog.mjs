import express from 'express';
import { publicFeed } from './public-feed.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const IMAGE_PATH = /^\/api\/catalog\/images\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/;
const HANDLE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_PRICE_KOBO = 10_000_000_000;

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function string(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function validImagePath(value) {
  return IMAGE_PATH.test(value) || /^images\/[\w./%-]+$/.test(value) && !value.includes('..');
}

function gallery(paths) {
  if (!Array.isArray(paths) || paths.length > 12 || paths.some(src => typeof src !== 'string' || !validImagePath(src))) {
    throw invalid('Use up to 12 uploaded or existing catalog photos per gallery.');
  }
  return [...new Set(paths)];
}

function colorGalleries(input, previous, variants) {
  const colors = new Set(variants.map(v => v.o[1]?.toLowerCase()).filter(Boolean));
  const source = input === undefined ? previous?.colorwayImages || {} : input;
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw invalid('Invalid colorway photos.');
  const galleries = new Map();
  for (const [name, paths] of Object.entries(source)) {
    const key = name.trim().toLowerCase();
    if (input === undefined && !colors.has(key)) continue;
    if (!colors.has(key) || galleries.has(key)) throw invalid('Match each photo gallery to one named colorway.');
    const photos = gallery(paths);
    if (photos.length) galleries.set(key, photos);
  }
  return Object.fromEntries(galleries);
}

function matchesImageType(bytes, mime) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 16) return false;
  if (mime === 'image/png') return bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  if (mime === 'image/jpeg') return bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
  return mime === 'image/webp' && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
}

export function productDraft(input, handle, previous, published) {
  const title = string(input?.title, 160);
  if (!title) throw invalid('Enter a product name.');
  const images = gallery(input.images);
  if (!Array.isArray(input.variants) || input.variants.length < 1 || input.variants.length > 30) {
    throw invalid('Add between 1 and 30 size and color combinations.');
  }

  const oldVariants = new Map([...(published?.variants || []), ...(previous?.variants || [])].map(variant => [variant.id, variant]));
  const hasColors = input.variants.some(variant => string(variant?.o?.[1], 40));
  const soldOut = input.soldOut === undefined ? previous?.soldOut === true : input.soldOut === true;
  const sizes = new Set();
  const ids = new Set();
  const colorHexes = new Map();
  const variants = input.variants.map(variant => {
    const size = string(variant?.o?.[0], 30).toLowerCase();
    const color = string(variant?.o?.[1], 40);
    const combination = JSON.stringify([size, color.toLowerCase()]);
    if (!size || (hasColors && !color) || sizes.has(combination)) throw invalid('Give every variant a unique size and colorway. Fill every colorway when using colors.');
    sizes.add(combination);
    const colorKey = color.toLowerCase();
    let colorHex = variant.colorHex;
    if (colorHex != null && colorHex !== '') {
      if (typeof colorHex !== 'string' || !/^#[\da-f]{6}$/i.test(colorHex) || !color) throw invalid('Choose a valid color for each named colorway.');
      colorHex = colorHex.toLowerCase();
      if (colorHexes.has(colorKey) && colorHexes.get(colorKey) !== colorHex) throw invalid('Use the same color picker value for each colorway.');
      colorHexes.set(colorKey, colorHex);
    }
    const { p, w, s } = variant;
    const validPrice = Number.isSafeInteger(p) && p > 0 && p <= MAX_PRICE_KOBO;
    if (!validPrice) throw invalid('Enter a selling price greater than zero for every size.');
    if (w !== null && (!Number.isSafeInteger(w) || w <= p || w > MAX_PRICE_KOBO)) {
      throw invalid('The original price must be higher than the selling price.');
    }
    if (s !== null && (!Number.isSafeInteger(s) || s < 0 || s > 100_000)) {
      throw invalid('Stock must be blank or a whole number between 0 and 100,000.');
    }
    if (variant.id && (!oldVariants.has(variant.id) || ids.has(variant.id))) throw invalid('An existing size ID is invalid.');
    const id = variant.id || (handle + '--' + randomUUID());
    ids.add(id);
    const en = variant.en !== false;
    return { id, o: hasColors ? [size, color] : [size], p, ...(w === null ? {} : { w }), s, en, a: !soldOut && en && (s === null || s > 0), ...(colorHex ? { colorHex } : {}) };
  });
  variants.forEach(variant => {
    const hex = colorHexes.get(variant.o[1]?.toLowerCase());
    if (hex) variant.colorHex = hex;
  });

  const enabled = variants.filter(variant => variant.en);
  const priced = enabled.length ? enabled : variants;
  const prices = priced.map(variant => variant.p);
  const originalPrices = priced.map(variant => variant.w).filter(Number.isFinite);
  const pmin = Math.min(...prices);
  const wmin = priced.find(variant => variant.p === pmin).w ?? null;
  const sale = wmin && wmin > pmin ? Math.round(100 * (wmin - pmin) / wmin) : 0;
  return {
    ...previous, handle, title, text: string(input.text, 8000), images,
    colorwayImages: colorGalleries(input.colorwayImages, previous, variants),
    options: hasColors ? ['Size', 'Colorway'] : ['Size'], soldOut, variants, url: 'product.html?handle=' + handle + '&variant=' + variants[0].id,
    available: variants.some(variant => variant.a), pmin, pmax: Math.max(...prices),
    wmin, wmax: originalPrices.length ? Math.max(...originalPrices) : null, sale,
    untracked: variants.some(variant => variant.s === null),
    left: variants.reduce((total, variant) => total + (variant.en ? variant.s || 0 : 0), 0)
  };
}

function view(row) {
  return {
    product: row.draft, version: row.version, published: Boolean(row.published),
    hasDraft: row.has_draft, updatedAt: row.updated_at
  };
}

export async function setupCatalog(pool) {
  await pool.query(await readFile(new URL('./catalog.sql', import.meta.url), 'utf8'));
  const seed = await readFile(new URL('./catalog-seed.json', import.meta.url), 'utf8');
  await pool.query(`
    INSERT INTO catalog_products(handle, draft, published, published_at)
    SELECT item->>'handle', item, item, '2000-01-01T00:00:00Z'::timestamptz - ordinality * interval '1 second'
    FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS seed(item, ordinality)
    ON CONFLICT (handle) DO NOTHING
  `, [seed]);
}

export function mountCatalog(app, pool, requireAdmin, storefrontOrigin) {
  app.get('/admin/products.js', (_req, res) => res.sendFile(fileURLToPath(new URL('./public/products.js', import.meta.url))));

  const catalog = publicFeed(async () => {
    const { rows } = await pool.query(`
      SELECT published FROM catalog_products WHERE published IS NOT NULL ORDER BY published_at DESC, handle
    `);
    return { products: rows.map(({published: product}) => {
      // A product with a gallery for every color can use the first color as its shop cover.
      if (product.images.length) return product;
      return {...product, images: product.colorwayImages[product.variants[0].o[1].toLowerCase()]};
    }) };
  });
  app.get('/api/catalog/products', catalog.serve);

  app.get('/api/catalog/images/:id', async (req, res) => {
    if (!IMAGE_PATH.test('/api/catalog/images/' + req.params.id)) throw invalid('Photo not found.', 404);
    const { rows: [image] } = await pool.query('SELECT mime, bytes FROM catalog_images WHERE id=$1', [req.params.id]);
    if (!image) throw invalid('Photo not found.', 404);
    res.set('Cache-Control', 'public, max-age=31536000, immutable').type(image.mime).send(image.bytes);
  });

  app.get('/api/admin/products', requireAdmin, async (_req, res) => {
    const { rows } = await pool.query(`
      SELECT draft, version, published IS NOT NULL AS published, draft IS DISTINCT FROM published AS has_draft, updated_at
      FROM catalog_products ORDER BY lower(draft->>'title'), handle
    `);
    res.set('Cache-Control', 'no-store').json({
      storefrontOrigin, products: rows.map(view)
    });
  });

  app.post('/api/admin/products/images', requireAdmin, express.raw({ type: IMAGE_TYPES, limit: '5mb' }), async (req, res) => {
    const mime = req.get('Content-Type')?.toLowerCase();
    if (!matchesImageType(req.body, mime)) throw invalid('Choose a JPG, PNG, or WebP image up to 5 MB.');
    const digest = createHash('sha256').update(req.body).digest('hex');
    const { rows: [image] } = await pool.query(`
      INSERT INTO catalog_images(id, digest, mime, bytes) VALUES($1,$2,$3,$4)
      ON CONFLICT (digest) DO UPDATE SET digest=EXCLUDED.digest RETURNING id
    `, [randomUUID(), digest, mime, req.body]);
    res.status(201).json({ src: '/api/catalog/images/' + image.id });
  });

  app.put('/api/admin/products/:handle', requireAdmin, async (req, res) => {
    const { handle } = req.params;
    const { version, action, product } = req.body || {};
    if (handle.length > 100 || !HANDLE.test(handle)) throw invalid('Use lowercase letters, numbers, and hyphens for the product URL.');
    if (!Number.isInteger(version) || version < 0 || !['draft', 'publish', 'unpublish'].includes(action)) {
      throw invalid('Choose a valid save action.');
    }

    const { rows: [current] } = await pool.query('SELECT * FROM catalog_products WHERE handle=$1', [handle]);
    if ((current?.version || 0) !== version) throw invalid('This product changed. Reload it before saving again.', 409);
    if (action === 'unpublish' && !current?.published) throw invalid('This product is already unpublished.', 409);
    const draft = action === 'unpublish' ? current.draft : productDraft(product, handle, current?.draft, current?.published);
    if (action === 'publish' && !draft.images.length &&
        draft.variants.some(v => !v.o[1] || !Object.hasOwn(draft.colorwayImages, v.o[1].toLowerCase()))) {
      throw invalid('Add a shared product photo or upload photos for every colorway before publishing.');
    }
    const paths = [...draft.images, ...Object.values(draft.colorwayImages || {}).flat()];
    const imageIds = [...new Set(paths.map(src => src.match(IMAGE_PATH)?.[1]).filter(Boolean))];
    if (imageIds.length) {
      const { rows } = await pool.query('SELECT id FROM catalog_images WHERE id = ANY($1::uuid[])', [imageIds]);
      if (rows.length !== imageIds.length) throw invalid('An uploaded photo is missing. Upload it again.');
    }
    const nextPublished = action === 'publish' ? draft : action === 'unpublish' ? null : current?.published || null;
    const publishedAt = nextPublished ? current?.published_at || new Date() : null;
    const params = [handle, JSON.stringify(draft), nextPublished ? JSON.stringify(nextPublished) : null, publishedAt];
    const { rows: [saved] } = version === 0
      ? await pool.query(`
          INSERT INTO catalog_products(handle, draft, published, published_at) VALUES($1,$2,$3,$4)
          ON CONFLICT DO NOTHING RETURNING *, draft IS DISTINCT FROM published AS has_draft
        `, params)
      : await pool.query(`
          UPDATE catalog_products SET draft=$2, published=$3, published_at=$4, version=version+1, updated_at=now()
          WHERE handle=$1 AND version=$5 RETURNING *, draft IS DISTINCT FROM published AS has_draft
        `, [...params, version]);
    if (!saved) throw invalid('This product changed. Reload it before saving again.', 409);
    if (action !== 'draft') catalog.invalidate();
    res.status(version ? 200 : 201).set('Cache-Control', 'no-store').json(view(saved));
  });
}
