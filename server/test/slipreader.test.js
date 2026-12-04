// Reading a bet slip screenshot to fill in the post form. Claude is replaced by a fake that returns what it "read".
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.APP_URL ||= 'http://localhost:8765';
process.env.STRIPE_SECRET_KEY ||= 'sk_test_unused';
delete process.env.ANTHROPIC_API_KEY; delete process.env.SMTP_HOST; delete process.env.RESEND_API_KEY;
const { app } = await import('../src/app.js');
const { reset, db, save } = await import('../src/db.js');
const { setSlipClient, teamScore, READS_PER_DAY } = await import('../src/slipreader.js');

let server, base;
async function call(path, { body, j } = {}) {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(j?.cookie ? { Cookie: j.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie?.() || []) if (j) j.cookie = c.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => null) };
}
const signup = (j, username, role = 'fan') => call('/api/auth/signup', { j, body: { username, email: username.toLowerCase() + '@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role, terms: true } });
const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
const M = 60e3, H = 60 * M;
const game = (id, sport, away, home, startsAt) => { db().games[id] = { id, sport, away, home, startsAt, status: 'scheduled', source: 'odds' }; };

// Fake Claude: returns the next canned reading and remembers the request.
let reply = null, lastReq = null, calls = 0;
const fake = { beta: { messages: { create: async (req) => { lastReq = req; calls++; return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(reply) }] }; } } } };
const slip = (legs, over = {}) => ({ is_bet_slip: true, sportsbook: 'FanDuel', sport: 'nba', live: false, stake: '$50.00', legs, ...over });
const leg = (o) => ({ bet_type: 'other', team: '', matchup: '', side: '', line: '', odds: '', description: '', ...o });
const read = async (j, r) => { reply = r; return call('/api/slips/read', { j, body: { photo: PHOTO } }); };

const bet = {}, fan = {};
before(async () => {
  reset(); server = app.listen(0); base = 'http://localhost:' + server.address().port;
  await signup(bet, 'ReadRita', 'bettor'); await signup(fan, 'FanRead');
  game('odds_n1', 'nba', 'Brooklyn Nets', 'Orlando Magic', Date.now() + 3 * H);
  game('odds_n2', 'nba', 'Los Angeles Lakers', 'Boston Celtics', Date.now() + 5 * H);
  game('odds_n3', 'nba', 'Chicago Bulls', 'Atlanta Hawks', Date.now() - 30 * M); // in progress
  game('odds_f1', 'nfl', 'Buffalo Bills', 'Kansas City Chiefs', Date.now() + 26 * H);
  save();
});
after(() => server.close());

test('off until ANTHROPIC_API_KEY is set', async () => {
  assert.equal((await call('/api/bootstrap', { j: bet })).json.readSlip, false);
  assert.equal((await read(bet, slip([]))).status, 503);
  setSlipClient(fake);
  assert.equal((await call('/api/bootstrap', { j: bet })).json.readSlip, true);
  assert.equal((await call('/api/bootstrap', { j: fan })).json.readSlip, false);
});

test('team names match the schedule by full name, nickname or short form', () => {
  assert.equal(teamScore('Brooklyn Nets', 'Brooklyn Nets'), 3);
  assert.equal(teamScore('Brooklyn Nets', 'BKN Nets +6.5'), 2);
  assert.equal(teamScore('Los Angeles Lakers', 'LA Lakers'), 2);
  assert.equal(teamScore('Brooklyn Nets', 'Orlando Magic'), 0);
});

test('a straight bet: spread pick on our schedule fills in as a menu pick', async () => {
  const r = await read(bet, slip([leg({ bet_type: 'spread', team: 'BKN Nets', matchup: 'BKN Nets @ ORL Magic', side: 'team', line: '+6.5', odds: '−115', description: 'Nets +6.5' })]));
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.sport, 'nba'); assert.equal(r.json.stake, '50'); assert.equal(r.json.live, false); assert.equal(r.json.book, 'FanDuel');
  assert.deepEqual(r.json.legs, [{ pick: 'Nets +6.5', odds: '-115', gameId: 'odds_n1', market: 'spread', side: 'away', line: 6.5 }]);
  assert.deepEqual(r.json.notes, []);
  // the picture went to Claude as an image, asking for structured output
  assert.equal(lastReq.messages[0].content[0].type, 'image');
  assert.equal(lastReq.messages[0].content[0].source.media_type, 'image/jpeg');
  assert.equal(lastReq.output_config.format.type, 'json_schema');
});

test('a parlay: moneyline, total, a prop, and a pick we can’t place', async () => {
  const r = await read(bet, slip([
    leg({ bet_type: 'moneyline', team: 'Boston Celtics', matchup: 'Lakers @ Celtics', side: 'team', odds: '-160', description: 'Celtics ML' }),
    leg({ bet_type: 'total', matchup: 'Nets @ Magic', side: 'under', line: '214.5', odds: 'EVEN', description: 'Under 214.5' }),
    leg({ bet_type: 'other', team: 'Los Angeles Lakers', matchup: 'Lakers @ Celtics', odds: '+150', description: 'LeBron James 25+ Points' }),
    leg({ bet_type: 'moneyline', team: 'Miami Heat', matchup: 'Heat @ Knicks', side: 'team', odds: '', description: 'Heat ML' }),
  ]));
  const [a, b, c, d] = r.json.legs;
  assert.deepEqual(a, { pick: 'Celtics ML', odds: '-160', gameId: 'odds_n2', market: 'ml', side: 'home', line: '' });
  assert.deepEqual(b, { pick: 'Under 214.5', odds: '+100', gameId: 'odds_n1', market: 'total', side: 'under', line: 214.5 });
  assert.deepEqual(c, { pick: 'LeBron James 25+ Points', odds: '+150', gameId: 'odds_n2', market: 'other' });
  assert.deepEqual(d, { pick: 'Heat ML', odds: '', gameId: '' });
  assert.equal(r.json.notes.length, 2); // missing odds, game not on the schedule
});

test('sport comes from the matched game; a game in progress makes it a live bet', async () => {
  const nfl = await read(bet, slip([leg({ bet_type: 'spread', team: 'Kansas City Chiefs', side: 'team', line: '-2.5', odds: '-110', description: 'Chiefs -2.5' })], { sport: '' }));
  assert.equal(nfl.json.sport, 'nfl'); assert.equal(nfl.json.legs[0].side, 'home');
  const lv = await read(bet, slip([leg({ bet_type: 'moneyline', team: 'Chicago Bulls', side: 'team', odds: '+210', description: 'Bulls ML' })]));
  assert.equal(lv.json.live, true); assert.equal(lv.json.legs[0].gameId, 'odds_n3');
});

test('not a slip, refusals, fans and the daily limit', async () => {
  assert.match((await read(bet, { is_bet_slip: false, sportsbook: '', sport: '', live: false, stake: '', legs: [] })).json.error, /doesn’t look like a bet slip/);
  assert.equal((await read(fan, slip([]))).status, 403);
  assert.match((await call('/api/slips/read', { j: bet, body: { photo: 'nope' } })).json.error, /screenshot/);
  const refuse = { beta: { messages: { create: async () => ({ stop_reason: 'refusal', content: [] }) } } };
  setSlipClient(refuse);
  assert.match((await read(bet, slip([]))).json.error, /Couldn’t read/);
  setSlipClient(fake);
  const before = calls;
  let last;
  for (let i = 0; i < READS_PER_DAY + 2; i++) last = await read(bet, slip([leg({ description: 'x', odds: '+100' })]));
  assert.match(last.json.error, /today’s slip reads/);
  assert.ok(calls - before <= READS_PER_DAY);
});
