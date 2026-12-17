// Spelling underlines for text already in a note (b14) and pasted text (b27): the app's web
// engine (WebKit) checks only typed words, so a moment after a note opens, or after a paste,
// TuxNotes steps an invisible cursor through the words. Chrome checks all text itself, so the test calls itself WebKit (its browser ID) to
// make TuxNotes do it, and follows it through the editor's data-spell-recheck mark.
// Checked: only the open note, once, 1.5 s after opening; nothing in the note changes; the
// cursor and focus stay where they were; typing stops it and goes where you typed; nothing
// while spell checking is off, no note is open, the window is hidden or a dialog covers the note.
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";
const WEBKIT = "Mozilla/5.0 (X11; Ubuntu; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
const page = await b.newPage();
await page.setViewport({ width: 1200, height: 800 });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); if (!ok) failures++; };

/** The check's state ("idle", "waiting", "running", "done") and how many words it went through. */
const status = () => page.evaluate(() => {
  const d = document.querySelector(".note-page .prose")?.parentElement.dataset ?? {};
  return { state: d.spellRecheck ?? "idle", words: Number(d.spellRecheckWords ?? 0) };
});
const waitFor = async (state, ms = 6000) => {
  const until = Date.now() + ms;
  while (Date.now() < until) { if ((await status()).state === state) return true; await sleep(20); }
  return false;
};
const saved = (id) => page.evaluate((id) => JSON.parse(localStorage.getItem("tuxnotes-mock-v1")).notes.find((n) => n.id === id), id);
const focused = () => page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName.toLowerCase()}${a.className ? "." + String(a.className).split(" ")[0] : ""}` : null; });
/** The note's lines after its title. */
const lines = () => page.$$eval(".prose > p", (ps) => ps.slice(1).map((p) => p.textContent));
const openNote = async (id) => { await page.click(`.note[data-id="${id}"]`); await sleep(100); };
/** Paste plain text where the cursor is (in the editor matching `where`). */
const paste = (text, where = ".note-page .prose") => page.evaluate((text, where) => {
  const dt = new DataTransfer();
  dt.setData("text/plain", text);
  document.querySelector(where).dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
}, text, where);
/** The cursor at the end of the last line (or of the line `index`). */
const cursorAtEnd = (where = ".note-page .prose", index = -1) => page.evaluate((where, index) => {
  const ps = document.querySelectorAll(`${where} > p`);
  const r = document.createRange();
  r.selectNodeContents(ps[index < 0 ? ps.length + index : index]);
  r.collapse(false);
  document.querySelector(where).focus();
  getSelection().removeAllRanges();
  getSelection().addRange(r);
}, where, index);

const seed = (prefs) => page.evaluate((prefs) => {
  localStorage.clear();
  const t = Date.now() - 3_600_000;
  const p = (s) => ({ type: "paragraph", content: [{ type: "text", text: s }] });
  const note = (id, title, content) => ({ id, folderId: "f0", title, snippet: "", plain: title, content: { type: "doc", content: [p(title), ...content] }, isPinned: false, createdAt: t, updatedAt: t, deletedAt: null, isLocked: false });
  localStorage.setItem("tuxnotes-mock-v1", JSON.stringify({
    folders: [{ id: "f0", name: "Notes", isDefault: true, parentId: null, sortOrder: 0, createdAt: t, updatedAt: t }, { id: "f1", name: "Empty", isDefault: false, parentId: null, sortOrder: 1, createdAt: t, updatedAt: t }],
    notes: [
      // 1 + 4 + 3 words; not the code block, the inline code or the link
      note("sp", "Spelling", [p("thiss sentense has mispelled"), { type: "codeBlock", content: [{ type: "text", text: "const wrongg = 1" }] },
        { type: "paragraph", content: [{ type: "text", text: "anotherr " }, { type: "text", text: "npm i", marks: [{ type: "code" }] }, { type: "text", text: " linne " }, { type: "text", text: "exmple.com", marks: [{ type: "link", attrs: { href: "https://exmple.com" } }] }, { type: "text", text: " heer" }] }]),
      note("ot", "Other", [p("one two three")]),
      note("lg", "Long", Array.from({ length: 6000 }, (_, i) => p(`linne ${i} withh sevral wordz inn it`))),
    ],
  }));
  localStorage.setItem("tuxnotes-prefs-v1", JSON.stringify(prefs));
}, prefs);

await page.setUserAgent(WEBKIT);
await page.goto(BASE + "/icon.png");
await seed({ spellCheck: true });
await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(700);

// Opening a note: it waits, then goes through the note's words once
const before = await saved("sp");
await openNote("sp");
const inList = await focused();
await sleep(900);
check("opening a note: checking waits a moment first", (await status()).state === "waiting", JSON.stringify(await status()));
check("…then goes through the note's words (not code or links) and finishes (b14)", (await waitFor("done")) && (await status()).words === 8, JSON.stringify(await status()));
check("…the focus stays where it was (the note list)", (await focused()) === inList, `${inList} → ${await focused()}`);
await sleep(1200);
const after = await saved("sp");
check("…and the note isn't changed, nor its edited date", JSON.stringify(after) === JSON.stringify(before), after.updatedAt + " vs " + before.updatedAt);
await sleep(2000);
check("…once: it doesn't run again by itself", JSON.stringify(await status()) === JSON.stringify({ state: "done", words: 8 }), JSON.stringify(await status()));

// Pasting (b27): the lines with pasted text are checked after the same quiet moment
await cursorAtEnd(); await sleep(100);
await page.keyboard.press("Enter"); await sleep(100);
await paste("pastedd wordz heere"); await sleep(600);
await paste(" morre"); await sleep(900);
check("pasting: checking waits for a quiet moment after the last paste (b27)", (await status()).state === "waiting", JSON.stringify(await status()));
check("…then checks only the line with the pasted text, once for both pastes", (await waitFor("done")) && (await status()).words === 8 + 4, JSON.stringify(await status()));
check("…which is in the note as pasted", (await lines()).at(-1) === "pastedd wordz heere morre", JSON.stringify(await lines()));

// Moving through notes quickly: only the one you stop on is checked
await openNote("lg"); await sleep(400);
await openNote("sp"); await sleep(400);
await openNote("ot");
await waitFor("done");
check("moving through notes quickly checks only the one you stop on", (await status()).words === 4, JSON.stringify(await status()));

// With the cursor in the note: put back exactly; typing during a check stops it and goes where you typed
await openNote("lg");
await page.evaluate(() => {
  const p = document.querySelectorAll(".prose > p")[2]; // "linne 1 …" (after the title and "linne 0 …")
  const r = document.createRange();
  r.setStart(p.firstChild, 5);
  r.collapse(true);
  document.querySelector(".prose").focus();
  getSelection().removeAllRanges();
  getSelection().addRange(r);
});
const scrollBefore = await page.evaluate(() => document.querySelector(".prose").closest(".scroll, [class*=scroll]")?.scrollTop ?? null);
check("a long note: checking starts", await waitFor("running", 4000), JSON.stringify(await status()));
await sleep(150);
const partWay = (await status()).words;
await page.keyboard.type("XY"); await sleep(50);
check("typing stops it at once", (await status()).state === "waiting", JSON.stringify(await status()));
// Watched right away: reading the note's lines below is slow while a check runs.
const resumed = await waitFor("running", 4000);
const finished = resumed && (await waitFor("done", 30000));
check("…and the text goes where the cursor was", (await lines())[1].startsWith("linneXY 1 withh"), JSON.stringify((await lines()).filter((l) => /[XYZ]/.test(l))));
check("…without changing anything else", (await lines()).length === 6000 && (await lines())[2] === "linne 2 withh sevral wordz inn it");
check("…or scrolling the note", (await page.evaluate(() => document.querySelector(".prose").closest(".scroll, [class*=scroll]")?.scrollTop ?? null)) === scrollBefore);
// Title + 6000 lines of 7 words: 42001 words; starting over would count far more. (Long
// enough that typing lands in the middle of the check, also on a fast computer.)
check("it carries on after a quiet moment, where it was (not from the start)", resumed && finished && (await status()).words > partWay && (await status()).words < 42001 + 50, `${partWay} → ${JSON.stringify(await status())}`);
await page.keyboard.type("Z"); await sleep(50);
check("…and the cursor is put back after it: typing goes on in the same place", (await lines())[1].startsWith("linneXYZ 1 withh"), JSON.stringify((await lines()).filter((l) => /[XYZ]/.test(l))));
for (let i = 0; i < 4; i++) { await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(80); }
check("…and Undo takes back only what you typed: the note is as it was", JSON.stringify(await lines()) === JSON.stringify(Array.from({ length: 6000 }, (_, i) => `linne ${i} withh sevral wordz inn it`)), JSON.stringify((await lines()).slice(0, 3)));

// The cursor in the search box: it stays there, and typing goes there
await openNote("ot"); await sleep(200);
await openNote("lg");
await page.click(".search input"); await sleep(50);
check("with the cursor in the search box, checking starts", await waitFor("running", 4000), JSON.stringify(await status()));
await sleep(100);
await page.keyboard.type("linne 7");
check("…typing goes into the search box", (await page.$eval(".search input", (i) => i.value)) === "linne 7", await page.$eval(".search input", (i) => i.value));
check("…and not into the note", !(await lines()).some((l) => l.includes("linne 7linne") || l.includes("7linne 7")));
await page.evaluate(() => { const i = document.querySelector(".search input"); i.value = ""; i.dispatchEvent(new Event("input", { bubbles: true })); });
await page.keyboard.press("Escape"); await sleep(300);

// A hidden window waits until it's shown
await openNote("sp");
await page.evaluate(() => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
  document.dispatchEvent(new Event("visibilitychange"));
});
await sleep(2500);
check("a hidden window doesn't check", (await status()).state === "waiting", JSON.stringify(await status()));
await page.evaluate(() => {
  delete document.visibilityState;
  document.dispatchEvent(new Event("visibilitychange"));
});
check("…until it's shown", await waitFor("done", 4000), JSON.stringify(await status()));

// No note open: nothing
await page.evaluate(() => [...document.querySelectorAll(".sidebar .row")].find((r) => r.textContent.includes("Empty")).click());
await sleep(2500);
check("no note open: nothing is checked", (await status()).state === "idle", JSON.stringify(await status()));

// Spell checking off: nothing; turning it on checks the open note
await page.goto(BASE + "/icon.png");
await seed({ spellCheck: false });
await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(700);
await openNote("sp");
await sleep(2500);
check("spell checking off: nothing is checked", (await status()).state === "idle", JSON.stringify(await status()));
await cursorAtEnd(); await paste(" pastedd"); await sleep(2000);
check("…nor pasted text", (await status()).state === "idle", JSON.stringify(await status()));
await page.click('button[aria-label="Settings"]'); await sleep(300);
await page.evaluate(() => [...document.querySelectorAll(".window .row")].find((r) => r.textContent.includes("Check spelling while typing")).querySelector("input").click());
await page.keyboard.press("Escape"); await sleep(200);
check("turning it on checks the open note (with the word pasted while it was off)", (await waitFor("done", 5000)) && (await status()).words === 9, JSON.stringify(await status()));

// Turned off and on again while Settings stays open (b14): the note behind Settings can't be
// checked (WebKit leaves inert text alone), so it waits until Settings is closed.
const spellSwitch = () => page.evaluate(() => [...document.querySelectorAll(".window .row")].find((r) => r.textContent.includes("Check spelling while typing")).querySelector("input").click());
await page.click('button[aria-label="Settings"]'); await sleep(300);
await spellSwitch(); await sleep(300); await spellSwitch();
await sleep(3000);
let st = await status();
check("Settings still open 3 s after turning it on: still waiting", st.state === "waiting" && st.words === 0, JSON.stringify(st));
check("…the note behind Settings is inert", await page.evaluate(() => !!document.querySelector(".note-page .prose").closest("[inert]")));
await page.keyboard.press("Escape"); await sleep(200);
check("closing Settings checks the note then", (await waitFor("done", 5000)) && (await status()).words === 9, JSON.stringify(await status()));

// The Files window: a Markdown file's page is checked too
await page.evaluate(() => localStorage.setItem("tuxnotes-mock-files", JSON.stringify([{ path: "/home/you/Documents/todo.md", text: "# Todoo\n\nBuyy some breadd.\n\n```\nnot chekced\n```\n" }])));
await page.goto(BASE + "/?window=files", { waitUntil: "load" }); await sleep(500);
const filesStatus = () => page.evaluate(() => {
  const d = document.querySelector(".md-page .prose")?.parentElement.dataset ?? {};
  return { state: d.spellRecheck ?? "idle", words: Number(d.spellRecheckWords ?? 0) };
});
let fs = await filesStatus();
check("the Files window's Markdown page waits a moment too", fs.state === "waiting", JSON.stringify(fs));
await sleep(2500); fs = await filesStatus();
check("…then checks the page's words (not the code)", fs.state === "done" && fs.words === 4, JSON.stringify(fs));
await cursorAtEnd(".md-page .prose", 0); await paste(" pastedd textt", ".md-page .prose"); await sleep(2500); fs = await filesStatus();
check("…and the line with text pasted into it (b27)", fs.state === "done" && fs.words === 4 + 5, JSON.stringify(fs));

// Chrome itself: never (it checks all text by itself)
const chrome = await b.newPage();
await chrome.goto(BASE + "/", { waitUntil: "load" }); await sleep(700);
await chrome.click('.note[data-id="sp"]'); await sleep(2500);
check("in Chrome nothing is checked (it underlines all text itself)", await chrome.evaluate(() => !document.querySelector(".note-page .prose").parentElement.dataset.spellRecheck));

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
