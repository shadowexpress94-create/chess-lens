// Runs the Strategic Engine off the main thread so the page stays smooth while it thinks.
// Messages in:  { type: "reset" } | { type: "think", fen, depth, requestId, memory? }
// Messages out: { type: "reset_ok" } | { type: "move_result", requestId, result }

import { StrategicChessEngine } from "./strategicEngine";

const engine = new StrategicChessEngine();

self.onmessage = (e) => {
  const { type, fen, depth, requestId, memory } = e.data || {};
  if (type === "reset") {
    engine.reset();
    self.postMessage({ type: "reset_ok" });
  } else if (type === "think") {
    let result;
    try {
      result = engine.chooseMove(fen, depth, memory);
    } catch (err) {
      result = { move: null, error: String(err?.message || err) };
    }
    self.postMessage({ type: "move_result", requestId, result });
  }
};
