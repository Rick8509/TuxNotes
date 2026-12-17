import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadPlace, savePlace } from "./lastNote";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});
const KEY = "tuxnotes-last-note-v1";

describe("remembering the last note", () => {
  beforeEach(() => store.clear());

  it("nothing remembered at first", () => {
    expect(loadPlace()).toBeNull();
  });

  it("remembers the folder and the note, and forgets them", () => {
    savePlace({ folderId: "f1", noteId: "n1" });
    expect(loadPlace()).toEqual({ folderId: "f1", noteId: "n1" });
    savePlace({ folderId: null, noteId: null });
    expect(loadPlace()).toEqual({ folderId: null, noteId: null });
    savePlace(null);
    expect(store.has(KEY)).toBe(false);
    expect(loadPlace()).toBeNull();
  });

  it("keeps only the ids", () => {
    savePlace({ folderId: "f1", noteId: "n1", title: "Secret" } as never);
    expect(store.get(KEY)).toBe('{"folderId":"f1","noteId":"n1"}');
  });

  it("ignores damaged or odd values", () => {
    for (const bad of ["{", "[]", '"n1"', "42", "null"]) {
      store.set(KEY, bad);
      expect(loadPlace()).toBeNull();
    }
    store.set(KEY, '{"folderId":7,"noteId":""}');
    expect(loadPlace()).toEqual({ folderId: null, noteId: null });
  });
});
