// The Strategic Engine's shared memory. One Firestore document per position (engineMemory/{id}) that
// EVERY signed-in player reads and adds to:
//   a_<uci>      how many analysed games the engine lost material with this move in this position
//   b_<uci>_g    games in which the engine played this book move here
//   b_<uci>_p    points it earned from them (win 2, draw 1, loss 0)
// Before each move the page reads the position's document and hands it to the engine, which then
// (1) never repeats a move already proven to be a mistake, and (2) leans towards book moves that score.
// This is memory, not extra search depth: it cannot make the engine see further, only repeat itself less.
import { doc, getDoc, increment, writeBatch } from "firebase/firestore";
import { auth, db } from "./firebase";
import { posId, posKey } from "./hash";
import { replayGame } from "./chessUtils";

const cache = new Map(); // id -> memory object (or null)
const LEARNED_KEY = "chesslens_learned_v1";
const MISTAKE_CP = 150; // a move that gives away at least this much is "a mistake" worth remembering
const BOOK_PLIES = 12; // book statistics are gathered for the engine's first moves only
const MAX_AVOID_PER_GAME = 6;

function parse(data) {
  if (!data) return null;
  const avoid = [];
  const book = {};
  for (const [k, v] of Object.entries(data)) {
    if (k.startsWith("a_") && v > 0) avoid.push(k.slice(2));
    else if (k.startsWith("b_") && k.endsWith("_g")) {
      const uci = k.slice(2, -2);
      book[uci] = { g: v, p: data[`b_${uci}_p`] || 0 };
    }
  }
  return { avoid, book };
}

/** What the community knows about this position. Never throws and never waits long: no memory is fine. */
export async function fetchMemory(fen) {
  if (!auth.currentUser) return null;
  const id = posId(fen);
  if (cache.has(id)) return cache.get(id);
  try {
    const snap = await Promise.race([getDoc(doc(db, "engineMemory", id)), new Promise((_, rej) => setTimeout(() => rej(new Error("slow")), 1500))]);
    const mem = snap.exists() ? parse(snap.data()) : null;
    cache.set(id, mem);
    return mem;
  } catch {
    return null;
  }
}

const learnedSet = () => {
  try {
    return new Set(JSON.parse(localStorage.getItem(LEARNED_KEY) || "[]"));
  } catch {
    return new Set();
  }
};
const markLearned = (id) => {
  try {
    const s = learnedSet();
    s.add(id);
    localStorage.setItem(LEARNED_KEY, JSON.stringify([...s].slice(-200)));
  } catch {
    /* ignore */
  }
};

/**
 * After a Theory Lab game against the Strategic Engine has been analysed by Stockfish, teach the shared
 * memory what happened. Returns { avoided, book } counts (for the UI), or null if nothing was sent.
 */
export async function learnFromGame(record, engineColor) {
  if (!auth.currentUser || !record || learnedSet().has(record.id)) return null;
  let rep;
  try {
    rep = replayGame(record.pgn);
  } catch {
    return null;
  }
  const { moves, fens } = rep;
  const evals = record.evals || [];
  const engineScore = record.outcome === "unfinished" ? null : record.outcome === "loss" ? 2 : record.outcome === "draw" ? 1 : 0;

  const updates = new Map(); // id -> { fen, fields }
  const touch = (fen) => {
    const id = posId(fen);
    if (!updates.has(id)) updates.set(id, { fen: posKey(fen), fields: {} });
    return updates.get(id).fields;
  };

  let avoided = 0;
  let book = 0;
  for (let k = 1; k <= moves.length; k++) {
    const m = moves[k - 1];
    if (m.color !== engineColor) continue;
    const uci = m.from + m.to + (m.promotion || "");
    const sign = m.color === "w" ? 1 : -1;
    const before = sign * evals[k - 1];
    const loss = sign * (evals[k - 1] - evals[k]);
    if (Number.isFinite(loss) && loss >= MISTAKE_CP && before > -500 && avoided < MAX_AVOID_PER_GAME) {
      touch(fens[k - 1])[`a_${uci}`] = increment(1);
      avoided++;
    }
    if (engineScore !== null && k <= BOOK_PLIES) {
      const f = touch(fens[k - 1]);
      f[`b_${uci}_g`] = increment(1);
      f[`b_${uci}_p`] = increment(engineScore);
      book++;
    }
  }
  if (!updates.size) {
    markLearned(record.id);
    return null;
  }
  try {
    const batch = writeBatch(db);
    for (const [id, u] of updates) batch.set(doc(db, "engineMemory", id), { fen: u.fen, ...u.fields }, { merge: true });
    await batch.commit();
    markLearned(record.id);
    for (const id of updates.keys()) cache.delete(id);
    return { avoided, book };
  } catch {
    return null; // offline or rules not published yet: the game is simply not remembered
  }
}

