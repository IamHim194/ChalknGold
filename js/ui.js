// Shared helpers: escaping, icons, logo, formatting, odds math, avatars, modal and toast.
(function () {
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const sv = (d, size, sw) => '<svg width="' + (size || 18) + '" height="' + (size || 18) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 2) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  const I = {
    search: (s) => sv('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', s),
    bell: (s) => sv('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>', s),
    lock: (s, c) => '<svg width="' + (s || 12) + '" height="' + (s || 12) + '" viewBox="0 0 24 24" fill="none" stroke="' + (c || '#6B5A22') + '" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    check: (s) => sv('<path d="M20 6 9 17l-5-5"/>', s, 2.5),
    plus: (s) => sv('<path d="M12 5v14M5 12h14"/>', s, 3),
    x: (s) => sv('<path d="M18 6 6 18M6 6l12 12"/>', s),
    send: (s) => sv('<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>', s, 2.2),
    pin: (s) => sv('<path d="M12 17v5M9 3h6l-1 6 4 4H6l4-4z"/>', s),
    flag: (s) => sv('<path d="M4 22V4M4 4h12l-2 4 2 4H4"/>', s),
    share: (s) => sv('<path d="M4 12v8h16v-8M12 3v13M7 8l5-5 5 5"/>', s),
    home: (s) => sv('<path d="M3 11 12 3l9 8v10H3z"/><path d="M9 21v-6h6v6"/>', s),
    compass: (s) => sv('<circle cx="12" cy="12" r="10"/><path d="m16 8-2 6-6 2 2-6z"/>', s),
    star: (s) => sv('<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>', s),
    user: (s) => sv('<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>', s),
    trophy: (s) => sv('<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>', s),
    camera: (s) => sv('<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/>', s),
    trash: (s) => sv('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', s),
    chat: (s) => sv('<path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12z"/>', s),
    shield: (s) => sv('<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>', s),
    grid: (s) => sv('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>', s),
    football: (s) => sv('<ellipse cx="12" cy="12" rx="10" ry="6" transform="rotate(-45 12 12)"/><path d="m9 15 6-6M10 12l2 2M12 10l2 2"/>', s),
    basketball: (s) => sv('<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2v20M5 5c3 3 3 11 0 14M19 5c-3 3-3 11 0 14"/>', s),
    octagon: (s) => sv('<path d="M8 3h8l5 5v8l-5 5H8l-5-5V8z"/>', s),
    baseball: (s) => sv('<circle cx="12" cy="12" r="10"/><path d="M6 5.3c2 1.8 3 4.1 3 6.7s-1 4.9-3 6.7M18 5.3c-2 1.8-3 4.1-3 6.7s1 4.9 3 6.7"/>', s),
    hockey: (s) => sv('<path d="M4 3l8 15h8"/><path d="M12 18v2h8v-2"/><ellipse cx="6" cy="19" rx="3" ry="1.5"/>', s),
    soccer: (s) => sv('<circle cx="12" cy="12" r="10"/><path d="m12 7 4 3-1.5 5h-5L8 10z"/>', s),
    glove: (s) => sv('<path d="M7 11V7a4 4 0 0 1 4-4h3a4 4 0 0 1 4 4v6a5 5 0 0 1-5 5H9a3 3 0 0 1-3-3v-1a2 2 0 0 1 2-2h4"/><path d="M9 18v3h7v-3"/>', s),
    verified: (s) => '<span class="verified" role="img" aria-label="Verified bettor" title="Verified bettor"><svg width="' + (s || 16) + '" height="' + (s || 16) + '" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5l2.6 2.2 3.4-.4.9 3.3 3 1.7-1.3 3.2 1.3 3.2-3 1.7-.9 3.3-3.4-.4L12 22.5l-2.6-2.2-3.4.4-.9-3.3-3-1.7L3.4 12 2.1 8.8l3-1.7.9-3.3 3.4.4z" fill="#D4AF37"/><path d="m8 12.2 2.6 2.6L16.2 9" fill="none" stroke="#000" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>'
  };

  let logoN = 0;
  function logo() {
    const k = 'lg' + (++logoN);
    return '<span class="logo" role="img" aria-label="Chalk N Gold"><span aria-hidden="true">CHALK</span>' +
      '<svg aria-hidden="true" width="1.25em" height="1.25em" viewBox="0 0 120 120"><defs><linearGradient id="g' + k + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFF6D2"/><stop offset=".35" stop-color="#F2D675"/><stop offset=".65" stop-color="#D4AF37"/><stop offset="1" stop-color="#8C6B1F"/></linearGradient>' +
      '<clipPath id="n' + k + '"><text x="60" y="104" text-anchor="middle" font-family="Rye, serif" font-size="118">N</text></clipPath>' +
      '<clipPath id="w' + k + '"><path d="M-10 130 L-10 66 C4 58 12 72 24 65 C36 58 42 72 54 64 C66 56 72 71 84 63 C96 56 102 70 114 62 C120 58 126 63 130 61 L130 130 Z"/></clipPath></defs>' +
      '<text x="60" y="104" text-anchor="middle" font-family="Rye, serif" font-size="118" fill="#EDEDED">N</text>' +
      '<g clip-path="url(#n' + k + ')"><g clip-path="url(#w' + k + ')"><rect x="-10" y="-10" width="140" height="140" fill="url(#g' + k + ')"/></g>' +
      '<path d="M20 66 C18 58 24 54 21 46 M56 64 C58 56 52 52 55 43 M88 63 C86 55 92 51 89 42" fill="none" stroke="url(#g' + k + ')" stroke-width="4" stroke-linecap="round"/></g></svg>' +
      '<span class="gold-word" aria-hidden="true">GOLD</span></span>';
  }

  const SPORTS = window.CNG_SEED.SPORTS;
  const sport = (id) => SPORTS.find((s) => s.id === id) || { id, label: id.toUpperCase(), icon: 'grid' };
  const sportIcon = (id, size) => I[sport(id).icon](size || 14);

  // ----- odds & money -----
  const toDec = (am) => { const n = parseFloat(String(am).replace('−', '-')); if (!isFinite(n) || n === 0) return 1; return n > 0 ? 1 + n / 100 : 1 + 100 / Math.abs(n); };
  // Prediction markets (Kalshi, Polymarket) show a price: 62%, 62¢ or $0.62. Buying at 62¢ to win $1 pays like −163,
  // so it becomes American odds. Also "EV"/"even" is +100. Anything else comes back unchanged.
  const normOdds = (v) => {
    const t = String(v || '').trim().replace(/[−–]/g, '-').replace(/\s+/g, '');
    if (/^ev(en)?$/i.test(t)) return '+100';
    let m = t.match(/^(\d{1,2}(?:\.\d+)?)(%|¢|c|cents?)$/i), p = m ? +m[1] / 100 : NaN;
    if (!m) { m = t.match(/^\$?0?\.(\d{1,4})$/); if (m) p = +('0.' + m[1]); }
    if (!(p > 0 && p < 1)) return String(v || '').trim();
    const dec = 1 / p;
    return dec >= 2 ? '+' + Math.round((dec - 1) * 100) : '-' + Math.round(100 / (dec - 1));
  };
  const toAm = (dec) => { if (dec <= 1) return '+0'; return dec >= 2 ? '+' + Math.round((dec - 1) * 100) : '−' + Math.round(100 / (dec - 1)); };
  // Locked slips from the server have hidden picks, so use the slip's total odds.
  // A pick that pushed drops out of a parlay (pays as if it wasn't there).
  // totalOdds: the payout from the bettor's ticket (books and Kalshi can price a parlay as one bet); same math as server/src/records.js.
  const legsDec = (slip, skipPush) => slip.legs.reduce((a, l) => a * (skipPush && l.result === 'push' && slip.legs.length > 1 ? 1 : toDec(l.odds)), 1);
  const slipDec = (slip) => !slip.legs.length || slip.locked ? toDec(slip.odds) : slip.totalOdds ? toDec(slip.totalOdds) * legsDec(slip, true) / legsDec(slip, false) : legsDec(slip, true);
  // Ticket payout (stake included) -> { odds } or { error }. Up to 1.5x what the picks multiply to (profit boosts).
  const payoutOdds = (payout, stake, legs) => {
    const p = Number(String(payout).replace(/[$,\s]/g, ''));
    if (!(p > 0) || !(stake > 0)) return { error: 'Enter the payout from your ticket in dollars.' };
    const d = p / stake;
    if (d < 1.01) return { error: 'The payout has to be more than the stake.' };
    if (d > legsDec({ legs }, false) * 1.5) return { error: 'That payout is much higher than these odds pay. Check the payout and the stake.' };
    const a = d >= 2 ? Math.round((d - 1) * 100) : Math.round(-100 / (d - 1));
    return { odds: (a > 0 ? '+' : '') + a };
  };
  const slipOdds = (slip) => toAm(slipDec(slip));
  const money = (n, cents) => '$' + (cents ? Number(n).toFixed(2) : Math.round(n).toLocaleString('en-US'));
  const fmtOdds = (o) => String(o).replace(/^-/, '−');
  const short = (n) => n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'k' : String(n);

  // ----- time -----
  const rel = (t) => {
    const d = Date.now() - t, m = Math.round(d / 60e3);
    if (m < 1) return 'just now'; if (m < 60) return m + 'm ago';
    const h = Math.round(m / 60); if (h < 24) return h + 'h ago';
    const days = Math.round(h / 24); if (days === 1) return 'Yesterday'; if (days < 7) return days + ' days ago';
    return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };
  const clock = (t) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
  const day = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const dayYear = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const startVerb = (sp) => ({ nba: 'Tips off', cbb: 'Tips off', wnba: 'Tips off', nfl: 'Kicks off', cfb: 'Kicks off', soccer: 'Kicks off', mlb: 'First pitch', nhl: 'Puck drops', ufc: 'Fight starts', boxing: 'Fight starts' }[sp] || 'Starts');
  // Live bets (must match server/src/games.js): minutes after the start a game still takes live slips; team sports only.
  const LIVE_WINDOW = { nfl: 135, cfb: 150, nba: 105, wnba: 90, cbb: 90, mlb: 120, nhl: 105, soccer: 80 };
  const LIVE_MAX_FAV = 300;
  const dur = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : ''); };
  const startText = (slip) => {
    if (slip.live) return slip.result === 'pending' ? 'Live · in progress' : 'Final';
    if (slip.startsAt <= Date.now()) return slip.result === 'pending' ? 'In progress' : 'Final';
    if (sameDay(slip.startsAt, Date.now())) return startVerb(slip.sport) + ' ' + clock(slip.startsAt);
    return startVerb(slip.sport) + ' ' + new Date(slip.startsAt).toLocaleDateString('en-US', { weekday: 'short' }) + ' ' + clock(slip.startsAt);
  };

  // ----- people -----
  function avatar(b, size) {
    size = size || 40;
    const st = 'width:' + size + 'px;height:' + size + 'px;font-size:' + Math.round(size * 0.36) + 'px;background:' + (b.avBg || '#3A2F12') + ';color:' + (b.avFg || '#E8C963');
    if (b.photo) return '<span class="avatar" style="' + st + '"><img src="' + esc(b.photo) + '" alt=""></span>';
    return '<span class="avatar" style="' + st + '" aria-hidden="true">' + esc(b.initials || (b.handle || '?').slice(0, 2).toUpperCase()) + '</span>';
  }
  const PALETTE = [['#1E2A3A', '#60A5FA'], ['#2A1E3A', '#C084FC'], ['#1E3A2B', '#4ADE80'], ['#3A2A1A', '#F59E0B'], ['#3A1E22', '#F87171'], ['#1E3A3A', '#5EEAD4']];
  const userAvatar = (name, size) => { let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) | 0; const p = PALETTE[Math.abs(h) % PALETTE.length]; return avatar({ initials: name.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase(), avBg: p[0], avFg: p[1] }, size); };

  // ----- modal & toast -----
  let modalClose = null;
  function modal(html, opts) {
    closeModal();
    const scrim = document.createElement('div'); scrim.className = 'scrim';
    const box = document.createElement('div'); box.className = 'modal'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    if (opts && opts.label) box.setAttribute('aria-label', opts.label);
    box.innerHTML = html;
    document.body.append(scrim, box);
    const prev = document.activeElement;
    const onKey = (e) => { if (e.key === 'Escape') closeModal(); };
    scrim.addEventListener('click', closeModal);
    document.addEventListener('keydown', onKey);
    modalClose = () => { scrim.remove(); box.remove(); document.removeEventListener('keydown', onKey); if (prev && prev.focus) prev.focus(); };
    const f = box.querySelector('input, textarea, button, a'); if (f) f.focus();
    return box;
  }
  function closeModal() { if (modalClose) { const c = modalClose; modalClose = null; c(); } }
  let toastT = 0;
  function toast(msg) {
    let t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 2600);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast('Link copied'); }
    catch (e) { modal('<h2>Copy this link</h2><input class="input" readonly value="' + esc(text) + '"><div class="modal-actions"><button class="btn btn-gold" data-act="close-modal">Done</button></div>'); }
  }

  // Shrinks an uploaded picture so it fits in browser storage.
  function shrinkImage(file, max) {
    return new Promise((res, rej) => {
      if (!file || !/^image\//.test(file.type)) return rej(new Error('Please choose a photo (JPG or PNG).'));
      const url = URL.createObjectURL(file); const img = new Image();
      img.onload = () => {
        const r = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        res(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => rej(new Error("That photo couldn't be read. Try another."));
      img.src = url;
    });
  }

  window.CNG_UI = { payoutOdds, normOdds, LIVE_WINDOW, LIVE_MAX_FAV, dur, esc, I, logo, sport, sportIcon, SPORTS, toDec, toAm, slipDec, slipOdds, money, fmtOdds, short, rel, clock, day, dayYear, startText, startVerb, avatar, userAvatar, modal, closeModal, toast, copy, shrinkImage };
})();
