import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { Chess } from "chess.js";
import Nav from "../components/Nav";
import Board from "../components/Board";
import Badge from "../components/Badge";
import Explainer from "../components/Explainer";
import { loadSession } from "../lib/store";
import { DIFFICULTY_INFO, CATEGORY_ORDER, aiFacts, buildPuzzles } from "../lib/coaching";
import { evaluatePosition } from "../lib/engineWorker";
import { formatEval, scoreToCp, winningChances } from "../lib/chessUtils";

const DIFFICULTIES = ["Easy", "Medium", "Hard"];
// A move that gives up less than this much winning chance compared with the engine's choice counts as fine.
const ACCEPTABLE_LOSS = 0.04;

export default function Practice() {
  const session = loadSession();
  if (!session?.games?.length) return <Navigate to="/" replace />;
  return <PracticeBody session={session} />;
}

function PracticeBody({ session }) {
  const [params, setParams] = useSearchParams();
  const difficulty = params.get("difficulty") || "All";
  const category = params.get("category") || "";
  const focusGame = params.get("game");
  const focusPly = params.get("ply");

  const all = useMemo(() => buildPuzzles(session.games), [session]);

  const list = useMemo(() => {
    if (focusGame != null && focusPly != null) return all.filter((p) => p.id === `${focusGame}:${focusPly}`);
    return all.filter(
      (p) => (difficulty === "All" || p.difficulty === difficulty) && (!category || p.category === category)
    );
  }, [all, difficulty, category, focusGame, focusPly]);

  const counts = useMemo(() => {
    const base = all.filter((p) => !category || p.category === category);
    return { All: base.length, ...Object.fromEntries(DIFFICULTIES.map((d) => [d, base.filter((p) => p.difficulty === d).length])) };
  }, [all, category]);

  const categories = useMemo(() => CATEGORY_ORDER.filter((c) => all.some((p) => p.category === c)), [all]);

  function setFilter(key, value) {
    const next = new URLSearchParams(params);
    next.delete("game");
    next.delete("ply");
    if (value && value !== "All") next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  const focused = focusGame != null && focusPly != null;
  // Re-mount the puzzle runner whenever the set of puzzles changes so its state starts clean.
  const setKey = `${focused ? "f" : "s"}|${difficulty}|${category}|${focusGame}|${focusPly}`;

  return (
    <div className="min-h-screen">
      <Nav />
      <main className="max-w-[90rem] mx-auto px-6 md:px-16 pt-8 md:pt-12 pb-20 flex flex-col gap-6">
        <div>
          <h1 className="text-[1.75rem] md:text-4xl font-extrabold tracking-tight">Practice your mistakes</h1>
          <p className="mt-1 text-sm text-text-secondary">
            Each puzzle is a position from one of your own games. Find the move you missed.
          </p>
        </div>

        {focused ? (
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <span className="text-text-secondary">Practicing one position from your game.</span>
            <Link to="/practice" className="font-semibold text-accent hover:text-accent-hover">
              Practice more puzzles
            </Link>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Difficulty">
              <span className="text-sm font-medium text-text-secondary mr-1">Difficulty</span>
              {["All", ...DIFFICULTIES].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setFilter("difficulty", d)}
                  aria-pressed={difficulty === d}
                  className={`px-4 py-2 rounded-full text-sm font-medium border ${
                    difficulty === d ? "bg-accent border-accent text-white" : "bg-surface border-border hover:border-border-strong"
                  }`}
                >
                  {d} ({counts[d]})
                </button>
              ))}
            </div>
            {difficulty !== "All" && <p className="text-sm text-text-secondary">{DIFFICULTY_INFO[difficulty]}</p>}

            <label className="flex items-center gap-3 text-sm font-medium text-text-secondary">
              Mistake type
              <select
                value={category}
                onChange={(e) => setFilter("category", e.target.value)}
                className="px-3 py-2 rounded-input border border-border bg-surface text-text-primary text-sm"
              >
                <option value="">All types</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {list.length === 0 ? (
          <div className="bg-surface border border-border rounded-card shadow-card p-6 text-sm text-text-secondary">
            No puzzles match this filter. Try another difficulty, or analyze more games to find more mistakes.
          </div>
        ) : (
          <PuzzleRunner key={setKey} puzzles={list} username={session.username} />
        )}
      </main>
    </div>
  );
}

function PuzzleRunner({ puzzles, username }) {
  const [index, setIndex] = useState(0);
  const [done, setDone] = useState(false);
  const puzzle = puzzles[index];

  if (done) {
    return (
      <div className="bg-surface border border-border rounded-card shadow-card p-6 flex flex-col gap-3">
        <p className="font-semibold">You've gone through all {puzzles.length} puzzles in this set.</p>
        <button
          type="button"
          onClick={() => {
            setIndex(0);
            setDone(false);
          }}
          className="btn-emerald-3d self-start px-5 py-2.5 rounded-input text-sm"
        >
          Start again
        </button>
      </div>
    );
  }

  return (
    <Puzzle
      key={puzzle.id}
      puzzle={puzzle}
      position={index + 1}
      total={puzzles.length}
      username={username}
      onNext={() => (index + 1 >= puzzles.length ? setDone(true) : setIndex(index + 1))}
    />
  );
}

function Puzzle({ puzzle, position, total, username, onNext }) {
  const orientation = puzzle.color === "w" ? "white" : "black";
  const [fen, setFen] = useState(puzzle.fenBefore);
  const [status, setStatus] = useState("ready"); // ready | checking | solved | alsoGood | wrong | revealed
  const [message, setMessage] = useState("");
  const [hint, setHint] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const finished = status === "solved" || status === "alsoGood" || status === "revealed";
  const canMove = status === "ready" || status === "wrong";

  function onPieceDrop({ sourceSquare, targetSquare }) {
    if (!canMove || !targetSquare) return false;

    const chess = new Chess(puzzle.fenBefore);
    let move;
    try {
      move = chess.move({ from: sourceSquare, to: targetSquare, promotion: "q" });
    } catch {
      return false; // illegal move: the piece snaps back
    }
    if (!move) return false;

    setHint(false);
    setFen(chess.fen());

    // Compare squares only, so a promotion piece never causes a false "wrong".
    if (move.from + move.to === puzzle.bestUci.slice(0, 4)) {
      setStatus("solved");
      setMessage(`Correct. ${puzzle.bestSan} is the engine's top move.`);
      return true;
    }

    setStatus("checking");
    setMessage("Checking your move with the engine...");
    checkAlternative(chess.fen(), move.san);
    return true;
  }

  async function checkAlternative(afterFen, san) {
    let loss = 1;
    let after = null;
    try {
      const r = await evaluatePosition(afterFen, 10);
      after = -scoreToCp(r.cp, r.mate); // the score is the opponent's view, so flip it
      loss = winningChances(puzzle.evalBefore) - winningChances(after);
    } catch {
      /* fall through and treat it as not the best move */
    }
    if (!alive.current) return;

    if (loss <= ACCEPTABLE_LOSS) {
      setStatus("alsoGood");
      setMessage(`${san} also works. The engine's top choice was ${puzzle.bestSan}.`);
    } else {
      setStatus("wrong");
      setFen(puzzle.fenBefore);
      setMessage(
        `${san} isn't it${after != null ? ` (the position becomes ${formatEval(after)} for you)` : ""}. Try again, or use a hint.`
      );
    }
  }

  function reveal() {
    setFen(puzzle.fenBefore);
    setStatus("revealed");
    setMessage(`The engine's move was ${puzzle.bestSan}.`);
  }

  const from = puzzle.bestUci.slice(0, 2);
  const squareStyles = hint && !finished ? { [from]: { background: "rgba(51, 184, 122, 0.55)" } } : {};
  const arrows =
    status === "revealed"
      ? [{ startSquare: from, endSquare: puzzle.bestUci.slice(2, 4), color: "#33B87A" }]
      : [];

  return (
    <div className="flex flex-col lg:flex-row items-start gap-8">
      <div className="w-full lg:w-[min(40rem,50%)] shrink-0 flex flex-col gap-4">
        <Board
          id="puzzle"
          fen={fen}
          orientation={orientation}
          arrows={arrows}
          squareStyles={squareStyles}
          allowDragging={canMove}
          playerColor={puzzle.color}
          onPieceDrop={onPieceDrop}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={finished || status === "checking"}
            onClick={() => setHint(true)}
            className="btn-secondary-3d px-4 py-2 rounded-input text-sm disabled:opacity-40 disabled:pointer-events-none"
          >
            Hint
          </button>
          <button
            type="button"
            disabled={finished || status === "checking"}
            onClick={reveal}
            className="btn-secondary-3d px-4 py-2 rounded-input text-sm disabled:opacity-40 disabled:pointer-events-none"
          >
            Show answer
          </button>
          <button
            type="button"
            onClick={onNext}
            className="btn-secondary-3d px-4 py-2 rounded-input text-sm"
          >
            {finished ? "Next puzzle →" : "Skip"}
          </button>
        </div>
      </div>

      <div className="flex-1 w-full flex flex-col gap-4">
        <div className="bg-surface border border-border rounded-card shadow-card p-5 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-sm text-text-secondary">
              Puzzle {position} of {total}
            </span>
            <Badge label={puzzle.severity} />
            <span className="text-xs font-medium px-2.5 py-1 rounded-full border border-border">{puzzle.difficulty}</span>
          </div>
          <h2 className="font-semibold text-lg">
            Find the best move for {orientation === "white" ? "White" : "Black"}
          </h2>
          <p className="text-sm text-text-secondary">
            This is move {puzzle.moveNumber} from your game against {puzzle.opponent}. Tap a piece to see its moves, then tap a square, or drag it.
          </p>

          {message && (
            <p
              role="status"
              className={`text-sm font-medium ${
                status === "solved" || status === "alsoGood" ? "text-success" : status === "wrong" ? "text-blunder" : "text-text-primary"
              }`}
            >
              {message}
            </p>
          )}
        </div>

        {finished && (
          <div className="bg-surface border border-border rounded-card shadow-card p-5 flex flex-col gap-3">
            <p className="text-sm leading-relaxed">
              <strong>What happened in your game:</strong> you played <strong>{puzzle.san}</strong> ({puzzle.category.toLowerCase()}).
              The engine preferred <strong>{puzzle.bestSan}</strong>, which kept your position at{" "}
              <strong>{formatEval(puzzle.evalBefore)}</strong> instead of <strong>{formatEval(puzzle.evalAfter)}</strong>.
            </p>
            {puzzle.bestLineSan.length > 0 && (
              <p className="text-xs text-text-secondary">Engine's line: {puzzle.bestLineSan.join(" ")}</p>
            )}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <Link
                to={`/game/${puzzle.gameId}?ply=${puzzle.ply}`}
                className="text-[0.8125rem] font-semibold text-accent hover:text-accent-hover"
              >
                See it in the full game
              </Link>
            </div>
            <Explainer
              label="Explain this mistake"
              request={{ kind: "move", ...aiFacts(puzzle) }}
              cacheKey={`move:${username}:${puzzle.url}:${puzzle.ply}`}
            />
          </div>
        )}
      </div>
    </div>
  );
}
