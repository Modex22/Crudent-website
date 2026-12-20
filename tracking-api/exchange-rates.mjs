const quotes = ['USD', 'GBP', 'EUR', 'CAD', 'GHS'];
const endpoint = 'https://api.frankfurter.dev/v2/rates?base=NGN&quotes=' + quotes.join(',');
const day = 86400000;
const retry = 15 * 60000;

export async function fetchRates(request = fetch, now = Date.now()) {
  const response = await request(endpoint, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw Error('Exchange rate provider unavailable');
  const rows = await response.json();
  const rates = { NGN: 1 };
  let oldest = Infinity;
  for (const quote of quotes) {
    const row = rows.find(r => r.base === 'NGN' && r.quote === quote);
    const date = Date.parse(row?.date);
    if (!Number.isFinite(row?.rate) || row.rate <= 0 || !Number.isFinite(date) ||
        date > now + day || date < now - 7 * day) throw Error('Missing or outdated ' + quote + ' rate');
    rates[quote] = row.rate;
    oldest = Math.min(oldest, date);
  }
  return { rates, asOf: new Date(oldest).toISOString().slice(0, 10), checkedAt: now };
}

// Refresh on demand, once across concurrent shoppers. Keep the last good quote across deploys.
export function exchangeRates(pool, request = fetch, clock = Date.now) {
  let snapshot, pending, nextCheck = 0;
  async function refresh(now) {
    try {
      if (snapshot === undefined) {
        const { rows } = await pool.query('SELECT snapshot FROM storefront_rates WHERE id=1');
        snapshot = rows[0]?.snapshot || null;
      }
      if (!snapshot || snapshot.checkedAt + day <= now) {
        const latest = await fetchRates(request, now);
        if (snapshot && latest.asOf < snapshot.asOf) throw Error('Out-of-order rates');
        await pool.query(`INSERT INTO storefront_rates (id,snapshot) VALUES (1,$1::jsonb)
          ON CONFLICT (id) DO UPDATE SET snapshot=EXCLUDED.snapshot`, [JSON.stringify(latest)]);
        snapshot = latest;
      }
      nextCheck = snapshot.checkedAt + day;
    } catch (error) {
      nextCheck = now + retry;
      console.warn('Exchange rates unavailable. Retrying in 15 minutes.', error.message);
    }
  }
  return async (_req, res) => {
    const now = clock();
    if (now >= nextCheck) {
      pending ??= refresh(now).finally(() => { pending = null; });
      await pending;
    }
    if (!snapshot || Date.parse(snapshot.asOf) < now - 7 * day) {
      return res.status(503).set('Retry-After', '900').json({error:'Currency estimates are temporarily unavailable.'});
    }
    const until = Math.min(nextCheck, Date.parse(snapshot.asOf) + 7 * day);
    const seconds = Math.max(0, Math.floor((until - clock()) / 1000));
    res.set('Cache-Control', 'public, max-age=' + seconds + ', must-revalidate').json(snapshot);
  };
}
