// Table lines (b37): tables use separate lines, not shared ("collapsed") ones. WebKitGTK, the
// app's web engine, doesn't draw shared lines of positioned cells in a table that scrolls
// sideways, so such tables showed no lines at all. Chrome draws them either way, so this test
// checks the styles that avoid it: each cell draws its right and bottom line, the table its top
// and left edge, cells touch without gaps, and cells stay positioned (resize handle, selection).
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";
const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
const page = await b.newPage();
await page.setViewport({ width: 1300, height: 800 });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); if (!ok) failures++; };

await page.goto(BASE + "/icon.png");
await page.evaluate(() => {
  localStorage.clear();
  const t = Date.now() - 60_000;
  const p = (s) => ({ type: "paragraph", content: s ? [{ type: "text", text: s }] : [] });
  const cell = (type, w, text, colspan = 1) => ({ type, attrs: { colspan, rowspan: 1, colwidth: w ? (Array.isArray(w) ? w : [w]) : null }, content: [p(text)] });
  const row = (type, widths, texts) => ({ type: "tableRow", content: texts.map((s, i) => cell(type, widths[i], s)) });
  // As in the TuxMonitor review note: 920 px of columns, wider than the page, so it scrolls sideways.
  const W = [50, 330, 300, 120, 120];
  const wide = { type: "table", content: [
    row("tableHeader", W, ["#", "Problem", "Cause and where", "How sure", "Decision"]),
    row("tableCell", W, ["13", "Dropdown text looks faded", "GNOME draws it disabled", "Reproduced", "Fix"]),
    row("tableCell", W, ["14", "Top processes is blank", "CPU % needs two readings", "Reproduced", "Fix"]),
  ] };
  // One that fits, with a merged cell.
  const narrow = { type: "table", content: [
    row("tableHeader", [200, 200, 200], ["Bug", "Decision", "Status"]),
    { type: "tableRow", content: [cell("tableCell", [200, 200], "Merged over two columns", 2), cell("tableCell", 200, "Done")] },
    row("tableCell", [200, 200, 200], ["b1", "Fixed", "Done"]),
  ] };
  localStorage.setItem("tuxnotes-mock-v1", JSON.stringify({ folders: [{ id: "f0", name: "Notes", isDefault: true, parentId: null, sortOrder: 0, createdAt: t, updatedAt: t }],
    notes: [{ id: "t", folderId: "f0", title: "Tables", snippet: "", plain: "Tables", content: { type: "doc", content: [p("Tables"), wide, p("Between"), narrow, p("")] }, isPinned: false, createdAt: t, updatedAt: t, deletedAt: null, isLocked: false }] }));
});
await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(700);
await page.click('.note[data-id="t"]'); await sleep(1200);

const tables = await page.evaluate(() => [...document.querySelectorAll(".prose table")].map((t) => {
  const s = getComputedStyle(t);
  const wrap = t.closest(".tableWrapper");
  const cells = [...t.querySelectorAll("td, th")].map((c) => {
    const cs = getComputedStyle(c);
    const r = c.getBoundingClientRect();
    return { top: cs.borderTopWidth, right: cs.borderRightWidth, bottom: cs.borderBottomWidth, left: cs.borderLeftWidth, position: cs.position, r: { l: r.left, r: r.right, t: r.top, b: r.bottom } };
  });
  // Neighbours touch: each cell's right edge is the next one's left edge, each row's bottom the next row's top.
  const rows = [...t.rows].map((row) => [...row.cells].map((c) => c.getBoundingClientRect()));
  const touchSideways = rows.every((rs) => rs.every((r, i) => i === 0 || Math.abs(rs[i - 1].right - r.left) < 0.5));
  const touchDown = rows.every((rs, i) => i === 0 || Math.abs(rows[i - 1][0].bottom - rs[0].top) < 0.5);
  return {
    collapse: s.borderCollapse, spacing: s.borderSpacing, tableTop: s.borderTopWidth, tableLeft: s.borderLeftWidth,
    scrolls: wrap ? wrap.scrollWidth > wrap.clientWidth : false, cells, touchSideways, touchDown,
  };
}));
const [wide, narrow] = tables;
check("the wide table scrolls sideways (the case WebKitGTK got wrong)", wide?.scrolls === true);
check("the table that fits doesn't", narrow?.scrolls === false);
for (const [name, t] of [["wide table", wide], ["table that fits (with a merged cell)", narrow]]) {
  check(`${name}: separate lines, no space between cells`, t.collapse === "separate" && t.spacing === "0px", `${t.collapse} / ${t.spacing}`);
  check(`${name}: the table draws its top and left edge`, t.tableTop === "1px" && t.tableLeft === "1px", `${t.tableTop} / ${t.tableLeft}`);
  const bad = t.cells.filter((c) => c.right !== "1px" || c.bottom !== "1px" || c.top !== "0px" || c.left !== "0px");
  check(`${name}: every cell draws its right and bottom line only (one line between cells, never two)`, bad.length === 0, JSON.stringify(bad[0] ?? ""));
  check(`${name}: cells touch their neighbours (no gaps)`, t.touchSideways && t.touchDown);
  check(`${name}: cells stay positioned (column resize handle, cell selection)`, t.cells.every((c) => c.position === "relative"));
}

console.log(`\n${failures ? failures + " FAILED" : "ALL PASSED"} | page errors: ${errors.length ? JSON.stringify(errors) : "none"}`);
await b.close();
process.exit(failures || errors.length ? 1 : 0);
