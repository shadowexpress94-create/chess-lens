// The AI coach. The browser never talks to Gemini directly: it asks the ChessLens server, which
// holds the API key. (A key placed in front-end code can be read by anyone who opens the site.)

import { getIdToken } from "./auth";

const rawBase = (import.meta.env.VITE_API_BASE || "http://localhost:4000/api").trim().replace(/\/+$/, "");
const API_BASE = rawBase.endsWith("/api") ? rawBase : `${rawBase}/api`;

async function postExplain(body, token) {
  try {
    return await fetch(`${API_BASE}/ai/explain`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(
      "Couldn't reach the ChessLens server. Check that it is running and VITE_API_BASE points to it."
    );
  }
}

/** `body` is { kind: "move" | "category" | "opening", ...facts }. Returns the explanation text. */
export async function askCoach(body) {
  const token = await getIdToken();
  if (!token) throw new Error("Please sign in to use the AI coach.");
  let res = await postExplain(body, token);
  if (res.status === 401) {
    const fresh = await getIdToken(true);
    if (fresh) res = await postExplain(body, fresh);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `The AI coach returned an error (${res.status}).`);
  return data.text;
}
