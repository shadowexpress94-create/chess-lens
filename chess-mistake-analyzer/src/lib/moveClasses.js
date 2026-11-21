// Every move in a game gets one of these labels. They follow chess.com's published "expected points lost"
// bands. Expected points = (1 + winningChances) / 2, so the bands below are in expected points.
//   Best 0 | Excellent < 0.02 | Good < 0.05 | Inaccuracy < 0.10 | Mistake < 0.20 | Blunder >= 0.20
// "Book" is added on screen for moves that are still inside a known opening line.
// (Chess.com also awards Great, Brilliant and Miss. ChessLens does not, yet.)

export const EP_BANDS = { excellent: 0.02, good: 0.05, inaccuracy: 0.1, mistake: 0.2 };

// One character per move so a whole game's labels fit in a short string.
export const CLASS_INFO = {
  K: { label: "Book", hex: "#A88865", rank: 0 },
  B: { label: "Best", hex: "#5CA83A", rank: 1 },
  E: { label: "Excellent", hex: "#7FBF5A", rank: 2 },
  G: { label: "Good", hex: "#9DB88A", rank: 3 },
  I: { label: "Inaccuracy", hex: "#EDCC33", rank: 4 },
  M: { label: "Mistake", hex: "#F29926", rank: 5 },
  X: { label: "Blunder", hex: "#E84D4D", rank: 6 },
};

export const CLASS_ORDER = ["B", "E", "G", "I", "M", "X"];

/** Label code for a move from the expected points it lost. `isBest` = it was the engine's top move. */
export function classifyLoss(epLoss, isBest) {
  if (isBest || epLoss <= 0) return "B";
  if (epLoss < EP_BANDS.excellent) return "E";
  if (epLoss < EP_BANDS.good) return "G";
  if (epLoss < EP_BANDS.inaccuracy) return "I";
  if (epLoss < EP_BANDS.mistake) return "M";
  return "X";
}

export const SEVERITY_OF = { I: "Inaccuracy", M: "Mistake", X: "Blunder" };

/** The label shown for move `i` (0-based). Opening-book moves show as Book, unless they were actually errors. */
export function displayClass(classes, i, bookPlies = 0) {
  const c = classes[i];
  return i < bookPlies && (c === "B" || c === "E" || c === "G") ? "K" : c;
}

/** Count labels for one colour. `classes` is the string stored on a game; `colors` is like "wbwb...". */
export function countClasses(classes, colors, side, bookPlies = 0) {
  const out = { K: 0, B: 0, E: 0, G: 0, I: 0, M: 0, X: 0 };
  for (let i = 0; i < classes.length; i++) {
    if (colors[i] !== side) continue;
    out[displayClass(classes, i, bookPlies)]++;
  }
  return out;
}
