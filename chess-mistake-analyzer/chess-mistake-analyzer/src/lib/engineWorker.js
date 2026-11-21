// Wraps Stockfish (WASM, single-threaded lite build) in a Web Worker.
//
// The worker is created lazily on first use, so importing this module has no
// side effects. That keeps the analysis code importable (and testable) outside
// a browser.

const ENGINE_URL = "/engine/stockfish-18-lite-single.js";
const JOB_TIMEOUT_MS = 30000; // safety net: ask the engine to stop if a search runs long

let engine = null;
let ready = null;
let currentJob = null;
const queue = [];

function lineOf(e) {
  return typeof e.data === "string" ? e.data : e.data?.data;
}

function startEngine() {
  if (ready) return ready;
  engine = new Worker(ENGINE_URL);
  ready = new Promise((resolve) => {
    engine.onmessage = (e) => {
      const line = lineOf(e);
      if (line === "uciok") engine.postMessage("isready");
      else if (line === "readyok") {
        engine.onmessage = handleLine;
        resolve();
      }
    };
  });
  engine.postMessage("uci");
  return ready;
}

function handleLine(e) {
  const line = lineOf(e);
  if (!line || !currentJob) return;

  if (line.startsWith("info") && line.includes(" score ")) {
    const cp = line.match(/score cp (-?\d+)/);
    const mate = line.match(/score mate (-?\d+)/);
    // Keep only the latest score type so a stale mate score never survives a later cp score.
    if (cp) {
      currentJob.cp = parseInt(cp[1], 10);
      currentJob.mate = null;
    }
    if (mate) {
      currentJob.mate = parseInt(mate[1], 10);
      currentJob.cp = null;
    }
    const pv = line.match(/ pv (.+)$/);
    if (pv) currentJob.pv = pv[1].trim().split(/\s+/);
  } else if (line.startsWith("bestmove")) {
    const job = currentJob;
    currentJob = null;
    clearTimeout(job.timer);
    const best = line.split(" ")[1];
    job.resolve({
      bestMove: best && best !== "(none)" ? best : null,
      cp: job.cp,
      mate: job.mate,
      pv: job.pv,
    });
    next();
  }
}

function next() {
  if (currentJob || queue.length === 0) return;
  currentJob = queue.shift();
  const job = currentJob;
  job.timer = setTimeout(() => engine.postMessage("stop"), JOB_TIMEOUT_MS);
  engine.postMessage(`position fen ${job.fen}`);
  engine.postMessage(`go depth ${job.depth}`);
}

/**
 * Evaluate a position.
 * Returns { bestMove (UCI or null), cp, mate, pv (UCI list) }.
 * Scores are from the point of view of the SIDE TO MOVE in `fen`.
 */
export async function evaluatePosition(fen, depth = 12) {
  await startEngine();
  return new Promise((resolve) => {
    queue.push({ fen, depth, resolve, cp: null, mate: null, pv: [] });
    next();
  });
}
