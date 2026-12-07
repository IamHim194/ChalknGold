// Demo data store. Everything lives in this browser's localStorage.
// The real site replaces this file with API calls (auth service, database, payment provider).
(function () {
  const KEY = 'chalkngold.demo.v2';
  const SEED = window.CNG_SEED;
  const D = 24 * 3600e3;

  let mem = null;
  const safeGet = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  const safeSet = (v) => { try { localStorage.setItem(KEY, v); } catch (e) { if (/quota/i.test((e && e.name) + ' ' + (e && e.message))) throw e; /* private mode: keep in memory */ } };

  function fresh() {
    return {
      v: 1,
      users: [],            // { username, email, salt, hash, role: 'fan'|'bettor'|'admin', birthday, verify: 'none'|'pending'|'verified', strikes, banned, created }
      session: null,        // username
      subs: {},             // username -> { handle -> { status: 'active'|'canceled', price, since, renews } }
      profiles: {},         // handle -> overrides { bio, sports, price, photo, subs }
      slips: [],            // slips posted in the demo (seed slips live in data.js)
      grades: {},           // slipId -> result override
      removed: {},          // slipId -> true (removed by admin)
      chat: {},             // handle -> extra messages
      pins: {},             // handle -> pin override
      myReacts: {},         // key -> true
      reports: [],          // { id, kind, target, handle, reason, by, at, status }
      priceNotices: {},     // handle -> { from, to, effective, message, mode, at }
      bettorSince: {}
    };
  }

  function load() {
    if (mem) return mem;
    const raw = safeGet();
    try { mem = raw ? JSON.parse(raw) : null; } catch (e) { mem = null; }
    if (!mem || mem.v !== 1) mem = fresh();
    return mem;
  }
  function save() { safeSet(JSON.stringify(mem)); }

  async function hash(password, salt) {
    const data = new TextEncoder().encode(salt + ':' + password);
    if (window.crypto && crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    let h = 0; for (let i = 0; i < data.length; i++) h = (h * 31 + data[i]) | 0; return 'x' + h;
  }
  const newSalt = () => Array.from(crypto.getRandomValues(new Uint8Array(12))).map((b) => b.toString(16).padStart(2, '0')).join('');

  // Demo accounts, created on first load.
  async function seedAccounts() {
    const s = load();
    if (s.users.length) return;
    const mk = async (username, role, extra) => {
      const st = { demo_fan: 'NJ', LockKing: 'NV', admin: 'TX' }[username];
      extra = Object.assign({ state: st, idState: role === 'admin' ? undefined : st }, extra || {});
      const salt = newSalt();
      s.users.push(Object.assign({ username, email: username.toLowerCase().replace(/[^a-z0-9]/g, '') + '@demo.chalkngold.test', salt, hash: await hash('chalk2026', salt), role, birthday: '1994-05-12', verify: role === 'admin' ? 'none' : 'verified', strikes: 0, banned: false, created: Date.now() }, extra || {}));
    };
    await mk('demo_fan', 'fan');
    await mk('LockKing', 'bettor');
    await mk('admin', 'admin');
    const now = Date.now();
    s.subs.demo_fan = {
      SharpSam: { status: 'active', price: 10, since: now - 40 * D, renews: now + 16 * D },
      PropsPete: { status: 'active', price: 12, since: now - 70 * D, renews: now + 20 * D }
    };
    save();
  }

  const S = {
    get state() { return load(); },
    save,
    seedAccounts,
    reset() { mem = fresh(); save(); return seedAccounts(); },

    // ---------- accounts ----------
    user() { const s = load(); return s.session ? s.users.find((u) => u.username === s.session) || null : null; },
    findUser(name) { const n = (name || '').toLowerCase(); return load().users.find((u) => u.username.toLowerCase() === n || u.email.toLowerCase() === n) || null; },
    nameTaken(lower) { return !!(S.findUser(lower) || SEED.BETTORS.some((b) => b.handle.toLowerCase() === lower)); },
    async signUp({ username, email, password, birthday, state, role, terms, ref }) {
      if (!terms) throw new Error('Please agree to the Terms to continue.');
      if (!window.CNG_STATES.byCode(state)) throw new Error('Choose the state you live in.');
      if (window.CNG_MOD.ageFrom(birthday) < window.CNG_STATES.minAge(state)) throw new Error('You must be ' + window.CNG_STATES.minAge(state) + '+ to join from there.');
      const s = load();
      if (S.nameTaken(username.toLowerCase())) throw new Error('That name is taken');
      if (s.users.some((u) => u.email.toLowerCase() === email.toLowerCase())) throw new Error('That email already has an account. Try logging in.');
      const salt = newSalt();
      s.users.push({ username, email, salt, hash: await hash(password, salt), role, birthday, state, verify: 'none', strikes: 0, banned: false, created: Date.now(), termsVersion: window.CNG_LEGAL.CO.version, termsAt: Date.now(), ...(ref && S.findUser(ref) ? { referredBy: S.findUser(ref).username, refTrial: 7 } : {}) });
      if (role === 'bettor') s.profiles[username] = { bio: '', sports: [], price: 10, subs: 0 };
      s.session = username; save();
    },
    async logIn(name, password) {
      const u = S.findUser(name);
      const s = load();
      s.fails = s.fails || {};
      const key = (name || '').toLowerCase();
      const f = s.fails[key] || { n: 0, until: 0 };
      if (f.until > Date.now()) throw new Error('Too many tries. Wait a few minutes and try again.');
      const ok = u && (await hash(password, u.salt)) === u.hash;
      if (!ok) {
        f.n += 1; if (f.n >= 5) { f.until = Date.now() + 3 * 60e3; f.n = 0; }
        s.fails[key] = f; save();
        throw new Error('That username or password is wrong.');
      }
      if (u.banned) throw new Error('This account has been suspended.');
      const rg = S.rgBlock(u); if (rg) throw new Error(rg);
      delete s.fails[key];
      s.session = u.username; save(); return u;
    },
    logOut() { load().session = null; save(); },

    // ---------- bettors ----------
    bettors() {
      const s = load();
      const seeded = SEED.BETTORS.map((b, i) => Object.assign({ founding: i + 1 }, b, s.profiles[b.handle] || {}));
      const mine = s.users.filter((u) => u.role === 'bettor' && !SEED.BETTORS.some((b) => b.handle === u.username) && !u.banned).map((u) => {
        const p = s.profiles[u.username] || {};
        return Object.assign({ handle: u.username, initials: u.username.slice(0, 2).toUpperCase(), avBg: '#3A2F12', avFg: '#E8C963', sports: [], price: 10, subs: 0, bio: '',
          verified: u.verify === 'verified', record: { w: 0, l: 0, p: 0 }, month: { w: 0, l: 0, units: 0 }, d90: { w: 0, l: 0, units: 0 }, all: { units: 0 }, joined: new Date(u.created).toISOString().slice(0, 10), isNew: true }, p);
      });
      // LockKing's account verification status drives his badge too
      return seeded.concat(mine).map((b) => {
        const u = s.users.find((x) => x.username === b.handle);
        if (u && u.role === 'bettor') b.verified = u.verify === 'verified';
        if (u && u.banned) b.banned = true;
        // Followers: a made-up base for the demo bettors, plus demo accounts that follow them.
        b.followers = (b.followers != null ? b.followers : Math.round((b.subs || 0) * 2.6)) + s.users.filter((x) => (x.follows || []).concat(x.notifyFree || []).indexOf(b.handle) >= 0).length;
        return b;
      }).filter((b) => !b.banned);
    },
    bettor(handle) { const h = (handle || '').toLowerCase(); return S.bettors().find((b) => b.handle.toLowerCase() === h) || null; },
    // Demo: the sample bettors hold the first Founding Bettor spots.
    foundingLimit: () => 25,
    foundingLeft() { return Math.max(0, 25 - S.bettors().filter((b) => b.founding).length); },
    updateProfile(handle, patch) { const s = load(); s.profiles[handle] = Object.assign({}, s.profiles[handle] || {}, patch); save(); },

    // ---------- slips ----------
    allSlips() {
      const s = load();
      const handles = new Set(S.bettors().map((b) => b.handle));
      return SEED.SLIPS.concat(s.slips)
        .filter((x) => !s.removed[x.id] && handles.has(x.bettor))
        .map((x) => Object.assign({}, x, s.grades[x.id] ? { result: s.grades[x.id].result, legs: s.grades[x.id].legs || x.legs } : {}))
        .sort((a, b) => b.postedAt - a.postedAt);
    },
    slip(id) { return S.allSlips().find((x) => x.id === id) || null; },
    // Demo schedule: a few made-up games per sport over the next few days (the live site uses the real schedule).
    games(sport, days, limit, perSport, live) {
      // Demo live games: two made-up games already under way (only for sports that take live bets).
      if (live) {
        const LT = { nba: ['Nets', 'Magic', 'Bulls', 'Hawks'], nfl: ['Ravens', 'Steelers', 'Packers', 'Vikings'], nhl: ['Kings', 'Ducks', 'Stars', 'Wild'], mlb: ['Cubs', 'Giants', 'Astros', 'Braves'], cfb: ['Texas', 'Oregon', 'LSU', 'Clemson'], cbb: ['Gonzaga', 'Baylor', 'UCLA', 'Purdue'], wnba: ['Lynx', 'Storm', 'Sun', 'Wings'], soccer: ['Real Madrid', 'Barcelona', 'Liverpool', 'PSG'] }[sport];
        if (!LT || !window.CNG_UI.LIVE_WINDOW[sport]) return Promise.resolve([]);
        const now = Date.now();
        return Promise.resolve([0, 1].map((i) => { const startsAt = Math.floor((now - (25 + i * 30) * 60e3) / 60e3) * 60e3; return { id: 'demo-live-' + sport + '-' + i, sport, away: LT[i * 2], home: LT[i * 2 + 1], startsAt, live: true, liveUntil: startsAt + window.CNG_UI.LIVE_WINDOW[sport] * 60e3 }; }));
      }
      if (!sport) return Promise.all(['nba', 'nfl', 'nhl', 'cbb'].map((x) => S.games(x))).then((ls) => [].concat.apply([], ls).filter((g) => g.startsAt < Date.now() + (days || 14) * 864e5).sort((a, b) => a.startsAt - b.startsAt).slice(0, limit || 500));
      const T = { nba: ['Knicks', 'Celtics', 'Lakers', 'Suns', 'Heat', 'Bucks'], nfl: ['Bills', 'Chiefs', 'Eagles', 'Cowboys', 'Lions', '49ers'], nhl: ['Rangers', 'Bruins', 'Oilers', 'Leafs'], mlb: ['Yankees', 'Red Sox', 'Dodgers', 'Mets'], cfb: ['Georgia', 'Alabama', 'Ohio State', 'Michigan'], cbb: ['Duke', 'UNC', 'Kansas', 'Kentucky'], wnba: ['Liberty', 'Aces', 'Fever', 'Sky'], soccer: ['Arsenal', 'Chelsea', 'Inter Miami', 'LAFC'], ufc: ['Silva', 'Jones', 'Adesanya', 'Pereira'], boxing: ['Canelo', 'Crawford', 'Inoue', 'Fury'] }[sport];
      if (!T) return Promise.resolve([]);
      const base = new Date(); base.setHours(19, 30, 0, 0); if (base.getTime() < Date.now() + 3600e3) base.setDate(base.getDate() + 1);
      const out = [];
      for (let d = 0; d < 3; d++) for (let i = 0; i + 1 < T.length; i += 2) out.push({ id: 'demo-' + sport + '-' + d + '-' + i, sport, away: T[(i + d) % T.length], home: T[(i + d + 1) % T.length], startsAt: base.getTime() + d * 864e5 + i * 1800e3 });
      return Promise.resolve(out);
    },
    // Demo slip reader: pretends to read the screenshot and fills in a pick on the first scheduled game.
    canReadSlip: () => true,
    readSlip(photo, sport) {
      return new Promise((ok) => setTimeout(ok, 1400)).then(() => S.games(sport || 'nba')).then((gs) => {
        const g = gs[0]; if (!g) return { sport: sport || 'nba', live: false, stake: '50', legs: [{ pick: 'Demo pick', odds: '-110', gameId: '' }], notes: ['Choose the game for “Demo pick”.'], book: 'Demo' };
        return { sport: g.sport, live: false, stake: '50', book: 'Demo', notes: [], legs: [{ pick: g.away + ' +4.5', odds: '-110', gameId: g.id, market: 'spread', side: 'away', line: 4.5 }, { pick: 'Over 47.5', odds: '-105', gameId: g.id, market: 'total', side: 'over', line: 47.5 }] };
      });
    },
    addSlip(slip) { const s = load(); slip.id = 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); s.slips.push(slip); save(); return slip; },
    grade(id, result) {
      const s = load(); const sl = S.slip(id); if (!sl) return;
      const legs = sl.legs.map((l) => Object.assign({}, l, { result: l.result || (result === 'push' ? 'push' : result) }));
      s.grades[id] = { result, legs }; save();
    },
    removeSlip(id) { load().removed[id] = true; save(); },
    async setPayout(id, payout) { const s = load(); const sl = (s.slips || []).find((x) => x.id === id); if (!sl) throw new Error('Only slips you posted in this demo can be changed.');
      if (payout) { const po = window.CNG_UI.payoutOdds(payout, sl.stake, sl.legs); if (po.error) throw new Error(po.error); sl.totalOdds = po.odds; } else delete sl.totalOdds;
      sl.odds = window.CNG_UI.slipOdds(sl); save(); },

    // ---------- subscriptions ----------
    mySubs() { const u = S.user(); return u ? (load().subs[u.username] || {}) : {}; },
    isSubscribed(handle) { const r = S.mySubs()[handle]; return !!(r && (r.status === 'active' || (r.status === 'canceled' && r.renews > Date.now()))); },
    subscribe(handle) {
      const u = S.user(); const b = S.bettor(handle); if (!u || !b) return;
      const s = load(); s.subs[u.username] = s.subs[u.username] || {};
      const prev = s.subs[u.username][handle];
      const now = Date.now();
      const trial = u.refTrial && !prev ? u.refTrial : 0; if (u.refTrial) { const me = s.users.find((x) => x.username === u.username); if (me) delete me.refTrial; }
      s.subs[u.username][handle] = { status: 'active', ...(trial ? { trial: now + trial * D } : {}), price: prev && prev.renews > now ? prev.price : b.price, since: prev ? prev.since : now, renews: trial ? now + trial * D : prev && prev.renews > now ? prev.renews : now + 30 * D };
      if (!prev || prev.renews <= now) { S.updateProfile(handle, { subs: (b.subs || 0) + 1 }); }
      save();
    },
    cancel(handle) { const u = S.user(); const s = load(); const r = s.subs[u.username] && s.subs[u.username][handle]; if (r) { r.status = 'canceled'; save(); } },
    subscribersOf(handle) {
      const s = load(); const out = [];
      Object.keys(s.subs).forEach((un) => { const r = s.subs[un][handle]; if (r && r.status === 'active') out.push({ username: un, price: r.price }); });
      return out;
    },

    // ---------- price changes ----------
    changePrice(handle, to, mode, message) {
      const s = load(); const b = S.bettor(handle); const from = b.price;
      S.updateProfile(handle, { price: to });
      // Same rules as the server, decided per subscriber by what each one pays:
      // paying more than the new price -> lower price at their next renewal, no wait;
      // paying less and mode 'all' -> 7 days' notice, then their first renewal after that.
      const now = Date.now(), effective = now + 7 * D;
      let raised = 0;
      Object.keys(s.subs).forEach((un) => {
        const r = s.subs[un][handle]; if (!r || r.status !== 'active') return;
        if (r.price > to) { r.newPrice = to; r.newPriceFrom = r.renews; r.newPriceDrop = true; }
        else if (r.price < to && mode === 'all') { let d = r.renews; while (d < effective) d += 30 * D; r.newPrice = to; r.newPriceFrom = d; delete r.newPriceDrop; raised++; }
        else { delete r.newPrice; delete r.newPriceFrom; delete r.newPriceDrop; }
      });
      if (to < from || raised) s.priceNotices[handle] = { from, to, effective: to < from ? now : effective, message, drop: to < from, at: now };
      else delete s.priceNotices[handle];
      save();
    },

    // ---------- chat ----------
    messages(handle, which) { const s = load(), g = which === 'general', k = handle + (g ? '#general' : ''); return (g ? [] : SEED.CHAT[handle] || []).concat(s.chat[k] || []).filter((m) => !s.removed['msg:' + m.id]); },
    postMessage(handle, text, which) { const s = load(); const u = S.user(); const k = handle + (which === 'general' ? '#general' : ''); s.chat[k] = s.chat[k] || []; const m = { id: 'm' + Date.now().toString(36), user: u.username, text, at: Date.now() }; s.chat[k].push(m); save(); return m; },
    removeMessage(handle, id) { const s = load(); s.removed['msg:' + id] = true; save(); },
    pin(handle) { const s = load(); return s.pins[handle] !== undefined ? s.pins[handle] : (SEED.PINS[handle] || null); },
    setPin(handle, text) { const s = load(); s.pins[handle] = { text, at: Date.now(), reacts: { fire: 0, money: 0, tail: 0 } }; save(); },
    toggleReact(key) { const s = load(); s.myReacts[key] = !s.myReacts[key]; save(); return s.myReacts[key]; },
    reacted(key) { return !!load().myReacts[key]; },

    // ---------- responsible gaming ----------
    // u.rg = { until, kind: 'break'|'exclude', limit, limitNext: { amount, from } }
    rgBlock(u) {
      const r = u && u.rg; if (!r || !r.until || r.until <= Date.now()) return '';
      const when = new Date(r.until).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      return r.kind === 'exclude' ? 'This account is self-excluded until ' + when + '. For help, call 1-800-GAMBLER.' : 'You’re taking a break until ' + when + '. See you then.';
    },
    rgLimit(u) {
      const r = (u && u.rg) || {};
      if (r.limitNext && r.limitNext.from <= Date.now()) { r.limit = r.limitNext.amount; delete r.limitNext; save(); }
      return r.limit || 0;
    },
    monthlySpend() { const subs = S.mySubs(); return Object.keys(subs).reduce((t, h) => t + (subs[h].status === 'active' ? (subs[h].newPrice || subs[h].price) : 0), 0); },
    setLimit(amount) {
      const u = S.user(); const r = u.rg = u.rg || {}; const cur = S.rgLimit(u);
      // Lowering a limit is instant; raising or removing it waits 24 hours, like the big sportsbooks.
      if (amount && (!cur || amount <= cur)) { r.limit = amount; delete r.limitNext; save(); return 'now'; }
      r.limitNext = { amount: amount || 0, from: Date.now() + D }; save(); return 'later';
    },
    takeBreak(days, kind) {
      const u = S.user(); u.rg = u.rg || {};
      u.rg.until = Date.now() + days * D; u.rg.kind = kind; u.rg.at = Date.now();
      if (kind === 'exclude') { const subs = load().subs[u.username] || {}; Object.keys(subs).forEach((h) => { subs[h].status = 'canceled'; }); }
      load().session = null; save();
    },
    contact(msg) { const s = load(); s.contacts = s.contacts || []; s.contacts.push(Object.assign({ id: 'c' + Date.now().toString(36), at: Date.now(), by: S.user() ? S.user().username : 'guest' }, msg)); save(); },

    // ---------- reports & admin ----------
    report(r) { const s = load(); const u = S.user(); s.reports.push(Object.assign({ id: 'r' + Date.now().toString(36), by: u ? u.username : 'guest', at: Date.now(), status: 'open' }, r)); save(); },
    follow(handle, on) {
      const u = S.user(); if (!u) return Promise.reject(new Error('Log in first.'));
      u.follows = (u.follows || []).concat(u.notifyFree || []).filter((h, i, a) => h !== handle && a.indexOf(h) === i);
      if (on) u.follows.push(handle); else u.notifyFree = (u.notifyFree || []).filter((h) => h !== handle);
      save(); return Promise.resolve(u);
    },
    notifyFree(handle, on) {
      const u = S.user(); if (!u) return Promise.reject(new Error('Log in first.'));
      if (on && (u.follows || []).indexOf(handle) < 0) u.follows = (u.follows || []).concat(handle);
      u.notifyFree = (u.notifyFree || []).filter((h) => h !== handle); if (on) { u.notifyFree.push(handle); u.alertMute = (u.alertMute || []).filter((h) => h !== handle); u.alertsOff = false; }
      save(); return Promise.resolve(u);
    },
    resendConfirm() { return Promise.resolve({ ok: true }); },
    updateUser(username, patch) { const u = S.findUser(username); if (u) { Object.assign(u, patch); save(); } },
    setVerify(username, v) { const u = S.findUser(username); if (u) { u.verify = v; save(); } },
    strike(username) {
      const u = S.findUser(username); if (!u) return 'none';
      u.strikes = (u.strikes || 0) + 1;
      if (u.strikes >= 3) u.banned = true;
      save(); return u.banned ? 'banned' : 'strike ' + u.strikes;
    },
    adminReport(id, action, user) {
      const s = load(); const r = s.reports.find((x) => x.id === id); if (!r) return '';
      let res = '';
      if (action === 'remove') { if (r.kind === 'slip') S.removeSlip(r.target); else s.removed['msg:' + r.target] = true; r.status = 'removed'; }
      else if (action === 'strike') { res = S.strike(user); r.status = 'actioned'; }
      else r.status = 'dismissed';
      save(); return res;
    },
    addPinEmoji(base, e) {
      const s = load(); s.pinEmojis = s.pinEmojis || {};
      const list = s.pinEmojis[base] = s.pinEmojis[base] || [];
      if (list.indexOf(e) < 0) { if (list.length >= 8) return false; list.push(e); }
      save(); return true;
    },
    removePinEmoji(base, e) { const list = (load().pinEmojis || {})[base] || []; const i = list.indexOf(e); if (i >= 0) list.splice(i, 1); save(); }, // demo: you were the only one
    markSeen() { load().seenAt = Date.now(); save(); },
    async becomeBettor() {
      const u = S.user(); if (!u || u.role !== 'fan') throw new Error('Only fan accounts can switch to bettor.');
      u.role = 'bettor'; if (u.verify === 'verified') u.verify = 'pending';
      const s = load(); if (!s.profiles[u.username]) s.profiles[u.username] = { bio: '', sports: [], price: 10, subs: 0 };
      save();
    },
    refresh() { return Promise.resolve(); },
    live: false
  };

  window.CNG_STORE = S;
})();
