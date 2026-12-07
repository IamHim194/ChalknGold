// Logins: scrypt password hashes, and a random session token in an httpOnly cookie (the server keeps only its hash).
// Development builds also accept an `X-Demo-User` header so tests and the payment demo can run without a password.
// Production never accepts that header.
import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.js';
import { db, save, put, del } from './db.js';

const scryptAsync = promisify(scrypt);
const COOKIE = 'cng_sid';
const SESSION_DAYS = 30;
const sha = (s) => createHash('sha256').update(s).digest('hex');

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password.normalize('NFKC'), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
export async function checkPasswordHash(password, stored) {
  const [kind, salt, key] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !key) { await scryptAsync('x', 'decoy-salt', 64); return false; } // same timing either way
  const want = Buffer.from(key, 'base64');
  const got = await scryptAsync(password.normalize('NFKC'), Buffer.from(salt, 'base64'), want.length, { N: 16384, r: 8, p: 1 });
  return timingSafeEqual(got, want);
}

const cookieOpts = () => `Path=/; HttpOnly; SameSite=Lax${config.production ? '; Secure' : ''}`;

export function startSession(res, user, req) {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  put('sessions', sha(token), { username: user.username, created: now, expires: now + SESSION_DAYS * 864e5, ua: String(req?.get?.('User-Agent') || '').slice(0, 120) });
  res.append('Set-Cookie', `${COOKIE}=${token}; Max-Age=${SESSION_DAYS * 86400}; ${cookieOpts()}`);
}
export function endSession(req, res) {
  const t = readCookie(req);
  if (t) del('sessions', sha(t));
  res.append('Set-Cookie', `${COOKIE}=; Max-Age=0; ${cookieOpts()}`);
}
// Signs a user out everywhere (password reset, ban, break, self-exclusion).
export function endAllSessions(username) {
  for (const [id, s] of Object.entries(db().sessions)) if (s.username === username) del('sessions', id);
}

function readCookie(req) {
  const m = String(req.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return m ? m[1] : null;
}

export function currentUser(req) {
  const t = readCookie(req);
  if (t) {
    const s = db().sessions[sha(t)];
    if (s && s.expires > Date.now()) {
      const u = db().users[s.username];
      if (u && !u.banned) return u;
    } else if (s) del('sessions', sha(t));
  }
  if (config.production) return null;
  // Development / tests only.
  const name = req.get('X-Demo-User');
  if (!name || !/^[A-Za-z][A-Za-z0-9._]{2,19}$/.test(name)) return null;
  const users = db().users;
  if (!users[name]) {
    users[name] = { username: name, email: `${name.toLowerCase()}@demo.chalkngold.test`, role: req.get('X-Demo-Role') === 'bettor' ? 'bettor' : 'fan', verify: 'none', strikes: 0, banned: false, created: Date.now() };
    save();
  }
  return users[name];
}

export function requireUser(req, res, next) {
  const u = currentUser(req);
  if (!u) return res.status(401).json({ error: 'Log in first.' });
  req.user = u; next();
}
// Admin powers: an 'admin' account, or a bettor account with the admin flag (the site owner can post picks too).
export const isAdminUser = (u) => !!u && (u.role === 'admin' || u.admin === true);
export function requireAdmin(req, res, next) {
  requireUser(req, res, () => (isAdminUser(req.user) ? next() : res.status(403).json({ error: 'Admins only.' })));
}

// One-time tokens for email confirmation and password reset. Only the hash is stored.
export function makeToken(kind, username, hours) {
  const token = randomBytes(32).toString('base64url');
  put('tokens', sha(token), { kind, username, expires: Date.now() + hours * 3600e3 });
  return token;
}
export function peekToken(kind, token) {
  const t = db().tokens[sha(String(token || ''))];
  return t && t.kind === kind && t.expires >= Date.now() ? db().users[t.username] || null : null;
}
export function useToken(kind, token) {
  const id = sha(String(token || ''));
  const t = db().tokens[id];
  if (!t || t.kind !== kind || t.expires < Date.now()) return null;
  del('tokens', id);
  return db().users[t.username] || null;
}
