import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Nav from "../components/Nav";
import { fetchRecentGames } from "../lib/chesscom";
import { analyzeGame } from "../lib/analyzeGame";
import { replayGame } from "../lib/chessUtils";
import { loadOpenings, detectOpening, openingRecord } from "../lib/openings";
import { saveGame, isLoggedIn } from "../lib/api";
import { ANALYSIS_DEPTH, ANALYSIS_VERSION, loadSession, saveSession } from "../lib/store";

const DRAW_RESULTS = new Set(["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"]);

function outcomeOf(result) {
  if (result === "win") return "win";
  return DRAW_RESULTS.has(result) ? "draw" : "loss";
}

export default function Analyzing() {
  const { state } = useLocation();
  const navigate = useNavigate();
  const [games, setGames] = useState([]); // rows for the checklist
  const [fetched, setFetched] = useState(0);
  const [current, setCurrent] = useState(0);
  const [moveProgress, setMoveProgress] = useState(0);
  const [etaSeconds, setEtaSeconds] = useState(null);
  const [error, setError] = useState(null);
  const stopRef = useRef(false);
  const finishedRef = useRef([]);

  useEffect(() => {
    if (!state?.username) {
      navigate("/");
      return;
    }

    // No "already started" guard: React StrictMode (dev) mounts, unmounts and remounts effects.
    // The first run is cancelled by the cleanup below and the second run does the real work.
    let cancelled = false;
    stopRef.current = false;
    finishedRef.current = [];

    function finish(list) {
      saveSession({
        version: ANALYSIS_VERSION,
        depth: ANALYSIS_DEPTH,
        username: state.username,
        createdAt: Date.now(),
        games: list,
      });
    }

    async function run() {
      try {
        const db = await loadOpenings();
        const previous = loadSession();
        const reusable = new Map();
        if (previous && previous.username.toLowerCase() === state.username.toLowerCase()) {
          for (const g of previous.games) reusable.set(g.url, g);
        }

        const raw = await fetchRecentGames(state.username, state.maxGames, (n) => !cancelled && setFetched(n));
        if (cancelled) return;
        if (raw.length === 0) throw new Error("No standard chess games found for that account.");

        setGames(raw.map((g, i) => ({ id: i, label: `vs. ${opponentName(g, state.username)}`, status: "Queued" })));

        const done = [];
        let analysedCount = 0;
        let analysedMs = 0;

        for (let i = 0; i < raw.length; i++) {
          if (cancelled) return;
          if (stopRef.current) break;

          const g = raw[i];
          const isWhite = g.white.username.toLowerCase() === state.username.toLowerCase();
          const userColor = isWhite ? "w" : "b";
          const me = isWhite ? g.white : g.black;
          const them = isWhite ? g.black : g.white;

          setCurrent(i);
          setMoveProgress(0);
          const mark = (status) => setGames((prev) => prev.map((r, idx) => (idx === i ? { ...r, status } : r)));

          let record = reusable.get(g.url);
          if (record) {
            mark("Done (saved)");
            record = { ...record, id: i };
          } else {
            mark("Analyzing...");
            const started = performance.now();
            const analysis = await analyzeGame(g.pgn, {
              userColor,
              depth: ANALYSIS_DEPTH,
              onProgress: (n, total) => !cancelled && setMoveProgress(Math.round((n / total) * 100)),
            });
            if (cancelled) return;
            analysedMs += performance.now() - started;
            analysedCount++;

            const sans = replayGame(g.pgn).moves.map((m) => m.san);
            record = {
              id: i,
              url: g.url,
              endTime: g.end_time,
              timeClass: g.time_class,
              userColor,
              outcome: outcomeOf(me.result),
              opponent: them.username,
              userRating: me.rating,
              opponentRating: them.rating,
              pgn: g.pgn,
              opening: openingRecord(detectOpening(db, sans)),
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

            if (isLoggedIn()) {
              saveGame({
                chesscomGameId: g.url,
                pgn: g.pgn,
                whiteUsername: g.white.username,
                blackUsername: g.black.username,
                result: g.white.result === "win" ? "white" : g.black.result === "win" ? "black" : "draw",
                timeClass: g.time_class,
                playedAt: g.end_time ? new Date(g.end_time * 1000).toISOString() : null,
                accuracyEstimate: Math.round(analysis.accuracyEstimate),
                flaggedMoves: analysis.flaggedMoves.map((m) => ({
                  moveNumber: m.moveNumber,
                  color: m.color,
                  san: m.san,
                  severity: m.severity,
                  category: m.category,
                  cpLoss: Math.round(Math.abs(m.swingPawns) * 100),
                  fen: m.fenBefore,
                })),
              }).catch((err) => console.warn("Couldn't save game to your account:", err.message));
            }
            mark("Done");
          }

          done.push(record);
          finishedRef.current = done;
          if (i % 5 === 4) finish(done);

          if (analysedCount > 0) {
            const perGame = analysedMs / analysedCount;
            setEtaSeconds(Math.round(((raw.length - i - 1) * perGame) / 1000));
          }
        }

        if (cancelled) return;
        if (done.length === 0) throw new Error("Nothing was analyzed.");
        finish(done);
        navigate("/dashboard");
      } catch (err) {
        if (!cancelled) setError(err.message || "Something went wrong fetching your games.");
      }
    }

    run();
    return () => {
      cancelled = true;
    };
  }, [state, navigate]);

  function stopEarly() {
    // Finish the game in progress would take a while, so save what's done and show it now.
    stopRef.current = true;
    if (finishedRef.current.length) {
      saveSession({
        version: ANALYSIS_VERSION,
        depth: ANALYSIS_DEPTH,
        username: state.username,
        createdAt: Date.now(),
        games: finishedRef.current,
      });
      navigate("/dashboard");
    }
  }

  const total = games.length;
  const overall = total ? Math.round(((current + moveProgress / 100) / total) * 100) : 3;
  const minutes = etaSeconds != null ? Math.max(1, Math.round(etaSeconds / 60)) : null;

  return (
    <div className="min-h-screen flex flex-col">
      <Nav />
      <main className="flex-1 flex flex-col items-center pt-16 md:pt-24 px-6 md:px-16 text-center gap-8">
        <div>
          <h1 className="text-[32px] font-bold">Analyzing your games...</h1>
          <p className="mt-2 text-sm text-text-secondary">
            {error
              ? error
              : total
              ? `Game ${current + 1} of ${total} (${moveProgress}%). This runs in your browser, so keep this tab open.${
                  minutes ? ` About ${minutes} min left.` : ""
                }`
              : `Fetching your games from chess.com${fetched ? ` (${fetched} found)` : ""}...`}
          </p>
        </div>

        {error ? (
          <button
            onClick={() => navigate("/")}
            className="px-5 py-2.5 rounded-input bg-accent hover:bg-accent-hover text-white text-sm font-semibold"
          >
            Back to start
          </button>
        ) : (
          <div className="w-full max-w-[600px] h-2.5 bg-border rounded-full overflow-hidden">
            <div className="h-full bg-accent rounded-full transition-all duration-300" style={{ width: `${overall}%` }} />
          </div>
        )}

        {games.length > 0 && !error && (
          <>
            <div className="w-full max-w-[600px] bg-surface border border-border rounded-card p-5 flex flex-col gap-2.5 text-left max-h-[340px] overflow-y-auto">
              {games.map((g) => (
                <div key={g.id} className="flex items-center justify-between text-sm">
                  <span className="text-text-primary">{g.label}</span>
                  <span
                    className={
                      g.status.startsWith("Done")
                        ? "text-success font-medium"
                        : g.status === "Analyzing..."
                        ? "text-accent font-medium"
                        : "text-text-secondary font-medium"
                    }
                  >
                    {g.status}
                  </span>
                </div>
              ))}
            </div>
            {current > 0 && (
              <button onClick={stopEarly} className="text-sm font-medium text-text-secondary hover:text-text-primary">
                Stop here and see results so far
              </button>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function opponentName(g, username) {
  return g.white.username.toLowerCase() === username.toLowerCase() ? g.black.username : g.white.username;
}
