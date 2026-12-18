// Aggregate in PostgreSQL; customer records never leave this endpoint.
export const analyticsSQL = `
WITH bounds AS (
  SELECT (now() AT TIME ZONE 'Africa/Lagos')::date AS today,
    (now() AT TIME ZONE 'Africa/Lagos')::date - ($1::int - 1) AS first_day
), paid AS (
  SELECT o.*, (coalesce(paid_at,created_at) AT TIME ZONE 'Africa/Lagos')::date AS day
  FROM checkout_orders o, bounds b
  WHERE status='success' AND currency='NGN'
    AND coalesce(paid_at,created_at) >= b.first_day::timestamp AT TIME ZONE 'Africa/Lagos'
    AND coalesce(paid_at,created_at) <= now()
), lines AS (
  SELECT item FROM paid CROSS JOIN LATERAL jsonb_array_elements(items) AS item
), days AS (
  SELECT first_day + i AS day FROM bounds,
    generate_series(0,$1::int-1) i
), daily AS (
  SELECT d.day, coalesce(sum(p.total),0) AS revenue, count(p.reference) AS orders
  FROM days d LEFT JOIN paid p USING(day) GROUP BY d.day
), top_products AS (
  SELECT coalesce(item->>'handle',item->>'title') AS handle,
    max(item->>'title') AS title, sum((item->>'q')::bigint) AS units,
    sum((item->>'total')::bigint) AS revenue
  FROM lines GROUP BY coalesce(item->>'handle',item->>'title')
  ORDER BY units DESC, revenue DESC, handle LIMIT 5
), payments AS (
  SELECT status, count(*) AS count FROM checkout_orders, bounds
  WHERE created_at >= first_day::timestamp AT TIME ZONE 'Africa/Lagos'
    AND created_at <= now() AND currency='NGN' GROUP BY status
)
SELECT jsonb_build_object(
  'days',$1::int, 'timezone','Africa/Lagos', 'currency','NGN',
  'from',(SELECT first_day FROM bounds), 'to',(SELECT today FROM bounds),
  'revenue',(SELECT coalesce(sum(total),0) FROM paid),
  'productSales',(SELECT coalesce(sum(subtotal),0) FROM paid),
  'orders',(SELECT count(*) FROM paid),
  'averageOrder',(SELECT coalesce(round(avg(total)),0) FROM paid),
  'units',(SELECT coalesce(sum((item->>'q')::bigint),0) FROM lines),
  'daily',(SELECT jsonb_agg(to_jsonb(d) ORDER BY day) FROM daily d),
  'topProducts',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM top_products p),'[]'::jsonb),
  'payments',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY status) FROM payments p),'[]'::jsonb)
) AS analytics`;

export function mountAnalytics(app, pool, auth) {
  app.get('/api/admin/studio/analytics', auth, async (req, res) => {
    const days = Number(req.query.days ?? 30);
    if (![7, 30, 90].includes(days)) return res.status(400).json({error:'Choose 7, 30 or 90 days.'});
    const {rows: [row]} = await pool.query(analyticsSQL, [days]);
    res.set('Cache-Control', 'no-store').json(row.analytics);
  });
}
