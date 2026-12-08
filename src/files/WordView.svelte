<script lang="ts">
  // A Word document in the Files window (b26), view only: its text, headings, lists, tables,
  // pictures and links as a page, like a note (word.ts converts and cleans it). A click on a
  // link opens it in the web browser, or goes to the place it points to in the document.
  import { onMount } from "svelte";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { CircleAlert, X } from "@lucide/svelte";
  import { errorText, isTauri } from "../lib/api";
  import { isOpenableUrl } from "../lib/links";

  interface Props {
    /** The document as cleaned HTML (word.ts). */
    html: string;
  }
  let { html }: Props = $props();

  let scroller: HTMLDivElement;
  /** A link that couldn't be opened. */
  let notice = $state<string | null>(null);

  function onclick(e: MouseEvent) {
    const link = (e.target as Element | null)?.closest?.("a");
    if (!link) return;
    e.preventDefault();
    const href = link.getAttribute("href") ?? "";
    if (href.startsWith("#")) {
      scroller.querySelector(`[id="${CSS.escape(href.slice(1))}"]`)?.scrollIntoView({ block: "start" });
    } else if (isOpenableUrl(href)) {
      if (isTauri) openUrl(href).catch((err) => (notice = `Couldn't open the link: ${errorText(err)}`));
      else window.open(href, "_blank", "noopener");
    }
  }

  onMount(() => scroller.focus({ preventScroll: true }));
</script>

{#if notice}
  <div class="doc-notice" role="alert">
    <CircleAlert size={15} />
    <span>{notice}</span>
    <button aria-label="Dismiss" onclick={() => (notice = null)}><X size={14} /></button>
  </div>
{/if}
<!-- svelte-ignore a11y_no_noninteractive_tabindex: the page scrolls with the keyboard -->
<div class="doc-scroll" bind:this={scroller} tabindex="0" role="region" aria-label="Document">
  <div class="doc-page note-page">
    <!-- Links are ordinary links (Enter on one is a click). -->
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <article class="prose" {onclick}>
      <!-- Cleaned in word.ts: plain formatting only. -->
      {@html html}
    </article>
  </div>
</div>

<style>
  .doc-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    outline: none;
  }
  .doc-page {
    --editor-font-size: 15px;
    max-width: 780px;
    margin: 0 auto;
    padding: 28px 32px 30vh;
  }
  .doc-page :global(.prose) {
    min-height: 0;
    user-select: text;
  }
  .doc-page :global(img) {
    max-width: 100%;
    height: auto;
  }
  .doc-page :global(a[href]) {
    cursor: pointer;
  }
  .doc-page :global(.doc-picture-missing) {
    display: inline-block;
    padding: 1px 8px;
    border-radius: var(--radius-sm);
    background: var(--bg-input);
    color: var(--text-secondary);
    font-size: 0.85em;
  }
  .doc-notice {
    flex: none;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 14px;
    font-size: 13px;
    background: color-mix(in srgb, var(--danger) 12%, var(--bg-editor));
    border-bottom: 1px solid var(--separator);
  }
  .doc-notice span {
    flex: 1;
  }
  .doc-notice button {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 5px;
  }
</style>
