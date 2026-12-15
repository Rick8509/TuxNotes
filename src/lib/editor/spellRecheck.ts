// Spelling underlines for text that's already in a note (b14). WebKitGTK, the app's web engine,
// checks a word only when it's typed or when the cursor moves away from it. So the mistakes in a
// note you open, or in the open note when spell checking is turned on, stayed without underlines.
//
// So a moment after a note opens (and after spell checking is turned on or its languages
// change), this steps an invisible cursor through the note's words, pausing after each one so
// WebKit checks the word the cursor just left. Then it puts the cursor back where it was.
// Pasted text isn't checked by WebKit either: the lines with pasted text get the same, after
// the same quiet moment (b27).
// - Only the note on screen, once. Nothing while no note is open or the window is hidden.
// - Nothing while a dialog covers the note (Settings, where spell checking is turned on): the
//   app behind it is inert, and WebKit doesn't check inert text. It waits until it's closed.
// - It waits RECHECK_DELAY first, so moving through the note list doesn't check every note.
// - Any key, click or edit stops it at once; it carries on after the same quiet moment.
// - The note isn't changed: the editor doesn't even see the cursor move.
// Chrome checks all text by itself, so this only runs in WebKit.

import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { getSections } from "./sections";

/** How long after a note opens (or the last key press, click or edit) checking starts. */
export const RECHECK_DELAY = 1500;

/** Whether this engine needs it: WebKit, not Chrome (which checks all text itself). */
export function engineNeedsRecheck(userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent): boolean {
  return /AppleWebKit\//.test(userAgent) && !/(Chrome|Chromium|CriOS|Edg)\//.test(userAgent);
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });

/** Where each word in `text` ends. */
export function wordEnds(text: string): number[] {
  const ends: number[] = [];
  for (const s of segmenter.segment(text)) if (s.isWordLike) ends.push(s.index + s.segment.length);
  return ends;
}

/** The order to check blocks in: those on screen first, then the ones below, then above. */
export function screenFirst(blocks: readonly { top: number; bottom: number }[], screen: { top: number; bottom: number }): number[] {
  const on: number[] = [];
  const below: number[] = [];
  const above: number[] = [];
  blocks.forEach((b, i) => (b.bottom <= screen.top ? above : b.top >= screen.bottom ? below : on).push(i));
  return [...on, ...below, ...above];
}

/** Where `tr` changed the note, in the note as it is after it (null: nothing changed). */
export function changedRange(tr: Transaction): { from: number; to: number } | null {
  let from = -1;
  let to = -1;
  tr.mapping.maps.forEach((map, i) => {
    const after = tr.mapping.slice(i + 1);
    map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      const start = after.map(newStart, -1);
      const end = after.map(newEnd, 1);
      from = from < 0 ? start : Math.min(from, start);
      to = Math.max(to, end);
    });
  });
  return from < 0 ? null : { from, to };
}

/** What a user does that stops a check in progress (and pushes back one that's waiting). */
const ACTIVITY = ["keydown", "mousedown", "pointerdown", "touchstart", "compositionstart", "paste", "dragstart", "drop"] as const;

/** ProseMirror's own cursor watcher (not in its public types). */
type SelectionWatcher = { connectSelection(): void; disconnectSelection(): void };
const watcher = (view: EditorView) => (view as unknown as { domObserver?: SelectionWatcher }).domObserver;

/** Where the cursor and focus were before checking started. */
interface Saved {
  /** The editor's own cursor, in the note as it was. */
  editor: { doc: EditorState["doc"]; selection: EditorState["selection"] };
  active: Element | null;
  field?: { el: HTMLInputElement | HTMLTextAreaElement; start: number | null; end: number | null; direction: "forward" | "backward" | "none" | null };
  range?: [Node, number, Node, number];
}

function save(view: EditorView): Saved {
  const doc = view.dom.ownerDocument;
  const active = doc.activeElement;
  const saved: Saved = { editor: { doc: view.state.doc, selection: view.state.selection }, active };
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
    try {
      saved.field = { el: active, start: active.selectionStart, end: active.selectionEnd, direction: active.selectionDirection };
    } catch {
      // A field without a text cursor (a checkbox): nothing to keep.
    }
  }
  const sel = doc.getSelection();
  if (sel?.anchorNode && sel.focusNode) saved.range = [sel.anchorNode, sel.anchorOffset, sel.focusNode, sel.focusOffset];
  return saved;
}

/** The text in `block` that WebKit checks: editable, spell-checked (not code), with letters. */
function* textIn(block: Element): Generator<Text> {
  const skip = (el: Element) => !(el instanceof HTMLElement) || !el.isContentEditable || !el.spellcheck;
  if (skip(block)) return;
  const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.nodeType === Node.TEXT_NODE
        ? /\S/.test((node as Text).data)
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP
        : skip(node as Element)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_SKIP,
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) yield n as Text;
}

/** Text in a folded section isn't shown, so the cursor can't go there. */
const shown = (text: Text) => !!text.parentElement && text.parentElement.getClientRects().length > 0;

type Status = "waiting" | "running" | "done";

class Recheck {
  /** The whole note is to be checked (it's waiting for its moment, or was stopped before the end). */
  private wholeNote = false;
  /** Pasted text still to be checked: where it is in the note (b27). */
  private pastes: { from: number; to: number }[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The check in progress, if any. */
  private run: object | null = null;
  /** Text already checked, so a check that was stopped carries on where it was. */
  private done = new WeakSet<Text>();
  /** Some text was in a folded section; unfolding it checks that text too. */
  private foldedLeft = false;
  private words = 0;
  private saved: Saved | null = null;
  private readonly channel = new MessageChannel();
  private readonly resumes: (() => void)[] = [];
  private readonly win: Window;

  constructor(
    private readonly view: EditorView,
    private readonly enabled: () => boolean,
  ) {
    this.win = view.dom.ownerDocument.defaultView ?? window;
    this.channel.port1.onmessage = () => this.resumes.shift()?.();
    for (const type of ACTIVITY) this.win.addEventListener(type, this.onActivity, true);
    view.dom.ownerDocument.addEventListener("visibilitychange", this.onVisibility);
  }

  /** Something is waiting to be checked. */
  private get pending() {
    return this.wholeNote || this.pastes.length > 0;
  }

  /** Nothing to check (any more). */
  private drop() {
    this.wholeNote = false;
    this.pastes = [];
  }

  /** Check the note (again) after the quiet moment. `fresh`: from the start. */
  schedule(fresh: boolean) {
    if (fresh) {
      this.done = new WeakSet();
      this.words = 0;
      this.foldedLeft = false;
    }
    this.stop();
    this.wholeNote = true;
    this.arm();
  }

  /** The note changed: pasted text gets checked after the quiet moment (b27), and the places
   *  of pasted text still to be checked follow the edits. */
  changed(transactions: readonly Transaction[]) {
    let pasted = false;
    for (const tr of transactions) {
      if (!tr.docChanged) continue;
      this.pastes = this.pastes.map((r) => ({ from: tr.mapping.map(r.from, 1), to: tr.mapping.map(r.to, -1) })).filter((r) => r.to > r.from);
      if (tr.getMeta("uiEvent") !== "paste") continue;
      const range = changedRange(tr);
      if (range && range.to > range.from) {
        this.pastes.push(range);
        pasted = true;
      }
    }
    if (pasted && !this.run) this.arm();
  }

  /** The editor's state changed: an edit or a moved cursor stops a check in progress. */
  update(prev: EditorState) {
    const { state } = this.view;
    if (this.run) {
      // (Not the editor noticing the focus, which some engines move into the note.)
      if (prev.doc === state.doc && prev.selection.eq(state.selection)) return;
      // Your keys and clicks stop checking before the editor sees them, so this is the editor
      // having picked up the invisible cursor (or an edit not made by you): stop, and put its
      // cursor back once this update is over.
      this.stop(true);
      this.arm();
    } else if (!this.wholeNote && this.foldedLeft && getSections(prev)?.collapsed !== getSections(this.view.state)?.collapsed) {
      // A section was unfolded (or folded): check the text that's shown now.
      this.wholeNote = true;
      this.arm();
    }
  }

  destroy() {
    this.drop();
    clearTimeout(this.timer);
    this.stop();
    for (const type of ACTIVITY) this.win.removeEventListener(type, this.onActivity, true);
    this.view.dom.ownerDocument.removeEventListener("visibilitychange", this.onVisibility);
    this.channel.port1.close();
    const host = this.view.dom.parentElement;
    delete host?.dataset.spellRecheck;
    delete host?.dataset.spellRecheckWords;
  }

  private readonly onActivity = () => {
    if (!this.pending && !this.run) return;
    this.stop();
    this.arm();
  };

  private readonly onVisibility = () => {
    if (this.view.dom.ownerDocument.visibilityState === "hidden") {
      this.stop();
      clearTimeout(this.timer);
    } else this.arm();
  };

  /** A dialog covers the note (the app behind it is inert): WebKit wouldn't check its words. */
  private covered(): boolean {
    return !!this.view.dom.closest("[inert]");
  }

  /** Whether checking can happen at all: spell checking on, and WebKit. */
  private wanted(): boolean {
    return this.enabled() && engineNeedsRecheck() && this.view.dom.isConnected;
  }

  /** Start the quiet moment again (if checking is wanted). */
  private arm() {
    clearTimeout(this.timer);
    if (!this.pending) return;
    if (!this.wanted()) {
      this.drop();
      this.setStatus(null);
      return;
    }
    this.setStatus("waiting");
    // A hidden window waits until it's shown (onVisibility).
    if (this.view.dom.ownerDocument.visibilityState === "hidden") return;
    this.timer = setTimeout(() => this.start(), RECHECK_DELAY);
  }

  private start() {
    if (!this.pending || this.run) return;
    if (!this.wanted() || this.view.dom.ownerDocument.visibilityState === "hidden") return this.arm();
    // Behind a dialog: try again after another quiet moment (b14).
    if (this.covered()) return this.arm();
    // A note you can't edit (in Recently Deleted) isn't spell-checked at all.
    if (!this.view.editable) {
      this.drop();
      return this.setStatus(null);
    }
    const run = {};
    this.run = run;
    void this.check(run);
  }

  /** Stop a check in progress and put the cursor back; it carries on later. */
  private stop(duringUpdate = false) {
    if (!this.run) return;
    this.run = null;
    this.putBack(duringUpdate);
  }

  private async check(run: object) {
    const { view } = this;
    const doc = view.dom.ownerDocument;
    const sel = doc.getSelection();
    if (!sel) {
      this.run = null;
      return;
    }
    this.saved = save(view);
    // The editor mustn't follow the invisible cursor (it would move its own).
    watcher(view)?.disconnectSelection();
    // (Also hides the cursor: prose.css.)
    this.setStatus("running");
    // Pasted text first: every word in its lines (b27).
    if (this.pastes.length) {
      for (const block of this.pastedLines()) {
        for (const text of textIn(block)) if (shown(text) && !(await this.step(text, sel, run))) return;
      }
      this.pastes = [];
    }
    if (this.wholeNote) {
      this.foldedLeft = false;
      for (const block of this.blocks()) {
        for (const text of textIn(block)) {
          if (this.done.has(text)) continue;
          if (!shown(text)) {
            this.foldedLeft = true;
            continue;
          }
          if (!(await this.step(text, sel, run))) return;
        }
      }
      this.wholeNote = false;
    }
    this.run = null;
    this.putBack();
    this.setStatus("done");
  }

  /** Step the invisible cursor through the words of `text`. False: checking was stopped. */
  private async step(text: Text, sel: Selection, run: object): Promise<boolean> {
    for (const end of wordEnds(text.data)) {
      if (!text.isConnected) break;
      sel.collapse(text, end);
      // (Again: an engine that moves the focus into the note lets the editor listen again.)
      watcher(this.view)?.disconnectSelection();
      this.words++;
      // WebKit checks the word the cursor left once the page has a moment.
      await this.pause();
      if (this.run !== run) return false;
      // A dialog opened on its own (no key or click): carry on once it's closed.
      if (this.covered()) {
        this.stop();
        this.arm();
        return false;
      }
    }
    this.done.add(text);
    return true;
  }

  /** The lines with pasted text in them. */
  private pastedLines(): Element[] {
    const { view } = this;
    const { doc } = view.state;
    const lines: Element[] = [];
    for (const { from, to } of this.pastes) {
      doc.nodesBetween(Math.max(0, from), Math.min(to, doc.content.size), (node, pos) => {
        if (!node.isTextblock) return true;
        const dom = view.nodeDOM(pos);
        if (dom instanceof Element && !lines.includes(dom)) lines.push(dom);
        return false;
      });
    }
    return lines;
  }

  /** The note's blocks, those on screen first. */
  private blocks(): Element[] {
    const blocks = [...this.view.dom.children];
    let scroller: Element | null = this.view.dom.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    const screen = scroller?.getBoundingClientRect() ?? { top: 0, bottom: this.win.innerHeight };
    return screenFirst(
      blocks.map((b) => b.getBoundingClientRect()),
      screen,
    ).map((i) => blocks[i]);
  }

  private pause(): Promise<void> {
    return new Promise((resolve) => {
      this.resumes.push(resolve);
      this.channel.port2.postMessage(0);
    });
  }

  /** The cursor and focus back where they were before checking started. */
  private putBack(duringUpdate = false) {
    const { view } = this;
    const doc = view.dom.ownerDocument;
    const saved = this.saved;
    this.saved = null;
    if (!saved) return;
    // Focus that moved into the note because of the invisible cursor goes back (some engines
    // move it there; WebKit doesn't).
    const before = saved.active && saved.active !== doc.body && saved.active.isConnected ? saved.active : null;
    if (view.hasFocus() && !(before && view.dom.contains(before))) {
      if (before instanceof HTMLElement || before instanceof SVGElement) before.focus({ preventScroll: true });
      else (doc.activeElement as HTMLElement | null)?.blur();
    }
    if (view.hasFocus()) {
      // The editor puts its own cursor back (and listens again).
      const putEditorBack = () => {
        const { state } = view;
        if (state.doc === saved.editor.doc && !state.selection.eq(saved.editor.selection)) {
          view.dispatch(state.tr.setSelection(saved.editor.selection).setMeta("addToHistory", false));
        }
        view.focus();
      };
      if (duringUpdate) queueMicrotask(putEditorBack);
      else putEditorBack();
      return;
    }
    const sel = doc.getSelection();
    const field = saved.field;
    if (field && doc.activeElement === field.el) {
      field.el.setSelectionRange(field.start, field.end, field.direction ?? undefined);
    } else if (saved.range) {
      const [anchor, anchorOffset, focus, focusOffset] = saved.range;
      if (anchor.isConnected && focus.isConnected) sel?.setBaseAndExtent(anchor, anchorOffset, focus, focusOffset);
      else sel?.removeAllRanges();
    } else sel?.removeAllRanges();
    watcher(view)?.connectSelection();
  }

  /** Shown on the box around the editor (data-spell-recheck): for the cursor's style, anyone
   *  looking, and the tests. Not on the editor itself: the editor would notice the change and
   *  read the cursor, picking up the invisible one. */
  private setStatus(status: Status | null) {
    const host = this.view.dom.parentElement;
    if (!host) return;
    if (status) host.dataset.spellRecheck = status;
    else delete host.dataset.spellRecheck;
    host.dataset.spellRecheckWords = String(this.words);
  }
}

const checks = new WeakMap<EditorView, Recheck>();

/** Check the text of the note in this editor, after the quiet moment (when spell checking is on). */
export function recheckSpelling(view: EditorView) {
  checks.get(view)?.schedule(true);
}

export const SpellRecheck = Extension.create<{ enabled: () => boolean }>({
  name: "spellRecheck",
  addOptions() {
    return { enabled: () => true };
  },
  onTransaction({ transaction, appendedTransactions }) {
    checks.get(this.editor.view)?.changed([transaction, ...appendedTransactions]);
  },
  addProseMirrorPlugins() {
    const { enabled } = this.options;
    return [
      new Plugin({
        key: new PluginKey("spellRecheck"),
        view(view) {
          const check = new Recheck(view, enabled);
          checks.set(view, check);
          return {
            update: (_view, prev) => check.update(prev),
            destroy: () => {
              check.destroy();
              if (checks.get(view) === check) checks.delete(view);
            },
          };
        },
      }),
    ];
  },
});
