# Changelog

All notable changes to TuxNotes are listed here.

## Unreleased

### Writing notes
- **Collapsible sections.** Select some lines and choose **Aa → Collapsible** (or type **/collapsible**, or **Make Collapsible** in the command palette): the first line becomes the section's title, the lines under it are indented, and the arrow left of the title hides them; click again to show them. A section holds exactly the lines you chose, so the lines after it never fold with it, and sections can go inside sections. Choose **Aa → Collapsible** again (or press Backspace at the start of the title) to make them ordinary lines. Folded sections are remembered for each note; **⋯ → Collapse All Sections** / **Expand All Sections**, and the command palette can also fold the section the cursor is in. Folding changes only the view: the note, its edited date, search, printing and exports stay the same. Find and search open the section a match is in. Headings don't fold on their own. Notes with collapsible sections open read-only in TuxNotes 0.2.0 and older.

### Locked notes
- **Lock as soon as you leave the note.** Settings → General → Locked Notes has a new choice, **When you leave the note**: opening another note locks your locked notes again, so the next one asks for the password. They also lock after 5 minutes without use, in case you walk away with one open.
- The setting is now called **Ask for the password again**, and its choices say **without use** (for example "After 10 minutes without use"): they count from the last time you typed, clicked or moved the mouse in TuxNotes. The text under the setting explains the chosen option.

### Backup
- **Keep only the latest backup.** Settings → Backup → Keep has a new choice, **Only the latest backup**, for when backups are big and several copies would fill the drive. It explains what you give up: there's no older backup to go back to. The backup just made is never the one removed, even when another computer with its clock ahead backs up into the same folder.

### Fixed
- **Clicking the margin beside a line** (or beside a table) put the cursor on the last line of the note. It now goes on that line: at its start when you click on the left, at its end on the right, and next to a table into that row's first or last cell. Clicking below the text still goes to the end.
- **Ignore Spelling and Learn Spelling** were greyed out when you right-clicked a misspelled word, unless you selected it first. Right-clicking a word with nothing selected now selects it, as on a Mac, so they work (and so do Cut, Copy and Delete). Paste from that menu still goes where you clicked rather than replacing the word.
- **Open With** listed TuxNotes only under other apps for TypeScript files, because Linux calls `.ts` files Qt translation files and `.tsx` files Tiled tilesets. The same happened with Sass, Gradle, PowerShell and batch files, Erlang, Elixir, Julia, OCaml, Nim, Verilog, VHDL, Visual Basic, Lisp, reStructuredText, Org and systemd files, and more. TuxNotes is now a recommended app for these. The app that opens them on a double-click doesn't change.
- **New Note in an empty note** made the note blink: TuxNotes deleted the empty note and made another, showing "No note selected" for a moment in between. Now it stays in the empty note and puts the cursor in it. Leaving an empty note for another note or a folder no longer shows "No note selected" for a moment either.
- **The message bar at the bottom** ("… moved to Recently Deleted · Undo", errors and other short messages) was light in dark mode, the only light thing on the screen. It's now dark in both modes, a little lighter than the note behind it in dark mode.
- **Undo after a slash command** went back in several steps: first the command, then the typed "/check" came back with its menu, then it went. Now one Ctrl+Z goes straight back to how the line was before the "/", and the next one undoes what you did before that. Redo brings the command back. Text typed straight after a command is its own undo step.
- **Clicking a link** opened it in the web browser and showed the link menu at the same time, though only Ctrl+click is meant to open links. A plain click now just shows the menu (Open · Edit · Remove), and Shift+click selects text as usual. Ctrl+click or a middle-click opens the link. The same goes for links in Markdown files in the Files window.
- **Dragging a picture or file from Files** (or the desktop) onto a note put the file's address in the note, such as `file:///home/you/Pictures/photo.jpg`, instead of attaching it. It's now attached where you drop it, as it is when you paste it or use the paperclip: pictures show in the note, other files as file items, several at once too. Dropping a folder says only files can be attached.
- **Rotate Left / Rotate Right** on a picture, and **Done** in **Edit Image…**, failed with "No file data was received." The window's security rules blocked the route the app uses to pass picture data, so the app fell back to one that can't carry it. That route is allowed now, and picture data is also accepted the other way, so a blocked route can't break this again.
- With **Move checked items to the bottom** on, items ticked while it was off stayed in between the unticked ones: ticking moved only the item you ticked. Ticking or unticking an item now tidies its whole list, unticked items first and ticked ones below, each in their order. Switching the setting on doesn't change any note by itself.

## 0.2.0 - 2026-11-27

Back up to a USB drive or a synced folder without any account, find anything with the new command palette, insert things with slash commands, and open text, code and Markdown files in the new Files window. Plus spell checking, code blocks in colour, image editing and a notice when a new version is out.

### Backup
- **Back up to a folder.** Settings → Backup → **Back Up to a Folder…**: choose a folder, for example on a USB drive or one that Nextcloud, Dropbox or Syncthing keeps in sync. TuxNotes backs up into a **TuxNotes Backups** folder there, right away and then daily or weekly, keeping the last N backups. No account needed; Back Up Now, back up when closing, encryption and Restore all work as with Google Drive.
- Each backup is one complete file, written in full before it appears, so sync programs never pick up half a backup and pulling out a USB drive midway can't leave a damaged one. Only files named like TuxNotes backups are ever removed from the folder.
- An unplugged drive shows as "not available right now"; automatic backups wait for it and carry on once it's back.
- **Restore from a folder** works on a new computer and from any folder (**Another folder…**). Restoring when no backup place is set yet keeps backing up to that folder.

### Finding things
- **Command palette.** **Ctrl+Shift+P** opens one search box for every action (export as PDF, dark appearance, lock note, back up now…), folder and note, by title or by words inside it. It finds things the forgiving way: case and accents don't matter, other words work ("theme", "trash", "word count"), and several words narrow it down ("export pdf"). With nothing typed it shows your recent notes. **Move Note to Folder…** asks for the folder in the same box.

### Writing notes
- **Slash commands.** Type `/` at the start of a line or after a space to insert anything from a menu at the cursor: Title, Heading, Subheading, Body, Code Block, Quote, Checklist, lists, Table, Image or File, Link, Divider, and today's date, the time or both. Keep typing to filter; other words and short forms work too ("todo", "h2", "hr", "img"). ↑/↓ and Enter or Tab to choose, Esc to close. The empty line you're on shows "Type / for commands".
- **Spell checking.** Misspelled words are underlined; right-click one for suggestions, **Ignore Spelling** or **Learn Spelling**. It uses the dictionaries installed on your computer (Hunspell, e.g. `hunspell-en-us`) and starts with your desktop's language. **Settings → General → Spelling** turns it off or picks one or more languages. Code and links aren't checked.
- **Code blocks in colour.** Code blocks (now called **Code Block** instead of Monospaced) get syntax colours. A small bar on each block picks the language (about 35, or Auto-detect) and has a **Copy** button. Typing three backticks and a language name (```` ```python ````) starts a block in that language.
- **Resize images**: drag the round handle at an image's corner (it snaps to a quarter, half, three quarters and full width), or right-click → **Small**, **Medium**, **Large**, **Full Width** or **Original Size**.
- **Edit images**: right-click → **Edit Image…** to rotate, flip and crop (free, Square, 4:3, 16:9 or 3:2), or **Rotate Left** / **Rotate Right**. The original stays until it's no longer used, so **Undo** brings it back.

### Files window: text, code and Markdown files
- **Open text and code files** in a new Files window with tabs: **Open With → TuxNotes** in the file manager, `tuxnotes file.txt`, drag files onto it, or **⋯ → Open File…** / **Ctrl+O**. Files stay files on your disk; nothing is added to your notes. Opened from the file manager, only the Files window appears.
- **Syntax colours** for about 140 languages, found from the file name or a script's first line, with a language picker in the status bar. Line numbers, matching brackets, folding, and **Alt+Z** to wrap long lines. The status bar shows line and column, selection and indentation.
- **Edit and save**: **Ctrl+S**, **Ctrl+Shift+S** to save under another name. Files keep their encoding (UTF-8, UTF-16, older Windows files) and line endings, and are saved safely: the original is replaced only once the new file is fully written. A dot shows unsaved changes, and closing asks Save / Don't Save / Cancel.
- **Changes from other programs**: an open file reloads by itself, or, if you've edited it, you choose **Reload** or **Keep Mine**. Saving never silently overwrites someone else's change. Deleted and read-only files say so; binary and very large files (over 20 MB) get a clear message.
- **Markdown files as a formatted page.** `.md` files open as a page that looks and edits like a note. **Formatted | Markdown** in the status bar (or **Ctrl+Shift+M**) switches to the text and back. Saving rewrites only the parts you changed; everything else stays exactly as written.

### App
- **New version notice.** Once a day TuxNotes asks GitHub whether a newer release is out (only that question is sent). If so, a card in the sidebar says so, with **Get It** and ✕. **Settings → General → Updates** turns this off and has **Check Now**.

### Compatibility
- Image sizes are new: TuxNotes 0.1.0 shows resized images at their own size, and editing such a note there forgets the size.

## 0.1.0 - 2026-11-23

### Added
- **Encrypted backups.** Settings → Backup → **Encrypt backups**: backups are encrypted on this computer before upload (XChaCha20-Poly1305 in authenticated 1 MiB chunks, so tampering or a cut-off file is detected; key from the password via Argon2id, salt and settings stored in the file). The derived key is kept in the system keyring so automatic backups keep working; the password isn't stored. Restoring asks for the password when this computer doesn't have the key, and restoring an encrypted backup on a computer that doesn't encrypt yet turns encryption on with the same password. Encrypted backups are marked in the restore list and don't record the note count on Google Drive. If the key goes missing, backups fail instead of uploading unencrypted.
- **Back up when closing TuxNotes** (Settings → Backup, on by default): when something changed since the last backup, closing hides the window at once and finishes a backup first (up to 90 seconds). Locked notes are locked before that.
- **Password-locked notes.** ⋯ → **Lock Note…** (or right-click a note). One password for all locked notes, chosen the first time, with an optional hint. A locked note's body is encrypted (XChaCha20-Poly1305, with the key protected by the password through Argon2id); the list shows a padlock and "Locked", and only the title stays searchable. Locked notes stay open until **Lock Now** (the open padlock in the toolbar), after 5/10/30/60 idle minutes (**Settings → General**, default 10), or when TuxNotes closes. Change the password in **Settings → General**. Images and files in a locked note aren't encrypted, and forgotten passwords can't be recovered.
- **Undo delete, duplicate and note info.** Deleting a note shows a message with **Undo** (or press Ctrl+Z in the note list) that brings it straight back. **Duplicate** (note context menu or ⋯ menu) copies a note into the same folder. **⋯ → Note Info…** shows word and character counts, checklist progress, attachments, the folder path, and created/modified dates.
- **Subfolders.** Right-click a folder → **New Subfolder…** (up to 5 levels). Drag a folder onto the middle of another to nest it, onto its top or bottom edge to reorder, or onto the "Folders" label to move it back to the top level. Expand and collapse branches with the arrow (remembered). Folder names only need to be unique within the same parent. Deleting a folder deletes its subfolders too; all their notes go to Recently Deleted. The **Move to** menu shows the folder tree.
- **Export and import** (the **⋯** button in the editor): **Export as Markdown…** saves the note as a `.md` file, copying its images and files into a "‹name› files" folder next to it; **Export as PDF…** saves a PDF directly (no print dialog), always in light colours and showing only the note; **Print…** (`Ctrl+P`); **Import Markdown Files…** turns Markdown files into notes in the current folder, including checklists, tables and images that sit next to the file. Images from the web become links (nothing is downloaded), and only images inside the imported file's folder are attached.
- **Find in note** (`Ctrl+F` while typing in a note): a find bar with a match counter, next/previous (`Enter` / `Shift+Enter`, wrapping around) and Done (`Esc`, leaving the cursor on the match). Ignores case and accents. **Search highlights:** while you search all notes (`Ctrl+Shift+F`, or `Ctrl+F` outside a note), the search words are highlighted in the note you open, which scrolls to the first match.
- **Checklist extras.** Ticked items move to the bottom of their checklist and unticked ones move back up (Settings → General → "Move checked items to the bottom", on by default; one Undo reverts both the tick and the move). Right-click a checklist for **Check All**, **Uncheck All**, **Move Checked to Bottom** and **Delete Checked Items**.
- **Link editing.** `Ctrl+K` (or **Link…** in the Aa menu) turns selected text into a link, edits the link under the cursor, or inserts a new link with its own text. Type `example.com` or `name@example.com` and TuxNotes adds the `https://` or `mailto:` part; anything that isn't a web, email or phone link is refused. With the cursor in a link, a small bubble shows the address with **Open**, **Edit** and **Remove**. `Ctrl+click` still opens links directly.
- **Images and attachments.** Paste a screenshot, drag files in from your file manager, or use the paperclip button. Images show in the note; other files appear as a chip with type, name and size: double-click to open, right-click to open, save a copy or delete. Up to 50 MB per file. File names are searchable. Attachments are stored next to your notes and included in backups. Files no longer used by any note are cleaned up after a day, so undo keeps working.
- **Tables.** Insert one from the toolbar; right-click a cell to add or delete rows and columns, merge or split cells, or turn the header row on or off. Tab and Shift+Tab move between cells, and Tab in the last cell adds a row. Drag a column border to resize it. Text inside tables is searchable and shows in the note preview.
- **Settings window** (`Ctrl+,`): sort and grouping options, how new notes start, System/Light/Dark theme, text size, backup, keyboard shortcuts, and an About page.
- **Google Drive backup and restore**: back up or restore with one click. TuxNotes asks before opening your browser to sign in, then carries on by itself. Automatic daily or weekly backups, and keeps the last N.
- Rounded window, hideable sidebar, focus mode, resizable panes, Apple-style date sections, drag notes onto folders, and the window remembers its size.
- Notes, folders, rich text, checklists, pinning, Recently Deleted (30 days) and accent-insensitive search.
- **App store information.** The packages include an AppStream description with screenshots, so Software centres (GNOME Software, KDE Discover) show TuxNotes properly.

### Security
- **Restoring a backup** now first checks that it's a believable size, lists no file twice, and fits on the disk with room to spare, so a broken or hostile backup can't fill the disk. The password check accepts at most 256 MB of memory settings (TuxNotes uses 64 MB).
- Encryption keys, Argon2's working memory and typed passwords are now **wiped from memory** after use (they could otherwise end up in swap or a crash dump).

### Fixed
- **Search in Chinese, Japanese, Thai** and similar languages found words only at the start of a sentence. Words in these scripts are now found (and highlighted) anywhere in a note.
- **Pasting files copied in a file manager** (Ctrl+C on a file in Files, then Ctrl+V in a note) did nothing. The files are now attached, like dropping them in.
- **Keyboard use**: the ⋯ menu now has Pin and Move to Folder…; the Menu key (or Shift+F10) opens the selected note's menu in the list; Escape in a menu returns to where you were; and while a dialog is open, Tab can no longer reach the note behind it.
- Right-clicking text inside a **checklist or table** showed only TuxNotes' menu, hiding spelling suggestions and Cut/Copy/Paste. Text now always gets the normal menu; checklist actions are on a right-click of the checkbox, and table actions on the toolbar's table button (or a right-click on selected cells).
- **"New notes start with"** (Settings → General) changed the look of every note, not just new ones. Each note now keeps the first-line style it was created with; notes you already have keep the title look.
- Moving through the note list with the arrow keys **stopped at every locked note** (its password field took the keyboard). Now Enter or Tab moves into the password field, like into any note, and each locked note's lock screen starts empty.
- A **collapsed folder's count** now includes the notes in its subfolders (open folders still show their own notes, with the subfolders listed below).
- The message after locking a note now mentions the **automatic lock after idle time** (Settings → General) instead of only "Lock Now or close".
- Recently Deleted said "28 days"; it now says **"28 days left"** (and "Removed soon" on the last day).
- When another program changed your notes while TuxNotes was open, **the open note kept showing the old text** (and typing in it could save that old copy over the change). TuxNotes now notices such changes within a few seconds and shows them, keeping your place in the note.
- After the computer's clock went backwards (or after restoring notes from a computer whose clock was ahead), **edited notes didn't move to the top** of the list. Edits now always count as newest.
- **PDF export on computers set to another language** could fail with "printer not found": the built-in PDF printer has a translated name. TuxNotes now asks GTK for that translated name.
- **A save that failed** (for example on a full disk) was thrown away when you switched notes. Failed saves are now kept, retried by themselves, and retried again with every later save until they succeed.
- **Search results**: pressing Delete on a result while in Recently Deleted asked to delete it permanently (and then failed); moving a result to another folder made the selection jump. Both now act on the note itself and keep it selected.
- In the link box, pressing **Enter on Cancel or Remove Link saved the link** instead. Enter now presses the button it's on; in the text fields it still saves.
- **Automatic backups ran even when nothing had changed**, pushing older, different backups out of the "keep the last N" list, and retried every 15 minutes while offline. They now only run when something changed, and wait longer after each failure (up to 6 hours).
- Dropping or pasting a **too-large file together with others hid the "too large" message**. It now stays visible, and files over 50 MB are refused right away instead of being read first.
- Files with **long Chinese, Japanese and other non-Latin names** couldn't be attached ("file name too long"). Long names are now shortened to fit the file system, keeping the extension.
- Attachments with very long names could be **left out of backups without a warning**. They're included again, and new long names are shortened cleanly.
- **Export could overwrite a file without asking**: typing a name without ".md"/".pdf" saved to the name with the extension added, replacing an existing file of that name. TuxNotes now asks "Replace …?" first.
- **Markdown import**: a picture inside a list, quote, table or heading made the imported note read-only and the picture wasn't attached. Pictures are now attached wherever they are, anything the editor can't show is imported as plain text instead, and a file that fails no longer stops the rest or leaves an empty note behind.
- Emptying Recently Deleted from the sidebar **switched to a different note**. The open note now stays open (unless it was one of the deleted notes).
- Pressing Escape on a question inside Settings (for example "Disconnect?") **closed all of Settings** instead of just the question.
- The app **froze while a backup was being made** (seconds to minutes with many pictures), because notes couldn't be saved until the archive was finished. The notes are now only held for the quick database copy. Pictures and other already-compressed files are stored as they are, which makes backups faster.
- While a search was active, typing in a note made it **jump back to the first match** every time it saved. It now only scrolls when the search words change.
- **Backups larger than 1 GB** uploaded fine but could never be restored. Backups now upload from disk in 8 MB pieces and continue where they stopped after a dropped connection (instead of starting over), restores download straight to disk, and the restore limit is 64 GB. Transfers only time out when they stall, not after 10 minutes.
- **Restoring a tampered backup** could make TuxNotes delete or read files outside its own folder (attachment records inside a backup weren't checked). Restore now rejects such backups, TuxNotes never builds a path from an unsafe record, and a backup that was uploaded encrypted must still be encrypted when restored.
- If the settings file was damaged or lost, **backup encryption silently switched off** and the next automatic backup uploaded unencrypted. TuxNotes now refuses to upload while a backup key is saved but the settings don't say "encrypted", and a single unreadable setting only resets that one setting.
- When the Google sign-in had expired, backing up (or opening Restore) **hung until TuxNotes was restarted**, and closing the window waited 90 seconds. TuxNotes now disconnects cleanly and the Backup settings say the sign-in expired.
- An edit that landed at the moment you switched notes (for example a pasted picture finishing) could be saved with the **other note's text**, replacing the first note's content. Each save now stores exactly the text it was made from.
- **Ctrl+Delete while typing** no longer moves the note to Recently Deleted; it deletes the next word, as everywhere else. It still deletes the note when you're not typing.
- **Pasting images** (screenshots, copied pictures) with Ctrl+V works in the app. The Linux web engine doesn't hand pasted images to the page, so TuxNotes now reads them from the system clipboard.

### Safety
- If a note contains something the running version can't show (for example, a note written by a newer TuxNotes), it opens **read-only** with its text visible, so it can't be overwritten by mistake.

### Compatibility
- **Google Drive backup isn't in the release builds yet**: they don't include Google sign-in, so Settings → Backup says it isn't available. Builds made with your own Google client (docs/google-setup.md) have it.
- **New app ID: `io.github.Rick8509.TuxNotes`** (was `io.github.tuxnotes.TuxNotes`). Notes, attachments, settings and window size move to the new folders by themselves the first time this version starts (`~/.local/share/io.github.Rick8509.TuxNotes/` and `~/.config/io.github.Rick8509.TuxNotes/`), and keyring entries move the first time they're used. If the old version is still open, TuxNotes asks you to close it first.
- Notes created with "New notes start with: Heading" or "Body" open read-only in TuxNotes builds from before this version (notes with the default Title look are unaffected).
- Backups now use **format 2**, which includes attachments. Older backups (format 1) still restore normally.
- Once this version has opened your notes, its database (schema 4) can't be opened by earlier TuxNotes builds. Update every computer you use.
- Notes that contain **tables** can't be shown by TuxNotes builds from before table support. Update every computer you use before restoring a backup that contains tables.
