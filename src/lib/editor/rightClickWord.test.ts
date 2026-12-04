import { describe, expect, it } from "vitest";
import { wordsAround } from "./rightClickWord";

describe("wordsAround", () => {
  const text = "A zebrra walked, don't café";
  const word = (s: string) => [text.indexOf(s), text.indexOf(s) + s.length];

  it("finds the word a position is in or next to", () => {
    expect(wordsAround(text, text.indexOf("zebrra") + 3)).toEqual([word("zebrra")]);
    expect(wordsAround(text, text.indexOf("zebrra"))).toEqual([word("zebrra")]);
    expect(wordsAround(text, text.indexOf("zebrra") + 6)).toEqual([word("zebrra")]);
  });

  it("offers both words where two meet", () => {
    expect(wordsAround("ab-cd", 3)).toEqual([[3, 5]]);
    expect(wordsAround("abcd", 2)).toEqual([[0, 4]]);
  });

  it("keeps apostrophes and accents inside a word", () => {
    expect(wordsAround(text, text.indexOf("don't") + 1)).toEqual([word("don't")]);
    expect(wordsAround(text, text.indexOf("café") + 3)).toEqual([word("café")]);
  });

  it("finds nothing in spaces or punctuation between words", () => {
    expect(wordsAround("a , b", 2)).toEqual([]);
    expect(wordsAround("", 0)).toEqual([]);
  });
});
