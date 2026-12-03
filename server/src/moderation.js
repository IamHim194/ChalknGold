// Runs the website's own rule files on the server (word filter, username/password rules, state age limits),
// so the browser and the server always agree. The browser checks are for convenience; these are the ones that count.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = { window: {}, atob: (b) => Buffer.from(b, 'base64').toString('binary') };
vm.createContext(ctx);
for (const f of ['wordlist.js', 'moderation.js', 'states.js']) vm.runInContext(readFileSync(new URL(`../../js/${f}`, import.meta.url), 'utf8'), ctx);
const MOD = ctx.window.CNG_MOD, ST = ctx.window.CNG_STATES;

export const checkText = (t) => MOD.checkText(t);
export const checkUsername = (u, takenFn) => MOD.checkUsername(u, takenFn);
export const checkPassword = (p, username) => MOD.checkPassword(p, username);
export const ageFrom = (d) => MOD.ageFrom(d);
export const stateByCode = (c) => ST.byCode(c);
export const minAge = (c) => ST.minAge(c);
