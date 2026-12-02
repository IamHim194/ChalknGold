// Sample bettors, slips and chat for the demo (plan: "fill the site with sample bettors and slips").
// Times are relative to when the page loads so the demo always looks current.
(function () {
  const H = 3600e3, D = 24 * H;
  const now = Date.now();
  const tonight = (h, m) => { const d = new Date(); d.setHours(h, m || 0, 0, 0); if (d.getTime() < now + 20 * 60e3) d.setTime(d.getTime() + D); return d.getTime(); };

  const SPORTS = [
    { id: 'nfl', label: 'NFL', icon: 'football' }, { id: 'nba', label: 'NBA', icon: 'basketball' },
    { id: 'ufc', label: 'UFC', icon: 'octagon' }, { id: 'mlb', label: 'MLB', icon: 'baseball' },
    { id: 'nhl', label: 'NHL', icon: 'hockey' }, { id: 'cfb', label: 'College FB', icon: 'football' },
    { id: 'cbb', label: 'College BB', icon: 'basketball' }, { id: 'wnba', label: 'WNBA', icon: 'basketball' },
    { id: 'soccer', label: 'Soccer', icon: 'soccer' }, { id: 'boxing', label: 'Boxing', icon: 'glove' }
  ];

  const BETTORS = [
    { handle: 'LockKing', initials: 'LK', avBg: '#3A2A1A', avFg: '#F59E0B', sports: ['nba', 'nfl'], price: 15, subs: 1214, verified: true,
      bio: 'Posting every slip before tip-off, wins and losses. 8 years tracking my bets.',
      record: { w: 142, l: 98, p: 6 }, month: { w: 34, l: 19, units: 18.4 }, d90: { w: 88, l: 61, units: 31.2 }, all: { units: 64.8 }, joined: '2026-03-04' },
    { handle: 'SharpSam', initials: 'SS', avBg: '#1E3A2B', avFg: '#4ADE80', sports: ['nfl', 'cfb'], price: 10, subs: 640, verified: true,
      bio: 'NFL sides and totals. Defense wins money. Free slip every Sunday.',
      record: { w: 98, l: 74, p: 4 }, month: { w: 22, l: 15, units: 9.6 }, d90: { w: 51, l: 40, units: 14.1 }, all: { units: 38.9 }, joined: '2026-04-11' },
    { handle: 'PropsPete', initials: 'PP', avBg: '#1E2A3A', avFg: '#60A5FA', sports: ['nba', 'wnba'], price: 12, subs: 905, verified: true,
      bio: 'Player props only. Assists, rebounds, threes. I watch the minutes so you don’t have to.',
      record: { w: 210, l: 172, p: 9 }, month: { w: 41, l: 27, units: 12.1 }, d90: { w: 102, l: 80, units: 19.7 }, all: { units: 41.3 }, joined: '2026-02-20' },
    { handle: 'BucketBets', initials: 'BB', avBg: '#2A1E3A', avFg: '#C084FC', sports: ['cbb', 'nba'], price: 8, subs: 312, verified: true,
      bio: 'College hoops grinder. Mid-majors are where the value lives.',
      record: { w: 87, l: 69, p: 2 }, month: { w: 29, l: 21, units: 6.2 }, d90: { w: 60, l: 47, units: 9.4 }, all: { units: 17.5 }, joined: '2026-05-02' },
    { handle: 'DimeTime', initials: 'DT', avBg: '#3A1E22', avFg: '#F87171', sports: ['mlb', 'nhl'], price: 9, subs: 188, verified: true,
      bio: 'Underdogs on the diamond and the ice. Small stakes, long season.',
      record: { w: 64, l: 55, p: 3 }, month: { w: 18, l: 14, units: 3.8 }, d90: { w: 40, l: 36, units: 5.1 }, all: { units: 11.0 }, joined: '2026-06-15' },
    { handle: 'KOKarina', initials: 'KK', avBg: '#3A2F12', avFg: '#E8C963', sports: ['ufc', 'boxing'], price: 14, subs: 276, verified: true,
      bio: 'Fight picks with round-by-round reasoning. Former amateur, now I just watch tape.',
      record: { w: 51, l: 33, p: 0 }, month: { w: 9, l: 5, units: 7.3 }, d90: { w: 24, l: 15, units: 12.6 }, all: { units: 26.2 }, joined: '2026-03-28' }
  ];

  let n = 0;
  const S = (o) => Object.assign({ id: 'seed' + (++n), legs: [], note: '', tailing: 0, result: 'pending', visibility: 'subs', photo: '' }, o);
  const SLIPS = [
    // LockKing — 3 upcoming subscriber slips tonight (grouped into one card for non-subscribers)
    S({ bettor: 'LockKing', sport: 'nba', kind: 'parlay', odds: '+1240', stake: 50, startsAt: tonight(19, 30), postedAt: now - 35 * 60e3, tailing: 214,
        legs: [{ pick: 'Lakers ML', odds: '-125' }, { pick: 'Nuggets −6.5', odds: '-110' }, { pick: 'Jokic Over 11.5 assists', odds: '+105' }, { pick: 'Suns vs Kings Over 229.5', odds: '-110' }],
        note: 'Biggest card of the week. Lakers at home off two days rest.' }),
    S({ bettor: 'LockKing', sport: 'nba', kind: 'straight', odds: '-110', stake: 110, startsAt: tonight(20, 0), postedAt: now - 50 * 60e3, tailing: 141,
        legs: [{ pick: 'Celtics −4.5', odds: '-110' }], note: 'Lock of the night.' }),
    S({ bettor: 'LockKing', sport: 'nfl', kind: 'straight', odds: '-105', stake: 80, startsAt: tonight(20, 15) + D, postedAt: now - 70 * 60e3, tailing: 66,
        legs: [{ pick: 'Packers +3', odds: '-105' }] }),
    S({ bettor: 'LockKing', sport: 'nba', kind: 'parlay', odds: '+264', stake: 100, startsAt: now - 20 * H, postedAt: now - 26 * H, result: 'won', visibility: 'free', tailing: 302,
        legs: [{ pick: 'Celtics −4.5', odds: '-110', result: 'won' }, { pick: 'Knicks vs Heat Over 214.5', odds: '-110', result: 'won' }] }),
    S({ bettor: 'LockKing', sport: 'nfl', kind: 'straight', odds: '-110', stake: 80, startsAt: now - 2 * D, postedAt: now - 2 * D - 4 * H, result: 'lost', tailing: 120,
        legs: [{ pick: 'Chiefs vs Raiders Under 41.5', odds: '-110', result: 'lost' }] }),
    // SharpSam
    S({ bettor: 'SharpSam', sport: 'nfl', kind: 'parlay', odds: '+496', stake: 50, startsAt: now - 1 * H, postedAt: now - 2 * H - 5 * 60e3, result: 'won', visibility: 'free', tailing: 88,
        legs: [{ pick: 'Chiefs −3.5', odds: '-110', result: 'won' }, { pick: 'Bills vs Jets Over 44.5', odds: '-105', result: 'won' }, { pick: 'Eagles ML', odds: '-150', result: 'won' }],
        note: 'Chiefs defense is the key here. Easy cash.' }),
    S({ bettor: 'SharpSam', sport: 'nfl', kind: 'straight', odds: '+120', stake: 60, startsAt: tonight(13, 0) + D, postedAt: now - 3 * H, tailing: 57,
        legs: [{ pick: 'Steelers ML', odds: '+120' }], note: 'Home dog with the better defense. I’ll take the plus money.' }),
    S({ bettor: 'SharpSam', sport: 'cfb', kind: 'straight', odds: '-110', stake: 55, startsAt: now - 3 * D, postedAt: now - 3 * D - 3 * H, result: 'push', tailing: 31,
        legs: [{ pick: 'Oregon −7', odds: '-110', result: 'push' }] }),
    // PropsPete
    S({ bettor: 'PropsPete', sport: 'nba', kind: 'straight', odds: '+115', stake: 40, startsAt: tonight(21, 0), postedAt: now - 90 * 60e3, tailing: 93,
        legs: [{ pick: 'Haliburton Over 10.5 assists', odds: '+115' }], note: 'Pacers play fast and the starting 2 is out. Volume is there.' }),
    S({ bettor: 'PropsPete', sport: 'nba', kind: 'straight', odds: '-120', stake: 60, startsAt: tonight(19, 0), postedAt: now - 4 * H, visibility: 'free', tailing: 140,
        legs: [{ pick: 'Brunson Over 27.5 points', odds: '-120' }], note: 'Free one today. Tail or fade, your call.' }),
    S({ bettor: 'PropsPete', sport: 'wnba', kind: 'parlay', odds: '+260', stake: 25, startsAt: now - 5 * D, postedAt: now - 5 * D - 2 * H, result: 'lost', tailing: 44,
        legs: [{ pick: 'Wilson Over 9.5 rebounds', odds: '-115', result: 'won' }, { pick: 'Clark Over 3.5 threes', odds: '+110', result: 'lost' }] }),
    // BucketBets
    S({ bettor: 'BucketBets', sport: 'cbb', kind: 'straight', odds: '-108', stake: 50, startsAt: tonight(18, 0), postedAt: now - 5 * H, tailing: 22,
        legs: [{ pick: 'Drake +2.5', odds: '-108' }] }),
    S({ bettor: 'BucketBets', sport: 'cbb', kind: 'straight', odds: '+140', stake: 30, startsAt: now - 1 * D, postedAt: now - 1 * D - 6 * H, result: 'won', tailing: 19,
        legs: [{ pick: 'Saint Mary’s ML', odds: '+140', result: 'won' }], note: 'Value on the road dog.' }),
    // DimeTime
    S({ bettor: 'DimeTime', sport: 'nhl', kind: 'straight', odds: '+135', stake: 25, startsAt: tonight(19, 0), postedAt: now - 6 * H, visibility: 'free', tailing: 12,
        legs: [{ pick: 'Kraken ML', odds: '+135' }], note: 'Backup goalie in net for the favorite.' }),
    // KOKarina
    S({ bettor: 'KOKarina', sport: 'ufc', kind: 'straight', odds: '+185', stake: 40, startsAt: now + 3 * D, postedAt: now - 8 * H, tailing: 61,
        legs: [{ pick: 'Underdog by decision', odds: '+185' }] }),
    S({ bettor: 'KOKarina', sport: 'boxing', kind: 'straight', odds: '-140', stake: 70, startsAt: now - 4 * D, postedAt: now - 4 * D - 5 * H, result: 'won', visibility: 'free', tailing: 77,
        legs: [{ pick: 'Favorite inside the distance', odds: '-140', result: 'won' }], note: 'Body work early, stoppage by round 8.' })
  ];

  const CHAT = {
    LockKing: [
      { id: 'c1', user: 'jmoney23', text: 'Tailing this one, $25 in', at: now - 22 * 60e3 },
      { id: 'c2', user: 'tre.picks', text: 'Is Tatum playing tonight?', at: now - 18 * 60e3 },
      { id: 'c3', user: 'LockKing', text: 'Yes, confirmed starting. Still on it.', at: now - 15 * 60e3, reacts: { fire: 38, tail: 22 } },
      { id: 'c4', user: 'dkay', text: 'Let’s gooo', at: now - 9 * 60e3 }
    ],
    SharpSam: [
      { id: 'c5', user: 'bigsundays', text: 'That parlay cashed, thank you Sam', at: now - 40 * 60e3 },
      { id: 'c6', user: 'SharpSam', text: 'Free one every Sunday. Steelers ML is up for subscribers.', at: now - 30 * 60e3 }
    ],
    PropsPete: [
      { id: 'c7', user: 'hoopshead', text: 'Brunson line moved to 28.5 on my book', at: now - 50 * 60e3 },
      { id: 'c8', user: 'PropsPete', text: 'Still playable at 28.5. Wouldn’t go past that.', at: now - 45 * 60e3 }
    ]
  };
  const PINS = {
    LockKing: { text: 'Tonight’s lock is up. Celtics −4.5 is my biggest play of the week. Slip is in the feed, let’s eat.', at: now - 40 * 60e3, reacts: { fire: 214, money: 96, tail: 141 } },
    SharpSam: { text: 'Sunday free slip cashed. Thanks for riding with me.', at: now - 60 * 60e3, reacts: { fire: 61, money: 30, tail: 44 } }
  };

  window.CNG_SEED = { SPORTS, BETTORS, SLIPS, CHAT, PINS, ONLINE: { LockKing: 86, SharpSam: 31, PropsPete: 47, BucketBets: 9, DimeTime: 6, KOKarina: 14 } };
})();
