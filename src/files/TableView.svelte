<script lang="ts">
  // A table of values (CSV and TSV files, spreadsheets; b26), view only. Only the rows on
  // screen are drawn, so big files open and scroll quickly. The column names and the row
  // numbers stay in view while scrolling.
  import { onMount } from "svelte";
  import { columnCount, columnName, columnWidths, type Measure } from "./table";

  interface Props {
    rows: string[][];
    /** The first row holds the column names (CSV). */
    header?: boolean;
    /** The columns are named A, B, C … and every row is a row (spreadsheets). */
    letters?: boolean;
    /** Shown when there are no rows. */
    empty?: string;
    /** A note under the last row. */
    more?: string;
  }
  let { rows, header = true, letters = false, empty = "This file is empty.", more }: Props = $props();

  /** Height of a row (px); matches the CSS. */
  const ROW = 26;
  /** Rows drawn above and below the screen, so fast scrolling doesn't show gaps. */
  const EXTRA = 12;
  /** More rows than this make the page too tall for the engine. */
  const MAX_ROWS = 500_000;

  let scroller: HTMLDivElement;
  let top = $state(0);
  let height = $state(0);

  /** Text widths in the table's font (as in the CSS below), for the column widths. The
   *  table's digits are all equally wide (so numbers line up): they're measured as zeros. */
  const canvas = document.createElement("canvas").getContext("2d");
  const fontFamily = getComputedStyle(document.body).fontFamily;
  const fonts = [`400 13px ${fontFamily}`, `600 13px ${fontFamily}`];
  /** The app's font loads the first time it's used; until then texts measure narrower, so
   *  they're measured again once it's there. */
  let fontsReady = $state(fonts.every((f) => document.fonts?.check(f) ?? true));
  let font = "";
  const measure: Measure = (text, bold) => {
    if (!canvas) return text.length * (bold ? 8.4 : 7.6);
    const wanted = `${bold ? 600 : 400} 13px ${fontFamily}`;
    if (font !== wanted) canvas.font = font = wanted;
    return canvas.measureText(text.replace(/[0-9]/g, "0")).width * 1.03;
  };

  const columns = $derived(Array.from({ length: columnCount(rows) }, (_, i) => i));
  const named = $derived(header && !letters);
  const head = $derived(letters ? columns.map(columnName) : named && rows.length ? rows[0] : null);
  const start = $derived(named && rows.length ? 1 : 0);
  const total = $derived(rows.length - start);
  const shown = $derived(Math.min(total, MAX_ROWS));
  const numberWidth = $derived(Math.max(40, String(shown).length * 8 + 20));
  const template = $derived.by(() => {
    void fontsReady;
    return `${numberWidth}px ${columnWidths(rows, columns.length, { measure, header: named }).map((w) => `${w}px`).join(" ")}`;
  });
  const first = $derived(Math.max(0, Math.floor(top / ROW) - EXTRA));
  const last = $derived(Math.min(shown, Math.ceil((top + height) / ROW) + EXTRA));
  const visible = $derived(rows.slice(start + first, start + last));

  /** Numbers (amounts, percentages) line up on the right, as in a spreadsheet. */
  const isNumber = (v: string) => /^\s*[-+(]?[$€£¥₹]?\s?\d[\d,.\s]*%?\)?\s*$/.test(v);
  /** Long values and ones with line breaks show in full on hover. */
  const hover = (v: string | undefined) => (v && (v.length > 40 || v.includes("\n")) ? v : undefined);

  onMount(() => {
    scroller.focus({ preventScroll: true });
    if (!fontsReady && document.fonts) {
      Promise.all(fonts.map((f) => document.fonts.load(f)))
        .then(() => (fontsReady = true))
        .catch(() => {});
    }
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex: the table scrolls with the keyboard -->
<div class="table-scroll" bind:this={scroller} bind:clientHeight={height} onscroll={() => (top = scroller.scrollTop)} tabindex="0" role="region" aria-label="Table">
  {#if !rows.length}
    <p class="note">{empty}</p>
  {:else}
    <div class="grid" role="table" aria-rowcount={total} style:--cols={template}>
      {#if head}
        <div class="row head" class:letters role="row">
          <span class="num" role="presentation"></span>
          {#each columns as c (c)}
            <span class="cell" role="columnheader" title={hover(head[c])}>{head[c] ?? ""}</span>
          {/each}
        </div>
      {/if}
      <div style:height="{first * ROW}px"></div>
      {#each visible as row, i (first + i)}
        <div class="row" role="row">
          <span class="num" role="rowheader">{first + i + 1}</span>
          {#each columns as c (c)}
            {@const value = row[c] ?? ""}
            <span class="cell" class:number={isNumber(value)} role="cell" title={hover(value)}>{value}</span>
          {/each}
        </div>
      {/each}
      <div style:height="{(shown - last) * ROW}px"></div>
    </div>
    {#if shown < total}
      <p class="note">Showing the first {shown.toLocaleString()} of {total.toLocaleString()} rows.{letters ? "" : " Switch to Text to see them all."}</p>
    {/if}
    {#if more}
      <p class="note">{more}</p>
    {/if}
  {/if}
</div>

<style>
  .table-scroll {
    flex: 1;
    min-height: 0;
    overflow: auto;
    outline: none;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }
  .grid {
    width: max-content;
    min-width: 100%;
  }
  .row {
    display: grid;
    grid-template-columns: var(--cols);
    height: 26px;
  }
  .cell,
  .num {
    box-sizing: border-box;
    height: 26px;
    padding: 0 8px;
    line-height: 25px;
    border-right: 1px solid var(--separator);
    border-bottom: 1px solid var(--separator);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    user-select: text;
  }
  .cell.number {
    text-align: right;
  }
  /* The row numbers stay on the left, the column names at the top. */
  .num {
    position: sticky;
    left: 0;
    z-index: 1;
    text-align: right;
    color: var(--text-tertiary);
    font-size: 11.5px;
    background: var(--bg-sidebar);
    user-select: none;
  }
  .head {
    position: sticky;
    top: 0;
    z-index: 2;
  }
  .head .cell {
    font-weight: 600;
    background: var(--bg-sidebar);
  }
  /* A, B, C … as in a spreadsheet. */
  .head.letters .cell {
    text-align: center;
    font-weight: 500;
    color: var(--text-secondary);
  }
  .note {
    margin: 12px 16px;
    font-size: 12px;
    color: var(--text-tertiary);
  }
</style>
