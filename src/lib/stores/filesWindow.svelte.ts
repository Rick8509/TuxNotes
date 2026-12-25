// The Files window, as the notes window sees it (b38): while it's open, the sidebar shows an
// "Open Files" row (with how many files it has open) that brings it to the front.
import { api } from "../api";

class FilesWindow {
  /** Files open in the Files window, or null while it isn't open. */
  tabs = $state<number | null>(null);
  private started = false;

  /** Start following the Files window (the notes window calls this once, when it starts). */
  watch() {
    if (this.started) return;
    this.started = true;
    // A change heard while asking is newer than the answer.
    let heard = false;
    void api
      .onFilesWindow((tabs) => {
        heard = true;
        this.tabs = tabs;
      })
      .then(() => api.filesWindowTabs())
      .then((tabs) => {
        if (!heard) this.tabs = tabs;
      })
      .catch((e) => console.warn("couldn't follow the Files window:", e));
  }

  /** Bring the Files window to the front. */
  show(): Promise<void> {
    return api.focusFilesWindow();
  }
}

export const filesWindow = new FilesWindow();
