// Right-clicking a word with nothing selected selects it (so WebKit's Ignore Spelling and
// Learn Spelling work on it); Paste from that menu still goes where the cursor was.
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";
const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
const page = await b.newPage();
await page.setViewport({ width: 1300, height: 900 });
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
  const content = [
    p("Spelling"),
    p("A zebrra walked here"),
    p("Short"),
    { type: "codeBlock", attrs: { language: null }, content: [{ type: "text", text: "let zebrra = 1" }] },
    p("Last line"),
  ];
  localStorage.setItem("tuxnotes-mock-v1", JSON.stringify({
    folders: [{ id: "f0", name: "Notes", isDefault: true, parentId: null, sortOrder: 0, createdAt: t, updatedAt: t }],
    notes: [{ id: "s", folderId: "f0", title: "Spelling", snippet: "", plain: "Spelling", content: { type: "doc", content }, isPinned: false, createdAt: t, updatedAt: t, deletedAt: null, isLocked: false }],
  }));
});
await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(700);
await page.click('.note[data-id="s"]'); await sleep(300);
const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("tuxnotes-mock-v1")).notes[0].content.content.map((n) => (n.content ?? []).map((t) => t.text ?? "").join("")));
const before = JSON.stringify(await saved());

/** Where a piece of text is drawn: the middle of its `n`th character. */
const at = (container, text, n = 2) => page.evaluate((container, text, n) => {
  const w = document.createTreeWalker(document.querySelector(container), NodeFilter.SHOW_TEXT);
  let node; while ((node = w.nextNode()) && !node.textContent.includes(text));
  const i = node.textContent.indexOf(text) + n;
  const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + 1);
  const b = r.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, right: node.parentElement.getBoundingClientRect().right };
}, container, text, n);
const selected = () => page.evaluate(() => getSelection().toString());
/** Put the cursor (or a selection) in the title or a line, without the mouse. */
const place = (text, from, to = from) => page.evaluate((text, from, to) => {
  const w = document.createTreeWalker(document.querySelector(".prose"), NodeFilter.SHOW_TEXT);
  let node; while ((node = w.nextNode()) && node.textContent !== text);
  document.querySelector(".prose").focus();
  const r = document.createRange(); r.setStart(node, from); r.setEnd(node, to);
  getSelection().removeAllRanges(); getSelection().addRange(r);
}, text, from, to);
const rightClick = async (p) => { await page.mouse.click(p.x, p.y, { button: "right" }); await sleep(200); };
/** What the menu's Paste does: a paste event at the selection. */
const paste = (text) => page.evaluate((text) => {
  const dt = new DataTransfer(); dt.setData("text/plain", text);
  document.querySelector(".prose").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
}, text);
const lineText = (start) => page.evaluate((start) => [...document.querySelectorAll(".prose > p")].find((p) => p.textContent.startsWith(start))?.textContent, start);

await place("Spelling", 3);
await sleep(100);
await rightClick(await at(".prose", "zebrra"));
check("right-clicking a word selects it", (await selected()) === "zebrra", await selected());
check("…which doesn't change the note", JSON.stringify(await saved()) === before);

await paste("PASTED ");
await sleep(150);
const pastedLine = await page.evaluate(() => [...document.querySelectorAll(".prose > p")].map((p) => p.textContent).find((t) => t.includes("PASTED")));
// The browser may have moved the cursor to the right-click; either way the word stays.
check("Paste from the menu goes where the cursor was, not over the word", ["Spelling", "A zebrra walked here"].includes(pastedLine?.replace("PASTED ", "")), pastedLine);
await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control");
await sleep(200);
check("Undo takes the paste out", !(await page.evaluate(() => document.querySelector(".prose").textContent.includes("PASTED"))));

// After the menu, the selected word behaves like any selection.
await place("Spelling", 3);
await rightClick(await at(".prose", "walked"));
check("right-clicking another word selects that one", (await selected()) === "walked", await selected());
await page.keyboard.press("Shift");
await paste("strolled");
await sleep(150);
check("a later Ctrl+V replaces the selected word, as usual", (await lineText("A ")) === "A zebrra strolled here", await lineText("A "));
await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control");
await sleep(200);

// Where it doesn't apply.
await place("Spelling", 3);
const short = await at(".prose", "Short", 4);
await rightClick({ x: short.right - 20, y: short.y });
check("right-clicking empty space after a line selects nothing", (await selected()) === "", JSON.stringify(await selected()));
await place("A zebrra walked here", 2, 15);
await rightClick(await at(".prose", "walked"));
check("right-clicking inside a selection keeps it", (await selected()) === "zebrra walked", JSON.stringify(await selected()));
await place("Spelling", 3);
const space = await at(".prose", "A zebrra", 1);
await rightClick(space);
check("right-clicking the space between words selects nothing", (await selected()) === "", JSON.stringify(await selected()));
await place("Spelling", 3);
await rightClick(await at(".prose pre", "zebrra"));
check("in a code block, nothing is selected", (await selected()) === "", JSON.stringify(await selected()));

await sleep(1200);
check("the note is as it was", JSON.stringify(await saved()) === before, JSON.stringify(await saved()));
check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
