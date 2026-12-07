// Error alerts: when something breaks on the server, admins get an email so they hear about it before users do.
// Errors are grouped: at most one email every 15 minutes, listing what happened (the same error is counted, not
// repeated). Emails go to every admin with a confirmed email, or to ALERT_EMAIL if that's set.
import { db } from './db.js';
import { sendMail } from './mailer.js';

const WAIT = () => Number(process.env.ERROR_ALERT_WAIT_MS ?? 15 * 60e3);
const queue = new Map(); // message -> { count, first, where }
let timer = null, lastSent = 0;
export const errorState = { total: 0, lastAt: 0, lastMsg: '' };

export const adminEmails = () => (process.env.ALERT_EMAIL ? [process.env.ALERT_EMAIL]
  : Object.values(db().users).filter((u) => (u.role === 'admin' || u.admin === true) && u.emailVerified && u.email && !u.banned).map((u) => u.email));

export function reportError(err, where = '') {
  const msg = String((err && (err.stack || err.message)) || err).split('\n').slice(0, 4).join('\n').slice(0, 600);
  const key = msg.split('\n')[0];
  Object.assign(errorState, { total: errorState.total + 1, lastAt: Date.now(), lastMsg: key });
  const q = queue.get(key) || { count: 0, first: Date.now(), where, msg };
  q.count++; queue.set(key, q);
  if (!timer) timer = setTimeout(flushErrors, Math.max(0, lastSent + WAIT() - Date.now())), timer.unref?.();
}

export async function flushErrors() {
  clearTimeout(timer); timer = null;
  if (!queue.size) return null;
  const items = [...queue.values()]; queue.clear(); lastSent = Date.now();
  const to = adminEmails(); if (!to.length) return null;
  const n = items.reduce((a, x) => a + x.count, 0);
  const text = `Chalk & Gold had ${n} server error${n > 1 ? 's' : ''}:\n\n` +
    items.map((x) => `• ${x.count}× ${x.where ? '[' + x.where + '] ' : ''}${x.msg}\n  first at ${new Date(x.first).toISOString()}`).join('\n\n') +
    `\n\nIf it keeps happening, check the Railway logs. You get at most one of these emails every 15 minutes.`;
  const subject = `⚠️ Chalk & Gold: ${n} server error${n > 1 ? 's' : ''}`;
  for (const addr of to) await sendMail({ to: addr, subject, text }).catch((e) => console.error('error alert email failed', e.message));
  return { to, n };
}

// Errors that would otherwise only show up in the logs.
export function watchProcess() {
  process.on('unhandledRejection', (e) => { console.error('Unhandled rejection', e); reportError(e, 'background'); });
  process.on('uncaughtException', (e) => { console.error('Uncaught exception', e); reportError(e, 'crash'); flushErrors().finally(() => process.exit(1)); });
}
