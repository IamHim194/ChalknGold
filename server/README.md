# Chalk & Gold server (Stripe)

Small Node.js backend that handles money for Chalk & Gold:

| What | Stripe product | How |
|---|---|---|
| Bettors get paid | **Connect** (Accounts v2) | Express dashboard; platform collects fees and owns losses; Recipient configuration with `stripe_transfers`. Stripe-hosted onboarding collects ID, bank and tax info, and issues 1099s. |
| Fans subscribe monthly | **Billing + Checkout** | One Product per bettor, monthly Price. Checkout in `subscription` mode. Destination charges: `transfer_data.destination` = bettor, `application_fee_percent` = 20. |
| Cancel / change card | **Customer Portal** | `POST /api/fan/portal` |
| Sales tax | **Stripe Tax** | `automatic_tax` with `liability: self` (Chalk & Gold is the seller of record). Tax code `txcd_10701401` by default. |
| Source of truth | **Webhooks** | `/webhooks/stripe` (subscriptions, invoices, disputes, refunds, fraud warnings) and `/webhooks/stripe-accounts` (v2 thin events for bettor accounts). |

Built from Stripe's own best-practice guides (Stripe Claude plugin), SDK `stripe@23.2.0`, API version `2026-11-18.endive`.

## Run it locally (test mode)

```bash
cd server
npm install
cp .env.example .env      # put a TEST restricted key (rk_test_...) in it
npm start                 # http://localhost:4242
```

Forward webhooks to your machine with the Stripe CLI (it prints the `whsec_...` to put in `.env`):

```bash
stripe listen --forward-to localhost:4242/webhooks/stripe
stripe listen --thin-events 'v2.core.account*' --forward-thin-to localhost:4242/webhooks/stripe-accounts
```

Tests (use a test key): `npm test`. Tax status: `npm run check-tax`.

## Connect the website

The site stays a pure demo until you point it at this server. In `js/config.js` set `apiBase` to the server URL (for example `https://api.chalkngold.com`), or for local testing run this in the browser console:

```js
localStorage.setItem('chalkngold.apiBase', 'http://localhost:4242'); location.reload()
```

Then, with the server running and `APP_URL` matching the site's address:
- **Subscribe** opens Stripe Checkout instead of the pretend payment, and the site turns access on once the webhook confirms it.
- **Bettors** get a **Payouts** page (account menu) to set up their Stripe payout account and open their Stripe dashboard. Saving a monthly price also saves it on Stripe.
- **Subscriptions** gets a **Manage billing** button (Stripe Customer Portal).

## API

All `/api/*` calls need a logged-in user. Until the real login service exists, development builds take an `X-Demo-User` header (and `X-Demo-Role: bettor`). **Production refuses every user request** until real auth is wired into `src/auth.js`.

| Method & path | Who | Does |
|---|---|---|
| `POST /api/bettor/connect` | bettor | Creates the Stripe account (once) and returns an onboarding link |
| `GET /api/bettor/status` | bettor | Can they take subscribers yet? |
| `POST /api/bettor/dashboard` | bettor | Link to their Stripe Express dashboard (earnings, payouts, bank) |
| `POST /api/bettor/price` `{price, mode, message}` | bettor | Sets/changes the monthly price (see "Price changes" below) |
| `POST /api/bettor/close` | bettor | Leaves: cancels all subscriptions and refunds unused days (pulls back transfer + fee proportionally) |
| `POST /api/fan/checkout` `{handle}` | fan | Checks ID, location, limits, duplicates; returns a Stripe Checkout link |
| `POST /api/fan/portal` | fan | Stripe Customer Portal link |
| `GET /api/fan/subscriptions` | fan | The fan's subscriptions (kept in sync by webhooks) |
| `POST /api/dev/checks` | dev only | Pretends the ID + location vendors approved the user |

## Price changes

Stripe prices can't be edited, so every change creates a new Price and archives the old one. Subscriptions already on an archived price keep billing normally. New subscribers always pay the new price right away. For current subscribers it depends on what each one pays today:

| Change for that subscriber | What happens |
|---|---|
| **Lower** than they pay | They move to the lower price now, billed from their next renewal. No waiting. They get a "good news" email. |
| **Higher**, bettor chose "Keep their current price" (`mode: 'keep'`) | Nothing. They keep their price. No email. |
| **Higher**, bettor chose "Change it for everyone" (`mode: 'all'`) | Email right away with their own date, the bettor's message and a cancel link. After 7 days the hourly job moves them; the new price starts at their first renewal after that. |

Moves use `proration_behavior: 'none'`, so there is never a surprise mid-month charge or credit. The bettor's message (up to 200 characters) goes through the same word filter as chat.

**Email:** with `SMTP_*` set in `.env` emails really send (Google Workspace works: see `.env.example`). Without it, they're saved to `data/outbox.json` so nothing goes out by accident while testing. After filling in `SMTP_*`, check it with `npm run test-email -- you@example.com`.

## Before going live

1. **Finish Connect platform setup** in the Dashboard (Connect → get started / platform profile, then risk & responsibilities) so the platform can be the losses collector. Until then, creating bettor accounts fails with `account_creation_losses_collector_unavailable`.
2. **Stripe Tax:** head office is set in the sandbox (San Benito, TX). Add registrations (Dashboard → Tax → Registrations) only where your tax advisor says you must collect. **With no registrations, Stripe collects no tax** and shows no error. Confirm the product tax code with your advisor.
3. **Real login** in `src/auth.js`, and the ID vendor (Persona) + location vendor writing `idVerified` / `lastLocation` from their webhooks.
4. **Real database** instead of `data/db.json`.
5. Webhook endpoints in the Dashboard pointing at your server, a **restricted live key** on the server only, and Stripe's go-live checklist.
6. Stripe must approve the business for live payments. Describe it honestly (see the description in the main README).
