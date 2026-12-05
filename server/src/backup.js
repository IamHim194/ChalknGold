// Database backups. Once a day the server saves a full copy of the database next to it (keeps the last 7), which
// covers mistakes like a bad update or something deleted by accident. Admins can download the newest copy from the
// admin page to keep one somewhere else. For a failed disk, also turn on Railway's volume backups.
import { reportError } from './errors.js';
import { mkdirSync, readdirSync, statSync, unlinkSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { snapshotTo, dbFile } from './db.js';

export const KEEP = 7;
const H = 3600e3;
export const backupState = { last: 0, count: 0, error: '' };
const dir = () => process.env.BACKUP_DIR || join(dbFile() === ':memory:' ? '/tmp' : dirname(dbFile()), 'backups');
const day = (t) => new Date(t).toISOString().slice(0, 10);

export function listBackups() {
  if (!existsSync(dir())) return [];
  return readdirSync(dir()).filter((f) => /^chalkngold-[\d-]+(T[\d-]+)?\.db$/.test(f)).map((f) => ({ file: join(dir(), f), at: statSync(join(dir(), f)).mtimeMs })).sort((a, b) => b.at - a.at);
}

// Makes a backup now. `tag` lets the download make a fresh copy without replacing today's daily one.
export function backupNow(now = Date.now(), tag = '') {
  mkdirSync(dir(), { recursive: true });
  const file = join(dir(), 'chalkngold-' + day(now) + (tag ? 'T' + tag : '') + '.db');
  if (existsSync(file)) unlinkSync(file);
  snapshotTo(file);
  // Keep the newest daily copies; download copies are only kept until the next one.
  const all = listBackups();
  all.filter((b) => /T[\d-]+\.db$/.test(b.file)).slice(1).forEach((b) => unlinkSync(b.file));
  all.filter((b) => !/T[\d-]+\.db$/.test(b.file)).slice(KEEP).forEach((b) => unlinkSync(b.file));
  Object.assign(backupState, { last: now, count: listBackups().length, error: '' });
  return file;
}

export function startBackups() {
  if (dbFile() === ':memory:') return;
  const run = () => {
    try { if (!listBackups().some((b) => !/T/.test(b.file.split('chalkngold-')[1]) && day(b.at) === day(Date.now()))) { backupNow(); console.log('Database backup saved'); } else Object.assign(backupState, { last: listBackups()[0].at, count: listBackups().length }); }
    catch (e) { backupState.error = e.message; console.error('Backup failed', e.message); reportError(e, 'daily backup'); }
  };
  setTimeout(run, 60e3).unref();
  setInterval(run, 6 * H).unref();
}
