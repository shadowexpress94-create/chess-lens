import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import Nav from "../components/Nav";
import Badge from "../components/Badge";
import Explainer from "../components/Explainer";
import { loadSession } from "../lib/store";
import { TIPS, aiFacts, summarize } from "../lib/coaching";


export default function Dashboard() {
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
            <AnalyzeMore username={username} analyzedCount={totals.games} />
       </div>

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

// Lets a player come back after playing more games and analyze the new ones (or older ones not yet analyzed).
// Games already analyzed are reused, so only the extra ones take time.
function AnalyzeMore({ username, analyzedCount }) {
  const navigate = useNavigate();
  const [extra, setExtra] = useState("10");

  function go() {
    navigate("/analyzing", {
      state: { username, maxGames: extra === "all" ? Infinity : analyzedCount + Number(extra) },
    });
  }

  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <label className="flex items-center gap-2 text-sm text-text-secondary">
        Analyze
        <select
          value={extra}
          onChange={(e) => setExtra(e.target.value)}
          className="px-3 py-2 rounded-input border border-border bg-surface text-text-primary text-sm"
        >
          <option value="5">5 more</option>
          <option value="10">10 more</option>
          <option value="25">25 more</option>
          <option value="50">50 more</option>
          <option value="all">all new games</option>
        </select>
      </label>
      <button
        type="button"
        onClick={go}
        className="px-5 py-2.5 rounded-input bg-accent hover:bg-accent-hover text-white text-sm font-semibold"
      >
        Analyze more games
      </button>
    </div>
  );
}