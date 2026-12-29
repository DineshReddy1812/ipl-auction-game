'use strict';
/* ============================================================
 * Rules engine + AI. All money values are in LAKHS (100 L = 1 Cr).
 * Official values follow the IPL 2025-27 cycle Player Regulations
 * (the rules used for the most recent mega auction). See RULES.md.
 * ============================================================ */

const RULES = {
  PURSE: 12000,               // ₹120 Cr auction purse
  MIN_SQUAD: 18,
  MAX_SQUAD: 25,
  MAX_OVERSEAS: 8,
  MAX_XI_OVERSEAS: 4,
  MAX_KEEP: 6,                // retentions + RTM combined
  MAX_KEEP_CAPPED: 5,
  MAX_KEEP_UNCAPPED: 2,
  CAPPED_SLABS: [1800, 1400, 1100, 1800, 1400], // ₹18 / 14 / 11 / 18 / 14 Cr
  UNCAPPED_SLAB: 400,                           // ₹4 Cr
  BASE_PRICES: [200, 150, 125, 100, 75, 50, 40, 30],
  MIN_BASE: 30,
};

const ROLE_LABEL = { BAT: 'Batter', WK: 'Wicket-keeper', AR: 'All-rounder', PACE: 'Fast bowler', SPIN: 'Spinner' };
const ROLE_SET = {
  BAT: ['BA', 'Batters'], AR: ['AL', 'All-rounders'], WK: ['WK', 'Wicket-keepers'],
  PACE: ['FA', 'Fast bowlers'], SPIN: ['SP', 'Spinners'],
};
const ROLE_ORDER = ['BAT', 'AR', 'WK', 'PACE', 'SPIN'];

// AI squad-composition targets [min, comfortable max]
const TARGET = { WK: [2, 3], BAT: [5, 7], AR: [4, 6], PACE: [6, 8], SPIN: [3, 4] };

/* ---------------- helpers ---------------- */
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function fmt(l) {
  if (l == null) return '—';
  if (l >= 100) return '₹' + (l / 100).toFixed(2) + ' Cr';
  return '₹' + l + ' L';
}
function fmtSpoken(l) {
  if (l >= 100) {
    const cr = Math.floor(l / 100), rest = l % 100;
    return rest ? `${cr} crore ${rest} lakh` : `${cr} crore`;
  }
  return `${l} lakh`;
}

/** Official bid increments (2025 mega auction). */
function nextBidAmount(cur) {
  if (cur < 100) return cur + 5;    // up to ₹1 Cr: +₹5 L
  if (cur < 200) return cur + 10;   // ₹1–2 Cr: +₹10 L
  if (cur < 300) return cur + 20;   // ₹2–3 Cr: +₹20 L
  return cur + 25;                  // above ₹3 Cr: +₹25 L
}
function bidAfter(lot) { return lot.bid == null ? lot.player.base : nextBidAmount(lot.bid); }

function overall(p) {
  let o;
  if (p.role === 'BAT' || p.role === 'WK') o = p.bat + (p.bowl >= 50 ? 2 : 0);
  else if (p.role === 'PACE' || p.role === 'SPIN') o = p.bowl + Math.max(0, p.bat - 40) * 0.1;
  else {
    const hi = Math.max(p.bat, p.bowl), lo = Math.min(p.bat, p.bowl);
    o = Math.max(hi, 0.8 * hi + 0.25 * lo);
  }
  return Math.round(clamp(o, 0, 99));
}

function buildPlayers() {
  return RAW_PLAYERS.map((r, i) => ({ ...r, id: i, overseas: r.country !== 'IND', ovr: overall(r) }));
}

/* ---------------- team state ---------------- */
function createState(humanId) {
  const teams = {};
  for (const t of TEAMS) {
    teams[t.id] = {
      ...t,
      human: t.id === humanId,
      purse: RULES.PURSE,
      squad: [],                        // {p, price, how: 'RET'|'AUC'|'RTM'}
      rtm: { left: 6, capped: 5, uncapped: 2 },
      persona: {
        aggr: rand(0.92, 1.12),
        pref: { BAT: rand(0.92, 1.1), WK: rand(0.92, 1.1), AR: rand(0.92, 1.12), PACE: rand(0.92, 1.1), SPIN: rand(0.92, 1.1) },
        starPower: rand(0.95, 1.15),
      },
    };
  }
  return {
    humanId, teams, players: buildPlayers(),
    sets: [], setIdx: 0, lotNo: 0, lot: null,
    sold: [], unsold: [], log: [], phase: 'home', simSet: false,
  };
}

const tCount = t => t.squad.length;
const tOverseas = t => t.squad.filter(s => s.p.overseas).length;
const tRole = (t, role) => t.squad.filter(s => s.p.role === role).length;
const tSpent = t => RULES.PURSE - t.purse;

/** Money a team must hold back so it can still reach 18 players at the ₹30 L minimum (game safeguard). */
function reserveFor(t) { return Math.max(0, RULES.MIN_SQUAD - (tCount(t) + 1)) * RULES.MIN_BASE; }
function maxSpend(t) { return t.purse - reserveFor(t); }

function bidBlockReason(t, p, amount) {
  if (tCount(t) >= RULES.MAX_SQUAD) return 'Squad full (25)';
  if (p.overseas && tOverseas(t) >= RULES.MAX_OVERSEAS) return 'Overseas slots full (8)';
  if (amount > t.purse) return 'Not enough purse';
  if (amount > maxSpend(t)) return 'Must keep money to complete 18-man squad';
  return null;
}
const canBid = (t, p, amount) => !bidBlockReason(t, p, amount);

function rtmAvailable(t, p) {
  if (t.rtm.left <= 0) return false;
  return p.capped ? t.rtm.capped > 0 : t.rtm.uncapped > 0;
}

/* ---------------- retention ---------------- */
/** Cost list for an ordered selection of retained players. */
function retentionCosts(list) {
  let c = 0;
  return list.map(p => p.capped ? RULES.CAPPED_SLABS[c++] : RULES.UNCAPPED_SLAB);
}
function validateRetention(list) {
  const capped = list.filter(p => p.capped).length, unc = list.length - capped;
  if (list.length > RULES.MAX_KEEP) return 'Maximum 6 retentions';
  if (capped > RULES.MAX_KEEP_CAPPED) return 'Maximum 5 capped players';
  if (unc > RULES.MAX_KEEP_UNCAPPED) return 'Maximum 2 uncapped players';
  return null;
}
/** Official 2025 retention set of a franchise, capped first (highest fee first). */
function officialRetention(teamId, players) {
  return players.filter(p => p.retained === teamId)
    .sort((a, b) => (b.capped - a.capped) || (b.retPrice - a.retPrice));
}
const sameSet = (a, b) => a.length === b.length && a.every(p => b.includes(p));

/**
 * Purse deduction for a retention list.
 * Official retentions: the higher of (agreed fees of capped players) and (slab total for that many
 * capped players), plus the agreed fees of uncapped players — this is how KKR ended with ₹51 Cr.
 * Custom retentions: the slab amounts.
 */
function retentionDeduction(list, official) {
  if (!official) return retentionCosts(list).reduce((a, b) => a + b, 0);
  const capped = list.filter(p => p.capped), unc = list.filter(p => !p.capped);
  const actual = capped.reduce((a, p) => a + p.retPrice, 0);
  const slabs = RULES.CAPPED_SLABS.slice(0, capped.length).reduce((a, b) => a + b, 0);
  return Math.max(actual, slabs) + unc.reduce((a, p) => a + p.retPrice, 0);
}
function applyRetention(t, list, official) {
  const costs = official ? list.map(p => p.retPrice) : retentionCosts(list);
  list.forEach((p, i) => {
    t.squad.push({ p, price: costs[i], how: 'RET' });
    p.retainedBy = t.id;
  });
  t.purse = RULES.PURSE - retentionDeduction(list, official);
  t.retOfficial = !!official;
  const capped = list.filter(p => p.capped).length, unc = list.length - capped;
  t.rtm.left = RULES.MAX_KEEP - list.length;
  t.rtm.capped = Math.min(RULES.MAX_KEEP_CAPPED - capped, t.rtm.left);
  t.rtm.uncapped = Math.min(RULES.MAX_KEEP_UNCAPPED - unc, t.rtm.left);
}

/* ---------------- sets (official 2025 order) ---------------- */
function setLabel(code) {
  if (code === 'LATE') return 'Late Additions';
  if (code === 'ACC') return 'Accelerated Auction';
  const m = code.match(/^([A-Z]+?)(\d+)$/);
  if (!m) return code;
  if (m[1] === 'M') return `Marquee Set ${m[2]}`;
  return `${SET_NAMES[m[1]] || m[1]} ${m[2]}`;
}
/**
 * Pool players come up set by set in official player-number order (within a set the order is
 * drawn at random, as in the real auction). Players a franchise chose to release from its
 * official retentions join the first set of their role.
 */
function buildSets(pool) {
  const byCode = new Map();
  const ordered = pool.slice().sort((a, b) => (a.no || 9999) - (b.no || 9999));
  for (const p of ordered) {
    let code = p.set;
    if (!p.no) code = (p.capped ? '' : 'U') + ROLE_SET[p.role][0] + '1';
    if (!byCode.has(code)) byCode.set(code, []);
    byCode.get(code).push(p);
  }
  const order = [...byCode.keys()].sort((a, b) => {
    const fa = byCode.get(a).find(p => p.no), fb = byCode.get(b).find(p => p.no);
    return (fa ? fa.no : 0) - (fb ? fb.no : 0);
  });
  return order.map((code, i) => ({ code, idx: i + 1, name: setLabel(code), players: shuffle(byCode.get(code)) }));
}
/** Index of the first set after which the official format switches to the accelerated process (player 117+). */
function acceleratedFrom(sets) {
  const i = sets.findIndex(s => s.players.some(p => p.no >= 117));
  return i < 0 ? sets.length : i;
}

/* ---------------- AI valuation ---------------- */
function roleNeed(t, p) {
  const [mn, mx] = TARGET[p.role];
  const c = tRole(t, p.role);
  let need;
  if (c < mn) need = 1.22 + (mn - c) * 0.07;
  else if (c < mx) need = 0.92;
  else need = 0.4;
  if (tCount(t) >= 22 && c >= mn) need *= 0.6;
  // AR and WK can cover batting needs, so batters are less urgent if those are stacked
  return need;
}
/** Chance a franchise is interested in a player at all (most squad players draw only a few bidders). */
function interestChance(t, p) {
  let c = p.ovr >= 84 ? 0.92 : clamp(0.05 + (p.ovr - 58) * 0.027, 0.04, 0.8);   // 60 → 10 %, 70 → 37 %, 80 → 64 %
  const need = roleNeed(t, p);
  if (need > 1) c += 0.15; else if (need < 0.5) c *= 0.35;
  c *= 0.55 + Math.max(0, 22 - tCount(t)) / 22;                   // empty squads shop harder
  return clamp(c, 0.03, 0.97);
}
/** Money the AI holds back to fill the rest of its squad (game AI only; the rule safeguard is reserveFor). */
function planReserve(t) { return Math.max(0, 22 - (tCount(t) + 1)) * 55; }

/* typical fair price (lakhs) by rating, fitted to the real 2025 mega auction prices */
const WORTH = [[50, 20], [56, 30], [62, 42], [68, 85], [72, 110], [76, 165], [80, 360], [84, 1000], [88, 1900], [92, 2400], [99, 2700]];
function worth(ovr) {
  for (let i = 1; i < WORTH.length; i++) {
    const [o1, v1] = WORTH[i - 1], [o2, v2] = WORTH[i];
    if (ovr <= o2) return v1 * Math.pow(v2 / v1, clamp((ovr - o1) / (o2 - o1), 0, 1));
  }
  return WORTH[WORTH.length - 1][1];
}
function valuation(t, p, noise, hype, accel) {
  let v = worth(p.ovr);
  v *= roleNeed(t, p);
  // proven Indian players are scarce, so the market pays a premium for them
  if (!p.overseas && p.capped) v *= p.ovr >= 84 ? 1.3 : 1.1;
  v *= t.persona.pref[p.role];
  if (p.overseas) {
    const left = RULES.MAX_OVERSEAS - tOverseas(t);
    if (left <= 0) return 0;
    if (left <= 2 && p.ovr < 85) v *= 0.75;
  }
  const spend = Math.max(0, maxSpend(t) - planReserve(t) + reserveFor(t));
  const slots = Math.max(1, 22 - tCount(t));
  v *= clamp(spend / slots / 300, 0.55, 1.35);                  // money in hand vs. slots to fill
  if (p.ovr >= 86) v *= t.persona.starPower;
  v *= t.persona.aggr * noise * hype;
  const share = p.ovr >= 88 ? 0.36 : p.ovr >= 80 ? 0.24 : 0.14;
  v = Math.min(v, spend * share + p.base, spend);
  if (v < p.base * 0.95) v = 0;                                // not worth the base price: pass
  // short of 18 in the accelerated round: willing to pay base for a needed player
  if (accel && tCount(t) < RULES.MIN_SQUAD && v < p.base) v = p.base;
  return Math.max(0, Math.round(Math.min(v, maxSpend(t))));
}

function prepareLotValues(lot, state) {
  lot.val = {};
  for (const t of Object.values(state.teams)) {
    if (t.human) continue;
    const urgent = lot.accel && tCount(t) < RULES.MIN_SQUAD;
    if (!urgent && Math.random() > interestChance(t, lot.player)) { lot.val[t.id] = 0; continue; }
    lot.val[t.id] = valuation(t, lot.player, rand(0.8, 1.15), lot.hype || 1, lot.accel);
  }
}

/** Pick an AI team to place the next bid, or null. */
function pickAIBidder(lot, state, idle) {
  const amt = bidAfter(lot);
  const cands = Object.values(state.teams).filter(t =>
    !t.human && t.id !== lot.leader && canBid(t, lot.player, amt) && (lot.val[t.id] || 0) >= amt);
  if (!cands.length) return null;
  // a short pause is natural, but a team that still values the player well above the price won't let it go
  const headroom = Math.max(...cands.map(t => lot.val[t.id])) / Math.max(amt, 1);
  const pBid = idle === 0 ? 0.85 : headroom > 1.25 ? 0.97 : 0.6;
  if (Math.random() > pBid) return null;
  const lateEntry = amt > lot.player.base * 3 ? 0.35 : 1;
  const weights = cands.map(t => (lot.bidders.has(t.id) ? 3 : lateEntry) * (0.6 + ((lot.val[t.id] - amt) / Math.max(amt, 1))));
  let r = Math.random() * weights.reduce((a, b) => a + Math.max(0.05, b), 0);
  for (let i = 0; i < cands.length; i++) { r -= Math.max(0.05, weights[i]); if (r <= 0) return cands[i]; }
  return cands[cands.length - 1];
}

/** Largest valid bid on the increment ladder that is <= target, starting above price. */
function ladderUpTo(price, target) {
  let v = price, n = nextBidAmount(price);
  while (n <= target) { v = n; n = nextBidAmount(n); }
  return v;
}
function raiseOptions(price, t, p) {
  const out = [];
  let n = nextBidAmount(price);
  while (canBid(t, p, n) && out.length < 40) { out.push(n); n = nextBidAmount(n); }
  return out;
}
function aiWantsRTM(t, lot) {
  const v = (lot.val[t.id] || 0) * 1.1;
  return lot.player.ovr >= 72 && v >= lot.bid && canBid(t, lot.player, lot.bid);
}
function aiFinalRaise(t, lot) {
  const target = Math.min((lot.val[t.id] || 0) * 0.95, maxSpend(t));
  if (target <= lot.bid) return lot.bid;
  return ladderUpTo(lot.bid, target);
}
function aiMatch(t, lot, price) {
  return (lot.val[t.id] || 0) * 1.1 >= price && canBid(t, lot.player, price);
}

/* ---------------- results ---------------- */
function bestXI(t) {
  const pool = t.squad.map(s => s.p).sort((a, b) => b.ovr - a.ovr);
  const xi = []; let os = 0;
  const add = p => { xi.push(p); if (p.overseas) os++; };
  const wk = pool.find(p => p.role === 'WK' && (!p.overseas || os < 4));
  if (wk) add(wk);
  for (const p of pool) {
    if (xi.length >= 11) break;
    if (xi.includes(p)) continue;
    if (p.overseas && os >= RULES.MAX_XI_OVERSEAS) continue;
    add(p);
  }
  const isBowler = p => p.role === 'PACE' || p.role === 'SPIN' || (p.role === 'AR' && p.bowl >= 55);
  let guard = 0;
  while (xi.filter(isBowler).length < 5 && guard++ < 6) {
    const sub = pool.find(p => !xi.includes(p) && isBowler(p) && (!p.overseas || os < 4));
    const out = xi.slice().reverse().find(p => !isBowler(p) && p !== wk);
    if (!sub || !out) break;
    xi.splice(xi.indexOf(out), 1); if (out.overseas) os--;
    add(sub);
  }
  return xi;
}
function teamStrength(t) {
  const xi = bestXI(t);
  if (!xi.length) return 0;
  const xiAvg = xi.reduce((a, p) => a + p.ovr, 0) / 11;
  const bench = t.squad.map(s => s.p).filter(p => !xi.includes(p)).sort((a, b) => b.ovr - a.ovr).slice(0, 5);
  const benchAvg = bench.length ? bench.reduce((a, p) => a + p.ovr, 0) / 5 : 0;
  return Math.round((xiAvg * 0.85 + benchAvg * 0.15) * 10) / 10;
}
