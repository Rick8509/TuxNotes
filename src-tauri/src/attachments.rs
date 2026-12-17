//! Attachments in the app: the `attachment://` protocol that serves files to the editor,
//! and the commands to add, open and save them. Storage rules live in tuxnotes-core.

use std::borrow::Cow;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::http::{Response, StatusCode, header};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager, State, UriSchemeContext};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use tokio::sync::oneshot;
use tuxnotes_core::attachments::is_valid_id;
use tuxnotes_core::{Attachment, Store};

use crate::AppState;

type CmdResult<T> = Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

// ------------------------------------------------------------------- protocol

/// Serve `attachment://localhost/<id>` to the webview. Only ids that exist in the
/// database are served, so no other file on disk can be reached. Non-image files are
/// sent as plain downloads, and every response is sandboxed.
pub fn handle_protocol<R: tauri::Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: tauri::http::Request<Vec<u8>>,
    responder: tauri::UriSchemeResponder,
) {
    let app = ctx.app_handle().clone();
    let id = request.uri().path().trim_start_matches('/').to_string();
    tauri::async_runtime::spawn_blocking(move || responder.respond(serve(&app, &id)));
}

fn serve<R: tauri::Runtime>(app: &AppHandle<R>, id: &str) -> Response<Vec<u8>> {
    let not_found = || {
        Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Vec::new())
            .expect("static response")
    };
    if !is_valid_id(id) {
        return not_found();
    }
    let state = app.state::<AppState>();
    let found = state.store.lock().ok().and_then(|store| {
        let attachment = store.get_attachment(id).ok()?;
        let path = store.attachment_path(&state.attachments_dir, id).ok()?;
        Some((attachment, path))
    });
    let Some((attachment, path)) = found else {
        return not_found();
    };
    let Ok(bytes) = std::fs::read(&path) else {
        return not_found();
    };
    let content_type = if attachment.is_image() {
        attachment.mime.as_str()
    } else {
        "application/octet-stream"
    };
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header("X-Content-Type-Options", "nosniff")
        .header(
            header::CONTENT_SECURITY_POLICY,
            "default-src 'none'; sandbox",
        )
        // Attachments never change once added, so the webview may cache them.
        .header(
            header::CACHE_CONTROL,
            "private, max-age=31536000, immutable",
        )
        .body(bytes)
        .unwrap_or_else(|_| not_found())
}

// ------------------------------------------------------------------- commands

/// Decode a percent-encoded header value (file names may contain any characters).
pub(crate) fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && let Some(hex) = value.get(i + 1..i + 3)
            && let Ok(b) = u8::from_str_radix(hex, 16)
        {
            out.push(b);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The file data sent to `add_attachment`. Normally it's the raw request body. If Tauri's
/// own route for that is ever blocked (it was, by the window's security rules: b12, b13),
/// Tauri quietly sends everything another way, where the bytes come as a JSON list of
/// numbers: accepted too, so pictures still save, just more slowly.
fn body_bytes(body: &InvokeBody) -> Option<Cow<'_, [u8]>> {
    match body {
        InvokeBody::Raw(bytes) => Some(Cow::Borrowed(bytes)),
        InvokeBody::Json(serde_json::Value::Array(items)) => items
            .iter()
            .map(|v| v.as_u64().and_then(|n| u8::try_from(n).ok()))
            .collect::<Option<Vec<u8>>>()
            .map(Cow::Owned),
        InvokeBody::Json(_) => None,
    }
}

/// Add pasted or dropped file data. The bytes arrive as the request body; the note id,
/// file name and type come in `x-note-id`, `x-filename` and `x-mime` headers (percent-encoded).
#[tauri::command]
pub fn add_attachment(state: State<'_, AppState>, request: Request<'_>) -> CmdResult<Attachment> {
    let Some(bytes) = body_bytes(request.body()) else {
        return Err("No file data was received.".into());
    };
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(percent_decode)
            .filter(|v| !v.is_empty())
    };
    let store = state.store.lock().map_err(|_| "note store unavailable")?;
    store
        .add_attachment(
            &state.attachments_dir,
            header("x-note-id").as_deref(),
            &header("x-filename").unwrap_or_default(),
            &header("x-mime").unwrap_or_default(),
            &bytes,
        )
        .map_err(err)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachResult {
    pub(crate) attachments: Vec<Attachment>,
    /// Files that couldn't be added (e.g. too large), as user-facing messages.
    pub(crate) errors: Vec<String>,
}

/// Attach files from disk to a note. What can't be attached (a folder, a file that's too
/// large or can't be read) becomes a message in `errors`.
pub(crate) fn add_files(
    store: &Store,
    dir: &Path,
    note_id: &str,
    paths: &[PathBuf],
    result: &mut AttachResult,
) {
    for path in paths {
        if path.is_dir() {
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            result
                .errors
                .push(format!("“{name}” is a folder; only files can be attached."));
            continue;
        }
        match store.add_attachment_from_file(dir, Some(note_id), path) {
            Ok(a) => result.attachments.push(a),
            Err(e) => result.errors.push(e.to_string()),
        }
    }
}

/// [`add_files`], off the main thread.
pub(crate) async fn attach_paths(
    app: AppHandle,
    note_id: String,
    paths: Vec<PathBuf>,
) -> CmdResult<AttachResult> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let store = state.store.lock().map_err(|_| "note store unavailable")?;
        let mut result = AttachResult {
            attachments: Vec::new(),
            errors: Vec::new(),
        };
        add_files(
            &store,
            &state.attachments_dir,
            &note_id,
            &paths,
            &mut result,
        );
        Ok(result)
    })
    .await
    .map_err(err)?
}

/// Show the system file picker and attach the chosen files.
#[tauri::command]
pub async fn attach_files(app: AppHandle, note_id: String) -> CmdResult<AttachResult> {
    let (tx, rx) = oneshot::channel();
    app.dialog()
        .file()
        .set_title("Attach Files")
        .pick_files(move |files| {
            let _ = tx.send(files);
        });
    let Some(files) = rx.await.map_err(err)? else {
        return Ok(AttachResult {
            attachments: Vec::new(),
            errors: Vec::new(),
        });
    };
    let paths: Vec<PathBuf> = files
        .into_iter()
        .filter_map(|f| f.into_path().ok())
        .collect();
    attach_paths(app, note_id, paths).await
}

/// Paste from the system clipboard into a note: files copied in a file manager, or else
/// an image (a screenshot, a copied picture).
///
/// WebKitGTK doesn't hand these to the page (a pasted image arrives as an empty paste
/// event, copied files as an empty URI list), so the editor calls this when a paste
/// brings no text. Nothing attachable on the clipboard gives an empty result.
#[tauri::command]
pub async fn paste_from_clipboard(app: AppHandle, note_id: String) -> CmdResult<AttachResult> {
    let clip = clipboard_attachable(&app).await?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let store = state.store.lock().map_err(|_| "note store unavailable")?;
        let mut result = AttachResult {
            attachments: Vec::new(),
            errors: Vec::new(),
        };
        let dir = &state.attachments_dir;
        match clip {
            Clip::Files(paths) => add_files(&store, dir, &note_id, &paths, &mut result),
            Clip::Image(png) => {
                let a = store
                    .add_attachment(dir, Some(&note_id), "Pasted image.png", "image/png", &png)
                    .map_err(err)?;
                result.attachments.push(a);
            }
            Clip::Nothing => {}
        }
        Ok(result)
    })
    .await
    .map_err(err)?
}

/// What the clipboard holds that can be attached.
enum Clip {
    /// Local files, e.g. copied in a file manager.
    Files(Vec<PathBuf>),
    /// An image, as PNG bytes.
    Image(Vec<u8>),
    Nothing,
}

/// Read the clipboard (GTK's clipboard lives on the main thread): copied files first,
/// then an image.
#[cfg(target_os = "linux")]
async fn clipboard_attachable(app: &AppHandle) -> CmdResult<Clip> {
    use gtk::gdk;
    let (tx, rx) = oneshot::channel();
    app.run_on_main_thread(move || {
        let clipboard = gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD);
        clipboard.request_contents(
            &gdk::Atom::intern("text/uri-list"),
            move |clipboard, data| {
                let files = local_files(&String::from_utf8_lossy(&data.data()));
                if !files.is_empty() {
                    let _ = tx.send(Clip::Files(files));
                    return;
                }
                // Screenshots and browsers offer PNG: keep those bytes as they are.
                clipboard.request_contents(
                    &gdk::Atom::intern("image/png"),
                    move |clipboard, data| {
                        let png = data.data();
                        if !png.is_empty() {
                            let _ = tx.send(Clip::Image(png));
                            return;
                        }
                        // Any other image GTK can read (JPEG, BMP, …): convert it to PNG.
                        clipboard.request_image(move |_, pixbuf| {
                            let png = pixbuf.and_then(|p| p.save_to_bufferv("png", &[]).ok());
                            let _ = tx.send(png.map_or(Clip::Nothing, Clip::Image));
                        });
                    },
                );
            },
        );
    })
    .map_err(err)?;
    match tokio::time::timeout(std::time::Duration::from_secs(10), rx).await {
        Ok(clip) => Ok(clip.unwrap_or(Clip::Nothing)),
        Err(_) => Err("Reading the clipboard took too long.".into()),
    }
}

#[cfg(not(target_os = "linux"))]
async fn clipboard_attachable(_app: &AppHandle) -> CmdResult<Clip> {
    Ok(Clip::Nothing)
}

/// Local file paths from a text/uri-list (one URI per line, "#" lines are comments).
#[cfg(target_os = "linux")]
pub(crate) fn local_files(uri_list: &str) -> Vec<PathBuf> {
    uri_list
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .filter_map(|uri| gtk::glib::filename_from_uri(uri).ok().map(|(path, _)| path))
        .collect()
}

/// Open an attachment with the default app for its type.
#[tauri::command]
pub fn open_attachment(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<()> {
    let path = state
        .store
        .lock()
        .map_err(|_| "note store unavailable")?
        .attachment_path(&state.attachments_dir, &id)
        .map_err(err)?;
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|e| format!("Couldn't open the file: {e}"))
}

/// An image attachment's bytes, for Edit Image… (rotating, flipping and cropping happen in
/// the page; the result is added as a new attachment).
#[tauri::command]
pub async fn attachment_image(app: AppHandle, id: String) -> CmdResult<tauri::ipc::Response> {
    if !is_valid_id(&id) {
        return Err("That image wasn't found.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let (attachment, path) = {
            let store = state.store.lock().map_err(|_| "note store unavailable")?;
            let attachment = store.get_attachment(&id).map_err(err)?;
            let path = store
                .attachment_path(&state.attachments_dir, &id)
                .map_err(err)?;
            (attachment, path)
        };
        if !attachment.is_image() {
            return Err("That attachment isn't an image.".to_string());
        }
        let bytes = std::fs::read(&path).map_err(|e| format!("Couldn't read the image: {e}"))?;
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(err)?
}

/// Ask where to save a copy of an attachment, then copy it there. Returns whether it was saved.
#[tauri::command]
pub async fn save_attachment_as(app: AppHandle, id: String) -> CmdResult<bool> {
    let (attachment, source) = {
        let state = app.state::<AppState>();
        let store = state.store.lock().map_err(|_| "note store unavailable")?;
        let attachment = store.get_attachment(&id).map_err(err)?;
        let source = store
            .attachment_path(&state.attachments_dir, &id)
            .map_err(err)?;
        (attachment, source)
    };
    let (tx, rx) = oneshot::channel();
    app.dialog()
        .file()
        .set_title("Save a Copy")
        .set_file_name(&attachment.filename)
        .save_file(move |path| {
            let _ = tx.send(path);
        });
    let Some(target) = rx.await.map_err(err)? else {
        return Ok(false);
    };
    let target = target.into_path().map_err(err)?;
    tauri::async_runtime::spawn_blocking(move || std::fs::copy(&source, &target))
        .await
        .map_err(err)?
        .map_err(|e| format!("Couldn't save the file: {e}"))?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::{body_bytes, percent_decode};
    use tauri::ipc::InvokeBody;

    #[test]
    fn file_data_arrives_raw_or_as_a_list_of_numbers() {
        let raw = InvokeBody::Raw(vec![137, 80, 78, 71]);
        assert_eq!(body_bytes(&raw).as_deref(), Some(&[137u8, 80, 78, 71][..]));
        let listed = InvokeBody::Json(serde_json::json!([137, 80, 78, 71]));
        assert_eq!(
            body_bytes(&listed).as_deref(),
            Some(&[137u8, 80, 78, 71][..])
        );
        assert_eq!(
            body_bytes(&InvokeBody::Json(serde_json::json!([]))).as_deref(),
            Some(&[][..])
        );
        for not_bytes in [
            serde_json::json!({ "0": 137 }),
            serde_json::json!([1, 256]),
            serde_json::json!([1, -1]),
            serde_json::json!(["a"]),
        ] {
            assert!(body_bytes(&InvokeBody::Json(not_bytes)).is_none());
        }
    }

    /// Tauri talks to the window over its own `ipc:` address. Without it in the security
    /// rules, picture data can't be saved (rotate, Edit Image → Done: b12, b13).
    #[test]
    fn the_window_may_talk_to_tauri() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let csp = config["app"]["security"]["csp"].as_str().unwrap();
        let rule = |name: &str| {
            csp.split(';')
                .map(str::trim)
                .find_map(|d| d.strip_prefix(name)?.strip_prefix(' '))
                .unwrap_or_else(|| panic!("no {name} rule"))
                .split_whitespace()
                .collect::<Vec<_>>()
        };
        let connect = rule("connect-src");
        for needed in ["'self'", "ipc:", "http://ipc.localhost"] {
            assert!(
                connect.contains(&needed),
                "connect-src lacks {needed}: {connect:?}"
            );
        }
        // Pictures in notes, and in Markdown files in the Files window (b18).
        let img = rule("img-src");
        for needed in [
            "attachment:",
            "http://attachment.localhost",
            "mdpicture:",
            "http://mdpicture.localhost",
        ] {
            assert!(img.contains(&needed), "img-src lacks {needed}: {img:?}");
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn copied_files_are_read_from_a_uri_list() {
        use super::local_files;
        use std::path::PathBuf;
        let list = "# copied in Files\r\nfile:///home/me/My%20Report.pdf\r\nfile:///tmp/a.png\r\nhttps://example.com/x.png\r\n";
        assert_eq!(
            local_files(list),
            [
                PathBuf::from("/home/me/My Report.pdf"),
                PathBuf::from("/tmp/a.png")
            ]
        );
        assert!(local_files("").is_empty());
    }

    #[test]
    fn decodes_percent_encoded_file_names() {
        assert_eq!(percent_decode("caf%C3%A9%20menu.pdf"), "café menu.pdf");
        assert_eq!(percent_decode("plain.png"), "plain.png");
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(percent_decode("bad%zzescape"), "bad%zzescape");
    }
}
