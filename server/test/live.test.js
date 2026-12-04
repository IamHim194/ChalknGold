// Live bets: posted during a game, with guardrails so nobody can post once the result is basically known.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.APP_URL ||= 'http://localhost:8765';
process.env.STRIPE_SECRET_KEY ||= 'sk_test_unused';
process.env.ALERT_DELAY_MS = '60000';
delete process.env.SMTP_HOST; delete process.env.RESEND_API_KEY;
const { app } = await import('../src/app.js');
const { reset, db, save } = await import('../src/db.js');
const { bettorRecords } = await import('../src/records.js');
const { flushAllAlerts } = await import('../src/alerts.js');
const { readOutbox } = await import('../src/mailer.js');
const { writeFileSync, existsSync } = await import('node:fs');
const OUTBOX = new URL('../data/outbox.json', import.meta.url);
const clearBox = () => { if (existsSync(OUTBOX)) writeFileSync(OUTBOX, '[]'); };

let server, base;
async function call(path, { body, j } = {}) {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(j?.cookie ? { Cookie: j.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie?.() || []) if (j) j.cookie = c.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => null) };
}
const signup = (j, username, role = 'fan') => call('/api/auth/signup', { j, body: { username, email: username.toLowerCase() + '@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role, terms: true } });
const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
const M = 60e3;
const game = (id, sport, minsAgo) => { db().games[id] = { id, sport, away: 'Nets', home: 'Magic', startsAt: Date.now() - minsAgo * M, status: 'scheduled' }; save(); };
const live = (j, over = {}) => call('/api/slips', { j, body: { live: true, sport: 'nba', legs: [{ pick: 'Nets +6.5', odds: '-115', gameId: 'g-live' }], stake: 50, visibility: 'free', photo: PHOTO, ...over } });

const bet = {}, fan = {};
before(async () => {
  reset(); clearBox(); server = app.listen(0); base = 'http://localhost:' + server.address().port;
  await signup(bet, 'LiveLarry', 'bettor'); await signup(fan, 'FanL');
  db().users.FanL.emailVerified = true;
  db().subscriptions.s1 = { id: 's1', username: 'FanL', handle: 'LiveLarry', status: 'active' }; save();
  game('g-live', 'nba', 40);     // in progress, live window open (NBA: 105 min)
  game('g-late', 'nba', 110);    // too far into the game
  game('g-soon', 'nba', -60);    // starts in an hour
  game('g-ufc', 'ufc', 10);      // fights don't take live bets
});
after(() => server.close());

test('the live games list shows only games in their live window', async () => {
  const r = await call('/api/games?sport=nba&live=1');
  assert.deepEqual(r.json.games.map((g) => g.id), ['g-live']);
  assert.ok(r.json.games[0].liveUntil > Date.now());
});

test('a live bet on a game in progress posts, is marked live, and alerts subscribers right away', async () => {
  clearBox();
  const r = await live(bet);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.slip.live, true);
  assert.equal(r.json.slip.legs[0].live, true);
  assert.ok(r.json.slip.startsAt < Date.now());
  await new Promise((ok) => setTimeout(ok, 50)); // no 90-second wait for live bets
  const m = readOutbox().find((x) => x.to === 'fanl@example.com');
  assert.ok(m, 'alert sent right away');
  assert.match(m.subject, /^LIVE: LiveLarry posted a new NBA live bet/);
  assert.match(m.text, /LIVE bet, game in progress/);
});

test('live bet guardrails', async () => {
  assert.match((await live(bet, { legs: [{ pick: 'Nets ML', odds: '-110', gameId: 'g-late' }] })).json.error, /closed/);
  assert.match((await live(bet, { legs: [{ pick: 'Nets ML', odds: '-110', gameId: 'g-soon' }] })).json.error, /hasn’t started/);
  assert.match((await live(bet, { legs: [{ pick: 'Nets ML', odds: '-450', gameId: 'g-live' }] })).json.error, /shorter than −300/);
  assert.equal((await live(bet, { legs: [{ pick: 'Nets ML', odds: '-300', gameId: 'g-live' }] })).status, 200);
  assert.match((await live(bet, { photo: '' })).json.error, /screenshot/);
  assert.match((await live(bet, { legs: [{ pick: 'Nets ML', odds: '+120' }] })).json.error, /choose the game/);
  assert.match((await live(bet, { sport: 'ufc', legs: [{ pick: 'Silva', odds: '+120', gameId: 'g-ufc' }] })).json.error, /team sports/);
  const fanTry = await live(fan);
  assert.equal(fanTry.status, 403);
});

test('regular slips still can’t be posted after the start', async () => {
  const r = await call('/api/slips', { j: bet, body: { sport: 'nba', legs: [{ pick: 'Nets ML', odds: '+120', gameId: 'g-live' }], stake: 50, visibility: 'free' } });
  assert.match(r.json.error, /already started/);
});

test('live results count in the record and are also shown on their own', async () => {
  await flushAllAlerts();
  const ids = Object.values(db().slips).filter((s) => s.bettor === 'LiveLarry').map((s) => s.id);
  assert.equal((await call('/api/slips/' + ids[0] + '/grade', { j: bet, body: { result: 'won' } })).status, 200); // can grade right away
  assert.equal((await call('/api/slips/' + ids[1] + '/grade', { j: bet, body: { result: 'lost' } })).status, 200);
  const r = bettorRecords().LiveLarry;
  assert.deepEqual(r.record, { w: 1, l: 1, p: 0 });
  assert.equal(r.live.w, 1); assert.equal(r.live.l, 1);
});

test('admin test accounts: hidden from the public, no founding spot, can log in and post', async () => {
  const boss = {}, pub = {}, tb = {};
  await signup(boss, 'ChiefBoss'); db().users.ChiefBoss.role = 'admin'; save();
  await signup(pub, 'PublicPat');
  assert.equal((await call('/api/admin/test-accounts', { j: pub, body: {} })).status, 403);
  const r = await call('/api/admin/test-accounts', { j: boss, body: {} });
  assert.equal(r.status, 200);
  const bot = r.json.accounts.find((a) => a.username === 'TestBettor');
  assert.match(bot.password, /^Test-[\w-]+7$/);
  assert.ok(db().users.TestBettor.test && !(db().users.TestBettor.founding > 0));
  assert.equal(db().users.TestBettor.verify, 'verified'); // test Stripe key
  // log in and post
  assert.equal((await call('/api/auth/login', { j: tb, body: { name: 'TestBettor', password: bot.password } })).status, 200);
  assert.equal((await live(tb)).status, 200);
  // the public can't see it; admins and test accounts can
  const names = async (j) => (await call('/api/bootstrap', { j })).json.bettors.map((b) => b.handle);
  assert.ok(!(await names(pub)).includes('TestBettor'));
  assert.ok(!(await names({})).includes('TestBettor'));
  assert.ok((await names(boss)).includes('TestBettor'));
  assert.ok((await names(tb)).includes('TestBettor'));
  assert.ok(!(await call('/api/bootstrap', { j: pub })).json.slips.some((s) => s.bettor === 'TestBettor'));
  // clicking again resets the password; the old one stops working
  const r2 = await call('/api/admin/test-accounts', { j: boss, body: {} });
  assert.notEqual(r2.json.accounts[0].password, bot.password);
  assert.equal((await call('/api/auth/login', { j: {}, body: { name: 'TestBettor', password: bot.password } })).status, 401);
  // founding backfill skips test accounts
  const { backfillFounding } = await import('../src/founding.js');
  backfillFounding(); assert.ok(!(db().users.TestBettor.founding > 0));
});
