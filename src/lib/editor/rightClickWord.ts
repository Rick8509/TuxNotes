// Right-clicking a word with nothing selected selects that word first, as on a Mac.
// WebKitGTK's menu offers Ignore Spelling and Learn Spelling (and Cut, Copy and Delete) only
// for selected text, so without this they stay greyed out on a misspelled word.
//
// Paste from that menu still goes where the cursor was, rather than replacing the word.

import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

/** One character per position, so string offsets are positions in the line. */
function lineText(node: PMNode): string {
  return node.textBetween(0, node.content.size, undefined, "￼");
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });

/** The word around `offset` in `text` (either side of it), as [start, end). */
export function wordsAround(text: string, offset: number): [number, number][] {
  const found: [number, number][] = [];
  for (const at of [offset, offset - 1]) {
    if (at < 0 || at >= text.length) continue;
    const seg = segmenter.segment(text).containing(at);
    if (seg?.isWordLike && !found.some(([s]) => s === seg.index)) found.push([seg.index, seg.index + seg.segment.length]);
  }
  return found;
}

/** The text between two positions is drawn at (x, y). */
function isUnder(view: EditorView, from: number, to: number, x: number, y: number): boolean {
  try {
    const start = view.domAtPos(from);
    const end = view.domAtPos(to);
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    return [...range.getClientRects()].some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
  } catch {
    return false;
  }
}

/** Where the cursor is in the page right now. The editor may not have caught up yet: a
 *  right-click can move the cursor just before the menu event. */
function domCursor(view: EditorView): number | null {
  const s = document.getSelection();
  if (!s?.anchorNode || !s.isCollapsed || !view.dom.contains(s.anchorNode)) return null;
  try {
    return view.posAtDOM(s.anchorNode, s.anchorOffset);
  } catch {
    return null;
  }
}

/** What to undo for a Paste from the menu: the word selected, and the cursor before. */
const pending = new WeakMap<EditorView, { from: number; to: number; cursor: number }>();

function selectWordUnder(view: EditorView, event: MouseEvent): boolean {
  if (!view.editable || event.defaultPrevented) return false;
  const selection = document.getSelection();
  if (selection && !selection.isCollapsed && view.dom.contains(selection.anchorNode)) return false;
  const hit = view.posAtCoords({ left: event.clientX, top: event.clientY });
  if (!hit) return false;
  const $pos = view.state.doc.resolve(hit.pos);
  const line = $pos.parent;
  if (!line.isTextblock || line.type.spec.code) return false;
  const start = $pos.start();
  const word = wordsAround(lineText(line), $pos.parentOffset)
    .map(([a, b]) => [start + a, start + b] as const)
    .find(([from, to]) => isUnder(view, from, to, event.clientX, event.clientY));
  if (!word) return false;
  const [from, to] = word;
  const cursor = domCursor(view) ?? view.state.selection.head;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
  pending.set(view, { from, to, cursor });
  return true;
}

export const RightClickWord = Extension.create({
  name: "rightClickWord",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            // Runs only when no menu of TuxNotes' own was opened (pictures, checklists,
            // tables), so WebKit's menu is about to appear.
            contextmenu: (view, event) => {
              selectWordUnder(view, event);
              return false;
            },
            paste: (view) => {
              const p = pending.get(view);
              pending.delete(view);
              const { from, to } = view.state.selection;
              if (p && from === p.from && to === p.to && p.cursor <= view.state.doc.content.size) {
                view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(p.cursor))));
              }
              return false;
            },
            // Anything typed or clicked after the menu: the selection is the user's again.
            keydown: (view) => {
              pending.delete(view);
              return false;
            },
            mousedown: (view) => {
              pending.delete(view);
              return false;
            },
          },
        },
        view: () => ({
          update(view, prev) {
            if (!view.state.doc.eq(prev.doc)) pending.delete(view);
          },
        }),
      }),
    ];
  },
});
