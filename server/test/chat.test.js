// Bettor chat: General (anyone logged in) and Subscribers (members only), kept apart; the bettor can remove messages.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.APP_URL ||= 'http://localhost:8765';
process.env.STRIPE_SECRET_KEY ||= 'sk_test_unused';
delete process.env.SMTP_HOST; delete process.env.RESEND_API_KEY;
const { app } = await import('../src/app.js');
const { reset, db, save } = await import('../src/db.js');

let server, base;
async function call(path, { body, j } = {}) {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(j?.cookie ? { Cookie: j.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie?.() || []) if (j) j.cookie = c.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => null) };
}
const signup = (j, username, role = 'fan') => call('/api/auth/signup', { j, body: { username, email: username.toLowerCase() + '@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role, terms: true } });
const host = {}, fan = {}, sub = {};
before(async () => {
  reset(); server = app.listen(0); base = 'http://localhost:' + server.address().port;
  await signup(host, 'RoomHost', 'bettor'); await signup(fan, 'JustAFan'); await signup(sub, 'PaidFan');
  db().subscriptions.sub_1 = { id: 'sub_1', username: 'PaidFan', handle: 'RoomHost', status: 'active', currentPeriodEnd: Date.now() + 864e5 * 20 }; save();
});
after(() => server.close());

test('anyone logged in can use General; only subscribers get the Subscribers room', async () => {
  assert.equal((await call('/api/chat/RoomHost?room=general')).status, 401); // logged out
  let r = await call('/api/chat/RoomHost', { j: fan, body: { text: 'hello all', room: 'general' } });
  assert.equal(r.status, 200);
  assert.equal((await call('/api/chat/RoomHost', { j: fan, body: { text: 'let me in' } })).status, 403);
  assert.equal((await call('/api/chat/RoomHost', { j: sub, body: { text: 'subs only talk' } })).status, 200);
  const gen = (await call('/api/chat/RoomHost?room=general', { j: sub })).json.messages.map((m) => m.text);
  const subs = (await call('/api/chat/RoomHost', { j: sub })).json.messages.map((m) => m.text);
  assert.deepEqual(gen, ['hello all']); assert.deepEqual(subs, ['subs only talk']);
  assert.equal((await call('/api/chat/JustAFan?room=general', { j: sub })).status, 404); // fans have no rooms
});

test('pins only come from the Subscribers room', async () => {
  await call('/api/chat/RoomHost', { j: host, body: { text: 'general pin?', room: 'general', pin: true } });
  assert.equal(db().pins.RoomHost, undefined);
  await call('/api/chat/RoomHost', { j: host, body: { text: 'Lock of the night', pin: true } });
  assert.equal(db().pins.RoomHost.text, 'Lock of the night');
});

test('the bettor can remove messages in their rooms; fans cannot', async () => {
  const id = (await call('/api/chat/RoomHost?room=general', { j: fan })).json.messages[0].id;
  assert.equal((await call('/api/chat/RoomHost/remove', { j: sub, body: { id } })).status, 403);
  assert.equal((await call('/api/chat/RoomHost/remove', { j: host, body: { id } })).status, 200);
  const left = (await call('/api/chat/RoomHost?room=general', { j: fan })).json.messages.map((m) => m.text);
  assert.ok(!left.includes('hello all'));
});
