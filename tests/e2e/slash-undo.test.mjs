// Undo after a slash command goes back to before the "/" in one step: the typed "/check"
// never comes back (with its menu), however slowly it was typed.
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
  const p = (s) => ({ type: "paragraph", content: [{ type: "text", text: s }] });
  localStorage.setItem("tuxnotes-mock-v1", JSON.stringify({ folders: [{ id: "f0", name: "Notes", isDefault: true, parentId: null, sortOrder: 0, createdAt: t, updatedAt: t }],
    notes: [{ id: "a", folderId: "f0", title: "Undo", snippet: "", plain: "Undo", content: { type: "doc", content: [p("Undo"), p("Shopping list")] }, isPinned: false, createdAt: t, updatedAt: t, deletedAt: null, isLocked: false }] }));
});
await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(600);
await page.click('.note[data-id="a"]'); await sleep(300);

/** The note's lines, in short: "p:text", "h1:text", "task:text"… */
const lines = () => page.evaluate(() => [...document.querySelector(".prose").children].map((e) =>
  e.matches('ul[data-type="taskList"]') ? "task:" + e.querySelector("li p").textContent : `${e.tagName.toLowerCase()}:${e.textContent}`).join(" | "));
const menuOpen = () => page.evaluate(() => !!document.querySelector(".slash-menu"));
const mod = async (k, ...mods) => { for (const m of mods) await page.keyboard.down(m); await page.keyboard.press(k); for (const m of [...mods].reverse()) await page.keyboard.up(m); await sleep(250); };
const undo = () => mod("z", "Control");
const redo = () => mod("z", "Control", "Shift");
const atEnd = async (n) => { await page.evaluate((n) => { const p = document.querySelector(".prose").children[n]; const r = document.createRange(); r.selectNodeContents(p); r.collapse(false); document.querySelector(".prose").focus(); getSelection().removeAllRanges(); getSelection().addRange(r); }, n); await sleep(700); };
const start = "p:Undo | p:Shopping list";

// Typed slowly: a pause after the space, after the "/", and before Enter.
await atEnd(1);
await page.keyboard.type(" "); await sleep(700);
await page.keyboard.type("/"); await sleep(700);
await page.keyboard.type("check", { delay: 150 }); await sleep(800);
await page.keyboard.press("Enter"); await sleep(400);
check("(/check made a checklist item)", (await lines()) === "p:Undo | task:Shopping list  | p:", await lines());
await undo();
check("Ctrl+Z: back to before the /, in one step", (await lines()) === "p:Undo | p:Shopping list " && !(await menuOpen()), await lines());
await redo();
check("Ctrl+Shift+Z: the checklist again", (await lines()) === "p:Undo | task:Shopping list  | p:", await lines());
await undo();
await undo();
check("the next Ctrl+Z undoes what came before (the space), not the /check", (await lines()) === start && !(await menuOpen()), await lines());

// Typed fast, straight after other text: the text before the "/" stays.
await atEnd(1);
await page.keyboard.type(" more /check", { delay: 20 });
await sleep(150);
await page.keyboard.press("Enter"); await sleep(400);
check("(typed fast: a checklist item)", (await lines()) === "p:Undo | task:Shopping list more  | p:", await lines());
await undo();
check("Ctrl+Z keeps what was typed before the /", (await lines()) === "p:Undo | p:Shopping list more " && !(await menuOpen()), await lines());
await undo();
check("…and the next Ctrl+Z takes that out", (await lines()) === start, await lines());

// A heading on a new line, then text in it.
await atEnd(1);
await page.keyboard.press("Enter"); await sleep(700);
await page.keyboard.type("/heading", { delay: 80 }); await sleep(600);
await page.keyboard.press("Enter"); await sleep(100);
await page.keyboard.type("Title"); await sleep(700);
check("(a heading with Title, typed straight after)", (await lines()) === start + " | h2:Title | p:", await lines());
await undo();
check("Ctrl+Z: only the typing goes, the heading stays", (await lines()) === start + " | h2: | p:", await lines());
await undo();
check("Ctrl+Z: the heading goes, no /heading", (await lines()) === start + " | p:" && !(await menuOpen()), await lines());
await undo();
check("Ctrl+Z: the new line goes", (await lines()) === start, await lines());

// Today's date.
await atEnd(1);
await page.keyboard.type(" /date", { delay: 80 }); await sleep(600);
await page.keyboard.press("Enter"); await sleep(400);
check("(the date was inserted)", (await lines()).length > (start + " ").length + 4 && !(await lines()).includes("/date"), await lines());
await undo();
check("Ctrl+Z after the date: no date and no /date", (await lines()) === "p:Undo | p:Shopping list " && !(await menuOpen()), await lines());
await undo();

// Escape: "/check" stays as text, and one Ctrl+Z takes it out.
await atEnd(1);
await page.keyboard.type(" /chec", { delay: 80 }); await sleep(700);
await page.keyboard.type("k"); await sleep(300);
await page.keyboard.press("Escape"); await sleep(300);
check("(Escape: /check stays as text)", (await lines()) === "p:Undo | p:Shopping list /check" && !(await menuOpen()), await lines());
await undo();
check("Ctrl+Z takes /check out in one step", (await lines()) === "p:Undo | p:Shopping list ", await lines());
await undo();

// A "/" inside a word isn't a command: undo as usual.
await atEnd(1);
await page.keyboard.type(" a/b"); await sleep(700);
await undo();
check('"a/b" (not a command): Ctrl+Z undoes it as usual', (await lines()) === start, await lines());

await sleep(1200);
check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
