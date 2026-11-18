import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import authRoutes from "./routes/auth.js";
import gamesRoutes from "./routes/games.js";
import aiRoutes from "./routes/ai.js";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json({ limit: "5mb" })); // PGNs + batches of flagged moves can be sizeable

app.use("/api/auth", authRoutes);
app.use("/api/games", gamesRoutes);
app.use("/api/ai", aiRoutes);

app.get("/api/health", (req, res) => res.json({ ok: true }));

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`ChessLens API listening on port ${PORT}`));
