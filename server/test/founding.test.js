// Founding Bettors: first 25 bettors get a numbered badge; admins can give or take it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.APP_URL ||= 'http://localhost:8765';
process.env.STRIPE_SECRET_KEY ||= 'sk_test_unused';
process.env.FOUNDING_LIMIT = '3';
delete process.env.SMTP_HOST; delete process.env.RESEND_API_KEY;
const { app } = await import('../src/app.js');
const { reset, db, save } = await import('../src/db.js');
const { backfillFounding, foundingLeft } = await import('../src/founding.js');

let server, base;
async function call(path, { body, j } = {}) {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(j?.cookie ? { Cookie: j.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie?.() || []) if (j) j.cookie = c.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => null) };
}
const signup = async (username, role) => { const j = {}; const r = await call('/api/auth/signup', { j, body: { username, email: username.toLowerCase() + '@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role, terms: true } }); assert.equal(r.status, 200, JSON.stringify(r.json)); return j; };

before(() => { reset(); server = app.listen(0); base = 'http://localhost:' + server.address().port; });
after(() => server.close());

test('first bettors get numbers in order until the spots run out; fans and late bettors do not', async () => {
  await signup('First', 'bettor'); await signup('Fan1', 'fan'); await signup('Second', 'bettor');
  const fan2 = await signup('Switcher', 'fan');
  assert.equal((await call('/api/me/become-bettor', { j: fan2, body: { terms: true } })).status, 200);
  await signup('TooLate', 'bettor');
  const u = db().users;
  assert.deepEqual([u.First.founding, u.Second.founding, u.Switcher.founding], [1, 2, 3]);
  assert.ok(!(u.Fan1.founding > 0)); assert.ok(!(u.TooLate.founding > 0));
  const boot = (await call('/api/bootstrap')).json;
  assert.equal(boot.foundingLeft, 0);
  assert.equal(boot.bettors.find((b) => b.handle === 'Second').founding, 2);
});

test('admin can take the badge away (spot opens) and give it by hand (does not use a spot)', async () => {
  const adm = await signup('Boss', 'fan'); db().users.Boss.role = 'admin'; save();
  assert.equal((await call('/api/admin/founding', { j: adm, body: { username: 'Second', on: false } })).status, 200);
  assert.equal(foundingLeft(), 1);
  backfillFounding(); // the open spot goes to the next bettor waiting, not back to Second
  assert.equal(db().users.TooLate.founding, 4);
  assert.ok(!(db().users.Second.founding > 0));
  const give = await call('/api/admin/founding', { j: adm, body: { username: 'Second', on: true } });
  assert.equal(give.status, 200); assert.equal(give.json.founding, 5); assert.equal(give.json.foundingLeft, 0);
  const fan = await signup('Nosy', 'fan');
  assert.equal((await call('/api/admin/founding', { j: fan, body: { username: 'Second', on: false } })).status, 403);
});
