// Typed wrappers around the Rust commands in src-tauri/src/commands.rs.
//
// When the UI runs in a normal browser (`npm run dev` without Tauri), calls go to
// an in-memory mock so the interface can be developed without building Rust.

import { convertFileSrc, invoke as tauriInvoke } from "@tauri-apps/api/core";
import type {
  AppInfo,
  FileEntry,
  FileStatus,
  Spreadsheet,
  TextFile,
  UpdateInfo,
  SpellingInfo,
  AttachResult,
  Attachment,
  AutoBackup,
  BackupInfo,
  BackupStatus,
  DocJSON,
  Folder,
  LockStatus,
  MarkdownFile,
  Note,
  NoteFilter,
  NoteSummary,
  RestoreResult,
} from "./types";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

let invokeImpl: Invoke | null = isTauri ? tauriInvoke : null;

/** The message of an error from the backend (or anything else thrown), for showing to the user. */
export const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!invokeImpl) {
    const { mockInvoke } = await import("./mock");
    invokeImpl = mockInvoke;
  }
  try {
    return await invokeImpl<T>(cmd, args);
  } catch (err) {
    // Rust errors arrive as plain strings.
    throw new Error(typeof err === "string" ? err : String((err as Error)?.message ?? err));
  }
}

export const api = {
  listFolders: () => call<Folder[]>("list_folders"),
  createFolder: (name: string, parentId: string | null = null) => call<Folder>("create_folder", { name, parentId }),
  moveFolder: (id: string, parentId: string | null, index: number) => call<Folder>("move_folder", { id, parentId, index }),
  renameFolder: (id: string, name: string) => call<Folder>("rename_folder", { id, name }),
  deleteFolder: (id: string) => call<number>("delete_folder", { id }),

  listNotes: (filter: NoteFilter) => call<NoteSummary[]>("list_notes", { filter }),
  getNote: (id: string) => call<Note>("get_note", { id }),
  createNote: (folderId: string | null) => call<Note>("create_note", { folderId }),
  updateNoteContent: (id: string, content: DocJSON) =>
    call<NoteSummary>("update_note_content", { id, content }),
  setNotePinned: (id: string, pinned: boolean) =>
    call<NoteSummary>("set_note_pinned", { id, pinned }),
  duplicateNote: (id: string) => call<Note>("duplicate_note", { id }),

  // Locked notes
  lockStatus: () => call<LockStatus>("lock_status"),
  setLockPassword: (password: string, hint: string) => call<LockStatus>("set_lock_password", { password, hint }),
  changeLockPassword: (oldPassword: string, newPassword: string, hint: string) =>
    call<LockStatus>("change_lock_password", { oldPassword, newPassword, hint }),
  unlockNotes: (password: string) => call<LockStatus>("unlock_notes", { password }),
  lockNotes: () => call<LockStatus>("lock_notes"),
  lockNote: (id: string) => call<NoteSummary>("lock_note", { id }),
  removeNoteLock: (id: string) => call<NoteSummary>("remove_note_lock", { id }),
  moveNote: (id: string, folderId: string) => call<NoteSummary>("move_note", { id, folderId }),
  trashNote: (id: string) => call<NoteSummary>("trash_note", { id }),
  restoreNote: (id: string) => call<NoteSummary>("restore_note", { id }),
  deleteNotePermanently: (id: string) => call<void>("delete_note_permanently", { id }),
  emptyTrash: () => call<number>("empty_trash"),
  trashCount: () => call<number>("trash_count"),
  /** Changes when another program wrote to the notes database. */
  dataVersion: () => call<number>("data_version"),
  searchNotes: (query: string) => call<NoteSummary[]>("search_notes", { query }),
  discardNoteIfBlank: (id: string) => call<boolean>("discard_note_if_blank", { id }),

  backupStatus: () => call<BackupStatus>("backup_status"),
  setBackupPreferences: (autoBackup: AutoBackup, keepBackups: number, backupOnClose: boolean) =>
    call<BackupStatus>("set_backup_preferences", { autoBackup, keepBackups, backupOnClose }),
  /** Encrypt backups with `password` (or change it); null turns encryption off. */
  setBackupPassword: (password: string | null) => call<BackupStatus>("set_backup_password", { password }),
  backupOnCloseNeeded: () => call<boolean>("backup_on_close_needed"),
  backupBeforeExit: () => call<boolean>("backup_before_exit"),
  googleSignIn: () => call<BackupStatus>("google_sign_in"),
  googleCancelSignIn: () => call<void>("google_cancel_sign_in"),
  googleSignOut: () => call<BackupStatus>("google_sign_out"),
  backupNow: () => call<BackupInfo>("backup_now"),
  /** Backups in the backup place, or in `folder` (to restore from). */
  listBackups: (folder?: string) => call<BackupInfo[]>("list_backups", { folder: folder ?? null }),
  restoreBackup: (id: string, password?: string, folder?: string) =>
    call<RestoreResult>("restore_backup", { id, password: password ?? null, folder: folder ?? null }),
  /** Back up to a folder (a "TuxNotes Backups" folder is made in it); null stops. */
  setBackupFolder: (folder: string | null) => call<BackupStatus>("set_backup_folder", { folder }),
  /** The folder dialog; null when cancelled. */
  pickBackupFolder: (purpose: "backup" | "restore") => call<string | null>("pick_backup_folder", { purpose }),

  appInfo: () => call<AppInfo>("app_info"),

  spellingInfo: () => call<SpellingInfo>("spelling_info"),
  /** Ask GitHub for the latest release (Settings → Updates). */
  checkForUpdate: () => call<UpdateInfo>("check_for_update"),

  // Files window (text and code files, see src-tauri/src/files.rs)
  takePendingFiles: () => call<FileEntry[]>("take_pending_files"),
  readTextFile: (id: string) => call<TextFile>("read_text_file", { id }),
  /** An Excel or OpenDocument spreadsheet's values (view only). */
  readSpreadsheet: (id: string) => call<Spreadsheet>("read_spreadsheet", { id }),
  /** Open a web or mail link in the default app, which comes to the front (links.rs, b9). */
  openLink: (url: string) => call<void>("open_link", { url }),
  /** A Word document's bytes (.docx), for src/files/word.ts to show. */
  readWordFile: (id: string) => call<ArrayBuffer>("read_word_file", { id }),
  /** Where the page loads a picture that Markdown file `fileId` shows (`src` as written in
   *  the file), or null when it isn't a path from the file's folder (a web address, an
   *  absolute path…): those aren't shown. Whatever isn't a picture fails to load. */
  markdownPictureUrl: async (fileId: string, src: string): Promise<string | null> => {
    const path = src.trim();
    if (!path || /^[a-z][a-z0-9+.-]*:/i.test(path) || /^[\\/]/.test(path)) return null;
    if (!isTauri) return (await import("./mock")).mockMarkdownPictureUrl(fileId, path);
    // The id and the path in one segment: mdpicture://localhost/<id>%2F<path>
    return convertFileSrc(`${fileId}/${path}`, "mdpicture");
  },
  /** Pick files and open them in the Files window. Returns how many were chosen. */
  openFileDialog: () => call<number>("open_file_dialog"),
  /** The Files window says how many files it has open (on every change; b38). */
  setFilesWindowTabs: (count: number) => call<void>("set_files_window_tabs", { count }),
  /** The Files window's open files, or null while it isn't open. */
  filesWindowTabs: () => call<number | null>("files_window_tabs"),
  /** Follow the Files window: `handler` gets its open files, or null when it closes. */
  onFilesWindow: (handler: (tabs: number | null) => void): Promise<() => void> =>
    isTauri
      ? import("@tauri-apps/api/event").then(({ listen }) => listen<number | null>("files-window", (e) => handler(e.payload)))
      : import("./mock").then((m) => m.mockOnFilesWindow(handler)),
  /** The Files window's Notes button: show the notes window and bring it to the front. */
  focusNotesWindow: () => call<void>("focus_notes_window"),
  /** The sidebar's Open Files row: bring the Files window to the front. */
  focusFilesWindow: () => call<void>("focus_files_window"),
  fileStatus: (id: string) => call<FileStatus>("file_status", { id }),
  /** Fails with CHANGED_ON_DISK (unless `force`) or UNMAPPABLE; see types.ts. */
  saveTextFile: (id: string, text: string, encoding: string, lineEnding: string, expectedModified: number | null, force = false) =>
    call<TextFile>("save_text_file", { id, text, encoding, lineEnding, expectedModified, force }),
  /** Save under a name chosen in the dialog; null when cancelled. */
  saveTextFileAs: (id: string, text: string, encoding: string, lineEnding: string) =>
    call<TextFile | null>("save_text_file_as", { id, text, encoding, lineEnding }),
  /** Returns the languages actually in use (empty `languages`: the desktop's language). */
  setSpelling: (enabled: boolean, languages: string[]) => call<string[]>("set_spelling", { enabled, languages }),

  /** Add a pasted or dropped file to a note. The bytes go over IPC as raw binary. */
  async addAttachment(noteId: string, file: File): Promise<Attachment> {
    if (!isTauri) return (await import("./mock")).mockAddAttachment(noteId, file);
    const bytes = new Uint8Array(await file.arrayBuffer());
    try {
      return await tauriInvoke<Attachment>("add_attachment", bytes, {
        headers: {
          "x-note-id": encodeURIComponent(noteId),
          "x-filename": encodeURIComponent(file.name || "pasted-image.png"),
          "x-mime": encodeURIComponent(file.type || ""),
        },
      });
    } catch (err) {
      throw new Error(typeof err === "string" ? err : String((err as Error)?.message ?? err));
    }
  },
  /** An image attachment's bytes (for Edit Image…). */
  async attachmentImage(id: string): Promise<ArrayBuffer> {
    if (!isTauri) {
      const { attachmentUrl } = await import("./attachmentUrls");
      return (await fetch(attachmentUrl(id))).arrayBuffer();
    }
    try {
      return await tauriInvoke<ArrayBuffer>("attachment_image", { id });
    } catch (err) {
      throw new Error(typeof err === "string" ? err : String((err as Error)?.message ?? err));
    }
  },
  /** Attach the image on the system clipboard (null if there isn't one). */
  /** Attach what the system clipboard holds: copied files, or else an image. */
  pasteFromClipboard: (noteId: string): Promise<AttachResult> =>
    isTauri ? call<AttachResult>("paste_from_clipboard", { noteId }) : Promise.resolve({ attachments: [], errors: [] }),
  /**
   * Files dropped on the notes window from a file manager: where, in page coordinates. The
   * app catches these drops itself (src-tauri/src/file_drop.rs) because WebKitGTK gives the
   * page only the files' addresses. Returns a function that stops listening.
   */
  onFilesDropped: (handler: (spot: { x: number; y: number }) => void): Promise<() => void> =>
    isTauri
      ? import("@tauri-apps/api/event").then(({ listen }) => listen<{ x: number; y: number }>("files-dropped", (e) => handler(e.payload)))
      : import("./mock").then((m) => m.mockOnFilesDropped(handler)),
  /** Attach the files of the last drop (see onFilesDropped) to a note. */
  attachDroppedFiles: (noteId: string): Promise<AttachResult> =>
    isTauri ? call<AttachResult>("attach_dropped_files", { noteId }) : import("./mock").then((m) => m.mockAttachDroppedFiles(noteId)),
  /** Show the file picker and attach the chosen files. */
  attachFiles: (noteId: string) =>
    isTauri ? call<AttachResult>("attach_files", { noteId }) : import("./mock").then((m) => m.mockAttachFiles(noteId)),
  openAttachment: (id: string) =>
    isTauri ? call<void>("open_attachment", { id }) : import("./mock").then((m) => m.mockOpenAttachment(id)),
  /** Save Markdown (attachments are copied next to it). Returns the path, or null if cancelled. */
  exportMarkdown: (title: string, markdown: string) =>
    isTauri
      ? call<string | null>("export_markdown", { title, markdown })
      : import("./mock").then((m) => m.mockExportMarkdown(title, markdown)),
  exportPdf: (title: string) => (isTauri ? call<string | null>("export_pdf", { title }) : import("./mock").then((m) => m.mockPrint())),
  printNote: () => (isTauri ? call<void>("print_note") : import("./mock").then((m) => m.mockPrint())),
  pickMarkdownFiles: () =>
    isTauri ? call<MarkdownFile[]>("pick_markdown_files") : import("./mock").then((m) => m.mockPickMarkdownFiles()),
  importImage: (noteId: string, markdownPath: string, src: string) =>
    isTauri
      ? call<Attachment>("import_image", { noteId, markdownPath, src })
      : Promise.reject(new Error("Images can't be imported in the browser preview.")),
  saveAttachmentAs: (id: string) =>
    isTauri ? call<boolean>("save_attachment_as", { id }) : import("./mock").then((m) => m.mockSaveAttachment(id)),
};
