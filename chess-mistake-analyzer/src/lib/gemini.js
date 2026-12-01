// The AI coach. The browser never talks to Gemini directly: it asks the ChessLens server, which
// holds the API key. (A key placed in front-end code can be read by anyone who opens the site.)

import { getIdToken } from "./auth";

const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:4000/api";

/** `body` is { kind: "move" | "category" | "opening", ...facts }. Returns the explanation text. */
export async function askCoach(body) {
  let res;
  const token = await getIdToken();
  try {
    res = await fetch(`${API_BASE}/ai/explain`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(
      "Couldn't reach the ChessLens server. Start it (npm run dev in the server folder) to get AI explanations."
    );
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `The AI coach returned an error (${res.status}).`);
  return data.text;
}
