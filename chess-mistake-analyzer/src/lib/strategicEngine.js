// Strategic Chess Engine: a small plan-driven engine for the Theory Lab.
//
// It is NOT meant to beat Stockfish. It plays with a *style*: it picks an unbalanced opening
// from a hand-made book, commits to a strategic plan for up to 10 moves, refuses to release
// pawn tension without a reason, and only drops the plan when a concrete tactic wins at least
// 1.4 pawns (or mates). Search is alpha-beta with quiescence on top of chess.js, so expect club
// level strength at depth 3 to 4.
//
// API: new StrategicChessEngine().chooseMove(fen, depth) -> result object (see bottom). reset() clears the plan.

import { Chess } from "chess.js";

const MATE = 100000;
const INF = 1e9;
const STRIKE_CP = 140; // a tactic worth +1.40 pawns overrides the plan
const TENSION_PENALTY = 35;
const PLAN_LENGTH = 10;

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

// Build the book keyed by position, so transpositions are found too.
const IMBALANCE_BOOK = new Map();
for (const b of BOOK_LINES) {
  const c = new Chess();
  for (const san of b.line) c.move(san);
  const key = posKey(c.fen());
  if (!IMBALANCE_BOOK.has(key)) IMBALANCE_BOOK.set(key, []);
  IMBALANCE_BOOK.get(key).push(b);
}

const VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const NPM_VAL = { n: 3, b: 3, r: 5, q: 9 };

// Piece-square tables from White's point of view, rank 8 first.
const PST = {
  p: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
  n: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
  b: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
  r: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
  q: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
  kMg: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20],
  kEg: [-50,-40,-30,-20,-20,-30,-40,-50, -30,-20,-10,0,0,-10,-20,-30, -30,-10,20,30,30,20,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,20,30,30,20,-10,-30, -30,-30,0,0,0,0,-30,-30, -50,-30,-30,-30,-30,-30,-30,-50],
};


const PASSED_BONUS = [0, 5, 10, 20, 35, 60, 100, 0];
const rel = (color, r) => (color === "w" ? 7 - r : r); // 0 = own back rank, 7 = promotion rank

// ---------------------------------------------------------------------------------------------
// Own fast board. chess.js builds SAN strings for every move, which is far too slow inside a
// search (about 2 ms per move list), so the search uses this small mailbox board instead and
// chess.js is only used at the edges (FEN in, SAN out).
// Squares: index = row * 8 + col, row 0 = rank 8. Pieces: 1 p, 2 n, 3 b, 4 r, 5 q, 6 k; White positive, Black negative.
// ---------------------------------------------------------------------------------------------

const CODE = { p: 1, n: 2, b: 3, r: 4, q: 5, k: 6 };
const TYPE = [null, "p", "n", "b", "r", "q", "k"];
const sqName = (sq) => "abcdefgh"[sq & 7] + (8 - (sq >> 3));
const nameSq = (n) => (8 - Number(n[1])) * 8 + (n.charCodeAt(0) - 97);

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

function parseFen(fen) {
  const [placement, turn, castling, ep] = fen.split(" ");
  const b = new Array(64).fill(0);
  const king = { 1: -1, [-1]: -1 };
  let sq = 0;
  for (const ch of placement) {
    if (ch === "/") continue;
    if (/\d/.test(ch)) sq += Number(ch);
    else {
      const code = CODE[ch.toLowerCase()];
      const color = ch === ch.toUpperCase() ? 1 : -1;
      b[sq] = code * color;
      if (code === 6) king[color] = sq;
      sq++;
    }
  }
  let cr = 0;
  if (castling.includes("K")) cr |= 1;
  if (castling.includes("Q")) cr |= 2;
  if (castling.includes("k")) cr |= 4;
  if (castling.includes("q")) cr |= 8;
  return { b, turn: turn === "w" ? 1 : -1, castling: cr, ep: ep && ep !== "-" ? nameSq(ep) : -1, king, stack: [] };
}

function attacked(pos, sq, by) {
  const b = pos.b;
  const r = sq >> 3, c = sq & 7;
  const pr = by === 1 ? r + 1 : r - 1; // row an attacking pawn would stand on
  if (pr >= 0 && pr < 8) {
    if (c > 0 && b[pr * 8 + c - 1] === by) return true;
    if (c < 7 && b[pr * 8 + c + 1] === by) return true;
  }
  for (const t of KN[sq]) if (b[t] === 2 * by) return true;
  for (const t of KG[sq]) if (b[t] === 6 * by) return true;
  for (const ray of ORTHO[sq])
    for (const t of ray) {
      const p = b[t];
      if (p) {
        if (p === 4 * by || p === 5 * by) return true;
        break;
      }
    }
  for (const ray of DIAG[sq])
    for (const t of ray) {
      const p = b[t];
      if (p) {
        if (p === 3 * by || p === 5 * by) return true;
        break;
      }
    }
  return false;
}

/** Pseudo-legal moves (the caller rejects the ones that leave the king in check). */
function gen(pos, capsOnly) {
  const b = pos.b, us = pos.turn;
  const out = [];
  const add = (from, to, piece, captured, extra) => out.push({ from, to, piece, captured, promo: 0, ep: false, castle: 0, ...extra });
  for (let from = 0; from < 64; from++) {
    const v = b[from];
    if (!v || v * us < 0) continue;
    const piece = Math.abs(v);
    const r = from >> 3, c = from & 7;
    if (piece === 1) {
      const dir = us === 1 ? -1 : 1;
      const last = us === 1 ? 0 : 7;
      const startRow = us === 1 ? 6 : 1;
      const nr = r + dir;
      if (nr < 0 || nr > 7) continue;
      const to1 = nr * 8 + c;
      if (!b[to1] && (!capsOnly || nr === last)) {
        if (nr === last) add(from, to1, 1, 0, { promo: 5 });
        else {
          add(from, to1, 1, 0);
          if (r === startRow && !b[to1 + dir * 8]) add(from, to1 + dir * 8, 1, 0);
        }
      }
      for (const dc of [-1, 1]) {
        const cc = c + dc;
        if (cc < 0 || cc > 7) continue;
        const to = nr * 8 + cc;
        const t = b[to];
        if (t && t * us < 0) add(from, to, 1, Math.abs(t), nr === last ? { promo: 5 } : undefined);
        else if (to === pos.ep) add(from, to, 1, 1, { ep: true });
      }
    } else if (piece === 2 || piece === 6) {
      for (const to of piece === 2 ? KN[from] : KG[from]) {
        const t = b[to];
        if (t * us > 0) continue;
        if (t) add(from, to, piece, Math.abs(t));
        else if (!capsOnly) add(from, to, piece, 0);
      }
      if (piece === 6 && !capsOnly) {
        const home = us === 1 ? 60 : 4;
        if (from === home && !attacked(pos, home, -us)) {
          const ks = us === 1 ? 1 : 4, qs = us === 1 ? 2 : 8;
          if (pos.castling & ks && !b[home + 1] && !b[home + 2] && b[home + 3] === 4 * us &&
              !attacked(pos, home + 1, -us) && !attacked(pos, home + 2, -us)) add(from, home + 2, 6, 0, { castle: 1 });
          if (pos.castling & qs && !b[home - 1] && !b[home - 2] && !b[home - 3] && b[home - 4] === 4 * us &&
              !attacked(pos, home - 1, -us) && !attacked(pos, home - 2, -us)) add(from, home - 2, 6, 0, { castle: 2 });
        }
      }
    } else {
      const rays = piece === 3 ? DIAG[from] : piece === 4 ? ORTHO[from] : [...ORTHO[from], ...DIAG[from]];
      for (const ray of rays)
        for (const to of ray) {
          const t = b[to];
          if (t * us > 0) break;
          if (t) {
            add(from, to, piece, Math.abs(t));
            break;
          }
          if (!capsOnly) add(from, to, piece, 0);
        }
    }
  }
  return out;
}

function make(pos, m) {
  const b = pos.b, us = pos.turn;
  const u = { castling: pos.castling, ep: pos.ep, cap: b[m.to], epSq: -1 };
  pos.stack.push(u);
  b[m.to] = m.promo ? us * m.promo : b[m.from];
  b[m.from] = 0;
  if (m.ep) {
    u.epSq = m.to + (us === 1 ? 8 : -8);
    u.cap = b[u.epSq];
    b[u.epSq] = 0;
  }
  if (m.castle === 1) { b[m.to - 1] = b[m.to + 1]; b[m.to + 1] = 0; }
  else if (m.castle === 2) { b[m.to + 1] = b[m.to - 2]; b[m.to - 2] = 0; }
  if (m.piece === 6) pos.king[us] = m.to;
  pos.castling &= CR[m.from] & CR[m.to];
  pos.ep = m.piece === 1 && Math.abs(m.to - m.from) === 16 ? (m.from + m.to) >> 1 : -1;
  pos.turn = -us;
}

function unmake(pos, m) {
  const b = pos.b;
  const u = pos.stack.pop();
  const us = -pos.turn;
  pos.turn = us;
  pos.castling = u.castling;
  pos.ep = u.ep;
  b[m.from] = us * m.piece;
  b[m.to] = m.ep ? 0 : u.cap;
  if (m.ep) b[u.epSq] = u.cap;
  if (m.castle === 1) { b[m.to + 1] = b[m.to - 1]; b[m.to - 1] = 0; }
  else if (m.castle === 2) { b[m.to - 2] = b[m.to + 1]; b[m.to + 1] = 0; }
  if (m.piece === 6) pos.king[us] = m.from;
}

const inCheck = (pos) => attacked(pos, pos.king[pos.turn], -pos.turn);

/** Static evaluation in centipawns from White's point of view. `plan` = { theme, color } or null. */
function evaluate(pos, plan) {
  const b = pos.b;
  const side = {
    w: { pawns: [], minors: [], pieces: [], rooks: [], king: null, bishops: 0, pawnFiles: new Array(8).fill(0) },
    b: { pawns: [], minors: [], pieces: [], rooks: [], king: null, bishops: 0, pawnFiles: new Array(8).fill(0) },
  };
  let npm = 0;
  for (let sq = 0; sq < 64; sq++) {
    const v = b[sq];
    if (!v) continue;
    const color = v > 0 ? "w" : "b";
    const t = TYPE[Math.abs(v)];
    const r = sq >> 3, c = sq & 7;
    const s = side[color];
    if (t === "p") {
      s.pawns.push({ r, c });
      s.pawnFiles[c]++;
    } else if (t === "k") s.king = { r, c };
    else {
      npm += NPM_VAL[t];
      s.pieces.push({ t, r, c });
      if (t === "r") s.rooks.push({ r, c });
      if (t === "b") s.bishops++;
      if (t === "n" || t === "b") s.minors.push({ t, r, c });
    }
  }
  const mg = Math.min(1, npm / 50); // 1 = middlegame, 0 = bare endgame

  const sideScore = (color) => {
    const s = side[color];
    const foe = side[color === "w" ? "b" : "w"];
    let score = 0;
    const idx = (r, c) => (color === "w" ? r * 8 + c : (7 - r) * 8 + c);

    for (const p of s.pawns) score += VAL.p + PST.p[idx(p.r, p.c)];
    for (const p of s.pieces) score += VAL[p.t] + PST[p.t][idx(p.r, p.c)];
    if (s.king) score += mg * PST.kMg[idx(s.king.r, s.king.c)] + (1 - mg) * PST.kEg[idx(s.king.r, s.king.c)];
    if (s.bishops >= 2) score += 30;

    for (let c = 0; c < 8; c++) if (s.pawnFiles[c] > 1) score -= 12 * (s.pawnFiles[c] - 1);
    const passed = [];
    for (const p of s.pawns) {
      if (!(p.c > 0 ? s.pawnFiles[p.c - 1] : 0) && !(p.c < 7 ? s.pawnFiles[p.c + 1] : 0)) score -= 10; // isolated
      const ahead = foe.pawns.some((q) => Math.abs(q.c - p.c) <= 1 && (color === "w" ? q.r < p.r : q.r > p.r));
      if (!ahead) {
        passed.push(p);
        score += PASSED_BONUS[rel(color, p.r)] * (1 + (1 - mg) * 0.6);
      }
    }
    for (const rk of s.rooks) if (!s.pawnFiles[rk.c]) score += foe.pawnFiles[rk.c] ? 8 : 15;
    if (s.king && rel(color, s.king.r) <= 1) {
      let shield = 0;
      for (const p of s.pawns) {
        const d = rel(color, p.r) - rel(color, s.king.r);
        if (Math.abs(p.c - s.king.c) <= 1 && d >= 1 && d <= 2) shield++;
      }
      score += mg * 10 * shield;
    }
    if (plan && plan.color === color) score += planBonus(plan.theme, color, s, foe, passed, mg);
    return score;
  };

  return sideScore("w") - sideScore("b");
}

function planBonus(theme, color, s, foe, passed, mg) {
  let bonus = 0;
  const foeKing = foe.king;
  switch (theme) {
    case "OUTSIDE_PASSER_SQUEEZE": {
      for (const p of s.pawns) if (p.c <= 1 || p.c >= 6) bonus += rel(color, p.r) * 4;
      for (const p of passed) if (p.c <= 1 || p.c >= 6) bonus += 40;
      if (s.king && mg < 0.5) bonus += (7 - (Math.abs(s.king.c - 3.5) + Math.abs(s.king.r - 3.5))) * 6;
      bonus += (1 - mg) * 20; // a small reward for simplifying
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
      for (const m of foe.minors) if (rel(color, m.r) <= 2) bonus -= 15; // enemy minor pieces in our half
      if (s.king && rel(color, s.king.r) === 0 && (s.king.c <= 2 || s.king.c >= 6)) bonus += 25; // castled
      break;
    }
    default:
  }
  return bonus;
}

class SearchTimeout extends Error {}

function orderMoves(moves, first) {
  for (const m of moves) {
    let s = 0;
    if (first && m.from === first.from && m.to === first.to) s = 1e6;
    else {
      if (m.captured) s += 10 * m.captured - m.piece + 100;
      if (m.promo) s += 90;
    }
    m._s = s;
  }
  return moves.sort((a, c) => c._s - a._s);
}

class Search {
  constructor(planObj, deadline) {
    this.plan = planObj;
    this.deadline = deadline;
    this.nodes = 0;
  }

  tick() {
    if ((++this.nodes & 1023) === 0 && performance.now() > this.deadline) throw new SearchTimeout();
  }

  evalRel(pos) {
    return pos.turn * evaluate(pos, this.plan);
  }

  quiesce(pos, alpha, beta, qd) {
    this.tick();
    const stand = this.evalRel(pos);
    if (stand >= beta) return beta;
    if (qd <= 0) return stand;
    if (stand > alpha) alpha = stand;
    const us = pos.turn;
    for (const m of orderMoves(gen(pos, true), null)) {
      make(pos, m);
      if (attacked(pos, pos.king[us], -us)) {
        unmake(pos, m);
        continue;
      }
      const score = -this.quiesce(pos, -beta, -alpha, qd - 1);
      unmake(pos, m);
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  negamax(pos, depth, alpha, beta, ply) {
    this.tick();
    const us = pos.turn;
    const check = inCheck(pos);
    if (check && ply < 10) depth++;
    if (depth <= 0) return this.quiesce(pos, alpha, beta, 4);
    let legal = 0;
    for (const m of orderMoves(gen(pos, false), null)) {
      make(pos, m);
      if (attacked(pos, pos.king[us], -us)) {
        unmake(pos, m);
        continue;
      }
      legal++;
      const score = -this.negamax(pos, depth - 1, -beta, -alpha, ply + 1);
      unmake(pos, m);
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    if (legal === 0) return check ? -MATE + ply : 0;
    return alpha;
  }

  // One iteration at the root. Later moves are searched with a window just below the best score so far, so
  // every move within WINDOW of the best gets an exact value (used for the candidate list).
  root(pos, depth, rootMoves, adjust) {
    const WINDOW = 60;
    const scored = [];
    let best = -INF;
    for (const m of rootMoves) {
      const adj = adjust ? adjust(m) : 0;
      const lo = best === -INF ? -INF : best - adj - WINDOW;
      make(pos, m);
      const child = -this.negamax(pos, depth - 1, -INF, -lo, 1);
      unmake(pos, m);
      const score = child + adj;
      scored.push({ m, score, exact: best === -INF || score > best - WINDOW });
      if (score > best) best = score;
    }
    scored.sort((a, c) => c.score - a.score);
    return scored;
  }
}

function legalRootMoves(pos) {
  const us = pos.turn;
  const out = [];
  for (const m of gen(pos, false)) {
    make(pos, m);
    if (!attacked(pos, pos.king[us], -us)) out.push(m);
    unmake(pos, m);
  }
  return out;
}

function iterate(fen, maxDepth, budgetMs, planObj, adjust) {
  const pos = parseFen(fen);
  const search = new Search(planObj, performance.now() + budgetMs);
  let moves = orderMoves(legalRootMoves(pos), null);
  let result = null;
  for (let d = 1; d <= maxDepth; d++) {
    try {
      const scored = search.root(pos, d, moves, adjust);
      result = { scored, depth: d };
      moves = scored.map((s) => s.m); // best first next time
      if (Math.abs(scored[0].score) > MATE - 100) break; // forced mate found
    } catch (e) {
      if (!(e instanceof SearchTimeout)) throw e;
      break; // keep the last finished depth
    }
  }
  return { result, nodes: search.nodes };
}

const sameMove = (a, b) => a.from === b.from && a.to === b.to && a.promo === b.promo;
const BUDGET_MS = { 1: 250, 2: 500, 3: 1200, 4: 2500, 5: 5000 };

export class StrategicChessEngine {
  constructor() {
    this.reset();
  }

  reset() {
    this.plan = null; // { theme, movesLeft, color, fromBook }
  }

  /** Pick a plan for this position unless the current one still has moves left. */
  updatePlan(chess) {
    const color = chess.turn();
    if (this.plan && this.plan.color === color && this.plan.movesLeft > 0) return;

    let npm = 0;
    let foeKing = null;
    const files = { own: new Array(8).fill(0), foe: new Array(8).fill(0) };
    let centrePawn = false;
    chess.board().forEach((row, r) =>
      row.forEach((p, c) => {
        if (!p) return;
        if (p.type !== "p" && p.type !== "k") npm += NPM_VAL[p.type];
        if (p.type === "k" && p.color !== color) foeKing = { r, c };
        if (p.type === "p") {
          (p.color === color ? files.own : files.foe)[c]++;
          if (p.color === color && (c === 3 || c === 4) && rel(color, r) >= 3) centrePawn = true;
        }
      })
    );
    const wing = (arr, a, z) => arr.slice(a, z + 1).reduce((x, y) => x + y, 0);
    let theme;
    if (npm <= 22) theme = "OUTSIDE_PASSER_SQUEEZE";
    else if (foeKing && foeKing.c >= 5 && wing(files.own, 5, 7) >= wing(files.foe, 5, 7)) theme = "KINGSIDE_STORM";
    else if (centrePawn) theme = "OUTPOST_DOMINATION";
    else theme = "PROPHYLACTIC_MANEUVER";
    this.plan = { theme, movesLeft: PLAN_LENGTH, color, fromBook: false };
  }

  chooseMove(fen, depth = 3) {
    const chess = new Chess(fen);
    const normFen = chess.fen();
    const legalSan = chess.moves({ verbose: true });
    if (legalSan.length === 0) return { move: null, mode: null };

    const color = chess.turn();
    const d = Math.max(1, Math.min(5, depth));
    const budget = BUDGET_MS[d];

    // 1. Imbalance book.
    const hits = (IMBALANCE_BOOK.get(posKey(normFen)) || []).filter((b) => legalSan.some((x) => x.san === b.reply));
    if (hits.length) {
      const pick = hits[Math.floor(Math.random() * hits.length)];
      const m = legalSan.find((x) => x.san === pick.reply);
      this.plan = { theme: pick.theme, movesLeft: PLAN_LENGTH, color, fromBook: true };
      return this.pack(m, "OPENING_IMBALANCE", null, 0, 0, [], `Book: ${pick.name}`);
    }

    // 2. Plan commitment.
    this.updatePlan(chess);
    const plan = this.plan;
    const planObj = { theme: plan.theme, color: color === "w" ? "w" : "b" };

    // Tension inertia: do not release pawn tension (pawn takes pawn) or trade queens without a reason.
    const adjust = (m) => (m.piece === 1 && m.captured === 1 ? -TENSION_PENALTY : m.piece === 5 && m.captured === 5 ? -20 : 0);

    const planRun = iterate(normFen, d, budget, planObj, adjust);
    if (!planRun.result) return this.pack(legalSan[0], "STRATEGIC_BUILDUP", 0, 0, planRun.nodes, [], "No time to search");
    const { scored, depth: reached } = planRun.result;
    const top = scored[0].score;
    const near = scored.filter((s) => s.exact && s.score >= top - 6);
    const planPick = near[Math.floor(Math.random() * near.length)];

    // 3. Tactical override: ignore the plan if a concrete line wins at least +1.40 or mates.
    let mode = "STRATEGIC_BUILDUP";
    let chosen = planPick;
    let reason = `${THEMES[plan.theme].label}: keeping to the plan.`;
    if (legalSan.length > 1) {
      const tact = iterate(normFen, d, Math.round(budget * 0.6), null, null);
      if (tact.result) {
        const tTop = tact.result.scored[0];
        const planMoveT = tact.result.scored.find((s) => sameMove(s.m, planPick.m));
        if (tTop.score >= STRIKE_CP || tTop.score > MATE - 100) {
          mode = "EXPLOSIVE_STRIKE";
          const gap = tTop.score - (planMoveT ? planMoveT.score : -INF);
          if (!sameMove(tTop.m, planPick.m) && gap >= 50) {
            chosen = { m: tTop.m, score: tTop.score };
            reason = tTop.score > MATE - 100 ? "Forced mate found: dropping the plan." : "A tactic wins material: dropping the plan.";
            plan.movesLeft = 0; // choose a new plan afterwards
          } else reason = "The plan move is also tactically winning.";
        }
      }
    }

    plan.movesLeft = Math.max(0, plan.movesLeft - 1);
    const candidates = scored.filter((s) => s.exact).slice(0, 4);
    return this.pack(chosen.m, mode, chosen.score, reached, planRun.nodes + 0, candidates, reason, normFen);
  }

  // `m` is either a chess.js verbose move (book) or an internal move (search); both carry from/to.
  pack(m, mode, score, depth, nodes, candidates, reason, fen) {
    const plan = this.plan;
    const theme = plan ? THEMES[plan.theme] : null;
    const name = (x) => (typeof x === "number" ? sqName(x) : x);
    const cp = (v) => (Math.abs(v) > MATE - 100 ? (v > 0 ? Infinity : -Infinity) : v / 100);

    let move;
    if (typeof m.from === "string") move = { from: m.from, to: m.to, promotion: m.promotion, san: m.san };
    else {
      const from = name(m.from), to = name(m.to), promotion = m.promo ? TYPE[m.promo] : undefined;
      const c = new Chess(fen);
      move = { from, to, promotion, san: c.move({ from, to, promotion }).san };
    }

    const cand = [];
    if (fen) {
      for (const s of candidates) {
        try {
          const c = new Chess(fen);
          const san = c.move({ from: name(s.m.from), to: name(s.m.to), promotion: s.m.promo ? TYPE[s.m.promo] : undefined }).san;
          cand.push({ san, score: cp(s.score) });
        } catch {
          /* skip */
        }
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
