// Wraps Stockfish (WASM, single-threaded lite build) in a POOL of Web Workers.
//
// Each worker is one independent engine. Positions go into one shared queue and any idle worker
// takes the next one, so analysis runs in parallel (roughly N times faster on N cores).
// Workers are created lazily, so importing this module has no side effects and the analysis code
// stays importable (and testable) outside a browser.

const ENGINE_URL = "/engine/stockfish-18-lite-single.js";
const JOB_TIMEOUT_MS = 30000; // safety net: ask the engine to stop if a search runs long
const MAX_WORKERS = 4; // each worker holds its own copy of the engine in memory

/** How many engines to run: one per core (leaving one free for the page), fewer on phones. */
export function poolSize() {
  const cores = (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 2;
  const mobile = typeof navigator !== "undefined" && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  const size = Math.max(1, Math.min(MAX_WORKERS, cores - 1));
  return mobile ? Math.min(size, 2) : size;
}

const workers = []; // { engine, ready, job }
const queue = [];

function lineOf(e) {
  return typeof e.data === "string" ? e.data : e.data?.data;
}

function createWorker() {
  const w = { engine: new Worker(ENGINE_URL), ready: null, job: null };
  w.ready = new Promise((resolve) => {
    w.engine.onmessage = (e) => {
      const line = lineOf(e);
      if (line === "uciok") w.engine.postMessage("isready");
      else if (line === "readyok") {
        w.engine.onmessage = (ev) => handleLine(w, ev);
        resolve();
      }
    };
  });
  w.engine.postMessage("uci");
  workers.push(w);
  return w;
}

function handleLine(w, e) {
  const line = lineOf(e);
  const job = w.job;
  if (!line || !job) return;

  if (line.startsWith("info") && line.includes(" score ")) {
    const cp = line.match(/score cp (-?\d+)/);
    const mate = line.match(/score mate (-?\d+)/);
    // Keep only the latest score type so a stale mate score never survives a later cp score.
    if (cp) {
      job.cp = parseInt(cp[1], 10);
      job.mate = null;
    }
    if (mate) {
      job.mate = parseInt(mate[1], 10);
      job.cp = null;
    }
    const pv = line.match(/ pv (.+)$/);
    if (pv) job.pv = pv[1].trim().split(/\s+/);
  } else if (line.startsWith("bestmove")) {
    w.job = null;
    clearTimeout(job.timer);
    const best = line.split(" ")[1];
    job.resolve({
      bestMove: best && best !== "(none)" ? best : null,
      cp: job.cp,
      mate: job.mate,
      pv: job.pv,
    });
    pump();
  }
}

// The timeout must only count time the page was actually on screen. If the user switches apps, the browser
// freezes timers and workers; on return the overdue timer would fire at once and cut the search short.
let shownAt = typeof performance !== "undefined" ? performance.now() : 0;
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) shownAt = performance.now();
  });
}

function arm(w, job) {
  job.timer = setTimeout(() => {
    if (w.job !== job) return;
    const hidden = typeof document !== "undefined" && document.hidden;
    if (hidden || performance.now() - shownAt < JOB_TIMEOUT_MS) arm(w, job);
    else w.engine.postMessage("stop");
  }, JOB_TIMEOUT_MS);
}

function run(w, job) {
  w.job = job;
  arm(w, job);
  w.engine.postMessage(`position fen ${job.fen}`);
  w.engine.postMessage(`go depth ${job.depth}`);
}

/** Hand queued positions to idle workers; start another worker if we're under the pool size. */
function pump() {
  while (queue.length > 0) {
    let w = workers.find((x) => !x.job && !x.starting);
    if (!w && workers.length < poolSize()) {
      w = createWorker();
      w.starting = true;
      w.ready.then(() => {
        w.starting = false;
        pump();
      });
      continue; // look for the next idle worker for the next queued job
    }
    if (!w) return; // everyone is busy; a finishing worker calls pump() again
    run(w, queue.shift());
  }
}

/**
 * Evaluate a position.
 * Returns { bestMove (UCI or null), cp, mate, pv (UCI list) }.
 * Scores are from the point of view of the SIDE TO MOVE in `fen`.
 */
export function evaluatePosition(fen, depth = 12) {
  return new Promise((resolve, reject) => {
    queue.push({ fen, depth, resolve, reject, cp: null, mate: null, pv: [] });
    pump();
  });
}

/** Drop every position that hasn't started yet (used when the user stops or starts a new analysis). */
export function clearQueue() {
  const dropped = queue.splice(0, queue.length);
  for (const job of dropped) job.reject(new Error("cancelled"));
}
