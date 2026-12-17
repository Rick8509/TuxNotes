import { describe, expect, it } from "vitest";
import { columnCount, columnName, columnWidths, guessSeparator, isSpreadsheetFile, isTableFile, parseDelimited } from "./table";

describe("isTableFile", () => {
  it("is CSV and TSV files", () => {
    expect(["a.csv", "B.CSV", "c.tsv", "d.tab"].every(isTableFile)).toBe(true);
    expect(["a.txt", "csv", "a.csv.bak", "a.md"].some(isTableFile)).toBe(false);
  });
});

describe("spreadsheets", () => {
  it("are Excel and OpenDocument files", () => {
    expect(["a.xlsx", "b.XLS", "c.xlsm", "d.xlsb", "e.ods"].every(isSpreadsheetFile)).toBe(true);
    expect(["a.csv", "a.docx", "xlsx", "a.xlsx.bak"].some(isSpreadsheetFile)).toBe(false);
  });
  it("name their columns A to Z, then AA, AB …", () => {
    expect([0, 1, 25, 26, 27, 51, 52, 701, 702, 16383].map(columnName)).toEqual(["A", "B", "Z", "AA", "AB", "AZ", "BA", "ZZ", "AAA", "XFD"]);
  });
});

describe("parseDelimited", () => {
  it("splits lines and values", () => {
    expect(parseDelimited("Name,City\nAsha,Pune\n", ",")).toEqual([
      ["Name", "City"],
      ["Asha", "Pune"],
    ]);
  });
  it("keeps separators, line breaks and doubled quotes inside quotes", () => {
    expect(parseDelimited('"Ravi, Jr.",Delhi\n"two\nlines","say ""hi"""', ",")).toEqual([
      ["Ravi, Jr.", "Delhi"],
      ["two\nlines", 'say "hi"'],
    ]);
  });
  it("reads Windows and old Mac line breaks", () => {
    expect(parseDelimited("a;b\r\nc;d\re;f", ";")).toEqual([
      ["a", "b"],
      ["c", "d"],
      ["e", "f"],
    ]);
  });
  it("keeps empty values, also at the end of a line and of the file", () => {
    expect(parseDelimited("a,,c,\n,\nx,", ",")).toEqual([
      ["a", "", "c", ""],
      ["", ""],
      ["x", ""],
    ]);
  });
  it("keeps rows of different lengths and empty lines", () => {
    expect(parseDelimited("a\tb\tc\n\nd", "\t")).toEqual([["a", "b", "c"], [""], ["d"]]);
  });
  it("copes with a quote that's never closed, and text after a closing quote", () => {
    expect(parseDelimited('"open,end', ",")).toEqual([["open,end"]]);
    expect(parseDelimited('"a"b,c', ",")).toEqual([["ab", "c"]]);
  });
  it("only a quote at the start begins a quoted value", () => {
    expect(parseDelimited('5" disk,x', ",")).toEqual([['5" disk', "x"]]);
  });
  it("is nothing for an empty file", () => {
    expect(parseDelimited("", ",")).toEqual([]);
  });
});

describe("guessSeparator", () => {
  it("is a tab for TSV files", () => {
    expect(guessSeparator("a.tsv", "a,b,c\n1,2,3")).toBe("\t");
  });
  it("is the character that splits every line the same way", () => {
    expect(guessSeparator("a.csv", "Name;Amount\nAsha;1,5\nRavi;2,25")).toBe(";");
    expect(guessSeparator("a.csv", "a,b,c\n1,2,3")).toBe(",");
    expect(guessSeparator("a.csv", "a\tb\n1\t2")).toBe("\t");
    expect(guessSeparator("a.csv", "a|b|c\n1|2|3")).toBe("|");
  });
  it("ignores separators inside quotes", () => {
    expect(guessSeparator("a.csv", '"x;y;z",b\n"1;2",3')).toBe(",");
  });
  it("is a comma when there's nothing to go by", () => {
    expect(guessSeparator("a.csv", "")).toBe(",");
    expect(guessSeparator("a.csv", "single column\nvalue")).toBe(",");
  });
});

describe("columns", () => {
  it("counts the longest row", () => {
    expect(columnCount([["a"], ["a", "b", "c"], []])).toBe(3);
  });
  it("sizes columns to their values, within limits", () => {
    const [narrow, wide, huge] = columnWidths([["a", "a much longer value here", "x".repeat(500)]], 3, { header: false });
    expect(narrow).toBe(64);
    expect(wide).toBeGreaterThan(64);
    expect(wide).toBeLessThan(360);
    expect(huge).toBe(360);
  });
  it("fits the widest line, the column names measured in bold", () => {
    const measure = (text: string, bold: boolean) => text.length * (bold ? 20 : 10);
    expect(columnWidths([["Amount"], ["12"], ["two\nlines here"]], 1, { measure })).toEqual([6 * 20 + 24]);
    expect(columnWidths([["Amount"], ["a far longer value"]], 1, { measure })).toEqual([18 * 10 + 24]);
  });
});
