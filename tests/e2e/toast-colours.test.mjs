// The message bar at the bottom ("… moved to Recently Deleted · Undo") is dark with light
// text in both themes; in dark mode it was light, the only thing in the app that was.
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

/** How light a CSS colour is, 0 (black) to 1 (white). */
const lightness = (css) => {
  const [r, g, b] = css.match(/\d+(\.\d+)?/g).map(Number);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};

for (const theme of ["dark", "light"]) {
  await page.goto(BASE + "/icon.png");
  await page.evaluate((theme) => {
    localStorage.clear();
    localStorage.setItem("tuxnotes-prefs-v1", JSON.stringify({ theme }));
    const t = Date.now();
    const note = (id, title) => ({ id, folderId: "f0", title, snippet: "", plain: title, content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: title }] }] }, isPinned: false, createdAt: t, updatedAt: t, deletedAt: null, isLocked: false });
    localStorage.setItem("tuxnotes-mock-v1", JSON.stringify({ folders: [{ id: "f0", name: "Notes", isDefault: true, parentId: null, sortOrder: 0, createdAt: t, updatedAt: t }], notes: [note("a", "Checklist"), note("b", "Other")] }));
  }, theme);
  await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(600);
  await page.click('.note[data-id="a"]'); await sleep(200);
  await page.keyboard.press("Delete"); await sleep(400);
  const c = await page.evaluate(() => {
    const t = document.querySelector(".toast");
    if (!t) return null;
    return { bar: getComputedStyle(t).backgroundColor, text: getComputedStyle(t.querySelector("span")).color, note: (() => { let e = document.querySelector(".prose"); while (e && /rgba\(0, 0, 0, 0\)|transparent/.test(getComputedStyle(e).backgroundColor)) e = e.parentElement; return e ? getComputedStyle(e).backgroundColor : "none"; })(), theme: document.documentElement.dataset.theme ?? "light" };
  });
  check(`${theme}: (the message bar shows, in the ${theme} theme)`, c && c.theme === theme, JSON.stringify(c));
  if (!c) continue;
  check(`${theme}: the bar is dark`, lightness(c.bar) < 0.3, c.bar);
  check(`${theme}: its text is light`, lightness(c.text) > 0.85, c.text);
  if (theme === "dark") check("dark: the bar is lighter than the note behind it, so it stands out", lightness(c.bar) > lightness(c.note) + 0.05, `${c.bar} on ${c.note}`);
}

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
