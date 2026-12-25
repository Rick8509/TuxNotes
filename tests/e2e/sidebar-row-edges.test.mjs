// b42: every sidebar row's highlight starts at the same left edge as All Notes, with the same
// 16 px before the icon. Subfolders move only their icon and name right; a folder's expand
// arrow sits inside its highlight, and hovering the arrow keeps the row highlighted.
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";
const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
const page = await b.newPage();
await page.setViewport({ width: 1200, height: 700 });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); if (!ok) failures++; };

await page.goto(BASE + "/icon.png");
await page.evaluate(() => {
  localStorage.clear();
  const t = Date.now();
  const f = (id, name, parentId = null, isDefault = false) => ({ id, name, isDefault, parentId, sortOrder: 1, createdAt: t, updatedAt: t });
  const n = (id, folderId, deletedAt = null) => ({ id, folderId, title: id, snippet: "", plain: id, content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: id }] }] }, isPinned: false, createdAt: t, updatedAt: t, deletedAt, isLocked: false });
  localStorage.setItem("tuxnotes-mock-v1", JSON.stringify({
    folders: [f("f0", "Notes", null, true), f("work", "Work"), f("proj", "Projects", "work")],
    notes: [n("a", "f0"), n("w1", "work"), n("p1", "proj"), n("gone", "f0", t)],
  }));
});
await page.goto(BASE + "/", { waitUntil: "load" }); await sleep(600);

// Left edges, relative to the sidebar: { box, icon, arrow } for each row by name.
const edges = () => page.evaluate(() => {
  const side = document.querySelector(".sidebar").getBoundingClientRect().left;
  const out = {};
  for (const row of document.querySelectorAll(".sidebar .scroll .row")) {
    const name = row.querySelector(".name")?.textContent.trim() ?? row.querySelector("input")?.placeholder ?? "(editing)";
    const arrow = row.parentElement.querySelector(":scope > .twisty")?.getBoundingClientRect();
    out[name] = {
      box: Math.round(row.getBoundingClientRect().left - side),
      icon: Math.round(row.querySelector("svg").getBoundingClientRect().left - side),
      arrow: arrow ? [Math.round(arrow.left - side), Math.round(arrow.right - side)] : null,
    };
  }
  return out;
});

let e = await edges();
const top = ["All Notes", "Notes", "Work", "Recently Deleted"];
check("All Notes, folders and Recently Deleted are all there", top.every((n) => e[n]) && !!e.Projects, JSON.stringify(e));
check("every highlight starts at the same left edge as All Notes", Object.values(e).every((r) => r.box === e["All Notes"].box), JSON.stringify(e));
check("16 px before the icon on All Notes, folders and Recently Deleted", top.every((n) => e[n].icon - e[n].box === 16), JSON.stringify(e));
check("the icons of All Notes, folders and Recently Deleted line up", top.every((n) => e[n].icon === e["All Notes"].icon), JSON.stringify(e));
check("a subfolder's icon is 14 px further right", e.Projects.icon - e.Work.icon === 14, JSON.stringify(e.Projects));
check("the expand arrow sits inside the highlight, before the icon", !!e.Work.arrow && e.Work.arrow[0] >= e.Work.box && e.Work.arrow[1] <= e.Work.icon, JSON.stringify(e.Work));

// Hovering: the name and the arrow both highlight the row the same way.
const bg = (name) => page.evaluate((name) => getComputedStyle([...document.querySelectorAll(".sidebar .tree-row .row")].find((r) => r.querySelector(".name")?.textContent.trim() === name)).backgroundColor, name);
const rest = await bg("Work");
await page.evaluate(() => [...document.querySelectorAll(".sidebar .tree-row .row .name")].find((n) => n.textContent.trim() === "Work").scrollIntoView());
const nameBox = await page.evaluate(() => { const r = [...document.querySelectorAll(".sidebar .tree-row .row .name")].find((n) => n.textContent.trim() === "Work").getBoundingClientRect(); return { x: r.x + 10, y: r.y + r.height / 2 }; });
await page.mouse.move(nameBox.x, nameBox.y); await sleep(150);
const onName = await bg("Work");
await page.hover('button[aria-label="Collapse Work"]'); await sleep(150);
const onArrow = await bg("Work");
check("hovering the name highlights the row", onName !== rest, `${rest} → ${onName}`);
check("hovering the arrow highlights it the same way", onArrow === onName, `${onName} vs ${onArrow}`);

// The arrow still folds and unfolds; the row still opens the folder.
await page.click('button[aria-label="Collapse Work"]'); await sleep(200);
check("clicking the arrow folds the subfolders away", !(await edges()).Projects && !!(await page.$('button[aria-label="Expand Work"]')));
check("…without opening the folder", await page.evaluate(() => !document.querySelector(".sidebar .tree-row .row.active")));
await page.click('button[aria-label="Expand Work"]'); await sleep(200);
check("clicking it again brings them back", !!(await edges()).Projects);
await page.mouse.click(nameBox.x, nameBox.y); await sleep(300);
check("clicking the row opens the folder", await page.evaluate(() => document.querySelector(".sidebar .tree-row .row.active .name")?.textContent.trim() === "Work"));

// Renaming and New Folder keep the icon where it was. [box, icon] of the row being edited:
const editing = () => page.evaluate(() => {
  const side = document.querySelector(".sidebar").getBoundingClientRect().left;
  const r = document.querySelector(".sidebar .row.editing");
  return r && [Math.round(r.getBoundingClientRect().left - side), Math.round(r.querySelector("svg").getBoundingClientRect().left - side)];
});
e = await edges();
await page.evaluate(() => [...document.querySelectorAll(".sidebar .tree-row .row")].find((r) => r.querySelector(".name")?.textContent.trim() === "Projects").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))); await sleep(200);
const renaming = await editing();
check("renaming a subfolder keeps its highlight edge and icon in place", JSON.stringify(renaming) === JSON.stringify([e.Projects.box, e.Projects.icon]), `${JSON.stringify(renaming)} vs ${JSON.stringify(e.Projects)}`);
await page.keyboard.press("Escape"); await sleep(200);
await page.click(".sidebar .new-folder"); await sleep(200);
const newIcon = await editing();
check("a new folder's row starts at the same edge with its icon lined up", JSON.stringify(newIcon) === JSON.stringify([e["All Notes"].box, e["All Notes"].icon]), JSON.stringify(newIcon));
await page.keyboard.press("Escape"); await sleep(200);

console.log(`\n${failures ? failures + " FAILED" : "ALL PASSED"} | page errors: ${errors.length ? JSON.stringify(errors) : "none"}`);
await b.close();
process.exit(failures ? 1 : 0);
