const validEmail = value => typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export function mountSubscribers(app, pool, admin, limit) {
  app.post('/api/newsletter/subscribe', limit, async (req, res, next) => {
    try {
      // Silently discard the form's honeypot without revealing subscriber status.
      if (req.body?.website) return res.json({ ok: true });
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
      if (req.body?.consent !== true) return res.status(400).json({ error: 'Please agree to receive email updates.' });
      const page = typeof req.body.page === 'string' ? req.body.page.slice(0, 240) : '';
      // Keep the first consent record. Repeated signups must not undo an unsubscribe.
      await pool.query(`INSERT INTO newsletter_subscribers(email,source_page,consent_text)
        VALUES($1,$2,$3) ON CONFLICT(email) DO NOTHING`, [email, page, 'Sign up for CRUDENT email updates.']);
      res.json({ ok: true });
    } catch (error) { next(error); }
  });

  app.get('/api/admin/subscribers', admin, async (req, res, next) => {
    try {
      const query = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().slice(0, 254) : '';
      const page = Number(req.query.page || 1);
      if (!Number.isSafeInteger(page) || page < 1 || page > 1000000) return res.status(400).json({ error: 'Choose a valid page.' });
      const limit = 50;
      const { rows: counts } = await pool.query(`SELECT count(*)::int AS total,
        count(*) FILTER (WHERE unsubscribed_at IS NULL)::int AS subscribed,
        count(*) FILTER (WHERE strpos(email,$1)>0)::int AS matching FROM newsletter_subscribers`, [query]);
      const { rows } = await pool.query(`SELECT id,email,source_page,created_at,unsubscribed_at
        FROM newsletter_subscribers WHERE strpos(email,$1)>0
        ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3`, [query, limit, (page - 1) * limit]);
      res.json({ subscribers: rows, ...counts[0], page, pageSize: limit });
    } catch (error) { next(error); }
  });

  app.post('/api/admin/subscribers/:id/unsubscribe', admin, async (req, res, next) => {
    try {
      if (!/^\d{1,18}$/.test(req.params.id)) return res.status(400).json({ error: 'Choose a valid subscriber.' });
      const { rows } = await pool.query(`UPDATE newsletter_subscribers
        SET unsubscribed_at=COALESCE(unsubscribed_at,now()) WHERE id=$1 RETURNING id`, [req.params.id]);
      if (!rows.length) return res.status(404).json({ error: 'Subscriber not found.' });
      res.json({ ok: true });
    } catch (error) { next(error); }
  });
}
