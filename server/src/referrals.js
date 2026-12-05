// Invite a friend: everyone has an invite link (chalkngold.com/?ref=Name). A friend who signs up through it
// gets their first subscription free for a week (a Stripe trial). Nobody is charged that week, so the bettor and
// Chalk & Gold both earn nothing for it; the card is collected up front and billing starts after the week.
// One free week per account, only on the first subscription it ever starts.
import { db, findUser } from './db.js';

export const TRIAL_DAYS = Math.max(0, Number(process.env.REFERRAL_TRIAL_DAYS ?? 7));
const PAID = ['active', 'past_due'];

// Who a sign-up's ?ref= points to: an existing, non-banned account that isn't the new user.
export function inviterFor(ref, newUsername) {
  const r = String(ref || '').trim().replace(/^@/, '');
  if (!r || r.length > 40) return null;
  const u = findUser(r);
  if (!u || u.banned || u.username.toLowerCase() === String(newUsername).toLowerCase()) return null;
  return u;
}

export function trialEligible(u) {
  if (!u || !u.referredBy || u.trialUsed || TRIAL_DAYS <= 0) return false;
  return !Object.values(db().subscriptions).some((s) => s.username === u.username);
}

export function inviteStats(u) {
  const friends = Object.values(db().users).filter((x) => x.referredBy === u.username && !x.banned);
  const subs = Object.values(db().subscriptions);
  const status = (f) => subs.filter((s) => s.username === f.username).map((s) => s.status);
  return {
    joined: friends.length,
    trying: friends.filter((f) => { const st = status(f); return st.includes('trialing') && !st.some((x) => PAID.includes(x)); }).length,
    paying: friends.filter((f) => status(f).some((x) => PAID.includes(x))).length,
    trialDays: TRIAL_DAYS,
  };
}
