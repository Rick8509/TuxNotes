// Web and email addresses in the values of a table (CSV files, spreadsheets; b30). They're
// found with the same rules as links typed in a note (linkify, which the note's autolink uses).
import { find } from "linkifyjs";
import { isOpenableUrl } from "../lib/links";

/** A piece of a value: plain text, or an address with the link it opens. */
export interface Piece {
  text: string;
  href?: string;
}

/** Only the start of a long value is searched: only the start shows in a cell. */
const SEARCHED = 2000;

/**
 * What notes turn into a link (TipTap's autolink rule): an address with a scheme ("https://…"),
 * or one whose host has a dot and isn't a bare IP address ("example.com", "me@example.com").
 */
function autolinks(value: string): boolean {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) || (/^[a-z][a-z0-9+.-]*:/i.test(value) && !value.includes("@"))) return true;
  const host = (value.includes("@") ? value.split("@").pop()! : value).split(/[/?#:]/)[0];
  return !/^\d{1,3}(\.\d{1,3}){3}$/.test(host) && host.includes(".");
}

/**
 * `value` in pieces, with its web and email addresses as links ("example.com" opens
 * https://example.com, "me@example.com" writes an email); null when it has none.
 */
export function linkPieces(value: string): Piece[] | null {
  // Every address has a dot (or "scheme:"): most values are ruled out quickly.
  if (value.length < 4 || !/[.:]/.test(value)) return null;
  const links = find(value.slice(0, SEARCHED), { defaultProtocol: "https" }).filter((l) => l.isLink && autolinks(l.value) && isOpenableUrl(l.href));
  if (!links.length) return null;
  const pieces: Piece[] = [];
  let at = 0;
  for (const link of links) {
    if (link.start > at) pieces.push({ text: value.slice(at, link.start) });
    pieces.push({ text: value.slice(link.start, link.end), href: link.href });
    at = link.end;
  }
  if (at < value.length) pieces.push({ text: value.slice(at) });
  return pieces;
}

const found = new Map<string, Piece[] | null>();

/** linkPieces, remembered: the same values are drawn again and again while scrolling. */
export function cellPieces(value: string): Piece[] | null {
  let pieces = found.get(value);
  if (pieces === undefined) {
    if (found.size >= 20_000) found.clear();
    pieces = linkPieces(value);
    found.set(value, pieces);
  }
  return pieces;
}

/** An email address or phone number without "mailto:"/"tel:"; web addresses in full. */
export const copyableAddress = (href: string) => href.replace(/^(mailto|tel):/i, "");

/** Whether a link writes an email (its menu items say so). */
export const isEmailLink = (href: string) => /^mailto:/i.test(href);
