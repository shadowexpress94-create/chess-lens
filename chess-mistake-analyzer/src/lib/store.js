// Keeps the latest analysis in the browser so every page can read it, a refresh doesn't lose it,
// and re-running the same username can skip games that were already analysed.
//
// localStorage can be full, blocked (private windows) or throw, so everything is wrapped and
// there is always an in-memory copy to fall back on.

const SESSION_KEY = "chesslens_session_v2";
const AI_KEY = "chesslens_ai_cache_v1";

// Bump when the shape of an analysed game changes, so stale data is ignored instead of crashing pages.
export const ANALYSIS_VERSION = 3;
export const ANALYSIS_DEPTH = 12;

let memory = null;

// Writing a big session to localStorage on every finished game is slow, so memory is updated at once
// and the disk write is delayed a moment (and flushed when the tab is hidden or closed).
let persistTimer = null;
let persistOk = true;

function persistNow() {
  clearTimeout(persistTimer);
  persistTimer = null;
  if (!memory) return;
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(memory));
    persistOk = true;
  } catch {
    persistOk = false; // too big or storage blocked; the in-memory copy still works for this tab
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => persistTimer && persistNow());
  document.addEventListener("visibilitychange", () => document.hidden && persistTimer && persistNow());
}

/** Keep `session` in memory now and in localStorage shortly after. */
export function saveSession(session, { immediate = false } = {}) {
  memory = session;
  if (immediate) persistNow();
  else if (!persistTimer) persistTimer = setTimeout(persistNow, 1500);
  return persistOk;
}

/** False when the last disk write failed (results will be lost on refresh). */
export function isSessionPersisted() {
  return persistOk;
}

export function loadSession() {
  if (!memory) {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (raw) memory = JSON.parse(raw);
    } catch {
      memory = null;
    }
  }
  if (!memory || memory.version !== ANALYSIS_VERSION) return null;
  return memory;
}

export function clearSession() {
  memory = null;
  clearTimeout(persistTimer);
  persistTimer = null;
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    /* ignore */
  }
}

// ---- cached AI explanations (saves quota: the same mistake is never explained twice) ----

function readAiCache() {
  try {
    return JSON.parse(localStorage.getItem(AI_KEY) || "{}");
  } catch {
    return {};
  }
}

export function getCachedExplanation(key) {
  return readAiCache()[key] || null;
}

export function setCachedExplanation(key, text) {
  try {
    const cache = readAiCache();
    cache[key] = text;
    const keys = Object.keys(cache);
    if (keys.length > 200) delete cache[keys[0]]; // keep it bounded
    localStorage.setItem(AI_KEY, JSON.stringify(cache));
  } catch {
    /* ignore */
  }
}
