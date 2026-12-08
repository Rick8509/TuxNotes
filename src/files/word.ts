// Word documents (.docx) in the Files window (b26), view only. Mammoth turns a document into
// a simple page (headings, text, lists, tables, pictures, links), not the exact page layout.
// What it makes is cleaned before it's shown: plain formatting only, pictures that are
// pictures, and links that go to the web or within the document.
import { api } from "../lib/api";
import { isOpenableUrl } from "../lib/links";
import type { FileEntry, WordDocument } from "../lib/types";

export const isWordFile = (name: string) => /\.docx$/i.test(name);
/** Old Word documents (Word 97–2003), which TuxNotes can't show. */
export const isOldWordFile = (name: string) => /\.doc$/i.test(name);

/** Pictures the page can show (Word's own drawing formats, EMF and WMF, can't be). */
const PICTURE = /^image\/(png|jpeg|gif|webp|bmp|avif)$/;
/** Link targets inside the document (Mammoth gives them this prefix). */
const ID_PREFIX = "doc-";

/** Read and convert an open Word document. */
export async function readWordDocument(entry: FileEntry): Promise<WordDocument> {
  const [status, bytes] = await Promise.all([api.fileStatus(entry.id), api.readWordFile(entry.id)]);
  const { default: mammoth } = await import("mammoth/mammoth.browser.min.js");
  let html: string;
  try {
    const result = await mammoth.convertToHtml(
      { arrayBuffer: bytes },
      {
        idPrefix: ID_PREFIX,
        // Underlines are left out unless asked for (they can look like links).
        styleMap: ["u => u"],
        // Never read other files a document points to.
        externalFileAccess: false,
        convertImage: mammoth.images.imgElement(async (image) =>
          PICTURE.test(image.contentType) ? { src: `data:${image.contentType};base64,${await image.readAsBase64String()}` } : { src: "" },
        ),
      },
    );
    html = result.value;
  } catch (e) {
    console.warn("couldn't read the Word document:", e);
    throw new Error(`“${entry.name}” couldn't be read as a Word document. It may be damaged, protected with a password, or saved in a way TuxNotes doesn't know.`);
  }
  const clean = cleanWordHtml(html);
  return { ...entry, size: status.size, modified: status.modified, html: clean, words: countWords(clean) };
}

/** Words in a page of HTML (for the status bar). */
export function countWords(html: string): number {
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${html.replace(/<\/(p|h[1-6]|li|td|th)>|<br\s*\/?>/gi, "$& ")}</body>`, "text/html");
  for (const label of doc.querySelectorAll(".doc-picture-missing")) label.remove();
  return (doc.body.textContent ?? "").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

const KEEP = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "STRONG", "B", "EM", "I", "U", "S", "SUP", "SUB", "BR", "HR", "UL", "OL", "LI", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD", "A", "IMG", "BLOCKQUOTE", "PRE", "CODE"]);
const DROP = new Set(["SCRIPT", "STYLE", "IFRAME", "FRAME", "OBJECT", "EMBED", "TEMPLATE", "SVG", "MATH", "FORM", "INPUT", "BUTTON", "TEXTAREA", "SELECT", "LINK", "META", "BASE", "NOSCRIPT", "VIDEO", "AUDIO"]);

/**
 * Only plain formatting from a converted document: the elements above and a few attributes
 * (link targets, picture data, table cell spans, ids for links within the document). Other
 * elements leave their text; scripts, styles and the like go entirely. Pictures that can't be
 * shown become a small "Picture" label.
 */
export function cleanWordHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${html}</body>`, "text/html");
  const clean = (parent: Element) => {
    for (const el of [...parent.children]) {
      if (DROP.has(el.tagName)) {
        el.remove();
        continue;
      }
      if (!KEEP.has(el.tagName)) {
        clean(el);
        el.replaceWith(...el.childNodes);
        continue;
      }
      for (const { name, value } of [...el.attributes]) {
        const keep =
          (name === "href" && el.tagName === "A" && (isOpenableUrl(value) || value.startsWith(`#${ID_PREFIX}`))) ||
          (name === "src" && el.tagName === "IMG" && /^data:image\/(png|jpeg|gif|webp|bmp|avif);base64,[a-z0-9+/=]*$/i.test(value)) ||
          (name === "alt" && el.tagName === "IMG") ||
          (name === "id" && value.startsWith(ID_PREFIX)) ||
          ((name === "colspan" || name === "rowspan") && /^\d{1,3}$/.test(value));
        if (!keep) el.removeAttribute(name);
      }
      if (el.tagName === "IMG" && !el.hasAttribute("src")) {
        const label = doc.createElement("span");
        label.className = "doc-picture-missing";
        label.textContent = "🖼 Picture";
        el.replaceWith(label);
        continue;
      }
      clean(el);
    }
  };
  clean(doc.body);
  return doc.body.innerHTML;
}
