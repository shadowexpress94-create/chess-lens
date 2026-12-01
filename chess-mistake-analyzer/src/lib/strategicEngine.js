// Strategic Chess Engine for the Theory Lab.
//
// It plays with a *style* (an imbalance opening book and a strategic plan it commits to for up to 10
// moves) on top of a SOLID search. Version 2 changes the order of those two things:
//
//   1. The search decides what is objectively good: iterative deepening, transposition table, principal
//      variation search, killer and history ordering, null-move pruning, late-move reductions, check
//      extensions, repetition detection and a full quiescence search with SEE pruning.
//   2. The plan only chooses between moves the search already rates within STYLE_BAND of the best, so a plan
//      bonus can never again outweigh a tactic (that was the cause of pieces being hung in version 1).
//   3. A tactic that wins at least +1.40 (or mates) is simply played: "Explosive Strike".
//
// It uses its own fast mailbox board; chess.js is only used for FEN in and SAN out.
//
// API: new StrategicChessEngine().chooseMove(fen, depth 1..5) -> result object. reset() starts a new game.

import { Chess } from "chess.js";

const MATE = 100000;
const MATE_BOUND = MATE - 1000;
const INF = 1e9;
const MAXPLY = 160;

const STRIKE_CP = 140; // a tactic worth +1.40 pawns overrides the plan
const STYLE_BAND = 25; // the plan may only pick among moves this close to the best
const ROOT_MARGIN = 50; // root moves within this of the best get an exact score
const TENSION_PENALTY = 35;
const PLAN_LENGTH = 10;
const CONTEMPT = 15; // a draw is slightly bad for the engine: it should not repeat when it is better

// UI depth 1..5 -> search limits. Strength is mostly decided by the time budget.
const MAX_DEPTH = [4, 6, 8, 10, 14];
const BUDGET_MS = [350, 900, 1800, 3500, 6000];

export const THEMES = {
  OUTSIDE_PASSER_SQUEEZE: {
    label: "Outside Passer Squeeze",
    desc: "Trade down towards an endgame where a wing pawn majority creates a far-away passed pawn, and bring the king to the centre.",
  },
  OUTPOST_DOMINATION: {
    label: "Outpost Domination",
    desc: "Build a protected d4/e4 centre and plant knights and bishops on squares the enemy pawns can never kick away.",
  },
  KINGSIDE_STORM: {
    label: "Kingside Storm",
    desc: "Gain space with the wing pawns, then bring pieces towards the enemy king and open files against it.",
  },
  PROPHYLACTIC_MANEUVER: {
    label: "Prophylactic Maneuver",
    desc: "Control the centre, keep the king safe, and stop the enemy pieces from reaching active squares.",
  },
};

// Each entry: moves played so far (SAN) -> a reply for the side to move, with the theme it serves.
const BOOK_LINES = [
  { line: [], reply: "c4", theme: "OUTPOST_DOMINATION", name: "English Opening" },
  { line: ["d4"], reply: "Nf6", theme: "PROPHYLACTIC_MANEUVER", name: "Indian Defence" },
  { line: ["d4"], reply: "f5", theme: "KINGSIDE_STORM", name: "Dutch Defence" },
  { line: ["d4", "Nf6", "c4"], reply: "c5", theme: "OUTSIDE_PASSER_SQUEEZE", name: "Benoni setup" },
  { line: ["d4", "Nf6", "c4", "c5", "d5"], reply: "b5", theme: "OUTSIDE_PASSER_SQUEEZE", name: "Benko Gambit" },
  { line: ["d4", "Nf6", "c4", "e6"], reply: "g3", theme: "PROPHYLACTIC_MANEUVER", name: "Catalan" },
  { line: ["d4", "d5"], reply: "c4", theme: "OUTPOST_DOMINATION", name: "Queen's Gambit" },
  { line: ["e4"], reply: "e6", theme: "PROPHYLACTIC_MANEUVER", name: "French Defence" },
  { line: ["e4", "e6"], reply: "d4", theme: "KINGSIDE_STORM", name: "French: d4" },
  { line: ["e4", "e6", "d4"], reply: "d5", theme: "PROPHYLACTIC_MANEUVER", name: "French Defence" },
  { line: ["e4", "e6", "d4", "d5"], reply: "e5", theme: "KINGSIDE_STORM", name: "French Advance" },
  { line: ["e4", "c5"], reply: "c3", theme: "OUTPOST_DOMINATION", name: "Alapin Sicilian" },
];

const posKey = (fen) => fen.split(" ").slice(0, 4).join(" ");

const IMBALANCE_BOOK = new Map();
for (const b of BOOK_LINES) {
  const c = new Chess();
  for (const san of b.line) c.move(san);
  const key = posKey(c.fen());
  if (!IMBALANCE_BOOK.has(key)) IMBALANCE_BOOK.set(key, []);
  IMBALANCE_BOOK.get(key).push(b);
}

// ---------------------------------------------------------------------------------------------
// Board. Squares: index = row * 8 + col, row 0 = rank 8. Pieces: 1 p, 2 n, 3 b, 4 r, 5 q, 6 k;
// White positive, Black negative. Moves are packed into one integer (no allocation in the search):
//   from | to << 6 | piece << 12 | captured << 15 | promo << 18 | ep << 21 | castle << 22
// ---------------------------------------------------------------------------------------------

const CODE = { p: 1, n: 2, b: 3, r: 4, q: 5, k: 6 };
const TYPE = [null, "p", "n", "b", "r", "q", "k"];
const sqName = (sq) => "abcdefgh"[sq & 7] + (8 - (sq >> 3));
const nameSq = (n) => (8 - Number(n[1])) * 8 + (n.charCodeAt(0) - 97);

const mk = (from, to, piece, cap, promo, ep, castle) => from | (to << 6) | (piece << 12) | (cap << 15) | (promo << 18) | (ep << 21) | (castle << 22);
const mFrom = (m) => m & 63;
const mTo = (m) => (m >> 6) & 63;
const mPiece = (m) => (m >> 12) & 7;
const mCap = (m) => (m >> 15) & 7;
const mPromo = (m) => (m >> 18) & 7;
const mEp = (m) => (m >> 21) & 1;
const mCastle = (m) => (m >> 22) & 3;

const KN = [];
const KG = [];
const ORTHO = [];
const DIAG = [];
for (let sq = 0; sq < 64; sq++) {
  const r = sq >> 3, c = sq & 7;
  KN[sq] = [];
  KG[sq] = [];
  for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
    const rr = r + dr, cc = c + dc;
    if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) KN[sq].push(rr * 8 + cc);
  }
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr, cc = c + dc;
      if ((dr || dc) && rr >= 0 && rr < 8 && cc >= 0 && cc < 8) KG[sq].push(rr * 8 + cc);
    }
  const ray = (dr, dc) => {
    const out = [];
    for (let rr = r + dr, cc = c + dc; rr >= 0 && rr < 8 && cc >= 0 && cc < 8; rr += dr, cc += dc) out.push(rr * 8 + cc);
    return out;
  };
  ORTHO[sq] = [ray(-1, 0), ray(1, 0), ray(0, -1), ray(0, 1)];
  DIAG[sq] = [ray(-1, -1), ray(-1, 1), ray(1, -1), ray(1, 1)];
}

const CR = new Array(64).fill(15); // castling rights lost when a piece moves from/to this square
CR[60] = 12; CR[63] = 14; CR[56] = 13; CR[4] = 3; CR[7] = 11; CR[0] = 7;

// Zobrist keys: two independent 32-bit hashes (one indexes the table, one verifies the entry).
function makeZobrist(seed) {
  let s = seed | 0;
  const rnd = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return s | 0;
  };
  const z = { piece: new Int32Array(13 * 64), castle: new Int32Array(16), ep: new Int32Array(8), side: 0 };
  for (let i = 0; i < z.piece.length; i++) z.piece[i] = rnd();
  for (let i = 0; i < 16; i++) z.castle[i] = rnd();
  for (let i = 0; i < 8; i++) z.ep[i] = rnd();
  z.side = rnd();
  return z;
}
const Z1 = makeZobrist(0x2545f491);
const Z2 = makeZobrist(0x6a09e667);

function parseFen(fen) {
  const [placement, turn, castling, ep, half] = fen.split(" ");
  const b = new Int8Array(64);
  const ksq = new Int8Array(2).fill(-1); // [white, black]
  let sq = 0;
  for (const ch of placement) {
    if (ch === "/") continue;
    if (/\d/.test(ch)) sq += Number(ch);
    else {
      const code = CODE[ch.toLowerCase()];
      const color = ch === ch.toUpperCase() ? 1 : -1;
      b[sq] = code * color;
      if (code === 6) ksq[color === 1 ? 0 : 1] = sq;
      sq++;
    }
  }
  let cr = 0;
  if (castling.includes("K")) cr |= 1;
  if (castling.includes("Q")) cr |= 2;
  if (castling.includes("k")) cr |= 4;
  if (castling.includes("q")) cr |= 8;
  const pos = {
    b,
    turn: turn === "w" ? 1 : -1,
    castling: cr,
    ep: ep && ep !== "-" ? nameSq(ep) : -1,
    ksq,
    half: Number(half) || 0,
    h1: 0,
    h2: 0,
    sp: 0,
    n: 0,
    keys: new Int32Array(1024),
    stC: new Int8Array(MAXPLY + 8),
    stE: new Int16Array(MAXPLY + 8),
    stCap: new Int8Array(MAXPLY + 8),
    stH1: new Int32Array(MAXPLY + 8),
    stH2: new Int32Array(MAXPLY + 8),
    stHalf: new Int16Array(MAXPLY + 8),
  };
  hashFull(pos);
  pos.keys[0] = pos.h1;
  pos.n = 1;
  return pos;
}

function hashFull(pos) {
  let h1 = 0, h2 = 0;
  for (let sq = 0; sq < 64; sq++) {
    const v = pos.b[sq];
    if (v) {
      h1 ^= Z1.piece[(v + 6) * 64 + sq];
      h2 ^= Z2.piece[(v + 6) * 64 + sq];
    }
  }
  h1 ^= Z1.castle[pos.castling];
  h2 ^= Z2.castle[pos.castling];
  if (pos.ep >= 0) {
    h1 ^= Z1.ep[pos.ep & 7];
    h2 ^= Z2.ep[pos.ep & 7];
  }
  if (pos.turn === -1) {
    h1 ^= Z1.side;
    h2 ^= Z2.side;
  }
  pos.h1 = h1;
  pos.h2 = h2;
}

function attacked(pos, sq, by) {
  const b = pos.b;
  const r = sq >> 3, c = sq & 7;
  const pr = by === 1 ? r + 1 : r - 1; // row an attacking pawn would stand on
  if (pr >= 0 && pr < 8) {
    if (c > 0 && b[pr * 8 + c - 1] === by) return true;
    if (c < 7 && b[pr * 8 + c + 1] === by) return true;
  }
  const kn = KN[sq];
  for (let i = 0; i < kn.length; i++) if (b[kn[i]] === 2 * by) return true;
  const kg = KG[sq];
  for (let i = 0; i < kg.length; i++) if (b[kg[i]] === 6 * by) return true;
  const o = ORTHO[sq];
  for (let k = 0; k < 4; k++) {
    const ray = o[k];
    for (let i = 0; i < ray.length; i++) {
      const p = b[ray[i]];
      if (p) {
        if (p === 4 * by || p === 5 * by) return true;
        break;
      }
    }
  }
  const d = DIAG[sq];
  for (let k = 0; k < 4; k++) {
    const ray = d[k];
    for (let i = 0; i < ray.length; i++) {
      const p = b[ray[i]];
      if (p) {
        if (p === 3 * by || p === 5 * by) return true;
        break;
      }
    }
  }
  return false;
}

const inCheck = (pos) => attacked(pos, pos.ksq[pos.turn === 1 ? 0 : 1], -pos.turn);

/** Pseudo-legal moves into `out`; returns the count. The caller rejects moves that leave the king in check. */
function gen(pos, out, capsOnly) {
  const b = pos.b, us = pos.turn;
  let n = 0;
  for (let from = 0; from < 64; from++) {
    const v = b[from];
    if (!v || v * us < 0) continue;
    const piece = v * us;
    const r = from >> 3, c = from & 7;
    if (piece === 1) {
      const dir = us === 1 ? -1 : 1;
      const last = us === 1 ? 0 : 7;
      const startRow = us === 1 ? 6 : 1;
      const nr = r + dir;
      const to1 = nr * 8 + c;
      if (!b[to1]) {
        if (nr === last) {
          out[n++] = mk(from, to1, 1, 0, 5, 0, 0);
          if (!capsOnly) {
            out[n++] = mk(from, to1, 1, 0, 4, 0, 0);
            out[n++] = mk(from, to1, 1, 0, 3, 0, 0);
            out[n++] = mk(from, to1, 1, 0, 2, 0, 0);
          }
        } else if (!capsOnly) {
          out[n++] = mk(from, to1, 1, 0, 0, 0, 0);
          if (r === startRow && !b[to1 + dir * 8]) out[n++] = mk(from, to1 + dir * 8, 1, 0, 0, 0, 0);
        }
      }
      for (let dc = -1; dc <= 1; dc += 2) {
        const cc = c + dc;
        if (cc < 0 || cc > 7) continue;
        const to = nr * 8 + cc;
        const t = b[to];
        if (t && t * us < 0) {
          const cap = t < 0 ? -t : t;
          if (nr === last) {
            out[n++] = mk(from, to, 1, cap, 5, 0, 0);
            if (!capsOnly) {
              out[n++] = mk(from, to, 1, cap, 4, 0, 0);
              out[n++] = mk(from, to, 1, cap, 3, 0, 0);
              out[n++] = mk(from, to, 1, cap, 2, 0, 0);
            }
          } else out[n++] = mk(from, to, 1, cap, 0, 0, 0);
        } else if (to === pos.ep) out[n++] = mk(from, to, 1, 1, 0, 1, 0);
      }
    } else if (piece === 2 || piece === 6) {
      const list = piece === 2 ? KN[from] : KG[from];
      for (let i = 0; i < list.length; i++) {
        const to = list[i];
        const t = b[to];
        if (t * us > 0) continue;
        if (t) out[n++] = mk(from, to, piece, t < 0 ? -t : t, 0, 0, 0);
        else if (!capsOnly) out[n++] = mk(from, to, piece, 0, 0, 0, 0);
      }
      if (piece === 6 && !capsOnly) {
        const home = us === 1 ? 60 : 4;
        if (from === home && !attacked(pos, home, -us)) {
          const ks = us === 1 ? 1 : 4, qs = us === 1 ? 2 : 8;
          if (pos.castling & ks && !b[home + 1] && !b[home + 2] && b[home + 3] === 4 * us &&
              !attacked(pos, home + 1, -us) && !attacked(pos, home + 2, -us)) out[n++] = mk(from, home + 2, 6, 0, 0, 0, 1);
          if (pos.castling & qs && !b[home - 1] && !b[home - 2] && !b[home - 3] && b[home - 4] === 4 * us &&
              !attacked(pos, home - 1, -us) && !attacked(pos, home - 2, -us)) out[n++] = mk(from, home - 2, 6, 0, 0, 0, 2);
        }
      }
    } else {
      const slide = (rays) => {
        for (let k = 0; k < rays.length; k++) {
          const ray = rays[k];
          for (let i = 0; i < ray.length; i++) {
            const to = ray[i];
            const t = b[to];
            if (t * us > 0) break;
            if (t) {
              out[n++] = mk(from, to, piece, t < 0 ? -t : t, 0, 0, 0);
              break;
            }
            if (!capsOnly) out[n++] = mk(from, to, piece, 0, 0, 0, 0);
          }
        }
      };
      if (piece !== 4) slide(DIAG[from]);
      if (piece !== 3) slide(ORTHO[from]);
    }
  }
  return n;
}

function make(pos, m) {
  const b = pos.b, us = pos.turn;
  const from = m & 63, to = (m >> 6) & 63, piece = (m >> 12) & 7, promo = (m >> 18) & 7;
  const sp = pos.sp++;
  pos.stC[sp] = pos.castling;
  pos.stE[sp] = pos.ep;
  pos.stH1[sp] = pos.h1;
  pos.stH2[sp] = pos.h2;
  pos.stHalf[sp] = pos.half;
  let h1 = pos.h1, h2 = pos.h2;
  if (pos.ep >= 0) {
    h1 ^= Z1.ep[pos.ep & 7];
    h2 ^= Z2.ep[pos.ep & 7];
  }
  h1 ^= Z1.castle[pos.castling];
  h2 ^= Z2.castle[pos.castling];

  const moving = b[from];
  h1 ^= Z1.piece[(moving + 6) * 64 + from];
  h2 ^= Z2.piece[(moving + 6) * 64 + from];
  let capSq = to;
  if ((m >> 21) & 1) capSq = to + (us === 1 ? 8 : -8);
  const capV = b[capSq];
  pos.stCap[sp] = capV;
  if (capV) {
    h1 ^= Z1.piece[(capV + 6) * 64 + capSq];
    h2 ^= Z2.piece[(capV + 6) * 64 + capSq];
    b[capSq] = 0;
  }
  const placed = promo ? us * promo : moving;
  b[from] = 0;
  b[to] = placed;
  h1 ^= Z1.piece[(placed + 6) * 64 + to];
  h2 ^= Z2.piece[(placed + 6) * 64 + to];

  const castle = (m >> 22) & 3;
  if (castle) {
    const rf = castle === 1 ? to + 1 : to - 2;
    const rt = castle === 1 ? to - 1 : to + 1;
    const rook = b[rf];
    b[rf] = 0;
    b[rt] = rook;
    h1 ^= Z1.piece[(rook + 6) * 64 + rf] ^ Z1.piece[(rook + 6) * 64 + rt];
    h2 ^= Z2.piece[(rook + 6) * 64 + rf] ^ Z2.piece[(rook + 6) * 64 + rt];
  }
  if (piece === 6) pos.ksq[us === 1 ? 0 : 1] = to;
  pos.castling &= CR[from] & CR[to];
  pos.ep = piece === 1 && (to - from === 16 || from - to === 16) ? (from + to) >> 1 : -1;
  h1 ^= Z1.castle[pos.castling] ^ Z1.side;
  h2 ^= Z2.castle[pos.castling] ^ Z2.side;
  if (pos.ep >= 0) {
    h1 ^= Z1.ep[pos.ep & 7];
    h2 ^= Z2.ep[pos.ep & 7];
  }
  pos.h1 = h1;
  pos.h2 = h2;
  pos.half = piece === 1 || capV ? 0 : pos.half + 1;
  pos.turn = -us;
  pos.keys[pos.n++] = h1;
}

function unmake(pos, m) {
  const b = pos.b;
  const sp = --pos.sp;
  const us = -pos.turn;
  pos.turn = us;
  pos.n--;
  const from = m & 63, to = (m >> 6) & 63, piece = (m >> 12) & 7;
  b[from] = us * piece;
  const capV = pos.stCap[sp];
  if ((m >> 21) & 1) {
    b[to] = 0;
    b[to + (us === 1 ? 8 : -8)] = capV;
  } else b[to] = capV;
  const castle = (m >> 22) & 3;
  if (castle) {
    const rf = castle === 1 ? to + 1 : to - 2;
    const rt = castle === 1 ? to - 1 : to + 1;
    b[rf] = b[rt];
    b[rt] = 0;
  }
  if (piece === 6) pos.ksq[us === 1 ? 0 : 1] = from;
  pos.castling = pos.stC[sp];
  pos.ep = pos.stE[sp];
  pos.h1 = pos.stH1[sp];
  pos.h2 = pos.stH2[sp];
  pos.half = pos.stHalf[sp];
}

function makeNull(pos) {
  const sp = pos.sp++;
  pos.stE[sp] = pos.ep;
  pos.stH1[sp] = pos.h1;
  pos.stH2[sp] = pos.h2;
  pos.stHalf[sp] = pos.half;
  if (pos.ep >= 0) {
    pos.h1 ^= Z1.ep[pos.ep & 7];
    pos.h2 ^= Z2.ep[pos.ep & 7];
  }
  pos.h1 ^= Z1.side;
  pos.h2 ^= Z2.side;
  pos.ep = -1;
  pos.turn = -pos.turn;
  pos.half++;
  pos.keys[pos.n++] = pos.h1;
}

function unmakeNull(pos) {
  const sp = --pos.sp;
  pos.turn = -pos.turn;
  pos.n--;
  pos.ep = pos.stE[sp];
  pos.h1 = pos.stH1[sp];
  pos.h2 = pos.stH2[sp];
  pos.half = pos.stHalf[sp];
}

// ---------------------------------------------------------------------------------------------
// Static exchange evaluation: what a capture wins or loses once everyone recaptures on the square.
// ---------------------------------------------------------------------------------------------

const SEEV = [0, 100, 320, 330, 500, 900, 20000];
const seeGain = new Int32Array(40);
const seeSq = new Int8Array(40);
const seeVal = new Int8Array(40);

function leastValuableAttacker(b, to, side) {
  const r = to >> 3, c = to & 7;
  const pr = side === 1 ? r + 1 : r - 1;
  if (pr >= 0 && pr < 8) {
    if (c > 0 && b[pr * 8 + c - 1] === side) return pr * 8 + c - 1;
    if (c < 7 && b[pr * 8 + c + 1] === side) return pr * 8 + c + 1;
  }
  const kn = KN[to];
  for (let i = 0; i < kn.length; i++) if (b[kn[i]] === 2 * side) return kn[i];
  const d = DIAG[to], o = ORTHO[to];
  for (let k = 0; k < 4; k++) {
    const ray = d[k];
    for (let i = 0; i < ray.length; i++) {
      const p = b[ray[i]];
      if (p) {
        if (p === 3 * side) return ray[i];
        break;
      }
    }
  }
  for (let k = 0; k < 4; k++) {
    const ray = o[k];
    for (let i = 0; i < ray.length; i++) {
      const p = b[ray[i]];
      if (p) {
        if (p === 4 * side) return ray[i];
        break;
      }
    }
  }
  for (let k = 0; k < 4; k++) {
    for (const rays of [d, o]) {
      const ray = rays[k];
      for (let i = 0; i < ray.length; i++) {
        const p = b[ray[i]];
        if (p) {
          if (p === 5 * side) return ray[i];
          break;
        }
      }
    }
  }
  const kg = KG[to];
  for (let i = 0; i < kg.length; i++) if (b[kg[i]] === 6 * side) return kg[i];
  return -1;
}

function see(pos, m) {
  const b = pos.b;
  const from = m & 63, to = (m >> 6) & 63, piece = (m >> 12) & 7, cap = (m >> 15) & 7;
  let side = pos.turn;
  let nrem = 0;
  seeSq[nrem] = from;
  seeVal[nrem++] = b[from];
  b[from] = 0;
  if ((m >> 21) & 1) {
    const e = to + (side === 1 ? 8 : -8);
    seeSq[nrem] = e;
    seeVal[nrem++] = b[e];
    b[e] = 0;
  }
  let aVal = SEEV[piece];
  seeGain[0] = SEEV[cap];
  let d = 0;
  for (;;) {
    d++;
    seeGain[d] = aVal - seeGain[d - 1];
    if (Math.max(-seeGain[d - 1], seeGain[d]) < 0) break;
    side = -side;
    const s = leastValuableAttacker(b, to, side);
    if (s < 0) break;
    const pv = b[s];
    aVal = SEEV[pv < 0 ? -pv : pv];
    seeSq[nrem] = s;
    seeVal[nrem++] = pv;
    b[s] = 0;
  }
  for (let i = nrem - 1; i >= 0; i--) b[seeSq[i]] = seeVal[i];
  while (--d) seeGain[d - 1] = -Math.max(-seeGain[d - 1], seeGain[d]);
  return seeGain[0];
}

// ---------------------------------------------------------------------------------------------
// Evaluation (centipawns, from the side to move's point of view). No allocation per call.
// ---------------------------------------------------------------------------------------------

const VAL = [0, 100, 320, 330, 500, 900, 0];
const NPM_VAL = [0, 0, 3, 3, 5, 9, 0];
const ATT_VAL = [0, 1, 3, 3, 5, 9, 10]; // attacker class used for "attacked by something cheaper"

const PST_SRC = {
  p: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
  n: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
  b: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
  r: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
  q: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
  kMg: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20],
  kEg: [-50,-40,-30,-20,-20,-30,-40,-50, -30,-20,-10,0,0,-10,-20,-30, -30,-10,20,30,30,20,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,20,30,30,20,-10,-30, -30,-30,0,0,0,0,-30,-30, -50,-30,-30,-30,-30,-30,-30,-50],
};
const PST = [null, PST_SRC.p, PST_SRC.n, PST_SRC.b, PST_SRC.r, PST_SRC.q];
const PST_KMG = PST_SRC.kMg;
const PST_KEG = PST_SRC.kEg;

const PASSED_BONUS = [0, 5, 10, 20, 35, 60, 100, 0];

// Scratch arrays, reused by every evaluate() call.
const ATT = [new Uint8Array(64), new Uint8Array(64)]; // cheapest attacker class per square, per colour
const ZONE = [new Uint8Array(64), new Uint8Array(64)]; // squares around each king
const MINROW = [new Int8Array(10), new Int8Array(10)]; // most advanced pawn row per file (8 = none), files padded by one
const MAXROW = [new Int8Array(10), new Int8Array(10)];
const PAWNS = [new Uint8Array(10), new Uint8Array(10)];
const LIST_SQ = [new Int8Array(16), new Int8Array(16)];
const LIST_N = [0, 0];

function evaluate(pos) {
  const b = pos.b;
  ATT[0].fill(0); ATT[1].fill(0);
  ZONE[0].fill(0); ZONE[1].fill(0);
  for (let c = 0; c < 2; c++) {
    MINROW[c].fill(8);
    MAXROW[c].fill(-1);
    PAWNS[c].fill(0);
    LIST_N[c] = 0;
  }
  let base = 0; // material + piece-square, white minus black
  let npm = 0;
  let pawnCount = 0;
  const bishops = [0, 0];
  const queens = [0, 0];

  for (let sq = 0; sq < 64; sq++) {
    const v = b[sq];
    if (!v) continue;
    const c = v > 0 ? 0 : 1;
    const t = v > 0 ? v : -v;
    const sgn = c === 0 ? 1 : -1;
    const row = sq >> 3, f = sq & 7;
    if (t === 6) continue;
    const pidx = c === 0 ? sq : sq ^ 56;
    base += sgn * (VAL[t] + PST[t][pidx]);
    if (t === 1) {
      pawnCount++;
      PAWNS[c][f + 1]++;
      if (row < MINROW[c][f + 1]) MINROW[c][f + 1] = row;
      if (row > MAXROW[c][f + 1]) MAXROW[c][f + 1] = row;
      const ar = c === 0 ? row - 1 : row + 1;
      if (ar >= 0 && ar < 8) {
        if (f > 0) ATT[c][ar * 8 + f - 1] = 1;
        if (f < 7) ATT[c][ar * 8 + f + 1] = 1;
      }
    } else {
      npm += NPM_VAL[t];
      LIST_SQ[c][LIST_N[c]++] = sq;
      if (t === 3) bishops[c]++;
      else if (t === 5) queens[c]++;
    }
  }
  if (pawnCount === 0 && npm <= 3) return 0; // a lone minor piece cannot mate

  const mg = Math.min(1, npm / 50); // 1 = middlegame, 0 = bare endgame
  const wk = pos.ksq[0], bk = pos.ksq[1];
  const ks = [wk, bk];
  for (let c = 0; c < 2; c++) {
    const k = ks[c];
    ZONE[c][k] = 1;
    const kg = KG[k];
    for (let i = 0; i < kg.length; i++) ZONE[c][kg[i]] = 1;
    // pawn-side squares one rank further in front of the king count too
    const fr = (k >> 3) + (c === 0 ? -2 : 2);
    if (fr >= 0 && fr < 8) for (let df = -1; df <= 1; df++) {
      const ff = (k & 7) + df;
      if (ff >= 0 && ff < 8) ZONE[c][fr * 8 + ff] = 1;
    }
  }

  let score = base;
  const mob = [0, 0]; // queen mobility, for the trap test
  const kAtt = [0, 0], kW = [0, 0]; // attackers of each colour's king: count and weight

  // Pass 2: attack maps and mobility for knights, bishops, rooks and queens.
  for (let c = 0; c < 2; c++) {
    const e = 1 - c;
    const sgn = c === 0 ? 1 : -1;
    const own = c === 0 ? 1 : -1;
    const foePawnAtt = ATT[e];
    for (let li = 0; li < LIST_N[c]; li++) {
      const sq = LIST_SQ[c][li];
      const t = (b[sq] > 0 ? b[sq] : -b[sq]);
      const cls = ATT_VAL[t];
      let m = 0;
      let hitsKing = 0;
      const wgt = t === 5 ? 5 : t === 4 ? 3 : 2;
      if (t === 2) {
        const kn = KN[sq];
        for (let i = 0; i < kn.length; i++) {
          const to = kn[i];
          const a = ATT[c][to];
          if (!a || cls < a) ATT[c][to] = cls;
          if (b[to] * own > 0) continue;
          if (foePawnAtt[to] !== 1) m++;
          if (ZONE[e][to]) hitsKing += 1;
        }
        score += sgn * (m - 4) * 4;
        if (m <= 1) score -= sgn * 15;
      } else {
        const diag = t !== 4, ortho = t !== 3;
        for (let pass = 0; pass < 2; pass++) {
          if (pass === 0 && !diag) continue;
          if (pass === 1 && !ortho) continue;
          const rays = pass === 0 ? DIAG[sq] : ORTHO[sq];
          for (let k = 0; k < 4; k++) {
            const ray = rays[k];
            for (let i = 0; i < ray.length; i++) {
              const to = ray[i];
              const a = ATT[c][to];
              if (!a || cls < a) ATT[c][to] = cls;
              const x = b[to];
              if (ZONE[e][to]) hitsKing += 1;
              if (x === 0) {
                if (foePawnAtt[to] !== 1) m++;
                continue;
              }
              if (x * own < 0) m++;
              break;
            }
          }
        }
        if (t === 3) {
          score += sgn * (m - 5) * 4;
          if (m <= 1) score -= sgn * 15;
        } else if (t === 4) {
          score += sgn * (m - 6) * 2;
        } else {
          mob[c] = m;
          score += sgn * (m - 10);
        }
      }
      if (hitsKing) {
        kAtt[e]++;
        kW[e] += wgt * Math.min(hitsKing, 3);
      }
      if (t === 4) {
        const f = sq & 7;
        const row = sq >> 3;
        if (!PAWNS[c][f + 1]) score += sgn * (PAWNS[e][f + 1] ? 8 : 15);
        if ((c === 0 && row === 1) || (c === 1 && row === 6)) score += sgn * 10;
      }
    }
  }
  // king attacks
  for (let c = 0; c < 2; c++) {
    const kg = KG[ks[c]];
    for (let i = 0; i < kg.length; i++) {
      const a = ATT[c][kg[i]];
      if (!a) ATT[c][kg[i]] = 10;
    }
  }

  // Pawn structure and passed pawns
  const passScale = 1 + (1 - mg) * 0.6;
  for (let c = 0; c < 2; c++) {
    const e = 1 - c;
    const sgn = c === 0 ? 1 : -1;
    for (let f = 0; f < 8; f++) {
      const n = PAWNS[c][f + 1];
      if (!n) continue;
      if (n > 1) score -= sgn * 10 * (n - 1);
      if (!PAWNS[c][f] && !PAWNS[c][f + 2]) score -= sgn * 12 * n;
      // passed pawn: only the front pawn of a file can be passed
      let passed = true;
      if (c === 0) {
        const r = MINROW[0][f + 1];
        for (let g = f; g <= f + 2; g++) if (MINROW[1][g] < r) passed = false;
        if (passed) score += sgn * PASSED_BONUS[7 - r] * passScale;
      } else {
        const r = MAXROW[1][f + 1];
        for (let g = f; g <= f + 2; g++) if (MAXROW[0][g] > r) passed = false;
        if (passed) score += sgn * PASSED_BONUS[r] * passScale;
      }
      void e;
    }
    if (bishops[c] >= 2) score += sgn * 30;
  }

  // King safety (middlegame only)
  for (let c = 0; c < 2; c++) {
    const sgn = c === 0 ? 1 : -1;
    const k = ks[c];
    const kr = k >> 3, kf = k & 7;
    const home = c === 0 ? kr >= 6 : kr <= 1;
    let shield = 0;
    if (home) {
      for (let g = kf - 1; g <= kf + 1; g++) {
        if (g < 0 || g > 7) continue;
        const pr = c === 0 ? MINROW[0][g + 1] : MAXROW[1][g + 1];
        const d = c === 0 ? kr - pr : pr - kr;
        if (PAWNS[c][g + 1] && d >= 1 && d <= 2) shield += d === 1 ? 10 : 6;
        else if (g === kf) shield -= 15;
      }
    }
    let danger = 0;
    if (kAtt[c] >= 2) {
      danger = Math.min(260, (kW[c] * kW[c]) / 6);
      if (!queens[1 - c]) danger /= 2;
    }
    score += sgn * mg * (shield - danger);
  }

  // Pieces attacked by something cheaper, or attacked and undefended; trapped queens.
  for (let c = 0; c < 2; c++) {
    const e = 1 - c;
    const sgn = c === 0 ? 1 : -1;
    for (let li = 0; li < LIST_N[c]; li++) {
      const sq = LIST_SQ[c][li];
      const t = b[sq] > 0 ? b[sq] : -b[sq];
      const a = ATT[e][sq];
      if (!a) continue;
      if (a < ATT_VAL[t]) score -= sgn * (VAL[t] / 10);
      else if (!ATT[c][sq]) score -= sgn * (VAL[t] / 16);
      if (t === 5 && mob[c] <= 2 && a < 9) score -= sgn * 60;
    }
  }

  // Mop-up: a big material lead with few pieces left should drive the enemy king to the edge.
  if (mg < 0.35 && (base > 250 || base < -250)) {
    const win = base > 0 ? 0 : 1;
    const lk = ks[1 - win], wkk = ks[win];
    const lr = lk >> 3, lc = lk & 7;
    const edge = Math.max(3 - Math.min(lr, 7 - lr), 3 - Math.min(lc, 7 - lc)) * 0 + (Math.abs(lr - 3.5) + Math.abs(lc - 3.5));
    const dist = Math.abs(lr - (wkk >> 3)) + Math.abs(lc - (wkk & 7));
    score += (win === 0 ? 1 : -1) * (edge * 10 + (14 - dist) * 4);
  }

  // king piece-square, blended between middlegame and endgame
  for (let c = 0; c < 2; c++) {
    const k = ks[c];
    const idx = c === 0 ? k : k ^ 56;
    score += (c === 0 ? 1 : -1) * (mg * PST_KMG[idx] + (1 - mg) * PST_KEG[idx]);
  }

  score += pos.turn === 1 ? 8 : -8; // tempo
  score = Math.round(score);
  return pos.turn === 1 ? score : -score;
}

// ---------------------------------------------------------------------------------------------
// Plan bonuses: used ONLY to choose between moves the search already rates as nearly equal.
// ---------------------------------------------------------------------------------------------

const rel = (color, r) => (color === "w" ? 7 - r : r); // 0 = own back rank, 7 = promotion rank

function sidesOf(pos) {
  const mkSide = () => ({ pawns: [], minors: [], pieces: [], rooks: [], king: null, pawnFiles: new Array(8).fill(0) });
  const side = { w: mkSide(), b: mkSide() };
  let npm = 0;
  for (let sq = 0; sq < 64; sq++) {
    const v = pos.b[sq];
    if (!v) continue;
    const color = v > 0 ? "w" : "b";
    const t = TYPE[v > 0 ? v : -v];
    const r = sq >> 3, c = sq & 7;
    const s = side[color];
    if (t === "p") {
      s.pawns.push({ r, c });
      s.pawnFiles[c]++;
    } else if (t === "k") s.king = { r, c };
    else {
      npm += NPM_VAL[CODE[t]];
      s.pieces.push({ t, r, c });
      if (t === "r") s.rooks.push({ r, c });
      if (t === "n" || t === "b") s.minors.push({ t, r, c });
    }
  }
  return { side, mg: Math.min(1, npm / 50) };
}

function planScore(pos, theme, color) {
  const { side, mg } = sidesOf(pos);
  const s = side[color];
  const foe = side[color === "w" ? "b" : "w"];
  const passed = [];
  for (const p of s.pawns) {
    const ahead = foe.pawns.some((q) => Math.abs(q.c - p.c) <= 1 && (color === "w" ? q.r < p.r : q.r > p.r));
    if (!ahead) passed.push(p);
  }
  let bonus = 0;
  const foeKing = foe.king;
  switch (theme) {
    case "OUTSIDE_PASSER_SQUEEZE": {
      for (const p of s.pawns) if (p.c <= 1 || p.c >= 6) bonus += rel(color, p.r) * 4;
      for (const p of passed) if (p.c <= 1 || p.c >= 6) bonus += 40;
      if (s.king && mg < 0.5) bonus += (7 - (Math.abs(s.king.c - 3.5) + Math.abs(s.king.r - 3.5))) * 6;
      bonus += (1 - mg) * 20;
      break;
    }
    case "OUTPOST_DOMINATION": {
      for (const m of s.minors) {
        const rr = rel(color, m.r);
        if (rr < 3 || rr > 5 || m.c < 2 || m.c > 5) continue;
        const supported = s.pawns.some((p) => Math.abs(p.c - m.c) === 1 && rel(color, p.r) === rr - 1);
        const kickable = foe.pawns.some((q) => Math.abs(q.c - m.c) === 1 && (color === "w" ? q.r < m.r : q.r > m.r));
        if (supported && !kickable) bonus += m.t === "n" ? 35 : 20;
      }
      for (const p of s.pawns) if ((p.c === 3 || p.c === 4) && rel(color, p.r) === 3) bonus += 15;
      break;
    }
    case "KINGSIDE_STORM": {
      if (!foeKing) break;
      const kingside = foeKing.c >= 4;
      for (const p of s.pawns) if (kingside ? p.c >= 5 : p.c <= 2) bonus += rel(color, p.r) * 5;
      for (const m of s.pieces) {
        const d = Math.max(Math.abs(m.r - foeKing.r), Math.abs(m.c - foeKing.c));
        if (d <= 3 && m.t !== "r") bonus += m.t === "q" ? 10 : 6;
      }
      for (const rk of s.rooks) if (!s.pawnFiles[rk.c] && Math.abs(rk.c - foeKing.c) <= 1) bonus += 15;
      break;
    }
    case "PROPHYLACTIC_MANEUVER": {
      for (const p of s.pawns) if ((p.c === 3 || p.c === 4) && rel(color, p.r) >= 3) bonus += 12;
      for (const m of foe.minors) if (rel(color, m.r) <= 2) bonus -= 15;
      if (s.king && rel(color, s.king.r) === 0 && (s.king.c <= 2 || s.king.c >= 6)) bonus += 25;
      break;
    }
    default:
  }
  return bonus;
}

// ---------------------------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------------------------

const TT_BITS = 20;
const TT_SIZE = 1 << TT_BITS;
const TT_MASK = TT_SIZE - 1;
const TT_KEY = new Int32Array(TT_SIZE);
const TT_MOVE = new Int32Array(TT_SIZE);
const TT_SCORE = new Int32Array(TT_SIZE);
const TT_DEPTH = new Int8Array(TT_SIZE).fill(-1);
const TT_FLAG = new Uint8Array(TT_SIZE); // 1 exact, 2 lower bound, 3 upper bound
const TT_AGE = new Uint8Array(TT_SIZE);
let ttAge = 0;

function clearTT() {
  TT_DEPTH.fill(-1);
  ttAge = 0;
}

class Stop extends Error {}

const MOVES = Array.from({ length: MAXPLY + 4 }, () => new Int32Array(256));
const SCORES = Array.from({ length: MAXPLY + 4 }, () => new Int32Array(256));
const QUIETS = Array.from({ length: MAXPLY + 4 }, () => new Int32Array(96));
const KILLERS = new Int32Array((MAXPLY + 4) * 2);
const HISTORY = new Int32Array(2 * 64 * 64);

const sameMove = (a, b) => a === b;

class Searcher {
  constructor(pos, deadline, rootTurn) {
    this.pos = pos;
    this.deadline = deadline;
    this.rootTurn = rootTurn;
    this.nodes = 0;
  }

  draw(pos) {
    return pos.turn === this.rootTurn ? -CONTEMPT : CONTEMPT;
  }

  tick() {
    if ((++this.nodes & 2047) === 0 && performance.now() > this.deadline) throw new Stop();
  }

  score(pos, ply, n, ttMove) {
    const moves = MOVES[ply], sc = SCORES[ply];
    const side = pos.turn === 1 ? 0 : 1;
    const k0 = KILLERS[ply * 2], k1 = KILLERS[ply * 2 + 1];
    for (let i = 0; i < n; i++) {
      const m = moves[i];
      let s;
      if (m === ttMove) s = 2000000000;
      else {
        const cap = (m >> 15) & 7;
        const promo = (m >> 18) & 7;
        if (cap || promo) {
          const piece = (m >> 12) & 7;
          s = cap * 16 - piece + (promo ? promo * 16 : 0);
          // captures that lose material by SEE go behind the quiet moves
          if (cap && SEEV[piece] > SEEV[cap] + 30 && see(pos, m) < 0) s -= 1000000;
          else s += 5000000;
        } else if (m === k0) s = 4000000;
        else if (m === k1) s = 3900000;
        else s = HISTORY[(side * 64 + (m & 63)) * 64 + ((m >> 6) & 63)];
      }
      sc[i] = s;
    }
  }

  qsearch(alpha, beta, ply, qd) {
    const pos = this.pos;
    this.tick();
    if (ply >= MAXPLY - 2) return evaluate(pos);
    const us = pos.turn;
    const check = qd < 3 ? inCheck(pos) : false;
    let best, stand = 0;
    if (check) best = -INF;
    else {
      stand = evaluate(pos);
      if (stand >= beta) return stand;
      if (stand > alpha) alpha = stand;
      best = stand;
    }
    const moves = MOVES[ply], sc = SCORES[ply];
    const n = gen(pos, moves, !check);
    for (let i = 0; i < n; i++) {
      const m = moves[i];
      const cap = (m >> 15) & 7, promo = (m >> 18) & 7, piece = (m >> 12) & 7;
      sc[i] = cap * 16 - piece + promo * 16 + (cap ? 1000 : 0);
    }
    let legal = 0;
    for (let i = 0; i < n; i++) {
      let bi = i;
      for (let j = i + 1; j < n; j++) if (sc[j] > sc[bi]) bi = j;
      if (bi !== i) {
        const tm = moves[i]; moves[i] = moves[bi]; moves[bi] = tm;
        const ts = sc[i]; sc[i] = sc[bi]; sc[bi] = ts;
      }
      const m = moves[i];
      if (!check) {
        const cap = (m >> 15) & 7, promo = (m >> 18) & 7, piece = (m >> 12) & 7;
        const gain = SEEV[cap] + (promo ? SEEV[promo] - 100 : 0);
        if (!promo && stand + gain + 200 < alpha) continue; // delta pruning
        if (cap && SEEV[piece] > SEEV[cap] && see(pos, m) < 0) continue; // losing capture
      }
      make(pos, m);
      if (attacked(pos, pos.ksq[us === 1 ? 0 : 1], -us)) {
        unmake(pos, m);
        continue;
      }
      legal++;
      const score = -this.qsearch(-beta, -alpha, ply + 1, qd + 1);
      unmake(pos, m);
      if (score > best) {
        best = score;
        if (score > alpha) {
          alpha = score;
          if (score >= beta) return score;
        }
      }
    }
    if (check && legal === 0) return -MATE + ply;
    return best;
  }

  search(depth, alpha, beta, ply, nullOK) {
    const pos = this.pos;
    this.tick();
    const pv = beta - alpha > 1;
    const us = pos.turn;
    const side = us === 1 ? 0 : 1;

    if (ply > 0) {
      if (pos.half >= 100) return this.draw(pos);
      const lim = Math.max(0, pos.n - 1 - pos.half);
      for (let i = pos.n - 3; i >= lim; i -= 2) if (pos.keys[i] === pos.h1) return this.draw(pos);
      // mate-distance pruning
      if (alpha < -MATE + ply) alpha = -MATE + ply;
      if (beta > MATE - ply - 1) beta = MATE - ply - 1;
      if (alpha >= beta) return alpha;
    }
    if (ply >= MAXPLY - 4) return evaluate(pos);

    const check = inCheck(pos);
    if (check) depth++;
    if (depth <= 0) return this.qsearch(alpha, beta, ply, 0);

    // Transposition table
    const idx = pos.h1 & TT_MASK;
    let ttMove = 0;
    if (TT_DEPTH[idx] >= 0 && TT_KEY[idx] === pos.h2) {
      ttMove = TT_MOVE[idx];
      if (!pv && TT_DEPTH[idx] >= depth) {
        let s = TT_SCORE[idx];
        if (s > MATE_BOUND) s -= ply;
        else if (s < -MATE_BOUND) s += ply;
        const f = TT_FLAG[idx];
        if (f === 1 || (f === 2 && s >= beta) || (f === 3 && s <= alpha)) return s;
      }
    }

    const staticEval = check ? -INF : evaluate(pos);

    if (!pv && !check && Math.abs(beta) < MATE_BOUND) {
      // reverse futility: far above beta at low depth
      if (depth <= 3 && staticEval - 150 * depth >= beta) return staticEval - 150 * depth;
      // null move: pass, and if the opponent still cannot hurt us, cut
      if (nullOK && depth >= 3 && staticEval >= beta) {
        let hasPieces = false;
        for (let sq = 0; sq < 64; sq++) {
          const v = pos.b[sq] * us;
          if (v >= 2 && v <= 5) {
            hasPieces = true;
            break;
          }
        }
        if (hasPieces) {
          const R = 2 + (depth >= 6 ? 1 : 0) + (staticEval - beta > 200 ? 1 : 0);
          makeNull(pos);
          const s = -this.search(depth - 1 - R, -beta, -beta + 1, ply + 1, false);
          unmakeNull(pos);
          if (s >= beta) return s >= MATE_BOUND ? beta : s;
        }
      }
    }
    if (pv && !ttMove && depth >= 4) depth--; // internal iterative reduction

    const moves = MOVES[ply];
    const n = gen(pos, moves, false);
    this.score(pos, ply, n, ttMove);
    const sc = SCORES[ply];
    const quiets = QUIETS[ply];
    let nq = 0;
    const origAlpha = alpha;
    let best = -INF, bestMove = 0, legal = 0;

    for (let i = 0; i < n; i++) {
      let bi = i;
      for (let j = i + 1; j < n; j++) if (sc[j] > sc[bi]) bi = j;
      if (bi !== i) {
        const tm = moves[i]; moves[i] = moves[bi]; moves[bi] = tm;
        const ts = sc[i]; sc[i] = sc[bi]; sc[bi] = ts;
      }
      const m = moves[i];
      const isCap = ((m >> 15) & 7) !== 0;
      const isPromo = ((m >> 18) & 7) !== 0;
      const quiet = !isCap && !isPromo;

      if (!pv && !check && quiet && legal > 0 && best > -MATE_BOUND) {
        if (depth <= 2 && staticEval + 120 + 130 * depth <= alpha) continue; // futility
        if (depth <= 3 && nq >= 4 + depth * depth * 2) continue; // late move pruning
      }

      make(pos, m);
      if (attacked(pos, pos.ksq[side], -us)) {
        unmake(pos, m);
        continue;
      }
      legal++;
      const givesCheck = inCheck(pos);
      let score;
      const newDepth = depth - 1;
      if (legal === 1) score = -this.search(newDepth, -beta, -alpha, ply + 1, true);
      else {
        let r = 0;
        if (depth >= 3 && quiet && !check && !givesCheck && legal > 3) {
          r = 1 + (legal > 8 ? 1 : 0) + (depth > 6 ? 1 : 0);
          if (pv) r--;
          if (r > newDepth - 1) r = newDepth - 1;
          if (r < 0) r = 0;
        }
        score = -this.search(newDepth - r, -alpha - 1, -alpha, ply + 1, true);
        if (score > alpha && r > 0) score = -this.search(newDepth, -alpha - 1, -alpha, ply + 1, true);
        if (score > alpha && score < beta) score = -this.search(newDepth, -beta, -alpha, ply + 1, true);
      }
      unmake(pos, m);

      if (score > best) {
        best = score;
        bestMove = m;
        if (score > alpha) {
          alpha = score;
          if (score >= beta) {
            if (quiet) {
              if (KILLERS[ply * 2] !== m) {
                KILLERS[ply * 2 + 1] = KILLERS[ply * 2];
                KILLERS[ply * 2] = m;
              }
              const bonus = depth * depth;
              for (let q = 0; q < nq; q++) this.bumpHistory(side, quiets[q], -bonus);
              this.bumpHistory(side, m, bonus);
            }
            break;
          }
        }
      }
      if (quiet && nq < 95) quiets[nq++] = m;
    }

    if (legal === 0) return check ? -MATE + ply : this.draw(pos);

    // store
    if (TT_DEPTH[idx] < 0 || TT_KEY[idx] === pos.h2 || TT_AGE[idx] !== ttAge || depth >= TT_DEPTH[idx]) {
      let s = best;
      if (s > MATE_BOUND) s += ply;
      else if (s < -MATE_BOUND) s -= ply;
      TT_KEY[idx] = pos.h2;
      TT_MOVE[idx] = bestMove;
      TT_SCORE[idx] = s;
      TT_DEPTH[idx] = Math.min(depth, 100);
      TT_FLAG[idx] = best >= beta ? 2 : alpha > origAlpha ? 1 : 3;
      TT_AGE[idx] = ttAge;
    }
    return best;
  }

  bumpHistory(side, m, bonus) {
    const i = (side * 64 + (m & 63)) * 64 + ((m >> 6) & 63);
    const h = HISTORY[i];
    HISTORY[i] = h + bonus - ((h * Math.abs(bonus)) >> 14);
  }

  /**
   * One iteration at the root. The first move gets a full window. Later moves are searched against
   * (best - ROOT_MARGIN), so every move within the margin of the best gets an exact value.
   */
  root(depth, rootMoves) {
    const pos = this.pos;
    const scored = [];
    let best = -INF;
    for (let i = 0; i < rootMoves.length; i++) {
      const m = rootMoves[i];
      make(pos, m);
      let score;
      if (i === 0) score = -this.search(depth - 1, -INF, INF, 1, true);
      else score = -this.search(depth - 1, -INF, -(best - ROOT_MARGIN), 1, true);
      unmake(pos, m);
      const exact = i === 0 || score > best - ROOT_MARGIN;
      scored.push({ m, score, exact });
      if (score > best) best = score;
    }
    scored.sort((a, c) => c.score - a.score);
    return scored;
  }
}

function legalRootMoves(pos, exclude) {
  const us = pos.turn;
  const tmp = new Int32Array(256);
  const n = gen(pos, tmp, false);
  const out = [];
  for (let i = 0; i < n; i++) {
    make(pos, tmp[i]);
    if (!attacked(pos, pos.ksq[us === 1 ? 0 : 1], -us)) out.push(tmp[i]);
    unmake(pos, tmp[i]);
  }
  if (exclude && exclude.size) {
    const kept = out.filter((m) => !exclude.has(sqName(mFrom(m)) + sqName(mTo(m)) + (mPromo(m) ? TYPE[mPromo(m)] : "")));
    if (kept.length) return kept; // never exclude every move
  }
  return out;
}

function iterate(pos, maxDepth, budgetMs, exclude) {
  ttAge = (ttAge + 1) & 255;
  KILLERS.fill(0);
  for (let i = 0; i < HISTORY.length; i++) HISTORY[i] >>= 2; // history ages between moves
  const search = new Searcher(pos, performance.now() + budgetMs, pos.turn);
  const snap = { b: pos.b.slice(), turn: pos.turn, castling: pos.castling, ep: pos.ep, ksq: pos.ksq.slice(), half: pos.half, h1: pos.h1, h2: pos.h2, sp: pos.sp, n: pos.n };
  let moves = legalRootMoves(pos, exclude);
  // Order the first iteration: captures first.
  moves.sort((a, c) => ((c >> 15) & 7) * 16 - ((c >> 12) & 7) - (((a >> 15) & 7) * 16 - ((a >> 12) & 7)));
  let result = null;
  for (let d = 1; d <= maxDepth; d++) {
    try {
      const scored = search.root(d, moves);
      result = { scored, depth: d };
      moves = scored.map((s) => s.m);
      if (Math.abs(scored[0].score) > MATE_BOUND && d >= 2) break; // forced mate found
    } catch (e) {
      if (!(e instanceof Stop)) throw e;
      // A timeout leaves the board half-unwound: put it back exactly as it was.
      pos.b.set(snap.b); pos.ksq.set(snap.ksq);
      pos.turn = snap.turn; pos.castling = snap.castling; pos.ep = snap.ep; pos.half = snap.half;
      pos.h1 = snap.h1; pos.h2 = snap.h2; pos.sp = snap.sp; pos.n = snap.n;
      break;
    }
  }
  return { result, nodes: search.nodes };
}

// ---------------------------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------------------------

export class StrategicChessEngine {
  constructor() {
    this.reset();
  }

  reset() {
    this.plan = null; // { theme, movesLeft, color, fromBook }
    this.seen = []; // [{ ply, h1 }] positions of this game, for repetition detection
    clearTT();
    HISTORY.fill(0);
  }

  /** Pick a plan for this position unless the current one still has moves left. */
  updatePlan(pos, color) {
    if (this.plan && this.plan.color === color && this.plan.movesLeft > 0) return;
    const { side, mg } = sidesOf(pos);
    const own = side[color];
    const foe = side[color === "w" ? "b" : "w"];
    const wing = (arr, a, z) => arr.slice(a, z + 1).reduce((x, y) => x + y, 0);
    const centrePawn = own.pawns.some((p) => (p.c === 3 || p.c === 4) && rel(color, p.r) >= 3);
    let theme;
    if (mg * 50 <= 22) theme = "OUTSIDE_PASSER_SQUEEZE";
    else if (foe.king && foe.king.c >= 5 && wing(own.pawnFiles, 5, 7) >= wing(foe.pawnFiles, 5, 7)) theme = "KINGSIDE_STORM";
    else if (centrePawn) theme = "OUTPOST_DOMINATION";
    else theme = "PROPHYLACTIC_MANEUVER";
    this.plan = { theme, movesLeft: PLAN_LENGTH, color, fromBook: false };
  }

  /** Remember this game's positions so the search can see repetitions. */
  rememberHistory(fen, pos) {
    const parts = fen.split(" ");
    const full = Number(parts[5]) || 1;
    const ply = (full - 1) * 2 + (parts[1] === "w" ? 0 : 1);
    this.seen = this.seen.filter((s) => s.ply < ply);
    const keys = this.seen.map((s) => s.h1);
    for (let i = 0; i < keys.length && i < 900; i++) pos.keys[i] = keys[i];
    pos.keys[keys.length] = pos.h1;
    pos.n = keys.length + 1;
    this.seen.push({ ply, h1: pos.h1 });
    return ply;
  }

  /** `memory` (optional) is the shared memory for this position: { avoid: [uci], book: { uci: { g, p } } }. */
  chooseMove(fen, depth = 3, memory = null) {
    const chess = new Chess(fen);
    const normFen = chess.fen();
    const legalSan = chess.moves({ verbose: true });
    if (legalSan.length === 0) return { move: null, mode: null };

    const color = chess.turn();
    const d = Math.max(1, Math.min(5, Math.round(depth)));
    const pos = parseFen(normFen);
    const ply = this.rememberHistory(normFen, pos);
    const maxDepth = MAX_DEPTH[d - 1];
    const budget = BUDGET_MS[d - 1];
    const avoid = new Set(memory?.avoid || []);
    const notes = [];

    if (legalSan.length === 1) {
      const m = legalSan[0];
      this.seen.push({ ply: ply + 1, h1: 0 });
      return this.pack(m, "STRATEGIC_BUILDUP", null, 0, 0, [], "Only one legal move.", normFen);
    }

    // 1. Imbalance book, but only if the search agrees the move is not a real concession.
    const hits = (IMBALANCE_BOOK.get(posKey(normFen)) || []).filter((b) => {
      const x = legalSan.find((l) => l.san === b.reply);
      return x && !avoid.has(x.from + x.to + (x.promotion || ""));
    });
    if (hits.length) {
      // Lean towards book moves that have scored well for the engine in everybody's games.
      const weights = hits.map((b) => {
        const x = legalSan.find((l) => l.san === b.reply);
        const st = memory?.book?.[x.from + x.to + (x.promotion || "")];
        return 0.3 + (st ? (st.p + 1) / (2 * st.g + 2) : 0.5);
      });
      let r = Math.random() * weights.reduce((a, c) => a + c, 0);
      let pick = hits[hits.length - 1];
      for (let i = 0; i < hits.length; i++) {
        r -= weights[i];
        if (r <= 0) {
          pick = hits[i];
          break;
        }
      }
      const m = legalSan.find((x) => x.san === pick.reply);
      const st = memory?.book?.[m.from + m.to + (m.promotion || "")];
      if (st && st.g >= 2) notes.push(`Shared memory: this book move has scored ${Math.round(((st.p / 2) / st.g) * 100)}% over ${st.g} games.`);
      const check = iterate(pos, 6, 350, avoid);
      const entry = check.result?.scored.find((s) => mFrom(s.m) === nameSq(m.from) && mTo(s.m) === nameSq(m.to));
      if (!check.result || (entry && entry.exact)) {
        this.plan = { theme: pick.theme, movesLeft: PLAN_LENGTH, color, fromBook: true };
        return this.pack(m, "OPENING_IMBALANCE", null, 0, check.nodes, [], `Book: ${pick.name}.${notes.length ? " " + notes.join(" ") : ""}`, normFen);
      }
    }

    // 2. Plan commitment.
    this.updatePlan(pos, color);
    const plan = this.plan;

    // 3. The search decides what is objectively good.
    const run = iterate(pos, maxDepth, budget, avoid);
    if (avoid.size) {
      const skipped = legalSan.filter((x) => avoid.has(x.from + x.to + (x.promotion || "")));
      if (skipped.length && legalSan.length > skipped.length) notes.push(`Shared memory: skipping ${skipped.map((x) => x.san).join(", ")}, which lost material in earlier games.`);
    }
    if (!run.result) return this.pack(legalSan[0], "STRATEGIC_BUILDUP", 0, 0, run.nodes, [], "No time to search", normFen);
    const { scored, depth: reached } = run.result;
    const top = scored[0];

    let mode = "STRATEGIC_BUILDUP";
    let chosen = top;
    let reason = `${THEMES[plan.theme].label}: keeping to the plan.`;

    if (top.score > MATE_BOUND) {
      mode = "EXPLOSIVE_STRIKE";
      reason = "Forced mate found: dropping the plan.";
      plan.movesLeft = 0;
    } else if (top.score >= STRIKE_CP) {
      mode = "EXPLOSIVE_STRIKE";
      reason = "A tactic wins material: dropping the plan.";
      plan.movesLeft = 0;
    } else if (top.score > -150) {
      // 4. Style: among moves the search rates within STYLE_BAND of the best, prefer the one that serves the plan.
      const band = scored.filter((s) => s.exact && s.score >= top.score - STYLE_BAND);
      if (band.length > 1) {
        const us = pos.turn;
        let bestRank = -INF;
        let picks = [];
        for (const s of band) {
          make(pos, s.m);
          let bonus = planScore(pos, plan.theme, color);
          unmake(pos, s.m);
          const piece = mPiece(s.m), cap = mCap(s.m);
          if (piece === 1 && cap === 1) bonus -= TENSION_PENALTY;
          if (piece === 5 && cap === 5) bonus -= 20;
          const rank = bonus * 0.5 - (top.score - s.score);
          if (rank > bestRank + 4) {
            bestRank = rank;
            picks = [s];
          } else if (rank >= bestRank - 4) picks.push(s);
        }
        void us;
        chosen = picks[Math.floor(Math.random() * picks.length)] || top;
      }
    }

    plan.movesLeft = Math.max(0, plan.movesLeft - 1);
    if (notes.length) reason += " " + notes.join(" ");
    const candidates = scored.filter((s) => s.exact).slice(0, 4);

    // Remember the position after our move for repetition detection next turn.
    make(pos, chosen.m);
    this.seen.push({ ply: ply + 1, h1: pos.h1 });
    unmake(pos, chosen.m);

    return this.pack(chosen.m, mode, chosen.score, reached, run.nodes, candidates, reason, normFen);
  }

  // `m` is either a chess.js verbose move (book) or a packed internal move (search).
  pack(m, mode, score, depth, nodes, candidates, reason, fen) {
    const plan = this.plan;
    const theme = plan ? THEMES[plan.theme] : null;
    const cp = (v) => (Math.abs(v) > MATE_BOUND ? (v > 0 ? Infinity : -Infinity) : v / 100);

    let move;
    if (typeof m === "object") move = { from: m.from, to: m.to, promotion: m.promotion, san: m.san };
    else {
      const from = sqName(mFrom(m)), to = sqName(mTo(m)), promotion = mPromo(m) ? TYPE[mPromo(m)] : undefined;
      const c = new Chess(fen);
      move = { from, to, promotion, san: c.move({ from, to, promotion }).san };
    }

    const cand = [];
    for (const s of candidates) {
      try {
        const c = new Chess(fen);
        const san = c.move({ from: sqName(mFrom(s.m)), to: sqName(mTo(s.m)), promotion: mPromo(s.m) ? TYPE[mPromo(s.m)] : undefined }).san;
        cand.push({ san, score: cp(s.score) });
      } catch {
        /* skip */
      }
    }

    return {
      move,
      mode,
      theme: plan?.theme ?? null,
      themeLabel: theme?.label ?? null,
      themeDesc: theme?.desc ?? null,
      movesLeft: plan?.movesLeft ?? 0,
      planLength: PLAN_LENGTH,
      score: score == null ? null : cp(score),
      depth,
      nodes,
      candidates: cand,
      reason,
    };
  }
}

// Exposed for the test scripts only.
export const __test = { parseFen, gen, make, unmake, evaluate, attacked, legalRootMoves, see, sqName, mFrom, mTo, mk };
