// The site owner can be an admin and a bettor on one account. On their own slips they follow the bettor rules.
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
const boss = {}, other = {};
before(async () => {
  reset(); server = app.listen(0); base = 'http://localhost:' + server.address().port;
  await signup(boss, 'TheBoss'); await signup(other, 'OtherBettor', 'bettor');
  db().users.TheBoss.role = 'admin'; save();
});
after(() => server.close());

test('an admin becomes a bettor and keeps admin powers', async () => {
  const r = await call('/api/me/become-bettor', { j: boss, body: { terms: true } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.me.role, 'bettor'); assert.equal(r.json.me.admin, true);
  assert.equal((await call('/api/admin/backups', { j: boss })).status, 200);
  assert.equal((await call('/api/admin/backups', { j: other })).status, 403);
  const boot = (await call('/api/bootstrap', { j: other })).json;
  assert.ok(boot.bettors.some((b) => b.handle === 'TheBoss'));
});

test('admin-bettor posts slips; own slips follow bettor rules, other bettors’ get admin fixes', async () => {
  let r = await call('/api/slips', { j: boss, body: { sport: 'nba', legs: [{ pick: 'Lakers ML', odds: '-150' }], stake: 10, visibility: 'free', startsAt: Date.now() + 3600e3 } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const mine = r.json.slip.id;
  db().slips[mine].startsAt = Date.now() - 4 * 3600e3; db().slips[mine].result = 'lost'; save();
  r = await call('/api/slips/' + mine + '/grade', { j: boss, body: { result: 'won' } });
  assert.equal(r.status, 400); // can't flip their own final grade
  r = await call('/api/slips', { j: other, body: { sport: 'nba', legs: [{ pick: 'Bulls ML', odds: '+120' }], stake: 10, visibility: 'free', startsAt: Date.now() + 3600e3 } });
  const theirs = r.json.slip.id;
  db().slips[theirs].startsAt = Date.now() - 4 * 3600e3; db().slips[theirs].result = 'lost'; save();
  r = await call('/api/slips/' + theirs + '/grade', { j: boss, body: { result: 'won' } });
  assert.equal(r.status, 200); assert.equal(r.json.slip.gradedBy, 'admin');
  // can't remove their own slip through a report
  const rep = await call('/api/reports', { j: other, body: { kind: 'slip', target: mine, handle: 'TheBoss', reason: 'test' } });
  const rid = Object.keys(db().reports).find((k) => db().reports[k].target === mine);
  assert.ok(rid, JSON.stringify(rep.json));
  assert.equal((await call('/api/admin/reports/' + rid, { j: boss, body: { action: 'remove' } })).status, 403);
});

test('admin can delete their own test slips (test mode only), never other bettors’', async () => {
  const before = Object.values(db().slips).filter((s) => s.bettor === 'OtherBettor').length;
  assert.ok(Object.values(db().slips).some((s) => s.bettor === 'TheBoss'));
  assert.equal((await call('/api/admin/wipe-my-slips', { j: other, body: {} })).status, 403);
  const r = await call('/api/admin/wipe-my-slips', { j: boss, body: {} });
  assert.equal(r.status, 200); assert.ok(r.json.deleted >= 1);
  assert.equal(Object.values(db().slips).filter((s) => s.bettor === 'TheBoss').length, 0);
  assert.equal(Object.values(db().slips).filter((s) => s.bettor === 'OtherBettor').length, before);
});
