const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:4000/api";

function authHeaders() {
  const token = localStorage.getItem("chesslens_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function handle(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed.");
  return data;
}

export async function signup(email, password, chesscomUsername) {
  const res = await fetch(`${API_BASE}/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, chesscomUsername }),
  });
  const data = await handle(res);
  localStorage.setItem("chesslens_token", data.token);
  return data.user;
}

export async function login(email, password) {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await handle(res);
  localStorage.setItem("chesslens_token", data.token);
  return data.user;
}

export function logout() {
  localStorage.removeItem("chesslens_token");
}

export function isLoggedIn() {
  return !!localStorage.getItem("chesslens_token");
}

/** Save one analyzed game (upserts by chess.com game id). */
export async function saveGame(gameData) {
  const res = await fetch(`${API_BASE}/games`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(gameData),
  });
  return handle(res);
}

/** Fetch aggregated stats + ranked mistakes across all saved games. */
export async function getStatsSummary() {
  const res = await fetch(`${API_BASE}/games/stats/summary`, {
    headers: authHeaders(),
  });
  return handle(res);
}

/** Fetch the user's list of previously analyzed games. */
export async function listSavedGames() {
  const res = await fetch(`${API_BASE}/games`, { headers: authHeaders() });
  return handle(res);
}

/** Fetch full detail (including moves) for one saved game. */
export async function getSavedGame(id) {
  const res = await fetch(`${API_BASE}/games/${id}`, { headers: authHeaders() });
  return handle(res);
}
