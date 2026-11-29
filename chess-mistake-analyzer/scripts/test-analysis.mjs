// Runs the real analysis code against the real Stockfish engine under Node.
//   node scripts/test-analysis.mjs
// The browser uses a Web Worker; here we talk UCI to the engine's CLI wrapper instead.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { analyzeGame, CATEGORIES } from "../src/lib/analyzeGame.js";

const cli = fileURLToPath(new URL("../node_modules/stockfish/scripts/cli.js", import.meta.url));
const proc = spawn("node", [cli], { stdio: ["pipe", "pipe", "inherit"] });

let buffer = "";
let waiter = null;
proc.stdout.on("data", (d) => {
  buffer += d.toString();
  let i;
  while ((i = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, i).trim();
    buffer = buffer.slice(i + 1);
    waiter?.(line);
  }
});
const send = (s) => proc.stdin.write(s + "\n");

function readUntil(predicate) {
  return new Promise((resolve) => {
    const lines = [];
    waiter = (line) => {
      lines.push(line);
      if (predicate(line)) {
        waiter = null;
        resolve(lines);
      }
    };
  });
}

// analyzeGame now asks for every position at once, but this test talks to ONE engine process,
// so requests are run one after another through a simple lock.
let lock = Promise.resolve();
function evaluate(fen, depth) {
  const run = lock.then(() => evaluateNow(fen, depth));
  lock = run.catch(() => {});
  return run;
}

const cache = new Map();
async function evaluateNow(fen, depth) {
  const key = `${fen}|${depth}`;
  if (cache.has(key)) return cache.get(key);
  send(`position fen ${fen}`);
  send(`go depth ${depth}`);
  const lines = await readUntil((l) => l.startsWith("bestmove"));
  let cp = null, mate = null, pv = [];
  for (const l of lines) {
    if (!l.startsWith("info") || !l.includes(" score ")) continue;
    const c = l.match(/score cp (-?\d+)/);
    const m = l.match(/score mate (-?\d+)/);
    if (c) { cp = +c[1]; mate = null; }
    if (m) { mate = +m[1]; cp = null; }
    const p = l.match(/ pv (.+)$/);
    if (p) pv = p[1].trim().split(/\s+/);
  }
  const best = lines.at(-1).split(" ")[1];
  const res = { bestMove: best && best !== "(none)" ? best : null, cp, mate, pv };
  cache.set(key, res);
  return res;
}

send("uci");
await readUntil((l) => l === "uciok");
send("isready");
await readUntil((l) => l === "readyok");

let failures = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  -> " + detail : ""}`);
  if (!ok) failures++;
}
const show = (r) =>
  r.flaggedMoves.map((m) => `${m.moveNumber}${m.color === "w" ? "." : "..."}${m.san} ${m.severity} [${m.category}] best=${m.bestSan}`);

const QUEEN_HANG = `[Event "t"]\n\n1. e4 e5 2. Qh5 Nc6 3. Qxe5+ Nxe5 4. d4 Nc6 5. d5 Nb8 6. Nf3 *`;
const SCHOLARS = `[Event "t"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0`;
const OPERA = `[Event "t"]\n\n1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd8 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`
  .replace("13. Rxd7 Rxd8", "13. Rxd7 Rxd7");

console.log("\n-- Case 1: white hangs the queen on move 3");
let r = await analyzeGame(QUEEN_HANG, { userColor: "w", evaluate });
console.log(show(r).join("\n"));
const q = r.flaggedMoves.find((m) => m.san === "Qxe5+");
check("Qxe5+ is flagged as a Blunder", q?.severity === "Blunder");
check("Qxe5+ is categorised as Hung a piece", q?.category === CATEGORIES.HUNG, q?.category);
check("engine's preferred move is stored", Boolean(q?.bestSan), q?.bestSan);

console.log("\n-- Case 2: black walks into Scholar's mate (user = black)");
r = await analyzeGame(SCHOLARS, { userColor: "b", evaluate });
console.log(show(r).join("\n"));
const nf6 = r.flaggedMoves.find((m) => m.san === "Nf6");
check("3...Nf6 is a Blunder", nf6?.severity === "Blunder");
check("3...Nf6 is categorised as walking into a mating attack", nf6?.category === CATEGORIES.MATED, nf6?.category);

console.log("\n-- Case 3: only the user's own moves are flagged");
r = await analyzeGame(SCHOLARS, { userColor: "w", evaluate });
check("user=white never gets black's moves flagged", r.flaggedMoves.every((m) => m.color === "w"));

console.log("\n-- Case 4: Opera Game, user = Morphy (white). A near-perfect game should not be riddled with 'blunders'");
r = await analyzeGame(OPERA, { userColor: "w", evaluate });
console.log(show(r).join("\n") || "(no flagged moves)");
const blunders = r.flaggedMoves.filter((m) => m.severity === "Blunder").length;
check("winning side has at most 1 blunder", blunders <= 1, `blunders=${blunders}, accuracy=${r.accuracyEstimate}%`);
check("accuracy for the winner is high (>= 80)", r.accuracyEstimate >= 80, `${r.accuracyEstimate}%`);

console.log("\n-- Case 5: Opera Game from the loser's side (user = black) should show real errors");
r = await analyzeGame(OPERA, { userColor: "b", evaluate });
console.log(show(r).join("\n"));
check("losing side gets flagged moves", r.flaggedMoves.length >= 1, `${r.flaggedMoves.length} flagged, accuracy=${r.accuracyEstimate}%`);
const loserAcc = r.accuracyEstimate;
const w = await analyzeGame(OPERA, { userColor: "w", evaluate });
check("losing side accuracy is lower than the winner's", loserAcc < w.accuracyEstimate, `${loserAcc} vs ${w.accuracyEstimate}`);

console.log("\n-- Case 6: every move of BOTH players gets a label");
r = await analyzeGame(QUEEN_HANG, { userColor: "w", evaluate });
check("one label per move", r.classes.length === r.plies && r.bests.length === r.plies, `${r.classes} (${r.plies} plies)`);
check("move colours recorded", r.moveColors.length === r.plies);
check("Qxe5+ (ply 5) is labelled Blunder (X)", r.classes[4] === "X", r.classes);
check("opponent accuracy is reported", typeof r.oppAccuracy === "number", `${r.oppAccuracy}%`);
check("user accuracy is far below opponent's after hanging the queen", r.accuracyEstimate < r.oppAccuracy, `${r.accuracyEstimate} vs ${r.oppAccuracy}`);
r = await analyzeGame(SCHOLARS, { userColor: "b", evaluate });
check("the mating move itself is Best for White", r.classes[6] === "B", r.classes);

proc.stdin.end();
proc.kill();
console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
