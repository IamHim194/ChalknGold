// The database: SQLite (built into Node 22), one file on the server's disk.
// Records are kept as JSON documents grouped into collections, cached in memory for fast reads, and every change
// is written to disk in a transaction. This is plenty for one server. If Chalk & Gold ever needs several servers
// running at once, move these collections to Postgres; the rest of the code only talks to this file.
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const DIR = new URL('../data/', import.meta.url);
const FILE = process.env.DB_PATH || new URL('chalkngold.db', DIR).pathname;
const LEGACY = new URL('db.json', DIR);

// Small collections: changed records are found by comparing with the last saved copy on save().
const SMALL = ['users', 'bettors', 'subscriptions', 'processedEvents', 'flags', 'profiles', 'pins', 'pinEmojis', 'notices', 'settings'];
// Growing collections: code calls put()/del() for each change, so save() never has to scan them.
const LARGE = ['sessions', 'tokens', 'slips', 'messages', 'reacts', 'reports', 'contacts', 'fails', 'games'];
const ALL = [...SMALL, ...LARGE];

let sql = null, data = null;
const last = new Map(); // "coll\u0000id" -> JSON last written

function open() {
  if (sql) return;
  if (FILE !== ':memory:' && !existsSync(DIR)) mkdirSync(DIR, { recursive: true });
  sql = new DatabaseSync(FILE);
  sql.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS docs (coll TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (coll, id)) WITHOUT ROWID;`);
}

function load() {
  open();
  data = Object.fromEntries(ALL.map((c) => [c, {}]));
  for (const row of sql.prepare('SELECT coll, id, json FROM docs').all()) {
    if (!data[row.coll]) data[row.coll] = {};
    data[row.coll][row.id] = JSON.parse(row.json);
    last.set(row.coll + '\u0000' + row.id, row.json);
  }
  // One-time move from the old data/db.json file.
  if (!Object.values(data).some((c) => Object.keys(c).length) && existsSync(LEGACY)) {
    const old = JSON.parse(readFileSync(LEGACY, 'utf8'));
    for (const c of ['users', 'bettors', 'subscriptions', 'processedEvents']) Object.assign(data[c], old[c] || {});
    (old.flags || []).forEach((f, i) => { data.flags['legacy' + i] = f; });
    save();
    renameSync(LEGACY, new URL('db.json.migrated', DIR));
  }
}

export function db() { if (!data) load(); return data; }

function write(stmts) {
  sql.exec('BEGIN');
  try { stmts(); sql.exec('COMMIT'); } catch (e) { sql.exec('ROLLBACK'); throw e; }
}

// Writes every changed record in the small collections.
export function save() {
  db();
  const up = sql.prepare('INSERT INTO docs (coll, id, json) VALUES (?, ?, ?) ON CONFLICT (coll, id) DO UPDATE SET json = excluded.json');
  const rm = sql.prepare('DELETE FROM docs WHERE coll = ? AND id = ?');
  write(() => {
    for (const c of SMALL) {
      const seen = new Set();
      for (const [id, doc] of Object.entries(data[c])) {
        const k = c + '\u0000' + id, j = JSON.stringify(doc);
        seen.add(k);
        if (last.get(k) !== j) { up.run(c, id, j); last.set(k, j); }
      }
      for (const k of [...last.keys()]) if (k.startsWith(c + '\u0000') && !seen.has(k)) { rm.run(c, k.slice(c.length + 1)); last.delete(k); }
    }
  });
}

// Saves one record of any collection right away.
export function put(coll, id, doc) {
  db(); data[coll][id] = doc;
  const j = JSON.stringify(doc);
  sql.prepare('INSERT INTO docs (coll, id, json) VALUES (?, ?, ?) ON CONFLICT (coll, id) DO UPDATE SET json = excluded.json').run(coll, id, j);
  last.set(coll + '\u0000' + id, j);
  return doc;
}
export function del(coll, id) {
  db(); delete data[coll][id];
  sql.prepare('DELETE FROM docs WHERE coll = ? AND id = ?').run(coll, id);
  last.delete(coll + '\u0000' + id);
}

// Copies the whole database into one new file (a consistent snapshot, safe while the server runs).
export const dbFile = () => FILE;
export function snapshotTo(path) { db(); sql.prepare('VACUUM INTO ?').run(path); }

export function reset() {
  db(); sql.exec('DELETE FROM docs'); last.clear();
  for (const c of ALL) data[c] = {};
}

export const newId = (prefix) => prefix + Date.now().toString(36) + randomBytes(4).toString('hex');

// users: { [username]: { username, email, passHash, role, birthday, state, verify, emailVerified, strikes, banned, rg,
//          idVerified, idState, lastLocation: { state, at }, customerId, created } }
// bettors: { [handle]: { handle, accountId, productId, priceId, price, pendingPrice, transfersActive, closed } }
// subscriptions: { [subId]: { id, username, handle, customerId, status, priceId, amount, currentPeriodEnd, cancelAtPeriodEnd } }
export const findBettorByProduct = (productId) => Object.values(db().bettors).find((b) => b.productId === productId) || null;
export const findBettorByAccount = (accountId) => Object.values(db().bettors).find((b) => b.accountId === accountId) || null;
export const findUserByCustomer = (customerId) => Object.values(db().users).find((u) => u.customerId === customerId) || null;
export const findUser = (nameOrEmail) => {
  const n = String(nameOrEmail || '').toLowerCase();
  return Object.values(db().users).find((u) => u.username.toLowerCase() === n || (u.email || '').toLowerCase() === n) || null;
};
export function flag(kind, detail) { const id = newId('f'); db().flags[id] = { id, kind, detail, at: Date.now() }; save(); }
