<script lang="ts">
  // A table of values (CSV and TSV files, spreadsheets; b26), view only. Only the rows on
  // screen are drawn, so big files open and scroll quickly. The column names and the row
  // numbers stay in view while scrolling.
  // Web and email addresses in it are links (b30): a click shows a small box with the full
  // address, Open and Copy; Ctrl+click (or a middle-click) opens it; a right-click on a value
  // copies it, or the link.
  // A click on a row number highlights the row, a click on a column's name the column (b31);
  // Shift+click, Ctrl+click and dragging highlight more, Ctrl+C copies them (tab-separated).
  import { onMount, tick } from "svelte";
  import { CircleAlert, X } from "@lucide/svelte";
  import { api, errorText, isTauri } from "../lib/api";
  import { displayUrl, isOpenableUrl } from "../lib/links";
  import ContextMenu, { type MenuItem } from "../lib/components/ContextMenu.svelte";
  import { cellPieces, copyableAddress, isEmailLink, type Piece } from "./cellLinks";
  import { columnCount, columnName, columnWidths, type Measure } from "./table";
  import { copyLabel, pickClick, pickDrag, pickedText, type Pick, type PickKind } from "./tablePick";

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
  /** A value that is just a link shows in full in the link's box instead (the hover text
   *  would cover the box); no hover text either while a box is open. */
  const isOneLink = (pieces: Piece[] | null) => pieces?.length === 1 && !!pieces[0].href;

  /** A link that couldn't be opened, or a value that couldn't be copied. */
  let notice = $state<string | null>(null);
  /** The box under a clicked link; `above` when there's no room under it. */
  let bubble = $state<{ href: string; left: number; top: number; bottom: number; above: boolean } | null>(null);
  let bubbleBox = $state<HTMLDivElement>();
  let copied = $state(false);
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;
  let menu = $state<{ x: number; y: number; items: MenuItem[] } | null>(null);

  function openLink(href: string) {
    bubble = null;
    if (!isOpenableUrl(href)) return;
    if (isTauri) api.openLink(href).catch((e) => (notice = `Couldn't open the link: ${errorText(e)}`));
    else window.open(href, "_blank", "noopener");
  }

  async function copy(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      notice = `Couldn't copy: ${errorText(e)}`;
      return false;
    }
  }

  async function copyFromBubble(href: string) {
    if (!(await copy(copyableAddress(href)))) return;
    copied = true;
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => (copied = false), 1500);
  }

  const linkAt = (target: EventTarget | null) => (target as Element | null)?.closest?.("a.link") as HTMLAnchorElement | null;

  async function showBubble(link: HTMLAnchorElement) {
    const r = link.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    copied = false;
    bubble = { href: link.getAttribute("href") ?? "", left: Math.max(r.left, view.left + 4), top: r.bottom + 4, bottom: r.top - 4, above: false };
    await tick();
    if (!bubble || !bubbleBox) return;
    // Inside the window: moved left at the right edge, above the link at the bottom.
    const box = bubbleBox.getBoundingClientRect();
    bubble.left = Math.max(4, Math.min(bubble.left, window.innerWidth - box.width - 6));
    bubble.above = bubble.top + box.height > window.innerHeight - 6;
  }

  /** A click on a link shows the box (unless text was being selected); Ctrl+click opens it. */
  function onclick(e: MouseEvent) {
    const link = linkAt(e.target);
    if (!link) return;
    // Links aren't followed by the web view (Tauri's opener would open them on any click).
    e.preventDefault();
    // The table keeps the keyboard (a clicked link would take it).
    scroller.focus({ preventScroll: true });
    if (e.ctrlKey || e.metaKey) return openLink(link.getAttribute("href") ?? "");
    if (window.getSelection()?.toString()) return;
    void showBubble(link);
  }

  /** A middle-click on a link opens it. */
  function onauxclick(e: MouseEvent) {
    const link = linkAt(e.target);
    if (!link) return;
    e.preventDefault();
    if (e.button === 1) openLink(link.getAttribute("href") ?? "");
  }

  /** A click elsewhere closes the box (a click on a link opens it again, there). */
  function onWindowMousedown(e: MouseEvent) {
    if (bubble && !bubbleBox?.contains(e.target as Node)) bubble = null;
    // No scrolling by dragging with the middle button over a link (it opens the link).
    if (e.button === 1 && linkAt(e.target)) e.preventDefault();
  }

  function onWindowKeydown(e: KeyboardEvent) {
    if (bubble && e.key === "Escape") {
      e.preventDefault();
      bubble = null;
    }
  }

  /** The highlighted rows or columns (b31). */
  let pick = $state.raw<Pick | null>(null);
  /** Dragging over the row numbers (or column names): from where, and what was highlighted
   *  before (kept with Ctrl). */
  let drag: { kind: PickKind; base: Set<number>; anchor: number } | null = null;

  // Other rows (the file was edited as text): nothing highlighted.
  $effect(() => {
    void rows;
    pick = null;
  });

  /** The row number or column name under the mouse: which row or column it is. */
  function pickTarget(target: EventTarget | null): { kind: PickKind; index: number } | null {
    const el = target as Element | null;
    const num = el?.closest?.(".row:not(.head) > .num");
    if (num) return { kind: "row", index: Number(num.closest<HTMLElement>(".row")!.dataset.row) };
    const name = el?.closest?.(".head > .cell");
    if (name) return { kind: "column", index: Number((name as HTMLElement).dataset.col) };
    return null;
  }

  /** Which row and column a value is in. */
  function cellPlace(cell: Element): { row: number; column: number } {
    const row = cell.closest<HTMLElement>(".row")!;
    return { row: Number(row.dataset.row), column: [...row.children].indexOf(cell) - 1 };
  }

  const isPicked = (kind: PickKind, index: number) => pick?.kind === kind && pick.items.has(index);

  function copyPicked() {
    if (pick) void copy(pickedText(pick, rows, start, columns.length, named ? head : null));
  }

  /** A click on a row number or a column's name highlights it (with Shift or Ctrl, more of
   *  them); a click anywhere else in the table ends the highlight. */
  function onmousedown(e: MouseEvent) {
    // (A click on the scroll bars is on the table itself: the highlight stays.)
    if (e.button !== 0 || e.target === scroller) return;
    const at = pickTarget(e.target);
    if (!at) {
      pick = null;
      return;
    }
    // Not selecting their text; the table keeps the keyboard (for Ctrl+C).
    e.preventDefault();
    scroller.focus({ preventScroll: true });
    window.getSelection()?.removeAllRanges();
    const ctrl = e.ctrlKey || e.metaKey;
    const before = pick?.kind === at.kind ? pick.items : new Set<number>();
    pick = pickClick(pick, at.kind, at.index, { shift: e.shiftKey, ctrl });
    drag = pick && !e.shiftKey ? { kind: at.kind, base: ctrl ? new Set(before) : new Set(), anchor: at.index } : null;
  }

  /** Dragging down the row numbers (or along the column names) highlights the ones passed. */
  function onmouseover(e: MouseEvent) {
    if (!drag) return;
    const el = e.target as Element | null;
    let index: number;
    if (drag.kind === "row") {
      const row = el?.closest?.<HTMLElement>(".row:not(.head)");
      if (!row) return;
      index = Number(row.dataset.row);
    } else {
      const cell = el?.closest?.(".cell");
      if (!cell) return;
      index = cell.closest(".head") ? Number((cell as HTMLElement).dataset.col) : cellPlace(cell).column;
    }
    if (Number.isFinite(index) && index >= 0) pick = pickDrag(drag.kind, drag.base, drag.anchor, index);
  }

  /** Ctrl+C copies the highlighted rows or columns; Escape ends the highlight. */
  function onkeydown(e: KeyboardEvent) {
    if (!pick) return;
    if (e.key === "Escape" && !bubble && !menu) {
      e.preventDefault();
      pick = null;
    } else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "c") {
      e.preventDefault();
      copyPicked();
    }
  }

  /** The table's own menu: copy the value (or the selected text), or open or copy a link;
   *  on a row number or a column's name, copy the highlighted rows or columns. */
  function oncontextmenu(e: MouseEvent) {
    e.preventDefault();
    bubble = null;
    const at = pickTarget(e.target);
    if (at) {
      // As in a spreadsheet: a right-click outside the highlight highlights that one.
      if (!isPicked(at.kind, at.index)) pick = { kind: at.kind, items: new Set([at.index]), anchor: at.index };
      window.getSelection()?.removeAllRanges();
      const items: MenuItem[] = [{ label: copyLabel(pick!), action: copyPicked }];
      const name = at.kind === "column" && named ? (head?.[at.index] ?? "") : "";
      if (name) items.push({ label: "Copy Column Name", action: () => void copy(name) });
      menu = { x: e.clientX, y: e.clientY, items };
      return;
    }
    const cell = (e.target as Element | null)?.closest?.(".cell");
    if (!cell) return;
    const place = cellPlace(cell);
    const inPick = isPicked("row", place.row) || isPicked("column", place.column);
    if (!inPick) pick = null;
    const items: MenuItem[] = [];
    const href = linkAt(e.target)?.getAttribute("href");
    if (href) {
      const email = isEmailLink(href);
      items.push(
        { label: email ? "Write Email" : "Open Link", action: () => openLink(href) },
        { label: email ? "Copy Email Address" : "Copy Link", action: () => void copy(copyableAddress(href)) },
        { kind: "separator" },
      );
    }
    // Text selected in (or across) this value.
    const selection = window.getSelection();
    const selected = selection?.containsNode(cell, true) ? selection.toString() : "";
    if (selected) items.push({ label: "Copy", action: () => void copy(selected) });
    if (inPick && pick) items.push({ label: copyLabel(pick), action: copyPicked });
    const value = cell.textContent ?? "";
    if (value) items.push({ label: "Copy Cell", action: () => void copy(value) });
    if (items.length) menu = { x: e.clientX, y: e.clientY, items };
  }

  onMount(() => {
    scroller.focus({ preventScroll: true });
    if (!fontsReady && document.fonts) {
      Promise.all(fonts.map((f) => document.fonts.load(f)))
        .then(() => (fontsReady = true))
        .catch(() => {});
    }
  });
</script>

<svelte:window
  onmousedown={onWindowMousedown}
  onmouseup={() => (drag = null)}
  onkeydown={onWindowKeydown}
  onblur={() => {
    bubble = null;
    drag = null;
  }}
  onresize={() => (bubble = null)}
/>

{#if notice}
  <div class="table-notice" role="alert">
    <CircleAlert size={15} />
    <span>{notice}</span>
    <button aria-label="Dismiss" onclick={() => (notice = null)}><X size={14} /></button>
  </div>
{/if}
<!-- svelte-ignore a11y_no_noninteractive_tabindex: the table scrolls with the keyboard -->
<!-- Links are opened, and rows and columns highlighted, with the mouse; Ctrl+C copies them. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions, a11y_mouse_events_have_key_events -->
<div
  class="table-scroll"
  bind:this={scroller}
  bind:clientHeight={height}
  onscroll={() => {
    top = scroller.scrollTop;
    bubble = null;
  }}
  {onclick}
  {onauxclick}
  {oncontextmenu}
  {onmousedown}
  {onmouseover}
  {onkeydown}
  tabindex="0"
  role="region"
  aria-label="Table"
>
  {#if !rows.length}
    <p class="note">{empty}</p>
  {:else}
    <div class="grid" role="table" aria-rowcount={total} style:--cols={template}>
      {#if head}
        <div class="row head" class:letters role="row">
          <span class="num" role="presentation"></span>
          {#each columns as c (c)}
            <span class="cell" class:picked={isPicked("column", c)} role="columnheader" data-col={c} title={hover(head[c])}>{head[c] ?? ""}</span>
          {/each}
        </div>
      {/if}
      <div style:height="{first * ROW}px"></div>
      {#each visible as row, i (first + i)}
        <div class="row" class:picked={isPicked("row", first + i)} role="row" data-row={first + i}>
          <span class="num" role="rowheader">{first + i + 1}</span>
          {#each columns as c (c)}
            {@const value = row[c] ?? ""}
            {@const pieces = cellPieces(value)}
            <!-- On one line: the cell's text is exactly the value. -->
            <span class="cell" class:number={isNumber(value)} class:picked={isPicked("column", c)} role="cell" title={bubble || isOneLink(pieces) ? undefined : hover(value)}>{#if pieces}{#each pieces as piece, k (k)}{#if piece.href}<a class="link" href={piece.href} tabindex="-1" draggable="false">{piece.text}</a>{:else}{piece.text}{/if}{/each}{:else}{value}{/if}</span>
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

{#if bubble}
  <!-- The box keeps the keyboard in the table (arrow keys still scroll it). -->
  <div
    class="link-bubble"
    role="toolbar"
    aria-label="Link"
    tabindex="-1"
    bind:this={bubbleBox}
    style:left="{bubble.left}px"
    style:top={bubble.above ? null : `${bubble.top}px`}
    style:bottom={bubble.above ? `${window.innerHeight - bubble.bottom}px` : null}
    onmousedown={(e) => e.preventDefault()}
  >
    <button class="url" title={copyableAddress(bubble.href)} onclick={() => bubble && openLink(bubble.href)}>{displayUrl(bubble.href)}</button>
    <span class="sep"></span>
    <button onclick={() => bubble && openLink(bubble.href)}>Open</button>
    <button onclick={() => bubble && void copyFromBubble(bubble.href)}>{copied ? "Copied" : "Copy"}</button>
  </div>
{/if}
{#if menu}
  <!-- Afterwards the table has the keyboard again (Ctrl+C, arrow keys). -->
  <ContextMenu
    x={menu.x}
    y={menu.y}
    items={menu.items}
    onclose={() => {
      menu = null;
      scroller.focus({ preventScroll: true });
    }}
  />
{/if}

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
  /* Row numbers and column names highlight their row or column (b31): they show it on hover.
     The row numbers stay opaque, as they cover the values when scrolling sideways. */
  .row:not(.head) .num,
  .head .cell {
    cursor: default;
  }
  .row:not(.head) .num:hover,
  .head .cell:hover {
    background: linear-gradient(var(--bg-hover), var(--bg-hover)), var(--bg-sidebar);
  }
  /* A highlighted row or column, as in a spreadsheet app. */
  .row.picked .cell,
  .cell.picked {
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }
  .row.picked .num,
  .head .cell.picked,
  .row.picked .num:hover,
  .head .cell.picked:hover {
    color: var(--text);
    font-weight: 600;
    background: color-mix(in srgb, var(--accent) 40%, var(--bg-sidebar));
  }
  /* Links look as in notes. A click shows their box, so they show the pointing hand. */
  .link {
    color: var(--accent-strong);
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, var(--accent-strong) 45%, transparent);
    text-underline-offset: 2px;
    cursor: pointer;
    -webkit-user-drag: none;
  }
  .link:hover {
    text-decoration-color: currentColor;
  }
  /* As the link box in notes (Editor.svelte). */
  .link-bubble {
    position: fixed;
    z-index: 25;
    display: flex;
    align-items: center;
    gap: 2px;
    max-width: min(520px, calc(100vw - 12px));
    padding: 4px;
    border: 1px solid var(--popover-border);
    border-radius: var(--radius-md);
    background: var(--bg-popover);
    box-shadow: var(--shadow-popover);
    font-size: 12px;
    user-select: none;
    cursor: default;
  }
  .link-bubble button {
    padding: 4px 8px;
    border-radius: 5px;
    font-weight: 600;
    white-space: nowrap;
  }
  .link-bubble button:hover {
    background: var(--bg-hover);
  }
  .link-bubble .url {
    min-width: 0;
    cursor: pointer;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--accent-strong);
    font-weight: 500;
  }
  .link-bubble .sep {
    flex: none;
    width: 1px;
    height: 16px;
    margin: 0 2px;
    background: var(--separator-strong);
  }
  /* As in a Word document (WordView.svelte). */
  .table-notice {
    flex: none;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 14px;
    font-size: 13px;
    background: color-mix(in srgb, var(--danger) 12%, var(--bg-editor));
    border-bottom: 1px solid var(--separator);
  }
  .table-notice span {
    flex: 1;
  }
  .table-notice button {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 5px;
  }
  .note {
    margin: 12px 16px;
    font-size: 12px;
    color: var(--text-tertiary);
  }
</style>
