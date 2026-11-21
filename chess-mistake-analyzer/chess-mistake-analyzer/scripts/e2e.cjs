const { chromium } = require("playwright");
const SH = process.env.SHOTS;
const pgn = (w, b, moves, res) => `[Event "Live Chess"]\n[White "${w}"]\n[Black "${b}"]\n[Result "${res}"]\n\n${moves} ${res}`;
const games = [
  { url: "https://www.chess.com/game/live/1", rules: "chess", time_class: "rapid", end_time: 1700000000,
    white: { username: "tester", rating: 800, result: "win" }, black: { username: "foe", rating: 790, result: "checkmated" },
    pgn: pgn("tester","foe","1. e4 e5 2. Qh5 Nc6 3. Qxe5 Nxe5 4. Nf3 d6 5. d4 Nxf3+ 6. gxf3 Be6 7. Bb5+ c6 8. Bc4 Bxc4","0-1") },
  { url: "https://www.chess.com/game/live/2", rules: "chess", time_class: "rapid", end_time: 1700000100,
    white: { username: "foe", rating: 800, result: "win" }, black: { username: "tester", rating: 790, result: "checkmated" },
    pgn: pgn("foe","tester","1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#","1-0") },
];
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1300, height: 1000 } });
  const errs = []; p.on("pageerror", e => errs.push(e.message)); p.on("console", m => m.type()==="error" && errs.push(m.text()));
  await p.route("https://api.chess.com/**", r => {
    const u = r.request().url();
    const body = u.endsWith("/archives") ? { archives: ["https://api.chess.com/pub/player/tester/games/2023/11"] } : { games };
    r.fulfill({ status: 200, contentType: "application/json", headers: {"access-control-allow-origin":"*"}, body: JSON.stringify(body) });
  });
  await p.goto("http://localhost:4173/");
  await p.fill("input[type=text], input:not([type])", "tester");
  await p.click("button[type=submit]");
  await p.waitForURL("**/dashboard", { timeout: 180000 });
  await p.waitForTimeout(500);
  await p.screenshot({ path: SH + "/1-dashboard.png", fullPage: true });
  console.log("DASH text:", (await p.innerText("main")).slice(0, 500).replace(/\n+/g," | "));

  // per-game list -> game review
  await p.click("a[href^='/game/'] >> nth=-1").catch(()=>{});
  const links = await p.$$eval("a[href^='/game/']", a => a.map(x => x.getAttribute("href")));
  console.log("game links:", links.length, links.slice(0,4));
  await p.goto("http://localhost:4173" + links[links.length-1].split("?")[0]);
  await p.waitForSelector("[data-square], svg", { timeout: 15000 });
  const sig = async () => (await p.$$eval("[data-piece]", e => e.map(x => x.getAttribute("data-piece") + x.closest("[data-square]")?.getAttribute("data-square")).sort().join(",")));
  const s0 = await sig();
  const next = p.getByRole("button", { name: /next/i }).first();
  await next.click(); await next.click(); await next.click();
  await p.waitForTimeout(400);
  const s1 = await sig();
  console.log("BOARD pieces counted:", s0.split(",").length, "| changed after Next x3:", s0 !== s1);
  await p.screenshot({ path: SH + "/2-review.png", fullPage: true });
  const dots = await p.$$eval("[data-ply] span[title]", e => e.map(x => x.getAttribute("title")));
  console.log("LABELS on moves (both players):", dots.length, "of", (await p.$$("[data-ply]")).length, "moves ->", [...new Set(dots)].join(","));
  console.log("SUMMARY has opponent column:", /foe/.test(await p.innerText("main")), "| accuracy row:", (await p.innerText("main")).match(/Accuracy[\s\S]{0,40}/)?.[0].replace(/\s+/g," "));
  await p.locator("[data-ply='2']").click(); await p.waitForTimeout(300);
  console.log("OPPONENT move panel:", (await p.innerText("main")).match(/2\.\.\. [^\n]*[\s\S]{0,160}/)?.[0].replace(/\s+/g," "));
  await p.screenshot({ path: SH + "/2b-review-opp.png", fullPage: true });
  await p.getByRole("button", { name: /prev/i }).first().click(); await p.waitForTimeout(300);
  console.log("Prev changes board:", (await sig()) !== s1);

  // explanation w/o server -> friendly error
  const ex = p.getByRole("button", { name: /deeper explanation/i }).first();
  if (await ex.count()) { await ex.click(); await p.waitForTimeout(1500); console.log("EXPLAIN:", (await p.innerText("main")).match(/Couldn't reach[^\n]*|AI[^\n]*/)?.[0]); }

  // practice + difficulty
  await p.goto("http://localhost:4173/practice");
  await p.waitForTimeout(800);
  for (const d of ["Easy","Medium","Hard"]) { const t = await p.getByRole("button", { name: new RegExp("^"+d) }).innerText(); console.log("difficulty btn:", t.replace(/\n/g," ")); }
  await p.screenshot({ path: SH + "/3-practice.png", fullPage: true });
  await p.getByRole("button", { name: "Show answer" }).click(); await p.waitForTimeout(500);
  console.log("PRACTICE reveal:", await p.locator("p[role=status]").innerText());

  // openings
  await p.goto("http://localhost:4173/openings"); await p.waitForTimeout(1200);
  await p.screenshot({ path: SH + "/4-openings.png", fullPage: true });
  await p.click("text=Learn this opening >> nth=0");
  await p.waitForURL("**/openings/*"); await p.waitForTimeout(800);
  const o0 = await sig(); await p.getByRole("button", { name: "Start" }).click(); await p.waitForTimeout(300);
  console.log("OPENING page:", await p.innerText("h1"), "| Start changes board:", o0 !== (await sig()));
  await p.screenshot({ path: SH + "/5-opening.png", fullPage: true });
  console.log("ERRORS:", errs.filter(e => !/Failed to load resource|localhost:4000|ERR_CONNECTION/.test(e)));
  await b.close();
})().catch(e => { console.error("E2E FAIL", e.message); process.exit(1); });
