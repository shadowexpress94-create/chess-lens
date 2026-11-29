import { Chessboard } from "react-chessboard";
import { BOARD_THEMES, useBoardTheme } from "../lib/theme";

/**
 * react-chessboard v5 reads EVERYTHING from a single `options` object. The old v4 props
 * (`position=`, `boardWidth=`) are silently ignored, which is why the first version always
 * showed the starting position.
 *
 * Square colours follow the user's board theme (Slate or Sage, chosen in the nav);
 * pass `boardTheme` to force one.
 */
export default function Board({
  fen,
  orientation = "white",
  arrows = [],
  squareStyles = {},
  allowDragging = false,
  onPieceDrop,
  id = "board",
  maxWidth = 560,
  boardTheme,
  showNotation = true,
}) {
  const saved = useBoardTheme();
  const palette = BOARD_THEMES[boardTheme || saved] || BOARD_THEMES.slate;
  const notation = { fontSize: "11px", fontWeight: 700 };

  return (
    <div style={{ width: "100%", maxWidth }} className="select-none">
      <Chessboard
        options={{
          id,
          position: fen,
          boardOrientation: orientation,
          arrows,
          squareStyles,
          allowDragging,
          onPieceDrop,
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
