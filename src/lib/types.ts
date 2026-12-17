// Mirrors the serde models in crates/tuxnotes-core/src/models.rs.

/** A TipTap/ProseMirror JSON document. */
export type DocJSON = { type: "doc"; content?: unknown[] } & Record<string, unknown>;

export interface Folder {
  id: string;
  name: string;
  isDefault: boolean;
  /** The folder this one is inside, or null at the top level. */
  parentId: string | null;
  sortOrder: number;
  noteCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface NoteSummary {
  id: string;
  folderId: string;
  title: string;
  snippet: string;
  isPinned: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  /** Password-locked: only the title is visible until locked notes are unlocked. */
  isLocked: boolean;
}

export interface Note {
  id: string;
  folderId: string;
  title: string;
  /** null for a locked note while locked notes are locked. */
  content: DocJSON | null;
  isPinned: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  isLocked: boolean;
}

/** Mirrors `LockStatus` in crates/tuxnotes-core/src/lock.rs. */
export interface LockStatus {
  passwordSet: boolean;
  unlocked: boolean;
  hint: string;
  lockedNotes: number;
}

export type NoteFilter =
  | { kind: "all" }
  | { kind: "folder"; folderId: string }
  | { kind: "trash" };

export function sameFilter(a: NoteFilter, b: NoteFilter): boolean {
  if (a.kind !== b.kind) return false;
  return a.kind !== "folder" || a.folderId === (b as { folderId: string }).folderId;
}

// ------------------------------------------------------------------ backup
// Mirrors src-tauri/src/backup_service.rs and settings.rs.

export type AutoBackup = "off" | "daily" | "weekly";
export type BackupBusy = "signingIn" | "backingUp" | "restoring";
export type ClientSource = "environment" | "configFile" | "builtIn" | "none";

export interface BackupStatus {
  clientSource: ClientSource;
  signedIn: boolean;
  account: string | null;
  busy: BackupBusy | null;
  autoBackup: AutoBackup;
  keepBackups: number;
  lastBackupAt: number | null;
  lastBackupError: string | null;
  /** New backups are encrypted with a password. */
  encrypted: boolean;
  /** Back up (if anything changed) when TuxNotes closes. */
  backupOnClose: boolean;
  /** Backups go to this folder instead of Google Drive. */
  backupFolder: string | null;
  /** The folder is there right now (a USB drive may be unplugged). */
  folderAvailable: boolean;
}

export interface BackupInfo {
  id: string;
  name: string;
  createdAt: number | null;
  size: number | null;
  noteCount: number | null;
  appVersion: string | null;
  encrypted: boolean;
  /** Encrypted with a password this computer doesn't have the key for. */
  needsPassword: boolean;
}

/** What `restoreBackup` fails with when the backup's password is needed. */
export const BACKUP_PASSWORD_NEEDED = "BACKUP_PASSWORD_NEEDED";

export interface RestoreResult {
  noteCount: number;
  folderCount: number;
  backupCreatedAt: number;
  safetyCopy: string;
}

// ------------------------------------------------------------- Files window
// Mirrors src-tauri/src/files.rs.

/** A file the user opened (from "Open With", the Open dialog, a drop or the command line). */
export interface FileEntry {
  id: string;
  path: string;
  name: string;
}

export interface TextFile extends FileEntry {
  text: string;
  /** "UTF-8", "UTF-8 with BOM", "UTF-16 LE", "UTF-16 BE" or "Windows-1252". */
  encoding: string;
  lineEnding: "LF" | "CRLF" | "CR";
  /** No permission to save it. */
  readOnly: boolean;
  size: number;
  /** Last modified, Unix ms. */
  modified: number;
}

/** An Excel or OpenDocument spreadsheet, view only (src-tauri/src/spreadsheets.rs). */
export interface Spreadsheet extends FileEntry {
  size: number;
  /** Last modified, Unix ms. */
  modified: number;
  sheets: SheetCells[];
}

/** A Word document, view only, as a page (src/files/word.ts). */
export interface WordDocument extends FileEntry {
  size: number;
  /** Last modified, Unix ms. */
  modified: number;
  /** The document as cleaned HTML. */
  html: string;
  words: number;
}

export interface SheetCells {
  name: string;
  /** The values from cell A1, row by row; each row as long as its last value. */
  rows: string[][];
  /** Rows and columns in the sheet, to the last value. */
  totalRows: number;
  totalColumns: number;
  /** Not everything is in `rows` (the sheet is too big). */
  cut: boolean;
}

/** Where an open file stands on disk (to notice changes by other programs). */
export interface FileStatus {
  exists: boolean;
  modified: number;
  size: number;
}

/** Errors from saving that the Files window handles itself (see src-tauri/src/files.rs). */
export const CHANGED_ON_DISK = "CHANGED_ON_DISK";
export const UNMAPPABLE = "UNMAPPABLE";

/** The latest TuxNotes release (see src-tauri/src/updates.rs). */
export interface UpdateInfo {
  current: string;
  latest: string;
  newer: boolean;
  /** Its release page. */
  url: string;
}

/** Spelling dictionaries installed on this computer (see src-tauri/src/spelling.rs). */
export interface SpellingInfo {
  /** e.g. ["de_DE", "en_US"] */
  available: string[];
  /** The desktop's language, used when no language was chosen. */
  systemDefault: string[];
}

export interface AppInfo {
  /** "TuxNotes", or "TuxNotes Dev" for test builds. */
  name: string;
  /** A TuxNotes Dev build: its own app ID, notes and settings. */
  dev: boolean;
  version: string;
  dataDir: string;
  database: string;
  configDir: string;
}

// ------------------------------------------------------------- attachments
// Mirrors tuxnotes-core/src/attachments.rs and src-tauri/src/attachments.rs.

export interface Attachment {
  id: string;
  noteId: string | null;
  filename: string;
  mime: string;
  size: number;
  sha256: string;
  createdAt: number;
}

export interface AttachResult {
  attachments: Attachment[];
  errors: string[];
}

/** Image types shown inline (same list as the Rust side). */
export const IMAGE_MIMES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/bmp"];

/** A Markdown file picked for import. */
export interface MarkdownFile {
  path: string;
  /** File name without extension. */
  name: string;
  text: string;
}

/** Largest file that can be attached (mirrors MAX_ATTACHMENT_BYTES in tuxnotes-core). */
export const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024;
