// Pictures in Markdown files in the Files window (b18): a picture next to the file (as a
// note's Markdown export puts it, spaces written as %20) or a folder up is shown as the
// picture; one from the web, or one that isn't there, stays a chip with its name. The file's
// text never changes because of them.
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";
const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
const page = await b.newPage();
await page.setViewport({ width: 1100, height: 800 });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); if (!ok) failures++; };

const TRIP = [
  "# Trip",
  "",
  "Packing list",
  "",
  "![sunset.png](Trip%20files/sunset.png)",
  "",
  "![logo](../images/logo.png)",
  "",
  "![web](https://example.com/x.png)",
  "",
  "![gone](Trip%20files/missing.png)",
  "",
  "Last line.",
  "",
].join("\n");

await page.goto(BASE + "/icon.png");
await page.evaluate((TRIP) => {
  localStorage.clear();
  const picture = (w, h, colour) => {
    const c = document.createElement("canvas");
    Object.assign(c, { width: w, height: h });
    const g = c.getContext("2d");
    g.fillStyle = colour;
    g.fillRect(0, 0, w, h);
    return c.toDataURL("image/png");
  };
  localStorage.setItem("tuxnotes-mock-files", JSON.stringify([
    { path: "/home/you/Documents/Trip.md", text: TRIP },
    { path: "/home/you/Documents/Trip files/sunset.png", picture: picture(240, 120, "#e8a33d") },
    { path: "/home/you/images/logo.png", picture: picture(64, 64, "#3d7be8") },
  ]));
}, TRIP);
await page.goto(BASE + "/?window=files", { waitUntil: "load" }); await sleep(900);

check("only the Markdown file opens, not the pictures", await page.evaluate(() => [...document.querySelectorAll(".tab .name")].map((n) => n.textContent.trim()).join() === "Trip.md"));
await page.waitForFunction(() => document.querySelectorAll(".md-page .md-picture img").length >= 2, { timeout: 5000 }).catch(() => {});
const pictures = () => page.evaluate(() => [...document.querySelectorAll(".md-page .md-picture img")].map((i) => `${i.alt} ${i.naturalWidth}x${i.naturalHeight}`));
check("a picture next to the file is shown, also with %20 for its spaces (b18)", (await pictures()).includes("sunset.png 240x120"), JSON.stringify(await pictures()));
check("…and one a folder up (../images/logo.png)", (await pictures()).includes("logo 64x64"), JSON.stringify(await pictures()));
const chips = () => page.evaluate(() => [...document.querySelectorAll(".md-page .md-image")].map((c) => c.textContent.trim()));
check("a picture from the web, and one that isn't there, stay chips with their names", JSON.stringify(await chips()) === JSON.stringify(["🖼 web", "🖼 gone"]), JSON.stringify(await chips()));
check("pictures are as wide as the page at most", await page.evaluate(() => [...document.querySelectorAll(".md-page .md-picture img")].every((i) => i.getBoundingClientRect().width <= document.querySelector(".md-page .prose").getBoundingClientRect().width)));

check("the page follows the editor's rules (a picture alone on its line is in a line)", await page.evaluate(() => { try { document.querySelector(".md-page .ProseMirror").pmViewDesc.node.check(); return true; } catch { return false; } }));

// Clicking a picture selects it, as in a note
await page.evaluate(() => {
  const r = document.querySelector(".md-page .md-picture img").getBoundingClientRect();
  globalThis.__at = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
const at = await page.evaluate(() => globalThis.__at);
await page.mouse.click(at.x, at.y); await sleep(200);
check("clicking a picture selects it", await page.evaluate(() => !!document.querySelector(".md-page .md-picture.ProseMirror-selectednode")));

// Editing the text next to them leaves their lines exactly as written
await page.evaluate(() => {
  const p = [...document.querySelectorAll(".md-page .prose p")].find((x) => x.textContent === "Last line.");
  const r = document.createRange();
  r.setStart(p.firstChild, "Last line".length);
  r.setEnd(p.firstChild, "Last line.".length);
  getSelection().removeAllRanges();
  getSelection().addRange(r);
});
await page.keyboard.type("!"); await sleep(500);
await page.evaluate(() => [...document.querySelectorAll(".view-switch button")].find((x) => x.textContent.trim() === "Markdown")?.click()); await sleep(500);
const source = await page.evaluate(() => [...document.querySelectorAll(".code-area .cm-content .cm-line")].map((l) => l.textContent).join("\n"));
check("editing a line changes only that line; the pictures' lines stay as written", source === TRIP.replace("Last line.", "Last line!"), JSON.stringify(source));

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
