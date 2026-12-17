// Settings → General → "Open the last note when TuxNotes starts": the folder (or All
// Notes) and the note open in it, kept on this computer like the other settings. Only
// their ids are written, nothing from the notes themselves.

const KEY = "tuxnotes-last-note-v1";

/** A folder (null = All Notes) and the note open in it (null = none). */
export interface Place {
  folderId: string | null;
  noteId: string | null;
}

const idOrNull = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export function loadPlace(): Place | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return null;
    const { folderId, noteId } = saved as Record<string, unknown>;
    return { folderId: idOrNull(folderId), noteId: idOrNull(noteId) };
  } catch {
    return null;
  }
}

/** Remember `place`, or forget what was remembered (null). */
export function savePlace(place: Place | null) {
  try {
    if (!place) {
      localStorage.removeItem(KEY);
      return;
    }
    const value = JSON.stringify({ folderId: place.folderId, noteId: place.noteId });
    if (localStorage.getItem(KEY) !== value) localStorage.setItem(KEY, value);
  } catch {
    /* storage unavailable: TuxNotes just starts with the top note */
  }
}
