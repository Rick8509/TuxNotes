// What Settings and messages say about when locked notes lock again
// (Settings → General → Locked Notes → "Ask for the password again").

import { LOCK_ON_LEAVE, type AutoLock } from "./stores/prefs.svelte";

const duration = (minutes: number) => (minutes === 60 ? "an hour" : `${minutes} minutes`);

/** The choice in the list. */
export function autoLockLabel(choice: AutoLock): string {
  if (choice === LOCK_ON_LEAVE) return "When you leave the note";
  if (choice === 0) return "After TuxNotes closes";
  return choice === 60 ? "After 1 hour without use" : `After ${choice} minutes without use`;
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
  if (choice === 0) return "Note locked. It stays open until you click the padlock or close TuxNotes.";
  return `Note locked. It stays open until you click the padlock, close TuxNotes, or don't use TuxNotes for ${duration(choice)}.`;
}
