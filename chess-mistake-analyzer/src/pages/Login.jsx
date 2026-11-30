import { useState } from "react";
import { useNavigate } from "react-router-dom";
import Nav from "../components/Nav";
import { login, signup } from "../lib/api";

export default function Login() {
  const [mode, setMode] = useState("login"); // "login" | "signup"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [chesscomUsername, setChesscomUsername] = useState("");
  const [error, setError] = useState(null);
  const navigate = useNavigate();

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    try {
      if (mode === "signup") {
        await signup(email, password, chesscomUsername || undefined);
      } else {
        await login(email, password);
      }
      navigate("/");
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Nav backLink={{ to: "/", label: "Back" }} />
      <main className="flex-1 flex items-start justify-center pt-16 sm:pt-24 px-4 sm:px-16">
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-[27.5rem] bg-surface border border-border rounded-card shadow-card shadow-card p-6 sm:p-10 flex flex-col gap-5"
        >
          <div>
            <h1 className="text-xl font-bold">{mode === "signup" ? "Create an account" : "Sign in"}</h1>
            <p className="mt-1 text-sm text-text-secondary">
              Save your analysis history across visits.
            </p>
          </div>

          <div>
            <label className="text-[0.8125rem] font-medium text-text-secondary">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-2 w-full px-4 py-3 rounded-input border border-border bg-surface-elevated text-sm focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>

          <div>
            <label className="text-[0.8125rem] font-medium text-text-secondary">Password</label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-2 w-full px-4 py-3 rounded-input border border-border bg-surface-elevated text-sm focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>

          {mode === "signup" && (
            <div>
              <label className="text-[0.8125rem] font-medium text-text-secondary">
                chess.com username (optional)
              </label>
              <input
                type="text"
                value={chesscomUsername}
                onChange={(e) => setChesscomUsername(e.target.value)}
                className="mt-2 w-full px-4 py-3 rounded-input border border-border bg-surface-elevated text-sm focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>
          )}

          {error && <p className="text-sm text-blunder">{error}</p>}

          <button
            type="submit"
            className="btn-emerald-3d w-full py-3.5 rounded-input text-sm"
          >
            {mode === "signup" ? "Create account" : "Sign in"}
          </button>

          <button
            type="button"
            onClick={() => setMode(mode === "signup" ? "login" : "signup")}
            className="text-[0.8125rem] text-text-secondary hover:text-text-primary"
          >
            {mode === "signup" ? "Already have an account? Sign in" : "New here? Create an account"}
          </button>
        </form>
      </main>
    </div>
  );
}
