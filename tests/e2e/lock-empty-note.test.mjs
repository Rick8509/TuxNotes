// Empty notes can't be locked (b32): Lock Note… is greyed out in the ⋯ menu and the note
// list's right-click menu, and missing from the command palette, until the note has something
// in it. A locked note that's emptied later stays as it is: TuxNotes never looks inside locked
// notes to tidy up.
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
  const p = (s) => ({ type: "paragraph", content: [{ type: "text", text: s }] });
  const note = (id, ago, lines, locked) => ({ id, folderId: "f0", title: lines[0], snippet: "", plain: locked ? "" : lines.join("\n"), content: { type: "doc", content: lines.map(p) }, isPinned: false, createdAt: t - ago, updatedAt: t - ago, deletedAt: null, isLocked: locked });
  localStorage.setItem("tuxnotes-mock-v1", JSON.stringify({
    folders: [{ id: "f0", name: "Notes", isDefault: true, parentId: null, sortOrder: 0, createdAt: t, updatedAt: t }],
    notes: [note("s", 1000, ["Shopping", "Milk"], false), note("l", 2000, ["Bank PINs", "Card 1234"], true)],
    lock: { password: "hunter22", hint: "" },
  }));
});
await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(700);

const menuLock = async () => {
  const item = await page.evaluate(() => { const b = [...document.querySelectorAll(".menu button")].find((x) => x.textContent.trim() === "Lock Note…"); return b ? (b.disabled ? "greyed out" : "available") : "missing"; });
  await page.keyboard.press("Escape"); await sleep(150);
  return item;
};
const moreMenu = async () => { await page.click('button[aria-label="More actions"]'); await sleep(250); return menuLock(); };
const rowMenu = async (id) => {
  await page.evaluate((id) => { const r = document.querySelector(`.note[data-id="${id}"]`).getBoundingClientRect();
    document.querySelector(`.note[data-id="${id}"]`).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 10, button: 2 })); }, id);
  await sleep(300);
  return menuLock();
};
const palette = async () => {
  await page.keyboard.down("Control"); await page.keyboard.down("Shift"); await page.keyboard.press("P"); await page.keyboard.up("Shift"); await page.keyboard.up("Control"); await sleep(250);
  await page.keyboard.type("lock note"); await sleep(400);
  const titles = await page.evaluate(() => [...document.querySelectorAll(".palette .item .title")].map((t) => t.textContent.trim()));
  await page.keyboard.press("Escape"); await sleep(200);
  return titles.includes("Lock Note…") ? "offered" : "not offered";
};
const newNoteId = () => page.evaluate(() => document.querySelector(".note.selected")?.dataset.id);
const selectAllDelete = async () => { await page.keyboard.down("Control"); await page.keyboard.press("a"); await page.keyboard.up("Control"); await page.keyboard.press("Backspace"); await sleep(400); };

// A note with text can be locked.
await page.click('.note[data-id="s"]'); await sleep(500);
check("a note with text: ⋯ → Lock Note… is available", (await moreMenu()) === "available");
check("…and in its right-click menu", (await rowMenu("s")) === "available");

// A new, empty note can't.
await page.click('button[title="New Note (Ctrl+N)"]'); await sleep(600);
const id = await newNoteId();
check("a new, empty note: ⋯ → Lock Note… is greyed out", (await moreMenu()) === "greyed out");
check("…and in its right-click menu", (await rowMenu(id)) === "greyed out");
check("…and the command palette doesn't offer it", (await palette()) === "not offered");

// Typing something makes it lockable; emptying it again doesn't.
await page.click(".prose"); await page.keyboard.type("Secret plans"); await sleep(400);
check("after typing: Lock Note… is available", (await moreMenu()) === "available");
check("…and offered in the command palette", (await palette()) === "offered");
await page.click(".prose"); await selectAllDelete();
check("after deleting everything again: greyed out again", (await moreMenu()) === "greyed out");
check("…in the right-click menu too", (await rowMenu(id)) === "greyed out");

// A locked note emptied later stays as it is (TuxNotes never looks inside locked notes to tidy up).
await page.click('.note[data-id="l"]'); await sleep(600);
await page.type(".locked input", "hunter22"); await page.keyboard.press("Enter"); await sleep(700);
await page.click(".prose"); await selectAllDelete(); await sleep(800);
await page.click('.note[data-id="s"]'); await sleep(600);
const row = await page.evaluate(() => { const r = document.querySelector('.note[data-id="l"]'); return r ? `${r.querySelector(".title").textContent.trim()}${r.querySelector(".lock") ? " (locked)" : ""}` : "gone"; });
check("a locked note emptied later stays in the list, still locked", row === "New Note (locked)", row);

console.log(`\n${failures ? failures + " FAILED" : "ALL PASSED"} | page errors: ${errors.length ? JSON.stringify(errors) : "none"}`);
await b.close();
process.exit(failures || errors.length ? 1 : 0);
