import { app } from './app.js';
import { config } from './config.js';
import { applyDuePriceChanges } from './routes/bettors.js';
import { startGameSync } from './games.js';
import { startScoreSync } from './grading.js';
import { backfillFounding } from './founding.js';
import { startBackups } from './backup.js';
import { watchProcess } from './errors.js';

app.listen(config.port, () => console.log(`Chalk & Gold server on http://localhost:${config.port} (${/_live_/.test(config.stripeKey) ? 'LIVE' : 'test'} mode)`));

// Apply price changes whose 7-day notice is over. Hourly is plenty; use a real scheduler in production.
const tick = () => applyDuePriceChanges().catch((e) => console.error('price change job', e.message));
tick(); setInterval(tick, 60 * 60 * 1000).unref();

// Upcoming games from The Odds API (if ODDS_API_KEY is set).
startGameSync();
// Final scores for auto-grading (only for finished games that still have ungraded menu picks).
startScoreSync();

// Bettors who joined before the Founding Bettor badge existed get their numbers now (first 25 only).
backfillFounding();

// A copy of the database once a day (last 7 kept).
startBackups();

// Email admins about server errors (grouped, at most every 15 minutes).
watchProcess();
