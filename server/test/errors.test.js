// Server errors are emailed to admins, grouped.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.APP_URL ||= 'http://localhost:8765';
process.env.STRIPE_SECRET_KEY ||= 'sk_test_unused';
process.env.ERROR_ALERT_WAIT_MS = '3600000';
delete process.env.SMTP_HOST; delete process.env.RESEND_API_KEY; delete process.env.ALERT_EMAIL;
const { reset, db, save } = await import('../src/db.js');
const { reportError, flushErrors } = await import('../src/errors.js');
const { readOutbox } = await import('../src/mailer.js');

before(() => {
  reset();
  db().users.Boss = { username: 'Boss', role: 'admin', email: 'boss@example.com', emailVerified: true };
  db().users.Fan = { username: 'Fan', role: 'fan', email: 'fan@example.com', emailVerified: true };
  save();
});

test('errors are grouped into one email to admins', async () => {
  reportError(new Error('database is locked'), 'POST /api/slips');
  reportError(new Error('database is locked'), 'POST /api/slips');
  reportError(new Error('Odds API timeout'), 'games sync');
  const r = await flushErrors();
  assert.deepEqual(r.to, ['boss@example.com']); assert.equal(r.n, 3);
  const m = readOutbox().filter((x) => x.to === 'boss@example.com').pop();
  assert.match(m.subject, /3 server errors/);
  assert.match(m.text, /2× \[POST \/api\/slips\] Error: database is locked/);
  assert.match(m.text, /1× \[games sync\] Error: Odds API timeout/);
  assert.ok(!readOutbox().some((x) => x.to === 'fan@example.com' && /server error/.test(x.subject)));
  assert.equal(await flushErrors(), null); // nothing new
});
