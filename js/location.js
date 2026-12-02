// Device location check at payment.
// Asks the browser for the device's location (the person must allow it), then works out the state
// on this device using the border file js/state-shapes.js. Coordinates are never sent anywhere or saved;
// only the state name and the time of the check are kept.
// The live site should add a fraud-resistant location service at checkout (one that can spot VPNs and
// faked GPS); this browser check is the first layer.
(function () {
  let shapesP = null;
  function loadShapes() {
    if (window.CNG_SHAPES) return Promise.resolve(window.CNG_SHAPES);
    if (!shapesP) shapesP = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = 'js/state-shapes.js';
      s.onload = () => res(window.CNG_SHAPES); s.onerror = () => { shapesP = null; rej(new Error('shapes')); };
      document.head.appendChild(s);
    });
    return shapesP;
  }

  function inRing(x, y, r) {
    let inside = false;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  // Returns the state/territory name for a point, or '' if it's outside every US border.
  function nameAt(shapes, lng, lat) {
    for (const name in shapes) {
      for (const poly of shapes[name]) {
        if (inRing(lng, lat, poly[0]) && !poly.slice(1).some((hole) => inRing(lng, lat, hole))) return name;
      }
    }
    // Borders are rounded to about 1 km, so allow a point just off a coastline to snap to the nearest state.
    let best = '', bestD = 0.05 * 0.05;
    for (const name in shapes) for (const poly of shapes[name]) { const r = poly[0]; for (let i = 0; i < r.length; i += 2) { const d = (r[i] - lng) ** 2 + (r[i + 1] - lat) ** 2; if (d < bestD) { bestD = d; best = name; } } }
    return best;
  }

  function position() {
    return new Promise((res, rej) => {
      if (!('geolocation' in navigator)) return rej({ code: 'unsupported' });
      navigator.geolocation.getCurrentPosition((p) => res(p.coords), (e) => rej({ code: e.code === 1 ? 'denied' : e.code === 3 ? 'timeout' : 'unavailable' }), { enableHighAccuracy: false, timeout: 15000, maximumAge: 5 * 60e3 });
    });
  }

  // Resolves to { code: 'XX' } for a state or DC, { outside: true } outside the 50 states and DC,
  // or rejects with { code: 'denied' | 'timeout' | 'unavailable' | 'unsupported' | 'shapes' }.
  async function detect() {
    const [coords, shapes] = await Promise.all([position(), loadShapes().catch(() => { throw { code: 'shapes' }; })]);
    const name = nameAt(shapes, coords.longitude, coords.latitude);
    const st = window.CNG_STATES.STATES.find((s) => s.name === name);
    return st ? { code: st.code } : { outside: true, name };
  }

  window.CNG_LOC = { detect, nameAt, loadShapes };
})();
