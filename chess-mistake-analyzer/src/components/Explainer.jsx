import { useEffect, useRef, useState } from "react";
import { askCoach } from "../lib/gemini";
import { getCachedExplanation, setCachedExplanation } from "../lib/store";

/**
 * "See deeper explanation" button + the AI coach's answer.
 * `request` is the facts sent to the server; `cacheKey` makes sure the same question is only paid for once.
 */
export default function Explainer({ request, cacheKey, label = "See deeper explanation" }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(() => getCachedExplanation(cacheKey));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const keyRef = useRef(cacheKey);

  useEffect(() => {
    keyRef.current = cacheKey;
    setOpen(false);
    setText(getCachedExplanation(cacheKey));
    setLoading(false);
    setError(null);
  }, [cacheKey]);

  async function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (text || loading) return;
    setLoading(true);
    setError(null);
    const requestedKey = cacheKey;
    try {
      const answer = await askCoach(request);
      setCachedExplanation(requestedKey, answer);
      if (keyRef.current === requestedKey) setText(answer);
    } catch (err) {
      if (keyRef.current === requestedKey) setError(err.message);
    } finally {
      if (keyRef.current === requestedKey) setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="self-start text-[0.8125rem] font-semibold text-accent hover:text-accent-hover"
      >
        {open ? "Hide explanation" : label}
      </button>

      {open && (
        <div className="rounded-input border border-border bg-surface-elevated p-4 text-sm leading-relaxed text-text-primary">
          {loading && <p className="text-text-secondary">Your coach is looking at the engine's analysis...</p>}
          {error && (
            <div className="flex flex-col gap-2">
              <p className="text-blunder">{error}</p>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setError(null);
                }}
                className="self-start text-[0.8125rem] font-semibold text-accent hover:text-accent-hover"
              >
                Close and try again
              </button>
            </div>
          )}
          {text && (
            <div className="flex flex-col gap-3">
              {text
                .split(/\n{2,}/)
                .filter(Boolean)
                .map((para, i) => (
                  <p key={i} className="whitespace-pre-line">
                    {para}
                  </p>
                ))}
              <p className="text-xs text-text-secondary">
                Written by an AI coach from Stockfish's analysis. The moves and evaluations come from the
                engine; the wording is the AI's.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
