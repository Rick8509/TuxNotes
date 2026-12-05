// Links in a note (and in a formatted Markdown file) open only with Ctrl+click or a
// middle-click. A plain or Shift+click puts the cursor in the link and shows the link menu.
// The real app also runs Tauri's opener script, which opens any link on a plain click unless
// the click was already handled: a copy of it runs here, recording instead of opening.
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

await page.evaluateOnNewDocument(() => {
  window.__opened = [];
  // What TuxNotes itself opens (in the browser version: window.open).
  window.open = (url) => { window.__opened.push("TuxNotes: " + url); return null; };
  // tauri-plugin-opener's init script (2.7), recording instead of opening.
  window.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.altKey) return;
    const a = e.composedPath().find((n) => n instanceof Node && n.nodeName.toUpperCase() === "A");
    const target = a?.getAttribute("target") ?? a?.ownerDocument.querySelector("base[target]")?.getAttribute("target");
    if (!a || !a.href || (target !== "_blank" && !e.ctrlKey && !e.shiftKey)) return;
    const url = new URL(a.href);
    if (["http:", "https:", "mailto:", "tel:"].every((p) => url.protocol !== p)) return;
    e.preventDefault();
    window.__opened.push("opener plugin: " + url);
  });
});

await page.goto(BASE + "/icon.png");
await page.evaluate(() => {
  localStorage.clear();
  const t = Date.now();
  const tx = (s, href) => (href ? { type: "text", text: s, marks: [{ type: "link", attrs: { href } }] } : { type: "text", text: s });
  const p = (...c) => ({ type: "paragraph", content: c });
  localStorage.setItem("tuxnotes-mock-v1", JSON.stringify({ folders: [{ id: "f0", name: "Notes", isDefault: true, parentId: null, sortOrder: 0, createdAt: t, updatedAt: t }],
    notes: [{ id: "a", folderId: "f0", title: "Links", snippet: "", plain: "Links", content: { type: "doc", content: [p(tx("Links")), p(tx("Read "), tx("the docs", "https://example.com/docs"), tx(" today"))] }, isPinned: false, createdAt: t, updatedAt: t, deletedAt: null, isLocked: false }] }));
  localStorage.setItem("tuxnotes-mock-files", JSON.stringify([{ path: "/home/you/README.md", text: "# Readme\n\nSee [the site](https://example.org/site) for more.\n" }]));
});

const opened = () => page.evaluate(() => { const o = window.__opened; window.__opened = []; return o; });
const linkAt = () => page.evaluate(() => { const r = document.querySelector(".prose a").getBoundingClientRect(); return { x: r.left + 15, y: (r.top + r.bottom) / 2 }; });
const clickLink = async (opts = {}, mods = []) => {
  const at = await linkAt();
  for (const m of mods) await page.keyboard.down(m);
  await page.mouse.click(at.x, at.y, opts);
  for (const m of [...mods].reverse()) await page.keyboard.up(m);
  await sleep(250);
};
const bubble = () => page.evaluate(() => !!document.querySelector(".link-bubble"));
const away = () => page.evaluate(() => {
  const t = document.querySelector(".prose p").firstChild;
  const r = document.createRange(); r.setStart(t, 0); r.collapse(true);
  document.querySelector(".prose").focus(); getSelection().removeAllRanges(); getSelection().addRange(r);
}).then(() => sleep(150));

// ------------------------------------------------------------------ a note
await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(600);
await page.click('.note[data-id="a"]'); await sleep(300);

await clickLink();
check("plain click on a link: nothing opens", JSON.stringify(await opened()) === "[]");
check("…the link menu shows instead", await bubble());
await away();
await clickLink({}, ["Shift"]);
check("Shift+click: nothing opens", JSON.stringify(await opened()) === "[]");
await away();
await clickLink({}, ["Control"]);
check("Ctrl+click: opens the link, once", JSON.stringify(await opened()) === JSON.stringify(["TuxNotes: https://example.com/docs"]));
await away();
await clickLink({ button: "middle" });
check("middle-click: opens the link, once", JSON.stringify(await opened()) === JSON.stringify(["TuxNotes: https://example.com/docs"]));
await away();
await page.evaluate(() => [...document.querySelectorAll(".prose p")][1].dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
await sleep(100);
check("a click elsewhere in the note isn't affected", JSON.stringify(await opened()) === "[]");

// ------------------------------------------------------------------ a formatted Markdown file
await page.goto(BASE + "/?window=files", { waitUntil: "load" }); await sleep(900);
await page.evaluate(() => [...document.querySelectorAll(".tab")].find((t) => t.querySelector(".name").textContent.trim() === "README.md")?.click());
await sleep(400);
check("(the Markdown file shows formatted, with its link)", await page.evaluate(() => document.querySelector(".md-page .prose a")?.textContent === "the site"));
await opened();
await clickLink();
check("Markdown file: plain click opens nothing", JSON.stringify(await opened()) === "[]");
await clickLink({}, ["Control"]);
check("Markdown file: Ctrl+click opens the link, once", JSON.stringify(await opened()) === JSON.stringify(["TuxNotes: https://example.org/site"]));

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
