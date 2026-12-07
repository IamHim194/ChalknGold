// Ticket payout: books (and Kalshi combos) can price a parlay as one bet, so the bettor can enter the payout instead.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.APP_URL ||= 'http://localhost:8765';
process.env.STRIPE_SECRET_KEY ||= 'sk_test_unused';
delete process.env.SMTP_HOST; delete process.env.RESEND_API_KEY;
const { app } = await import('../src/app.js');
const { reset, db, save } = await import('../src/db.js');
const { slipDecimal, slipUnits } = await import('../src/records.js');

let server, base;
async function call(path, { body, j } = {}) {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(j?.cookie ? { Cookie: j.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie?.() || []) if (j) j.cookie = c.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => null) };
}
const bet = {}, fan = {};
const legs = [{ pick: 'Darnold 175+', odds: '-488' }, { pick: 'Lamb 50+', odds: '-400' }, { pick: 'Charbonnet 50+', odds: '-335' }, { pick: 'Over 36.5', odds: '-809' }];
const post = (extra) => call('/api/slips', { j: bet, body: { sport: 'nfl', legs, stake: 249.98, visibility: 'free', startsAt: Date.now() + 3600e3, ...extra } });
before(async () => {
  reset(); server = app.listen(0); base = 'http://localhost:' + server.address().port;
  await call('/api/auth/signup', { j: bet, body: { username: 'KalshiGuy', email: 'k@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role: 'bettor', terms: true } });
  await call('/api/auth/signup', { j: fan, body: { username: 'NosyFan', email: 'n@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role: 'fan', terms: true } });
});
after(() => server.close());

test('without a payout the picks multiply; with one, the ticket wins', async () => {
  assert.equal((await post()).json.slip.odds, '+120');
  const r = await post({ payout: '$504.54' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.slip.odds, '+102'); assert.equal(r.json.slip.totalOdds, '+102');
  const s = db().slips[r.json.slip.id];
  s.result = 'won'; assert.ok(Math.abs(slipUnits(s) - 1.02) < 0.01);
});

test('silly payouts are refused', async () => {
  assert.equal((await post({ payout: '100' })).status, 400);   // less than the stake
  assert.equal((await post({ payout: '5000' })).status, 400);  // way over what the picks pay
});

test('a pushed pick comes out of the ticket total in proportion', () => {
  const s = { legs: legs.map((l, i) => ({ ...l, result: i === 3 ? 'push' : 'won' })), totalOdds: '+102' };
  const want = (1 + 102 / 100) / (1 + 100 / 809);
  assert.ok(Math.abs(slipDecimal(s) - want) < 1e-9);
});

test('the bettor can fix the payout until the game starts, then it locks', async () => {
  const id = (await post()).json.slip.id;
  assert.equal((await call('/api/slips/' + id + '/payout', { j: fan, body: { payout: 504.54 } })).status, 403);
  let r = await call('/api/slips/' + id + '/payout', { j: bet, body: { payout: 504.54 } });
  assert.equal(r.status, 200); assert.equal(r.json.slip.odds, '+102');
  r = await call('/api/slips/' + id + '/payout', { j: bet, body: { payout: '' } });
  assert.equal(r.json.slip.odds, '+120');
  db().slips[id].startsAt = Date.now() - 1000; save();
  assert.equal((await call('/api/slips/' + id + '/payout', { j: bet, body: { payout: 504.54 } })).status, 400);
});
