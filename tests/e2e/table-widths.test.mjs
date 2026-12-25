// Column widths saved as a plain number instead of a list (a note written outside TuxNotes):
// the editor ignored them, and dragging a column border failed when it saved the new width,
// so the resize cursor stayed on, the column couldn't be dragged again, and the width was back
// after switching notes. Now such widths are read as lists when the note opens.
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
  // Widths as plain numbers, as in the hand-made TuxMonitor notes.
  const W = [56, 336, 64, 150];
  const row = (type, texts) => ({ type: "tableRow", content: texts.map((s, i) => ({ type, attrs: { align: null, colspan: 1, rowspan: 1, colwidth: W[i] }, content: [p(s)] })) });
  const table = { type: "table", content: [row("tableHeader", ["#", "Feature", "Size", "Decision"]), row("tableCell", ["P1", "Right-click menu on a row", "S", ""]), row("tableCell", ["P2", "Disk activity per process", "M", ""])] };
  const note = (id, ago, content) => ({ id, folderId: "f0", title: content[0].content[0].text, snippet: "", plain: "", content: { type: "doc", content }, isPinned: false, createdAt: t - ago, updatedAt: t - ago, deletedAt: null, isLocked: false });
  localStorage.setItem("tuxnotes-mock-v1", JSON.stringify({ folders: [{ id: "f0", name: "Notes", isDefault: true, parentId: null, sortOrder: 0, createdAt: t, updatedAt: t }],
    notes: [note("t", 1000, [p("Master list"), table, p("")]), note("o", 2000, [p("Other note")])] }));
});
await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(700);
const open = async (id) => { await page.click(`.note[data-id="${id}"]`); await sleep(700); };
const widths = () => page.evaluate(() => [...document.querySelector(".prose table").rows[1].cells].map((c) => Math.round(c.getBoundingClientRect().width)));
const resizeCursor = () => page.evaluate(() => document.querySelector(".ProseMirror").classList.contains("resize-cursor"));
const savedWidths = () => page.evaluate(() => {
  const note = JSON.parse(localStorage.getItem("tuxnotes-mock-v1")).notes.find((n) => n.id === "t");
  return note.content.content[1].content.map((r) => r.content.map((c) => c.attrs.colwidth));
});
// Drag the right border of column `i` sideways by `dx`, then move the mouse away.
const drag = async (i, dx) => {
  const at = await page.evaluate((i) => { const r = document.querySelector(".prose table").rows[1].cells[i].getBoundingClientRect(); return { x: r.right - 1, y: r.top + r.height / 2 }; }, i);
  await page.mouse.move(at.x - 30, at.y); await sleep(100); await page.mouse.move(at.x, at.y); await sleep(200);
  await page.mouse.down(); await page.mouse.move(at.x + dx / 2, at.y, { steps: 4 }); await page.mouse.move(at.x + dx, at.y, { steps: 4 }); await page.mouse.up(); await sleep(300);
  await page.mouse.move(at.x - 300, at.y + 250, { steps: 5 }); await sleep(300);
};

await open("t");
let w = await widths();
check("the saved widths are used (# shown at 60 px, the narrowest a column can be)", JSON.stringify(w) === "[60,336,64,150]", JSON.stringify(w));

await drag(1, -40);
w = await widths();
check("dragging the Feature border narrows it", w[1] === 296, JSON.stringify(w));
check("no error while dragging", errors.length === 0, errors.join("; "));
check("the resize cursor goes away after the drag", !(await resizeCursor()));

await drag(3, 30);
w = await widths();
check("a second drag works too (Decision wider)", w[3] === 180, JSON.stringify(w));

await open("o"); await sleep(500);
const saved = await savedWidths();
check("the new widths are saved, as lists", JSON.stringify(saved) === JSON.stringify(Array(3).fill([[56], [296], [64], [180]])), JSON.stringify(saved[0]));
await open("t");
w = await widths();
check("after switching notes and back, the new widths stay", JSON.stringify(w) === "[60,296,64,180]", JSON.stringify(w));

console.log(`\n${failures ? failures + " FAILED" : "ALL PASSED"} | page errors: ${errors.length ? JSON.stringify(errors) : "none"}`);
await b.close();
process.exit(failures || errors.length ? 1 : 0);
