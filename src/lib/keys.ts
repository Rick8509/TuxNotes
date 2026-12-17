/**
 * Whether a key press is Tab, also with Shift held (b25). With Shift, Linux calls the Tab key
 * "ISO_Left_Tab", and WebKitGTK (the app's web engine) passes that on as key "Unidentified".
 * The key's position (`code`) is still "Tab". Chrome reports "Tab" either way.
 */
export function isTab(e: Pick<KeyboardEvent, "key" | "code">): boolean {
  return e.key === "Tab" || (e.key === "Unidentified" && e.code === "Tab");
}
