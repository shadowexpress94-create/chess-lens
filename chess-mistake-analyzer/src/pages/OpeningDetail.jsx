import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Chess } from "chess.js";
import Nav from "../components/Nav";
import Board from "../components/Board";
import Explainer from "../components/Explainer";
import { loadSession } from "../lib/store";
import { findBySlug, loadOpenings, summarizeOpenings } from "../lib/openings";

export default function OpeningDetail() {
  const { slug } = useParams();
  const [db, setDb] = useState(null);

  useEffect(() => {
    let live = true;
    loadOpenings().then((d) => live && setDb(d));
    return () => {
      live = false;
    };
  }, []);

  if (!db) {
    return (
      <div className="min-h-screen">
        <Nav />
        <main className="max-w-[90rem] mx-auto px-6 md:px-16 pt-12 text-sm text-text-secondary">Loading opening...</main>
      </div>
    );
  }

  const entry = findBySlug(db, slug);
  if (!entry) {
    return (
      <div className="min-h-screen">
        <Nav />
        <main className="max-w-[90rem] mx-auto px-6 md:px-16 pt-12 flex flex-col gap-3">
          <p className="font-semibold">We couldn't find that opening.</p>
          <Link to="/openings" className="text-sm font-semibold text-accent hover:text-accent-hover">
            Back to openings
          </Link>
        </main>
      </div>
    );
  }
  return <Detail key={entry.slug} entry={entry} db={db} />;
}

function Detail({ entry, db }) {
  const session = loadSession();
  const [ply, setPly] = useState(entry.moves.length);

  const fens = useMemo(() => {
    const chess = new Chess();
    const out = [chess.fen()];
    for (const san of entry.moves) {
      chess.move(san);
      out.push(chess.fen());
    }
    return out;
  }, [entry]);

  useEffect(() => {
    function onKey(e) {
      if (e.target.tagName === "INPUT") return;
      if (e.key === "ArrowLeft") setPly((p) => Math.max(0, p - 1));
      else if (e.key === "ArrowRight") setPly((p) => Math.min(entry.moves.length, p + 1));
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [entry]);

  const record = useMemo(() => {
    if (!session?.games?.length) return null;
    const s = summarizeOpenings(session.games, db);
    const rows = [...s.w.map((r) => ({ ...r, side: "White" })), ...s.b.map((r) => ({ ...r, side: "Black" }))];
    return rows.filter((r) => r.family === entry.family);
  }, [session, db, entry]);

  const variations = useMemo(
    () => db.entries.filter((e) => e.family === entry.family && e.slug !== entry.slug).sort((a, b) => a.moves.length - b.moves.length).slice(0, 12),
    [db, entry]
  );

  const lastSan = ply > 0 ? entry.moves[ply - 1] : null;
  const rows = [];
  for (let i = 0; i < entry.moves.length; i += 2) rows.push(i);

  return (
    <div className="min-h-screen">
      <Nav />
      <main className="max-w-[90rem] mx-auto px-6 md:px-16 pt-6 md:pt-10 pb-20 flex flex-col gap-6">
        <div>
          <Link to="/openings" className="text-sm font-medium text-text-secondary hover:text-text-primary">
            ← Back to openings
          </Link>
          <h1 className="mt-3 text-2xl md:text-3xl font-extrabold tracking-tight">{entry.name}</h1>
          <p className="mt-1 text-sm text-text-secondary">ECO {entry.eco} · {entry.moves.length} moves in the main line</p>
        </div>

        <div className="flex flex-col lg:flex-row items-start gap-8">
          <div className="w-full lg:w-[min(40rem,50%)] shrink-0 flex flex-col gap-4">
            <Board fen={fens[ply]} id="opening" />
            <div className="flex flex-wrap gap-2">
              {[
                ["Start", () => setPly(0), ply === 0],
                ["← Prev", () => setPly((p) => Math.max(0, p - 1)), ply === 0],
                ["Next →", () => setPly((p) => Math.min(entry.moves.length, p + 1)), ply === entry.moves.length],
                ["End", () => setPly(entry.moves.length), ply === entry.moves.length],
              ].map(([label, fn, disabled]) => (
                <button
                  key={label}
                  type="button"
                  onClick={fn}
                  disabled={disabled}
                  className="btn-secondary-3d px-4 py-2 rounded-input text-sm disabled:opacity-40 disabled:pointer-events-none"
                >
                  {label}
                </button>
              ))}
            </div>
            <Link
              to={`/theory-lab?fen=${encodeURIComponent(fens[ply])}&opening=${encodeURIComponent(entry.name)}`}
              className="btn-emerald-3d self-start px-5 py-2.5 rounded-input text-sm"
            >
              Spar this position in Theory Lab
            </Link>
            <p className="text-xs text-text-secondary">
              {lastSan ? `After ${Math.ceil(ply / 2)}${ply % 2 ? "." : "..."} ${lastSan}` : "Starting position"}. Use the arrow keys to step through.
            </p>
          </div>

          <div className="flex-1 w-full flex flex-col gap-5">
            <div className="bg-surface border border-border rounded-card shadow-card p-5">
              <h3 className="font-semibold text-base mb-3">The line</h3>
              <div className="grid grid-cols-[2.5rem_1fr_1fr] text-sm gap-y-1">
                {rows.map((i) => (
                  <Row key={i} i={i} moves={entry.moves} ply={ply} setPly={setPly} />
                ))}
              </div>
            </div>

            {record && record.length > 0 && (
              <div className="bg-surface border border-border rounded-card shadow-card p-5 flex flex-col gap-2">
                <h3 className="font-semibold text-base">Your record</h3>
                {record.map((r) => (
                  <p key={r.side} className="text-sm text-text-secondary">
                    As {r.side}: {r.games} game{r.games === 1 ? "" : "s"}, {r.wins}W {r.draws}D {r.losses}L ({r.winRate}% score).
                  </p>
                ))}
              </div>
            )}

            <div className="bg-surface border border-border rounded-card shadow-card p-5">
              <Explainer
                label="Explain this opening"
                request={{ kind: "opening", name: entry.name, eco: entry.eco, moves: entry.moves.join(" ") }}
                cacheKey={`opening:${entry.slug}`}
              />
            </div>

            {variations.length > 0 && (
              <div className="bg-surface border border-border rounded-card shadow-card p-5">
                <h3 className="font-semibold text-base mb-3">Other lines in the {entry.family}</h3>
                <div className="flex flex-col">
                  {variations.map((v) => (
                    <Link
                      key={v.slug + v.moves.length}
                      to={`/openings/${v.slug}`}
                      className="py-1.5 text-sm text-accent hover:text-accent-hover"
                    >
                      {v.name}
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

function Row({ i, moves, ply, setPly }) {
  const cell = (index) =>
    moves[index] ? (
      <button
        type="button"
        onClick={() => setPly(index + 1)}
        className={`text-left px-2 py-1 rounded ${ply === index + 1 ? "bg-accent text-white" : "hover:bg-surface-elevated"}`}
      >
        {moves[index]}
      </button>
    ) : (
      <span />
    );
  return (
    <>
      <span className="text-text-secondary pl-1 py-1">{i / 2 + 1}.</span>
      {cell(i)}
      {cell(i + 1)}
    </>
  );
}
