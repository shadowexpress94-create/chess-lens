// Opening knowledge. The names and move lines come from the open Lichess chess-openings dataset
// (CC0), converted by scripts/build-openings.mjs, so we don't maintain an opening database ourselves.

let dbPromise = null;

const slugify = (s) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

function buildIndex(list) {
  const entries = list.map((e) => ({
    ...e,
    slug: slugify(e.name),
    family: e.name.split(":")[0].trim(),
  }));
  const byMoves = new Map();
  const bySlug = new Map();
  let maxLen = 0;
  for (const e of entries) {
    const key = e.moves.join(" ");
    if (!byMoves.has(key)) byMoves.set(key, e);
    if (!bySlug.has(e.slug)) bySlug.set(e.slug, e); // some names repeat for transpositions: first wins
    maxLen = Math.max(maxLen, e.moves.length);
  }
  return { entries, byMoves, bySlug, maxLen };
}

/** Loaded on demand so the ~800 KB dataset isn't part of the first page load. */
export function loadOpenings() {
  if (!dbPromise) dbPromise = import("../data/openings.json").then((m) => buildIndex(m.default));
  return dbPromise;
}

/** Longest known opening line that a game starts with, or null. `sans` is the game's SAN move list. */
export function detectOpening(db, sans) {
  for (let k = Math.min(sans.length, db.maxLen); k >= 1; k--) {
    const hit = db.byMoves.get(sans.slice(0, k).join(" "));
    if (hit) return hit;
  }
  return null;
}

export const openingRecord = (e) =>
  e ? { name: e.name, eco: e.eco, family: e.family, slug: e.slug, plies: e.moves.length } : null;

export const findBySlug = (db, slug) => db.bySlug.get(slug) || null;
export const findByName = (db, name) => db.entries.find((e) => e.name === name) || null;

/** Search the whole dataset by name or ECO code. */
export function searchOpenings(db, text, limit = 30) {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  const hits = db.entries.filter((e) => e.name.toLowerCase().includes(q) || e.eco.toLowerCase() === q);
  // Shortest lines first, so "Sicilian" lists the main Sicilian before its deep variations.
  hits.sort((a, b) => a.moves.length - b.moves.length);
  return hits.slice(0, limit);
}

/** Win/draw/loss for each opening FAMILY, separately for the games played as White and as Black. */
export function summarizeOpenings(games, db) {
  const maps = { w: new Map(), b: new Map() };
  for (const g of games) {
    if (!g.opening) continue;
    const map = maps[g.userColor];
    let s = map.get(g.opening.family);
    if (!s) {
      s = { family: g.opening.family, games: 0, wins: 0, draws: 0, losses: 0, accSum: 0, lines: new Map() };
      map.set(g.opening.family, s);
    }
    s.games++;
    s.accSum += g.accuracy ?? 0;
    if (g.outcome === "win") s.wins++;
    else if (g.outcome === "draw") s.draws++;
    else s.losses++;
    s.lines.set(g.opening.slug, (s.lines.get(g.opening.slug) || 0) + 1);
  }

  const finish = (map) =>
    [...map.values()]
      .map((s) => {
        const topSlug = [...s.lines.entries()].sort((a, b) => b[1] - a[1])[0][0];
        const rootSlug = slugify(s.family);
        return {
          family: s.family,
          games: s.games,
          wins: s.wins,
          draws: s.draws,
          losses: s.losses,
          winRate: Math.round(((s.wins + s.draws * 0.5) / s.games) * 100),
          accuracy: Math.round(s.accSum / s.games),
          slug: db.bySlug.has(rootSlug) ? rootSlug : topSlug,
        };
      })
      .sort((a, b) => b.games - a.games);

  return { w: finish(maps.w), b: finish(maps.b) };
}

/**
 * A rough read on how the player plays, from numbers they can see for themselves.
 * This is an estimate from limited data, not a verdict.
 */
export function computeStyle(games) {
  let moves = 0;
  let captures = 0;
  let plies = 0;
  for (const g of games) {
    moves += g.userMoves ?? 0;
    captures += g.userCaptures ?? 0;
    plies += g.plies ?? 0;
  }
  if (!games.length || !moves) return null;

  const captureRate = captures / moves;
  const avgMoves = plies / 2 / games.length;

  let key = "balanced";
  if (captureRate >= 0.3 || avgMoves < 25) key = "tactical";
  else if (captureRate <= 0.2 && avgMoves >= 35) key = "positional";

  return {
    key,
    label: { tactical: "Fast and tactical", positional: "Patient and positional", balanced: "Balanced" }[key],
    captureRate: Math.round(captureRate * 100),
    avgMoves: Math.round(avgMoves),
    games: games.length,
  };
}

// Suggestions per style. Each name must exist in the dataset (checked by scripts/test-openings.mjs).
export const SUGGESTIONS = {
  tactical: {
    w: [
      { name: "King's Gambit", why: "Gives up a pawn for a fast attack along the f-file. Rewards sharp calculation." },
      { name: "Scotch Game: Scotch Gambit", why: "Quick development and open lines with real attacking chances." },
      { name: "Italian Game: Evans Gambit", why: "A classic attacking gambit that builds a strong centre fast." },
    ],
    b: [
      { name: "Sicilian Defense: Najdorf Variation", why: "The most fighting reply to 1.e4. Unbalanced positions where tactics decide games." },
      { name: "Sicilian Defense: Dragon Variation", why: "Sharp, double-edged play with open lines against the white king." },
      { name: "Scandinavian Defense", why: "Gets your queen into the game early and leads to clear, active play." },
    ],
  },
  positional: {
    w: [
      { name: "Queen's Gambit", why: "Fights for the centre and gives a stable, flexible game." },
      { name: "English Opening", why: "Slow-burning pressure from the flank. Plans matter more than memorised lines." },
      { name: "Catalan Opening", why: "Long-term pressure on the queenside with a safe king." },
    ],
    b: [
      { name: "Caro-Kann Defense", why: "Solid structure and few early tactics. Good for patient players." },
      { name: "Slav Defense", why: "Very sound pawn structure with a straightforward plan." },
      { name: "Nimzo-Indian Defense", why: "Strategic play based on piece placement and pawn structure." },
    ],
  },
  balanced: {
    w: [
      { name: "Italian Game", why: "Natural development with ideas for both attack and slow manoeuvring." },
      { name: "Ruy Lopez", why: "The classic. Rich plans in the middlegame whichever style you prefer." },
      { name: "Queen's Gambit", why: "Fights for the centre and gives you a flexible game." },
    ],
    b: [
      { name: "French Defense", why: "Solid pawn chain with a clear plan and counterplay against the centre." },
      { name: "Caro-Kann Defense", why: "Reliable and sound with few early tactics." },
      { name: "Queen's Gambit Declined", why: "Classical and solid, good for learning strategy." },
    ],
  },
};
