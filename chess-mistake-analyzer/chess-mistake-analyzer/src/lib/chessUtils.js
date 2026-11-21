import { Chess } from "chess.js";

const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };

export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

/** Material count per colour (pawn=1, minor=3, rook=5, queen=9). */
export function material(chess) {
  const m = { w: 0, b: 0 };
  for (const row of chess.board()) {
    for (const sq of row) if (sq && VALUES[sq.type]) m[sq.color] += VALUES[sq.type];
  }
  return m;
}

/** Total non-pawn material on the board, both sides. */
export function nonPawnMaterial(chess) {
  let total = 0;
  for (const row of chess.board()) {
    for (const sq of row) if (sq && sq.type !== "p" && VALUES[sq.type]) total += VALUES[sq.type];
  }
  return total;
}

export const isEndgame = (chess) => nonPawnMaterial(chess) <= 14;

/** Lichess-style winning chances in [-1, 1] from a centipawn score. */
export function winningChances(cp) {
  return 2 / (1 + Math.exp(-0.00368208 * clamp(cp, -1000, 1000))) - 1;
}

/** Lichess-style per-move accuracy (0-100) from a win-percentage loss. */
export function moveAccuracy(winLossPercent) {
  const v = 103.1668 * Math.exp(-0.04354 * Math.max(0, winLossPercent)) - 3.1669;
  return clamp(v, 0, 100);
}

/**
 * Turn Stockfish's score into one centipawn number (side-to-move view).
 * Mate scores become +/-(10000 - distance) so closer mates rank higher.
 */
export function scoreToCp(cp, mate) {
  if (mate != null) return mate > 0 ? 10000 - mate : -10000 - mate;
  return cp ?? 0;
}

export function formatEval(cp) {
  if (cp == null) return "?";
  if (Math.abs(cp) >= 10000) return cp > 0 ? "mate" : "mated";
  if (Math.abs(cp) >= 9000) return `${cp > 0 ? "+" : "-"}M${10000 - Math.abs(cp)}`;
  const pawns = (cp / 100).toFixed(1);
  return cp > 0 ? `+${pawns}` : pawns;
}

export function uciToMove(uci) {
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci[4] : undefined };
}

/** Play a UCI line from `fen` for up to `maxPlies`. Stops quietly at the first illegal move. */
export function playUciLine(fen, line, maxPlies = 6) {
  const chess = new Chess(fen);
  const moves = [];
  for (const uci of (line || []).slice(0, maxPlies)) {
    try {
      const m = chess.move(uciToMove(uci));
      if (!m) break;
      moves.push(m);
    } catch {
      break;
    }
  }
  return { chess, moves };
}

export function lineToSan(fen, line, maxPlies = 6) {
  return playUciLine(fen, line, maxPlies).moves.map((m) => m.san);
}

/** Replay a PGN. Returns the FEN before/after every move plus verbose move objects. */
export function replayGame(pgn) {
  const parsed = new Chess();
  parsed.loadPgn(pgn);
  const headers = parsed.getHeaders();
  const startFen = headers.SetUp === "1" && headers.FEN ? headers.FEN : null;
  const moves = parsed.history({ verbose: true });
  const replay = startFen ? new Chess(startFen) : new Chess();
  const fens = [replay.fen()];
  for (const m of moves) {
    replay.move(m.san);
    fens.push(replay.fen());
  }
  return { fens, moves, startFen, headers };
}

const mean = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
const stdDev = (a) => {
  const m = mean(a);
  return Math.sqrt(mean(a.map((x) => (x - m) ** 2)));
};

/**
 * Accuracy for one player over a whole game, following the method Lichess publishes:
 * each move scores by how much win-percentage it gave away, then the game score is the average of a
 * harmonic mean (punishes blunders hard) and a volatility-weighted mean (moves in tense, swingy
 * moments count for more). A plain average of move scores, which this replaces, rewards a game of
 * easy moves plus one blunder with a score in the 90s.
 *
 * `evalsWhite` is centipawns from White's view, one per position (index 0 = start).
 * `colors[k]` is who played move k (0-based). Returns { w, b } accuracies (0-100).
 */
export function gameAccuracy(evalsWhite, colors) {
  const n = colors.length;
  if (n === 0) return { w: 100, b: 100 };
  const wins = evalsWhite.map((cp) => 50 + 50 * winningChances(cp)); // White's win%, 0-100

  const windowSize = clamp(Math.floor(n / 10), 2, 8);
  const sliding = [];
  for (let i = 0; i + windowSize <= wins.length; i++) sliding.push(wins.slice(i, i + windowSize));
  const windows = [...Array(Math.max(0, windowSize - 2)).fill(wins.slice(0, windowSize)), ...sliding];
  const weight = (k) => clamp(stdDev(windows[Math.min(k, windows.length - 1)] || [0]), 0.5, 12);

  const out = {};
  for (const side of ["w", "b"]) {
    const accs = [];
    const weights = [];
    for (let k = 0; k < n; k++) {
      if (colors[k] !== side) continue;
      const before = side === "w" ? wins[k] : 100 - wins[k];
      const after = side === "w" ? wins[k + 1] : 100 - wins[k + 1];
      accs.push(moveAccuracy(Math.max(0, before - after)));
      weights.push(weight(k));
    }
    if (!accs.length) {
      out[side] = 100;
      continue;
    }
    const weighted = accs.reduce((s, a, i) => s + a * weights[i], 0) / weights.reduce((s, w) => s + w, 0);
    const harmonic = accs.length / accs.reduce((s, a) => s + 1 / Math.max(a, 1), 0);
    out[side] = clamp((weighted + harmonic) / 2, 0, 100);
  }
  return out;
}
