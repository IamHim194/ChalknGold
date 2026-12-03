// Who is calling? The website is still a demo with accounts stored in the browser, so there is no real login yet.
// Until the real auth service exists, development builds accept an `X-Demo-User` header.
// Production refuses every request that needs a user, so nothing can be charged without real logins.
import { config } from './config.js';
import { db, save } from './db.js';

export function currentUser(req) {
  if (config.production) return null; // TODO: verify a real session cookie / token here.
  const name = req.get('X-Demo-User');
  if (!name || !/^[A-Za-z][A-Za-z0-9._]{2,19}$/.test(name)) return null;
  const users = db().users;
  if (!users[name]) { users[name] = { username: name, email: `${name.toLowerCase()}@demo.chalkngold.test`, role: req.get('X-Demo-Role') === 'bettor' ? 'bettor' : 'fan' }; save(); }
  return users[name];
}

export function requireUser(req, res, next) {
  const u = currentUser(req);
  if (!u) return res.status(401).json({ error: 'Log in first.' });
  req.user = u; next();
}
