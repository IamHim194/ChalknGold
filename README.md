# Chalk & Gold — demo website

A working demo of the Chalk & Gold site, built from the **Betting Slips App — Screens** design canvas and the **Feature Plan & Money Breakdown** doc. It follows the plan's "demo first" step: real screens and flows, sample bettors and slips, and a pretend subscribe button, so it can be shown to bettors before the business and real payments are set up.

## Run it

No build step. Serve the folder and open it:

```bash
cd chalk-and-gold && python3 -m http.server 8000
```

Then go to http://localhost:8000. Any static host works too (Netlify, Vercel, GitHub Pages, S3).

## Demo accounts

All use the password `chalk2026` (the login page has one-click buttons):

| Account | What it shows |
|---|---|
| `demo_fan` | An ID-verified fan (New Jersey) subscribed to SharpSam and PropsPete, not LockKing, so LockKing's slips show locked |
| `LockKing` | A verified bettor: post slips, mark results, own chat room, change price |
| `admin` | Admin panel: approve ID checks, handle reports, platform revenue |

You can also sign up as a new fan or bettor. "Reset demo data" in the top bar puts everything back.

## What's in it

| Screen (from the canvas) | Route |
|---|---|
| Home feed: Following / Discover / Top records, sport filter, grouped locked slips | `#/`, `#/discover`, `#/top` |
| Bettor profile: Slips / Results / About / Chat | `#/u/LockKing` |
| Subscribe (pretend payment) | `#/u/LockKing/subscribe` |
| Subscriptions: unsubscribe/resubscribe, price-change notices, bettor earnings | `#/subscriptions` |
| Chat: subscriber, room owner (pin messages), not subscribed (locked) | `#/u/LockKing/chat` |
| Leaderboard: by sport, this month / 90 days / all time | `#/leaderboard` |
| Sign up (fan or bettor, live username rules, 21+ check) and Log in | `#/signup`, `#/login` |
| Post a slip: photo, picks with auto parlay odds, free or subscribers-only | `#/post` |
| Edit profile, Monthly price (keep vs. change for everyone + message) | `#/settings/profile`, `#/settings/price` |
| Verify ID: 3 steps, then admin approval | `#/verify` |
| Share a win, Invite bettors | `#/share/<slip id>`, `#/invite` |
| Admin panel (plan feature) | `#/admin` |

Rules from the plan that are built in:

- Paid slips show sport, bet type, odds, start time and stake before the game; picks stay hidden. After the game the full slip unlocks for everyone, win or lose.
- Several locked slips from one bettor are grouped into one stacked card.
- Slips can't be posted after the game starts.
- Bettors can post free slips right away but must verify their ID before charging subscribers.
- Usernames, bios, chat, slip notes and price-change messages all go through the same blocked-words check (look-alike characters, repeated letters and `_`/`.` tricks are undone first; an allow-list avoids false alarms). Reserved names (admin, support, mod, chalkngold, sportsbooks, leagues) are blocked. Rejected names are never echoed back.
- Age by state: sign-up asks which state you live in. The minimum age is 18 in DC, Montana, New Hampshire, Rhode Island and Wyoming (their legal sports betting age) and 21 everywhere else, including states where betting isn't legal and states with mixed rules (Colorado, North Dakota, Washington). Kentucky is 21 since its July 2026 change. The table is in `js/states.js`, researched December 2026. **Have a lawyer confirm it before launch**, and the live site should confirm location (e.g. ID or geolocation) instead of trusting the state a user picks.
- ID check for location and age: fans verify once before they can subscribe, bettors before they can charge (bettors also get an admin review). The state on the driver's license or state ID must match the account's state, the person must meet that state's minimum age, and the ID can't be expired. Passports aren't accepted because they don't show a state. If someone moved, they can switch their account to the state on their ID. In the demo the person types the ID details; in the live site the verification partner reads them from the ID's barcode. Only the state, birth date and pass/fail are kept, never the photos.
- Device location check at payment: before every subscribe or resubscribe, the browser asks to share location and the site works out which state the device is in (on the device, using `js/state-shapes.js`; coordinates are never sent or saved). The person must meet both their home state's and their current state's minimum age, and payments from outside the 50 states and DC are refused. Only the state and time are kept (admin can see each account's last payment location). A demo-only state picker appears when the browser can't share location; turn it off with `DEMO_LOCATION_FALLBACK = false` in `js/app.js` before launch. The live site should add a fraud-resistant location service at checkout that can spot VPNs and faked GPS.
- Passwords: 8+ characters with a letter and a number, common passwords rejected, 5 wrong tries pauses login for a few minutes.
- Report button on every slip, chat message and profile; admin can remove, strike (3 strikes = ban in the demo) or dismiss.
- Price change: 20% platform fee shown live; "change for everyone" notifies current subscribers and starts at their next renewal, at least 7 days out.

## Tailing a slip

Unlocked, upcoming slips have a **Tail this slip** button. It opens a panel that copies the picks as text and has buttons to open the fan's sportsbooks (chosen under **My sportsbooks**). When posting, a bettor can paste the share link from their sportsbook's Share button; fans then get an **Open this bet in …** button. Only `https` links on known sportsbook domains are accepted (DraftKings, FanDuel, BetMGM, Caesars, Fanatics, bet365, Hard Rock Bet, BetRivers, theScore Bet; list in `js/app.js`). Sportsbook buttons are hidden for fans in states where sports betting isn't legal. Chalk & Gold isn't paid by any sportsbook; taking affiliate money would need state affiliate licensing.

## Policy pages (#/legal)

Terms of Use, Privacy Policy, Subscription & Refund Policy, Responsible Gaming, Community Rules, Age & Location Rules and Contact Us. They're linked in every page footer, and sign-up needs a checkbox agreeing to the Terms, Privacy Policy and Community Rules (the version and time are saved on the account).

**These are drafts.** Fill in the company details at the top of `js/legal.js` (any value still in [brackets] shows highlighted on the pages), then have a lawyer licensed in your state review everything before launch.

Responsible gaming tools, like the big sportsbooks have (Responsible Gaming page, or Limits & breaks in the account menu):
- **Monthly spending limit** on subscriptions. Lowering it is instant; raising or removing it waits 24 hours. Subscribing past the limit is blocked.
- **Take a break** for 24 hours, 7 days or 30 days. You're logged out and can't log back in until it ends.
- **Self-exclusion** for 6 months, 1 year or 5 years. It also cancels every subscription and can't be ended early.



Everything is stored in the browser's `localStorage` (`js/store.js`). That's fine for a demo and **not** for real users. For the live site:

| Demo piece | Real version |
|---|---|
| `js/store.js` accounts and SHA-256 passwords | A login service (e.g. Supabase Auth, Clerk, Auth0) with email confirmation, Apple/Google sign-in, two-step login for bettors |
| `localStorage` data | A database + API; image storage for slip photos |
| "Pay & subscribe" button | The payment provider's checkout and subscriptions, with automatic payouts (only after the provider confirms in writing it accepts betting-pick sites) |
| Verify ID photos (never saved here) | A verification partner, shown as [Verification Provider] |
| `js/moderation.js` | Same rules, run on the server, plus an automated moderation service |
| Sample bettors/slips in `js/data.js` | Real bettors |

## Payments server (server/)

The `server/` folder is the start of the real backend: Stripe Connect (bettor payouts), Billing + Checkout (fan subscriptions), Customer Portal, Stripe Tax and webhooks. It runs in Stripe test mode. Set `apiBase` in `js/config.js` (or the `chalkngold.apiBase` browser setting) to connect the site's Subscribe, Payouts and Manage billing buttons to it. See `server/README.md`.

## Files

```
index.html          page shell, fonts
css/styles.css      all styles (colors and type from the canvas)
js/wordlist.js      blocked-words list (base64) + allow-list, from the Sign up design
js/data.js          sample bettors, slips, chat
js/states.js        minimum account age for all 50 states + DC
js/location.js      device location check at payment
js/state-shapes.js  US state borders (us-atlas, US Census data, ISC license), loaded only at payment
js/moderation.js    username / text / password / age rules
js/legal.js         policy page text and company details (fill these in)
js/config.js        site settings (payments server URL)
js/api.js           talks to the payments server when one is set
js/store.js         demo data store (localStorage)
js/ui.js            icons, logo, formatting, odds math, modal, toast
js/app.js           router and every screen
```
