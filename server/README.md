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

## Accounts and data

- **Logins are real.** Passwords are hashed with scrypt. A login sets an httpOnly `cng_sid` cookie (Secure in production) that lasts 30 days, and the server stores only a hash of it. After 5 wrong passwords a username is locked for 3 minutes.
- **Email confirmation and password reset** send one-time links (48 hours and 1 hour). Email goes through Resend (`RESEND_API_KEY`, works on Railway Hobby, which blocks SMTP) or SMTP (`SMTP_HOST`). With neither, emails are saved to `data/outbox.json`. Admins can check it with **Admin → Send test email**.
- **Everything lives in one SQLite file** (`DB_PATH`, default `data/chalkngold.db`, built into Node 22). That covers accounts, slips, chat, pins, reactions, reports, subscriptions and price notices. An old `data/db.json` is moved in once. Back the file up (copy it while the server is stopped, or use `sqlite3 .backup`).
- **Game schedule.** Slips pick their game from our own schedule (`games`), so the start time comes from the schedule and the slip locks when the game starts. With `ODDS_API_KEY` set, upcoming games are pulled hourly from The Odds API's free events list; admins can add games, fix times, mark games postponed and upload a season as CSV on the Admin page. Games an admin edits are never overwritten by the sync.
- **Paid picks never leave the server** for non-members: they get the slip's odds with the legs, note and photo removed.
- **Site rules run on the server too:** the word filter, username and password rules, age and state limits.
- **Make yourself admin:** sign up on the site, then on the server run `npm run make-admin -- yourusername` and restart.

## Connect the website

**Live:** this server also serves the website (`index.html`, `css/`, `js/`, `brand/` only, never the server code or the database). Open the server's address and the site runs in live mode, with real accounts and data. Put the whole thing behind one domain (for example `https://chalkngold.com`) and set `APP_URL` and `API_URL` to it. The copy in the repo / GitHub preview stays a demo, because `js/config.js` there says `live: false`.

**Demo against the payments server:** to try Checkout from the demo copy, run this in the browser console:

```js
localStorage.setItem('chalkngold.apiBase', 'http://localhost:4242'); location.reload()
```

With the server running:
- **Subscribe** opens Stripe Checkout instead of the pretend payment, and the site turns access on once the webhook confirms it.
- **Bettors** get a **Payouts** page (account menu) to set up their Stripe payout account and open their Stripe dashboard. Saving a monthly price also saves it on Stripe.
- **Subscriptions** gets a **Manage billing** button (Stripe Customer Portal).

## API

User calls need the login cookie. Outside production, the demo's `X-Demo-User` header is accepted too, so the demo copy can test payments. A browser POST from any other website is refused.

| Method & path | Who | Does |
|---|---|---|
| `POST /api/bettor/connect` | bettor | Creates the Stripe account (once) and returns an onboarding link |
| `GET /api/bettor/status` | bettor | Can they take subscribers yet? |
| `POST /api/bettor/dashboard` | bettor | Link to their Stripe Express dashboard (earnings, payouts, bank) |
| `POST /api/bettor/price` `{price, mode, message}` | bettor | Sets/changes the monthly price (see "Price changes" below) |
| `POST /api/bettor/close` | bettor | Leaves: cancels all subscriptions and refunds unused days (pulls back transfer + fee proportionally) |
| `POST /api/fan/checkout` `{handle}` | fan | Checks ID, location, limits, duplicates; returns a Stripe Checkout link |
| `POST /api/fan/cancel` `{handle}` | fan | Stops renewal; access lasts to the end of the paid month |
| `POST /api/fan/portal` | fan | Stripe Customer Portal link |
| `GET /api/fan/subscriptions` | fan | The fan's subscriptions (kept in sync by webhooks) |
| `POST /api/auth/signup`, `/login`, `/logout`, `/forgot`, `/reset`, `/resend-confirm`; `GET /api/auth/confirm` | anyone | Accounts |
| `GET /api/bootstrap` | anyone | Everything the site needs on load (paid slips locked for non-members) |
| `POST /api/slips`, `/slips/:id/grade`, `/profile`, `/chat/:handle`, `/react`, `/pin-emoji`, `/reports`, `/contact`, `/rg/limit`, `/rg/break` | logged in | Site content and responsible gaming |
| `POST /api/admin/reports/:id`, `/admin/verify` | admin | Moderation and bettor approval |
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
3. ~~Real login~~ and ~~real database~~ are done. Still needed: the ID vendor (Persona) and location vendor writing `idVerified` / `lastLocation` from their webhooks. Until then `POST /api/me/verify` answers "ID checks open soon" in production.
4. **Hosting:** one server (Render, Railway, Fly) with a persistent disk for `DB_PATH`, HTTPS, and daily backups of the database file.
5. Webhook endpoints in the Dashboard pointing at your server, a **restricted live key** on the server only, and Stripe's go-live checklist.
6. Stripe must approve the business for live payments. Describe it honestly (see the description in the main README).
