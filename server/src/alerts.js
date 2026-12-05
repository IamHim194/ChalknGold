// New-slip email alerts. When a bettor posts, everyone with access to their slips (a live subscription, or a canceled
// one that hasn't run out) gets an email. Slips posted close together go out as one email, so a bettor posting
// five picks in a row sends one email, not five.
// Who gets them: confirmed email only, alerts not turned off, and that bettor not muted.
// Every email has a one-click turn-off link (and the List-Unsubscribe header Gmail and Apple Mail use).
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';
import { db, save } from './db.js';
import { sendMail, esc } from './mailer.js';
import { pushTo } from './push.js';

const LIVE = ['active', 'trialing', 'past_due'];
const DELAY = () => Number(process.env.ALERT_DELAY_MS ?? 90e3); // wait this long for more slips before sending
const pending = new Map(); // bettor -> { slipIds, timer }

const hasAccess = (s) => LIVE.includes(s.status) || (s.status === 'canceled' && s.currentPeriodEnd > Date.now());

// Who should hear about new slips from `bettor`: subscribers (every slip) and people who turned on free-pick
// alerts from the bettor's profile without subscribing (free slips only).
const canGet = (u, bettor) => u && u.username !== bettor && !u.banned && u.email && u.emailVerified &&
  !u.alertsOff && !(u.alertMute || []).includes(bettor) && !(u.rg && u.rg.until > Date.now());
export function alertGroups(bettor) {
  const subNames = new Set(Object.values(db().subscriptions).filter((s) => s.handle === bettor && hasAccess(s)).map((s) => s.username));
  const subs = [...subNames].map((n) => db().users[n]).filter((u) => canGet(u, bettor));
  const free = Object.values(db().users).filter((u) => !subNames.has(u.username) && (u.notifyFree || []).includes(bettor) && canGet(u, bettor));
  return { subs, free };
}
export const alertList = (bettor) => alertGroups(bettor).subs;

// Phone notifications go to the same people as emails, except they don't need a confirmed email or the email
// switch on: turning notifications on for a device is the choice. Muting a bettor or taking a break still applies.
const canPush = (u, bettor) => u && u.username !== bettor && !u.banned && (u.pushSubs || []).length &&
  !(u.alertMute || []).includes(bettor) && !(u.rg && u.rg.until > Date.now());
export function pushGroups(bettor) {
  const subNames = new Set(Object.values(db().subscriptions).filter((s) => s.handle === bettor && hasAccess(s)).map((s) => s.username));
  const subs = [...subNames].map((n) => db().users[n]).filter((u) => canPush(u, bettor));
  const free = Object.values(db().users).filter((u) => !subNames.has(u.username) && (u.notifyFree || []).includes(bettor) && canPush(u, bettor));
  return { subs, free };
}
export function pushMessage(bettor, slips, free) {
  const n = slips.length, s = slips[0], live = slips.some((x) => x.live);
  const title = (live ? '🔴 LIVE · ' : '') + bettor + (n === 1 ? ' posted a ' + (free ? 'free ' : '') + s.sport.toUpperCase() + (s.live ? ' live bet' : ' slip') : ' posted ' + n + (free ? ' free' : '') + ' slips');
  const body = n === 1 ? s.legs.map((l) => l.pick + ' (' + String(l.odds).replace('-', '−') + ')').join(' · ') : 'Tap to see them before the game.';
  return { title, body, url: '/#/u/' + encodeURIComponent(bettor), tag: 'slips-' + bettor };
}

// The per-user key in turn-off links. Random, stored on the user, so a link can't be guessed or forged.
function alertKey(u) { if (!u.alertKey) { u.alertKey = randomBytes(18).toString('base64url'); save(); } return u.alertKey; }
export const offLink = (u, bettor) => `${config.apiUrl}/api/alerts/off?u=${encodeURIComponent(u.username)}&k=${alertKey(u)}` + (bettor ? `&b=${encodeURIComponent(bettor)}` : '');
export function checkKey(u, k) {
  if (!u || !u.alertKey) return false;
  const a = Buffer.from(String(k || '')), b = Buffer.from(u.alertKey);
  return a.length === b.length && timingSafeEqual(a, b);
}

const when = (t) => new Date(t).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York', timeZoneName: 'short' });
const odds = (o) => (o > 0 ? '+' + o : String(o).replace('-', '−'));

export function alertEmail(u, bettor, slips, lockedCount = 0, free = false) {
  const n = slips.length, sports = [...new Set(slips.map((s) => s.sport.toUpperCase()))].join(', ');
  const kind = free ? 'free' : 'new';
  const liveTag = slips.some((s) => s.live) ? 'LIVE: ' : '';
  const subject = liveTag + (n === 1 ? `${bettor} posted a ${kind} ${sports} ${slips[0].live ? 'live bet' : 'slip'}` : `${bettor} posted ${n} ${kind} slips (${sports})`);
  const link = `${config.appUrl}/#/u/${encodeURIComponent(bettor)}`;
  const offAll = offLink(u), offOne = offLink(u, bettor);
  const teaserText = lockedCount ? `\n\n${bettor} also posted ${lockedCount} subscriber-only slip${lockedCount > 1 ? 's' : ''}. Subscribe to see ${lockedCount > 1 ? 'them' : 'it'}: ${link}/subscribe` : '';
  const teaserHtml = lockedCount ? `<div style="border:1px dashed #D4AF37;border-radius:12px;padding:12px 16px;margin:0 0 12px;color:#ddd;font-size:14px">🔒 ${esc(bettor)} also posted <b>${lockedCount} subscriber-only slip${lockedCount > 1 ? 's' : ''}</b>. <a href="${esc(link)}/subscribe" style="color:#D4AF37">Subscribe to see ${lockedCount > 1 ? 'them' : 'it'}</a>.</div>` : '';
  const lines = slips.map((s) => {
    const legs = s.legs.map((l) => `  • ${l.pick} (${l.odds.replace('-', '−')})${l.game ? ' · ' + l.game : ''}`).join('\n');
    return `${s.sport.toUpperCase()} ${s.kind === 'parlay' ? s.legs.length + '-leg parlay ' + odds(s.odds) : 'straight bet'} · $${s.stake} · ${s.live ? 'LIVE bet, game in progress' : 'starts ' + when(s.startsAt)}\n${legs}${s.note ? '\n  "' + s.note + '"' : ''}`;
  });
  const text = `Hi ${u.username},\n\n${bettor} just posted:\n\n${lines.join('\n\n')}${teaserText}\n\nSee it on Chalk & Gold: ${link}\n\n` +
    `Bet responsibly. If gambling stops being fun, call 1-800-GAMBLER.\n\n` +
    `Stop emails about ${bettor}: ${offOne}\nStop all new-slip emails: ${offAll}\nOr change this anytime on your Subscriptions page.`;
  const card = (s) => `<div style="border:1px solid #333;border-radius:12px;padding:14px 16px;margin:0 0 12px;background:#111">
<div style="font-size:12px;letter-spacing:.06em;color:#D4AF37;font-weight:700">${esc(s.sport.toUpperCase())} · ${s.kind === 'parlay' ? esc(s.legs.length + '-LEG PARLAY ' + odds(s.odds)) : 'STRAIGHT'} · $${esc(s.stake)}</div>
${s.legs.map((l) => `<div style="margin-top:8px;font-size:16px;color:#fff;font-weight:600">${esc(l.pick)} <span style="color:#aaa;font-weight:400">${esc(l.odds.replace('-', '−'))}</span></div>${l.game ? `<div style="font-size:13px;color:#999">${esc(l.game)}</div>` : ''}`).join('')}
<div style="margin-top:10px;font-size:13px;color:${s.live ? '#F87171;font-weight:700' : '#bbb'}">${s.live ? 'LIVE bet · game in progress, odds move fast' : 'Starts ' + esc(when(s.startsAt))}</div>${s.note ? `<div style="margin-top:8px;font-size:14px;color:#ddd;font-style:italic">“${esc(s.note)}”</div>` : ''}</div>`;
  const html = `<div style="background:#000;padding:24px 12px;font-family:Inter,Arial,sans-serif"><div style="max-width:520px;margin:0 auto;color:#eee">
<div style="font-family:Georgia,serif;font-size:22px;color:#D4AF37;margin-bottom:16px">Chalk &amp; Gold</div>
<p style="font-size:16px;margin:0 0 16px">Hi ${esc(u.username)}, <b>${esc(bettor)}</b> just posted ${n === 1 ? 'a new slip' : n + ' new slips'}:</p>
${slips.map(card).join('')}
${teaserHtml}
<a href="${esc(link)}" style="display:inline-block;background:#D4AF37;color:#000;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px;margin:6px 0 20px">See it on Chalk &amp; Gold</a>
<p style="font-size:12px;color:#888;margin:0 0 6px">Bet responsibly. If gambling stops being fun, call 1-800-GAMBLER.</p>
<p style="font-size:12px;color:#888;margin:0"><a href="${esc(offOne)}" style="color:#aaa">Stop emails about ${esc(bettor)}</a> · <a href="${esc(offAll)}" style="color:#aaa">Stop all new-slip emails</a></p>
</div></div>`;
  return { to: u.email, subject, text, html, headers: { 'List-Unsubscribe': `<${offAll}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } };
}

async function flush(bettor) {
  const p = pending.get(bettor); pending.delete(bettor); if (!p) return;
  const slips = p.slipIds.map((id) => db().slips[id]).filter((s) => s && !s.removed && s.result === 'pending').sort((a, b) => a.postedAt - b.postedAt);
  if (!slips.length) return;
  const { subs, free } = alertGroups(bettor);
  const freeSlips = slips.filter((s) => s.visibility === 'free'), locked = slips.length - freeSlips.length;
  const jobs = subs.map((u) => [u, slips, 0, false]).concat(freeSlips.length ? free.map((u) => [u, freeSlips, locked, true]) : []);
  for (const [u, list, n, isFree] of jobs) {
    try { await sendMail(alertEmail(u, bettor, list, n, isFree)); }
    catch (e) { console.error('alert email failed', u.username, e.message); }
  }
  const pg = pushGroups(bettor);
  const pushes = pg.subs.map((u) => [u, slips, false]).concat(freeSlips.length ? pg.free.map((u) => [u, freeSlips, true]) : []);
  for (const [u, list, isFree] of pushes) await pushTo(u, pushMessage(bettor, list, isFree)).catch((e) => console.error('push failed', u.username, e.message));
}

// Called after a slip is saved. Live bets skip the wait (and send any slips already waiting with them).
export function queueSlipAlert(slip) {
  const p = pending.get(slip.bettor) || { slipIds: [], first: Date.now() };
  p.slipIds.push(slip.id);
  clearTimeout(p.timer);
  // Never hold the first slip more than 10 minutes, even if the bettor keeps posting.
  // Live bets go out right away: live odds move fast.
  p.timer = setTimeout(() => flush(slip.bettor), slip.live ? 0 : Math.max(0, Math.min(DELAY(), p.first + 10 * 60e3 - Date.now())));
  p.timer.unref?.();
  pending.set(slip.bettor, p);
}
export const flushAllAlerts = () => Promise.all([...pending.keys()].map((b) => { clearTimeout(pending.get(b).timer); return flush(b); }));
