import { useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Chessboard } from "react-chessboard";
import { BOARD_THEMES, useBoardTheme } from "../lib/theme";

/**
 * react-chessboard v5 reads EVERYTHING from a single `options` object. The old v4 props
 * (`position=`, `boardWidth=`) are silently ignored, which is why the first version always
 * showed the starting position.
 *
 * Square colours follow the user's board theme (Slate or Sage, chosen in the nav);
 * pass `boardTheme` to force one.
 *
 * Moving pieces (only when `allowDragging` and `onPieceDrop` are both given):
 *  - drag a piece, or tap it to select it. Its legal moves show as dots (captures as rings).
 *  - tap a highlighted square to move there. Tapping any other square does nothing.
 *  - tap another of your own pieces to switch to it, tap the selected piece again to deselect.
 * Both ways go through `onPieceDrop({ sourceSquare, targetSquare })`, so pages need no extra code.
 * `playerColor` ("w" | "b") limits which side can be picked up; without it, the side to move can.
 */

const SELECT_BG = "rgba(255, 214, 0, 0.5)";
const MARK = "rgba(17, 24, 39, 0.3)";
const DOT = `radial-gradient(circle, ${MARK} 0, ${MARK} 18%, transparent 20%)`;
const RING = `radial-gradient(circle, transparent 0, transparent 60%, ${MARK} 62%)`;

const rem = (v) => (typeof v === "number" ? `${v / 16}rem` : v);

// A parent may colour a square with the `background` shorthand; mixing that with backgroundImage warns in React.
function plain(style) {
  if (!style || !("background" in style)) return style;
  const { background, ...rest } = style;
  return rest.backgroundColor ? rest : { ...rest, backgroundColor: background };
}

export default function Board({
  fen,
  orientation = "white",
  arrows = [],
  squareStyles = {},
  allowDragging = false,
  onPieceDrop,
  playerColor,
  id = "board",
  maxWidth,
  boardTheme,
  showNotation = true,
}) {
  const saved = useBoardTheme();
  const palette = BOARD_THEMES[boardTheme || saved] || BOARD_THEMES.slate;
  const notation = { fontSize: "0.6875rem", fontWeight: 700 };

  const interactive = allowDragging && typeof onPieceDrop === "function";
  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return null;
    }
  }, [fen]);

  // The selection belongs to one position: when the position changes it is simply ignored.
  const [pick, setPick] = useState(null); // { fen, square }
  const sel = interactive && pick && pick.fen === fen ? pick.square : null;
  const dragAt = useRef(0);

  const targets = useMemo(() => {
    const map = new Map(); // destination square -> is it a capture?
    if (!sel || !chess) return map;
    for (const m of chess.moves({ square: sel, verbose: true })) map.set(m.to, Boolean(m.captured) || m.flags.includes("e"));
    return map;
  }, [sel, chess]);

  const colorOf = (piece) => piece?.pieceType?.[0]; // "wP" -> "w"
  const canPick = (piece) => {
    const c = colorOf(piece);
    return Boolean(chess) && Boolean(c) && c === chess.turn() && (!playerColor || c === playerColor);
  };

  function attempt(from, to) {
    const p = chess.get(from);
    return onPieceDrop({ piece: { pieceType: p ? p.color + p.type.toUpperCase() : "" }, sourceSquare: from, targetSquare: to });
  }

  function onSquareClick({ piece, square }) {
    if (!interactive || !chess) return;
    if (sel && targets.has(square)) {
      setPick(null);
      attempt(sel, square);
      return;
    }
    if (piece && canPick(piece)) {
      if (sel !== square) setPick({ fen, square });
      else if (Date.now() - dragAt.current > 400) setPick(null); // a drag start must not undo itself
    }
    // Any other square: nothing happens and the selection stays.
  }

  function onPieceDrag({ piece, square }) {
    if (!interactive || !square || !canPick(piece)) return;
    dragAt.current = Date.now();
    setPick({ fen, square });
  }

  function handleDrop(args) {
    setPick(null);
    return onPieceDrop(args);
  }

  const styles = useMemo(() => {
    const out = {};
    for (const [sq, st] of Object.entries(squareStyles)) out[sq] = plain(st);
    if (sel) out[sel] = { ...(out[sel] || {}), backgroundColor: SELECT_BG };
    for (const [sq, capture] of targets) out[sq] = { ...(out[sq] || {}), backgroundImage: capture ? RING : DOT, cursor: "pointer" };
    return out;
  }, [squareStyles, sel, targets]);

  return (
    <div style={maxWidth != null ? { maxWidth: rem(maxWidth) } : undefined} className={`board-fit mx-auto select-none ${maxWidth == null ? "board-fit-auto" : ""}`}>
      <Chessboard
        options={{
          id,
          position: fen,
          boardOrientation: orientation,
          arrows,
          squareStyles: styles,
          allowDragging,
          canDragPiece: interactive ? ({ piece }) => canPick(piece) : undefined,
          onPieceDrop: interactive ? handleDrop : onPieceDrop,
          onPieceDrag,
          onSquareClick,
          allowDrawingArrows: false,
          showNotation,
          animationDurationInMs: 160,
          lightSquareStyle: { backgroundColor: palette.light },
          darkSquareStyle: { backgroundColor: palette.dark },
          lightSquareNotationStyle: { ...notation, color: palette.dark },
          darkSquareNotationStyle: { ...notation, color: palette.light },
          boardStyle: { borderRadius: "10px", overflow: "hidden", boxShadow: "var(--shadow-board)" },
        }}
      />
    </div>
  );
}
