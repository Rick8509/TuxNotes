// Settings → General → "Open the last note when TuxNotes starts" (on by default): TuxNotes
// starts in the folder and note you had open, and falls back sensibly when they're gone.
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
  const folder = (id, name, i) => ({ id, name, isDefault: id === "f0", parentId: null, sortOrder: i, createdAt: t, updatedAt: t });
  const note = (id, folderId, title, ago, extra = {}) => ({ id, folderId, title, snippet: "", plain: title, content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: title }] }] }, isPinned: false, createdAt: t - ago, updatedAt: t - ago, deletedAt: null, isLocked: false, ...extra });
  const many = Array.from({ length: 30 }, (_, i) => note(`n${i + 1}`, "f0", `Note ${i + 1}`, 100_000 + (30 - i) * 1000));
  localStorage.setItem("tuxnotes-mock-v1", JSON.stringify({
    folders: [folder("f0", "Notes", 0), folder("f1", "Work", 1), folder("f2", "Old", 2)],
    notes: [
      note("top", "f0", "Newest", 1000),
      note("plan", "f1", "Plan", 2000), note("budget", "f1", "Budget", 3000), note("report", "f1", "Report", 4000),
      note("archive", "f2", "Archive", 5000),
      note("diary", "f0", "Diary", 6000, { isLocked: true }),
      ...many,
    ],
    lock: { password: "secret", hint: "" },
  }));
});
await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(600);

const reload = async () => { await page.reload({ waitUntil: "load" }); await sleep(700); };
const listTitle = () => page.$eval(".list h1, h1", (e) => e.textContent.trim());
const selected = () => page.$eval(".note.selected", (e) => e.dataset.id).catch(() => null);
const shownText = () => page.evaluate(() => document.querySelector(".prose")?.closest(".scroll:not(.hidden)") ? document.querySelector(".prose").textContent : null);
const lockScreen = () => page.$('input[aria-label="Password for locked notes"]').then(Boolean);
const remembered = () => page.evaluate(() => localStorage.getItem("tuxnotes-last-note-v1"));
const openFolder = async (id) => { await page.click(`[data-folder-id="${id}"]`); await sleep(350); };
const openAll = async () => { await page.evaluate(() => [...document.querySelectorAll(".sidebar .row")].find((r) => r.textContent.includes("All Notes")).click()); await sleep(350); };
const openNote = async (id) => { await page.click(`.note[data-id="${id}"]`); await sleep(350); };
/** Change the mock's notes as if it happened while TuxNotes was closed. */
const changeDb = (fn) => page.evaluate((src) => {
  const db = JSON.parse(localStorage.getItem("tuxnotes-mock-v1"));
  new Function("db", src)(db);
  localStorage.setItem("tuxnotes-mock-v1", JSON.stringify(db));
}, fn);
const state = async () => `${await listTitle()} / ${await selected()} / ${JSON.stringify((await shownText())?.slice(0, 20) ?? null)}`;

// The first start: nothing remembered yet.
check("first start: All Notes with the top note", (await listTitle()) === "All Notes" && (await selected()) === "top" && (await shownText()) === "Newest", await state());
check("…and that place is remembered", (await remembered()) === '{"folderId":null,"noteId":"top"}', await remembered());

await openFolder("f1"); await openNote("report");
check("only the ids are kept", (await remembered()) === '{"folderId":"f1","noteId":"report"}', await remembered());
await reload();
check("starts in the same folder with the same note", (await listTitle()) === "Work" && (await selected()) === "report" && (await shownText()) === "Report", await state());
check("…the folder is marked in the sidebar", await page.$eval('[data-folder-id="f1"]', (e) => e.classList.contains("active")));

await openAll(); await openNote("n1");
await reload();
const inView = await page.evaluate(() => {
  const list = document.querySelector('.notes[role="listbox"]');
  const row = list?.querySelector(".note.selected")?.getBoundingClientRect();
  const box = list?.getBoundingClientRect();
  return !!row && list.scrollTop > 0 && row.top >= box.top - 1 && row.bottom <= box.bottom + 1;
});
check("a note far down the list: opened, and the list scrolls to it", (await listTitle()) === "All Notes" && (await selected()) === "n1" && (await shownText()) === "Note 1" && inView, await state());

// The note was deleted since: the same folder with its top note.
await openFolder("f1"); await openNote("report");
await changeDb('db.notes.find((n) => n.id === "report").deletedAt = Date.now();');
await reload();
check("note deleted since: the same folder with its top note", (await listTitle()) === "Work" && (await selected()) === "plan" && (await shownText()) === "Plan", await state());

// The note was moved to another folder since: shown in All Notes.
await openNote("budget");
await changeDb('db.notes.find((n) => n.id === "budget").folderId = "f0";');
await reload();
check("note moved to another folder since: All Notes with that note", (await listTitle()) === "All Notes" && (await selected()) === "budget" && (await shownText()) === "Budget", await state());

// The folder was deleted since (its notes went to Notes): All Notes with the note.
await openFolder("f2"); await openNote("archive");
await changeDb('db.folders = db.folders.filter((f) => f.id !== "f2"); db.notes.find((n) => n.id === "archive").folderId = "f0";');
await reload();
check("folder deleted since: All Notes with the note", (await listTitle()) === "All Notes" && (await selected()) === "archive" && (await shownText()) === "Archive", await state());

// A search result from another folder: the note in All Notes; the search isn't kept.
await openFolder("f1");
await page.click(".search input", { count: 3 }); await page.keyboard.type("Note 7"); await sleep(600);
await openNote("n7");
check("(search result opened)", (await shownText()) === "Note 7", await state());
await reload();
check("opened from search results: All Notes with that note", (await listTitle()) === "All Notes" && (await selected()) === "n7" && (await shownText()) === "Note 7", await state());
check("…and the search box starts empty", (await page.$eval(".search input", (e) => e.value)) === "");

// Recently Deleted isn't reopened.
await page.evaluate(() => [...document.querySelectorAll(".sidebar .row")].find((r) => r.textContent.includes("Recently Deleted")).click()); await sleep(350);
await openNote("report");
check("(in Recently Deleted)", (await listTitle()) === "Recently Deleted" && (await shownText()) === "Report", await state());
await reload();
check("Recently Deleted: starts in All Notes with the top note", (await listTitle()) === "All Notes" && (await selected()) === "top" && (await shownText()) === "Newest", await state());

// A locked note opens on its lock screen (locked again, since TuxNotes started again).
await openNote("diary");
check("(locked note open)", await lockScreen());
await reload();
check("locked note: opened on its lock screen", (await selected()) === "diary" && (await lockScreen()) && (await shownText()) === null, await state());
check("…only its id is remembered", (await remembered()) === '{"folderId":null,"noteId":"diary"}', await remembered());

// The setting off: forgotten, and TuxNotes starts as before.
const settingSwitch = () => page.evaluateHandle(() => [...document.querySelectorAll("label.row")].find((r) => r.textContent.includes("Open the last note when TuxNotes starts"))?.querySelector("input"));
await page.click('button[aria-label="Settings"]'); await sleep(250);
check("the setting is in General, on by default", await (await settingSwitch()).evaluate((e) => e?.checked === true));
await (await settingSwitch()).click(); await sleep(200);
check("turning it off forgets the last note", (await remembered()) === null);
await page.keyboard.press("Escape"); await sleep(250);
await openFolder("f1"); await openNote("plan");
check("…and nothing is remembered while it's off", (await remembered()) === null);
await reload();
check("off: starts in All Notes with the top note", (await listTitle()) === "All Notes" && (await selected()) === "top" && (await shownText()) === "Newest", await state());
await openFolder("f1"); await openNote("plan");
await page.click('button[aria-label="Settings"]'); await sleep(250);
await (await settingSwitch()).click(); await sleep(200);
check("turning it on again remembers where you are right away", (await remembered()) === '{"folderId":"f1","noteId":"plan"}', await remembered());
await page.keyboard.press("Escape"); await sleep(250);
await reload();
check("on again: starts in the same folder with the same note", (await listTitle()) === "Work" && (await selected()) === "plan", await state());

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
process.exit(failures ? 1 : 0);
