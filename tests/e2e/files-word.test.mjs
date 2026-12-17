// Word documents (.docx) in the Files window (b26), view only: a page with the document's
// headings, text, tables, pictures and links; only safe links and pictures; read again when
// another program changes the file; a plain message when it can't be read.
import puppeteer from "puppeteer-core";
import JSZip from "jszip";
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

// A small .docx, as Word saves it (the parts Mammoth reads).
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const RED_DOT = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";
const run = (text, props = "") => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const para = (inner, style) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}${inner}</w:p>`;
const picture = (id, descr) => `<w:r><w:drawing><wp:inline><wp:extent cx="9525" cy="9525"/><wp:docPr id="1" name="Picture" descr="${descr}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:blipFill><a:blip r:embed="${id}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
async function docx(title) {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="emf" ContentType="image/x-emf"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
  zip.file("_rels/.rels", '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file("word/_rels/document.xml.rels", '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdWeb" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/page" TargetMode="External"/><Relationship Id="rIdBad" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="javascript:alert(1)" TargetMode="External"/><Relationship Id="rIdFile" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="file:///etc/passwd" TargetMode="External"/><Relationship Id="rIdPng" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/dot.png"/><Relationship Id="rIdEmf" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/chart.emf"/></Relationships>');
  zip.file("word/styles.xml", `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style></w:styles>`);
  zip.file("word/media/dot.png", RED_DOT, { base64: true });
  zip.file("word/media/chart.emf", "not really a drawing");
  const body = [
    para(run(title), "Heading1"),
    para(run("Dear team, ") + run("this", "<w:b/>") + run(" is ") + run("important", "<w:i/>") + run(", ") + run("underlined", '<w:u w:val="single"/>') + run(".")),
    para(`<w:hyperlink r:id="rIdWeb">${run("Our website")}</w:hyperlink>` + run(", ") + `<w:hyperlink r:id="rIdBad">${run("a bad link")}</w:hyperlink>` + run(", ") + `<w:hyperlink r:id="rIdFile">${run("a file link")}</w:hyperlink>` + run(", ") + `<w:hyperlink w:anchor="later">${run("see below")}</w:hyperlink>`),
    `<w:tbl><w:tr><w:tc>${para(run("Item"))}</w:tc><w:tc>${para(run("Cost"))}</w:tc></w:tr><w:tr><w:tc>${para(run("Rent"))}</w:tc><w:tc>${para(run("15000"))}</w:tc></w:tr></w:tbl>`,
    para(picture("rIdPng", "A red dot")),
    para(picture("rIdEmf", "A chart")),
    ...Array.from({ length: 80 }, (_, i) => para(run(`Filler line ${i + 1}.`))),
    para(`<w:bookmarkStart w:id="0" w:name="later"/>${run("Later section")}<w:bookmarkEnd w:id="0"/>`, "Heading2"),
    ...Array.from({ length: 40 }, (_, i) => para(run(`More ${i + 1}.`))),
  ].join("");
  zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${body}</w:body></w:document>`);
  return zip.generateAsync({ type: "base64" });
}

const DOC = "/home/you/Documents/letter.docx";
const first = await docx("Quarterly letter");
await page.goto(BASE + "/icon.png");
await page.evaluate((DOC, first) => {
  localStorage.clear();
  localStorage.setItem("tuxnotes-mock-files", JSON.stringify([
    { path: "/home/you/Documents/notes.txt", text: "plain text\n" },
    { path: "/home/you/Documents/broken.docx", text: "not a Word document" },
    { path: "/home/you/Documents/old.doc", text: "ÐÏ\u0011à old Word" },
    { path: DOC, docx: first },
  ]));
}, DOC, first);
await page.goto(BASE + "/?window=files", { waitUntil: "load" }); await sleep(1500);

const view = () => page.evaluate(() => {
  const doc = document.querySelector(".doc-scroll article");
  const code = document.querySelector(".code-area");
  return {
    shown: !!doc,
    h1: doc?.querySelector("h1")?.textContent ?? null,
    text: doc?.querySelector("p")?.innerHTML ?? null,
    // (A link's target place is an empty <a id>.)
    links: doc ? [...doc.querySelectorAll("a")].filter((a) => a.textContent).map((a) => [a.textContent, a.getAttribute("href")]) : [],
    table: doc ? [...doc.querySelectorAll("tr")].map((r) => [...r.children].map((c) => c.textContent)) : [],
    pictures: doc ? [...doc.querySelectorAll("img")].map((i) => [i.getAttribute("alt"), i.getAttribute("src")?.slice(0, 22), i.naturalWidth]) : [],
    missing: doc ? [...doc.querySelectorAll(".doc-picture-missing")].map((x) => x.textContent) : [],
    attributes: doc ? [...new Set([...doc.querySelectorAll("*")].flatMap((e) => [...e.attributes].map((a) => a.name)))].sort() : [],
    status: [...document.querySelectorAll(".status > span")].map((s) => s.textContent.trim()),
    codeShown: !!code && getComputedStyle(code).display !== "none" && !code.classList.contains("hidden"),
    banner: document.querySelector(".banner")?.textContent.trim() ?? null,
    dialog: !!document.querySelector("[role=dialog], [role=alertdialog]"),
  };
});
const clickTab = (name) => page.evaluate((name) => [...document.querySelectorAll(".tab")].find((t) => t.querySelector(".name").textContent === name)?.click(), name);

let v = await view();
check("a Word document opens as a page (b26)", v.shown && !v.codeShown && v.h1 === "Quarterly letter", JSON.stringify(v));
check("…with its bold, italic and underlined text", v.text === "Dear team, <strong>this</strong> is <em>important</em>, <u>underlined</u>.", v.text);
check("…its tables", JSON.stringify(v.table) === JSON.stringify([["Item", "Cost"], ["Rent", "15000"]]), JSON.stringify(v.table));
check("…its pictures", v.pictures.length === 1 && v.pictures[0][0] === "A red dot" && v.pictures[0][1] === "data:image/png;base64," && v.pictures[0][2] === 1, JSON.stringify(v.pictures));
check("…and a label for a picture that can't be shown (a Word drawing)", JSON.stringify(v.missing) === JSON.stringify(["🖼 Picture"]), JSON.stringify(v.missing));
check("web links and links within the document keep their address; others lose it", JSON.stringify(v.links.map(([t, h]) => [t, h && (h.startsWith("#") ? "#…" : h)])) === JSON.stringify([["Our website", "https://example.com/page"], ["a bad link", null], ["a file link", null], ["see below", "#…"]]), JSON.stringify(v.links));
check("…and the page has only plain attributes (no styles, scripts or classes from the file)", v.attributes.every((a) => ["href", "src", "alt", "id", "class", "colspan", "rowspan"].includes(a)), JSON.stringify(v.attributes));
check("the status bar says it's view only, and how many words it has", v.status.some((s) => s.includes("View only")) && v.status.includes("344 words"), JSON.stringify(v.status));
check("…with a document icon on its tab", await page.evaluate(() => !!document.querySelector(".tab.active svg.lucide-file-text")));

const before = await page.evaluate(() => document.querySelector(".doc-scroll").scrollTop);
await page.evaluate(() => [...document.querySelectorAll(".doc-scroll a")].find((a) => a.textContent === "see below").click());
await sleep(300);
const after = await page.evaluate(() => {
  const s = document.querySelector(".doc-scroll");
  const h = s.querySelector("h2");
  return { top: s.scrollTop, headingAt: Math.round(h.getBoundingClientRect().top - s.getBoundingClientRect().top) };
});
check("a link within the document goes to that place", before === 0 && after.top > 0 && Math.abs(after.headingAt) < 40, JSON.stringify({ before, after }));
const url = await page.evaluate(() => location.href);
await page.evaluate(() => [...document.querySelectorAll(".doc-scroll a")].find((a) => a.textContent === "a bad link").click());
await sleep(200);
check("a link that lost its address does nothing when clicked", (await page.evaluate(() => location.href)) === url && errors.length === 0, JSON.stringify(errors));

await page.keyboard.down("Control"); await page.keyboard.press("KeyS"); await page.keyboard.up("Control"); await sleep(400);
v = await view();
check("Ctrl+S on a Word document does nothing (no error, no question)", !v.banner && !v.dialog && v.shown, JSON.stringify(v));

await clickTab("notes.txt"); await sleep(400);
check("a text file next to it still opens as text", (await view()).codeShown && !(await view()).shown);
await clickTab("letter.docx"); await sleep(400);
check("…and back on the document, the page is shown again", (await view()).h1 === "Quarterly letter" && !(await view()).codeShown);

const second = await docx("Updated letter");
await page.evaluate((DOC, second) => globalThis.__mockFileChange(DOC, { docx: second }), DOC, second);
await sleep(3800);
check("changed by another program: it's read again", (await view()).h1 === "Updated letter", JSON.stringify((await view()).h1));

await clickTab("broken.docx"); await sleep(600);
let message = await page.evaluate(() => [...document.querySelectorAll(".empty h2, .empty p")].map((x) => x.textContent).join(" | "));
check("a Word document that can't be read says so plainly", message.includes("Can't show “broken.docx”") && message.includes("couldn't be read as a Word document"), message);
await clickTab("old.doc"); await sleep(400);
message = await page.evaluate(() => [...document.querySelectorAll(".empty h2, .empty p")].map((x) => x.textContent).join(" | "));
check("an old Word document (.doc) says what to do instead", message.includes("old Word document") && message.includes(".docx"), message);

check("no errors in the page", errors.length === 0, JSON.stringify(errors));
await b.close();
if (failures) { console.log(`${failures} FAILED`); process.exit(1); }
console.log("ALL PASS");
