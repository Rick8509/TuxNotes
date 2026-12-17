// Clicking the margin beside a line puts the cursor on that line (left: its start, right:
// its end), not at the end of the note. Beside a table, a picture or a divider: the tall
// cursor on that side of it (more in side-cursor.test.mjs). Clicking below the text still
// goes to the end.
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";
const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
const page = await b.newPage();
await page.setViewport({ width: 1600, height: 1000 });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); if (!ok) failures++; };

await page.goto(BASE + "/icon.png");
await page.evaluate(() => {
  localStorage.clear();
  const t = Date.now();
  const text = (s) => ({ type: "text", text: s });
  const p = (s) => (s ? { type: "paragraph", content: [text(s)] } : { type: "paragraph" });
  const cell = (type, s) => ({ type, attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [p(s)] });
  const table = (...rows) => ({ type: "table", content: rows.map((r, i) => ({ type: "tableRow", content: r.map((c) => cell(i ? "tableCell" : "tableHeader", c)) })) });
  const content = [
    p("Margins"),
    p("Before the table"),
    table(["#", "Try this"], ["1", "one"], ["2", "two"], ["3", "three"]),
    p("Right after the table"),
    { type: "bulletList", content: [{ type: "listItem", content: [p("Bullet one")] }] },
    { type: "taskList", content: [{ type: "taskItem", attrs: { checked: false }, content: [p("Task one")] }] },
    { type: "horizontalRule" },
    p("After the divider"),
    { type: "codeBlock", attrs: { language: null }, content: [text("let x = 1")] },
    p("A long line " + "that wraps over several lines in the note ".repeat(8) + "and ends here."),
    { type: "heading", attrs: { level: 2 }, content: [text("Folded")] },
    p("Folded text"),
    { type: "heading", attrs: { level: 2 }, content: [text("Open")] },
    p("Picture goes below"),
    p(""),
    p("Last line of the note"),
  ];
  localStorage.setItem("tuxnotes-mock-v1", JSON.stringify({
    folders: [{ id: "f0", name: "Notes", isDefault: true, parentId: null, sortOrder: 0, createdAt: t, updatedAt: t }],
    notes: [{ id: "m", folderId: "f0", title: "Margins", snippet: "", plain: "Margins", content: { type: "doc", content }, isPinned: false, createdAt: t, updatedAt: t, deletedAt: null, isLocked: false }],
  }));
});
await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(700);
await page.click('.note[data-id="m"]'); await sleep(300);

// A picture on the empty line before the last one.
await page.evaluate(() => {
  const empty = [...document.querySelectorAll(".prose > p")].find((e) => !e.textContent);
  const r = document.createRange(); r.setStart(empty, 0); r.collapse(true);
  document.querySelector(".prose").focus(); getSelection().removeAllRanges(); getSelection().addRange(r);
});
await sleep(100);
await page.evaluate(async () => {
  const c = document.createElement("canvas");
  c.width = 300; c.height = 150;
  const ctx = c.getContext("2d"); ctx.fillStyle = "#3080ff"; ctx.fillRect(0, 0, 300, 150);
  const blob = await new Promise((r) => c.toBlob(r, "image/png"));
  const dt = new DataTransfer();
  dt.items.add(new File([blob], "blue.png", { type: "image/png" }));
  document.querySelector(".prose").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
});
await sleep(900);
check("the test picture is in the note", await page.evaluate(() => !!document.querySelector(".prose .note-image-frame img")));
const saved = () => page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem("tuxnotes-mock-v1")).notes[0].content));
await sleep(1500);
const before = await saved();

/** The line (or table cell) the cursor is in, and where in it. */
const cursor = () => page.evaluate(() => {
  const s = getSelection();
  if (!s.rangeCount || !document.querySelector(".prose").contains(s.anchorNode)) return { line: null };
  const el = s.anchorNode.nodeType === 3 ? s.anchorNode.parentElement : s.anchorNode;
  const line = el.closest("p, h1, h2, h3, pre");
  if (!line) return { line: null };
  const r = document.createRange(); r.selectNodeContents(line); r.setEnd(s.anchorNode, s.anchorOffset);
  const at = r.toString().length;
  return { line: line.textContent, at: at === 0 ? "start" : at === line.textContent.length ? "end" : at, focused: document.activeElement === document.querySelector(".prose") };
});
const box = (sel, txt) => page.evaluate((sel, txt) => {
  const e = [...document.querySelectorAll(sel)].find((x) => txt === undefined || x.textContent === txt);
  const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, y: (r.top + r.bottom) / 2 };
}, sel, txt);
const page_ = await box(".prose");
const LEFT = page_.l - 16, RIGHT = page_.r + 16;
/** Start from the title (without scrolling), then click (x, y). */
const clickAt = async (x, y) => {
  await page.evaluate(() => {
    const title = document.querySelector(".prose > p:first-child").firstChild;
    document.querySelector(".prose").focus({ preventScroll: true });
    const r = document.createRange(); r.setStart(title, 0); r.collapse(true);
    getSelection().removeAllRanges(); getSelection().addRange(r);
  });
  await sleep(80);
  await page.mouse.click(x, y); await sleep(200);
  return cursor();
};
const expect = async (name, x, y, line, at) => {
  const c = await clickAt(x, y);
  check(name, c.line === line && c.at === at && c.focused, JSON.stringify(c));
};
/** The tall cursor beside a table, picture or divider: which side of `sel` it's drawn on. */
const expectBeside = async (name, x, y, sel, side) => {
  await clickAt(x, y);
  const r = await page.evaluate((sel, side) => {
    const bar = document.querySelector(".side-cursor");
    if (!bar || getComputedStyle(bar).display === "none") return { shown: false };
    const b = bar.getBoundingClientRect(), e = document.querySelector(sel).getBoundingClientRect();
    return { shown: true, ok: side === "left" ? Math.abs(b.right - (e.left - 3)) <= 2 : Math.abs(b.left - (e.right + 3)) <= 2, focused: document.activeElement === document.querySelector(".prose") };
  }, sel, side);
  check(name, r.shown && r.ok && r.focused, JSON.stringify(r));
};

const row = async (n) => box(".prose table tr:nth-child(" + n + ")");
await expectBeside("left of a table row: the tall cursor on the table's left", LEFT, (await row(2)).y, ".prose table", "left");
await expectBeside("right of a table row: on the table's right", RIGHT, (await row(3)).y, ".prose table", "right");
await expectBeside("right of the table's header row: the same", RIGHT, (await row(1)).y, ".prose table", "right");
await expect("left of the line after the table: its start", LEFT, (await box(".prose > p", "Right after the table")).y, "Right after the table", "start");
await expect("right of the line after the table: its end", RIGHT, (await box(".prose > p", "Right after the table")).y, "Right after the table", "end");
await expect("left of a bullet", LEFT, (await box(".prose li", "Bullet one")).y, "Bullet one", "start");
await expect("left of a checklist item", LEFT, (await box('.prose ul[data-type="taskList"] li')).y, "Task one", "start");
await expect("right of a checklist item", RIGHT, (await box('.prose ul[data-type="taskList"] li')).y, "Task one", "end");
await expectBeside("left of the divider: the tall cursor on its left", LEFT, (await box(".prose hr")).y, ".prose hr", "left");
await expectBeside("right of the divider: on its right", RIGHT, (await box(".prose hr")).y, ".prose hr", "right");
await expect("right of a code block: its end", RIGHT, (await box(".prose pre")).y, "let x = 1", "end");

// A line that wraps: the start or end of the part at that height, not of the whole line.
const long = await box(".prose > p", (await page.evaluate(() => [...document.querySelectorAll(".prose > p")].find((e) => e.textContent.startsWith("A long line")).textContent)));
const lineHeight = await page.evaluate(() => parseFloat(getComputedStyle([...document.querySelectorAll(".prose > p")].find((e) => e.textContent.startsWith("A long line"))).lineHeight));
check("the long line wraps over three or more lines", long.b - long.t > lineHeight * 2.5, `${long.b - long.t}px`);
const second = await clickAt(LEFT, long.t + lineHeight * 1.5);
check("left of its second line: the start of that line", second.line?.startsWith("A long line") && typeof second.at === "number" && second.at > 10, JSON.stringify({ ...second, line: second.line?.slice(0, 20) }));
const firstEnd = await clickAt(RIGHT, long.t + lineHeight * 0.5);
check("right of its first line: the end of that line", firstEnd.line?.startsWith("A long line") && typeof firstEnd.at === "number" && Math.abs(second.at - firstEnd.at) <= 1, JSON.stringify({ ...firstEnd, line: firstEnd.line?.slice(0, 20) }));
const lastEnd = await clickAt(RIGHT, long.b - lineHeight * 0.5);
check("right of its last line: the end of the whole line", lastEnd.line?.startsWith("A long line") && lastEnd.at === "end", JSON.stringify({ ...lastEnd, line: lastEnd.line?.slice(0, 20) }));

// Headings: the collapse arrow still works, and further out a click goes to the heading.
const folded = await box(".prose > h2", "Folded");
await page.mouse.click(folded.l - 14, folded.y); await sleep(250);
const shown = (t) => page.evaluate((t) => [...document.querySelectorAll(".prose > p")].some((e) => e.textContent === t && e.getClientRects().length), t);
check("the arrow beside a heading still collapses its section", !(await shown("Folded text")));
await expect("left of a heading, past its arrow: the heading's start", folded.l - 60, folded.y, "Folded", "start");
check("…and the section stays collapsed", !(await shown("Folded text")));
const open = await box(".prose > h2", "Open");
const gap = await clickAt(RIGHT, (folded.b + open.t) / 2);
check("between the collapsed heading and the next one: one of them, not the hidden text", ["Folded", "Open"].includes(gap.line) && gap.at === "end", JSON.stringify(gap));
await expect("right of the collapsed heading: its end", RIGHT, folded.y, "Folded", "end");
check("…and the section stays collapsed", !(await shown("Folded text")));
await page.mouse.click(folded.l - 14, folded.y); await sleep(250);
check("the arrow expands it again", await shown("Folded text"));

const pic = await box(".prose .note-image-frame");
await expectBeside("left of the picture: the tall cursor on its left", LEFT, pic.y, ".prose .note-image-frame", "left");
await expectBeside("right of the picture: on its right", RIGHT, pic.y, ".prose .note-image-frame", "right");
await page.evaluate(() => { const s = document.querySelector(".prose").closest(".scroll"); s.scrollTop = s.scrollHeight; });
await sleep(150);
const lastLine = await box(".prose > p", "Last line of the note");
await expect("below the text: still the end of the note", (page_.l + page_.r) / 2, lastLine.b + 60, "Last line of the note", "end");
await expect("below the text, in the margin: the end of the note", LEFT, lastLine.b + 60, "Last line of the note", "end");

// Typing after a margin click goes where the cursor is.
await page.evaluate(() => { document.querySelector(".prose").closest(".scroll").scrollTop = 0; });
await sleep(150);
await clickAt(RIGHT, (await box(".prose > p", "Right after the table")).y);
await page.keyboard.type("!");
await sleep(1500);
check("typing goes on that line", (await page.evaluate(() => [...document.querySelectorAll(".prose > p")].some((e) => e.textContent === "Right after the table!"))));
await page.keyboard.press("Backspace");
await sleep(1500);
check("only clicking changed nothing in the note", (await saved()) === before);

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
