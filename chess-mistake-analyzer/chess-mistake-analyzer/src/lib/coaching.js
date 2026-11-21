import { CATEGORIES } from "./analyzeGame.js";

// What to DO about each kind of mistake. Kept short and concrete: a habit, not a lecture.
export const TIPS = {
  [CATEGORIES.HUNG]:
    "You left a piece where it could be captured for free. Before you release a piece, ask: what can the opponent capture after this move, and is it defended?",
  [CATEGORIES.LOST]:
    "Your move allowed a tactic that cost you material. Before moving, check every check, capture and threat your opponent has in reply, not just the one you expect.",
  [CATEGORIES.MISSED]:
    "A winning tactic was available and you played something else. When the position is sharp, list all checks, captures and threats for BOTH sides before choosing a quiet move.",
  [CATEGORIES.MATED]:
    "Your move walked into a forced mating attack. Whenever your king has few defenders, look for the opponent's checks first, and don't open lines toward your own king.",
  [CATEGORIES.OPENING]:
    "Small slips in the first ten moves are giving your opponent an edge early. Pick one opening per colour and learn the first 8 to 10 moves and the ideas behind them.",
  [CATEGORIES.ENDGAME]:
    "The endgame is costing you points. Practise basic king-and-pawn endings and rook endings. Counting tempo and activating your king is worth more than any theory here.",
  [CATEGORIES.POSITIONAL]:
    "Quiet moves that slowly worsen your position. Before each move ask: which of my pieces is worst placed, and what is my opponent's plan?",
};

export const CATEGORY_ORDER = Object.values(CATEGORIES);

export const DIFFICULTY_INFO = {
  Easy: "Big mistakes where the right move is a capture or a check.",
  Medium: "Clear mistakes where the best move takes some calculation.",
  Hard: "Subtle slips where the best move is quiet.",
};

/** Totals for the dashboard, plus mistake categories ranked by how often they cost you. */
export function summarize(games) {
  const totals = { games: games.length, blunders: 0, mistakes: 0, inaccuracies: 0, wins: 0, draws: 0, losses: 0 };
  let accSum = 0;
  const cats = new Map();

  for (const g of games) {
    accSum += g.accuracy ?? 0;
    if (g.outcome === "win") totals.wins++;
    else if (g.outcome === "draw") totals.draws++;
    else totals.losses++;

    for (const m of g.flaggedMoves) {
      let c = cats.get(m.category);
      if (!c) {
        c = { category: m.category, count: 0, blunders: 0, mistakes: 0, inaccuracies: 0, worst: null, examples: [] };
        cats.set(m.category, c);
      }
      c.count++;
      if (m.severity === "Blunder") {
        totals.blunders++;
        c.blunders++;
      } else if (m.severity === "Mistake") {
        totals.mistakes++;
        c.mistakes++;
      } else {
        totals.inaccuracies++;
        c.inaccuracies++;
      }
      const entry = { ...m, gameId: g.id };
      if (!c.worst || m.loss > c.worst.loss) c.worst = entry;
      c.examples.push(entry);
      if (c.examples.length > 3) {
        c.examples.sort((a, b) => b.loss - a.loss);
        c.examples.length = 3; // keep only the three costliest
      }
    }
  }

  // Rank by how often the SERIOUS errors (blunders + mistakes) happen; inaccuracies only break ties.
  const ranked = [...cats.values()].sort(
    (a, b) => b.blunders + b.mistakes - (a.blunders + a.mistakes) || b.count - a.count
  );

  return { totals, avgAccuracy: games.length ? Math.round(accSum / games.length) : 0, ranked };
}

/** Every flagged move becomes a puzzle: "here is the position, find what you missed". */
export function buildPuzzles(games) {
  const puzzles = [];
  for (const g of games) {
    for (const m of g.flaggedMoves) {
      puzzles.push({
        ...m,
        id: `${g.id}:${m.ply}`,
        gameId: g.id,
        url: g.url,
        opponent: g.opponent,
        endTime: g.endTime,
      });
    }
  }
  // Most instructive (biggest swing) first.
  return puzzles.sort((a, b) => b.loss - a.loss);
}

/** The trimmed-down facts about a mistake that get sent to the AI coach. Facts only, no guesses. */
export function aiFacts(m) {
  return {
    moveNumber: m.moveNumber,
    colour: m.color === "w" ? "White" : "Black",
    severity: m.severity,
    category: m.category,
    playedMove: m.san,
    engineBestMove: m.bestSan,
    positionBeforeFEN: m.fenBefore,
    engineBestLine: m.bestLineSan,
    lineAfterPlayedMove: m.afterLineSan,
    evalBeforeForPlayer: m.evalBefore,
    evalAfterForPlayer: m.evalAfter,
  };
}
