// Collapsible sections: select lines, choose Aa → Collapsible (or /collapsible, or the
// command palette); the first line becomes the title and its arrow folds the rest. Headings
// don't fold on their own, and a section ends exactly where the selection did (b11: the last
// heading's section used to hide everything after it).
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";
const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
const page = await b.newPage();
await page.setViewport({ width: 1200, height: 900 });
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
  const h = (level, s) => ({ type: "heading", attrs: { level }, content: [text(s)] });
  const c = (...blocks) => ({ type: "collapsible", content: blocks });
  const cell = (type, s) => ({ type, attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [p(s)] });
  const table = (...rows) => ({ type: "table", content: rows.map((r, i) => ({ type: "tableRow", content: r.map((x) => cell(i ? "tableCell" : "tableHeader", x)) })) });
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
        p("Last line"),
      ], 1000),
      note("made", "Made earlier", [c(h(2, "Trip"), p("Pack bags")), p(""), c(p("Last section"), p("hidden line"))], 60_000),
      note("other", "Other note", [p("Plain text")], 90_000),
    ],
  }));
});

const open = async (id) => { await page.click(`.note[data-id="${id}"]`); await sleep(400); };
const start = async () => { await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(700); await open("plan"); };
/** The lines that can be seen, tables as "table A1". */
const visible = () => page.evaluate(() => [...document.querySelectorAll(".prose p, .prose h1, .prose h2, .prose h3, .prose table")]
  .filter((e) => (e.tagName === "TABLE" || !e.closest("td, th")) && e.getClientRects().length && e.textContent)
  .map((e) => (e.tagName === "TABLE" ? `table ${e.textContent.match(/[A-Z]1/)?.[0]}` : e.textContent)));
/** The saved note's lines; a collapsible section as [title | lines]. */
const shape = (id = "plan") => page.evaluate((id) => {
  const n = JSON.parse(localStorage.getItem("tuxnotes-mock-v1")).notes.find((n) => n.id === id);
  const s = (b) => (b.type === "collapsible" ? `[${b.content.map(s).join(" | ")}]` : b.type === "table" ? "table" : (b.content ?? []).map((x) => x.text ?? "").join(""));
  return JSON.stringify(n.content.content.map(s));
}, id);
const content = (id = "plan") => page.evaluate((id) => JSON.stringify(JSON.parse(localStorage.getItem("tuxnotes-mock-v1")).notes.find((n) => n.id === id).content), id);
const edited = () => page.evaluate(() => JSON.parse(localStorage.getItem("tuxnotes-mock-v1")).notes.find((n) => n.id === "plan").updatedAt);
const cursorIn = () => page.evaluate(() => { const n = getSelection().anchorNode; return (n?.nodeType === 3 ? n.parentElement : n)?.closest("p, h1, h2, h3")?.textContent ?? null; });
/** Select from the start of one line to the end of another (or put the cursor in a line). */
const select = (from, to, atEnd = true) => page.evaluate((from, to, atEnd) => {
  const find = (t) => { const w = document.createTreeWalker(document.querySelector(".prose"), NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.parentElement.closest("p, h1, h2, h3")?.textContent === t) return n; };
  const a = find(from), z = find(to);
  document.querySelector(".prose").focus();
  const r = document.createRange(); r.setStart(a, 0); r.setEnd(z, to === from && !atEnd ? 0 : z.length);
  getSelection().removeAllRanges(); getSelection().addRange(r);
}, from, to ?? from, atEnd).then(() => sleep(200));
const putCursor = async (line, atEnd) => { await select(line, line, atEnd); await page.evaluate((atEnd) => (atEnd ? getSelection().collapseToEnd() : getSelection().collapseToStart()), atEnd); await sleep(150); };
const arrow = async (title) => {
  const at = await page.evaluate((title) => { const e = [...document.querySelectorAll(".collapsible-title")].find((x) => x.textContent === title); const r = e.getBoundingClientRect(); return { x: r.left - 14, y: r.top + r.height / 2 }; }, title);
  await page.mouse.click(at.x, at.y); await sleep(250);
};
/** Aa menu → Collapsible: whether it's ticked and can be chosen; chosen when `choose`. */
const styles = async (choose) => {
  await page.click('button[aria-label="Text styles"]'); await sleep(200);
  const item = await page.evaluate(() => { const i = [...document.querySelectorAll(".menu button")].find((x) => x.textContent.replace("✓", "").trim() === "Collapsible"); return i ? { ticked: i.textContent.includes("✓"), disabled: i.disabled } : null; });
  if (choose && item && !item.disabled) await page.evaluate(() => [...document.querySelectorAll(".menu button")].find((x) => x.textContent.replace("✓", "").trim() === "Collapsible").click());
  else await page.keyboard.press("Escape");
  await sleep(300);
  return item;
};
const palette = async (q) => { await page.keyboard.down("Control"); await page.keyboard.down("Shift"); await page.keyboard.press("P"); await page.keyboard.up("Shift"); await page.keyboard.up("Control"); await sleep(250); await page.keyboard.type(q); await sleep(350); await page.keyboard.press("Enter"); await sleep(400); };
const menu = async (label) => { await page.click('button[aria-label="More actions"]'); await sleep(200); const ok = await page.evaluate((label) => { const i = [...document.querySelectorAll(".menu button, .menu [role=menuitem]")].find((x) => x.textContent.trim() === label); if (!i || i.disabled) return false; i.click(); return true; }, label); if (!ok) await page.keyboard.press("Escape"); await sleep(250); return ok; };
const saved = () => sleep(900);

const ORIGINAL = JSON.stringify(["Test plan", "How to fill it in.", "A. Install", "table", "B. Notes", "Some basics.", "table", "B extra", "Small print.", "C. Folders", "table", "Last line"]);
const MADE = JSON.stringify(["Test plan", "How to fill it in.", "A. Install", "table", "[B. Notes | Some basics. | table | B extra | Small print.]", "C. Folders", "table", "Last line"]);

await start();
check("headings don't fold on their own: no arrows", await page.evaluate(() => !document.querySelector(".collapsible-title") && document.querySelectorAll(".prose h2").length === 3));

// ------------------------------------------------------------------ making one
await putCursor("Test plan", true);
check("the note's first line can't be made collapsible", (await styles(false))?.disabled === true);
await select("B. Notes", "Small print.");
check("Aa → Collapsible, with lines selected", (await styles(true))?.disabled === false);
await saved();
check("…they're a section now, ending where the selection did", (await shape()) === MADE, await shape());
const before = await content(), editedBefore = await edited();
await arrow("B. Notes");
check("its arrow hides only its own lines: C. Folders and after stay (b11)",
  JSON.stringify(await visible()) === JSON.stringify(["Test plan", "How to fill it in.", "A. Install", "table A1", "B. Notes", "C. Folders", "table C1", "Last line"]), JSON.stringify(await visible()));
await saved();
check("collapsing doesn't change the note (nor its edited date)", (await content()) === before && (await edited()) === editedBefore);
await page.emulateMediaType("print");
check("printing and PDF show everything", (await visible()).includes("Small print."));
await page.emulateMediaType("screen");
await arrow("B. Notes");
check("the arrow again shows it", (await visible()).includes("Small print."));
await putCursor("Some basics.", true);
check("Aa → Collapsible is ticked inside a section", (await styles(false))?.ticked === true);
await styles(true); await saved();
check("…choosing it again makes them ordinary lines", (await shape()) === ORIGINAL, await shape());
await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await saved();
check("Undo brings the section back", (await shape()) === MADE, await shape());

// ------------------------------------------------------------------ a section inside a section
await select("B extra", "Small print.");
await palette("make collapsible"); await saved();
check("palette → Make Collapsible: a section within the section", (await shape()).includes("[B. Notes | Some basics. | table | [B extra | Small print.]]"), await shape());
await arrow("B extra");
check("…folding it hides only its line", !(await visible()).includes("Small print.") && (await visible()).includes("Some basics.") && (await visible()).includes("C. Folders"));
await arrow("B extra");

// ------------------------------------------------------------------ /collapsible and typing in one
await putCursor("Last line", true);
await page.keyboard.press("Enter"); await page.keyboard.type("/collapsible"); await sleep(400);
await page.keyboard.press("Enter"); await sleep(300);
check("/collapsible: an empty title to write in", await page.evaluate(() => !!document.querySelector(".collapsible-title.empty")) && (await cursorIn()) === "");
await page.keyboard.type("Shopping"); await page.keyboard.press("Enter");
await page.keyboard.type("milk"); await page.keyboard.press("Enter");
await page.keyboard.type("eggs"); await page.keyboard.press("Enter"); await page.keyboard.press("Enter");
await page.keyboard.type("after"); await saved();
check("Enter on an empty last line leaves the section", (await shape()).includes(`"Last line","[Shopping | milk | eggs]","after"`), await shape());
await arrow("Shopping");
await putCursor("Shopping", true);
await page.keyboard.press("Enter"); await page.keyboard.type("x"); await saved();
check("Enter at the end of a collapsed title: a new line after the section, which stays collapsed",
  (await shape()).includes(`"[Shopping | milk | eggs]","x","after"`) && !(await visible()).includes("milk") && (await visible()).includes("x"), await shape());
const typed = await shape();
await putCursor("x", false);
await page.keyboard.press("Backspace"); await sleep(300);
check("Backspace on the line after a collapsed section shows it and deletes nothing", (await visible()).includes("milk") && (await shape()) === typed);
await arrow("Shopping");
await putCursor("Shopping", true);
await page.keyboard.press("Delete"); await sleep(300);
check("Delete at the end of a collapsed title does the same", (await visible()).includes("milk") && (await shape()) === typed);
await putCursor("Shopping", false);
await page.keyboard.press("Backspace"); await saved();
check("Backspace at the start of a title: ordinary lines again", (await shape()).includes(`"Last line","Shopping","milk","eggs","x","after"`), await shape());

// ------------------------------------------------------------------ keyboard, remembering
await arrow("B. Notes");
await putCursor("B. Notes", true);
await page.keyboard.press("ArrowDown"); await sleep(150);
check("↓ skips what's hidden", (await cursorIn()) === "C. Folders" && !(await visible()).includes("Some basics."), await cursorIn());
await open("other");
check("another note isn't affected", (await visible()).includes("Plain text"));
await open("plan");
check("coming back, it's still collapsed", !(await visible()).includes("Some basics.") && (await visible()).includes("C. Folders"));
await start();
check("…and after a restart", !(await visible()).includes("Some basics.") && (await visible()).includes("table C1"), JSON.stringify(await visible()));
check("only hashes are kept, not the titles", await page.evaluate(() => { const s = localStorage.getItem("tuxnotes-collapsed-v1"); return s.includes("plan") && !s.includes("Notes"); }));

// ------------------------------------------------------------------ find, search
await page.keyboard.down("Control"); await page.keyboard.press("f"); await page.keyboard.up("Control"); await sleep(250);
await page.keyboard.type("zebra"); await sleep(350);
check("Find shows the section with the match", (await visible()).includes("table B1"), JSON.stringify(await visible()));
await page.keyboard.press("Escape"); await sleep(200);
await arrow("B. Notes");
await page.click(".search input"); await page.type(".search input", "zebra"); await sleep(700);
check("searching all notes does as well", (await visible()).includes("table B1"), JSON.stringify(await visible()));
await page.evaluate(() => { const i = document.querySelector(".search input"); i.value = ""; i.dispatchEvent(new Event("input", { bubbles: true })); }); await sleep(400);

// ------------------------------------------------------------------ ⋯ menu, palette
await open("made");
check("a note with sections opens with them expanded", JSON.stringify(await visible()) === JSON.stringify(["Made earlier", "Trip", "Pack bags", "Last section", "hidden line"]), JSON.stringify(await visible()));
check("⋯ → Collapse All Sections", await menu("Collapse All Sections"));
check("…leaves the titles", JSON.stringify(await visible()) === JSON.stringify(["Made earlier", "Trip", "Last section"]), JSON.stringify(await visible()));
const below = await page.evaluate(() => { const r = document.querySelector(".scroll.note-page").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.bottom - 12 }; });
await page.mouse.click(below.x, below.y); await sleep(250);
check("clicking below a collapsed last section doesn't open it", !(await visible()).includes("hidden line"), JSON.stringify(await visible()));
check("⋯ → Expand All Sections", (await menu("Expand All Sections")) && (await visible()).includes("hidden line"));
await open("other");
check("in a note without sections, ⋯ → Collapse All is greyed out", !(await menu("Collapse All Sections")));
await palette("collapse all");
check("…and the palette says how to make one", await page.evaluate(() => document.body.innerText.includes("select some lines and choose Aa → Collapsible")));

await open("plan");
await putCursor("Some basics.", true);
await palette("collapse or");
check("palette → Collapse or Expand Section: the cursor's section", !(await visible()).includes("Some basics.") && (await cursorIn()) === "B. Notes", `${await cursorIn()} ${JSON.stringify(await visible())}`);
await page.keyboard.type(" basics"); await saved();
check("a title edited while collapsed stays collapsed", (await visible()).includes("B. Notes basics") && !(await visible()).includes("Some basics."), JSON.stringify(await visible()));
await palette("remove collapsible"); await saved();
check("palette → Remove Collapsible: ordinary lines, all showing", (await shape()).includes(`"B. Notes basics","Some basics.","table","[B extra | Small print.]","C. Folders"`) && (await visible()).includes("Some basics."), await shape());
check("nothing got lost", (await content()).includes("zebra") && (await content()).includes("Small print."));

console.log(`\n${failures ? failures + " FAILED" : "ALL PASSED"} | page errors: ${errors.length ? JSON.stringify(errors) : "none"}`);
await b.close();
process.exit(failures || errors.length ? 1 : 0);
