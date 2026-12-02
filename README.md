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
- Passwords: 8+ characters with a letter and a number, common passwords rejected, 5 wrong tries pauses login for a few minutes.
- Report button on every slip, chat message and profile; admin can remove, strike (3 strikes = ban in the demo) or dismiss.
- Price change: 20% platform fee shown live; "change for everyone" notifies current subscribers and starts at their next renewal, at least 7 days out.

## What's pretend (and what replaces it)

Everything is stored in the browser's `localStorage` (`js/store.js`). That's fine for a demo and **not** for real users. For the live site:

| Demo piece | Real version |
|---|---|
| `js/store.js` accounts and SHA-256 passwords | A login service (e.g. Supabase Auth, Clerk, Auth0) with email confirmation, Apple/Google sign-in, two-step login for bettors |
| `localStorage` data | A database + API; image storage for slip photos |
| "Pay & subscribe" button | The payment provider's checkout and subscriptions, with automatic payouts (only after the provider confirms in writing it accepts betting-pick sites) |
| Verify ID photos (never saved here) | A verification partner, shown as [Verification Provider] |
| `js/moderation.js` | Same rules, run on the server, plus an automated moderation service |
| Sample bettors/slips in `js/data.js` | Real bettors |

## Files

```
index.html          page shell, fonts
css/styles.css      all styles (colors and type from the canvas)
js/wordlist.js      blocked-words list (base64) + allow-list, from the Sign up design
js/data.js          sample bettors, slips, chat
js/states.js        minimum account age for all 50 states + DC
js/moderation.js    username / text / password / age rules
js/store.js         demo data store (localStorage)
js/ui.js            icons, logo, formatting, odds math, modal, toast
js/app.js           router and every screen
```
