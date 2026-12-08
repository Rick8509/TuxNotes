<script lang="ts">
  // An Excel or OpenDocument spreadsheet in the Files window (b26), view only: one sheet at a
  // time, with the sheets' names below to switch between them, as in a spreadsheet app.
  import type { Spreadsheet } from "../lib/types";
  import TableView from "./TableView.svelte";

  interface Props {
    book: Spreadsheet;
    /** The sheet shown (its index). */
    index: number;
    onpick: (index: number) => void;
  }
  let { book, index, onpick }: Props = $props();

  const sheet = $derived(book.sheets[Math.min(index, book.sheets.length - 1)]);
  const n = (count: number) => count.toLocaleString();
  /** A sheet too big to show in full says how much is shown. */
  const more = $derived.by(() => {
    if (!sheet?.cut) return undefined;
    const columns = Math.max(0, ...sheet.rows.map((r) => r.length));
    return `This sheet is too big to show in full: these are its first ${n(sheet.rows.length)} rows and ${n(columns)} columns (it has ${n(sheet.totalRows)} rows and ${n(sheet.totalColumns)} columns).`;
  });
</script>

<div class="sheet-view">
  {#if sheet}
    {#key `${book.id}:${index}`}
      <TableView rows={sheet.rows} letters empty="This sheet is empty." {more} />
    {/key}
    <div class="sheets" role="tablist" aria-label="Sheets">
      {#each book.sheets as s, i (i)}
        <button role="tab" aria-selected={s === sheet} class:on={s === sheet} onclick={() => onpick(i)}>{s.name}</button>
      {/each}
    </div>
  {:else}
    <p class="none">This spreadsheet has no sheets to show.</p>
  {/if}
</div>

<style>
  .sheet-view {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .sheets {
    flex: none;
    display: flex;
    gap: 2px;
    padding: 0 8px;
    overflow-x: auto;
    scrollbar-width: none;
    background: var(--bg-sidebar);
    border-top: 1px solid var(--separator);
  }
  .sheets button {
    flex: none;
    max-width: 200px;
    height: 28px;
    padding: 0 12px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12.5px;
    color: var(--text-secondary);
    border-radius: 0 0 7px 7px;
  }
  .sheets button:hover {
    background: var(--bg-hover);
    color: var(--text);
  }
  .sheets button.on {
    background: var(--bg-editor);
    color: var(--text);
    font-weight: 500;
    box-shadow: 0 1px 0 var(--separator), 1px 0 0 var(--separator), -1px 0 0 var(--separator);
  }
  .none {
    margin: auto;
    color: var(--text-secondary);
  }
</style>
