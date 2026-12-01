import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Chess } from "chess.js";
import Nav from "../components/Nav";
import Board from "../components/Board";
import LabAnalysis from "../components/LabAnalysis";
import { StrategicChessEngine } from "../lib/strategicEngine";
import { evaluatePosition } from "../lib/engineWorker";
import { fetchMemory, learnFromGame } from "../lib/engineMemory";
import { analyseLabGame, buildPgn, outcomeFor, pgnResult } from "../lib/labGames";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const PRESETS = [
  {
    id: "start",
    label: "Standard start",
    tag: "Imbalance book",
    fen: START,
    side: "w",
    note: "The engine picks an asymmetric setup (English, Alapin, Benko, French Advance, Catalan, Dutch) and carries that theme into the middlegame.",
  },
  {
    id: "benko",
    label: "Benko Gambit",
    tag: "Outside passer squeeze",
    fen: "rnbqkb1r/pp1ppppp/5n2/2pP4/2P5/8/PP2PPPP/RNBQKBNR b KQkq - 0 3",
    side: "w",
    note: "You are White. The engine answers with ...b5 and gives a pawn for long-term queenside pressure.",
  },
  {
    id: "alapin",
    label: "Alapin Sicilian",
    tag: "Outpost domination",
    fen: "rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq c6 0 2",
    side: "b",
    note: "You are Black. The engine plays 2.c3 and builds a d4/e4 centre.",
  },
  {
    id: "french",
    label: "French Advance",
    tag: "Kingside storm",
    fen: "rnbqkbnr/ppp2ppp/4p3/3p4/3PP3/8/PPP2PPP/RNBQKBNR w KQkq - 0 3",
    side: "b",
    note: "You are Black. The engine plays 3.e5, takes space and starts a slow flank build-up.",
  },
  {
    id: "passer",
    label: "Outside passer endgame",
    tag: "Endgame steering",
    fen: "8/pp3pkp/2p5/8/P1P5/5P2/6PP/6K1 w - - 0 1",
    side: "b",
    note: "Watch the engine create and push a far-away passed pawn while its king walks to the centre.",
  },
];

const MODES = {
  OPENING_IMBALANCE: { label: "Imbalance book", dot: "bg-accent" },
  STRATEGIC_BUILDUP: { label: "Strategic build-up", dot: "bg-accent" },
  EXPLOSIVE_STRIKE: { label: "Explosive override", dot: "bg-mistake" },
  STOCKFISH: { label: "Stockfish", dot: "bg-text-secondary" },
};

const SF_LEVELS = [
  { id: 4, label: "Casual", depth: 4 },
  { id: 8, label: "Club", depth: 8 },
  { id: 14, label: "Strong", depth: 14 },
];

const fmt = (v) => (v == null ? "" : v === Infinity ? "+M" : v === -Infinity ? "-M" : `${v > 0 ? "+" : ""}${v.toFixed(2)}`);

function lsGet(key, fallback, allowed) {
  try {
    const v = localStorage.getItem(key);
    return allowed.includes(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

// Rebuild the game from its start so chess.js can see earlier positions (needed for threefold repetition).
function replayGame(baseFen, moves) {
  const c = new Chess(baseFen);
  for (const m of moves) {
    try {
      c.move(m.san);
    } catch {
      break;
    }
  }
  return c;
}

export default function TheoryLab() {
  const [params] = useSearchParams();
  const fenParam = params.get("fen");
  const openingName = params.get("opening");

  const initial = useMemo(() => {
    if (fenParam) {
      try {
        const c = new Chess(fenParam);
        const side = params.get("side") === "w" || params.get("side") === "b" ? params.get("side") : c.turn();
        return { fen: c.fen(), side };
      } catch {
        /* fall through to the standard start */
      }
    }
    return { fen: START, side: "w" };
  }, [fenParam, params]);

  const [baseFen, setBaseFen] = useState(initial.fen);
  const [fen, setFen] = useState(initial.fen);
  const [userSide, setUserSide] = useState(initial.side);
  const [depth, setDepth] = useState(3);
  const [opponent, setOpponent] = useState(() => lsGet("chesslens_opponent", "strategic", ["strategic", "stockfish"]));
  const [sfLevel, setSfLevel] = useState(8);
  const [showArrow, setShowArrow] = useState(true);
  const [flipped, setFlipped] = useState(false);

  const [history, setHistory] = useState([]); // [{ san, from, to, color, fenAfter }]
  const [thinking, setThinking] = useState(false);
  const [telemetry, setTelemetry] = useState(null);
  const [fenInput, setFenInput] = useState("");
  const [fenOpen, setFenOpen] = useState(false);
  const [fenError, setFenError] = useState("");
  const [presetId, setPresetId] = useState(fenParam ? null : "start");

  // Post-game analysis: phase is idle | running | done | error. runRef drops results of a game that was since reset.
  const [analysis, setAnalysis] = useState({ phase: "idle", progress: 0, record: null, error: "" });
  const analysisRun = useRef(0);
  const [learned, setLearned] = useState(null); // what the shared memory just took from this game

  // The Strategic Engine runs in a Web Worker; if that cannot start we fall back to running it on the page.
  const workerRef = useRef(null);
  const fallbackRef = useRef(null);
  const reqRef = useRef(0);
  const pendingRef = useRef(new Map());

  useEffect(() => {
    fallbackRef.current = new StrategicChessEngine();
    const pending = pendingRef.current;
    try {
      const worker = new Worker(new URL("../lib/strategicWorker.js", import.meta.url), { type: "module" });
      worker.onmessage = (e) => {
        const { type, requestId, result } = e.data || {};
        if (type === "move_result" && pending.has(requestId)) {
          pending.get(requestId)(result);
          pending.delete(requestId);
        }
      };
      worker.onerror = () => {
        workerRef.current = null;
        // Answer anything still waiting with the on-page engine.
        for (const [, resolve] of pending) resolve(null);
        pending.clear();
      };
      workerRef.current = worker;
    } catch {
      workerRef.current = null;
    }
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
      pending.clear();
    };
  }, []);

  const resetEngines = useCallback(() => {
    pendingRef.current.clear();
    fallbackRef.current?.reset();
    workerRef.current?.postMessage({ type: "reset" });
  }, []);

  const askStrategic = useCallback(async (targetFen, d) => {
    const memory = await fetchMemory(targetFen); // what every player's games have taught the engine here
    const viaPage = () => fallbackRef.current.chooseMove(targetFen, d, memory);
    if (!workerRef.current) return viaPage();
    return new Promise((resolve) => {
      const id = ++reqRef.current;
      pendingRef.current.set(id, (res) => resolve(res ?? viaPage()));
      workerRef.current.postMessage({ type: "think", fen: targetFen, depth: d, requestId: id, memory });
    });
  }, []);

  const askStockfish = useCallback(async (targetFen, level) => {
    const r = await evaluatePosition(targetFen, level.depth);
    if (!r.bestMove) return { move: null };
    const c = new Chess(targetFen);
    const from = r.bestMove.slice(0, 2), to = r.bestMove.slice(2, 4), promotion = r.bestMove[4];
    const san = c.move({ from, to, promotion }).san;
    // Replay the principal variation in SAN for the telemetry panel.
    let line = [];
    try {
      const pv = new Chess(targetFen);
      line = (r.pv || []).slice(0, 6).map((u) => pv.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san);
    } catch {
      /* keep what we have */
    }
    const score = r.mate != null ? (r.mate > 0 ? Infinity : -Infinity) : r.cp != null ? r.cp / 100 : null;
    return {
      move: { from, to, promotion, san },
      mode: "STOCKFISH",
      score,
      depth: level.depth,
      line,
      reason: `Stockfish, ${level.label.toLowerCase()} strength.`,
      candidates: [],
    };
  }, []);

  // Whenever it is the engine's turn, let it move.
  useEffect(() => {
    const chess = replayGame(baseFen, history);
    if (chess.isGameOver() || chess.turn() === userSide) return;

    let cancelled = false;
    setThinking(true);
    const timer = setTimeout(async () => {
      let result;
      try {
        result =
          opponent === "stockfish"
            ? await askStockfish(fen, SF_LEVELS.find((l) => l.id === sfLevel))
            : await askStrategic(fen, depth);
      } catch {
        result = null;
      }
      if (cancelled) return;
      setThinking(false);
      if (!result?.move) return;
      try {
        const next = new Chess(fen);
        const played = next.move({ from: result.move.from, to: result.move.to, promotion: result.move.promotion || "q" });
        const nextFen = next.fen();
        setFen(nextFen);
        setTelemetry(result);
        setHistory((h) => [...h, { san: played.san, from: played.from, to: played.to, color: played.color, fenAfter: nextFen }]);
      } catch {
        /* illegal reply: ignore */
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [fen, userSide, depth, opponent, sfLevel, askStrategic, askStockfish]);

  function load(nextBase, side) {
    analysisRun.current++;
    setAnalysis({ phase: "idle", progress: 0, record: null, error: "" });
    setLearned(null);
    resetEngines();
    setThinking(false);
    setBaseFen(nextBase);
    setFen(nextBase);
    setUserSide(side);
    setFlipped(false);
    setHistory([]);
    setTelemetry(null);
    setFenError("");
  }

  function pickPreset(p) {
    setPresetId(p.id);
    load(p.fen, p.side);
  }

  function submitFen(e) {
    e.preventDefault();
    const text = fenInput.trim();
    if (!text) return;
    try {
      const c = new Chess(text);
      setPresetId(null);
      load(c.fen(), c.turn());
      setFenOpen(false);
      setFenInput("");
    } catch {
      setFenError("That FEN is not valid. Check the piece placement and whose turn it is.");
    }
  }

  function chooseOpponent(o) {
    setOpponent(o);
    try {
      localStorage.setItem("chesslens_opponent", o);
    } catch {
      /* ignore */
    }
  }

  function undo() {
    if (thinking || history.length === 0) return;
    const h = [...history];
    h.pop();
    while (h.length > 0 && h[h.length - 1].color === userSide) h.pop();
    setHistory(h);
    setFen(h.length ? h[h.length - 1].fenAfter : baseFen);
    setTelemetry(null);
    analysisRun.current++;
    setAnalysis({ phase: "idle", progress: 0, record: null, error: "" });
    setLearned(null);
  }

  async function analyseGameNow() {
    if (analysis.phase === "running") return;
    if (history.length < 2) {
      setAnalysis({ phase: "error", progress: 0, record: null, error: "Play a couple of moves first, then analyse the game." });
      return;
    }
    const run = ++analysisRun.current;
    const level = SF_LEVELS.find((l) => l.id === sfLevel);
    const engineName = opponent === "stockfish" ? `Stockfish (${level.label})` : "Strategic Engine";
    setAnalysis({ phase: "running", progress: 0, record: null, error: "" });
    try {
      const pgn = buildPgn({
        baseFen,
        sans: history.map((h) => h.san),
        white: userSide === "w" ? "You" : engineName,
        black: userSide === "b" ? "You" : engineName,
        result: pgnResult(replayGame(baseFen, history)),
      });
      const record = await analyseLabGame({
        pgn,
        userColor: userSide,
        outcome: outcomeFor(replayGame(baseFen, history), userSide),
        opponent: engineName,
        openingName: presetId && presetId !== "start" ? PRESETS.find((p) => p.id === presetId)?.label : openingName || undefined,
        onProgress: (n, total) => {
          if (analysisRun.current === run) setAnalysis((a) => (a.phase === "running" ? { ...a, progress: n / total } : a));
        },
      });
      if (analysisRun.current === run) setAnalysis({ phase: "done", progress: 1, record, error: "" });
      if (opponent === "strategic") learnFromGame(record, userSide === "w" ? "b" : "w").then((r) => r && setLearned(r));
    } catch (err) {
      if (analysisRun.current === run) setAnalysis({ phase: "error", progress: 0, record: null, error: err?.message === "cancelled" ? "The analysis was interrupted. Try again." : "The analysis failed. Try again." });
    }
  }

  function onPieceDrop({ sourceSquare, targetSquare }) {
    if (thinking || !targetSquare) return false;
    const chess = replayGame(baseFen, history);
    if (chess.turn() !== userSide || chess.isGameOver()) return false;
    let move;
    try {
      move = chess.move({ from: sourceSquare, to: targetSquare, promotion: "q" });
    } catch {
      return false;
    }
    const nextFen = chess.fen();
    setFen(nextFen);
    setHistory((h) => [...h, { san: move.san, from: move.from, to: move.to, color: move.color, fenAfter: nextFen }]);
    return true;
  }

  const last = history[history.length - 1] || null;
  const squareStyles = useMemo(() => {
    if (!last) return {};
    return {
      [last.from]: { backgroundColor: "rgba(245, 220, 80, 0.38)" },
      [last.to]: { backgroundColor: "rgba(245, 220, 80, 0.55)" },
    };
  }, [last]);

  const arrows = useMemo(() => {
    if (!showArrow || !telemetry?.move || !last || last.color === userSide) return [];
    return [{ startSquare: telemetry.move.from, endSquare: telemetry.move.to, color: telemetry.mode === "EXPLOSIVE_STRIKE" ? "#D9822B" : "#29B373" }];
  }, [showArrow, telemetry, last, userSide]);

  const status = useMemo(() => {
    const c = replayGame(baseFen, history);
    if (c.isCheckmate()) return { over: true, text: `Checkmate. ${c.turn() === "w" ? "Black" : "White"} wins.` };
    if (c.isStalemate()) return { over: true, text: "Draw by stalemate." };
    if (c.isThreefoldRepetition()) return { over: true, text: "Draw by repetition." };
    if (c.isInsufficientMaterial()) return { over: true, text: "Draw: not enough material." };
    if (c.isDraw()) return { over: true, text: "Game drawn." };
    if (thinking) return { over: false, text: opponent === "stockfish" ? "Stockfish is thinking..." : "Engine is formulating a plan..." };
    return { over: false, text: `${c.inCheck() ? "Check. " : ""}${c.turn() === userSide ? "Your move." : "Engine to move."}` };
  }, [fen, history, baseFen, thinking, userSide, opponent]);

  const pairs = useMemo(() => {
    const first = new Chess(baseFen);
    const blackFirst = first.turn() === "b";
    const rows = [];
    const list = blackFirst ? [null, ...history] : history;
    for (let i = 0; i < list.length; i += 2) rows.push({ n: i / 2 + 1 + (Number(first.fen().split(" ")[5]) - 1 || 0), w: list[i], b: list[i + 1] || null });
    return rows;
  }, [history, baseFen]);

  const mode = telemetry?.mode ? MODES[telemetry.mode] : null;
  const preset = PRESETS.find((p) => p.id === presetId);
  const orientation = (userSide === "w") !== flipped ? "white" : "black";
  const planPct = telemetry?.planLength ? Math.round((telemetry.movesLeft / telemetry.planLength) * 100) : 0;

  return (
    <div className="min-h-screen">
      <Nav />
      <main className="max-w-[90rem] mx-auto px-4 sm:px-6 md:px-12 pt-8 md:pt-10 pb-20 flex flex-col gap-8 view-animate">
        <div>
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-surface border border-border text-xs font-semibold text-text-secondary mb-3">
            <span className="w-2 h-2 rounded-full bg-accent" />
            {openingName ? `Sparring: ${openingName}` : "Practice against a style, not just a score"}
          </div>
          <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight">
            Theory <span className="keyword-accent">Lab</span>
          </h1>
          <p className="mt-2 text-sm text-text-secondary max-w-[42.5rem]">
            Play an unbalanced opening against the Strategic Engine, which commits to a plan and tells you what it is doing,
            or test yourself against Stockfish. Both run in your browser.
          </p>
        </div>

        <div className="flex flex-col lg:flex-row items-start gap-8">
          {/* Board column */}
          <div className="w-full lg:w-[min(40rem,50%)] shrink-0 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className={`inline-flex items-center gap-2 font-semibold ${status.over ? "text-accent" : ""}`}>
                <span className={`w-2 h-2 rounded-full ${thinking ? "bg-mistake animate-pulse" : "bg-accent"}`} />
                {status.text}
              </span>
              <span className="text-xs text-text-secondary">
                You play {userSide === "w" ? "White" : "Black"}
              </span>
            </div>

            <Board id="lab" fen={fen} orientation={orientation} arrows={arrows} squareStyles={squareStyles} allowDragging={!thinking && !status.over} playerColor={userSide} onPieceDrop={onPieceDrop} />

            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={undo} disabled={thinking || history.length === 0} className="btn-secondary-3d px-4 py-2 rounded-input text-sm disabled:opacity-40 disabled:pointer-events-none">
                Undo
              </button>
              <button type="button" onClick={() => load(baseFen, userSide)} className="btn-secondary-3d px-4 py-2 rounded-input text-sm">
                Restart
              </button>
              <button type="button" onClick={() => setFlipped((f) => !f)} className="btn-secondary-3d px-4 py-2 rounded-input text-sm">
                Flip board
              </button>
              <button type="button" onClick={() => setFenOpen((o) => !o)} className="btn-secondary-3d px-4 py-2 rounded-input text-sm">
                Load FEN
              </button>
              <button
                type="button"
                onClick={analyseGameNow}
                disabled={thinking || history.length < 4 || analysis.phase === "running"}
                className="btn-secondary-3d px-4 py-2 rounded-input text-sm disabled:opacity-40 disabled:pointer-events-none"
              >
                Analyse
              </button>
            </div>

            {fenOpen && (
              <form onSubmit={submitFen} className="flex flex-col gap-2">
                <input
                  value={fenInput}
                  onChange={(e) => setFenInput(e.target.value)}
                  placeholder="Paste a FEN position"
                  className="w-full px-4 py-3 rounded-input border border-border bg-surface-elevated text-sm font-mono focus:outline-none focus:ring-2 focus:ring-accent"
                />
                {fenError && <p className="text-xs text-blunder">{fenError}</p>}
                <button type="submit" className="btn-emerald-3d self-start px-4 py-2 rounded-input text-sm">
                  Load position
                </button>
              </form>
            )}

            {(status.over || analysis.phase !== "idle") && (
              <LabAnalysis
                phase={analysis.phase}
                progress={analysis.progress}
                record={analysis.record}
                error={analysis.error}
                onAnalyse={analyseGameNow}
                over={status.over}
              />
            )}
            {learned && (
              <p className="text-xs text-text-secondary px-1">
                Shared memory updated: the engine will remember {learned.avoided ? `${learned.avoided} mistake${learned.avoided === 1 ? "" : "s"} to avoid` : "this game's opening results"}
                {learned.avoided && learned.book ? " and the opening results" : ""}, for every player.
              </p>
            )}
          </div>

          {/* Side panel */}
          <div className="flex-1 w-full flex flex-col gap-5 min-w-0">
            {/* Opponent */}
            <section className="bg-surface border border-border rounded-card shadow-card p-5 flex flex-col gap-4">
              <h3 className="font-bold text-base">Opponent</h3>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-surface-elevated border border-border text-sm font-semibold">
                {[["strategic", "Strategic Engine"], ["stockfish", "Stockfish"]].map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => chooseOpponent(k)}
                    className={`py-2 rounded-lg transition-colors ${opponent === k ? "bg-surface shadow-sm text-text-primary" : "text-text-secondary hover:text-text-primary"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {opponent === "strategic" ? (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-xs text-text-secondary">
                    <span>Search depth</span>
                    <span className="font-mono">{depth} plies</span>
                  </div>
                  <input type="range" min={2} max={5} value={depth} onChange={(e) => setDepth(Number(e.target.value))} className="accent-[rgb(var(--accent))]" />
                  <p className="text-xs text-text-secondary">
                    A style opponent at roughly club level. Higher depth thinks longer (up to about 5 seconds a move).
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-surface-elevated border border-border text-xs font-semibold">
                    {SF_LEVELS.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => setSfLevel(l.id)}
                        className={`py-1.5 rounded-lg transition-colors ${sfLevel === l.id ? "bg-surface shadow-sm text-text-primary" : "text-text-secondary hover:text-text-primary"}`}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-text-secondary">Stockfish 18 in your browser. Even Casual is far stronger than most players.</p>
                </div>
              )}
              <div className="flex gap-2">
                {[["w", "Play White"], ["b", "Play Black"]].map(([s, label]) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => load(baseFen, s)}
                    className={`flex-1 py-2 rounded-input text-sm font-semibold border transition-colors ${
                      userSide === s ? "bg-accent-soft border-accent text-accent" : "bg-surface border-border text-text-secondary hover:border-border-strong"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </section>

            {/* Presets */}
            <section className="bg-surface border border-border rounded-card shadow-card p-5 flex flex-col gap-3">
              <h3 className="font-bold text-base">Start from</h3>
              <div className="flex flex-wrap gap-2">
                {PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => pickPreset(p)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                      presetId === p.id ? "bg-accent text-white border-accent" : "bg-surface border-border text-text-secondary hover:text-text-primary hover:border-border-strong"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              {preset && (
                <p className="text-xs text-text-secondary leading-relaxed">
                  <span className="font-semibold text-text-primary">{preset.tag}. </span>
                  {preset.note}
                </p>
              )}
            </section>

            {/* Telemetry */}
            <section className="bg-surface border border-border rounded-card shadow-card p-5 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-bold text-base">{opponent === "stockfish" ? "Engine telemetry" : "Active strategic plan"}</h3>
                <label className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
                  <input type="checkbox" className="accent-[rgb(var(--accent))]" checked={showArrow} onChange={(e) => setShowArrow(e.target.checked)} />
                  Show its move
                </label>
              </div>

              {!telemetry ? (
                <p className="text-sm text-text-secondary">Make a move. The engine will explain what it is doing here.</p>
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {mode && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-elevated border border-border text-xs font-semibold">
                        <span className={`w-1.5 h-1.5 rounded-full ${mode.dot}`} />
                        {mode.label}
                      </span>
                    )}
                    <span className="font-mono text-sm font-bold">{telemetry.move.san}</span>
                    {telemetry.score != null && <span className="font-mono text-xs text-text-secondary">{fmt(telemetry.score)}</span>}
                  </div>

                  {telemetry.themeLabel && (
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-accent">{telemetry.themeLabel}</span>
                        <span className="text-xs text-text-secondary">{telemetry.movesLeft} of {telemetry.planLength} moves left</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-border overflow-hidden">
                        <div className="h-full bg-accent rounded-full transition-all duration-500" style={{ width: `${planPct}%` }} />
                      </div>
                      <p className="text-xs text-text-secondary leading-relaxed">{telemetry.themeDesc}</p>
                    </div>
                  )}

                  <p className="text-xs text-text-secondary">{telemetry.reason}</p>

                  {telemetry.line?.length > 0 && (
                    <p className="text-xs font-mono text-text-secondary">Line: {telemetry.line.join(" ")}</p>
                  )}

                  {telemetry.depth > 0 && (
                    <p className="text-[0.6875rem] text-text-secondary font-mono">
                      depth {telemetry.depth}
                      {telemetry.nodes ? ` · ${telemetry.nodes.toLocaleString()} nodes` : ""}
                    </p>
                  )}

                  {telemetry.candidates?.length > 0 && (
                    <div className="rounded-input border border-border overflow-hidden">
                      <div className="px-3 py-1.5 bg-surface-elevated text-[0.6875rem] font-semibold text-text-secondary">Candidate moves it weighed</div>
                      {telemetry.candidates.map((c) => (
                        <div key={c.san} className="flex items-center justify-between px-3 py-1.5 border-t border-border text-xs font-mono">
                          <span className={c.san === telemetry.move.san ? "font-bold text-accent" : ""}>{c.san}</span>
                          <span className="text-text-secondary">{fmt(c.score)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Moves */}
            <section className="bg-surface border border-border rounded-card shadow-card p-5">
              <h3 className="font-bold text-base mb-3">Moves</h3>
              {history.length === 0 ? (
                <p className="text-sm text-text-secondary">No moves yet.</p>
              ) : (
                <div className="grid grid-cols-[2.5rem_1fr_1fr] gap-y-0.5 text-sm font-mono max-h-72 overflow-y-auto">
                  {pairs.map((r) => (
                    <div key={r.n} className="contents">
                      <span className="text-text-secondary py-1">{r.n}.</span>
                      <span className="py-1">{r.w ? r.w.san : "..."}</span>
                      <span className="py-1">{r.b ? r.b.san : ""}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
