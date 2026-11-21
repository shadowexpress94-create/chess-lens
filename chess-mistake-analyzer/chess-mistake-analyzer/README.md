# ChessLens — Chess Mistake Analyzer

Client-side chess.com game analyzer. Fetches your recent games, runs them
through Stockfish (in-browser, via WASM), ranks your recurring mistakes by
frequency, and gives tailored tips and opening suggestions.

## What's implemented (v1 / MVP)

- **Landing page** — chess.com username + game count input
- **chess.com fetch** (`src/lib/chesscom.js`) — real API calls to
  `api.chess.com/pub/player/.../games/archives`, walking backward through
  monthly archives until the requested game count is reached
- **Stockfish analysis** (`src/lib/engineWorker.js`, `src/lib/analyzeGame.js`)
  — real in-browser engine analysis via a Web Worker, using the
  single-threaded lite WASM build (no cross-origin-isolation headers needed)
- **Mistake classification** — blunder/mistake/inaccuracy thresholds by
  centipawn loss, plus a heuristic "why" tag (hung piece, missed tactic,
  king safety, endgame technique, etc.)
- **Aggregation & ranking** (`src/lib/aggregateMistakes.js`) — groups
  flagged moves by category across all analyzed games and ranks by
  frequency, with a canned tip per category
- **Dashboard, Game Review, Openings pages** — fully wired to real
  analysis output, matching the approved Figma mockups

## What's stubbed / next steps

- **Openings recommendations are static** (`src/pages/Openings.jsx`) — v1
  ships a curated fixed list. A real version should derive style
  (aggressive/tactical vs. positional) from the player's actual game data
  and select openings dynamically.
- **Mistake category tagging is heuristic, not deeply analyzed** — it
  infers "why" from simple position/move signals (e.g. "is the piece that
  just moved now capturable"), not full tactical pattern recognition.
  Good enough for v1 tips; a stronger version would use engine PV lines
  to detect the actual missed tactic.
- **No backend/accounts yet** — everything currently runs and stays in the
  browser tab (analysis results aren't saved between visits). Add a
  Node/Express + Postgres backend to persist history, matching the schema
  from the original project plan (`users`, `games`, `mistakes` tables).
- **No Lichess support yet** — chess.com only for v1, as agreed. Lichess
  has a similarly-shaped public API; a second adapter can be added next to
  `chesscom.js` producing the same internal game shape.
- **Performance ceiling** — client-side analysis realistically caps out
  around 20–30 games per session before it gets slow (depth 12 is used as
  a balance of speed/accuracy — see `analyzeGame.js`). Consider a soft
  warning in the UI past a certain game count.

## Running it

```bash
npm install
npm run dev
```

Then open the printed local URL. Enter any real chess.com username to
pull live games and analyze them — this hits the real chess.com API and
runs a real (if lite) Stockfish engine, so give it a few seconds per game.

## Stack

React + Vite, Tailwind CSS (tokens matched to the Figma file), React
Router, chess.js (move parsing/validation), react-chessboard (board
rendering), Stockfish WASM (single-threaded lite build) via Web Worker.

## New in this version
- Game review board now moves with Prev/Next (react-chessboard v5 needs its `options` prop).
- Dashboard -> "Review game by game" opens any single game's analysis.
- Practice page: puzzles from your own mistakes, Easy / Medium / Hard filter, hints.
- "See deeper explanation" buttons (need the server running with GEMINI_API_KEY).
- Openings: your record per opening, style-based suggestions, and a Learn page for every opening (Lichess open dataset).
- Tests: `node scripts/test-analysis.mjs`, `node scripts/test-openings.mjs`.

## Analysis method (v3)
- Stockfish 18 lite, depth 12, every position of every game. Win chance comes from the Lichess curve.
- Every move of BOTH players is labelled with chess.com's published expected-points bands: Best, Excellent (<0.02), Good (<0.05), Inaccuracy (<0.10), Mistake (<0.20), Blunder (>=0.20). Book comes from the Lichess openings list.
- Accuracy uses Lichess's published method (harmonic + volatility-weighted mean). Chess.com's CAPS2 is proprietary and stricter, so numbers will not match.
- Not implemented: Great, Brilliant, Miss.
