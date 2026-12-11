import { describe, expect, it } from "vitest";
import { autoLockHint, autoLockLabel, lockedMessage } from "./lockWording";
import { AUTO_LOCK_CHOICES, LOCK_ON_LEAVE, idleLockMinutes } from "./stores/prefs.svelte";

describe("Lock notes again", () => {
  it("lists the choices in order, leaving the note first", () => {
    expect(AUTO_LOCK_CHOICES.map(autoLockLabel)).toEqual([
      "Right after leaving",
      "After 5 minutes",
      "After 10 minutes",
      "After 30 minutes",
      "After 1 hour",
      "When app closes",
    ]);
  });

  it("also locks after 5 idle minutes when it locks on leaving", () => {
    expect(idleLockMinutes(LOCK_ON_LEAVE)).toBe(5);
    expect(idleLockMinutes(30)).toBe(30);
    expect(idleLockMinutes(0)).toBe(0);
  });

  it("explains each choice", () => {
    expect(autoLockHint(60)).toBe("When you haven't typed, clicked or moved the mouse in TuxNotes for an hour.");
    expect(autoLockHint(0)).toContain("until TuxNotes closes");
    expect(autoLockHint(LOCK_ON_LEAVE)).toContain("open another note");
  });

  it("says a locked note that isn't on screen is simply locked", () => {
    expect(lockedMessage(10, false)).toBe("Note locked.");
    expect(lockedMessage(LOCK_ON_LEAVE, true)).toContain("until you leave it");
  });

  it("says until when a note on screen stays open", () => {
    expect(lockedMessage(10, true)).toBe("Note locked. It stays open until you choose Lock Now, after 10 minutes without use or when TuxNotes closes.");
    expect(lockedMessage(60, true)).toBe("Note locked. It stays open until you choose Lock Now, after an hour without use or when TuxNotes closes.");
    expect(lockedMessage(0, true)).toBe("Note locked. It stays open until you choose Lock Now or when TuxNotes closes.");
  });
});
