// Our game schedule: synced from The Odds API, edited by admins, and used to set slip start times.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.APP_URL ||= 'http://localhost:8765';
process.env.STRIPE_SECRET_KEY ||= 'sk_test_unused';
delete process.env.SMTP_HOST; delete process.env.RESEND_API_KEY; delete process.env.ODDS_API_KEY;
const { app } = await import('../src/app.js');
const { reset, db, save } = await import('../src/db.js');
const { syncGames, importCsv, saveGame, upcomingGames } = await import('../src/games.js');

const H = 3600e3;
let server, base;
async function call(path, { body, j } = {}) {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(j?.cookie ? { Cookie: j.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie?.() || []) if (j) j.cookie = c.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => null) };
}
const signup = async (username, role = 'bettor') => { const j = {}; const r = await call('/api/auth/signup', { j, body: { username, email: username.toLowerCase() + '@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role, terms: true } }); assert.equal(r.status, 200, JSON.stringify(r.json)); return j; };

before(() => { reset(); server = app.listen(0); base = 'http://localhost:' + server.address().port; });
after(() => server.close());

test('sync: stores upcoming games from The Odds API and leaves admin-fixed games alone', async () => {
  const now = Date.now(), t = Math.floor((now + 5 * H) / 1000);
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(url);
    const body = url.includes('basketball_nba/') ? [{ id: 'ev1', commence_time: t, home_team: 'Boston Celtics', away_team: 'New York Knicks' }, { id: 'ev2', commence_time: t + 3600, home_team: 'Miami Heat', away_team: 'Orlando Magic' }] : [];
    return new Response(JSON.stringify(body), { status: 200, headers: { 'x-requests-last': '0', 'x-requests-remaining': '500' } });
  };
  const r = await syncGames({ key: 'k', fetchImpl, now });
  assert.equal(r.added, 2);
  assert.ok(seen.every((u) => u.startsWith('https://api.the-odds-api.com/v4/sports/') && u.includes('/events?')));
  const g = db().games.odds_ev1;
  assert.equal(g.sport, 'nba'); assert.equal(g.home, 'Boston Celtics'); assert.equal(g.startsAt, t * 1000);
  saveGame({ id: 'odds_ev1', startsAt: g.startsAt + H }); // admin moves the game
  await syncGames({ key: 'k', fetchImpl, now });
  assert.equal(db().games.odds_ev1.startsAt, t * 1000 + H); // sync didn't undo it
  assert.equal(upcomingGames({ sport: 'nba' }).length, 2);
});

test('CSV import: good lines added, bad lines explained, duplicates not doubled', () => {
  const csv = 'sport,away,home,start\nnfl,Bills,Chiefs,2099-12-13T16:25:00-05:00\nnfl,Bills,Chiefs,2099-12-13T16:25:00-05:00\nnfl,Jets,Giants,tomorrow\n';
  const r = importCsv(csv);
  assert.equal(r.added, 1);
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0], /Line 4/);
});

test('posting with a game: start time comes from the schedule; postponed and started games refused', async () => {
  const j = await signup('GamePoster');
  const g = saveGame({ sport: 'nba', away: 'Lakers', home: 'Suns', startsAt: Date.now() + 3 * H });
  const ok = await call('/api/slips', { j, body: { sport: 'nba', stake: 20, visibility: 'free', startsAt: Date.now() + 99 * H, legs: [{ pick: 'Lakers ML', odds: '+120', gameId: g.id }] } });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(ok.json.slip.startsAt, g.startsAt); // not the bettor's time
  assert.equal(ok.json.slip.timeVerified, true);
  assert.equal(ok.json.slip.legs[0].game, 'Lakers @ Suns');
  // Parlay with an unlisted game: locks at the earliest time, not verified.
  const mixed = await call('/api/slips', { j, body: { sport: 'nba', stake: 20, visibility: 'free', startsAt: Date.now() + H, legs: [{ pick: 'Lakers ML', odds: '+120', gameId: g.id }, { pick: 'Other', odds: '-110' }] } });
  assert.equal(mixed.status, 200);
  assert.equal(mixed.json.slip.timeVerified, false);
  assert.ok(mixed.json.slip.startsAt < g.startsAt);
  saveGame({ id: g.id, status: 'postponed' });
  const pp = await call('/api/slips', { j, body: { sport: 'nba', stake: 20, visibility: 'free', legs: [{ pick: 'Lakers ML', odds: '+120', gameId: g.id }] } });
  assert.equal(pp.status, 400); assert.match(pp.json.error, /schedule/);
  const past = saveGame({ sport: 'nba', away: 'A', home: 'B', startsAt: Date.now() - 60e3 });
  const late = await call('/api/slips', { j, body: { sport: 'nba', stake: 20, visibility: 'free', startsAt: Date.now() + H, legs: [{ pick: 'A ML', odds: '+120', gameId: past.id }] } });
  assert.equal(late.status, 400); assert.match(late.json.error, /already started/);
});

test('games list is public; admin game tools are admins only', async () => {
  assert.equal((await call('/api/games?sport=nba')).status, 200);
  const fan = await signup('JustAFan', 'fan');
  assert.equal((await call('/api/admin/games', { j: fan })).status, 403);
  assert.equal((await call('/api/admin/games', { j: fan, body: { sport: 'nba', away: 'X', home: 'Y', startsAt: Date.now() + H } })).status, 403);
  const adm = await signup('BossLady', 'fan');
  db().users.BossLady.role = 'admin'; save();
  const add = await call('/api/admin/games', { j: adm, body: { sport: 'nhl', away: 'Rangers', home: 'Bruins', startsAt: Date.now() + 2 * H } });
  assert.equal(add.status, 200, JSON.stringify(add.json));
  const list = await call('/api/admin/games', { j: adm });
  assert.ok(list.json.games.some((x) => x.home === 'Bruins'));
  assert.equal(list.json.sync.keySet, false);
});

test('home page list: all sports, next days only, with a count of open slips per game', async () => {
  const soon = saveGame({ sport: 'nhl', away: 'Kings', home: 'Ducks', startsAt: Date.now() + 2 * H });
  saveGame({ sport: 'mlb', away: 'Mets', home: 'Cubs', startsAt: Date.now() + 5 * 24 * H });
  const j = await signup('CountMe');
  await call('/api/slips', { j, body: { sport: 'nhl', stake: 10, visibility: 'free', legs: [{ pick: 'Kings ML', odds: '+110', gameId: soon.id }] } });
  const r = await call('/api/games?days=2&limit=50');
  assert.equal(r.status, 200);
  const g = r.json.games.find((x) => x.id === soon.id);
  assert.equal(g.slips, 1);
  assert.ok(!r.json.games.some((x) => x.home === 'Cubs')); // 5 days out
});

test('perSport keeps every sport on the home strip', async () => {
  for (let i = 0; i < 6; i++) saveGame({ sport: 'soccer', away: 'S' + i, home: 'T' + i, startsAt: Date.now() + (1 + i) * H });
  const nfl = saveGame({ sport: 'nfl', away: 'Bills', home: 'Jets', startsAt: Date.now() + 60 * H });
  const r = await call('/api/games?days=7&limit=30&perSport=4');
  assert.ok(r.json.games.some((g) => g.id === nfl.id));
  assert.ok(r.json.games.filter((g) => g.sport === 'soccer').length <= 4);
});
