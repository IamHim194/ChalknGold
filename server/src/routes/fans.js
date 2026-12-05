// Fan side: Checkout for a monthly subscription to one bettor, the Customer Portal, and the fan's subscription list.
import { Router } from 'express';
import { randomInt } from 'node:crypto';
import { stripe } from '../stripe.js';
import { config } from '../config.js';
import { db, save } from '../db.js';
import { requireUser } from '../auth.js';
import { rgLimit } from './content.js';
import { trialEligible, TRIAL_DAYS } from '../referrals.js';

export const fans = Router();

const LIVE = ['active', 'trialing', 'past_due'];
const tag = () => 'cng_sub_' + Array.from({ length: 8 }, () => String.fromCharCode(97 + randomInt(26))).join('');

async function ensureCustomer(user) {
  if (user.customerId) return user.customerId;
  const c = await stripe.customers.create({ email: user.email, metadata: { chalkngold_user: user.username } }, { idempotencyKey: `customer-${user.username}` });
  user.customerId = c.id; save();
  return c.id;
}

// The plan's rules, enforced on the server: ID verified, and a device location check in the last 10 minutes.
// These flags are written by the ID and location vendors' webhooks (see README). Never trust the browser for them.
function eligibility(user) {
  if (!user.idVerified) return 'Verify your ID before subscribing.';
  const loc = user.lastLocation;
  if (!loc || Date.now() - loc.at > config.locationCheckMaxAgeMs) return 'Confirm your location before paying.';
  if (user.rgBlockedUntil && user.rgBlockedUntil > Date.now()) return 'Your account is on a break or self-excluded.';
  return null;
}

fans.post('/checkout', requireUser, async (req, res) => {
  const handle = String(req.body?.handle || '');
  const b = db().bettors[handle];
  if (!b || b.closed || !b.priceId) return res.status(404).json({ error: 'That bettor is not taking subscribers.' });
  if (!b.transfersActive) return res.status(409).json({ error: `${handle} hasn't finished payout setup yet.` });
  if (req.user.username === handle) return res.status(400).json({ error: "You can't subscribe to yourself." });
  const blocked = eligibility(req.user);
  if (blocked) return res.status(403).json({ error: blocked });
  if (Object.values(db().subscriptions).some((s) => s.username === req.user.username && s.handle === handle && LIVE.includes(s.status))) {
    return res.status(409).json({ error: `You're already subscribed to ${handle}.` });
  }
  // Spending limit from the Responsible Gaming page
  if (rgLimit(req.user)) {
    const spend = Object.values(db().subscriptions).filter((s) => s.username === req.user.username && LIVE.includes(s.status)).reduce((t, s) => t + (s.amount || 0), 0);
    if (spend + b.price * 100 > req.user.monthlyLimit * 100) return res.status(403).json({ error: 'This would go over your monthly limit.' });
  }

  const customer = await ensureCustomer(req.user);
  const trial = trialEligible(req.user); // invited friend: first week free
  const session = await stripe.checkout.sessions.create({
    ui_mode: 'hosted_page', // Stripe-hosted page (SDK 21+ name; older SDKs use 'hosted')
    mode: 'subscription',
    customer,
    customer_update: { address: 'auto', name: 'auto' },
    line_items: [{ price: b.priceId, quantity: 1 }],
    subscription_data: {
      application_fee_percent: config.feePercent, // we keep 20%, the bettor gets the rest
      transfer_data: { destination: b.accountId },  // destination charge: Chalk & Gold is the seller of record
      metadata: { chalkngold_handle: handle, chalkngold_user: req.user.username, ...(trial ? { chalkngold_trial: 'referral' } : {}) },
      ...(trial ? { trial_period_days: TRIAL_DAYS, trial_settings: { end_behavior: { missing_payment_method: 'cancel' } } } : {}),
    },
    // Settings from Checkout Studio:
    billing_address_collection: 'auto',
    phone_number_collection: { enabled: false },
    automatic_tax: { enabled: false }, // sales tax off (set in Checkout Studio); see STRIPE_INTEGRATION_TODO.md
    allow_promotion_codes: false,
    payment_method_collection: 'always',
    submit_type: 'auto',
    saved_payment_method_options: { payment_method_save: 'enabled' },
    integration_identifier: 'hosted_web_0002',
    origin_context: 'web',
    client_reference_id: req.user.username,
    success_url: `${config.appUrl}/#/u/${encodeURIComponent(handle)}?subscribed=1&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${config.appUrl}/#/u/${encodeURIComponent(handle)}/subscribe`,
  });
  res.json({ url: session.url });
});

// Unsubscribe from the site: stops renewal, access lasts until the end of the paid month (per the Subscription Policy).
fans.post('/cancel', requireUser, async (req, res) => {
  const handle = String(req.body?.handle || '');
  const subs = Object.values(db().subscriptions).filter((s) => s.username === req.user.username && s.handle === handle && LIVE.includes(s.status) && !s.cancelAtPeriodEnd);
  if (!subs.length) return res.status(404).json({ error: `You don't have an active subscription to ${handle}.` });
  for (const s of subs) {
    await stripe.subscriptions.update(s.id, { cancel_at_period_end: true });
    s.cancelAtPeriodEnd = true;
  }
  save();
  res.json({ ok: true, accessUntil: Math.max(...subs.map((s) => s.currentPeriodEnd || 0)) });
});

// Stripe-hosted page where fans cancel, update their card, and see receipts.
fans.post('/portal', requireUser, async (req, res) => {
  if (!req.user.customerId) return res.status(400).json({ error: 'No subscriptions yet.' });
  const portal = await stripe.billingPortal.sessions.create({ customer: req.user.customerId, return_url: `${config.appUrl}/#/subscriptions` });
  res.json({ url: portal.url });
});

fans.get('/subscriptions', requireUser, (req, res) => {
  res.json(Object.values(db().subscriptions).filter((s) => s.username === req.user.username).map(({ id, handle, status, currentPeriodEnd, cancelAtPeriodEnd, amount }) => ({ id, handle, status, currentPeriodEnd, cancelAtPeriodEnd, amount })));
});
