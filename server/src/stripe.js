// One shared Stripe client. The SDK pins the API version it was built for (2026-11-18.endive).
import Stripe from 'stripe';
import { config } from './config.js';

export const stripe = new Stripe(config.stripeKey, {
  // fetch-based client works behind HTTPS proxies (set NODE_USE_ENV_PROXY=1) and on serverless hosts
  httpClient: Stripe.createFetchHttpClient(),
  maxNetworkRetries: 2,
  appInfo: { name: 'chalkngold-server', version: '0.1.0' },
});
