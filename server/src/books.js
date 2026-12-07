// Sportsbooks whose share links we accept on slips (same list as js/app.js BOOKS).
// The book is worked out from the link's address on the server, so a bettor can't label any link "DraftKings".
export const BOOKS = [
  { id: 'dk', name: 'DraftKings', hosts: ['draftkings.com'] },
  { id: 'fd', name: 'FanDuel', hosts: ['fanduel.com'] },
  { id: 'mgm', name: 'BetMGM', hosts: ['betmgm.com'] },
  { id: 'czr', name: 'Caesars', hosts: ['caesars.com', 'williamhill.com'] },
  { id: 'fan', name: 'Fanatics', hosts: ['fanatics.com'] },
  { id: 'b365', name: 'bet365', hosts: ['bet365.com'] },
  { id: 'hr', name: 'Hard Rock Bet', hosts: ['hardrock.bet'] },
  { id: 'br', name: 'BetRivers', hosts: ['betrivers.com'] },
  { id: 'score', name: 'theScore Bet', hosts: ['thescore.bet', 'thescore.com'] },
  { id: 'kalshi', name: 'Kalshi', hosts: ['kalshi.com'] }, // prediction market: prices like 62¢ are turned into odds on the post form
];

// Returns { book, url } for an https link on a known sportsbook's own domain, otherwise null.
export function bookForUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  if (u.href.length > 500) return null;
  const host = u.hostname.toLowerCase();
  const book = BOOKS.find((b) => b.hosts.some((h) => host === h || host.endsWith('.' + h)));
  return book ? { book, url: u.href } : null;
}
