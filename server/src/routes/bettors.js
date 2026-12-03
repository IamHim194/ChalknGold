// Bettor side: Stripe Connect onboarding (Accounts v2), payouts dashboard, monthly price, and leaving the platform.
import { Router } from 'express';
import { stripe } from '../stripe.js';
import { config } from '../config.js';
import { db, save, flag } from '../db.js';
import { requireUser } from '../auth.js';

export const bettors = Router();

function bettorFor(user) {
  if (user.role !== 'bettor') { const e = new Error('This is for bettor accounts.'); e.status = 403; throw e; }
  const all = db().bettors;
  return all[user.username] || (all[user.username] = { handle: user.username });
}

// Marketplace setup from Stripe's Connect guidance: Express dashboard, platform collects fees and owns losses,
// and the account only receives transfers (Recipient configuration) because the platform runs checkout.
async function ensureAccount(b, user) {
  if (b.accountId) return b.accountId;
  const acct = await stripe.v2.core.accounts.create({
    display_name: b.handle,
    contact_email: user.email,
    dashboard: 'express',
    identity: { country: 'us' },
    configuration: { recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } } },
    defaults: { responsibilities: { fees_collector: 'application', losses_collector: 'application' } },
    metadata: { chalkngold_handle: b.handle },
  });
  b.accountId = acct.id; save();
  return acct.id;
}

export async function refreshAccountStatus(accountId) {
  const acct = await stripe.v2.core.accounts.retrieve(accountId, { include: ['configuration.recipient', 'requirements'] });
  const b = Object.values(db().bettors).find((x) => x.accountId === accountId);
  const status = acct.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status || 'unknown';
  if (b) { b.transfersActive = status === 'active'; b.transfersStatus = status; save(); }
  return { status, requirements: acct.requirements?.entries?.length || 0 };
}

// Start (or resume) payout setup. Returns a Stripe-hosted onboarding link: ID, bank account and tax info.
bettors.post('/connect', requireUser, async (req, res) => {
  const b = bettorFor(req.user);
  const accountId = await ensureAccount(b, req.user);
  const link = await stripe.v2.core.accountLinks.create({
    account: accountId,
    use_case: {
      type: 'account_onboarding',
      account_onboarding: {
        configurations: ['recipient'],
        refresh_url: `${config.appUrl}/#/settings/payouts?refresh=1`,
        return_url: `${config.appUrl}/#/settings/payouts?done=1`,
      },
    },
  });
  res.json({ url: link.url });
});

bettors.get('/status', requireUser, async (req, res) => {
  const b = bettorFor(req.user);
  if (!b.accountId) return res.json({ onboarded: false, canTakeSubscribers: false, price: b.price || null });
  const s = await refreshAccountStatus(b.accountId);
  res.json({ onboarded: true, canTakeSubscribers: s.status === 'active', transfersStatus: s.status, openRequirements: s.requirements, price: b.price || null, pendingPrice: b.pendingPrice || null });
});

// Express dashboard: earnings, payouts, bank details. Make a fresh link every time it's opened.
bettors.post('/dashboard', requireUser, async (req, res) => {
  const b = bettorFor(req.user);
  if (!b.accountId) return res.status(400).json({ error: 'Set up payouts first.' });
  const link = await stripe.v2.core.accountLinks.create({
    account: b.accountId,
    use_case: { type: 'account_dashboard', account_dashboard: { refresh_url: `${config.appUrl}/#/settings/payouts` } },
  });
  res.json({ url: link.url });
});

// Set or change the monthly price (whole dollars, $5–$100).
// New subscribers pay the new price right away. Existing subscribers get 7 days' notice, then it applies at their next renewal.
bettors.post('/price', requireUser, async (req, res) => {
  const b = bettorFor(req.user);
  const dollars = Number(req.body?.price);
  if (!Number.isInteger(dollars) || dollars < 5 || dollars > 100) return res.status(400).json({ error: 'Price must be a whole dollar amount from $5 to $100.' });
  if (dollars === b.price) return res.json({ price: b.price });

  if (!b.productId) {
    // One Product per bettor, so receipts and the customer portal show the bettor's name.
    const product = await stripe.products.create({
      name: `${b.handle} on Chalk & Gold`,
      description: `Monthly access to ${b.handle}'s subscriber-only picks and chat`,
      tax_code: config.taxCode,
      metadata: { chalkngold_handle: b.handle },
    });
    b.productId = product.id;
  }
  const price = await stripe.prices.create({
    product: b.productId,
    currency: 'usd',
    unit_amount: dollars * 100,
    recurring: { interval: 'month' },
    tax_behavior: 'exclusive', // sales tax is added on top where it applies
    metadata: { chalkngold_handle: b.handle },
  });
  await stripe.products.update(b.productId, { default_price: price.id });

  const hasSubscribers = Object.values(db().subscriptions).some((s) => s.handle === b.handle && ['active', 'trialing', 'past_due'].includes(s.status));
  if (!b.priceId || !hasSubscribers) { b.priceId = price.id; b.price = dollars; delete b.pendingPrice; }
  else {
    b.pendingPrice = { priceId: price.id, price: dollars, effectiveAt: Date.now() + config.priceNoticeDays * 864e5 };
    b.newSubscriberPriceId = price.id; b.newSubscriberPrice = dollars;
    // TODO: email current subscribers about the change (the site already shows an in-app notice).
  }
  save();
  res.json({ price: b.price, pendingPrice: b.pendingPrice || null });
});

// Moves existing subscribers onto a pending price once the notice period is over.
// proration_behavior 'none' = no mid-month charge; the new price starts at each subscriber's next renewal.
export async function applyDuePriceChanges() {
  for (const b of Object.values(db().bettors)) {
    if (!b.pendingPrice || b.pendingPrice.effectiveAt > Date.now()) continue;
    for (const s of Object.values(db().subscriptions)) {
      if (s.handle !== b.handle || !['active', 'trialing', 'past_due'].includes(s.status)) continue;
      const sub = await stripe.subscriptions.retrieve(s.id);
      const item = sub.items.data[0];
      if (item.price.id === b.pendingPrice.priceId) continue;
      await stripe.subscriptions.update(s.id, { items: [{ id: item.id, price: b.pendingPrice.priceId }], proration_behavior: 'none' });
    }
    const old = b.priceId;
    b.priceId = b.pendingPrice.priceId; b.price = b.pendingPrice.price; delete b.pendingPrice; delete b.newSubscriberPriceId; delete b.newSubscriberPrice;
    save();
    if (old) await stripe.prices.update(old, { active: false });
  }
}

// Bettor leaves (or an admin removes them): cancel every subscription now and refund the unused days,
// as the Subscription & Refund Policy promises. The refund pulls back the bettor's transfer and our fee proportionally.
export async function closeBettor(handle, reason) {
  const b = db().bettors[handle];
  if (!b) return { refunded: 0, canceled: 0 };
  let refunded = 0, canceled = 0;
  for (const s of Object.values(db().subscriptions)) {
    if (s.handle !== handle || !['active', 'trialing', 'past_due'].includes(s.status)) continue;
    const sub = await stripe.subscriptions.retrieve(s.id, { expand: ['latest_invoice'] });
    const item = sub.items.data[0];
    const inv = sub.latest_invoice;
    const now = Math.floor(Date.now() / 1000);
    const total = item.current_period_end - item.current_period_start;
    const left = Math.max(0, item.current_period_end - now);
    if (inv && inv.status === 'paid' && inv.amount_paid > 0 && total > 0 && left > 0) {
      const payments = await stripe.invoicePayments.list({ invoice: inv.id, status: 'paid', limit: 1 });
      const pi = payments.data[0]?.payment?.payment_intent;
      const amount = Math.floor(inv.amount_paid * (left / total));
      if (pi && amount >= 50) {
        await stripe.refunds.create({
          payment_intent: typeof pi === 'string' ? pi : pi.id,
          amount,
          reverse_transfer: true,
          refund_application_fee: true,
          metadata: { reason: 'bettor_left', chalkngold_handle: handle },
        }, { idempotencyKey: `bettor-left-${s.id}` });
        refunded += amount;
      }
    }
    await stripe.subscriptions.cancel(s.id, { prorate: false });
    canceled += 1;
  }
  if (b.productId) await stripe.products.update(b.productId, { active: false });
  b.closed = true; b.closedReason = reason; save();
  flag('bettor_closed', { handle, reason, refunded, canceled });
  return { refunded, canceled };
}

bettors.post('/close', requireUser, async (req, res) => {
  const b = bettorFor(req.user);
  res.json(await closeBettor(b.handle, 'bettor_request'));
});
