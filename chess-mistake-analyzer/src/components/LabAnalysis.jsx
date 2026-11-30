import { Link } from "react-router-dom";
import { countClasses } from "../lib/moveClasses";

// The "analyse this game" card under the Theory Lab board.
// phase: idle | running | done | error
export default function LabAnalysis({ phase, progress, record, error, onAnalyse, over }) {
  const bookPlies = record?.opening?.plies ?? 0;
  const me = record && countClasses(record.classes, record.moveColors, record.userColor, bookPlies);
  const them = record && countClasses(record.classes, record.moveColors, record.userColor === "w" ? "b" : "w", bookPlies);
  const pct = Math.round(Math.min(1, Math.max(0, progress || 0)) * 100);

  return (
    <section className="bg-surface border border-border rounded-card shadow-card p-5 flex flex-col gap-3">
      <h3 className="font-bold text-base">{over ? "Game over: analyse it" : "Analyse this game"}</h3>

      {phase === "idle" && (
        <>
          <p className="text-sm text-text-secondary">
            Stockfish checks every move for both sides, labels them Best to Blunder, and shows where the game turned.
          </p>
          <button type="button" onClick={onAnalyse} className="btn-emerald-3d self-start px-5 py-2.5 rounded-input text-sm">
            Analyse game
          </button>
        </>
      )}

      {phase === "running" && (
        <div className="flex flex-col gap-2" role="status">
          <div className="h-2.5 rounded-full bg-border overflow-hidden">
            <div className="h-full bg-accent rounded-full transition-all duration-300 shimmer" style={{ width: `${Math.max(4, pct)}%` }} />
          </div>
          <p className="text-xs text-text-secondary">Analysing with Stockfish... {pct}%</p>
        </div>
      )}

      {phase === "error" && (
        <>
          <p className="text-sm text-blunder">{error || "The analysis failed. Try again."}</p>
          <button type="button" onClick={onAnalyse} className="btn-secondary-3d self-start px-4 py-2 rounded-input text-sm">
            Try again
          </button>
        </>
      )}

      {phase === "done" && record && (
        <>
          <div className="grid grid-cols-[1fr_5rem_5rem] items-center gap-y-1.5 text-sm">
            <span />
            <span className="text-right font-semibold whitespace-nowrap">You</span>
            <span className="text-right font-semibold whitespace-nowrap">{record.opponent.startsWith("Strategic") ? "Engine" : "Stockfish"}</span>
            <span className="text-text-secondary">Accuracy</span>
            <span className="text-right font-semibold">{record.accuracy}%</span>
            <span className="text-right font-semibold">{record.oppAccuracy}%</span>
            {[["X", "Blunders"], ["M", "Mistakes"], ["I", "Inaccuracies"]].map(([k, label]) => (
              <Row key={k} label={label} a={me[k]} b={them[k]} />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Link to={`/lab/review/${record.id}`} className="btn-emerald-3d px-5 py-2.5 rounded-input text-sm">
              Open full review
            </Link>
            <span className="text-xs text-text-secondary">Saved on this device (last 30 games).</span>
          </div>
        </>
      )}
    </section>
  );
}

function Row({ label, a, b }) {
  return (
    <>
      <span className="text-text-secondary">{label}</span>
      <span className="text-right">{a}</span>
      <span className="text-right">{b}</span>
    </>
  );
}
