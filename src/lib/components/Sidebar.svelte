<script lang="ts">
  import { ChevronRight, CircleArrowUp, FileCode, Folder as FolderIcon, FolderPlus, NotebookText, PanelLeftClose, Settings, Trash2, X } from "@lucide/svelte";
  import { FOLDER_DRAG_TYPE, NOTE_DRAG_TYPE } from "../dnd";
  import { childrenOf, dropPlacement, totalNoteCount, visibleRows, type DropZone } from "../folders";
  import { app } from "../stores/app.svelte";
  import { ui } from "../stores/ui.svelte";
  import { filesWindow } from "../stores/filesWindow.svelte";
  import type { Folder, NoteFilter } from "../types";
  import { sameFilter } from "../types";
  import ContextMenu, { type MenuItem } from "./ContextMenu.svelte";
  import Resizer from "./Resizer.svelte";
  import { identity } from "../stores/identity.svelte";
  import { updates } from "../stores/updates.svelte";

  let renamingId = $state<string | null>(null);
  let draftName = $state("");
  let newFolderName = $state("");

  // Reset the field whenever creation starts (also via Ctrl+Shift+N).
  $effect(() => {
    if (app.creatingFolder) newFolderName = "";
  });
  let menu = $state<{ x: number; y: number; items: MenuItem[] } | null>(null);

  const isActive = (f: NoteFilter) => !app.searchResults && sameFilter(app.filter, f);
  /** The folder tree as rows (collapsed branches hidden). */
  const rows = $derived(visibleRows(app.folders, ui.collapsedFolders));

  function open(filter: NoteFilter) {
    ui.closeOverlay();
    void app.setFilter(filter);
  }

  /** The Open Files row: bring the Files window to the front (b38). */
  function showFiles() {
    ui.closeOverlay();
    filesWindow.show().catch((e) => app.showError(e));
  }

  // ------------------------------------------------ drag notes onto folders
  /** Folder id (or "trash") currently under a dragged note. */
  let dropTarget = $state<string | null>(null);

  function dragOver(e: DragEvent, target: string) {
    if (!e.dataTransfer?.types.includes(NOTE_DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    dropTarget = target;
  }

  function dragLeave(e: DragEvent, target: string) {
    const to = e.relatedTarget as Node | null;
    if (dropTarget === target && !(to && (e.currentTarget as Node).contains(to))) dropTarget = null;
  }

  function drop(e: DragEvent, target: string) {
    const id = e.dataTransfer?.getData(NOTE_DRAG_TYPE);
    dropTarget = null;
    if (!id) return;
    e.preventDefault();
    if (target === "trash") void app.trashNote(id);
    else void app.moveNote(id, target);
  }

  // ---------------------------------------------- drag folders to nest/reorder
  let draggingFolder: string | null = null;
  /** Where the dragged folder would land: before/after a row, or inside it. "root" = the Folders label. */
  let folderDrop = $state<{ id: string; zone: DropZone } | null>(null);

  function folderDragStart(e: DragEvent, folder: Folder) {
    if (folder.isDefault || !e.dataTransfer) return;
    draggingFolder = folder.id;
    e.dataTransfer.setData(FOLDER_DRAG_TYPE, folder.id);
    e.dataTransfer.setData("text/plain", folder.name);
    e.dataTransfer.effectAllowed = "move";
  }

  function folderDragEnd() {
    draggingFolder = null;
    folderDrop = null;
  }

  function rowDragOver(e: DragEvent, folder: Folder) {
    if (e.dataTransfer?.types.includes(NOTE_DRAG_TYPE)) return dragOver(e, folder.id);
    if (!draggingFolder || !e.dataTransfer?.types.includes(FOLDER_DRAG_TYPE)) return;
    // Top quarter: before, bottom quarter: after, middle: inside.
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    const zone: DropZone = y < 0.28 ? "before" : y > 0.72 ? "after" : "inside";
    if (!dropPlacement(app.folders, draggingFolder, folder, zone)) {
      folderDrop = null;
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    folderDrop = { id: folder.id, zone };
  }

  function rowDrop(e: DragEvent, folder: Folder) {
    if (e.dataTransfer?.types.includes(NOTE_DRAG_TYPE)) return drop(e, folder.id);
    const dragged = draggingFolder;
    const zone = folderDrop?.id === folder.id ? folderDrop.zone : null;
    folderDragEnd();
    if (!dragged || !zone) return;
    const place = dropPlacement(app.folders, dragged, folder, zone);
    if (!place) return;
    e.preventDefault();
    if (zone === "inside") ui.expandFolder(folder.id);
    void app.moveFolder(dragged, place.parentId, place.index);
  }

  /** Dropping a folder on the "Folders" label moves it to the top level, at the end. */
  function rootDragOver(e: DragEvent) {
    if (!draggingFolder || !e.dataTransfer?.types.includes(FOLDER_DRAG_TYPE)) return;
    e.preventDefault();
    folderDrop = { id: "root", zone: "inside" };
  }

  function rootDrop(e: DragEvent) {
    const dragged = draggingFolder;
    folderDragEnd();
    if (!dragged) return;
    e.preventDefault();
    const top = childrenOf(app.folders, null).filter((f) => !f.isDefault && f.id !== dragged);
    void app.moveFolder(dragged, null, top.length);
  }

  function startRename(folder: Folder) {
    if (folder.isDefault) return;
    renamingId = folder.id;
    draftName = folder.name;
  }

  // Enter commits and removes the input, which then fires blur; `busy` stops a double commit.
  let busy = false;

  async function commitRename() {
    const id = renamingId;
    if (!id || busy) return;
    const original = app.folders.find((f) => f.id === id)?.name;
    if (draftName.trim() && draftName.trim() !== original) {
      busy = true;
      const ok = await app.renameFolder(id, draftName).finally(() => (busy = false));
      if (!ok) return; // keep editing so the user can fix the name
    }
    renamingId = null;
  }

  function startCreate(parentId: string | null = null) {
    if (parentId) ui.expandFolder(parentId);
    app.startNewFolder(parentId);
  }

  async function commitCreate() {
    if (!app.creatingFolder || busy) return;
    if (!newFolderName.trim()) {
      app.creatingFolder = false;
      return;
    }
    busy = true;
    await app.createFolder(newFolderName).finally(() => (busy = false));
  }

  function nameKeys(e: KeyboardEvent, commit: () => void, cancel: () => void) {
    if (e.key === "Enter") {
      e.preventDefault();
      commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancel();
    }
  }

  function folderMenu(e: MouseEvent, folder: Folder) {
    e.preventDefault();
    menu = {
      x: e.clientX,
      y: e.clientY,
      items: [
        { label: "New Note", action: () => app.setFilter({ kind: "folder", folderId: folder.id }).then(() => app.newNote()) },
        { label: "New Subfolder…", action: () => startCreate(folder.id) },
        { kind: "separator" },
        { label: "Rename Folder", action: () => startRename(folder), disabled: folder.isDefault },
        { label: "Delete Folder", action: () => app.deleteFolder(folder.id), disabled: folder.isDefault, danger: true },
      ],
    };
  }

  function trashMenu(e: MouseEvent) {
    e.preventDefault();
    menu = {
      x: e.clientX,
      y: e.clientY,
      items: [{ label: "Empty Recently Deleted", action: () => app.emptyTrash(), disabled: !app.trashCount, danger: true }],
    };
  }

  function autofocus(node: HTMLInputElement) {
    node.focus();
    node.select();
  }
</script>

<aside
  class="sidebar"
  class:collapsed={!ui.sidebarShown}
  class:overlay={ui.sidebarOverlay}
  style:width={ui.sidebarOverlay ? `${ui.sidebarWidth}px` : null}
  inert={!ui.sidebarShown}
>
  <header class="header" data-tauri-drag-region>
    <span class="brand" data-tauri-drag-region>
      TuxNotes{#if identity.dev}<span class="dev-badge" title="{identity.name} {identity.version}: a test build with its own notes">DEV</span>{/if}
    </span>
    <button class="icon-btn" title="Hide sidebar (Ctrl+Alt+S)" aria-label="Hide sidebar" onclick={() => ui.toggleSidebar()}>
      <PanelLeftClose size={17} />
    </button>
  </header>

  <nav class="scroll" aria-label="Folders">
    <button class="row plain" class:active={isActive({ kind: "all" })} onclick={() => open({ kind: "all" })}>
      <NotebookText size={16} />
      <span class="name">All Notes</span>
      <span class="count">{app.allCount}</span>
    </button>

    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="section" class:drop-target={folderDrop?.id === "root"} ondragover={rootDragOver} ondragleave={() => folderDrop?.id === "root" && (folderDrop = null)} ondrop={rootDrop}>Folders</div>

    {#snippet newFolderRow(depth: number)}
      <div class="tree-row" style:--depth={depth}>
        <div class="row editing">
          <FolderIcon size={16} />
          <input
            class="name-input"
            bind:value={newFolderName}
            use:autofocus
            maxlength="100"
            placeholder={app.newFolderParent ? "New Subfolder" : "New Folder"}
            aria-label="New folder name"
            onkeydown={(e) => nameKeys(e, commitCreate, () => (app.creatingFolder = false))}
            onblur={commitCreate}
          />
        </div>
      </div>
    {/snippet}

    {#each rows as { folder, depth, hasChildren } (folder.id)}
      {@const collapsed = ui.collapsedFolders.has(folder.id)}
      <div
        class="tree-row"
        style:--depth={depth}
        class:drop-before={folderDrop?.id === folder.id && folderDrop.zone === "before"}
        class:drop-after={folderDrop?.id === folder.id && folderDrop.zone === "after"}
      >
        {#if hasChildren}
          <button class="twisty" class:open={!collapsed} aria-label={collapsed ? `Expand ${folder.name}` : `Collapse ${folder.name}`} onclick={() => ui.toggleFolder(folder.id)}>
            <ChevronRight size={13} />
          </button>
        {/if}
        {#if renamingId === folder.id}
          <div class="row editing">
            <FolderIcon size={16} />
            <input
              class="name-input"
              bind:value={draftName}
              use:autofocus
              maxlength="100"
              aria-label="Folder name"
              onkeydown={(e) => nameKeys(e, commitRename, () => (renamingId = null))}
              onblur={commitRename}
            />
          </div>
        {:else}
          <button
            class="row"
            class:active={isActive({ kind: "folder", folderId: folder.id })}
            class:drop-target={dropTarget === folder.id || (folderDrop?.id === folder.id && folderDrop.zone === "inside")}
            draggable={!folder.isDefault}
            data-folder-id={folder.id}
            onclick={() => open({ kind: "folder", folderId: folder.id })}
            ondblclick={() => startRename(folder)}
            oncontextmenu={(e) => folderMenu(e, folder)}
            ondragstart={(e) => folderDragStart(e, folder)}
            ondragend={folderDragEnd}
            ondragover={(e) => rowDragOver(e, folder)}
            ondragleave={(e) => {
              dragLeave(e, folder.id);
              if (folderDrop?.id === folder.id && !(e.currentTarget as Node).contains(e.relatedTarget as Node | null)) folderDrop = null;
            }}
            ondrop={(e) => rowDrop(e, folder)}
          >
            <FolderIcon size={16} />
            <span class="name">{folder.name}</span>
            <!-- Collapsed: count the notes in its subfolders too, since they're hidden. -->
            <span class="count">{collapsed && hasChildren ? totalNoteCount(app.folders, folder.id) : folder.noteCount}</span>
          </button>
        {/if}
      </div>
      {#if app.creatingFolder && app.newFolderParent === folder.id}
        {@render newFolderRow(depth + 1)}
      {/if}
    {/each}

    {#if app.creatingFolder && !app.newFolderParent}
      {@render newFolderRow(0)}
    {/if}

    {#if app.trashCount > 0 || app.isTrash || dropTarget !== null}
      <button
        class="row plain"
        class:active={isActive({ kind: "trash" })}
        class:drop-target={dropTarget === "trash"}
        onclick={() => open({ kind: "trash" })}
        oncontextmenu={trashMenu}
        ondragover={(e) => dragOver(e, "trash")}
        ondragleave={(e) => dragLeave(e, "trash")}
        ondrop={(e) => drop(e, "trash")}
      >
        <Trash2 size={16} />
        <span class="name">Recently Deleted</span>
        <span class="count">{app.trashCount}</span>
      </button>
    {/if}

    <!-- While the Files window is open: a way back to it from here (b38). -->
    {#if filesWindow.tabs !== null}
      <div class="section">Files</div>
      <button class="row plain open-files" onclick={showFiles} title="Show the Files window">
        <FileCode size={16} />
        <span class="name">Open Files</span>
        <span class="count">{filesWindow.tabs}</span>
      </button>
    {/if}
  </nav>

  {#if updates.notice}
    {@const update = updates.notice}
    <!-- Text on top with ✕ beside it, Get It below: in one row the text got squeezed (b33). -->
    <div class="update-card" role="status">
      <div class="update-text">
        <strong>TuxNotes {update.latest} is out</strong>
        <span>You have {identity.version}.</span>
      </div>
      <button class="update-get" onclick={() => updates.openReleasePage().catch((e) => app.showError(`Couldn't open the browser: ${e}`))}>
        <CircleArrowUp size={15} />
        Get It
      </button>
      <button class="update-close" title="Don't show again for this version" aria-label="Dismiss" onclick={() => updates.dismiss()}>
        <X size={14} />
      </button>
    </div>
  {/if}

  <footer class="footer">
    <button class="new-folder" onclick={() => startCreate(null)} title="New Folder (Ctrl+Shift+N)">
      <FolderPlus size={16} />
      <span>New Folder</span>
    </button>
    <button class="icon-btn" onclick={() => (app.settingsSection = "general")} title="Settings (Ctrl+,)" aria-label="Settings">
      <Settings size={17} />
    </button>
  </footer>

  {#if ui.sidebarInline}
    <Resizer width={ui.sidebarWidth} onresize={(px) => ui.setSidebarWidth(px)} label="Resize sidebar" />
  {/if}
</aside>

{#if menu}
  <ContextMenu {...menu} onclose={() => (menu = null)} />
{/if}

<style>
  .sidebar {
    grid-column: 1;
    position: relative;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: var(--bg-sidebar);
    border-right: 1px solid var(--separator);
  }
  /* Hidden: stay visible while the column animates closed, then hide. */
  .sidebar.collapsed {
    visibility: hidden;
    border-right-width: 0;
    transition: visibility 0s 0.22s;
  }
  /* Narrow windows: the sidebar floats over the note list. */
  .sidebar.overlay {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    z-index: 50;
    border-right: 1px solid var(--separator-strong);
    box-shadow: 8px 0 30px rgba(0, 0, 0, 0.18);
    animation: slide-in 0.18s ease-out;
  }
  @keyframes slide-in {
    from {
      transform: translateX(-24px);
      opacity: 0;
    }
  }
  .header {
    height: var(--header-h);
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 8px 0 16px;
  }
  .brand {
    font-weight: 600;
    color: var(--text-secondary);
    letter-spacing: 0.01em;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .dev-badge {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.06em;
    padding: 1px 6px;
    border-radius: 999px;
    background: #e8590c;
    color: #fff;
  }
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 0 10px 10px;
  }
  .section {
    margin: 14px 8px 4px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-tertiary);
  }
  .row {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    height: 30px;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    text-align: left;
    color: var(--text);
  }
  .row :global(svg) {
    flex: none;
    color: var(--accent);
  }
  .row:hover:not(.editing),
  .twisty:hover + .row:not(.editing) {
    background: var(--bg-hover);
  }
  .row.active {
    background: var(--sel-sidebar);
  }
  /* Folder tree. Every row's highlight starts at the same left edge as All Notes; only the
     icon and name move right for subfolders, and the arrow sits inside the highlight (b42). */
  .tree-row {
    position: relative;
    display: flex;
    align-items: center;
  }
  .tree-row .row {
    flex: 1;
    min-width: 0;
    padding-left: calc(var(--depth, 0) * 14px + 16px);
  }
  .twisty {
    position: absolute;
    left: calc(var(--depth, 0) * 14px);
    top: 50%;
    z-index: 1;
    width: 16px;
    height: 24px;
    margin-top: -12px;
    display: grid;
    place-items: center;
    border-radius: 4px;
    color: var(--text-tertiary);
  }
  .twisty:hover {
    color: var(--text);
  }
  .twisty :global(svg) {
    transition: transform 0.15s;
  }
  .twisty.open :global(svg) {
    transform: rotate(90deg);
  }
  .row.plain {
    padding-left: 16px;
  }
  /* Where a dragged folder will land between rows: starts just before the folder's icon. */
  .tree-row.drop-before::before,
  .tree-row.drop-after::after {
    content: "";
    position: absolute;
    left: calc(var(--depth, 0) * 14px + 14px);
    right: 4px;
    height: 2px;
    border-radius: 1px;
    background: var(--accent);
  }
  .tree-row.drop-before::before {
    top: -1px;
  }
  .tree-row.drop-after::after {
    bottom: -1px;
  }
  .section.drop-target {
    color: var(--accent-strong);
  }
  .row.drop-target {
    background: var(--accent);
    color: var(--accent-contrast);
  }
  .row.drop-target :global(svg),
  .row.drop-target .count {
    color: inherit;
  }
  .name {
    flex: 1;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .count {
    color: var(--text-secondary);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .name-input {
    flex: 1;
    min-width: 0;
    height: 24px;
    padding: 0 6px;
    border: 1px solid var(--accent);
    border-radius: 5px;
    background: var(--bg-list);
    outline: none;
  }
  .update-card {
    display: grid;
    grid-template-columns: 1fr auto;
    column-gap: 6px;
    row-gap: 9px;
    align-items: start;
    margin: 6px 10px 2px;
    padding: 10px 6px 11px 12px;
    border-radius: var(--radius-md);
    background: color-mix(in srgb, var(--accent) 18%, var(--bg-sidebar));
    color: var(--text);
    animation: rise 0.2s ease-out;
  }
  @keyframes rise {
    from {
      opacity: 0;
      translate: 0 6px;
    }
  }
  .update-text {
    grid-area: 1 / 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    font-size: 12px;
    line-height: 1.3;
  }
  .update-text strong {
    font-weight: 600;
    font-size: 12.5px;
    /* In a narrow sidebar: "TuxNotes 0.4.0 / is out", not one word on the last line. */
    text-wrap: balance;
  }
  .update-text span {
    color: var(--text-secondary);
  }
  .update-get {
    grid-area: 2 / 1;
    justify-self: start;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: var(--radius-sm);
    background: var(--accent);
    color: var(--accent-contrast);
    font-size: 12px;
    font-weight: 600;
  }
  .update-get:hover {
    background: var(--accent-strong);
  }
  .update-close {
    grid-area: 1 / 2;
    margin-top: -3px;
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 5px;
    color: var(--text-secondary);
  }
  .update-close:hover {
    background: var(--bg-hover);
    color: var(--text);
  }
  .footer {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 10px 10px;
  }
  .new-folder {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border-radius: var(--radius-sm);
    color: var(--text-secondary);
  }
  .new-folder:hover {
    background: var(--bg-hover);
    color: var(--text);
  }
</style>
