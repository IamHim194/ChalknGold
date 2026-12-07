// Makes an existing account an admin (run on the server after you sign up on the live site).
// Run: npm run make-admin -- yourusername
// This script never talks to Stripe, so it doesn't need the real key.
process.env.STRIPE_SECRET_KEY ||= 'sk_test_not_needed_for_make_admin';
await import('../src/config.js'); // loads .env (DB_PATH)
const { db, save } = await import('../src/db.js');

const name = process.argv[2];
const u = name && db().users[name];
if (!u) { console.error(name ? `No account named ${name}. Sign up on the site first.` : 'Usage: npm run make-admin -- yourusername'); process.exit(1); }
if (u.role === 'bettor') u.admin = true; else u.role = 'admin'; // a bettor keeps their page and gets admin powers
save();
console.log(`${name} is now an admin. Restart the server (it reads accounts at startup), then log out and back in to see the admin panel.`);
