import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetCollapsed, getCollapsed, setCollapsed } from "./collapsed";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
});
const saved = () => store.get("tuxnotes-collapsed-v1") ?? "";

describe("remembering collapsed sections", () => {
  beforeEach(() => store.clear());

  it("per note", () => {
    setCollapsed("n1", ["a"], false);
    setCollapsed("n2", ["b", "c"], false);
    expect(getCollapsed("n1", false)).toEqual(["a"]);
    setCollapsed("n1", [], false);
    expect(getCollapsed("n1", false)).toEqual([]);
    expect(saved()).not.toContain("n1");
  });

  it("writes nothing about locked notes, and removes what was there", () => {
    setCollapsed("n1", ["a"], false);
    setCollapsed("n1", ["b"], true);
    expect(saved()).not.toContain("n1");
    expect(getCollapsed("n1", true)).toEqual(["b"]);
    setCollapsed("n2", ["a"], false);
    forgetCollapsed("n2");
    expect(saved()).not.toContain("n2");
  });

  it("survives damaged data and stays small", () => {
    store.set("tuxnotes-collapsed-v1", "{ broken");
    expect(getCollapsed("n1", false)).toEqual([]);
    store.set("tuxnotes-collapsed-v1", '{"n1": "x", "n2": ["ok"]}');
    expect(getCollapsed("n1", false)).toEqual([]);
    expect(getCollapsed("n2", false)).toEqual(["ok"]);
    for (let i = 0; i < 520; i++) setCollapsed(`note${i}`, ["a"], false);
    expect(Object.keys(JSON.parse(saved())).length).toBe(500);
    expect(getCollapsed("note519", false)).toEqual(["a"]);
    expect(getCollapsed("note0", false)).toEqual([]);
  });
});
