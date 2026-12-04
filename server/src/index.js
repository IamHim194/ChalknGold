import { app } from './app.js';
import { config } from './config.js';
import { applyDuePriceChanges } from './routes/bettors.js';
import { startGameSync } from './games.js';

app.listen(config.port, () => console.log(`Chalk & Gold server on http://localhost:${config.port} (${/_live_/.test(config.stripeKey) ? 'LIVE' : 'test'} mode)`));

// Apply price changes whose 7-day notice is over. Hourly is plenty; use a real scheduler in production.
const tick = () => applyDuePriceChanges().catch((e) => console.error('price change job', e.message));
tick(); setInterval(tick, 60 * 60 * 1000).unref();

// Upcoming games from The Odds API (if ODDS_API_KEY is set).
startGameSync();
