import { useState } from "react";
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

  return (
    <div className="min-h-screen">
      <Nav />
      <main className="max-w-[1440px] mx-auto px-6 md:px-16 pt-8 md:pt-12 pb-20 flex flex-col gap-10">
        <div>
          <h1 className="text-[28px] font-bold">Your recurring mistakes</h1>
          <p className="mt-1 text-sm text-text-secondary">
            Based on {totals.games} game{totals.games === 1 ? "" : "s"} as {username} on chess.com. Only your own moves
            are counted.
          </p>
        </div>

        <BackgroundStatus username={username} loaded={games.length} />

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <StatCard label="Games analyzed" value={totals.games} sub={`${totals.wins}W ${totals.draws}D ${totals.losses}L`} />
          <StatCard label="Your blunders" value={totals.blunders} color="text-blunder" />
          <StatCard label="Your mistakes" value={totals.mistakes} color="text-mistake" />
          <StatCard label="Average accuracy" value={`${avgAccuracy}%`} />
        </div>

        <section>
          <h2 className="text-lg font-semibold">Ranked by how often it costs you</h2>
          <p className="mt-1 mb-4 text-sm text-text-secondary">
            Ranked by blunders and mistakes. Inaccuracies are shown but count less.
          </p>

          {ranked.length === 0 ? (
            <p className="text-sm text-text-secondary">No mistakes flagged. Clean games!</p>
          ) : (
            <div className="flex flex-col gap-3">
              {ranked.map((m, i) => (
                <MistakeCard key={m.category} rank={i + 1} item={m} username={username} />
              ))}
            </div>
          )}
        </section>

        <section>
          <h2 className="text-lg font-semibold">Review game by game</h2>
          <p className="mt-1 mb-4 text-sm text-text-secondary">
            Open any game to step through it move by move and see exactly where you went wrong.
          </p>
          <div className="bg-surface border border-border rounded-card overflow-hidden">
            {sortedGames.map((g) => (
              <GameRow key={g.id} game={g} />
            ))}
          </div>
        </section>

        <div className="flex flex-wrap gap-3">
          <Link
            to="/practice"
            className="px-6 py-3 rounded-input bg-accent hover:bg-accent-hover text-white text-sm font-semibold transition-colors"
          >
            Practice your mistakes
          </Link>
          <Link
            to="/openings"
            className="px-6 py-3 rounded-input border border-border bg-surface hover:bg-background text-sm font-semibold transition-colors"
          >
            See openings that fit your style
          </Link>
        </div>
      </main>
    </div>
  );
}

function MistakeCard({ rank, item, username }) {
  const examples = collectExamples(item);
  return (
    <div className="bg-surface border border-border rounded-card p-5 md:p-6 flex items-start gap-4 md:gap-5">
      <span className="text-xl font-bold text-text-secondary w-8 shrink-0">#{rank}</span>
      <div className="flex-1 flex flex-col gap-2">
        <h3 className="font-semibold text-base">{item.category}</h3>
        <div className="flex flex-wrap gap-2">
          {item.blunders > 0 && <Badge label="Blunder" count={item.blunders} />}
          {item.mistakes > 0 && <Badge label="Mistake" count={item.mistakes} />}
          {item.inaccuracies > 0 && <Badge label="Inaccuracy" count={item.inaccuracies} />}
        </div>
        <p className="text-sm text-text-secondary leading-relaxed max-w-[80ch]">{TIPS[item.category]}</p>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 mt-1">
          <Link
            to={`/game/${item.worst.gameId}?ply=${item.worst.ply}`}
            className="text-[13px] font-semibold text-accent hover:text-accent-hover"
          >
            See an example game
          </Link>
          <Link
            to={`/practice?category=${encodeURIComponent(item.category)}`}
            className="text-[13px] font-semibold text-accent hover:text-accent-hover"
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
      className="flex items-center gap-4 px-5 py-3.5 border-b border-border last:border-b-0 hover:bg-background"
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
      <span className="text-sm font-semibold w-14 text-right">{game.accuracy}%</span>
    </Link>
  );
}

function StatCard({ label, value, sub, color = "text-text-primary" }) {
  return (
    <div className="bg-surface border border-border rounded-card p-5 flex flex-col gap-1.5">
      <span className={`text-[26px] font-bold ${color}`}>{value}</span>
      <span className="text-[13px] font-medium text-text-secondary">{label}</span>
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
      <div className="bg-surface border border-border rounded-card p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4 text-sm">
          <span className="font-medium">
            Still analyzing in the background: {job.processed} of {job.total} games
            {minutes ? ` · about ${minutes} min left` : ""}
          </span>
          <button onClick={stopAnalysis} className="text-[13px] font-semibold text-text-secondary hover:text-text-primary shrink-0">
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
          className="px-4 py-2 rounded-input border border-border bg-surface hover:bg-background text-[13px] font-semibold transition-colors"
        >
          Analyze more games
        </button>
        {open &&
          [10, 25, 50, 100].map((n) => (
            <button
              key={n}
              onClick={() => more(n)}
              className="px-3 py-2 rounded-input bg-accent hover:bg-accent-hover text-white text-[13px] font-semibold"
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
