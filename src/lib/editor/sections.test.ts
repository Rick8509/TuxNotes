import { Schema } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import { Sections, findSections, getSections, sectionKeys, sectionsKey, visibleEnd, withCollapsed } from "./sections";
import { SideCursor } from "./sideCursor";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "text*" },
    heading: { group: "block", content: "text*", attrs: { level: { default: 2 } } },
    quote: { group: "block", content: "block+" },
    horizontalRule: { group: "block" },
    image: { group: "block" },
    text: {},
  },
});
const h = (level: number, t: string) => schema.node("heading", { level }, t ? [schema.text(t)] : []);
const p = (t = "") => schema.node("paragraph", null, t ? [schema.text(t)] : []);
const hr = () => schema.node("horizontalRule");
const img = () => schema.node("image");
const docOf = (...blocks: ReturnType<typeof p>[]) => schema.node("doc", null, blocks);

const plugin = Sections.config.addProseMirrorPlugins!.call({ options: { onchange: () => {} } } as never)[0];
const stateOf = (doc: ReturnType<typeof docOf>) => EditorState.create({ doc, plugins: [plugin] });
const collapse = (s: EditorState, ...texts: string[]) =>
  s.apply(s.tr.setMeta(sectionsKey, new Set(getSections(s)!.sections.filter((x) => texts.includes(x.text)).map((x) => x.pos))));
const collapsed = (s: EditorState) => getSections(s)!.sections.filter((x) => getSections(s)!.collapsed.has(x.pos)).map((x) => x.text);

const PLAN = docOf(p("Plan"), h(2, "A"), p("a1"), p("a2"), h(3, "A.1"), p("sub"), h(2, "B"), p("b1"));

describe("sections", () => {
  it("reach to the next heading of the same or a higher level", () => {
    expect(findSections(PLAN).map((s) => [s.text, s.index, s.endIndex])).toEqual([
      ["A", 1, 6],
      ["A.1", 4, 6],
      ["B", 6, 8],
    ]);
  });

  it("end at a divider, which stays visible with what's after it (b11)", () => {
    const doc = docOf(p("Trip"), h(2, "Packing"), p("passport"), h(2, "Hotel"), p("room 12"), p(), p(), hr(), p("after"), p("last"));
    expect(findSections(doc).map((s) => [s.text, s.index, s.endIndex])).toEqual([
      ["Packing", 1, 3],
      ["Hotel", 3, 7],
    ]);
    const s = collapse(stateOf(doc), "Hotel");
    const hidden: string[] = [];
    getSections(s)!.decorations.find().forEach((d) => {
      if ((d as unknown as { type: { attrs: { class: string } } }).type.attrs.class.includes("section-hidden")) hidden.push(s.doc.nodeAt(d.from)!.textContent || "(empty)");
    });
    expect(hidden).toEqual(["room 12", "(empty)", "(empty)"]);
  });

  it("a divider ends the smaller sections inside a bigger one too", () => {
    const doc = docOf(p("Plan"), h(2, "A"), p("a"), h(3, "A.1"), p("sub"), hr(), p("free"), h(2, "B"), p("b"));
    expect(findSections(doc).map((s) => [s.text, s.index, s.endIndex])).toEqual([
      ["A", 1, 5],
      ["A.1", 3, 5],
      ["B", 7, 9],
    ]);
  });

  it("a heading with only a divider under it has nothing to collapse; a divider in a quote doesn't end anything", () => {
    expect(findSections(docOf(p("t"), h(2, "Empty"), hr(), p("x"))).length).toBe(0);
    const doc = docOf(p("t"), h(2, "A"), schema.node("quote", null, [p("q"), hr()]), p("still A"));
    expect(findSections(doc).map((s) => [s.text, s.endIndex])).toEqual([["A", 4]]);
  });

  it("leave out the title, empty sections and headings inside other blocks", () => {
    const doc = docOf(h(1, "Title"), p("x"), h(2, "Empty"), h(2, "Full"), schema.node("quote", null, [h(2, "Quoted"), p("q")]), h(2, "Last"));
    expect(findSections(doc).map((s) => s.text)).toEqual(["Full"]);
  });

  it("name equal headings apart, and don't keep their text", () => {
    const keys = sectionKeys(findSections(docOf(p("t"), h(2, "Secret"), p("1"), h(2, "Secret"), p("2"), h(3, "Secret"), p("3"))));
    expect(new Set(keys).size).toBe(3);
    expect(keys.join()).not.toContain("Secret");
  });
});

describe("collapsing", () => {
  it("is remembered by heading, also when the note changed above it", () => {
    const s = collapse(stateOf(PLAN), "B");
    const key = sectionKeys(getSections(s)!.sections)[2];
    const changed = stateOf(docOf(p("Plan"), p("new"), h(2, "New"), p("n"), h(2, "B"), p("b1")));
    expect(collapsed(withCollapsed(changed, [key]))).toEqual(["B"]);
    expect(withCollapsed(changed, ["9:gone:0"])).toBe(changed);
  });

  it("doesn't change the note", () => {
    const s = collapse(stateOf(PLAN), "A", "B");
    expect(s.doc.eq(PLAN)).toBe(true);
  });

  it("follows headings while the note is edited", () => {
    let s = collapse(stateOf(PLAN), "B");
    s = s.apply(s.tr.insert(0, p("above")));
    expect(collapsed(s)).toEqual(["B"]);
    const b = getSections(s)!.sections.find((x) => x.text === "B")!;
    s = s.apply(s.tr.insertText("etter", b.from - 1));
    expect(collapsed(s)).toEqual(["Better"]);
  });

  it("shows the text again when its heading is deleted or isn't one any more", () => {
    let s = collapse(stateOf(PLAN), "B");
    const b = getSections(s)!.sections.find((x) => x.text === "B")!;
    expect(collapsed(s.apply(s.tr.delete(b.pos, b.from)))).toEqual([]);
    s = s.apply(s.tr.setNodeMarkup(b.pos, schema.nodes.paragraph));
    expect(getSections(s)!.collapsed.size).toBe(0);
  });

  it("expands what the cursor lands in, and only that", () => {
    const s = collapse(stateOf(PLAN), "A", "B");
    const b = getSections(s)!.sections.find((x) => x.text === "B")!;
    const moved = s.apply(s.tr.setSelection(TextSelection.create(s.doc, b.from + 1)));
    expect(collapsed(moved)).toEqual(["A"]);
  });

  it("moves a cursor that would be hidden to the heading", () => {
    const start = stateOf(PLAN);
    const inA = start.apply(start.tr.setSelection(TextSelection.create(start.doc, findSections(PLAN)[1].from + 1)));
    const s = withCollapsed(inA, [sectionKeys(findSections(PLAN))[0]]);
    expect(collapsed(s)).toEqual(["A"]);
    expect(s.selection.$head.parent.textContent).toBe("A");
  });

  it("the tall cursor right of a picture at a section's end counts as in the section (b1)", () => {
    const doc = docOf(p("Plan"), h(2, "A"), p("a1"), img(), h(2, "B"), p("b1"));
    let picPos = -1;
    doc.forEach((n, pos) => {
      if (n.type.name === "image") picPos = pos;
    });
    const start = stateOf(doc);
    const beside = start.apply(start.tr.setSelection(SideCursor.at(doc, picPos, "right")));
    expect(beside.selection.head).toBe(findSections(doc)[0].to);
    // Folding A moves it out, to A's heading, as with the usual cursor.
    const s = withCollapsed(beside, [sectionKeys(findSections(doc))[0]]);
    expect(collapsed(s)).toEqual(["A"]);
    expect(s.selection).toBeInstanceOf(TextSelection);
    expect(s.selection.$head.parent.textContent).toBe("A");
    // And landing there while A is folded opens A.
    const back = s.apply(s.tr.setSelection(SideCursor.at(s.doc, picPos, "right")));
    expect(collapsed(back)).toEqual([]);
    // Its left side is in A just the same.
    const c = collapse(start, "A");
    expect(collapsed(c.apply(c.tr.setSelection(SideCursor.at(c.doc, picPos, "left"))))).toEqual([]);
  });

  it("the end of the note is the last heading when its section is collapsed", () => {
    const s = stateOf(PLAN);
    expect(visibleEnd(s)).toBe(s.doc.content.size - 1);
    const c = collapse(s, "B");
    expect(c.doc.resolve(visibleEnd(c)).parent.textContent).toBe("B");
  });
});
