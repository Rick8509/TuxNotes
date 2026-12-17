// Highlighting whole rows and columns of a table in the Files window (b31), as in a
// spreadsheet app: a click on a row number (or a column's name) highlights it, Shift+click
// the ones in between, Ctrl+click one more (or one less); Ctrl+C copies them.

export type PickKind = "row" | "column";

/** The highlighted rows or columns (their indexes; rows counted from the first value row),
 *  and the one Shift+click counts from. */
export interface Pick {
  kind: PickKind;
  items: Set<number>;
  anchor: number;
}

const between = (a: number, b: number) => Array.from({ length: Math.abs(a - b) + 1 }, (_, k) => Math.min(a, b) + k);

/** A click on row (or column) `index`: alone, with Shift, with Ctrl, or both. Null when
 *  Ctrl+click took away the last one. */
export function pickClick(pick: Pick | null, kind: PickKind, index: number, { shift = false, ctrl = false } = {}): Pick | null {
  const same = pick?.kind === kind ? pick : null;
  if (shift && same) {
    const items = new Set(ctrl ? same.items : []);
    for (const k of between(same.anchor, index)) items.add(k);
    return { kind, items, anchor: same.anchor };
  }
  if (ctrl) {
    const items = new Set(same?.items ?? []);
    if (items.has(index)) items.delete(index);
    else items.add(index);
    return items.size ? { kind, items, anchor: index } : null;
  }
  return { kind, items: new Set([index]), anchor: index };
}

/** Dragging from `anchor` to `index` over the row numbers (or column names): those and the
 *  ones in between, added to `base` (what was highlighted before, when Ctrl was held). */
export function pickDrag(kind: PickKind, base: Set<number>, anchor: number, index: number): Pick {
  const items = new Set(base);
  for (const k of between(anchor, index)) items.add(k);
  return { kind, items, anchor };
}

/** "Copy Row", "Copy 3 Rows", "Copy Column" … */
export function copyLabel(pick: Pick): string {
  const n = pick.items.size;
  const what = pick.kind === "row" ? "Row" : "Column";
  return n === 1 ? `Copy ${what}` : `Copy ${n.toLocaleString()} ${what}s`;
}

/** A value for tab-separated text: in quotes (with doubled quotes) when it holds a tab, a
 *  line break or a quote, as spreadsheet apps copy them. */
const tsvValue = (v: string) => (/[\t\n\r"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Lines of values as tab-separated text, as spreadsheet apps put copied cells on the
 *  clipboard: they paste as rows and columns into a spreadsheet, and as plain lines elsewhere. */
export const toTsv = (lines: string[][]) => lines.map((l) => l.map(tsvValue).join("\t")).join("\n");

/**
 * The highlighted rows or columns as tab-separated text. `rows` are the table's rows, the
 * values starting at `start` (after the column names, if any); `names` are the column names
 * to put above copied columns (none for a spreadsheet's A, B, C).
 */
export function pickedText(pick: Pick, rows: string[][], start: number, columnCount: number, names: string[] | null): string {
  const sorted = [...pick.items].sort((a, b) => a - b);
  if (pick.kind === "row") {
    return toTsv(sorted.filter((r) => start + r < rows.length).map((r) => Array.from({ length: columnCount }, (_, c) => rows[start + r][c] ?? "")));
  }
  const columns = sorted.filter((c) => c < columnCount);
  if (!columns.length) return "";
  const lines = rows.slice(start).map((row) => columns.map((c) => row[c] ?? ""));
  return toTsv(names ? [columns.map((c) => names[c] ?? ""), ...lines] : lines);
}
