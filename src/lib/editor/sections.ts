// Collapsible sections: a heading and everything under it, up to the next heading of the
// same or a higher level, or up to a divider (b11: so the last section doesn't have to reach
// to the end of the note). Only the view changes: nothing is written into the note, so
// saving, search, exports, backups and older TuxNotes versions never notice.
//
// The arrow is drawn in the margin by CSS (styles/prose.css) from classes put on the
// headings here; a click there is a click on the heading, left of its text.

import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { AllSelection, NodeSelection, Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { SideCursor } from "./sideCursor";

export interface Section {
  /** Position of the heading. */
  pos: number;
  level: number;
  text: string;
  /** Top-level block numbers: the heading, and the first block after the section. */
  index: number;
  endIndex: number;
  /** What's under the heading, as document positions. */
  from: number;
  to: number;
}

/** The note's sections. The first line is the note's title, not a section; a heading with
 *  nothing under it can't be collapsed. A divider ends every section above it: it's a line
 *  across the whole note. Headings and dividers inside lists, quotes or tables don't count. */
export function findSections(doc: PMNode): Section[] {
  const out: Section[] = [];
  const open: Section[] = [];
  const closeDownTo = (level: number, index: number, pos: number) => {
    while (open.length && open[open.length - 1].level >= level) {
      const s = open.pop()!;
      s.endIndex = index;
      s.to = pos;
    }
  };
  doc.forEach((node, pos, index) => {
    if (node.type.name === "horizontalRule") return closeDownTo(0, index, pos);
    if (node.type.name !== "heading" || index === 0) return;
    const level = node.attrs.level as number;
    closeDownTo(level, index, pos);
    const s: Section = { pos, level, text: node.textContent, index, endIndex: index, from: pos + node.nodeSize, to: pos + node.nodeSize };
    out.push(s);
    open.push(s);
  });
  closeDownTo(0, doc.childCount, doc.content.size);
  return out.filter((s) => s.endIndex > s.index + 1);
}

/** Short, not readable back: enough to recognise a heading again. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/** A name for each section that still fits when the note is opened again (equal headings
 *  are numbered), in the order of `sections`. */
export function sectionKeys(sections: Section[]): string[] {
  const seen = new Map<string, number>();
  return sections.map((s) => {
    const base = `${s.level}:${hash(s.text.trim())}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return `${base}:${n}`;
  });
}

interface SectionsState {
  sections: Section[];
  /** Heading positions of the collapsed sections. */
  collapsed: ReadonlySet<number>;
  decorations: DecorationSet;
}

export const sectionsKey = new PluginKey<SectionsState>("sections");

function build(doc: PMNode, wanted: Iterable<number>, known?: Section[]): SectionsState {
  const sections = known ?? findSections(doc);
  const at = new Map(sections.map((s) => [s.pos, s]));
  const collapsed = new Set([...wanted].filter((pos) => at.has(pos)));
  const hidden = new Set<number>();
  for (const pos of collapsed) {
    const s = at.get(pos)!;
    for (let i = s.index + 1; i < s.endIndex; i++) hidden.add(i);
  }
  const decorations: Decoration[] = [];
  doc.forEach((node, pos, index) => {
    const classes: string[] = [];
    if (at.has(pos)) classes.push("section-heading", collapsed.has(pos) ? "collapsed" : "expanded");
    if (hidden.has(index)) classes.push("section-hidden");
    if (classes.length) decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: classes.join(" ") }));
  });
  return { sections, collapsed, decorations: DecorationSet.create(doc, decorations) };
}

export const getSections = (state: EditorState): SectionsState | undefined => sectionsKey.getState(state);

/** The collapsed sections hiding position `pos`. */
function hiding(state: EditorState, pos: number): Section[] {
  const s = getSections(state);
  return s ? s.sections.filter((x) => s.collapsed.has(x.pos) && pos >= x.from && pos < x.to) : [];
}

/** Where the cursor (or the moving end of the selection) is. Select All doesn't count. The
 *  tall cursor beside a table or picture (sideCursor.ts) is where that block is: on its
 *  right it's just past the block, which is also where the block's section ends (b1). */
function cursorPos(state: EditorState): number | null {
  const { selection } = state;
  if (selection instanceof AllSelection) return null;
  if (selection instanceof SideCursor) return selection.blockPos;
  return selection instanceof NodeSelection ? selection.from : selection.head;
}

/** A transaction collapsing exactly these headings. A cursor that would end up hidden
 *  moves to the end of its heading. */
function collapseTo(state: EditorState, collapsed: Iterable<number>, tr: Transaction = state.tr): Transaction {
  const next = new Set(collapsed);
  tr.setMeta(sectionsKey, next);
  if (tr.selection instanceof AllSelection) return tr;
  let { from, to } = tr.selection;
  if (tr.selection instanceof SideCursor) from = to = tr.selection.blockPos;
  const hiders = findSections(tr.doc).filter((s) => next.has(s.pos) && from < s.to && to >= s.from);
  // The outermost one: its heading is sure to be visible.
  if (hiders.length) tr.setSelection(TextSelection.create(tr.doc, hiders[0].from - 1));
  return tr;
}

export function toggleSection(view: EditorView, pos: number): boolean {
  const s = getSections(view.state);
  if (!s || !s.sections.some((x) => x.pos === pos)) return false;
  const next = new Set(s.collapsed);
  if (!next.delete(pos)) next.add(pos);
  view.dispatch(collapseTo(view.state, next));
  return true;
}

/** Collapse or expand the section the cursor is in. False when it isn't in one. */
export function toggleSectionAtCursor(view: EditorView): boolean {
  const s = getSections(view.state);
  const pos = cursorPos(view.state);
  if (!s || pos === null) return false;
  const inside = s.sections.filter((x) => pos >= x.pos && pos < x.to);
  const innermost = inside[inside.length - 1];
  return innermost ? toggleSection(view, innermost.pos) : false;
}

/** False when the note has no sections. */
export function collapseAllSections(view: EditorView): boolean {
  const s = getSections(view.state);
  if (!s?.sections.length) return false;
  view.dispatch(collapseTo(view.state, s.sections.map((x) => x.pos)));
  return true;
}

export function expandAllSections(view: EditorView): boolean {
  const s = getSections(view.state);
  if (!s?.sections.length) return false;
  view.dispatch(collapseTo(view.state, []));
  return true;
}

/** Expand whatever hides position `pos` (e.g. a search match to scroll to). */
export function revealPos(view: EditorView, pos: number) {
  const hiders = hiding(view.state, pos);
  if (!hiders.length) return;
  const next = new Set(getSections(view.state)!.collapsed);
  hiders.forEach((s) => next.delete(s.pos));
  view.dispatch(view.state.tr.setMeta(sectionsKey, next));
}

/** A fresh state with the sections named by `keys` collapsed (when a note is opened). */
export function withCollapsed(state: EditorState, keys: readonly string[]): EditorState {
  const s = getSections(state);
  if (!s || !keys.length) return state;
  const wanted = new Set(keys);
  const names = sectionKeys(s.sections);
  const positions = s.sections.filter((_, i) => wanted.has(names[i])).map((x) => x.pos);
  return positions.length ? state.apply(collapseTo(state, positions)) : state;
}

/** The end of the visible text: the last block, or the heading it's collapsed under. */
export function visibleEnd(state: EditorState): number {
  const end = TextSelection.atEnd(state.doc).head;
  const hiders = hiding(state, end);
  return hiders.length ? hiders[0].from - 1 : end;
}

export const Sections = Extension.create<{ onchange: (keys: string[]) => void }>({
  name: "sections",
  // Before the editor's own Backspace and Delete.
  priority: 1000,
  addOptions() {
    return { onchange: () => {} };
  },
  addProseMirrorPlugins() {
    const { onchange } = this.options;
    return [
      new Plugin<SectionsState>({
        key: sectionsKey,
        state: {
          init: (_config, state) => build(state.doc, []),
          apply(tr, prev) {
            const meta = tr.getMeta(sectionsKey) as ReadonlySet<number> | undefined;
            if (!tr.docChanged) return meta ? build(tr.doc, meta, prev.sections) : prev;
            if (meta) return build(tr.doc, meta);
            // Follow the headings as the note is edited. A collapsed heading that's deleted,
            // or isn't a heading any more, simply shows what was under it.
            const kept: number[] = [];
            for (const pos of prev.collapsed) {
              const at = tr.mapping.mapResult(pos, 1);
              if (!at.deleted) kept.push(at.pos);
            }
            return build(tr.doc, kept);
          },
        },
        // The cursor never sits in hidden text (undo, find, Enter after a collapsed
        // heading…): what it landed in is expanded.
        appendTransaction(trs, _old, state) {
          if (!trs.some((tr) => tr.selectionSet || tr.docChanged)) return null;
          const pos = cursorPos(state);
          const hiders = pos === null ? [] : hiding(state, pos);
          if (!hiders.length) return null;
          const next = new Set(getSections(state)!.collapsed);
          hiders.forEach((s) => next.delete(s.pos));
          return state.tr.setMeta(sectionsKey, next).setMeta("addToHistory", false);
        },
        props: {
          decorations: (state) => getSections(state)?.decorations,
          handleDOMEvents: {
            mousedown(view, event) {
              if (event.button !== 0) return false;
              const heading = (event.target as HTMLElement).closest<HTMLElement>(".section-heading");
              if (!heading || heading.parentElement !== view.dom) return false;
              // Only the arrow, in the margin left of the text.
              if (event.clientX >= heading.getBoundingClientRect().left) return false;
              event.preventDefault();
              return toggleSection(view, view.posAtDOM(heading, 0) - 1);
            },
          },
          // Backspace right after a collapsed section, or Delete at the end of its heading,
          // would change text that can't be seen: show it first instead.
          handleKeyDown(view, event) {
            if ((event.key !== "Backspace" && event.key !== "Delete") || !view.editable) return false;
            const { selection } = view.state;
            if (!(selection instanceof TextSelection) || !selection.empty) return false;
            const { $head } = selection;
            if ($head.depth !== 1) return false;
            const beside =
              event.key === "Backspace"
                ? $head.parentOffset === 0 && $head.before() > 0 && $head.before() - 1
                : $head.parentOffset === $head.parent.content.size && $head.after();
            if (typeof beside !== "number" || !hiding(view.state, beside).length) return false;
            revealPos(view, beside);
            return true;
          },
        },
        view: () => ({
          update(view, prev) {
            const now = getSections(view.state);
            const before = getSections(prev);
            if (!now || now === before || (!now.collapsed.size && !before?.collapsed.size)) return;
            const names = sectionKeys(now.sections);
            onchange(names.filter((_, i) => now.collapsed.has(now.sections[i].pos)));
          },
        }),
      }),
    ];
  },
});
