// Theory Lab games, kept apart from the chess.com session so they never change dashboard stats.
// Stored in this browser only (last MAX games). Each record has the same shape as a chess.com game
// record, plus `lab: true`, so the existing GameReview page can show it unchanged.

import { Chess } from "chess.js";
import { analyzeGame } from "./analyzeGame";
import { replayGame } from "./chessUtils";
import { loadOpenings, detectOpening, openingRecord } from "./openings";
import { ANALYSIS_DEPTH } from "./store";

const KEY = "chesslens_lab_games_v1";
const MAX = 30;
let memory = null;

function read() {
  if (!memory) {
    try {
      const parsed = JSON.parse(localStorage.getItem(KEY) || "[]");
      memory = Array.isArray(parsed) ? parsed : [];
    } catch {
      memory = [];
    }
  }
  return memory;
}

function write(list) {
  memory = list;
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Storage full or blocked: keep the newest few so at least the latest game survives a refresh.
    try {
      memory = list.slice(0, 5);
      localStorage.setItem(KEY, JSON.stringify(memory));
    } catch {
      /* the in-memory copy still works for this tab */
    }
  }
}

export const getLabGame = (id) => read().find((g) => g.id === id) || null;
export const listLabGames = () => read();

/** PGN of the game as played, including the start position when it is not the standard one. */
export function buildPgn({ baseFen, sans, white, black, result }) {
  const c = new Chess(baseFen);
  for (const san of sans) c.move(san);
  c.setHeader("Event", "ChessLens Theory Lab");
  c.setHeader("White", white);
  c.setHeader("Black", black);
  c.setHeader("Result", result);
  return c.pgn();
}

/** How the finished (or abandoned) position reads for the player: win | loss | draw | unfinished. */
export function outcomeFor(game, userSide) {
  const c = typeof game === "string" ? new Chess(game) : game;
  if (c.isCheckmate()) return c.turn() === userSide ? "loss" : "win"; // the side to move is the one mated
  if (c.isGameOver()) return "draw";
  return "unfinished";
}

export const pgnResult = (game) => {
  const c = typeof game === "string" ? new Chess(game) : game;
  if (c.isCheckmate()) return c.turn() === "w" ? "0-1" : "1-0";
  return c.isGameOver() ? "1/2-1/2" : "*";
};

/** Run Stockfish over the game, save it, and return the record. */
export async function analyseLabGame({ pgn, userColor, outcome, opponent, openingName, onProgress }) {
  const analysis = await analyzeGame(pgn, { userColor, depth: ANALYSIS_DEPTH, onProgress });
  const db = await loadOpenings();
  const { moves, startFen } = replayGame(pgn);

  let opening = null;
  if (!startFen) opening = openingRecord(detectOpening(db, moves.map((m) => m.san)));
  else if (openingName) opening = { name: openingName, eco: "", family: openingName, slug: "", plies: 0 };

  const id = `lab-${Date.now().toString(36)}`;
  const record = {
    id,
    lab: true,
    url: `lab:${id}`,
    endTime: Math.floor(Date.now() / 1000),
    timeClass: "Theory Lab",
    userColor,
    outcome,
    opponent,
    userRating: null,
    opponentRating: null,
    pgn,
    opening,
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
  write([record, ...read()].slice(0, MAX));
  return record;
}
