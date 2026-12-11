// Links in a CSV file or a spreadsheet shown as a table (b30): web and email addresses look
// like links; a click shows a small box with the full address, Open and Copy; Ctrl+click and
// a middle-click open them; a right-click copies the value or the link. Nothing else opens
// them, and the file is unchanged.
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

const LONG = "https://www.example.com/products/notebooks/linux-desktop?ref=newsletter&utm_source=mail";
const CSV = [
  "Name,Website,Email,Notes,Amount",
  `Asha Rao,${LONG},asha@example.com,Asked for a quote,1200`,
  "Ravi Kumar,example.org,ravi.kumar@example.org,See https://docs.example.org/guide for setup,3.14",
  "Meera Shah,https://github.com/example/project,meera@example.net,Called twice and wants the bigger notebook so write back after the holidays,192.168.1.10",
  "Zoya Khan,,zoya@example.com,www.example.in/contact,v1.2.3",
].join("\n") + "\n";
// Nothing leaves the page: links "open" into a list, copies go into another.
await page.evaluateOnNewDocument(() => {
  window.__opened = [];
  window.__copied = [];
  window.open = (url) => { window.__opened.push(String(url)); return null; };
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { window.__copied.push(t); } } });
});
await page.goto(BASE + "/icon.png");
await page.evaluate((CSV) => {
  localStorage.clear();
  localStorage.setItem("tuxnotes-mock-files", JSON.stringify([
    { path: "/home/you/Documents/book.xlsx", sheets: [{ name: "Links", rows: [["Site", "Mail"], ["tuxnotes.example.com", "team@example.com"], ["1.5", "plain"]] }] },
    { path: "/home/you/Documents/contacts.csv", text: CSV },
  ]));
}, CSV);
await page.goto(BASE + "/?window=files", { waitUntil: "load" }); await sleep(900);
const startUrl = page.url();

const state = () => page.evaluate(() => ({
  opened: [...window.__opened],
  copied: [...window.__copied],
  bubble: document.querySelector(".link-bubble") ? [...document.querySelectorAll(".link-bubble button")].map((x) => x.textContent.trim()) : null,
  menu: document.querySelector(".menu[role=menu]") ? [...document.querySelectorAll(".menu[role=menu] button")].map((x) => x.textContent.trim()) : null,
}));
/** Centre of the n-th link (in document order) whose text is `text`. */
const linkPoint = (text) => page.evaluate((text) => {
  const a = [...document.querySelectorAll(".table-scroll a.link")].find((x) => x.textContent === text);
  if (!a) return null;
  const r = a.getBoundingClientRect();
  return { x: Math.min(r.left + 30, r.right - 4), y: r.top + r.height / 2 };
}, text);
const cellPoint = (text) => page.evaluate((text) => {
  const c = [...document.querySelectorAll(".table-scroll .cell")].find((x) => x.textContent === text);
  const r = c.getBoundingClientRect();
  return { x: r.left + 6, y: r.top + r.height / 2 };
}, text);
const clickLink = async (text, opts = {}) => { const p = await linkPoint(text); await page.mouse.click(p.x, p.y, opts); await sleep(200); };
const clickBubble = async (label) => { await page.evaluate((label) => [...document.querySelectorAll(".link-bubble button")].find((x) => x.textContent.trim() === label || (label === "url" && x.classList.contains("url"))).click(), label); await sleep(200); };
const rightClick = async (p) => { await page.mouse.click(p.x, p.y, { button: "right" }); await sleep(200); };
const closeMenu = async () => { await page.keyboard.press("Escape"); await sleep(150); };
const resetLists = () => page.evaluate(() => { window.__opened.length = 0; window.__copied.length = 0; });

// 1. How they look.
const looks = await page.evaluate(() => {
  const cells = [...document.querySelectorAll(".table-scroll .row:not(.head) .cell")];
  return {
    links: [...document.querySelectorAll(".table-scroll a.link")].map((a) => [a.textContent, a.getAttribute("href")]),
    texts: cells.map((c) => c.textContent),
    headLinks: document.querySelectorAll(".table-scroll .head a").length,
    colour: (() => { const a = document.querySelector(".table-scroll a.link"); const s = getComputedStyle(a); return { color: s.color, plain: getComputedStyle(cells[0]).color, line: s.textDecorationLine, cursor: s.cursor }; })(),
    title: cells.find((c) => c.textContent.startsWith("https://www.example.com"))?.title,
  };
});
check("web and email addresses are links (b30)", JSON.stringify(looks.links) === JSON.stringify([
  [LONG, LONG], ["asha@example.com", "mailto:asha@example.com"],
  ["example.org", "https://example.org"], ["ravi.kumar@example.org", "mailto:ravi.kumar@example.org"], ["https://docs.example.org/guide", "https://docs.example.org/guide"],
  ["https://github.com/example/project", "https://github.com/example/project"], ["meera@example.net", "mailto:meera@example.net"],
  ["zoya@example.com", "mailto:zoya@example.com"], ["www.example.in/contact", "https://www.example.in/contact"],
]), JSON.stringify(looks.links));
check("…only the address inside longer text; numbers, IP addresses and versions stay plain", looks.texts.includes("See https://docs.example.org/guide for setup") && ["3.14", "192.168.1.10", "v1.2.3", "1200"].every((v) => looks.texts.includes(v)), JSON.stringify(looks.texts));
check("…in the link colour, underlined, with the pointing hand", looks.colour.color !== looks.colour.plain && looks.colour.line === "underline" && looks.colour.cursor === "pointer", JSON.stringify(looks.colour));
check("…not in the column names; a value that is just a link has no hover text (it would cover the box)", looks.headLinks === 0 && looks.title === "", looks.title);
check("…and every column is still wide enough for its values (very long ones are cut, as before)", await page.evaluate(() => [...document.querySelectorAll(".table-scroll .cell")].filter((c) => c.scrollWidth > c.clientWidth + 1 && c.textContent.length <= 40).length === 0));

// 2. A click shows the box; nothing is opened.
await clickLink(LONG);
let s = await state();
check("a click on a link shows its box: the address, Open, Copy", JSON.stringify(s.bubble) === JSON.stringify(["www.example.com/products/noteboo…utm_source=mail", "Open", "Copy"]) && !s.opened.length && page.url() === startUrl, JSON.stringify(s));
check("…under the link, inside the window", await page.evaluate(() => {
  const box = document.querySelector(".link-bubble").getBoundingClientRect();
  const a = document.querySelector(".table-scroll a.link").getBoundingClientRect();
  return box.top >= a.bottom && box.top - a.bottom < 10 && box.right <= innerWidth && box.left >= 0;
}));
check("…its address shows in full on hover", await page.evaluate((LONG) => document.querySelector(".link-bubble .url").title === LONG, LONG));
check("…no other hover text while the box is open", await page.evaluate(() => [...document.querySelectorAll(".table-scroll .cell")].every((c) => !c.title)));
check("…the address isn't cut off in it", await page.evaluate(() => { const u = document.querySelector(".link-bubble .url"); return u.scrollWidth <= u.clientWidth; }));
check("…the table keeps the keyboard", await page.evaluate(() => document.activeElement?.classList.contains("table-scroll")));
await clickBubble("Copy");
s = await state();
check("Copy copies the whole address and says so", JSON.stringify(s.copied) === JSON.stringify([LONG]) && s.bubble?.includes("Copied"), JSON.stringify(s));
await clickBubble("Open");
s = await state();
check("Open opens it in the web browser and closes the box", JSON.stringify(s.opened) === JSON.stringify([LONG]) && s.bubble === null, JSON.stringify(s));
await resetLists();
await clickLink("asha@example.com"); await clickBubble("url");
s = await state();
check("a click on the address in the box opens it too (an email address: a new email)", JSON.stringify(s.opened) === JSON.stringify(["mailto:asha@example.com"]), JSON.stringify(s));
await clickLink("asha@example.com"); await clickBubble("Copy");
check("…and Copy copies the email address without mailto:", JSON.stringify((await state()).copied) === JSON.stringify(["asha@example.com"]));
await resetLists();

// 3. Closing the box.
await clickLink("example.org"); await page.keyboard.press("Escape"); await sleep(150);
check("Escape closes the box", (await state()).bubble === null);
check("…and other long values show in full on hover again", await page.evaluate(() => [...document.querySelectorAll(".table-scroll .cell")].find((c) => c.textContent.startsWith("Called twice"))?.title.startsWith("Called twice")));
await clickLink("example.org"); { const p = await cellPoint("Ravi Kumar"); await page.mouse.click(p.x, p.y); await sleep(150); }
check("…so does a click elsewhere", (await state()).bubble === null);
await clickLink("example.org"); await clickLink("meera@example.net");
check("a click on another link shows that one's box", JSON.stringify((await state()).bubble) === JSON.stringify(["meera@example.net", "Open", "Copy"]), JSON.stringify(await state()));
await page.evaluate(() => { const t = document.querySelector(".table-scroll"); t.scrollTop = 0; t.dispatchEvent(new Event("scroll")); }); await sleep(150);
check("…scrolling closes it", (await state()).bubble === null);

// 4. Opening straight away; selecting text.
await page.keyboard.down("Control"); await clickLink("https://github.com/example/project"); await page.keyboard.up("Control");
s = await state();
check("Ctrl+click opens a link straight away, without the box", JSON.stringify(s.opened) === JSON.stringify(["https://github.com/example/project"]) && s.bubble === null && page.url() === startUrl, JSON.stringify(s));
await resetLists();
await clickLink("www.example.in/contact", { button: "middle" });
s = await state();
check("…so does a middle-click", JSON.stringify(s.opened) === JSON.stringify(["https://www.example.in/contact"]) && s.bubble === null, JSON.stringify(s));
await resetLists();
{
  const r = await page.evaluate(() => { const a = [...document.querySelectorAll(".table-scroll a.link")].find((x) => x.textContent === "https://github.com/example/project"); const b = a.getBoundingClientRect(); return { l: b.left + 3, r: b.left + 90, y: b.top + b.height / 2 }; });
  await page.mouse.move(r.l, r.y); await page.mouse.down(); await page.mouse.move(r.r, r.y, { steps: 6 }); await page.mouse.up(); await sleep(200);
  s = await state();
  const sel = await page.evaluate(() => getSelection().toString());
  check("dragging over a link selects its text instead (no box, nothing opened)", sel.length > 5 && s.bubble === null && !s.opened.length, JSON.stringify({ sel, ...s }));
  // 5. The right-click menu.
  await rightClick({ x: r.l + 20, y: r.y });
  s = await state();
  check("a right-click on selected text offers Copy for it, and the link's own items", JSON.stringify(s.menu) === JSON.stringify(["Open Link", "Copy Link", "Copy", "Copy Cell"]), JSON.stringify(s.menu));
  await page.evaluate(() => [...document.querySelectorAll(".menu[role=menu] button")].find((x) => x.textContent.trim() === "Copy").click()); await sleep(150);
  check("…Copy copies the selected text", JSON.stringify((await state()).copied) === JSON.stringify([sel]), JSON.stringify(await state()));
  await page.evaluate(() => getSelection().removeAllRanges()); await resetLists();
}
await rightClick(await linkPoint("https://docs.example.org/guide"));
s = await state();
check("a right-click on a link: Open Link, Copy Link, Copy Cell", JSON.stringify(s.menu) === JSON.stringify(["Open Link", "Copy Link", "Copy Cell"]), JSON.stringify(s.menu));
await page.evaluate(() => [...document.querySelectorAll(".menu[role=menu] button")].find((x) => x.textContent.trim() === "Copy Link").click()); await sleep(150);
await rightClick(await linkPoint("https://docs.example.org/guide"));
await page.evaluate(() => [...document.querySelectorAll(".menu[role=menu] button")].find((x) => x.textContent.trim() === "Copy Cell").click()); await sleep(150);
await rightClick(await linkPoint("https://docs.example.org/guide"));
await page.evaluate(() => [...document.querySelectorAll(".menu[role=menu] button")].find((x) => x.textContent.trim() === "Open Link").click()); await sleep(150);
s = await state();
check("…they copy the address, copy the whole value, and open it", JSON.stringify(s.copied) === JSON.stringify(["https://docs.example.org/guide", "See https://docs.example.org/guide for setup"]) && JSON.stringify(s.opened) === JSON.stringify(["https://docs.example.org/guide"]), JSON.stringify(s));
await resetLists();
await rightClick(await linkPoint("zoya@example.com"));
s = await state();
check("…on an email address: Write Email, Copy Email Address", JSON.stringify(s.menu) === JSON.stringify(["Write Email", "Copy Email Address", "Copy Cell"]), JSON.stringify(s.menu));
await page.evaluate(() => [...document.querySelectorAll(".menu[role=menu] button")].find((x) => x.textContent.trim() === "Copy Email Address").click()); await sleep(150);
check("…which copies it without mailto:", JSON.stringify((await state()).copied) === JSON.stringify(["zoya@example.com"]));
await resetLists();
await rightClick(await cellPoint("Asked for a quote"));
s = await state();
check("a right-click on any other value: Copy Cell", JSON.stringify(s.menu) === JSON.stringify(["Copy Cell"]), JSON.stringify(s.menu));
await page.evaluate(() => document.querySelector(".menu[role=menu] button").click()); await sleep(150);
check("…which copies it", JSON.stringify((await state()).copied) === JSON.stringify(["Asked for a quote"]));
await rightClick(await cellPoint("Website"));
check("…on a column name: Copy Column (b31) and Copy Column Name", JSON.stringify((await state()).menu) === JSON.stringify(["Copy Column", "Copy Column Name"]), JSON.stringify((await state()).menu));
await closeMenu(); await page.keyboard.press("Escape"); await sleep(100);
const shown = await page.evaluate(() => {
  const res = {};
  const fire = (el, name) => { const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 50, clientY: 100 }); el.dispatchEvent(ev); res[name] = ev.defaultPrevented; };
  fire(document.querySelector(".table-scroll .head .num"), "corner");
  fire([...document.querySelectorAll(".table-scroll .row:not(.head) .cell")].find((c) => c.textContent === ""), "empty");
  return res;
});
s = await state();
check("…the corner above the row numbers and empty values have no menu (nor the web view's own menu)", shown.corner && shown.empty && s.menu === null, JSON.stringify({ shown, menu: s.menu }));

// 6. Near the edges, and the file unchanged.
await page.setViewport({ width: 420, height: 190 }); await sleep(300);
// The link near the right edge.
await page.evaluate(() => {
  const t = document.querySelector(".table-scroll");
  const a = [...t.querySelectorAll("a.link")].find((x) => x.textContent === "www.example.in/contact");
  t.scrollLeft += a.getBoundingClientRect().left - 320;
}); await sleep(200);
{
  const p = await page.evaluate(() => { const a = [...document.querySelectorAll(".table-scroll a.link")].find((x) => x.textContent === "www.example.in/contact"); const r = a.getBoundingClientRect(); return { x: r.left + 10, y: r.top + r.height / 2, bottom: r.bottom, top: r.top }; });
  await page.mouse.click(p.x, p.y); await sleep(250);
  const box = await page.evaluate(() => { const r = document.querySelector(".link-bubble")?.getBoundingClientRect(); return r && { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; });
  check("near the bottom right of the window the box shows above the link, moved left to stay inside", !!box && box.right <= 420 && box.left < p.x - 10 && box.left >= 0 && box.bottom <= p.top && box.top >= 0, JSON.stringify({ box, p }));
  await page.keyboard.press("Escape");
}
await page.setViewport({ width: 1100, height: 700 }); await sleep(300);
check("looking at links doesn't change the file", !(await page.evaluate(() => !!document.querySelector(".tab .close.dirty"))));

// 7. Spreadsheets too.
await page.evaluate(() => [...document.querySelectorAll(".tab")].find((t) => t.querySelector(".name").textContent === "book.xlsx")?.click()); await sleep(600);
const sheetLinks = await page.evaluate(() => [...document.querySelectorAll(".table-scroll a.link")].map((a) => [a.textContent, a.getAttribute("href")]));
check("links in a spreadsheet work the same", JSON.stringify(sheetLinks) === JSON.stringify([["tuxnotes.example.com", "https://tuxnotes.example.com"], ["team@example.com", "mailto:team@example.com"]]), JSON.stringify(sheetLinks));
await clickLink("team@example.com");
check("…with the box", JSON.stringify((await state()).bubble) === JSON.stringify(["team@example.com", "Open", "Copy"]), JSON.stringify(await state()));
await page.keyboard.press("Escape"); await sleep(100);
await rightClick(await cellPoint("A"));
check("…and Copy Column on the column letters (b31)", JSON.stringify((await state()).menu) === JSON.stringify(["Copy Column"]), JSON.stringify((await state()).menu));
await closeMenu();

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
process.exit(failures ? 1 : 0);
