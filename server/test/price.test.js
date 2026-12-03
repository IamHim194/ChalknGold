// Price changes against a Stripe TEST sandbox: emails to subscribers, immediate drops, 'keep' vs 'all'.
// Run: STRIPE_SECRET_KEY=sk_test_... npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
process.env.NODE_ENV = 'test';
process.env.DB_PATH = ':memory:'; // never touch the real database
process.env.STRIPE_WEBHOOK_SECRET ||= 'whsec_test_local';
process.env.APP_URL ||= 'http://localhost:8765';
delete process.env.SMTP_HOST; // never send real mail from tests
const { app } = await import('../src/app.js');
const { stripe } = await import('../src/stripe.js');
const { reset, db, save } = await import('../src/db.js');
const { readOutbox } = await import('../src/mailer.js');

const H = 'PriceBettor';
let server, base, sub, customer;
const clearOutbox = () => writeFileSync(new URL('../data/outbox.json', import.meta.url), '[]');
const setPrice = (body) => fetch(base + '/api/bettor/price', {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Demo-User': H, 'X-Demo-Role': 'bettor' }, body: JSON.stringify(body),
}).then(async (r) => ({ status: r.status, json: await r.json() }));
const stripePriceOfSub = async () => (await stripe.subscriptions.retrieve(sub.id)).items.data[0].price;

before(async () => {
  reset(); clearOutbox();
  server = app.listen(0); base = 'http://localhost:' + server.address().port;
  // Bettor starts at $20 with one real (sandbox) subscriber. No Connect here: this tests pricing only.
  assert.equal((await setPrice({ price: 20 })).status, 200);
  const b = db().bettors[H];
  customer = await stripe.customers.create({ email: 'fan.price@demo.chalkngold.test', payment_method: 'pm_card_visa', invoice_settings: { default_payment_method: 'pm_card_visa' } });
  sub = await stripe.subscriptions.create({ customer: customer.id, items: [{ price: b.priceId }] });
  db().users.price_fan = { username: 'price_fan', email: 'fan.price@demo.chalkngold.test', role: 'fan', customerId: customer.id };
  db().subscriptions[sub.id] = { id: sub.id, username: 'price_fan', handle: H, customerId: customer.id, status: sub.status, priceId: b.priceId, amount: 2000, currentPeriodEnd: sub.items.data[0].current_period_end * 1000, cancelAtPeriodEnd: false };
  save();
});

after(async () => {
  server.close();
  if (sub) await stripe.subscriptions.cancel(sub.id).catch(() => {});
  if (customer) await stripe.customers.del(customer.id).catch(() => {});
  const b = db().bettors[H]; if (b?.productId) await stripe.products.update(b.productId, { active: false }).catch(() => {});
});

test("raise with 'keep': new subscribers pay more, current subscriber untouched, no email", async () => {
  clearOutbox();
  const r = await setPrice({ price: 25, mode: 'keep' });
  assert.equal(r.status, 200);
  assert.equal(r.json.noticeSent, 0);
  assert.equal(r.json.pendingPrice, null);
  assert.equal((await stripePriceOfSub()).unit_amount, 2000);
  assert.equal(readOutbox().length, 0);
  assert.equal((await stripe.prices.retrieve(db().bettors[H].priceId)).unit_amount, 2500);
});

test("raise with 'all': 7 days' notice and an email with the renewal date and message", async () => {
  clearOutbox();
  const r = await setPrice({ price: 30, mode: 'all', message: 'More picks every week 🔥' });
  assert.equal(r.status, 200);
  assert.equal(r.json.notified, 1);
  assert.ok(r.json.pendingPrice.effectiveAt > Date.now() + 6 * 864e5);
  assert.equal((await stripePriceOfSub()).unit_amount, 2000); // not moved yet
  const [mail] = readOutbox();
  assert.equal(mail.to, 'fan.price@demo.chalkngold.test');
  assert.match(mail.subject, /\$30\/month/);
  // The fan kept $20 under 'keep', so the email quotes $20 (what they pay), not the $25 list price.
  assert.match(mail.text, /from \$20 to \$30\. You'll keep paying \$20 until your renewal on/);
  assert.match(mail.text, /More picks every week 🔥/);
  assert.match(mail.text, /#\/subscriptions/);
});

test('drop: applies to everyone right away (at next renewal), with a good-news email', async () => {
  clearOutbox();
  const r = await setPrice({ price: 12 });
  assert.equal(r.status, 200);
  assert.equal(r.json.lowered, 1);
  assert.equal(r.json.pendingPrice, null); // the drop also replaced the pending $30 raise
  const p = await stripePriceOfSub();
  assert.equal(p.unit_amount, 1200);
  assert.equal(db().subscriptions[sub.id].amount, 1200);
  const s = await stripe.subscriptions.retrieve(sub.id, { expand: ['latest_invoice'] });
  assert.equal(s.latest_invoice.amount_paid, 2000); // no mid-month charge or credit
  const [mail] = readOutbox();
  assert.match(mail.subject, /lowered their price to \$12/);
  assert.doesNotMatch(mail.text, /Cancel/);
  // Replaced prices are archived so nobody new can check out on them
  assert.equal((await stripe.prices.list({ product: db().bettors[H].productId, active: true })).data.length, 1);
});

test("after the notice period, the hourly job moves subscribers onto the raise", async () => {
  const { applyDuePriceChanges } = await import('../src/routes/bettors.js');
  const r = await setPrice({ price: 18, mode: 'all' });
  assert.equal(r.json.noticeSent, 1);
  await applyDuePriceChanges();
  assert.equal((await stripePriceOfSub()).unit_amount, 1200); // still inside the 7 days
  db().bettors[H].pendingPrice.effectiveAt = Date.now() - 1000; save();
  await applyDuePriceChanges();
  assert.equal((await stripePriceOfSub()).unit_amount, 1800);
  assert.equal(db().bettors[H].pendingPrice, undefined);
});

test('rejects a notice message with banned words', async () => {
  const r = await setPrice({ price: 40, mode: 'all', message: 'you are a fucking idiot' });
  assert.equal(r.status, 400);
});
