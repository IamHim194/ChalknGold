// Phone notifications (web push): devices are saved per user, and new slips notify subscribers and bell-on followers.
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
const { setPushSender } = await import('../src/push.js');
const { flushAllAlerts } = await import('../src/alerts.js');

let server, base;
async function call(path, { body, j } = {}) {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(j?.cookie ? { Cookie: j.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie?.() || []) if (j) j.cookie = c.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => null) };
}
const signup = (j, username, role = 'fan') => call('/api/auth/signup', { j, body: { username, email: username.toLowerCase() + '@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role, terms: true } });
const sub = (n) => ({ endpoint: 'https://push.example.com/send/' + n + 'abcdefghij', keys: { p256dh: 'B' + 'x'.repeat(86), auth: 'authsecret' + n } });
const sent = [];
setPushSender(async (s, payload) => { if (s.endpoint.includes('gone')) { const e = new Error('gone'); e.statusCode = 410; throw e; } sent.push({ to: s.endpoint, ...JSON.parse(payload) }); });

const bet = {}, subber = {}, follower = {}, quiet = {};
before(async () => {
  reset(); server = app.listen(0); base = 'http://localhost:' + server.address().port;
  await signup(bet, 'PushPete', 'bettor'); await signup(subber, 'SubSue'); await signup(follower, 'BellBob'); await signup(quiet, 'QuietQ');
  db().subscriptions.s1 = { id: 's1', username: 'SubSue', handle: 'PushPete', status: 'active' };
  db().users.PushPete.verify = 'verified'; save();
});
after(() => server.close());

test('a device can be added (max 5) and removed; bad subscriptions are refused', async () => {
  assert.ok((await call('/api/push/key')).json.key.length > 40);
  assert.equal((await call('/api/me/push', { j: subber, body: { subscription: { endpoint: 'http://nope' } } })).status, 400);
  for (let i = 0; i < 7; i++) await call('/api/me/push', { j: quiet, body: { subscription: sub('q' + i) } });
  assert.equal(db().users.QuietQ.pushSubs.length, 5);
  const r = await call('/api/me/push/off', { j: quiet, body: {} });
  assert.equal(r.json.me.pushDevices, 0);
});

test('new slips notify subscribers (all slips) and bell-on followers (free slips); dead devices are dropped', async () => {
  await call('/api/me/push', { j: subber, body: { subscription: sub('sue') } });
  await call('/api/me/push', { j: follower, body: { subscription: sub('bob') } });
  await call('/api/me/push', { j: follower, body: { subscription: sub('gone') } });
  await call('/api/me/notify', { j: follower, body: { handle: 'PushPete', on: true } });
  await call('/api/me/push', { j: quiet, body: { subscription: sub('quiet') } }); // has a device but doesn't follow
  db().games.g1 = { id: 'g1', sport: 'nba', away: 'Nets', home: 'Magic', startsAt: Date.now() + 3 * 3600e3, status: 'scheduled' }; save();
  const post = (visibility, pick) => call('/api/slips', { j: bet, body: { sport: 'nba', legs: [{ pick, odds: '-110', gameId: 'g1' }], stake: 50, visibility } });
  assert.equal((await post('subs', 'Magic -4')).status, 200);
  await flushAllAlerts();
  assert.deepEqual(sent.map((x) => x.to.split('/').pop().slice(0, 3)), ['sue']); // locked slip: subscriber only
  assert.match(sent[0].title, /PushPete posted a NBA slip/); assert.match(sent[0].body, /Magic -4/);
  sent.length = 0;
  await post('free', 'Nets +4');
  await flushAllAlerts();
  assert.deepEqual(sent.map((x) => x.to.split('/').pop().slice(0, 3)).sort(), ['bob', 'sue']);
  assert.match(sent.find((x) => x.to.includes('bob')).title, /free NBA slip/);
  assert.equal(db().users.BellBob.pushSubs.length, 1); // the "gone" device was removed
});
