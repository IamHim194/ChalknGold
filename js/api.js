// Connects the website to the Chalk & Gold server (server/).
// - Live site (CNG_CONFIG.live, set by the server itself): same address, login cookie, everything goes to the server.
// - Demo: empty apiBase means nothing leaves the browser. To try the payments server from the demo, run in the console:
//     localStorage.setItem('chalkngold.apiBase', 'http://localhost:4242'); location.reload()
(function () {
  const live = !!(window.CNG_CONFIG && window.CNG_CONFIG.live);
  let base = (window.CNG_CONFIG && window.CNG_CONFIG.apiBase) || '';
  if (!live) { try { base = localStorage.getItem('chalkngold.apiBase') || base; } catch (e) { /* storage blocked */ } }
  base = base.replace(/\/$/, '');

  async function call(path, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (!live) {
      // Demo logins only. The server ignores these headers in production.
      const u = window.CNG_STORE.user();
      if (u) { headers['X-Demo-User'] = u.username; headers['X-Demo-Role'] = u.role === 'bettor' ? 'bettor' : 'fan'; }
    }
    let r;
    try { r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers, credentials: 'include', body: body ? JSON.stringify(body) : undefined }); }
    catch (e) { throw new Error('Can’t reach Chalk & Gold right now. Check your connection and try again.'); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const err = new Error(data.error || 'Something went wrong. Try again.'); err.status = r.status; throw err; }
    return data;
  }

  window.CNG_API = { on: () => live || !!base, live: () => live, base: () => base, call };
})();
