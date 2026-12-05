// Following a bettor (free) and the bell (free-pick emails), which only followers get.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.APP_URL ||= 'http://localhost:8765';
process.env.STRIPE_SECRET_KEY ||= 'sk_test_unused';
delete process.env.SMTP_HOST; delete process.env.RESEND_API_KEY;
const { app } = await import('../src/app.js');
const { reset, db, save } = await import('../src/db.js');
const { alertGroups } = await import('../src/alerts.js');

let server, base;
async function call(path, { body, j } = {}) {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(j?.cookie ? { Cookie: j.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie?.() || []) if (j) j.cookie = c.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => null) };
}
const signup = (j, username, role = 'fan') => call('/api/auth/signup', { j, body: { username, email: username.toLowerCase() + '@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role, terms: true } });
const followers = async (h) => (await call('/api/bootstrap')).json.bettors.find((b) => b.handle === h).followers;

const bet = {}, fan = {}, old = {};
before(async () => {
  reset(); server = app.listen(0); base = 'http://localhost:' + server.address().port;
  await signup(bet, 'FollowMe', 'bettor'); await signup(fan, 'FanFollow'); await signup(old, 'OldBell');
  db().users.FanFollow.emailVerified = true; db().users.OldBell.emailVerified = true;
  db().users.OldBell.notifyFree = ['FollowMe']; save(); // older account: bell only, counts as following
});
after(() => server.close());

test('follow, bell, unfollow', async () => {
  assert.equal(await followers('FollowMe'), 1);
  let r = await call('/api/me/follow', { j: fan, body: { handle: 'FollowMe', on: true } });
  assert.equal(r.status, 200); assert.deepEqual(r.json.me.follows, ['FollowMe']);
  assert.equal(await followers('FollowMe'), 2);
  // following alone sends no email; the bell does
  assert.ok(!alertGroups('FollowMe').free.some((u) => u.username === 'FanFollow'));
  await call('/api/me/notify', { j: fan, body: { handle: 'FollowMe', on: true } });
  assert.ok(alertGroups('FollowMe').free.some((u) => u.username === 'FanFollow'));
  // unfollowing turns the bell off too
  r = await call('/api/me/follow', { j: fan, body: { handle: 'FollowMe', on: false } });
  assert.deepEqual(r.json.me.follows, []); assert.deepEqual(r.json.me.notifyFree, []);
  assert.equal(await followers('FollowMe'), 1);
  // the bell on its own also follows
  r = await call('/api/me/notify', { j: fan, body: { handle: 'FollowMe', on: true } });
  assert.deepEqual(r.json.me.follows, ['FollowMe']);
});

test('can’t follow yourself, a fan, or while logged out', async () => {
  assert.equal((await call('/api/me/follow', { j: bet, body: { handle: 'FollowMe', on: true } })).status, 400);
  assert.equal((await call('/api/me/follow', { j: bet, body: { handle: 'FanFollow', on: true } })).status, 404);
  assert.equal((await call('/api/me/follow', { j: {}, body: { handle: 'FollowMe', on: true } })).status, 401);
});
