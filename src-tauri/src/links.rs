//! Opening web and mail links in the default app (b9).
//!
//! Handed to `xdg-open` (Tauri's opener), a link starts the browser without the desktop's
//! permission to come to the front, so on GNOME a running browser opened the page behind
//! TuxNotes. Opened through GTK instead, the desktop gives that one-time permission (an
//! activation token) for the click that asked for it, and the browser comes to the front.
//! If that fails, the link is opened the old way.

use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

type CmdResult<T> = Result<T, String>;

/// Links TuxNotes opens: web, mail and phone ones (as `isOpenableUrl` in src/lib/links.ts).
fn is_openable(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    ["http:", "https:", "mailto:", "tel:"]
        .iter()
        .any(|scheme| lower.starts_with(scheme))
}

/// Open `url` in the default app. Blocks until it's handed over (briefly); not for the
/// main thread's async code.
pub fn open(app: &AppHandle, url: &str) -> CmdResult<()> {
    if !is_openable(url) {
        return Err("TuxNotes only opens web, mail and phone links.".into());
    }
    #[cfg(target_os = "linux")]
    match launch_on_main_thread(app, url) {
        Ok(()) => return Ok(()),
        Err(e) => log::warn!("couldn't open the link through GTK ({e}); trying xdg-open"),
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| e.to_string())
}

/// A link clicked in TuxNotes (a note, a Markdown page, a Word document, a button).
#[tauri::command]
pub async fn open_link(app: AppHandle, url: String) -> CmdResult<()> {
    tauri::async_runtime::spawn_blocking(move || open(&app, &url))
        .await
        .map_err(|e| e.to_string())?
}

/// GTK lives on the main thread: launch there and wait for the outcome.
#[cfg(target_os = "linux")]
fn launch_on_main_thread(app: &AppHandle, url: &str) -> CmdResult<()> {
    if gtk::is_initialized_main_thread() {
        return launch(url);
    }
    let (tx, rx) = std::sync::mpsc::channel();
    let url = url.to_owned();
    app.run_on_main_thread(move || {
        let _ = tx.send(launch(&url));
    })
    .map_err(|e| e.to_string())?;
    rx.recv_timeout(std::time::Duration::from_secs(10))
        .map_err(|_| "the window didn't answer".to_string())?
}

/// Open `url` with GDK's launch context, which asks the desktop for the permission to come
/// to the front (on Wayland, an xdg-activation token for the latest click in TuxNotes) and
/// gives it to the app it starts.
#[cfg(target_os = "linux")]
fn launch(url: &str) -> CmdResult<()> {
    let display = gtk::gdk::Display::default().ok_or("no display")?;
    let context = display.app_launch_context().ok_or("no launch context")?;
    gtk::gio::AppInfo::launch_default_for_uri(url, Some(&context)).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_only_web_mail_and_phone_links() {
        for url in [
            "https://example.com",
            "HTTP://example.com/a b",
            "mailto:me@example.com",
            "tel:+911234",
        ] {
            assert!(is_openable(url), "{url}");
        }
        for url in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "/home/me/notes.txt",
            "ftp://example.com",
            "",
        ] {
            assert!(!is_openable(url), "{url}");
        }
    }
}
