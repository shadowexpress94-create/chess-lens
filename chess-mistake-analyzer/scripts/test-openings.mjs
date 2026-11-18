import fs from "node:fs";
import assert from "node:assert/strict";
import { Chess } from "chess.js";

// loadOpenings uses dynamic JSON import, which Node can't do without an assertion; read the file directly.
const list = JSON.parse(fs.readFileSync(new URL("../src/data/openings.json", import.meta.url)));
// buildIndex isn't exported, so rebuild via the loader with a patched import path:
const db = await (async () => {
  const src = fs.readFileSync(new URL("../src/lib/openings.js", import.meta.url), "utf8")
    .replace('import("../data/openings.json")', `Promise.resolve({default: ${JSON.stringify(list)}})`);
  const m = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
  return { m, db: await m.loadOpenings() };
})();
const { m, db: D } = db;

let n = 0;
for (const side of ["w", "b"]) for (const style of Object.keys(m.SUGGESTIONS)) for (const s of m.SUGGESTIONS[style][side]) {
  assert.ok(m.findByName(D, s.name), `missing suggestion: ${s.name}`); n++;
}
console.log(`ok: all ${n} suggested openings exist`);

const sans = (pgnMoves) => { const c = new Chess(); return pgnMoves.split(" ").map((x) => c.move(x).san); };
const it = m.detectOpening(D, sans("e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6"));
assert.match(it.name, /Italian/); console.log("ok: detects", it.name);

// every family root a user could be sent to must resolve
const fams = new Set(D.entries.map((e) => e.family));
for (const f of fams) assert.ok(m.findBySlug(D, D.entries.find((e) => e.family === f).slug), f);
console.log("ok: slugs resolve for", fams.size, "families");
const stats = m.summarizeOpenings([{ pgn: "", userColor: "w", outcome: "win", accuracy: 90, opening: { name: it.name, family: it.family, slug: it.slug, eco: it.eco } }], D);
for (const r of [...stats.w, ...stats.b]) assert.ok(m.findBySlug(D, r.slug), "family slug " + r.slug);
console.log("ok: summary rows link to real pages", JSON.stringify(stats.w[0]));
