// Excel and OpenDocument spreadsheets in the Files window (b26), view only: column letters
// and row numbers as in a spreadsheet app, the sheets' names to switch between them, read
// again when another program changes the file, and a plain message when it can't be read.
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

const BOOK = "/home/you/Documents/budget.xlsx";
await page.goto(BASE + "/icon.png");
await page.evaluate((BOOK) => {
  localStorage.clear();
  localStorage.setItem("tuxnotes-mock-files", JSON.stringify([
    { path: "/home/you/Documents/notes.txt", text: "plain text\n" },
    { path: "/home/you/Documents/broken.xls", text: "not a spreadsheet" },
    { path: BOOK, sheets: [
      { name: "Budget", rows: [["Item", "Cost"], ["Rent", "15000"], ["Food", "0.3"], ["", "", "far"]] },
      { name: "Dates", rows: [["Due", "2026-12-08", "1111-11-11 11:11"]] },
      { name: "Notes", rows: [["hello"]] },
      { name: "Empty", rows: [] },
    ] },
  ]));
}, BOOK);
await page.goto(BASE + "/?window=files", { waitUntil: "load" }); await sleep(900);

const view = () => page.evaluate(() => {
  const t = document.querySelector(".table-scroll");
  const code = document.querySelector(".code-area");
  const cells = (row) => [...row.querySelectorAll(".cell")].map((c) => c.textContent);
  return {
    head: t?.querySelector(".head") ? cells(t.querySelector(".head")) : null,
    rows: t ? [...t.querySelectorAll(".row:not(.head)")].map((r) => [r.querySelector(".num").textContent, ...cells(r)]) : [],
    note: t?.querySelector(".note")?.textContent ?? null,
    sheets: [...document.querySelectorAll(".sheets button")].map((x) => (x.classList.contains("on") ? `[${x.textContent}]` : x.textContent)),
    status: [...document.querySelectorAll(".status > span")].map((s) => s.textContent.trim()),
    codeShown: !!code && getComputedStyle(code).display !== "none",
    banner: document.querySelector(".banner")?.textContent.trim() ?? null,
    dialog: !!document.querySelector("[role=dialog], [role=alertdialog]"),
  };
});
const nothingCut = () => page.evaluate(() => [...document.querySelectorAll(".table-scroll .cell")].filter((c) => c.scrollWidth > c.clientWidth + 1 && !c.textContent.includes("\n")).map((c) => c.textContent));
const clickTab = (name) => page.evaluate((name) => [...document.querySelectorAll(".tab")].find((t) => t.querySelector(".name").textContent === name)?.click(), name);
const clickSheet = (name) => page.evaluate((name) => [...document.querySelectorAll(".sheets button")].find((x) => x.textContent === name)?.click(), name);

let v = await view();
check("a spreadsheet opens as a table (b26)", v.rows.length > 0 && !v.codeShown, JSON.stringify(v));
check("…with columns A, B, C and the rows numbered as in a spreadsheet app", JSON.stringify(v.head) === JSON.stringify(["A", "B", "C"]) && JSON.stringify(v.rows) === JSON.stringify([["1", "Item", "Cost", ""], ["2", "Rent", "15000", ""], ["3", "Food", "0.3", ""], ["4", "", "", "far"]]), JSON.stringify(v));
check("…its sheets' names below, the first one shown", JSON.stringify(v.sheets) === JSON.stringify(["[Budget]", "Dates", "Notes", "Empty"]), JSON.stringify(v.sheets));
check("…and the status bar says it's view only, and how big the sheet is", v.status.some((s) => s.includes("View only")) && v.status.includes("4 rows, 3 columns") && v.status.includes("4 sheets"), JSON.stringify(v.status));
await clickSheet("Dates"); await sleep(400);
check("dates and times fit their columns", JSON.stringify(await nothingCut()) === "[]" && (await view()).rows[0][2] === "2026-12-08", JSON.stringify([await nothingCut(), (await view()).rows]));
check("…with a spreadsheet icon on its tab", await page.evaluate(() => !!document.querySelector(".tab.active svg.lucide-file-spreadsheet")));

await clickSheet("Notes"); await sleep(300);
v = await view();
check("clicking a sheet's name shows that sheet", JSON.stringify(v.rows) === JSON.stringify([["1", "hello"]]) && JSON.stringify(v.sheets) === JSON.stringify(["Budget", "Dates", "[Notes]", "Empty"]) && v.status.includes("1 row, 1 column"), JSON.stringify(v));
await clickSheet("Empty"); await sleep(300);
check("an empty sheet says so", (await view()).note === "This sheet is empty.", JSON.stringify(await view()));

await clickTab("notes.txt"); await sleep(400);
check("a text file next to it still opens as text", (await view()).codeShown);
await clickTab("budget.xlsx"); await sleep(400);
check("…and back on the spreadsheet, the same sheet is shown", JSON.stringify((await view()).sheets) === JSON.stringify(["Budget", "Dates", "Notes", "[Empty]"]), JSON.stringify((await view()).sheets));
await clickSheet("Budget"); await sleep(300);

await page.keyboard.down("Control"); await page.keyboard.press("KeyS"); await page.keyboard.up("Control"); await sleep(400);
v = await view();
check("Ctrl+S on a spreadsheet does nothing (no error, no question)", !v.banner && !v.dialog && v.rows.length === 4, JSON.stringify(v));

await page.evaluate((BOOK) => globalThis.__mockFileChange(BOOK, [{ name: "Budget", rows: [["Item", "Cost"], ["Rent", "16000"]] }]), BOOK);
await sleep(3600);
v = await view();
check("changed by another program: it's read again", JSON.stringify(v.rows) === JSON.stringify([["1", "Item", "Cost"], ["2", "Rent", "16000"]]) && JSON.stringify(v.sheets) === JSON.stringify(["[Budget]"]), JSON.stringify(v));

await clickTab("broken.xls"); await sleep(400);
const message = await page.evaluate(() => [...document.querySelectorAll(".empty h2, .empty p")].map((x) => x.textContent).join(" | "));
check("a spreadsheet that can't be read says so plainly", message.includes("Can't show “broken.xls”") && message.includes("couldn't be read as a spreadsheet"), message);

await page.evaluate(() => localStorage.setItem("tuxnotes-mock-files", "[]"));
await page.reload({ waitUntil: "load" }); await sleep(900);
const welcome = await page.evaluate(() => document.querySelector(".empty")?.textContent ?? "");
check("with nothing open, the window says spreadsheets can be opened too", welcome.includes("Open a file") && welcome.includes("Excel spreadsheets") && welcome.includes("Word documents"), welcome);

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
