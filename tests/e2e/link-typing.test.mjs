// Text typed right after a link isn't part of it, as in Google Docs, Word and Apple's apps
// (b29). Typing inside a link still edits it, and web addresses still become links.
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
  const text = (s, href) => (href ? { type: "text", text: s, marks: [{ type: "link", attrs: { href } }] } : { type: "text", text: s });
  const para = (...c) => ({ type: "paragraph", content: c });
  localStorage.setItem("tuxnotes-mock-v1", JSON.stringify({
    folders: [{ id: "f0", name: "Notes", isDefault: true, parentId: null, sortOrder: 0, createdAt: t, updatedAt: t }],
    notes: [{ id: "n", folderId: "f0", title: "Links", snippet: "", plain: "", isPinned: false, createdAt: t, updatedAt: t, deletedAt: null, isLocked: false, content: { type: "doc", content: [
      { type: "heading", attrs: { level: 1 }, content: [text("Links")] },
      para(text("Read the "), text("guide", "https://example.com/guide")),
      para(text("Start", "https://example.com/start"), text(" here")),
      { type: "paragraph" },
    ] } }],
  }));
});
await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(600);

const key = async (...ks) => { for (const k of ks.slice(0, -1)) await page.keyboard.down(k); await page.keyboard.press(ks.at(-1)); for (const k of ks.slice(0, -1).reverse()) await page.keyboard.up(k); await sleep(80); };
/** Put the cursor at the end (or start) of line `i` of the note. */
const goTo = async (i, where = "End") => {
  const box = await (await page.$$(".ProseMirror > *"))[i].boundingBox();
  await page.mouse.click(box.x + box.width - 5, box.y + box.height / 2); await sleep(120);
  await key(where);
};
/** Line `i`: its text, with [brackets] around the linked parts. */
const shown = (i) => page.evaluate((i) => [...document.querySelectorAll(".ProseMirror > *")[i].childNodes].map((n) => (n.nodeName === "A" ? `[${n.textContent}]` : n.textContent)).join(""), i);

await goTo(1); await page.keyboard.type("!");
check("a '!' typed right after a link is plain text", (await shown(1)) === "Read the [guide]!", await shown(1));
await page.keyboard.type("s and more");
check("…and so is what follows", (await shown(1)) === "Read the [guide]!s and more", await shown(1));

await goTo(1); for (let i = 0; i < "!s and more".length + 2; i++) await key("ArrowLeft");
await page.keyboard.type("X");
check("typing inside a link still changes the link", (await shown(1)) === "Read the [guiXde]!s and more", await shown(1));

await goTo(2, "Home"); await page.keyboard.type("Go: ");
check("typing right before a link at the start of a line is plain text", (await shown(2)) === "Go: [Start] here", await shown(2));

// Making a link with Ctrl+K, then typing after it (the steps in b29).
await goTo(3); await page.keyboard.type("Read the docs");
await key("Control", "Shift", "ArrowLeft"); await key("Control", "k"); await sleep(300);
await page.type('input[placeholder="example.com or name@example.com"]', "example.org"); await key("Enter"); await sleep(300);
await key("End"); await page.keyboard.type(".");
check("after a link made with Ctrl+K, a '.' is plain text", (await shown(3)) === "Read the [docs].", await shown(3));

// Web addresses still become links when the space after them is typed.
await key("Enter"); await page.keyboard.type("visit tuxnotes.org today");
check("a typed web address still becomes a link", (await shown(4)) === "visit [tuxnotes.org] today", await shown(4));

await sleep(700);
const saved = await page.evaluate(() => {
  const marks = [];
  const walk = (n) => { if (n.marks?.some((m) => m.type === "link")) marks.push(n.text); (n.content ?? []).forEach(walk); };
  walk(JSON.parse(localStorage.getItem("tuxnotes-mock-v1")).notes[0].content);
  return marks;
});
check("saved: only the link texts are links", JSON.stringify(saved) === JSON.stringify(["guiXde", "Start", "docs", "tuxnotes.org"]), JSON.stringify(saved));

check("no page errors", errors.length === 0, errors.join(" | "));
await b.close();
process.exit(failures ? 1 : 0);
