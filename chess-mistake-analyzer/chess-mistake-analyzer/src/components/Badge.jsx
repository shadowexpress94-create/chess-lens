export const SEVERITY_HEX = { Blunder: "#E84D4D", Mistake: "#F29926", Inaccuracy: "#EDCC33" };

const STYLES = {
  Blunder: "bg-blunder text-white",
  Mistake: "bg-mistake text-white",
  Inaccuracy: "bg-inaccuracy text-text-primary",
};

export default function Badge({ label, count }) {
  const style = STYLES[label] || "bg-accent text-white";
  return (
    <span className={`${style} text-[11px] font-semibold px-2.5 py-1 rounded-full whitespace-nowrap`}>
      {count != null ? `${count} ${label.toLowerCase()}${count === 1 ? "" : "s"}` : label}
    </span>
  );
}
