// Settings → "Move checked items to the bottom": ticking or unticking an item tidies its whole
// list, so items ticked while the setting was off don't stay in between (b15). Switching the
// setting on doesn't change any note by itself.
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";
const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
const page = await b.newPage();
await page.setViewport({ width: 1100, height: 750 });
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
  const item = (s) => ({ type: "taskItem", attrs: { checked: false }, content: [p(s)] });
  const content = [p("Shopping"), { type: "taskList", content: ["Apples", "Coffee", "Butter", "Milk", "Rice", "Bread", "Eggs"].map(item) }];
  localStorage.setItem("tuxnotes-mock-v1", JSON.stringify({ folders: [{ id: "f0", name: "Notes", isDefault: true, parentId: null, sortOrder: 0, createdAt: t, updatedAt: t }],
    notes: [{ id: "s", folderId: "f0", title: "Shopping", snippet: "", plain: "Shopping", content: { type: "doc", content }, isPinned: false, createdAt: t, updatedAt: t, deletedAt: null, isLocked: false }] }));
  localStorage.setItem("tuxnotes-prefs-v1", JSON.stringify({ sortChecked: false }));
});
await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(700);
await page.click('.note[data-id="s"]'); await sleep(400);

const items = 'ul[data-type="taskList"] > li';
const tick = async (name) => {
  await page.evaluate((items, name) => [...document.querySelectorAll(`.prose ${items}`)].find((li) => li.querySelector(":scope > div").textContent.trim() === name).querySelector("input[type=checkbox]").click(), items, name);
  await sleep(250);
};
/** The list as shown, "✓" before ticked items. */
const shown = () => page.evaluate((items) => [...document.querySelectorAll(`.prose ${items}`)].map((li) => (li.querySelector("input").checked ? "✓" : "") + li.querySelector(":scope > div").textContent.trim()).join(" "), items);
/** The list as saved. */
const saved = () => page.evaluate(() => {
  const note = JSON.parse(localStorage.getItem("tuxnotes-mock-v1")).notes.find((n) => n.id === "s");
  const list = note.content.content.find((n) => n.type === "taskList");
  return { list: list.content.map((i) => (i.attrs.checked ? "✓" : "") + i.content[0].content[0].text).join(" "), edited: note.updatedAt };
});
const setting = async () => {
  await page.click('button[aria-label="Settings"]'); await sleep(300);
  const on = await page.evaluate(() => { const row = [...document.querySelectorAll("label.row")].find((r) => r.textContent.includes("Move checked items to the bottom")); row.querySelector("input").click(); return row.querySelector("input").checked; });
  await page.keyboard.press("Escape"); await sleep(300);
  return on;
};
const undo = async () => {
  await page.evaluate(() => { const p = document.querySelector(".prose > p"); const r = document.createRange(); r.setStart(p.firstChild, 0); r.collapse(true); document.querySelector(".prose").focus(); getSelection().removeAllRanges(); getSelection().addRange(r); });
  await sleep(150);
  await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(300);
};

await tick("Coffee"); await tick("Butter");
check("setting off: ticked items stay where they are", (await shown()) === "Apples ✓Coffee ✓Butter Milk Rice Bread Eggs", await shown());
await sleep(900);
const before = await saved();
check("switching the setting on", await setting());
await sleep(900);
check("…doesn't change the note by itself (nor its edited date)", JSON.stringify(await saved()) === JSON.stringify(before) && (await shown()) === before.list, JSON.stringify(await saved()));

await tick("Bread");
const TIDY = "Apples Milk Rice Eggs ✓Coffee ✓Butter ✓Bread";
check("ticking an item tidies the whole list: the earlier ticked ones go below too (b15)", (await shown()) === TIDY, await shown());
await sleep(900);
check("…and that's saved", (await saved()).list === TIDY, (await saved()).list);
await undo();
check("one Undo takes back both the tick and the tidying", (await shown()) === "Apples ✓Coffee ✓Butter Milk Rice Bread Eggs", await shown());

await tick("Bread");
await tick("Coffee");
check("unticking puts it after the last unticked item, above the ticked ones", (await shown()) === "Apples Milk Rice Eggs Coffee ✓Butter ✓Bread", await shown());

check("switching the setting off", (await setting()) === false);
await tick("Apples");
check("setting off: ticking moves nothing again", (await shown()) === "✓Apples Milk Rice Eggs Coffee ✓Butter ✓Bread", await shown());

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
