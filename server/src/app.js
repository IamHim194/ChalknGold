// Express app (exported separately from index.js so tests can start it on any port).
import express from 'express';
import { config } from './config.js';
import { db, save } from './db.js';
import { requireUser } from './auth.js';
import { webhooks } from './routes/webhooks.js';
import { bettors } from './routes/bettors.js';
import { fans } from './routes/fans.js';

export const app = express();
app.disable('x-powered-by');

// Webhooks need the raw body for signature checks, so mount them before express.json().
app.use('/webhooks', webhooks);
app.use(express.json({ limit: '20kb' }));

// The website lives on a different origin (GitHub Pages / chalkngold.com), so allow it explicitly.
app.use((req, res, next) => {
  if (req.get('Origin') === config.appUrl) {
    res.set('Access-Control-Allow-Origin', config.appUrl);
    res.set('Vary', 'Origin');
    res.set('Access-Control-Allow-Headers', 'Content-Type, X-Demo-User, X-Demo-Role');
    res.set('Access-Control-Allow-Methods', 'GET, POST');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.get('/api/health', (req, res) => res.json({ ok: true, mode: /_live_/.test(config.stripeKey) ? 'live' : 'test' }));
app.use('/api/bettor', bettors);
app.use('/api/fan', fans);

// Development only: pretend the ID and location vendors said yes, so the checkout flow can be tested end to end.
if (!config.production) {
  app.post('/api/dev/checks', requireUser, (req, res) => {
    req.user.idVerified = true; req.user.idState = req.body?.state || 'NJ';
    req.user.lastLocation = { state: req.body?.state || 'NJ', at: Date.now() };
    save(); res.json({ ok: true });
  });
}

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || (err.type === 'StripeInvalidRequestError' ? 400 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong. Try again.' : err.message });
});
