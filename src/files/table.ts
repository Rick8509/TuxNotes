// CSV and TSV files as a table in the Files window (b26): reading the rows, and guessing
// what separates the values.

/** Files shown as a table (they can also be shown as text). */
export const isTableFile = (name: string) => /\.(csv|tsv|tab)$/i.test(name);

/** Excel and OpenDocument spreadsheets, shown as tables (view only). */
export const isSpreadsheetFile = (name: string) => /\.(xlsx|xlsm|xlsb|xls|ods)$/i.test(name);

/** A spreadsheet column's name: A … Z, AA … AZ, BA … */
export function columnName(index: number): string {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

/** What separates the values, with its name for the status bar. */
export const SEPARATORS: Record<string, string> = {
  ",": "Comma-separated",
  ";": "Semicolon-separated",
  "\t": "Tab-separated",
  "|": "Bar-separated",
};

/**
 * What separates the values in `text`. TSV files use tabs; otherwise the character that
 * splits the first lines into the same number of values (spreadsheets in many countries
 * write ";" because "," is their decimal comma). Commas when unsure.
 */
export function guessSeparator(name: string, text: string): string {
  if (/\.(tsv|tab)$/i.test(name)) return "\t";
  const lines = text
    .slice(0, 64 * 1024)
    // Quoted values may hold any of them.
    .replace(/"(?:[^"]|"")*"/g, "")
    .split(/\r\n|\n|\r/)
    .filter((l) => l.trim())
    .slice(0, 20);
  let best = ",";
  let bestScore = 0;
  for (const sep of Object.keys(SEPARATORS)) {
    const counts = lines.map((l) => l.split(sep).length - 1);
    if (!counts.length || counts[0] === 0) continue;
    // Lines that agree with the first one, then how many values they have.
    const score = counts.filter((c) => c === counts[0]).length * 1000 + counts[0];
    if (score > bestScore) {
      best = sep;
      bestScore = score;
    }
  }
  return best;
}

/**
 * The rows of a CSV/TSV text (RFC 4180): values in quotes may hold the separator, line
 * breaks and doubled quotes (""). Rows can have different lengths. A line break at the very
 * end doesn't make an empty row.
 */
export function parseDelimited(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  const n = text.length;
  const ends = (k: number) => k >= n || text[k] === sep || text[k] === "\n" || text[k] === "\r";
  let i = 0;
  while (i < n) {
    let value = "";
    if (text[i] === '"') {
      let j = i + 1;
      for (;;) {
        const q = text.indexOf('"', j);
        if (q < 0) {
          value += text.slice(j);
          j = n;
          break;
        }
        value += text.slice(j, q);
        if (text[q + 1] === '"') {
          value += '"';
          j = q + 2;
        } else {
          j = q + 1;
          break;
        }
      }
      // Anything between the closing quote and the separator stays (as spreadsheets do).
      let k = j;
      while (!ends(k)) k++;
      value += text.slice(j, k);
      i = k;
    } else {
      let k = i;
      while (!ends(k)) k++;
      value = text.slice(i, k);
      i = k;
    }
    row.push(value);
    if (i >= n) break;
    if (text[i] === sep) {
      i++;
      // A separator at the very end: one more (empty) value.
      if (i >= n) row.push("");
      continue;
    }
    if (text[i] === "\r" && text[i + 1] === "\n") i++;
    i++;
    rows.push(row);
    row = [];
  }
  if (row.length) rows.push(row);
  return rows;
}

/** How wide a text is drawn (px); `bold` for the column names. */
export type Measure = (text: string, bold: boolean) => number;
/** A rough guess, where texts can't be measured. */
const guessWidth: Measure = (text, bold) => text.length * (bold ? 8.4 : 7.6);

/** Column widths (px) that fit the values in the first rows (the first one in bold when
 *  it holds the column names), within limits. */
export function columnWidths(rows: string[][], columns: number, { measure = guessWidth, header = true, sample = 300 } = {}): number[] {
  const widest = new Array<number>(columns).fill(0);
  rows.slice(0, sample).forEach((row, r) => {
    for (let c = 0; c < Math.min(row.length, columns); c++) {
      if (!row[c]) continue;
      // The longest line of a value with line breaks.
      for (const line of row[c].split("\n")) {
        const width = measure(line, header && r === 0);
        if (width > widest[c]) widest[c] = width;
      }
    }
  });
  // Room for the padding and the border, and a little air.
  return widest.map((w) => Math.round(Math.min(360, Math.max(64, w + 24))));
}

/** The number of columns: the longest row's length. */
export function columnCount(rows: string[][]): number {
  let max = 0;
  for (const row of rows) if (row.length > max) max = row.length;
  return max;
}
