// A code block's bar (language menu, Copy) stays inside the code block, also in a narrow table
// column (b19): the menu is as wide as the chosen name, and Copy goes on its own line when
// the two don't fit side by side. In a wide code block they stay side by side.
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";
const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
const page = await b.newPage();
await page.setViewport({ width: 1300, height: 700 });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); if (!ok) failures++; };

await page.goto(BASE + "/icon.png");
await page.evaluate(() => {
  localStorage.clear();
  const t = Date.now() - 60_000;
  const p = (s) => ({ type: "paragraph", content: s ? [{ type: "text", text: s }] : [] });
  const cell = (type, w, ...content) => ({ type, attrs: { colspan: 1, rowspan: 1, colwidth: w ? [w] : null }, content });
  const code = (language, text) => ({ type: "codeBlock", attrs: { language }, content: [{ type: "text", text }] });
  // As in the test plan note: the code block in the Result column, 131 px wide.
  const table = { type: "table", content: [
    { type: "tableRow", content: [cell("tableHeader", 56, p("#")), cell("tableHeader", 315, p("Try this")), cell("tableHeader", null, p("What should happen")), cell("tableHeader", 131, p("Result"))] },
    { type: "tableRow", content: [cell("tableCell", 56, p("D14")), cell("tableCell", 315, p("Type python")), cell("tableCell", null, p("A code block with Python colours.")), cell("tableCell", 131, code("python", "print('hi')"))] },
    { type: "tableRow", content: [cell("tableCell", 56, p("D15")), cell("tableCell", 315, p("No language")), cell("tableCell", null, p("Auto-detect")), cell("tableCell", 131, code(null, "const x = 1;\nfunction f() { return x; }"))] },
  ] };
  localStorage.setItem("tuxnotes-mock-v1", JSON.stringify({ folders: [{ id: "f0", name: "Notes", isDefault: true, parentId: null, sortOrder: 0, createdAt: t, updatedAt: t }],
    notes: [{ id: "s", folderId: "f0", title: "Test plan", snippet: "", plain: "Test plan", content: { type: "doc", content: [p("Test plan"), table, code("python", "print('wide')"), p("")] }, isPinned: false, createdAt: t, updatedAt: t, deletedAt: null, isLocked: false }] }));
});
await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(700);
await page.click('.note[data-id="s"]'); await sleep(1200);

/** Each code block: its edges, its cell's left edge, and its menu's and Copy's. */
const blocks = () => page.evaluate(() => [...document.querySelectorAll(".prose .code-block")].map((blk) => {
  const r = (e) => { const x = e.getBoundingClientRect(); return { left: Math.round(x.left), right: Math.round(x.right), top: Math.round(x.top) }; };
  const menu = blk.querySelector(".code-block-language");
  return { block: r(blk), cell: blk.closest("td") ? r(blk.closest("td")) : null, menu: r(menu), copy: r(blk.querySelector(".code-block-copy")), label: menu.selectedOptions[0]?.textContent };
}));
const inside = (x) => x.menu.left >= x.block.left && x.menu.right <= x.block.right && x.copy.left >= x.block.left && x.copy.right <= x.block.right;

const [python, auto, wide] = await blocks();
check("in a narrow column the language menu and Copy stay inside the code block (b19)", inside(python), JSON.stringify(python));
check("…so nothing covers the column next to it", python.menu.left >= python.cell.left, JSON.stringify(python));
check("…with Copy on its own line under the menu", python.copy.top > python.menu.top, JSON.stringify(python));
check("…also with a longer name (Auto-detect …)", inside(auto) && auto.menu.left >= auto.cell.left, JSON.stringify(auto));
check("a wide code block keeps the menu and Copy side by side", wide.menu.top === wide.copy.top && wide.menu.right <= wide.copy.left, JSON.stringify(wide));
check("…the menu only as wide as the chosen name", wide.menu.right - wide.menu.left < 100, JSON.stringify(wide));

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
