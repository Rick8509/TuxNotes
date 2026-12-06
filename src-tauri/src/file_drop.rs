//! Files dragged onto a note from a file manager.
//!
//! WebKitGTK hands a file dropped from Files (Nautilus) or the desktop to the page as a link
//! to it, never as the file itself, so the editor couldn't attach it and put the file's
//! address in the note instead. TuxNotes therefore catches such drops before WebKit does: it
//! keeps the files and tells the page where they were dropped ("files-dropped"), and the page
//! asks for them to be attached there (`attach_dropped_files`). Only the files of that drop
//! can be attached that way. Drags inside TuxNotes (a picture moved within a note, a note
//! onto a folder) and links or text dragged in from other apps still go to WebKit.

use std::path::PathBuf;
use std::sync::Mutex;

use tauri::{AppHandle, Manager};

use crate::attachments::{AttachResult, attach_paths};

/// The files of the last drop on the notes window, until the page attaches them.
#[derive(Default)]
pub struct DroppedFiles(Mutex<Vec<PathBuf>>);

/// Attach the files just dropped on a note. Each drop is attached once: asking again
/// attaches nothing.
#[tauri::command]
pub async fn attach_dropped_files(app: AppHandle, note_id: String) -> Result<AttachResult, String> {
    let paths = std::mem::take(
        &mut *app
            .state::<DroppedFiles>()
            .0
            .lock()
            .map_err(|_| "dropped files unavailable")?,
    );
    attach_paths(app, note_id, paths).await
}

/// The local files in a drop's address list, or None when it holds anything else (a web
/// link, say): then it isn't a drop of files.
#[cfg(target_os = "linux")]
fn dropped_paths<S: AsRef<str>>(uris: &[S]) -> Option<Vec<PathBuf>> {
    let list = uris
        .iter()
        .map(AsRef::as_ref)
        .collect::<Vec<_>>()
        .join("\n");
    let paths = crate::attachments::local_files(&list);
    (!paths.is_empty() && paths.len() == uris.len()).then_some(paths)
}

/// Where files were dropped on the page, in CSS pixels from its top left corner.
#[cfg(target_os = "linux")]
#[derive(Clone, serde::Serialize)]
struct DropSpot {
    x: f64,
    y: f64,
}

/// Catch files dropped on the notes window (see the module comment).
#[cfg(target_os = "linux")]
pub fn catch_drops(window: &tauri::WebviewWindow) {
    use std::cell::RefCell;
    use std::rc::Rc;

    use gtk::gdk::DragContext;
    use gtk::prelude::*;
    use tauri::Emitter;
    use webkit2gtk::WebViewExt;

    /// A drag of files from outside TuxNotes, with the files.
    type FilesDrag = Option<(DragContext, Vec<PathBuf>)>;

    let app = window.app_handle().clone();
    let hooked = window.with_webview(move |view| {
        let webview = view.inner();
        // The drag in progress and its files, from the address list WebKit asks for when a
        // drag comes in. WebKit's own handlers run after these and still get everything.
        let current: Rc<RefCell<FilesDrag>> = Rc::default();
        let on_data = current.clone();
        webview.connect_drag_data_received(move |_, drag, _, _, data, _, _| {
            if data.target().name() != "text/uri-list" {
                return;
            }
            // Dragged from TuxNotes itself (a picture moved within a note): WebKit's business.
            let from_outside = drag.drag_get_source_widget().is_none();
            let paths = from_outside.then(|| dropped_paths(&data.uris())).flatten();
            *on_data.borrow_mut() = paths.map(|paths| (drag.clone(), paths));
        });
        webview.connect_drag_drop(move |webview, drag, x, y, time| {
            let Some((files_drag, paths)) = current.borrow_mut().take() else {
                return false;
            };
            if files_drag != *drag {
                return false;
            }
            drag.drag_finish(true, false, time);
            if let Ok(mut dropped) = app.state::<DroppedFiles>().0.lock() {
                *dropped = paths;
            }
            // GTK gives the spot in window pixels; with the page zoomed, CSS pixels are larger.
            let zoom = Some(webview.zoom_level())
                .filter(|z| *z > 0.0)
                .unwrap_or(1.0);
            let spot = DropSpot {
                x: f64::from(x) / zoom,
                y: f64::from(y) / zoom,
            };
            if let Err(e) = app.emit_to("main", "files-dropped", spot) {
                log::warn!("couldn't pass on dropped files: {e}");
            }
            true // WebKit doesn't see this drop
        });
    });
    if let Err(e) = hooked {
        log::warn!("couldn't catch files dropped on notes: {e}");
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::dropped_paths;
    use std::path::PathBuf;

    #[test]
    fn a_drop_of_files_gives_their_paths() {
        assert_eq!(
            dropped_paths(&["file:///home/me/My%20Photo.png", "file:///tmp/notes.txt"]),
            Some(vec![
                PathBuf::from("/home/me/My Photo.png"),
                PathBuf::from("/tmp/notes.txt")
            ])
        );
    }

    #[test]
    fn web_links_are_not_a_drop_of_files() {
        assert_eq!(dropped_paths(&["https://example.com/photo.png"]), None);
        assert_eq!(
            dropped_paths(&["file:///tmp/a.png", "https://example.com/b.png"]),
            None
        );
        assert_eq!(dropped_paths::<&str>(&[]), None);
    }
}
