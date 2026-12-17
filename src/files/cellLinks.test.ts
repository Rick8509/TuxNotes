import { describe, expect, it } from "vitest";
import { copyableAddress, isEmailLink, linkPieces } from "./cellLinks";

describe("linkPieces (b30)", () => {
  it("finds a web address that is the whole value", () => {
    expect(linkPieces("https://github.com/example/project")).toEqual([{ text: "https://github.com/example/project", href: "https://github.com/example/project" }]);
  });

  it("opens addresses without https:// as https, and email addresses as mail", () => {
    expect(linkPieces("example.org")).toEqual([{ text: "example.org", href: "https://example.org" }]);
    expect(linkPieces("www.example.in/contact")).toEqual([{ text: "www.example.in/contact", href: "https://www.example.in/contact" }]);
    expect(linkPieces("ravi.kumar@example.org")).toEqual([{ text: "ravi.kumar@example.org", href: "mailto:ravi.kumar@example.org" }]);
  });

  it("makes only the address a link inside longer text", () => {
    expect(linkPieces("See https://docs.example.org/guide for setup")).toEqual([
      { text: "See " },
      { text: "https://docs.example.org/guide", href: "https://docs.example.org/guide" },
      { text: " for setup" },
    ]);
    expect(linkPieces("(example.com), or me@example.com.")).toEqual([
      { text: "(" },
      { text: "example.com", href: "https://example.com" },
      { text: "), or " },
      { text: "me@example.com", href: "mailto:me@example.com" },
      { text: "." },
    ]);
  });

  it("keeps the whole value, query and all", () => {
    const url = "https://www.example.com/products/notebooks?ref=newsletter&utm_source=mail";
    expect(linkPieces(url)).toEqual([{ text: url, href: url }]);
  });

  it("leaves numbers, dates, versions, IP addresses and plain words alone", () => {
    for (const v of ["1200", "3.14", "1,5", "2026.12.11", "v1.2.3", "192.168.1.10", "Ravi, Jr.", "Plain text", "", "a.b"]) expect(linkPieces(v), v).toBeNull();
  });

  it("doesn't make other kinds of address links (they can't be opened)", () => {
    expect(linkPieces("ftp://files.example.com/a.zip")).toBeNull();
    expect(linkPieces("javascript:alert(1)")).toBeNull();
  });

  it("searches only the start of a very long value, and keeps the rest as text", () => {
    const value = "x ".repeat(1500) + "example.com " + "y".repeat(10);
    expect(linkPieces(value)).toBeNull();
    const early = "example.com " + "z ".repeat(5000);
    const pieces = linkPieces(early)!;
    expect(pieces[0]).toEqual({ text: "example.com", href: "https://example.com" });
    expect(pieces.map((p) => p.text).join("")).toBe(early);
  });
});

describe("copyableAddress", () => {
  it("copies email addresses without mailto:, web addresses in full", () => {
    expect(copyableAddress("mailto:me@example.com")).toBe("me@example.com");
    expect(copyableAddress("tel:+911234")).toBe("+911234");
    expect(copyableAddress("https://example.com")).toBe("https://example.com");
    expect(isEmailLink("mailto:me@example.com")).toBe(true);
    expect(isEmailLink("https://example.com")).toBe(false);
  });
});
