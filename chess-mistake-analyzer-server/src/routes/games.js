import { Router } from "express";
import { query, pool } from "../db/pool.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

/**
 * Save one analyzed game and its flagged moves.
 * Body: { chesscomGameId, pgn, whiteUsername, blackUsername, result,
 *          timeClass, playedAt, accuracyEstimate, flaggedMoves: [...] }
 * Upserts on (user_id, chesscom_game_id) so re-analyzing doesn't duplicate.
 */
router.post("/", async (req, res) => {
  const {
    chesscomGameId, pgn, whiteUsername, blackUsername,
    result, timeClass, playedAt, accuracyEstimate, flaggedMoves = [],
  } = req.body;

  if (!chesscomGameId || !pgn) {
    return res.status(400).json({ error: "chesscomGameId and pgn are required." });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const gameResult = await client.query(
      `INSERT INTO games
         (user_id, chesscom_game_id, pgn, white_username, black_username, result, time_class, played_at, accuracy_estimate)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (user_id, chesscom_game_id)
       DO UPDATE SET pgn = EXCLUDED.pgn, accuracy_estimate = EXCLUDED.accuracy_estimate, analyzed_at = now()
       RETURNING id`,
      [req.userId, chesscomGameId, pgn, whiteUsername, blackUsername, result, timeClass, playedAt, accuracyEstimate]
    );
    const gameId = gameResult.rows[0].id;

    // Replace prior mistakes for this game (handles re-analysis)
    await client.query("DELETE FROM mistakes WHERE game_id = $1", [gameId]);

    for (const m of flaggedMoves) {
      await client.query(
        `INSERT INTO mistakes (game_id, move_number, color, san, severity, category, cp_loss, fen)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [gameId, m.moveNumber, m.color, m.san, m.severity, m.category, m.cpLoss, m.fen]
      );
    }

    await client.query("COMMIT");
    res.status(201).json({ gameId });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({ error: "Failed to save game." });
  } finally {
    client.release();
  }
});

/** List the current user's analyzed games (most recent first). */
router.get("/", async (req, res) => {
  const result = await query(
    `SELECT id, chesscom_game_id, white_username, black_username, result, time_class, played_at, accuracy_estimate, analyzed_at
     FROM games WHERE user_id = $1 ORDER BY played_at DESC NULLS LAST`,
    [req.userId]
  );
  res.json(result.rows);
});

/** Full detail for one game, including its flagged moves. */
router.get("/:id", async (req, res) => {
  const gameResult = await query(
    "SELECT * FROM games WHERE id = $1 AND user_id = $2",
    [req.params.id, req.userId]
  );
  if (gameResult.rows.length === 0) {
    return res.status(404).json({ error: "Game not found." });
  }
  const mistakesResult = await query(
    "SELECT * FROM mistakes WHERE game_id = $1 ORDER BY move_number ASC",
    [req.params.id]
  );
  res.json({ ...gameResult.rows[0], mistakes: mistakesResult.rows });
});

/**
 * Aggregated stats + ranked recurring mistakes across ALL of the user's
 * analyzed games — this is what powers the dashboard.
 */
router.get("/stats/summary", async (req, res) => {
  const statsResult = await query(
    `SELECT COUNT(*) AS games_analyzed, AVG(accuracy_estimate) AS avg_accuracy
     FROM games WHERE user_id = $1`,
    [req.userId]
  );

  const severityResult = await query(
    `SELECT m.severity, COUNT(*) AS count
     FROM mistakes m JOIN games g ON m.game_id = g.id
     WHERE g.user_id = $1
     GROUP BY m.severity`,
    [req.userId]
  );

  const rankedResult = await query(
    `SELECT m.category,
            COUNT(*) AS count,
            MAX(CASE m.severity WHEN 'Blunder' THEN 3 WHEN 'Mistake' THEN 2 ELSE 1 END) AS severity_rank
     FROM mistakes m JOIN games g ON m.game_id = g.id
     WHERE g.user_id = $1
     GROUP BY m.category
     ORDER BY count DESC`,
    [req.userId]
  );

  const severityMap = Object.fromEntries(severityResult.rows.map((r) => [r.severity, Number(r.count)]));

  res.json({
    gamesAnalyzed: Number(statsResult.rows[0].games_analyzed),
    avgAccuracy: Math.round(Number(statsResult.rows[0].avg_accuracy) || 0),
    blunders: severityMap["Blunder"] || 0,
    mistakes: severityMap["Mistake"] || 0,
    inaccuracies: severityMap["Inaccuracy"] || 0,
    ranked: rankedResult.rows.map((r) => ({
      category: r.category,
      count: Number(r.count),
      worstSeverity: ["", "Inaccuracy", "Mistake", "Blunder"][r.severity_rank],
    })),
  });
});

export default router;
