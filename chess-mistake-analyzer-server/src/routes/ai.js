import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";

// Gemini proxy. The API key lives only here, on the server. The browser sends engine FACTS;
// we wrap them in our own fixed prompt so this endpoint can't be used as a free general-purpose chatbot.

const router = Router();

const SYSTEM_PROMPT = `You are a friendly, concise chess coach explaining a player's mistake to them.
Rules:
- Use ONLY the engine facts provided. Never calculate your own variations, never invent moves or evaluations.
- If the facts don't say why something happened, say what the engine's line shows rather than guessing.
- Plain text only, no markdown, no bullet symbols. Short paragraphs. Speak directly to the player ("you").
- Finish with one concrete habit they can use next game.
- Keep it under 180 words.`;

const clip = (v, n = 400) => String(v ?? "").slice(0, n);
const line = (arr) => (Array.isArray(arr) ? arr.slice(0, 10).map((s) => clip(s, 12)).join(" ") : "");

function evalText(cp) {
  if (typeof cp !== "number") return "unknown";
  if (Math.abs(cp) >= 9000) return cp > 0 ? "winning (forced mate)" : "losing (forced mate against)";
  return `${cp >= 0 ? "+" : ""}${(cp / 100).toFixed(1)} pawns`;
}

function describeMove(m) {
  return [
    `Move ${Number(m.moveNumber) || "?"} as ${clip(m.colour, 8)}. Severity: ${clip(m.severity, 20)}. Category: ${clip(m.category, 40)}.`,
    `Position (FEN) before the move: ${clip(m.positionBeforeFEN, 100)}`,
    `The player played: ${clip(m.playedMove, 12)}. Engine's best move: ${clip(m.engineBestMove, 12)}.`,
    `Engine's best line: ${line(m.engineBestLine)}`,
    `Line after the played move: ${line(m.lineAfterPlayedMove)}`,
    `Evaluation for the player before: ${evalText(m.evalBeforeForPlayer)}; after: ${evalText(m.evalAfterForPlayer)}.`,
  ].join("\n");
}

function buildPrompt(body) {
  switch (body?.kind) {
    case "move":
      return `Explain this mistake and how to avoid it.\n${describeMove(body)}`;
    case "category": {
      const examples = Array.isArray(body.examples) ? body.examples.slice(0, 3) : [];
      return (
        `The player keeps making this kind of mistake: "${clip(body.category, 40)}" (${Number(body.occurrences) || 0} times in their games). ` +
        `Explain what usually causes it and a practical way to stop, using these real examples from their games.\n\n` +
        examples.map((e, i) => `Example ${i + 1}:\n${describeMove(e)}`).join("\n\n")
      );
    }
    case "opening":
      return (
        `Explain the chess opening "${clip(body.name, 80)}" (ECO ${clip(body.eco, 4)}), main line: ${clip(body.moves, 300)}. ` +
        `Cover the main ideas for both sides, typical plans, and who it suits. Don't add moves beyond those given.`
      );
    default:
      return null;
  }
}

// Simple per-user rate limit (in memory) and bounded response cache. Fine for testing; use Redis etc. in production.
const hits = new Map();
const RATE = 20; // requests per minute per user
function limited(userKey) {
  const now = Date.now();
  const recent = (hits.get(userKey) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(userKey, recent);
  if (hits.size > 1000) {
    for (const [k, times] of hits) {
      if (!times.length || now - times[times.length - 1] >= 60_000) hits.delete(k);
    }
  }
  return recent.length > RATE;
}
const cache = new Map();
const MAX_CACHE = 500;

function extractText(data) {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts
    .filter((p) => !p?.thought && typeof p?.text === "string")
    .map((p) => p.text)
    .join("")
    .trim();
}

function buildGenerationConfig(model) {
  const config = { maxOutputTokens: 4096 };
  // Gemini 3.x/4.x deprecate temperature and default to medium thinking; LOW keeps explanations fast and reliable.
  if (/^gemini-[34]/i.test(model)) {
    const rawLevel = (process.env.GEMINI_THINKING_LEVEL || "LOW").trim().toUpperCase();
    const level = ["LOW", "MEDIUM", "HIGH"].includes(rawLevel) ? rawLevel : "LOW";
    config.thinkingConfig = { thinkingLevel: level };
  }
  return config;
}

router.post("/explain", requireAuth, async (req, res) => {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    return res.status(503).json({ error: "The AI coach isn't set up yet. Add GEMINI_API_KEY to the server's .env file (or Render environment) and restart it." });
  }
  if (limited(req.userId || req.ip)) return res.status(429).json({ error: "Too many requests. Wait a minute and try again." });

  const prompt = buildPrompt(req.body);
  if (!prompt) return res.status(400).json({ error: "Unknown request type." });

  const model = (process.env.GEMINI_MODEL || "gemini-3.8-flash").trim().replace(/^models\//, "");
  const cacheKey = `${model}\n${prompt}`;
  if (cache.has(cacheKey)) return res.json({ text: cache.get(cacheKey), cached: true });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: buildGenerationConfig(model),
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const apiStatus = data?.error?.status || "";
      const apiMsg = data?.error?.message || "";
      console.error("Gemini error", { model, status: r.status, apiStatus, message: apiMsg });
      if (r.status === 404) {
        return res.status(502).json({ error: `Gemini doesn't know the model "${model}". Set GEMINI_MODEL on the server to a model listed in Google AI Studio.` });
      }
      if (r.status === 401 || r.status === 403) {
        return res.status(502).json({ error: "Gemini rejected the API key or project permissions. Check GEMINI_API_KEY and billing/access in Google AI Studio." });
      }
      if (r.status === 400) {
        const hint = apiMsg ? ` (${apiMsg.slice(0, 160)})` : "";
        return res.status(502).json({ error: `Gemini rejected the request${hint}` });
      }
      if (r.status === 429) return res.status(429).json({ error: "Gemini's quota is used up for now. Try again shortly." });
      if (r.status === 503) return res.status(503).json({ error: "Gemini is temporarily busy. Try again in a moment." });
      return res.status(502).json({ error: "The AI service had a problem. Try again." });
    }
    const text = extractText(data);
    if (!text) {
      const finishReason = data?.candidates?.[0]?.finishReason;
      const blockReason = data?.promptFeedback?.blockReason;
      console.error("Gemini empty response", { model, finishReason, blockReason });
      return res.status(502).json({ error: "The AI coach returned an empty answer. Try again." });
    }
    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
    cache.set(cacheKey, text);
    res.json({ text });
  } catch (err) {
    const timeout = err?.name === "TimeoutError" || err?.name === "AbortError";
    console.error("Gemini fetch failed", { model, timeout, message: err?.message });
    res.status(504).json({ error: timeout ? "The AI coach took too long. Try again." : "Couldn't reach the AI service." });
  }
});

export default router;
