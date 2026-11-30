import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { Chess } from "chess.js";
import Nav from "../components/Nav";
import Board from "../components/Board";
import Badge from "../components/Badge";
import EvalGraph from "../components/EvalGraph";
import Explainer from "../components/Explainer";
import { loadSession } from "../lib/store";
import { getLabGame } from "../lib/labGames";
import { aiFacts } from "../lib/coaching";
import { clamp, formatEval, replayGame } from "../lib/chessUtils";
import { CLASS_INFO, CLASS_ORDER, SEVERITY_OF, countClasses, displayClass } from "../lib/moveClasses";

export default function GameReview() {
  const { id } = useParams();
  const session = loadSession();
  const game = session?.games?.find((g) => String(g.id) === id);
  if (!game) return <Navigate to="/dashboard" replace />;
  return <Review key={game.id} game={game} username={session.username} />;
}

// A Theory Lab game saved by the "Analyse" button. Same page, but it comes from the lab store and links back to the lab.
export function LabGameReview() {
  const { id } = useParams();
  const game = getLabGame(id);
  if (!game) return <Navigate to="/theory-lab" replace />;
  return <Review key={game.id} game={game} username="lab" backTo="/theory-lab" backLabel="← Back to Theory Lab" />;
}

function Review({ game, username, backTo = "/dashboard", backLabel = "← Back to dashboard" }) {
  const [params] = useSearchParams();
  const replay = useMemo(() => replayGame(game.pgn), [game.pgn]);
  const total = replay.moves.length;

  const classes = game.classes || "";
  const colors = game.moveColors || replay.moves.map((m) => m.color).join("");
  const bookPlies = game.opening?.plies ?? 0;
  const labelAt = (ply) => (classes[ply - 1] ? displayClass(classes, ply - 1, bookPlies) : null);

  const [ply, setPly] = useState(clamp(parseInt(params.get("ply"), 10) || 0, 0, total));
  const [showBest, setShowBest] = useState(false);
  const listRef = useRef(null);

  const flaggedByPly = useMemo(() => new Map(game.flaggedMoves.map((m) => [m.ply, m])), [game]);
  const flaggedPlies = useMemo(() => game.flaggedMoves.map((m) => m.ply).sort((a, b) => a - b), [game]);
  const current = flaggedByPly.get(ply);

  // The engine's preferred move at the current position, as squares, for the green arrow.
  const best = useMemo(() => {
    if (ply === 0) return null;
    const san = game.bests?.[ply - 1];
    if (!san) return null;
    try {
      const m = new Chess(replay.fens[ply - 1]).move(san);
      return { san, from: m.from, to: m.to };
    } catch {
      return null;
    }
  }, [ply, game.bests, replay]);

  useEffect(() => setShowBest(false), [ply]);

  useEffect(() => {
    function onKey(e) {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
      if (e.key === "ArrowLeft") setPly((p) => Math.max(0, p - 1));
      else if (e.key === "ArrowRight") setPly((p) => Math.min(total, p + 1));
      else if (e.key === "Home") setPly(0);
      else if (e.key === "End") setPly(total);
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [total]);

  useEffect(() => {
    const box = listRef.current;
    const el = box?.querySelector(`[data-ply="${ply}"]`);
    if (!box || !el) return;
    const top = el.offsetTop - box.offsetTop;
    if (top < box.scrollTop || top + el.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = top - box.clientHeight / 2;
    }
  }, [ply]);

  const fen = showBest && best ? replay.fens[ply - 1] : replay.fens[ply];
  const lastMove = !showBest && ply > 0 ? replay.moves[ply - 1] : null;
  const highlight = { background: "rgba(255, 214, 0, 0.45)" };
  const squareStyles = lastMove ? { [lastMove.from]: highlight, [lastMove.to]: highlight } : {};
  const arrows = showBest && best ? [{ startSquare: best.from, endSquare: best.to, color: "#33B87A" }] : [];

  const prevMistake = [...flaggedPlies].reverse().find((p) => p < ply);
  const nextMistake = flaggedPlies.find((p) => p > ply);

  // Mark every inaccuracy, mistake and blunder from BOTH players on the graph.
  const marks = [];
  for (let i = 0; i < classes.length; i++) {
    const sev = SEVERITY_OF[classes[i]];
    if (sev) marks.push({ ply: i + 1, severity: sev });
  }

  const me = countClasses(classes, colors, game.userColor, bookPlies);
  const them = countClasses(classes, colors, game.userColor === "w" ? "b" : "w", bookPlies);

  const rows = [];
  for (let i = 0; i < total; i += 2) rows.push(i);

  const outcome = { win: "You won", loss: "You lost", draw: "Draw", unfinished: "Game not finished" }[game.outcome];
  const date = game.endTime ? new Date(game.endTime * 1000).toLocaleDateString() : "";

  return (
    <div className="min-h-screen">
      <Nav />
      <main className="max-w-[90rem] mx-auto px-6 md:px-16 pt-6 md:pt-10 pb-20 flex flex-col gap-6">
        <div>
          <Link to={backTo} className="text-sm font-medium text-text-secondary hover:text-text-primary">
            {backLabel}
          </Link>
          <h1 className="mt-3 text-2xl md:text-3xl font-extrabold tracking-tight">
            You ({game.userColor === "w" ? "White" : "Black"}) vs. {game.opponent}. {outcome}.
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            {date} · {game.timeClass} · {game.opening?.name ?? "Unknown opening"}
          </p>
        </div>

        <div className="flex flex-col lg:flex-row items-start gap-8">
          <div className="w-full lg:w-[min(40rem,50%)] shrink-0 flex flex-col gap-4">
            <Board fen={fen} orientation={game.userColor === "w" ? "white" : "black"} arrows={arrows} squareStyles={squareStyles} id="review" />

            <div className="flex flex-wrap gap-2">
              <ControlButton label="Start" onClick={() => setPly(0)} disabled={ply === 0} />
              <ControlButton label="← Prev" onClick={() => setPly((p) => Math.max(0, p - 1))} disabled={ply === 0} />
              <ControlButton label="Next →" onClick={() => setPly((p) => Math.min(total, p + 1))} disabled={ply === total} />
              <ControlButton label="End" onClick={() => setPly(total)} disabled={ply === total} />
            </div>
            <div className="flex flex-wrap gap-2">
              <ControlButton label="Previous mistake" onClick={() => setPly(prevMistake)} disabled={prevMistake == null} />
              <ControlButton label="Next mistake" onClick={() => setPly(nextMistake)} disabled={nextMistake == null} />
            </div>
            <p className="text-xs text-text-secondary">Tip: use the left and right arrow keys to step through the game.</p>

            <EvalGraph evals={game.evals} ply={ply} onSelect={setPly} marks={marks} />
          </div>

          <div className="flex-1 w-full flex flex-col gap-5">
            <SummaryTable game={game} me={me} them={them} />

            <MovePanel
              current={current}
              ply={ply}
              move={ply > 0 ? replay.moves[ply - 1] : null}
              label={labelAt(ply)}
              best={best}
              evals={game.evals}
              game={game}
              username={username}
              showBest={showBest}
              setShowBest={setShowBest}
            />

            <div className="bg-surface border border-border rounded-card shadow-card p-5">
              <h3 className="font-semibold text-base mb-3">All moves</h3>
              <div ref={listRef} className="relative max-h-[22.5rem] overflow-y-auto">
                {rows.map((i) => (
                  <div key={i} className="grid grid-cols-[2.5rem_1fr_1fr] items-center text-sm">
                    <span className="text-text-secondary pl-1">{i / 2 + 1}.</span>
                    <MoveCell ply={i + 1} move={replay.moves[i]} active={ply === i + 1} label={labelAt(i + 1)} setPly={setPly} />
                    {replay.moves[i + 1] ? (
                      <MoveCell ply={i + 2} move={replay.moves[i + 1]} active={ply === i + 2} label={labelAt(i + 2)} setPly={setPly} />
                    ) : (
                      <span />
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function SummaryTable({ game, me, them }) {
  return (
    <div className="bg-surface border border-border rounded-card shadow-card p-5">
      <div className="grid grid-cols-[1fr_5rem_5rem] items-center gap-y-1.5 text-sm">
        <span />
        <span className="text-right font-semibold">You</span>
        <span className="text-right font-semibold truncate pl-2">{game.lab ? (game.opponent.startsWith("Strategic") ? "Engine" : "Stockfish") : game.opponent}</span>

        <span className="text-text-secondary">Accuracy</span>
        <span className="text-right font-semibold">{game.accuracy}%</span>
        <span className="text-right font-semibold">{game.oppAccuracy != null ? `${game.oppAccuracy}%` : "-"}</span>

        {["K", ...CLASS_ORDER].map((c) => (
          <Row key={c} code={c} a={me[c]} b={them[c]} />
        ))}
      </div>
      <p className="mt-3 text-xs text-text-secondary leading-relaxed">
        Move labels use chess.com's published expected-points bands. Accuracy is an estimate built with Lichess's published method, so it
        will not match chess.com's number: theirs is proprietary and tends to be stricter.
      </p>
    </div>
  );
}

function Row({ code, a, b }) {
  const info = CLASS_INFO[code];
  return (
    <>
      <span className="flex items-center gap-2 text-text-secondary">
        <span className="w-2.5 h-2.5 rounded-full" style={{ background: info.hex }} />
        {info.label}
      </span>
      <span className="text-right">{a}</span>
      <span className="text-right">{b}</span>
    </>
  );
}

function MoveCell({ ply, move, active, label, setPly }) {
  const info = label ? CLASS_INFO[label] : null;
  return (
    <button
      type="button"
      data-ply={ply}
      onClick={() => setPly(ply)}
      className={`flex items-center justify-between gap-2 text-left px-2 py-1 rounded ${active ? "bg-accent text-white" : "hover:bg-surface-elevated"}`}
    >
      <span>{move.san}</span>
      {info && <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: info.hex }} title={info.label} />}
    </button>
  );
}

function ControlButton({ label, onClick, disabled }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="btn-secondary-3d px-4 py-2 rounded-input text-sm disabled:opacity-40 disabled:pointer-events-none"
    >
      {label}
    </button>
  );
}

function MovePanel({ current, ply, move, label, best, evals, game, username, showBest, setShowBest }) {
  if (ply === 0) {
    return (
      <div className="bg-surface border border-border rounded-card shadow-card p-5 text-sm text-text-secondary">
        Starting position. Step through every move with the buttons under the board, or click any move in the list. Each move has a coloured
        label from Best down to Blunder, for both players.
      </div>
    );
  }

  const moveNo = Math.ceil(ply / 2);
  const title = `${moveNo}${ply % 2 === 1 ? "." : "..."} ${move.san}`;
  const isMine = move.color === game.userColor;
  const info = label ? CLASS_INFO[label] : null;

  const sign = move.color === "w" ? 1 : -1;
  const before = sign * evals[ply - 1];
  const after = sign * evals[ply];
  const who = isMine ? "You" : game.opponent;
  const isBest = label === "B" || (best && best.san === move.san);

  // A flagged move of the user's has the full write-up (category, lines, practice, AI).
  if (current) {
    return (
      <div className="bg-surface border border-border rounded-card shadow-card p-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h3 className="font-semibold text-base">{title}</h3>
          <Badge label={current.severity} />
          <span className="text-sm text-text-secondary">{current.category}</span>
        </div>
        <p className="text-sm leading-relaxed">
          You played <strong>{current.san}</strong>. The engine preferred <strong>{current.bestSan}</strong>. Your position went from{" "}
          <strong>{formatEval(current.evalBefore)}</strong> to <strong>{formatEval(current.evalAfter)}</strong> for you.
        </p>
        {current.bestLineSan.length > 0 && <p className="text-xs text-text-secondary">Engine's line: {current.bestLineSan.join(" ")}</p>}
        {current.afterLineSan.length > 0 && (
          <p className="text-xs text-text-secondary">After your move it expects: {current.afterLineSan.join(" ")}</p>
        )}

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <button
            type="button"
            onClick={() => setShowBest((v) => !v)}
            className="text-[0.8125rem] font-semibold text-accent hover:text-accent-hover"
          >
            {showBest ? "Back to the game" : "Show the better move"}
          </button>
          {!game.lab && (
            <Link to={`/practice?game=${game.id}&ply=${current.ply}`} className="text-[0.8125rem] font-semibold text-accent hover:text-accent-hover">
              Practice this position
            </Link>
          )}
        </div>

        <Explainer
          label="Explain this mistake"
          request={{ kind: "move", ...aiFacts(current) }}
          cacheKey={`move:${username}:${game.url}:${current.ply}`}
        />
      </div>
    );
  }

  // Every other move: its label, the numbers, and what the engine would have played.
  return (
    <div className="bg-surface border border-border rounded-card shadow-card p-5 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <h3 className="font-semibold text-base">{title}</h3>
        {info && (
          <span className="text-[0.6875rem] font-semibold px-2.5 py-1 rounded-full text-white" style={{ background: info.hex }}>
            {info.label}
          </span>
        )}
        <span className="text-sm text-text-secondary">{isMine ? "Your move" : `${game.opponent}'s move`}</span>
      </div>
      <p className="text-sm leading-relaxed">
        {who === "You" ? "Your" : `${who}'s`} position went from <strong>{formatEval(before)}</strong> to <strong>{formatEval(after)}</strong>
        {isBest ? ", and this was the engine's top choice." : "."}
        {!isBest && best && (
          <>
            {" "}
            The engine preferred <strong>{best.san}</strong>.
          </>
        )}
      </p>
      {!isBest && best && (
        <button
          type="button"
          onClick={() => setShowBest((v) => !v)}
          className="self-start text-[0.8125rem] font-semibold text-accent hover:text-accent-hover"
        >
          {showBest ? "Back to the game" : "Show the engine's move"}
        </button>
      )}
    </div>
  );
}
