import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const directory = path.dirname(fileURLToPath(import.meta.url));
const productsPath = path.join(directory, 'products-local.json');
const statePath = path.join(directory, '.products-sync-state.json');
const serviceUrl = new URL(process.env.CRUDENT_CMS_URL || 'https://tracking-api-production-c89e57af.up.railway.app');
if (serviceUrl.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(serviceUrl.hostname)) {
  throw new Error('The CMS address must use HTTPS.');
}
const command = process.argv[2];
if (!['download', 'upload'].includes(command)) throw new Error('Use npm run products:download or npm run products:upload.');

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
async function saveJson(file, data) {
  const temporary = file + '.' + randomUUID() + '.tmp';
  await writeFile(temporary, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
  await rename(temporary, file);
}
function hiddenPassword() {
  if (!stdin.isTTY || !stdin.setRawMode) throw new Error('Run this command in an interactive terminal.');
  return new Promise(resolve => {
    let value = '';
    stdout.write('Admin password (typing is hidden): ');
    stdin.setRawMode(true);
    stdin.resume();
    const onData = chunk => {
      for (const byte of chunk) {
        if (byte === 3) { stdin.setRawMode(false); process.exit(130); }
        if (byte === 13 || byte === 10) {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.removeListener('data', onData);
          stdout.write('\n');
          resolve(value);
          return;
        }
        if (byte === 8 || byte === 127) value = value.slice(0, -1);
        else if (byte >= 32) value += String.fromCharCode(byte);
      }
    };
    stdin.on('data', onData);
  });
}
async function request(endpoint, token, options = {}) {
  const response = await fetch(new URL(endpoint, serviceUrl), {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'CMS request failed (' + response.status + ').');
  return data;
}
function editable(product) {
  return {
    handle: product.handle,
    title: product.title,
    text: product.text || '',
    images: product.images,
    colorwayImages: product.colorwayImages || {},
    soldOut: product.soldOut === true,
    variants: product.variants.map(variant => ({
      id: variant.id, size: variant.o[0], colorway: variant.o[1] || '', ...(variant.colorHex ? { colorHex: variant.colorHex } : {}), priceNaira: variant.p / 100,
      originalPriceNaira: variant.w == null ? null : variant.w / 100,
      stock: variant.s ?? null, available: variant.en !== false
    }))
  };
}
function validate(products) {
  if (!Array.isArray(products)) throw new Error('The products file must contain a JSON array.');
  const handles = new Set();
  for (const product of products) {
    if (!product || typeof product.handle !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(product.handle) || handles.has(product.handle)) {
      throw new Error('Each product needs a unique lowercase handle containing letters, numbers, or hyphens.');
    }
    handles.add(product.handle);
    if (typeof product.title !== 'string' || !product.title.trim() || typeof product.text !== 'string' || !Array.isArray(product.images) ||
        product.images.some(image => typeof image !== 'string') || !Array.isArray(product.variants) || !product.variants.length) {
      throw new Error(product.handle + ': provide a title, description, images array, and at least one variant.');
    }
    for (const variant of product.variants) {
      if (!variant || (variant.id != null && typeof variant.id !== 'string') || typeof variant.size !== 'string' || !variant.size.trim() || typeof variant.priceNaira !== 'number' || !Number.isFinite(variant.priceNaira) || variant.priceNaira <= 0 ||
          (variant.originalPriceNaira !== null && (typeof variant.originalPriceNaira !== 'number' || !Number.isFinite(variant.originalPriceNaira) || variant.originalPriceNaira <= variant.priceNaira)) ||
          (variant.stock !== null && (!Number.isSafeInteger(variant.stock) || variant.stock < 0)) || typeof variant.available !== 'boolean') {
        throw new Error(product.handle + ': check each size, naira price, original price, stock, and availability.');
      }
    }
  }
}
function apiProduct(product, knownIds) {
  return {
    title: product.title, text: product.text, images: product.images, soldOut: product.soldOut,
    colorwayImages: product.colorwayImages,
    variants: product.variants.map(variant => ({
      id: knownIds.has(variant.id) ? variant.id : '',
      o: [variant.size, variant.colorway || ''], ...(variant.colorHex ? { colorHex: variant.colorHex } : {}), p: Math.round(variant.priceNaira * 100),
      w: variant.originalPriceNaira === null ? null : Math.round(variant.originalPriceNaira * 100),
      s: variant.stock, en: variant.available
    }))
  };
}

async function main() {
  const local = await readJson(productsPath);
  const state = await readJson(statePath);
  if (local) validate(local);
  if (command === 'download' && local && (!state || local.some(item => !state.products[item.handle] || hash(item) !== state.products[item.handle].hash) ||
      Object.keys(state.products).some(handle => !local.some(item => item.handle === handle)))) {
    throw new Error('Your local product file has unsent edits. Upload them first or save a copy before removing the local file.');
  }
  if (command === 'upload' && (!local || !state)) throw new Error('Download products first using npm run products:download.');
  const prompt = createInterface({ input: stdin, output: stdout });
  const email = (await prompt.question('Admin email: ')).trim();
  prompt.close();
  const password = await hiddenPassword();
  const { token } = await request('/api/admin/login', '', { method: 'POST', body: JSON.stringify({ email, password }) });
  const { products: remote } = await request('/api/admin/products', token);
  if (command === 'download') {
    const records = remote.map(record => editable(record.product));
    const baseline = Object.fromEntries(remote.map(record => [record.product.handle, {
      version: record.version, hash: hash(editable(record.product))
    }]));
    await saveJson(productsPath, records);
    await saveJson(statePath, { service: serviceUrl.origin, products: baseline });
    console.log('Downloaded ' + records.length + ' products into ' + productsPath);
    return;
  }
  if (state.service !== serviceUrl.origin) throw new Error('This file was downloaded from a different CMS. Download from this CMS first.');
  const byHandle = new Map(remote.map(record => [record.product.handle, record]));
  const changed = local.filter(item => !state.products[item.handle] || hash(item) !== state.products[item.handle].hash);
  const removed = Object.keys(state.products).filter(handle => !local.some(item => item.handle === handle));
  if (removed.length) throw new Error('Products were removed from the local file: ' + removed.join(', ') + '. Restore them and use the CMS to unpublish products.');
  const conflicts = changed.filter(item => {
    const base = state.products[item.handle];
    const current = byHandle.get(item.handle);
    return base ? !current || current.version !== base.version : Boolean(current);
  });
  if (conflicts.length) throw new Error('CMS changes conflict with local edits for: ' + conflicts.map(item => item.handle).join(', ') + '. Save a copy of your local edits, download again, then reapply them.');
  if (!changed.length) { console.log('No local changes to upload.'); return; }
  for (const item of changed) {
    const current = byHandle.get(item.handle);
    const knownIds = new Set((current?.product.variants || []).map(variant => variant.id));
    if (item.variants.some(variant => variant.id && !knownIds.has(variant.id))) {
      throw new Error(item.handle + ': a size ID does not exist in the CMS. Leave the ID blank only for a new size.');
    }
    const result = await request('/api/admin/products/' + encodeURIComponent(item.handle), token, {
      method: 'PUT',
      body: JSON.stringify({ action: 'draft', version: current?.version || 0, product: apiProduct(item, knownIds) })
    });
    const saved = editable(result.product);
    const index = local.findIndex(product => product.handle === item.handle);
    local[index] = saved;
    state.products[item.handle] = { version: result.version, hash: hash(saved) };
    await saveJson(productsPath, local);
    await saveJson(statePath, state);
    console.log('Saved draft: ' + item.title);
  }
  console.log('Done. Review and publish these drafts in the CMS.');
}
main().catch(error => { console.error('Sync stopped: ' + error.message); process.exitCode = 1; });
