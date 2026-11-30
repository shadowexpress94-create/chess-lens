export const SEVERITY_HEX = { Blunder: "#E84D4D", Mistake: "#F29926", Inaccuracy: "#EDCC33" };

const STYLES = {
  Blunder: "bg-blunder/15 text-blunder",
  Mistake: "bg-mistake/15 text-mistake",
  Inaccuracy: "bg-inaccuracy/20 text-inaccuracy",
};

export default function Badge({ label, count }) {
  const style = STYLES[label] || "bg-accent-soft text-accent";
  return (
    <span className={`${style} text-[0.6875rem] font-bold px-2.5 py-1 rounded-full whitespace-nowrap`}>
      {count != null ? `${count} ${count === 1 ? label.toLowerCase() : label === "Inaccuracy" ? "inaccuracies" : label.toLowerCase() + "s"}` : label}
    </span>
  );
}
