// Highlighting whole rows and columns in a CSV file or a spreadsheet shown as a table (b31),
// as in a spreadsheet app: a click on a row number highlights the row, a click on a column's
// name the column; Shift+click, Ctrl+click and dragging highlight more; Ctrl+C and the
// right-click menu copy them, tab-separated. The file is unchanged.
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";
const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
const page = await b.newPage();
await page.setViewport({ width: 1100, height: 700 });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); if (!ok) failures++; };

const PEOPLE = 'Name,City,Amount\nAsha,Pune,1200\n"Ravi, Jr.",Delhi,850\nMeera,"two\nlines",3000\nZoya,Agra,10\nKabir,Goa,75\nIra,Kochi,5\n';
// Copies go into a list, not the clipboard.
await page.evaluateOnNewDocument(() => {
  window.__copied = [];
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { window.__copied.push(t); } } });
});
await page.goto(BASE + "/icon.png");
await page.evaluate((PEOPLE) => {
  localStorage.clear();
  const big = ["Id,Value"];
  for (let i = 1; i <= 2000; i++) big.push(`${i},row ${i}`);
  localStorage.setItem("tuxnotes-mock-files", JSON.stringify([
    { path: "/home/you/Documents/book.xlsx", sheets: [{ name: "Sheet1", rows: [["Item", "Cost"], ["Rent", "15000"], ["Food", "300"]] }] },
    { path: "/home/you/Documents/big.csv", text: big.join("\n") + "\n" },
    { path: "/home/you/Documents/people.csv", text: PEOPLE },
  ]));
}, PEOPLE);
await page.goto(BASE + "/?window=files", { waitUntil: "load" }); await sleep(900);

const state = () => page.evaluate(() => ({
  rows: [...document.querySelectorAll(".table-scroll .row.picked:not(.head)")].map((r) => r.querySelector(".num").textContent),
  columns: [...document.querySelectorAll(".table-scroll .head .cell.picked")].map((c) => c.textContent),
  pickedCells: document.querySelectorAll(".table-scroll .row:not(.head) .cell.picked").length,
  copied: [...window.__copied],
  menu: document.querySelector(".menu[role=menu]") ? [...document.querySelectorAll(".menu[role=menu] button")].map((x) => x.textContent.trim()) : null,
  selection: getSelection().toString(),
  focus: document.activeElement?.className ?? "",
}));
const numPoint = (n) => page.evaluate((n) => {
  const num = [...document.querySelectorAll(".table-scroll .row:not(.head) .num")].find((x) => x.textContent === String(n));
  const r = num.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}, n);
const namePoint = (name) => page.evaluate((name) => {
  const c = [...document.querySelectorAll(".table-scroll .head .cell")].find((x) => x.textContent === name);
  const r = c.getBoundingClientRect();
  return { x: r.left + 10, y: r.top + r.height / 2 };
}, name);
const cellPoint = (text) => page.evaluate((text) => {
  const c = [...document.querySelectorAll(".table-scroll .row:not(.head) .cell")].find((x) => x.textContent === text);
  const r = c.getBoundingClientRect();
  return { x: r.left + 6, y: r.top + r.height / 2 };
}, text);
const click = async (p, mods = []) => { for (const m of mods) await page.keyboard.down(m); await page.mouse.click(p.x, p.y); for (const m of mods) await page.keyboard.up(m); await sleep(150); };
const rightClick = async (p) => { await page.mouse.click(p.x, p.y, { button: "right" }); await sleep(200); };
const menuPick = async (label) => { await page.evaluate((label) => [...document.querySelectorAll(".menu[role=menu] button")].find((x) => x.textContent.trim() === label).click(), label); await sleep(150); };
const ctrlC = async () => { await page.keyboard.down("Control"); await page.keyboard.press("KeyC"); await page.keyboard.up("Control"); await sleep(150); };
const clearCopied = () => page.evaluate(() => { window.__copied.length = 0; });

// 1. Rows.
await click(await numPoint(2));
let s = await state();
check("a click on a row number highlights that row (b31)", JSON.stringify(s.rows) === JSON.stringify(["2"]) && s.selection === "", JSON.stringify(s));
check("…in the highlight colour, its number too", await page.evaluate(() => {
  const row = document.querySelector(".table-scroll .row.picked:not(.head)");
  const other = document.querySelector(".table-scroll .row:not(.head):not(.picked)");
  const bg = (el) => getComputedStyle(el).backgroundColor;
  return bg(row.querySelector(".cell")) !== bg(other.querySelector(".cell")) && bg(row.querySelector(".num")) !== bg(other.querySelector(".num"));
}));
check("…and the table keeps the keyboard", s.focus.includes("table-scroll"), s.focus);
await click(await numPoint(5), ["Shift"]);
check("Shift+click highlights the rows in between", JSON.stringify((await state()).rows) === JSON.stringify(["2", "3", "4", "5"]), JSON.stringify((await state()).rows));
await click(await numPoint(3), ["Control"]);
check("Ctrl+click takes one away (or adds one)", JSON.stringify((await state()).rows) === JSON.stringify(["2", "4", "5"]), JSON.stringify((await state()).rows));
await ctrlC();
s = await state();
check("Ctrl+C copies the highlighted rows, tab-separated", JSON.stringify(s.copied) === JSON.stringify(["Ravi, Jr.\tDelhi\t850\nZoya\tAgra\t10\nKabir\tGoa\t75"]), JSON.stringify(s.copied));
await clearCopied();
await click(await numPoint(3));
await ctrlC();
check("…a value with a line break goes in quotes, as spreadsheet apps copy it", JSON.stringify((await state()).copied) === JSON.stringify(['Meera\t"two\nlines"\t3000']), JSON.stringify((await state()).copied));
await clearCopied();
await page.keyboard.press("Escape"); await sleep(100);
check("Escape ends the highlight", (await state()).rows.length === 0);
{
  const a = await numPoint(1), z = await numPoint(4);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(z.x + 60, z.y, { steps: 8 }); await page.mouse.up(); await sleep(150);
  s = await state();
  check("dragging down the row numbers highlights the rows passed (also when the mouse strays onto the values)", JSON.stringify(s.rows) === JSON.stringify(["1", "2", "3", "4"]) && s.selection === "", JSON.stringify(s));
}
await click(await cellPoint("Goa"));
check("a click on a value ends the highlight", (await state()).rows.length === 0);
await click(await numPoint(6));
await page.evaluate(() => { const t = document.querySelector(".table-scroll"); t.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })); }); await sleep(100);
check("…a click on the scroll bar doesn't", JSON.stringify((await state()).rows) === JSON.stringify(["6"]), JSON.stringify((await state()).rows));
{
  const p = await cellPoint("Agra");
  await page.mouse.move(p.x - 2, p.y); await page.mouse.down(); await page.mouse.move(p.x + 30, p.y, { steps: 5 }); await page.mouse.up(); await sleep(150);
  s = await state();
  check("selecting text in the values still works", s.selection.length > 0 && s.rows.length === 0, JSON.stringify(s));
  await page.evaluate(() => getSelection().removeAllRanges());
}
await ctrlC();
check("Ctrl+C with nothing highlighted copies nothing of its own", (await state()).copied.length === 0);

// 2. Columns.
await click(await namePoint("City"));
s = await state();
check("a click on a column's name highlights the column", JSON.stringify(s.columns) === JSON.stringify(["City"]) && s.pickedCells === 6 && s.rows.length === 0, JSON.stringify(s));
await ctrlC();
check("…Ctrl+C copies it with its name on top", JSON.stringify((await state()).copied) === JSON.stringify(['City\nPune\nDelhi\n"two\nlines"\nAgra\nGoa\nKochi']), JSON.stringify((await state()).copied));
await clearCopied();
await click(await namePoint("Amount"), ["Shift"]);
check("Shift+click highlights the columns in between", JSON.stringify((await state()).columns) === JSON.stringify(["City", "Amount"]), JSON.stringify((await state()).columns));
await click(await numPoint(1));
check("…and a row number click switches to that row", JSON.stringify((await state()).rows) === JSON.stringify(["1"]) && (await state()).columns.length === 0, JSON.stringify(await state()));

// 3. The right-click menu.
await page.keyboard.press("Escape"); await sleep(100);
await rightClick(await numPoint(4));
s = await state();
check("a right-click on a row number highlights it and offers Copy Row", JSON.stringify(s.rows) === JSON.stringify(["4"]) && JSON.stringify(s.menu) === JSON.stringify(["Copy Row"]), JSON.stringify(s));
await menuPick("Copy Row");
check("…which copies it", JSON.stringify((await state()).copied) === JSON.stringify(["Zoya\tAgra\t10"]), JSON.stringify((await state()).copied));
check("…and the table has the keyboard again", (await state()).focus.includes("table-scroll"), (await state()).focus);
await clearCopied();
await click(await numPoint(6), ["Shift"]);
await rightClick(await numPoint(5));
check("…on one of several highlighted rows: Copy 3 Rows, and they stay highlighted", JSON.stringify((await state()).menu) === JSON.stringify(["Copy 3 Rows"]) && JSON.stringify((await state()).rows) === JSON.stringify(["4", "5", "6"]), JSON.stringify(await state()));
await page.keyboard.press("Escape"); await sleep(100);
await rightClick(await cellPoint("Goa"));
s = await state();
check("a right-click on a value in them offers Copy 3 Rows and Copy Cell", JSON.stringify(s.menu) === JSON.stringify(["Copy 3 Rows", "Copy Cell"]), JSON.stringify(s.menu));
await menuPick("Copy 3 Rows");
check("…Copy 3 Rows copies them", JSON.stringify((await state()).copied) === JSON.stringify(["Zoya\tAgra\t10\nKabir\tGoa\t75\nIra\tKochi\t5"]), JSON.stringify((await state()).copied));
await clearCopied();
await rightClick(await cellPoint("Pune"));
s = await state();
check("a right-click on a value outside them ends the highlight: Copy Cell only", JSON.stringify(s.menu) === JSON.stringify(["Copy Cell"]) && s.rows.length === 0, JSON.stringify(s));
await page.keyboard.press("Escape"); await sleep(100);
await rightClick(await namePoint("Name"));
s = await state();
check("a right-click on a column's name: Copy Column and Copy Column Name", JSON.stringify(s.menu) === JSON.stringify(["Copy Column", "Copy Column Name"]) && JSON.stringify(s.columns) === JSON.stringify(["Name"]), JSON.stringify(s));
await menuPick("Copy Column Name");
check("…Copy Column Name copies only the name", JSON.stringify((await state()).copied) === JSON.stringify(["Name"]));
await clearCopied();
check("looking and copying don't change the file", !(await page.evaluate(() => !!document.querySelector(".tab .close.dirty"))));

// 4. A long file: the highlight stays on its rows while scrolling.
await page.evaluate(() => [...document.querySelectorAll(".tab")].find((t) => t.querySelector(".name").textContent === "big.csv")?.click()); await sleep(600);
await click(await numPoint(3));
await page.evaluate(() => { const t = document.querySelector(".table-scroll"); t.scrollTop = 26 * 1500; t.dispatchEvent(new Event("scroll")); }); await sleep(300);
s = await state();
const far = await page.evaluate(() => [...document.querySelectorAll(".table-scroll .row:not(.head) .num")].map((n) => n.textContent).slice(0, 1)[0]);
check("…scrolled far away, no other row is highlighted", s.rows.length === 0 && Number(far) > 1000, JSON.stringify({ rows: s.rows, far }));
await click(await numPoint(1520), ["Shift"]);
await page.evaluate(() => { const t = document.querySelector(".table-scroll"); t.scrollTop = 0; t.dispatchEvent(new Event("scroll")); }); await sleep(300);
s = await state();
check("…Shift+click there highlights everything from row 3, also back at the top", s.rows[0] === "3" && !s.rows.includes("2") && s.rows.includes("20"), JSON.stringify(s.rows.slice(0, 5)));
await ctrlC();
const copiedBig = (await state()).copied[0] ?? "";
check("…and Ctrl+C copies all 1,518 rows", copiedBig.split("\n").length === 1518 && copiedBig.startsWith("3\trow 3\n") && copiedBig.endsWith("1520\trow 1520"), `${copiedBig.split("\n").length} lines`);
await clearCopied();

// 5. Spreadsheets.
await page.evaluate(() => [...document.querySelectorAll(".tab")].find((t) => t.querySelector(".name").textContent === "book.xlsx")?.click()); await sleep(600);
await click(await namePoint("B"));
await ctrlC();
s = await state();
check("in a spreadsheet a click on a column letter highlights the column; Ctrl+C copies it without the letter", JSON.stringify(s.columns) === JSON.stringify(["B"]) && JSON.stringify(s.copied) === JSON.stringify(["Cost\n15000\n300"]), JSON.stringify(s));
await clearCopied();
await click(await numPoint(1));
await ctrlC();
check("…and rows the same way", JSON.stringify((await state()).copied) === JSON.stringify(["Item\tCost"]), JSON.stringify((await state()).copied));

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
process.exit(failures ? 1 : 0);
