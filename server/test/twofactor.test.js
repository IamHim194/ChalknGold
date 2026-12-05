// Two-step login: password, then a 6-digit code from email.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.APP_URL ||= 'http://localhost:8765';
process.env.STRIPE_SECRET_KEY ||= 'sk_test_unused';
delete process.env.SMTP_HOST; delete process.env.RESEND_API_KEY;
const { app } = await import('../src/app.js');
const { reset, db, save } = await import('../src/db.js');
const { readOutbox } = await import('../src/mailer.js');

let server, base;
async function call(path, { body, j } = {}) {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(j?.cookie ? { Cookie: j.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie?.() || []) if (j) j.cookie = c.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => null) };
}
const lastCode = () => { const m = readOutbox().filter((x) => x.to === 'twostep@example.com' && /login code/.test(x.subject)).pop(); return m && m.subject.slice(0, 6); };
const me = {};
before(async () => {
  reset(); server = app.listen(0); base = 'http://localhost:' + server.address().port;
  await call('/api/auth/signup', { j: me, body: { username: 'TwoStep', email: 'twostep@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role: 'bettor', terms: true } });
});
after(() => server.close());

test('turning it on needs the password and a confirmed email', async () => {
  assert.match((await call('/api/me/2fa', { j: me, body: { on: true, password: 'goodpass123' } })).json.error, /Confirm your email/);
  db().users.TwoStep.emailVerified = true; save();
  assert.match((await call('/api/me/2fa', { j: me, body: { on: true, password: 'nope' } })).json.error, /password is wrong/);
  const r = await call('/api/me/2fa', { j: me, body: { on: true, password: 'goodpass123' } });
  assert.equal(r.json.me.twoFactor, true);
});

test('login asks for the emailed code; wrong codes fail; the right one logs in', async () => {
  const j = {};
  const r = await call('/api/auth/login', { j, body: { name: 'TwoStep', password: 'goodpass123' } });
  assert.equal(r.json.twoFactor, true); assert.ok(!r.json.me); assert.equal(r.json.email, 't•••@example.com');
  assert.equal((await call('/api/bootstrap', { j })).json.me, null); // not logged in yet
  assert.equal((await call('/api/auth/login/code', { j, body: { ticket: r.json.ticket, code: '000000' === lastCode() ? '111111' : '000000' } })).status, 400);
  const ok = await call('/api/auth/login/code', { j, body: { ticket: r.json.ticket, code: lastCode() } });
  assert.equal(ok.status, 200); assert.equal(ok.json.me.username, 'TwoStep');
  assert.equal((await call('/api/bootstrap', { j })).json.me.username, 'TwoStep');
  // a used code can't be used again
  assert.equal((await call('/api/auth/login/code', { j: {}, body: { ticket: r.json.ticket, code: lastCode() } })).status, 400);
});

test('5 wrong tries ends the code', async () => {
  const r = await call('/api/auth/login', { j: {}, body: { name: 'TwoStep', password: 'goodpass123' } });
  const wrong = lastCode() === '123456' ? '654321' : '123456';
  for (let i = 0; i < 5; i++) await call('/api/auth/login/code', { j: {}, body: { ticket: r.json.ticket, code: wrong } });
  assert.equal((await call('/api/auth/login/code', { j: {}, body: { ticket: r.json.ticket, code: lastCode() } })).status, 429);
});
