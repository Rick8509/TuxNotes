import { getSchema } from "@tiptap/core";
import { Slice, Fragment } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import { contentExtensions } from "./content";
import { changedRange, engineNeedsRecheck, screenFirst, wordEnds } from "./spellRecheck";

describe("engineNeedsRecheck", () => {
  it("is WebKit (the app on Linux)", () => {
    expect(engineNeedsRecheck("Mozilla/5.0 (X11; Ubuntu; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)")).toBe(true);
  });
  it("isn't Chrome, which checks all text itself", () => {
    expect(engineNeedsRecheck("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36")).toBe(false);
  });
  it("isn't Firefox", () => {
    expect(engineNeedsRecheck("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0")).toBe(false);
  });
});

describe("wordEnds", () => {
  it("finds where each word ends, not spaces or punctuation", () => {
    const text = "thiss sentense, has  wordz!";
    expect(wordEnds(text).map((end) => text.slice(0, end))).toEqual(["thiss", "thiss sentense", "thiss sentense, has", "thiss sentense, has  wordz"]);
  });
  it("counts a word with an apostrophe as one", () => {
    expect(wordEnds("don't stop")).toEqual([5, 10]);
  });
  it("skips dashes and spaces (numbers count, WebKit leaves them alone)", () => {
    expect(wordEnds(" — 123? ")).toEqual([6]);
    expect(wordEnds("  ")).toEqual([]);
  });
});

describe("screenFirst", () => {
  const block = (top: number, bottom: number) => ({ top, bottom });
  it("puts the blocks on screen first, then those below, then those above", () => {
    const blocks = [block(-300, -200), block(-200, -10), block(-10, 40), block(40, 500), block(500, 900), block(900, 1200)];
    expect(screenFirst(blocks, { top: 0, bottom: 600 })).toEqual([2, 3, 4, 5, 0, 1]);
  });
  it("keeps the note's order when it all fits", () => {
    expect(screenFirst([block(0, 20), block(20, 40), block(40, 60)], { top: 0, bottom: 600 })).toEqual([0, 1, 2]);
  });
});

describe("changedRange", () => {
  const schema = getSchema(contentExtensions());
  const p = (t: string) => schema.node("paragraph", null, [schema.text(t)]);
  const state = EditorState.create({ doc: schema.node("doc", null, [p("one"), p("two")]) });
  const text = (doc: typeof state.doc, r: { from: number; to: number } | null) => (r ? doc.textBetween(r.from, r.to, "|") : null);

  it("is the pasted text, inside a line", () => {
    const tr = state.tr.insertText("pastedd ", 6);
    expect(text(tr.doc, changedRange(tr))).toBe("pastedd ");
  });
  it("is all of several pasted lines", () => {
    const tr = state.tr.replace(5, 5, new Slice(Fragment.from([p("linee one"), p("linee two")]), 0, 0));
    expect(text(tr.doc, changedRange(tr))).toBe("linee one|linee two");
  });
  it("follows later steps of the same change", () => {
    const tr = state.tr.insertText("pastedd", 6).insertText("X", 1);
    expect(text(tr.doc, changedRange(tr))).toBe("Xone|pastedd");
  });
  it("is nothing when nothing changed", () => {
    expect(changedRange(state.tr)).toBeNull();
  });
});
