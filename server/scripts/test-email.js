// Sends one test email using the SMTP settings in .env, so you know email works before any fan gets a real notice.
// Run: npm run test-email -- you@example.com
import '../src/config.js'; // loads .env
const { sendMail } = await import('../src/mailer.js');

const to = process.argv[2];
if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
  console.error('Usage: npm run test-email -- you@example.com');
  process.exit(1);
}
if (!process.env.SMTP_HOST) {
  console.log('SMTP_HOST is empty in .env, so the email will only be saved to data/outbox.json (nothing is sent).');
}
try {
  const r = await sendMail({
    to,
    subject: 'Chalk & Gold test email',
    text: 'If you can read this, the Chalk & Gold server can send email. Price-change notices to subscribers will arrive like this one.',
    html: '<p>If you can read this, the Chalk &amp; Gold server can send email.</p><p>Price-change notices to subscribers will arrive like this one.</p>',
  });
  console.log(r.saved ? 'Saved to data/outbox.json.' : `Sent to ${to}. Check the inbox (and spam folder).`);
} catch (e) {
  console.error('Could not send:', e.message);
  if (/Invalid login|Username and Password not accepted|535/i.test(e.message)) {
    console.error('Google rejected the login. Check SMTP_USER is your full address and SMTP_PASS is the 16-letter App Password (no spaces), not your normal password.');
  }
  process.exit(1);
}
