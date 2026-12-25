// The note content model: every node and mark a note can contain. Shared by the
// editor and the Markdown converter so both always agree.

import { Node, mergeAttributes } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Link } from "@tiptap/extension-link";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { FileNode, ImageNode } from "./attachmentNodes";
import { CodeBlock } from "./codeBlock";

/**
 * The note document. `firstLine` records how a note's first line looks, chosen by
 * "New notes start with" when the note was created: "heading" or "body". No value means
 * a title (the default, and every note from before this setting was per note).
 */
const NoteDocument = Node.create({
  name: "doc",
  topNode: true,
  content: "block+",
  addAttributes() {
    return { firstLine: { default: null, rendered: false } };
  },
  renderMarkdown: (node, h) => (node.content ? h.renderChildren(node.content, "\n\n") : ""),
});

/**
 * Links. Text typed right after a link isn't part of it, as in Google Docs, Word and Apple's
 * apps (b29): the editor's own link grows with what's typed after it while "web addresses
 * become links" is on. Web addresses still become links when the space after them is typed.
 */
const NoteLink = Link.extend({ inclusive: () => false });

/** Where a Markdown file's picture loads from (`src` as written in the file), or null. */
export type PictureUrl = (src: string) => Promise<string | null>;

/** A picture's web address (http or https), or null for a picture on this computer. */
export const webPictureAddress = (src: string): string | null => (/^https?:\/\/\S+$/i.test(src.trim()) ? src.trim() : null);

/** The web address of the web picture chip at (or around) `target`, or null. */
export const webPictureAt = (target: EventTarget | null): string | null =>
  (target as Element | null)?.closest?.<HTMLElement>(".md-image[data-web-picture]")?.dataset.webPicture ?? null;

/**
 * Images in Markdown files (the Files window's formatted view): kept exactly as written.
 * With `pictureUrl` (the Files window's page), the picture itself is shown; a picture that
 * can't be (from the web, missing, not a picture) is a small chip with its name, as
 * everywhere else. Pictures from the web are never loaded (the website would see the file
 * being opened); their chip opens them in the web browser instead (b41, see MarkdownPage).
 */
export const MarkdownImage = Node.create<{ pictureUrl: PictureUrl | null }>({
  name: "image",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,
  addOptions() {
    return { pictureUrl: null };
  },
  addNodeView() {
    const pictureUrl = this.options.pictureUrl;
    if (!pictureUrl) return null;
    return ({ node }) => {
      const { src, alt } = node.attrs as { src: string; alt: string };
      const dom = document.createElement("span");
      // The chip until the picture has loaded (and if it can't).
      dom.className = "md-image";
      dom.title = src;
      dom.textContent = `🖼 ${alt || src.split("/").pop() || "image"}`;
      const web = webPictureAddress(src);
      if (web) {
        dom.classList.add("web");
        dom.dataset.webPicture = web;
        dom.title = `${web}\nCtrl+click to open it in your web browser. Right-click for more.`;
      }
      let gone = false;
      void pictureUrl(src).then((url) => {
        if (!url || gone) return;
        const img = document.createElement("img");
        img.alt = alt;
        img.draggable = false;
        img.onload = () => {
          if (gone) return;
          dom.className = "md-picture";
          dom.removeAttribute("title");
          dom.replaceChildren(img);
        };
        img.src = url;
      });
      return {
        dom,
        // Another picture: draw it anew.
        update: (n) => n.type === node.type && n.attrs.src === src && n.attrs.alt === alt,
        destroy: () => {
          gone = true;
        },
      };
    };
  },
  addAttributes() {
    return { src: { default: "" }, alt: { default: "" }, title: { default: null } };
  },
  parseHTML() {
    return [{ tag: "span[data-md-image]", getAttrs: (el) => ({ src: el.getAttribute("data-src") ?? "", alt: el.getAttribute("data-alt") ?? "" }) }];
  },
  renderHTML({ node, HTMLAttributes }) {
    const { src, alt } = node.attrs as { src: string; alt: string };
    return [
      "span",
      mergeAttributes(HTMLAttributes, { class: "md-image", "data-md-image": "", "data-src": src, "data-alt": alt, title: src }),
      `🖼 ${alt || src.split("/").pop() || "image"}`,
    ];
  },
  markdownTokenName: "image",
  parseMarkdown: (token) => ({ type: "image", attrs: { src: token.href ?? "", alt: token.text ?? "", title: token.title ?? null } }),
  renderMarkdown: (node) => {
    const { src, alt, title } = node.attrs as { src: string; alt: string; title: string | null };
    return `![${alt.replace(/([\\[\]])/g, "\\$1")}](${src}${title ? ` "${title.replace(/"/g, '\\"')}"` : ""})`;
  },
});

/**
 * The content of notes. With `markdownFile`, the variant for Markdown files in the Files
 * window: six heading levels, images as MarkdownImage (showing the pictures with
 * `pictureUrl`), no attachments, and no empty line kept at the end (it would change the file).
 */
export function contentExtensions(options: { markdownFile?: boolean; pictureUrl?: PictureUrl } = {}) {
  const md = !!options.markdownFile;
  return [
    NoteDocument,
    StarterKit.configure({
      document: false,
      heading: { levels: md ? [1, 2, 3, 4, 5, 6] : [1, 2, 3] },
      ...(md ? { trailingNode: false } : {}),
      link: false,
      code: { HTMLAttributes: { spellcheck: "false" } },
      // Replaced by CodeBlock (syntax colours, language picker, Copy).
      codeBlock: false,
    }),
    NoteLink.configure({
      openOnClick: false,
      autolink: true,
      defaultProtocol: "https",
      // No red underlines in web addresses or code.
      HTMLAttributes: { target: "_blank", rel: "noopener noreferrer nofollow", spellcheck: "false" },
    }),
    CodeBlock,
    TaskList,
    TaskItem.configure({ nested: true }),
    // Tab / Shift+Tab move between cells; Tab in the last cell adds a row.
    TableKit.configure({ table: { resizable: true, cellMinWidth: 60 } }),
    ...(md ? [MarkdownImage.configure({ pictureUrl: options.pictureUrl ?? null })] : [ImageNode, FileNode]),
  ];
}

type JSONNode = { attrs?: Record<string, unknown>; content?: unknown } & Record<string, unknown>;

/**
 * Table column widths are saved as a list, one width per column a cell spans. A note written
 * outside TuxNotes may have a plain number instead: the editor ignores it, and dragging a
 * column border then fails when it saves the new width, leaving the resize cursor stuck and
 * the width unsaved. So when a note opens, such a width becomes a list (or no width, for a
 * merged cell, where it can't tell which column it meant). Returns `doc` itself when there's
 * nothing to fix.
 */
export function fixColumnWidths<T>(doc: T): T {
  const visit = (node: JSONNode): JSONNode => {
    let out = node;
    const width = node.attrs?.colwidth;
    if (width != null && !Array.isArray(width)) {
      const span = node.attrs?.colspan ?? 1;
      const fixed = typeof width === "number" && Number.isFinite(width) && width > 0 && span === 1 ? [width] : null;
      out = { ...node, attrs: { ...node.attrs, colwidth: fixed } };
    }
    if (Array.isArray(node.content)) {
      const kids = node.content as JSONNode[];
      const content = kids.map((k) => (k && typeof k === "object" ? visit(k) : k));
      if (content.some((k, i) => k !== kids[i])) out = { ...out, content };
    }
    return out;
  };
  return doc && typeof doc === "object" ? (visit(doc as JSONNode) as T) : doc;
}
