// Our own game schedule. Slips pick a game from this list, so the start time comes from the schedule, not the bettor.
// Games come from three places: The Odds API's free upcoming-games list (when ODDS_API_KEY is set), an admin adding
// or fixing a game, and an admin uploading a season as CSV. Games an admin has edited are never overwritten by the sync.
import { reportError } from './errors.js';
import { db, put, newId } from './db.js';

const H = 3600e3, D = 24 * H;

// Our sport -> The Odds API sport keys. https://the-odds-api.com/sports-odds-data/sports-apis.html
export const SPORT_KEYS = {
  nfl: ['americanfootball_nfl'], nba: ['basketball_nba'], mlb: ['baseball_mlb'], nhl: ['icehockey_nhl'],
  cfb: ['americanfootball_ncaaf'], cbb: ['basketball_ncaab'], wnba: ['basketball_wnba'],
  ufc: ['mma_mixed_martial_arts'], boxing: ['boxing_boxing'],
  soccer: ['soccer_epl', 'soccer_usa_mls', 'soccer_uefa_champs_league', 'soccer_spain_la_liga', 'soccer_italy_serie_a', 'soccer_germany_bundesliga', 'soccer_mexico_ligamx'],
};
export const GAME_SPORTS = ['nfl', 'nba', 'ufc', 'mlb', 'nhl', 'cfb', 'cbb', 'wnba', 'soccer', 'boxing', 'golf', 'tennis'];

export const gameLabel = (g) => g.away + ' @ ' + g.home;
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 60);

// Status of the last sync, shown on the admin page.
export const syncState = { at: 0, ok: null, added: 0, updated: 0, error: '', remaining: null, lastCost: null, slowed: false };

// Live bets: how long after the start a game still takes live slips, in minutes. Closes well before a typical game
// ends, so nobody can post a "live" bet once the result is basically known. Team sports only: fights, golf and tennis
// have no reliable end time.
export const LIVE_WINDOW = { nfl: 135, cfb: 150, nba: 105, wnba: 90, cbb: 90, mlb: 120, nhl: 105, soccer: 80 };
export const LIVE_MAX_FAV = 300; // live picks can't be shorter than -300
export const liveUntil = (g) => LIVE_WINDOW[g.sport] ? g.startsAt + LIVE_WINDOW[g.sport] * 60e3 : 0;
export const isLiveNow = (g, now = Date.now()) => !!g && g.status === 'scheduled' && g.startsAt <= now && now < liveUntil(g);

// Games in progress that still take live slips (for the live-bet form).
export function liveGames({ sport, now = Date.now() } = {}) {
  return Object.values(db().games)
    .filter((g) => (!sport || g.sport === sport) && isLiveNow(g, now))
    .sort((a, b) => a.startsAt - b.startsAt)
    .map(({ id, sport, away, home, startsAt, source }) => ({ id, sport, away, home, startsAt, source, live: true, liveUntil: liveUntil({ sport, startsAt }) }));
}

// Upcoming games for the slip form: scheduled, not started, within the next `days` days.
// Each game also says how many open slips are on it (a count only, never who or what).
// perSport: keep only each sport's next few games, so a busy sport (soccer, college hoops) can't crowd out the rest.
export function upcomingGames({ sport, days = 14, limit = 500, perSport = 0, now = Date.now() } = {}) {
  const onGame = {};
  for (const sl of Object.values(db().slips)) {
    if (sl.removed || sl.result !== 'pending') continue;
    for (const id of new Set((sl.legs || []).map((l) => l.gameId).filter(Boolean))) onGame[id] = (onGame[id] || 0) + 1;
  }
  return Object.values(db().games)
    .filter((g) => g.status === 'scheduled' && g.startsAt > now && g.startsAt < now + days * D && (!sport || g.sport === sport))
    .sort((a, b) => a.startsAt - b.startsAt)
    .filter(((seen) => (g) => !perSport || (seen[g.sport] = (seen[g.sport] || 0) + 1) <= perSport)({}))
    .slice(0, limit)
    .map(({ id, sport, away, home, startsAt, source }) => ({ id, sport, away, home, startsAt, source, slips: onGame[id] || 0 }));
}

// Adds or edits a game by hand (admin). Admin-edited games are locked against the automatic sync.
export function saveGame({ id, sport, away, home, startsAt, status }, by = 'admin') {
  const old = id ? db().games[id] : null;
  if (id && !old) throw new Error('That game no longer exists.');
  const g = { ...(old || { id: newId('g'), source: 'admin', created: Date.now() }) };
  if (sport !== undefined) { if (!GAME_SPORTS.includes(sport)) throw new Error('Choose a sport.'); g.sport = sport; }
  if (away !== undefined) g.away = clean(away);
  if (home !== undefined) g.home = clean(home);
  if (startsAt !== undefined) { const t = Number(startsAt); if (!(t > 0)) throw new Error('Enter the start date and time.'); g.startsAt = t; }
  if (status !== undefined) { if (!['scheduled', 'postponed', 'canceled'].includes(status)) throw new Error('Unknown status.'); g.status = status; }
  g.status ||= 'scheduled';
  if (!g.sport || !g.away || !g.home || !g.startsAt) throw new Error('Every game needs a sport, both teams and a start time.');
  g.locked = true; g.updatedAt = Date.now(); g.updatedBy = by;
  return put('games', g.id, g);
}

// CSV upload: one game per line, "sport,away,home,start" where start is an ISO time with offset,
// e.g. "nfl,Bills,Chiefs,2026-12-13T16:25:00-05:00". A header line is skipped. Returns { added, errors }.
export function importCsv(text, by = 'admin') {
  const errors = []; let added = 0;
  String(text || '').split(/\r?\n/).slice(0, 3000).forEach((line, i) => {
    const raw = line.trim(); if (!raw || /^sport\s*,/i.test(raw)) return;
    const [sport, away, home, start] = raw.split(',').map((x) => x.trim());
    const t = Date.parse(start || '');
    if (!isFinite(t) || !/([+-]\d\d:?\d\d|Z)$/i.test(start)) { errors.push(`Line ${i + 1}: start time needs a date, time and time zone, like 2026-12-13T16:25:00-05:00`); return; }
    const dupe = Object.values(db().games).find((g) => g.sport === sport && g.away === clean(away) && g.home === clean(home) && Math.abs(g.startsAt - t) < 12 * H);
    try { saveGame({ id: dupe?.id, sport: String(sport || '').toLowerCase(), away, home, startsAt: t, status: 'scheduled' }, by); if (!dupe) added++; }
    catch (e) { errors.push(`Line ${i + 1}: ${e.message}`); }
  });
  return { added, errors: errors.slice(0, 20) };
}

// Pulls upcoming games from The Odds API. The events list is free on their plans (it doesn't use credits);
// if a response ever says it cost credits, the sync slows down to save the plan's quota.
export async function syncGames({ key = process.env.ODDS_API_KEY, fetchImpl = fetch, now = Date.now() } = {}) {
  if (!key) return { skipped: true };
  let added = 0, updated = 0; const errors = [];
  for (const [sport, keys] of Object.entries(SPORT_KEYS)) {
    for (const k of keys) {
      let r;
      try { r = await fetchImpl(`https://api.the-odds-api.com/v4/sports/${k}/events?apiKey=${encodeURIComponent(key)}&dateFormat=unix`); }
      catch (e) { errors.push(`${k}: can't reach The Odds API`); continue; }
      const h = (n) => r.headers?.get?.(n);
      if (h('x-requests-remaining') != null) syncState.remaining = Number(h('x-requests-remaining'));
      if (h('x-requests-last') != null) syncState.lastCost = Number(h('x-requests-last'));
      if (r.status === 401) { syncState.at = now; syncState.ok = false; syncState.error = 'The Odds API refused the key. Check ODDS_API_KEY in Railway.'; return { error: syncState.error }; }
      if (r.status === 404 || r.status === 422) continue; // sport out of season / not offered
      if (!r.ok) { errors.push(`${k}: error ${r.status}`); continue; }
      const list = await r.json().catch(() => []);
      for (const e of Array.isArray(list) ? list : []) {
        const startsAt = Number(e.commence_time) * 1000;
        if (!e.id || !(startsAt > now - 6 * H) || !e.home_team) continue;
        const id = 'odds_' + String(e.id).replace(/[^\w-]/g, '').slice(0, 64);
        const old = db().games[id];
        if (old?.locked) continue; // an admin fixed this one
        if (old?.final) continue; // finished: keep the final score
        const g = { id, sport, away: clean(e.away_team || 'TBD'), home: clean(e.home_team), startsAt, status: 'scheduled', source: 'odds', league: k, updatedAt: now, created: old?.created || now };
        if (!old) added++; else if (old.startsAt !== g.startsAt || old.away !== g.away || old.home !== g.home) updated++; else continue;
        put('games', id, g);
      }
    }
  }
  Object.assign(syncState, { at: now, ok: errors.length === 0, added, updated, error: errors.slice(0, 3).join('; '), slowed: (syncState.lastCost || 0) > 0 });
  return { added, updated, errors };
}

// Hourly while the events list stays free; every 12 hours if it ever starts using credits.
export function startGameSync() {
  if (!process.env.ODDS_API_KEY) { console.log('Games: ODDS_API_KEY not set, so the schedule only has games added by admins.'); return; }
  const run = async () => {
    try { const r = await syncGames(); console.log('Games sync:', JSON.stringify(r)); }
    catch (e) { console.error('Games sync failed', e.message); reportError(e, 'games sync'); syncState.ok = false; syncState.error = e.message; }
    setTimeout(run, (syncState.slowed ? 12 : 1) * H).unref();
  };
  setTimeout(run, 5000).unref();
}
