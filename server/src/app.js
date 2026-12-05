// Express app (exported separately from index.js so tests can start it on any port).
import express from 'express';
import { TRIAL_DAYS } from './referrals.js';
import { slipReaderOn } from './slipreader.js';
import { dbFile } from './db.js';
import { reportError } from './errors.js';
import { config } from './config.js';
import { readFileSync } from 'node:fs';
import { db, save, findUser } from './db.js';
import { bettorRecords, emptyRecord } from './records.js';
import { esc } from './mailer.js';
import { requireUser } from './auth.js';
import { webhooks } from './routes/webhooks.js';
import { bettors } from './routes/bettors.js';
import { fans } from './routes/fans.js';
import { accounts } from './routes/accounts.js';
import { content } from './routes/content.js';

export const app = express();
app.disable('x-powered-by');

if (config.production) app.set('trust proxy', 1); // behind the host's HTTPS proxy, so req.ip is the visitor
// Visitors who arrive on http:// (or an old bookmark) are sent to the secure https:// address, so browsers never
// show "Not secure". Only when the host's proxy says the visit was plain http; its own health checks are left alone.
if (config.production) app.use((req, res, next) => {
  if (req.get('x-forwarded-proto') === 'http' && req.method === 'GET') return res.redirect(301, 'https://' + req.get('host') + req.originalUrl);
  next();
});

// Basic security headers for every response.
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.set('X-Frame-Options', 'DENY');
  if (config.production) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
});

// Webhooks need the raw body for signature checks, so mount them before express.json().
app.use('/webhooks', webhooks);

// The website. In production it is served from this same server, so logins use a first-party cookie.
// Only the public folders are served: never the server code, .env or the database.
const site = new URL('../../', import.meta.url).pathname;
// Served by this server = the live site (the GitHub/preview copy keeps js/config.js in demo mode).
app.get('/js/config.js', (req, res) => res.type('application/javascript').set('Cache-Control', 'no-cache').send("window.CNG_CONFIG = { apiBase: '', live: true };\n"));
// maxAge 0: browsers re-check each time (cheap with ETags), so updates show right away.
for (const dir of ['css', 'js', 'brand']) app.use('/' + dir, express.static(site + dir, { maxAge: 0 }));
app.get('/', (req, res) => res.set('Cache-Control', 'no-cache').sendFile(site + 'index.html'));
// Installable site + notifications: the service worker must be served from the top of the site.
app.get('/sw.js', (req, res) => res.set({ 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' }).type('application/javascript').sendFile(site + 'sw.js'));
app.get('/manifest.webmanifest', (req, res) => res.set('Cache-Control', 'no-cache').type('application/manifest+json').sendFile(site + 'manifest.webmanifest'));

// Bettor share links: chalkngold.com/u/SharpSam (and the short chalkngold.com/sharpsam) open that bettor's profile.
// The page is the normal site with the link preview (X, iMessage, Discord...) filled in for that bettor.
const indexHtml = () => readFileSync(site + 'index.html', 'utf8');
function bettorPage(req, res, next) {
  const u = findUser(String(req.params.handle || ''));
  if (!u || u.role !== 'bettor' || u.banned || u.test || !/^[\w.-]{2,30}$/.test(req.params.handle)) return next();
  const r = bettorRecords()[u.username] || emptyRecord();
  const { w, l } = r.record, rate = w + l ? Math.round((w / (w + l)) * 100) : 0;
  const price = db().bettors[u.username]?.price || db().profiles[u.username]?.price || 10;
  const url = `${config.appUrl}/u/${encodeURIComponent(u.username)}`;
  const title = `${u.username} on ChalknGold${u.founding ? ' · Founding Bettor' : ''}`;
  const desc = (w + l ? `${w}–${l} record · ${rate}% win rate. ` : 'New on ChalknGold. ') + `See ${u.username}'s picks before the game: $${price}/month. 21+.`;
  const a = (v) => esc(v);
  const keep = (v) => (m, pre) => pre + a(v); // a function, so a "$" in the text is never read as a pattern
  const html = indexHtml()
    .replace('<head>', '<head>\n<base href="/">')
    .replace(/<title>[^<]*<\/title>/, () => `<title>${a(title)}</title>`)
    .replace(/(<link rel="canonical" href=")[^"]*/, keep(url))
    .replace(/(<meta property="og:url" content=")[^"]*/, keep(url))
    .replace(/(<meta (?:property="og|name="twitter):title" content=")[^"]*/g, keep(title))
    .replace(/(<meta (?:property="og|name="twitter):description" content=")[^"]*/g, keep(desc))
    .replace(/(<meta name="description" content=")[^"]*/, keep(desc));
  res.set('Cache-Control', 'no-cache').type('html').send(html);
}
app.get('/u/:handle', bettorPage);

// Invite links: chalkngold.com/join/name. Same site, with a preview that says who invited you and about the free week.
app.get('/join/:handle', (req, res, next) => {
  const u = /^[\w.-]{2,30}$/.test(req.params.handle) ? findUser(req.params.handle) : null;
  if (!u || u.banned) return next();
  const url = `${config.appUrl}/join/${encodeURIComponent(u.username.toLowerCase())}`;
  const title = `${u.username} invited you to ChalknGold`;
  const desc = TRIAL_DAYS > 0 ? `Join with this link and your first subscription is free for ${TRIAL_DAYS} days. Follow bettors and see their picks before the game. 21+.` : 'Follow bettors and see their picks before the game. 21+.';
  const keep = (v) => (m, pre) => pre + esc(v);
  const html = indexHtml()
    .replace('<head>', '<head>\n<base href="/">')
    .replace(/<title>[^<]*<\/title>/, () => `<title>${esc(title)}</title>`)
    .replace(/(<link rel="canonical" href=")[^"]*/, keep(url))
    .replace(/(<meta property="og:url" content=")[^"]*/, keep(url))
    .replace(/(<meta (?:property="og|name="twitter):title" content=")[^"]*/g, keep(title))
    .replace(/(<meta (?:property="og|name="twitter):description" content=")[^"]*/g, keep(desc))
    .replace(/(<meta name="description" content=")[^"]*/, keep(desc));
  res.set('Cache-Control', 'no-cache').type('html').send(html);
});

// During development the site may run on another port (APP_URL); allow only that origin, with cookies.
app.use((req, res, next) => {
  const origin = req.get('Origin');
  if (origin && origin === config.appUrl) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Access-Control-Allow-Credentials', 'true');
    res.set('Vary', 'Origin');
    res.set('Access-Control-Allow-Headers', 'Content-Type, X-Demo-User, X-Demo-Role');
    res.set('Access-Control-Allow-Methods', 'GET, POST');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  // Cross-site request protection: a browser POST must come from our own site.
  // The site served by this server is always allowed (compare host names, so proxies can't trip it up).
  let originHost = '';
  try { originHost = origin ? new URL(origin).host : ''; } catch { /* bad Origin header */ }
  const myHosts = [req.get('x-forwarded-host'), req.get('host')].filter(Boolean);
  const sameSite = originHost && myHosts.includes(originHost);
  if (req.method === 'POST' && origin && origin !== config.appUrl && origin !== config.apiUrl && !sameSite) {
    console.warn(`Blocked POST from ${origin} (APP_URL is ${config.appUrl}, host ${myHosts.join(', ')})`);
    return res.status(403).json({ error: 'Not allowed from this site.' });
  }
  next();
});

app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
app.use('/api', content); // has its own larger body limit for photos, so it runs before the default parser
app.use(express.json({ limit: '20kb' }));

app.get('/api/health', (req, res) => res.json({ ok: true, mode: /_live_/.test(config.stripeKey) ? 'live' : 'test', version: (process.env.RAILWAY_GIT_COMMIT_SHA || 'local').slice(0, 7), slipReader: slipReaderOn(), dbOnVolume: !!process.env.RAILWAY_VOLUME_MOUNT_PATH && dbFile().startsWith(process.env.RAILWAY_VOLUME_MOUNT_PATH), appUrlOk: /^https:\/\/[^/]+$/.test(config.appUrl) || !config.production }));
app.use('/api', accounts);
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

// Plain-language messages for Stripe errors users can hit. Everything else is logged and shown generically.
const FRIENDLY = {
  account_creation_losses_collector_unavailable: 'Payouts aren’t switched on for Chalk & Gold yet. We’ll let you know when they are.',
  resource_missing: 'Something about this bettor’s payment setup is missing. Our team has been notified.',
};
app.get('/:handle', bettorPage); // after every other route, so it never shadows one

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err.type && err.type.startsWith('Stripe')) {
    console.error('Stripe error', err.code || err.type, err.message, err.requestId || '');
    if (!(err.statusCode && err.statusCode < 500)) reportError(err, 'Stripe ' + req.path);
    return res.status(err.statusCode && err.statusCode < 500 ? 400 : 502).json({ error: FRIENDLY[err.code] || 'The payment service had a problem. Try again in a moment.', code: err.code || null });
  }
  const status = err.status || 500;
  if (status >= 500) { console.error(err); reportError(err, req.method + ' ' + req.path); }
  res.status(status).json({ error: status >= 500 ? 'Something went wrong. Try again.' : err.message });
});
