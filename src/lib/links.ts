// Turning what people type into a safe link, and showing links compactly.

/**
 * Normalise user input into a link we're willing to create, or null if it isn't one.
 * Accepts http(s), mailto and tel links; bare domains get https://, bare emails mailto:.
 * Anything else (javascript:, file:, data: …) is refused.
 */
export function normalizeUrl(input: string): string | null {
  const v = input.trim();
  if (!v || /\s/.test(v)) return null;
  if (/^(https?:\/\/)[^\s/]+/i.test(v)) return v;
  if (/^(mailto|tel):\S+$/i.test(v)) return v;
  if (/^[a-z][a-z0-9+.-]*:/i.test(v) && !/^[^:]+:\d+([/?#]|$)/.test(v)) return null; // other schemes
  if (/^[^@/]+@[^@\s]+\.[a-z]{2,}$/i.test(v)) return `mailto:${v}`;
  if (/^(localhost|[\w-]+(\.[\w-]+)+)(:\d+)?([/?#].*)?$/i.test(v)) return `https://${v}`;
  return null;
}

/** Short form for display: no "https://", no trailing slash, truncated in the middle. */
export function displayUrl(href: string, max = 48): string {
  let s = href.replace(/^https?:\/\//i, "").replace(/^mailto:/i, "").replace(/\/$/, "");
  if (s.length > max) s = `${s.slice(0, max - 16)}…${s.slice(-15)}`;
  return s;
}

/** Links we'll open in the browser (or mail app). */
export function isOpenableUrl(href: string): boolean {
  return /^(https?|mailto|tel):/i.test(href);
}

/**
 * A click on a link in a note or a Markdown page. Only Ctrl+click (or a middle-click) opens
 * it; a plain or Shift+click just puts the cursor in it (and the note shows the link menu).
 * Every link click is marked as handled, so nothing else opens it: Tauri's opener plugin
 * otherwise opens any link on a plain click. Returns true when it opened the link.
 */
export function linkClick(event: MouseEvent, open: (href: string) => void): boolean {
  const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!link) return false;
  event.preventDefault();
  if (!(event.ctrlKey || event.metaKey || event.button === 1)) return false;
  open(link.href);
  return true;
}

/**
 * While Ctrl (or ⌘) is held, links in notes and Markdown pages show the pointing hand, since
 * Ctrl+click opens them (b21): <html> gets the class "ctrl-held" (see prose.css). Mouse moves
 * carry the key's state too, for Ctrl pressed while another window had the keyboard. Call once
 * per window; returns the cleanup.
 */
export function showLinkCursorWithCtrl(): () => void {
  const root = document.documentElement;
  const isCtrl = (key: string) => key === "Control" || key === "Meta";
  const set = (held: boolean) => root.classList.toggle("ctrl-held", held);
  const update = (e: KeyboardEvent | MouseEvent) => set(e.ctrlKey || e.metaKey);
  const down = (e: KeyboardEvent) => set(e.ctrlKey || e.metaKey || isCtrl(e.key));
  // Letting go of Ctrl itself: released, though WebKitGTK still says Ctrl is down then (GTK
  // gives the keys' state from before the event), which kept the hand until the mouse moved.
  const up = (e: KeyboardEvent) => (isCtrl(e.key) ? set(false) : update(e));
  const release = () => set(false);
  window.addEventListener("keydown", down, true);
  window.addEventListener("keyup", up, true);
  window.addEventListener("mousemove", update, { capture: true, passive: true });
  window.addEventListener("blur", release);
  return () => {
    window.removeEventListener("keydown", down, true);
    window.removeEventListener("keyup", up, true);
    window.removeEventListener("mousemove", update, true);
    window.removeEventListener("blur", release);
    release();
  };
}
