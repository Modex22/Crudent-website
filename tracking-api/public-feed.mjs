import { createHash } from 'node:crypto';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';

const compress = promisify(gzip);

// Only for public JSON with a single representation shared by all visitors.
// Store one pending or completed read per feed, never one per request URL.
export function publicFeed(load, seconds = 15) {
  let current;
  async function build() {
    const bytes = Buffer.from(JSON.stringify(await load()));
    const etag = 'W/"' + createHash('sha256').update(bytes).digest('base64url') + '"';
    const zipped = bytes.length > 1024 ? await compress(bytes) : null;
    return { bytes, zipped, etag, expires: Date.now() + seconds * 1000 };
  }

  async function serve(req, res) {
    let entry;
    for (;;) {
      const pending = current ??= build();
      try {
        entry = await pending;
      } catch (error) {
        if (pending === current) current = undefined;
        throw error;
      }
      // Publishing while a query runs also discards the old in-flight result.
      if (pending !== current) continue;
      if (entry.expires > Date.now()) break;
      current = undefined;
    }
    const remaining = Math.max(0, Math.floor((entry.expires - Date.now()) / 1000));
    res.vary('Accept-Encoding');
    res.set('Cache-Control', 'public, max-age=' + remaining + ', must-revalidate');
    res.set('ETag', entry.etag).type('json');
    if (entry.zipped && req.acceptsEncodings('gzip', 'identity') === 'gzip') {
      res.set('Content-Encoding', 'gzip');
      return res.send(entry.zipped);
    }
    return res.send(entry.bytes);
  }

  return { serve, invalidate() { current = undefined; } };
}
