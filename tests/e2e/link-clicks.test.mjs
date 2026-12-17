// Links in a note (and in a formatted Markdown file) open only with Ctrl+click or a
// middle-click. A plain or Shift+click puts the cursor in the link and shows the link menu.
// The real app also runs Tauri's opener script, which opens any link on a plain click unless
// the click was already handled: a copy of it runs here, recording instead of opening.
// While Ctrl is held, links show the pointing hand; the link menu stands out from the note.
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
/** The cursor over the link, as the page would show it now. */
const linkCursor = () => page.evaluate(() => getComputedStyle(document.querySelector(".prose a")).cursor);
const hoverLink = async () => { const at = await linkAt(); await page.mouse.move(at.x, at.y); await sleep(100); };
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
const menu = await page.evaluate(() => {
  const m = document.querySelector(".link-bubble");
  const s = getComputedStyle(m);
  return { border: s.borderTopWidth + " " + s.borderTopStyle, background: s.backgroundColor, urlCursor: getComputedStyle(m.querySelector(".url")).cursor };
});
check("…with a clear edge (b21)", menu.border === "1px solid" && menu.background === "rgb(255, 255, 255)", JSON.stringify(menu));
check("…and the link in it shows the pointing hand", menu.urlCursor === "pointer", menu.urlCursor);
await page.evaluate(() => (document.documentElement.dataset.theme = "dark")); await sleep(100);
const dark = await page.evaluate(() => {
  const probe = document.body.appendChild(Object.assign(document.createElement("div"), { style: "background: var(--bg-editor)" }));
  const note = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return { menu: getComputedStyle(document.querySelector(".link-bubble")).backgroundColor, note };
});
check("…in the dark look, lighter than the note", dark.menu === "rgb(44, 44, 46)" && dark.note === "rgb(28, 28, 30)", JSON.stringify(dark));
await page.evaluate(() => delete document.documentElement.dataset.theme);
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

await hoverLink();
check("over a link: the text cursor", (await linkCursor()) === "text", await linkCursor());
await page.keyboard.down("Control"); await sleep(100);
check("…holding Ctrl: the pointing hand, as Ctrl+click opens it (b21)", (await linkCursor()) === "pointer", await linkCursor());
await page.keyboard.up("Control"); await sleep(100);
check("…letting go of Ctrl: the text cursor again", (await linkCursor()) === "text", await linkCursor());
await page.keyboard.down("Control"); await page.evaluate(() => window.dispatchEvent(new Event("blur"))); await sleep(100);
check("…and when the window loses the keyboard with Ctrl down, not stuck on the hand", (await linkCursor()) === "text", await linkCursor());
await page.keyboard.up("Control");
const move = (x, ctrlKey) => page.evaluate((x, ctrlKey) => document.querySelector(".prose").dispatchEvent(new MouseEvent("mousemove", { bubbles: true, screenX: x, screenY: 300, ctrlKey })), x, ctrlKey).then(() => sleep(100));
await move(500, true);
check("…Ctrl held while moving the mouse (pressed in another window): the hand", (await linkCursor()) === "pointer", await linkCursor());
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keyup", { key: "Control", ctrlKey: true }))); await sleep(100);
check("…Ctrl let go: the text cursor, even when the key event still says Ctrl is down (as in WebKitGTK)", (await linkCursor()) === "text", await linkCursor());
await move(520, false);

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
await hoverLink(); await page.keyboard.down("Control"); await sleep(100);
const mdHand = await linkCursor();
await page.keyboard.up("Control"); await sleep(100);
check("Markdown file: the pointing hand while Ctrl is held, the text cursor without", mdHand === "pointer" && (await linkCursor()) === "text", `${mdHand} / ${await linkCursor()}`);

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
