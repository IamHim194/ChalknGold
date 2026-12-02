// Minimum age to make a Chalk & Gold account, by state.
// Rule: use the state's legal sports betting age when it is clearly 18 (DC, MT, NH, RI, WY); 21 everywhere else,
// including states where sports betting isn't legal and states whose rules are mixed or disputed.
// Researched December 2026 from public trackers. NOT legal advice: have a lawyer confirm before launch,
// and re-check when states change their laws (Kentucky moved from 18 to 21 in July 2026).
(function () {
  const UPDATED = '2026-12-02';
  // [code, name, sports betting status, account minimum age, note]
  // status: 'legal' (online and/or retail), 'retail' (in-person only), 'none' (not legal)
  const ROWS = [
    ['AL', 'Alabama', 'none', 21], ['AK', 'Alaska', 'none', 21], ['AZ', 'Arizona', 'legal', 21], ['AR', 'Arkansas', 'legal', 21],
    ['CA', 'California', 'none', 21], ['CO', 'Colorado', 'legal', 21, 'Sources disagree on 18 vs 21 online; we use 21'],
    ['CT', 'Connecticut', 'legal', 21], ['DE', 'Delaware', 'legal', 21], ['DC', 'District of Columbia', 'legal', 18],
    ['FL', 'Florida', 'legal', 21], ['GA', 'Georgia', 'none', 21], ['HI', 'Hawaii', 'none', 21], ['ID', 'Idaho', 'none', 21],
    ['IL', 'Illinois', 'legal', 21], ['IN', 'Indiana', 'legal', 21], ['IA', 'Iowa', 'legal', 21], ['KS', 'Kansas', 'legal', 21],
    ['KY', 'Kentucky', 'legal', 21, 'Raised from 18 to 21 in July 2026'], ['LA', 'Louisiana', 'legal', 21], ['ME', 'Maine', 'legal', 21],
    ['MD', 'Maryland', 'legal', 21], ['MA', 'Massachusetts', 'legal', 21], ['MI', 'Michigan', 'legal', 21],
    ['MN', 'Minnesota', 'none', 21], ['MS', 'Mississippi', 'retail', 21], ['MO', 'Missouri', 'legal', 21, 'Launched December 2025'],
    ['MT', 'Montana', 'legal', 18], ['NE', 'Nebraska', 'retail', 21], ['NV', 'Nevada', 'legal', 21], ['NH', 'New Hampshire', 'legal', 18],
    ['NJ', 'New Jersey', 'legal', 21], ['NM', 'New Mexico', 'retail', 21], ['NY', 'New York', 'legal', 21],
    ['NC', 'North Carolina', 'legal', 21], ['ND', 'North Dakota', 'retail', 21, 'Some sources list 19; we use 21'], ['OH', 'Ohio', 'legal', 21],
    ['OK', 'Oklahoma', 'none', 21], ['OR', 'Oregon', 'legal', 21], ['PA', 'Pennsylvania', 'legal', 21], ['RI', 'Rhode Island', 'legal', 18],
    ['SC', 'South Carolina', 'none', 21], ['SD', 'South Dakota', 'retail', 21], ['TN', 'Tennessee', 'legal', 21], ['TX', 'Texas', 'none', 21],
    ['UT', 'Utah', 'none', 21], ['VT', 'Vermont', 'legal', 21], ['VA', 'Virginia', 'legal', 21],
    ['WA', 'Washington', 'retail', 21, '18 at some tribal sportsbooks, 21 at others; we use 21'], ['WV', 'West Virginia', 'legal', 21],
    ['WI', 'Wisconsin', 'retail', 21], ['WY', 'Wyoming', 'legal', 18]
  ];
  const STATES = ROWS.map(([code, name, status, age, note]) => ({ code, name, status, age, note: note || '' }));
  const byCode = (c) => STATES.find((s) => s.code === c) || null;
  const minAge = (c) => { const s = byCode(c); return s ? s.age : 21; };
  const EIGHTEEN = STATES.filter((s) => s.age === 18).map((s) => s.code);
  window.CNG_STATES = { STATES, byCode, minAge, EIGHTEEN, UPDATED };
})();
