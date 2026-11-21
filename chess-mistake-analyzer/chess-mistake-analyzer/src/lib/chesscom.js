const BASE = "https://api.chess.com/pub/player";

/** A user's monthly archive URLs, most recent first. */
export async function getArchives(username) {
  const res = await fetch(`${BASE}/${username.toLowerCase()}/games/archives`);
  if (!res.ok) {
    throw new Error(
      res.status === 404
        ? `No chess.com account found for "${username}".`
        : `chess.com API error (${res.status}).`
    );
  }
  const data = await res.json();
  return data.archives.reverse();
}

async function getArchiveGames(archiveUrl) {
  const res = await fetch(archiveUrl);
  if (!res.ok) throw new Error(`Failed to fetch archive: ${archiveUrl}`);
  const data = await res.json();
  return data.games || [];
}

// Only standard chess can be analysed: chess960, bughouse, etc. need different rules/engines.
const isStandardGame = (g) => g.rules === "chess" && typeof g.pgn === "string" && g.pgn.length > 0;

/**
 * Fetch up to `maxGames` of the user's most recent standard games, walking back through
 * monthly archives. `maxGames` may be Infinity.
 */
export async function fetchRecentGames(username, maxGames, onProgress) {
  const archives = await getArchives(username);
  const games = [];

  for (const archiveUrl of archives) {
    if (games.length >= maxGames) break;
    const monthGames = (await getArchiveGames(archiveUrl)).filter(isStandardGame);
    monthGames.reverse(); // newest first within the month
    for (const g of monthGames) {
      if (games.length >= maxGames) break;
      games.push(g);
    }
    onProgress?.(games.length);
  }

  return games;
}
