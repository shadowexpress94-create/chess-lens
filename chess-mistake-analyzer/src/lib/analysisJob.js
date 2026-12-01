// The analysis job lives HERE, not inside a React page. That's what lets the dashboard open after the
// first few games while the rest keep analysing in the background: pages just read this state.
//
// Flow: fetch games -> reuse anything already analysed -> analyse the rest (2 games at a time, each
// game's positions spread over the engine pool) -> save to the session after every game.

import { useSyncExternalStore } from "react";
import { fetchRecentGames } from "./chesscom";
import { analyzeGame } from "./analyzeGame";
import { replayGame } from "./chessUtils";
import { loadOpenings, detectOpening, openingRecord } from "./openings";
import { saveGame, isLoggedIn } from "./api";
import { clearQueue } from "./engineWorker";
import { ANALYSIS_DEPTH, ANALYSIS_VERSION, loadSession, saveSession, isSessionPersisted } from "./store";

export const FIRST_BATCH = 10; // the dashboard opens once this many games are ready
const GAME_CONCURRENCY = 2; // games in flight at once; keeps every engine busy between games

const DRAW_RESULTS = new Set(["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"]);
const outcomeOf = (result) => (result === "win" ? "win" : DRAW_RESULTS.has(result) ? "draw" : "loss");

// status: idle | fetching | running | done | stopped | error
let state = {
  status: "idle",
  key: "",
  username: "",
  fetched: 0, // games found so far while fetching
  total: 0, // games found
  processed: 0, // games finished (analysed, reused or skipped)
  games: 0, // games with usable results
  partial: 0, // fraction of the games currently in flight (for a smooth progress bar)
  etaSeconds: null,
  error: null,
  saveFailed: false,
};
let runId = 0;
const listeners = new Set();

// Keep the screen from sleeping while games are analysing. This does NOT keep the analysis alive if the
// user leaves the page or the browser: phones pause a background tab. Finished games are saved one by one,
// and "Analyze more games" on the dashboard carries on from where it stopped.
let wakeLock = null;
async function holdScreen() {
  try {
    if (typeof navigator !== "undefined" && "wakeLock" in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => {
        wakeLock = null;
      });
    }
  } catch {
    /* not supported, or the browser refused: analysis works the same without it */
  }
}
function releaseScreen() {
  try {
    wakeLock?.release();
  } catch {
    /* ignore */
  }
  wakeLock = null;
}
if (typeof document !== "undefined") {
  // The browser drops the lock when the page is hidden; take it again when the user comes back.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    if (isBusy()) holdScreen();
    else resumeInterrupted();
  });
  window.addEventListener("online", () => {
    if (!isBusy()) resumeInterrupted();
  });
}

// A marker for a job that has not finished. If the phone kills the page or the network drops while the
// user is in another app, the job picks up where it stopped (finished games are already saved) the next
// time the app is opened or comes back to the front.
const MARKER_KEY = "chesslens_job_v1";
const MARKER_MAX_AGE = 24 * 3600 * 1000;
const MAX_RESUMES = 6;
function readMarker() {
  try {
    const m = JSON.parse(localStorage.getItem(MARKER_KEY) || "null");
    return m && m.username && Date.now() - m.at < MARKER_MAX_AGE ? m : null;
  } catch {
    return null;
  }
}
function writeMarker(m) {
  try {
    if (m) localStorage.setItem(MARKER_KEY, JSON.stringify(m));
    else localStorage.removeItem(MARKER_KEY);
  } catch {
    /* private mode: no resume, everything else works */
  }
}

/** Continue an interrupted job. Safe to call any time: it does nothing unless one was interrupted. */
export function resumeInterrupted() {
  const m = readMarker();
  if (!m || isBusy() || state.status === "done") return false;
  if ((m.tries || 0) >= MAX_RESUMES) {
    writeMarker(null);
    return false;
  }
  writeMarker({ ...m, tries: (m.tries || 0) + 1 });
  startAnalysis({ username: m.username, maxGames: m.maxGames, resumed: true });
  return true;
}

function set(patch) {
  state = { ...state, ...patch };
  if (isBusy(state)) holdScreen();
  else releaseScreen();
  listeners.forEach((l) => l());
}

export const getJobState = () => state;
export const subscribeJob = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** Re-renders only when the selected value changes, e.g. useJob(s => s.games). */
export function useJob(selector = (s) => s) {
  return useSyncExternalStore(subscribeJob, () => selector(state));
}

export const isBusy = (s = state) => s.status === "fetching" || s.status === "running";

/** Start (or restart) analysing. Calling it again with the same request while it runs does nothing. */
export function startAnalysis({ username, maxGames, resumed = false }) {
  const key = `${username.toLowerCase()}|${maxGames}`;
  if (isBusy() && state.key === key) return;
  if (!resumed) writeMarker({ username, maxGames, at: Date.now(), tries: 0 });

  const id = ++runId;
  clearQueue();
  set({
    status: "fetching",
    key,
    username,
    fetched: 0,
    total: 0,
    processed: 0,
    games: 0,
    partial: 0,
    etaSeconds: null,
    error: null,
    saveFailed: false,
  });
  run(id, username, maxGames).catch((err) => {
    if (id !== runId) return;
    // A wrong username or an empty account will not fix itself, so do not retry those.
    if (/No standard chess games|Nothing was analyzed/.test(err.message || "")) writeMarker(null);
    set({ status: "error", error: err.message || "Something went wrong fetching your games." });
  });
}

/** Stop after the games already in flight; everything finished so far stays saved. */
export function stopAnalysis() {
  if (!isBusy()) return;
  runId++;
  clearQueue();
  writeMarker(null);
  set({ status: state.games > 0 ? "stopped" : "idle", etaSeconds: null, partial: 0 });
}

async function run(id, username, maxGames) {
  const alive = () => id === runId;

  const db = await loadOpenings();
  const previous = loadSession();
  const reusable = new Map();
  if (previous && previous.username.toLowerCase() === username.toLowerCase()) {
    for (const g of previous.games) reusable.set(g.url, g);
  }

  const raw = await fetchRecentGames(username, maxGames, (n) => alive() && set({ fetched: n }));
  if (!alive()) return;
  if (raw.length === 0) throw new Error("No standard chess games found for that account.");

  const records = new Array(raw.length).fill(null);
  const pending = [];
  let processed = 0;
  raw.forEach((g, i) => {
    const old = reusable.get(g.url);
    if (old) {
      records[i] = { ...old, id: i };
      processed++;
    } else pending.push(i);
  });

  const count = () => records.reduce((n, r) => n + (r ? 1 : 0), 0);
  const commit = (immediate = false) => {
    saveSession(
      { version: ANALYSIS_VERSION, depth: ANALYSIS_DEPTH, username, createdAt: Date.now(), games: records.filter(Boolean) },
      { immediate }
    );
    return isSessionPersisted();
  };

  if (count() > 0) commit(true);
  set({ status: "running", total: raw.length, processed, games: count() });

  const started = performance.now();
  let analysedNow = 0;
  let cursor = 0;
  const inFlight = new Map(); // game index -> fraction done
  let lastEmit = 0;

  const emitPartial = () => {
    const now = performance.now();
    if (now - lastEmit < 200) return;
    lastEmit = now;
    let sum = 0;
    for (const v of inFlight.values()) sum += v;
    set({ partial: sum });
  };

  async function worker() {
    while (alive()) {
      const i = pending[cursor++];
      if (i === undefined) return;
      try {
        inFlight.set(i, 0);
        records[i] = await analyseOne(raw[i], i, username, db, (f) => {
          inFlight.set(i, f);
          if (alive()) emitPartial();
        });
        analysedNow++;
      } catch (err) {
        if (!alive()) return;
        console.warn("Skipped a game that couldn't be analysed:", err);
      }
      inFlight.delete(i);
      if (!alive()) return;
      processed++;
      const persisted = commit(false);
      const remaining = raw.length - processed;
      const perGame = analysedNow ? (performance.now() - started) / analysedNow : null;
      set({
        processed,
        games: count(),
        partial: 0,
        etaSeconds: perGame ? Math.round((remaining * perGame) / 1000) : null,
        saveFailed: !persisted,
      });
    }
  }

  await Promise.all(Array.from({ length: Math.min(GAME_CONCURRENCY, pending.length) }, worker));
  if (!alive()) return;

  if (count() === 0) throw new Error("Nothing was analyzed.");
  const persisted = commit(true);
  writeMarker(null);
  set({ status: "done", partial: 0, etaSeconds: null, saveFailed: !persisted });
}

async function analyseOne(g, i, username, db, onFraction) {
  const isWhite = g.white.username.toLowerCase() === username.toLowerCase();
  const userColor = isWhite ? "w" : "b";
  const me = isWhite ? g.white : g.black;
  const them = isWhite ? g.black : g.white;

  const analysis = await analyzeGame(g.pgn, {
    userColor,
    depth: ANALYSIS_DEPTH,
    onProgress: (n, total) => onFraction(n / total),
  });

  const sans = replayGame(g.pgn).moves.map((m) => m.san);
  const record = {
    id: i,
    url: g.url,
    endTime: g.end_time,
    timeClass: g.time_class,
    userColor,
    outcome: outcomeOf(me.result),
    opponent: them.username,
    userRating: me.rating,
    opponentRating: them.rating,
    pgn: g.pgn,
    opening: openingRecord(detectOpening(db, sans)),
    accuracy: analysis.accuracyEstimate,
    oppAccuracy: analysis.oppAccuracy,
    classes: analysis.classes,
    moveColors: analysis.moveColors,
    bests: analysis.bests,
    evals: analysis.evals,
    flaggedMoves: analysis.flaggedMoves,
    plies: analysis.plies,
    userMoves: analysis.userMoves,
    userCaptures: analysis.userCaptures,
  };

  if (isLoggedIn()) {
    saveGame({
      chesscomGameId: g.url,
      pgn: g.pgn,
      whiteUsername: g.white.username,
      blackUsername: g.black.username,
      result: g.white.result === "win" ? "white" : g.black.result === "win" ? "black" : "draw",
      timeClass: g.time_class,
      playedAt: g.end_time ? new Date(g.end_time * 1000).toISOString() : null,
      accuracyEstimate: Math.round(analysis.accuracyEstimate),
      flaggedMoves: analysis.flaggedMoves.map((m) => ({
        moveNumber: m.moveNumber,
        color: m.color,
        san: m.san,
        severity: m.severity,
        category: m.category,
        cpLoss: Math.round(Math.abs(m.swingPawns) * 100),
        fen: m.fenBefore,
      })),
    }).catch((err) => console.warn("Couldn't save game to your account:", err.message));
  }
  return record;
}
