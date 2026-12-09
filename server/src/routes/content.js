// Everything people post and see: bettor profiles, slips, chat rooms, pinned messages, reactions, reports,
// responsible-gaming tools and admin actions. The server decides who may see what: subscriber-only picks never
// leave the server for someone who hasn't paid.
import { randomBytes } from 'node:crypto';
import { MARKETS, buildPick, bettorGradeError, setFinal, scoreState } from '../grading.js';
import { queueSlipAlert } from '../alerts.js';
import { backupNow, backupState, listBackups } from '../backup.js';
import { readSlip, slipReaderOn, ReadError, readsLeft } from '../slipreader.js';
import { Router } from 'express';
import { config } from '../config.js';
import express from 'express';
import { db, save, put, del, newId, findUser, flag } from '../db.js';
import { requireUser, requireAdmin, currentUser, endAllSessions, endSession, hashPassword } from '../auth.js';
import { checkText } from '../moderation.js';
import { publicMe, TERMS_VERSION, followsOf } from './accounts.js';
import { firstNewRenewal } from './bettors.js';
import { stripe } from '../stripe.js';
import { sendMail, mailMode } from '../mailer.js';
import { bettorRecords, emptyRecord } from '../records.js';
import { bookForUrl } from '../books.js';
import { foundingLeft, FOUNDING_LIMIT, setFounding } from '../founding.js';
import { slipDecimal, payoutOdds } from '../records.js';
import { upcomingGames, saveGame, importCsv, syncGames, syncState, gameLabel, liveGames, isLiveNow, LIVE_WINDOW, LIVE_MAX_FAV } from '../games.js';
// Combined American odds for the slip, worked out from the legs (never trusted from the browser).
const combinedOdds = (legs) => { const d = slipDecimal({ legs }); if (!(d > 1)) return ''; const a = d >= 2 ? Math.round((d - 1) * 100) : Math.round(-100 / (d - 1)); return (a > 0 ? '+' : '') + a; };

export const content = Router();
const big = express.json({ limit: '1mb' }); // slips and profiles can carry one photo
const small = express.json({ limit: '20kb' });
const photoBody = express.json({ limit: '4mb' }); // a sharper copy of the slip for reading
content.use((req, res, next) => (req.path === '/slips/read' ? photoBody : req.path === '/slips' || req.path === '/profile' || req.path === '/admin/games/import' ? big : small)(req, res, next));
const D = 864e5;
const LIVE = ['active', 'trialing', 'past_due'];
const SPORTS = ['nfl', 'nba', 'ufc', 'mlb', 'nhl', 'cfb', 'cbb', 'wnba', 'soccer', 'boxing', 'golf', 'tennis'];
const PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const bad = (res, msg, status = 400) => res.status(status).json({ error: msg });

// ---------- who can see what ----------
function subscribed(username, handle) {
  if (!username) return false;
  return Object.values(db().subscriptions).some((s) => s.username === username && s.handle === handle &&
    (LIVE.includes(s.status) || (s.status === 'canceled' && s.currentPeriodEnd > Date.now())));
}
const isAdmin = (u) => !!u && (u.role === 'admin' || u.admin === true);
const member = (u, handle) => !!u && (u.username === handle || isAdmin(u) || subscribed(u.username, handle));
const canSee = (u, slip) => slip.visibility === 'free' || slip.result !== 'pending' || member(u, slip.bettor);

function reactCounts(viewer) {
  const out = {};
  for (const r of Object.values(db().reacts)) if (!viewer || r.username !== viewer.username) out[r.key] = (out[r.key] || 0) + 1;
  return out;
}

function publicSlip(s, viewer, counts) {
  const tailing = counts['tail:' + s.id] || 0;
  if (canSee(viewer, s)) return { ...s, tailing };
  // Locked: show that a slip exists (sport, odds, start time, number of picks) but not the picks themselves.
  const { id, bettor, sport, kind, odds, stake, startsAt, postedAt, visibility, result } = s;
  return { id, bettor, sport, kind, odds, stake, startsAt, postedAt, visibility, result, live: !!s.live, late: !!s.late, tailing, locked: true, timeVerified: !!s.timeVerified, legs: s.legs.map(() => ({})), note: '', photo: '', linked: !!s.shareUrl, book: s.shareUrl ? s.book : '' };
}

// Test accounts (made from the admin page) are hidden from everyone except admins and other test accounts.
const seesTest = (viewer) => !!viewer && (isAdmin(viewer) || !!viewer.test);
function liveBettors(viewer) {
  const subsCount = {};
  for (const s of Object.values(db().subscriptions)) if (LIVE.includes(s.status)) subsCount[s.handle] = (subsCount[s.handle] || 0) + 1;
  const records = bettorRecords();
  const followers = {};
  for (const f of Object.values(db().users)) if (!f.banned && !f.test) for (const h of followsOf(f)) followers[h] = (followers[h] || 0) + 1;
  return Object.values(db().users).filter((u) => u.role === 'bettor' && !u.banned && !(db().bettors[u.username] || {}).closed && (!u.test || seesTest(viewer))).map((u) => {
    const p = db().profiles[u.username] || {}, pay = db().bettors[u.username] || {};
    return { handle: u.username, initials: u.username.slice(0, 2).toUpperCase(), avBg: '#3A2F12', avFg: '#E8C963',
      bio: p.bio || '', sports: p.sports || [], photo: p.photo || '', price: pay.price || p.price || 10, subs: subsCount[u.username] || 0, followers: followers[u.username] || 0,
      verified: u.verify === 'verified', founding: u.founding > 0 ? u.founding : 0, ...(records[u.username] || emptyRecord()), serverRecord: true,
      test: !!u.test, joined: new Date(u.created).toISOString().slice(0, 10), isNew: u.created > Date.now() - 30 * D, canCharge: !!pay.transfersActive };
  });
}

// Effective monthly limit (a raised limit only starts 24 hours after it was asked for).
export function rgLimit(u) {
  const r = u.rg || {};
  if (r.limitNext && r.limitNext.from <= Date.now()) { r.limit = r.limitNext.amount; delete r.limitNext; u.rg = r; save(); }
  u.monthlyLimit = r.limit || 0;
  return u.monthlyLimit;
}

function mySubs(u) {
  const out = {};
  if (!u) return out;
  for (const s of Object.values(db().subscriptions)) {
    if (s.username !== u.username) continue;
    const live = LIVE.includes(s.status) && !s.cancelAtPeriodEnd;
    const rec = { status: live ? 'active' : 'canceled', price: Math.round((s.amount || 0) / 100), since: s.created || (s.currentPeriodEnd - 30 * D), renews: s.currentPeriodEnd, stripe: s.id, ...(s.status === 'trialing' ? { trial: s.trialEnd || s.currentPeriodEnd } : {}) };
    const pend = (db().bettors[s.handle] || {}).pendingPrice;
    if (live && pend && s.amount < pend.price * 100) { rec.newPrice = pend.price; rec.newPriceFrom = firstNewRenewal(s, pend.effectiveAt); }
    // Several Stripe subscriptions to the same bettor over time: show the live one.
    if (!out[s.handle] || live) out[s.handle] = rec;
  }
  return out;
}

// ---------- one call to load the site ----------
content.get('/bootstrap', (req, res) => {
  const u = currentUser(req);
  if (u) rgLimit(u);
  const counts = reactCounts(u);
  const bettors = liveBettors(u);
  const handles = new Set(bettors.map((b) => b.handle));
  const slips = Object.values(db().slips).filter((s) => !s.removed && handles.has(s.bettor)).sort((a, b) => b.postedAt - a.postedAt).slice(0, 500).map((s) => publicSlip(s, u, counts));
  const pins = {};
  for (const [h, p] of Object.entries(db().pins)) {
    if (!p) continue;
    const base = `pin:${h}:${p.at}`;
    pins[h] = { text: member(u, h) ? p.text : '', at: p.at, reacts: { fire: counts[base + ':fire'] || 0, money: counts[base + ':money'] || 0, tail: counts[base + ':tail'] || 0 } };
  }
  const out = { testMode: isAdmin(u) && /_test_/.test(config.stripeKey), foundingLeft: foundingLeft(), foundingLimit: FOUNDING_LIMIT, me: publicMe(u), bettors, slips, subs: mySubs(u), notices: db().notices, pins, pinEmojis: db().pinEmojis, readSlip: !!(u && u.role === 'bettor' && slipReaderOn()),
    myReacts: u ? Object.fromEntries(Object.values(db().reacts).filter((r) => r.username === u.username).map((r) => [r.key, true])) : {} };
  if (isAdmin(u)) {
    out.reports = Object.values(db().reports).sort((a, b) => b.at - a.at).slice(0, 300);
    out.users = Object.values(db().users).map((x) => ({ ...publicMe(x), banned: !!x.banned, idState: x.idState, founding: x.founding > 0 ? x.founding : 0 }));
  }
  res.json(out);
});

// ---------- games (our schedule) ----------
content.get('/games', (req, res) => {
  const sport = typeof req.query.sport === 'string' ? req.query.sport : '';
  const days = Math.min(14, Math.max(1, Number(req.query.days) || 14));
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 500));
  const perSport = Math.min(50, Math.max(0, Number(req.query.perSport) || 0));
  if (req.query.live === '1') return res.json({ games: liveGames({ sport }) });
  res.json({ games: upcomingGames({ sport, days, limit, perSport }) });
});
content.get('/admin/games', requireAdmin, (req, res) => {
  const now = Date.now();
  const games = Object.values(db().games).filter((g) => g.startsAt > now - 6 * 3600e3).sort((a, b) => a.startsAt - b.startsAt).slice(0, 300);
  res.json({ games, sync: { ...syncState, keySet: !!process.env.ODDS_API_KEY }, scores: scoreState, total: Object.keys(db().games).length });
});
content.post('/admin/games', requireAdmin, (req, res) => {
  try { res.json({ game: saveGame(req.body || {}, req.user.username) }); } catch (e) { bad(res, e.message); }
});
// Admin types a final score (for games added by hand, or if the score feed missed one). Grades the menu picks on it.
content.post('/admin/games/:id/final', requireAdmin, (req, res) => {
  const g = db().games[req.params.id];
  if (!g) return bad(res, 'Game not found.', 404);
  const home = Number(req.body?.home), away = Number(req.body?.away);
  if (!Number.isInteger(home) || !Number.isInteger(away) || home < 0 || away < 0 || home > 400 || away > 400) return bad(res, 'Enter both final scores as whole numbers.');
  if (g.startsAt > Date.now()) return bad(res, 'That game hasn’t started yet.');
  res.json({ graded: setFinal(g, home, away), game: g });
});
content.post('/admin/games/import', requireAdmin, (req, res) => {
  res.json(importCsv((req.body || {}).csv, req.user.username));
});
content.post('/admin/games/sync', requireAdmin, async (req, res) => {
  if (!process.env.ODDS_API_KEY) return bad(res, 'Add ODDS_API_KEY in Railway Variables first.');
  const r = await syncGames().catch((e) => ({ error: e.message }));
  r.error ? bad(res, r.error) : res.json(r);
});

// ---------- slips ----------
// Read a screenshot of a bet slip and return the form fields. Nothing is saved: the bettor checks it and posts.
content.post('/slips/read', requireUser, async (req, res) => {
  const u = req.user;
  if (u.role !== 'bettor') return bad(res, 'Only bettor accounts can post slips.', 403);
  if (!slipReaderOn()) return bad(res, 'Slip reading isn’t turned on.', 503);
  const photo = req.body && req.body.photo;
  if (!(typeof photo === 'string' && PHOTO_RE.test(photo) && photo.length < 4_000_000)) return bad(res, 'Add a screenshot of your slip first.');
  try { res.json({ ...(await readSlip(photo, u.username)), left: readsLeft(u.username) }); }
  catch (e) { if (e instanceof ReadError) return bad(res, e.message); console.error('Slip read failed', e); bad(res, 'Couldn’t read this picture. Type the picks in.', 500); }
});
content.post('/slips', big, requireUser, (req, res) => {
  const u = req.user, b = req.body || {};
  if (u.role !== 'bettor') return bad(res, 'Only bettor accounts can post slips.', 403);
  const legs = Array.isArray(b.legs) ? b.legs.slice(0, 15).map((l) => ({ pick: String(l.pick || '').trim().slice(0, 100), odds: String(l.odds || '').trim().replace('−', '-'), gameId: l.gameId ? String(l.gameId) : '',
    // Menu picks (moneyline / spread / over-under) are graded by the computer from the final score.
    ...(MARKETS.includes(l.market) ? { market: l.market, side: String(l.side || ''), line: l.line } : {}) })) : [];
  const stake = Number(b.stake);
  // Picks tied to a game on our schedule take the start time from the schedule. Picks on games we don't list
  // use the time the bettor entered. The slip locks when its earliest game starts.
  const times = [];
  const live = b.live === true && b.late !== true;
  // Late add (admin only): a bet on a game that already happened, added afterwards with a screenshot as proof. It shows
  // a "Posted after start" badge, is free for everyone, sends no alerts and never counts toward any record or ranking.
  const late = b.late === true;
  if (late) {
    if (!isAdmin(u)) return bad(res, 'Only the admin can add slips after the game.', 403);
    if (!(typeof b.photo === 'string' && PHOTO_RE.test(b.photo) && b.photo.length < 900000)) return bad(res, 'A late add needs the screenshot of your ticket as proof.');
    const at = Number(b.startsAt);
    if (!(at > 0) || at > Date.now() || at < Date.now() - 366 * 24 * 3600e3) return bad(res, 'Enter when the game started (in the past year).');
    legs.forEach((l) => { delete l.gameId; delete l.market; delete l.side; delete l.line; });
  }
  if (live) {
    // Live bet: every pick is on a game in progress, posted before its live window closes, with a screenshot as proof.
    if (!LIVE_WINDOW[b.sport]) return bad(res, 'Live bets are only for team sports (NFL, college football, NBA, WNBA, college basketball, MLB, NHL and soccer).');
    if (!legs.length || legs.some((l) => !l.gameId)) return bad(res, 'For a live bet, choose the game for every pick from the list of games in progress.');
    for (const l of legs) {
      const g = db().games[l.gameId];
      if (!g || g.status !== 'scheduled' || g.sport !== b.sport) return bad(res, 'One of the games you picked isn’t on the schedule. Pick it again.');
      if (g.startsAt > Date.now()) return bad(res, `${gameLabel(g)} hasn’t started yet. Post it as a regular slip instead.`);
      if (!isLiveNow(g)) return bad(res, `Live betting on ${gameLabel(g)} is closed. Live bets have to be posted in the first part of the game so the record stays honest.`);
      if (/^-\d+$/.test(l.odds) && Math.abs(+l.odds) > LIVE_MAX_FAV) return bad(res, `Live picks can’t be shorter than −${LIVE_MAX_FAV}.`);
      if (l.market) { const e = buildPick(l, g); if (e) return bad(res, e); }
      l.game = gameLabel(g); l.live = true; times.push(g.startsAt);
    }
    if (!(typeof b.photo === 'string' && PHOTO_RE.test(b.photo) && b.photo.length < 900000)) return bad(res, 'Live bets need a screenshot of your bet slip from the sportsbook, showing the time and odds you got.');
  }
  for (const l of live || late ? [] : legs) {
    if (!l.gameId) { delete l.gameId; delete l.market; delete l.side; delete l.line; continue; }
    const g = db().games[l.gameId];
    if (!g || g.status !== 'scheduled') return bad(res, 'One of the games you picked isn’t on the schedule anymore (it may be postponed). Pick it again.');
    if (!(g.startsAt > Date.now())) return bad(res, `${gameLabel(g)} has already started. Slips must be posted before the game so the record stays honest.`);
    if (b.sport && g.sport !== b.sport) return bad(res, 'A game you picked is from a different sport than the slip.');
    if (l.market) { const e = buildPick(l, g); if (e) return bad(res, e); }
    l.game = gameLabel(g); times.push(g.startsAt);
  }
  const timeVerified = !late && legs.length > 0 && times.length === legs.length;
  if (!timeVerified) times.push(Number(b.startsAt));
  const startsAt = Math.min(...times);
  const visibility = late || b.visibility === 'free' ? 'free' : 'subs';
  const lateResult = late && ['won', 'lost', 'push'].includes(b.result) ? b.result : 'pending';
  if (!legs.length || legs.some((l) => !l.pick)) return bad(res, 'Every pick needs a name.');
  if (legs.some((l) => !/^[+-]?\d{3,5}$/.test(l.odds) || Math.abs(+l.odds) < 100)) return bad(res, 'Odds should look like −110 or +150.');
  if (!(stake > 0) || stake > 100000) return bad(res, 'Enter the stake in dollars.');
  if (!live && !late && !(startsAt > Date.now())) return bad(res, !timeVerified && !(Number(b.startsAt) > 0) ? 'Pick the game from the list, or enter when it starts.' : 'This game has already started. Slips must be posted before the game so the record stays honest.');
  if (!SPORTS.includes(b.sport)) return bad(res, 'Choose a sport.');
  if (visibility === 'subs' && u.verify !== 'verified') return bad(res, 'Verify your ID before posting subscriber slips.', 403);
  const note = String(b.note || '').trim().slice(0, 500);
  const c = checkText(note + ' ' + legs.map((l) => l.pick).join(' ')); if (!c.ok) return bad(res, c.msg);
  const photo = typeof b.photo === 'string' && PHOTO_RE.test(b.photo) && b.photo.length < 900000 ? b.photo : '';
  // Share links only from real sportsbooks; the book comes from the link itself, never from what the browser says.
  let shared = null;
  if (b.shareUrl && String(b.shareUrl).trim()) {
    shared = bookForUrl(b.shareUrl);
    if (!shared) return bad(res, 'That share link isn’t from a sportsbook we support. Paste the link from your sportsbook’s or Kalshi’s Share button, or leave it blank.');
  }
  const shareUrl = shared ? shared.url : '';
  let totalOdds = '';
  if (b.payout !== undefined && b.payout !== null && String(b.payout).trim()) { const po = payoutOdds(b.payout, stake, legs); if (po.error) return bad(res, po.error); totalOdds = po.odds; }
  const slip = { id: newId('s'), bettor: u.username, sport: b.sport, kind: legs.length > 1 ? 'parlay' : 'straight', legs, odds: totalOdds || combinedOdds(legs), ...(totalOdds ? { totalOdds } : {}),
    stake, startsAt, postedAt: Date.now(), visibility, note, photo, shareUrl, book: shared ? shared.book.id : '', timeVerified, result: lateResult, ...(live ? { live: true } : {}), ...(late ? { late: true } : {}) };
  if (late && lateResult !== 'pending') { slip.gradedAt = Date.now(); slip.gradedBy = 'bettor'; if (lateResult !== 'lost') slip.legs = legs.map((l) => ({ ...l, result: lateResult })); }
  put('slips', slip.id, slip);
  if (late) flag('admin_late_add', { slip: slip.id, by: u.username });
  else queueSlipAlert(slip);
  res.json({ slip: publicSlip(slip, u, reactCounts(u)) });
});

// The bettor fixes the payout from their ticket. Only before the game starts, so it can never change after a result is known.
content.post('/slips/:id/payout', requireUser, (req, res) => {
  const s = db().slips[req.params.id];
  if (!s || s.removed) return bad(res, 'Slip not found.', 404);
  if (s.bettor !== req.user.username) return bad(res, 'Only the bettor can change this slip.', 403);
  if (s.result !== 'pending' || !(s.startsAt > Date.now())) return bad(res, 'The game has started, so the payout is locked.');
  const raw = req.body?.payout;
  if (raw === '' || raw === null || raw === undefined) { delete s.totalOdds; s.odds = combinedOdds(s.legs); }
  else { const po = payoutOdds(raw, s.stake, s.legs); if (po.error) return bad(res, po.error); s.totalOdds = po.odds; s.odds = po.odds; }
  put('slips', s.id, s);
  res.json({ slip: publicSlip(s, req.user, reactCounts(req.user)) });
});

content.post('/slips/:id/grade', requireUser, (req, res) => {
  const s = db().slips[req.params.id];
  if (!s || s.removed) return bad(res, 'Slip not found.', 404);
  // Admins can fix other bettors' grades. On their own slips they follow the same rules as every bettor.
  const staff = isAdmin(req.user) && s.bettor !== req.user.username;
  if (s.bettor !== req.user.username && !staff) return bad(res, 'Only the bettor can grade this slip.', 403);
  if (s.startsAt > Date.now()) return bad(res, 'You can grade a slip once the game has started.');
  const result = ['won', 'lost', 'push'].includes(req.body?.result) ? req.body.result : null;
  if (!result) return bad(res, 'Pick won, lost or push.');
  if (s.result && s.result !== 'pending' && !staff) return bad(res, 'This slip is already graded. Grades are final, so contact support if it’s wrong.');
  if (!staff) { const e = bettorGradeError(s, result); if (e) return bad(res, e); }
  s.result = result; s.gradedAt = Date.now(); s.gradedBy = staff ? 'admin' : 'bettor';
  s.legs = s.legs.map((l) => ({ ...l, result: l.result || (result === 'push' ? 'push' : result) }));
  put('slips', s.id, s);
  res.json({ slip: s });
});

// ---------- profile ----------
content.post('/profile', big, requireUser, (req, res) => {
  const u = req.user, b = req.body || {};
  if (u.role !== 'bettor') return bad(res, 'Only bettors have public profiles.', 403);
  const p = db().profiles[u.username] || (db().profiles[u.username] = { price: 10 });
  if (b.bio !== undefined) { const bio = String(b.bio).trim().slice(0, 300); const c = checkText(bio); if (!c.ok) return bad(res, c.msg); p.bio = bio; }
  if (Array.isArray(b.sports)) p.sports = b.sports.filter((s) => SPORTS.includes(s)).slice(0, 6);
  if (b.photo !== undefined) { if (b.photo && !(PHOTO_RE.test(b.photo) && b.photo.length < 400000)) return bad(res, 'That photo is too big. Try a smaller one.'); p.photo = b.photo || ''; }
  save();
  res.json({ ok: true });
});

// ---------- chat ----------
// Each bettor has two rooms: General (anyone logged in) and Subscribers (subscribers, the bettor and admins).
// Old messages have no room and belong to Subscribers.
const roomOf = (v) => (v === 'general' ? 'general' : 'subs');
const isRoomHost = (h) => { const b = db().users[h]; return !!b && b.role === 'bettor' && !b.banned; };
const canChat = (u, h, room) => (room === 'general' ? !!u && isRoomHost(h) : member(u, h));
const noEntry = (res, room) => bad(res, room === 'general' ? 'This room isn’t open.' : 'Subscribe to join this room.', room === 'general' ? 404 : 403);
content.get('/chat/:handle', requireUser, (req, res) => {
  const h = req.params.handle, room = roomOf(req.query.room);
  if (!canChat(req.user, h, room)) return noEntry(res, room);
  const since = Number(req.query.since || 0);
  const msgs = Object.values(db().messages).filter((m) => m.handle === h && roomOf(m.room) === room && !m.removed && m.at > since).sort((a, b) => a.at - b.at).slice(-200)
    .map(({ id, user, text, at }) => ({ id, user, text, at }));
  res.json({ messages: msgs });
});
content.post('/chat/:handle', requireUser, (req, res) => {
  const h = req.params.handle, room = roomOf(req.body?.room);
  if (!canChat(req.user, h, room)) return noEntry(res, room);
  const text = String(req.body?.text || '').trim().slice(0, 500);
  if (!text) return bad(res, 'Type a message.');
  const c = checkText(text); if (!c.ok) return bad(res, c.msg);
  const recent = Object.values(db().messages).filter((m) => m.user === req.user.username && m.at > Date.now() - 10e3).length;
  if (recent >= 5) return bad(res, 'Slow down a little.', 429);
  const m = { id: newId('m'), handle: h, user: req.user.username, text, at: Date.now(), ...(room === 'general' ? { room } : {}) };
  put('messages', m.id, m);
  if (req.body?.pin && req.user.username === h && room === 'subs') { db().pins[h] = { text, at: m.at }; save(); }
  res.json({ message: { id: m.id, user: m.user, text: m.text, at: m.at } });
});
// The bettor (or an admin) removes a message from their own rooms.
content.post('/chat/:handle/remove', requireUser, (req, res) => {
  const h = req.params.handle, m = db().messages[String(req.body?.id || '')];
  if (!(req.user.username === h || isAdmin(req.user))) return bad(res, 'Only the room’s bettor can remove messages.', 403);
  if (!m || m.handle !== h) return bad(res, 'That message is gone already.', 404);
  m.removed = true; m.removedBy = req.user.username; put('messages', m.id, m);
  res.json({ ok: true });
});

// ---------- reactions ----------
content.post('/react', requireUser, (req, res) => {
  const key = String(req.body?.key || '').slice(0, 200);
  if (!/^(tail|fire|money|pin):/.test(key)) return bad(res, 'Unknown reaction.');
  const id = req.user.username + '|' + key;
  const on = !db().reacts[id];
  if (on) put('reacts', id, { username: req.user.username, key, at: Date.now() }); else del('reacts', id);
  res.json({ on });
});
content.post('/pin-emoji', requireUser, (req, res) => {
  const base = String(req.body?.base || '').slice(0, 120), emoji = String(req.body?.emoji || '');
  const handle = base.split(':')[1];
  if (!base.startsWith('pin:') || !member(req.user, handle)) return bad(res, 'Subscribe to react.', 403);
  if (!emoji || [...emoji].length > 4) return bad(res, 'Pick an emoji.');
  const list = db().pinEmojis[base] || (db().pinEmojis[base] = []);
  if (!list.includes(emoji)) { if (list.length >= 8) return bad(res, 'This pin already has 8 reactions.'); list.push(emoji); save(); }
  res.json({ list });
});

// ---------- reports & contact ----------
content.post('/reports', requireUser, (req, res) => {
  const b = req.body || {};
  if (!['slip', 'message', 'profile'].includes(b.kind)) return bad(res, 'Unknown report.');
  const r = { id: newId('r'), kind: b.kind, target: String(b.target || '').slice(0, 60), handle: String(b.handle || '').slice(0, 30), user: String(b.user || '').slice(0, 30),
    reason: String(b.reason || 'Something else').slice(0, 80), by: req.user.username, at: Date.now(), status: 'open' };
  put('reports', r.id, r);
  res.json({ ok: true });
});
content.post('/contact', (req, res) => {
  const b = req.body || {}, u = currentUser(req);
  const msg = { id: newId('c'), topic: String(b.topic || '').slice(0, 40), email: String(b.email || '').slice(0, 200), message: String(b.message || '').slice(0, 2000), by: u ? u.username : 'guest', at: Date.now() };
  if (!msg.message.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(msg.email)) return bad(res, 'Add your email and a message.');
  put('contacts', msg.id, msg);
  sendMail({ to: process.env.SUPPORT_EMAIL || 'support@chalkngold.com', subject: `[Contact] ${msg.topic} from ${msg.by}`, text: `From: ${msg.email} (${msg.by})\nTopic: ${msg.topic}\n\n${msg.message}` }).catch((e) => console.error('contact email failed', e.message));
  res.json({ ok: true });
});

// ---------- responsible gaming ----------
content.post('/rg/limit', requireUser, (req, res) => {
  const u = req.user, amount = Math.max(0, Math.floor(Number(req.body?.amount) || 0));
  if (amount > 10000) return bad(res, 'Set a limit up to $10,000.');
  const r = u.rg = u.rg || {}, cur = rgLimit(u);
  let when;
  if (amount && (!cur || amount <= cur)) { r.limit = amount; delete r.limitNext; when = 'now'; } // lowering: right away
  else { r.limitNext = { amount, from: Date.now() + D }; when = 'later'; }                     // raising or removing: 24 hours
  rgLimit(u); save();
  res.json({ when, me: publicMe(u) });
});
content.post('/rg/break', requireUser, async (req, res) => {
  const u = req.user, days = Number(req.body?.days), kind = req.body?.kind === 'exclude' ? 'exclude' : 'break';
  if (!(kind === 'break' ? [1, 7, 30] : [182, 365, 1825]).includes(days)) return bad(res, 'Choose one of the listed lengths.');
  u.rg = { ...(u.rg || {}), until: Date.now() + days * D, kind, at: Date.now() };
  u.rgBlockedUntil = u.rg.until;
  save();
  if (kind === 'exclude') {
    // Self-exclusion stops every subscription from renewing.
    for (const s of Object.values(db().subscriptions)) {
      if (s.username !== u.username || !LIVE.includes(s.status) || s.cancelAtPeriodEnd) continue;
      try { await stripe.subscriptions.update(s.id, { cancel_at_period_end: true }); s.cancelAtPeriodEnd = true; }
      catch (e) { console.error('self-exclusion cancel failed', s.id, e.message); }
    }
    save();
  }
  endAllSessions(u.username); endSession(req, res);
  res.json({ ok: true });
});

// ---------- admin ----------
// Backups: status, and a download of a fresh copy (keep one somewhere other than the server).
content.get('/admin/backups', requireAdmin, (req, res) => {
  const list = listBackups();
  res.json({ last: list[0]?.at || 0, count: list.length, error: backupState.error });
});
content.get('/admin/backup', requireAdmin, (req, res) => {
  try {
    const file = backupNow(Date.now(), new Date().toISOString().slice(11, 19).replace(/:/g, '-'));
    res.download(file, 'chalkngold-backup-' + new Date().toISOString().slice(0, 10) + '.db');
  } catch (e) { console.error('Backup download failed', e.message); bad(res, 'Couldn’t make a backup: ' + e.message, 500); }
});
// Before launch only (Stripe test mode): an admin who tried the site as a bettor can delete their OWN test slips for good,
// so their record starts at 0–0. Never other bettors' slips, never once real payments are on. Logged in the admin flags.
const wipeAllowed = () => /_test_/.test(config.stripeKey || '');
content.post('/admin/wipe-my-slips', requireAdmin, (req, res) => {
  if (!wipeAllowed()) return bad(res, 'Real payments are on, so slips can’t be deleted anymore.', 403);
  const mine = Object.values(db().slips).filter((s) => s.bettor === req.user.username);
  for (const s of mine) del('slips', s.id);
  flag('admin_wiped_own_slips', { by: req.user.username, count: mine.length });
  res.json({ deleted: mine.length });
});

content.post('/admin/reports/:id', requireAdmin, (req, res) => {
  const r = db().reports[req.params.id];
  if (!r) return bad(res, 'Report not found.', 404);
  const action = req.body?.action;
  let result = '';
  if (action === 'remove') {
    const doc = r.kind === 'slip' ? db().slips[r.target] : r.kind === 'message' ? db().messages[r.target] : null;
    if (doc && r.kind === 'slip' && doc.bettor === req.user.username) return bad(res, 'That’s your own slip. Another admin has to handle this report.', 403);
    if (doc) { doc.removed = true; put(r.kind === 'slip' ? 'slips' : 'messages', doc.id, doc); }
    r.status = 'removed';
  } else if (action === 'strike') {
    const target = db().users[r.user || (r.kind === 'slip' ? (db().slips[r.target] || {}).bettor : r.handle)];
    if (target) {
      target.strikes = (target.strikes || 0) + 1;
      if (target.strikes >= 3) { target.banned = true; endAllSessions(target.username); }
      save(); result = target.banned ? 'banned' : 'strike ' + target.strikes;
    }
    r.status = 'actioned';
  } else if (action === 'dismiss') r.status = 'dismissed';
  else return bad(res, 'Unknown action.');
  r.handledBy = req.user.username; r.handledAt = Date.now();
  put('reports', r.id, r);
  res.json({ ok: true, result });
});
content.post('/admin/founding', requireAdmin, (req, res) => {
  const u = db().users[String(req.body?.username || '')];
  if (!u || u.role !== 'bettor') return bad(res, 'Only bettor accounts can have the Founding Bettor badge.');
  setFounding(u, !!req.body.on);
  res.json({ founding: u.founding, foundingLeft: foundingLeft() });
});
// Test accounts: a bettor and a fan for trying the site end to end. Hidden from the public, never founding bettors, and
// no emails are sent to them (their addresses end in .invalid). Each click makes new passwords, shown once to the admin.
content.post('/admin/test-accounts', requireAdmin, async (req, res) => {
  const testKey = /_test_/.test(config.stripeKey);
  const out = [];
  for (const [username, role] of [['TestBettor', 'bettor'], ['TestFan', 'fan']]) {
    const old = findUser(username);
    if (old && !old.test) return bad(res, `The name ${username} already belongs to a real account.`);
    const password = 'Test-' + randomBytes(9).toString('base64url') + '7';
    const u = old || { username, email: username.toLowerCase() + '@test.invalid', role, birthday: '1990-01-01', state: 'NJ', verify: 'none', emailVerified: false, strikes: 0, banned: false, created: Date.now(), termsVersion: TERMS_VERSION, termsAt: Date.now(), test: true };
    u.passHash = await hashPassword(password);
    if (role === 'bettor') {
      db().profiles[username] ||= { bio: 'Test account (only admins and test accounts can see it).', sports: ['nba', 'nfl'], price: 10 };
      u.bettorAt ||= Date.now();
      if (testKey) { u.verify = 'verified'; u.idVerified = true; u.verifiedAt ||= Date.now(); } // so subscriber slips and test subscriptions work
    }
    db().users[username] = u;
    out.push({ username, role, password });
  }
  save();
  res.json({ accounts: out, testMode: testKey });
});

content.post('/admin/verify', requireAdmin, (req, res) => {
  const u = db().users[req.body?.username];
  if (!u) return bad(res, 'User not found.', 404);
  const v = req.body?.v === 'verified' ? 'verified' : 'none';
  // With real payments on, only IDs that went through the ID check can be approved. In test mode an admin can
  // mark any account verified, so test subscriptions work before the ID partner is connected.
  if (v === 'verified' && u.verify !== 'pending' && !/_test_/.test(config.stripeKey)) return bad(res, 'Only accounts that sent their ID can be approved.');
  u.verify = v; u.idVerified = v === 'verified';
  if (v === 'verified') u.verifiedAt = Date.now();
  save();
  res.json({ ok: true });
});

// Admin: send a test email to yourself, to check email works on the live server.
content.post('/admin/test-email', requireAdmin, async (req, res) => {
  const to = req.user.email;
  if (!to) return bad(res, 'Your account has no email address.');
  const mode = mailMode();
  try {
    await sendMail({
      to, subject: 'Chalk & Gold test email',
      text: 'If you can read this, the Chalk & Gold server can send email. Confirmation, password reset and price-change emails will arrive like this one.',
      html: '<p>If you can read this, the Chalk &amp; Gold server can send email.</p><p>Confirmation, password reset and price-change emails will arrive like this one.</p>',
    });
  } catch (e) {
    console.error('test email failed', e.message);
    let why = e.message;
    if (/ETIMEDOUT|ECONNREFUSED|ECONNRESET|Greeting never received|Connection timeout/i.test(why)) why = 'The server couldn’t reach the email service. On Railway this means SMTP is blocked: the workspace must be on Pro (then redeploy), or use RESEND_API_KEY instead.';
    else if (/Invalid login|Username and Password not accepted|535/i.test(why)) why = 'Google rejected the login. SMTP_USER must be your full address and SMTP_PASS the 16-letter App Password (no spaces), not your normal password.';
    return bad(res, 'Could not send: ' + why, 502);
  }
  res.json({ ok: true, mode, to });
});
