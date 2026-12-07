import { describe, expect, it } from "vitest";
import { isTab } from "./keys";

describe("isTab", () => {
  it("is Tab as Chrome reports it", () => {
    expect(isTab({ key: "Tab", code: "Tab" })).toBe(true);
  });
  it("is Tab with Shift as the app's web engine reports it (b25)", () => {
    expect(isTab({ key: "Unidentified", code: "Tab" })).toBe(true);
  });
  it("isn't another key, nor another unidentified one", () => {
    expect(isTab({ key: "PageUp", code: "PageUp" })).toBe(false);
    expect(isTab({ key: "Unidentified", code: "KeyA" })).toBe(false);
  });
});
