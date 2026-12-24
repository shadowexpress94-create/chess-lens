// Engine vs Stockfish: plays a set of games between the Strategic Engine and Stockfish (limited to a chosen
// Elo, or full strength), shows the score, and checks the engine's accuracy after each game.
// Everything runs in this browser tab. Link: /match (not shown in the menu).
import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import Nav from "../components/Nav";
import Board from "../components/Board";
import { analyzeGame } from "../lib/analyzeGame";
import { ANALYSIS_DEPTH } from "../lib/store";

const SF_URL = "/engine/stockfish-18-lite-single.js";
const MAX_PLIES = 300; // a game that long is adjudicated as a draw

const SF_OPTIONS = [
  { id: "1500", label: "1500 Elo", elo: 1500 },
  { id: "1800", label: "1800 Elo", elo: 1800 },
  { id: "2000", label: "2000 Elo", elo: 2000 },
  { id: "2200", label: "2200 Elo", elo: 2200 },
  { id: "2400", label: "2400 Elo", elo: 2400 },
  { id: "2600", label: "2600 Elo", elo: 2600 },
  { id: "2800", label: "2800 Elo", elo: 2800 },
  { id: "full", label: "Full strength (about 3500)", elo: null },
];
const TIMES = [
  { id: 100, label: "0.1 s per move" },
  { id: 300, label: "0.3 s per move" },
  { id: 1000, label: "1 s per move" },
  { id: 3000, label: "3 s per move" },
];
const lineOf = (e) => (typeof e.data === "string" ? e.data : e.data?.data);

class Stockfish {
  constructor() {
    this.w = new Worker(SF_URL);
    this.waiter = null;
    this.w.onmessage = (e) => {
      const l = lineOf(e);
      if (l && this.waiter) this.waiter(l);
    };
  }
  send(c) {
    this.w.postMessage(c);
  }
  waitFor(pred, ms) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        this.waiter = null;
        reject(new Error("Stockfish did not answer."));
      }, ms);
      this.waiter = (l) => {
        if (pred(l)) {
          clearTimeout(t);
          this.waiter = null;
          resolve(l);
        }
      };
    });
  }
  async init() {
    this.send("uci");
    await this.waitFor((l) => l === "uciok", 20000);
    this.send("isready");
    await this.waitFor((l) => l === "readyok", 20000);
  }
  async newGame(elo) {
    this.send(`setoption name UCI_LimitStrength value ${elo ? "true" : "false"}`);
    if (elo) this.send(`setoption name UCI_Elo value ${elo}`);
    this.send("ucinewgame");
    this.send("isready");
    await this.waitFor((l) => l === "readyok", 20000);
  }
  async bestMove(uciMoves, movetime) {
    this.send(`position startpos moves ${uciMoves.join(" ")}`);
    this.send(`go movetime ${movetime}`);
    const l = await this.waitFor((x) => x.startsWith("bestmove"), movetime + 15000);
    const m = l.split(" ")[1];
    return m && m !== "(none)" ? m : null;
  }
  stop() {
    this.send("stop");
  }
  kill() {
    this.w.terminate();
  }
}

// Rough rating difference from a score fraction (needs many games to mean anything).
const eloDiff = (s) => (s <= 0 || s >= 1 ? null : Math.round(-400 * Math.log10(1 / s - 1)));
const RESULT_TEXT = { win: "Engine won", loss: "Stockfish won", draw: "Draw" };

export default function Match() {
  const [depth, setDepth] = useState(3);
  const [sfId, setSfId] = useState("2000");
  const [time, setTime] = useState(300);
  const [games, setGames] = useState(4);
  const [check, setCheck] = useState(true);
  const [phase, setPhase] = useState("idle"); // idle | running | done
  const [fen, setFen] = useState(new Chess().fen());
  const [status, setStatus] = useState("");
  const [results, setResults] = useState([]); // { n, engineColor, result, plies, accuracy, blunders, pgn, reason }
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(-1);

  const cancel = useRef(false);
  const sfRef = useRef(null);
  const stratRef = useRef(null);
  const wakeRef = useRef(null);
  const pendingRef = useRef(new Map());
  const reqRef = useRef(0);

  function cleanup() {
    sfRef.current?.kill();
    sfRef.current = null;
    stratRef.current?.terminate();
    stratRef.current = null;
    pendingRef.current.clear();
    try {
      wakeRef.current?.release();
    } catch {
      /* ignore */
    }
    wakeRef.current = null;
  }
  useEffect(() => {
    const pending = pendingRef.current;
    return () => {
      cancel.current = true;
      cleanup();
      pending.clear();
    };
  }, []);

  function askEngine(targetFen, d) {
    return new Promise((resolve, reject) => {
      const id = ++reqRef.current;
      const t = setTimeout(() => {
        pendingRef.current.delete(id);
        reject(new Error("The Strategic Engine did not answer."));
      }, 60000);
      pendingRef.current.set(id, (res) => {
        clearTimeout(t);
        resolve(res);
      });
      stratRef.current.postMessage({ type: "think", fen: targetFen, depth: d, requestId: id });
    });
  }

  async function start() {
    setError("");
    setResults([]);
    cancel.current = false;
    setPhase("running");
    const sfOpt = SF_OPTIONS.find((o) => o.id === sfId);
    try {
      try {
        wakeRef.current = await navigator.wakeLock?.request("screen");
      } catch {
        /* optional */
      }
      const worker = new Worker(new URL("../lib/strategicWorker.js", import.meta.url), { type: "module" });
      worker.onmessage = (e) => {
        const { type, requestId, result } = e.data || {};
        if (type === "move_result" && pendingRef.current.has(requestId)) {
          pendingRef.current.get(requestId)(result);
          pendingRef.current.delete(requestId);
        }
      };
      worker.onerror = () => setError("The Strategic Engine crashed. Stop and start again.");
      stratRef.current = worker;
      const sf = new Stockfish();
      sfRef.current = sf;
      await sf.init();

      for (let n = 1; n <= games && !cancel.current; n++) {
        const engineColor = n % 2 === 1 ? "w" : "b";
        await sf.newGame(sfOpt.elo);
        stratRef.current.postMessage({ type: "reset" });
        const chess = new Chess();
        const ucis = [];
        setFen(chess.fen());
        let reason = "";
        while (!chess.isGameOver() && ucis.length < MAX_PLIES && !cancel.current) {
          const engineTurn = chess.turn() === engineColor;
          setStatus(`Game ${n} of ${games}: ${engineTurn ? "Strategic Engine" : "Stockfish"} to move (move ${Math.floor(ucis.length / 2) + 1})`);
          let from, to, promotion;
          if (engineTurn) {
            const r = await askEngine(chess.fen(), depth);
            if (cancel.current) break;
            if (!r?.move) throw new Error(r?.error || "The Strategic Engine returned no move.");
            ({ from, to, promotion } = r.move);
          } else {
            const u = await sf.bestMove(ucis, time);
            if (cancel.current || !u) break;
            from = u.slice(0, 2);
            to = u.slice(2, 4);
            promotion = u[4];
          }
          const mv = chess.move({ from, to, promotion });
          ucis.push(mv.from + mv.to + (mv.promotion || ""));
          setFen(chess.fen());
        }
        if (cancel.current) break;

        let result = "draw";
        if (chess.isCheckmate()) result = chess.turn() === engineColor ? "loss" : "win";
        else if (ucis.length >= MAX_PLIES) reason = "move limit";
        else if (chess.isThreefoldRepetition()) reason = "repetition";
        else if (chess.isStalemate()) reason = "stalemate";
        else if (chess.isInsufficientMaterial()) reason = "insufficient material";
        else if (chess.isDraw()) reason = "50-move rule";

        const engineName = `Strategic Engine (depth ${depth})`;
        const sfName = sfOpt.elo ? `Stockfish ${sfOpt.elo}` : "Stockfish (full)";
        chess.header("White", engineColor === "w" ? engineName : sfName, "Black", engineColor === "w" ? sfName : engineName, "Event", "ChessLens engine match", "Result", result === "draw" ? "1/2-1/2" : (result === "win") === (engineColor === "w") ? "1-0" : "0-1");
        const pgn = chess.pgn();
        const row = { n, engineColor, result, plies: ucis.length, reason, pgn, accuracy: null, blunders: null };
        setResults((r) => [...r, row]);

        if (check && ucis.length >= 4) {
          setStatus(`Game ${n} of ${games}: checking the engine's accuracy...`);
          try {
            const a = await analyzeGame(pgn, { userColor: engineColor, depth: ANALYSIS_DEPTH });
            row.accuracy = a.accuracyEstimate;
            row.blunders = a.flaggedMoves.filter((m) => m.severity === "Blunder").length;
            setResults((r) => r.map((x) => (x.n === n ? { ...row } : x)));
          } catch {
            /* the game still counts without its accuracy */
          }
        }
      }
    } catch (err) {
      setError(err?.message || "Something went wrong.");
    } finally {
      cleanup();
      setStatus("");
      setPhase((p) => (p === "running" ? "done" : p));
    }
  }

  function stop() {
    cancel.current = true;
    sfRef.current?.stop();
  }

  const totals = useMemo(() => {
    const w = results.filter((r) => r.result === "win").length;
    const l = results.filter((r) => r.result === "loss").length;
    const d = results.length - w - l;
    const score = results.length ? (w + d / 2) / results.length : null;
    const acc = results.filter((r) => r.accuracy != null);
    const sfElo = SF_OPTIONS.find((o) => o.id === sfId).elo;
    const diff = score == null ? null : eloDiff(score);
    return {
      w, d, l, score,
      accuracy: acc.length ? Math.round(acc.reduce((s, r) => s + r.accuracy, 0) / acc.length) : null,
      blunders: acc.reduce((s, r) => s + (r.blunders || 0), 0),
      moves: results.reduce((s, r) => s + Math.ceil(r.plies / 2), 0),
      estimate: sfElo && diff != null ? sfElo + diff : null,
    };
  }, [results, sfId]);

  const running = phase === "running";
  const select = "mt-1 w-full px-3 py-2.5 rounded-input border border-border bg-surface-elevated text-sm disabled:opacity-60";

  return (
    <div className="min-h-screen flex flex-col">
      <Nav />
      <main className="max-w-[90rem] mx-auto w-full px-4 sm:px-6 md:px-12 pt-8 md:pt-10 pb-20 flex flex-col gap-6 view-animate">
        <div>
          <h1 className="text-2xl font-bold">Engine vs Stockfish</h1>
          <p className="mt-1 text-sm text-text-secondary max-w-2xl">
            The Strategic Engine plays Stockfish, alternating colours. Keep this tab open and in front while it runs. A laptop is much faster than a phone.
          </p>
        </div>

        <div className="flex flex-col lg:flex-row gap-6 items-start">
          <div className="w-full lg:w-[min(36rem,48%)] flex flex-col gap-3">
            <div className="board-fit board-fit-auto mx-auto">
              <Board id="match" fen={fen} orientation="white" allowDragging={false} />
            </div>
            <p className="text-sm text-text-secondary min-h-5" role="status">
              {status || (phase === "done" ? "Match finished." : "")}
            </p>
          </div>

          <div className="flex-1 w-full min-w-0 flex flex-col gap-5">
            <div className="bg-surface border border-border rounded-card shadow-card p-5 grid grid-cols-2 gap-4">
              <label className="text-[0.8125rem] font-medium text-text-secondary">
                Engine depth
                <select disabled={running} value={depth} onChange={(e) => setDepth(+e.target.value)} className={select}>
                  {[1, 2, 3, 4, 5].map((d) => (
                    <option key={d} value={d}>{d === 5 ? "5 (strongest)" : d}</option>
                  ))}
                </select>
              </label>
              <label className="text-[0.8125rem] font-medium text-text-secondary">
                Stockfish strength
                <select disabled={running} value={sfId} onChange={(e) => setSfId(e.target.value)} className={select}>
                  {SF_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>{o.label}</option>
                  ))}
                </select>
              </label>
              <label className="text-[0.8125rem] font-medium text-text-secondary">
                Stockfish thinking time
                <select disabled={running} value={time} onChange={(e) => setTime(+e.target.value)} className={select}>
                  {TIMES.map((t) => (
                    <option key={t.id} value={t.id}>{t.label}</option>
                  ))}
                </select>
              </label>
              <label className="text-[0.8125rem] font-medium text-text-secondary">
                Number of games
                <select disabled={running} value={games} onChange={(e) => setGames(+e.target.value)} className={select}>
                  {[2, 4, 6, 10, 20].map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </label>
              <label className="col-span-2 flex items-center gap-2 text-sm text-text-secondary">
                <input type="checkbox" disabled={running} checked={check} onChange={(e) => setCheck(e.target.checked)} />
                Check the engine's accuracy after each game (slower)
              </label>
              <div className="col-span-2 flex gap-3">
                {running ? (
                  <button type="button" onClick={stop} className="btn-secondary-3d px-5 py-2.5 rounded-input text-sm">
                    Stop
                  </button>
                ) : (
                  <button type="button" onClick={start} className="btn-emerald-3d px-6 py-2.5 rounded-input text-sm">
                    {results.length ? "Start a new match" : "Start match"}
                  </button>
                )}
              </div>
              {error && <p className="col-span-2 text-sm text-blunder">{error}</p>}
            </div>

            {results.length > 0 && (
              <div className="bg-surface border border-border rounded-card shadow-card p-5 flex flex-col gap-4">
                <div className="flex flex-wrap gap-x-8 gap-y-2 items-baseline">
                  <p className="text-2xl font-bold">
                    {totals.w} - {totals.d} - {totals.l}
                    <span className="ml-2 text-sm font-medium text-text-secondary">win - draw - loss</span>
                  </p>
                  <p className="text-sm text-text-secondary">Score {Math.round(totals.score * 100)}%</p>
                  {totals.accuracy != null && (
                    <p className="text-sm text-text-secondary">
                      Accuracy {totals.accuracy}% · {totals.blunders} blunder{totals.blunders === 1 ? "" : "s"} in {totals.moves} moves
                    </p>
                  )}
                </div>
                {totals.estimate != null && results.length >= 6 && (
                  <p className="text-sm text-text-secondary">
                    Rough strength against this setting: about {totals.estimate} Elo. With only {results.length} games the real error is hundreds of points; play 20 or more before trusting it.
                  </p>
                )}
                {results.length < 6 && <p className="text-xs text-text-secondary">A few games show a trend, not a rating. Use 10 or 20 for a number worth believing.</p>}

                <div className="overflow-x-auto">
                  <table className="w-full text-sm min-w-[28rem]">
                    <thead>
                      <tr className="text-left text-text-secondary text-xs">
                        <th className="py-1 pr-3 font-medium">Game</th>
                        <th className="py-1 pr-3 font-medium">Engine plays</th>
                        <th className="py-1 pr-3 font-medium">Result</th>
                        <th className="py-1 pr-3 font-medium">Moves</th>
                        <th className="py-1 pr-3 font-medium">Accuracy</th>
                        <th className="py-1 font-medium">PGN</th>
                      </tr>
                    </thead>
                    <tbody>
                      {results.map((r) => (
                        <tr key={r.n} className="border-t border-border">
                          <td className="py-2 pr-3">{r.n}</td>
                          <td className="py-2 pr-3">{r.engineColor === "w" ? "White" : "Black"}</td>
                          <td className="py-2 pr-3 whitespace-nowrap">
                            {RESULT_TEXT[r.result]}
                            {r.reason ? ` (${r.reason})` : ""}
                          </td>
                          <td className="py-2 pr-3">{Math.ceil(r.plies / 2)}</td>
                          <td className="py-2 pr-3">{r.accuracy != null ? `${Math.round(r.accuracy)}% · ${r.blunders} blunder${r.blunders === 1 ? "" : "s"}` : "-"}</td>
                          <td className="py-2">
                            <button
                              type="button"
                              className="text-accent font-medium"
                              onClick={() => {
                                navigator.clipboard?.writeText(r.pgn).then(() => setCopied(r.n));
                              }}
                            >
                              {copied === r.n ? "Copied" : "Copy"}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
