// User preferences from the Settings window (General + Appearance).
// Stored in localStorage: they're about how this computer shows notes, not note data.

const STORAGE_KEY = "tuxnotes-prefs-v1";

export type Theme = "system" | "light" | "dark";
export type TextSize = "small" | "medium" | "large" | "xlarge";
export type SortBy = "edited" | "created" | "title";
export type FirstLine = "title" | "heading" | "body";
/** When locked notes lock again after the password was typed: after this many minutes
 *  without use; 0 = only when TuxNotes closes; LOCK_ON_LEAVE = as soon as you leave the
 *  note (and after 5 minutes without use, for a note left open on screen). */
export const LOCK_ON_LEAVE = -1;
export type AutoLock = typeof LOCK_ON_LEAVE | 0 | 5 | 10 | 30 | 60;
export const AUTO_LOCK_CHOICES: readonly AutoLock[] = [LOCK_ON_LEAVE, 5, 10, 30, 60, 0];
/** Minutes without use before locked notes lock again; 0 = never. */
export const idleLockMinutes = (choice: AutoLock): number => (choice === LOCK_ON_LEAVE ? 5 : choice);

/** Editor body font size in px for each text size. Headings scale with it. */
export const TEXT_SIZE_PX: Record<TextSize, number> = { small: 13, medium: 15, large: 17, xlarge: 20 };

interface Persisted {
  theme: Theme;
  textSize: TextSize;
  sortBy: SortBy;
  groupByDate: boolean;
  firstLine: FirstLine;
  /** Ticked checklist items move to the bottom of their list. */
  sortChecked: boolean;
  autoLockMinutes: AutoLock;
  /** Underline misspelled words in notes. */
  spellCheck: boolean;
  /** Spelling dictionaries to use, e.g. ["en_US"]; empty = the desktop's language. */
  spellLanguages: string[];
  /** Ask GitHub once a day whether a newer version is out. */
  checkUpdates: boolean;
  /** Start in the folder and note that were open last time (see lastNote.ts). */
  reopenLastNote: boolean;
}

const DEFAULTS: Persisted = {
  theme: "system",
  textSize: "medium",
  sortBy: "edited",
  groupByDate: true,
  firstLine: "title",
  sortChecked: true,
  autoLockMinutes: 10,
  spellCheck: true,
  spellLanguages: [],
  checkUpdates: true,
  reopenLastNote: true,
};

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

function load(): Persisted {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const p = JSON.parse(raw) as Partial<Persisted>;
    return {
      theme: pick(p.theme, ["system", "light", "dark"], DEFAULTS.theme),
      textSize: pick(p.textSize, ["small", "medium", "large", "xlarge"], DEFAULTS.textSize),
      sortBy: pick(p.sortBy, ["edited", "created", "title"], DEFAULTS.sortBy),
      groupByDate: typeof p.groupByDate === "boolean" ? p.groupByDate : DEFAULTS.groupByDate,
      firstLine: pick(p.firstLine, ["title", "heading", "body"], DEFAULTS.firstLine),
      sortChecked: typeof p.sortChecked === "boolean" ? p.sortChecked : DEFAULTS.sortChecked,
      autoLockMinutes: AUTO_LOCK_CHOICES.includes(p.autoLockMinutes as AutoLock)
        ? (p.autoLockMinutes as AutoLock)
        : DEFAULTS.autoLockMinutes,
      spellCheck: typeof p.spellCheck === "boolean" ? p.spellCheck : DEFAULTS.spellCheck,
      spellLanguages:
        Array.isArray(p.spellLanguages) && p.spellLanguages.every((l) => typeof l === "string")
          ? p.spellLanguages.slice(0, 20)
          : [...DEFAULTS.spellLanguages],
      checkUpdates: typeof p.checkUpdates === "boolean" ? p.checkUpdates : DEFAULTS.checkUpdates,
      reopenLastNote: typeof p.reopenLastNote === "boolean" ? p.reopenLastNote : DEFAULTS.reopenLastNote,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

const darkQuery = typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)") : null;

class Prefs {
  theme = $state<Theme>(DEFAULTS.theme);
  textSize = $state<TextSize>(DEFAULTS.textSize);
  sortBy = $state<SortBy>(DEFAULTS.sortBy);
  groupByDate = $state(DEFAULTS.groupByDate);
  firstLine = $state<FirstLine>(DEFAULTS.firstLine);
  sortChecked = $state(DEFAULTS.sortChecked);
  autoLockMinutes = $state<AutoLock>(DEFAULTS.autoLockMinutes);
  spellCheck = $state(DEFAULTS.spellCheck);
  spellLanguages = $state<string[]>([...DEFAULTS.spellLanguages]);
  checkUpdates = $state(DEFAULTS.checkUpdates);
  reopenLastNote = $state(DEFAULTS.reopenLastNote);
  /** Follows the desktop's dark-mode setting live. */
  systemDark = $state(darkQuery?.matches ?? false);

  constructor() {
    Object.assign(this, load());
    darkQuery?.addEventListener("change", (e) => {
      this.systemDark = e.matches;
      this.applyTheme();
    });
    this.applyTheme();
    // Changed in another TuxNotes window (notes / Files): follow along.
    if (typeof window !== "undefined") {
      window.addEventListener("storage", (e) => {
        if (e.key !== STORAGE_KEY) return;
        Object.assign(this, load());
        this.applyTheme();
      });
    }
  }

  get effectiveTheme(): "light" | "dark" {
    return this.theme === "system" ? (this.systemDark ? "dark" : "light") : this.theme;
  }

  /** Put the theme on <html> so CSS (and native form controls) pick it up. */
  applyTheme() {
    if (typeof document === "undefined") return;
    document.documentElement.dataset.theme = this.effectiveTheme;
  }

  set<K extends keyof Persisted>(key: K, value: Persisted[K]) {
    (this as unknown as Persisted)[key] = value;
    if (key === "theme") this.applyTheme();
    const p: Persisted = {
      theme: this.theme,
      textSize: this.textSize,
      sortBy: this.sortBy,
      groupByDate: this.groupByDate,
      firstLine: this.firstLine,
      sortChecked: this.sortChecked,
      autoLockMinutes: this.autoLockMinutes,
      spellCheck: this.spellCheck,
      spellLanguages: [...this.spellLanguages],
      checkUpdates: this.checkUpdates,
      reopenLastNote: this.reopenLastNote,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
    } catch {
      /* storage unavailable: the choice just won't be remembered */
    }
  }
}

export const prefs = new Prefs();
