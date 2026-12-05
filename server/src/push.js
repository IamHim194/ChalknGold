// Phone and computer notifications ("web push"), so the bell works like an app's without an app. The browser gives
// us a subscription for each device a user turns notifications on for; we send to those. Keys are made once and kept
// in the database, so there's nothing to set up. On iPhone, notifications work once the site is added to the Home
// Screen (iOS 16.4 and later).
import * as webpush from 'web-push';
import { db, save } from './db.js';
import { config } from './config.js';

export const MAX_DEVICES = 5;
let ready = false;
function keys() {
  const s = db().settings;
  if (!s.vapid) { s.vapid = { id: 'vapid', ...webpush.generateVAPIDKeys() }; save(); }
  return s.vapid;
}
function setup() {
  if (ready) return;
  const k = keys();
  webpush.setVapidDetails(/^https:/.test(config.appUrl) ? config.appUrl : 'mailto:support@chalkngold.com', k.publicKey, k.privateKey);
  ready = true;
}
export const publicKey = () => keys().publicKey;

let sender = (sub, payload) => webpush.sendNotification(sub, payload, { TTL: 6 * 3600 });
export function setPushSender(fn) { sender = fn; } // tests

// A subscription from the browser: an https endpoint plus two keys.
export function cleanSub(s) {
  if (!s || typeof s !== 'object') return null;
  const endpoint = String(s.endpoint || ''), p256dh = String(s.keys?.p256dh || ''), auth = String(s.keys?.auth || '');
  if (!/^https:\/\/[^\s]{10,1000}$/.test(endpoint) || !/^[\w-]{20,200}$/.test(p256dh) || !/^[\w-]{8,100}$/.test(auth)) return null;
  return { endpoint, keys: { p256dh, auth } };
}

// Sends one notification to every device of `u`. Devices the browser says are gone are removed.
export async function pushTo(u, msg) {
  const subs = u.pushSubs || [];
  if (!subs.length) return 0;
  setup();
  let sent = 0; const dead = [];
  const payload = JSON.stringify({ title: String(msg.title).slice(0, 80), body: String(msg.body || '').slice(0, 180), url: msg.url || '/', tag: msg.tag || '' });
  for (const s of subs) {
    try { await sender(s, payload); sent++; }
    catch (e) { if (e.statusCode === 404 || e.statusCode === 410) dead.push(s.endpoint); else console.error('push failed', e.statusCode || e.message); }
  }
  if (dead.length) { u.pushSubs = subs.filter((s) => !dead.includes(s.endpoint)); save(); }
  return sent;
}
