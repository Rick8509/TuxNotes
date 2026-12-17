// Which sections are collapsed in which note, on this computer. Headings are kept as
// hashes (see editor/sections.ts). Nothing about a locked note is written to disk: its
// collapsed sections are remembered only until TuxNotes closes.

const KEY = "tuxnotes-collapsed-v1";
/** Notes remembered; the ones changed longest ago are forgotten first. */
const MAX_NOTES = 500;

type Saved = Record<string, string[]>;

const lockedNotes = new Map<string, string[]>();

function load(): Saved {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
    return Object.fromEntries(
      Object.entries(saved).filter(([, keys]) => Array.isArray(keys) && keys.every((k) => typeof k === "string")),
    ) as Saved;
  } catch {
    return {};
  }
}

function store(saved: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    /* not remembered */
  }
}

export function getCollapsed(noteId: string, locked: boolean): string[] {
  if (!locked) return load()[noteId] ?? [];
  forgetCollapsed(noteId);
  return lockedNotes.get(noteId) ?? [];
}

export function setCollapsed(noteId: string, keys: string[], locked: boolean) {
  if (locked) {
    forgetCollapsed(noteId);
    lockedNotes.set(noteId, keys);
    return;
  }
  const { [noteId]: before, ...others } = load();
  if (JSON.stringify(before ?? []) === JSON.stringify(keys)) return;
  const entries = Object.entries(others).slice(-(MAX_NOTES - 1));
  store(Object.fromEntries(keys.length ? [...entries, [noteId, keys]] : entries));
}

/** Remove what's saved about a note (it was locked). */
export function forgetCollapsed(noteId: string) {
  const { [noteId]: before, ...others } = load();
  if (before) store(others);
}
