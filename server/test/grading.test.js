// Auto-grading from final scores: menu picks (moneyline / spread / over-under) can't be graded by hand.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.APP_URL ||= 'http://localhost:8765';
process.env.STRIPE_SECRET_KEY ||= 'sk_test_unused';
delete process.env.SMTP_HOST; delete process.env.RESEND_API_KEY;
const { app } = await import('../src/app.js');
const { reset, db, save } = await import('../src/db.js');
const { legResult, syncScores, leaguesToCheck, SCORE_WAIT, expectedEnd } = await import('../src/grading.js');
const { bettorRecords, slipDecimal } = await import('../src/records.js');

let server, base;
async function call(path, { body, j } = {}) {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(j?.cookie ? { Cookie: j.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie?.() || []) if (j) j.cookie = c.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => null) };
}
const signup = (j, username, role = 'fan') => call('/api/auth/signup', { j, body: { username, email: username.toLowerCase() + '@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role, terms: true } });
const H = 3600e3;
const game = (id, sport, inHours, extra = {}) => { db().games[id] = { id, sport, away: 'Bills', home: 'Chiefs', startsAt: Date.now() + inHours * H, status: 'scheduled', source: 'odds', league: 'americanfootball_nfl', ...extra }; save(); };
const post = (j, legs, sport = 'nfl') => call('/api/slips', { j, body: { sport, legs, stake: 100, visibility: 'free' } });
const startNow = (id, hoursAgo) => { db().games[id].startsAt = Date.now() - hoursAgo * H; for (const sl of Object.values(db().slips)) if (sl.legs.some((l) => l.gameId === id)) sl.startsAt = db().games[id].startsAt; save(); };
const scoresFeed = (events) => async () => ({ ok: true, status: 200, headers: { get: (n) => (n === 'x-requests-remaining' ? '400' : null) }, json: async () => events });

const bet = {}, boss = {};
before(async () => {
  reset(); server = app.listen(0); base = 'http://localhost:' + server.address().port;
  await signup(bet, 'GradeGuy', 'bettor'); await signup(boss, 'ChiefJudge'); db().users.ChiefJudge.role = 'admin'; save();
});
after(() => server.close());

test('menu picks get their text from the game and are checked', async () => {
  game('odds_g1', 'nfl', 2);
  const r = await post(bet, [{ gameId: 'odds_g1', market: 'spread', side: 'away', line: -3.5, odds: '-110', pick: 'ignored' }, { gameId: 'odds_g1', market: 'total', side: 'over', line: 47.5, odds: '-110' }, { gameId: 'odds_g1', market: 'ml', side: 'home', odds: '+120' }]);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.slip.legs.map((l) => l.pick), ['Bills -3.5', 'Over 47.5', 'Chiefs ML']);
  assert.ok(r.json.slip.legs.every((l) => l.auto));
  assert.match((await post(bet, [{ gameId: 'odds_g1', market: 'spread', side: 'away', line: -3.3, odds: '-110' }])).json.error, /half points/);
  assert.match((await post(bet, [{ gameId: 'odds_g1', market: 'total', side: 'sideways', line: 40, odds: '-110' }])).json.error, /Over or Under/);
  assert.match((await post(bet, [{ gameId: 'odds_g1', market: 'ml', side: 'draw', odds: '+250' }])).json.error, /only a pick in soccer/);
  // typed picks still work (graded by the bettor)
  const typed = await post(bet, [{ gameId: 'odds_g1', pick: 'Mahomes 2+ TDs', odds: '+150' }]);
  assert.equal(typed.status, 200); assert.ok(!typed.json.slip.legs[0].auto);
});

test('results from the final score', () => {
  const g = { sport: 'nfl', final: { home: 24, away: 21 } }; // Chiefs 24, Bills 21
  assert.equal(legResult({ market: 'spread', side: 'away', line: 3.5 }, g), 'won');
  assert.equal(legResult({ market: 'spread', side: 'away', line: 3 }, g), 'push');
  assert.equal(legResult({ market: 'spread', side: 'home', line: -3.5 }, g), 'lost');
  assert.equal(legResult({ market: 'total', side: 'over', line: 44.5 }, g), 'won');
  assert.equal(legResult({ market: 'total', side: 'under', line: 45 }, g), 'push');
  assert.equal(legResult({ market: 'ml', side: 'home' }, g), 'won');
  const tie = { sport: 'soccer', final: { home: 1, away: 1 } };
  assert.equal(legResult({ market: 'ml', side: 'home' }, tie), 'lost'); // 3-way: a draw loses
  assert.equal(legResult({ market: 'ml', side: 'draw' }, tie), 'won');
  assert.equal(legResult({ market: 'ml', side: 'home' }, { sport: 'nfl', final: { home: 20, away: 20 } }), 'push');
});

test('the bettor can’t grade a menu slip; the score feed grades it', async () => {
  game('odds_g2', 'nfl', 2);
  const s = (await post(bet, [{ gameId: 'odds_g2', market: 'spread', side: 'away', line: 3.5, odds: '-110' }])).json.slip;
  startNow('odds_g2', 1); // in progress
  assert.match((await call('/api/slips/' + s.id + '/grade', { j: bet, body: { result: 'won' } })).json.error, /grades itself/);
  assert.deepEqual(leaguesToCheck(), []); // not over yet: no credits spent
  startNow('odds_g2', 4); // should be over
  assert.deepEqual(leaguesToCheck(), ['americanfootball_nfl']);
  const r = await syncScores({ key: 'k', fetchImpl: scoresFeed([{ id: 'g2', completed: true, scores: [{ name: 'Chiefs', score: '27' }, { name: 'Bills', score: '17' }] }]) });
  assert.equal(r.finals, 1);
  const done = db().slips[s.id];
  assert.equal(done.result, 'lost'); assert.equal(done.gradedBy, 'auto'); assert.equal(done.legs[0].result, 'lost');
  assert.match((await call('/api/slips/' + s.id + '/grade', { j: bet, body: { result: 'won' } })).json.error, /already graded/);
});

test('a parlay with a push pays without that pick; all-push is a push', async () => {
  game('odds_g3', 'nfl', 2);
  const s = (await post(bet, [{ gameId: 'odds_g3', market: 'spread', side: 'away', line: 3, odds: '-110' }, { gameId: 'odds_g3', market: 'total', side: 'over', line: 40.5, odds: '+100' }])).json.slip;
  startNow('odds_g3', 4);
  await syncScores({ key: 'k', fetchImpl: scoresFeed([{ id: 'g3', completed: true, scores: [{ name: 'Chiefs', score: '24' }, { name: 'Bills', score: '21' }] }]) });
  const done = db().slips[s.id];
  assert.equal(done.result, 'won'); assert.deepEqual(done.legs.map((l) => l.result), ['push', 'won']);
  assert.equal(slipDecimal(done), 2); // only the +100 pick counts
});

test('a slip with a typed pick: computer grades the menu picks, bettor grades the rest', async () => {
  game('odds_g4', 'nfl', 2); game('odds_g5', 'nfl', 2);
  const a = (await post(bet, [{ gameId: 'odds_g4', market: 'ml', side: 'home', odds: '-150' }, { gameId: 'odds_g4', pick: 'Kelce 80+ yards', odds: '+120' }])).json.slip;
  const b = (await post(bet, [{ gameId: 'odds_g5', market: 'ml', side: 'home', odds: '-150' }, { gameId: 'odds_g5', pick: 'Kelce 80+ yards', odds: '+120' }])).json.slip;
  startNow('odds_g4', 4); startNow('odds_g5', 4);
  assert.match((await call('/api/slips/' + a.id + '/grade', { j: bet, body: { result: 'won' } })).json.error, /Wait for the final score/);
  await syncScores({ key: 'k', fetchImpl: scoresFeed([
    { id: 'g4', completed: true, scores: [{ name: 'Chiefs', score: '30' }, { name: 'Bills', score: '10' }] },
    { id: 'g5', completed: true, scores: [{ name: 'Chiefs', score: '3' }, { name: 'Bills', score: '10' }] }]) });
  assert.equal(db().slips[a.id].result, 'pending'); // menu pick won; the typed pick is the bettor's call
  assert.equal((await call('/api/slips/' + a.id + '/grade', { j: bet, body: { result: 'won' } })).status, 200);
  assert.equal(db().slips[a.id].gradedBy, 'bettor');
  assert.equal(db().slips[b.id].result, 'lost'); assert.equal(db().slips[b.id].gradedBy, 'auto'); // menu pick lost: slip lost
});

test('if no score comes in, the bettor may grade after the wait; admins can type a score', async () => {
  game('odds_g6', 'nfl', 2); game('hand_g7', 'nfl', 2, { source: 'admin' });
  const s = (await post(bet, [{ gameId: 'odds_g6', market: 'ml', side: 'away', odds: '+140' }])).json.slip;
  const t = (await post(bet, [{ gameId: 'hand_g7', market: 'total', side: 'under', line: 50.5, odds: '-110' }])).json.slip;
  const g = db().games.odds_g6; startNow('odds_g6', (expectedEnd(g) - g.startsAt + SCORE_WAIT) / H + 1);
  assert.equal((await call('/api/slips/' + s.id + '/grade', { j: bet, body: { result: 'won' } })).status, 200);
  startNow('hand_g7', 4);
  const r = await call('/api/admin/games/hand_g7/final', { j: boss, body: { home: 20, away: 13 } });
  assert.equal(r.status, 200); assert.equal(r.json.graded, 1);
  assert.equal(db().slips[t.id].result, 'won'); assert.equal(db().slips[t.id].gradedBy, 'auto');
  assert.equal((await call('/api/admin/games/hand_g7/final', { j: bet, body: { home: 1, away: 1 } })).status, 403);
  assert.ok(bettorRecords().GradeGuy.record.w >= 2);
});
