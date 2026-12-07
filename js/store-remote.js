// Live data store: the same functions as js/store.js, but backed by the Chalk & Gold server and its database.
// It's used when the site is served by the server (CNG_CONFIG.live). Screens read from a local copy that is
// loaded from the server (GET /api/bootstrap) and refreshed after every change, so they stay fast and simple.
// The server checks everything: who may post, see, chat or change what.
(function () {
  if (!(window.CNG_CONFIG && window.CNG_CONFIG.live)) return;
  const D = 24 * 3600e3;
  const api = (path, body) => window.CNG_API.call(path, body);
  const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));
  const fail = (e) => emit('cng:error', (e && e.message) || 'Something went wrong. Try again.');

  // Local copy, in the same shape the screens already use.
  const mem = { users: [], me: null, subs: {}, profiles: {}, bettors: [], slips: [], grades: {}, removed: {}, chat: {}, pins: {}, myReacts: {},
    reports: [], priceNotices: {}, pinEmojis: {}, seenAt: 0, verifiedAt: 0 };

  function apply(d) {
    mem.me = d.me || null;
    mem.testMode = !!d.testMode; mem.readSlip = !!d.readSlip; mem.foundingLeft = d.foundingLeft || 0; mem.foundingLimit = d.foundingLimit || 25;
    mem.bettors = d.bettors || [];
    mem.slips = d.slips || [];
    mem.subs = d.subs || {};
    mem.pins = d.pins || {};
    mem.pinEmojis = d.pinEmojis || {};
    mem.priceNotices = d.notices || {};
    mem.myReacts = d.myReacts || {};
    mem.reports = d.reports || [];
    mem.users = d.users || (mem.me ? [mem.me] : []);
    mem.seenAt = (mem.me && mem.me.seenAt) || 0;
    mem.verifiedAt = (mem.me && mem.me.verifiedAt) || 0;
  }
  let loading = null;
  function refresh(quiet) {
    loading = loading || api('/api/bootstrap').then((d) => { apply(d); loading = null; if (!quiet) emit('cng:data'); })
      .catch((e) => { loading = null; fail(e); });
    return loading;
  }
  const after = (p) => p.then(() => refresh()).catch((e) => { fail(e); refresh(); });

  // Chat: poll the open room every 4 seconds.
  let room = null, roomTimer = null;
  function pollRoom() {
    if (!room || !location.hash.includes('/chat') || !mem.me) return;
    const list = mem.chat[room] || [], since = list.length ? list[list.length - 1].at : 0, h = room;
    const [hh, rr] = h.split('#');
    api('/api/chat/' + encodeURIComponent(hh) + '?since=' + since + (rr ? '&room=' + rr : '')).then((d) => {
      const known = new Set((mem.chat[h] || []).map((m) => m.id));
      const fresh = d.messages.filter((m) => !known.has(m.id));
      if (fresh.length) { mem.chat[h] = (mem.chat[h] || []).filter((m) => !m.pending).concat(fresh); emit('cng:data'); }
    }).catch(() => { /* not a member, or offline: the room shows its own message */ });
  }

  const S = {
    live: true,
    get state() { return mem; },
    save() {},
    seedAccounts: () => refresh(true),
    refresh: () => refresh(),
    reset() { return refresh(); },

    // ---------- accounts ----------
    user: () => mem.me,
    findUser(name) { const n = (name || '').toLowerCase(); return mem.users.find((u) => u.username.toLowerCase() === n || (u.email || '').toLowerCase() === n) || null; },
    nameTaken(lower) { return mem.bettors.some((b) => b.handle.toLowerCase() === lower); }, // the server makes the final call
    async signUp(data) { const r = await api('/api/auth/signup', data); mem.me = r.me; await refresh(true); },
    async logIn(name, password) { const r = await api('/api/auth/login', { name, password }); if (r.twoFactor) return r; mem.me = r.me; await refresh(true); return r.me; },
    // Two-step login: the code emailed after the password.
    async logInCode(ticket, code) { const r = await api('/api/auth/login/code', { ticket, code }); mem.me = r.me; await refresh(true); return r.me; },
    async inviteStats() { return api('/api/me/invites'); },
    async pushKey() { const r = await api('/api/push/key'); return r.key; },
    async pushSave(subscription) { const r = await api('/api/me/push', { subscription }); if (r && r.me) mem.me = r.me; return r; },
    async pushOff(endpoint) { const r = await api('/api/me/push/off', { endpoint }); if (r && r.me) mem.me = r.me; return r; },
    async setTwoFactor(on, password) { const r = await api('/api/me/2fa', { on, password }); mem.me = r.me; return r.me; },
    logOut() { mem.me = null; mem.subs = {}; mem.chat = {}; after(api('/api/auth/logout', {})); },
    async forgot(email) { await api('/api/auth/forgot', { email }); },
    async resetPassword(token, password) { const r = await api('/api/auth/reset', { token, password }); mem.me = r.me; await refresh(true); return r.me; },

    // ---------- bettors ----------
    testMode: () => !!mem.testMode,
    foundingLeft: () => mem.foundingLeft || 0,
    foundingLimit: () => mem.foundingLimit || 25,
    bettors: () => mem.bettors,
    bettor(handle) { const h = (handle || '').toLowerCase(); return mem.bettors.find((b) => b.handle.toLowerCase() === h) || null; },
    updateProfile(handle, patch) {
      const b = S.bettor(handle); if (b) Object.assign(b, patch);
      const send = {}; ['bio', 'sports', 'photo'].forEach((k) => { if (k in patch) send[k] = patch[k]; });
      if (Object.keys(send).length) after(api('/api/profile', send));
    },

    // ---------- slips ----------
    allSlips() {
      return mem.slips.filter((x) => !mem.removed[x.id])
        .map((x) => Object.assign({}, x, mem.grades[x.id] ? { result: mem.grades[x.id].result, legs: mem.grades[x.id].legs || x.legs } : {}))
        .sort((a, b) => b.postedAt - a.postedAt);
    },
    slip(id) { return S.allSlips().find((x) => x.id === id) || null; },
    games(sport, days, limit, perSport, live) { return api('/api/games?sport=' + encodeURIComponent(sport || '') + (days ? '&days=' + days : '') + (limit ? '&limit=' + limit : '') + (perSport ? '&perSport=' + perSport : '') + (live ? '&live=1' : '')).then((r) => r.games || []); },
    // Reads a slip screenshot on the server and returns form fields: { sport, live, stake, legs, notes, book }.
    canReadSlip: () => !!mem.readSlip,
    readSlip(photo) { return api('/api/slips/read', { photo }); },
    addSlip(slip) {
      slip.id = 'tmp' + Date.now().toString(36); slip.pending = true;
      mem.slips.unshift(slip);
      api('/api/slips', slip).then((r) => { const i = mem.slips.indexOf(slip); if (i >= 0) mem.slips[i] = r.slip; emit('cng:data'); })
        .catch((e) => { mem.slips = mem.slips.filter((x) => x !== slip); fail(e); emit('cng:data'); });
      return slip;
    },
    grade(id, result) {
      const sl = S.slip(id); if (!sl) return;
      mem.grades[id] = { result, legs: sl.legs.map((l) => Object.assign({}, l, { result: l.result || (result === 'push' ? 'push' : result) })) };
      after(api('/api/slips/' + encodeURIComponent(id) + '/grade', { result }));
    },
    async setPayout(id, payout) { const r = await api('/api/slips/' + encodeURIComponent(id) + '/payout', { payout }); const i = mem.slips.findIndex((x) => x.id === id); if (i >= 0) mem.slips[i] = r.slip; emit('cng:data'); },
    removeSlip(id) { mem.removed[id] = true; },

    // ---------- subscriptions (kept in sync with Stripe by the server) ----------
    mySubs: () => (mem.me ? mem.subs : {}),
    isSubscribed(handle) { const r = S.mySubs()[handle]; return !!(r && (r.status === 'active' || (r.status === 'canceled' && r.renews > Date.now()))); },
    subscribe() { refresh(); },
    cancel(handle) { const r = mem.subs[handle]; if (r) r.status = 'canceled'; after(api('/api/fan/cancel', { handle })); },
    subscribersOf: () => [],
    changePrice() { refresh(); }, // the price page already told the server

    // ---------- chat ----------
    // Rooms: 'subs' (subscribers, the default) or 'general' (anyone logged in). Kept under "Handle" and "Handle#general".
    messages(handle, which) {
      const key = handle + (which === 'general' ? '#general' : '');
      if (room !== key) { room = key; if (!mem.chat[key]) mem.chat[key] = []; pollRoom(); }
      if (!roomTimer) roomTimer = setInterval(pollRoom, 4000);
      return (mem.chat[key] || []).filter((m) => !mem.removed['msg:' + m.id]);
    },
    postMessage(handle, text, which) {
      const general = which === 'general', key = handle + (general ? '#general' : '');
      const m = { id: 'tmp' + Date.now().toString(36), user: mem.me.username, text, at: Date.now(), pending: true };
      (mem.chat[key] = mem.chat[key] || []).push(m);
      const pinIt = () => !general && !!pinNext[handle];
      // Sent on the next tick, so a "pin this" in the same click rides along.
      Promise.resolve().then(() => api('/api/chat/' + encodeURIComponent(handle), { text, pin: pinIt(), ...(general ? { room: 'general' } : {}) })).then((r) => {
        if (!general) delete pinNext[handle];
        const list = mem.chat[key], i = list.indexOf(m); if (i >= 0) list[i] = r.message;
        emit('cng:data');
      }).catch((e) => { if (!general) delete pinNext[handle]; mem.chat[key] = mem.chat[key].filter((x) => x !== m); fail(e); emit('cng:data'); });
      return m;
    },
    removeMessage(handle, id) { mem.removed['msg:' + id] = true; after(api('/api/chat/' + encodeURIComponent(handle) + '/remove', { id })); },
    pin: (handle) => mem.pins[handle] || null,
    setPin(handle, text) { pinNext[handle] = true; mem.pins[handle] = { text, at: Date.now(), reacts: { fire: 0, money: 0, tail: 0 } }; setTimeout(refresh, 800); },
    toggleReact(key) { mem.myReacts[key] = !mem.myReacts[key]; api('/api/react', { key }).catch((e) => { mem.myReacts[key] = !mem.myReacts[key]; fail(e); emit('cng:data'); }); return mem.myReacts[key]; },
    reacted: (key) => !!mem.myReacts[key],
    addPinEmoji(base, e) {
      const list = mem.pinEmojis[base] = mem.pinEmojis[base] || [];
      if (list.indexOf(e) < 0) { if (list.length >= 8) return false; list.push(e); }
      api('/api/pin-emoji', { base, emoji: e }).catch(fail);
      return true;
    },
    removePinEmoji() { /* others may still be using it; the server keeps the list */ },

    // ---------- responsible gaming ----------
    rgBlock(u) {
      const r = u && u.rg; if (!r || !r.until || r.until <= Date.now()) return '';
      const when = new Date(r.until).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      return r.kind === 'exclude' ? 'This account is self-excluded until ' + when + '. For help, call 1-800-GAMBLER.' : 'You’re taking a break until ' + when + '. See you then.';
    },
    rgLimit(u) { const r = (u && u.rg) || {}; return (r.limitNext && r.limitNext.from <= Date.now() ? r.limitNext.amount : r.limit) || 0; },
    monthlySpend() { const subs = S.mySubs(); return Object.keys(subs).reduce((t, h) => t + (subs[h].status === 'active' ? (subs[h].newPrice || subs[h].price) : 0), 0); },
    setLimit(amount) {
      const cur = S.rgLimit(mem.me);
      const when = amount && (!cur || amount <= cur) ? 'now' : 'later';
      api('/api/rg/limit', { amount }).then((r) => { mem.me = r.me; emit('cng:data'); }).catch(fail);
      return when;
    },
    takeBreak(days, kind) { const p = api('/api/rg/break', { days, kind }); mem.me = null; mem.subs = {}; after(p); },
    contact(msg) { api('/api/contact', msg).catch(fail); },

    // ---------- reports & admin ----------
    report(r) { api('/api/reports', r).catch(fail); },
    updateUser(username, patch) {
      const u = mem.me; if (!u || u.username !== username) return;
      if (patch.verify) {
        // ID check: the server decides (and refuses in production until the verification partner is connected).
        api('/api/me/verify', { idState: patch.idState, birthday: patch.birthday, idExp: patch.idExp, doc: patch.idDoc })
          .then((r) => { mem.me = r.me; refresh(); }).catch((e) => { fail(e); refresh(); });
        Object.assign(u, { verify: patch.verify });
        return;
      }
      Object.assign(u, patch);
      const send = {}; ['books', 'state', 'lastLoc', 'alertsOff', 'alertMute'].forEach((k) => { if (k in patch) send[k] = patch[k]; });
      if (Object.keys(send).length) api('/api/me', send).then((r) => { mem.me = r.me; }).catch((e) => { fail(e); refresh(); });
    },
    setVerify(username, v) { const u = S.findUser(username); if (u) u.verify = v; after(api('/api/admin/verify', { username, v })); },
    strike() { return ''; },
    adminReport(id, action) {
      const r = mem.reports.find((x) => x.id === id); if (r) r.status = { remove: 'removed', strike: 'actioned', dismiss: 'dismissed' }[action];
      if (r && action === 'remove') { if (r.kind === 'slip') mem.removed[r.target] = true; else mem.removed['msg:' + r.target] = true; }
      after(api('/api/admin/reports/' + encodeURIComponent(id), { action }).then((x) => { if (x.result) emit('cng:toast', '@' + (r && (r.user || r.handle)) + ': ' + x.result); }));
    },
    async follow(handle, on) { const r = await api('/api/me/follow', { handle, on }); mem.me = r.me; refresh(true); return r.me; },
    async notifyFree(handle, on) { const r = await api('/api/me/notify', { handle, on }); mem.me = r.me; return r.me; },
    resendConfirm() { return api('/api/auth/resend-confirm', {}); },
    markSeen() { mem.seenAt = Date.now(); api('/api/me/seen', {}).catch(() => {}); },
    async becomeBettor() { const r = await api('/api/me/become-bettor', { terms: true }); mem.me = r.me; await refresh(true); }
  };
  const pinNext = {};

  window.CNG_STORE = S;
})();
