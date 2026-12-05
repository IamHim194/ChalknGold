// Bettor records, calculated on the server from graded slips only, so every visitor sees the same honest numbers.
// Units are flat: every slip counts as risking 1 unit whatever the dollar stake (win at -110 = +0.91u, loss = -1u, push = 0).
import { db } from './db.js';

const D = 24 * 60 * 60 * 1000;

const toDec = (am) => {
  const n = parseFloat(String(am).replace('−', '-'));
  if (!isFinite(n) || Math.abs(n) < 100) return null;
  return n > 0 ? 1 + n / 100 : 1 + 100 / Math.abs(n);
};
// A pick that pushed drops out of a parlay (pays as if it wasn't there).
export const slipDecimal = (s) => (s.legs || []).reduce((a, l) => a * (l.result === 'push' && s.legs.length > 1 ? 1 : (toDec(l.odds) || 1)), 1);
export function slipUnits(s) {
  if (s.result === 'won') return slipDecimal(s) - 1;
  if (s.result === 'lost') return -1;
  return 0;
}

// Midnight on the 1st of this month, New York time ("this month" on the site).
export function monthStart(now = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric' }).formatToParts(new Date(now)).map((x) => [x.type, x.value]));
  let t = Date.UTC(+p.year, +p.month - 1, 1, 5); // midnight EST
  const h = +new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date(t));
  if (h === 1) t -= 60 * 60 * 1000; // daylight time: midnight is 04:00 UTC
  return t;
}

const blank = () => ({ removed: 0, record: { w: 0, l: 0, p: 0 }, month: { w: 0, l: 0, p: 0, units: 0 }, d90: { w: 0, l: 0, p: 0, units: 0 }, all: { units: 0 }, live: { w: 0, l: 0, p: 0, units: 0 }, ungraded: 0, last5: [] });
const KEY = { won: 'w', lost: 'l', push: 'p' };
const round = (n) => Math.round(n * 100) / 100;

// { handle: record } for every bettor with slips. Slips count by game time (startsAt).
// Removed slips (taken down by an admin): a slip that was already graded still counts, so taking a slip down can never
// hide a loss. Removed slips that weren't graded don't count. Either way the number removed is public.
// Slips still ungraded a day after the game are counted as "ungraded" and shown.
export function bettorRecords(now = Date.now()) {
  const from30 = monthStart(now), from90 = now - 90 * D;
  const out = {};
  const slips = Object.values(db().slips).sort((a, b) => b.startsAt - a.startsAt);
  for (const s of slips) {
    const r = out[s.bettor] || (out[s.bettor] = blank());
    const k = KEY[s.result];
    if (s.removed) { r.removed++; if (!k) continue; }
    if (!k) { if (s.startsAt < now - D) r.ungraded++; continue; }
    const u = slipUnits(s);
    r.record[k]++; r.all.units += u;
    if (s.live) { r.live[k]++; r.live.units += u; } // live bets are also shown on their own (Pregame vs Live)
    if (s.startsAt >= from30) { r.month[k]++; r.month.units += u; }
    if (s.startsAt >= from90) { r.d90[k]++; r.d90.units += u; }
    if (r.last5.length < 5) r.last5.push(s.result);
  }
  // ROI: profit as a share of units risked on slips that won or lost (pushes give the stake back).
  const roi = (x) => (x.w + x.l ? Math.round((x.units / (x.w + x.l)) * 1000) / 10 : 0);
  for (const r of Object.values(out)) { r.all.roi = roi({ ...r.record, units: r.all.units }); r.month.roi = roi(r.month); r.d90.roi = roi(r.d90); }
  for (const r of Object.values(out)) { r.month.units = round(r.month.units); r.d90.units = round(r.d90.units); r.all.units = round(r.all.units); r.live.units = round(r.live.units); }
  return out;
}
export const emptyRecord = blank;
