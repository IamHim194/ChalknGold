// Tiny JSON-file store so the server runs with zero setup.
// Replace with a real database (Postgres, etc.) before launch: this is not safe for multiple server instances.
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';

const DIR = new URL('../data/', import.meta.url);
const FILE = new URL('db.json', DIR);
const empty = () => ({ users: {}, bettors: {}, subscriptions: {}, flags: [], processedEvents: {} });

let data = null;
export function db() {
  if (!data) data = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : empty();
  return data;
}
export function save() {
  if (!existsSync(DIR)) mkdirSync(DIR, { recursive: true });
  const tmp = new URL('db.json.tmp', DIR);
  writeFileSync(tmp, JSON.stringify(data, null, 2));
  renameSync(tmp, FILE);
}
export function reset() { data = empty(); save(); }

// users: { [username]: { username, email, role, idVerified, idState, birthdayOk, lastLocation: { state, at }, customerId } }
// bettors: { [handle]: { handle, accountId, productId, priceId, price, pendingPrice: { priceId, price, effectiveAt }, transfersActive, closed } }
// subscriptions: { [subId]: { id, username, handle, customerId, status, priceId, currentPeriodEnd, cancelAtPeriodEnd } }
export const findBettorByProduct = (productId) => Object.values(db().bettors).find((b) => b.productId === productId) || null;
export const findBettorByAccount = (accountId) => Object.values(db().bettors).find((b) => b.accountId === accountId) || null;
export const findUserByCustomer = (customerId) => Object.values(db().users).find((u) => u.customerId === customerId) || null;
export function flag(kind, detail) { db().flags.push({ kind, detail, at: Date.now() }); save(); }
