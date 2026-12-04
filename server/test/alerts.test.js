// New-slip email alerts: who gets them, batching, turn-off links, settings.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.APP_URL ||= 'http://localhost:8765';
process.env.STRIPE_SECRET_KEY ||= 'sk_test_unused';
process.env.ALERT_DELAY_MS = '60000'; // tests flush by hand
delete process.env.SMTP_HOST; delete process.env.RESEND_API_KEY;
const { app } = await import('../src/app.js');
const { reset, db, save } = await import('../src/db.js');
const { flushAllAlerts, alertList } = await import('../src/alerts.js');
const { readOutbox } = await import('../src/mailer.js');
const { writeFileSync, existsSync } = await import('node:fs');
const OUTBOX = new URL('../data/outbox.json', import.meta.url);
const clearBox = () => { if (existsSync(OUTBOX)) writeFileSync(OUTBOX, '[]'); };
const alertMails = () => readOutbox().filter((m) => /posted/.test(m.subject));

let server, base;
async function call(path, { body, j, method } = {}) {
  const r = await fetch(base + path, { method: method || (body ? 'POST' : 'GET'), redirect: 'manual', headers: { 'Content-Type': 'application/json', ...(j?.cookie ? { Cookie: j.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie?.() || []) if (j) j.cookie = c.split(';')[0];
  return { status: r.status, location: r.headers.get('location'), json: await r.json().catch(() => null) };
}
const signup = (j, username, role = 'fan') => call('/api/auth/signup', { j, body: { username, email: username.toLowerCase() + '@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role, terms: true } });
const slip = (j, pick) => call('/api/slips', { j, body: { legs: [{ pick, odds: '-110' }], stake: 50, startsAt: Date.now() + 3600e3, sport: 'nba', visibility: 'free', note: 'Lock <it> in' } });
const sub = (username, handle, status = 'active', extra = {}) => { db().subscriptions['sub_' + username + handle] = { id: 'sub_' + username + handle, username, handle, status, ...extra }; save(); };
const confirm = (n) => { db().users[n].emailVerified = true; save(); };

const bet = {}, fan = {}, fan2 = {}, fan3 = {}, other = {};
before(async () => {
  reset(); clearBox(); server = app.listen(0); base = 'http://localhost:' + server.address().port;
  await signup(bet, 'SharpSam', 'bettor');
  await signup(fan, 'FanA'); await signup(fan2, 'FanB'); await signup(fan3, 'FanC'); await signup(other, 'Stranger');
  confirm('FanA'); confirm('FanB'); confirm('Stranger');
  sub('FanA', 'SharpSam'); sub('FanB', 'SharpSam', 'canceled', { currentPeriodEnd: Date.now() + 864e5 });
  sub('FanC', 'SharpSam'); // email not confirmed
  sub('Stranger', 'SharpSam', 'canceled', { currentPeriodEnd: Date.now() - 1000 }); // ran out
});
after(() => server.close());

test('only subscribers with access and a confirmed email get alerts', () => {
  assert.deepEqual(alertList('SharpSam').map((u) => u.username).sort(), ['FanA', 'FanB']);
});

test('slips posted close together go out as one email, with picks and turn-off links', async () => {
  clearBox();
  assert.equal((await slip(bet, 'Celtics -4.5')).status, 200);
  assert.equal((await slip(bet, 'Knicks ML')).status, 200);
  assert.equal(alertMails().length, 0); // waiting for more slips
  await flushAllAlerts();
  const mails = alertMails();
  assert.deepEqual(mails.map((m) => m.to).sort(), ['fana@example.com', 'fanb@example.com']);
  const m = mails.find((x) => x.to === 'fana@example.com');
  assert.match(m.subject, /SharpSam posted 2 new slips/);
  assert.match(m.text, /Celtics -4\.5|Celtics −4\.5/);
  assert.match(m.text, /Knicks ML/);
  assert.match(m.text, /1-800-GAMBLER/);
  assert.match(m.text, /\/api\/alerts\/off\?u=FanA&k=[\w-]+&b=SharpSam/);
});

test('turn-off link: mutes one bettor, or all; a wrong key does nothing', async () => {
  const key = db().users.FanA.alertKey;
  const badKey = await call('/api/alerts/off?u=FanA&k=nope');
  assert.match(badKey.location, /alerts=bad/);
  assert.equal(db().users.FanA.alertsOff, undefined);
  const one = await call(`/api/alerts/off?u=FanA&k=${key}&b=SharpSam`);
  assert.equal(one.status, 303); assert.match(one.location, /alerts=muted/);
  assert.deepEqual(db().users.FanA.alertMute, ['SharpSam']);
  const keyB = db().users.FanB.alertKey;
  const click = await call(`/api/alerts/off?u=FanB&k=${keyB}`, { method: 'POST' }); // Gmail's one-click button
  assert.equal(click.status, 200);
  assert.equal(db().users.FanB.alertsOff, true);
  assert.equal(alertList('SharpSam').length, 0);
});

test('settings: turn alerts back on and unmute from the site', async () => {
  await call('/api/auth/login', { j: fan, body: { name: 'FanA', password: 'goodpass123' } });
  const r = await call('/api/me', { j: fan, body: { alertsOff: false, alertMute: ['NotARealUser'] } });
  assert.equal(r.status, 200);
  assert.equal(r.json.me.alertsOff, false);
  assert.deepEqual(r.json.me.alertMute, []);
  assert.deepEqual(alertList('SharpSam').map((u) => u.username), ['FanA']);
  clearBox(); await slip(bet, 'Lakers +3'); await flushAllAlerts();
  assert.equal(alertMails().length, 1);
  assert.match(alertMails()[0].subject, /SharpSam posted a new NBA slip/);
});

test('removed slips are not emailed', async () => {
  clearBox();
  const r = await slip(bet, 'Heat ML');
  db().slips[r.json.slip.id].removed = true; save();
  await flushAllAlerts();
  assert.equal(alertMails().length, 0);
});

test('free-pick alerts: non-subscribers who tap the bell get free slips only, with a teaser for locked ones', async () => {
  const fol = {};
  await signup(fol, 'Watcher'); confirm('Watcher');
  // can't follow yourself, a fan, or nobody
  assert.equal((await call('/api/me/notify', { j: bet, body: { handle: 'SharpSam', on: true } })).status, 400);
  assert.equal((await call('/api/me/notify', { j: fol, body: { handle: 'FanA', on: true } })).status, 404);
  const on = await call('/api/me/notify', { j: fol, body: { handle: 'SharpSam', on: true } });
  assert.equal(on.status, 200); assert.deepEqual(on.json.me.notifyFree, ['SharpSam']);

  // a subscriber-only slip alone: no email to the free follower
  db().users.SharpSam.verify = 'verified'; save();
  clearBox();
  await call('/api/slips', { j: bet, body: { legs: [{ pick: 'Secret Pick', odds: '-110' }], stake: 50, startsAt: Date.now() + 3600e3, sport: 'nba', visibility: 'subs' } });
  await flushAllAlerts();
  assert.equal(alertMails().filter((m) => m.to === 'watcher@example.com').length, 0);
  assert.equal(alertMails().filter((m) => m.to === 'fana@example.com').length, 1); // subscriber still gets it

  // free + locked together: free follower sees the free pick and a count, never the locked pick
  clearBox();
  await slip(bet, 'Open Pick');
  await call('/api/slips', { j: bet, body: { legs: [{ pick: 'Hidden Pick', odds: '+120' }], stake: 50, startsAt: Date.now() + 3600e3, sport: 'nba', visibility: 'subs' } });
  await flushAllAlerts();
  const w = alertMails().find((m) => m.to === 'watcher@example.com');
  assert.ok(w, 'free follower emailed');
  assert.match(w.subject, /SharpSam posted a free NBA slip/);
  assert.match(w.text, /Open Pick/);
  assert.doesNotMatch(w.text, /Hidden Pick|Secret Pick/);
  assert.match(w.text, /also posted 1 subscriber-only slip/);
  const s = alertMails().find((m) => m.to === 'fana@example.com');
  assert.match(s.text, /Hidden Pick/); assert.doesNotMatch(s.text, /subscriber-only/);

  // the email's "stop emails about SharpSam" link turns the bell off
  const k = db().users.Watcher.alertKey;
  await call(`/api/alerts/off?u=Watcher&k=${k}&b=SharpSam`);
  assert.deepEqual(db().users.Watcher.notifyFree, []);
  // tapping the bell again turns it back on (and clears the mute)
  const again = await call('/api/me/notify', { j: fol, body: { handle: 'SharpSam', on: true } });
  assert.deepEqual(again.json.me.notifyFree, ['SharpSam']); assert.deepEqual(again.json.me.alertMute, []);
  const off = await call('/api/me/notify', { j: fol, body: { handle: 'SharpSam', on: false } });
  assert.deepEqual(off.json.me.notifyFree, []);
});

test('admin can mark a fan verified in test mode (for test subscriptions)', async () => {
  const boss = {};
  await signup(boss, 'BossLady'); db().users.BossLady.role = 'admin'; save();
  await call('/api/auth/login', { j: boss, body: { name: 'BossLady', password: 'goodpass123' } });
  const boot = await call('/api/bootstrap', { j: boss });
  assert.equal(boot.json.testMode, true);
  assert.equal((await call('/api/admin/verify', { j: boss, body: { username: 'Watcher', v: 'verified' } })).status, 200);
  assert.equal(db().users.Watcher.idVerified, true);
  const fanBoot = await call('/api/bootstrap', { j: fan });
  assert.equal(fanBoot.json.testMode, false); // only admins are told
});

test('bettor share links: /u/Name and /name open the site with that bettor in the link preview', async () => {
  const r = await fetch(base + '/u/SharpSam'); const html = await r.text();
  assert.equal(r.status, 200);
  assert.match(html, /<base href="\/">/);
  assert.match(html, /<meta property="og:title" content="SharpSam on ChalknGold/);
  assert.match(html, /See SharpSam&#39;s picks before the game: \$10\/month/); // a "$" in the text stays a "$"
  assert.equal((await fetch(base + '/sharpsam')).status, 200);
  assert.equal((await fetch(base + '/u/FanA')).status, 404);   // fans have no public page
  assert.equal((await fetch(base + '/nobody-here')).status, 404);
  assert.equal((await fetch(base + '/api/health')).status, 200); // real routes still win
});
