import { getSchema } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import { noteToMarkdown } from "../markdown";
import type { DocJSON } from "../types";
import { Collapsible } from "./collapsible";
import { contentExtensions } from "./content";
import { Sections, findSections, getSections, sectionKeys, sectionsKey, visibleEnd, withCollapsed } from "./sections";

const schema = getSchema(contentExtensions());
const p = (t = "") => schema.node("paragraph", null, t ? [schema.text(t)] : []);
const h = (level: number, t: string) => schema.node("heading", { level }, [schema.text(t)]);
const c = (...blocks: PMNode[]) => schema.node("collapsible", null, blocks);
const list = (...items: string[]) => schema.node("bulletList", null, items.map((t) => schema.node("listItem", null, [p(t)])));
const docOf = (...blocks: PMNode[]) => schema.node("doc", null, blocks);

type Command = () => (props: { tr: Transaction; dispatch?: () => void }) => boolean;
const commands = Collapsible.config.addCommands!.call({} as never) as unknown as Record<string, Command>;

/** Where the line with this text starts. */
function lineAt(doc: PMNode, text: string): number {
  let at = -1;
  doc.descendants((node, pos) => {
    if (at < 0 && node.isTextblock && node.textContent === text) at = pos + 1;
    return at < 0;
  });
  if (at < 0) throw new Error(`no line "${text}"`);
  return at;
}

/** Run a collapsible command with the lines from `first` to `last` selected: the new note,
 *  or null when the command isn't possible there. */
function run(doc: PMNode, command: string, first: string, last = first): PMNode | null {
  const tr = EditorState.create({ doc }).tr;
  tr.setSelection(TextSelection.create(doc, lineAt(doc, first), lineAt(doc, last)));
  return commands[command]()({ tr, dispatch: () => {} }) ? tr.doc : null;
}

const NOTE = docOf(p("Note"), h(2, "Groceries"), p("milk"), p("eggs"), p(""), p("Call the bank"));

describe("making lines collapsible", () => {
  it("the first selected line becomes the title, and the section ends where the selection did", () => {
    expect(run(NOTE, "setCollapsible", "Groceries", "eggs")!.eq(docOf(p("Note"), c(h(2, "Groceries"), p("milk"), p("eggs")), p(""), p("Call the bank")))).toBe(true);
  });

  it("never takes in the note's first line", () => {
    expect(run(NOTE, "setCollapsible", "Note", "milk")!.eq(docOf(p("Note"), c(h(2, "Groceries"), p("milk")), p("eggs"), p(""), p("Call the bank")))).toBe(true);
    expect(run(NOTE, "setCollapsible", "Note")).toBeNull();
  });

  it("one line gets an empty line under it to write in", () => {
    expect(run(NOTE, "setCollapsible", "Call the bank")!.eq(docOf(p("Note"), h(2, "Groceries"), p("milk"), p("eggs"), p(""), c(p("Call the bank"), p())))).toBe(true);
  });

  it("a list (or anything that can't be a title) gets an empty title above it", () => {
    const doc = docOf(p("Note"), list("milk", "eggs"), p("after"));
    expect(run(doc, "setCollapsible", "milk", "eggs")!.eq(docOf(p("Note"), c(p(), list("milk", "eggs")), p("after")))).toBe(true);
  });

  it("inside a section: a section within it, never with its title", () => {
    const doc = docOf(p("Note"), c(p("Trip"), p("a"), p("b")));
    const inner = docOf(p("Note"), c(p("Trip"), c(p("a"), p("b"))));
    expect(run(doc, "setCollapsible", "a", "b")!.eq(inner)).toBe(true);
    expect(run(doc, "setCollapsible", "Trip", "b")!.eq(inner)).toBe(true);
  });

  it("Remove makes them ordinary lines again: the innermost section only", () => {
    const made = run(NOTE, "setCollapsible", "Groceries", "eggs")!;
    expect(run(made, "unsetCollapsible", "milk")!.eq(NOTE)).toBe(true);
    const nested = docOf(p("Note"), c(p("Trip"), c(p("a"), p("b"))));
    expect(run(nested, "unsetCollapsible", "a")!.eq(docOf(p("Note"), c(p("Trip"), p("a"), p("b"))))).toBe(true);
    expect(run(NOTE, "unsetCollapsible", "milk")).toBeNull();
  });

  it("toggle: makes a section, or removes the one the cursor is in", () => {
    const made = run(NOTE, "toggleCollapsible", "Groceries", "eggs")!;
    expect(findSections(made).map((s) => s.text)).toEqual(["Groceries"]);
    expect(run(made, "toggleCollapsible", "eggs")!.eq(NOTE)).toBe(true);
  });

  it("exports to Markdown as ordinary lines", () => {
    const made = run(NOTE, "setCollapsible", "Groceries", "eggs")!;
    expect(noteToMarkdown(made.toJSON() as DocJSON)).toBe(noteToMarkdown(NOTE.toJSON() as DocJSON));
  });
});

const plugin = Sections.config.addProseMirrorPlugins!.call({ options: { onchange: () => {} } } as never)[0];
const stateOf = (doc: PMNode) => EditorState.create({ doc, plugins: [plugin] });
const collapse = (s: EditorState, ...texts: string[]) =>
  s.apply(s.tr.setMeta(sectionsKey, new Set(getSections(s)!.sections.filter((x) => texts.includes(x.text)).map((x) => x.pos))));
const collapsed = (s: EditorState) => getSections(s)!.sections.filter((x) => getSections(s)!.collapsed.has(x.pos)).map((x) => x.text);

const PLAN = docOf(p("Plan"), h(2, "Not a section"), p("x"), c(h(2, "A"), p("a1"), c(p("A.1"), p("sub"))), p("between"), c(p("B"), p("b1")), c(p("Title only")), p("end"));

describe("sections", () => {
  it("are the collapsible ones with something under their title; headings aren't", () => {
    expect(findSections(PLAN).map((s) => [s.text, s.level])).toEqual([
      ["A", 0],
      ["A.1", 1],
      ["B", 0],
    ]);
  });

  it("name equal titles apart, and don't keep their text", () => {
    const keys = sectionKeys(findSections(docOf(p("t"), c(p("Secret"), p("1")), c(p("Secret"), p("2"), c(p("Secret"), p("3"))))));
    expect(new Set(keys).size).toBe(3);
    expect(keys.join()).not.toContain("Secret");
  });
});

describe("collapsing", () => {
  it("hides only what's in the section: the lines after it stay", () => {
    const s = collapse(stateOf(PLAN), "A");
    const a = getSections(s)!.sections.find((x) => x.text === "A")!;
    const between = lineAt(s.doc, "between");
    expect(between).toBeGreaterThan(a.to);
  });

  it("is remembered by title, also when the note changed above it", () => {
    const s = collapse(stateOf(PLAN), "B");
    const key = sectionKeys(getSections(s)!.sections)[2];
    const changed = stateOf(docOf(p("Plan"), p("new"), c(p("New"), p("n")), c(p("B"), p("b1"))));
    expect(collapsed(withCollapsed(changed, [key]))).toEqual(["B"]);
    expect(withCollapsed(changed, ["c9:gone:0"])).toBe(changed);
  });

  it("doesn't change the note", () => {
    const s = collapse(stateOf(PLAN), "A", "B");
    expect(s.doc.eq(PLAN)).toBe(true);
  });

  it("follows sections while the note is edited", () => {
    let s = collapse(stateOf(PLAN), "B");
    s = s.apply(s.tr.insert(0, p("above")));
    expect(collapsed(s)).toEqual(["B"]);
    const b = getSections(s)!.sections.find((x) => x.text === "B")!;
    s = s.apply(s.tr.insertText("etter", b.from - 1));
    expect(collapsed(s)).toEqual(["Better"]);
  });

  it("shows the lines again when the section is removed", () => {
    const s = collapse(stateOf(PLAN), "B");
    const b = getSections(s)!.sections.find((x) => x.text === "B")!;
    const tr = s.tr.setSelection(TextSelection.create(s.doc, b.from - 1));
    commands.unsetCollapsible()({ tr, dispatch: () => {} });
    expect(getSections(s.apply(tr))!.collapsed.size).toBe(0);
  });

  it("expands what the cursor lands in, and only that", () => {
    const s = collapse(stateOf(PLAN), "A", "B");
    const b = getSections(s)!.sections.find((x) => x.text === "B")!;
    const moved = s.apply(s.tr.setSelection(TextSelection.create(s.doc, b.from + 1)));
    expect(collapsed(moved)).toEqual(["A"]);
  });

  it("moves a cursor that would be hidden to the title", () => {
    const start = stateOf(PLAN);
    const inA = start.apply(start.tr.setSelection(TextSelection.create(start.doc, lineAt(PLAN, "a1"))));
    const s = withCollapsed(inA, [sectionKeys(findSections(PLAN))[0]]);
    expect(collapsed(s)).toEqual(["A"]);
    expect(s.selection.$head.parent.textContent).toBe("A");
  });

  it("the end of the note is the last title when its section is collapsed", () => {
    const doc = docOf(p("Plan"), c(p("Last"), p("hidden")));
    const s = stateOf(doc);
    expect(visibleEnd(s)).toBe(s.doc.content.size - 2);
    const folded = collapse(s, "Last");
    expect(folded.doc.resolve(visibleEnd(folded)).parent.textContent).toBe("Last");
  });
});
