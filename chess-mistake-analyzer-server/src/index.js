import "dotenv/config";
import express from "express";
import cors from "cors";
import aiRoutes from "./routes/ai.js";
import { adminAuth } from "./firebaseAdmin.js";

const app = express();

// Set FRONTEND_ORIGIN on Render to your site, e.g. https://your-app.vercel.app (comma-separate several).
// If it is not set, any website can call this server.
const origins = (process.env.FRONTEND_ORIGIN || "")
  .split(",")
  .map((s) => s.trim().replace(/\/+$/, ""))
  .filter(Boolean);
app.use(cors(origins.length ? { origin: origins } : {}));
app.use(express.json({ limit: "1mb" }));

// Accounts and saved games now live in Firebase, so only the AI coach is left here.
app.use("/api/ai", aiRoutes);

app.get("/api/health", (req, res) =>
  res.json({
    ok: true,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    authConfigured: Boolean(adminAuth),
  })
);

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`ChessLens API listening on port ${PORT}`));
