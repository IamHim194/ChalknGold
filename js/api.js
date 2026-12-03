// Connects the website to the payments server (server/). Empty apiBase = pure demo, nothing leaves the browser.
// To test against a local server: open the browser console and run
//   localStorage.setItem('chalkngold.apiBase', 'http://localhost:4242'); location.reload()
(function () {
  let base = (window.CNG_CONFIG && window.CNG_CONFIG.apiBase) || '';
  try { base = localStorage.getItem('chalkngold.apiBase') || base; } catch (e) { /* storage blocked */ }
  base = base.replace(/\/$/, '');

  async function call(path, body) {
    const u = window.CNG_STORE.user();
    const headers = { 'Content-Type': 'application/json' };
    // Demo logins only. The real site sends its login session instead, and the server ignores these headers in production.
    if (u) { headers['X-Demo-User'] = u.username; headers['X-Demo-Role'] = u.role === 'bettor' ? 'bettor' : 'fan'; }
    let r;
    try { r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined }); }
    catch (e) { throw new Error('Can’t reach the payments server. Try again in a moment.'); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const err = new Error(data.error || 'Something went wrong. Try again.'); err.status = r.status; throw err; }
    return data;
  }

  window.CNG_API = { on: () => !!base, base: () => base, call };
})();
