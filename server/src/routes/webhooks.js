// Webhooks are the source of truth for payments. The success page only says "thanks"; access is granted here.
import express, { Router } from 'express';
import { stripe } from '../stripe.js';
import { config } from '../config.js';
import { db, save, flag, findBettorByProduct, findUserByCustomer } from '../db.js';
import { refreshAccountStatus } from './bettors.js';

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
  save();
  return rec;
}

const subscriptionOf = (invoice) => { const s = invoice.parent?.subscription_details?.subscription; return !s ? null : typeof s === 'string' ? s : s.id; };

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
