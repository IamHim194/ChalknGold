// Chalk & Gold demo — router and screens.
(function () {
  const S = window.CNG_STORE, U = window.CNG_UI, M = window.CNG_MOD;
  const { esc, I } = U;
  const app = document.getElementById('app');
  const ui = { feedTab: 'following', sport: 'all', lbSport: 'all', lbPeriod: 'month', post: null, verify: null, price: null, signup: { role: 'fan' }, profileTab: 'slips' };
  const SITE = 'chalkngold.com';
  const ST = window.CNG_STATES;
  // Sportsbooks fans can open from a slip. Names only, no logos. Links go to each book's public site; the book sends people to their state's version.
  const BOOKS = [
    { id: 'dk', name: 'DraftKings', url: 'https://sportsbook.draftkings.com', hosts: ['draftkings.com'] },
    { id: 'fd', name: 'FanDuel', url: 'https://sportsbook.fanduel.com', hosts: ['fanduel.com'] },
    { id: 'mgm', name: 'BetMGM', url: 'https://sports.betmgm.com', hosts: ['betmgm.com'] },
    { id: 'czr', name: 'Caesars', url: 'https://www.caesars.com/sportsbook-and-casino', hosts: ['caesars.com', 'williamhill.com'] },
    { id: 'fan', name: 'Fanatics', url: 'https://sportsbook.fanatics.com', hosts: ['fanatics.com'] },
    { id: 'b365', name: 'bet365', url: 'https://www.bet365.com', hosts: ['bet365.com'] },
    { id: 'hr', name: 'Hard Rock Bet', url: 'https://www.hardrock.bet', hosts: ['hardrock.bet'] },
    { id: 'br', name: 'BetRivers', url: 'https://www.betrivers.com', hosts: ['betrivers.com'] },
    { id: 'score', name: 'theScore Bet', url: 'https://thescore.bet', hosts: ['thescore.bet', 'thescore.com'] },
    { id: 'kalshi', name: 'Kalshi', url: 'https://kalshi.com', hosts: ['kalshi.com'] }
  ];
  const bookById = (id) => BOOKS.find((x) => x.id === id) || null;
  // Only https links on a known sportsbook's own domain are accepted, so a share link can't send fans somewhere unsafe.
  function bookForUrl(raw) {
    let u; try { u = new URL(String(raw).trim()); } catch (e) { return null; }
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    const host = u.hostname.toLowerCase();
    const b = BOOKS.find((x) => x.hosts.some((h) => host === h || host.endsWith('.' + h)));
    return b ? { book: b, url: u.href } : null;
  }
  const AGE_LINE = 'Must be 21+ (18+ in ' + ST.EIGHTEEN.join(', ') + ').';

  // ================= helpers =================
  const me = () => S.user();
  const API = window.CNG_API;
  const isOwner = (handle) => { const u = me(); return !!(u && u.username.toLowerCase() === String(handle).toLowerCase()); };
  const isAdmin = () => { const u = me(); return !!(u && (u.role === 'admin' || u.admin)); };
  const canSee = (slip) => slip.visibility === 'free' || slip.result !== 'pending' || isOwner(slip.bettor) || S.isSubscribed(slip.bettor) || isAdmin();
  const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

  function recordOf(b) {
    // Live site: the server already counted every graded slip.
    if (b.serverRecord) { const r = { w: b.record.w, l: b.record.l, p: b.record.p }; r.rate = r.w + r.l ? Math.round((r.w / (r.w + r.l)) * 100) : 0; return r; }
    const r = { w: b.record.w, l: b.record.l, p: b.record.p };
    S.state.slips.filter((x) => x.bettor === b.handle && !x.late).forEach((x) => { const sl = S.slip(x.id); if (!sl) return; if (sl.result === 'won') r.w++; else if (sl.result === 'lost') r.l++; else if (sl.result === 'push') r.p++; });
    r.rate = r.w + r.l ? Math.round((r.w / (r.w + r.l)) * 100) : 0;
    return r;
  }
  const last5 = (handle) => { const b = S.bettor(handle); return b && b.serverRecord ? b.last5 : last5Local(handle); };
  const last5Local = (handle) => S.allSlips().filter((x) => x.bettor === handle && !x.late && x.result !== 'pending').slice(0, 5).map((x) => x.result);
  const resultBadge = (r) => r === 'pending' ? '' : '<span class="badge ' + r + '">' + r.toUpperCase() + '</span>';
  // Founding Bettor: one of the first 25 bettors (numbered, permanent).
  const foundingTitle = (b) => 'Founding Bettor #' + b.founding + ': one of the first ' + (S.foundingLimit ? S.foundingLimit() : 25) + ' bettors on ChalknGold';
  const foundingBadge = (b) => b && b.founding ? '<span class="founding" title="' + esc(foundingTitle(b)) + '"><span aria-hidden="true">★</span> Founding</span>' : '';
  // Small star-only version for tight rows (leaderboard, Top bettors list).
  const foundingMini = (b) => b && b.founding ? '<span class="founding mini" role="img" aria-label="' + esc(foundingTitle(b)) + '" title="' + esc(foundingTitle(b)) + '">★</span>' : '';
  const rowName = (b, size) => '<div class="row-name" style="font-size:' + size + 'px"><span class="row-handle">' + esc(b.handle) + '</span>' + (b.verified ? I.verified(14) : '') + foundingMini(b) + '</div>';
  const nameLink = (b) => '<a href="#/u/' + esc(b.handle) + '" style="color:var(--ink)">' + esc(b.handle) + '</a>' + (b.verified ? I.verified(16) : '') + foundingBadge(b);
  const sportTag = (id) => '<span class="sport-tag chalk">' + U.sportIcon(id, 12) + esc(U.sport(id).label) + '</span>';
  // Who graded a finished slip: the computer from the final score, or the bettor (player props, games without a score).
  const gradedBy = (sl) => sl.result === 'pending' ? '' : sl.gradedBy === 'auto' ? '<div class="graded-by auto">' + I.check(12) + ' Auto-graded from the final score</div>'
    : sl.gradedBy === 'admin' ? '<div class="graded-by">Graded by ChalknGold</div>' : S.live ? '<div class="graded-by">Graded by the bettor</div>' : '';
  const kindLabel = (s) => s.legs.length > 1 ? s.legs.length + '-leg parlay' : 'Straight bet';
  // Live bets: when it was posted, counted from the start of the game ("Live bet · posted 42m in").
  const liveIn = (sl) => 'Live bet · posted ' + U.dur(sl.postedAt - sl.startsAt) + ' in';
  const liveBadge = '<span class="badge live" title="Bet placed during the game"><span class="lv-dot"></span>LIVE</span>';
  // Pregame vs live split of a bettor's record (only shown once they have graded live bets).
  // Profit in flat units (every slip = 1 unit risked) and ROI, so fans can compare bettors on money, not just wins.
  const fmtU = (n) => (n >= 0 ? '+' : '−') + Math.abs(n).toFixed(1) + 'u';
  const fmtRoi = (n) => (n >= 0 ? '+' : '−') + Math.abs(n).toFixed(1) + '%';
  function profitRow(b) {
    const r = recordOf(b), units = (b.all && b.all.units) || 0;
    const roi = b.all && b.all.roi != null ? b.all.roi : (r.w + r.l ? units / (r.w + r.l) * 100 : 0);
    const mo = (b.month && b.month.units) || 0;
    const cell = (k, v, n) => '<div><span class="k">' + k + '</span><b class="' + (n > 0 ? 'up' : n < 0 ? 'down' : '') + '">' + v + '</b></div>';
    return '<div class="profit-row" title="Units: every slip counts as risking 1 unit, whatever the dollar stake. ROI: profit ÷ units risked.">' + cell('Profit', fmtU(units), units) + cell('ROI', fmtRoi(roi), roi) + cell('This month', fmtU(mo), mo) + '</div>' +
      (b.removed ? '<div class="muted" style="font-size:12px;text-align:center">' + b.removed + ' slip' + (b.removed > 1 ? 's' : '') + ' removed by Chalk &amp; Gold for breaking the rules. Graded ones still count in this record.</div>' : '');
  }
  function liveSplit(b) {
    let lv = b.serverRecord ? b.live : null;
    if (!lv) { lv = { w: 0, l: 0, p: 0 }; S.allSlips().forEach((x) => { if (x.bettor === b.handle && x.live && !x.late && x.result !== 'pending') lv[{ won: 'w', lost: 'l', push: 'p' }[x.result]]++; }); }
    if (!lv || !(lv.w + lv.l + lv.p)) return '';
    const r = recordOf(b), pre = { w: r.w - lv.w, l: r.l - lv.l };
    return '<div class="rec-split"><span>Pregame <b>' + pre.w + '–' + pre.l + '</b></span><span><span class="lv-dot"></span>Live <b>' + lv.w + '–' + lv.l + '</b></span></div>';
  }

  // ================= shell =================
  function header(active) {
    const u = me();
    const nav = [['home', '#/', 'Home'], ['discover', '#/discover', 'Discover'], ['leaders', '#/leaderboard', 'Leaderboard'], ['subs', '#/subscriptions', 'Subscriptions']];
    const navHtml = nav.map(([k, h, t]) => '<a href="' + h + '"' + (k === active ? ' aria-current="page"' : ' class="chalk"') + '>' + t + '</a>').join('');
    const notes = notifications();
    const unseen = notes.filter((n) => n.at > (S.state.seenAt || 0)).length;
    const right = u
      ? '<div class="menu-wrap"><button class="icon-btn" aria-label="Notifications" aria-expanded="false" data-act="toggle-menu" data-menu="bell">' + I.bell(20) + (unseen ? '<span class="dot"></span>' : '') + '</button></div>' +
        '<div class="menu-wrap"><button class="me-btn" aria-label="Your account" aria-expanded="false" data-act="toggle-menu" data-menu="me">' + meFace(u) + '</button></div>'
      : '<div class="auth-links"><a class="btn btn-quiet btn-sm" href="#/login">Log in</a><a class="btn btn-gold btn-sm" href="#/signup">Sign up</a></div>';
    return (S.live ? '' : '<div class="demo-ribbon"><b>Demo site.</b> No real money moves and no cards are charged. <button class="link-btn" style="padding:0 4px;min-height:0;font-size:12px;color:var(--gold)" data-act="reset">Reset demo data</button></div>') +
      '<header class="site-header"><div class="header-in">' +
      '<a class="brand" href="#/" aria-label="Chalk N Gold home">' + U.logo() + '</a>' +
      '<div class="search"><label>' + I.search(18) + '<span class="sr">Search bettors</span><input id="q" type="search" placeholder="Search bettors" autocomplete="off" data-input="search"></label><div id="q-results"></div></div>' +
      '<nav class="main-nav" aria-label="Main">' + navHtml + '</nav>' + right +
      '</div></header>';
  }
  function meFace(u) {
    const b = S.bettor(u.username);
    if (b && b.photo) return '<img src="' + esc(b.photo) + '" alt="" style="width:100%;height:100%;object-fit:cover">';
    return esc(u.username.slice(0, 2).toUpperCase());
  }
  function tabbar(active) {
    const u = me();
    const items = [['home', '#/', I.home(22), 'Home'], ['discover', '#/discover', I.compass(22), 'Discover'], ['subs', '#/subscriptions', I.star(22), 'Subscriptions'],
      ['me', u ? (u.role === 'bettor' ? '#/u/' + u.username : u.role === 'admin' ? '#/admin' : '#/me') : '#/login', I.user(22), u ? 'Profile' : 'Log in']];
    return '<nav class="tabbar" aria-label="Main">' + items.map(([k, h, ic, t]) => '<a href="' + h + '"' + (k === active ? ' aria-current="page"' : '') + '>' + ic + t + '</a>').join('') + '</nav>';
  }
  function footer() {
    const links = window.CNG_LEGAL.PAGES.map((p) => '<a href="#/legal/' + p.id + '">' + esc(p.title) + '</a>').join('');
    return '<footer class="foot"><nav class="foot-links" aria-label="Policies">' + links + '</nav><span>For entertainment only, not betting advice. Chalk &amp; Gold is not a sportsbook and does not accept bets. ' + AGE_LINE + ' Gambling problem? Call <a href="tel:18004262537">1-800-GAMBLER</a>.</span><span>© 2026 ' + esc(window.CNG_LEGAL.CO.name) + '</span></footer>';
  }
  function shell(active, body) { return header(active) + body + footer() + tabbar(active); }

  function notifications() {
    const u = me(); if (!u) return [];
    const subs = S.mySubs(); const out = [];
    S.allSlips().forEach((sl) => { if (((subs[sl.bettor] && subs[sl.bettor].status === 'active') || (follows(u, sl.bettor) && sl.visibility === 'free')) && Date.now() - sl.postedAt < 24 * 3600e3) out.push({ at: sl.postedAt, html: '<b>' + esc(sl.bettor) + '</b> posted a ' + esc(U.sport(sl.sport).label) + ' ' + esc(kindLabel(sl).toLowerCase()), href: '#/u/' + sl.bettor }); });
    Object.keys(S.state.priceNotices).forEach((h) => { const n = S.state.priceNotices[h]; if (subs[h] && subs[h].status === 'active') out.push({ at: n.at, html: '<b>' + esc(h) + '</b> ' + (n.drop ? 'lowered their price to ' : 'is changing their price to ') + U.money(n.to) + '/month', href: '#/subscriptions' }); });
    if (u.role === 'bettor' && u.verify === 'verified' && S.state.verifiedAt) out.push({ at: S.state.verifiedAt, html: 'Your ID is verified. You can now charge subscribers.', href: '#/post' });
    return out.sort((a, b) => b.at - a.at).slice(0, 8);
  }

  function openMenu(btn, kind) {
    closeMenus();
    const u = me(); if (!u) return;
    btn.setAttribute('aria-expanded', 'true');
    let html = '';
    if (kind === 'me') {
      const b = u.role === 'bettor';
      html = '<div class="menu-head"><div style="font-weight:700">@' + esc(u.username) + '</div><div class="muted" style="font-size:12px">' + (b ? 'Bettor' + (u.admin ? ' · Admin' : '') + (u.verify === 'verified' ? ' · verified' : u.verify === 'pending' ? ' · ID in review' : ' · ID not verified') : u.role === 'admin' ? 'Admin' : 'Fan' + (u.verify === 'verified' ? ' · ID verified' : '')) + '</div></div>' +
        (b ? '<a href="#/u/' + esc(u.username) + '">' + I.user(18) + 'My page</a><a href="#/post">' + I.plus(18) + 'Post a slip</a><a href="#/u/' + esc(u.username) + '/chat">' + I.chat(18) + 'My chat room</a><a href="#/settings/profile">Edit profile</a><a href="#/settings/price">Monthly price</a><a href="#/settings/payouts">Payouts</a>' + (u.verify !== 'verified' ? '<a href="#/verify">' + I.shield(18) + 'Verify ID</a>' : '') + '' : '') +
        (u.role === 'fan' ? '<a href="#/me">' + I.user(18) + 'My profile</a>' : '') +
        (u.role === 'fan' && u.verify !== 'verified' ? '<a href="#/verify">' + I.shield(18) + 'Verify ID</a>' : '') +
        (u.role === 'admin' ? '<a href="#/become-bettor">' + I.plus(18) + 'Post slips too</a>' : '') + (isAdmin() ? '<a href="#/admin">' + I.shield(18) + 'Admin panel</a>' : '') +
        '<a href="#/subscriptions">' + I.star(18) + 'Subscriptions</a><a href="#/invite">Invite friends</a><a href="#/settings/books">My sportsbooks</a><a href="#/settings/security">' + I.shield(18) + 'Security' + (!u.twoFactor && (u.role !== 'fan') && S.live ? ' <span class="dot-inline" aria-label="recommended"></span>' : '') + '</a><a href="#/legal/responsible-gaming">Limits &amp; breaks</a><button data-act="logout">Log out</button>';
    } else {
      const notes = notifications();
      S.markSeen(); const d = btn.querySelector('.dot'); if (d) d.remove();
      html = '<div class="menu-head" style="font-weight:700">Notifications</div>' + (notes.length ? notes.map((n) => '<a class="notice" href="' + n.href + '"><span>' + n.html + '</span><span class="muted" style="font-size:12px">' + U.rel(n.at) + '</span></a>').join('') : '<div class="muted" style="padding:12px;font-size:14px">Nothing new. Subscribe to a bettor to get alerts when they post.</div>');
    }
    const m = document.createElement('div'); m.className = 'menu'; m.innerHTML = html; btn.parentNode.appendChild(m);
  }
  function closeMenus() { document.querySelectorAll('.menu').forEach((m) => m.remove()); document.querySelectorAll('[data-menu]').forEach((b) => b.setAttribute('aria-expanded', 'false')); }

  // ================= slip cards =================
  // Slip backed by a share link from a real sportsbook (checked on the server).
  function linkedBadge(sl) {
    const bk = (sl.shareUrl || sl.linked) && bookById(sl.book);
    return bk ? ' <span class="linked-badge" title="This slip links to the bet in ' + esc(bk.name) + '">' + I.check(12) + 'Linked · ' + esc(bk.name) + '</span>' : '';
  }
  const verifiedTitle = (sl) => sl.timeVerified ? ' title="Start time from the official game schedule"' : '';
  function groupLinked(group) {
    const k = group.filter((x) => (x.shareUrl || x.linked) && bookById(x.book)).length;
    return k ? ' <span class="linked-badge" title="Slips that link to the bet in a sportsbook">' + I.check(12) + (k === group.length ? 'All linked' : k + ' linked') + '</span>' : '';
  }
  // The metallic gold CASHED stamp, drawn once per slip (worn specks are seeded from the slip id). Used by the share
  // picture and, as an image, on winning tickets in the feed, so both look identical.
  function cashedStamp(id) {
    const m = document.createElement('canvas').getContext('2d'); m.font = '86px Rye';
    const tw = m.measureText('CASHED').width, bw2 = tw + 80, bh = 128;
    const stamp = document.createElement('canvas'); stamp.width = bw2 + 20; stamp.height = bh + 20; const t = stamp.getContext('2d');
    const rrs = (x, y, w, h, rad) => { t.beginPath(); t.moveTo(x + rad, y); t.arcTo(x + w, y, x + w, y + h, rad); t.arcTo(x + w, y + h, x, y + h, rad); t.arcTo(x, y + h, x, y, rad); t.arcTo(x, y, x + w, y, rad); t.closePath(); };
    // metallic gold: a diagonal gradient with bright highlight bands
    const metal = t.createLinearGradient(0, 0, stamp.width, stamp.height);
    [[0, '#8A6A1C'], [0.22, '#D4AF37'], [0.38, '#FFF3C4'], [0.46, '#E8C963'], [0.58, '#A8842A'], [0.72, '#F2D675'], [0.8, '#FFF8DC'], [1, '#B8902E']].forEach(([o, col]) => metal.addColorStop(o, col));
    t.strokeStyle = metal; t.fillStyle = metal; t.lineWidth = 7; rrs(10, 10, bw2, bh, 18); t.stroke(); t.lineWidth = 2.5; rrs(22, 22, bw2 - 24, bh - 24, 12); t.stroke();
    t.font = '86px Rye'; t.textAlign = 'center'; t.fillText('CASHED', 10 + bw2 / 2, 10 + bh / 2 + 31);
    // worn ink: knock out small specks so it reads as a real stamp
    t.globalCompositeOperation = 'destination-out'; let seed = String(id || 'x').split('').reduce((a, ch) => a * 31 + ch.charCodeAt(0) >>> 0, 7);
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < 260; i++) { t.globalAlpha = 0.35 + rnd() * 0.65; t.beginPath(); t.arc(rnd() * stamp.width, rnd() * stamp.height, 0.8 + rnd() * 2.6, 0, Math.PI * 2); t.fill(); }
    return stamp;
  }
  // Feed version: a cached image of the same stamp. Until the Rye font has loaded the card shows plain text, which is
  // swapped for the image as soon as the font arrives (no full re-render, so scrolling isn't disturbed).
  const stampUrls = new Map(); let stampFontAsked = false;
  const ryeReady = () => { try { return document.fonts.check('86px Rye'); } catch (e) { return true; } };
  function stampUrl(id) {
    if (!stampUrls.has(id)) { try { stampUrls.set(id, cashedStamp(id).toDataURL('image/png')); } catch (e) { return ''; } }
    return stampUrls.get(id);
  }
  function stampHtml(id) {
    if (ryeReady()) { const u = stampUrl(id); if (u) return '<img class="cashed-stamp" src="' + u + '" alt="" aria-hidden="true">'; }
    if (!stampFontAsked && document.fonts) {
      stampFontAsked = true;
      document.fonts.load('86px Rye').then(() => document.querySelectorAll('span.cashed-stamp[data-id]').forEach((el) => {
        const u = stampUrl(el.dataset.id); if (!u) return;
        const img = document.createElement('img'); img.className = 'cashed-stamp'; img.src = u; img.alt = ''; img.setAttribute('aria-hidden', 'true'); el.replaceWith(img);
      })).catch(() => {});
    }
    return '<span class="cashed-stamp text" data-id="' + U.esc(id) + '" aria-hidden="true">CASHED</span>';
  }
  const lateCount = (b) => b.serverRecord ? (b.late || 0) : S.allSlips().filter((x) => x.bettor === b.handle && x.late).length;
  const lateBadge = '<span class="badge late" title="Added after the game started. Not counted in the record.">Posted after start</span>';
  function slipCard(sl) {
    const b = S.bettor(sl.bettor); if (!b) return '';
    const owner = isOwner(sl.bettor);
    const wasLocked = sl.visibility === 'subs' && sl.result !== 'pending';
    const meta = U.rel(sl.postedAt) + ' · ' + (sl.late ? 'Added after the game' : sl.visibility === 'free' ? 'Free slip' : wasLocked ? 'Final · Unlocked for everyone' : 'Subscribers') + (sl.live ? ' · ' + liveIn(sl) : '');
    const dec = U.slipDec(sl);
    const legs = sl.legs.map((l) => {
      const mark = l.result === 'won' ? '<span class="chalk ok" aria-label="hit">✓</span>' : l.result === 'lost' ? '<span class="chalk x" aria-label="missed">✗</span>' : l.result === 'push' ? '<span class="muted" style="font-size:12px">PUSH</span>' : '<span class="chalk o">' + esc(U.fmtOdds(l.odds)) + '</span>';
      return '<div class="leg"><span><span class="chalk">' + esc(l.pick) + '</span>' + (l.game ? '<span class="leg-game">' + esc(l.game) + '</span>' : '') + '</span>' + mark + '</div>';
    }).join('');
    const foot = sl.result === 'won' ? '<span style="font-weight:700;color:var(--won)">Paid ' + U.money(sl.stake * dec) + '</span>'
      : sl.result === 'lost' ? '<span style="font-weight:700;color:var(--lost)">Lost ' + U.money(sl.stake) + '</span>'
      : sl.result === 'push' ? '<span class="muted" style="font-weight:700">Refunded ' + U.money(sl.stake) + '</span>'
      : '<span style="font-weight:700">To win ' + U.money(sl.stake * (dec - 1)) + '</span>';
    const tailKey = 'tail:' + sl.id, tailed = S.reacted(tailKey);
    const actions = [];
    if (sl.late) actions.push('<span class="late-note">Added after the game, with the ticket as proof. Not counted in the record.</span>');
    if (sl.result === 'pending' && !owner && !sl.late) actions.push('<button class="btn btn-sm ' + (tailed ? 'btn-line' : 'btn-gold') + '" data-act="tail" data-id="' + esc(sl.id) + '">' + (tailed ? I.check(14) + ' Tailing' : 'Tail this slip') + '</button><span class="muted" style="font-size:13px">' + (sl.tailing + (tailed ? 1 : 0)) + ' tailing</span>' + (sl.shareUrl && bookById(sl.book) ? '<span class="badge outline">' + esc(bookById(sl.book).name) + ' link</span>' : ''));
    const autoAll = S.live && sl.legs.length && sl.legs.every((l) => l.auto && l.gameId), autoSome = S.live && sl.legs.some((l) => l.auto && l.gameId);
    const late = Date.now() > sl.startsAt + 18 * 3600e3; // no final score came in: the bettor may grade it
    if (owner && sl.result === 'pending' && autoAll && !late) actions.push('<span class="muted" style="font-size:13px">' + I.check(12) + ' Grades itself from the final score</span>');
    else if (owner && sl.result === 'pending') actions.push((autoSome && !late ? '<span class="muted" style="font-size:12px;flex-basis:100%">Moneyline, spread and over/under picks grade themselves from the final score. Mark the result once they’re in.</span>' : '') + '<span class="muted" style="font-size:13px">Mark result:</span><button class="btn btn-sm btn-line" data-act="grade" data-r="won" data-id="' + esc(sl.id) + '">Won</button><button class="btn btn-sm btn-quiet" data-act="grade" data-r="lost" data-id="' + esc(sl.id) + '">Lost</button><button class="btn btn-sm btn-quiet" data-act="grade" data-r="push" data-id="' + esc(sl.id) + '">Push</button>');
    if (sl.result === 'won' && !sl.late) actions.push('<a class="link-btn" href="#/share/' + esc(sl.id) + '">' + (owner ? 'Share your win' : 'Share') + '</a>');
    if (owner && sl.result === 'pending' && sl.startsAt > Date.now() && !String(sl.id).startsWith('tmp')) actions.push('<button class="link-btn" data-act="fix-payout" data-id="' + esc(sl.id) + '">' + (sl.totalOdds ? 'Change payout' : 'Fix payout') + '</button>');
    if (sl.result !== 'won' && owner && canShareSlip(sl)) actions.push('<a class="link-btn" href="#/share/' + esc(sl.id) + '">Share this pick</a>');
    if (!owner) actions.push('<button class="link-btn" data-act="report" data-kind="slip" data-target="' + esc(sl.id) + '" data-handle="' + esc(sl.bettor) + '">Report</button>');
    return '<article class="card">' +
      '<div class="card-head"><a href="#/u/' + esc(b.handle) + '" aria-label="' + esc(b.handle) + '’s profile">' + U.avatar(b, 40) + '</a>' +
      '<div class="who"><div class="name">' + nameLink(b) + sportTag(sl.sport) + '</div><div class="meta">' + esc(meta) + linkedBadge(sl) + '</div></div>' + (sl.late ? lateBadge : '') + (sl.result === 'pending' ? (sl.live ? liveBadge : '<span class="badge pending"' + verifiedTitle(sl) + '>' + (sl.timeVerified ? I.check(11) + ' ' : '') + esc(U.startText(sl)) + '</span>') : resultBadge(sl.result)) + '</div>' +
      '<div class="slip' + (sl.result === 'won' && !sl.late ? ' has-stamp' : '') + '"><div class="slip-top"><span class="slip-type caps">' + U.sportIcon(sl.sport, 14) + esc(U.sport(sl.sport).label + ' · ' + kindLabel(sl)) + (sl.live ? ' <span class="live-tag">Live</span>' : '') + '</span><span class="odds">' + esc(U.slipOdds(sl)) + '</span></div>' +
      legs + '<div class="rule gold"></div><div class="slip-foot"><span class="muted">Stake ' + U.money(sl.stake) + '</span>' + foot + '</div>' + (sl.result === 'won' && !sl.late ? stampHtml(sl.id) : '') + '</div>' + gradedBy(sl) +
      (sl.photo ? '<button type="button" class="slip-photo-btn" data-act="photo-view" data-id="' + esc(sl.id) + '" aria-label="Open the slip photo full size"><img class="slip-photo" src="' + esc(sl.photo) + '" alt="Photo of the slip"><span class="photo-zoom">' + I.plus(14) + ' ' + (matchMedia('(hover: hover)').matches ? 'Click' : 'Tap') + ' to enlarge</span></button>' : '') +
      (sl.note ? '<p class="note">' + esc(sl.note) + '</p>' : '') +
      (actions.length ? '<div class="card-actions">' + actions.join('') + '</div>' : '') +
      '</article>';
  }

  function lockedCard(group) {
    const sl = group[0], b = S.bettor(sl.bettor), n = group.length;
    const l5 = last5(b.handle);
    const cta = me() && me().role === 'bettor' && isOwner(b.handle) ? '' : '<a class="btn btn-gold btn-block glow" href="#/u/' + esc(b.handle) + '/subscribe">Subscribe · ' + U.money(b.price) + '/mo' + (n > 1 ? ' to see all ' + n : ' to see the picks') + '</a>';
    const inner = '<article class="card">' +
      '<div class="card-head"><a href="#/u/' + esc(b.handle) + '" aria-label="' + esc(b.handle) + '’s profile">' + U.avatar(b, 40) + '</a>' +
      '<div class="who"><div class="name">' + nameLink(b) + sportTag(sl.sport) + '</div><div class="meta" style="color:var(--gold);font-weight:600">' + (n > 1 ? n + ' upcoming slips' : (sl.live ? 'Live bet · ' : 'Upcoming slip · ') + U.rel(sl.postedAt)) + (n > 1 ? groupLinked(group) : linkedBadge(sl)) + '</div></div>' +
      (l5.length ? '<div style="text-align:right"><div class="last5" aria-label="Last ' + l5.length + ': ' + l5.join(', ') + '">' + l5.map((r) => '<span class="' + r[0] + '">' + r[0].toUpperCase() + '</span>').join('') + '</div><div class="muted" style="font-size:11px;margin-top:3px">Last ' + l5.length + '</div></div>' : '') + '</div>' +
      '<div class="slip"><div class="slip-top"><span class="slip-type">' + U.sportIcon(sl.sport, 14) + esc(U.sport(sl.sport).label + ' · ' + kindLabel(sl)) + '</span><span class="odds">' + esc(U.slipOdds(sl)) + '</span></div>' +
      '<div class="slip-facts"><span' + verifiedTitle(sl) + '>' + (sl.timeVerified ? I.check(11) + ' ' : '') + esc(U.startText(sl)) + '</span><span>' + U.money(sl.stake) + ' stake</span><span>' + sl.tailing + ' tailing</span></div>' +
      '<div class="hidden-legs" aria-label="Picks hidden until you subscribe">' + sl.legs.slice(0, 3).map((l, i) => '<div>' + I.lock(12) + '<span style="width:' + [62, 48, 70][i] + '%"></span></div>').join('') + '</div></div>' +
      cta + '</article>';
    return n > 1 ? '<div class="stack"><div class="layer l1" aria-hidden="true"></div><div class="layer l2" aria-hidden="true"></div>' + inner + '</div>' : inner;
  }

  // Groups each bettor's locked upcoming slips into one card so the feed isn't a wall of locks.
  function feedItems(slips) {
    const out = [], groups = {};
    slips.forEach((sl) => {
      if (canSee(sl)) { out.push({ slip: sl }); return; }
      if (groups[sl.bettor]) { groups[sl.bettor].push(sl); return; }
      groups[sl.bettor] = [sl]; out.push({ group: groups[sl.bettor] });
    });
    return out.map((it) => it.slip ? slipCard(it.slip) : lockedCard(it.group)).join('');
  }

  // ================= views =================
  function sportChips(sel, act) {
    return '<nav aria-label="Sports" class="pills"><button type="button" class="chip' + (sel === 'all' ? '' : ' chalk') + '" aria-pressed="' + (sel === 'all') + '" data-act="' + act + '" data-v="all">' + I.grid(16) + 'All sports</button>' +
      U.SPORTS.map((s) => '<button type="button" class="chip' + (sel === s.id ? '' : ' chalk') + '" aria-pressed="' + (sel === s.id) + '" data-act="' + act + '" data-v="' + s.id + '">' + U.sportIcon(s.id, 16) + esc(s.label) + '</button>').join('') + '</nav>';
  }

  // Live site before the first picks: explain what's coming instead of showing an empty feed.
  const launching = () => S.live && S.allSlips().length === 0;
  function launchPanel(compact) {
    const u = me();
    const primary = u && u.role === 'bettor' ? '<a class="btn btn-gold" href="#/post">Post your first slip</a>'
      : '<a class="btn btn-gold" href="' + (u ? '#/become-bettor' : '#/signup?role=bettor') + '">Become a founding bettor</a>';
    const step = (n, t, d) => '<div class="launch-step"><span class="launch-n">' + n + '</span><div><div style="font-weight:600">' + t + '</div><div class="muted" style="font-size:13px;line-height:1.45">' + d + '</div></div></div>';
    return '<section class="panel launch' + (compact ? ' compact' : '') + '"><div class="launch-tag">Now launching</div>' +
      '<h2 class="display launch-h">The first picks are on the way</h2>' +
      '<p class="launch-p">Chalk &amp; Gold is brand new. Our founding bettors are joining now, and every slip they post starts a public record from day one.</p>' +
      (compact ? '' : '<div class="launch-steps">' + step(1, 'Posted before the game', 'Live bets are labeled LIVE.') + step(2, 'Graded and final', 'Every result counts, wins and losses.') + step(3, 'Records you can trust', 'Win rate and profit, the same for everyone.') + '</div>') +
      (primary ? '<div class="launch-cta">' + primary + '</div>' : '') + '</section>';
  }
  // Phones and narrow screens: the same Top bettors list as a swipeable row under the games, so it isn't stuck at the bottom.
  function topBettorsStrip() {
    const list = S.bettors().slice().sort((a, b) => b.month.units - a.month.units).slice(0, 8);
    if (!list.length) return '';
    return '<section class="top-strip" aria-label="Top bettors this month"><div class="gs-head"><span class="lab">Top bettors this month</span><a class="gold" style="font-weight:700" href="#/leaderboard">See all</a></div><div class="ts-row">' +
      list.map((b, i) => { const r = recordOf(b); return '<a class="ts-card" href="#/u/' + esc(b.handle) + '"><span class="ts-rank">' + (i + 1) + '</span>' + U.avatar(b, 44) + '<span class="ts-name">' + esc(b.handle) + (b.verified ? I.verified(13) : '') + '</span><span class="ts-meta">' + r.w + '–' + r.l + ' · ' + r.rate + '%</span></a>'; }).join('') + '</div></section>';
  }
  function topBettorsPanel() {
    const list = S.bettors().slice().sort((a, b) => b.month.units - a.month.units).slice(0, 4);
    return '<aside class="panel" style="display:flex;flex-direction:column;gap:12px"><h2 class="chalk" style="margin:0 0 4px;font-size:18px">Top bettors this month</h2>' +
      list.map((b) => { const r = recordOf(b); return '<div class="list-row">' + U.avatar(b, 40) + '<div class="grow">' + rowName(b, 14) + '<div class="muted" style="font-size:12px">' + r.rate + '% · ' + r.w + '–' + r.l + '</div></div><a href="#/u/' + esc(b.handle) + '" style="font-size:13px;font-weight:700;padding:12px 4px">View</a></div>'; }).join('') +
      (list.some((b) => b.month.w + b.month.l > 0) ? '' : '<p class="muted" style="margin:0;font-size:13px">No graded slips this month yet.</p>') +
      '<a class="btn btn-line btn-sm" href="#/leaderboard">Full leaderboard</a></aside>';
  }
  const foundingLeft = () => (S.foundingLeft ? S.foundingLeft() : 0);
  const foundingLine = () => { const n = foundingLeft(), lim = S.foundingLimit ? S.foundingLimit() : 25; return n > 0 ? '<div class="founding-left"><span aria-hidden="true">★</span> <b>' + n + ' of ' + lim + '</b> Founding Bettor spots left</div>' : ''; };
  function bettorPitch() {
    const u = me();
    if (u && u.role !== 'fan') return '';
    return '<aside class="panel" style="display:flex;flex-direction:column;gap:10px"><h2 class="display" style="margin:0;font-size:18px">Post your slips, get paid</h2><p class="muted" style="margin:0;font-size:14px;line-height:1.5">Set your own monthly price. You keep 80% of every subscription and your record is public.</p>' + foundingLine() + '<a class="btn btn-gold btn-sm" href="' + (u ? '#/become-bettor' : '#/signup?role=bettor') + '">Apply as a bettor</a></aside>';
  }

  // Home page: upcoming games strip, straight from our schedule (refreshes itself every 5 minutes).
  // One sport: its next 7 days. All sports: each sport's next 4 games, so busy sports don't crowd out the others.
  ui.upcoming = {};
  function upcomingFor(sport) {
    const c = ui.upcoming[sport];
    if (c && (c.loading || Date.now() - c.at < 300e3)) return c.list;
    ui.upcoming[sport] = { loading: true, list: c ? c.list : null };
    Promise.resolve(S.games ? (sport === 'all' ? S.games('', 7, 48, 4) : S.games(sport, 7, 24)) : []).then((list) => { ui.upcoming[sport] = { at: Date.now(), list: list || [] }; })
      .catch(() => { ui.upcoming[sport] = { at: Date.now(), list: [] }; })
      .then(() => { const p = parse().parts; if (!p.length || p[0] === 'discover') rerender(); });
    return ui.upcoming[sport].list;
  }
  function gameDay(t) {
    const d = new Date(t), now = new Date(), tom = new Date(); tom.setDate(now.getDate() + 1);
    const dayName = d.toDateString() === now.toDateString() ? 'Today' : d.toDateString() === tom.toDateString() ? 'Tomorrow' : d.toLocaleDateString('en-US', { weekday: 'short' });
    return dayName + ' · ' + U.clock(t);
  }
  function gamesStrip(sport) {
    const list = upcomingFor(sport);
    if (!list || !list.length) return '';
    const u = me(), bettor = u && u.role === 'bettor';
    return '<section class="games-strip" aria-label="Upcoming games"><div class="gs-head"><span class="lab">Upcoming games</span><span class="muted gs-hint">' + (bettor ? 'Tap a game to post a slip on it' : 'Start times update automatically') + '</span>' +
      '<span class="gs-nav"><button type="button" data-act="gs-nav" data-d="-1" aria-label="Earlier games">‹</button><button type="button" data-act="gs-nav" data-d="1" aria-label="Later games">›</button></span></div><div class="gs-row"><div class="gs-track">' +
      list.map((g) => '<button type="button" class="gs-card" data-act="gs-pick" data-id="' + esc(g.id) + '" data-sport="' + esc(g.sport) + '" aria-label="' + esc(g.away + ' at ' + g.home + ', ' + gameDay(g.startsAt)) + '">' +
        '<span class="gs-top">' + U.sportIcon(g.sport, 13) + esc(U.sport(g.sport).label) + '<span class="gs-when">' + esc(gameDay(g.startsAt)) + '</span></span>' +
        '<span class="gs-team">' + esc(g.away) + '</span><span class="gs-team"><span class="muted">@</span> ' + esc(g.home) + '</span>' +
        '<span class="gs-foot">' + (g.slips ? g.slips + (g.slips === 1 ? ' slip' : ' slips') + ' posted' : (bettor ? 'Be the first to post' : 'No slips yet')) + '</span></button>').join('') +
      '</div></div></section>';
  }

  // The games strip glides slowly to the left on its own, like a ticker, in a seamless loop.
  // People can drag, swipe or trackpad-scroll it either way (with a little momentum) or use the ‹ › arrows.
  // It pauses while hovered or touched and for a few seconds after, and doesn't glide for people who turn off motion.
  // Moved with transform (fractions of a pixel), so it stays smooth. State lives here, so it survives re-renders.
  const G = { x: 0, v: 0, drag: null, hold: 0, target: null, eatClick: false };
  (function glideGames() {
    const still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const SPEED = 0.03; // pixels per millisecond
    let last = 0;
    const rowOf = (e) => e.target.closest && e.target.closest('.gs-row[data-loop]');
    const holdFor = (ms) => { G.hold = performance.now() + ms; };
    document.addEventListener('pointerdown', (e) => {
      if (!rowOf(e) || (e.pointerType === 'mouse' && e.button !== 0)) return;
      G.drag = { x0: e.clientX, gx: G.x, moved: false, lx: e.clientX, lt: performance.now() }; G.v = 0; G.target = null; holdFor(3500);
    });
    window.addEventListener('pointermove', (e) => {
      const d = G.drag; if (!d) return;
      const dx = e.clientX - d.x0, now = performance.now();
      if (Math.abs(dx) > 6) d.moved = true;
      G.x = d.gx - dx;
      if (now > d.lt) { G.v = 0.8 * G.v + 0.2 * (-(e.clientX - d.lx) / (now - d.lt)); d.lx = e.clientX; d.lt = now; }
      document.querySelector('.gs-row')?.classList.toggle('dragging', d.moved);
    });
    const end = () => { if (!G.drag) return; G.eatClick = G.drag.moved; if (!G.drag.moved) G.v = 0; G.drag = null; holdFor(3500); document.querySelector('.gs-row')?.classList.remove('dragging'); };
    window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
    // A drag shouldn't count as tapping a game.
    document.addEventListener('click', (e) => { if (G.eatClick && e.target.closest && e.target.closest('.gs-row')) { e.stopPropagation(); e.preventDefault(); } G.eatClick = false; }, true);
    document.addEventListener('wheel', (e) => {
      if (!rowOf(e)) return;
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : (e.shiftKey ? e.deltaY : 0);
      if (!d) return;
      e.preventDefault(); G.x += d; G.v = 0; G.target = null; holdFor(3500);
    }, { passive: false });
    document.addEventListener('focusin', (e) => { if (e.target.closest && e.target.closest('.gs-row')) holdFor(5000); });
    function frame(t) {
      const row = document.querySelector('.gs-row'), track = row && row.querySelector('.gs-track');
      if (track) {
        if (!row.dataset.ready) {
          row.dataset.ready = '1';
          // Only loop when the games don't all fit; the copy makes the loop seamless.
          if (track.scrollWidth > row.clientWidth + 4) {
            Array.from(track.children).forEach((c) => { const k = c.cloneNode(true); k.setAttribute('aria-hidden', 'true'); k.tabIndex = -1; track.appendChild(k); });
            row.dataset.loop = '1'; row.closest('.games-strip').classList.add('looping');
          }
        }
        if (row.dataset.loop) {
          const n = track.children.length / 2, P = track.children[n].offsetLeft - track.children[0].offsetLeft; // one full loop
          const dt = last ? Math.min(t - last, 50) : 0;
          if (G.drag) { /* moved by pointermove */ }
          else if (G.target !== null) { const step = (G.target - G.x) * Math.min(1, dt * 0.006); G.x += step; if (Math.abs(G.target - G.x) < 0.3) { G.x = G.target; G.target = null; } }
          else if (Math.abs(G.v) > 0.005) { G.x += G.v * dt; G.v *= Math.pow(0.94, dt / 16); }
          else if (!still && t > G.hold && !row.matches(':hover')) G.x += dt * SPEED;
          if (P > 0 && (G.x >= P || G.x < 0)) { const w = Math.floor(G.x / P) * P; G.x -= w; if (G.target !== null) G.target -= w; if (G.drag) G.drag.gx -= w; }
          track.style.transform = 'translate3d(' + (-G.x).toFixed(2) + 'px,0,0)';
        }
      }
      last = t; requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  })();

  function viewFeed(tab) {
    if (tab) ui.feedTab = tab;
    const t = ui.feedTab;
    const u = me(); const subs = S.mySubs();
    const following = Object.keys(subs).filter((h) => S.isSubscribed(h));
    let slips = S.allSlips();
    if (ui.sport !== 'all') slips = slips.filter((s) => s.sport === ui.sport);
    let body = '';
    if (t === 'top') {
      const bs = S.bettors().filter((b) => ui.sport === 'all' || b.sports.indexOf(ui.sport) >= 0).map((b) => Object.assign(b, { r: recordOf(b) })).sort((a, b) => b.r.rate - a.r.rate);
      body = '<div class="grid-cards">' + bs.map(bettorCard).join('') + '</div>' + (bs.length ? '' : '<div class="empty">No bettors cover this sport yet.</div>');
    } else {
      if (t === 'following') {
        const mine = u && u.role === 'bettor' ? [u.username] : [];
        slips = slips.filter((s) => following.indexOf(s.bettor) >= 0 || mine.indexOf(s.bettor) >= 0 || follows(u, s.bettor));
      }
      body = feedItems(slips);
      if (!slips.length) {
        body = t === 'following'
          ? '<div class="panel empty">' + (u ? '<p style="margin:0">Slips from bettors you follow or subscribe to show up here. Follow is free.</p>' : '<p style="margin:0">Log in to see slips from the bettors you follow.</p>') + '<button class="btn btn-gold" data-act="feed-tab" data-v="discover">Discover bettors</button></div>'
          : (launching() && ui.sport === 'all' ? launchPanel() : '<div class="panel empty">No slips for this sport right now.</div>');
      }
    }
    const tabs = [['following', 'Following'], ['discover', 'Discover'], ['top', 'Top records']].map(([k, l]) => '<button type="button" class="pill' + (k === t ? '' : ' chalk') + '" aria-pressed="' + (k === t) + '" data-act="feed-tab" data-v="' + k + '">' + l + '</button>').join('');
    return shell(t === 'discover' && location.hash.indexOf('discover') >= 0 ? 'discover' : 'home', '<div class="page"><div class="cols"><main class="col-main r"><h1 class="sr">Home feed</h1><div class="pills">' + tabs + '</div>' + sportChips(ui.sport, 'sport') + gamesStrip(ui.sport) + topBettorsStrip() + body + '</main><div class="col-side">' + '<div class="side-top">' + topBettorsPanel() + '</div>' + bettorPitch() + '</div></div></div>');
  }

  function bettorCard(b) {
    const r = b.r || recordOf(b);
    return '<article class="card"><div class="card-head">' + U.avatar(b, 52) + '<div class="who"><div style="font-weight:700;font-size:18px">' + nameLink(b) + '</div><div class="muted" style="font-size:13px">' + b.sports.map((s) => esc(U.sport(s).label)).join(' · ') + '</div></div><div style="text-align:right"><div class="display gold" style="font-weight:700;font-size:20px">' + U.money(b.price) + '</div><div class="muted" style="font-size:12px">/month</div></div></div>' +
      '<p class="note" style="font-size:14px">' + esc(b.bio || 'New bettor.') + '</p>' +
      '<div class="stats"><div><div class="stat-n">' + r.w + '–' + r.l + '</div><div class="stat-l">Record</div></div><div><div class="stat-n">' + r.rate + '%</div><div class="stat-l">Win rate</div></div><div><div class="stat-n">' + U.short(b.subs) + '</div><div class="stat-l">Subscribers</div></div></div>' +
      '<a class="btn btn-line" href="#/u/' + esc(b.handle) + '">View slips</a></article>';
  }

  function viewLeaderboard() {
    const per = ui.lbPeriod;
    const rows = S.bettors().filter((b) => ui.lbSport === 'all' || b.sports.indexOf(ui.lbSport) >= 0).map((b) => {
      const src = per === 'month' ? b.month : per === 'd90' ? b.d90 : Object.assign({}, recordOf(b), { units: b.all.units });
      const rate = src.w + src.l ? Math.round(src.w / (src.w + src.l) * 100) : 0;
      return { b, w: src.w, l: src.l, units: src.units, rate };
    }).filter((x) => x.w + x.l > 0).sort((a, b) => b.rate - a.rate || b.units - a.units);
    const perBtns = [['month', 'This month'], ['d90', '90 days'], ['all', 'All time']].map(([k, l]) => '<button type="button" class="pill' + (k === per ? '' : ' chalk') + '" aria-pressed="' + (k === per) + '" data-act="lb-period" data-v="' + k + '">' + l + '</button>').join('');
    const label = (ui.lbSport === 'all' ? 'ALL' : U.sport(ui.lbSport).label.toUpperCase()) + ' · ' + (per === 'month' ? new Date().toLocaleDateString('en-US', { month: 'long' }).toUpperCase() : per === 'd90' ? 'LAST 90 DAYS' : 'ALL TIME');
    return shell('leaders', '<div class="page narrow r"><div class="page-head"><div><h1 class="title">Leaderboard</h1><div class="subtitle">Ranked by win rate, then profit in units. Moneyline, spread and over/under picks are graded automatically from final scores.</div></div></div>' +
      '<div style="display:flex;flex-direction:column;gap:14px;margin-bottom:20px">' + sportChips(ui.lbSport, 'lb-sport') + '<div class="pills">' + perBtns + '</div></div>' +
      '<div style="display:flex;justify-content:space-between;color:var(--muted);font-size:12px;font-weight:700;letter-spacing:.8px;margin:0 4px 10px"><span>TOP ' + esc(label) + '</span><span>WIN % · PROFIT</span></div>' +
      '<div style="display:flex;flex-direction:column;gap:10px">' + (rows.length ? rows.map((x, i) => '<a class="lb-row' + (i === 0 ? ' top1' : '') + '" href="#/u/' + esc(x.b.handle) + '"><span class="lb-rank">' + (i + 1) + '</span>' + U.avatar(x.b, 44) + '<div style="flex:1;min-width:0">' + rowName(x.b, 16) + '<div class="muted" style="font-size:13px">' + x.w + '–' + x.l + (per === 'month' ? ' this month' : per === 'd90' ? ' in 90 days' : ' all time') + '</div></div><div style="text-align:right"><div class="display gold" style="font-weight:700;font-size:20px">' + x.rate + '%</div><div style="font-size:13px;color:' + (x.units >= 0 ? 'var(--won)' : 'var(--lost)') + '">' + (x.units >= 0 ? '+' : '') + x.units.toFixed(1) + 'u</div></div></a>').join('') : (launching() && ui.lbSport === 'all' ? launchPanel(true) : '<div class="panel empty">No graded slips for this sport yet.</div>')) + '</div></div>');
  }

  function viewProfile(handle, tab) {
    const b = S.bettor(handle);
    if (!b) return shell('', '<div class="page slim"><div class="panel empty"><h1 class="title">Bettor not found</h1><a class="btn btn-gold" href="#/discover">Discover bettors</a></div></div>');
    tab = tab || 'slips';
    const owner = isOwner(b.handle), subbed = S.isSubscribed(b.handle);
    const r = recordOf(b);
    const u = me();
    const myAcct = owner ? u : null;
    let cta;
    if (owner) {
      cta = '<a class="btn btn-gold btn-lg btn-block" href="#/post">Post a slip</a><div style="display:flex;gap:8px;width:100%"><a class="btn btn-line btn-sm" style="flex:1" href="#/settings/profile">Edit profile</a><a class="btn btn-line btn-sm" style="flex:1" href="#/settings/price">' + U.money(b.price) + '/mo · Change</a></div>' +
        (myAcct.verify !== 'verified' ? '<div class="banner warn" style="text-align:left;margin-top:6px">' + I.shield(18) + '<div>' + (myAcct.verify === 'pending' ? 'Your ID is being checked. Free slips only until then.' : 'Verify your ID to charge subscribers. You can post free slips now. <a href="#/verify">Verify ID</a>') + '</div></div>' : '');
    } else if (!b.verified) {
      cta = '<div class="banner" style="text-align:left">' + I.shield(18) + '<div>This bettor is still verifying their ID. Their free slips are open to everyone.</div></div>';
    } else if (subbed) {
      const rec = S.mySubs()[b.handle];
      cta = '<a class="btn btn-line btn-lg btn-block" href="#/u/' + esc(b.handle) + '/chat">Open chat room</a><div class="muted" style="font-size:12px">' + (rec.status === 'active' ? (rec.trial ? 'Free week · first charge ' : 'Subscribed · renews ') + U.day(rec.renews) : 'Canceled · access until ' + U.day(rec.renews)) + ' · <a href="#/subscriptions">Manage</a></div>';
    } else {
      cta = '<a class="btn btn-gold btn-lg btn-block glow" href="#/u/' + esc(b.handle) + '/subscribe">Subscribe · ' + U.money(b.price) + '/month</a><div class="muted" style="font-size:12px">Cancel anytime</div>';    }
    if (!owner && !subbed) cta += followRow(b, u);
    const aside = '<aside class="panel profile-card">' +
      '<div style="position:relative">' + U.avatar(b, 96) + (owner ? '<a href="#/settings/profile" aria-label="Edit profile" style="position:absolute;right:-4px;bottom:-4px;width:36px;height:36px;border-radius:18px;border:3px solid var(--panel);background:var(--gold);color:#000;display:flex;align-items:center;justify-content:center">' + I.plus(16) + '</a>' : '') + '</div>' +
      '<h1>' + esc(b.handle) + (b.verified ? I.verified(22) : '') + '</h1>' +
      (b.founding ? '<div class="founding big" title="' + esc(foundingTitle(b)) + '"><span aria-hidden="true">★</span> Founding Bettor #' + b.founding + '</div>' : '') +
      '<div class="pills" style="justify-content:center">' + (b.sports.length ? b.sports.map((s) => '<span style="display:inline-flex;align-items:center;gap:5px;padding:5px 10px;border-radius:999px;border:1px solid var(--gold);font-size:13px;font-weight:600">' + U.sportIcon(s, 14) + esc(U.sport(s).label) + '</span>').join('') : '<span class="muted" style="font-size:13px">No sports picked yet</span>') + '</div>' +
      '<p class="bio">' + esc(b.bio || (owner ? 'Add a short bio so fans know what you bet on.' : '')) + '</p>' +
      '<div class="stats four" style="margin-top:12px"><div><div class="stat-n">' + r.w + '–' + r.l + '</div><div class="stat-l">Record</div></div><div><div class="stat-n">' + r.rate + '%</div><div class="stat-l">Win rate</div></div><div><div class="stat-n">' + U.short(b.subs) + '</div><div class="stat-l">Subscribers</div></div><div><div class="stat-n">' + U.short(b.followers || 0) + '</div><div class="stat-l">Followers</div></div></div>' +
      profitRow(b) + liveSplit(b) +
      '<div style="margin-top:12px;width:100%;display:flex;flex-direction:column;gap:8px;align-items:center">' + cta + '</div>' +
      (!owner ? '<button class="link-btn" data-act="report" data-kind="profile" data-target="' + esc(b.handle) + '" data-handle="' + esc(b.handle) + '">Report profile</button>' : '') +
      '</aside>';
    const tabs = [['slips', 'Slips'], ['results', 'Results'], ['about', 'About']].map(([k, l]) => '<a href="#/u/' + esc(b.handle) + (k === 'slips' ? '' : '/' + k) + '"' + (k === tab ? ' aria-current="page"' : '') + '>' + l + '</a>').join('') +
      '<a href="#/u/' + esc(b.handle) + '/chat">Chat<span class="live-dot" aria-label="Live now"></span></a>';
    const mine = S.allSlips().filter((s) => s.bettor === b.handle);
    let content = '';
    if (tab === 'slips') {
      const upcoming = mine.filter((s) => s.result === 'pending');
      const done = mine.filter((s) => s.result !== 'pending');
      content = (upcoming.length ? '<h2 class="lab" style="margin:8px 0 0">Upcoming</h2>' + upcoming.map((s) => canSee(s) ? slipCard(s) : lockedRow(s, b)).join('') : '') +
        '<h2 class="lab" style="margin:8px 0 0">Recent</h2>' + (done.length ? done.slice(0, 6).map(slipCard).join('') : '<div class="panel empty">No graded slips yet.</div>');
    } else if (tab === 'results') {
      const done = mine.filter((s) => s.result !== 'pending');
      content = '<div class="panel"><div class="scroll-x"><table class="tbl"><thead><tr><th>Date</th><th>Bet</th><th>Odds</th><th>Stake</th><th>Result</th></tr></thead><tbody>' +
        (done.length ? done.map((s) => '<tr><td>' + U.day(s.startsAt) + '</td><td>' + esc(U.sport(s.sport).label) + ' · ' + esc(s.legs.map((l) => l.pick).join(', ')) + '</td><td>' + esc(U.slipOdds(s)) + '</td><td>' + U.money(s.stake) + '</td><td>' + resultBadge(s.result) + (s.late ? ' <span class="badge late">Not counted</span>' : '') + '</td></tr>').join('') : '<tr><td colspan="5" class="muted">No graded slips yet.</td></tr>') +
        '</tbody></table></div><p class="muted" style="font-size:13px;margin:12px 0 0">Full record: ' + r.w + ' won, ' + r.l + ' lost, ' + r.p + ' push. Slips subscribers paid for unlock here for everyone once the game is over, win or lose.' + (lateCount(b) ? ' ' + lateCount(b) + (lateCount(b) > 1 ? ' slips were' : ' slip was') + ' added after the game (marked “Not counted”) and left out of the record.' : '') + '</p></div>';
    } else {
      content = '<div class="panel" style="display:flex;flex-direction:column;gap:12px">' +
        '<div class="kv"><span class="k">On Chalk &amp; Gold since</span><span>' + U.dayYear(new Date(b.joined + 'T12:00:00').getTime()) + '</span></div>' +
        '<div class="kv"><span class="k">Sports</span><span>' + (b.sports.map((s) => esc(U.sport(s).label)).join(', ') || '—') + '</span></div>' +
        '<div class="kv"><span class="k">Monthly price</span><span>' + U.money(b.price) + '</span></div>' +
        '<div class="kv"><span class="k">ID verified</span><span>' + (b.verified ? 'Yes' : 'Not yet') + '</span></div>' +
        '<div class="kv"><span class="k">Profit this month</span><span>' + (b.month.units >= 0 ? '+' : '') + b.month.units.toFixed(1) + ' units</span></div>' +
        '<div class="kv"><span class="k">Profit all time</span><span>' + (b.all.units >= 0 ? '+' : '') + b.all.units.toFixed(1) + ' units</span></div>' +
        (b.removed ? '<div class="kv"><span class="k">Slips removed for breaking rules</span><span>' + b.removed + '</span></div>' : '') +
        (b.ungraded ? '<div class="kv"><span class="k">Ungraded slips</span><span title="Games over a day ago that the bettor hasn’t marked yet">' + b.ungraded + '</span></div>' : '') +
        '<div class="rule"></div><p class="muted" style="margin:0;font-size:13px;line-height:1.5">Moneyline, spread and over/under picks are graded automatically from the final score; other picks are graded by the bettor. Every result counts toward the public record, grades are final, and bettors can’t delete a slip. If Chalk &amp; Gold removes a slip for breaking the rules, a graded result still counts. Profit is in flat units: every slip counts as 1 unit risked. ROI is profit divided by units risked. Paid slips unlock for everyone after the game.</p></div>';
    }
    return shell('', '<div class="page"><div class="cols">' + aside + '<main class="col-main"><nav class="tabs" aria-label="Profile sections">' + tabs + '</nav>' + content + '</main></div></div>');
  }

  function lockedRow(s, b) {
    return '<div class="row-card">' + I.lock(20, '#9AA3AE') + '<div style="flex:1;min-width:0"><div class="t">' + esc(U.sport(s.sport).label + ' ' + kindLabel(s).toLowerCase()) + ' · ' + esc(U.slipOdds(s)) + '</div><div class="s">' + esc(U.rel(s.postedAt)) + ' · ' + esc(U.startText(s)) + ' · Subscribers only' + linkedBadge(s) + '</div></div>' + (b.verified ? '<a href="#/u/' + esc(b.handle) + '/subscribe" style="font-size:14px;font-weight:700;padding:12px 4px">Unlock</a>' : '') + '</div>';
  }

  function viewBecomeBettor() {
    const u = me();
    if (u.role === 'bettor') return shell('', '<div class="page slim"><div class="panel empty"><h1 class="title">You’re already set</h1><p style="margin:0">Your account is a bettor account.</p><a class="btn btn-gold" href="#/post">Post a slip</a></div></div>');
    const point = (t, d) => '<li style="display:flex;gap:12px;align-items:flex-start"><span class="gold" aria-hidden="true" style="font-weight:700">✓</span><div><div style="font-weight:600">' + t + '</div><div class="muted" style="font-size:14px;line-height:1.5">' + d + '</div></div></li>';
    return shell('', '<div class="page slim r"><div class="panel" style="display:flex;flex-direction:column;gap:18px">' +
      '<div><h1 class="title" style="margin:0 0 6px">Become a bettor</h1><p class="muted" style="margin:0">Post your slips, build a public record and get paid by subscribers.</p></div>' +
      (foundingLeft() > 0 ? '<div class="founding-offer"><div class="founding big"><span aria-hidden="true">★</span> Founding Bettor</div><div><b>Only ' + foundingLeft() + ' of ' + (S.foundingLimit ? S.foundingLimit() : 25) + ' spots left.</b> The first bettors get a permanent, numbered gold badge on their profile and every slip.</div></div>' : '') +
      '<ul style="list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:14px">' +
      point('Set your own monthly price', 'You keep 80% of every subscription.') +
      point('Your record is public', 'Every graded slip counts toward your win rate. Free picks are open to everyone.') +
      point('Verify your ID to get paid', 'Post free picks right away. Before you charge subscribers, you verify your ID and our team approves you.') +
      point('Nothing else changes', u.role === 'admin' ? 'Same login, and you keep the admin panel and every admin tool.' : 'Same login, and you keep following the bettors you follow now.') +
      '</ul>' +
      '<label class="check-row terms-row"><input type="checkbox" id="bb-t"><span>I’m old enough to bet in my state, and I agree to the <a href="#/legal/terms" target="_blank">Terms of Use</a> and <a href="#/legal/community" target="_blank">Community Rules</a>, including the rules for bettors.</span></label>' +
      '<div id="bb-err" class="hint bad" role="alert"></div>' +
      '<button class="btn btn-gold btn-block" data-act="become-bettor">Switch to a bettor account</button>' +
      '<a class="btn btn-quiet btn-block" href="#/">Not now</a>' +
      '</div></div>');
  }
  function needLogin(back) { return '<div class="page slim"><div class="panel empty"><h1 class="title">Log in first</h1><p style="margin:0">You need a free account for this.</p><div style="display:flex;gap:8px"><a class="btn btn-gold" href="#/signup?next=' + encodeURIComponent(back) + '">Sign up free</a><a class="btn btn-line" href="#/login?next=' + encodeURIComponent(back) + '">Log in</a></div></div></div>'; }

  function viewSubscribe(handle) {
    const b = S.bettor(handle); if (!b) return viewProfile(handle);
    const u = me();
    const back = '<a href="#/u/' + esc(b.handle) + '" style="color:var(--muted);font-size:14px;font-weight:600">← Back to ' + esc(b.handle) + '</a>';
    if (!u) return shell('', needLogin('#/u/' + b.handle + '/subscribe'));
    if (isOwner(b.handle)) { go('#/u/' + b.handle); return ''; }
    if (!b.verified) return shell('', '<div class="page slim"><div class="panel empty"><h1 class="title">Not open yet</h1><p style="margin:0">' + esc(b.handle) + ' needs to verify their ID before they can take subscribers.</p>' + back + '</div></div>');
    if (u.verify !== 'verified') {
      const st = ST.byCode(u.state);
      return shell('', '<div class="page slim r"><div style="margin-bottom:24px">' + back + '</div><div class="panel" style="display:flex;flex-direction:column;gap:14px;align-items:center;text-align:center;padding:32px">' + I.shield(40) + '<h1 class="title" style="font-size:28px">Verify your ID to subscribe</h1><p class="note">Before you pay, a quick ID check confirms you live in ' + esc(st ? st.name : 'your state') + ' and meet its ' + (st ? st.age : 21) + '+ age rule. It takes about two minutes and you only do it once.</p>' + (u.verify === 'pending' ? '<p class="muted" style="margin:0">Your ID is being reviewed.</p>' : '<a class="btn btn-gold btn-lg" href="#/verify?next=' + encodeURIComponent('#/u/' + b.handle + '/subscribe') + '">Verify my ID</a>') + '</div></div>');
    }
    const r = recordOf(b);
    if (S.isSubscribed(b.handle) && S.mySubs()[b.handle].status === 'active') {
      return shell('', '<div class="page slim r"><div class="panel" style="display:flex;flex-direction:column;gap:14px;align-items:center;text-align:center;padding:36px">' + U.avatar(b, 72) + '<h1 class="title">You’re in.</h1><p class="note">Every ' + esc(b.handle) + ' slip is unlocked for you. You’ll get an alert when a new one drops.</p><div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center"><a class="btn btn-gold" href="#/u/' + esc(b.handle) + '">See the slips</a><a class="btn btn-line" href="#/u/' + esc(b.handle) + '/chat">Join the chat</a></div></div></div>');
    }
    const trial = u.refTrial || 0, renew = Date.now() + (trial || 30) * 24 * 3600e3;
    const perks = ['Every slip ' + b.handle + ' posts, the moment it’s posted', 'Notes on why each pick was made', 'Alerts when a new slip drops', b.handle + '’s subscriber chat room', 'Cancel anytime'];
    return shell('', '<div class="page narrow"><div style="margin-bottom:24px">' + back + '</div><div class="cols r">' +
      '<section style="flex:1 1 380px;display:flex;flex-direction:column;gap:20px"><div class="list-row">' + U.avatar(b, 64) + '<div><h1 class="title" style="font-size:28px">Subscribe to ' + esc(b.handle) + '</h1><div class="subtitle" style="margin-top:4px">' + r.w + '–' + r.l + ' record · ' + r.rate + '% win rate</div></div></div>' +
      '<h2 style="margin:8px 0 0;font-size:16px">What you get</h2><div style="display:flex;flex-direction:column;gap:14px;font-size:15px;color:var(--ink-2)">' + perks.map((p) => '<div class="list-row" style="gap:10px"><span class="gold">' + I.check(18) + '</span>' + esc(p) + '</div>').join('') + '</div></section>' +
      '<section class="panel" style="flex:1 1 340px;display:flex;flex-direction:column;gap:12px">' +
      (trial ? '<div class="banner" style="font-size:14px">' + I.star(18) + '<div><b>Your first ' + trial + ' days are free</b>' + (u.referredBy ? ' (invited by ' + esc(u.referredBy) + ')' : '') + '. Cancel before ' + U.day(renew) + ' and you pay nothing.</div></div>' : '') +
      '<div class="kv"><span class="k">Monthly subscription</span><span>' + U.money(b.price, true) + '</span></div><div class="kv"><span class="k">' + (trial ? 'First charge' : 'Renews') + '</span><span>' + U.dayYear(renew) + '</span></div><div class="rule gold"></div><div class="kv total"><span>Due today</span><span>' + U.money(trial ? 0 : b.price, true) + '</span></div>' +
      '<button class="btn btn-gold btn-lg" data-act="pay" data-h="' + esc(b.handle) + '">' + (trial ? 'Start free week' : 'Pay ' + U.money(b.price, true) + ' &amp; subscribe') + '</button>' +
      (trial ? '<p class="fine" style="margin:0">After ' + trial + ' days you’re charged ' + U.money(b.price, true) + ' every month until you cancel. We email you before the free week ends.</p>' : '') +
      '<p class="fine">Before paying, we check which state your device is in so that state’s age rule applies. Demo: no card is charged. In the live site, payment is handled securely by [Payment Provider] and Chalk &amp; Gold never sees your card. For entertainment only, not betting advice. ' + AGE_LINE + '</p></section></div></div>');
  }

  // Follow (free) and, for followers only, the bell: an email when this bettor posts a free pick. Optional,
  // since we're a website and can't send phone notifications yet.
  function follows(u, h) { return !!u && ((u.follows || []).indexOf(h) >= 0 || (u.notifyFree || []).indexOf(h) >= 0); }
  function bellOn(u, h) { return !!u && (u.notifyFree || []).indexOf(h) >= 0 && !u.alertsOff; }
  function followRow(b, u) {
    const f = follows(u, b.handle), bell = bellOn(u, b.handle);
    return '<div class="follow-row"><button type="button" class="btn ' + (f ? 'btn-line' : 'btn-quiet') + ' follow-btn" aria-pressed="' + f + '" data-act="follow" data-h="' + esc(b.handle) + '">' + (f ? I.check(16) + ' Following' : I.plus(16) + ' Follow · free') + '</button>' +
      (f ? '<button type="button" class="bell-btn' + (bell ? ' on' : '') + '" aria-pressed="' + bell + '" aria-label="' + (bell ? 'Email alerts on. Tap to turn off' : 'Get an email when ' + esc(b.handle) + ' posts a free pick') + '" title="' + (bell ? 'Email alerts on' : 'Email alerts off') + '" data-act="notify-free" data-h="' + esc(b.handle) + '">' + I.bell(20) + '</button>' : '') + '</div>' +
      '<div class="muted" style="font-size:12px">' + (!f ? 'Follow to see ' + esc(b.handle) + '’s free picks in your Following feed.' : bell ? 'You get an email when ' + esc(b.handle) + ' posts a free pick. Tap the bell to stop.' : 'Tap the bell to get an email when ' + esc(b.handle) + ' posts a free pick.') + '</div>';
  }
  function freeAlertList(u) {
    const list = (u.follows || []).concat(u.notifyFree || []).filter((h, i, a) => a.indexOf(h) === i && S.bettor(h) && !S.isSubscribed(h));
    if (!list.length) return '';
    return '<section class="panel alert-panel"><div><div style="font-weight:700">Following</div><div class="muted" style="font-size:13px">Bettors you follow for free. Turn on the switch to get an email when they post a free pick.</div></div>' +
      list.map((h) => '<div class="alert-row small"><a href="#/u/' + esc(h) + '" style="display:flex;align-items:center;gap:10px;font-weight:600;flex:1;min-width:0">' + U.avatar(S.bettor(h), 32) + esc(h) + '</a><button type="button" class="btn btn-quiet btn-sm" data-act="follow" data-h="' + esc(h) + '">Unfollow</button>' + alertSwitch(bellOn(u, h), 'notify-free', h, 'Free-pick emails from ' + h) + '</div>').join('') + '</section>';
  }

  // New-slip email alerts: one switch for all, plus a per-bettor switch on each subscription card.
  function alertSwitch(on, act, h, label) {
    return '<button type="button" class="switch" role="switch" aria-checked="' + on + '" aria-label="' + esc(label) + '" data-act="' + act + '"' + (h ? ' data-h="' + esc(h) + '"' : '') + '><span class="switch-knob"></span></button>';
  }
  function alertPanel(u) {
    const on = !u.alertsOff;
    const unconfirmed = API.on() && u.emailVerified === false;
    return '<section class="panel alert-panel"><div class="alert-row"><div><div style="font-weight:700">Email me when they post</div><div class="muted" style="font-size:13px">' +
      (on ? 'You get an email at ' + esc(u.email || 'your email') + ' when a bettor you subscribe to posts, or a bettor you follow posts a free pick (with their bell on). Slips posted close together come in one email.' : 'New-slip emails are off.') + '</div></div>' +
      alertSwitch(on, 'alerts-all', '', 'Email me when bettors I subscribe to post') + '</div>' +
      (on && unconfirmed ? '<div class="banner" style="font-size:13px">Confirm your email first. Alerts only go to confirmed addresses. <button class="btn btn-line btn-sm" data-act="resend-confirm">Send the link again</button></div>' : '') + '</section>';
  }
  // Phone notifications (web push): the same alerts as the emails, on this device. Live site only.
  ui.push = { on: false, checked: false };
  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = () => navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  function pushState() {
    if (!S.live || !S.pushKey) return 'demo';
    if (isIOS() && !installed()) return 'ios-install';
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'nosupport';
    if (Notification.permission === 'denied') return 'denied';
    return ui.push.on ? 'on' : 'off';
  }
  function phonePanel(u) {
    const st = pushState();
    if (st === 'demo' || u.alertsOff) return '';
    const msg = {
      'ios-install': 'On iPhone, add ChalknGold to your Home Screen first: tap Share, then <b>Add to Home Screen</b>. Open ChalknGold from the Home Screen and turn this on there.',
      nosupport: 'This browser can’t show notifications. Try Chrome, Edge, Firefox or Safari.',
      denied: 'Notifications are blocked for this site. Allow them in your browser or phone settings, then come back.',
      on: 'On for this device. You get a notification when they post, along with the email.',
      off: 'Get a notification on this phone or computer when they post, along with the email.'
    }[st];
    const btn = st === 'on' ? '<button type="button" class="btn btn-quiet btn-sm" data-act="push-off">Turn off</button>'
      : st === 'off' ? '<button type="button" class="btn btn-gold btn-sm" data-act="push-on">Turn on</button>' : '';
    const others = (u.pushDevices || 0) - (st === 'on' ? 1 : 0);
    return '<section class="panel alert-panel"><div class="alert-row"><div><div style="font-weight:700">Phone notifications</div><div class="muted" style="font-size:13px">' + msg +
      (others > 0 ? ' Also on ' + others + ' other device' + (others > 1 ? 's' : '') + '.' : '') + '</div></div>' + btn + '</div></section>';
  }
  const b64 = (s) => { const p = '='.repeat((4 - s.length % 4) % 4), raw = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
  async function pushReg() { return navigator.serviceWorker.register('/sw.js'); }
  async function pushCheck() {
    if (!S.live || !('serviceWorker' in navigator) || !('PushManager' in window)) return;
    try { const reg = await pushReg(); const sub = await reg.pushManager.getSubscription(); const on = !!sub && Notification.permission === 'granted';
      const was = ui.push.on; ui.push = { on, checked: true };
      if (sub && on && me()) S.pushSave(sub.toJSON()).catch(() => {}); // keep the server's copy fresh (keys can rotate)
      if (was !== on) rerender(); } catch (e) { /* no service worker (private window etc.) */ }
  }
  async function pushOn() {
    if (pushState() !== 'off' || ui.push.busy) { rerender(); return; }
    ui.push.busy = true; U.toast('Turning on notifications…');
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { U.toast(perm === 'denied' ? 'Notifications are blocked. Allow them in settings to turn this on.' : 'No problem. Turn it on anytime.'); rerender(); return; }
      const reg = await pushReg(); await navigator.serviceWorker.ready;
      const key = await S.pushKey();
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await Promise.race([reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) }),
        new Promise((r, j) => setTimeout(() => j(new Error('Your browser’s notification service didn’t answer. Try again in a minute.')), 20000))]);
      await S.pushSave(sub.toJSON());
      ui.push.on = true; U.toast('Phone notifications are on for this device.'); rerender();
    } catch (e) { U.toast('Couldn’t turn on notifications here. ' + (e && e.message ? e.message : '')); rerender(); }
    finally { ui.push.busy = false; }
  }
  async function pushOff() {
    try { const reg = await pushReg(); const sub = await reg.pushManager.getSubscription();
      if (sub) { await S.pushOff(sub.endpoint).catch(() => {}); await sub.unsubscribe(); }
      ui.push.on = false; U.toast('Phone notifications are off for this device.'); rerender();
    } catch (e) { U.toast('Couldn’t turn that off. Try again.'); }
  }
  function alertRow(u, h) {
    if (u.alertsOff) return '';
    const on = (u.alertMute || []).indexOf(h) < 0;
    return '<div class="alert-row small"><span style="font-size:14px;color:var(--ink-2)">Email me when ' + esc(h) + ' posts</span>' + alertSwitch(on, 'alerts-one', h, 'Email me when ' + h + ' posts') + '</div>';
  }

  // A fan's own profile: who they subscribe to and who they follow. Tap a count to switch lists.
  function viewMe(tab) {
    const u = me();
    if (!u) return shell('me', needLogin('#/me'));
    if (u.role === 'bettor') { go('#/u/' + u.username); return ''; }
    tab = tab === 'following' ? 'following' : 'subs';
    const subbed = Object.keys(S.mySubs()).filter((h) => S.isSubscribed(h) && S.bettor(h));
    const followed = (u.follows || []).concat(u.notifyFree || []).filter((h, i, a) => a.indexOf(h) === i && S.bettor(h) && subbed.indexOf(h) < 0);
    const row = (h) => {
      const b = S.bettor(h), r = recordOf(b), sub = S.mySubs()[h];
      const right = tab === 'subs'
        ? '<span class="badge outline">' + (sub && sub.status === 'active' ? (sub.trial ? 'Free until ' : 'Renews ') + esc(U.day(sub.renews)) : 'Until ' + esc(U.day(sub.renews))) + '</span>'
        : '<button type="button" class="bell-btn sm' + (bellOn(u, h) ? ' on' : '') + '" aria-pressed="' + bellOn(u, h) + '" aria-label="Email alerts for ' + esc(h) + '" data-act="notify-free" data-h="' + esc(h) + '">' + I.bell(16) + '</button><button type="button" class="btn btn-quiet btn-sm" data-act="follow" data-h="' + esc(h) + '">Unfollow</button>';
      return '<div class="me-row"><a href="#/u/' + esc(h) + '" class="me-who">' + U.avatar(b, 44) + '<span style="min-width:0"><span style="display:block;font-weight:700">' + esc(h) + (b.verified ? I.verified(16) : '') + '</span><span class="muted" style="font-size:13px">' + r.w + '–' + r.l + ' · ' + r.rate + '% · ' + esc(b.sports.map((x) => U.sport(x).label).join(', ') || 'No sports yet') + '</span></span></a><div class="me-act">' + right + '</div></div>';
    };
    const list = tab === 'subs' ? subbed : followed;
    const empty = tab === 'subs'
      ? '<div class="panel empty"><p style="margin:0">You’re not subscribed to anyone yet.</p><a class="btn btn-gold" href="#/discover">Discover bettors</a></div>'
      : '<div class="panel empty"><p style="margin:0">You’re not following anyone yet. Following is free: you see their free picks in your feed.</p><a class="btn btn-gold" href="#/discover">Find bettors to follow</a></div>';
    const stat = (k, n, l) => '<a href="#/me' + (k === 'subs' ? '' : '/following') + '"' + (k === tab ? ' aria-current="page"' : '') + '><span class="stat-n">' + n + '</span><span class="stat-l">' + l + '</span></a>';
    return shell('me', '<div class="page slim r"><div class="me-head">' + U.userAvatar(u.username, 72) + '<div><h1 class="title" style="font-size:28px;margin:0">' + esc(u.username) + '</h1><div class="muted" style="font-size:14px">Fan' + (u.verify === 'verified' ? ' · ID verified' : '') + (u.created ? ' · joined ' + esc(new Date(u.created).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })) : '') + '</div></div></div>' +
      '<nav class="me-stats" aria-label="My lists">' + stat('subs', subbed.length, 'Subscribed') + stat('following', followed.length, 'Following') + '</nav>' +
      '<div style="display:flex;flex-direction:column;gap:10px;margin-top:16px">' + (list.length ? list.map(row).join('') : empty) + '</div>' +
      (tab === 'subs' && subbed.length ? '<a href="#/subscriptions" style="display:inline-block;margin-top:14px;font-weight:600;font-size:14px">Manage subscriptions &amp; billing →</a>' : '') +
      (tab === 'following' && list.length ? '<p class="muted" style="font-size:13px;margin:14px 0 0">Tap a bell to get an email when that bettor posts a free pick.</p>' : '') + '</div>');
  }

  function viewSubscriptions() {
    const u = me();
    if (!u) return shell('subs', needLogin('#/subscriptions'));
    const subs = S.mySubs();
    const handles = Object.keys(subs).filter((h) => S.bettor(h));
    let total = 0, n = 0;
    handles.forEach((h) => { if (subs[h].status === 'active') { total += subs[h].price; n++; } });
    const cards = handles.map((h) => {
      const b = S.bettor(h), rec = subs[h], r = recordOf(b);
      const active = rec.status === 'active';
      const expired = !active && rec.renews <= Date.now();
      const notice = active && rec.newPrice ? '<div class="banner" style="font-size:13px">' + esc(h) + (rec.newPriceDrop ? ' lowered their price to ' : ' changed their price to ') + U.money(rec.newPrice) + '/month starting ' + U.day(rec.newPriceFrom) + '.' + (S.state.priceNotices[h] && S.state.priceNotices[h].message ? ' “' + esc(S.state.priceNotices[h].message) + '”' : '') + '</div>' : '';
      return '<article class="card" style="padding:20px;gap:16px"><div class="card-head">' + U.avatar(b, 52) + '<div class="who"><div style="font-weight:700;font-size:18px">' + esc(b.handle) + '</div><div class="muted" style="font-size:13px">' + b.sports.map((s) => esc(U.sport(s).label)).join(' · ') + ' · ' + r.rate + '% win rate</div></div><div style="text-align:right"><div class="display gold" style="font-weight:700;font-size:20px">' + U.money(rec.price) + '</div><div class="muted" style="font-size:12px">/month</div></div></div>' + notice +
        (active || !expired ? alertRow(u, h) : '') +
        (active ? '<div style="color:var(--ink-2);font-size:14px">' + (rec.trial ? 'Free week · first charge ' : 'Renews ') + U.day(rec.renews) + '</div><div style="display:flex;gap:8px"><a class="btn btn-line btn-sm" style="flex:1" href="#/u/' + esc(h) + '">View slips</a><button class="btn btn-quiet btn-sm" style="flex:1" data-act="ask-cancel" data-h="' + esc(h) + '">Unsubscribe</button></div>'
          : '<div style="color:var(--lost);font-size:14px;font-weight:600">' + (expired ? 'Ended ' + U.day(rec.renews) : 'Canceled · access until ' + U.day(rec.renews)) + '</div><button class="btn btn-gold btn-sm" data-act="resub" data-h="' + esc(h) + '">Resubscribe</button>') + '</article>';
    }).join('');
    let creator = '';
    if (u.role === 'bettor') {
      const b = S.bettor(u.username);
      const fakeSubs = b.subs || 0;
      const gross = fakeSubs * b.price;
      creator = '<section class="panel" style="display:flex;flex-direction:column;gap:14px;margin-bottom:28px"><div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;align-items:center"><h2 class="display" style="margin:0;font-size:22px">Your subscribers</h2><div style="display:flex;gap:8px"><a class="btn btn-line btn-sm" href="#/settings/price">Change price</a><a class="btn btn-line btn-sm" href="#/settings/payouts">Payouts</a><a class="btn btn-line btn-sm" href="#/invite">Invite friends</a></div></div>' +
        '<div class="stats"><div><div class="stat-n">' + fakeSubs.toLocaleString() + '</div><div class="stat-l">Subscribers</div></div><div><div class="stat-n">' + U.money(b.price) + '</div><div class="stat-l">Price / month</div></div><div><div class="stat-n">' + U.money(gross * 0.8) + '</div><div class="stat-l">You keep / month</div></div></div>' +
        '<p class="muted" style="margin:0;font-size:13px">You keep 80% of each subscription. Payouts go to your bank automatically once real payments are on' + (u.verify !== 'verified' ? '; <a href="#/verify">verify your ID</a> first' : '') + '.</p></section>';
    }
    const anyAccess = handles.some((h) => subs[h].status === 'active' || subs[h].renews > Date.now());
    return shell('subs', '<div class="page narrow r">' + creator + '<div class="page-head"><div><h1 class="title">Subscriptions</h1><div class="subtitle">' + n + ' active · ' + U.money(total) + '/month</div></div><div style="display:flex;gap:8px;flex-wrap:wrap">' + (API.on() && u.role !== 'bettor' ? '<button class="btn btn-line btn-sm" data-act="portal">Manage billing</button>' : '') + '<a class="btn btn-line btn-sm" href="#/discover">Find more bettors</a></div></div>' +
      (anyAccess || freeAlertList(u) ? alertPanel(u) + phonePanel(u) : '') + freeAlertList(u) +
      (handles.length ? '<div class="grid-cards">' + cards + '</div>' : '<div class="panel empty"><p style="margin:0">You’re not subscribed to anyone yet.</p><a class="btn btn-gold" href="#/discover">Discover bettors</a></div>') + '</div>');
  }

  // ---------- chat ----------
  // Two rooms per bettor: General (anyone logged in can read and talk) and Subscribers (locked, with the pinned play).
  function viewChat(handle, which) {
    const b = S.bettor(handle); if (!b) return viewProfile(handle);
    const u = me(); const owner = isOwner(b.handle); const subMember = owner || S.isSubscribed(b.handle) || isAdmin();
    const general = which === 'general' || (which !== 'subs' && !subMember);
    const member = general ? !!u : subMember, room = general ? 'general' : 'subs';
    const rooms = [];
    if (u && u.role === 'bettor') rooms.push(S.bettor(u.username));
    Object.keys(S.mySubs()).filter((h) => S.isSubscribed(h)).forEach((h) => { const x = S.bettor(h); if (x && rooms.indexOf(x) < 0) rooms.push(x); });
    if (!rooms.some((x) => x.handle === b.handle)) rooms.push(b);
    const roomList = '<aside class="rooms"><div class="lab" style="padding:4px 8px">Rooms</div>' + rooms.map((x) => '<a href="#/u/' + esc(x.handle) + '/chat"' + (x.handle === b.handle ? ' aria-current="page"' : '') + '>' + U.avatar(x, 36) + '<span style="flex:1;font-weight:600;font-size:14px">' + (isOwner(x.handle) ? 'Your room' : esc(x.handle)) + '</span></a>').join('') + '</aside>';
    const pin = S.pin(b.handle);
    const pinBase = 'pin:' + b.handle + ':' + (pin ? pin.at : '');
    const reactBtn = (k, label, base) => { const key = pinBase + ':' + k; const on = S.reacted(key); const emo = { fire: '🔥', money: '💰', tail: '🎯' }[k]; return '<button class="react" aria-pressed="' + on + '" aria-label="' + label + ', ' + (base + (on ? 1 : 0)) + '" title="' + label + '" data-act="react" data-key="' + esc(key) + '"' + (member ? '' : ' disabled') + '><span class="react-emo">' + emo + '</span>' + (k === 'tail' ? ' Tailing' : '') + ' ' + (base + (on ? 1 : 0)) + '</button>'; };
    const extras = ((S.state.pinEmojis || {})[pinBase] || []).map((e) => { const key = pinBase + ':e:' + e; const on = S.reacted(key); return '<button class="react" aria-pressed="' + on + '" aria-label="' + e + ', ' + (on ? 1 : 0) + '" data-act="pin-react" data-key="' + esc(key) + '" data-base="' + esc(pinBase) + '" data-v="' + e + '"' + (member ? '' : ' disabled') + '><span class="react-emo">' + e + '</span> ' + (on ? 1 : 0) + '</button>'; }).join('');
    const addReact = member ? '<span class="react-add"><button class="react" data-act="pin-emoji-toggle" aria-label="Add a reaction" aria-expanded="false" aria-controls="pin-emoji-panel">➕ <span class="react-emo">😀</span></button>' + emojiPanel('pin-emoji-panel', 'pin-emoji-add', pinBase) + '</span>' : '';
    const pinned = pin && !general ? '<section class="pinned" aria-label="Pinned message"><div class="lab2">' + I.pin(14) + ' Pinned · ' + esc(b.handle) + ' · ' + U.clock(pin.at) + '</div><div style="font-size:16px;line-height:1.5;overflow-wrap:anywhere">' + esc(pin.text) + '</div><div class="reacts">' + reactBtn('fire', 'Fire', pin.reacts.fire) + reactBtn('money', 'Money', pin.reacts.money) + reactBtn('tail', 'Tailing', pin.reacts.tail) + extras + addReact + '</div></section>' : '';
    const msgs = S.messages(b.handle, room).map((m) => {
      const host = m.user === b.handle;
      const who = S.bettor(m.user);
      return '<div class="msg">' + (who ? U.avatar(who, 34) : U.userAvatar(m.user, 34)) + '<div style="min-width:0"><div class="who' + (host ? ' host' : '') + '">' + esc(m.user) + (host ? ' · Bettor' : '') + '<span style="font-weight:400;color:var(--muted)">' + U.clock(m.at) + '</span>' + (!host && member && !owner && !(u && m.user === u.username) ? '<button class="tiny" data-act="report" data-kind="message" data-target="' + esc(m.id) + '" data-handle="' + esc(b.handle) + '" data-user="' + esc(m.user) + '">Report</button>' : '') + ((owner || isAdmin()) && !host && !String(m.id).startsWith('tmp') ? '<button class="tiny" data-act="msg-remove" data-id="' + esc(m.id) + '" data-h="' + esc(b.handle) + '" data-user="' + esc(m.user) + '">Remove</button>' : '') + '</div><div class="bubble' + (host ? ' host' : '') + '">' + esc(m.text) + '</div></div></div>';
    }).join('');
    const composer = member
      ? '<div class="composer">' + emojiPanel() + '<form data-form="chat" data-h="' + esc(b.handle) + '" data-room="' + room + '"><button type="button" class="emoji-btn" data-act="emoji-toggle" aria-label="Add emoji" aria-expanded="false" aria-controls="emoji-panel">😀</button><label class="sr" for="chat-in">Message</label><input id="chat-in" type="text" maxlength="400" autocomplete="off" placeholder="' + (general ? 'Message General chat' : owner ? 'Message your subscribers' : 'Message subscribers') + '"><button class="send" aria-label="Send">' + I.send(20) + '</button></form>' + (owner && !general ? '<label class="check-row" style="min-height:32px;font-size:13px"><input type="checkbox" id="chat-pin">Pin this message at the top for everyone</label>' : '') + '<div id="chat-err" class="hint bad" role="alert"></div></div>'
      : general ? '<div class="composer"><a class="btn btn-gold btn-block" href="#/login?next=' + encodeURIComponent('#/u/' + b.handle + '/chat/general') + '">Log in to chat</a></div>' : '';
    const lock = member || general ? '' : '<div class="lock-over"><div class="lock-box">' + I.lock(28, '#D4AF37') + '<h2 class="display" style="margin:0;font-size:22px">Subscribers only</h2><p class="muted" style="margin:0;line-height:1.5">Subscribers chat with ' + esc(b.handle) + ', see pinned plays and react with the crew.</p>' + (b.verified ? '<a class="btn btn-gold btn-block glow" href="#/u/' + esc(b.handle) + '/subscribe">Subscribe · ' + U.money(b.price) + '/month</a>' : '') + '<a class="btn btn-line btn-block" href="#/u/' + esc(b.handle) + '/chat/general">Go to General chat (free)</a></div></div>';
    const tonight = S.allSlips().filter((s) => s.bettor === b.handle && s.result === 'pending')[0];
    const r = recordOf(b);
    const side = '<aside class="chat-side">' + (tonight ? '<div class="panel" style="padding:16px;display:flex;flex-direction:column;gap:10px"><div class="lab">' + esc(b.handle) + '’s next slip</div><div class="muted" style="font-size:13px">' + esc(U.sport(tonight.sport).label + ' · ' + kindLabel(tonight)) + ' · <span class="gold" style="font-weight:700">' + esc(U.slipOdds(tonight)) + '</span></div>' + (canSee(tonight) ? '<div style="display:flex;flex-direction:column;gap:6px;font-size:14px">' + tonight.legs.map((l) => '<div>' + esc(l.pick) + '</div>').join('') + '</div>' : '<div class="muted" style="font-size:13px">Picks unlock for everyone after the game.</div>') + '</div>' : '') +
      '<div class="stats" style="background:var(--panel)"><div><div class="stat-n">' + r.w + '–' + r.l + '</div><div class="stat-l">Record</div></div><div><div class="stat-n">' + r.rate + '%</div><div class="stat-l">Win rate</div></div><div><div class="stat-n">' + U.short(b.subs) + '</div><div class="stat-l">Subs</div></div></div></aside>';
    const online = (window.CNG_SEED.ONLINE[b.handle] || 1);
    const main = '<main class="chat"><div class="chat-head">' + U.avatar(b, 42) + '<div style="flex:1;min-width:0"><h1 style="margin:0;font-size:17px;font-weight:700">' + (owner ? 'Your Room' : esc(b.handle) + '’s Room') + '</h1><div class="muted" style="font-size:13px">' + (general ? 'General chat · open to everyone' : U.short(b.subs) + ' subscribers') + ' · ' + online + ' online</div></div><span class="badge outline" style="border-color:var(--gold);color:var(--gold)">' + (owner ? 'You own this room' : subMember ? 'Subscribed' : 'Not subscribed') + '</span></div>' +
      '<nav class="room-tabs" aria-label="Chat rooms"><a href="#/u/' + esc(b.handle) + '/chat/general"' + (general ? ' aria-current="page"' : '') + '>' + I.chat(15) + ' General</a><a href="#/u/' + esc(b.handle) + '/chat/subs"' + (!general ? ' aria-current="page"' : '') + '>' + (subMember ? I.star(15) : I.lock(15, 'currentColor')) + ' Subscribers</a></nav>' +
      pinned + '<div class="msgs' + (member ? '' : ' blurred') + '" id="msgs"><div class="spacer"></div>' + msgs + '</div>' + composer + lock + '</main>';
    return shell('', '<div class="page" style="max-width:1280px"><div class="chat-wrap">' + roomList + main + side + '</div></div>');
  }

  // ---------- auth ----------
  // A full-screen logo intro the first time per visit (phone and desktop), then it fades into the normal page.
  // Desktop: the logo floats slowly to the left into its place on the login page while the black fades away
  // and the login form fades in. Phones just fade (CSS).
  function slideSplash() {
    const el = document.querySelector('.auth-splash');
    if (!el || el.classList.contains('gone') || !matchMedia('(min-width: 761px)').matches) return;
    const from = el.querySelector('.logo'), to = document.querySelector('.auth-hero .logo'), inner = el.querySelector('.auth-splash-in');
    if (!from || !to) { el.classList.add('gone'); return; }
    const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
    const k = b.width / a.width;
    inner.style.setProperty('--dx', (b.left + b.width / 2 - (a.left + a.width / 2)) + 'px');
    inner.style.setProperty('--dy', (b.top + b.height / 2 - (a.top + a.height / 2)) + 'px');
    inner.style.setProperty('--k', k);
    // Stop the entrance animation first and let the browser settle, so the move below glides instead of jumping.
    inner.style.animation = 'none'; void inner.offsetWidth;
    document.documentElement.classList.add('cng-floating');
    el.classList.add('slide');
    // When the logo has landed, swap in the page's own logo and remove the intro.
    setTimeout(() => { document.documentElement.classList.remove('cng-floating'); el.remove(); }, 2900);
  }
  function splashOnce() {
    let seen = ui.splashSeen;
    try { seen = seen || sessionStorage.getItem('cng.splash') === '1'; } catch (e) { /* storage blocked */ }
    const still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (seen || still) return '';
    ui.splashSeen = true;
    try { sessionStorage.setItem('cng.splash', '1'); } catch (e) { /* storage blocked */ }
    setTimeout(slideSplash, 2300);
    return '<div class="auth-splash" data-act="splash-skip" aria-hidden="true"><div class="auth-splash-in">' + U.logo() + '<div class="est">EST. 2026</div></div></div>';
  }
  function authLayout(formHtml) {
    return splashOnce() + '<div class="auth"><section class="auth-hero r"><a href="#/" aria-label="Chalk N Gold home">' + U.logo() + '</a><div class="est">EST. 2026</div><p>Follow the bettors who actually win. Real slips, real records, every sport.</p></section><div class="auth-form">' + formHtml + '</div></div>';
  }
  function inviteRef() { try { const r = JSON.parse(localStorage.getItem('cng.ref') || 'null'); return r && Date.now() - r.at < 30 * 864e5 ? r.h : ''; } catch (e) { return ''; } }
  function viewSignup(params) {
    if (params.role) ui.signup.role = params.role;
    const bettor = ui.signup.role === 'bettor';
    const form = '<form data-form="signup" novalidate class="r"><h1 class="title" style="font-size:28px">Create your account</h1>' +
      (inviteRef() && !bettor ? '<div class="banner" style="font-size:14px">' + I.star(18) + '<div><b>' + esc((S.bettor(inviteRef()) || {}).handle || inviteRef()) + '</b> invited you. Your first subscription is free for 7 days.</div></div>' : '') +
      '<div class="seg" role="group" aria-label="Account type"><button type="button" aria-pressed="' + !bettor + '" data-act="role" data-v="fan">I’m a fan</button><button type="button" aria-pressed="' + bettor + '" data-act="role" data-v="bettor">I’m a bettor</button></div>' +
      '<div class="field"><label class="lab" for="su-u">Username</label><div class="input-prefix" id="su-u-box">@<input class="input" id="su-u" name="username" autocomplete="username" maxlength="20" data-input="su-u" value="' + esc(ui.signup.u || '') + '"></div><div class="hint" id="su-u-msg" aria-live="polite"></div><div class="rules" id="su-rules"></div><button type="button" class="link-btn" style="align-self:flex-start;padding:4px 0;min-height:0;color:var(--gold)" data-act="name-rules">See all username rules</button></div>' +
      '<div class="field"><label class="lab" for="su-e">Email</label><input class="input" id="su-e" type="email" name="email" autocomplete="email" data-input="su-e" value="' + esc(ui.signup.e || '') + '"></div>' +
      '<div class="field"><label class="lab" for="su-p">Password</label><div class="pw-wrap"><input class="input" id="su-p" type="password" name="password" autocomplete="new-password" data-input="su-p"><button type="button" class="pw-eye" data-act="peek" aria-label="Show password" aria-pressed="false">Show</button></div><div class="hint" id="su-p-msg">8+ with a letter and number</div></div>' +
      '<div class="field"><label class="lab" for="su-s">State you live in</label><select class="input" id="su-s" data-input="su-s"><option value="">Choose your state</option>' + ST.STATES.map((x) => '<option value="' + x.code + '"' + (ui.signup.s === x.code ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('') + '</select><div class="hint" id="su-s-msg"></div></div>' +
      '<div class="field"><label class="lab" for="su-d">Birthday</label><input class="input" id="su-d" type="date" name="birthday" data-input="su-d" value="' + esc(ui.signup.d || '') + '"><div class="hint" id="su-d-msg">Choose your state first</div></div>' +
      '<div class="banner">' + I.shield(18) + '<div>' + (bettor ? 'Bettors verify their ID (driver’s license or state ID) before charging subscribers. You can post free slips right away.' : 'Browsing is free. Before you subscribe, you’ll verify your ID once to confirm your age and state.') + '</div></div>' +
      '<label class="check-row terms-row"><input type="checkbox" id="su-t" data-input="su-t"' + (ui.signup.t ? ' checked' : '') + '><span>I’m old enough to join from my state, and I agree to the <a href="#/legal/terms" target="_blank">Terms of Use</a> (including arbitration), <a href="#/legal/privacy" target="_blank">Privacy Policy</a> and <a href="#/legal/community" target="_blank">Community Rules</a>.</span></label>' +
      '<div class="hint bad" id="su-err" role="alert"></div>' +
      '<button class="btn btn-gold btn-lg" id="su-go" disabled>' + (bettor ? 'Create bettor account' : 'Create account') + '</button>' +
      '<div class="or">OR</div><div class="seg"><button type="button" data-act="social" data-v="Apple">Apple</button><button type="button" data-act="social" data-v="Google">Google</button></div>' +
      '<p style="text-align:center;margin:0;font-size:14px" class="muted">Have an account? <a href="#/login' + (params.next ? '?next=' + encodeURIComponent(params.next) : '') + '">Log in</a></p>' +
      '<p style="text-align:center;margin:0;font-size:14px" class="muted">Just browsing? <a href="#/discover">See the bettors first</a></p>' +
      '<p class="fine">' + AGE_LINE + ' We use your state’s legal sports betting age. For entertainment, not betting advice. Gambling problem? Call 1-800-GAMBLER.</p></form>';
    return authLayout(form);
  }
  function signupCheck() {
    const g = (id) => document.getElementById(id);
    if (!g('su-u')) return;
    const u = g('su-u').value.trim(), p = g('su-p').value, d = g('su-d').value, st = g('su-s').value;
    ui.signup.u = u; ui.signup.d = d; ui.signup.e = g('su-e').value; ui.signup.s = st;
    const state = ST.byCode(st), need = ST.minAge(st);
    g('su-s-msg').textContent = !state ? '' : (state.status === 'none' ? 'Sports betting isn’t legal in ' + state.name + ' yet. You can still follow bettors and read their slips. ' : state.status === 'retail' ? 'In ' + state.name + ', sports betting is in person only. ' : '') + 'Minimum age here: ' + need + '.';
    const cu = M.checkUsername(u, S.nameTaken), cp = M.checkPassword(p, u), age = M.ageFrom(d);
    g('su-u-msg').textContent = cu.msg; g('su-u-msg').className = 'hint ' + (u ? (cu.ok ? 'ok' : 'bad') : '');
    g('su-u-box').classList.toggle('bad', !!u && !cu.ok);
    g('su-rules').innerHTML = cu.rules.map((r) => '<span style="color:' + (!u ? 'var(--muted)' : r.pass ? 'var(--gold)' : 'var(--lost)') + '">' + (!u ? '•' : r.pass ? '✓' : '✗') + ' ' + esc(r.text) + '</span>').join('');
    g('su-p-msg').textContent = cp.msg; g('su-p-msg').className = 'hint ' + (p ? (cp.ok ? 'ok' : 'bad') : '');
    const ageOk = !!state && age >= need;
    g('su-d-msg').textContent = !state ? 'Choose your state first' : !d ? 'Must be ' + need + '+ in ' + state.name : ageOk ? '✓ ' + need + '+' : 'You must be ' + need + '+ to join from ' + state.name;
    g('su-d-msg').className = 'hint ' + (state && d ? (ageOk ? 'ok' : 'bad') : '');
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(g('su-e').value);
    ui.signup.t = g('su-t').checked;
    g('su-go').disabled = !(cu.ok && cp.ok && ageOk && emailOk && ui.signup.t);
  }
  function viewForgot() {
    return authLayout('<form data-form="forgot" class="r"><h1 class="title" style="font-size:28px">Reset your password</h1><p class="muted" style="margin:0">Enter the email on your account. We’ll send a link to choose a new password. It works for 1 hour.</p>' +
      '<div class="field"><label class="lab" for="fg-e">Email</label><input class="input" id="fg-e" type="email" autocomplete="email" required></div>' +
      '<div class="hint" id="fg-msg" role="status"></div><button class="btn btn-gold btn-lg">Send reset link</button>' +
      '<p style="text-align:center;margin:0;font-size:14px" class="muted"><a href="#/login">Back to log in</a></p></form>');
  }
  function viewReset(params) {
    return authLayout('<form data-form="reset" class="r" data-token="' + esc(params.token || '') + '"><h1 class="title" style="font-size:28px">Choose a new password</h1>' +
      '<div class="field"><label class="lab" for="rs-p">New password</label><div class="pw-wrap"><input class="input" id="rs-p" type="password" autocomplete="new-password" required><button type="button" class="pw-eye" data-act="peek" aria-label="Show password" aria-pressed="false">Show</button></div><div class="hint">8+ characters with a letter and a number</div></div>' +
      '<div class="hint bad" id="rs-err" role="alert"></div><button class="btn btn-gold btn-lg">Save password</button></form>');
  }
  function codeForm(r, next) {
    return '<form data-form="login-code" class="r" data-ticket="' + esc(r.ticket) + '" data-next="' + esc(next || '') + '"><h1 class="title" style="font-size:28px">Check your email</h1>' +
      '<p class="muted" style="margin:0">We sent a 6-digit code to <b style="color:var(--ink)">' + esc(r.email) + '</b>. It works for 10 minutes.</p>' +
      '<div class="field"><label class="lab" for="lc-code">Login code</label><input class="input code-input" id="lc-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123456" required></div>' +
      '<div class="hint bad" id="lc-err" role="alert"></div><button class="btn btn-gold btn-lg">Log in</button>' +
      '<p class="muted" style="font-size:13px;margin:0">No email? Check spam, or <button type="button" class="link-btn" style="color:var(--gold)" data-act="login-again">log in again</button> for a new code.</p></form>';
  }
  // Security: two-step login (a code by email after the password).
  function viewSecurity() {
    const u = me(); if (!u) return shell('', needLogin('#/settings/security'));
    const on = !!u.twoFactor, pays = u.role === 'bettor' || isAdmin();
    return shell('', '<div class="page slim r"><div class="page-head"><div><h1 class="title">Security</h1><div class="subtitle">Keep your account safe.</div></div></div>' +
      '<section class="panel" style="display:flex;flex-direction:column;gap:12px"><div class="alert-row"><div><div style="font-weight:700">Two-step login</div><div class="muted" style="font-size:13px">' +
      (on ? 'On. When you log in, we email a 6-digit code to ' + esc(u.email) + ' and you type it in after your password.' : 'Off. Turn it on and logging in needs your password plus a code we email you, so a stolen password isn’t enough.') + '</div></div>' +
      '<button type="button" class="switch" role="switch" aria-checked="' + on + '" aria-label="Two-step login" data-act="2fa-toggle"><span class="switch-knob"></span></button></div>' +
      (!on && pays ? '<div class="banner warn" style="font-size:13px">' + I.shield(18) + '<div>' + (isAdmin() ? 'You run the site. Turn this on.' : 'You get paid through Chalk &amp; Gold. We strongly recommend turning this on.') + '</div></div>' : '') +
      '</section></div>');
  }

  function viewLogin(params) {
    const form = '<form data-form="login" class="r" data-next="' + esc(params.next || '') + '"><h1 class="title" style="font-size:28px">Welcome back</h1>' +
      '<div class="field"><label class="lab" for="li-u">Username or email</label><input class="input" id="li-u" autocomplete="username" required></div>' +
      '<div class="field"><label class="lab" for="li-p">Password</label><div class="pw-wrap"><input class="input" id="li-p" type="password" autocomplete="current-password" required><button type="button" class="pw-eye" data-act="peek" aria-label="Show password" aria-pressed="false">Show</button></div></div>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px"><label class="check-row"><input type="checkbox" checked>Keep me logged in</label><button type="button" class="link-btn" style="color:var(--gold)" data-act="forgot">Forgot password?</button></div>' +
      '<div class="hint bad" id="li-err" role="alert"></div><button class="btn btn-gold btn-lg">Log in</button>' +
      '<div class="or">OR</div><button type="button" class="btn btn-line" data-act="social" data-v="Apple">Continue with Apple</button><button type="button" class="btn btn-line" data-act="social" data-v="Google">Continue with Google</button>' +
      '<p style="text-align:center;margin:0;font-size:14px" class="muted">New to Chalk &amp; Gold? <a href="#/signup' + (params.next ? '?next=' + encodeURIComponent(params.next) : '') + '">Create an account</a></p>' +
      (S.live ? '</form>' : '<div class="demo-box"><b class="gold">Demo accounts</b> (password <code>chalk2026</code>)<br><button type="button" data-act="demo-login" data-v="demo_fan">demo_fan</button> a fan subscribed to 2 bettors<br><button type="button" data-act="demo-login" data-v="LockKing">LockKing</button> a verified bettor<br><button type="button" data-act="demo-login" data-v="admin">admin</button> the admin panel</div></form>');
    return authLayout(form);
  }

  // ---------- bettor tools ----------
  function bettorOnly(back) {
    const u = me();
    if (!u) return shell('', needLogin(back));
    if (u.role !== 'bettor') return shell('', '<div class="page slim"><div class="panel empty"><h1 class="title">For bettors</h1><p style="margin:0">This page is for bettor accounts.</p><a class="btn btn-gold" href="#/">Back home</a></div></div>');
    return null;
  }

  // Upcoming games from our schedule, per sport, cached for 10 minutes.
  ui.games = {};
  // Live mode lists games in progress instead (refreshed every minute, since live windows close).
  function gamesFor(sport, live) {
    const key = sport + (live ? ':live' : ''), c = ui.games[key];
    if (c && (c.loading || Date.now() - c.at < (live ? 60e3 : 600e3))) return c.list;
    ui.games[key] = { loading: true, list: c ? c.list : null };
    Promise.resolve(S.games ? S.games(sport, 0, 0, 0, !!live) : []).then((list) => { ui.games[key] = { at: Date.now(), list: list || [] }; })
      .catch(() => { ui.games[key] = { at: Date.now(), list: [] }; })
      .then(() => { if (parse().parts[0] === 'post') rerender(); });
    return ui.games[sport].list;
  }
  const gameWhen = (t) => new Date(t).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) + ' · ' + U.clock(t);
  function gameSelect(p, l, i, list) {
    const days = {};
    list.forEach((g) => { const d = new Date(g.startsAt).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }); (days[d] || (days[d] = [])).push(g); });
    const g = list.find((x) => x.id === l.gameId);
    const when = g && g.live ? '<div class="leg-when"><span class="lv-dot"></span> Started ' + esc(U.dur(Date.now() - g.startsAt)) + ' ago · live bets close in ' + esc(U.dur(g.liveUntil - Date.now())) + '</div>'
      : g ? '<div class="leg-when">' + I.check(12) + ' ' + esc(U.startVerb(g.sport) + ' ' + gameWhen(g.startsAt)) + ' <span class="muted">(from the schedule)</span></div>'
      : l.gameId === 'none' ? '<div class="leg-when muted">Enter the start time above.</div>' : '';
    return '<label class="lab" for="lg' + i + '">' + (p.legs.length > 1 ? 'Game for pick ' + (i + 1) : 'Game') + '</label><select class="input leg-game-select" id="lg' + i + '" data-input="leg-game" data-i="' + i + '">' +
      '<option value=""' + (!l.gameId ? ' selected' : '') + '>Choose the game…</option>' +
      (p.live ? '<optgroup label="In progress">' + list.map((g) => '<option value="' + esc(g.id) + '"' + (l.gameId === g.id ? ' selected' : '') + '>' + esc(g.away + ' @ ' + g.home + ' · started ' + U.dur(Date.now() - g.startsAt) + ' ago') + '</option>').join('') + '</optgroup>'
        : Object.entries(days).map(([d, gs]) => '<optgroup label="' + esc(d) + '">' + gs.map((g) => '<option value="' + esc(g.id) + '"' + (l.gameId === g.id ? ' selected' : '') + '>' + esc(g.away + ' @ ' + g.home + ' · ' + new Date(g.startsAt).toLocaleDateString('en-US', { weekday: 'short' }) + ' ' + U.clock(g.startsAt)) + '</option>').join('') + '</optgroup>').join('')) +
      (p.live ? '' : '<option value="none"' + (l.gameId === 'none' ? ' selected' : '') + '>Game not listed (enter the time)</option>') + '</select>' + when;
  }

  // Menu picks (moneyline / spread / over-under on a scheduled game) are graded by the computer from the final score.
  // Must match server/src/grading.js buildPick.
  const isHalfPt = (n) => Number.isFinite(n) && Math.abs(n * 2 - Math.round(n * 2)) < 1e-9;
  function menuPick(l, g) {
    if (!g || !l.market || l.market === 'other') return null;
    const team = l.side === 'home' ? g.home : l.side === 'away' ? g.away : '';
    const n = parseFloat(String(l.line || '').replace('−', '-'));
    if (l.market === 'ml') return l.side === 'draw' ? (g.sport === 'soccer' ? { pick: 'Draw (' + g.away + ' @ ' + g.home + ')' } : { err: 'Draw is only a pick in soccer.' }) : team ? { pick: team + ' ML' } : { err: 'Choose the team for each moneyline pick.' };
    if (l.market === 'spread') return !team ? { err: 'Choose the team for each spread pick.' } : !isHalfPt(n) || Math.abs(n) > 60 ? { err: 'Spreads look like -3.5 or +7 (whole or half points).' } : { pick: team + ' ' + (n === 0 ? 'PK' : (n > 0 ? '+' : '') + n), line: n };
    if (l.market === 'total') return l.side !== 'over' && l.side !== 'under' ? { err: 'Choose Over or Under.' } : !isHalfPt(n) || n <= 0 || n > 400 ? { err: 'Totals look like 47.5 or 220 (whole or half points).' } : { pick: (l.side === 'over' ? 'Over ' : 'Under ') + n, line: n };
    return null;
  }
  // The picks area of one leg: a bet menu when the game is from the schedule, a text box otherwise ("Other bet").
  function legEditor(p, l, i, g) {
    const del = '<button type="button" class="icon-btn" style="border-radius:12px;width:44px;height:48px;flex:none" aria-label="Remove pick ' + (i + 1) + '" data-act="leg-del" data-i="' + i + '"' + (p.legs.length === 1 ? ' disabled' : '') + '>' + I.x(18) + '</button>';
    const odds = '<label class="sr" for="lo' + i + '">Odds ' + (i + 1) + '</label><input class="input leg-odds" id="lo' + i + '" placeholder="−110" maxlength="8" autocomplete="off" title="American odds like −110 or +150. Kalshi price? Type it like 62% or 62¢" data-input="leg" data-i="' + i + '" data-k="odds" value="' + esc(l.odds) + '">';
    const text = '<label class="sr" for="lp' + i + '">Pick ' + (i + 1) + '</label><input class="input" id="lp' + i + '" placeholder="' + (g ? 'e.g. Mahomes 2+ TDs' : 'e.g. Celtics −4.5') + '" maxlength="60" data-input="leg" data-i="' + i + '" data-k="pick" value="' + esc(l.pick) + '">';
    if (!g) return '<div class="leg-row">' + text + odds + del + '</div>';
    const m = l.market || 'ml';
    const sel = (k, opts, v, label) => '<label class="sr" for="l' + k + i + '">' + label + '</label><select class="input" id="l' + k + i + '" data-input="leg-sel" data-i="' + i + '" data-k="' + k + '">' + opts.map(([val, t]) => '<option value="' + val + '"' + (v === val ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select>';
    const teams = [['', 'Team…'], ['away', g.away], ['home', g.home]];
    const market = '<div class="leg-row one">' + sel('market', [['ml', 'Moneyline (who wins)'], ['spread', 'Spread'], ['total', 'Over / Under (total points)'], ['other', 'Other bet (player prop, etc.)']], m, 'Bet type for pick ' + (i + 1)) + '</div>';
    const line = (ph) => '<label class="sr" for="ll' + i + '">Line ' + (i + 1) + '</label><input class="input leg-line" id="ll' + i + '" placeholder="' + ph + '" maxlength="6" inputmode="decimal" data-input="leg" data-i="' + i + '" data-k="line" value="' + esc(l.line == null ? '' : l.line) + '">';
    let row;
    if (m === 'ml') row = sel('side', teams.concat(g.sport === 'soccer' ? [['draw', 'Draw']] : []), l.side || '', 'Team') + odds;
    else if (m === 'spread') row = sel('side', teams, l.side || '', 'Team') + line('−3.5') + odds;
    else if (m === 'total') row = sel('side', [['', 'Over/Under…'], ['over', 'Over'], ['under', 'Under']], l.side || '', 'Over or under') + line('47.5') + odds;
    else row = text + odds;
    const mp = menuPick(l, g);
    const note = m === 'other' ? '<div class="leg-when muted">You’ll grade this pick yourself after the game.</div>'
      : '<div class="leg-when" id="ln' + i + '">' + legNote(mp) + '</div>';
    return market + '<div class="leg-row' + (m === 'spread' || m === 'total' ? ' four' : '') + '">' + row + del + '</div>' + note;
  }
  const legNote = (mp) => I.check(12) + ' ' + (mp && mp.pick ? '<b>' + esc(mp.pick) + '</b> · ' : '') + 'graded automatically from the final score';
  const legGame = (p, l) => { const k = p.sport + (p.live ? ':live' : ''); const list = (ui.games[k] && ui.games[k].list) || []; return l.gameId && l.gameId !== 'none' ? list.find((g) => g.id === l.gameId) || null : null; };
  const legText = (p, l) => { const g = legGame(p, l); if (g && l.market !== 'other') { const mp = menuPick(l, g); return mp && mp.pick ? mp.pick : ''; } return l.pick.trim(); };

  // Slip reader: fills the form from the screenshot. Everything stays editable; the bettor checks it before posting.
  const blankLegs = (p) => p.legs.every((l) => !l.pick && !l.odds && !l.market);
  function readBox(p) {
    if (p.reading) return '<div class="read-box" role="status"><span class="read-spin" aria-hidden="true"></span> Reading your slip…</div>';
    if (p.read && p.read.error) return '<div class="read-box bad" role="alert"><span>' + esc(p.read.error) + '</span><button type="button" class="btn btn-quiet btn-sm" data-act="post-read">Try again</button></div>';
    if (p.read) return '<div class="read-box ok" role="status"><div><b class="gold">' + I.check(14) + ' Filled in from your screenshot' + (p.read.book ? ' (' + esc(p.read.book) + ')' : '') + '</b><br>Check every pick, the odds and the stake below. If anything is wrong, just fix it.</div>' +
      (p.read.notes && p.read.notes.length ? '<ul>' + p.read.notes.map((n) => '<li>' + esc(n) + '</li>').join('') + '</ul>' : '') + '<button type="button" class="btn btn-quiet btn-sm" data-act="post-read">Read it again</button></div>';
    return '<div class="read-box"><div><b style="color:var(--ink)">Skip the typing</b><br>We can read the slip and fill in the picks, odds and stake for you. You can change anything after.</div><button type="button" class="btn btn-gold btn-sm" data-act="post-read">Fill in from my screenshot</button></div>';
  }
  async function readPost() {
    const p = ui.post; if (!p || !p.photo || p.reading) return;
    p.reading = true; p.read = null; rerender();
    try {
      const pic = ui.postFile ? await U.shrinkImage(ui.postFile, 1600) : p.photo; // sharper copy for reading
      const r = await S.readSlip(pic, p.sport);
      if (ui.post !== p) return;
      if (r.sport) p.sport = r.sport;
      p.live = !p.late && !!r.live && !!U.LIVE_WINDOW[p.sport];
      if (r.stake) p.stake = r.stake;
      if (r.legs && r.legs.length) p.legs = r.legs.map((l) => ({ pick: l.pick || '', odds: l.odds || '', gameId: l.gameId || '', market: l.market || '', side: l.side || '', line: l.line == null ? '' : String(l.line) }));
      p.read = { notes: r.notes || [], book: r.book || '' };
    } catch (e) { p.read = { error: (e && e.message) || 'Couldn’t read this picture. Type the picks in.' }; }
    p.reading = false;
    if (ui.post === p) rerender();
  }

  function viewPost() {
    const block = bettorOnly('#/post'); if (block) return block;
    const u = me(); const verified = u.verify === 'verified';
    const p = ui.post || (ui.post = { sport: (S.bettor(u.username).sports[0] || 'nba'), legs: [{ pick: '', odds: '' }], stake: '', start: '', visibility: verified ? 'subs' : 'free', note: '', photo: '' });
    if (!isAdmin()) p.late = false;
    if (!verified || p.late) p.visibility = 'free';
    const free = p.visibility === 'free';
    const dec = p.legs.reduce((a, l) => a * (l.odds ? U.toDec(l.odds) : 1), 1);
    const filled = p.legs.filter((l) => legText(p, l) && l.odds).length;
    const liveOk = !!U.LIVE_WINDOW[p.sport];
    const glist = p.late || (p.live && !liveOk) ? [] : gamesFor(p.sport, p.live);
    const hasGames = !!(glist && glist.length);
    const needTime = !p.live && (!hasGames || p.legs.some((l) => l.gameId === 'none'));
    const gameHint = p.late ? 'Enter when the first game on the ticket started. Late adds aren’t linked to the schedule.' : p.live ? (!liveOk ? 'Live bets are only for team sports: NFL, college football, NBA, WNBA, college basketball, MLB, NHL and soccer.' : !glist ? 'Loading games in progress…' : !hasGames ? 'No ' + U.sport(p.sport).label + ' games are taking live bets right now. Live bets can be posted in the first part of a game.' : 'Choose the game in progress. Live bets close partway through the game so nobody can post once the result is basically known.')
      : !glist ? 'Loading games…' : !hasGames ? 'No upcoming ' + U.sport(p.sport).label + ' games on our schedule right now. Enter when the game starts.' : 'Choose the game below. Its start time fills in from the schedule, and fans see it’s verified.';
    const mode = (v, t, sub) => '<button type="button" class="option" aria-pressed="' + (!p.late && !!p.live === v) + '" data-act="post-live" data-v="' + (v ? '1' : '') + '"><span class="radio"><i></i></span><span><span class="t">' + t + '</span><br><span class="s">' + sub + '</span></span></button>';
    const opt = (v, t, s, dis) => '<button type="button" class="option" aria-pressed="' + (p.visibility === v) + '" data-act="post-vis" data-v="' + v + '"' + (dis ? ' disabled' : '') + '><span class="radio"><i></i></span><span><span class="t">' + t + '</span><br><span class="s">' + s + '</span></span></button>';
    const lateBtn = isAdmin() ? '<button type="button" class="option" aria-pressed="' + !!p.late + '" data-act="post-late"><span class="radio"><i></i></span><span><span class="t">Late add</span><br><span class="s">Game already over · not counted</span></span></button>' : '';
    const resOpt = (v, t) => '<button type="button" class="option" aria-pressed="' + ((p.result || 'pending') === v) + '" data-act="post-result" data-v="' + v + '"><span class="radio"><i></i></span><span><span class="t">' + t + '</span></span></button>';
    return shell('', '<div class="page slim r"><div class="page-head"><div><h1 class="title">' + (p.late ? 'Late add' : p.live ? 'Post a live bet' : 'Post a slip') + '</h1><div class="subtitle">' + (p.late ? 'For a bet on a game that already started or finished. It shows on your page with a “Posted after start” badge and never counts toward your record.' : p.live ? 'For bets you placed after the game started. Every result counts toward your record.' : 'Post before the game starts. Every result counts toward your record.') + '</div></div></div>' +
      '<form data-form="post" novalidate style="display:flex;flex-direction:column;gap:18px">' +
      '<div class="field"><span class="lab">When did you bet it?</span><div class="post-mode">' + mode(false, 'Before the game', 'A regular slip') + mode(true, '<span class="lv-dot"></span> Live bet', 'The game already started') + lateBtn + '</div></div>' +
      (p.late ? '<div class="banner late-rules"><div><b>Late add rules</b><br>Admin only · screenshot of the ticket required · shown to everyone with a “Posted after start” badge · not counted in your record, win rate, units or rankings · no alerts go out.</div></div>' : '') +
      (p.live ? '<div class="banner live-rules"><div><b>Live bet rules</b><br>Pick a game in progress · post in the first part of the game · odds no shorter than −' + U.LIVE_MAX_FAV + ' · a screenshot of your bet is required · subscribers get an alert right away.</div></div>' : '') +
      '<label class="upload' + ((p.live || p.late) && !p.photo ? ' need' : '') + '">' + (p.photo ? '<img src="' + esc(p.photo) + '" alt="Your slip photo"><span>Slip photo added · tap to retake</span>' : I.camera(28) + '<span><b style="color:var(--ink)">' + (p.late ? 'Add the screenshot of your ticket' : p.live ? 'Add a screenshot of your live bet' : 'Add a photo of your slip') + '</b><br>' + (p.late ? 'Required: it’s the proof' : p.live ? 'Required: it shows the time and the odds you got' : 'Screenshot or picture from your sportsbook (optional)') + '</span>') + '<input type="file" accept="image/*" data-input="post-photo" aria-label="Slip photo"></label>' +
      (p.photo && S.canReadSlip && S.canReadSlip() ? readBox(p) : '') +
      '<div class="form-grid"><div class="field"><label class="lab" for="ps-sport">Sport</label><select class="input" id="ps-sport" data-input="post-field" data-k="sport">' + U.SPORTS.map((s) => '<option value="' + s.id + '"' + (s.id === p.sport ? ' selected' : '') + '>' + esc(s.label) + '</option>').join('') + '</select></div>' +
      (needTime ? '<div class="field"><label class="lab" for="ps-start">' + (p.late ? 'Game started' : hasGames ? 'Start time for the game not listed' : 'Game starts') + '</label><input class="input" id="ps-start" type="datetime-local" data-input="post-field" data-k="start" value="' + esc(p.start) + '"></div>' : '<div></div>') + '</div>' +
      '<div class="hint" style="margin-top:-8px">' + esc(gameHint) + '</div>' +
      '<div class="field"><span class="lab">Picks</span><div class="hint" style="margin:-2px 0 4px">Moneyline, spread and over/under picks are graded automatically from the final score. Use “Other bet” for player props; you grade those yourself.</div><div class="legs-edit">' + p.legs.map((l, i) => '<div class="leg-block">' + (hasGames ? gameSelect(p, l, i, glist) : '') + legEditor(p, l, i, hasGames ? legGame(p, l) : null) + '</div>').join('') + '</div>' +
      '<button type="button" class="btn btn-quiet btn-sm" style="align-self:flex-start" data-act="leg-add"' + (p.legs.length >= 12 ? ' disabled' : '') + '>' + I.plus(14) + ' Add a pick</button>' +
      '<div class="hint" id="ps-odds">' + (filled ? esc((p.legs.length > 1 ? p.legs.length + '-leg parlay' : 'Straight bet') + ' · ' + U.toAm(dec)) : 'American odds like −110 or +150' + (p.live ? ' · live picks no shorter than −' + U.LIVE_MAX_FAV : '')) + '</div></div>' +
      '<div class="field"><label class="lab" for="ps-stake">Stake ($)</label><input class="input" id="ps-stake" inputmode="decimal" placeholder="50" data-input="post-field" data-k="stake" value="' + esc(p.stake) + '"></div>' +
      '<div class="field"><label class="lab" for="ps-payout">Payout on your ticket ($, optional)</label><input class="input" id="ps-payout" inputmode="decimal" placeholder="e.g. 504.54" data-input="post-field" data-k="payout" value="' + esc(p.payout || '') + '"><span class="hint">Same-game parlays and Kalshi combos are priced as one bet. Enter the payout (or max payout) your ticket shows and we use that instead of multiplying the picks.</span></div>' +
      (p.late ? '<div class="field"><span class="lab">Result</span><div class="post-mode">' + resOpt('won', 'Won') + resOpt('lost', 'Lost') + resOpt('push', 'Push') + resOpt('pending', 'Not over yet') + '</div><span class="hint">Shown on the slip only. It doesn’t change your record.</span></div>' : '<div class="field"><span class="lab">Who can see the picks?</span><div style="display:flex;flex-direction:column;gap:8px">' +
      opt('subs', 'Subscribers only', verified ? 'Picks hidden from others until the game ends' : 'Verify your ID to post paid slips', !verified) + opt('free', 'Free for everyone', 'Great for new fans') + '</div>' +
      (!verified ? '<a href="#/verify" style="font-size:13px;font-weight:600">Verify your ID →</a>' : '') + '</div>' +
      (p.late ? '' : '<div class="panel" style="padding:16px;display:flex;flex-direction:column;gap:8px;font-size:14px;color:var(--ink-2);line-height:1.5"><div class="lab">What non-subscribers see</div>' +
      (free ? '<div><b class="gold">✓ Everything.</b> Anyone can see this slip right away, with a Subscribe button pointing to your page.</div>'
        : '<div><b class="gold">✓ Before the game:</b> sport, bet type, odds, start time and stake. The picks stay hidden.</div><div><b class="gold">✓ After the game:</b> the full slip unlocks for everyone, win or lose. Your record stays real and public.</div><div><b class="gold">✓ Several slips today?</b> They’re grouped into one card, so your page never looks like a wall of locks.</div>') + '</div>')) +
      '<div class="field"><label class="lab" for="ps-share">Share link (optional)</label><input class="input" id="ps-share" type="url" inputmode="url" placeholder="Paste the link from your sportsbook or Kalshi\u2019s Share button" data-input="post-field" data-k="share" value="' + esc(p.share || '') + '"><span class="hint">Lets fans open the same bet in one tap. Links from ' + BOOKS.map((x) => x.name).join(', ') + ' only.</span></div>' +
      '<div class="field"><label class="lab" for="ps-note">Note (optional)</label><textarea class="input" id="ps-note" maxlength="280" placeholder="Why you like it" data-input="post-field" data-k="note">' + esc(p.note) + '</textarea></div>' +
      '<div class="hint bad" id="ps-err" role="alert"></div><button class="btn btn-gold btn-lg">' + (p.late ? 'Add to my page (not counted)' : p.live ? (free ? 'Post free live bet' : 'Post live bet to subscribers') : free ? 'Post free slip' : 'Post to subscribers') + '</button>' +
      '<p class="fine">Tip: bettors who post 1 free slip a day get found by more new fans.</p></form></div>');
  }

  function viewEditProfile() {
    const block = bettorOnly('#/settings/profile'); if (block) return block;
    const u = me(); const b = S.bettor(u.username);
    const e = ui.edit && ui.edit.h === b.handle ? ui.edit : (ui.edit = { h: b.handle, bio: b.bio || '', sports: b.sports.slice(), photo: b.photo || '' });
    return shell('', '<div class="page slim r"><div class="page-head"><h1 class="title">Edit profile</h1><div style="display:flex;gap:8px"><a class="btn btn-quiet btn-sm" href="#/u/' + esc(b.handle) + '">Cancel</a><button class="btn btn-gold btn-sm" data-act="save-profile">Save changes</button></div></div>' +
      '<div style="display:flex;flex-direction:column;gap:20px">' +
      '<div class="list-row" style="gap:18px">' + U.avatar(Object.assign({}, b, { photo: e.photo }), 96) + '<div style="display:flex;flex-direction:column;gap:8px"><label class="btn btn-line btn-sm" style="position:relative">Change photo<input type="file" accept="image/*" data-input="edit-photo" style="position:absolute;inset:0;opacity:0;cursor:pointer" aria-label="Change photo"></label>' + (e.photo ? '<button class="btn btn-quiet btn-sm" data-act="edit-photo-rm">Remove photo</button>' : '') + '<span class="muted" style="font-size:12px">JPG or PNG</span></div></div>' +
      '<div class="field"><span class="lab">Name</span><div class="input" style="display:flex;align-items:center;color:var(--muted)">@' + esc(b.handle) + '</div><span class="hint">Bettors can change their username once every 30 days. Contact support for now.</span></div>' +
      '<div class="field"><span class="lab">Price</span><div class="list-row"><span class="display gold" style="font-size:20px;font-weight:700">' + U.money(b.price) + '/month</span><a href="#/settings/price" style="font-weight:600;font-size:14px">Change price</a></div></div>' +
      '<div class="field"><label class="lab" for="ep-bio">Bio · <span id="ep-count">' + e.bio.length + '</span>/160</label><textarea class="input" id="ep-bio" maxlength="160" data-input="edit-bio">' + esc(e.bio) + '</textarea><div class="hint bad" id="ep-err" role="alert"></div></div>' +
      '<div class="field"><span class="lab">Sports you bet on</span><div class="pills">' + U.SPORTS.map((s) => { const on = e.sports.indexOf(s.id) >= 0; return '<button type="button" class="chip' + (on ? '' : ' chalk') + '" aria-pressed="' + on + '" data-act="edit-sport" data-v="' + s.id + '">' + U.sportIcon(s.id, 16) + esc(s.label) + '</button>'; }).join('') + '</div></div>' +
      '</div></div>');
  }

  // Monthly price. Typing, the +/− buttons and the preset chips only update the numbers below in place (no full
  // re-render), so tapping fast doesn't make the page jump.
  function priceRest(p, b) {
    const ok = p.price >= 5 && p.price <= 100 && Number.isInteger(p.price);
    const subsN = b.subs || 0, drop = ok && p.price < b.price;
    const opt = (v, t, s) => '<button type="button" class="option" role="radio" aria-checked="' + (p.mode === v) + '" data-act="price-mode" data-v="' + v + '"><span class="radio"><i></i></span><span><span class="t">' + t + '</span><br><span class="s">' + s + '</span></span></button>';
    return (drop ? '<div class="banner" style="margin-top:20px;font-size:14px">Lowering your price: all ' + subsN.toLocaleString() + ' current subscribers pay $' + p.price + ' starting at their next renewal, with no waiting. They’ll get an email with the good news.</div>' :
      '<div class="field" style="margin-top:20px"><span class="lab">Your ' + subsN.toLocaleString() + ' current subscribers</span><div role="radiogroup" style="display:flex;flex-direction:column;gap:8px">' + opt('keep', 'Keep their current price', 'Only new subscribers pay the new price. Best for keeping fans.') + opt('all', 'Change it for everyone', 'Each subscriber gets an email and an in-app notice. The new price starts at their first renewal at least 7 days from now, and they can cancel before then.') + '</div></div>') +
      (p.mode === 'all' || drop ? '<div class="field" style="margin-top:16px"><label class="lab" for="pr-msg">Message to your subscribers · <span id="pr-count">' + p.msg.length + '</span>/200</label><textarea class="input" id="pr-msg" maxlength="200" data-input="price-msg" placeholder="Why the price is changing">' + esc(p.msg) + '</textarea></div>' : '') +
      '<div class="hint bad" id="pr-err" role="alert" style="margin-top:8px">' + (ok ? '' : 'Enter a whole number between $5 and $100.') + '</div><button class="btn btn-gold btn-lg btn-block" style="margin-top:12px" data-act="price-save"' + (!ok || p.price === b.price ? ' disabled' : '') + '>' + (!ok ? 'Enter a price' : p.price === b.price ? 'No change' : 'Update price to $' + p.price + '/month') + '</button>';
  }
  function priceNums(p) {
    const ok = p.price >= 5 && p.price <= 100;
    return '<div class="kv"><span class="k">Fan pays</span><span>' + (ok ? '$' + p.price.toFixed(2) : '—') + '</span></div><div class="kv"><span class="k">Platform fee (20%)</span><span>' + (ok ? '−$' + (p.price * 0.2).toFixed(2) : '—') + '</span></div><div class="rule gold"></div><div class="kv total"><span>You keep per subscriber</span><span class="gold">' + (ok ? '$' + (p.price * 0.8).toFixed(2) : '—') + '</span></div>';
  }
  // Updates the price page in place. `fromInput`: the bettor is typing, so leave the box alone.
  function priceUpdate(fromInput) {
    const p = ui.price, b = S.bettor(me().username);
    const inp = document.getElementById('pr-val');
    if (!inp || !b) return rerender();
    if (!fromInput) inp.value = isFinite(p.price) ? p.price : '';
    document.querySelectorAll('[data-act="price-set"]').forEach((c) => c.setAttribute('aria-pressed', String(+c.dataset.v === p.price)));
    document.getElementById('pr-nums').innerHTML = priceNums(p);
    const rest = document.getElementById('pr-rest'), focused = document.activeElement && document.activeElement.id === 'pr-msg';
    rest.innerHTML = priceRest(p, b);
    if (focused) { const m = document.getElementById('pr-msg'); if (m) { m.focus(); m.setSelectionRange(m.value.length, m.value.length); } }
  }
  function viewPrice() {
    const block = bettorOnly('#/settings/price'); if (block) return block;
    const u = me(); const b = S.bettor(u.username);
    const p = ui.price && ui.price.h === b.handle ? ui.price : (ui.price = { h: b.handle, price: b.price, mode: 'keep', msg: '' });
    return shell('', '<div class="page slim r"><div class="page-head"><div><h1 class="title">Monthly price</h1><div class="subtitle">Current price ' + U.money(b.price) + '/month</div></div></div>' +
      '<div class="panel" style="display:flex;flex-direction:column;gap:16px;align-items:center"><div class="stepper"><button type="button" aria-label="Lower price" data-act="price-step" data-v="-1">−</button><div><label class="val price-box" for="pr-val"><span aria-hidden="true">$</span><input id="pr-val" class="price-input" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="off" aria-label="Monthly price in dollars" data-input="price-val" value="' + p.price + '"></label><div class="muted" style="text-align:center;font-size:13px">per month · tap to type</div></div><button type="button" aria-label="Raise price" data-act="price-step" data-v="1">+</button></div>' +
      '<div class="pills" style="justify-content:center">' + [10, 15, 20, 25, 30].map((v) => '<button type="button" class="chip" aria-pressed="' + (v === p.price) + '" data-act="price-set" data-v="' + v + '">$' + v + '</button>').join('') + '</div><div class="muted" style="font-size:13px">Between $5 and $100</div></div>' +
      '<div class="panel" id="pr-nums" style="margin-top:16px;display:flex;flex-direction:column;gap:10px">' + priceNums(p) + '</div>' +
      '<div id="pr-rest">' + priceRest(p, b) + '</div></div>');
  }

  // ID check: confirms age and the state the person lives in from their driver's license or state ID.
  // Fans do it before they pay; bettors before they charge subscribers (bettors also get a human review).
  function idProblems(v, u) {
    const out = { block: '', fix: '' };
    if (!v.idState || !v.idDob || !v.idExp) { out.block = 'Fill in all three details from your ID.'; return out; }
    const todayStr = new Date().toISOString().slice(0, 10);
    if (v.idExp <= todayStr) { out.block = 'This ID has expired. Use a current one.'; return out; }
    const idS = ST.byCode(v.idState), need = ST.minAge(v.idState), age = M.ageFrom(v.idDob);
    if (age < need) { out.block = 'You must be ' + need + '+ to use Chalk & Gold in ' + idS.name + '.'; return out; }
    if (u.state !== v.idState) { const acc = ST.byCode(u.state); out.block = 'Your ID is from ' + idS.name + ', but your account says ' + (acc ? acc.name : 'no state') + '. They need to match.'; out.fix = v.idState; }
    return out;
  }
  function viewVerify(params) {
    const u = me();
    if (!u) return shell('', needLogin('#/verify'));
    if (u.role === 'admin') return shell('', '<div class="page slim"><div class="panel empty"><h1 class="title">Admins don’t verify here</h1><a class="btn btn-gold" href="#/admin">Admin panel</a></div></div>');
    const bettor = u.role === 'bettor';
    const next = (params && params.next) || (ui.verify && ui.verify.next) || '';
    if (u.verify === 'verified') {
      const st = ST.byCode(u.idState || u.state);
      return shell('', '<div class="page slim"><div class="panel empty">' + I.verified(40) + '<h1 class="title">You’re verified</h1><p style="margin:0">Your ID confirmed you live in ' + esc(st ? st.name : 'your state') + ' and meet its ' + (st ? st.age : 21) + '+ age rule.' + (bettor ? ' You can charge subscribers and post paid slips.' : ' You can subscribe to bettors.') + '</p>' +
        (next ? '<a class="btn btn-gold" href="' + esc(next) + '">Continue</a>' : bettor ? '<a class="btn btn-gold" href="#/post">Post a slip</a>' : '<a class="btn btn-gold" href="#/discover">Find bettors</a>') + '</div></div>');
    }
    const v = ui.verify || (ui.verify = { step: u.verify === 'pending' ? 5 : 1, doc: 'dl', front: '', back: '', selfie: '', idState: '', idDob: '', idExp: '', next });
    if (next) v.next = next;
    if (u.verify === 'pending') v.step = 5;
    const prob = v.step === 3 ? idProblems(v, u) : { block: '' };
    const can = v.step === 1 || (v.step === 2 && v.front && v.back) || (v.step === 3 && !prob.block) || (v.step === 4 && v.selfie);
    const upl = (k, title, sub) => '<label class="upload">' + (v[k] ? '<img src="' + esc(v[k]) + '" alt="' + esc(title) + '"><span class="gold">✓ Added · Retake</span>' : I.camera(28) + '<span><b style="color:var(--ink)">' + title + '</b><br>' + sub + '</span>') + '<input type="file" accept="image/*" capture="environment" data-input="verify-file" data-k="' + k + '" aria-label="' + esc(title) + '"></label>';
    const h2 = (t) => '<h2 class="display" style="margin:0;font-size:22px">' + t + '</h2>';
    const p = (t) => '<p class="muted" style="margin:0;line-height:1.5">' + t + '</p>';
    let body = '';
    if (v.step === 1) body = h2('Choose your ID') + p((bettor ? 'Bettors verify once before they can charge subscribers.' : 'Fans verify once before they can subscribe.') + ' Your ID confirms your age and the state you live in, which sets your age rule. It must be a current, government-issued photo ID.') +
      '<div role="radiogroup" style="display:flex;flex-direction:column;gap:8px">' +
      [['dl', 'Driver’s license', 'Front and back'], ['sid', 'State ID card', 'Front and back']].map(([id, n, sub]) => '<button type="button" class="option" role="radio" aria-checked="' + (v.doc === id) + '" data-act="verify-doc" data-v="' + id + '"><span class="radio"><i></i></span><span><span class="t">' + n + '</span><br><span class="s">' + sub + '</span></span></button>').join('') +
      '<button type="button" class="option" role="radio" aria-checked="false" disabled><span class="radio"><i></i></span><span><span class="t">Passport</span><br><span class="s">Not accepted: passports don’t show which state you live in</span></span></button></div>';
    else if (v.step === 2) body = h2('Photos of your ID') + p('Lay it flat in good light. All four corners showing, no glare, nothing covered.') + upl('front', 'Front of ID', 'Tap to take a photo or upload') + upl('back', 'Back of ID', 'The side with the barcode');
    else if (v.step === 3) {
      const acc = ST.byCode(u.state);
      body = h2('Details on your ID') + p('Your account says you live in <b style="color:var(--ink)">' + esc(acc ? acc.name : 'no state yet') + '</b>. The state on your ID must match.') +
        '<div class="banner" style="font-size:13px">' + I.shield(18) + '<div>In the live site, [Verification Provider] reads these from the barcode on your ID automatically. In this demo, type what’s printed on your ID.</div></div>' +
        '<div class="field"><label class="lab" for="id-state">State that issued your ID</label><select class="input" id="id-state" data-input="id-field" data-k="idState"><option value="">Choose a state</option>' + ST.STATES.map((x) => '<option value="' + x.code + '"' + (v.idState === x.code ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('') + '</select></div>' +
        '<div class="form-grid"><div class="field"><label class="lab" for="id-dob">Date of birth</label><input class="input" type="date" id="id-dob" data-input="id-field" data-k="idDob" value="' + esc(v.idDob) + '"></div>' +
        '<div class="field"><label class="lab" for="id-exp">Expires</label><input class="input" type="date" id="id-exp" data-input="id-field" data-k="idExp" value="' + esc(v.idExp) + '"></div></div>' +
        '<div id="id-check" aria-live="polite">' + idCheckHtml(prob, v) + '</div>';
    }
    else if (v.step === 4) body = h2('Take a selfie') + p('This proves the ID belongs to you. Face the camera, no hat or sunglasses.') + upl('selfie', 'Take selfie', 'Front camera or upload');
    else body = '<div class="empty" style="padding:20px 0">' + I.shield(40) + h2('We’re checking your ID') + '<p style="margin:0;line-height:1.5">A person on our team reviews every bettor’s ID, usually within a day. We’ll notify you when you’re verified. Meanwhile, you can keep posting free slips.</p><p style="margin:0;font-size:13px">Demo: log in as <b>admin</b> to approve it.</p><a class="btn btn-gold" href="#/">Back to home</a></div>';
    return shell('', '<div class="page slim r"><div class="page-head"><div><h1 class="title">Verify your ID</h1><div class="subtitle">' + (v.step < 5 ? 'Step ' + v.step + ' of 4' : 'Submitted') + '</div></div>' + (v.step < 5 ? '<a class="btn btn-quiet btn-sm" href="' + esc(v.next || '#/') + '">Save &amp; exit</a>' : '') + '</div>' +
      '<div class="steps" style="grid-template-columns:repeat(5,1fr)" aria-hidden="true">' + [1, 2, 3, 4, 5].map((i) => '<span class="' + (i <= v.step ? 'on' : '') + '"></span>').join('') + '</div>' +
      '<div class="panel" style="margin-top:20px;display:flex;flex-direction:column;gap:14px">' + body + '</div>' +
      (v.step < 5 ? '<div style="display:flex;gap:10px;margin-top:16px">' + (v.step > 1 ? '<button class="btn btn-line" data-act="verify-back">Back</button>' : '') + '<button class="btn btn-gold" style="flex:1" id="verify-next" data-act="verify-next"' + (can ? '' : ' disabled') + '>' + (v.step === 4 ? (bettor ? 'Submit for review' : 'Verify me') : 'Continue') + '</button></div>' : '') +
      '<p class="fine" style="margin-top:16px">Your ID is encrypted and checked by our verification partner, [Verification Provider]. Chalk &amp; Gold keeps only your state, birth date and whether you passed, never the photos. In this demo, photos stay on your device and are never saved.</p></div>');
  }
  function idCheckHtml(prob, v) {
    if (!v.idState && !v.idDob && !v.idExp) return '';
    if (!prob.block) { const st = ST.byCode(v.idState); return '<div class="hint ok">✓ ' + esc(st.name) + ' ID, ' + M.ageFrom(v.idDob) + ' years old, meets the ' + st.age + '+ rule.</div>'; }
    return '<div class="hint bad" style="display:flex;flex-direction:column;gap:8px;align-items:flex-start">' + esc(prob.block) + (prob.fix ? '<button type="button" class="btn btn-line btn-sm" data-act="verify-fix-state" data-v="' + esc(prob.fix) + '">I moved: change my account to ' + esc(ST.byCode(prob.fix).name) + '</button>' : '') + '</div>';
  }

  // Invite a friend: their first subscription is free for a week. Anyone with an account can invite.
  ui.invites = null;
  function viewInvite() {
    const u = me(); if (!u) return shell('', needLogin('#/invite'));
    const link = SITE + '/join/' + u.username.toLowerCase(), days = 7;
    if (S.inviteStats && !ui.invites) S.inviteStats().then((r) => { ui.invites = r; if (location.hash === '#/invite') rerender(); }).catch(() => {});
    const st = ui.invites || { joined: 0, trying: 0, paying: 0 };
    return shell('', '<div class="page slim r"><h1 class="title">Invite friends</h1>' +
      '<div class="panel" style="margin-top:20px;text-align:center;display:flex;flex-direction:column;gap:10px;padding:28px"><div class="display" style="font-size:28px;font-weight:700;line-height:1.2">Give a friend<br><span class="gold">their first week free</span></div><p class="muted" style="margin:0;line-height:1.5">Friends who join with your link get ' + days + ' days free on the first bettor they subscribe to. They can cancel before the week ends and pay nothing.</p></div>' +
      '<div class="field" style="margin-top:20px"><span class="lab">Your invite link</span><div style="display:flex;gap:8px"><input class="input" readonly value="' + esc(link) + '" aria-label="Your invite link"><button class="btn btn-gold" data-act="copy" data-v="https://' + esc(link) + '">Copy</button></div></div>' +
      (navigator.share ? '<button class="btn btn-line" style="margin-top:10px;width:100%" data-act="share-invite" data-v="https://' + esc(link) + '">Share invite</button>' : '') +
      '<div class="stats" style="margin-top:20px"><div><div class="stat-n">' + st.joined + '</div><div class="stat-l">Joined</div></div><div><div class="stat-n">' + st.trying + '</div><div class="stat-l">On free week</div></div><div><div class="stat-n">' + st.paying + '</div><div class="stat-l">Subscribed</div></div></div>' +
      (S.live ? '' : '<p class="muted" style="font-size:13px;margin-top:14px">Demo: invite tracking works on the live site.</p>') + '</div>');
  }

  // ---------- share images ----------
  // A branded picture of a slip (1080×1350, the size Instagram and X show best), drawn in the browser.
  // Subscriber-only picks that haven't started stay hidden in the picture, even when the bettor shares them.
  const profileLink = (b) => SITE + '/u/' + b.handle;
  const canShareSlip = (sl) => sl && !sl.late && (sl.result === 'won' || (sl.result === 'pending' && (sl.startsAt > Date.now() || sl.live) && (isOwner(sl.bettor) || (sl.visibility === 'free' && canSee(sl)))));
  // The picture is the slip "ticket" exactly as it looks in the feed, made big, with the logo above and the link below.
  async function drawShareImage(sl) {
    const b = S.bettor(sl.bettor), r = recordOf(b), dec = U.slipDec(sl);
    const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    try { await Promise.all(['64px Rye', '700 44px "Space Grotesk"', '700 40px "Cabin Sketch"', '700 40px Inter', '600 28px Inter', '500 28px Inter'].map((f) => document.fonts.load(f))); } catch (e) { /* system fonts then */ }
    const GOLD = '#D4AF37', GOLD_DIM = '#6B5A22', INK = '#E6E8EB', MUTED = '#9AA3AE', PANEL = '#171B22', WON = '#4ADE80', LOST = '#F87171';
    const gold = (y0, y1) => { const g = c.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, '#FFF1B8'); g.addColorStop(0.45, '#E8C963'); g.addColorStop(1, '#A8842A'); return g; };
    const rr = (x, y, w, h, rad) => { c.beginPath(); c.moveTo(x + rad, y); c.arcTo(x + w, y, x + w, y + h, rad); c.arcTo(x + w, y + h, x, y + h, rad); c.arcTo(x, y + h, x, y, rad); c.arcTo(x, y, x + w, y, rad); c.closePath(); };
    const fit = (txt, font, size, maxW) => { let n = size; c.font = font.replace('{}', n); while (c.measureText(txt).width > maxW && n > 18) { n -= 2; c.font = font.replace('{}', n); } let t = txt; while (c.measureText(t).width > maxW && t.length > 3) t = t.slice(0, -2) + '…'; return t; };
    const pill = (txt, x, y, h, font, fill, stroke, color, alignRight) => { c.font = font; const w = c.measureText(txt).width + h; const px = alignRight ? x - w : x; rr(px, y, w, h, h / 2); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.lineWidth = 2; c.strokeStyle = stroke; c.stroke(); } c.fillStyle = color; c.textAlign = 'center'; c.fillText(txt, px + w / 2, y + h * 0.68); c.textAlign = 'left'; return w; };

    // what the ticket holds
    const locked = sl.result === 'pending' && sl.visibility === 'subs';
    const legs = locked ? [] : sl.legs.slice(0, sl.legs.length > 4 ? 3 : 4);
    const more = locked ? 0 : sl.legs.length - legs.length;
    const legH = 104, legsH = locked ? 230 : legs.length * legH + (more ? 64 : 0);
    const headH = 150, slipPad = 40, slipTopH = 70, footH = 110;
    const slipH = slipPad + slipTopH + legsH + footH + 20, cardH = headH + slipH + 50;

    // background
    c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
    const glow = c.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, 760); glow.addColorStop(0, 'rgba(212,175,55,.16)'); glow.addColorStop(1, 'rgba(212,175,55,0)'); c.fillStyle = glow; c.fillRect(0, 0, W, H);
    // logo, centered
    c.font = '64px Rye'; const lw1 = c.measureText('CHALK ').width, lw = lw1 + c.measureText('N GOLD').width, lx = (W - lw) / 2;
    c.fillStyle = '#F4F1E8'; c.fillText('CHALK', lx, 140); c.fillStyle = gold(90, 150); c.fillText('N GOLD', lx + lw1, 140);

    // the ticket, centered between the logo and the footer
    const cx = 60, cw = W - 120, top = 190, bottom = H - 190;
    const cy = Math.round(top + Math.max(0, (bottom - top - cardH) / 2));
    rr(cx, cy, cw, cardH, 34); c.fillStyle = PANEL; c.fill(); c.lineWidth = 3; c.strokeStyle = GOLD; c.stroke();
    // card head: avatar, name, badges, meta, result badge
    const av = 100, ax = cx + 40, ay = cy + 36;
    c.save(); c.beginPath(); c.arc(ax + av / 2, ay + av / 2, av / 2, 0, Math.PI * 2); c.clip();
    let drew = false;
    if (b.photo) { try { const im = new Image(); im.src = b.photo; await im.decode(); c.drawImage(im, ax, ay, av, av); drew = true; } catch (e) { /* initials */ } }
    if (!drew) { c.fillStyle = b.avBg || '#3A2F12'; c.fillRect(ax, ay, av, av); c.fillStyle = b.avFg || '#E8C963'; c.font = '700 38px Inter'; c.textAlign = 'center'; c.fillText(b.initials || b.handle.slice(0, 2).toUpperCase(), ax + av / 2, ay + av / 2 + 14); c.textAlign = 'left'; }
    c.restore();
    const won = sl.result === 'won', lost = sl.result === 'lost';
    c.font = '700 30px Inter';
    const badgeTxt = won ? 'WON' : lost ? 'LOST' : sl.result === 'push' ? 'PUSH' : U.startText(sl);
    const bw = pill(badgeTxt, cx + cw - 36, ay + 6, 60, '700 28px Inter', won ? '#1E3A2B' : lost ? '#3A1E1E' : null, won || lost ? null : GOLD, won ? WON : lost ? LOST : GOLD, true);
    const nx = ax + av + 26, nmax = cw - (nx - cx) - bw - 60;
    const name = fit(b.handle, '700 {}px Inter', 42, Math.min(nmax, 360)); c.fillStyle = INK; c.fillText(name, nx, ay + 46);
    let ex = nx + c.measureText(name).width + 12;
    if (b.verified) { c.beginPath(); c.arc(ex + 16, ay + 32, 16, 0, Math.PI * 2); c.fillStyle = GOLD; c.fill(); c.strokeStyle = '#000'; c.lineWidth = 4; c.beginPath(); c.moveTo(ex + 8, ay + 32); c.lineTo(ex + 14, ay + 38); c.lineTo(ex + 25, ay + 26); c.stroke(); ex += 44; }
    const foundingFits = b.founding && ex + 200 < cx + cw - bw - 50;
    if (foundingFits) { c.save(); c.shadowColor = 'rgba(212,175,55,.45)'; c.shadowBlur = 14; ex += pill('★ FOUNDING', ex, ay + 10, 44, '700 22px Inter', gold(ay + 10, ay + 54), null, '#1A1405') + 12; c.restore(); }
    c.font = '500 28px Inter'; c.fillStyle = MUTED;
    const meta = (won || lost || sl.result === 'push' ? 'Final · ' : '') + (sl.visibility === 'free' ? 'Free slip' : sl.result === 'pending' ? 'Subscribers' : 'Unlocked for everyone');
    c.fillText(meta, nx, ay + 88);
    if (b.founding && !foundingFits) { const mx = nx + c.measureText(meta).width + 14; c.save(); c.shadowColor = 'rgba(212,175,55,.45)'; c.shadowBlur = 14; pill('★ FOUNDING', mx, ay + 62, 38, '700 19px Inter', gold(ay + 62, ay + 100), null, '#1A1405'); c.restore(); }

    // inner slip (black)
    const sx = cx + 36, sw = cw - 72, sy = cy + headH;
    rr(sx, sy, sw, slipH, 24); c.fillStyle = '#000'; c.fill();
    const ix = sx + 36, iw = sw - 72; let y = sy + slipPad;
    c.font = '600 28px Inter'; c.fillStyle = MUTED; c.fillText((U.sport(sl.sport).label + ' · ' + kindLabel(sl)).toUpperCase(), ix, y + 30);
    c.font = '700 46px "Space Grotesk"'; c.fillStyle = GOLD; c.textAlign = 'right'; c.fillText(U.slipOdds(sl), ix + iw, y + 34); c.textAlign = 'left';
    y += slipTopH;
    if (locked) {
      [0.62, 0.48, 0.7].forEach((f, i) => { const yy = y + i * 62; c.font = '30px Inter'; c.fillText('🔒', ix, yy + 38); rr(ix + 54, yy + 12, iw * f, 30, 15); c.fillStyle = '#20252D'; c.fill(); });
      c.font = '600 28px Inter'; c.fillStyle = GOLD; c.fillText('Subscriber pick · unlock it on ChalknGold before the game', ix, y + 206);
    } else {
      legs.forEach((l) => {
        const mark = l.result === 'won' ? '✓' : l.result === 'lost' ? '✗' : l.result === 'push' ? 'PUSH' : U.fmtOdds(l.odds);
        c.font = l.result ? '700 44px Inter' : '700 40px "Space Grotesk"'; const mw = c.measureText(mark).width;
        c.fillStyle = l.result === 'lost' ? LOST : l.result === 'push' ? MUTED : GOLD; c.textAlign = 'right'; c.fillText(mark, ix + iw, y + 42); c.textAlign = 'left';
        c.fillStyle = INK; c.fillText(fit(l.pick, '700 {}px "Cabin Sketch"', 42, iw - mw - 30), ix, y + 42);
        if (l.game) { c.fillStyle = MUTED; c.fillText(fit(l.game, '500 {}px Inter', 28, iw - 40), ix, y + 82); }
        y += legH;
      });
      if (more) { c.font = '600 28px Inter'; c.fillStyle = MUTED; c.fillText('+ ' + more + ' more leg' + (more > 1 ? 's' : ''), ix, y + 36); y += 64; }
      y = sy + slipPad + slipTopH + legsH;
    }
    // gold rule + stake / payout
    y = sy + slipPad + slipTopH + legsH + 10;
    c.fillStyle = GOLD; c.fillRect(ix, y, iw, 3);
    c.font = '500 36px Inter'; c.fillStyle = MUTED; c.fillText('Stake ' + U.money(sl.stake), ix, y + 70);
    const pay = won ? 'Paid ' + U.money(sl.stake * dec) : lost ? 'Lost ' + U.money(sl.stake) : sl.result === 'push' ? 'Refunded ' + U.money(sl.stake) : 'To win ' + U.money(sl.stake * (dec - 1));
    c.font = '700 42px Inter'; c.fillStyle = won ? WON : lost ? LOST : INK; c.textAlign = 'right'; c.fillText(pay, ix + iw, y + 72); c.textAlign = 'left';

    // CASHED rubber stamp across a winning ticket (the same drawing the feed cards use)
    if (won) {
      const stamp = cashedStamp(sl.id);
      c.save(); c.translate(sx + sw - 335, sy + slipPad + slipTopH + legsH / 2 + 10); c.rotate(-0.16);
      c.globalAlpha = 0.95; c.shadowColor = 'rgba(212,175,55,.45)'; c.shadowBlur = 18; c.drawImage(stamp, -stamp.width / 2, -stamp.height / 2); c.restore();
    }
    // record under the ticket
    const form = (last5(b.handle) || []).filter((x) => x === 'won' || x === 'lost' || x === 'push').map((x) => x === 'won' ? 'W' : x === 'lost' ? 'L' : 'P').join(' ');
    c.font = '600 30px Inter'; c.fillStyle = MUTED; c.textAlign = 'center';
    c.fillText(r.w + r.l ? r.w + '–' + r.l + (r.p ? '–' + r.p : '') + ' record · ' + r.rate + '% win rate' + (form ? ' · Last ' + form.split(' ').length + ': ' + form : '') : 'New on ChalknGold', W / 2, Math.min(H - 150, cy + cardH + 64));
    // footer
    c.font = '700 38px Inter'; c.fillStyle = GOLD; c.fillText(fit('Tail me → ' + profileLink(b), '700 {}px Inter', 38, W - 160), W / 2, H - 82);
    c.font = '500 24px Inter'; c.fillStyle = MUTED; c.fillText('21+ · For entertainment only · Gambling problem? Call 1-800-GAMBLER', W / 2, H - 40);
    c.textAlign = 'left';
    return new Promise((res) => cv.toBlob(res, 'image/png'));
  }
  function shareCaption(sl) {
    const b = S.bettor(sl.bettor), dec = U.slipDec(sl), locked = sl.result === 'pending' && sl.visibility === 'subs';
    const what = locked ? 'a new ' + U.sport(sl.sport).label + ' pick' : sl.legs.map((l) => l.pick).join(' + ');
    return (sl.result === 'won' ? 'Cashed ' + U.money(sl.stake * dec, true) + ' on ' + what + ' ✅' : (locked ? 'Just posted ' + what + ' for subscribers 🔒' : 'Tonight: ' + what + ' (' + U.slipOdds(sl) + ')')) +
      '\nFull record + picks: https://' + profileLink(b) + '\n21+ · Bet responsibly';
  }
  // "Share to" buttons. Instagram, Snapchat and TikTok take pictures only through the phone's share menu, so those
  // copy the caption and open the menu with the picture (on a computer: save the picture). The others open a post.
  const SHARE_APPS = [
    ['instagram', 'Instagram', '#C13584', '<rect x="4" y="4" width="16" height="16" rx="5"/><circle cx="12" cy="12" r="3.6"/><circle cx="16.8" cy="7.2" r=".6" fill="currentColor"/>'],
    ['snapchat', 'Snapchat', '#FFFC00', '<path d="M12 3.5c-3 0-5 2.2-5 5.1v2.3l-1.7.6c-.4.2-.4.7 0 .9l1.5.6c-.5 1.4-1.6 2.6-3.1 3.1.3.8 1.4 1 2.4 1.2.2.6.3 1.1.9 1.1.7 0 1.4-.3 2.4-.1 1 .2 1.7 1.3 2.6 1.3s1.6-1.1 2.6-1.3c1-.2 1.7.1 2.4.1.6 0 .7-.5.9-1.1 1-.2 2.1-.4 2.4-1.2-1.5-.5-2.6-1.7-3.1-3.1l1.5-.6c.4-.2.4-.7 0-.9l-1.7-.6V8.6c0-2.9-2-5.1-5-5.1z"/>'],
    ['tiktok', 'TikTok', '#111', '<path d="M14 4v10.5a3.5 3.5 0 1 1-3.5-3.5"/><path d="M14 4c.4 2.4 2 4 4.5 4.2"/>'],
    ['facebook', 'Facebook', '#1877F2', '<path d="M14.5 8H16V5.2c-.3 0-1.2-.2-2.3-.2-2.3 0-3.8 1.4-3.8 4V11H7.4v3.1h2.5V21h3.1v-6.9h2.4l.4-3.1h-2.8V9.3c0-.9.3-1.3 1.5-1.3z" fill="currentColor" stroke="none"/>'],
    ['x', 'X', '#000', '<path d="M5 4.5 19 19.5M19 4.5 5 19.5"/>'],
    ['whatsapp', 'WhatsApp', '#25D366', '<path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z"/><path d="M9.2 8.6c.2 2.6 3.6 6 6.2 6.2l1-1.2-1.8-.9-.8.8c-1.1-.4-2.1-1.4-2.5-2.5l.8-.8-.9-1.8z" fill="currentColor" stroke="none"/>'],
    ['sms', 'Messages', '#34C759', '<path d="M4 6.5C4 5.1 5.1 4 6.5 4h11C18.9 4 20 5.1 20 6.5v8c0 1.4-1.1 2.5-2.5 2.5H10l-4.5 3v-3C4.6 17 4 16 4 14.5z"/>']
  ];
  const shareAppsHtml = () => '<div class="share-to"><span class="lab">Share to</span><div class="share-apps">' + SHARE_APPS.map(([k, name, bg, svg]) =>
    '<button type="button" class="share-app" data-act="share-app" data-app="' + k + '"><span class="share-app-ic" style="background:' + bg + ';color:' + (k === 'snapchat' ? '#000' : '#fff') + '"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + svg + '</svg></span><span class="share-app-t">' + name + '</span></button>').join('') + '</div></div>';
  // Opens the app itself on phones (its website if the app isn't installed), the website on computers.
  const APP_LINKS = {
    instagram: { ios: 'instagram://story-camera', android: 'intent://story-camera#Intent;scheme=instagram;package=com.instagram.android;', web: 'https://www.instagram.com/' },
    snapchat: { ios: 'snapchat://', android: 'intent://#Intent;scheme=snapchat;package=com.snapchat.android;', web: 'https://www.snapchat.com/' },
    tiktok: { ios: 'snssdk1233://', android: 'intent://#Intent;scheme=snssdk1233;package=com.zhiliaoapp.musically;', web: 'https://www.tiktok.com/upload' },
  };
  function openApp(app) {
    const L = APP_LINKS[app]; if (!L) return; const ua = navigator.userAgent;
    if (/Android/i.test(ua)) { location.href = L.android + 'S.browser_fallback_url=' + encodeURIComponent(L.web) + ';end'; return; }
    if (isIOS()) { const t = setTimeout(() => { if (!document.hidden) location.href = L.web; }, 1600); document.addEventListener('visibilitychange', () => clearTimeout(t), { once: true }); location.href = L.ios; return; }
    const x = document.createElement('a'); x.href = L.web; x.target = '_blank'; x.rel = 'noopener noreferrer'; document.body.appendChild(x); x.click(); x.remove();
  }
  // Full-size slip photo: fills the screen; tall phone screenshots scroll. Tap, ✕ or Esc to close.
  function photoView(src) {
    const box = document.createElement('div'); box.className = 'photo-view'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Slip photo');
    box.innerHTML = '<button type="button" class="photo-close" aria-label="Close">✕</button><img alt="Photo of the slip">';
    box.querySelector('img').src = src;
    const prev = document.activeElement, close = () => { box.remove(); document.removeEventListener('keydown', key); document.body.style.overflow = ''; if (prev && prev.focus) prev.focus(); };
    const key = (e) => { if (e.key === 'Escape') close(); };
    box.addEventListener('click', (e) => { if (e.target === box || e.target.classList.contains('photo-close')) close(); });
    box.querySelector('img').addEventListener('click', close);
    document.addEventListener('keydown', key); document.body.style.overflow = 'hidden';
    document.body.appendChild(box); box.querySelector('.photo-close').focus();
  }
  async function shareToApp(app, go) {
    const sl = S.slip(parse().parts[1]); const im = ui.shareImg; if (!sl) return;
    const b = S.bettor(sl.bettor), link = 'https://' + profileLink(b), cap = shareCaption(sl), name = (SHARE_APPS.find((x) => x[0] === app) || [])[1];
    const copyCap = async () => { try { await navigator.clipboard.writeText(cap); return true; } catch (e) { return false; } };
    const open = (url) => { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; document.body.appendChild(a); a.click(); a.remove(); };
    if (app === 'x') return open('https://x.com/intent/post?text=' + encodeURIComponent(cap));
    if (app === 'whatsapp') return open('https://wa.me/?text=' + encodeURIComponent(cap));
    if (app === 'sms') { location.href = 'sms:?&body=' + encodeURIComponent(cap); return; }
    if (app === 'facebook') { const ok = await copyCap(); open('https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(link)); if (ok) U.toast('Caption copied. Paste it into your post.'); return; }
    // Picture apps: Instagram, Snapchat, TikTok
    if (!im || !im.blob) { U.toast('Your picture is still being made. Try again in a second.'); return; }
    // Stories: a picture can't hold a link, but a Link sticker can. Copy the link and show how to add it first.
    const story = app === 'instagram' || app === 'snapchat';
    if (story && !go) {
      const steps = app === 'instagram'
        ? ['Tap <b>Share to Instagram</b> below. Your link gets copied.', 'Pick <b>Instagram</b>, then <b>Story</b>.', 'Tap the <b>sticker</b> button at the top (the square smiley).', 'Choose <b>Link</b>, paste your link, tap Done.', 'Put the sticker on or under the ticket. People tap it to open your page.']
        : ['Tap <b>Share to Snapchat</b> below. Your link gets copied.', 'Pick <b>Snapchat</b>.', 'Tap the <b>paperclip</b> on the right side.', 'Paste your link and attach it.', 'Send it to your Story. People swipe up or tap to open your page.'];
      U.modal('<h2>Make your ticket tappable</h2><p class="muted" style="margin:0 0 10px">A picture can’t hold a link, but a <b>Link sticker</b> can. Here’s how:</p><ol style="margin:0 0 14px;padding-left:20px;display:flex;flex-direction:column;gap:8px;line-height:1.4">' + steps.map((x) => '<li>' + x + '</li>').join('') + '</ol><div class="muted" style="font-size:13px;margin-bottom:14px;word-break:break-all">Your link: <b style="color:var(--ink)">' + esc(link.replace('https://', '')) + '</b></div><div class="modal-actions"><button type="button" class="btn btn-quiet" data-act="close-modal">Cancel</button><button type="button" class="btn btn-gold" data-act="share-app" data-app="' + app + '" data-go="1">Share to ' + name + '</button></div>' +
        '<button type="button" class="link-btn" style="margin-top:12px;width:100%;color:var(--gold)" data-act="open-app" data-app="' + app + '">Already saved the picture? Open ' + name + '</button>', { label: 'Add a link to your story' });
      return;
    }
    if (story) U.closeModal();
    if (app === 'tiktok' && !go) {
      U.modal('<h2>Post to TikTok</h2><ol style="margin:0 0 14px;padding-left:20px;display:flex;flex-direction:column;gap:8px;line-height:1.4"><li>Tap <b>Share to TikTok</b>. Your caption (with your link) gets copied.</li><li>Pick <b>TikTok</b> in the menu.</li><li>Paste the caption and post.</li></ol><div class="modal-actions"><button type="button" class="btn btn-quiet" data-act="close-modal">Cancel</button><button type="button" class="btn btn-gold" data-act="share-app" data-app="tiktok" data-go="1">Share to TikTok</button></div><button type="button" class="link-btn" style="margin-top:12px;width:100%;color:var(--gold)" data-act="open-app" data-app="tiktok">Already saved the picture? Open TikTok</button>', { label: 'Post to TikTok' });
      return;
    }
    if (go) U.closeModal();
    const ok = story ? await (async () => { try { await navigator.clipboard.writeText(link); return true; } catch (e) { return false; } })() : await copyCap();
    if (story) {
      const f = new File([im.blob], 'chalkngold-slip.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [f] })) {
        U.toast(ok ? 'Link copied. Add a Link sticker and paste it.' : 'Add a Link sticker with ' + link.replace('https://', ''));
        try { await navigator.share({ files: [f] }); } catch (e) { /* closed the menu */ }
        return;
      }
      const a = document.createElement('a'); a.href = im.url; a.download = 'chalkngold-slip.png'; document.body.appendChild(a); a.click(); a.remove();
      U.toast('Picture saved' + (ok ? ' and link copied' : '') + '. Post it from ' + name + ' and add a Link sticker.');
      openApp(app);
      return;
    }
    const f = new File([im.blob], 'chalkngold-slip.png', { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      U.toast((ok ? 'Caption copied. ' : '') + 'Pick ' + name + ' in the menu' + (ok ? ', then paste the caption.' : '.'));
      try { await navigator.share({ files: [f] }); } catch (e) { /* closed the menu */ }
      return;
    }
    const a = document.createElement('a'); a.href = im.url; a.download = 'chalkngold-slip.png'; document.body.appendChild(a); a.click(); a.remove();
    U.toast('Picture saved' + (ok ? ' and caption copied' : '') + '. Post it from ' + name + ' on your phone.');
    openApp(app);
  }

  function viewShare(id) {
    const sl = S.slip(id);
    if (!canShareSlip(sl)) return shell('', '<div class="page slim"><div class="panel empty"><h1 class="title">Nothing to share</h1><p style="margin:0">You can share winning slips, and your own picks before the game.</p><a class="btn btn-gold" href="#/">Back home</a></div></div>');
    const b = S.bettor(sl.bettor), key = sl.id + ':' + sl.result + ':' + recordOf(b).w;
    if (!ui.shareImg || ui.shareImg.key !== key) {
      if (ui.shareImg && ui.shareImg.url) URL.revokeObjectURL(ui.shareImg.url);
      ui.shareImg = { key };
      drawShareImage(sl).then((blob) => { if (ui.shareImg.key !== key) return; ui.shareImg.blob = blob; ui.shareImg.url = URL.createObjectURL(blob); if (parse().parts[0] === 'share') rerender(); })
        .catch(() => { ui.shareImg.err = true; rerender(); });
    }
    const im = ui.shareImg, mine = isOwner(b.handle), cap = shareCaption(sl);
    const canFiles = !!(im.blob && navigator.canShare && navigator.canShare({ files: [new File([im.blob], 'chalkngold.png', { type: 'image/png' })] }));
    return shell('', '<div class="page slim r share-page"><h1 class="title" style="text-align:center;margin-bottom:6px">' + (sl.result === 'won' ? (mine ? 'Share your win' : 'Share this win') : 'Share your pick') + '</h1>' +
      '<p class="muted" style="text-align:center;margin:0 0 18px;font-size:14px">Post it on Instagram, Snapchat, Facebook or X. Your link is on the picture, so new fans land on your profile.</p>' +
      '<div class="share-img-wrap">' + (im.url ? '<img class="share-img" src="' + im.url + '" alt="Share picture of this slip">' : '<div class="share-img-loading">' + (im.err ? 'Couldn’t make the picture. Try again.' : 'Making your picture…') + '</div>') + '</div>' +
      '<div class="share-actions">' + (canFiles ? '<button class="btn btn-gold" data-act="share-img">Share picture</button>' : '') +
      '<button class="btn ' + (canFiles ? 'btn-line' : 'btn-gold') + '" data-act="save-img"' + (im.url ? '' : ' disabled') + '>Save picture</button>' +
      '<button class="btn btn-line" data-act="copy" data-v="https://' + esc(profileLink(b)) + '">Copy link</button></div>' + shareAppsHtml() +
      '<div class="field" style="margin-top:18px"><span class="lab">Caption</span><textarea class="input share-cap" readonly rows="4">' + esc(cap) + '</textarea><button class="btn btn-quiet btn-sm" data-act="copy" data-v="' + esc(cap) + '">Copy caption</button></div>' +
      (sl.result === 'pending' && sl.visibility === 'subs' ? '<p class="muted" style="font-size:13px">Your picks stay hidden in the picture until the game starts, so subscribers keep what they pay for.</p>' : '') +
      '<p class="muted" style="font-size:12px">Keep it honest: no “guaranteed wins.” If someone pays you to post, add #ad.</p>' +
      '<div style="text-align:center"><a class="btn btn-quiet btn-sm" href="#/u/' + esc(b.handle) + '">Back to profile</a></div></div>');
  }

  // ---------- admin ----------
  // Admin: our game schedule (live site only).
  function loadAdminGames() {
    if (ui.ag && ui.ag.loading) return;
    ui.ag = Object.assign(ui.ag || {}, { loading: true });
    window.CNG_API.call('/api/admin/games').then((r) => { ui.ag = Object.assign(ui.ag, r, { loading: false, at: Date.now() }); })
      .catch((e) => { ui.ag = Object.assign(ui.ag, { loading: false, at: Date.now(), err: e.message }); })
      .then(() => { if (parse().parts[0] === 'admin') rerender(); });
  }
  function adminGames() {
    const a = ui.ag;
    if (!a || (!a.at && !a.loading)) loadAdminGames();
    const h2 = '<h2 class="display" style="margin:32px 0 12px;font-size:22px">Game schedule</h2>';
    if (!a || !a.at) return h2 + '<div class="panel muted">Loading games…</div>';
    if (a.err) return h2 + '<div class="panel muted">' + esc(a.err) + '</div>';
    const sy = a.sync || {};
    const status = sy.keySet ? 'The Odds API is connected. ' + (sy.at ? 'Last update ' + U.rel(sy.at) + (sy.ok === false ? ' had a problem: ' + esc(sy.error) : ' (' + sy.added + ' new, ' + sy.updated + ' changed)') + '.' : 'First update runs a few seconds after the server starts.') + (sy.remaining != null ? ' Credits left this month: ' + sy.remaining + '.' : '') + (sy.slowed ? ' The games list started using credits, so updates slowed to every 12 hours.' : '')
      : 'The Odds API isn’t connected (add ODDS_API_KEY in Railway Variables). Until then, only games you add here are on the schedule.';
    const local = (t) => { const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
    const rows = (a.games || []).slice(0, 150).map((g) => '<tr><td style="white-space:nowrap">' + esc(gameWhen(g.startsAt)) + '</td><td>' + esc(U.sport(g.sport).label) + '</td><td>' + esc(g.away + ' @ ' + g.home) + '</td><td>' + (g.source === 'odds' ? (g.locked ? 'Odds API · edited' : 'Odds API') : 'Added by admin') + '</td><td>' + (g.status === 'scheduled' ? '<span class="badge outline">Scheduled</span>' : '<span class="badge lost">' + esc(g.status.toUpperCase()) + '</span>') + '</td>' +
      '<td><div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><input class="input" type="datetime-local" style="height:36px;width:200px" id="ag-t-' + esc(g.id) + '" value="' + local(g.startsAt) + '" aria-label="New start time"><button class="btn btn-sm btn-quiet" data-act="ag-time" data-id="' + esc(g.id) + '">Save time</button>' +
      (g.status === 'scheduled' ? '<button class="btn btn-sm btn-quiet" data-act="ag-status" data-id="' + esc(g.id) + '" data-v="postponed">Postpone</button>' : '<button class="btn btn-sm btn-quiet" data-act="ag-status" data-id="' + esc(g.id) + '" data-v="scheduled">Back on</button>') + '</div></td></tr>').join('');
    return h2 + '<div class="panel" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><span class="muted" style="flex:1;min-width:220px;font-size:14px">' + status + '</span>' + (sy.keySet ? '<button class="btn btn-sm btn-gold" data-act="ag-sync">Update now</button>' : '') + '</div>' +
      '<div class="panel" style="margin-top:12px;display:flex;flex-direction:column;gap:10px"><div class="lab">Add a game</div><div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<select class="input" id="ag-sport" style="width:150px" aria-label="Sport">' + U.SPORTS.map((x) => '<option value="' + x.id + '">' + esc(x.label) + '</option>').join('') + '</select>' +
      '<input class="input" id="ag-away" placeholder="Away team" style="flex:1;min-width:140px" maxlength="60"><input class="input" id="ag-home" placeholder="Home team" style="flex:1;min-width:140px" maxlength="60"><input class="input" id="ag-start" type="datetime-local" style="width:210px" aria-label="Start time"><button class="btn btn-sm btn-gold" data-act="ag-add">Add game</button></div></div>' +
      '<div class="panel" style="margin-top:12px;display:flex;flex-direction:column;gap:10px"><div class="lab">Upload a season (CSV)</div><span class="muted" style="font-size:13px">One game per line: <code>sport,away,home,start</code>, for example <code>nfl,Bills,Chiefs,2026-12-13T16:25:00-05:00</code> (−05:00 is Eastern time in winter, −04:00 in summer). Sports: ' + U.SPORTS.map((x) => x.id).join(', ') + '.</span>' +
      '<textarea class="input" id="ag-csv" rows="4" placeholder="sport,away,home,start"></textarea><div><button class="btn btn-sm btn-gold" data-act="ag-import">Upload games</button></div></div>' +
      '<div class="panel scroll-x" style="margin-top:12px">' + (rows ? '<table class="tbl"><thead><tr><th>When</th><th>Sport</th><th>Game</th><th>From</th><th>Status</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>' : '<div class="muted">No upcoming games yet.</div>') + '</div>' +
      '<p class="muted" style="font-size:13px">' + (a.games || []).length + ' upcoming games. Games you edit here are never changed by the automatic update.</p>';
  }

  function viewAdmin() {
    const u = me();
    if (!u) return shell('', needLogin('#/admin'));
    if (!isAdmin()) return shell('', '<div class="page slim"><div class="panel empty"><h1 class="title">Admins only</h1><a class="btn btn-gold" href="#/">Back home</a></div></div>');
    const st = S.state;
    const bettors = S.bettors();
    const subsCount = bettors.reduce((a, b) => a + (b.subs || 0), 0);
    const gross = bettors.reduce((a, b) => a + (b.subs || 0) * b.price, 0);
    const card = bettors.reduce((a, b) => a + (b.subs || 0) * (b.price * 0.029 + 0.30), 0);
    const platform = gross * 0.2 - card;
    const pending = st.users.filter((x) => x.verify === 'pending');
    const reports = st.reports.filter((r) => r.status === 'open');
    const reportRow = (r) => {
      let what = '';
      if (r.kind === 'slip') { const sl = S.slip(r.target); what = sl ? esc(sl.bettor) + '’s slip: ' + esc(sl.legs.map((l) => l.pick).join(', ')) : 'Slip (already removed)'; }
      else if (r.kind === 'message') { const m = S.messages(r.handle).find((x) => x.id === r.target); what = m ? esc(m.user) + ' in ' + esc(r.handle) + '’s room: “' + esc(m.text) + '”' : 'Message (already removed)'; }
      else what = 'Profile @' + esc(r.target);
      const offender = r.kind === 'message' ? r.user : r.handle;
      return '<tr><td>' + U.rel(r.at) + '</td><td>' + what + '</td><td>' + esc(r.reason) + '</td><td>@' + esc(r.by) + '</td><td><div style="display:flex;gap:6px;flex-wrap:wrap">' + (r.kind !== 'profile' ? '<button class="btn btn-sm btn-danger" data-act="admin-remove" data-id="' + esc(r.id) + '">Remove</button>' : '') + (S.findUser(offender) ? '<button class="btn btn-sm btn-quiet" data-act="admin-strike" data-id="' + esc(r.id) + '" data-user="' + esc(offender) + '">Strike</button>' : '') + '<button class="btn btn-sm btn-quiet" data-act="admin-dismiss" data-id="' + esc(r.id) + '">Dismiss</button></div></td></tr>';
    };
    return shell('', '<div class="page r"><div class="page-head"><div><h1 class="title">Admin</h1><div class="subtitle">Approve bettors, handle reports and watch revenue.</div></div></div>' +
      '<div class="grid-cards" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr))">' +
      [['Bettors', bettors.length], ['Paid subscriptions', subsCount.toLocaleString()], ['Fans pay / month', U.money(gross)], ['Platform keeps / month (after card fees, approx.)', U.money(platform)]].map(([l, v]) => '<div class="panel"><div class="lab">' + l + '</div><div class="display gold" style="font-size:28px;font-weight:700;margin-top:6px">' + v + '</div></div>').join('') + '</div>' +
      '<p class="muted" style="font-size:12px;margin:8px 0 0">' + (S.live ? 'From active subscriptions right now.' : 'Sample numbers.') + ' 20% platform cut, card fees estimated at 2.9% + $0.30 per subscription.</p>' +
      '<h2 class="display" style="margin:32px 0 12px;font-size:22px">ID checks waiting (' + pending.length + ')</h2>' +
      (pending.length ? '<div class="panel scroll-x"><table class="tbl"><thead><tr><th>Bettor</th><th>Account state</th><th>ID state</th><th>Age on ID</th><th></th></tr></thead><tbody>' + pending.map((x) => '<tr><td>@' + esc(x.username) + '</td><td>' + esc(x.state || '—') + '</td><td>' + esc(x.idState || '—') + (x.idState && x.idState === x.state ? ' <span class="gold">✓</span>' : '') + '</td><td>' + (x.birthday ? M.ageFrom(x.birthday) : '—') + '</td><td><div style="display:flex;gap:6px"><button class="btn btn-sm btn-gold" data-act="admin-verify" data-user="' + esc(x.username) + '" data-v="verified">Approve</button><button class="btn btn-sm btn-quiet" data-act="admin-verify" data-user="' + esc(x.username) + '" data-v="none">Reject</button></div></td></tr>').join('') + '</tbody></table></div>' : '<div class="panel muted">No ID checks waiting.</div>') +
      '<h2 class="display" style="margin:32px 0 12px;font-size:22px">Open reports (' + reports.length + ')</h2>' +
      (reports.length ? '<div class="panel scroll-x"><table class="tbl"><thead><tr><th>When</th><th>What</th><th>Reason</th><th>From</th><th></th></tr></thead><tbody>' + reports.map(reportRow).join('') + '</tbody></table></div>' : '<div class="panel muted">' + (S.live ? 'No open reports.' : 'No open reports. Use any Report button to try this out.') + '</div>') +
      '<p class="muted" style="font-size:13px">' + (S.live ? 'Strikes: 3 strikes and the account is banned and logged out.' : 'Strike rule in this demo: 3 strikes and the account is banned. The plan still has to settle the real rule.') + '</p>' +
      (S.live ? '<h2 class="display" style="margin:32px 0 12px;font-size:22px">Email</h2><div class="panel" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><span class="muted" style="flex:1;min-width:200px">Send a test email to your own address to check that confirmation and reset emails go out.</span><button class="btn btn-sm btn-gold" data-act="admin-test-email">Send test email</button></div>' : '') +
      (S.live ? adminGames() : '') +
      (S.live && me().role === 'bettor' && S.testMode && S.testMode() ? '<h2 class="display" style="margin:32px 0 12px;font-size:22px">Your test slips</h2><div class="panel" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><span class="muted" style="flex:1;min-width:200px">Tried posting while setting up? Delete every slip on <b>your own</b> bettor page for good, so your record starts at 0–0. Only works before real payments are turned on.</span><button class="btn btn-danger btn-sm" data-act="wipe-mine">Delete my slips</button></div>' : '') +
      (S.live ? '<h2 class="display" style="margin:32px 0 12px;font-size:22px">Backups</h2><div class="panel" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><span class="muted" style="flex:1;min-width:200px">The server saves a full copy of the database every day and keeps the last 7. Download one about once a week and keep it somewhere safe (your computer or Google Drive). It contains user info, so don’t share it.</span><a class="btn btn-line btn-sm" href="/api/admin/backup" download>Download a backup</a></div>' : '') +
      (S.live ? '<h2 class="display" style="margin:32px 0 12px;font-size:22px">Test accounts</h2><div class="panel" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><span class="muted" style="flex:1;min-width:200px">A test bettor and a test fan for trying posting, live bets and subscriptions. Hidden from the public, no founding spot, no emails.</span><button class="btn btn-line btn-sm" data-act="admin-test-accounts">Create test accounts</button></div>' : '') +
      '<h2 class="display" style="margin:32px 0 12px;font-size:22px">Accounts</h2><div class="panel scroll-x"><table class="tbl"><thead><tr><th>User</th><th>State</th><th>Type</th><th>ID</th><th>Last pay location</th><th>Strikes</th><th>Status</th>' + (S.live ? '<th>Founding</th>' : '') + '</tr></thead><tbody>' +
      st.users.map((x) => '<tr><td>@' + esc(x.username) + '</td><td>' + esc(x.state || '—') + '</td><td>' + esc(x.role + (x.admin ? ' + admin' : '')) + '</td><td>' + (x.role === 'admin' ? '—' : esc(x.verify) + (x.idState ? ' (' + esc(x.idState) + ')' : '') +
          (S.live && S.testMode && S.testMode() && x.verify !== 'verified' ? ' <button class="btn btn-sm btn-quiet" data-act="admin-verify" data-user="' + esc(x.username) + '" data-v="verified" title="Test mode only: lets this account make test subscriptions">Verify (test)</button>' : '')) + '</td><td>' + (x.lastLoc ? esc(x.lastLoc.code) + ' · ' + U.rel(x.lastLoc.at) + (x.lastLoc.how === 'demo' ? ' (demo pick)' : '') : '—') + '</td><td>' + (x.strikes || 0) + '</td><td>' + (x.banned ? '<span class="badge lost">BANNED</span>' : '<span class="badge outline">Active</span>') + '</td>' +
        (S.live ? '<td>' + (x.role !== 'bettor' ? '—' : x.founding ? '<span class="founding">★ #' + x.founding + '</span> <button class="btn btn-sm btn-quiet" data-act="admin-founding" data-user="' + esc(x.username) + '" data-v="0">Remove</button>' : '<button class="btn btn-sm btn-quiet" data-act="admin-founding" data-user="' + esc(x.username) + '" data-v="1">Give badge</button>') + '</td>' : '') + '</tr>').join('') + '</tbody></table></div></div>');
  }

  // ---------- chat emoji picker ----------
  const EMOJI = [
    ['Reactions', '🔥 💯 😂 🤣 😎 🙌 👏 👀 😤 😱 😭 🥶 🤯 🫡 🙏 💪 👍 👎 ❤️ 💀'],
    ['Sports', '🏈 🏀 ⚾ 🏒 ⚽ 🥊 🥋 🎾 ⛳ 🏆 🥇 🏟️ 📣 ⏱️'],
    ['Betting', '💰 💵 🤑 💸 📈 📉 🎯 🔒 🍀 🎲 ✅ ❌ 🐐 🚀 🧊 🪙']
  ];
  function emojiPanel(id, act, base) {
    id = id || 'emoji-panel';
    return '<div class="emoji-panel' + (id === 'emoji-panel' ? '' : ' emoji-pop') + '" id="' + id + '" role="group" aria-label="Emoji" hidden>' + EMOJI.map(([name, list]) =>
      '<div class="emoji-group"><div class="lab">' + name + '</div><div class="emoji-grid">' + list.split(' ').map((e) => '<button type="button" data-act="' + (act || 'emoji-pick') + '" data-v="' + e + '"' + (base ? ' data-base="' + esc(base) + '"' : '') + ' aria-label="' + e + '">' + e + '</button>').join('') + '</div></div>').join('') + '</div>';
  }
  function emojiClose() { document.querySelectorAll('.emoji-panel').forEach((p) => { p.hidden = true; }); document.querySelectorAll('[aria-controls$="emoji-panel"]').forEach((b) => b.setAttribute('aria-expanded', 'false')); }

  // ---------- real payments (server/) ----------
  async function realCheckout(el, h) {
    el.disabled = true; el.textContent = 'Opening secure checkout…';
    try {
      // Dev servers only: tell the server the demo ID + location checks passed. Real vendors report these to the server directly.
      await API.call('/api/dev/checks', { state: ui.locOk.code }).catch(() => {});
      const r = await API.call('/api/fan/checkout', { handle: h });
      location.href = r.url; // Stripe Checkout
    } catch (x) {
      el.disabled = false; el.textContent = 'Try again';
      const m = document.querySelector('.modal p'); if (m) m.textContent = x.message; else U.toast(x.message);
    }
  }
  // Back from Stripe Checkout. Access is turned on by the server's webhook, so wait for it to show up.
  async function confirmCheckout(h) {
    if (confirmCheckout.busy) return; confirmCheckout.busy = true;
    U.toast('Payment received. Turning on your subscription…');
    for (let i = 0; i < 8; i++) {
      try {
        const subs = await API.call('/api/fan/subscriptions');
        const hit = subs.find((x) => x.handle.toLowerCase() === h.toLowerCase() && ['active', 'trialing'].indexOf(x.status) >= 0);
        if (hit) {
          S.subscribe(hit.handle); const rec = S.mySubs()[hit.handle]; if (rec) { rec.renews = hit.currentPeriodEnd; rec.price = hit.amount / 100; rec.stripe = hit.id; S.save(); }
          confirmCheckout.busy = false; U.toast('Subscribed to ' + hit.handle); go('#/u/' + hit.handle); return;
        }
      } catch (x) { /* keep waiting */ }
      await new Promise((r) => setTimeout(r, 2000));
    }
    confirmCheckout.busy = false;
    U.toast('Your payment went through. It can take a minute to show up; refresh shortly.');
  }
  function viewPayouts(params) {
    const block = bettorOnly('#/settings/payouts'); if (block) return block;
    const head = '<div class="page-head"><div><h1 class="title">Payouts</h1><div class="subtitle">You keep 80% of every subscription. Stripe sends it to your bank.</div></div></div>';
    if (!API.on()) {
      return shell('', '<div class="page slim r">' + head + '<div class="panel" style="display:flex;flex-direction:column;gap:12px"><b>Demo mode</b><p style="margin:0" class="muted">In the live site, this page connects your bank through Stripe: you confirm your identity, add a bank account and tax info once, and payouts arrive automatically. Chalk &amp; Gold never sees your bank details.</p></div></div>');
    }
    const note = params.done ? '<div class="banner" style="margin-bottom:16px">' + I.check(18) + '<div>Thanks! Stripe is checking your details. This usually takes a few minutes.</div></div>' : params.refresh ? '<div class="banner warn" style="margin-bottom:16px">' + I.shield(18) + '<div>That setup link expired. Start again below; your progress was saved.</div></div>' : '';
    return shell('', '<div class="page slim r">' + head + note + '<div class="panel" id="payouts-box" style="display:flex;flex-direction:column;gap:14px"><p class="muted" style="margin:0">Checking your payout status…</p></div>' +
      '<p class="muted" style="font-size:13px;margin-top:16px">Payouts are handled by Stripe. You’ll confirm your identity, add a bank account and give tax info once. Stripe sends your 1099 at tax time.</p></div>');
  }
  async function payoutsMount() {
    const box = document.getElementById('payouts-box'); if (!box || !API.on()) return;
    let s;
    try { s = await API.call('/api/bettor/status'); }
    catch (x) { box.innerHTML = '<p class="bad" style="margin:0">' + esc(x.message) + '</p>'; return; }
    if (!document.body.contains(box)) return;
    const row = (k, v) => '<div class="kv"><span class="k">' + k + '</span><span>' + v + '</span></div>';
    const price = me() && S.bettor(me().username) ? S.bettor(me().username).price : null;
    box.innerHTML =
      row('Payout account', s.onboarded ? (s.canTakeSubscribers ? '<b class="gold">✓ Ready</b>' : 'In review' + (s.openRequirements ? ' · ' + s.openRequirements + ' item(s) to finish' : '')) : 'Not set up') +
      row('Monthly price on Stripe', s.price ? U.money(s.price) : (price ? 'Not synced yet. <a href="#/settings/price">Save your price</a>' : 'Not set')) +
      (s.pendingPrice ? row('Price change', U.money(s.pendingPrice.price) + ' from ' + U.day(s.pendingPrice.effectiveAt)) : '') +
      (!s.onboarded || !s.canTakeSubscribers ? '<button class="btn btn-gold" data-act="payouts-connect">' + (s.onboarded ? 'Finish setup' : 'Set up payouts') + '</button>' : '') +
      (s.onboarded ? '<button class="btn btn-line" data-act="payouts-dashboard">Open my Stripe dashboard</button>' : '');
  }

  // ---------- policy pages ----------
  function overLimit(h) {
    const u = me(); const lim = S.rgLimit(u); if (!lim) return false;
    const b = S.bettor(h); const already = S.mySubs()[h] && S.mySubs()[h].status === 'active';
    if (already || S.monthlySpend() + b.price <= lim) return false;
    U.modal('<h2>Over your monthly limit</h2><p>This subscription (' + U.money(b.price) + '/month) would take you to ' + U.money(S.monthlySpend() + b.price) + ', over the ' + U.money(lim) + ' limit you set.</p><p class="fine">You can change your limit on the Responsible Gaming page. Raising it takes 24 hours.</p><div class="modal-actions"><button class="btn btn-quiet" data-act="close-modal">OK</button><a class="btn btn-gold" href="#/legal/responsible-gaming">See my limits</a></div>');
    return true;
  }
  function rgTools() {
    const u = me();
    if (!u) return '<div class="panel legal-tools"><h2 class="display">Your tools</h2><p>Log in to set a monthly spending limit, take a break, or self-exclude.</p><a class="btn btn-gold btn-sm" href="#/login?next=' + encodeURIComponent('#/legal/responsible-gaming') + '">Log in</a></div>';
    const lim = S.rgLimit(u), nx = u.rg && u.rg.limitNext;
    return '<div class="panel legal-tools"><h2 class="display">Your tools</h2>' +
      '<div class="lab">Monthly subscription limit</div><p>You’re spending <b>' + U.money(S.monthlySpend()) + '/month</b>' + (lim ? ' of your <b>' + U.money(lim) + '</b> limit.' : '. No limit set.') + (nx ? ' <span class="gold">' + (nx.amount ? 'Changing to ' + U.money(nx.amount) : 'Limit removed') + ' on ' + U.day(nx.from) + '.</span>' : '') + '</p>' +
      '<div class="rg-row"><label class="sr" for="rg-limit">Monthly limit in dollars</label><div class="input-prefix">$<input class="input" id="rg-limit" inputmode="numeric" placeholder="No limit" value="' + (lim || '') + '"></div><button class="btn btn-gold btn-sm" data-act="rg-limit">Save limit</button></div>' +
      '<p class="fine">Lowering takes effect now. Raising or removing it takes 24 hours.</p>' +
      '<div class="lab" style="margin-top:12px">Take a break or self-exclude</div><p>Lock your account for a set time. You’ll be logged out right away.</p>' +
      '<div class="rg-row"><label class="sr" for="rg-len">How long</label><select class="input" id="rg-len"><option value="break:1">24 hours (break)</option><option value="break:7">7 days (break)</option><option value="break:30">30 days (break)</option><option value="exclude:182">6 months (self-exclusion)</option><option value="exclude:365">1 year (self-exclusion)</option><option value="exclude:1825">5 years (self-exclusion)</option></select><button class="btn btn-danger btn-sm" data-act="rg-break">Start</button></div>' +
      '<p class="fine">Self-exclusion also cancels all your subscriptions and can’t be ended early.</p></div>';
  }
  function viewLegal(id) {
    const L = window.CNG_LEGAL; const pg = id ? L.page(id) : null;
    const nav = '<nav class="legal-nav" aria-label="Policies">' + L.PAGES.map((p) => '<a href="#/legal/' + p.id + '"' + (pg && p.id === pg.id ? ' aria-current="page"' : '') + '>' + esc(p.title) + '</a>').join('') + '</nav>';
    const draft = '<div class="banner warn legal-draft">' + I.shield(18) + '<div><b>Draft for review.</b> These policies are a starting point, not legal advice. Have a lawyer licensed in your state review them, and fill in the highlighted items, before launch.</div></div>';
    if (!pg) {
      return shell('', '<div class="page legal r"><div class="page-head"><div><h1 class="title">Policies</h1><div class="subtitle">The rules for using Chalk &amp; Gold</div></div></div>' + draft +
        '<div class="legal-grid">' + L.PAGES.map((p) => '<a class="panel legal-card" href="#/legal/' + p.id + '"><b>' + esc(p.title) + '</b><span class="muted">' + esc(p.short) + '</span></a>').join('') + '</div></div>');
    }
    const toc = pg.sections.length > 4 ? '<div class="panel legal-toc"><div class="lab">On this page</div>' + pg.sections.map((s, i) => '<button type="button" class="link-btn" data-act="legal-jump" data-v="ls' + i + '">' + esc(s[0]) + '</button>').join('') + '</div>' : '';
    return shell('', '<div class="page legal r"><div class="legal-layout"><aside>' + nav + '</aside><article class="legal-body">' +
      '<a href="#/legal" class="muted" style="font-size:14px;font-weight:600">← All policies</a><h1 class="title">' + esc(pg.title) + '</h1><div class="subtitle">Effective ' + esc(L.CO.effective) + '</div>' + draft +
      (pg.id === 'responsible-gaming' ? rgTools() : '') + toc +
      pg.sections.map((s, i) => '<section id="ls' + i + '"><h2>' + esc(s[0]) + '</h2>' + s[1] + '</section>').join('') + '</article></div></div>');
  }
  function legalMount(id) {
    const st = document.getElementById('legal-states');
    if (st) {
      const label = { legal: 'Legal (online)', retail: 'In person only', none: 'Not legal yet' };
      st.innerHTML = '<div class="scroll-x"><table class="tbl"><thead><tr><th>State</th><th>Minimum age</th><th>Sports betting</th></tr></thead><tbody>' +
        ST.STATES.map((x) => '<tr><td>' + esc(x.name) + '</td><td>' + x.age + '+</td><td>' + label[x.status] + (x.note ? '<div class="muted" style="font-size:12px">' + esc(x.note) + '</div>' : '') + '</td></tr>').join('') +
        '</tbody></table></div><p class="fine">Laws change. Last checked ' + esc(ST.UPDATED) + '. Minimum age to join is never under 18.</p>';
    }
    const cf = document.getElementById('contact-form');
    if (cf) {
      const u = me();
      cf.innerHTML = '<div class="panel" style="display:flex;flex-direction:column;gap:14px;padding:20px">' +
        '<div class="field"><label class="lab" for="ct-topic">Topic</label><select class="input" id="ct-topic"><option>Account or login</option><option>Billing or refund</option><option>Report a problem or user</option><option>Privacy request</option><option>Responsible gaming</option><option>Something else</option></select></div>' +
        '<div class="field"><label class="lab" for="ct-email">Your email</label><input class="input" id="ct-email" type="email" autocomplete="email" value="' + esc(u ? u.email : '') + '"></div>' +
        '<div class="field"><label class="lab" for="ct-msg">Message</label><textarea class="input" id="ct-msg" rows="5" maxlength="2000"></textarea></div>' +
        '<div class="hint bad" id="ct-err" role="alert"></div><button class="btn btn-gold" style="align-self:flex-start" data-act="contact-send">Send message</button></div>';
    }
  }

  // ================= router =================
  function parse() {
    const raw = location.hash.replace(/^#/, '') || '/';
    const [path, qs] = raw.split('?');
    const params = {}; (qs || '').split('&').filter(Boolean).forEach((kv) => { const [k, v] = kv.split('='); params[decodeURIComponent(k)] = decodeURIComponent(v || ''); });
    return { parts: path.split('/').filter(Boolean).map(decodeURIComponent), params };
  }
  function render() {
    closeMenus(); U.closeModal();
    const { parts, params } = parse();
    const [a, b, c] = parts;
    let html, title = 'Chalk & Gold';
    if (!a && !me()) { go('#/signup'); return; }
    if (!a) { const u = me(); const hasFollow = u && (u.role === 'bettor' || Object.keys(S.mySubs()).some((h) => S.isSubscribed(h)) || (u.follows || []).concat(u.notifyFree || []).some((h) => S.bettor(h))); html = viewFeed(hasFollow ? 'following' : 'discover'); }
    else if (a === 'following') html = viewFeed('following');
    else if (a === 'top') { html = viewFeed('top'); title = 'Top records \u00b7 Chalk & Gold'; }
    else if (a === 'discover') { html = viewFeed('discover'); title = 'Discover · Chalk & Gold'; }
    else if (a === 'leaderboard') { html = viewLeaderboard(); title = 'Leaderboard · Chalk & Gold'; }
    else if (a === 'u' && b) {
      title = b + ' · Chalk & Gold';
      if (c === 'subscribe') html = viewSubscribe(b);
      else if (c === 'chat') html = viewChat(b, parts[3]);
      else html = viewProfile(b, c);
    }
    else if (a === 'me') { html = viewMe(b); title = 'My profile · Chalk & Gold'; }
    else if (a === 'subscriptions') { html = viewSubscriptions(); title = 'Subscriptions · Chalk & Gold'; }
    else if (a === 'become-bettor') { if (!me()) { go('#/signup?role=bettor'); return; } html = viewBecomeBettor(); title = 'Become a bettor · Chalk & Gold'; }
    else if (a === 'signup') { if (me()) { go(params.role === 'bettor' && me().role === 'fan' ? '#/become-bettor' : '#/'); return; } html = viewSignup(params); title = 'Sign up · Chalk & Gold'; }
    else if (a === 'forgot') { html = viewForgot(); title = 'Reset password · Chalk & Gold'; }
    else if (a === 'reset') { html = viewReset(params); title = 'New password · Chalk & Gold'; }
    else if (a === 'login') { if (me()) { go(params.next || '#/'); return; } html = viewLogin(params); title = 'Log in · Chalk & Gold'; }
    else if (a === 'post') { html = viewPost(); title = 'Post a slip · Chalk & Gold'; }
    else if (a === 'settings' && b === 'profile') html = viewEditProfile();
    else if (a === 'settings' && b === 'price') html = viewPrice();
    else if (a === 'settings' && b === 'payouts') { html = viewPayouts(params); title = 'Payouts \u00b7 Chalk & Gold'; }
    else if (a === 'settings' && b === 'security') { html = viewSecurity(); title = 'Security \u00b7 Chalk & Gold'; }
    else if (a === 'settings' && b === 'books') { html = viewBooks(); title = 'My sportsbooks \u00b7 Chalk & Gold'; }
    else if (a === 'verify') html = viewVerify(params);
    else if (a === 'invite') html = viewInvite();
    else if (a === 'share' && b) html = viewShare(b);
    else if (a === 'legal') { html = viewLegal(b); const pg = window.CNG_LEGAL.page(b); title = (pg ? pg.title : 'Policies') + ' \u00b7 Chalk & Gold'; }
    else if (a === 'admin') { html = viewAdmin(); title = 'Admin · Chalk & Gold'; }
    else html = shell('', '<div class="page slim"><div class="panel empty"><h1 class="title">Page not found</h1><a class="btn btn-gold" href="#/">Back home</a></div></div>');
    if (html === '') return;
    document.title = title;
    app.innerHTML = html;
    if (a === 'signup') signupCheck();
    if (a === 'legal') legalMount(b);
    if (a === 'settings' && b === 'payouts') payoutsMount();
    if (a === 'u' && params.subscribed && params.session_id && API.on()) confirmCheckout(b);
    const msgs = document.getElementById('msgs'); if (msgs) msgs.scrollTop = msgs.scrollHeight;
    if (!render.keepScroll) window.scrollTo(0, 0);
    render.keepScroll = false;
  }
  const rerender = () => { render.keepScroll = true; const y = window.scrollY; render(); window.scrollTo(0, y); };

  // ================= events =================
  // ----- tail a slip -----
  function slipText(sl) {
    const b = S.bettor(sl.bettor);
    return b.handle + ' · ' + U.sport(sl.sport).label + ' ' + kindLabel(sl).toLowerCase() + ' (' + U.slipOdds(sl).replace('−', '-') + ')\n' +
      sl.legs.map((l, i) => (sl.legs.length > 1 ? (i + 1) + '. ' : '') + l.pick + ' (' + String(l.odds).replace('−', '-') + ')').join('\n') +
      '\n' + U.startText(sl) + ' · ' + b.handle + ' staked ' + U.money(sl.stake) + '\nvia Chalk & Gold · ' + SITE + '/' + b.handle.toLowerCase();
  }
  function markTailed(id) { if (id && !S.reacted('tail:' + id)) { S.toggleReact('tail:' + id); ui.tailDirty = true; } }
  function tailModal(id) {
    const sl = S.slip(id); if (!sl || !canSee(sl)) return;
    const u = me(); const st = ST.byCode(u.state);
    ui.tailId = id; ui.tailDirty = false;
    const mine = (u.books || []).map(bookById).filter(Boolean);
    const list = mine.length ? mine : BOOKS.slice(0, 4);
    const share = sl.shareUrl ? bookForUrl(sl.shareUrl) : null;
    const noBetting = st && st.status === 'none';
    const lines = sl.legs.length + 4;
    const box = U.modal('<h2>Tail ' + esc(sl.bettor) + '’s slip</h2>' +
      '<label class="sr" for="tail-text">Picks to copy</label><textarea class="input" id="tail-text" readonly rows="' + lines + '" style="font-size:14px;resize:none">' + esc(slipText(sl)) + '</textarea>' +
      '<button class="btn btn-line" data-act="tail-copy">Copy picks</button>' +
      (noBetting ? '<div class="banner warn" style="font-size:13px">' + I.shield(18) + '<div>Sports betting isn’t legal in ' + esc(st.name) + ', so sportsbook links are hidden. Only bet where it’s legal for you.</div></div>'
        : (share ? '<a class="btn btn-gold" href="' + esc(share.url) + '" target="_blank" rel="noopener noreferrer" data-act="tail-open">Open this bet in ' + esc(share.book.name) + '</a><p class="muted" style="font-size:12px;margin:0">' + esc(sl.bettor) + ' shared this link from ' + esc(share.book.name) + '. It may only open the bet in their state; if it doesn’t, paste the picks instead.</p>' : '') +
          '<div class="lab" style="margin-top:4px">' + (share ? 'Or open your sportsbook' : 'Open your sportsbook, then paste the picks') + '</div><div class="pills">' + list.map((bk) => '<a class="chip" href="' + esc(bk.url) + '" target="_blank" rel="noopener noreferrer" data-act="tail-open">' + esc(bk.name) + '</a>').join('') + '</div>' +
          '<a href="#/settings/books" style="font-size:13px;font-weight:600">' + (mine.length ? 'Change my sportsbooks' : 'Pick your sportsbooks') + '</a>') +
      '<p class="fine" style="text-align:left">Bet only what you can afford to lose. Not betting advice. Sportsbooks available to you depend on your state. Gambling problem? Call 1-800-GAMBLER.</p>' +
      '<div class="modal-actions">' + (S.reacted('tail:' + id) ? '<button class="btn btn-quiet" data-act="tail-stop">Stop tailing</button>' : '') + '<button class="btn btn-gold" data-act="close-modal">Done</button></div>', { label: 'Tail this slip' });
    return box;
  }

  function viewBooks() {
    const u = me(); if (!u) return shell('', needLogin('#/settings/books'));
    const mine = u.books || [];
    const st = ST.byCode(u.state);
    return shell('', '<div class="page slim r"><div class="page-head"><div><h1 class="title">My sportsbooks</h1><div class="subtitle">These show as buttons when you tail a slip.</div></div></div>' +
      (st && st.status === 'none' ? '<div class="banner warn" style="margin-bottom:16px">' + I.shield(18) + '<div>Sports betting isn’t legal in ' + esc(st.name) + ' yet, so sportsbook buttons stay hidden there.</div></div>' : '') +
      '<div class="pills">' + BOOKS.map((bk) => { const on = mine.indexOf(bk.id) >= 0; return '<button type="button" class="chip' + (on ? '' : ' chalk') + '" aria-pressed="' + on + '" data-act="book-toggle" data-v="' + bk.id + '">' + (on ? I.check(14) : '') + esc(bk.name) + '</button>'; }).join('') + '</div>' +
      '<p class="muted" style="font-size:13px;margin-top:16px">Which books you can use depends on your state. Chalk &amp; Gold isn’t paid by any sportsbook.</p></div>');
  }

  // ----- device location check at payment -----
  const DEMO_LOCATION_FALLBACK = !S.live; // demo only: lets testers pick a state when the browser can't share location. Always off on the live site.
  function locIntro(h, mode) {
    U.modal('<h2>Confirm where you are</h2><p>Before you pay, we check which state your device is in right now, so the age rule for that state applies. Your browser will ask to share your location.</p><p class="muted" style="font-size:13px">We only keep the state and the time of the check, never your exact location.</p><div class="modal-actions"><button class="btn btn-quiet" data-act="close-modal">Cancel</button><button class="btn btn-gold" data-act="loc-go" data-h="' + esc(h) + '" data-mode="' + mode + '">Share my location</button></div>', { label: 'Location check' });
  }
  function locBody(html) { const m = document.querySelector('.modal'); if (m) { m.innerHTML = html; const f = m.querySelector('button, select'); if (f) f.focus(); } }
  function locResult(h, mode, code, how) {
    const u = me(); const loc = ST.byCode(code); const home = ST.byCode(u.idState || u.state);
    const need = Math.max(ST.minAge(code), ST.minAge(u.idState || u.state)); const age = M.ageFrom(u.birthday);
    S.updateUser(u.username, { lastLoc: { code, at: Date.now(), how } });
    if (age < need) {
      locBody('<h2>Not available where you are</h2><p>Your device is in ' + esc(loc.name) + ', where the minimum age is ' + ST.minAge(code) + '. You can subscribe when you’re somewhere you meet the age rule' + (home && home.code !== code ? ' (your home state, ' + esc(home.name) + ', is ' + home.age + '+)' : '') + '.</p><div class="modal-actions"><button class="btn btn-gold" data-act="close-modal">OK</button></div>');
      return;
    }
    ui.locOk = { h, code, at: Date.now() };
    const b = S.bettor(h);
    locBody('<h2>' + (mode === 'resub' ? 'Resubscribe to ' : 'Subscribe to ') + esc(b.handle) + '</h2><div class="banner" style="font-size:14px">' + I.check(18) + '<div>Location checked: <b>' + esc(loc.name) + '</b>' + (how === 'demo' ? ' (demo pick)' : '') + '</div></div><p>Demo: no card is charged. In the live site this opens [Payment Provider]’s secure checkout for ' + U.money(mode === 'resub' && S.mySubs()[h] ? S.mySubs()[h].price : b.price, true) + '/month.</p><div class="modal-actions"><button class="btn btn-quiet" data-act="close-modal">Cancel</button><button class="btn btn-gold" data-act="pay-yes" data-h="' + esc(h) + '" data-mode="' + mode + '">' + (mode === 'resub' ? 'Resubscribe' : 'Subscribe') + '</button></div>');
  }
  function locError(h, mode, err) {
    const msg = err.code === 'denied' ? 'Location is turned off for this site. To subscribe, allow location for Chalk & Gold in your browser settings, then try again.'
      : err.code === 'timeout' ? 'Your device took too long to find its location. Check that location services are on, then try again.'
      : err.code === 'unsupported' ? 'This browser can’t share its location. Try a different browser or your phone.'
      : err.code === 'outside' ? 'Your device appears to be outside the 50 states and DC' + (err.name ? ' (' + esc(err.name) + ')' : '') + '. Subscriptions are only available inside the US states and DC.'
      : 'We couldn’t confirm your location. Try again.';
    const demo = DEMO_LOCATION_FALLBACK && err.code !== 'outside' ? '<div class="demo-box" style="display:flex;flex-direction:column;gap:8px"><b class="gold">Demo only</b><span>Browser location often doesn’t work inside previews. Pick a state to keep testing:</span><label class="sr" for="loc-demo">Pretend I’m in</label><select class="input" id="loc-demo">' + ST.STATES.map((x) => '<option value="' + x.code + '"' + (x.code === (me().idState || me().state) ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('') + '</select><button class="btn btn-line btn-sm" data-act="loc-demo" data-h="' + esc(h) + '" data-mode="' + mode + '">Use this state</button></div>' : '';
    locBody('<h2>' + (err.code === 'outside' ? 'Outside the US' : 'Location needed') + '</h2><p>' + msg + '</p>' + demo + '<div class="modal-actions"><button class="btn btn-quiet" data-act="close-modal">Cancel</button>' + (err.code !== 'outside' ? '<button class="btn btn-gold" data-act="loc-go" data-h="' + esc(h) + '" data-mode="' + mode + '">Try again</button>' : '') + '</div>');
  }

  function reportModal(d) {
    if (!me()) { go('#/login'); return; }
    const reasons = d.kind === 'slip' ? ['Fake or edited slip', 'Posted after the game started', 'Spam or selling picks elsewhere', 'Something else'] : d.kind === 'message' ? ['Hate, slurs or harassment', 'Spam or scam', 'Sexual or violent content', 'Something else'] : ['Offensive name or bio', 'Pretending to be someone else', 'Fake record', 'Something else'];
    const box = U.modal('<h2>Report this ' + (d.kind === 'profile' ? 'profile' : d.kind) + '</h2><p>Reports are private. Our team reviews every one.</p><div role="radiogroup" style="display:flex;flex-direction:column;gap:8px">' + reasons.map((r, i) => '<button type="button" class="option" role="radio" aria-checked="' + (i === 0) + '" data-reason="' + esc(r) + '"><span class="radio"><i></i></span><span class="t">' + esc(r) + '</span></button>').join('') + '</div><div class="modal-actions"><button class="btn btn-quiet" data-act="close-modal">Cancel</button><button class="btn btn-gold" data-act="send-report">Send report</button></div>', { label: 'Report' });
    box.dataset.kind = d.kind; box.dataset.target = d.target; box.dataset.handle = d.handle || ''; box.dataset.user = d.user || '';
  }

  const actions = {
    'toggle-menu': (el) => { const open = el.getAttribute('aria-expanded') === 'true'; closeMenus(); if (!open) openMenu(el, el.dataset.menu); },
    logout: () => { S.logOut(); U.toast('Logged out'); go('#/login'); },
    reset: () => { U.modal('<h2>Reset the demo?</h2><p>This clears every account, subscription, slip and message you made in this browser and brings back the sample data.</p><div class="modal-actions"><button class="btn btn-quiet" data-act="close-modal">Cancel</button><button class="btn btn-gold" data-act="reset-yes">Reset</button></div>'); },
    'rg-limit': () => {
      const v = document.getElementById('rg-limit').value.trim(); const n = v === '' ? 0 : Math.floor(+v);
      if (v !== '' && (!(n > 0) || n > 10000)) { U.toast('Enter a whole dollar amount, or leave it empty for no limit'); return; }
      const when = S.setLimit(n); U.toast(when === 'now' ? 'Limit set to ' + U.money(n) + '/month' : (n ? 'Your new limit of ' + U.money(n) : 'Removing your limit') + ' starts in 24 hours'); rerender();
    },
    'rg-break': () => {
      const sel = document.getElementById('rg-len'); const [kind, days] = sel.value.split(':'); const label = sel.options[sel.selectedIndex].text;
      U.modal('<h2>' + (kind === 'exclude' ? 'Self-exclude for ' : 'Take a break for ') + esc(label) + '?</h2><p>' + (kind === 'exclude'
        ? 'You’ll be logged out and <b>all your subscriptions will be cancelled</b> (no renewals). You can’t log in, subscribe or post until it ends, and <b>it can’t be undone early</b>.'
        : 'You’ll be logged out and can’t log in until it ends. Your subscriptions stay as they are; cancel them first if you don’t want them to renew.') + '</p><p class="fine">If betting is causing problems, free help is available 24/7 at 1-800-GAMBLER.</p><div class="modal-actions"><button class="btn btn-quiet" data-act="close-modal">Cancel</button><button class="btn btn-danger" data-act="rg-break-yes" data-kind="' + kind + '" data-days="' + days + '">Yes, start now</button></div>');
    },
    'rg-break-yes': (el) => { S.takeBreak(+el.dataset.days, el.dataset.kind); U.closeModal(); U.toast(el.dataset.kind === 'exclude' ? 'Self-exclusion started' : 'Break started'); go('#/legal/responsible-gaming'); },
    'contact-send': () => {
      const t = document.getElementById('ct-topic').value, e = document.getElementById('ct-email').value.trim(), m = document.getElementById('ct-msg').value.trim(); const err = document.getElementById('ct-err');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { err.textContent = 'Enter an email we can reply to.'; return; }
      if (m.length < 10) { err.textContent = 'Tell us a bit more (10+ characters).'; return; }
      S.contact({ topic: t, email: e, message: m.slice(0, 2000) });
      document.getElementById('contact-form').innerHTML = '<div class="banner">' + I.check(18) + '<div>Thanks, we got your message. Demo: nothing is emailed. In the live site we reply within 2 business days.</div></div>';
    },
    'payouts-connect': async (el) => {
      el.disabled = true; el.textContent = 'Opening Stripe…';
      try { const r = await API.call('/api/bettor/connect', {}); location.href = r.url; }
      catch (x) { el.disabled = false; el.textContent = 'Set up payouts'; U.toast(x.message); }
    },
    'payouts-dashboard': async (el) => {
      el.disabled = true;
      try { const r = await API.call('/api/bettor/dashboard', {}); window.open(r.url, '_blank', 'noopener'); }
      catch (x) { U.toast(x.message); }
      el.disabled = false;
    },
    portal: async (el) => {
      el.disabled = true;
      try { const r = await API.call('/api/fan/portal', {}); location.href = r.url; }
      catch (x) { el.disabled = false; U.toast(x.status === 400 ? 'No paid subscriptions yet.' : x.message); }
    },
    'emoji-toggle': (el) => { const p = document.getElementById('emoji-panel'); p.hidden = !p.hidden; el.setAttribute('aria-expanded', String(!p.hidden)); if (!p.hidden) { const f = p.querySelector('button'); if (f) f.focus(); } },
    'pin-emoji-toggle': (el) => { const p = document.getElementById('pin-emoji-panel'); p.hidden = !p.hidden; el.setAttribute('aria-expanded', String(!p.hidden)); if (!p.hidden) { const f = p.querySelector('button'); if (f) f.focus(); } },
    'pin-emoji-add': (el) => {
      const base = el.dataset.base, e = el.dataset.v;
      if (!S.addPinEmoji(base, e)) { U.toast('That’s the most reactions a pin can have'); return; }
      if (!S.reacted(base + ':e:' + e)) S.toggleReact(base + ':e:' + e);
      rerender();
    },
    'pin-react': (el) => {
      const on = S.toggleReact(el.dataset.key);
      if (!on) S.removePinEmoji(el.dataset.base, el.dataset.v);
      rerender();
    },
    'emoji-pick': (el) => {
      const inp = document.getElementById('chat-in'); if (!inp) return;
      const v = el.dataset.v, a = inp.selectionStart != null ? inp.selectionStart : inp.value.length, z = inp.selectionEnd != null ? inp.selectionEnd : a;
      if (inp.value.length + v.length > inp.maxLength) { U.toast('Message is too long'); return; }
      inp.value = inp.value.slice(0, a) + v + inp.value.slice(z);
      inp.focus(); inp.setSelectionRange(a + v.length, a + v.length);
    },
    'legal-jump': (el) => { const t = document.getElementById(el.dataset.v); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
    'reset-yes': async () => { await S.reset(); Object.assign(ui, { post: null, verify: null, price: null, edit: null, signup: { role: 'fan' } }); U.toast('Demo data reset'); go('#/'); },
    'close-modal': () => { U.closeModal(); if (ui.tailDirty) { ui.tailDirty = false; rerender(); } },
    'feed-tab': (el) => go(el.dataset.v === 'discover' ? '#/discover' : el.dataset.v === 'top' ? '#/top' : '#/following'),
    sport: (el) => { ui.sport = el.dataset.v; rerender(); },
    'gs-nav': (el) => { const card = document.querySelector('.gs-card'); const w = card ? card.offsetWidth + 12 : 236; G.v = 0; G.target = (G.target !== null ? G.target : G.x) + (+el.dataset.d) * w; G.hold = performance.now() + 4000; },
    'gs-pick': (el) => {
      const u = me();
      if (u && u.role === 'bettor') {
        const verified = u.verify === 'verified';
        ui.post = { sport: el.dataset.sport, legs: [{ pick: '', odds: '', gameId: el.dataset.id }], stake: '', start: '', visibility: verified ? 'subs' : 'free', note: '', photo: '' };
        go('#/post');
      } else { ui.sport = el.dataset.sport; rerender(); }
    },
    'lb-sport': (el) => { ui.lbSport = el.dataset.v; rerender(); },
    'lb-period': (el) => { ui.lbPeriod = el.dataset.v; rerender(); },
    tail: (el) => { if (!me()) { go('#/login?next=' + encodeURIComponent(location.hash)); return; } tailModal(el.dataset.id); },
    'tail-copy': async () => {
      const ta = document.getElementById('tail-text'); markTailed(ui.tailId);
      try { await navigator.clipboard.writeText(ta.value); U.toast('Picks copied. Paste them into your sportsbook.'); }
      catch (e) { ta.focus(); ta.select(); U.toast('Press Ctrl+C (or Copy) to copy the picks'); }
    },
    'tail-open': () => { markTailed(ui.tailId); },
    'tail-stop': () => { if (S.reacted('tail:' + ui.tailId)) S.toggleReact('tail:' + ui.tailId); U.closeModal(); U.toast('Stopped tailing'); rerender(); },
    'book-toggle': (el) => { const u = me(); const cur = (u.books || []).slice(); const i = cur.indexOf(el.dataset.v); if (i >= 0) cur.splice(i, 1); else cur.push(el.dataset.v); S.updateUser(u.username, { books: cur }); rerender(); },
    react: (el) => { S.toggleReact(el.dataset.key); rerender(); },
    grade: (el) => { S.grade(el.dataset.id, el.dataset.r); U.toast('Marked ' + el.dataset.r + '. Your record is updated.'); rerender(); },
    report: (el) => reportModal(el.dataset),
    'send-report': () => {
      const box = document.querySelector('.modal'); const pick = box.querySelector('[aria-checked="true"]');
      S.report({ kind: box.dataset.kind, target: box.dataset.target, handle: box.dataset.handle, user: box.dataset.user, reason: pick ? pick.dataset.reason : 'Something else' });
      U.closeModal(); U.toast('Thanks. We’ll review it.');
    },
    pay: (el) => { if (overLimit(el.dataset.h)) return; locIntro(el.dataset.h, 'pay'); },
    'loc-go': async (el) => {
      const h = el.dataset.h, mode = el.dataset.mode;
      locBody('<h2>Checking your location…</h2><p>Allow location when your browser asks.</p>');
      try { const r = await window.CNG_LOC.detect(); if (r.outside) locError(h, mode, { code: 'outside', name: r.name }); else locResult(h, mode, r.code, 'device'); }
      catch (err) { locError(h, mode, err && err.code ? err : { code: 'unavailable' }); }
    },
    'loc-demo': (el) => locResult(el.dataset.h, el.dataset.mode, document.getElementById('loc-demo').value, 'demo'),
    'pay-yes': (el) => {
      const h = el.dataset.h;
      if (me().verify !== 'verified') { go('#/verify'); return; }
      if (overLimit(h)) return;
      if (!ui.locOk || ui.locOk.h !== h || Date.now() - ui.locOk.at > 10 * 60e3) { locIntro(h, el.dataset.mode || 'pay'); return; }
      if (API.on()) { realCheckout(el, h); return; }
      S.subscribe(h); const rec = S.mySubs()[h]; if (rec) { rec.locState = ui.locOk.code; rec.locAt = ui.locOk.at; S.save(); }
      ui.locOk = null; U.closeModal();
      U.toast((el.dataset.mode === 'resub' ? 'Resubscribed to ' : 'Subscribed to ') + h);
      if (el.dataset.mode === 'resub') rerender(); else render();
    },
    follow: (el) => {
      const u = me(), h = el.dataset.h;
      if (!u) { go('#/login?next=' + encodeURIComponent('#/u/' + h)); return; }
      const on = !follows(u, h);
      S.follow(h, on).then(() => { U.toast(on ? 'Following ' + h + '. Tap the bell to get emails too.' : 'Unfollowed ' + h + '.'); rerender(); }).catch((e) => U.toast(e.message));
    },
    'notify-free': (el) => {
      const u = me(), h = el.dataset.h;
      if (!u) { go('#/login?next=' + encodeURIComponent('#/u/' + h)); return; }
      const on = !bellOn(u, h);
      S.notifyFree(h, on).then(() => { U.toast(on ? 'You’ll get an email when ' + h + ' posts a free pick.' + (u.emailVerified === false ? ' Confirm your email first.' : '') : 'Free-pick emails from ' + h + ' are off.'); rerender(); }).catch((e) => U.toast(e.message));
    },
    'alerts-all': () => { const u = me(); const off = !u.alertsOff; S.updateUser(u.username, { alertsOff: off }); U.toast(off ? 'New-slip emails are off.' : 'New-slip emails are on.'); rerender(); },
    'alerts-one': (el) => { const u = me(), h = el.dataset.h; const m = (u.alertMute || []).slice(); const i = m.indexOf(h); if (i >= 0) m.splice(i, 1); else m.push(h); S.updateUser(u.username, { alertMute: m }); U.toast(i >= 0 ? 'You’ll get an email when ' + h + ' posts.' : 'No more emails about ' + h + '.'); rerender(); },
    'resend-confirm': () => { S.resendConfirm().then(() => U.toast('Sent. Check your inbox.')).catch(() => U.toast('Couldn’t send it. Try again in a minute.')); },
    'ask-cancel': (el) => { const h = el.dataset.h; const rec = S.mySubs()[h]; U.modal('<h2>Unsubscribe from ' + esc(h) + '?</h2><p>You won’t be charged again. You’ll still see ' + esc(h) + '’s slips until ' + U.day(rec.renews) + '.</p><div class="modal-actions"><button class="btn btn-danger" data-act="cancel-yes" data-h="' + esc(h) + '">Unsubscribe</button><button class="btn btn-gold" data-act="close-modal">Keep subscription</button></div>', { label: 'Confirm unsubscribe' }); },
    'cancel-yes': (el) => { S.cancel(el.dataset.h); U.closeModal(); U.toast('Subscription canceled'); rerender(); },
    resub: (el) => { if (me().verify !== 'verified') { go('#/verify?next=' + encodeURIComponent('#/subscriptions')); return; } if (overLimit(el.dataset.h)) return; locIntro(el.dataset.h, 'resub'); },
    role: (el) => { ui.signup.role = el.dataset.v; render(); },
    'name-rules': () => U.modal('<h2>Username rules</h2><div class="lab gold">Allowed</div><p>3 to 20 characters. Letters, numbers, underscores ( _ ) and periods ( . ). Must start with a letter. Not case-sensitive: LockKing and lockking are the same name.</p><div class="lab" style="color:var(--lost)">Not allowed</div><p>Spaces, emojis or symbols like @ # $ !. Two periods or underscores in a row, or ending with a period. Names already taken. Hate, slurs, sexual or violent words, or bullying. Pretending to be someone else: real people, other bettors, sportsbooks, teams or leagues. Words that look official: admin, support, mod, staff, chalkngold. Personal info like phone numbers or emails. Promoting other sites or selling picks outside Chalk &amp; Gold.</p><p class="muted" style="font-size:13px">Names that break these rules can be changed or removed. Bettors can change their username once every 30 days.</p><div class="modal-actions"><button class="btn btn-gold" data-act="close-modal">Got it</button></div>', { label: 'Username rules' }),
    social: (el) => U.toast(el.dataset.v + ' sign-in turns on with the live login service'),
    forgot: () => { if (S.live) go('#/forgot'); else U.toast('Reset links are emailed in the live site and expire after a short time'); },
    'demo-login': (el) => { document.getElementById('li-u').value = el.dataset.v; document.getElementById('li-p').value = 'chalk2026'; document.querySelector('[data-form="login"]').requestSubmit(); },
    copy: (el) => U.copy(el.dataset.v),
    'wipe-mine': () => { const n = S.allSlips().filter((x) => x.bettor === me().username).length;
      U.modal('<h2>Delete your ' + n + ' slip' + (n === 1 ? '' : 's') + '?</h2><p>Every slip on your own page is deleted for good and your record goes back to 0–0. Other bettors’ slips aren’t touched. This can’t be undone.</p><div class="modal-actions"><button class="btn btn-quiet" data-act="close-modal">Cancel</button><button class="btn btn-danger" data-act="wipe-mine-yes">Delete them</button></div>', { label: 'Delete my slips' }); },
    'wipe-mine-yes': async (el) => { el.disabled = true; try { const r = await API.call('/api/admin/wipe-my-slips', {}); U.closeModal(); U.toast(r.deleted + ' slip' + (r.deleted === 1 ? '' : 's') + ' deleted. Your record is 0–0.'); location.reload(); } catch (e) { U.closeModal(); U.toast(e.message); } },
    'fix-payout': (el) => { const sl = S.slip(el.dataset.id); if (!sl) return;
      U.modal('<h2>Payout on your ticket</h2><form data-form="fix-payout" data-id="' + esc(sl.id) + '" style="display:flex;flex-direction:column;gap:12px"><p class="muted" style="margin:0">Stake ' + U.money(sl.stake, true) + '. Enter the payout your ticket shows (stake included). Leave it empty to go back to multiplying the picks. You can change this until the game starts.</p><div class="field"><label class="lab" for="fp-v">Payout ($)</label><input class="input" id="fp-v" inputmode="decimal" placeholder="504.54" value="' + (sl.totalOdds ? (sl.stake * U.toDec(sl.totalOdds)).toFixed(2) : '') + '"></div><div class="hint bad" id="fp-err" role="alert"></div><div class="modal-actions"><button type="button" class="btn btn-quiet" data-act="close-modal">Cancel</button><button class="btn btn-gold">Save</button></div></form>', { label: 'Fix payout' }); },
    'msg-remove': (el) => { U.modal('<h2>Remove this message?</h2><p>The message from ' + esc(el.dataset.user) + ' disappears for everyone.</p><div class="modal-actions"><button class="btn btn-quiet" data-act="close-modal">Cancel</button><button class="btn btn-danger" data-act="msg-remove-yes" data-id="' + esc(el.dataset.id) + '" data-h="' + esc(el.dataset.h) + '">Remove</button></div>', { label: 'Remove message' }); },
    'msg-remove-yes': (el) => { S.removeMessage(el.dataset.h, el.dataset.id); U.closeModal(); U.toast('Message removed'); rerender(); },
    'photo-view': (el) => { const im = el.querySelector('img'); if (!im) return; photoView(im.src); },
    peek: (el) => { const i = el.parentNode.querySelector('input'), show = i.type === 'password'; i.type = show ? 'text' : 'password';
      el.textContent = show ? 'Hide' : 'Show'; el.setAttribute('aria-pressed', show); el.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); i.focus(); },
    'share-invite': (el) => { navigator.share({ title: 'ChalknGold', text: 'Join me on ChalknGold. Your first week is free.', url: el.dataset.v }).catch(() => {}); },
    'share-app': (el) => shareToApp(el.dataset.app, !!el.dataset.go),
'open-app': async (el) => { const sl = S.slip(parse().parts[1]); const b = sl && S.bettor(sl.bettor);
      if (b) { try { await navigator.clipboard.writeText(el.dataset.app === 'tiktok' ? shareCaption(sl) : 'https://' + profileLink(b)); U.toast(el.dataset.app === 'tiktok' ? 'Caption copied.' : 'Link copied. Add it with a Link sticker.'); } catch (e) { /* no clipboard */ } }
      U.closeModal(); openApp(el.dataset.app); },
    'share-img': () => { const im = ui.shareImg; if (!im || !im.blob) return; const f = new File([im.blob], 'chalkngold-slip.png', { type: 'image/png' }); navigator.share({ files: [f] }).catch(() => {}); },
    'save-img': () => { const im = ui.shareImg; if (!im || !im.url) return; const a = document.createElement('a'); a.href = im.url; a.download = 'chalkngold-slip.png'; document.body.appendChild(a); a.click(); a.remove(); U.toast('Picture saved.'); },
    'leg-add': () => { const prev = ui.post.legs[ui.post.legs.length - 1]; ui.post.legs.push({ pick: '', odds: '', gameId: prev && prev.gameId === 'none' ? 'none' : '' }); rerender(); const ins = document.querySelectorAll('[data-k="pick"]'); ins[ins.length - 1].focus(); },
    'leg-del': (el) => { ui.post.legs.splice(+el.dataset.i, 1); rerender(); },
    'post-vis': (el) => { ui.post.visibility = el.dataset.v; rerender(); },
    'post-read': () => readPost(),
    'login-again': () => render(),
    'push-on': () => pushOn(),
    'push-off': () => pushOff(),
    '2fa-toggle': () => {
      const u = me(); if (!S.setTwoFactor) { U.toast('Two-step login works on the live site.'); return; }
      const on = !u.twoFactor;
      U.modal('<h2>' + (on ? 'Turn on two-step login' : 'Turn off two-step login') + '</h2><form data-form="2fa" data-on="' + (on ? '1' : '') + '" style="display:flex;flex-direction:column;gap:12px"><p class="muted" style="margin:0">' + (on ? 'After this, logging in needs your password and a code we email to ' + esc(u.email) + '.' : 'Logging in will only need your password.') + '</p><div class="field"><label class="lab" for="tf-p">Your password</label><div class="pw-wrap"><input class="input" id="tf-p" type="password" autocomplete="current-password" required><button type="button" class="pw-eye" data-act="peek" aria-label="Show password" aria-pressed="false">Show</button></div></div><div class="hint bad" id="tf-err" role="alert"></div><div class="modal-actions"><button type="button" class="btn btn-quiet" data-act="close-modal">Cancel</button><button class="btn btn-gold">' + (on ? 'Turn on' : 'Turn off') + '</button></div></form>', { label: 'Two-step login' });
      const p = document.getElementById('tf-p'); if (p) p.focus();
    },
    'post-late': () => { if (ui.post.late) return; ui.post.late = true; ui.post.live = false; ui.post.result = ui.post.result || 'pending'; ui.post.legs.forEach((l) => { l.gameId = ''; }); rerender(); },
    'post-result': (el) => { ui.post.result = el.dataset.v; rerender(); },
    'post-live': (el) => { const v = !!el.dataset.v; if (!ui.post.late && !!ui.post.live === v) return; ui.post.late = false; ui.post.live = v; ui.post.legs.forEach((l) => { l.gameId = ''; }); rerender(); },
    'edit-sport': (el) => { const s = ui.edit.sports, i = s.indexOf(el.dataset.v); if (i >= 0) s.splice(i, 1); else s.push(el.dataset.v); rerender(); },
    'edit-photo-rm': () => { ui.edit.photo = ''; rerender(); },
    'save-profile': () => {
      const c = M.checkText(ui.edit.bio); if (!c.ok) { document.getElementById('ep-err').textContent = c.msg; return; }
      try { S.updateProfile(ui.edit.h, { bio: ui.edit.bio.trim(), sports: ui.edit.sports, photo: ui.edit.photo }); }
      catch (e) { document.getElementById('ep-err').textContent = 'That photo is too big to save in the demo. Try a smaller one.'; return; }
      const h = ui.edit.h; ui.edit = null; U.toast('Profile saved'); go('#/u/' + h);
    },
    'price-step': (el) => { const cur = isFinite(ui.price.price) ? Math.round(ui.price.price) : S.bettor(me().username).price; ui.price.price = Math.max(5, Math.min(100, cur + +el.dataset.v)); priceUpdate(); },
    'price-set': (el) => { ui.price.price = +el.dataset.v; priceUpdate(); },
    'price-mode': (el) => { ui.price.mode = el.dataset.v; priceUpdate(); },
    'price-save': async (el) => {
      const p = ui.price;
      if (!(Number.isInteger(p.price) && p.price >= 5 && p.price <= 100)) { document.getElementById('pr-err').textContent = 'Enter a whole number between $5 and $100.'; return; }
      const c = M.checkText(p.msg); if (!c.ok) { document.getElementById('pr-err').textContent = c.msg; return; }
      if (API.on()) {
        el.disabled = true;
        try { await API.call('/api/bettor/price', { price: p.price, mode: p.mode, message: p.msg.trim() }); }
        catch (x) { el.disabled = false; document.getElementById('pr-err').textContent = x.message; return; }
      }
      const drop = p.price < S.bettor(p.h).price;
      S.changePrice(p.h, p.price, p.mode, p.msg.trim()); ui.price = null;
      U.toast(drop ? 'Price lowered for everyone. Subscribers were emailed.' : p.mode === 'all' ? 'Price updated. Subscribers were emailed.' : 'Price updated for new subscribers'); go('#/u/' + p.h);
    },
    'verify-doc': (el) => { ui.verify.doc = el.dataset.v; rerender(); },
    'verify-back': () => { ui.verify.step--; rerender(); },
    'verify-fix-state': (el) => { S.updateUser(me().username, { state: el.dataset.v }); U.toast('Account state changed to ' + ST.byCode(el.dataset.v).name); rerender(); },
    'verify-next': () => {
      const v = ui.verify; const u = me();
      if (v.step === 3 && idProblems(v, u).block) return;
      if (v.step === 4) {
        ['front', 'back', 'selfie'].forEach((k) => { if (v[k]) URL.revokeObjectURL(v[k]); v[k] = ''; });
        const status = u.role === 'bettor' ? 'pending' : 'verified';
        S.updateUser(u.username, { verify: status, idState: v.idState, birthday: v.idDob, idExp: v.idExp, idDoc: v.doc, idAt: Date.now() });
        const nx = v.next; ui.verify = null;
        if (status === 'verified') { U.toast('ID verified'); go(nx || '#/verify'); return; }
        U.toast('Submitted for review');
      } else v.step++;
      rerender();
    },
    'admin-verify': (el) => { S.setVerify(el.dataset.user, el.dataset.v); if (el.dataset.v === 'verified') { S.state.verifiedAt = Date.now(); S.save(); } U.toast(el.dataset.v === 'verified' ? '@' + el.dataset.user + ' is verified' : 'ID rejected. They can try again.'); rerender(); },
    'admin-remove': (el) => { S.adminReport(el.dataset.id, 'remove'); U.toast('Removed'); rerender(); },
    'admin-strike': (el) => { const res = S.adminReport(el.dataset.id, 'strike', el.dataset.user); if (res) U.toast('@' + el.dataset.user + ': ' + res); rerender(); },
    'admin-dismiss': (el) => { S.adminReport(el.dataset.id, 'dismiss'); rerender(); },
    'splash-skip': (el) => { el.classList.add('gone'); setTimeout(() => el.remove(), 400); },
    'become-bettor': async (el) => {
      const err = document.getElementById('bb-err');
      if (!document.getElementById('bb-t').checked) { err.textContent = 'Please agree to the Terms to continue.'; return; }
      el.disabled = true; err.textContent = '';
      try { await S.becomeBettor(); U.toast('You’re a bettor now. Set up your profile.'); go('#/settings/profile'); }
      catch (e) { err.textContent = e.message; el.disabled = false; }
    },
    'ag-sync': async (el) => {
      el.disabled = true;
      try { const r = await window.CNG_API.call('/api/admin/games/sync', {}); U.toast('Schedule updated: ' + r.added + ' new, ' + r.updated + ' changed'); } catch (e) { U.toast(e.message); }
      ui.ag = null; rerender();
    },
    'ag-add': async (el) => {
      const v = (id) => document.getElementById(id).value;
      const t = v('ag-start') ? new Date(v('ag-start')).getTime() : 0;
      el.disabled = true;
      try { await window.CNG_API.call('/api/admin/games', { sport: v('ag-sport'), away: v('ag-away'), home: v('ag-home'), startsAt: t }); U.toast('Game added'); ui.ag = null; ui.games = {}; rerender(); }
      catch (e) { U.toast(e.message); el.disabled = false; }
    },
    'ag-import': async (el) => {
      el.disabled = true;
      try { const r = await window.CNG_API.call('/api/admin/games/import', { csv: document.getElementById('ag-csv').value }); U.toast(r.added + ' games added' + (r.errors.length ? '. ' + r.errors.length + ' lines skipped: ' + r.errors[0] : '')); ui.ag = null; ui.games = {}; rerender(); }
      catch (e) { U.toast(e.message); el.disabled = false; }
    },
    'ag-time': async (el) => {
      const v = document.getElementById('ag-t-' + el.dataset.id).value;
      try { await window.CNG_API.call('/api/admin/games', { id: el.dataset.id, startsAt: v ? new Date(v).getTime() : 0 }); U.toast('Start time saved'); ui.ag = null; ui.games = {}; rerender(); } catch (e) { U.toast(e.message); }
    },
    'ag-status': async (el) => {
      try { await window.CNG_API.call('/api/admin/games', { id: el.dataset.id, status: el.dataset.v }); U.toast(el.dataset.v === 'postponed' ? 'Marked postponed. New slips can’t pick it.' : 'Game is back on'); ui.ag = null; ui.games = {}; rerender(); } catch (e) { U.toast(e.message); }
    },
    'admin-founding': async (el) => {
      const on = el.dataset.v === '1';
      if (!on && !confirm('Remove the Founding Bettor badge from @' + el.dataset.user + '? Their spot opens up for the next bettor.')) return;
      el.disabled = true;
      try { const r = await window.CNG_API.call('/api/admin/founding', { username: el.dataset.user, on }); U.toast(on ? 'Founding Bettor #' + r.founding + ' given' : 'Badge removed. ' + r.foundingLeft + ' spots left'); await S.refresh(); }
      catch (e) { U.toast(e.message); el.disabled = false; }
    },
    'admin-test-accounts': async (el) => {
      if (!confirm('Make (or reset) the test accounts TestBettor and TestFan? Any old passwords for them stop working.')) return;
      el.disabled = true;
      try {
        const r = await window.CNG_API.call('/api/admin/test-accounts', {});
        U.modal('<h2>Test accounts</h2><p class="muted" style="margin:0 0 12px;font-size:14px">Save these passwords now. They’re shown only once; click the button again for new ones.</p>' +
          '<div class="panel" style="display:flex;flex-direction:column;gap:12px;font-size:15px">' + r.accounts.map((a) => '<div><b>' + esc(a.username) + '</b> <span class="muted">(' + (a.role === 'bettor' ? 'bettor' : 'fan') + ')</span><br>Password: <code style="user-select:all">' + esc(a.password) + '</code></div>').join('') + '</div>' +
          '<p class="muted" style="font-size:13px;line-height:1.5;margin:12px 0 0">Log out, then log in with one of these in a private window. Only you and the test accounts can see them: they’re hidden from the feed, leaderboard and search, never get a founding spot and never get emails.' + (r.testMode ? ' TestBettor is already ID-verified (test mode).' : '') + '</p>' +
          '<div class="modal-actions"><button class="btn btn-gold" data-act="close-modal">Done</button></div>', { label: 'Test accounts' });
        await S.refresh?.();
      } catch (e) { U.toast(e.message); }
      el.disabled = false;
    },
    'admin-test-email': async (el) => {
      el.disabled = true;
      try {
        const r = await window.CNG_API.call('/api/admin/test-email', {});
        U.toast(r.mode === 'outbox' ? 'Email isn’t set up on the server yet (saved, not sent).' : 'Sent to ' + r.to + '. Check your inbox and spam folder.');
      } catch (e) { U.toast(e.message); }
      el.disabled = false;
    }
  };

  document.addEventListener('animationend', (e) => { if (e.animationName === 'cng-splash-out' && e.target.classList.contains('auth-splash')) e.target.remove(); });
  document.addEventListener('click', (e) => {
    const opt = e.target.closest('.modal [data-reason]');
    if (opt) { opt.parentNode.querySelectorAll('[data-reason]').forEach((o) => o.setAttribute('aria-checked', String(o === opt))); return; }
    const el = e.target.closest('[data-act]');
    if (!el) { if (!e.target.closest('.menu')) closeMenus(); if (!e.target.closest('.search')) { const r = document.getElementById('q-results'); if (r) r.innerHTML = ''; } return; }
    if (el.disabled) return;
    const fn = actions[el.dataset.act]; if (fn) { if (!(el.tagName === 'A' && el.target === '_blank')) e.preventDefault(); fn(el); } // links that open a new tab (sportsbooks) still open
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeMenus(); emojiClose(); const r = document.getElementById('q-results'); if (r) r.innerHTML = ''; } });

  document.addEventListener('input', async (e) => {
    const el = e.target, k = el.dataset.input; if (!k) return;
    if (k === 'search') {
      const q = el.value.trim().toLowerCase(); const box = document.getElementById('q-results');
      if (!q) { box.innerHTML = ''; return; }
      const hits = S.bettors().filter((b) => b.handle.toLowerCase().indexOf(q) >= 0 || b.sports.some((s) => U.sport(s).label.toLowerCase().indexOf(q) >= 0)).slice(0, 6);
      box.innerHTML = '<div class="search-results" role="listbox" aria-label="Bettors">' + (hits.length ? hits.map((b) => '<a role="option" href="#/u/' + esc(b.handle) + '">' + U.avatar(b, 32) + '<span style="flex:1"><b>' + esc(b.handle) + '</b><br><span class="muted" style="font-size:12px">' + b.sports.map((s) => esc(U.sport(s).label)).join(' · ') + ' · ' + U.money(b.price) + '/mo</span></span></a>').join('') : '<div class="muted" style="padding:10px;font-size:14px">No bettors match “' + esc(el.value) + '”</div>') + '</div>';
    }
    else if (k === 'su-u' || k === 'su-p' || k === 'su-d' || k === 'su-e' || k === 'su-s' || k === 'su-t') signupCheck();
    else if (k === 'post-field') ui.post[el.dataset.k] = el.value;
    else if (k === 'leg') {
      ui.post.legs[+el.dataset.i][el.dataset.k] = el.value;
      const legs = ui.post.legs; const filled = legs.filter((l) => legText(ui.post, l) && l.odds).length;
      if (el.dataset.k === 'line') { const n = document.getElementById('ln' + el.dataset.i), lg = legs[+el.dataset.i], g = legGame(ui.post, lg); if (n && g) n.innerHTML = legNote(menuPick(Object.assign({}, lg, { market: lg.market || 'ml' }), g)); }
      const dec = legs.reduce((a, l) => a * (l.odds ? U.toDec(U.normOdds(l.odds)) : 1), 1);
      document.getElementById('ps-odds').textContent = filled ? (legs.length > 1 ? legs.length + '-leg parlay' : 'Straight bet') + ' · ' + U.toAm(dec) : 'American odds like −110 or +150. Kalshi? Type 62% or 62¢';
    }
    else if (k === 'post-photo') {
      try { const f = el.files[0]; let ph = await U.shrinkImage(f, 1600); if (ph.length > 850000) ph = await U.shrinkImage(f, 1200); if (ph.length > 850000) ph = await U.shrinkImage(f, 900); ui.post.photo = ph; ui.postFile = f; ui.post.read = null; }
      catch (err) { U.toast(err.message); return; }
      if (S.canReadSlip && S.canReadSlip() && blankLegs(ui.post)) readPost(); else rerender(); // nothing typed yet: read it right away
    }
    else if (k === 'edit-bio') { ui.edit.bio = el.value; document.getElementById('ep-count').textContent = el.value.length; document.getElementById('ep-err').textContent = ''; }
    else if (k === 'edit-photo') { try { ui.edit.photo = await U.shrinkImage(el.files[0], 256); rerender(); } catch (err) { U.toast(err.message); } }
    else if (k === 'price-val') { const d = el.value.replace(/\D/g, '').slice(0, 3); if (d !== el.value) el.value = d; ui.price.price = d ? parseInt(d, 10) : NaN; priceUpdate(true); }
    else if (k === 'price-msg') { ui.price.msg = el.value; document.getElementById('pr-count').textContent = el.value.length; }
    else if (k === 'id-field') { ui.verify[el.dataset.k] = el.value; const u = me(); const pr = idProblems(ui.verify, u); document.getElementById('id-check').innerHTML = idCheckHtml(pr, ui.verify); document.getElementById('verify-next').disabled = !!pr.block; }
    else if (k === 'verify-file') { const f = el.files[0]; if (f && /^image\//.test(f.type)) { ui.verify[el.dataset.k] = URL.createObjectURL(f); rerender(); } }
  });
  document.addEventListener('change', (e) => {
    // Odds box: a Kalshi-style price (62%, 62¢, 0.62) turns into American odds when the bettor leaves the box.
    if (e.target.matches('input[data-k="odds"]') && ui.post) { const v = e.target.value, n = U.normOdds(v);
      if (n !== v.trim() && /^[+-]\d+$/.test(n)) { ui.post.legs[+e.target.dataset.i].odds = n; e.target.value = n; U.toast(v.trim() + ' = ' + n.replace('-', '−') + ' in American odds'); } }
    // Price box: when the bettor leaves it, pull an out-of-range number back into $5–$100.
    if (e.target.id === 'pr-val' && ui.price && isFinite(ui.price.price)) { ui.price.price = Math.max(5, Math.min(100, ui.price.price)); priceUpdate(); return; }
    if (e.target.matches('select[data-input="leg-game"]')) { const l = ui.post.legs[+e.target.dataset.i]; l.gameId = e.target.value; if (l.gameId && l.gameId !== 'none' && !l.market) l.market = 'ml'; if (l.market !== 'other') l.side = ''; rerender(); return; }
    if (e.target.matches('select[data-input="leg-sel"]')) { const l = ui.post.legs[+e.target.dataset.i]; l[e.target.dataset.k] = e.target.value; if (e.target.dataset.k === 'market') { l.side = ''; l.line = ''; } rerender(); return; }
    if (e.target.matches('select[data-input="post-field"]')) { ui.post[e.target.dataset.k] = e.target.value; if (e.target.dataset.k === 'sport') { ui.post.legs.forEach((l) => { l.gameId = ''; }); rerender(); } } if (e.target.id === 'su-s' || e.target.id === 'su-t') signupCheck(); });

  document.addEventListener('submit', async (e) => {
    const f = e.target; const kind = f.dataset.form; if (!kind) return;
    e.preventDefault();
    if (kind === 'login') {
      const err = document.getElementById('li-err'); err.textContent = '';
      try {
        const r = await S.logIn(document.getElementById('li-u').value.trim(), document.getElementById('li-p').value);
        if (r && r.twoFactor) { f.outerHTML = codeForm(r, f.dataset.next); const c = document.getElementById('lc-code'); if (c) c.focus(); return; }
        U.toast('Welcome back'); go(f.dataset.next || '#/');
      } catch (x) { err.textContent = x.message; }
    } else if (kind === 'login-code') {
      const err = document.getElementById('lc-err'); err.textContent = '';
      try { await S.logInCode(f.dataset.ticket, document.getElementById('lc-code').value); U.toast('Welcome back'); go(f.dataset.next || '#/'); }
      catch (x) { err.textContent = x.message; }
    } else if (kind === '2fa') {
      const err = document.getElementById('tf-err'); err.textContent = '';
      try { const on = f.dataset.on === '1'; await S.setTwoFactor(on, document.getElementById('tf-p').value); U.closeModal(); U.toast(on ? 'Two-step login is on' : 'Two-step login is off'); render(); }
      catch (x) { err.textContent = x.message; }
    } else if (kind === 'forgot') {
      const msg = document.getElementById('fg-msg');
      try { await S.forgot(document.getElementById('fg-e').value.trim()); msg.className = 'hint ok'; msg.textContent = 'If that email has an account, a reset link is on its way. Check your inbox and spam folder.'; }
      catch (x) { msg.className = 'hint bad'; msg.textContent = x.message; }
    } else if (kind === 'reset') {
      const err = document.getElementById('rs-err'); err.textContent = '';
      const pw = document.getElementById('rs-p').value;
      if (!M.checkPassword(pw, '').ok) { err.textContent = 'Use 8+ characters with a letter and a number (not a common password).'; return; }
      try { const u = await S.resetPassword(f.dataset.token, pw); U.toast('Password saved'); go(u ? '#/' : '#/login'); }
      catch (x) { err.textContent = x.message; }
    } else if (kind === 'signup') {
      signupCheck();
      if (document.getElementById('su-go').disabled) return;
      const err = document.getElementById('su-err'); err.textContent = '';
      const role = ui.signup.role;
      try {
        await S.signUp({ username: document.getElementById('su-u').value.trim(), email: document.getElementById('su-e').value.trim(), password: document.getElementById('su-p').value, birthday: document.getElementById('su-d').value, state: document.getElementById('su-s').value, role, terms: document.getElementById('su-t').checked, ref: inviteRef() });
        ui.signup = { role: 'fan' };
        const next = parse().params.next;
        U.toast('Account created');
        go(role === 'bettor' ? '#/settings/profile' : (next || '#/discover'));
      } catch (x) { err.textContent = x.message; }
    } else if (kind === 'fix-payout') {
      const sl = S.slip(f.dataset.id), v = document.getElementById('fp-v').value.trim(), errEl = document.getElementById('fp-err');
      if (v) { const po = U.payoutOdds(v, sl.stake, sl.legs); if (po.error) { errEl.textContent = po.error; return; } }
      try { await S.setPayout(sl.id, v); U.closeModal(); U.toast(v ? 'Payout saved' : 'Back to the picks’ odds'); rerender(); } catch (e) { errEl.textContent = e.message; }
    } else if (kind === 'chat') {
      const input = document.getElementById('chat-in'); const text = input.value.trim(); const errEl = document.getElementById('chat-err');
      if (!text) return;
      const c = M.checkText(text); if (!c.ok) { errEl.textContent = c.msg; return; }
      const h = f.dataset.h; const pin = document.getElementById('chat-pin');
      S.postMessage(h, text, f.dataset.room);
      if (pin && pin.checked) S.setPin(h, text);
      rerender(); const ni = document.getElementById('chat-in'); if (ni) ni.focus();
    } else if (kind === 'post') {
      const p = ui.post; const err = document.getElementById('ps-err');
      const gkey = p.sport + (p.live ? ':live' : '');
      const glist = p.late ? [] : (ui.games[gkey] && ui.games[gkey].list) || [];
      const byId = Object.fromEntries(glist.map((g) => [g.id, g]));
      let menuErr = '';
      const legs = p.legs.map((l) => {
        const g = legGame(p, l), out = { pick: l.pick.trim(), odds: U.normOdds(l.odds).replace('−', '-'), gameId: l.gameId || '' };
        if (g && l.market !== 'other') { const mp = menuPick(Object.assign({}, l, { market: l.market || 'ml' }), g) || {}; if (mp.err && !menuErr) menuErr = mp.err; Object.assign(out, { pick: mp.pick || '', market: l.market || 'ml', side: l.side || '', line: mp.line }); if (out.line == null) delete out.line; }
        return out;
      }).filter((l) => l.pick || l.odds || l.market);
      const missingGame = glist.length && legs.some((l) => !l.gameId);
      const unlisted = !glist.length || legs.some((l) => !byId[l.gameId]);
      const manual = p.start ? new Date(p.start).getTime() : NaN;
      const gameTimes = legs.filter((l) => byId[l.gameId]).map((l) => byId[l.gameId].startsAt);
      const start = Math.min.apply(null, gameTimes.concat(unlisted ? [manual] : []));
      const stake = parseFloat(p.stake);
      let msg = '';
      if (!legs.length) msg = 'Add at least one pick.';
      else if (menuErr) msg = menuErr;
      else if (legs.some((l) => !l.pick)) msg = 'Every pick needs a name.';
      else if (legs.some((l) => !/^[+-]?\d{3,5}$/.test(l.odds) || Math.abs(+l.odds) < 100)) msg = 'Odds should look like −110 or +150. From Kalshi? Type the price, like 62% or 62¢.';
      else if (!(stake > 0) || stake > 100000) msg = 'Enter the stake in dollars.';
      else if (missingGame) msg = 'Choose the game for each pick, or pick “Game not listed”.';
      else if (!isFinite(start)) msg = 'Add when the game starts.';
      else if (p.live && !U.LIVE_WINDOW[p.sport]) msg = 'Live bets are only for team sports.';
      else if (p.live && legs.some((l) => !byId[l.gameId])) msg = 'Choose the game in progress for each pick.';
      else if (p.live && legs.some((l) => byId[l.gameId].liveUntil <= Date.now())) msg = 'Live betting on that game just closed. Live bets have to be posted in the first part of the game.';
      else if (p.live && legs.some((l) => /^-\d+$/.test(l.odds) && Math.abs(+l.odds) > U.LIVE_MAX_FAV)) msg = 'Live picks can’t be shorter than −' + U.LIVE_MAX_FAV + '.';
      else if (p.live && !p.photo) msg = 'Add a screenshot of your live bet. It shows the time and the odds you got.';
      else if (p.late && !p.photo) msg = 'Add the screenshot of your ticket. A late add needs it as proof.';
      else if (p.late && start > Date.now()) msg = 'That game hasn’t started yet. Post it as a regular slip instead, so it counts.';
      else if (!p.live && !p.late && start <= Date.now()) msg = 'This game has already started. To post a bet you made during the game, choose “Live bet” at the top.';
      else if (p.payout && String(p.payout).trim() && U.payoutOdds(p.payout, stake, legs).error) msg = U.payoutOdds(p.payout, stake, legs).error;
      else if (p.share && p.share.trim() && !bookForUrl(p.share)) msg = 'That share link isn\u2019t from a sportsbook we support. Paste the https link from your sportsbook\u2019s Share button, or leave it blank.';
      else { const c = M.checkText(p.note + ' ' + legs.map((l) => l.pick).join(' ')); if (!c.ok) msg = c.msg; }
      if (msg) { err.textContent = msg; return; }
      const shared = p.share && p.share.trim() ? bookForUrl(p.share) : null;
      const sl = { shareUrl: shared ? shared.url : '', book: shared ? shared.book.id : '', bettor: me().username, sport: p.sport, kind: legs.length > 1 ? 'parlay' : 'straight', legs: legs.map((l) => byId[l.gameId] ? Object.assign({ pick: l.pick, odds: l.odds, gameId: l.gameId, game: byId[l.gameId].away + ' @ ' + byId[l.gameId].home }, l.market ? { market: l.market, side: l.side, line: l.line, auto: true } : {}) : { pick: l.pick, odds: l.odds }), timeVerified: !unlisted, stake, startsAt: start, postedAt: Date.now(), visibility: p.visibility, note: p.note.trim(), tailing: 0, result: 'pending', photo: p.photo };
      if (p.live) sl.live = true;
      if (p.late) { sl.late = true; sl.visibility = 'free'; sl.timeVerified = false; sl.result = p.result || 'pending'; if (sl.result === 'won' || sl.result === 'push') sl.legs.forEach((l) => { l.result = sl.result; }); }
      if (p.payout && String(p.payout).trim()) { sl.payout = p.payout; sl.totalOdds = U.payoutOdds(p.payout, stake, legs).odds; }
      sl.odds = U.slipOdds(sl);
      try { S.addSlip(sl); } catch (x) { sl.photo = ''; S.state.slips.pop(); try { S.addSlip(sl); U.toast('Photo was too big to keep in the demo, slip posted without it'); } catch (y) { err.textContent = 'Couldn’t save. Try reset demo data.'; return; } }
      ui.post = null; ui.postFile = null; U.toast(sl.late ? 'Added to your page · not counted' : sl.live ? 'Live bet posted' : sl.visibility === 'free' ? 'Free slip posted' : 'Posted to subscribers'); go('#/u/' + me().username);
    }
  });

  // Live site: the store tells us when fresh data arrives from the server, or when a change was refused.
  const typing = () => { const a = document.activeElement; return a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.value; };
  window.addEventListener('cng:data', () => { if (!typing() && !document.querySelector('.modal')) rerender(); });
  window.addEventListener('cng:error', (e) => U.toast(e.detail));
  window.addEventListener('cng:toast', (e) => U.toast(e.detail));
  // Invite links (chalkngold.com/join/name, or ?ref=name) remember who invited you for 30 days, then open sign-up.
  { const m = location.pathname.match(/^\/join\/([\w.-]{2,30})\/?$/) || location.search.match(/[?&]ref=([\w.-]{2,30})/);
    if (m) { try { localStorage.setItem('cng.ref', JSON.stringify({ h: m[1], at: Date.now() })); } catch (e) { /* storage blocked */ }
      if (location.pathname.startsWith('/join/')) history.replaceState(null, '', '/#/signup'); } }
  // Bettor share links (chalkngold.com/u/Name or chalkngold.com/name) open that bettor's profile.
  { const m = location.pathname.match(/^\/(?:u\/)?([\w.-]{2,30})\/?$/);
    if (m && S.live && (!location.hash || location.hash === '#' || location.hash === '#/')) history.replaceState(null, '', '/#/u/' + m[1]); }
  if (/[?&]email=confirmed/.test(location.hash)) setTimeout(() => U.toast('Email confirmed. Thanks!'), 300);
  { const m = location.hash.match(/[?&]alerts=(\w+)(?:&b=([^&]+))?/);
    if (m) setTimeout(() => U.toast(m[1] === 'off' ? 'New-slip emails are off. Turn them back on here anytime.' : m[1] === 'muted' ? 'No more emails about ' + decodeURIComponent(m[2] || 'that bettor') + '.' : 'That link didn’t work. You can change emails here after logging in.'), 300); }
  if (/[?&]email=expired/.test(location.hash)) setTimeout(() => U.toast('That link expired. Log in and we’ll send a new one.'), 300);
  window.addEventListener('hashchange', render);
  S.seedAccounts().then(() => { render(); pushCheck(); });
})();
