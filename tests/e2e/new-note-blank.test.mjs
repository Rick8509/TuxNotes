// New Note while the open note is still empty keeps that note (it used to delete it and
// make another, and the page showed "No note selected" for a moment: a blink). Leaving an
// empty note for another note or a folder doesn't show "No note selected" either.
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
  const note = (id, folderId, title, ago) => ({ id, folderId, title, snippet: "", plain: title, content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: title }] }] }, isPinned: false, createdAt: t - ago, updatedAt: t - ago, deletedAt: null, isLocked: false });
  localStorage.setItem("tuxnotes-mock-v1", JSON.stringify({
    folders: [
      { id: "f0", name: "Notes", isDefault: true, parentId: null, sortOrder: 0, createdAt: t, updatedAt: t },
      { id: "f1", name: "Work", isDefault: false, parentId: null, sortOrder: 1, createdAt: t, updatedAt: t },
    ],
    notes: [note("a", "f0", "Shopping", 5000), note("w", "f1", "Meeting", 6000)],
  }));
});
await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(700);

const rows = () => page.$$eval(".note[data-id]", (els) => els.map((e) => e.dataset.id));
const selected = () => page.$eval(".note.selected", (e) => e.dataset.id).catch(() => null);
const typing = () => page.evaluate(() => document.activeElement?.classList.contains("ProseMirror") ?? false);
const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("tuxnotes-mock-v1")).notes.length);
/** Watch the page while `action` runs: did "No note selected" ever appear? */
async function watch(action) {
  await page.evaluate(() => {
    window.__blink = false;
    window.__obs = new MutationObserver(() => { if (document.querySelector("main .empty")) window.__blink = true; });
    window.__obs.observe(document.body, { childList: true, subtree: true });
  });
  await action();
  await sleep(700);
  return page.evaluate(() => { window.__obs.disconnect(); return window.__blink; });
}
const pencil = () => page.click('button[aria-label="New note"]');
const ctrlN = async () => { await page.keyboard.down("Control"); await page.keyboard.press("n"); await page.keyboard.up("Control"); };

// An empty note, then the pencil again.
await pencil(); await sleep(600);
const before = await rows();
const blank = await selected();
check("(a new empty note is open)", before.length === 3 && blank && !["a", "w"].includes(blank), JSON.stringify(before));
let blinked = await watch(pencil);
check("pencil in an empty note: no blink", !blinked);
check("…the same empty note stays open", (await selected()) === blank && JSON.stringify(await rows()) === JSON.stringify(before), JSON.stringify(await rows()));
check("…with the cursor in it", await typing());
check("…and no extra note is saved", (await stored()) === 3, String(await stored()));

blinked = await watch(ctrlN);
check("Ctrl+N in an empty note: no blink, same note", !blinked && (await selected()) === blank && (await rows()).length === 3);

// Typed text (not saved yet) counts: the pencil makes a new note and keeps this one.
await page.keyboard.type("Groceries");
await pencil(); await sleep(600);
const afterTyping = await rows();
check("a note with text: the pencil makes a new one", afterTyping.length === 4 && (await selected()) !== blank, JSON.stringify(afterTyping));
check("…and the text is kept", await page.evaluate((id) => JSON.parse(localStorage.getItem("tuxnotes-mock-v1")).notes.find((n) => n.id === id)?.title, blank) === "Groceries");

// Text typed and then deleted again: empty, so the pencil stays.
const second = await selected();
await page.keyboard.type("abc"); await sleep(900);
for (let i = 0; i < 3; i++) await page.keyboard.press("Backspace");
await sleep(900);
blinked = await watch(pencil);
check("typed and deleted again: the pencil stays in the note", !blinked && (await selected()) === second && (await rows()).length === 4, JSON.stringify(await rows()));

// Leaving an empty note for another note: it goes, without a blink in between.
blinked = await watch(() => page.click('.note[data-id="a"]'));
check("empty note → another note: no blink", !blinked);
check("…the other note is open", (await selected()) === "a" && (await page.$eval(".prose", (e) => e.textContent)) === "Shopping");
check("…and the empty note is gone", !(await rows()).includes(second) && (await stored()) === 3, JSON.stringify(await rows()));

// …or for a folder.
await pencil(); await sleep(600);
const third = await selected();
blinked = await watch(() => page.click('[data-folder-id="f1"]'));
check("empty note → a folder: no blink", !blinked);
check("…the folder's note is open", (await selected()) === "w" && (await page.$eval(".prose", (e) => e.textContent)) === "Meeting");
check("…and the empty note is gone", (await stored()) === 3 && !(await page.evaluate((id) => JSON.parse(localStorage.getItem("tuxnotes-mock-v1")).notes.some((n) => n.id === id), third)));

// In a folder, the pencil makes the note there, and stays in it the second time.
await pencil(); await sleep(600);
const inWork = await selected();
check("pencil in a folder: a new note in that folder", (await page.evaluate((id) => JSON.parse(localStorage.getItem("tuxnotes-mock-v1")).notes.find((n) => n.id === id)?.folderId, inWork)) === "f1");
blinked = await watch(pencil);
check("…and again: no blink, same note", !blinked && (await selected()) === inWork);

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
