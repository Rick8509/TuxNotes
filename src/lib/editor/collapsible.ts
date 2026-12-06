// Collapsible sections: lines you chose to fold under a title. Select some lines and choose
// Aa → Collapsible (or /collapsible, or "Make Collapsible" in the command palette): the first
// line becomes the title, with an arrow in the margin that folds the rest (editor/sections.ts).
// Unlike the folding itself, which lines belong to a section is part of the note, so it
// ends exactly where you chose and stays that way.

import { Node, mergeAttributes } from "@tiptap/core";
import { Fragment, type Node as PMNode } from "@tiptap/pm/model";
import { TextSelection, type Transaction } from "@tiptap/pm/state";
import { liftTarget } from "@tiptap/pm/transform";

export const COLLAPSIBLE = "collapsible";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    collapsible: {
      /** Make the selected lines a collapsible section; the first one becomes its title. */
      setCollapsible: () => ReturnType;
      /** Turn the collapsible section the cursor is in back into ordinary lines. */
      unsetCollapsible: () => ReturnType;
      toggleCollapsible: () => ReturnType;
    };
  }
}

/** Lines that can be a title. */
const isTitle = (node: PMNode | null | undefined) => node?.type.name === "paragraph" || node?.type.name === "heading";

/** The innermost collapsible section around the selection: its position and node. */
export function collapsibleAround(tr: Transaction): { pos: number; node: PMNode } | null {
  const { $from } = tr.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (node.type.name === COLLAPSIBLE) return { pos: $from.before(d), node };
  }
  return null;
}

/**
 * Wrap the selected lines (whole lines, in the note or in another section) in a collapsible
 * section. The note's first line is its title and a section's first line is the section's
 * title, so neither is ever wrapped. One line on its own gets an empty line under it to write
 * in (unless it's empty: that's the title to write); a selection that starts with something that can't be a title (a list, a picture…) gets
 * an empty title line above it.
 */
function wrap(tr: Transaction, apply: boolean): boolean {
  const { $from, $to } = tr.selection;
  const range = $from.blockRange($to, (node) => node.type.name === "doc" || node.type.name === COLLAPSIBLE);
  if (!range) return false;
  const start = Math.max(range.startIndex, 1);
  if (start >= range.endIndex) return false;
  const blocks: PMNode[] = [];
  for (let i = start; i < range.endIndex; i++) blocks.push(range.parent.child(i));
  const { schema } = tr.doc.type;
  const paragraph = () => schema.nodes.paragraph.create();
  const content = isTitle(blocks[0]) ? blocks : [paragraph(), ...blocks];
  // A line with text on its own: an empty line under it to write in. (An empty one, as from
  // /collapsible: write the title first; Enter then starts the lines under it.)
  if (content.length === 1 && content[0].content.size) content.push(paragraph());
  const type = schema.nodes[COLLAPSIBLE];
  if (!type || !type.validContent(Fragment.from(content))) return false;
  if (!apply) return true;
  const from = range.$from.posAtIndex(start, range.depth);
  tr.replaceWith(from, range.end, type.create(null, content));
  const title = content[0];
  const titleEnd = from + title.nodeSize; // end of the title's text
  // An empty title: write it. A title on its own: write under it. Otherwise: after the title.
  const cursor = !title.content.size ? from + 2 : blocks.length === 1 && isTitle(blocks[0]) ? titleEnd + 2 : titleEnd;
  tr.setSelection(TextSelection.create(tr.doc, cursor)).scrollIntoView();
  return true;
}

/** Turn the innermost section around the cursor back into ordinary lines. */
function unwrap(tr: Transaction, apply: boolean): boolean {
  const around = collapsibleAround(tr);
  if (!around) return false;
  const { pos, node } = around;
  const range = tr.doc.resolve(pos + 1).blockRange(tr.doc.resolve(pos + node.nodeSize - 1));
  const target = range && liftTarget(range);
  if (!range || target == null) return false;
  if (apply) tr.lift(range, target).scrollIntoView();
  return true;
}

export const Collapsible = Node.create({
  name: COLLAPSIBLE,
  group: "block",
  // A title line, then what folds under it.
  content: "(paragraph | heading) block*",
  defining: true,

  parseHTML() {
    return [{ tag: "div[data-collapsible]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-collapsible": "", class: "collapsible" }, HTMLAttributes), 0];
  },

  // Markdown has no collapsible sections: the lines are written as they are.
  renderMarkdown: (node, h) => (node.content ? h.renderChildren(node.content, "\n\n") : ""),

  addCommands() {
    return {
      setCollapsible:
        () =>
        ({ tr, dispatch }) =>
          wrap(tr, !!dispatch),
      unsetCollapsible:
        () =>
        ({ tr, dispatch }) =>
          unwrap(tr, !!dispatch),
      toggleCollapsible:
        () =>
        ({ tr, dispatch }) =>
          collapsibleAround(tr) ? unwrap(tr, !!dispatch) : wrap(tr, !!dispatch),
    };
  },

  addKeyboardShortcuts() {
    return {
      // At the start of the title: back to ordinary lines (like Backspace at the start of a
      // list). Otherwise the title would merge into the line above and leave the section
      // without one.
      Backspace: ({ editor }) => {
        const { selection } = editor.state;
        if (!(selection instanceof TextSelection) || !selection.empty) return false;
        const { $head } = selection;
        if ($head.parentOffset !== 0 || $head.depth < 2 || !isTitle($head.parent)) return false;
        if ($head.node(-1).type.name !== COLLAPSIBLE || $head.index(-1) !== 0) return false;
        return editor.commands.unsetCollapsible();
      },
      Enter: ({ editor }) => {
        const { selection } = editor.state;
        if (!(selection instanceof TextSelection) || !selection.empty) return false;
        const { $head } = selection;
        // Lines and headings only: code blocks and lists have their own Enter.
        if ($head.depth < 2 || !isTitle($head.parent) || $head.node(-1).type.name !== COLLAPSIBLE) return false;
        const section = $head.node(-1);
        const index = $head.index(-1);
        // An empty last line: leave the section, like at the end of a list.
        if (index > 0 && index === section.childCount - 1 && !$head.parent.content.size) {
          return editor.commands.lift(COLLAPSIBLE);
        }
        // Anywhere else (an empty line in the middle, the title): just a new line. The
        // editor's own Enter would split the section in two at an empty line.
        return editor.commands.splitBlock();
      },
    };
  },
});
