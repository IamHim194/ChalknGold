// Sends account emails. Three ways, first one configured wins:
// 1. RESEND_API_KEY: Resend's HTTPS API (works on Railway Hobby, which blocks normal SMTP email ports).
// 2. SMTP_HOST: any SMTP server (Google Workspace etc.). Needs a host that allows SMTP.
// 3. Neither (development): emails are saved to data/outbox.json and printed, so nothing goes out by accident.
import nodemailer from 'nodemailer';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';

const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
const FROM = process.env.MAIL_FROM || 'Chalk & Gold <support@chalkngold.com>';
const transport = SMTP_HOST ? nodemailer.createTransport({ host: SMTP_HOST, port: Number(SMTP_PORT || 587), secure: Number(SMTP_PORT) === 465, auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined }) : null;
const OUTBOX = new URL('../data/outbox.json', import.meta.url);

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const RESEND_KEY = process.env.RESEND_API_KEY;
export const mailMode = () => (RESEND_KEY ? 'resend' : transport ? 'smtp' : 'outbox');

async function sendResend({ to, subject, text, html, headers }) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [to], subject, text, html, ...(headers ? { headers } : {}) }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Resend said ${r.status}: ${data.message || data.name || 'unknown error'}`);
  return { id: data.id };
}

export async function sendMail({ to, subject, text, html, headers }) {
  // Test accounts use addresses ending in .invalid: never send to those.
  if (/\.invalid$/i.test(String(to || '').trim())) return { skipped: true };
  if (RESEND_KEY) return sendResend({ to, subject, text, html, headers });
  if (transport) return transport.sendMail({ from: FROM, to, subject, text, html, headers });
  const dir = new URL('../data/', import.meta.url); if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const box = existsSync(OUTBOX) ? JSON.parse(readFileSync(OUTBOX, 'utf8')) : [];
  box.push({ to, subject, text, at: Date.now() }); writeFileSync(OUTBOX, JSON.stringify(box, null, 2));
  if (process.env.NODE_ENV !== 'test') console.log(`[outbox] to ${to}: ${subject}`);
  return { saved: true };
}
export const readOutbox = () => (existsSync(OUTBOX) ? JSON.parse(readFileSync(OUTBOX, 'utf8')) : []);
