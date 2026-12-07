<script lang="ts">
  // A Markdown file as a formatted page you can edit, like a note. Changes go back into the
  // file's text block by block (markdownBlocks.ts): untouched parts stay exactly as written.
  import { onMount } from "svelte";
  import { Editor } from "@tiptap/core";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { api, errorText, isTauri } from "../lib/api";
  import { contentExtensions } from "../lib/editor/content";
  import { SpellRecheck, recheckSpelling } from "../lib/editor/spellRecheck";
  import { isOpenableUrl, linkClick } from "../lib/links";
  import { prefs } from "../lib/stores/prefs.svelte";
  import { parseMarkdownPage, serializeMarkdownPage, type MarkdownPage } from "./markdownBlocks";

  interface Props {
    /** The file's id (pictures in it are loaded by the file's id). */
    fileId: string;
    /** The file's Markdown when the page opened. */
    text: string;
    readOnly: boolean;
    /** The page was edited: the file's new Markdown. */
    onchange: (markdown: string) => void;
    /** A link couldn't be opened. */
    onerror?: (message: string) => void;
  }
  let { fileId, text, readOnly, onchange, onerror }: Props = $props();

  /** Ctrl+click (or middle-click) a link: open it in the web browser. */
  function openInBrowser(href: string) {
    if (!isOpenableUrl(href)) return;
    if (isTauri) openUrl(href).catch((e) => onerror?.(`Couldn't open the link: ${errorText(e)}`));
    else window.open(href, "_blank", "noopener");
  }

  let element: HTMLDivElement;
  let editor: Editor | null = null;
  let page: MarkdownPage | null = $state(null);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function push() {
    timer = undefined;
    if (editor && page) onchange(serializeMarkdownPage(page, editor.getJSON().content ?? []));
  }

  /** Hand over edits still waiting (before saving or switching views). */
  export function flush() {
    if (timer) {
      clearTimeout(timer);
      push();
    }
  }

  onMount(() => {
    page = parseMarkdownPage(text);
    editor = new Editor({
      element,
      extensions: [
        ...contentExtensions({ markdownFile: true, pictureUrl: (src) => api.markdownPictureUrl(fileId, src) }),
        // Underlines for mistakes already in the file (b14).
        SpellRecheck.configure({ enabled: () => prefs.spellCheck }),
      ],
      content: page.doc,
      editable: !readOnly,
      editorProps: {
        attributes: {
          class: "prose",
          spellcheck: String(prefs.spellCheck),
          "aria-label": "Formatted Markdown",
        },
        handleDOMEvents: {
          click: (_view, event) => linkClick(event, openInBrowser),
          auxclick: (_view, event) => linkClick(event, openInBrowser),
        },
      },
      onUpdate: () => {
        clearTimeout(timer);
        timer = setTimeout(push, 150);
      },
    });
    if (!readOnly) editor.commands.focus("start");
    recheckSpelling(editor.view);
    return () => {
      flush();
      editor?.destroy();
      editor = null;
    };
  });

  // Settings → Spelling, changed while the page is open: follow it, and check the page's text
  // when it's turned on (b14).
  $effect(() => {
    const on = prefs.spellCheck;
    void JSON.stringify(prefs.spellLanguages);
    if (!editor) return;
    editor.view.dom.setAttribute("spellcheck", String(on));
    if (on) recheckSpelling(editor.view);
  });
</script>

<div class="md-scroll">
  <div class="md-page note-page">
    {#if page?.frontMatter}
      <details class="front-matter">
        <summary>Front matter <span>(kept as it is; edit it in the Markdown view)</span></summary>
        <pre>{page.frontMatter.trim()}</pre>
      </details>
    {/if}
    <div bind:this={element}></div>
  </div>
</div>

<style>
  .md-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
  .md-page {
    --editor-font-size: 15px;
    max-width: 780px;
    margin: 0 auto;
    padding: 28px 32px 40vh;
  }
  .front-matter {
    margin: 0 0 18px;
    padding: 8px 12px;
    border-radius: var(--radius-md);
    background: var(--bg-input);
    font-size: 12.5px;
    color: var(--text-secondary);
  }
  .front-matter summary {
    cursor: default;
    font-weight: 600;
  }
  .front-matter summary span {
    font-weight: 400;
  }
  .front-matter pre {
    margin: 8px 0 0;
    font-family: var(--font-mono);
    white-space: pre-wrap;
  }
</style>
