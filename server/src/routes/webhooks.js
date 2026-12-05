// Webhooks are the source of truth for payments. The success page only says "thanks"; access is granted here.
import express, { Router } from 'express';
import { stripe } from '../stripe.js';
import { config } from '../config.js';
import { db, save, flag, findBettorByProduct, findUserByCustomer } from '../db.js';
import { refreshAccountStatus } from './bettors.js';
import { sendMail, esc } from '../mailer.js';

export const webhooks = Router();
const raw = express.raw({ type: 'application/json' });

// Resolve through Stripe objects (subscription -> price -> product -> bettor), not metadata.
async function syncSubscription(subOrId) {
  const sub = typeof subOrId === 'string' ? await stripe.subscriptions.retrieve(subOrId) : subOrId;
  const item = sub.items.data[0];
  const productId = typeof item.price.product === 'string' ? item.price.product : item.price.product.id;
  const bettor = findBettorByProduct(productId);
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
  const user = findUserByCustomer(customerId);
  if (!bettor || !user) { flag('unmatched_subscription', { sub: sub.id, productId, customerId }); return null; }
  const rec = db().subscriptions[sub.id] = {
    id: sub.id, username: user.username, handle: bettor.handle, customerId,
    status: sub.status, priceId: item.price.id, amount: item.price.unit_amount,
    currentPeriodEnd: item.current_period_end * 1000, cancelAtPeriodEnd: !!sub.cancel_at_period_end,
  };
  if (sub.trial_end) { rec.trialEnd = sub.trial_end * 1000; if (!user.trialUsed) user.trialUsed = sub.id; }
  save();
  return rec;
}

const subscriptionOf = (invoice) => { const s = invoice.parent?.subscription_details?.subscription; return !s ? null : typeof s === 'string' ? s : s.id; };

// Email before a free week turns into a paid subscription, with the date, price and how to cancel.
async function trialReminder(sub) {
  const rec = await syncSubscription(sub);
  const user = rec && db().users[rec.username];
  if (!user || !user.email || user.email.endsWith('.invalid') || sub.status !== 'trialing' || sub.cancel_at_period_end) return;
  const when = new Date(sub.trial_end * 1000).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'America/Chicago' });
  const price = '$' + (rec.amount / 100).toFixed(2);
  const link = `${config.appUrl}/#/subscriptions`;
  await sendMail({ to: user.email, subject: `Your free week with ${rec.handle} ends ${when}`,
    text: `Hi ${user.username},\n\nYour free week with ${rec.handle} ends on ${when}. After that you'll be charged ${price} a month until you cancel.\n\nTo keep it, do nothing. To cancel before you're charged: ${link}\n\nChalk & Gold`,
    html: `<p>Hi ${esc(user.username)},</p><p>Your free week with <b>${esc(rec.handle)}</b> ends on <b>${esc(when)}</b>. After that you'll be charged <b>${price} a month</b> until you cancel.</p><p>To keep it, do nothing. <a href="${esc(link)}">Cancel before you're charged</a></p><p>Chalk &amp; Gold</p>` });
}

async function handle(event) {
  const o = event.data.object;
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      if (o.mode === 'subscription' && o.subscription && (o.payment_status === 'paid' || o.payment_status === 'no_payment_required')) await syncSubscription(o.subscription);
      break;
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      await syncSubscription(o);
      break;
    case 'customer.subscription.trial_will_end': // Stripe sends this 3 days before a free week ends
      await trialReminder(o);
      break;
    case 'invoice.paid':
      if (subscriptionOf(o)) await syncSubscription(subscriptionOf(o));
      break;
    case 'invoice.payment_failed':
      if (subscriptionOf(o)) await syncSubscription(subscriptionOf(o)); // status becomes past_due; Stripe retries automatically
      flag('payment_failed', { invoice: o.id, customer: o.customer });
      break;
    case 'charge.dispute.created':
      flag('dispute', { dispute: o.id, charge: o.charge, amount: o.amount, reason: o.reason }); // respond in the Dashboard with ID + location records
      break;
    case 'charge.refunded':
      flag('refund', { charge: o.id, amount_refunded: o.amount_refunded });
      break;
    case 'radar.early_fraud_warning.created':
      flag('early_fraud_warning', { warning: o.id, charge: o.charge }); // consider refunding before it becomes a dispute
      break;
    default:
      break;
  }
}

// Classic (snapshot) events: payments, subscriptions, invoices, disputes.
webhooks.post('/stripe', raw, async (req, res) => {
  let event;
  try { event = stripe.webhooks.constructEvent(req.body, req.get('stripe-signature'), config.webhookSecret); }
  catch (e) { return res.status(400).send(`Webhook signature check failed: ${e.message}`); }
  if (db().processedEvents[event.id]) return res.json({ received: true, duplicate: true });
  try { await handle(event); }
  catch (e) { console.error('webhook error', event.type, e.message); return res.status(500).send('retry later'); }
  db().processedEvents[event.id] = Date.now(); save();
  res.json({ received: true });
});

// v2 "thin" events for connected accounts (onboarding finished, capability turned on/off, new requirements).
webhooks.post('/stripe-accounts', raw, async (req, res) => {
  let note;
  try { note = stripe.parseEventNotification(req.body, req.get('stripe-signature'), config.thinWebhookSecret); }
  catch (e) { return res.status(400).send(`Webhook signature check failed: ${e.message}`); }
  try {
    if (note.type.startsWith('v2.core.account') && note.related_object?.id) await refreshAccountStatus(note.related_object.id);
  } catch (e) { console.error('thin webhook error', note.type, e.message); return res.status(500).send('retry later'); }
  res.json({ received: true });
});
