import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Nav from "../components/Nav";
import { loadSession } from "../lib/store";
import {
  SUGGESTIONS,
  computeStyle,
  findByName,
  loadOpenings,
  searchOpenings,
  summarizeOpenings,
} from "../lib/openings";

export default function Openings() {
  const session = loadSession();
  const games = session?.games ?? [];
  const [db, setDb] = useState(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let live = true;
    loadOpenings().then((d) => live && setDb(d));
    return () => {
      live = false;
    };
  }, []);

  const stats = useMemo(() => (db ? summarizeOpenings(games, db) : null), [db, games]);
  const style = useMemo(() => computeStyle(games), [games]);
  const styleKey = style?.key ?? "balanced";
  const results = useMemo(() => (db ? searchOpenings(db, query) : []), [db, query]);

  return (
    <div className="min-h-screen">
      <Nav />
      <main className="max-w-[90rem] mx-auto px-6 md:px-16 pt-8 md:pt-12 pb-20 flex flex-col gap-10">
        <div>
          <h1 className="text-[1.75rem] md:text-4xl font-extrabold tracking-tight">Openings</h1>
          <p className="mt-1 text-sm text-text-secondary">
            {games.length
              ? "How your openings are doing, and ones that may suit how you play."
              : "Analyze some games to see how your own openings are doing. You can still browse and learn any opening below."}
          </p>
        </div>

        {games.length > 0 && stats && (
          <section className="flex flex-col gap-4">
            <h2 className="text-lg font-semibold">Your openings</h2>
            <div className="grid md:grid-cols-2 gap-5">
              <OpeningList title="As White" rows={stats.w} />
              <OpeningList title="As Black" rows={stats.b} />
            </div>
          </section>
        )}

        <section className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold">Suggested for your style</h2>
          {style ? (
            <p className="text-sm text-text-secondary max-w-[80ch]">
              <strong className="text-text-primary">{style.label}.</strong> In your {style.games} games you captured on{" "}
              {style.captureRate}% of your moves and games lasted about {style.avgMoves} moves. This is a rough estimate
              from limited data, so treat it as a starting point.
            </p>
          ) : (
            <p className="text-sm text-text-secondary">Showing balanced all-round choices until we have your games to go on.</p>
          )}

          {db && (
            <div className="grid md:grid-cols-2 gap-6">
              {["w", "b"].map((side) => (
                <div key={side} className="flex flex-col gap-3">
                  <h3 className="text-sm font-semibold text-text-secondary">{side === "w" ? "As White" : "As Black"}</h3>
                  {SUGGESTIONS[styleKey][side].map((s) => {
                    const entry = findByName(db, s.name);
                    if (!entry) return null;
                    return (
                      <div key={s.name} className="bg-surface border border-border rounded-card shadow-card p-5 flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-3">
                          <h4 className="font-semibold text-[1.0625rem]">{s.name}</h4>
                          <span className="text-xs text-text-secondary">{entry.eco}</span>
                        </div>
                        <p className="text-sm text-text-secondary leading-relaxed">{s.why}</p>
                        <Link
                          to={`/openings/${entry.slug}`}
                          className="self-start text-[0.8125rem] font-semibold text-accent hover:text-accent-hover"
                        >
                          Learn this opening
                        </Link>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold">Browse every opening</h2>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name or ECO code, e.g. Sicilian or B90"
            aria-label="Search openings"
            className="w-full max-w-[32.5rem] px-4 py-3 rounded-input border border-border bg-surface text-sm placeholder:text-text-secondary focus:outline-none focus:ring-2 focus:ring-accent"
          />
          {query.trim() && (
            <div className="bg-surface border border-border rounded-card shadow-card overflow-hidden max-w-[45rem]">
              {results.length === 0 && <p className="p-4 text-sm text-text-secondary">No openings match that search.</p>}
              {results.map((e) => (
                <Link
                  key={e.slug + e.moves.length}
                  to={`/openings/${e.slug}`}
                  className="flex items-center justify-between gap-4 px-4 py-3 border-b border-border last:border-b-0 hover:bg-surface-elevated text-sm"
                >
                  <span className="font-medium">{e.name}</span>
                  <span className="text-text-secondary shrink-0">{e.eco}</span>
                </Link>
              ))}
            </div>
          )}
          <p className="text-xs text-text-secondary">Opening names and lines from the open Lichess chess-openings dataset (CC0).</p>
        </section>
      </main>
    </div>
  );
}

function OpeningList({ title, rows }) {
  return (
    <div className="bg-surface border border-border rounded-card shadow-card p-5 flex flex-col gap-3">
      <h3 className="font-semibold">{title}</h3>
      {rows.length === 0 && <p className="text-sm text-text-secondary">No games as this colour yet.</p>}
      {rows.slice(0, 5).map((r) => (
        <div key={r.family} className="flex items-center justify-between gap-3 text-sm">
          <div className="min-w-0">
            <p className="font-medium truncate">{r.family}</p>
            <p className="text-xs text-text-secondary">
              {r.games} game{r.games === 1 ? "" : "s"} · {r.wins}W {r.draws}D {r.losses}L · {r.winRate}% score
              {r.games >= 3 && r.winRate < 40 ? " · needs work" : ""}
            </p>
          </div>
          <Link to={`/openings/${r.slug}`} className="shrink-0 text-[0.8125rem] font-semibold text-accent hover:text-accent-hover">
            Learn
          </Link>
        </div>
      ))}
    </div>
  );
}
