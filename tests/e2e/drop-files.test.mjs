// Files dropped on a note from a file manager are attached where they were dropped. The app
// catches those drops itself (src-tauri/src/file_drop.rs: WebKitGTK gives the page only the
// files' addresses) and tells the editor where they landed; the browser stand-in
// __mockDropFiles does the same here.
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";
const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
const page = await b.newPage();
await page.setViewport({ width: 1200, height: 800 });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); if (!ok) failures++; };

await page.goto(BASE + "/icon.png");
await page.evaluate(() => {
  localStorage.clear();
  const t = Date.now();
  const p = (s) => ({ type: "paragraph", content: [{ type: "text", text: s }] });
  const note = (id, lines) => ({ id, folderId: "f0", title: lines[0], snippet: "", plain: lines.join("\n"), content: { type: "doc", content: lines.map(p) }, isPinned: false, createdAt: t, updatedAt: t, deletedAt: null, isLocked: false });
  localStorage.setItem("tuxnotes-mock-v1", JSON.stringify({ folders: [{ id: "f0", name: "Notes", isDefault: true, parentId: null, sortOrder: 0, createdAt: t, updatedAt: t }],
    notes: [note("a", ["Drop", "First line", "Second line"]), note("b", ["Other"])] }));
});
await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(600);
await page.click('.note[data-id="a"]'); await sleep(300);

/** The note in short: "p:text", "image:name", "file:name". */
const lines = () => page.evaluate(() => [...document.querySelector(".prose").children].map((e) => {
  const img = e.querySelector(".note-image") ?? (e.matches(".note-image") ? e : null);
  if (img) return "image:" + (img.getAttribute("alt") ?? "");
  const files = [...(e.matches(".note-file") ? [e] : []), ...e.querySelectorAll(".note-file")].map((f) => "file:" + (f.getAttribute("title") ?? "").split(" — ")[0]);
  if (files.length) return files.join(" + ");
  return `${e.tagName.toLowerCase()}:${e.textContent}`;
}).join(" | "));
const lineBox = (n) => page.evaluate((n) => { const r = document.querySelector(".prose").children[n].getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, mid: (r.top + r.bottom) / 2 }; }, n);
const drop = async (x, y, files) => { await page.evaluate((x, y, files) => globalThis.__mockDropFiles(x, y, files), x, y, files); await sleep(400); };
const png = (name) => ({ name, type: "image/png", text: "x" });
const toast = () => page.evaluate(() => document.querySelector(".toast")?.textContent ?? "");
const undoAll = async () => { for (let i = 0; i < 4; i++) { await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(120); } };
const start = "p:Drop | p:First line | p:Second line";

// On a line, at its end: after that line.
let line = await lineBox(1);
const textEnd = await page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector(".prose").children[1]); return r.getBoundingClientRect().right; });
await drop(textEnd + 2, line.mid, [png("photo.png")]);
check("dropped at the end of a line: the picture goes after it", (await lines()) === "p:Drop | p:First line | image:photo.png | p:Second line", await lines());
check("…and the cursor is on the line after it", await page.evaluate(() => getSelection().anchorNode?.textContent === "Second line" || getSelection().anchorNode?.parentElement?.textContent === "Second line"));
await undoAll();
check("(Ctrl+Z takes it out again)", (await lines()) === start, await lines());

// Below the text: at the end of the note.
const pageBox = await page.evaluate(() => { const r = document.querySelector(".note-page").getBoundingClientRect(); return { left: r.left, bottom: r.bottom }; });
line = await lineBox(2);
await drop(line.left + 40, Math.min(line.bottom + 150, pageBox.bottom - 20), [png("photo.png")]);
check("dropped below the text: at the end of the note", (await lines()).startsWith(start + " | image:photo.png"), await lines());
await undoAll();

// Beside a line, in the left margin: at that line's start.
line = await lineBox(2);
await drop(pageBox.left + 6, line.mid, [png("photo.png")]);
check("dropped in the margin beside a line: before that line", (await lines()) === "p:Drop | p:First line | image:photo.png | p:Second line", await lines());
await undoAll();

// Several files: all of them, a picture and a file.
line = await lineBox(1);
await drop(textEnd + 2, line.mid, [png("a.png"), { name: "report.pdf", type: "application/pdf", text: "%PDF" }]);
const two = await lines();
check("two files at once: both attached, in order", two.includes("image:a.png") && two.includes("file:report.pdf") && two.indexOf("image:a.png") < two.indexOf("file:report.pdf"), two);
await undoAll();

// A folder: a message, the files beside it still attached.
await drop(textEnd + 2, line.mid, [{ name: "Holidays" }, png("b.png")]);
check("a folder: says it can't be attached", (await toast()).includes("“Holidays” is a folder"), await toast());
check("…and the file dropped with it is attached", (await lines()).includes("image:b.png"), await lines());
await undoAll();

// Not on the note: nothing happens.
const list = await page.evaluate(() => { const r = document.querySelector('.note[data-id="b"]').getBoundingClientRect(); return { x: r.left + 20, y: r.top + 10 }; });
await drop(list.x, list.y, [png("photo.png")]);
check("dropped on the note list: nothing is attached", (await lines()) === start, await lines());
check("…and the note list didn't change note", await page.evaluate(() => document.querySelector(".prose").textContent.startsWith("Drop")));

// A note in Recently Deleted (read-only): nothing.
await page.click('.note[data-id="b"]'); await sleep(200);
await page.keyboard.press("Delete"); await sleep(400);
await page.evaluate(() => [...document.querySelectorAll(".sidebar button, .sidebar [role=button], .sidebar .item")].find((e) => /Recently Deleted/.test(e.textContent))?.click()); await sleep(400);
await page.click('.note[data-id="b"]'); await sleep(300);
const deleted = await page.evaluate(() => document.querySelector(".prose")?.getAttribute("contenteditable"));
line = await lineBox(0);
await drop(line.left + 20, line.mid, [png("photo.png")]);
check("a note in Recently Deleted: nothing is attached", deleted === "false" && (await lines()) === "p:Other", `${deleted} ${await lines()}`);

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
