// Founding Bettors: the first 25 bettors get a permanent, numbered gold badge (#1, #2, ...).
// Numbers are given in the order accounts become bettors and never change. Admins can give the badge by hand
// (those don't use up one of the 25 spots) or take it away (that spot opens up again, and the account won't get it back automatically).
import { db, save } from './db.js';

export const FOUNDING_LIMIT = Math.max(0, Number(process.env.FOUNDING_LIMIT ?? 25));

const holders = () => Object.values(db().users).filter((u) => u.founding > 0);
const nextNumber = () => holders().reduce((m, u) => Math.max(m, u.founding), 0) + 1;
export const foundingLeft = () => Math.max(0, FOUNDING_LIMIT - holders().filter((u) => !u.foundingManual).length);

// Gives the next number to a new bettor while spots are left. The caller saves.
export function claimFounding(u) {
  if (!u || u.role !== 'bettor' || u.test || u.founding > 0 || u.foundingRevoked || foundingLeft() <= 0) return false;
  u.founding = nextNumber(); u.foundingAt = Date.now();
  return true;
}

// For bettors who joined before the badge existed: in the order they became bettors.
export function backfillFounding() {
  const waiting = Object.values(db().users).filter((u) => u.role === 'bettor' && !u.test && !(u.founding > 0) && !u.foundingRevoked)
    .sort((a, b) => (a.bettorAt || a.created) - (b.bettorAt || b.created));
  let changed = false;
  for (const u of waiting) if (claimFounding(u)) changed = true;
  if (changed) save();
  return changed;
}

export function setFounding(u, on) {
  if (on) {
    if (!(u.founding > 0)) { u.founding = nextNumber(); u.foundingAt = Date.now(); u.foundingManual = true; }
    delete u.foundingRevoked;
  } else {
    u.founding = 0; u.foundingRevoked = true; delete u.foundingManual;
  }
  save();
}
