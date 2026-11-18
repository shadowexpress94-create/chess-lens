import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import Nav from "../components/Nav";
import Board from "../components/Board";
import Badge, { SEVERITY_HEX } from "../components/Badge";
import EvalGraph from "../components/EvalGraph";
import Explainer from "../components/Explainer";
import { loadSession } from "../lib/store";
import { aiFacts } from "../lib/coaching";
import { clamp, formatEval, replayGame } from "../lib/chessUtils";

export default function GameReview() {
  const { id } = useParams();
  const session = loadSession();
  const game = session?.games?.find((g) => String(g.id) === id);
  if (!game) return <Navigate to="/dashboard" replace />;
  return <Review key={game.id} game={game} username={session.username} />;
}

function Review({ game, username }) {
  const [params] = useSearchParams();
  const replay = useMemo(() => replayGame(game.pgn), [game.pgn]);
  const total = replay.moves.length;

  const [ply, setPly] = useState(clamp(parseInt(params.get("ply"), 10) || 0, 0, total));
  const [showBest, setShowBest] = useState(false);
  const listRef = useRef(null);

  const flaggedByPly = useMemo(() => new Map(game.flaggedMoves.map((m) => [m.ply, m])), [game]);
  const flaggedPlies = useMemo(() => game.flaggedMoves.map((m) => m.ply).sort((a, b) => a - b), [game]);
  const current = flaggedByPly.get(ply);

  // Moving to another move always goes back to showing the game as it was played.
  useEffect(() => setShowBest(false), [ply]);

  // Arrow keys step through the game.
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

  // Keep the current move visible inside the move list without scrolling the whole page.
  useEffect(() => {
    const box = listRef.current;
    const el = box?.querySelector(`[data-ply="${ply}"]`);
    if (!box || !el) return;
    const top = el.offsetTop - box.offsetTop;
    if (top < box.scrollTop || top + el.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = top - box.clientHeight / 2;
    }
  }, [ply]);

  const fen = showBest && current ? current.fenBefore : replay.fens[ply];
  const lastMove = !showBest && ply > 0 ? replay.moves[ply - 1] : null;
  const highlight = { background: "rgba(255, 214, 0, 0.45)" };
  const squareStyles = lastMove ? { [lastMove.from]: highlight, [lastMove.to]: highlight } : {};
  const arrows =
    showBest && current
      ? [{ startSquare: current.bestUci.slice(0, 2), endSquare: current.bestUci.slice(2, 4), color: "#33B87A" }]
      : [];

  const prevMistake = [...flaggedPlies].reverse().find((p) => p < ply);
  const nextMistake = flaggedPlies.find((p) => p > ply);

  const counts = { Blunder: 0, Mistake: 0, Inaccuracy: 0 };
  game.flaggedMoves.forEach((m) => counts[m.severity]++);

  const rows = [];
  for (let i = 0; i < total; i += 2) rows.push(i);

  const outcome = { win: "You won", loss: "You lost", draw: "Draw" }[game.outcome];
  const date = game.endTime ? new Date(game.endTime * 1000).toLocaleDateString() : "";

  return (
    <div className="min-h-screen">
      <Nav />
      <main className="max-w-[1440px] mx-auto px-6 md:px-16 pt-6 md:pt-10 pb-20 flex flex-col gap-6">
        <div>
          <Link to="/dashboard" className="text-sm font-medium text-text-secondary hover:text-text-primary">
            ← Back to dashboard
          </Link>
          <h1 className="mt-3 text-2xl font-bold">
            You ({game.userColor === "w" ? "White" : "Black"}) vs. {game.opponent}. {outcome}.
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            {date} · {game.timeClass} · {game.opening?.name ?? "Unknown opening"} · Accuracy {game.accuracy}%
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {counts.Blunder > 0 && <Badge label="Blunder" count={counts.Blunder} />}
            {counts.Mistake > 0 && <Badge label="Mistake" count={counts.Mistake} />}
            {counts.Inaccuracy > 0 && <Badge label="Inaccuracy" count={counts.Inaccuracy} />}
            {game.flaggedMoves.length === 0 && <span className="text-sm text-success font-medium">No mistakes flagged</span>}
          </div>
        </div>

        <div className="flex flex-col lg:flex-row items-start gap-8">
          <div className="w-full lg:w-[560px] shrink-0 flex flex-col gap-4">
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

            <EvalGraph
              evals={game.evals}
              ply={ply}
              onSelect={setPly}
              marks={game.flaggedMoves.map((m) => ({ ply: m.ply, severity: m.severity }))}
            />
          </div>

          <div className="flex-1 w-full flex flex-col gap-5">
            <MovePanel
              current={current}
              ply={ply}
              move={ply > 0 ? replay.moves[ply - 1] : null}
              game={game}
              username={username}
              showBest={showBest}
              setShowBest={setShowBest}
            />

            <div className="bg-surface border border-border rounded-card p-5">
              <h3 className="font-semibold text-base mb-3">Move list</h3>
              <div ref={listRef} className="relative max-h-[360px] overflow-y-auto">
                {rows.map((i) => (
                  <div key={i} className="grid grid-cols-[2.5rem_1fr_1fr] items-center text-sm">
                    <span className="text-text-secondary pl-1">{i / 2 + 1}.</span>
                    <MoveCell ply={i + 1} move={replay.moves[i]} active={ply === i + 1} flag={flaggedByPly.get(i + 1)} setPly={setPly} />
                    {replay.moves[i + 1] ? (
                      <MoveCell ply={i + 2} move={replay.moves[i + 1]} active={ply === i + 2} flag={flaggedByPly.get(i + 2)} setPly={setPly} />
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

function MoveCell({ ply, move, active, flag, setPly }) {
  return (
    <button
      type="button"
      data-ply={ply}
      onClick={() => setPly(ply)}
      className={`flex items-center justify-between gap-2 text-left px-2 py-1 rounded ${active ? "bg-accent text-white" : "hover:bg-background"}`}
    >
      <span>{move.san}</span>
      {flag && <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: SEVERITY_HEX[flag.severity] }} title={flag.severity} />}
    </button>
  );
}

function ControlButton({ label, onClick, disabled }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="px-4 py-2 rounded-input border border-border bg-surface text-sm font-medium hover:bg-background disabled:opacity-40 disabled:hover:bg-surface"
    >
      {label}
    </button>
  );
}

function MovePanel({ current, ply, move, game, username, showBest, setShowBest }) {
  if (ply === 0) {
    return (
      <div className="bg-surface border border-border rounded-card p-5 text-sm text-text-secondary">
        Starting position. Step forward with the buttons below the board or click a move in the list.
        {game.flaggedMoves.length > 0 && " Coloured dots mark your mistakes."}
      </div>
    );
  }

  const moveNo = Math.ceil(ply / 2);
  const label = `${moveNo}${ply % 2 === 1 ? "." : "..."} ${move.san}`;
  const isMine = move.color === game.userColor;

  if (!current) {
    return (
      <div className="bg-surface border border-border rounded-card p-5">
        <p className="text-sm font-medium">{label}</p>
        <p className="mt-1 text-sm text-text-secondary">
          {isMine ? "No mistake flagged on this move." : `${game.opponent}'s move. Only your own moves are checked.`}
        </p>
      </div>
    );
  }

  return (
    <div className="bg-surface border border-border rounded-card p-5 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <h3 className="font-semibold text-base">{label}</h3>
        <Badge label={current.severity} />
        <span className="text-sm text-text-secondary">{current.category}</span>
      </div>
      <p className="text-sm leading-relaxed">
        You played <strong>{current.san}</strong>. The engine preferred <strong>{current.bestSan}</strong>. Your position
        went from <strong>{formatEval(current.evalBefore)}</strong> to <strong>{formatEval(current.evalAfter)}</strong> for
        you.
      </p>
      {current.bestLineSan.length > 0 && (
        <p className="text-xs text-text-secondary">Engine's line: {current.bestLineSan.join(" ")}</p>
      )}
      {current.afterLineSan.length > 0 && (
        <p className="text-xs text-text-secondary">After your move it expects: {current.afterLineSan.join(" ")}</p>
      )}

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <button
          type="button"
          onClick={() => setShowBest((v) => !v)}
          className="text-[13px] font-semibold text-accent hover:text-accent-hover"
        >
          {showBest ? "Back to the game" : "Show the better move"}
        </button>
        <Link
          to={`/practice?game=${game.id}&ply=${current.ply}`}
          className="text-[13px] font-semibold text-accent hover:text-accent-hover"
        >
          Practice this position
        </Link>
      </div>

      <Explainer
        label="Explain this mistake"
        request={{ kind: "move", ...aiFacts(current) }}
        cacheKey={`move:${username}:${game.url}:${current.ply}`}
      />
    </div>
  );
}
