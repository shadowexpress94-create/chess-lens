import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Nav from "../components/Nav";
import { FIRST_BATCH, startAnalysis, stopAnalysis, useJob } from "../lib/analysisJob";

// This page only starts the job and shows progress for the FIRST batch. As soon as FIRST_BATCH games
// are ready it opens the dashboard; the rest keep analysing in the background (see analysisJob.js).
export default function Analyzing() {
  const { state } = useLocation();
  const navigate = useNavigate();
  const job = useJob();

  useEffect(() => {
    if (!state?.username) {
      navigate("/");
      return;
    }
    // Safe under React StrictMode: starting the same request twice is ignored.
    startAnalysis({ username: state.username, maxGames: state.maxGames });
  }, [state, navigate]);

  const target = Math.min(FIRST_BATCH, job.total) || FIRST_BATCH;
  const ready = job.games >= target && job.total > 0;
  const finished = job.status === "done" || job.status === "stopped";

  useEffect(() => {
    if (ready || (finished && job.games > 0)) navigate("/dashboard", { replace: true });
  }, [ready, finished, job.games, navigate]);

  const error = job.status === "error" ? job.error : null;
  const overall = job.total ? Math.min(100, Math.round(((job.processed + job.partial) / target) * 100)) : 3;
  const minutes = job.etaSeconds != null ? Math.max(1, Math.round(job.etaSeconds / 60)) : null;

  return (
    <div className="min-h-screen flex flex-col">
      <Nav />
      <main className="flex-1 flex flex-col items-center pt-16 md:pt-24 px-6 md:px-16 text-center gap-8">
        <div>
          <h1 className="text-[2rem] font-extrabold tracking-tight">Analyzing your <span className="keyword-accent">games</span>...</h1>
          <p className="mt-2 text-sm text-text-secondary max-w-[32.5rem]">
            {error
              ? error
              : job.total
              ? `Getting your first ${target} games ready (${Math.min(job.processed, target)} of ${target}). Your results open as soon as they are done, and the rest keep analyzing in the background.${
                  minutes ? ` About ${minutes} min left in total.` : ""
                }`
              : `Fetching your games from chess.com${job.fetched ? ` (${job.fetched} found)` : ""}...`}
          </p>
        </div>

        {error ? (
          <button
            onClick={() => navigate("/")}
            className="btn-emerald-3d px-5 py-2.5 rounded-input text-sm"
          >
            Back to start
          </button>
        ) : (
          <div className="w-full max-w-[37.5rem] h-2.5 bg-border rounded-full overflow-hidden">
            <div className="h-full bg-accent rounded-full transition-all duration-300 shimmer" style={{ width: `${overall}%` }} />
          </div>
        )}

        {!error && job.total > 0 && (
          <button
            onClick={() => {
              stopAnalysis();
              navigate(job.games > 0 ? "/dashboard" : "/");
            }}
            className="text-sm font-medium text-text-secondary hover:text-text-primary"
          >
            Stop and {job.games > 0 ? "see results so far" : "go back"}
          </button>
        )}
      </main>
    </div>
  );
}
