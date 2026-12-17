// The cursor beside a table, picture, file or divider, as in Apple Notes: click to the left
// or right of one and a tall cursor blinks along that side of it. Typing or Enter starts a
// new line above it (left side) or below it (right side). The browser's own cursor can
// only be in text, so this one is drawn by TuxNotes.

import { Extension } from "@tiptap/core";
import { Fragment, Slice, type Node as PMNode, type ResolvedPos } from "@tiptap/pm/model";
import { NodeSelection, Plugin, Selection, TextSelection, type Transaction } from "@tiptap/pm/state";
import type { Mappable } from "@tiptap/pm/transform";
import type { EditorView } from "@tiptap/pm/view";

export type Side = "left" | "right";

/** Blocks the cursor stands beside: tables, and blocks without text (pictures, files, dividers). */
export function isSideBlock(node: PMNode | null | undefined): boolean {
  return !!node && node.isBlock && (node.isAtom || node.type.spec.tableRole === "table");
}

/** The cursor just before a block (on its left) or just after it (on its right). */
export class SideCursor extends Selection {
  constructor(
    $pos: ResolvedPos,
    readonly side: Side,
  ) {
    super($pos, $pos);
  }

  static valid($pos: ResolvedPos, side: Side): boolean {
    return isSideBlock(side === "left" ? $pos.nodeAfter : $pos.nodeBefore);
  }

  /** Beside the block at `blockPos`. */
  static at(doc: PMNode, blockPos: number, side: Side): SideCursor {
    const size = doc.nodeAt(blockPos)?.nodeSize ?? 0;
    return new SideCursor(doc.resolve(side === "left" ? blockPos : blockPos + size), side);
  }

  /** The block it's beside, and where that block starts. */
  get block(): PMNode {
    return (this.side === "left" ? this.$head.nodeAfter : this.$head.nodeBefore)!;
  }
  get blockPos(): number {
    return this.side === "left" ? this.head : this.head - this.block.nodeSize;
  }

  map(doc: PMNode, mapping: Mappable): Selection {
    const $pos = doc.resolve(mapping.map(this.head));
    return SideCursor.valid($pos, this.side) ? new SideCursor($pos, this.side) : Selection.near($pos);
  }
  content(): Slice {
    return Slice.empty;
  }
  eq(other: Selection): boolean {
    return other instanceof SideCursor && other.head === this.head && other.side === this.side;
  }
  toJSON() {
    return { type: "side", pos: this.head, side: this.side };
  }
  static fromJSON(doc: PMNode, json: { pos: number; side: Side }): Selection {
    const $pos = doc.resolve(json.pos);
    return SideCursor.valid($pos, json.side) ? new SideCursor($pos, json.side) : Selection.near($pos);
  }
  getBookmark() {
    return new SideBookmark(this.head, this.side);
  }
}
// Not drawn by the browser (it would show nothing, or the wrong place): see the plugin view.
SideCursor.prototype.visible = false;
Selection.jsonID("side", SideCursor);

class SideBookmark {
  constructor(
    readonly pos: number,
    readonly side: Side,
  ) {}
  map(mapping: Mappable) {
    return new SideBookmark(mapping.map(this.pos), this.side);
  }
  resolve(doc: PMNode): Selection {
    const $pos = doc.resolve(this.pos);
    return SideCursor.valid($pos, this.side) ? new SideCursor($pos, this.side) : Selection.near($pos);
  }
}

// ------------------------------------------------------------------- where it's drawn

/** The part of a block that the cursor stands next to: a table inside its scroll box. */
function contentRect(dom: HTMLElement): { left: number; right: number; top: number; bottom: number } {
  const outer = dom.getBoundingClientRect();
  const inner = (dom.querySelector(":scope > table") as HTMLElement | null)?.getBoundingClientRect() ?? outer;
  return { left: Math.max(inner.left, outer.left), right: Math.min(inner.right, outer.right), top: inner.top, bottom: inner.bottom };
}

/** Where a click at (x, y) on the note's empty space puts the cursor: beside the table or
 *  picture at that height, when the click is to the left or right of it. */
export function sideCursorAt(view: EditorView, x: number, y: number): SideCursor | null {
  let found: SideCursor | null = null;
  view.state.doc.descendants((node, pos) => {
    if (found) return false;
    if (!isSideBlock(node)) return !node.isTextblock;
    const dom = view.nodeDOM(pos);
    if (!(dom instanceof HTMLElement) || !dom.getClientRects().length) return false;
    const r = contentRect(dom);
    if (y >= r.top && y < r.bottom && (x < r.left || x > r.right)) found = SideCursor.at(view.state.doc, pos, x < r.left ? "left" : "right");
    return false;
  });
  return found;
}

function drawCursor(view: EditorView) {
  const bar = document.createElement("div");
  bar.className = "side-cursor";
  bar.setAttribute("aria-hidden", "true");
  view.dom.after(bar);
  let watched: Element | null = null;
  const resize = new ResizeObserver(() => place(false));
  resize.observe(view.dom);

  function place(restart: boolean) {
    const sel = view.state.selection;
    const dom = sel instanceof SideCursor ? view.nodeDOM(sel.blockPos) : null;
    const host = view.dom.offsetParent as HTMLElement | null;
    if (!(sel instanceof SideCursor) || !(dom instanceof HTMLElement) || !host || !dom.getClientRects().length) {
      bar.classList.remove("shown");
      return;
    }
    if (watched !== dom) {
      if (watched) resize.unobserve(watched);
      resize.observe(dom);
      watched = dom;
    }
    const r = contentRect(dom);
    const h = host.getBoundingClientRect();
    // At least a line high (a divider is a thin line).
    const lineHeight = parseFloat(getComputedStyle(view.dom).lineHeight) || 20;
    const height = Math.max(r.bottom - r.top, lineHeight);
    const top = (r.top + r.bottom) / 2 - height / 2;
    // 3 px from its edge on either side.
    const x = sel.side === "left" ? r.left - 4 : r.right + 3;
    bar.style.left = `${x - h.left - host.clientLeft + host.scrollLeft}px`;
    bar.style.top = `${top - h.top - host.clientTop + host.scrollTop}px`;
    bar.style.height = `${height}px`;
    bar.classList.add("shown");
    if (restart) {
      // Solid right after it moves, then blinking, like the usual cursor.
      bar.style.animation = "none";
      void bar.offsetWidth;
      bar.style.animation = "";
    }
  }
  const onResize = () => place(false);
  window.addEventListener("resize", onResize);
  place(true);

  return {
    update(_view: EditorView, prev: { selection: Selection; doc: PMNode }) {
      const sel = view.state.selection;
      if (sel instanceof SideCursor || prev.selection instanceof SideCursor) place(!sel.eq(prev.selection) || !view.state.doc.eq(prev.doc));
    },
    destroy() {
      window.removeEventListener("resize", onResize);
      resize.disconnect();
      bar.remove();
    },
  };
}

// ------------------------------------------------------------------- keys

const isEmptyLine = (node: PMNode | null | undefined) => node?.type.name === "paragraph" && node.content.size === 0;

/** The next place in a direction from just before (dir -1) or after (dir 1) a block: the
 *  side of a neighbouring table or picture, or the nearest text. */
function nextTo(doc: PMNode, pos: number, dir: -1 | 1, side: Side): Selection | null {
  const $pos = doc.resolve(pos);
  const next = dir < 0 ? $pos.nodeBefore : $pos.nodeAfter;
  if (next && isSideBlock(next)) return SideCursor.at(doc, dir < 0 ? pos - next.nodeSize : pos, side);
  return Selection.findFrom($pos, dir, true);
}

/** Up or down: the line above or below, at the cursor's side, as the usual cursor does. */
function vertical(view: EditorView, sel: SideCursor, dir: -1 | 1): Selection | null {
  const { doc } = view.state;
  const edge = dir < 0 ? sel.blockPos : sel.blockPos + sel.block.nodeSize;
  const found = nextTo(doc, edge, dir, sel.side);
  if (!(found instanceof TextSelection)) return found;
  try {
    const dom = view.nodeDOM(sel.blockPos);
    const r = dom instanceof HTMLElement ? contentRect(dom) : null;
    const line = view.coordsAtPos(found.head);
    if (!r) return found;
    const hit = view.posAtCoords({ left: sel.side === "left" ? r.left : r.right, top: (line.top + line.bottom) / 2 });
    const $hit = hit && doc.resolve(hit.pos);
    if ($hit && $hit.parent === found.$head.parent && $hit.start() === found.$head.start()) return TextSelection.create(doc, hit.pos);
  } catch {
    // Not laid out: the line's end or start will do.
  }
  return found;
}

/** Into the block: a table's first or last cell; past a picture, to its other side. */
function into(doc: PMNode, sel: SideCursor): Selection {
  if (sel.block.isAtom) return SideCursor.at(doc, sel.blockPos, sel.side === "left" ? "right" : "left");
  return (sel.side === "left" ? Selection.findFrom(doc.resolve(sel.blockPos + 1), 1, true) : Selection.findFrom(doc.resolve(sel.head - 1), -1, true)) ?? sel;
}

/** Backspace before the block or Delete after it: remove an empty line there, select a
 *  table or picture there, or move to the text there. */
function deleteOutside(view: EditorView, sel: SideCursor, dir: -1 | 1): boolean {
  const { state } = view;
  const pos = sel.head;
  const $pos = state.doc.resolve(pos);
  const next = dir < 0 ? $pos.nodeBefore : $pos.nodeAfter;
  if (next && isEmptyLine(next)) {
    view.dispatch(state.tr.delete(dir < 0 ? pos - next.nodeSize : pos, dir < 0 ? pos : pos + next.nodeSize).scrollIntoView());
  } else if (next && isSideBlock(next)) {
    view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, dir < 0 ? pos - next.nodeSize : pos)).scrollIntoView());
  } else {
    const found = Selection.findFrom($pos, dir, true);
    if (found) view.dispatch(state.tr.setSelection(found).scrollIntoView());
  }
  return true;
}

/** An empty line on the cursor's side of the block, without moving the cursor. */
function insertLine(tr: Transaction, sel: SideCursor): boolean {
  const paragraph = tr.doc.type.schema.nodes.paragraph;
  if (!paragraph) return false;
  tr.insert(sel.head, paragraph.create());
  return true;
}

/** An empty line on the cursor's side, with the cursor in it. */
function openLine(tr: Transaction, sel: SideCursor): boolean {
  if (!insertLine(tr, sel)) return false;
  tr.setSelection(TextSelection.create(tr.doc, sel.head + 1));
  return true;
}

function enter(view: EditorView, sel: SideCursor): boolean {
  const tr = view.state.tr;
  // On the left the cursor stays beside the block (now one line lower), as when pressing
  // Enter at the start of a line; on the right it goes to the new line.
  if (!(sel.side === "right" ? openLine(tr, sel) : insertLine(tr, sel))) return false;
  view.dispatch(tr.scrollIntoView());
  return true;
}

/** Text typed with an input method (accents, other alphabets): a new line for it first. */
function beforeInput(view: EditorView, event: InputEvent): boolean {
  const sel = view.state.selection;
  if (!(sel instanceof SideCursor) || !event.inputType.startsWith("insert") || event.inputType === "insertParagraph") return false;
  const { $from } = sel;
  const wrap = $from.parent.contentMatchAt($from.index()).findWrapping(view.state.schema.nodes.text);
  if (!wrap) return false;
  let frag = Fragment.empty;
  for (let i = wrap.length - 1; i >= 0; i--) frag = Fragment.from(wrap[i].createAndFill(null, frag));
  const tr = view.state.tr.replace($from.pos, $from.pos, new Slice(frag, 0, 0));
  tr.setSelection(TextSelection.near(tr.doc.resolve($from.pos + 1)));
  view.dispatch(tr);
  return false;
}

/** Style shortcuts (checklist, heading, list, bold…): at the tall cursor there's no line to
 *  give the style to (and the editor keeps "bold on" only inside a line), so a line is
 *  started on that side first, then the shortcut itself runs on it. */
const STYLE_KEYS = [
  "Mod-Shift-l", "Mod-Shift-t", "Mod-Shift-h", "Mod-Shift-j", "Mod-Shift-b",
  "Mod-Shift-7", "Mod-Shift-8", "Mod-Shift-9",
  "Mod-Alt-0", "Mod-Alt-1", "Mod-Alt-2", "Mod-Alt-3", "Mod-Alt-c",
  "Mod-b", "Mod-B", "Mod-i", "Mod-I", "Mod-u", "Mod-U", "Mod-Shift-s",
];

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    sideCursor: {
      /** At the tall cursor: start a new line on its side and put the cursor in it, so a
       *  style (checklist, heading, list, bold…) can be given to it. Elsewhere: nothing. */
      openSideLine: () => ReturnType;
    };
  }
}

export const SideCursorExtension = Extension.create({
  name: "sideCursor",
  // Before the built-in gap cursor's arrow keys and the usual Enter and Backspace.
  priority: 1000,

  addCommands() {
    return {
      openSideLine:
        () =>
        ({ tr, dispatch }) => {
          const sel = tr.selection;
          if (sel instanceof SideCursor && dispatch) openLine(tr, sel);
          return true;
        },
    };
  },

  addKeyboardShortcuts() {
    const run = (f: (view: EditorView, sel: SideCursor) => boolean) => () => {
      const sel = this.editor.state.selection;
      return sel instanceof SideCursor && f(this.editor.view, sel);
    };
    const go = (view: EditorView, next: Selection | null) => {
      if (next) view.dispatch(view.state.tr.setSelection(next).scrollIntoView());
      return true;
    };
    // Start the line, then let the shortcut itself run (returning false passes it on).
    const lineFirst = run((view, sel) => {
      const tr = view.state.tr;
      if (openLine(tr, sel)) view.dispatch(tr.scrollIntoView());
      return false;
    });
    return {
      ...Object.fromEntries(STYLE_KEYS.map((key) => [key, lineFirst])),
      Enter: run(enter),
      "Shift-Enter": run(enter),
      ArrowLeft: run((view, sel) => go(view, sel.side === "left" ? nextTo(view.state.doc, sel.head, -1, "right") : into(view.state.doc, sel))),
      ArrowRight: run((view, sel) => go(view, sel.side === "right" ? nextTo(view.state.doc, sel.head, 1, "left") : into(view.state.doc, sel))),
      ArrowUp: run((view, sel) => go(view, vertical(view, sel, -1))),
      ArrowDown: run((view, sel) => go(view, vertical(view, sel, 1))),
      Backspace: run((view, sel) =>
        sel.side === "right" ? go(view, NodeSelection.create(view.state.doc, sel.blockPos)) : deleteOutside(view, sel, -1),
      ),
      Delete: run((view, sel) => (sel.side === "left" ? go(view, NodeSelection.create(view.state.doc, sel.blockPos)) : deleteOutside(view, sel, 1))),
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        view: drawCursor,
        props: {
          // The browser's own cursor stays hidden meanwhile (WebKit would otherwise draw it
          // where the note keeps its selection: a stray line across the block above).
          attributes: (state): Record<string, string> => (state.selection instanceof SideCursor ? { class: "side-cursor-on" } : {}),
          // The browser reports the cursor back where TuxNotes put it: keep this one.
          createSelectionBetween(view, $anchor, $head) {
            const sel = view.state.selection;
            return sel instanceof SideCursor && $anchor.pos === sel.head && $head.pos === sel.head ? sel : null;
          },
          handleDOMEvents: {
            beforeinput: (view, event) => beforeInput(view, event as InputEvent),
            // A click on the empty space beside a narrow table or a picture.
            mousedown: (view, event) => {
              const target = event.target as HTMLElement;
              if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || !view.editable) return false;
              if (target !== view.dom && !target.classList?.contains("tableWrapper")) return false;
              const sel = sideCursorAt(view, event.clientX, event.clientY);
              if (!sel) return false;
              event.preventDefault();
              view.focus();
              view.dispatch(view.state.tr.setSelection(sel));
              return true;
            },
          },
        },
      }),
    ];
  },
});
