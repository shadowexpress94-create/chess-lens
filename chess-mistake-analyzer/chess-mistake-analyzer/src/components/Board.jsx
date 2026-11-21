import { Chessboard } from "react-chessboard";

/**
 * react-chessboard v5 reads EVERYTHING from a single `options` object. The old v4 props
 * (`position=`, `boardWidth=`) are silently ignored, which is why the first version always
 * showed the starting position.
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
}) {
  return (
    <div style={{ width: "100%", maxWidth }}>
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
          animationDurationInMs: 150,
          lightSquareStyle: { backgroundColor: "#EEF0F6" },
          darkSquareStyle: { backgroundColor: "#8C9AB8" },
          boardStyle: { borderRadius: "10px", overflow: "hidden", boxShadow: "0 4px 16px rgba(0,0,0,0.08)" },
        }}
      />
    </div>
  );
}
