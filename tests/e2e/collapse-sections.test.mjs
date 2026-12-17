// Collapsible sections: the arrow left of a heading hides everything under it (view only:
// the note isn't changed), remembered per note, expanded by itself when needed.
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
  const text = (s) => ({ type: "text", text: s });
  const p = (s) => ({ type: "paragraph", content: [text(s)] });
  const h = (level, s) => ({ type: "heading", attrs: { level }, content: [text(s)] });
  const cell = (type, s) => ({ type, attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [p(s)] });
  const table = (...rows) => ({ type: "table", content: rows.map((r, i) => ({ type: "tableRow", content: r.map((c) => cell(i ? "tableCell" : "tableHeader", c)) })) });
  const note = (id, title, blocks, ago) => ({
    id, folderId: "f0", title, snippet: "", plain: `${title} ${JSON.stringify(blocks)}`, content: { type: "doc", content: [p(title), ...blocks] },
    isPinned: false, createdAt: t - ago, updatedAt: t - ago, deletedAt: null, isLocked: false,
  });
  localStorage.setItem("tuxnotes-mock-v1", JSON.stringify({
    folders: [{ id: "f0", name: "Notes", isDefault: true, parentId: null, sortOrder: 0, createdAt: t, updatedAt: t }],
    notes: [
      note("plan", "Test plan", [
        p("How to fill it in."),
        h(2, "A. Install"), table(["#", "Try"], ["A1", "Install the release"]),
        h(2, "B. Notes"), p("Some basics."), table(["#", "Try"], ["B1", "Make a zebra note"]),
        h(3, "B extra"), p("Small print."),
        h(2, "C. Folders"), table(["#", "Try"], ["C1", "New folder"]),
      ], 1000),
      note("trip", "Trip plan", [
        h(2, "Packing"), p("Passport"),
        h(2, "Hotel"), p("Room 12"), { type: "paragraph" }, { type: "paragraph" },
        { type: "horizontalRule" }, p("Text after a divider"), p("Last line"),
      ], 60_000),
      note("other", "Other note", [p("Plain text")], 90_000),
    ],
  }));
});
const start = async () => { await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(700); await page.click('.note[data-id="plan"]'); await sleep(400); };
const visible = () => page.evaluate(() => [...document.querySelectorAll(".prose > *")].filter((e) => e.getClientRects().length && e.textContent).map((e) => (e.querySelector("table") || e.tagName === "TABLE" ? `table ${e.textContent.match(/[A-Z]1/)?.[0]}` : e.textContent)));
const arrow = async (heading) => {
  const r = await page.evaluate((heading) => { const e = [...document.querySelectorAll(".prose > .section-heading")].find((x) => x.textContent === heading); const r = e.getBoundingClientRect(); return { x: r.left - 14, y: r.top + r.height / 2 }; }, heading);
  await page.mouse.click(r.x, r.y); await sleep(250);
};
const content = () => page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem("tuxnotes-mock-v1")).notes.find((n) => n.id === "plan").content));
const edited = () => page.evaluate(() => JSON.parse(localStorage.getItem("tuxnotes-mock-v1")).notes.find((n) => n.id === "plan").updatedAt);
const cursorIn = () => page.evaluate(() => { const n = getSelection().anchorNode; return (n?.nodeType === 3 ? n.parentElement : n)?.closest(".prose > *")?.textContent ?? null; });
const putCursor = (txt, atEnd) => page.evaluate((txt, atEnd) => {
  const w = document.createTreeWalker(document.querySelector(".prose"), NodeFilter.SHOW_TEXT);
  let n; while ((n = w.nextNode()) && n.textContent !== txt);
  document.querySelector(".prose").focus();
  const r = document.createRange(); r.setStart(n, atEnd ? n.length : 0); r.collapse(true);
  getSelection().removeAllRanges(); getSelection().addRange(r);
}, txt, atEnd);
const menu = async (label) => { await page.click('button[aria-label="More actions"]'); await sleep(200); const ok = await page.evaluate((label) => { const i = [...document.querySelectorAll(".menu button, .menu [role=menuitem]")].find((x) => x.textContent.trim() === label); if (!i || i.disabled) return false; i.click(); return true; }, label); if (!ok) await page.keyboard.press("Escape"); await sleep(250); return ok; };
const ALL = ["Test plan", "How to fill it in.", "A. Install", "table A1", "B. Notes", "Some basics.", "table B1", "B extra", "Small print.", "C. Folders", "table C1"];

await start();
const before = await content(), editedBefore = await edited();
check("everything shows at first", JSON.stringify(await visible()) === JSON.stringify(ALL), JSON.stringify(await visible()));
check("the title has no arrow", await page.evaluate(() => !document.querySelector(".prose > :first-child.section-heading")));

// Collapse and expand with the arrow
await arrow("A. Install");
check("the arrow hides the section's table", !(await visible()).includes("table A1") && (await visible()).includes("B. Notes"), JSON.stringify(await visible()));
await arrow("B. Notes");
check("…and text, tables and smaller headings under it", JSON.stringify(await visible()) === JSON.stringify(["Test plan", "How to fill it in.", "A. Install", "B. Notes", "C. Folders", "table C1"]), JSON.stringify(await visible()));
await sleep(900);
check("the note itself isn't changed (nor its edited date)", (await content()) === before && (await edited()) === editedBefore);
await page.emulateMediaType("print");
check("printing and PDF show everything", JSON.stringify(await visible()) === JSON.stringify(ALL), JSON.stringify(await visible()));
await page.emulateMediaType("screen");
await arrow("A. Install");
check("the arrow again shows it", (await visible()).includes("table A1"));
await arrow("A. Install");
await page.mouse.click(700, await page.evaluate(() => document.querySelector(".prose > .section-heading").getBoundingClientRect().top + 8)); await sleep(150);
check("clicking a heading's text only puts the cursor there", (await cursorIn()) === "A. Install" && !(await visible()).includes("table A1"));

// Remembered
await page.click('.note[data-id="other"]'); await sleep(350);
check("another note isn't affected", (await visible()).includes("Plain text"));
await page.click('.note[data-id="plan"]'); await sleep(400);
check("coming back, they're still collapsed", !(await visible()).includes("table A1") && !(await visible()).includes("table B1"), JSON.stringify(await visible()));
await start();
check("…and after a restart", !(await visible()).includes("table A1") && !(await visible()).includes("table B1") && (await visible()).includes("table C1"), JSON.stringify(await visible()));
check("only hashes are kept, not the headings", await page.evaluate(() => { const s = localStorage.getItem("tuxnotes-collapsed-v1"); return s.includes("plan") && !s.includes("Install"); }));

// Keyboard
await putCursor("A. Install", true);
await page.keyboard.press("ArrowDown"); await sleep(150);
check("↓ skips what's hidden", (await cursorIn()) === "B. Notes" && !(await visible()).includes("table A1"), await cursorIn());
await page.keyboard.press("Home"); await page.keyboard.press("Backspace"); await sleep(200);
check("Backspace after a collapsed section shows it and deletes nothing", (await visible()).includes("table A1") && (await content()) === before, JSON.stringify(await visible()));
await arrow("A. Install");
await putCursor("A. Install", true); await page.keyboard.press("Delete"); await sleep(200);
check("Delete at the end of a collapsed heading too", (await visible()).includes("table A1") && (await content()) === before);
await arrow("A. Install");

// Find, search
await page.keyboard.down("Control"); await page.keyboard.press("f"); await page.keyboard.up("Control"); await sleep(250);
await page.keyboard.type("zebra"); await sleep(350);
check("Find shows the section with the match", (await visible()).includes("table B1") && !(await visible()).includes("table A1"), JSON.stringify(await visible()));
await page.keyboard.press("Escape"); await sleep(200);
await arrow("B. Notes");
await page.click(".search input"); await page.type(".search input", "zebra"); await sleep(700);
check("searching all notes does as well", (await visible()).includes("table B1"), JSON.stringify(await visible()));
await page.evaluate(() => { const i = document.querySelector(".search input"); i.value = ""; i.dispatchEvent(new Event("input", { bubbles: true })); }); await sleep(400);

// ⋯ menu
check("⋯ → Collapse All Sections", await menu("Collapse All Sections"));
check("…leaves the headings", JSON.stringify(await visible()) === JSON.stringify(["Test plan", "How to fill it in.", "A. Install", "B. Notes", "C. Folders"]), JSON.stringify(await visible()));
const below = await page.evaluate(() => { const r = document.querySelector(".scroll.note-page").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.bottom - 12 }; });
await page.mouse.click(below.x, below.y); await sleep(250);
check("clicking below a collapsed last section doesn't open it", !(await visible()).includes("table C1"), JSON.stringify(await visible()));
check("⋯ → Expand All Sections", (await menu("Expand All Sections")) && JSON.stringify(await visible()) === JSON.stringify(ALL));

// Command palette: the section the cursor is in
await putCursor("Some basics.", true);
await sleep(200); // let the editor see where the cursor went before the shortcut
const palette = async (q) => { await page.keyboard.down("Control"); await page.keyboard.down("Shift"); await page.keyboard.press("P"); await page.keyboard.up("Shift"); await page.keyboard.up("Control"); await sleep(250); await page.keyboard.type(q); await sleep(350); await page.keyboard.press("Enter"); await sleep(400); };
await palette("collapse or");
check("the palette collapses the cursor's section", !(await visible()).includes("Some basics.") && (await cursorIn()) === "B. Notes", `${await cursorIn()} ${JSON.stringify(await visible())}`);
await palette("collapse or");
check("…and expands it again", (await visible()).includes("Some basics."));

// Typing
await arrow("B. Notes");
await putCursor("B. Notes", true);
await page.keyboard.type(" basics"); await sleep(900);
check("a heading edited while collapsed stays collapsed", (await visible()).includes("B. Notes basics") && !(await visible()).includes("table B1"), JSON.stringify(await visible()));
await page.keyboard.press("Enter"); await page.keyboard.type("new line"); await sleep(900);
check("Enter after a collapsed heading opens it, so the new line shows", (await visible()).includes("new line") && (await visible()).includes("table B1"), JSON.stringify(await visible()));
const all = JSON.parse(await content());
check("nothing got lost", all.content.length === JSON.parse(before).content.length + 1 && JSON.stringify(all).includes("zebra"));

// b11: a divider ends a section, so the last one doesn't hide the rest of the note
await page.click('.note[data-id="trip"]'); await sleep(500);
const tripView = () => page.evaluate(() => [...document.querySelectorAll(".prose > *")].filter((e) => e.getClientRects().length).map((e) => (e.tagName === "HR" ? "---" : e.textContent || "(empty)")));
const TRIP = ["Trip plan", "Packing", "Passport", "Hotel", "Room 12", "(empty)", "(empty)", "---", "Text after a divider", "Last line"];
check("divider note shown in full", JSON.stringify(await tripView()) === JSON.stringify(TRIP), JSON.stringify(await tripView()));
await arrow("Hotel");
check("collapsing the last section stops at the divider", JSON.stringify(await tripView()) === JSON.stringify(["Trip plan", "Packing", "Passport", "Hotel", "---", "Text after a divider", "Last line"]), JSON.stringify(await tripView()));
await putCursor("Last line", true);
await page.keyboard.type(" here"); await sleep(900);
check("typing below the divider keeps the section collapsed", (await tripView()).includes("Last line here") && !(await tripView()).includes("Room 12"), JSON.stringify(await tripView()));
await arrow("Packing");
check("…next to another collapsed section", JSON.stringify(await tripView()) === JSON.stringify(["Trip plan", "Packing", "Hotel", "---", "Text after a divider", "Last line here"]), JSON.stringify(await tripView()));
await arrow("Packing");
await putCursor("Text after a divider", false);
await page.keyboard.press("Backspace"); await sleep(600);
const afterDelete = await tripView();
check("deleting the divider (Backspace below it) opens the section again, so nothing you see disappears", JSON.stringify(afterDelete) === JSON.stringify(["Trip plan", "Packing", "Passport", "Hotel", "Room 12", "(empty)", "(empty)", "Text after a divider", "Last line here"]), JSON.stringify(afterDelete));
check("…and the cursor stays where it was", (await cursorIn()) === "Text after a divider", String(await cursorIn()));

console.log(`\n${failures ? failures + " FAILED" : "ALL PASSED"} | page errors: ${errors.length ? JSON.stringify(errors) : "none"}`);
await b.close();
process.exit(failures || errors.length ? 1 : 0);
