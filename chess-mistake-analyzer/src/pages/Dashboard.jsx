import { useMemo, useState } from "react";
import { Chess } from "chess.js";
import Board from "../components/Board";
import { Link, Navigate } from "react-router-dom";
import { isBusy, startAnalysis, stopAnalysis, useJob } from "../lib/analysisJob";
import Nav from "../components/Nav";
import Badge from "../components/Badge";
import Explainer from "../components/Explainer";
import { loadSession } from "../lib/store";
import { TIPS, aiFacts, summarize } from "../lib/coaching";

export default function Dashboard() {
  useJob((s) => s.games); // re-render each time another game finishes in the background
  const session = loadSession();
  if (!session?.games?.length) return <Navigate to="/" replace />;

  const { username, games } = session;
  const { totals, avgAccuracy, ranked } = summarize(games);
  const sortedGames = [...games].sort((a, b) => (b.endTime ?? 0) - (a.endTime ?? 0));

  const n = totals.games || 1;
  const decided = totals.wins + totals.draws + totals.losses || 1;

  return (
    <div className="min-h-screen">
      <Nav />
      <main className="max-w-[90rem] mx-auto px-4 sm:px-6 md:px-16 pt-8 md:pt-12 pb-20 flex flex-col gap-10 view-animate">
        <div>
          <h1 className="text-[1.75rem] md:text-4xl font-extrabold tracking-tight">
            Your <span className="keyword-accent">recurring</span> mistakes
          </h1>
          <p className="mt-2 text-sm text-text-secondary">
            Based on {totals.games} game{totals.games === 1 ? "" : "s"} as {username} on chess.com. Only your own moves
            are counted.
          </p>
        </div>

        <BackgroundStatus username={username} loaded={games.length} />

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-surface border border-border rounded-card shadow-card p-5 flex flex-col gap-2 rise">
            <span className="text-[0.8125rem] font-semibold text-text-secondary">Games analysed</span>
            <span className="text-[1.875rem] leading-none font-extrabold font-mono">{totals.games}</span>
            <div className="flex h-2 rounded-full overflow-hidden bg-border mt-1" aria-hidden="true">
              <div className="bg-success" style={{ width: `${(totals.wins / decided) * 100}%` }} />
              <div className="bg-text-secondary/40" style={{ width: `${(totals.draws / decided) * 100}%` }} />
              <div className="bg-blunder" style={{ width: `${(totals.losses / decided) * 100}%` }} />
            </div>
            <span className="text-xs text-text-secondary">
              {totals.wins}W · {totals.draws}D · {totals.losses}L
            </span>
          </div>
          <StatCard label="Your blunders" value={totals.blunders} color="text-blunder" sub={`${(totals.blunders / n).toFixed(1)} per game`} delay=".05s" />
          <StatCard label="Your mistakes" value={totals.mistakes} color="text-mistake" sub={`${(totals.mistakes / n).toFixed(1)} per game`} delay=".1s" />
          <div className="bg-surface border border-border rounded-card shadow-card p-5 flex items-center justify-between gap-3 rise" style={{ "--d": ".15s" }}>
            <div className="flex flex-col gap-2">
              <span className="text-[0.8125rem] font-semibold text-text-secondary">Average accuracy</span>
              <span className="text-[1.875rem] leading-none font-extrabold font-mono">{avgAccuracy}%</span>
            </div>
            <AccuracyRing value={avgAccuracy} />
          </div>
        </div>

        <section>
          <h2 className="text-xl font-bold">Ranked by how often it costs you</h2>
          <p className="mt-1 mb-5 text-sm text-text-secondary">
            Ranked by blunders and mistakes. Inaccuracies are shown but count less.
          </p>

          {ranked.length === 0 ? (
            <p className="text-sm text-text-secondary">No mistakes flagged. Clean games!</p>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
              {ranked.map((m, i) => (
                <MistakeCard key={m.category} rank={i + 1} item={m} username={username} />
              ))}
            </div>
          )}
        </section>

        <div className="flex flex-wrap gap-3">
          <Link to="/practice" className="btn-emerald-3d px-6 py-3 rounded-input text-sm">
            Practice your mistakes
          </Link>
          <Link to="/openings" className="btn-secondary-3d px-6 py-3 rounded-input text-sm">
            See openings that fit your style
          </Link>
        </div>

        <section>
          <h2 className="text-xl font-bold">Games analysed</h2>
          <p className="mt-1 mb-4 text-sm text-text-secondary">
            Open any game to step through it move by move and see exactly where you went wrong.
          </p>
          <div className="bg-surface border border-border rounded-card shadow-card overflow-hidden">
            {sortedGames.map((g) => (
              <GameRow key={g.id} game={g} />
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

function AccuracyRing({ value }) {
  const r = 24;
  const c = 2 * Math.PI * r;
  return (
    <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true" className="shrink-0 -rotate-90">
      <circle cx="32" cy="32" r={r} fill="none" stroke="rgb(var(--border))" strokeWidth="6" />
      <circle
        cx="32" cy="32" r={r} fill="none" stroke="rgb(var(--accent))" strokeWidth="6" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(100, value) / 100)}
        style={{ transition: "stroke-dashoffset .8s cubic-bezier(.2,.8,.2,1)" }}
      />
    </svg>
  );
}

function MistakeCard({ rank, item, username }) {
  const examples = collectExamples(item);
  const w = item.worst;
  const [view, setView] = useState("best");

  const arrows = useMemo(() => {
    try {
      const played = new Chess(w.fenBefore).move(w.san);
      const best = w.bestUci;
      const mk = (from, to, color) => ({ startSquare: from, endSquare: to, color });
      if (view === "played" && played) return [mk(played.from, played.to, "#E84D4D")];
      if (view === "best" && best) return [mk(best.slice(0, 2), best.slice(2, 4), "#29B373")];
    } catch {
      /* position can't be rebuilt: show the board without an arrow */
    }
    return [];
  }, [w, view]);

  return (
    <div className="bg-surface border border-border rounded-card shadow-card card-hover p-5 md:p-6 flex flex-col sm:flex-row gap-5 rise">
      <div className="sm:w-[12.5rem] shrink-0 flex flex-col gap-2">
        <Board
          id={`mini-${rank}`}
          fen={w.fenBefore}
          orientation={w.color === "w" ? "white" : "black"}
          arrows={arrows}
          maxWidth={200}
          showNotation={false}
        />
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-surface-elevated border border-border text-[0.6875rem] font-bold">
          {[["played", "Your move"], ["best", "Engine best"]].map(([k, label]) => (
            <button
              key={k}
              onClick={() => setView(k)}
              className={`py-1 rounded-md transition-colors ${
                view === k ? "bg-surface text-text-primary shadow-sm" : "text-text-secondary hover:text-text-primary"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-[0.6875rem] text-text-secondary text-center font-mono">
          {view === "played" ? w.san : w.bestSan || "-"}
        </p>
      </div>

      <div className="flex-1 flex flex-col gap-2 min-w-0">
        <div className="flex items-center gap-2.5">
          <span className="w-7 h-7 rounded-lg bg-accent-soft text-accent text-xs font-extrabold flex items-center justify-center font-mono">
            {rank}
          </span>
          <h3 className="font-bold text-base">{item.category}</h3>
        </div>
        <div className="flex flex-wrap gap-2">
          {item.blunders > 0 && <Badge label="Blunder" count={item.blunders} />}
          {item.mistakes > 0 && <Badge label="Mistake" count={item.mistakes} />}
          {item.inaccuracies > 0 && <Badge label="Inaccuracy" count={item.inaccuracies} />}
        </div>
        <p className="text-sm text-text-secondary leading-relaxed">{TIPS[item.category]}</p>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-1">
          <Link to={`/game/${w.gameId}?ply=${w.ply}`} className="text-[0.8125rem] font-semibold text-accent hover:text-accent-hover">
            See an example game
          </Link>
          <Link
            to={`/practice?category=${encodeURIComponent(item.category)}`}
            className="text-[0.8125rem] font-semibold text-accent hover:text-accent-hover"
          >
            Practice puzzles
          </Link>
        </div>

        <Explainer
          request={{ kind: "category", category: item.category, occurrences: item.count, examples }}
          cacheKey={`cat:${username}:${item.category}:${item.count}`}
        />
      </div>
    </div>
  );
}

// The three costliest examples of this mistake give the AI real positions to talk about.
function collectExamples(item) {
  return [...item.examples].sort((a, b) => b.loss - a.loss).slice(0, 3).map(aiFacts);
}

function GameRow({ game }) {
  const serious = game.flaggedMoves.filter((m) => m.severity !== "Inaccuracy").length;
  const date = game.endTime ? new Date(game.endTime * 1000).toLocaleDateString() : "";
  const outcomeStyle = { win: "text-success", loss: "text-blunder", draw: "text-text-secondary" }[game.outcome];
  const outcomeLabel = { win: "Won", loss: "Lost", draw: "Draw" }[game.outcome];

  return (
    <Link
      to={`/game/${game.id}`}
      className="flex items-center gap-4 px-5 py-3.5 border-b border-border last:border-b-0 hover:bg-surface-elevated transition-colors"
    >
      <span className={`w-12 text-sm font-semibold ${outcomeStyle}`}>{outcomeLabel}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-medium truncate">
          vs. {game.opponent} ({game.userColor === "w" ? "White" : "Black"})
        </span>
        <span className="block text-xs text-text-secondary truncate">
          {date} · {game.timeClass} · {game.opening?.name ?? "Unknown opening"}
        </span>
      </span>
      <span className="hidden sm:block text-sm text-text-secondary w-28 text-right">
        {serious} serious {serious === 1 ? "error" : "errors"}
      </span>
      <span className="text-sm font-bold font-mono w-14 text-right">{game.accuracy}%</span>
    </Link>
  );
}

function StatCard({ label, value, sub, color = "text-text-primary", delay = "0s" }) {
  return (
    <div className="bg-surface border border-border rounded-card shadow-card p-5 flex flex-col gap-2 rise" style={{ "--d": delay }}>
      <span className="text-[0.8125rem] font-semibold text-text-secondary">{label}</span>
      <span className={`text-[1.875rem] leading-none font-extrabold font-mono ${color}`}>{value}</span>
      {sub && <span className="text-xs text-text-secondary">{sub}</span>}
    </div>
  );
}

// Shows live progress while the rest of the games analyse, and the "Analyze more games" buttons once idle.
function BackgroundStatus({ username, loaded }) {
  const job = useJob();
  const busy = isBusy(job);
  const [open, setOpen] = useState(false);
  const mine = job.username.toLowerCase() === username.toLowerCase();

  if (busy && mine) {
    const pct = job.total ? Math.round(((job.processed + job.partial) / job.total) * 100) : 0;
    const minutes = job.etaSeconds != null ? Math.max(1, Math.round(job.etaSeconds / 60)) : null;
    return (
      <div className="bg-surface border border-border rounded-card shadow-card p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4 text-sm">
          <span className="font-medium">
            Still analyzing in the background: {job.processed} of {job.total} games
            {minutes ? ` · about ${minutes} min left` : ""}
          </span>
          <button onClick={stopAnalysis} className="text-[0.8125rem] font-semibold text-text-secondary hover:text-text-primary shrink-0">
            Stop
          </button>
        </div>
        <div className="h-2 bg-border rounded-full overflow-hidden">
          <div className="h-full bg-accent rounded-full transition-all duration-300" style={{ width: `${pct}%` }} />
        </div>
        <p className="text-xs text-text-secondary">
          Your stats update as games finish. Keep this tab open until it's done.
        </p>
        {job.saveFailed && <SaveWarning />}
      </div>
    );
  }

  const more = (n) => {
    setOpen(false);
    startAnalysis({ username, maxGames: loaded + n });
  };

  return (
    <div className="flex flex-col gap-2">
      {mine && job.status === "error" && <p className="text-sm text-blunder">{job.error}</p>}
      {mine && job.saveFailed && <SaveWarning />}
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={() => setOpen((o) => !o)}
          className="btn-secondary-3d px-4 py-2 rounded-input text-[0.8125rem]"
        >
          Analyze more games
        </button>
        {open &&
          [10, 25, 50, 100].map((n) => (
            <button
              key={n}
              onClick={() => more(n)}
              className="btn-emerald-3d px-3 py-2 rounded-input text-[0.8125rem]"
            >
              +{n}
            </button>
          ))}
      </div>
    </div>
  );
}

function SaveWarning() {
  return (
    <p className="text-xs text-mistake">
      Too many games to save in your browser, so these results will be lost if you refresh. Analyze fewer games to keep them.
    </p>
  );
}
