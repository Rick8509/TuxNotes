// Clicking beside a table, picture, file or divider shows a tall cursor along that side of it
// (as in Apple Notes). Typing or Enter starts a new line above it (left side) or below it
// (right side); the arrow keys, Backspace and Delete work from there.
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
  const cell = (type, s, colwidth = null) => ({ type, attrs: { colspan: 1, rowspan: 1, colwidth }, content: [p(s)] });
  const table = (rows, colwidth) => ({ type: "table", content: rows.map((r, i) => ({ type: "tableRow", content: r.map((c) => cell(i ? "tableCell" : "tableHeader", c, colwidth)) })) });
  const content = [
    p("Side cursor"),
    p("Above the table"),
    table([["#", "Item"], ["1", "one"], ["2", "two"]]),
    p("Below the table"),
    p("Picture goes below"),
    p(""),
    p("Below the picture"),
    p(""),
    { type: "horizontalRule" },
    p("After the divider"),
    { type: "attachment", attrs: { attachmentId: "file1", filename: "report.pdf", size: 2048, mime: "application/pdf" } },
    p("After the file"),
    table([["A", "B"], ["c", "d"]], [120]),
    p("Last line"),
    { type: "table", content: [{ type: "tableRow", content: [
      { type: "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [{ type: "attachment", attrs: { attachmentId: "file2", filename: "cell.pdf", size: 1024, mime: "application/pdf" } }] },
      cell("tableCell", "beside the file"),
    ] }] },
    p("End"),
  ];
  localStorage.setItem("tuxnotes-mock-v1", JSON.stringify({
    folders: [{ id: "f0", name: "Notes", isDefault: true, parentId: null, sortOrder: 0, createdAt: t, updatedAt: t }],
    notes: [{ id: "s", folderId: "f0", title: "Side cursor", snippet: "", plain: "Side cursor", content: { type: "doc", content }, isPinned: false, createdAt: t, updatedAt: t, deletedAt: null, isLocked: false }],
  }));
});
await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(700);
await page.click('.note[data-id="s"]'); await sleep(300);

// A picture (narrower than the note) on the first empty line.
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
check("(the test picture is in the note)", await page.evaluate(() => !!document.querySelector(".prose .note-image-frame img")));

const box = (sel, n = 0) => page.evaluate((sel, n) => {
  const e = document.querySelectorAll(sel)[n];
  const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, y: (r.top + r.bottom) / 2 };
}, sel, n);
/** The drawn cursor, when it's showing. */
const bar = () => page.evaluate(() => {
  const e = document.querySelector(".side-cursor");
  if (!e || getComputedStyle(e).display === "none") return null;
  const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom };
});
/** The top-level lines of the note, in short. */
const lines = () => page.evaluate(() => [...document.querySelectorAll(".prose > *")].map((e) =>
  e.matches("p, h1, h2, h3") ? e.textContent || "·" : e.matches(".tableWrapper") ? "table:" + e.querySelector("td, th").textContent : e.matches("hr") ? "hr" : e.matches(".note-image-frame") ? "picture" : e.matches(".note-file") ? "file" : e.tagName));
/** Where the usual cursor is: the line's text and the offset in it. */
const caret = () => page.evaluate(() => {
  const s = getSelection();
  if (!s.rangeCount || !document.querySelector(".prose").contains(s.anchorNode) || !s.isCollapsed) return null;
  const el = s.anchorNode.nodeType === 3 ? s.anchorNode.parentElement : s.anchorNode;
  const line = el.closest("p, h1, h2, h3");
  if (!line) return null;
  const r = document.createRange(); r.selectNodeContents(line); r.setEnd(s.anchorNode, s.anchorOffset);
  const at = r.toString().length;
  return { line: line.textContent, at: at === 0 ? "start" : at === line.textContent.length ? "end" : at };
});
const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;
const prose = await box(".prose");
const LEFT = prose.l - 16, RIGHT = prose.r + 16;
/** Start in the title, then click (x, y). */
const clickAt = async (x, y) => {
  await page.evaluate(() => {
    const title = document.querySelector(".prose > p:first-child").firstChild;
    document.querySelector(".prose").focus({ preventScroll: true });
    const r = document.createRange(); r.setStart(title, 0); r.collapse(true);
    getSelection().removeAllRanges(); getSelection().addRange(r);
  });
  await sleep(80);
  await page.mouse.click(x, y); await sleep(200);
};
const key = async (k, mod) => { if (mod) await page.keyboard.down(mod); await page.keyboard.press(k); if (mod) await page.keyboard.up(mod); await sleep(150); };
const undo = () => key("z", "Control");
const original = JSON.stringify(await lines());

// ------------------------------------------------------------------ beside a table
const table = await box(".prose table");
const row2 = await box(".prose table tr", 1);
await clickAt(RIGHT, row2.y);
let c = await bar();
check("right of a table row: the tall cursor on the table's right", c && near(c.l, table.r + 3) && near(c.t, table.t) && near(c.b, table.b), JSON.stringify({ c, table }));
const caretColour = () => page.evaluate(() => getComputedStyle(document.querySelector(".prose")).caretColor);
check("…the browser's own cursor is hidden meanwhile (no second cursor)", (await caretColour()) === "rgba(0, 0, 0, 0)", await caretColour());
check("…not in a cell", (await caret()) === null || !["1", "one", "2", "two", "#", "Item"].includes((await caret()).line), JSON.stringify(await caret()));
await clickAt(LEFT, row2.y);
c = await bar();
check("left of a table row: on the table's left", c && near(c.r, table.l - 3) && near(c.t, table.t) && near(c.b, table.b), JSON.stringify({ c, table }));

await page.keyboard.type("Hi");
await sleep(150);
check("typing on the left: a new line above the table", JSON.stringify((await lines()).slice(1, 4)) === JSON.stringify(["Above the table", "Hi", "table:#"]), JSON.stringify(await lines()));
check("…with the cursor after the text", JSON.stringify(await caret()) === JSON.stringify({ line: "Hi", at: "end" }), JSON.stringify(await caret()));
check("…and the tall cursor gone", (await bar()) === null);
await undo();
check("Undo takes it out again", JSON.stringify(await lines()) === original, JSON.stringify(await lines()));
check("…and the tall cursor is back", !!(await bar()));

await clickAt(RIGHT, row2.y);
await page.keyboard.type("x");
await sleep(150);
check("typing on the right: a new line below the table", JSON.stringify((await lines()).slice(2, 5)) === JSON.stringify(["table:#", "x", "Below the table"]), JSON.stringify(await lines()));
await undo();

await clickAt(RIGHT, row2.y);
await key("Enter");
check("Enter on the right: an empty line below the table, the cursor in it", JSON.stringify((await lines()).slice(2, 5)) === JSON.stringify(["table:#", "·", "Below the table"]) && (await caret())?.line === "", JSON.stringify(await lines()));
await undo();
check("(undone)", JSON.stringify(await lines()) === original, JSON.stringify(await lines()));

await clickAt(LEFT, row2.y);
const before = await bar();
await key("Enter");
c = await bar();
check("Enter on the left: an empty line above the table", JSON.stringify((await lines()).slice(1, 4)) === JSON.stringify(["Above the table", "·", "table:#"]), JSON.stringify(await lines()));
check("…and the cursor stays beside the table, now lower", c && before && c.t > before.t + 10, JSON.stringify({ before, c }));
await key("Backspace");
check("Backspace there takes the empty line out again", JSON.stringify(await lines()) === original && !!(await bar()), JSON.stringify(await lines()));

// Arrow keys.
await clickAt(LEFT, row2.y);
await key("ArrowUp");
check("Up from the left: the line above, at its start", JSON.stringify(await caret()) === JSON.stringify({ line: "Above the table", at: "start" }), JSON.stringify(await caret()));
await clickAt(LEFT, row2.y);
await key("ArrowLeft");
check("Left from the left: the end of the line above", JSON.stringify(await caret()) === JSON.stringify({ line: "Above the table", at: "end" }), JSON.stringify(await caret()));
await clickAt(LEFT, row2.y);
await key("ArrowRight");
check("Right from the left: into the table's first cell", JSON.stringify(await caret()) === JSON.stringify({ line: "#", at: "start" }), JSON.stringify(await caret()));
await clickAt(RIGHT, row2.y);
await key("ArrowLeft");
check("Left from the right: into the table's last cell", JSON.stringify(await caret()) === JSON.stringify({ line: "two", at: "end" }), JSON.stringify(await caret()));
await clickAt(RIGHT, row2.y);
await key("ArrowRight");
check("Right from the right: the start of the line below", JSON.stringify(await caret()) === JSON.stringify({ line: "Below the table", at: "start" }), JSON.stringify(await caret()));
await clickAt(RIGHT, row2.y);
await key("ArrowDown");
check("Down from the right: the line below", (await caret())?.line === "Below the table", JSON.stringify(await caret()));

// Backspace on the right: the table is selected first, then deleted.
await clickAt(RIGHT, row2.y);
await key("Backspace");
check("Backspace on the right: the whole table is selected", (await page.$$eval(".prose table .selectedCell", (e) => e.length)) === 6 && (await lines()).includes("table:#"));
await key("Backspace");
check("…a second Backspace deletes it", !(await lines()).includes("table:#"), JSON.stringify(await lines()));
await undo();
check("…and Undo brings it back", JSON.stringify(await lines()) === original, JSON.stringify(await lines()));

// ------------------------------------------------------------------ a picture
const pic = await box(".prose .note-image-frame");
check("(the picture is narrower than the note)", pic.r < prose.r - 100, JSON.stringify({ pic, prose }));
await clickAt(pic.r + 60, pic.y);
c = await bar();
check("click right of a picture, inside the note: on the picture's right, as tall as it", c && near(c.l, pic.r + 3) && near(c.t, pic.t) && near(c.b, pic.b), JSON.stringify({ c, pic }));
await clickAt(LEFT, pic.y);
c = await bar();
check("left of a picture (margin): on its left", c && near(c.r, pic.l - 3) && near(c.t, pic.t), JSON.stringify({ c, pic }));
await key("Delete");
check("Delete on the left of a picture: the picture is selected", await page.evaluate(() => document.querySelector(".prose .note-image-frame").classList.contains("ProseMirror-selectednode")));
await clickAt(pic.r + 60, pic.y);
await key("ArrowLeft");
c = await bar();
check("Left from a picture's right: its left side", c && near(c.r, pic.l - 3), JSON.stringify({ c, pic }));
await key("ArrowLeft");
check("…Left again: the end of the line above it (empty here)", JSON.stringify(await caret()) === JSON.stringify({ line: "Picture goes below", at: "end" }), JSON.stringify(await caret()));

// ------------------------------------------------------------------ a divider
const hr = await box(".prose hr");
await clickAt(RIGHT, hr.y);
c = await bar();
const lh = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".prose")).lineHeight));
check("right of a divider: a line-high cursor at its right end", c && near(c.l, hr.r + 3) && c.b - c.t >= lh - 1 && c.t < hr.y && c.b > hr.y, JSON.stringify({ c, hr, lh }));
await clickAt(LEFT, hr.y);
await key("Backspace");
check("Backspace on its left with an empty line above: the empty line goes", JSON.stringify((await lines()).slice(6, 9)) === JSON.stringify(["Below the picture", "hr", "After the divider"]) && !!(await bar()), JSON.stringify(await lines()));
await undo();

// ------------------------------------------------------------------ a file and a narrow table
const file = await box(".prose .note-file");
await clickAt(file.r + 60, file.y);
c = await bar();
check("click right of a file, inside the note: on the file's right", c && near(c.l, file.r + 3) && near(c.t, file.t) && near(c.b, file.b), JSON.stringify({ c, file }));
await page.keyboard.type("z");
await sleep(150);
check("…typing: a new line below the file", JSON.stringify((await lines()).slice(10, 13)) === JSON.stringify(["file", "z", "After the file"]), JSON.stringify(await lines()));
await undo();

const narrow = await box(".prose table", 1);
check("(the second table is narrow)", narrow.r < prose.r - 200, JSON.stringify({ narrow, prose }));
await clickAt(narrow.r + 80, narrow.y);
c = await bar();
check("click right of a narrow table, inside the note: on its right", c && near(c.l, narrow.r + 3) && near(c.t, narrow.t), JSON.stringify({ c, narrow }));

// ------------------------------------------------------------------ bold, and a line's style
/** The line right after (1) or before (-1) the first table, as tag + text + bold text. */
const besideTable = (dir) => page.evaluate((dir) => {
  const w = document.querySelector(".prose table").closest(".tableWrapper");
  const e = dir > 0 ? w.nextElementSibling : w.previousElementSibling;
  const list = e.matches("ul[data-type=taskList]");
  return { tag: list ? "checklist" : e.tagName.toLowerCase(), text: (list ? e.querySelector("li p") : e).textContent, bold: [...e.querySelectorAll("strong")].map((b) => b.textContent).join("") };
}, dir);
await clickAt(RIGHT, row2.y);
await key("b", "Control");
let after = await besideTable(1);
check("Ctrl+B at the table's right: a new line below it, the cursor in it, Bold on", after.tag === "p" && after.text === "" && (await caret())?.line === "" && (await bar()) === null
  && (await page.evaluate(() => document.querySelector('button[aria-label="Bold"]').classList.contains("active"))), JSON.stringify(after));
await page.keyboard.sendCharacter("Bo");
await sleep(150);
after = await besideTable(1);
check("…typing there (as an input method sends it): bold text", after.text === "Bo" && after.bold === "Bo", JSON.stringify(after));
await undo(); await undo();
check("…Undo takes back the typing, a second Undo the line, back at the tall cursor (as on any line)", JSON.stringify(await lines()) === original && !!(await bar()), JSON.stringify(await lines()));

await clickAt(RIGHT, row2.y);
await page.keyboard.down("Control"); await page.keyboard.down("Shift"); await page.keyboard.press("L"); await page.keyboard.up("Shift"); await page.keyboard.up("Control");
await sleep(150);
await page.keyboard.type("task");
await sleep(150);
after = await besideTable(1);
check("Ctrl+Shift+L at the table's right: a checklist item below it", after.tag === "checklist" && after.text === "task", JSON.stringify(after));
await undo(); await undo();
check("…two Undos take it out, back at the tall cursor", JSON.stringify(await lines()) === original && !!(await bar()), JSON.stringify(await lines()));

await clickAt(LEFT, row2.y);
await page.click('button[aria-label="Checklist"]');
await sleep(150);
await page.keyboard.type("first");
await sleep(150);
let above = await besideTable(-1);
check("the Checklist button at the table's left: a checklist item above it", above.tag === "checklist" && above.text === "first", JSON.stringify(above));
await undo(); await undo();
check("(undone)", JSON.stringify(await lines()) === original, JSON.stringify(await lines()));

// ------------------------------------------------------------------ a press elsewhere that ends over the margin
// (a fold arrow, when the note moves under the mouse; or a text selection dragged out)
const aboveLine = await box(".prose > p", 1);
await clickAt((prose.l + prose.r) / 2, aboveLine.y);
await page.mouse.move(prose.l + 2, aboveLine.y);
await page.mouse.down();
await page.mouse.move(RIGHT, row2.y, { steps: 5 });
await page.mouse.up();
await sleep(200);
check("pressing on text and letting go in the margin beside a table: no tall cursor", (await bar()) === null);
check("…the dragged selection stays", await page.evaluate(() => !getSelection().isCollapsed && getSelection().toString().includes("Above the table")), await page.evaluate(() => getSelection().toString()));

// ------------------------------------------------------------------ a file in a table cell
const fileTable = await box(".prose table", 2);
await clickAt(LEFT, fileTable.y);
c = await bar();
check("beside a table row starting with a file: beside the table, not the file", c && near(c.r, fileTable.l - 3) && near(c.t, fileTable.t) && near(c.b, fileTable.b), JSON.stringify({ c, fileTable }));

// ------------------------------------------------------------------ shown only while typing in the note
await page.evaluate(() => document.activeElement.blur());
await sleep(100);
check("the tall cursor hides when the note isn't focused", (await bar()) === null);
await clickAt(RIGHT, narrow.y);
await page.mouse.click((prose.l + prose.r) / 2, (await box(".prose > p", 0)).y); await sleep(200);
check("clicking into text: the usual cursor again", (await bar()) === null && (await caret())?.line === "Side cursor");
check("…and the browser's own cursor shows again", (await caretColour()) !== "rgba(0, 0, 0, 0)", await caretColour());

await sleep(1300);
check("the note is as it was", JSON.stringify(await lines()) === original, JSON.stringify(await lines()));
check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
