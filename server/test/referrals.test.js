// Invite a friend: ?ref sign-ups, a free first week on the first subscription, stats, the reminder email and the /join page.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.APP_URL ||= 'http://localhost:8765';
process.env.STRIPE_SECRET_KEY ||= 'sk_test_unused';
process.env.STRIPE_WEBHOOK_SECRET ||= 'whsec_test_local';
delete process.env.SMTP_HOST; delete process.env.RESEND_API_KEY;
const { app } = await import('../src/app.js');
const { reset, db, save } = await import('../src/db.js');
const { stripe } = await import('../src/stripe.js');
const { readOutbox } = await import('../src/mailer.js');

let server, base;
async function call(path, { body, j } = {}) {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(j?.cookie ? { Cookie: j.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie?.() || []) if (j) j.cookie = c.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => null) };
}
const signup = (j, username, extra = {}) => call('/api/auth/signup', { j, body: { username, email: username.toLowerCase() + '@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role: 'fan', terms: true, ...extra } });

const inviter = {}, friend = {}, plain = {}, selfy = {};
let sessions = [];
before(async () => {
  reset(); server = app.listen(0); base = 'http://localhost:' + server.address().port;
  stripe.customers.create = async () => ({ id: 'cus_' + Math.random().toString(36).slice(2) });
  stripe.checkout.sessions.create = async (p) => { sessions.push(p); return { url: 'https://checkout.example/x' }; };
  await signup(inviter, 'Inviter');
});
after(() => server.close());

const ready = (name) => { const u = db().users[name]; u.idVerified = true; u.lastLocation = { at: Date.now() }; save(); };

test('a sign-up through an invite link gets a free first week; others do not', async () => {
  let r = await signup(friend, 'Friendly', { ref: 'inviter' }); // any letter case
  assert.equal(r.status, 200);
  assert.equal(r.json.me.referredBy, 'Inviter');
  assert.equal(r.json.me.refTrial, 7);
  r = await signup(plain, 'NoRef', { ref: 'nobody_here' });
  assert.equal(r.json.me.referredBy, null); assert.equal(r.json.me.refTrial, 0);
  r = await signup(selfy, 'SelfRef', { ref: 'SelfRef' });
  assert.equal(r.json.me.referredBy, null);
});

test('checkout adds a 7-day trial only for an eligible invited friend', async () => {
  db().bettors.Ready = { handle: 'Ready', priceId: 'price_x', price: 10, transfersActive: true, accountId: 'acct_x', productId: 'prod_ready' };
  ready('Friendly'); ready('NoRef');
  let r = await call('/api/fan/checkout', { j: friend, body: { handle: 'Ready' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(sessions.at(-1).subscription_data.trial_period_days, 7);
  assert.equal(sessions.at(-1).subscription_data.metadata.chalkngold_trial, 'referral');
  r = await call('/api/fan/checkout', { j: plain, body: { handle: 'Ready' } });
  assert.equal(r.status, 200);
  assert.equal(sessions.at(-1).subscription_data.trial_period_days, undefined);
});

const now = Math.floor(Date.now() / 1000);
const sub = (over = {}) => ({ id: 'sub_friend', object: 'subscription', customer: db().users.Friendly.customerId, status: 'trialing', cancel_at_period_end: false, trial_end: now + 3 * 86400,
  items: { data: [{ price: { id: 'price_x', unit_amount: 1000, product: 'prod_ready' }, current_period_end: now + 3 * 86400 }] }, ...over });
let n = 0;
async function hook(type, object) {
  const payload = JSON.stringify({ id: 'evt_ref_' + (++n), object: 'event', type, data: { object } });
  const header = stripe.webhooks.generateTestHeaderString({ payload, secret: process.env.STRIPE_WEBHOOK_SECRET });
  const r = await fetch(base + '/webhooks/stripe', { method: 'POST', headers: { 'Content-Type': 'application/json', 'stripe-signature': header }, body: payload });
  assert.equal(r.status, 200, await r.text());
}

test('trial shows up, is used once, stats count it, and a reminder email goes out', async () => {
  await hook('customer.subscription.created', sub());
  assert.equal(db().users.Friendly.trialUsed, 'sub_friend');
  let r = await call('/api/bootstrap', { j: friend });
  assert.equal(r.json.me.refTrial, 0);
  assert.ok(r.json.subs.Ready.trial > Date.now());
  r = await call('/api/me/invites', { j: inviter });
  assert.deepEqual({ joined: r.json.joined, trying: r.json.trying, paying: r.json.paying }, { joined: 1, trying: 1, paying: 0 });
  // no second free week, even on another bettor
  db().bettors.Other = { handle: 'Other', priceId: 'price_y', price: 10, transfersActive: true, accountId: 'acct_y', productId: 'prod_other' }; ready('Friendly');
  await call('/api/fan/checkout', { j: friend, body: { handle: 'Other' } });
  assert.equal(sessions.at(-1).subscription_data.trial_period_days, undefined);
  await hook('customer.subscription.trial_will_end', sub());
  const m = readOutbox().filter((x) => x.to === 'friendly@example.com' && /free week/.test(x.subject)).pop();
  assert.ok(m, 'reminder sent'); assert.match(m.text, /\$10\.00 a month/); assert.match(m.subject, /Ready/);
  // a friend who already cancelled gets no reminder
  const before = readOutbox().length;
  await hook('customer.subscription.trial_will_end', sub({ cancel_at_period_end: true }));
  assert.equal(readOutbox().length, before);
  await hook('customer.subscription.updated', sub({ status: 'active', trial_end: now - 10 }));
  r = await call('/api/me/invites', { j: inviter });
  assert.equal(r.json.paying, 1); assert.equal(r.json.trying, 0);
});

test('/join/name has an invite preview; unknown names fall through', async () => {
  const r = await fetch(base + '/join/inviter');
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /Inviter invited you to ChalknGold/);
  assert.match(html, /free for 7 days/);
  assert.notEqual((await fetch(base + '/join/no_such_person')).status, 200);
});
