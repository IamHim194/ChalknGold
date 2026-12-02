// Name and text rules from the plan's "Security and name rules" section and the Sign up screen.
// In the real site these checks must run on the server too; this file is the shared rule set.
(function () {
  const W = window.CNG_WORDS;
  const allow = W.allow.concat(['canal', 'banal', 'raccoon', 'tycoon', 'cocoon', 'crisis', 'scrape', 'skys', 'therapy']);
  const RESERVED_LONG = ['admin', 'support', 'staff', 'official', 'chalkngold', 'chalkandgold', 'draftkings', 'fanduel', 'betmgm', 'caesars', 'moderator'];
  const RESERVED_SHORT = ['mod', 'espn', 'nfl', 'nba', 'ufc', 'mlb', 'nhl', 'ncaa', 'wnba', 'mls'];
  const COMMON_PW = ['password', 'password1', '12345678', '123456789', 'qwerty123', 'iloveyou1', 'letmein1', 'football1', 'baseball1', 'chalkngold1'];

  const leet = (s) => s.toLowerCase().replace(/[._\-\s]/g, '')
    .replace(/0/g, 'o').replace(/1/g, 'i').replace(/!/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a')
    .replace(/@/g, 'a').replace(/5/g, 's').replace(/\$/g, 's').replace(/7/g, 't').replace(/8/g, 'b').replace(/9/g, 'g');
  const squash = (t) => t.replace(/(.)\1+/g, '$1');
  const trimRuns = (t) => t.replace(/(.)\1{2,}/g, '$1$1');
  const hasDouble = (w) => /(.)\1/.test(w);

  // True when a single chunk of text (a name, or one word) contains a blocked word, after undoing look-alike tricks.
  function chunkBlocked(raw) {
    let s = leet(raw);
    allow.forEach((a) => { s = s.split(a).join('_'); });
    const one = squash(s), two = trimRuns(s);
    return W.blocked.some((w) => hasDouble(w) ? two.indexOf(w) >= 0 : one.indexOf(squash(w)) >= 0);
  }

  function isReserved(name) {
    const low = name.toLowerCase();
    const flat = leet(name);
    if (RESERVED_LONG.some((w) => flat.indexOf(w) >= 0)) return true;
    const tokens = low.split(/[._0-9]+/).filter(Boolean);
    return RESERVED_SHORT.some((w) => tokens.indexOf(w) >= 0 || low === w);
  }

  function checkUsername(u, takenFn) {
    const lenOk = u.length >= 3 && u.length <= 20;
    const charsOk = u.length > 0 && /^[A-Za-z0-9._]*$/.test(u);
    const startOk = /^[A-Za-z]/.test(u);
    const patternOk = u.length > 0 && !/[._]{2}/.test(u) && !/\.$/.test(u);
    const blocked = u ? chunkBlocked(u) : false;
    const taken = u ? !!(takenFn && takenFn(u.toLowerCase())) : false;
    const reserved = u ? isReserved(u) : false;
    const personal = /\d{7,}/.test(u) || /@/.test(u);
    const ok = lenOk && charsOk && startOk && patternOk && !blocked && !taken && !reserved && !personal;
    let msg = '';
    // Rejected names are never shown back (plan rule 7).
    if (u) {
      if (blocked) msg = "That name isn't allowed. Please choose another.";
      else if (reserved) msg = 'That name looks official or belongs to a brand';
      else if (personal) msg = "Don't put phone numbers or emails in your name";
      else if (taken) msg = 'That name is taken';
      else if (ok) msg = '@' + u + ' is available';
      else msg = 'Check the rules below';
    }
    return { ok, msg, rules: [
      { pass: lenOk, text: '3–20 characters' }, { pass: charsOk, text: 'Letters, numbers, _ and .' },
      { pass: startOk, text: 'Starts with a letter' }, { pass: patternOk, text: 'No .. or __, no ending .' }
    ] };
  }

  // Bios, chat, slip notes and price-change messages: checked word by word so normal words aren't flagged.
  function checkText(text) {
    if (!text) return { ok: true };
    const words = text.split(/\s+/).filter(Boolean);
    for (let i = 0; i < words.length; i++) {
      if (chunkBlocked(words[i].replace(/[^\w@$!.]/g, ''))) return { ok: false, msg: 'That message has words that aren’t allowed here.' };
    }
    // also catch "b a d" spelled with spaces
    const joined = words.filter((w) => w.length === 1).join('');
    if (joined.length >= 3 && chunkBlocked(joined)) return { ok: false, msg: 'That message has words that aren’t allowed here.' };
    return { ok: true };
  }

  function checkPassword(p, username) {
    const common = COMMON_PW.indexOf(p.toLowerCase()) >= 0;
    const same = username && p.toLowerCase() === username.toLowerCase();
    const ok = p.length >= 8 && /[0-9]/.test(p) && /[A-Za-z]/.test(p) && !same && !common;
    const msg = !p ? '8+ with a letter and number' : ok ? '✓ Strong enough' : common ? 'Too common, pick another' : same ? "Can't match username" : '8+ with a letter and number';
    return { ok, msg };
  }

  function ageFrom(dateStr) {
    if (!dateStr) return -1;
    const b = new Date(dateStr + 'T00:00:00'), now = new Date();
    let age = now.getFullYear() - b.getFullYear();
    const m = now.getMonth() - b.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < b.getDate())) age -= 1;
    return age;
  }

  window.CNG_MOD = { checkUsername, checkText, checkPassword, ageFrom };
})();
