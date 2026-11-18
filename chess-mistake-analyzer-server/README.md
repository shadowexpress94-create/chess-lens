# ChessLens API

Node/Express backend for ChessLens. Handles user accounts and persists
analyzed games/mistakes so history survives across visits — the frontend
does all the actual chess analysis (Stockfish runs client-side); this
server just stores results.

## Setup

1. **Create a Postgres database** (free tier works fine — Render, Railway,
   or Supabase all offer one):
   ```bash
   psql $DATABASE_URL -f src/db/schema.sql
   ```
2. **Configure environment variables:**
   ```bash
   cp .env.example .env
   # then edit .env with your real DATABASE_URL and a random JWT_SECRET
   ```
3. **Install and run:**
   ```bash
   npm install
   npm run dev   # nodemon, auto-restarts on changes
   # or: npm start
   ```

Server listens on `PORT` (default `4000`). Health check: `GET /api/health`.

## API reference

**Auth** (`/api/auth`)
- `POST /signup` — `{ email, password, chesscomUsername? }` → `{ token, user }`
- `POST /login` — `{ email, password }` → `{ token, user }`

**Games** (`/api/games`, all require `Authorization: Bearer <token>`)
- `POST /` — save one analyzed game + its flagged moves (upserts by chess.com game id)
- `GET /` — list the current user's analyzed games
- `GET /:id` — full detail for one game, including flagged moves
- `GET /stats/summary` — aggregated stats + mistakes ranked by frequency
  (this is what would power a "returning visit" dashboard, pulling from
  saved history instead of a fresh in-browser analysis run)

## Schema

Three tables — `users`, `games`, `mistakes` — matching the original
project plan. See `src/db/schema.sql` for the full definition. `mistakes`
rows are keyed to `games`, so "all blunders grouped by category" is a
simple indexed query (see the `stats/summary` route).

## What's next

- The frontend currently saves a game to the backend right after analyzing
  it (if the user is logged in) but the **Dashboard still reads from the
  in-memory analysis results of the current session**, not from
  `GET /stats/summary`. Wiring the dashboard to load from saved history on
  a returning visit (no re-analysis needed) is the natural next step.
- No password reset / email verification flow yet.
- CORS is currently wide open (`cors()` with no options) — lock this down
  to your actual frontend origin before deploying.

## AI coach (Gemini)
`POST /api/ai/explain` powers the "See deeper explanation" buttons. Stockfish (in the browser) supplies all chess facts; Gemini only
writes the explanation. Put your key in `.env`:

    GEMINI_API_KEY=your-key-from-aistudio.google.com
    GEMINI_MODEL=gemini-3.8-flash   # confirm the exact model name in AI Studio

The key never reaches the browser. The route has a per-IP rate limit and fixed prompts, but no login: fine for testing, add auth before going public.
