import { useState } from "react";
import { useNavigate } from "react-router-dom";
import Nav from "../components/Nav";

export default function Landing() {
  const [username, setUsername] = useState("");
  const [count, setCount] = useState(20);
  const [all, setAll] = useState(false);
  const [error, setError] = useState(null);
  const navigate = useNavigate();

  function handleSubmit(e) {
    e.preventDefault();
    if (!username.trim()) {
      setError("Enter a chess.com username to continue.");
      return;
    }
    setError(null);
    navigate("/analyzing", {
      state: { username: username.trim(), maxGames: all ? Infinity : Math.max(1, Number(count) || 1) },
    });
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Nav />

      <main className="flex-1 flex flex-col items-center pt-16 md:pt-24 px-6 md:px-16 text-center">
        <h1 className="text-4xl md:text-[3.5rem] leading-[1.1] font-extrabold tracking-tight max-w-[47.5rem] rise">
          Find the mistakes
          <br />
          you keep <span className="keyword-accent">repeating.</span>
        </h1>
        <p className="rise mt-5 text-lg leading-relaxed text-text-secondary max-w-[37.5rem]" style={{ "--d": ".08s" }}>
          Enter your chess.com username. We analyze your games with Stockfish, rank the mistakes you repeat most,
          and give you puzzles, explanations and openings to fix them.
        </p>

        <form
          onSubmit={handleSubmit}
          style={{ "--d": ".16s" }} className="rise mt-12 w-full max-w-[32.5rem] bg-surface border border-border rounded-card shadow-card p-8 md:p-10 flex flex-col gap-5 text-left"
        >
          <div>
            <label htmlFor="username" className="text-[0.8125rem] font-medium text-text-secondary">
              chess.com username
            </label>
            <input
              id="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. MagnusCarlsen"
              className="mt-2 w-full px-4 py-3 rounded-input border border-border bg-surface-elevated text-sm placeholder:text-text-secondary focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>

          <div>
            <label htmlFor="count" className="text-[0.8125rem] font-medium text-text-secondary">
              how many recent games to analyze
            </label>
            <input
              id="count"
              type="number"
              min={1}
              disabled={all}
              value={count}
              onChange={(e) => setCount(e.target.value)}
              className="mt-2 w-full px-4 py-3 rounded-input border border-border bg-surface-elevated text-sm focus:outline-none focus:ring-2 focus:ring-accent disabled:opacity-50"
            />
            <label className="mt-3 flex items-center gap-2 text-sm text-text-secondary">
              <input type="checkbox" className="accent-[rgb(var(--accent))]" checked={all} onChange={(e) => setAll(e.target.checked)} />
              Analyze every game available (slow: roughly 10 to 20 seconds per game)
            </label>
          </div>

          {error && <p className="text-sm text-blunder">{error}</p>}

          <button
            type="submit"
            className="btn-emerald-3d w-full py-3.5 rounded-input text-sm"
          >
            Analyze my games
          </button>
        </form>
      </main>

      <footer className="border-t border-border px-6 md:px-16 py-6 mt-16 flex items-center justify-between text-[0.8125rem] text-text-secondary">
        <span>ChessLens</span>
        <span>Not affiliated with Chess.com</span>
      </footer>
    </div>
  );
}
