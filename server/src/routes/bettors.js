// Bettor side: Stripe Connect onboarding (Accounts v2), payouts dashboard, monthly price, and leaving the platform.
import { Router } from 'express';
import { stripe } from '../stripe.js';
import { config } from '../config.js';
import { db, save, flag } from '../db.js';
import { requireUser } from '../auth.js';
import { sendMail, esc } from '../mailer.js';
import { checkText } from '../moderation.js';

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
// - New subscribers always pay the new price right away.
// - Price DROP: every current subscriber gets the lower price at their next renewal, no waiting, and an email.
// - Price RISE, mode 'all': current subscribers get an email and 7 days' notice; the new price starts at
//   their first renewal after the notice ends. They can cancel before then.
// - Price RISE, mode 'keep' (default): current subscribers keep their old price.
// Stripe Prices can't be edited, so each change creates a new Price. Archived prices keep billing existing subscriptions.
const LIVE = ['active', 'trialing', 'past_due'];
const DAY = 864e5;
const fmtDay = (ms) => new Date(ms).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago' });
const addMonth = (ms) => { const d = new Date(ms); d.setUTCMonth(d.getUTCMonth() + 1); return d.getTime(); };
const liveSubs = (handle) => Object.values(db().subscriptions).filter((s) => s.handle === handle && LIVE.includes(s.status) && !s.cancelAtPeriodEnd);

// The renewal on which a subscriber first pays the new price.
export function firstNewRenewal(sub, effectiveAt) {
  let d = sub.currentPeriodEnd || Date.now();
  while (d < effectiveAt) d = addMonth(d);
  return d;
}

// One email to one subscriber. `from` is what THEY pay today, which can differ from the bettor's list price.
async function notifySubscriber(b, s, to, effectiveAt, message) {
  const user = db().users[s.username];
  if (!user || !user.email) return 0;
  const from = Math.round((s.amount || 0) / 100);
  const drop = to < from;
  const when = fmtDay(firstNewRenewal(s, effectiveAt));
  const subject = drop ? `Good news: ${b.handle} lowered their price to $${to}/month` : `${b.handle} is changing their price to $${to}/month`;
  const lines = [
    `Hi ${user.username},`,
    drop
      ? `${b.handle} lowered their monthly price from $${from} to $${to}. You'll pay $${to} starting with your renewal on ${when}. You don't need to do anything.`
      : `${b.handle} is raising their monthly price from $${from} to $${to}. You'll keep paying $${from} until your renewal on ${when}. After that it's $${to} a month.`,
    message ? `Message from ${b.handle}: "${message}"` : '',
    drop ? '' : `Don't want the new price? Cancel any time before ${when} at ${config.appUrl}/#/subscriptions and you won't be charged again. You keep access until the end of the month you already paid for.`,
    'Chalk & Gold',
  ].filter(Boolean);
  try {
    await sendMail({ to: user.email, subject, text: lines.join('\n\n'), html: lines.map((l) => `<p>${esc(l)}</p>`).join('') });
    return 1;
  } catch (e) { flag('email_failed', { to: user.username, subject, error: e.message }); return 0; }
}

// Switch one subscription to another price with no mid-month charge or credit; it bills at the next renewal.
async function moveSub(s, priceId, dollars) {
  const sub = await stripe.subscriptions.retrieve(s.id);
  const item = sub.items.data[0];
  if (item.price.id !== priceId) {
    await stripe.subscriptions.update(s.id, { items: [{ id: item.id, price: priceId }], proration_behavior: 'none' }, { idempotencyKey: `price-move-${s.id}-${priceId}` });
  }
  s.priceId = priceId; s.amount = dollars * 100; save();
}

bettors.post('/price', requireUser, async (req, res) => {
  const b = bettorFor(req.user);
  const dollars = Number(req.body?.price);
  const mode = req.body?.mode === 'all' ? 'all' : 'keep';
  const message = String(req.body?.message || '').trim().slice(0, 200);
  if (!Number.isInteger(dollars) || dollars < 5 || dollars > 100) return res.status(400).json({ error: 'Price must be a whole dollar amount from $5 to $100.' });
  if (message && !checkText(message).ok) return res.status(400).json({ error: 'That message has words that aren’t allowed here.' });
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

  const oldPriceId = b.priceId;
  const superseded = b.pendingPrice && b.pendingPrice.priceId !== oldPriceId ? b.pendingPrice.priceId : null;
  const prevPrice = b.price;
  b.priceId = price.id; b.price = dollars; delete b.pendingPrice; // new subscribers pay the new price now
  (db().profiles[b.handle] || (db().profiles[b.handle] = {})).price = dollars;
  // Decide per subscriber, by what each one pays today.
  const subs = liveSubs(b.handle);
  const lower = subs.filter((s) => s.amount > dollars * 100);                       // a drop for them: apply now
  const higher = mode === 'all' ? subs.filter((s) => s.amount < dollars * 100) : []; // a raise for them: 7 days' notice
  const noticeEnds = Date.now() + config.priceNoticeDays * DAY;
  if (higher.length) b.pendingPrice = { priceId: price.id, price: dollars, effectiveAt: noticeEnds, message };
  // The in-app notice shown to subscribers (the email goes out below).
  if (lower.length || higher.length) db().notices[b.handle] = { from: prevPrice, to: dollars, effective: lower.length && !higher.length ? Date.now() : noticeEnds, message, drop: dollars < (prevPrice || 0), at: Date.now() };
  else delete db().notices[b.handle];
  save();
  // Archive replaced prices so no new checkout can use them. Subscriptions already on them keep billing.
  for (const id of [oldPriceId, superseded]) if (id && id !== price.id) await stripe.prices.update(id, { active: false });
  let notified = 0;
  for (const s of higher) notified += await notifySubscriber(b, s, dollars, noticeEnds, message);
  for (const s of lower) { notified += await notifySubscriber(b, s, dollars, Date.now(), message); await moveSub(s, price.id, dollars); }
  res.json({ price: b.price, pendingPrice: b.pendingPrice || null, notified, lowered: lower.length, noticeSent: higher.length });
});

// Hourly: once a raise's notice period is over, move the subscribers who were told about it.
// Only subscribers paying LESS than the new price move; anyone paying the same or more is left alone.
export async function applyDuePriceChanges() {
  for (const b of Object.values(db().bettors)) {
    const pend = b.pendingPrice;
    if (!pend || pend.effectiveAt > Date.now()) continue;
    for (const s of liveSubs(b.handle)) if (s.amount < pend.price * 100) await moveSub(s, pend.priceId, pend.price);
    delete b.pendingPrice; save();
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
