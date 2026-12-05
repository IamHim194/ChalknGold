// Auto-grading: picks made from the menu (moneyline, spread, over/under) on a game from our schedule are graded by the
// computer from the final score, so a bettor can't mark a losing pick as a win. Scores come from The Odds API's scores
// feed (the same service as the schedule). Other picks (player props, games not on the schedule) are graded by the bettor
// and labeled that way.
import { reportError } from './errors.js';
import { db, put, save } from './db.js';

const M = 60e3, H = 60 * M, D = 24 * H;

// Roughly how long a game lasts, in minutes. We ask for the score once a game should be over, not before (saves credits).
export const GAME_LEN = { nfl: 195, cfb: 210, nba: 150, wnba: 125, cbb: 130, mlb: 185, nhl: 155, soccer: 115 };
export const MARKETS = ['ml', 'spread', 'total'];
// If no final score has come in this long after a game should have ended, the bettor may grade it themselves.
export const SCORE_WAIT = 12 * H;
export const expectedEnd = (g) => g.startsAt + (GAME_LEN[g.sport] || 180) * M;
export const scoreable = (g) => !!g && g.source === 'odds' && !!GAME_LEN[g.sport];

const fmtLine = (n) => (n > 0 ? '+' : '') + n;
const isHalf = (n) => Number.isFinite(n) && Math.abs(n * 2 - Math.round(n * 2)) < 1e-9;

// Checks a menu pick against its game and writes its text ("Bills -3.5", "Over 47.5", "Bills ML"). Returns an error or ''.
export function buildPick(l, g) {
  const team = l.side === 'home' ? g.home : l.side === 'away' ? g.away : '';
  if (l.market === 'ml') {
    if (l.side === 'draw') { if (g.sport !== 'soccer') return 'Draw is only a pick in soccer.'; l.pick = 'Draw (' + g.away + ' @ ' + g.home + ')'; }
    else if (!team) return 'Choose the team for each moneyline pick.';
    else l.pick = team + ' ML';
    delete l.line;
  } else if (l.market === 'spread') {
    const n = Number(l.line);
    if (!team) return 'Choose the team for each spread pick.';
    if (!isHalf(n) || Math.abs(n) > 60) return 'Spreads look like -3.5 or +7 (whole or half points).';
    l.line = n; l.pick = team + ' ' + (n === 0 ? 'PK' : fmtLine(n));
  } else if (l.market === 'total') {
    const n = Number(l.line);
    if (l.side !== 'over' && l.side !== 'under') return 'Choose Over or Under.';
    if (!isHalf(n) || n <= 0 || n > 400) return 'Totals look like 47.5 or 220 (whole or half points).';
    l.line = n; l.pick = (l.side === 'over' ? 'Over ' : 'Under ') + n;
  } else return 'Unknown bet type.';
  l.auto = true;
  return '';
}

// won / lost / push for one menu pick, given the final score.
export function legResult(l, g) {
  const f = g.final; if (!f) return null;
  const mine = l.side === 'home' ? f.home : f.away, theirs = l.side === 'home' ? f.away : f.home;
  if (l.market === 'ml') {
    if (l.side === 'draw') return f.home === f.away ? 'won' : 'lost';
    if (mine === theirs) return g.sport === 'soccer' ? 'lost' : 'push'; // soccer moneyline is 3-way: a draw loses
    return mine > theirs ? 'won' : 'lost';
  }
  if (l.market === 'spread') { const d = mine + l.line - theirs; return d > 0 ? 'won' : d < 0 ? 'lost' : 'push'; }
  if (l.market === 'total') { const t = f.home + f.away; if (t === l.line) return 'push'; return (t > l.line) === (l.side === 'over') ? 'won' : 'lost'; }
  return null;
}

// Slip-level: any losing pick loses the slip; all picks graded and none lost = won (or push if every pick pushed).
const slipFrom = (legs) => legs.some((l) => l.result === 'lost') ? 'lost' : legs.every((l) => l.result) ? (legs.every((l) => l.result === 'push') ? 'push' : 'won') : null;
const autoLegs = (s) => s.legs.filter((l) => l.auto && l.gameId);
export const isAutoSlip = (s) => s.legs.length > 0 && s.legs.every((l) => l.auto && l.gameId);

// Grades every pending slip it can. Returns how many slips it finished.
export function autoGrade(now = Date.now()) {
  let done = 0;
  for (const s of Object.values(db().slips)) {
    if (s.removed || s.result !== 'pending') continue;
    let changed = false;
    for (const l of autoLegs(s)) {
      if (l.result) continue;
      const g = db().games[l.gameId], r = g && legResult(l, g);
      if (r) { l.result = r; changed = true; }
    }
    const r = slipFrom(s.legs);
    // A losing menu pick settles the slip right away. Otherwise only an all-menu slip is settled by the computer;
    // a slip with an "Other" pick waits for the bettor to grade that pick.
    if (r && (r === 'lost' || isAutoSlip(s)) && s.legs.filter((l) => l.result === 'lost').every((l) => l.auto)) {
      s.result = r; s.gradedAt = now; s.gradedBy = 'auto'; changed = true; done++;
    }
    if (changed) put('slips', s.id, s);
  }
  return done;
}

// Can the bettor grade this slip, and with which result? Returns an error or ''.
export function bettorGradeError(s, result, now = Date.now()) {
  const legs = autoLegs(s);
  if (!legs.length) return '';
  const waiting = legs.filter((l) => !l.result);
  if (waiting.length) {
    // Scores never came in (feed down, game not covered): after SCORE_WAIT the bettor may grade it.
    const stuck = waiting.every((l) => { const g = db().games[l.gameId]; return !scoreable(g) || now > expectedEnd(g) + SCORE_WAIT; });
    if (!stuck) return isAutoSlip(s) ? 'This slip grades itself from the final score once the game ends.' : 'Wait for the final score: your menu picks on this slip grade themselves first.';
    return '';
  }
  if (result !== 'lost' && legs.some((l) => l.result === 'lost')) return 'One of the picks on this slip lost, by the final score.';
  return '';
}

// ---------- scores feed ----------
export const scoreState = { at: 0, ok: null, checked: 0, finals: 0, graded: 0, error: '', remaining: null };
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 60);

// Leagues that have a game with an ungraded menu pick, which should be over by now (and started in the last 3 days).
export function leaguesToCheck(now = Date.now()) {
  const need = new Set();
  for (const s of Object.values(db().slips)) {
    if (s.removed || s.result !== 'pending') continue;
    for (const l of autoLegs(s)) {
      const g = db().games[l.gameId];
      if (!scoreable(g) || g.final || !g.league) continue;
      if (now > expectedEnd(g) && g.startsAt > now - 3 * D) need.add(g.league);
    }
  }
  return [...need];
}

export async function syncScores({ key = process.env.ODDS_API_KEY, fetchImpl = fetch, now = Date.now() } = {}) {
  if (!key) return { skipped: true };
  const leagues = leaguesToCheck(now);
  let finals = 0; const errors = [];
  for (const k of leagues) {
    if (scoreState.remaining != null && scoreState.remaining < 20) { errors.push('Odds API credits almost used up, scores paused'); break; }
    let r;
    try { r = await fetchImpl(`https://api.the-odds-api.com/v4/sports/${k}/scores/?apiKey=${encodeURIComponent(key)}&daysFrom=3&dateFormat=unix`); }
    catch (e) { errors.push(`${k}: can't reach The Odds API`); continue; }
    const rem = r.headers?.get?.('x-requests-remaining'); if (rem != null) scoreState.remaining = Number(rem);
    if (!r.ok) { errors.push(`${k}: error ${r.status}`); continue; }
    const list = await r.json().catch(() => []);
    for (const e of Array.isArray(list) ? list : []) {
      if (!e.completed || !Array.isArray(e.scores)) continue;
      const g = db().games['odds_' + String(e.id).replace(/[^\w-]/g, '').slice(0, 64)];
      if (!g || g.final) continue;
      const pts = (name) => { const x = e.scores.find((sc) => clean(sc.name) === name); return x ? Number(x.score) : NaN; };
      const home = pts(g.home), away = pts(g.away);
      if (!Number.isFinite(home) || !Number.isFinite(away)) continue;
      g.final = { home, away, at: now, source: 'odds' }; g.status = 'final';
      put('games', g.id, g); finals++;
    }
  }
  const graded = autoGrade(now);
  Object.assign(scoreState, { at: now, ok: errors.length === 0, checked: leagues.length, finals, graded, error: errors.slice(0, 3).join('; ') });
  return { checked: leagues.length, finals, graded, errors };
}

// Every 20 minutes. A call only happens for a league with a finished game that still has an ungraded pick.
export function startScoreSync() {
  if (!process.env.ODDS_API_KEY) return;
  const run = async () => {
    try { const r = await syncScores(); if (r.checked) console.log('Scores sync:', JSON.stringify(r)); }
    catch (e) { console.error('Scores sync failed', e.message); reportError(e, 'scores sync'); scoreState.ok = false; scoreState.error = e.message; }
    setTimeout(run, 20 * M).unref();
  };
  setTimeout(run, 30e3).unref();
}

// Admin typed a final score (games added by hand have no score feed).
export function setFinal(g, home, away, now = Date.now()) {
  g.final = { home, away, at: now, source: 'admin' }; g.status = 'final';
  put('games', g.id, g); save();
  return autoGrade(now);
}
