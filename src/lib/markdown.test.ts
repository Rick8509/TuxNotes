import { describe, expect, it } from "vitest";
import { fitToEditor, markdownToDoc, noteToMarkdown, resolveImage } from "./markdown";
import type { DocJSON } from "./types";

const t = (text: string, marks?: unknown[]) => ({ type: "text", text, ...(marks ? { marks } : {}) });
const p = (...content: unknown[]) => ({ type: "paragraph", content });

describe("noteToMarkdown", () => {
  it("exports text, checklists, tables and attachments", () => {
    const doc = {
      type: "doc",
      content: [
        p(t("Trip")),
        p(t("bring "), t("passport", [{ type: "bold" }])),
        { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [p(t("tickets"))] }] },
        { type: "table", content: [
          { type: "tableRow", content: [{ type: "tableHeader", content: [p(t("Day"))] }, { type: "tableHeader", content: [p(t("City"))] }] },
          { type: "tableRow", content: [{ type: "tableCell", content: [p(t("1"))] }, { type: "tableCell", content: [p(t("Rome"))] }] },
        ] },
        { type: "image", attrs: { attachmentId: "img-1", alt: "map [old].png" } },
        { type: "attachment", attrs: { attachmentId: "file-1", filename: "plan.pdf", size: 3, mime: "application/pdf" } },
      ],
    } as DocJSON;
    const out = noteToMarkdown(doc);
    expect(out).toContain("# Trip\n\nbring **passport**");
    expect(out).toContain("- [x] tickets");
    expect(out).toMatch(/\| Day\s*\| City\s*\|/);
    expect(out).toContain("![map \\[old\\].png](attachment:img-1)");
    expect(out).toContain("[📎 plan.pdf](attachment:file-1)");
    expect(out).not.toMatch(/\n{3,}/);
  });

  // b18: the title looked like a heading in the note but was an ordinary line in the file.
  it("writes the first line as a heading when it looks like one in the note", () => {
    const note = (firstLine: string | null, ...content: unknown[]) =>
      ({ type: "doc", ...(firstLine ? { attrs: { firstLine } } : {}), content }) as DocJSON;
    expect(noteToMarkdown(note(null, p(t("Trip")), p(t("bring"))))).toBe("# Trip\n\nbring\n");
    expect(noteToMarkdown(note("title", p(t("Trip"), t(" plan", [{ type: "italic" }]))))).toBe("# Trip *plan*\n");
    expect(noteToMarkdown(note("heading", p(t("Trip")), p(t("bring"))))).toBe("## Trip\n\nbring\n");
    expect(noteToMarkdown(note("body", p(t("Trip")), p(t("bring"))))).toBe("Trip\n\nbring\n");
  });

  it("leaves a first line alone that is a heading already, empty, or over two lines", () => {
    const h3 = { type: "heading", attrs: { level: 3 }, content: [t("Trip")] };
    expect(noteToMarkdown({ type: "doc", content: [h3, p(t("bring"))] } as DocJSON)).toBe("### Trip\n\nbring\n");
    expect(noteToMarkdown({ type: "doc", content: [{ type: "paragraph" }, p(t("bring"))] } as DocJSON)).toBe("bring\n");
    const twoLines = noteToMarkdown({ type: "doc", content: [p(t("Trip"), { type: "hardBreak" }, t("June"))] } as DocJSON);
    expect(twoLines).not.toContain("#");
  });
});

describe("markdownToDoc", () => {
  it("imports headings, marks, checklists and tables", () => {
    const { doc, images } = markdownToDoc("# Plan\n\n## Shop\n\nSome **bold** text\n\n- [x] done\n- [ ] todo\n\n| A | B |\n|---|---|\n| 1 | 2 |\n");
    expect((doc.content as { type: string }[]).map((n) => n.type)).toEqual(["paragraph", "heading", "paragraph", "taskList", "table"]);
    expect(images).toEqual([]);
  });

  it("a heading at the top becomes the note's first line, looking the same", () => {
    expect(markdownToDoc("# Plan\n\nbring\n").doc).toEqual({ type: "doc", content: [p(t("Plan")), p(t("bring"))] });
    expect(markdownToDoc("## Plan\n\nbring\n").doc).toEqual({ type: "doc", attrs: { firstLine: "heading" }, content: [p(t("Plan")), p(t("bring"))] });
    expect((markdownToDoc("### Plan\n").doc.content as { type: string }[])[0].type).toBe("heading");
    expect((markdownToDoc("Plan\n\n# Later\n").doc.content as { type: string }[]).map((n) => n.type)).toEqual(["paragraph", "heading"]);
  });

  it("lifts images out of paragraphs and sorts them by source", () => {
    const { doc, images } = markdownToDoc("Before ![a](pics/a.png) after\n\n![web](https://example.com/x.png)\n\n![inline](data:image/png;base64,AAAA)\n");
    const types = (doc.content as { type: string }[]).map((n) => n.type);
    expect(types).toEqual(["paragraph", "image", "paragraph", "paragraph"]);
    expect(images).toEqual([{ src: "pics/a.png", alt: "a" }]);
    // Web images become links, not downloads.
    expect(JSON.stringify(doc)).toContain('"href":"https://example.com/x.png"');
    expect(JSON.stringify(doc)).not.toContain("data:image");
  });

  it("keeps web images inline as links inside their sentence", () => {
    const { doc } = markdownToDoc("See ![logo](https://example.com/logo.png) online.\n");
    expect(doc.content).toEqual([
      { type: "paragraph", content: [
        { type: "text", text: "See " },
        { type: "text", text: "logo", marks: [{ type: "link", attrs: { href: "https://example.com/logo.png" } }] },
        { type: "text", text: " online." },
      ] },
    ]);
  });

  it("resolves pending images to attachments or a text fallback", () => {
    const { doc } = markdownToDoc("![a](a.png)\n\n![b](b.png)\n");
    let out = resolveImage(doc, "a.png", "att-1", "a");
    out = resolveImage(out, "b.png", null, "b");
    expect(out.content).toEqual([
      { type: "image", attrs: { attachmentId: "att-1", alt: "a" } },
      { type: "paragraph", content: [{ type: "text", text: "[image: b]" }] },
    ]);
  });

  it("lifts images out of lists, quotes, tables and headings so the note is valid", () => {
    const md = [
      "- ![in list](a.png)",
      "- text then ![second](b.png) more",
      "",
      "> ![quoted](c.png)",
      "",
      "| A |",
      "|---|",
      "| ![cell](d.png) |",
      "",
      "## Title ![h](e.png)",
      "",
      "- [ ] ![task](f.png)",
    ].join("\n");
    const { doc, images } = markdownToDoc(md);
    expect(images.map((i) => i.src)).toEqual(["a.png", "b.png", "c.png", "d.png", "e.png", "f.png"]);
    // Every image resolves, wherever it is, and the result fits the editor as it is.
    let out = doc;
    for (const [n, img] of images.entries()) out = resolveImage(out, img.src, `att-${n}`, img.alt);
    const json = JSON.stringify(out);
    for (let n = 0; n < images.length; n++) expect(json).toContain(`"attachmentId":"att-${n}"`);
    expect(json).not.toContain('"src"');
    const { fitted } = fitToEditor(out);
    expect(fitted).toBe(false);
  });

  it("falls back to plain text when a document doesn't fit the editor", () => {
    const broken = { type: "doc", content: [{ type: "paragraph", content: [{ type: "image", attrs: { attachmentId: "x" } }, t("hi")] }] } as DocJSON;
    const { doc, fitted } = fitToEditor(broken);
    expect(fitted).toBe(true);
    expect(doc.content).toEqual([p(t("hi"))]);
  });

  it("round-trips its own export", () => {
    for (const original of [
      "# Groceries\n\n- [ ] milk\n- [x] eggs\n\nVisit [shop](https://shop.example)\n",
      "## Groceries\n\n### Fruit\n\napples\n",
    ]) {
      const { doc } = markdownToDoc(original);
      expect(noteToMarkdown(doc)).toBe(original);
    }
  });
});
