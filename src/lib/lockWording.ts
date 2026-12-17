// What Settings and messages say about when locked notes lock again
// (Settings → General → Locked Notes → "Lock notes again").

import { LOCK_ON_LEAVE, type AutoLock } from "./stores/prefs.svelte";

const duration = (minutes: number) => (minutes === 60 ? "an hour" : `${minutes} minutes`);

/** The choice in the list. */
export function autoLockLabel(choice: AutoLock): string {
  if (choice === LOCK_ON_LEAVE) return "Right after leaving";
  if (choice === 0) return "When app closes";
  return choice === 60 ? "After 1 hour" : `After ${choice} minutes`;
}

/** The explanation under the setting, for the chosen option. */
export function autoLockHint(choice: AutoLock): string {
  if (choice === LOCK_ON_LEAVE) return "As soon as you open another note. Also after 5 minutes without using TuxNotes, in case you walk away.";
  if (choice === 0) return "Locked notes stay open until TuxNotes closes or you click the padlock.";
  return `When you haven't typed, clicked or moved the mouse in TuxNotes for ${duration(choice)}.`;
}

/** The message after locking a note. `open`: it's the note on screen, so it stays open. */
export function lockedMessage(choice: AutoLock, open: boolean): string {
  if (!open) return "Note locked.";
  if (choice === LOCK_ON_LEAVE) return "Note locked. It stays open until you leave it or don't use TuxNotes for 5 minutes.";
  if (choice === 0) return "Note locked. It stays open until you choose Lock Now or when TuxNotes closes.";
  return `Note locked. It stays open until you choose Lock Now, after ${duration(choice)} without use or when TuxNotes closes.`;
}
