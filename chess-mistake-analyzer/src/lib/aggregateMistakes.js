// Canned tips per category — the "lesson" layer on top of raw detection.
const TIPS = {
  "Hanging a piece":
    "You're moving pieces into attacked squares without checking your opponent's replies first. Before every move, scan all enemy pieces that could capture your target square.",
  "Missed a tactic (fork/pin/skewer)":
    "Opponents are landing tactical shots you didn't see coming. Before moving, check if your last move opened a fork, pin, or skewer against you — and look for the same shots against them.",
  "Weak king safety":
    "You're often delaying castling or leaving your king exposed. Prioritize king safety early, especially before launching an attack.",
  "Miscalculated a check/attack":
    "Your attacking sequences are running into a refutation a few moves deep. Calculate the opponent's best defense, not just the most obvious one, before committing.",
  "Endgame technique":
    "Recurring errors are showing up in the endgame, often in pawn races or piece coordination. Practice counting tempo carefully before committing to a plan.",
  "General inaccuracy":
    "Small inaccuracies are adding up rather than any single dramatic error. Slow down on quiet moves — they're often where small edges are lost.",
};

/**
 * Takes an array of per-game analysis results (each with flaggedMoves)
 * and returns mistakes ranked by how often each category recurs.
 */
export function aggregateMistakes(gameResults) {
  const counts = new Map();

  for (const { flaggedMoves } of gameResults) {
    for (const move of flaggedMoves) {
      const key = move.category;
      if (!counts.has(key)) {
        counts.set(key, { category: key, count: 0, worstSeverity: move.severity, examples: [] });
      }
      const entry = counts.get(key);
      entry.count++;
      if (severityRank(move.severity) > severityRank(entry.worstSeverity)) {
        entry.worstSeverity = move.severity;
      }
      if (entry.examples.length < 3) entry.examples.push(move);
    }
  }

  return Array.from(counts.values())
    .sort((a, b) => b.count - a.count)
    .map((entry) => ({ ...entry, tip: TIPS[entry.category] || TIPS["General inaccuracy"] }));
}

function severityRank(sev) {
  return { Blunder: 3, Mistake: 2, Inaccuracy: 1 }[sev] || 0;
}

export function summarizeStats(gameResults) {
  const gamesAnalyzed = gameResults.length;
  let blunders = 0;
  let mistakes = 0;
  let accSum = 0;

  for (const g of gameResults) {
    for (const m of g.flaggedMoves) {
      if (m.severity === "Blunder") blunders++;
      if (m.severity === "Mistake") mistakes++;
    }
    accSum += g.accuracyEstimate || 0;
  }

  return {
    gamesAnalyzed,
    blunders,
    mistakes,
    avgAccuracy: gamesAnalyzed ? Math.round(accSum / gamesAnalyzed) : 0,
  };
}
