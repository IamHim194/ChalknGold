// Loads settings from the environment (and .env in development).
import { existsSync } from 'node:fs';

if (existsSync(new URL('../.env', import.meta.url))) process.loadEnvFile(new URL('../.env', import.meta.url));

function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name}. Copy .env.example to .env and fill it in.`);
  return v;
}

export const config = {
  stripeKey: required('STRIPE_SECRET_KEY'),
  webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
  thinWebhookSecret: process.env.STRIPE_THIN_WEBHOOK_SECRET || '',
  appUrl: (process.env.APP_URL || 'http://localhost:8765').replace(/\/$/, ''),
  // Where this server is reached (for links in emails). In production the site and server share one address.
  apiUrl: (process.env.API_URL || process.env.APP_URL || 'http://localhost:4242').replace(/\/$/, ''),
  port: Number(process.env.PORT || 4242),
  feePercent: Number(process.env.PLATFORM_FEE_PERCENT || 20),
  taxCode: process.env.STRIPE_TAX_CODE || 'txcd_10701401',
  production: process.env.NODE_ENV === 'production',
  priceNoticeDays: 7,
  locationCheckMaxAgeMs: 10 * 60 * 1000,
};

if (config.production && /_test_/.test(config.stripeKey)) console.warn('Warning: NODE_ENV=production but STRIPE_SECRET_KEY is a test key.');
if (!config.production && /_live_/.test(config.stripeKey)) throw new Error('Refusing to start: live Stripe key outside production.');

// Catch the most common hosting mistake: APP_URL left as the example, or missing https://.
if (config.production && !/^https:\/\/[^/]+$/.test(config.appUrl)) console.warn(`Warning: APP_URL is "${config.appUrl}". It should be your site's address, like https://chalkngold.com (emails and Stripe use it).`);
if (config.production && /YOUR-ADDRESS|localhost/i.test(config.appUrl + config.apiUrl)) console.warn('Warning: APP_URL / API_URL still have the example value or localhost. Set them to your real address.');
