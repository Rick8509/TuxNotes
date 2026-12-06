// Folding collapsible sections (editor/collapsible.ts): the arrow left of a section's title
// hides the lines under it. Only the view changes: nothing is written into the note, so
// saving, its edited date, search, printing, exports, backups and older TuxNotes versions
// never notice. Which sections are folded is remembered per note on this computer.
//
// The arrow is drawn in the margin by CSS (styles/prose.css) from classes put on the
// sections here; a click there is a click on the title, left of its text.

import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { AllSelection, NodeSelection, Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { COLLAPSIBLE } from "./collapsible";

export interface Section {
  /** Position of the collapsible section. */
  pos: number;
  /** How many sections it's inside of (0: none). */
  level: number;
  /** Its title's text. */
  text: string;
  /** What's under the title, as document positions. */
  from: number;
  to: number;
}

/** The note's collapsible sections with something under their title, outer ones first. */
export function findSections(doc: PMNode): Section[] {
  const out: Section[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === COLLAPSIBLE && node.firstChild && node.childCount > 1) {
      const $pos = doc.resolve(pos);
      let level = 0;
      for (let d = 1; d <= $pos.depth; d++) if ($pos.node(d).type.name === COLLAPSIBLE) level++;
      const title = node.firstChild;
      out.push({ pos, level, text: title.textContent, from: pos + 1 + title.nodeSize, to: pos + node.nodeSize - 1 });
    }
    return node.isBlock && !node.isTextblock;
  });
  return out;
}

/** Short, not readable back: enough to recognise a title again. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/** A name for each section that still fits when the note is opened again (equal titles
 *  are numbered), in the order of `sections`. */
export function sectionKeys(sections: Section[]): string[] {
  const seen = new Map<string, number>();
  return sections.map((s) => {
    const base = `c${s.level}:${hash(s.text.trim())}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return `${base}:${n}`;
  });
}

interface SectionsState {
  sections: Section[];
  /** Positions of the collapsed sections. */
  collapsed: ReadonlySet<number>;
  decorations: DecorationSet;
}

export const sectionsKey = new PluginKey<SectionsState>("sections");

function build(doc: PMNode, wanted: Iterable<number>, known?: Section[]): SectionsState {
  const sections = known ?? findSections(doc);
  const at = new Map(sections.map((s) => [s.pos, s]));
  const collapsed = new Set([...wanted].filter((pos) => at.has(pos)));
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === COLLAPSIBLE && node.firstChild) {
      const title = node.firstChild;
      const foldable = at.has(pos);
      if (foldable) decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: collapsed.has(pos) ? "collapsed" : "expanded" }));
      const classes = ["collapsible-title", foldable ? "foldable" : "", title.content.size ? "" : "empty"].filter(Boolean);
      decorations.push(Decoration.node(pos + 1, pos + 1 + title.nodeSize, { class: classes.join(" ") }));
    }
    return node.isBlock && !node.isTextblock;
  });
  return { sections, collapsed, decorations: DecorationSet.create(doc, decorations) };
}

export const getSections = (state: EditorState): SectionsState | undefined => sectionsKey.getState(state);

/** The collapsed sections hiding position `pos`. */
function hiding(state: EditorState, pos: number): Section[] {
  const s = getSections(state);
  return s ? s.sections.filter((x) => s.collapsed.has(x.pos) && pos >= x.from && pos < x.to) : [];
}

/** Where the cursor (or the moving end of the selection) is. Select All doesn't count. */
function cursorPos(state: EditorState): number | null {
  const { selection } = state;
  if (selection instanceof AllSelection) return null;
  return selection instanceof NodeSelection ? selection.from : selection.head;
}

/** A transaction collapsing exactly these sections. A cursor that would end up hidden
 *  moves to the end of its section's title. */
function collapseTo(state: EditorState, collapsed: Iterable<number>, tr: Transaction = state.tr): Transaction {
  const next = new Set(collapsed);
  tr.setMeta(sectionsKey, next);
  const { from, to } = tr.selection;
  if (tr.selection instanceof AllSelection) return tr;
  const hiders = findSections(tr.doc).filter((s) => next.has(s.pos) && from < s.to && to >= s.from);
  // The outermost one: its title is sure to be visible.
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

/** Collapse or expand the section the cursor is in (its title or what's under it). False
 *  when it isn't in one. */
export function toggleSectionAtCursor(view: EditorView): boolean {
  const s = getSections(view.state);
  const pos = cursorPos(view.state);
  if (!s || pos === null) return false;
  const inside = s.sections.filter((x) => pos > x.pos && pos <= x.to);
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

/** Expand the section at `pos`. */
function expand(view: EditorView, pos: number) {
  const next = new Set(getSections(view.state)!.collapsed);
  next.delete(pos);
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

/** The end of the visible text: the last line, or the title it's collapsed under. */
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
            // Follow the sections as the note is edited. A collapsed section that's removed
            // simply shows what was under its title.
            const kept: number[] = [];
            for (const pos of prev.collapsed) {
              const at = tr.mapping.mapResult(pos, 1);
              if (!at.deleted) kept.push(at.pos);
            }
            return build(tr.doc, kept);
          },
        },
        // The cursor never sits in hidden text (undo, find, arrow keys…): what it landed in
        // is expanded.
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
              const title = (event.target as HTMLElement).closest<HTMLElement>(".collapsible-title.foldable");
              if (!title || !view.dom.contains(title)) return false;
              // Only the arrow, in the margin left of the text.
              if (event.clientX >= title.getBoundingClientRect().left) return false;
              event.preventDefault();
              // The title's text starts 2 after the section's own position.
              return toggleSection(view, view.posAtDOM(title, 0) - 2);
            },
          },
          handleKeyDown(view, event) {
            if (!view.editable) return false;
            const { selection } = view.state;
            if (!(selection instanceof TextSelection) || !selection.empty) return false;
            const { $head } = selection;
            const collapsed = getSections(view.state)?.collapsed;
            if (!collapsed?.size || $head.depth < 1) return false;
            const inTitle = $head.depth >= 2 && $head.node(-1).type.name === COLLAPSIBLE && $head.index(-1) === 0;
            const section = inTitle ? $head.before(-1) : -1;
            const atEnd = $head.parentOffset === $head.parent.content.size;
            // Enter at the end of a collapsed section's title: a new line after the section
            // (otherwise it would go, hidden, under the title).
            if (event.key === "Enter" && !event.shiftKey && inTitle && atEnd && collapsed.has(section)) {
              const after = section + $head.node(-1).nodeSize;
              const tr = view.state.tr.insert(after, view.state.schema.nodes.paragraph.create());
              view.dispatch(tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView());
              return true;
            }
            // Delete at the end of a collapsed section's title, or Backspace at the start of
            // the line right after one, would change text that can't be seen: show it first.
            if (event.key === "Delete" && inTitle && atEnd && collapsed.has(section)) {
              expand(view, section);
              return true;
            }
            if (event.key === "Backspace" && $head.parentOffset === 0) {
              const before = view.state.doc.resolve($head.before()).nodeBefore;
              const pos = before && $head.before() - before.nodeSize;
              if (before?.type.name === COLLAPSIBLE && collapsed.has(pos!)) {
                expand(view, pos!);
                return true;
              }
            }
            return false;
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
