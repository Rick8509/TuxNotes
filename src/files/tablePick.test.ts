import { describe, expect, it } from "vitest";
import { copyLabel, pickClick, pickDrag, pickedText, toTsv, type Pick } from "./tablePick";

const items = (p: Pick | null) => (p ? [...p.items].sort((a, b) => a - b) : null);

describe("pickClick (b31)", () => {
  it("a click highlights only that row", () => {
    const p = pickClick({ kind: "row", items: new Set([1, 2]), anchor: 1 }, "row", 5);
    expect(items(p)).toEqual([5]);
    expect(p!.anchor).toBe(5);
  });

  it("Shift+click highlights the rows in between, from the last plain click", () => {
    const first = pickClick(null, "row", 4);
    expect(items(pickClick(first, "row", 7, { shift: true }))).toEqual([4, 5, 6, 7]);
    const back = pickClick(pickClick(first, "row", 7, { shift: true }), "row", 2, { shift: true });
    expect(items(back)).toEqual([2, 3, 4]);
    expect(back!.anchor).toBe(4);
  });

  it("Ctrl+click adds or takes away one row", () => {
    let p = pickClick(null, "row", 1);
    p = pickClick(p, "row", 6, { ctrl: true });
    expect(items(p)).toEqual([1, 6]);
    p = pickClick(p, "row", 1, { ctrl: true });
    expect(items(p)).toEqual([6]);
    expect(pickClick(p, "row", 6, { ctrl: true })).toBeNull();
  });

  it("Ctrl+Shift+click adds the rows in between", () => {
    let p = pickClick(null, "row", 1);
    p = pickClick(p, "row", 5, { ctrl: true });
    expect(items(pickClick(p, "row", 7, { ctrl: true, shift: true }))).toEqual([1, 5, 6, 7]);
  });

  it("columns work the same, and a column click ends a row highlight", () => {
    const rows = pickClick(null, "row", 2);
    const col = pickClick(rows, "column", 3, { shift: true });
    expect(col!.kind).toBe("column");
    expect(items(col)).toEqual([3]);
    expect(items(pickClick(col, "column", 1, { shift: true }))).toEqual([1, 2, 3]);
  });
});

describe("pickDrag", () => {
  it("highlights from where the drag started, added to what was there with Ctrl", () => {
    expect(items(pickDrag("row", new Set(), 3, 0))).toEqual([0, 1, 2, 3]);
    expect(items(pickDrag("row", new Set([9]), 3, 5))).toEqual([3, 4, 5, 9]);
  });
});

describe("copyLabel", () => {
  it("says what is copied", () => {
    expect(copyLabel({ kind: "row", items: new Set([1]), anchor: 1 })).toBe("Copy Row");
    expect(copyLabel({ kind: "row", items: new Set([1, 2, 3]), anchor: 1 })).toBe("Copy 3 Rows");
    expect(copyLabel({ kind: "column", items: new Set([0]), anchor: 0 })).toBe("Copy Column");
    expect(copyLabel({ kind: "column", items: new Set([0, 4]), anchor: 0 })).toBe("Copy 2 Columns");
  });
});

describe("pickedText", () => {
  const rows = [["Name", "City", "Amount"], ["Asha", "Pune", "1200"], ["Ravi, Jr.", "Delhi"], ["Meera", "two\nlines", 'say "hi"']];

  it("copies rows in order, tab-separated, every column (empty ones too)", () => {
    const p: Pick = { kind: "row", items: new Set([1, 0]), anchor: 1 };
    expect(pickedText(p, rows, 1, 3, rows[0])).toBe("Asha\tPune\t1200\nRavi, Jr.\tDelhi\t");
  });

  it("copies columns with their name on top (not for a spreadsheet's letters)", () => {
    const p: Pick = { kind: "column", items: new Set([2, 0]), anchor: 2 };
    expect(pickedText(p, rows, 1, 3, rows[0])).toBe('Name\tAmount\nAsha\t1200\nRavi, Jr.\t\nMeera\t"say ""hi"""');
    expect(pickedText({ kind: "column", items: new Set([1]), anchor: 1 }, rows, 0, 3, null)).toBe('City\nPune\nDelhi\n"two\nlines"');
  });

  it("puts values with tabs, line breaks or quotes in quotes, as spreadsheets do", () => {
    expect(toTsv([["a\tb", "c"], ["plain", 'x"y']])).toBe('"a\tb"\tc\nplain\t"x""y"');
  });

  it("leaves out rows and columns that aren't there", () => {
    expect(pickedText({ kind: "row", items: new Set([0, 10]), anchor: 0 }, rows, 1, 3, rows[0])).toBe("Asha\tPune\t1200");
    expect(pickedText({ kind: "column", items: new Set([7]), anchor: 7 }, rows, 1, 3, rows[0])).toBe("");
  });
});
