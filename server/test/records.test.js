// Bettor records are calculated on the server from graded slips: W-L-P, this month, 90 days, flat units, ungraded count.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.APP_URL ||= 'http://localhost:8765';
process.env.STRIPE_SECRET_KEY ||= 'sk_test_unused';
delete process.env.SMTP_HOST; delete process.env.RESEND_API_KEY;
const { app } = await import('../src/app.js');
const { reset, put, db } = await import('../src/db.js');
const { bettorRecords, monthStart, slipUnits } = await import('../src/records.js');

const D = 86400000;
let server, base;
async function call(path, { body, j } = {}) {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(j?.cookie ? { Cookie: j.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie?.() || []) if (j) j.cookie = c.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => null) };
}
const slip = (id, bettor, startsAt, result, odds = ['-110']) => put('slips', id, { id, bettor, sport: 'nba', kind: odds.length > 1 ? 'parlay' : 'straight', legs: odds.map((o) => ({ pick: 'X', odds: o })), odds: '', stake: 50, startsAt, postedAt: startsAt - D, visibility: 'free', note: '', photo: '', result });

before(() => { reset(); server = app.listen(0); base = 'http://localhost:' + server.address().port; });
after(() => server.close());

test('flat units: win at -110 = +0.91, win at +150 = +1.5, 2-leg parlay, loss = -1, push = 0', () => {
  assert.equal(slipUnits({ result: 'won', legs: [{ odds: '-110' }] }).toFixed(2), '0.91');
  assert.equal(slipUnits({ result: 'won', legs: [{ odds: '+150' }] }).toFixed(2), '1.50');
  assert.equal(slipUnits({ result: 'won', legs: [{ odds: '-110' }, { odds: '-110' }] }).toFixed(2), '2.64');
  assert.equal(slipUnits({ result: 'lost', legs: [{ odds: '+300' }] }), -1);
  assert.equal(slipUnits({ result: 'push', legs: [{ odds: '-110' }] }), 0);
});

test('records: all-time, this month, 90 days, last 5, ungraded, removed slips ignored', () => {
  const now = Date.now(), ms = monthStart(now);
  slip('r1', 'Ace', ms + 3600e3, 'won');                // this month (if month has started over an hour ago)
  slip('r2', 'Ace', now - 2 * 3600e3, 'lost');           // this month
  slip('r3', 'Ace', now - 3 * 3600e3, 'push');
  slip('r4', 'Ace', ms - 5 * D, 'won', ['+150']);        // last month, inside 90 days
  slip('r5', 'Ace', now - 120 * D, 'lost');              // older than 90 days
  slip('r6', 'Ace', now - 2 * D, 'pending');             // ungraded a day after the game
  slip('r7', 'Ace', now - 3600e3, 'pending');            // just started: not overdue yet
  put('slips', 'r8', { ...db().slips.r7, id: 'r8', removed: true }); // taken down before grading: doesn't count
  const r = bettorRecords(now).Ace;
  assert.deepEqual(r.record, { w: 2, l: 2, p: 1 });
  assert.equal(r.all.units, 0.41); // +0.91 -1 +0 +1.5 -1
  assert.equal(r.all.roi, 10.2); // 0.41 units over 4 slips that won or lost
  assert.equal(r.removed, 1);
  assert.equal(r.d90.w, 2); assert.equal(r.d90.l, 1); assert.equal(r.d90.units, 1.41);
  assert.equal(r.ungraded, 1);
  assert.equal(r.last5.length, 5);
  if (now - ms > 3 * 3600e3) { assert.deepEqual([r.month.w, r.month.l, r.month.p], [1, 1, 1]); assert.equal(r.month.units, -0.09); }
});

test('a graded slip that gets removed still counts, so removing can’t hide a loss', () => {
  slip('b1', 'Bee', Date.now() - 2 * D, 'won');
  put('slips', 'b2', { id: 'b2', bettor: 'Bee', sport: 'nba', kind: 'straight', legs: [{ pick: 'X', odds: '-110' }], stake: 50, startsAt: Date.now() - D, postedAt: Date.now() - 2 * D, visibility: 'free', result: 'lost', removed: true });
  const r = bettorRecords().Bee;
  assert.deepEqual(r.record, { w: 1, l: 1, p: 0 }); assert.equal(r.removed, 1);
});

test('monthStart is midnight New York time on the 1st', () => {
  const t = monthStart(Date.UTC(2026, 6, 15)); // July: daylight time
  assert.equal(new Date(t).toISOString(), '2026-07-01T04:00:00.000Z');
  assert.equal(new Date(monthStart(Date.UTC(2026, 11, 15))).toISOString(), '2026-12-01T05:00:00.000Z');
});

test('bootstrap sends server records, and grades are final for the bettor', async () => {
  const j = {};
  const s = await call('/api/auth/signup', { j, body: { username: 'GradeMe', email: 'grade.me@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role: 'bettor', terms: true } });
  assert.equal(s.status, 200, JSON.stringify(s.json));
  slip('g1', 'GradeMe', Date.now() - 3600e3, 'pending');
  assert.equal((await call('/api/slips/g1/grade', { j, body: { result: 'lost' } })).status, 200);
  const again = await call('/api/slips/g1/grade', { j, body: { result: 'won' } });
  assert.equal(again.status, 400);
  assert.match(again.json.error, /final/);
  const b = (await call('/api/bootstrap', { j })).json.bettors.find((x) => x.handle === 'GradeMe');
  assert.equal(b.serverRecord, true);
  assert.deepEqual(b.record, { w: 0, l: 1, p: 0 });
  assert.equal(b.all.units, -1);
});
