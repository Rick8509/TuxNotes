// The desktop file the installers put in the app menu (packaging/tuxnotes.desktop.hbs).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const template = readFileSync(new URL("../packaging/tuxnotes.desktop.hbs", import.meta.url), "utf8");
const lines = template.split("\n");
const values = (key) => lines.filter((l) => l.startsWith(`${key}=`)).map((l) => l.slice(key.length + 1));

describe("desktop file", () => {
  it("asks the desktop for permission to come to the front (b23)", () => {
    // Without it, GNOME gives no activation token, and TuxNotes stays behind other apps
    // when a file is opened with it while it's running.
    expect(values("StartupNotify")).toEqual(["true"]);
    // The desktop matches TuxNotes's windows to the start by this name.
    expect(values("StartupWMClass")).toEqual(["{{exec}}"]);
  });

  it("opens any number of files", () => {
    expect(values("Exec")).toEqual(["{{exec}} %F"]);
  });

  it("is in Open With for the files the Files window shows", () => {
    const types = values("MimeType")[0].split(";");
    for (const type of [
      "text/plain",
      "text/markdown",
      "text/csv",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.oasis.opendocument.spreadsheet",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ]) {
      expect(types).toContain(type);
    }
  });
});
