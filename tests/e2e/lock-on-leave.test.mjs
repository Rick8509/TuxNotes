// Settings → General → "Ask for the password again: When you leave the note": leaving a
// locked note locks all locked notes, so the next one asks for the password. Other choices
// keep them open while you move between notes.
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

async function start(autoLockMinutes) {
  await page.goto(BASE + "/icon.png");
  await page.evaluate((autoLockMinutes) => {
    localStorage.clear();
    localStorage.setItem("tuxnotes-prefs-v1", JSON.stringify({ autoLockMinutes }));
    const t = Date.now();
    const note = (id, title, ago) => ({ id, folderId: "f0", title, snippet: "", plain: title, content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: title }] }] }, isPinned: false, createdAt: t - ago, updatedAt: t - ago, deletedAt: null, isLocked: false });
    localStorage.setItem("tuxnotes-mock-v1", JSON.stringify({
      folders: [{ id: "f0", name: "Notes", isDefault: true, parentId: null, sortOrder: 0, createdAt: t, updatedAt: t }],
      notes: [note("plain", "Shopping", 1000), note("b", "Bank details", 2000), note("c", "Diary", 3000), note("d", "Passwords", 4000)],
    }));
  }, autoLockMinutes);
  await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(600);
}
const open = async (id) => { await page.click(`.note[data-id="${id}"]`); await sleep(350); };
const lockScreen = () => page.$('input[aria-label="Password for locked notes"]').then(Boolean);
const shown = () => page.evaluate(() => document.querySelector(".prose")?.closest(".scroll:not(.hidden)") ? document.querySelector(".prose").textContent : null);
const toast = () => page.$eval(".toast span", (e) => e.textContent).catch(() => null);
const moreMenu = async (label) => {
  await page.click('button[aria-label="More actions"]'); await sleep(150);
  await page.evaluate((label) => [...document.querySelectorAll(".menu button")].find((e) => e.textContent.trim() === label).click(), label); await sleep(250);
};
/** Lock Note… on the open note; the first time it sets the password. */
const lockOpenNote = async (first) => {
  await moreMenu("Lock Note…");
  if (first) {
    await page.type('input[aria-label="New password"]', "hunter22");
    await page.type('input[aria-label="Verify password"]', "hunter22");
  } else {
    await page.type('[aria-labelledby="lock-title"] input[aria-label="Password"]', "hunter22");
  }
  await page.click('[aria-labelledby="lock-title"] button[type="submit"]'); await sleep(500);
};
const unlock = async () => {
  await page.type('input[aria-label="Password for locked notes"]', "hunter22");
  await page.keyboard.press("Enter"); await sleep(500);
};

// --------------------------------------------------- When you leave the note
await start(-1);
await open("b");
await lockOpenNote(true);
check("locking the open note: it stays open", !(await lockScreen()) && (await shown()) === "Bank details");
check("…and the message says until when", (await toast()) === "Note locked. It stays open until you leave it or don't use TuxNotes for 5 minutes.", await toast());
await open("plain");
check("another note opens normally", (await shown()) === "Shopping");
await open("b");
check("going back to the locked note asks for the password", await lockScreen());
await unlock();
check("…and the password opens it", (await shown()) === "Bank details");

await open("c");
await lockOpenNote(false);
check("a second locked note, open after its password", (await shown()) === "Diary" && !(await lockScreen()));
await open("b");
check("from one locked note to another: the password again", await lockScreen());
await unlock();
await page.keyboard.down("Control"); await page.keyboard.press("n"); await page.keyboard.up("Control"); await sleep(500);
await open("b");
check("a new note counts as leaving too", await lockScreen());

// Remove Lock on the open note: it's no longer a locked note, so the others lock right away.
await open("d");
await lockOpenNote(false);
check("(another locked note, open)", (await shown()) === "Passwords");
const menuHas = async (label) => {
  await page.click('button[aria-label="More actions"]'); await sleep(150);
  const has = await page.evaluate((label) => [...document.querySelectorAll(".menu button")].some((e) => e.textContent.trim() === label), label);
  await page.keyboard.press("Escape"); await sleep(150);
  return has;
};
check("while it's open, the other locked notes are open too (Lock Now in the ⋯ menu)", await menuHas("Lock Now"));
await moreMenu("Remove Lock");
check("Remove Lock: the note stays open", (await shown()) === "Passwords");
check("…and the other locked notes lock right away", !(await menuHas("Lock Now")));
await open("c");
check("…so they ask for the password", await lockScreen());

// Settings shows the choice and explains it.
await page.keyboard.down("Control"); await page.keyboard.press(","); await page.keyboard.up("Control"); await sleep(400);
const setting = await page.evaluate(() => {
  const select = document.querySelector('select[aria-label="Ask for the password again"]');
  if (!select) return null;
  return { chosen: select.selectedOptions[0]?.textContent, choices: [...select.options].map((o) => o.textContent), hint: select.closest(".row").querySelector(".hint").textContent };
});
check("Settings: the choice is shown", setting?.chosen === "When you leave the note", JSON.stringify(setting));
check("…with all choices", JSON.stringify(setting?.choices) === JSON.stringify(["When you leave the note", "After 5 minutes without use", "After 10 minutes without use", "After 30 minutes without use", "After 1 hour without use", "After TuxNotes closes"]), JSON.stringify(setting?.choices));
check("…and what it means", setting?.hint.startsWith("As soon as you open another note."), setting?.hint);
await page.select('select[aria-label="Ask for the password again"]', "30"); await sleep(150);
const hint30 = await page.evaluate(() => document.querySelector('select[aria-label="Ask for the password again"]').closest(".row").querySelector(".hint").textContent);
check("the explanation follows the choice", hint30 === "When you haven't typed, clicked or moved the mouse in TuxNotes for 30 minutes.", hint30);
check("…and the choice is saved", (await page.evaluate(() => JSON.parse(localStorage.getItem("tuxnotes-prefs-v1")).autoLockMinutes)) === 30);
await page.keyboard.press("Escape"); await sleep(200);

// --------------------------------------------------- After 10 minutes without use
await start(10);
await open("b");
await lockOpenNote(true);
await open("plain");
await open("b");
check("with a time instead: moving between notes keeps them open", !(await lockScreen()) && (await shown()) === "Bank details");

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
