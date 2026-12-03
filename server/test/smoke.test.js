// Smoke test against a Stripe TEST sandbox. Run: STRIPE_SECRET_KEY=sk_test_... npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:'; // never touch the real database
process.env.STRIPE_WEBHOOK_SECRET ||= 'whsec_test_local';
process.env.APP_URL ||= 'http://localhost:8765';
const { app } = await import('../src/app.js');
const { stripe } = await import('../src/stripe.js');
const { reset, db } = await import('../src/db.js');

let server, base;
const call = (path, { user, role, body, method } = {}) => fetch(base + path, {
  method: method || (body ? 'POST' : 'GET'),
  headers: { 'Content-Type': 'application/json', ...(user ? { 'X-Demo-User': user } : {}), ...(role ? { 'X-Demo-Role': role } : {}) },
  body: body ? JSON.stringify(body) : undefined,
}).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));

before(async () => { reset(); server = app.listen(0); base = 'http://localhost:' + server.address().port; });
after(() => server.close());

test('health reports test mode', async () => {
  const r = await call('/api/health');
  assert.equal(r.json.mode, 'test');
});

test('requires a user', async () => {
  assert.equal((await call('/api/fan/subscriptions')).status, 401);
});

test('bettor sets a price: product with tax code + monthly price', async () => {
  const r = await call('/api/bettor/price', { user: 'TestBettor1', role: 'bettor', body: { price: 15 } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const b = db().bettors.TestBettor1;
  const price = await stripe.prices.retrieve(b.priceId, { expand: ['product'] });
  assert.equal(price.unit_amount, 1500);
  assert.equal(price.recurring.interval, 'month');
  assert.equal(price.tax_behavior, 'exclusive');
  assert.equal(price.product.tax_code, process.env.STRIPE_TAX_CODE || 'txcd_10701401');
  await stripe.products.update(b.productId, { active: false }); // tidy up the sandbox
});

test('rejects bad prices', async () => {
  const r = await call('/api/bettor/price', { user: 'TestBettor1', role: 'bettor', body: { price: 2 } });
  assert.equal(r.status, 400);
});

test('fan cannot check out before ID + location checks', async () => {
  db().bettors.Ready = { handle: 'Ready', priceId: 'price_x', price: 10, transfersActive: true, accountId: 'acct_x' };
  const r = await call('/api/fan/checkout', { user: 'fan_one', body: { handle: 'Ready' } });
  assert.equal(r.status, 403);
  assert.match(r.json.error, /Verify your ID/);
});

test('webhook rejects bad signatures and accepts good ones', async () => {
  const bad = await fetch(base + '/webhooks/stripe', { method: 'POST', headers: { 'Content-Type': 'application/json', 'stripe-signature': 't=1,v1=bad' }, body: '{}' });
  assert.equal(bad.status, 400);
  const payload = JSON.stringify({ id: 'evt_test_1', object: 'event', type: 'customer.created', data: { object: {} } });
  const header = stripe.webhooks.generateTestHeaderString({ payload, secret: process.env.STRIPE_WEBHOOK_SECRET });
  const ok = await fetch(base + '/webhooks/stripe', { method: 'POST', headers: { 'Content-Type': 'application/json', 'stripe-signature': header }, body: payload });
  assert.equal(ok.status, 200);
  const dup = await fetch(base + '/webhooks/stripe', { method: 'POST', headers: { 'Content-Type': 'application/json', 'stripe-signature': header }, body: payload }).then((r) => r.json());
  assert.equal(dup.duplicate, true);
});
