// b41: a picture from the web in a Markdown file stays a chip (it's never loaded), but the chip
// opens it in the web browser like a link: Ctrl+click or a middle-click, or right-click →
// Open in Browser / Copy Picture Address. Pictures on this computer, plain clicks and the
// file's text are unchanged.
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";
const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
const page = await b.newPage();
await page.setViewport({ width: 1100, height: 800 });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
// Record what would open in the browser or go to the clipboard, instead of doing it.
await page.evaluateOnNewDocument(() => {
  window.__opened = [];
  window.__copied = [];
  window.open = (url) => { window.__opened.push(url); return null; };
  if (navigator.clipboard) navigator.clipboard.writeText = async (text) => { window.__copied.push(text); };
});
const webRequests = [];
page.on("request", (r) => { if (!r.url().startsWith(BASE)) webRequests.push(r.url()); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); if (!ok) failures++; };

const WEB = "https://example.com/pictures/sunset.png";
const TEXT = ["# Pictures", "", "From the web:", "", `![Web picture](${WEB})`, "", "Not there:", "", "![gone](missing.png)", "", "Last line.", ""].join("\n");

const seed = (path) => page.evaluate(({ path, TEXT }) => {
  localStorage.clear();
  localStorage.setItem("tuxnotes-mock-files", JSON.stringify([{ path, text: TEXT }]));
}, { path, TEXT });
await page.goto(BASE + "/icon.png");
await seed("/home/you/Documents/Pictures.md");
await page.goto(BASE + "/?window=files", { waitUntil: "load" }); await sleep(900);

const chipAt = (name) => page.evaluate((name) => {
  const c = [...document.querySelectorAll(".md-page .md-image")].find((x) => x.textContent.includes(name));
  if (!c) return null;
  const r = c.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, web: c.classList.contains("web"), title: c.title };
}, name);
const opened = () => page.evaluate(() => window.__opened.splice(0));
const copied = () => page.evaluate(() => window.__copied.splice(0));
const menuItems = () => page.evaluate(() => [...document.querySelectorAll(".menu[role=menu] button")].map((x) => x.textContent.trim()));

const web = await chipAt("Web picture");
const gone = await chipAt("gone");
check("the web picture is still a chip with its name", !!web && web.web, JSON.stringify(web));
check("…and isn't loaded from the web", webRequests.length === 0 && !(await page.$(".md-page .md-picture")), JSON.stringify(webRequests));
check("hovering it shows its address and how to open it", web.title.startsWith(WEB) && web.title.includes("Ctrl+click to open it in your web browser"), JSON.stringify(web.title));
check("a picture that isn't there is a plain chip, as before", !!gone && !gone.web && gone.title === "missing.png", JSON.stringify(gone));

// A plain click selects it, as before; it doesn't open anything.
await page.mouse.click(web.x, web.y); await sleep(200);
check("a plain click selects the chip", await page.evaluate(() => !!document.querySelector(".md-page .md-image.web.ProseMirror-selectednode")));
check("…and opens nothing", (await opened()).length === 0);

// While Ctrl is held, it shows the pointing hand, like links.
await page.keyboard.down("Control"); await page.mouse.move(web.x, web.y + 1); await sleep(100);
const cursor = (name) => page.evaluate((name) => getComputedStyle([...document.querySelectorAll(".md-page .md-image")].find((x) => x.textContent.includes(name))).cursor, name);
check("with Ctrl held it shows the pointing hand", (await cursor("Web picture")) === "pointer", await cursor("Web picture"));
check("…but not on a picture that isn't from the web", (await cursor("gone")) !== "pointer", await cursor("gone"));
await page.mouse.click(web.x, web.y); await sleep(200);
await page.keyboard.up("Control");
check("Ctrl+click opens it in the web browser", JSON.stringify(await opened()) === JSON.stringify([WEB]));
await page.keyboard.down("Control"); await page.mouse.click(gone.x, gone.y); await page.keyboard.up("Control"); await sleep(200);
check("Ctrl+click on a picture that isn't from the web opens nothing", (await opened()).length === 0);

// Middle-click opens it too, without pasting anything into the page.
const before = await page.evaluate(() => document.querySelector(".md-page .prose").textContent);
await page.mouse.click(web.x, web.y, { button: "middle" }); await sleep(200);
check("a middle-click opens it", JSON.stringify(await opened()) === JSON.stringify([WEB]));
check("…and doesn't change the page", (await page.evaluate(() => document.querySelector(".md-page .prose").textContent)) === before);

// Right-click: a small menu.
await page.mouse.click(web.x, web.y, { button: "right" }); await sleep(250);
check("right-click shows Open in Browser and Copy Picture Address", JSON.stringify(await menuItems()) === JSON.stringify(["Open in Browser", "Copy Picture Address"]), JSON.stringify(await menuItems()));
await page.evaluate(() => [...document.querySelectorAll(".menu[role=menu] button")].find((x) => x.textContent.trim() === "Open in Browser").click()); await sleep(200);
check("Open in Browser opens it", JSON.stringify(await opened()) === JSON.stringify([WEB]));
check("…and closes the menu", (await menuItems()).length === 0);
await page.mouse.click(web.x, web.y, { button: "right" }); await sleep(250);
await page.evaluate(() => [...document.querySelectorAll(".menu[role=menu] button")].find((x) => x.textContent.trim() === "Copy Picture Address").click()); await sleep(200);
check("Copy Picture Address copies its web address", JSON.stringify(await copied()) === JSON.stringify([WEB]));
await page.mouse.click(web.x, web.y, { button: "right" }); await sleep(250);
await page.keyboard.press("Escape"); await sleep(200);
check("Escape closes the menu without doing anything", (await menuItems()).length === 0 && (await opened()).length === 0 && (await copied()).length === 0);
check("…and the page has the keyboard again", await page.evaluate(() => document.activeElement?.closest?.(".md-page .ProseMirror") != null));
await page.mouse.click(gone.x, gone.y, { button: "right" }); await sleep(250);
check("a picture that isn't from the web gets no such menu", (await menuItems()).length === 0);

// The file's text is exactly as written.
await page.evaluate(() => [...document.querySelectorAll(".view-switch button")].find((x) => x.textContent.trim() === "Markdown")?.click()); await sleep(500);
const source = await page.evaluate(() => [...document.querySelectorAll(".code-area .cm-content .cm-line")].map((l) => l.textContent).join("\n"));
check("the file's text is unchanged", source === TEXT, JSON.stringify(source));
check("the file isn't marked as changed", await page.evaluate(() => !document.querySelector(".tab .dirty") && !document.title.startsWith("●")));

// A read-only file: the chip still opens.
await seed("/etc/Pictures.md");
await page.goto(BASE + "/?window=files", { waitUntil: "load" }); await sleep(900);
const ro = await chipAt("Web picture");
await page.keyboard.down("Control"); await page.mouse.click(ro.x, ro.y); await page.keyboard.up("Control"); await sleep(200);
check("in a read-only file Ctrl+click opens it too", JSON.stringify(await opened()) === JSON.stringify([WEB]));
await page.mouse.click(ro.x, ro.y, { button: "right" }); await sleep(250);
check("…and right-click shows the menu", (await menuItems()).length === 2);
await page.keyboard.press("Escape"); await sleep(200);

check("nothing was loaded from the web at any point", webRequests.length === 0, JSON.stringify(webRequests));
check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
