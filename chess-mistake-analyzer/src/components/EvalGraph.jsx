import { winningChances } from "../lib/chessUtils";
import { SEVERITY_HEX } from "./Badge";

const W = 600;
const H = 110;

/**
 * Who is winning over the course of the game (White's view; above the line = White better).
 * Click anywhere to jump to that move. Dots mark the player's own flagged moves.
 */
export default function EvalGraph({ evals, ply, onSelect, marks }) {
  const n = evals.length;
  if (n < 2) return null;

  const x = (i) => (i / (n - 1)) * W;
  const y = (cp) => H / 2 - (H / 2 - 6) * winningChances(cp);
  const line = evals.map((cp, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(cp).toFixed(1)}`).join(" ");
  const area = `${line} L${W},${H / 2} L0,${H / 2} Z`;

  function handleClick(e) {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    onSelect(Math.max(0, Math.min(n - 1, Math.round(ratio * (n - 1)))));
  }

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-[6.875rem] cursor-pointer rounded-input border border-border bg-surface"
      onClick={handleClick}
      role="img"
      aria-label="Evaluation graph. Click to jump to a move."
    >
      <path d={area} fill="rgb(var(--accent))" opacity="0.14" />
      <line x1="0" y1={H / 2} x2={W} y2={H / 2} stroke="rgb(var(--border))" strokeWidth="1" />
      <path d={line} fill="none" stroke="rgb(var(--accent))" strokeWidth="1.8" />
      <line x1={x(ply)} y1="0" x2={x(ply)} y2={H} stroke="rgb(var(--text-primary))" strokeWidth="1" opacity="0.5" />
      {marks.map((m) => (
        <circle key={m.ply} cx={x(m.ply)} cy={y(evals[m.ply])} r="4.5" fill={SEVERITY_HEX[m.severity]} stroke="rgb(var(--surface))" strokeWidth="1.5" />
      ))}
    </svg>
  );
}
