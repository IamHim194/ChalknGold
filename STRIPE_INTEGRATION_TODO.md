# Stripe Integration TODO

Chalk & Gold uses **hosted Stripe Checkout**: when a fan taps Subscribe, the server checks their ID, location, spending limit and duplicates, creates a Checkout Session, and sends them to a Stripe-hosted page. The existing Checkout Session call was updated with the settings chosen in Checkout Studio. No new files, routes or endpoints were added.

## Values to Replace

**None.** Every placeholder-type parameter already uses a real value from the app.

**Files checked:**
- [server/src/routes/fans.js](server/src/routes/fans.js)

| Field | Current Value | Status |
|-------|--------------|--------|
| mode | `subscription` | Correct: fans pay monthly. |
| line_items[].price | `b.priceId` | Real: each bettor's own monthly Price, created by `POST /api/bettor/price`. |
| success_url | `${APP_URL}/#/u/<bettor>?subscribed=1&session_id={CHECKOUT_SESSION_ID}` | Real. Make sure `APP_URL` in `server/.env` is your live site (e.g. `https://chalkngold.com`) in production. |
| cancel_url | `${APP_URL}/#/u/<bettor>/subscribe` | Real. Same `APP_URL` note. |

## Configured Parameters

These parameters were configured in Checkout Studio and are now set in the Checkout Session call.

**Files containing these parameters:**
- [server/src/routes/fans.js](server/src/routes/fans.js)

| Parameter | Value |
|-----------|-------|
| ui_mode | `hosted_page` (installed `stripe` SDK is 23.2.0; SDKs below 21.0.0 would need `hosted`) |
| billing_address_collection | `auto` |
| phone_number_collection | `{ enabled: false }` |
| automatic_tax | `{ enabled: false }` |
| allow_promotion_codes | `false` |
| payment_method_collection | `always` |
| submit_type | `auto` |
| saved_payment_method_options | `{ payment_method_save: 'enabled' }` |
| integration_identifier | `hosted_web_0002` |
| origin_context | `web` |

### What changed in the call

| Parameter | Before | After |
|-----------|--------|-------|
| automatic_tax | `{ enabled: true, liability: { type: 'self' } }` | `{ enabled: false }`. The `liability` setting was removed because it only applies when tax is on. |
| integration_identifier | random `cng_sub_xxxxxxxx` per session (from `tag()`) | `hosted_web_0002`. The `tag()` helper in the same file is now unused; it was left in place to keep the change to the call itself. |
| *(new)* | — | `ui_mode`, `billing_address_collection`, `phone_number_collection`, `allow_promotion_codes`, `payment_method_collection`, `submit_type`, `saved_payment_method_options`, `origin_context` |

Kept unchanged: `customer`, `customer_update`, `subscription_data` (20% platform fee + transfer to the bettor), `client_reference_id`, `mode`, `line_items`, `success_url`, `cancel_url`.

> **Decide on sales tax.** Checkout Studio set `automatic_tax` to **off**, so Checkout no longer calculates or collects sales tax. Before this change the platform collected it (`liability: self`). Ask your tax advisor whether ChalknGold LLC must collect sales tax on subscriptions in Texas or other states. If yes, turn tax back on in Checkout Studio (or set `automatic_tax: { enabled: true, liability: { type: 'self' } }` again) **and** add registrations under Dashboard → Tax → Registrations. `server/scripts/check-tax.js` and the server README still describe tax as on.

## Setup

1. **Environment variables** in `server/.env` (copy from [server/.env.example](server/.env.example); never commit `.env`):
   - `STRIPE_SECRET_KEY`: a **test** key (`sk_test_...` or restricted `rk_test_...`) while building. Live keys only on the production server.
   - `STRIPE_WEBHOOK_SECRET`: from `stripe listen` locally, or the Dashboard webhook endpoint in production.
   - `STRIPE_THIN_WEBHOOK_SECRET`: for connected-account (v2) events.
   - `APP_URL`: where the website runs (used for `success_url`, `cancel_url` and CORS).
   - No publishable key is needed: hosted Checkout runs entirely on Stripe's page.
2. **Dependencies:** `cd server && npm install` (`stripe` 23.2.0, `express`, `nodemailer`).
3. **Run:** `npm run dev` in `server/`, and set the site's API address in `js/config.js` (`apiBase`).
4. **Webhooks:** `stripe listen --forward-to localhost:4242/webhooks/stripe` while testing. Production needs endpoints for `/webhooks/stripe` and `/webhooks/stripe-accounts` in the Dashboard.
5. **Finish Connect platform setup** in the Dashboard. Until then, bettors can't create payout accounts, so checkout refuses with "hasn't finished payout setup yet."

## Project structure (relevant files)

```
server/
  src/routes/fans.js       POST /api/fan/checkout  ← the Checkout Session call
  src/routes/bettors.js    bettor Stripe accounts, prices, price changes
  src/routes/webhooks.js   checkout.session.completed, subscription + invoice events
  src/stripe.js            shared Stripe client
STRIPE_INTEGRATION_TODO.md this file
```

## How it works

1. Fan taps **Subscribe** on a bettor's page. The site calls `POST /api/fan/checkout { handle }`.
2. The server checks: ID verified, location confirmed in the last 10 minutes, not on a break or self-excluded, under their monthly limit, not already subscribed, and the bettor's payouts are active.
3. The server creates a hosted Checkout Session (`mode: subscription`) on the bettor's Price, with a 20% application fee and the rest transferred to the bettor's connected account.
4. The fan pays on Stripe's page and returns to the bettor's profile.
5. Access is granted by the **webhook** (`checkout.session.completed` / `customer.subscription.*`), not by the return page.

## Testing

Use test mode only. Card `4242 4242 4242 4242`, any future expiry, any CVC, any ZIP.

| Card | Result |
|------|--------|
| 4242 4242 4242 4242 | Succeeds |
| 4000 0025 0000 3155 | Requires 3D Secure authentication |
| 4000 0000 0000 9995 | Declined (insufficient funds) |
| 4000 0000 0000 0341 | Attaches, then fails on renewal (tests `invoice.payment_failed`) |

Server tests: `cd server && STRIPE_SECRET_KEY=sk_test_... npm test`.

## Next steps

- Decide on sales tax (see the note above).
- Finish Connect platform setup, then run a full test: bettor onboarding → fan checkout → 80/20 split → cancel and refund.
- Replace the demo login (`X-Demo-User`) with real auth, and connect the ID and location vendors.
- Move from `data/db.json` to a real database.
- Before going live: live restricted key on the server only, production webhook endpoints, and Stripe's go-live checklist.

## Resources

- Stripe support: https://support.stripe.com
- Stripe MCP (for AI-assisted Stripe work): https://docs.stripe.com/mcp
- Checkout Sessions API: https://docs.stripe.com/api/checkout/sessions/create
