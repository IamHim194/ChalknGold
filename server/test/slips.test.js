// Slip share links: only real sportsbooks, book worked out on the server, locked slips say "linked" without the link.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.APP_URL ||= 'http://localhost:8765';
process.env.STRIPE_SECRET_KEY ||= 'sk_test_unused';
delete process.env.SMTP_HOST; delete process.env.RESEND_API_KEY;
const { app } = await import('../src/app.js');
const { reset, db, save } = await import('../src/db.js');
const { bookForUrl } = await import('../src/books.js');

let server, base;
async function call(path, { body, j } = {}) {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(j?.cookie ? { Cookie: j.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie?.() || []) if (j) j.cookie = c.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => null) };
}
const slipBody = (o = {}) => ({ legs: [{ pick: 'Celtics -4.5', odds: '-110' }], stake: 50, startsAt: Date.now() + 3600e3, sport: 'nba', visibility: 'free', ...o });

before(() => { reset(); server = app.listen(0); base = 'http://localhost:' + server.address().port; });
after(() => server.close());

test('bookForUrl: real sportsbook domains only, https only', () => {
  assert.equal(bookForUrl('https://sportsbook.draftkings.com/share/abc').book.id, 'dk');
  assert.equal(bookForUrl('https://fanduel.com/x').book.id, 'fd');
  assert.equal(bookForUrl('http://sportsbook.draftkings.com/x'), null);          // not https
  assert.equal(bookForUrl('https://draftkings.com.evil.io/x'), null);           // look-alike domain
  assert.equal(bookForUrl('https://notdraftkings.com/x'), null);
  assert.equal(bookForUrl('https://user:pw@draftkings.com/x'), null);
  assert.equal(bookForUrl('javascript:alert(1)'), null);
  assert.equal(bookForUrl('https://kalshi.com/markets/kxnbagame/abc').book.id, 'kalshi');
  assert.equal(bookForUrl('https://kalshi.com.evil.io/x'), null);
});

test('posting: fake share link refused; real one accepted with the book set by the server', async () => {
  const j = {};
  assert.equal((await call('/api/auth/signup', { j, body: { username: 'LinkGuy', email: 'link.guy@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role: 'bettor', terms: true } })).status, 200);
  const bad = await call('/api/slips', { j, body: slipBody({ shareUrl: 'https://evil.example/fake-slip', book: 'dk' }) });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /sportsbook/);
  const ok = await call('/api/slips', { j, body: slipBody({ shareUrl: 'https://sportsbook.fanduel.com/share/xyz', book: 'dk' }) });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(ok.json.slip.book, 'fd'); // the browser said dk; the link says FanDuel
  const none = await call('/api/slips', { j, body: slipBody() });
  assert.equal(none.status, 200);
  assert.equal(none.json.slip.book, '');
});

test('locked subscriber slip shows it is linked (and which book) but not the link', async () => {
  const j = {};
  await call('/api/auth/signup', { j, body: { username: 'PaidGuy', email: 'paid.guy@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role: 'bettor', terms: true } });
  db().users.PaidGuy.verify = 'verified'; save();
  const r = await call('/api/slips', { j, body: slipBody({ visibility: 'subs', shareUrl: 'https://sportsbook.draftkings.com/share/secret123' }) });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const fan = {};
  await call('/api/auth/signup', { j: fan, body: { username: 'Looker', email: 'looker@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role: 'fan', terms: true } });
  const seen = (await call('/api/bootstrap', { j: fan })).json.slips.find((s) => s.id === r.json.slip.id);
  assert.equal(seen.locked, true);
  assert.equal(seen.linked, true);
  assert.equal(seen.book, 'dk');
  assert.equal(seen.shareUrl, undefined);
  assert.doesNotMatch(JSON.stringify(seen), /secret123/);
});

test('combined odds are calculated on the server from the legs', async () => {
  const j = {};
  await call('/api/auth/signup', { j, body: { username: 'OddsGuy', email: 'odds.guy@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role: 'bettor', terms: true } });
  const one = await call('/api/slips', { j, body: slipBody({ odds: '+9999' }) });
  assert.equal(one.json.slip.odds, '-110');
  const two = await call('/api/slips', { j, body: slipBody({ legs: [{ pick: 'A', odds: '-110' }, { pick: 'B', odds: '-110' }], odds: '+9999' }) });
  assert.equal(two.json.slip.odds, '+264');
});
