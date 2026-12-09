// Late adds: the admin can put a bet on a game that already happened on their page, with the ticket as proof.
// It's shown with a badge but never counts toward the record, and nobody else can do it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.APP_URL ||= 'http://localhost:8765';
process.env.STRIPE_SECRET_KEY ||= 'sk_test_unused';
delete process.env.SMTP_HOST; delete process.env.RESEND_API_KEY;
const { app } = await import('../src/app.js');
const { reset, db, save } = await import('../src/db.js');
const { bettorRecords } = await import('../src/records.js');

let server, base;
async function call(path, { body, j } = {}) {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(j?.cookie ? { Cookie: j.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie?.() || []) if (j) j.cookie = c.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => null) };
}
const signup = (j, username, role = 'fan') => call('/api/auth/signup', { j, body: { username, email: username.toLowerCase() + '@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role, terms: true } });
const PHOTO = 'data:image/jpeg;base64,' + 'A'.repeat(200);
const boss = {}, other = {};
before(async () => {
  reset(); server = app.listen(0); base = 'http://localhost:' + server.address().port;
  await signup(boss, 'TheBoss'); await signup(other, 'OtherBettor', 'bettor');
  db().users.TheBoss.role = 'admin'; save();
  await call('/api/me/become-bettor', { j: boss, body: { terms: true } });
});
after(() => server.close());

const lateSlip = (extra = {}) => ({ late: true, sport: 'nhl', legs: [{ pick: 'OTT Senators to win', odds: '-150' }, { pick: 'CAR Hurricanes to win', odds: '-140' }], stake: 50, payout: 97.83, startsAt: Date.now() - 20 * 3600e3, photo: PHOTO, result: 'won', visibility: 'subs', ...extra });

test('only the admin can add a slip after the game', async () => {
  const r = await call('/api/slips', { j: other, body: lateSlip() });
  assert.equal(r.status, 403);
  // and a normal post after the start is still refused for everyone
  const n = await call('/api/slips', { j: boss, body: { ...lateSlip(), late: undefined } });
  assert.equal(n.status, 400);
});

test('a late add needs the ticket photo and a past start time', async () => {
  assert.equal((await call('/api/slips', { j: boss, body: lateSlip({ photo: '' }) })).status, 400);
  assert.equal((await call('/api/slips', { j: boss, body: lateSlip({ startsAt: Date.now() + 3600e3 }) })).status, 400);
});

test('a late add shows on the page but never counts', async () => {
  const r = await call('/api/slips', { j: boss, body: lateSlip() });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const s = db().slips[r.json.slip.id];
  assert.equal(s.late, true); assert.equal(s.result, 'won'); assert.equal(s.visibility, 'free'); assert.equal(s.timeVerified, false);
  assert.ok(Object.values(db().flags).some((f) => f.kind === 'admin_late_add'));
  const lost = await call('/api/slips', { j: boss, body: lateSlip({ result: 'lost', payout: undefined }) });
  assert.equal(lost.status, 200);
  const rec = bettorRecords().TheBoss;
  assert.deepEqual(rec.record, { w: 0, l: 0, p: 0 }); assert.equal(rec.all.units, 0); assert.equal(rec.late, 2); assert.deepEqual(rec.last5, []);
  const boot = (await call('/api/bootstrap', { j: other })).json;
  const b = boot.bettors.find((x) => x.handle === 'TheBoss');
  assert.equal(b.late, 2); assert.equal(b.record.w, 0);
  assert.ok(boot.slips.filter((x) => x.bettor === 'TheBoss').every((x) => x.late));
});
