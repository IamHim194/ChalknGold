// Database backups: daily copies (last 7 kept) and an admin download.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.APP_URL ||= 'http://localhost:8765';
process.env.STRIPE_SECRET_KEY ||= 'sk_test_unused';
process.env.BACKUP_DIR = mkdtempSync(join(tmpdir(), 'cng-bk-'));
delete process.env.SMTP_HOST; delete process.env.RESEND_API_KEY;
const { app } = await import('../src/app.js');
const { reset, db, save } = await import('../src/db.js');
const { backupNow, listBackups, KEEP } = await import('../src/backup.js');

let server, base;
async function call(path, { body, j } = {}) {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(j?.cookie ? { Cookie: j.cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const c of r.headers.getSetCookie?.() || []) if (j) j.cookie = c.split(';')[0];
  return r;
}
const signup = (j, username) => call('/api/auth/signup', { j, body: { username, email: username.toLowerCase() + '@example.com', password: 'goodpass123', birthday: '1990-01-01', state: 'NJ', role: 'fan', terms: true } });
const boss = {}, fan = {};
before(async () => {
  reset(); server = app.listen(0); base = 'http://localhost:' + server.address().port;
  await signup(boss, 'BackupBoss'); await signup(fan, 'BackupFan'); db().users.BackupBoss.role = 'admin'; save();
});
after(() => server.close());

test('a backup is a full, readable copy of the database', () => {
  const file = backupNow();
  assert.ok(existsSync(file));
  const copy = new DatabaseSync(file);
  const users = copy.prepare("SELECT id FROM docs WHERE coll = 'users'").all().map((r) => r.id);
  assert.ok(users.includes('BackupBoss') && users.includes('BackupFan'));
  copy.close();
});

test('only the last 7 daily copies are kept', () => {
  for (let i = 0; i < 10; i++) backupNow(Date.now() - i * 864e5);
  assert.equal(listBackups().filter((b) => !b.file.includes('T')).length, KEEP);
});

test('admins can download a backup; nobody else can', async () => {
  const r = await call('/api/admin/backup', { j: boss });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /chalkngold-backup-/);
  assert.equal(Buffer.from(await r.arrayBuffer()).subarray(0, 15).toString(), 'SQLite format 3');
  assert.equal((await call('/api/admin/backup', { j: fan })).status, 403);
  assert.equal((await call('/api/admin/backup')).status, 401);
  const s = await (await call('/api/admin/backups', { j: boss })).json();
  assert.ok(s.last > 0 && s.count >= KEEP);
});
