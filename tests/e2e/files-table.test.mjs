// CSV and TSV files as a table in the Files window (b26): Table / Text switch (remembered),
// values in quotes, the separator guessed, big files drawn only where you look, and the file
// unchanged by looking at it.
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

const PEOPLE = 'Name,City,Amount\nAsha,Pune,1200\n"Ravi, Jr.",Delhi,850\n"Meera","two\nlines",3000\n';
await page.goto(BASE + "/icon.png");
await page.evaluate((PEOPLE) => {
  localStorage.clear();
  const big = ["Id,Value"];
  for (let i = 1; i <= 100000; i++) big.push(`${i},row ${i}`);
  localStorage.setItem("tuxnotes-mock-files", JSON.stringify([
    { path: "/home/you/Documents/semi.csv", text: "Item;Price\nTea;1,5\n" },
    { path: "/home/you/Documents/data.tsv", text: "a\tb\n1\t2\n" },
    { path: "/home/you/Documents/big.csv", text: big.join("\n") + "\n" },
    { path: "/home/you/Documents/people.csv", text: PEOPLE },
  ]));
}, PEOPLE);
await page.goto(BASE + "/?window=files", { waitUntil: "load" }); await sleep(900);

const view = () => page.evaluate(() => {
  const t = document.querySelector(".table-scroll");
  const code = document.querySelector(".code-area .code");
  const cells = (row) => [...row.querySelectorAll(".cell")].map((c) => c.textContent);
  return {
    table: !!t,
    codeShown: !!code && getComputedStyle(code).display !== "none",
    head: t?.querySelector(".head") ? cells(t.querySelector(".head")) : null,
    rows: t ? [...t.querySelectorAll(".row:not(.head)")].map((r) => [r.querySelector(".num").textContent, ...cells(r)]) : [],
    status: [...document.querySelectorAll(".status > span, .status > .view-switch button.on")].map((s) => s.textContent.trim()).filter(Boolean),
    dirty: !!document.querySelector(".tab .close.dirty"),
  };
});
const nothingCut = () => page.evaluate(() => [...document.querySelectorAll(".table-scroll .cell")].filter((c) => c.scrollWidth > c.clientWidth + 1 && !c.textContent.includes("\n")).map((c) => c.textContent));
const clickTab = (name) => page.evaluate((name) => [...document.querySelectorAll(".tab")].find((t) => t.querySelector(".name").textContent === name)?.click(), name);
const clickSwitch = (label) => page.evaluate((label) => [...document.querySelectorAll(".view-switch button")].find((x) => x.textContent.trim() === label)?.click(), label);
const shortcut = async () => { await page.keyboard.down("Control"); await page.keyboard.down("Shift"); await page.keyboard.press("KeyM"); await page.keyboard.up("Shift"); await page.keyboard.up("Control"); await sleep(300); };

let v = await view();
check("a CSV file opens as a table (b26)", v.table && !v.codeShown, JSON.stringify(v));
check("…the first row as column names", JSON.stringify(v.head) === JSON.stringify(["Name", "City", "Amount"]), JSON.stringify(v.head));
check("…values in quotes keep their commas and line breaks", JSON.stringify(v.rows) === JSON.stringify([["1", "Asha", "Pune", "1200"], ["2", "Ravi, Jr.", "Delhi", "850"], ["3", "Meera", "two\nlines", "3000"]]), JSON.stringify(v.rows));
check("…the status bar says what's in it", v.status.includes("Table") && v.status.includes("3 rows, 3 columns") && v.status.includes("Comma-separated"), JSON.stringify(v.status));
check("…numbers line up on the right; a value with line breaks shows in full on hover", await page.evaluate(() => {
  const cells = [...document.querySelectorAll(".table-scroll .row:not(.head) .cell")];
  return cells.find((c) => c.textContent === "1200").classList.contains("number") && !cells.find((c) => c.textContent === "Pune").classList.contains("number") && cells.find((c) => c.textContent === "two\nlines").title === "two\nlines";
}));
check("…and looking at it doesn't change the file", !v.dirty);
await sleep(300);
check("…every column wide enough for its values, also right after opening", JSON.stringify(await nothingCut()) === "[]", JSON.stringify(await nothingCut()));
check("the table has the keyboard (arrow keys scroll it)", await page.evaluate(() => document.activeElement?.classList.contains("table-scroll")));

await clickSwitch("Text"); await sleep(400);
v = await view();
check("Text shows the file as text, which can be edited", !v.table && v.codeShown && v.status.includes("Text"), JSON.stringify(v));
await page.click(".code-area .cm-content"); await page.keyboard.down("Control"); await page.keyboard.press("End"); await page.keyboard.up("Control");
await page.keyboard.type("Zoya,Agra,10"); await sleep(300);
await shortcut();
v = await view();
check("Ctrl+Shift+M shows the table again, with the edit", v.table && JSON.stringify(v.rows.at(-1)) === JSON.stringify(["4", "Zoya", "Agra", "10"]) && v.status.includes("4 rows, 3 columns"), JSON.stringify(v));
check("…instead of the text, not above it", !v.codeShown, JSON.stringify(v));
check("…the edit is unsaved, as when edited as text", v.dirty);
await shortcut();
check("…and Ctrl+Shift+M again the text", !(await view()).table);

await page.reload({ waitUntil: "load" }); await sleep(900);
check("the choice is remembered", !(await view()).table && (await view()).status.includes("Text"), JSON.stringify(await view()));
await clickSwitch("Table"); await sleep(300);
check("Table shows the table instead of the text, not above it", (await view()).table && !(await view()).codeShown, JSON.stringify(await view()));

await clickTab("semi.csv"); await sleep(400);
v = await view();
check("semicolons are recognized (with decimal commas)", JSON.stringify(v.rows) === JSON.stringify([["1", "Tea", "1,5"]]) && v.status.includes("Semicolon-separated"), JSON.stringify(v));
await clickTab("data.tsv"); await sleep(400);
v = await view();
check("a TSV file is split at tabs", JSON.stringify(v.head) === JSON.stringify(["a", "b"]) && v.status.includes("Tab-separated"), JSON.stringify(v));

await clickTab("big.csv"); await sleep(800);
v = await view();
check("a big file (100,000 rows) draws only the rows on screen", v.status.includes("100,000 rows, 2 columns") && v.rows.length > 10 && v.rows.length < 80, `${v.rows.length} rows drawn`);
await page.evaluate(() => { const t = document.querySelector(".table-scroll"); t.scrollTop = t.scrollHeight; }); await sleep(300);
v = await view();
check("…scrolled to the end, the last rows are there", JSON.stringify(v.rows.at(-1)) === JSON.stringify(["100000", "100000", "row 100000"]) && v.rows.length < 80, JSON.stringify(v.rows.at(-1)));
check("…with the column names still at the top", await page.evaluate(() => Math.abs(document.querySelector(".table-scroll .head").getBoundingClientRect().top - document.querySelector(".table-scroll").getBoundingClientRect().top) < 1));
await page.evaluate(() => { const t = document.querySelector(".table-scroll"); t.scrollTop = 26 * 50000; }); await sleep(300);
v = await view();
check("…and in the middle, the rows there", v.rows.some((r) => r[0] === "50000" && r[2] === "row 50000"), JSON.stringify(v.rows.slice(0, 2)));

// Changed by another program: the table shows the new values
await clickTab("semi.csv"); await sleep(300);
await page.evaluate(() => globalThis.__mockFileChange("/home/you/Documents/semi.csv", "Item;Price\nCoffee;2,75\n"));
await sleep(3600);
v = await view();
check("changed by another program: the table shows the new values", JSON.stringify(v.rows) === JSON.stringify([["1", "Coffee", "2,75"]]), JSON.stringify(v.rows));

await page.evaluate(() => localStorage.setItem("tuxnotes-mock-files", JSON.stringify([{ path: "/home/you/empty.csv", text: "" }])));
await page.reload({ waitUntil: "load" }); await sleep(900);
check("an empty file says so", await page.evaluate(() => document.querySelector(".table-scroll .note")?.textContent === "This file is empty."));

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
