// Runs the website's own word filter (js/wordlist.js + js/moderation.js) on the server, so the rules stay identical.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = { window: {}, atob: (b) => Buffer.from(b, 'base64').toString('binary') };
vm.createContext(ctx);
for (const f of ['wordlist.js', 'moderation.js']) vm.runInContext(readFileSync(new URL(`../../js/${f}`, import.meta.url), 'utf8'), ctx);
export const checkText = (t) => ctx.window.CNG_MOD.checkText(t);
