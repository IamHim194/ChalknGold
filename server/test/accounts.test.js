// Accounts and content: real logins with cookies, and who can see what. No Stripe calls needed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.APP_URL ||= 'http://localhost:8765';
process.env.STRIPE_SECRET_KEY ||= 'sk_test_unused';
delete process.env.SMTP_HOST;
const { app } = await import('../src/app.js');
const { reset, db, save } = await import('../src/db.js');
const { readOutbox } = await import('../src/mailer.js');

let server, base;
const jar = () => ({ cookie: '' });
async function call(path, { body, j, method, headers } = {}) {
  const r = await fetch(base + path, {
    method: method || (body ? 'POST' : 'GET'), redirect: 'manual',
    headers: { 'Content-Type': 'application/json', ...(j && j.cookie ? { Cookie: j.cookie } : {}), ...(headers || {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = r.headers.getSetCookie?.() || [];
  for (const c of set) { const v = c.split(';')[0]; if (j) j.cookie = /=$/.test(v) ? '' : v; }
  return { status: r.status, json: await r.json().catch(() => null), headers: r.headers };
}
const signup = (j, o = {}) => call('/api/auth/signup', { j, body: { username: 'FanOne', email: 'fan.one@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role: 'fan', terms: true, ...o } });
const clearOutbox = () => writeFileSync(new URL('../data/outbox.json', import.meta.url), '[]');

before(() => { reset(); clearOutbox(); server = app.listen(0); base = 'http://localhost:' + server.address().port; });
after(() => server.close());

test('sign up: validates, stores a scrypt hash (never the password), logs in, sends a confirm email', async () => {
  const j = jar();
  assert.equal((await signup(j, { terms: false })).status, 400);
  assert.equal((await signup(j, { password: 'password' })).status, 400);
  assert.equal((await signup(j, { birthday: '2010-01-01' })).status, 400);
  assert.equal((await signup(j, { username: 'ab' })).status, 400);
  const r = await signup(j);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.me.username, 'FanOne');
  assert.equal(r.json.me.passHash, undefined);
  assert.match(db().users.FanOne.passHash, /^scrypt\$/);
  assert.doesNotMatch(JSON.stringify(db().users.FanOne), /goodpass123/);
  assert.match(j.cookie, /^cng_sid=/);
  assert.equal((await call('/api/me', { j })).json.me.username, 'FanOne');
  await new Promise((ok) => setTimeout(ok, 50));
  assert.match(readOutbox().at(-1).subject, /Confirm your/);
  // Same name or email again
  assert.equal((await signup(jar(), { email: 'other@example.com' })).status, 400);
  assert.equal((await signup(jar(), { username: 'FanTwo' })).status, 409);
});

test('the session cookie is httpOnly and SameSite', async () => {
  const r = await call('/api/auth/login', { body: { name: 'FanOne', password: 'goodpass123' } });
  const c = r.headers.getSetCookie()[0];
  assert.match(c, /HttpOnly/); assert.match(c, /SameSite=Lax/);
});

test('log in, log out, wrong password lockout', async () => {
  const j = jar();
  assert.equal((await call('/api/auth/login', { j, body: { name: 'fan.one@example.com', password: 'goodpass123' } })).status, 200);
  assert.equal((await call('/api/auth/logout', { j, body: {} })).status, 200);
  assert.equal((await call('/api/me', { j })).json.me, null);
  for (let i = 0; i < 5; i++) assert.equal((await call('/api/auth/login', { body: { name: 'FanOne', password: 'nope1234' } })).status, 401);
  assert.equal((await call('/api/auth/login', { body: { name: 'FanOne', password: 'goodpass123' } })).status, 429);
  delete db().fails.fanone;
});

test('email confirmation link works once', async () => {
  const link = readOutbox().find((m) => /Confirm/.test(m.subject)).text.match(/https?:\/\/\S+/)[0];
  const path = new URL(link).pathname + new URL(link).search;
  const r = await call(path);
  assert.equal(r.status, 303);
  assert.match(r.headers.get('location'), /email=confirmed/);
  assert.equal(db().users.FanOne.emailVerified, true);
  assert.match((await call(path)).headers.get('location'), /email=expired/);
});

test('password reset: email link, weak password rejected without using the link, then works and signs out old sessions', async () => {
  const old = jar();
  await call('/api/auth/login', { j: old, body: { name: 'FanOne', password: 'goodpass123' } });
  clearOutbox();
  assert.equal((await call('/api/auth/forgot', { body: { email: 'nobody@example.com' } })).status, 200);
  assert.equal(readOutbox().length, 0); // same answer, no email
  await call('/api/auth/forgot', { body: { email: 'fan.one@example.com' } });
  const token = readOutbox()[0].text.match(/token=([\w-]+)/)[1];
  assert.equal((await call('/api/auth/reset', { body: { token, password: 'short' } })).status, 400);
  const j = jar();
  const r = await call('/api/auth/reset', { j, body: { token, password: 'newpass456' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal((await call('/api/me', { j: old })).json.me, null); // old session ended
  assert.equal((await call('/api/auth/reset', { body: { token, password: 'another789' } })).status, 400); // used up
  assert.equal((await call('/api/auth/login', { body: { name: 'FanOne', password: 'newpass456' } })).status, 200);
});

test('users cannot make themselves verified, admin, or change role', async () => {
  const j = jar();
  await call('/api/auth/login', { j, body: { name: 'FanOne', password: 'newpass456' } });
  const r = await call('/api/me', { j, body: { verify: 'verified', role: 'admin', strikes: 0, books: ['dk'] } });
  assert.equal(r.json.me.verify, 'none'); assert.equal(r.json.me.role, 'fan'); assert.deepEqual(r.json.me.books, ['dk']);
});

test('subscriber-only picks never reach non-subscribers; free slips do', async () => {
  const bj = jar();
  await signup(bj, { username: 'SharpBet', email: 'sharp@example.com', role: 'bettor', state: 'NV' });
  // Unverified bettors can only post free slips
  const slip = { sport: 'nba', legs: [{ pick: 'Lakers ML', odds: '-125' }, { pick: 'Celtics -4', odds: '-110' }], stake: 50, startsAt: Date.now() + 3600e3, odds: '+264', note: 'Big night' };
  assert.equal((await call('/api/slips', { j: bj, body: { ...slip, visibility: 'subs' } })).status, 403);
  db().users.SharpBet.verify = 'verified'; save();
  const paid = await call('/api/slips', { j: bj, body: { ...slip, visibility: 'subs' } });
  assert.equal(paid.status, 200, JSON.stringify(paid.json));
  await call('/api/slips', { j: bj, body: { ...slip, visibility: 'free', legs: [{ pick: 'Free pick', odds: '+150' }] } });

  const fan = jar();
  await call('/api/auth/login', { j: fan, body: { name: 'FanOne', password: 'newpass456' } });
  const boot = (await call('/api/bootstrap', { j: fan })).json;
  const locked = boot.slips.find((s) => s.id === paid.json.slip.id);
  assert.equal(locked.locked, true);
  assert.equal(locked.legs.length, 2);
  assert.doesNotMatch(JSON.stringify(locked), /Lakers|Celtics|Big night/);
  assert.ok(boot.slips.some((s) => s.visibility === 'free' && s.legs[0].pick === 'Free pick'));
  // The bettor sees their own picks
  assert.match(JSON.stringify((await call('/api/bootstrap', { j: bj })).json.slips), /Lakers ML/);
  // A paying subscriber sees them too
  db().subscriptions.sub_x = { id: 'sub_x', username: 'FanOne', handle: 'SharpBet', status: 'active', amount: 1000, currentPeriodEnd: Date.now() + 20 * 864e5 };
  save();
  assert.match(JSON.stringify((await call('/api/bootstrap', { j: fan })).json.slips), /Lakers ML/);
  delete db().subscriptions.sub_x; save();
});

test('chat: members only, word filter on the server', async () => {
  const fan = jar(); await call('/api/auth/login', { j: fan, body: { name: 'FanOne', password: 'newpass456' } });
  const bj = jar(); await call('/api/auth/login', { j: bj, body: { name: 'SharpBet', password: 'goodpass123' } });
  assert.equal((await call('/api/chat/SharpBet', { j: fan })).status, 403);
  assert.equal((await call('/api/chat/SharpBet', { j: bj, body: { text: 'Lets ride tonight 🔥', pin: true } })).status, 200);
  assert.equal((await call('/api/chat/SharpBet', { j: bj, body: { text: 'you are a fucking idiot' } })).status, 400);
  const msgs = (await call('/api/chat/SharpBet', { j: bj })).json.messages;
  assert.equal(msgs.length, 1);
  assert.equal(db().pins.SharpBet.text, 'Lets ride tonight 🔥');
});

test('self-exclusion signs you out and blocks logging in', async () => {
  const fan = jar(); await call('/api/auth/login', { j: fan, body: { name: 'FanOne', password: 'newpass456' } });
  assert.equal((await call('/api/rg/break', { j: fan, body: { days: 3, kind: 'break' } })).status, 400);
  assert.equal((await call('/api/rg/break', { j: fan, body: { days: 182, kind: 'exclude' } })).status, 200);
  assert.equal((await call('/api/me', { j: fan })).json.me, null);
  const r = await call('/api/auth/login', { body: { name: 'FanOne', password: 'newpass456' } });
  assert.equal(r.status, 403); assert.match(r.json.error, /self-excluded/);
});

test('admin only routes, and a POST from another website is refused', async () => {
  const bj = jar(); await call('/api/auth/login', { j: bj, body: { name: 'SharpBet', password: 'goodpass123' } });
  assert.equal((await call('/api/admin/verify', { j: bj, body: { username: 'SharpBet', v: 'verified' } })).status, 403);
  assert.equal((await call('/api/chat/SharpBet', { j: bj, body: { text: 'hi' }, headers: { Origin: 'https://evil.example' } })).status, 403);
});

test('the server never serves its own code, .env or database', async () => {
  for (const p of ['/server/.env', '/server/data/chalkngold.db', '/server/src/config.js', '/.git/config', '/js/../server/.env']) {
    const r = await fetch(base + p);
    assert.notEqual(r.status, 200, p);
  }
  assert.equal((await fetch(base + '/js/app.js')).status, 200);
  assert.equal((await fetch(base + '/')).status, 200);
});

test('a logged-in fan can switch to a bettor account (terms required, once only)', async () => {
  const j = jar();
  const r0 = await signup(j, { username: 'SwitchFan', email: 'switch.fan@example.com' });
  assert.equal(r0.status, 200, JSON.stringify(r0.json));
  assert.equal((await call('/api/me/become-bettor', { j, body: {} })).status, 400); // no terms
  const r = await call('/api/me/become-bettor', { j, body: { terms: true } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.me.role, 'bettor');
  assert.ok(db().profiles.SwitchFan, 'bettor profile created');
  assert.ok((await call('/api/bootstrap', { j })).json.bettors.some((b) => b.handle === 'SwitchFan'));
  assert.equal((await call('/api/me/become-bettor', { j, body: { terms: true } })).status, 400); // already a bettor
  assert.equal((await call('/api/me/become-bettor', { body: { terms: true } })).status, 401); // logged out
});
