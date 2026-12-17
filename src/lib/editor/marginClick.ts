// Where a click in the margin beside the text puts the cursor: on the line at that height,
// at its start when clicked on the left and at its end on the right. Beside a table, a
// picture, a file or a divider: the tall cursor on that side of it (see sideCursor.ts).

import { TextSelection, type Selection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { SideCursor } from "./sideCursor";

interface Line {
  /** Position of the line's node (a paragraph, heading, code block, picture, divider…). */
  pos: number;
  /** Text can go in it (not a picture or a divider). */
  text: boolean;
  size: number;
  el: HTMLElement;
  /** The height it takes: inside a table, the whole cell, so a row is one line. */
  top: number;
  bottom: number;
  left: number;
  right: number;
}

function visibleLines(view: EditorView): Line[] {
  const lines: Line[] = [];
  view.state.doc.descendants((node, pos) => {
    if (!node.isTextblock && !(node.isBlock && node.isAtom)) return true;
    const el = view.nodeDOM(pos);
    // Not shown: under a collapsed heading.
    if (!(el instanceof HTMLElement) || !el.getClientRects().length) return false;
    const r = (el.closest("td, th") ?? el).getBoundingClientRect();
    lines.push({ pos, text: node.isTextblock, size: node.nodeSize, el, top: r.top, bottom: r.bottom, left: r.left, right: r.right });
    return false;
  });
  return lines;
}

/** Vertical distance from the line's own box to `y`; 0 when it's at that height. */
function distance(el: HTMLElement, y: number): number {
  const r = el.getBoundingClientRect();
  return y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
}

/** The cursor for a click at (x, y) in the margin; null when there's no line to put it on. */
export function cursorBeside(view: EditorView, x: number, y: number): Selection | null {
  const lines = visibleLines(view);
  if (!lines.length) return null;
  const fromLeft = x < view.dom.getBoundingClientRect().left;
  let candidates = lines.filter((l) => l.top <= y && y < l.bottom);
  if (!candidates.length) {
    // Between two lines: the nearer one.
    const gap = (l: Line) => Math.min(Math.abs(l.top - y), Math.abs(l.bottom - y));
    const nearest = Math.min(...lines.map(gap));
    candidates = lines.filter((l) => gap(l) === nearest);
  }
  // Side by side (table cells): the leftmost or rightmost; above each other (paragraphs in
  // one cell): the one at that height.
  const line = candidates.sort((a, b) => (fromLeft ? a.left - b.left : b.right - a.right) || distance(a.el, y) - distance(b.el, y))[0];
  const { doc } = view.state;
  const side = fromLeft ? "left" : "right";
  // In a table (even a picture in a cell): beside the table.
  const $line = doc.resolve(line.pos);
  for (let d = $line.depth; d > 0; d--) {
    if ($line.node(d).type.spec.tableRole === "table") return SideCursor.at(doc, $line.before(d), side);
  }
  if (!line.text) return SideCursor.at(doc, line.pos, side);
  // The start or end of the visual line at that height, when the text wraps over several.
  const start = line.pos + 1;
  const end = line.pos + line.size - 1;
  const r = line.el.getBoundingClientRect();
  const hit = view.posAtCoords({
    left: fromLeft ? r.left + 1 : r.right - 1,
    top: Math.min(Math.max(y, r.top + 1), r.bottom - 1),
  });
  const pos = hit && hit.pos >= start && hit.pos <= end ? hit.pos : fromLeft ? start : end;
  return TextSelection.create(doc, pos);
}
