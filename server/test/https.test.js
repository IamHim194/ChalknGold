// In production, plain http visits are redirected to https.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'production';
process.env.APP_URL = 'https://chalkngold.com';
process.env.STRIPE_SECRET_KEY ||= 'sk_test_unused';
delete process.env.SMTP_HOST; delete process.env.RESEND_API_KEY;
const { app } = await import('../src/app.js');
let server, base;
before(() => { server = app.listen(0); base = 'http://localhost:' + server.address().port; });
after(() => server.close());

test('http visit is sent to https; https and health checks are not', async () => {
  const r = await fetch(base + '/u/x?y=1', { redirect: 'manual', headers: { 'X-Forwarded-Proto': 'http'} });
  assert.equal(r.status, 301);
  assert.match(r.headers.get('location'), /^https:\/\/localhost:\d+\/u\/x\?y=1$/);
  const ok = await fetch(base + '/api/health', { redirect: 'manual', headers: { 'X-Forwarded-Proto': 'https' } });
  assert.equal(ok.status, 200);
  const internal = await fetch(base + '/api/health', { redirect: 'manual' });
  assert.equal(internal.status, 200);
});
