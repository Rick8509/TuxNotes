// b38: a way between the notes window and the Files window. While the Files window is open,
// the sidebar shows a "Files" section with an "Open Files" row (how many files it has open)
// that brings it to the front, and the command palette has "Show Files Window". The Files
// window has a Notes button at the left end of its title bar that brings the notes window
// to the front. Two pages stand in for the two windows (see mock.ts).
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";
const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); if (!ok) failures++; };
const errors = [];

const notes = await b.newPage();
await notes.setViewport({ width: 1100, height: 700 });
notes.on("pageerror", (e) => errors.push(`notes: ${e.message}`));
await notes.goto(BASE);
await notes.evaluate(() => {
  localStorage.clear();
  localStorage.setItem("tuxnotes-mock-files", JSON.stringify([
    { path: "/home/you/notes.md", text: "# Shopping\n\n- milk\n" },
    { path: "/home/you/script.py", text: "print('hello')\n" },
  ]));
});
await notes.reload();
await sleep(900);

const row = (page = notes) => page.evaluate(() => {
  const r = document.querySelector(".sidebar .open-files, nav .open-files");
  if (!r) return null;
  const sections = [...document.querySelectorAll("nav .section")].map((s) => s.textContent.trim());
  const prev = r.previousElementSibling;
  return { name: r.querySelector(".name")?.textContent.trim(), count: r.querySelector(".count")?.textContent.trim(), title: r.title, before: prev?.textContent.trim(), sections };
});
const focused = (page) => page.evaluate(() => [...(window.__focusedWindows ?? [])]);
const palette = async (q, run) => {
  await notes.keyboard.down("Control"); await notes.keyboard.down("Shift"); await notes.keyboard.press("P"); await notes.keyboard.up("Shift"); await notes.keyboard.up("Control");
  await sleep(250);
  await notes.keyboard.type(q);
  await sleep(300);
  const titles = await notes.evaluate(() => [...document.querySelectorAll(".palette .item .title")].map((t) => t.textContent.trim()));
  await notes.keyboard.press(run ? "Enter" : "Escape");
  await sleep(300);
  return titles;
};
const waitFor = async (fn, ms = 2000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(50); } return v; };

// --- No Files window yet
check("no Open Files row while the Files window isn't open", (await row()) === null);
check("…and no Files section", !(await notes.evaluate(() => [...document.querySelectorAll("nav .section")].some((s) => s.textContent.trim() === "Files"))));
check("…and no \"Show Files Window\" in the palette", !(await palette("show files", false)).includes("Show Files Window"));

// --- The Files window opens with 2 files
const files = await b.newPage();
await files.setViewport({ width: 1000, height: 500 });
files.on("pageerror", (e) => errors.push(`files: ${e.message}`));
await files.goto(`${BASE}/?window=files`);
await files.waitForSelector(".tab");
await sleep(400);
let r = await waitFor(() => row());
check("the Open Files row appears when the Files window opens", r?.name === "Open Files", JSON.stringify(r));
check("…with the number of open files", r?.count === "2", r?.count);
check("…under a Files heading, after the folders", r?.before === "Files" && r.sections.indexOf("Files") > r.sections.indexOf("Folders"), JSON.stringify(r));
check("…with a tooltip", r?.title === "Show the Files window", r?.title);

// --- The Files window's Notes button
await files.bringToFront();
const btn = await files.evaluate(() => {
  const bar = document.querySelector(".titlebar");
  const first = bar?.firstElementChild;
  return { tag: first?.tagName, text: first?.textContent.trim(), title: first?.title, cls: first?.className, beforeTabs: first?.nextElementSibling?.classList.contains("tabs"), icon: !!first?.querySelector("svg") };
});
check("the Files window has a Notes button at the left end of its title bar", btn.tag === "BUTTON" && btn.text === "Notes" && btn.beforeTabs && btn.icon, JSON.stringify(btn));
check("…with a tooltip", btn.title === "Show your notes", btn.title);
await files.click(".titlebar .notes-btn");
await sleep(200);
check("clicking Notes brings the notes window to the front", JSON.stringify(await focused(files)) === '["notes"]', JSON.stringify(await focused(files)));
check("…and leaves the Files window's tabs as they were", (await files.$$eval(".tab", (t) => t.length)) === 2);

// --- The count follows the tabs
await files.click(".tab .close");
r = await waitFor(async () => { const v = await row(); return v?.count === "1" ? v : null; });
check("closing a file updates the count", r?.count === "1", JSON.stringify(await row()));
await files.click(".tab .close");
r = await waitFor(async () => { const v = await row(); return v?.count === "0" ? v : null; });
check("with no files left the row stays (the window is still open), showing 0", r?.count === "0", JSON.stringify(await row()));
await files.click(".empty .btn.primary"); // Open File… adds an example file
r = await waitFor(async () => { const v = await row(); return v?.count === "1" ? v : null; });
check("opening a file updates the count", r?.count === "1", JSON.stringify(await row()));

// --- The row and the palette bring the Files window to the front
await notes.bringToFront();
await notes.click(".open-files");
await sleep(200);
check("clicking Open Files brings the Files window to the front", JSON.stringify(await focused(notes)) === '["files"]', JSON.stringify(await focused(notes)));
check("…and doesn't change the notes list's place", (await notes.evaluate(() => document.querySelector(".row.active .name")?.textContent.trim())) === "All Notes");
await notes.focus(".open-files");
await notes.keyboard.press("Enter");
await sleep(200);
check("the row works from the keyboard", (await focused(notes)).length === 2, JSON.stringify(await focused(notes)));
const titles = await palette("show files", true);
check("the palette has \"Show Files Window\" while it's open", titles.includes("Show Files Window"), JSON.stringify(titles));
check("…which brings the Files window to the front", (await focused(notes)).length === 3, JSON.stringify(await focused(notes)));

// --- The Files window closes
await files.bringToFront();
await files.close({ runBeforeUnload: true });
await notes.bringToFront();
r = await waitFor(async () => ((await row()) === null ? "gone" : null));
check("the row goes away when the Files window closes", r === "gone", JSON.stringify(await row()));
check("…and so does the Files section", !(await notes.evaluate(() => [...document.querySelectorAll("nav .section")].some((s) => s.textContent.trim() === "Files"))));
check("…and the palette entry", !(await palette("show files", false)).includes("Show Files Window"));

// --- A notes window that starts while the Files window is already open
const files2 = await b.newPage();
files2.on("pageerror", (e) => errors.push(`files2: ${e.message}`));
await files2.goto(`${BASE}/?window=files`);
await files2.waitForSelector(".titlebar .notes-btn");
await sleep(400);
const notes2 = await b.newPage();
notes2.on("pageerror", (e) => errors.push(`notes2: ${e.message}`));
await notes2.goto(BASE);
r = await waitFor(() => row(notes2));
check("a notes window opened later shows the row right away", r?.name === "Open Files" && r?.count === "2", JSON.stringify(r));

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
