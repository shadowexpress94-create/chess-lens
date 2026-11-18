import { Chess } from "chess.js";
import { evaluatePosition } from "./engineWorker.js";
import {
  clamp,
  winningChances,
  moveAccuracy,
  scoreToCp,
  material,
  isEndgame,
  playUciLine,
  lineToSan,
  replayGame,
} from "./chessUtils.js";

// Severity is judged by how much WINNING CHANCE the move gave away (Lichess method),
// not raw centipawns. Dropping from +9 to +6 is still winning, so it isn't a blunder.
const THRESHOLDS = { blunder: 0.3, mistake: 0.2, inaccuracy: 0.1 };
const PV_HORIZON = 6; // plies of the engine's line used to see what a move wins or loses

export const CATEGORIES = {
  HUNG: "Hung a piece",
  LOST: "Lost material to a tactic",
  MISSED: "Missed a winning tactic",
  MATED: "Walked into a mating attack",
  OPENING: "Opening slip",
  ENDGAME: "Endgame technique",
  POSITIONAL: "Positional mistake",
};

/**
 * Work out WHY a move was bad, using the engine's own lines rather than guessing from piece type.
 * evalBefore/evalAfter are centipawns from the player's point of view.
 */
function classifyMistake({ move, fenBefore, fenAfter, pvBefore, pvAfter, evalBefore, evalAfter, ply, userColor }) {
  const opp = userColor === "w" ? "b" : "w";
  const balance = (chess) => {
    const m = material(chess);
    return m[userColor] - m[opp];
  };
  const base = balance(new Chess(fenBefore));

  // Material change if the opponent punishes the move as the engine suggests.
  const afterLine = playUciLine(fenAfter, pvAfter, PV_HORIZON);
  const afterGain = balance(afterLine.chess) - base;
  // Material change if the player had found the engine's best line instead.
  const bestLine = playUciLine(fenBefore, pvBefore, PV_HORIZON);
  const bestGain = balance(bestLine.chess) - base;

  if (evalAfter <= -9000 && evalBefore > -9000) return CATEGORIES.MATED;
  if (evalBefore >= 9000) return CATEGORIES.MISSED;

  if (afterGain <= -2) {
    const first = afterLine.moves[0];
    // The opponent's best reply simply captures the piece that just moved.
    return first && first.captured && first.to === move.to ? CATEGORIES.HUNG : CATEGORIES.LOST;
  }
  if (bestGain >= 2 && bestGain - afterGain >= 2) return CATEGORIES.MISSED;

  if (ply <= 20) return CATEGORIES.OPENING;
  if (isEndgame(new Chess(fenAfter))) return CATEGORIES.ENDGAME;
  return CATEGORIES.POSITIONAL;
}

/** Puzzle difficulty: obvious forcing best moves are easy, quiet ones are hard. */
function difficultyFor(severity, bestSan, category) {
  const forcing = /[x+#]/.test(bestSan || "");
  const quietCategory = [CATEGORIES.OPENING, CATEGORIES.ENDGAME, CATEGORIES.POSITIONAL].includes(category);
  if (severity === "Blunder" && forcing) return "Easy";
  if (severity === "Inaccuracy" || (!forcing && quietCategory)) return "Hard";
  return "Medium";
}

/**
 * Analyse one game with Stockfish. Only the USER's moves are judged.
 *
 * Stockfish scores are from the side to move's view, so every score is first converted to
 * White's view, then to the user's view. (Mixing the two views is what made the first
 * version flag normal moves as blunders.)
 */
export async function analyzeGame(
  pgn,
  { userColor = "w", depth = 12, evaluate = evaluatePosition, onProgress } = {}
) {
  const { fens, moves } = replayGame(pgn);

  const evals = []; // White's view, centipawns, one per position (index 0 = start)
  const infos = []; // engine best move + principal variation per position
  for (let p = 0; p < fens.length; p++) {
    const r = await evaluate(fens[p], depth);
    const cpSideToMove = scoreToCp(r.cp, r.mate);
    const sideToMove = fens[p].split(" ")[1];
    evals.push(sideToMove === "w" ? cpSideToMove : -cpSideToMove);
    infos.push({ bestMove: r.bestMove, pv: r.pv || [] });
    onProgress?.(p + 1, fens.length);
  }

  const f = userColor === "w" ? 1 : -1;
  const flaggedMoves = [];
  let accSum = 0;
  let accCount = 0;
  let userMoves = 0;
  let userCaptures = 0;

  for (let k = 1; k <= moves.length; k++) {
    const move = moves[k - 1];
    if (move.color !== userColor) continue;

    userMoves++;
    if (move.captured) userCaptures++;

    const before = f * evals[k - 1];
    const after = f * evals[k];
    const loss = winningChances(before) - winningChances(after);
    accSum += moveAccuracy(loss * 50);
    accCount++;

    const played = move.from + move.to + (move.promotion || "");
    const bestUci = infos[k - 1].bestMove;
    if (loss < THRESHOLDS.inaccuracy || !bestUci || played === bestUci) continue;

    const severity = loss >= THRESHOLDS.blunder ? "Blunder" : loss >= THRESHOLDS.mistake ? "Mistake" : "Inaccuracy";
    const fenBefore = fens[k - 1];
    const fenAfter = fens[k];
    const pvBefore = infos[k - 1].pv;
    const pvAfter = infos[k].pv;
    const bestSan = lineToSan(fenBefore, [bestUci], 1)[0] || bestUci;
    const category = classifyMistake({
      move,
      fenBefore,
      fenAfter,
      pvBefore,
      pvAfter,
      evalBefore: before,
      evalAfter: after,
      ply: k,
      userColor,
    });

    flaggedMoves.push({
      ply: k,
      moveNumber: Math.ceil(k / 2),
      san: move.san,
      color: userColor,
      severity,
      category,
      difficulty: difficultyFor(severity, bestSan, category),
      loss: Math.round(loss * 1000) / 1000,
      swingPawns: Math.round(((clamp(before, -1000, 1000) - clamp(after, -1000, 1000)) / 100) * 10) / 10,
      evalBefore: before,
      evalAfter: after,
      fenBefore,
      fenAfter,
      bestUci,
      bestSan,
      bestLineSan: lineToSan(fenBefore, pvBefore, PV_HORIZON),
      afterLineSan: lineToSan(fenAfter, pvAfter, PV_HORIZON),
    });
  }

  return {
    userColor,
    evals: evals.map((e) => Math.round(clamp(e, -1000, 1000))),
    flaggedMoves,
    accuracyEstimate: accCount ? Math.round(accSum / accCount) : 100,
    plies: moves.length,
    userMoves,
    userCaptures,
  };
}
