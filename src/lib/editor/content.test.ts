import { getSchema } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { contentExtensions, fixColumnWidths, webPictureAddress } from "./content";

const p = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const cell = (type: string, colwidth: unknown, colspan = 1) => ({ type, attrs: { align: null, colspan, rowspan: 1, colwidth }, content: [p("x")] });
const table = (rows: unknown[][]) => ({ type: "table", content: rows.map((cells) => ({ type: "tableRow", content: cells })) });
const doc = (...content: unknown[]) => ({ type: "doc", content: [p("Title"), ...content] });

describe("fixColumnWidths", () => {
  it("turns a plain-number column width into a list, keeping everything else", () => {
    const before = doc(table([[cell("tableHeader", 56), cell("tableHeader", [336])], [cell("tableCell", 56), cell("tableCell", [336])]]));
    const after = fixColumnWidths(before);
    expect(after).toEqual(doc(table([[cell("tableHeader", [56]), cell("tableHeader", [336])], [cell("tableCell", [56]), cell("tableCell", [336])]])));
    // The note as stored isn't changed.
    expect(before.content[1]).toEqual(table([[cell("tableHeader", 56), cell("tableHeader", [336])], [cell("tableCell", 56), cell("tableCell", [336])]]));
  });

  it("gives a merged cell or a width that isn't a number no width (the column sizes itself)", () => {
    const after = fixColumnWidths(doc(table([[cell("tableCell", 200, 2), cell("tableCell", "56")], [cell("tableCell", 0), cell("tableCell", Number.NaN), cell("tableCell", null)]])));
    expect(after).toEqual(doc(table([[cell("tableCell", null, 2), cell("tableCell", null)], [cell("tableCell", null), cell("tableCell", null), cell("tableCell", null)]])));
  });

  it("returns the same note when there's nothing to fix", () => {
    const fine = doc(table([[cell("tableHeader", [120]), cell("tableHeader", null)], [cell("tableCell", [100, 20], 2)]]));
    expect(fixColumnWidths(fine)).toBe(fine);
    expect(fixColumnWidths(null)).toBe(null);
  });

  it("gives widths the table code can save (it copies them as a list)", () => {
    const schema = getSchema(contentExtensions());
    const node = schema.nodeFromJSON(fixColumnWidths(doc(table([[cell("tableHeader", 56)], [cell("tableCell", 56)]]))));
    node.check();
    const widths: unknown[] = [];
    node.descendants((n) => { if (n.type.name.startsWith("table") && "colwidth" in n.attrs) widths.push(n.attrs.colwidth); });
    expect(widths).toEqual([[56], [56]]);
    expect(widths.every((w) => Array.isArray(w) && w.slice()[0] === 56)).toBe(true);
  });
});

describe("webPictureAddress (b41)", () => {
  it("gives the web address of a picture from the web", () => {
    expect(webPictureAddress("https://example.com/a.png")).toBe("https://example.com/a.png");
    expect(webPictureAddress("HTTP://example.com/a.png")).toBe("HTTP://example.com/a.png");
    expect(webPictureAddress("  https://example.com/a.png ")).toBe("https://example.com/a.png");
  });

  it("gives nothing for pictures on this computer or anything that isn't a web address", () => {
    for (const src of ["tux-icon.png", "../images/a.png", "/home/you/a.png", "file:///home/you/a.png", "javascript:alert(1)", "data:image/png;base64,AAAA", "https://", "https://example.com/a b.png", ""]) {
      expect(webPictureAddress(src), src).toBeNull();
    }
  });
});
