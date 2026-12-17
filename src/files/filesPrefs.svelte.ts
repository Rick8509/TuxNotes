// Files window preferences (this computer): word wrap, how Markdown and CSV files are shown.
const KEY = "tuxnotes-files-v1";

export type MarkdownView = "formatted" | "text";
export type TableView = "table" | "text";

class FilesPrefs {
  wrap = $state(false);
  markdownView = $state<MarkdownView>("formatted");
  tableView = $state<TableView>("table");

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as { wrap?: unknown; markdownView?: unknown; tableView?: unknown };
      if (typeof saved.wrap === "boolean") this.wrap = saved.wrap;
      if (saved.markdownView === "formatted" || saved.markdownView === "text") this.markdownView = saved.markdownView;
      if (saved.tableView === "table" || saved.tableView === "text") this.tableView = saved.tableView;
    } catch {
      /* defaults */
    }
  }

  private save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ wrap: this.wrap, markdownView: this.markdownView, tableView: this.tableView }));
    } catch {
      /* not remembered */
    }
  }

  setWrap(on: boolean) {
    this.wrap = on;
    this.save();
  }

  setMarkdownView(view: MarkdownView) {
    this.markdownView = view;
    this.save();
  }

  setTableView(view: TableView) {
    this.tableView = view;
    this.save();
  }
}

export const filesPrefs = new FilesPrefs();
