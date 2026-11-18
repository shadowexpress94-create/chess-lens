// Converts the Lichess chess-openings TSVs (CC0, github.com/lichess-org/chess-openings)
// into src/data/openings.json. Run with: node scripts/build-openings.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { Chess } from "chess.js";

const files = ["a", "b", "c", "d", "e"];
const out = [];

for (const f of files) {
  const lines = readFileSync(new URL(`../data-src/openings/${f}.tsv`, import.meta.url), "utf8")
    .split("\n")
    .slice(1)
    .filter(Boolean);

  for (const line of lines) {
    const [eco, name, pgn] = line.split("\t");
    const chess = new Chess();
    try {
      chess.loadPgn(pgn);
    } catch {
      continue;
    }
    const history = chess.history();
    out.push({
      eco,
      name,
      moves: history, // SAN list, used by the learn page
      epd: chess.fen().split(" ").slice(0, 4).join(" "),
    });
  }
}

writeFileSync(new URL("../src/data/openings.json", import.meta.url), JSON.stringify(out));
console.log(`Wrote ${out.length} openings`);
