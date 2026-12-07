// Accounts: sign up, log in, log out, email confirmation, password reset, and the few settings a user may change.
import { claimFounding } from '../founding.js';
import { Router } from 'express';
import { config } from '../config.js';
import { db, save, put, del, findUser } from '../db.js';
import { hashPassword, checkPasswordHash, startSession, endSession, endAllSessions, requireUser, currentUser, makeToken, useToken, peekToken } from '../auth.js';
import { checkUsername, checkPassword, ageFrom, stateByCode, minAge } from '../moderation.js';
import { sendMail } from '../mailer.js';
import { checkKey } from '../alerts.js';
import { publicKey, cleanSub, MAX_DEVICES } from '../push.js';
import { inviterFor, trialEligible, inviteStats, TRIAL_DAYS } from '../referrals.js';
import { randomBytes, randomInt, createHash, timingSafeEqual } from 'node:crypto';

export const accounts = Router();
export const TERMS_VERSION = '2026-12-02';
const EMAIL_RE = /^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$/;

// What the browser is allowed to know about the logged-in user.
export function publicMe(u) {
  if (!u) return null;
  const { username, email, role, birthday, state, verify, emailVerified, strikes, created, termsVersion, rg, books, lastLoc, idState, verifiedAt, seenAt } = u;
  return { admin: u.role === 'admin' || u.admin === true, refTrial: trialEligible(u) ? TRIAL_DAYS : 0, referredBy: u.referredBy || null, pushDevices: (u.pushSubs || []).length, twoFactor: !!u.twoFactor, alertsOff: !!u.alertsOff, alertMute: u.alertMute || [], notifyFree: u.notifyFree || [], follows: followsOf(u), username, email, role, birthday, state, verify: verify || 'none', emailVerified: !!emailVerified, strikes: strikes || 0, banned: false, created, termsVersion, rg: rg || {}, books: books || [], lastLoc, idState, verifiedAt, seenAt };
}

// Break / self-exclusion message (same wording as the site).
export function rgBlock(u) {
  const r = u && u.rg; if (!r || !r.until || r.until <= Date.now()) return '';
  const when = new Date(r.until).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  return r.kind === 'exclude' ? `This account is self-excluded until ${when}. For help, call 1-800-GAMBLER.` : `You’re taking a break until ${when}. See you then.`;
}

// Login attempts: 5 wrong passwords locks that name for 3 minutes; 30 attempts from one address per 10 minutes.
const ipHits = new Map();
function ipLimited(ip) {
  const now = Date.now(), h = (ipHits.get(ip) || []).filter((t) => t > now - 10 * 60e3);
  h.push(now); ipHits.set(ip, h);
  return h.length > 30;
}

function sendConfirmEmail(u) {
  const token = makeToken('confirm', u.username, 48);
  const link = `${config.apiUrl}/api/auth/confirm?token=${token}`;
  return sendMail({ to: u.email, subject: 'Confirm your Chalk & Gold email',
    text: `Hi ${u.username},\n\nConfirm your email so you can get receipts, price-change notices and password resets:\n${link}\n\nThis link works for 48 hours. If you didn't sign up, ignore this email.\n\nChalk & Gold`,
  }).catch((e) => console.error('confirm email failed', e.message));
}

accounts.post('/auth/signup', async (req, res) => {
  const b = req.body || {};
  const username = String(b.username || '').trim(), email = String(b.email || '').trim(), password = String(b.password || '');
  const role = b.role === 'bettor' ? 'bettor' : 'fan', state = String(b.state || ''), birthday = String(b.birthday || '');
  if (!b.terms) return res.status(400).json({ error: 'Please agree to the Terms to continue.' });
  const taken = (lower) => !!findUser(lower);
  const nameCheck = checkUsername(username, taken);
  if (!nameCheck.ok) return res.status(400).json({ error: nameCheck.msg || 'Choose a different username.' });
  if (!EMAIL_RE.test(email) || email.length > 200) return res.status(400).json({ error: 'Enter a real email address.' });
  if (!checkPassword(password, username).ok) return res.status(400).json({ error: 'Use 8+ characters with a letter and a number (not a common password).' });
  if (!stateByCode(state)) return res.status(400).json({ error: 'Choose the state you live in.' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday) || ageFrom(birthday) < minAge(state)) return res.status(400).json({ error: `You must be ${minAge(state)}+ to join from there.` });

  const passHash = await hashPassword(password);
  // Check again after the await: another sign-up could have taken the name meanwhile. Nothing below awaits.
  if (findUser(username)) return res.status(409).json({ error: 'That name is taken' });
  if (findUser(email)) return res.status(409).json({ error: 'That email already has an account. Try logging in.' });
  const u = { username, email, passHash, role, birthday, state, verify: 'none', emailVerified: false, strikes: 0, banned: false, created: Date.now(), termsVersion: TERMS_VERSION, termsAt: Date.now() };
  const inviter = inviterFor(b.ref, username);
  if (inviter) { u.referredBy = inviter.username; u.referredAt = Date.now(); }
  db().users[username] = u;
  if (role === 'bettor') { db().profiles[username] = { bio: '', sports: [], price: 10 }; u.bettorAt = Date.now(); claimFounding(u); }
  save();
  startSession(res, u, req);
  sendConfirmEmail(u);
  res.json({ me: publicMe(u) });
});

accounts.post('/auth/login', async (req, res) => {
  const name = String(req.body?.name || '').trim(), password = String(req.body?.password || '');
  if (ipLimited(req.ip)) return res.status(429).json({ error: 'Too many tries. Wait a few minutes and try again.' });
  const key = name.toLowerCase().slice(0, 200);
  const f = db().fails[key] || { n: 0, until: 0 };
  if (f.until > Date.now()) return res.status(429).json({ error: 'Too many tries. Wait a few minutes and try again.' });
  const u = findUser(name);
  const ok = await checkPasswordHash(password, u && u.passHash);
  if (!ok) {
    f.n += 1; if (f.n >= 5) { f.until = Date.now() + 3 * 60e3; f.n = 0; }
    put('fails', key, f);
    return res.status(401).json({ error: 'That username or password is wrong.' });
  }
  if (u.banned) return res.status(403).json({ error: 'This account has been suspended.' });
  const rg = rgBlock(u); if (rg) return res.status(403).json({ error: rg });
  if (db().fails[key]) del('fails', key);
  if (u.twoFactor) return res.json(await sendLoginCode(u));
  startSession(res, u, req);
  res.json({ me: publicMe(u) });
});

// ---------- phone notifications (web push) ----------
accounts.get('/push/key', (req, res) => res.json({ key: publicKey() }));
accounts.post('/me/push', requireUser, (req, res) => {
  const u = req.user, sub = cleanSub(req.body?.subscription);
  if (!sub) return res.status(400).json({ error: 'Your browser didn’t give a valid notification subscription. Try again.' });
  u.pushSubs = [sub, ...(u.pushSubs || []).filter((x) => x.endpoint !== sub.endpoint)].slice(0, MAX_DEVICES);
  save(); res.json({ me: publicMe(u) });
});
accounts.post('/me/push/off', requireUser, (req, res) => {
  const u = req.user, endpoint = String(req.body?.endpoint || '');
  u.pushSubs = endpoint ? (u.pushSubs || []).filter((x) => x.endpoint !== endpoint) : [];
  save(); res.json({ me: publicMe(u) });
});

// ---------- invite a friend ----------
accounts.get('/me/invites', requireUser, (req, res) => res.json(inviteStats(req.user)));

// ---------- two-step login ----------
// When it's on, the password alone isn't enough: a 6-digit code goes to the account's email and has to be typed in
// within 10 minutes (5 tries). Codes are kept in memory only, hashed.
const loginCodes = new Map(); // ticket -> { username, hash, expires, tries }
const hashCode = (c) => createHash('sha256').update(String(c)).digest();
const maskEmail = (e) => String(e || '').replace(/^(.)[^@]*(@.*)$/, (m, a, b) => a + '•••' + b);
async function sendLoginCode(u) {
  for (const [t, c] of loginCodes) if (c.expires < Date.now()) loginCodes.delete(t);
  const code = String(randomInt(0, 1e6)).padStart(6, '0'), ticket = randomBytes(24).toString('base64url');
  loginCodes.set(ticket, { username: u.username, hash: hashCode(code), expires: Date.now() + 10 * 60e3, tries: 0 });
  await sendMail({ to: u.email, subject: `${code} is your Chalk & Gold login code`,
    text: `Hi ${u.username},\n\nYour login code is ${code}\n\nIt works for 10 minutes. If you didn't just try to log in, someone has your password: reset it now from the login page.\n\nChalk & Gold` })
    .catch((e) => console.error('login code email failed', e.message));
  return { twoFactor: true, ticket, email: maskEmail(u.email) };
}
accounts.post('/auth/login/code', (req, res) => {
  const ticket = String(req.body?.ticket || ''), code = String(req.body?.code || '').replace(/\D/g, '');
  const c = loginCodes.get(ticket);
  if (!c || c.expires < Date.now()) { loginCodes.delete(ticket); return res.status(400).json({ error: 'This code expired. Log in again for a new one.' }); }
  if (++c.tries > 5) { loginCodes.delete(ticket); return res.status(429).json({ error: 'Too many wrong codes. Log in again for a new one.' }); }
  if (code.length !== 6 || !timingSafeEqual(hashCode(code), c.hash)) return res.status(400).json({ error: 'That code isn’t right. Check the newest email from Chalk & Gold.' });
  loginCodes.delete(ticket);
  const u = db().users[c.username];
  if (!u || u.banned) return res.status(403).json({ error: 'This account has been suspended.' });
  startSession(res, u, req);
  res.json({ me: publicMe(u) });
});
accounts.post('/me/2fa', requireUser, async (req, res) => {
  const u = req.user, on = !!req.body?.on;
  if (!(await checkPasswordHash(String(req.body?.password || ''), u.passHash))) return res.status(400).json({ error: 'That password is wrong.' });
  if (on && (!u.emailVerified || /\.invalid$/i.test(u.email || ''))) return res.status(400).json({ error: 'Confirm your email first. Login codes are sent there.' });
  u.twoFactor = on; save();
  res.json({ me: publicMe(u) });
});

accounts.post('/auth/logout', (req, res) => { endSession(req, res); res.json({ ok: true }); });

accounts.get('/auth/confirm', (req, res) => {
  const u = useToken('confirm', req.query.token);
  if (u) { u.emailVerified = true; save(); }
  res.redirect(303, `${config.appUrl}/#/?email=${u ? 'confirmed' : 'expired'}`);
});
accounts.post('/auth/resend-confirm', requireUser, async (req, res) => {
  if (!req.user.emailVerified) await sendConfirmEmail(req.user);
  res.json({ ok: true });
});

// Always answers the same way, so nobody can use it to find out which emails have accounts.
accounts.post('/auth/forgot', async (req, res) => {
  const email = String(req.body?.email || '').trim();
  if (ipLimited(req.ip)) return res.status(429).json({ error: 'Too many tries. Wait a few minutes and try again.' });
  const u = EMAIL_RE.test(email) ? findUser(email) : null;
  if (u && u.email.toLowerCase() === email.toLowerCase()) {
    const token = makeToken('reset', u.username, 1);
    await sendMail({ to: u.email, subject: 'Reset your Chalk & Gold password',
      text: `Hi ${u.username},\n\nSomeone (hopefully you) asked to reset your password. Choose a new one here:\n${config.appUrl}/#/reset?token=${token}\n\nThis link works for 1 hour. If you didn't ask, ignore this email; your password stays the same.\n\nChalk & Gold`,
    }).catch((e) => console.error('reset email failed', e.message));
  }
  res.json({ ok: true });
});
accounts.post('/auth/reset', async (req, res) => {
  const password = String(req.body?.password || '');
  const token = String(req.body?.token || '');
  // Check the password first, so a weak one doesn't use up the link.
  const who = peekToken('reset', token);
  if (!who) return res.status(400).json({ error: 'This reset link has expired. Ask for a new one.' });
  if (!checkPassword(password, who.username).ok) return res.status(400).json({ error: 'Use 8+ characters with a letter and a number (not a common password).' });
  const passHash = await hashPassword(password);
  const u = useToken('reset', token);
  if (!u) return res.status(400).json({ error: 'This reset link has expired. Ask for a new one.' });
  u.passHash = passHash; u.emailVerified = true; save();
  endAllSessions(u.username);
  if (u.banned || rgBlock(u)) return res.json({ ok: true, me: null });
  startSession(res, u, req);
  res.json({ me: publicMe(u) });
});

accounts.get('/me', (req, res) => res.json({ me: publicMe(currentUser(req)) }));

// Settings a user may change themselves. Verification status, role and strikes are never accepted from the browser.
accounts.post('/me', requireUser, (req, res) => {
  const u = req.user, b = req.body || {};
  if (Array.isArray(b.books)) u.books = b.books.filter((x) => typeof x === 'string' && x.length < 30).slice(0, 20);
  if (b.state !== undefined) {
    if (u.verify === 'verified') return res.status(400).json({ error: 'Your state comes from your verified ID. Contact support to change it.' });
    if (!stateByCode(b.state)) return res.status(400).json({ error: 'Choose a state.' });
    u.state = b.state;
  }
  if (b.alertsOff !== undefined) u.alertsOff = !!b.alertsOff;
  if (Array.isArray(b.alertMute)) u.alertMute = [...new Set(b.alertMute.filter((h) => typeof h === 'string' && db().users[h]))].slice(0, 500);
  if (b.lastLoc && stateByCode(b.lastLoc.code)) {
    // Reported by the browser. Checkout also needs the location vendor's check before launch (see README).
    u.lastLoc = { code: b.lastLoc.code, at: Date.now(), how: String(b.lastLoc.how || '').slice(0, 20) };
    u.lastLocation = { state: b.lastLoc.code, at: Date.now() };
  }
  save();
  res.json({ me: publicMe(u) });
});
accounts.post('/me/seen', requireUser, (req, res) => { req.user.seenAt = Date.now(); save(); res.json({ ok: true }); });

// A fan who wants to post picks switches their account to bettor (same login, same subscriptions).
accounts.post('/me/become-bettor', requireUser, (req, res) => {
  const u = req.user;
  if (u.role === 'bettor') return res.status(400).json({ error: 'You’re already a bettor.' });
  if (u.role !== 'fan' && u.role !== 'admin') return res.status(400).json({ error: 'This account can’t become a bettor.' });
  if (!req.body?.terms) return res.status(400).json({ error: 'Please agree to the Terms to continue.' });
  const blocked = rgBlock(u); if (blocked) return res.status(403).json({ error: blocked });
  if (u.role === 'admin') u.admin = true; // keeps admin powers as a bettor
  u.role = 'bettor';
  if (u.verify === 'verified' && !u.admin) u.verify = 'pending'; // ID already checked as a fan: an admin still approves them as a bettor
  u.bettorAt = Date.now(); u.termsVersion = TERMS_VERSION; u.termsAt = Date.now();
  if (!db().profiles[u.username]) db().profiles[u.username] = { bio: '', sports: [], price: 10 };
  claimFounding(u);
  save();
  res.json({ me: publicMe(u) });
});

// Following: free. Followers see the bettor's slips in their Following feed and in-app notifications. The bell
// (free-pick emails, below) is an extra a follower can turn on. Older accounts had only the bell, so the bell list
// counts as following too.
export const followsOf = (u) => [...new Set([...(u.follows || []), ...(u.notifyFree || [])])];
function followTarget(u, h, res) {
  const b = db().users[h];
  if (!b || b.role !== 'bettor' || b.banned) { res.status(404).json({ error: 'Bettor not found.' }); return false; }
  if (h === u.username) { res.status(400).json({ error: 'You can’t follow yourself.' }); return false; }
  return true;
}
accounts.post('/me/follow', requireUser, (req, res) => {
  const u = req.user, h = String(req.body?.handle || ''), on = !!req.body?.on;
  if (!followTarget(u, h, res)) return;
  const list = followsOf(u).filter((x) => x !== h);
  if (on) { if (list.length >= 500) return res.status(400).json({ error: 'You follow the most bettors allowed.' }); list.push(h); }
  else u.notifyFree = (u.notifyFree || []).filter((x) => x !== h); // unfollowing also turns off the bell
  u.follows = list;
  save();
  res.json({ me: publicMe(u) });
});

// Free-pick alerts: the bell on a bettor's profile. Anyone logged in can get an email when that bettor posts a
// free slip, without subscribing. Turning it on also clears an old "stop emails about this bettor".
accounts.post('/me/notify', requireUser, (req, res) => {
  const u = req.user, h = String(req.body?.handle || ''), on = !!req.body?.on;
  if (!followTarget(u, h, res)) return;
  const list = (u.notifyFree || []).filter((x) => x !== h);
  if (on && !followsOf(u).includes(h)) u.follows = [...followsOf(u), h]; // the bell comes with following
  if (on) { if (list.length >= 500) return res.status(400).json({ error: 'You follow the most bettors allowed.' }); list.push(h); u.alertMute = (u.alertMute || []).filter((x) => x !== h); }
  u.notifyFree = list;
  if (on && u.alertsOff) u.alertsOff = false; // they just asked for an email
  save();
  res.json({ me: publicMe(u) });
});

// Turn-off link in alert emails: works without logging in. GET from the email link; POST is the one-click
// unsubscribe Gmail and Apple Mail send from their own button (List-Unsubscribe-Post).
function alertsOff(req) {
  const u = db().users[String(req.query.u || '')];
  if (!checkKey(u, req.query.k)) return null;
  const b = String(req.query.b || '');
  if (b && db().users[b]) { u.alertMute = [...new Set([...(u.alertMute || []), b])]; u.notifyFree = (u.notifyFree || []).filter((h) => h !== b); }
  else u.alertsOff = true;
  save(); return { u, b };
}
accounts.get('/alerts/off', (req, res) => {
  const r = alertsOff(req);
  res.redirect(303, `${config.appUrl}/#/subscriptions?alerts=${r ? (r.b ? 'muted&b=' + encodeURIComponent(r.b) : 'off') : 'bad'}`);
});
accounts.post('/alerts/off', (req, res) => { const r = alertsOff(req); res.status(r ? 200 : 400).json({ ok: !!r }); });

// ID check. Until the verification partner (Persona) is connected, production refuses instead of trusting typed-in details.
accounts.post('/me/verify', requireUser, (req, res) => {
  const u = req.user, b = req.body || {};
  if (config.production) return res.status(503).json({ error: 'ID checks open soon. We’ll email you when you can verify.' });
  if (!stateByCode(b.idState)) return res.status(400).json({ error: 'Choose the state on your ID.' });
  if (b.idState !== u.state) return res.status(400).json({ error: 'The state on your ID must match your account state.' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.birthday || '')) || ageFrom(b.birthday) < minAge(b.idState)) return res.status(400).json({ error: `You must be ${minAge(b.idState)}+ in that state.` });
  u.verify = u.role === 'bettor' ? 'pending' : 'verified';
  u.idState = b.idState; u.birthday = b.birthday; u.idAt = Date.now();
  if (u.verify === 'verified') { u.idVerified = true; }
  save();
  res.json({ me: publicMe(u) });
});
