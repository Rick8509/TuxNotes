//! Starting TuxNotes while it's already running ("Open With TuxNotes", the app grid) hands
//! over to the running one, which opens the files or shows its window
//! (tauri-plugin-single-instance). The desktop gives each start a one-time permission to bring
//! a window to the front, an activation token, but the plugin passes on only the arguments
//! and the folder. Without the token, GNOME left the window behind and said "TuxNotes is
//! ready" instead (b23). So when this start has a token, it hands over first, the same way the
//! plugin does, with the token added as an argument; the running TuxNotes uses it to bring its
//! window to the front.

use tauri::WebviewWindow;

/// The argument that carries the token to the running TuxNotes. It starts with "-", so
/// TuxNotes versions that don't know it skip it like any other option.
pub const TOKEN_ARG: &str = "--activation-token=";

/// The token the desktop gave this start of TuxNotes (Wayland, or X11's startup ID).
fn activation_token() -> Option<String> {
    ["XDG_ACTIVATION_TOKEN", "DESKTOP_STARTUP_ID"]
        .iter()
        .find_map(|name| std::env::var(name).ok().filter(|v| !v.is_empty()))
}

/// The token handed over among a second start's arguments.
pub fn token_from_args(args: &[String]) -> Option<&str> {
    args.iter()
        .find_map(|a| a.strip_prefix(TOKEN_ARG))
        .filter(|t| !t.is_empty())
}

/// When this start has a token and TuxNotes is already running: hand the arguments and the
/// token over to it and return true (this start then quits). Otherwise false: start as usual
/// (and the plugin still hands over if needed, without the token).
#[cfg(target_os = "linux")]
pub fn hand_over(identifier: &str) -> bool {
    let Some(token) = activation_token() else {
        return false;
    };
    // The plugin's D-Bus name and path for this app (tauri-plugin-single-instance, linux.rs).
    let name = format!("{identifier}.SingleInstance");
    let path = format!("/{}", name.replace('.', "/").replace('-', "_"));
    let Ok(connection) = zbus::blocking::Connection::session() else {
        return false;
    };
    let mut args: Vec<String> = std::env::args_os()
        .map(|a| a.to_string_lossy().into_owned())
        .collect();
    args.push(format!("{TOKEN_ARG}{token}"));
    let cwd = std::env::current_dir().unwrap_or_default();
    // Fails at once when no TuxNotes is running (nobody has the name).
    connection
        .call_method(
            Some(name.as_str()),
            path.as_str(),
            Some("org.SingleInstance.DBus"),
            "ExecuteCallback",
            &(args, cwd.to_string_lossy().as_ref()),
        )
        .is_ok()
}

#[cfg(not(target_os = "linux"))]
pub fn hand_over(_identifier: &str) -> bool {
    false
}

/// Show `window` and bring it to the front, with the token from a second start if there is one.
pub fn bring_to_front(window: &WebviewWindow, token: Option<&str>) {
    let _ = window.unminimize();
    let _ = window.show();
    #[cfg(target_os = "linux")]
    if let Some(token) = token {
        let (w, token) = (window.clone(), token.to_owned());
        if window
            .run_on_main_thread(move || present_with_token(&w, &token))
            .is_ok()
        {
            return;
        }
    }
    let _ = window.set_focus();
}

#[cfg(target_os = "linux")]
unsafe extern "C" {
    fn gdk_wayland_display_set_startup_notification_id(
        display: *mut gtk::gdk::ffi::GdkDisplay,
        startup_id: *const std::ffi::c_char,
    );
}

/// Give GTK the token, then present the window: GTK hands the token to the desktop with the
/// request to bring the window to the front (on Wayland, through xdg-activation).
#[cfg(target_os = "linux")]
fn present_with_token(window: &WebviewWindow, token: &str) {
    use gtk::glib::object::ObjectExt;
    use gtk::glib::translate::ToGlibPtr;
    use gtk::prelude::{GtkWindowExt, WidgetExt};
    let Ok(gtk_window) = window.gtk_window() else {
        let _ = window.set_focus();
        return;
    };
    let display = gtk_window.display();
    if display.type_().name() == "GdkWaylandDisplay" {
        if let Ok(id) = std::ffi::CString::new(token) {
            // SAFETY: a live GdkDisplay (a Wayland one, checked above) and a C string that
            // outlives the call; GTK copies it.
            unsafe {
                gdk_wayland_display_set_startup_notification_id(
                    display.to_glib_none().0,
                    id.as_ptr(),
                )
            };
        }
    } else {
        // X11: the startup ID carries the time of the click that started TuxNotes.
        gtk_window.set_startup_id(token);
    }
    gtk_window.present();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_token_travels_as_an_option_files_ignore() {
        let args: Vec<String> = ["tuxnotes", "/home/me/a.md", "--activation-token=abc_123"]
            .map(String::from)
            .to_vec();
        assert_eq!(token_from_args(&args), Some("abc_123"));
        assert_eq!(token_from_args(&args[..2]), None);
        assert_eq!(token_from_args(&["x".into(), TOKEN_ARG.into()]), None);
        // Only the file is opened, not the token.
        let dir = std::env::temp_dir();
        let file = dir.join(format!("tuxnotes-instance-{}.md", std::process::id()));
        std::fs::write(&file, "x").unwrap();
        let with_file = vec![
            "tuxnotes".to_string(),
            file.display().to_string(),
            format!("{TOKEN_ARG}abc"),
        ];
        assert_eq!(
            crate::files::paths_from_args(&with_file, &dir),
            vec![std::fs::canonicalize(&file).unwrap()]
        );
        let _ = std::fs::remove_file(&file);
    }
}
