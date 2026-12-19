mod assets;
mod commands;
mod export;
mod langs;
mod mdfmt;
mod portable;
mod settings;
mod shell_integration;
mod themes;
mod update;

use std::path::Path;
use std::sync::{Arc, Mutex};

use tauri::{Emitter, Manager};

use settings::{LastWrite, Store};

pub struct AppState {
    pub store: Mutex<Store>,
    /// Signature of the file the app itself last wrote — lets the watcher ignore
    /// our own saves and only react to external hand edits.
    pub last_write: LastWrite,
}

/// First existing Markdown-ish file among CLI args (from "Open with" / file
/// associations). `args` includes argv[0], which is skipped.
pub fn file_arg(args: &[String]) -> Option<String> {
    open_arg(args).map(|o| o.path)
}

/// A file from the command line with an optional cursor position (1-based line and column).
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
pub struct OpenArg {
    pub path: String,
    pub line: Option<usize>,
    pub col: Option<usize>,
}

/// `LINE` or `LINE:COL` (both from 1).
fn parse_pos(s: &str) -> Option<(usize, Option<usize>)> {
    let mut it = s.split(':');
    let line = it.next()?.trim().parse::<usize>().ok().filter(|l| *l > 0)?;
    let col = it.next().and_then(|c| c.trim().parse::<usize>().ok()).filter(|c| *c > 0);
    Some((line, col))
}

/// `file`, `file:LINE` or `file:LINE:COL` (a colon in the name itself, like a drive letter, stays part of the path).
fn split_pos(arg: &str) -> (String, Option<(usize, Option<usize>)>) {
    if is_markdown_file(arg) {
        return (arg.to_string(), None);
    }
    let mut rest = arg;
    let mut nums = Vec::new();
    for _ in 0..2 {
        match rest.rsplit_once(':') {
            Some((head, tail)) if tail.parse::<usize>().is_ok() => {
                nums.push(tail.parse::<usize>().unwrap());
                rest = head;
            }
            _ => break,
        }
    }
    nums.reverse();
    if nums.is_empty() || nums[0] == 0 || !is_markdown_file(rest) {
        return (arg.to_string(), None);
    }
    (rest.to_string(), Some((nums[0], nums.get(1).copied().filter(|c| *c > 0))))
}

/// The first Markdown file among the arguments (argv[0] is skipped) with its position: `file:LINE:COL`, or
/// `-g LINE:COL` / `--goto LINE:COL` / `--goto=LINE:COL` in front of the file.
pub fn open_arg(args: &[String]) -> Option<OpenArg> {
    let mut pending = None;
    let mut it = args.iter().skip(1);
    while let Some(a) = it.next() {
        if a == "-g" || a == "--goto" {
            pending = it.next().and_then(|s| parse_pos(s));
        } else if let Some(spec) = a.strip_prefix("--goto=") {
            pending = parse_pos(spec);
        } else {
            let (path, pos) = split_pos(a);
            if is_markdown_file(&path) {
                let pos = pos.or(pending);
                return Some(OpenArg { path, line: pos.map(|p| p.0), col: pos.and_then(|p| p.1) });
            }
        }
    }
    None
}

fn is_markdown_file(arg: &str) -> bool {
    let p = Path::new(arg);
    p.is_file()
        && matches!(
            p.extension()
                .and_then(|e| e.to_str())
                .map(str::to_ascii_lowercase)
                .as_deref(),
            Some("md") | Some("markdown") | Some("mdx") | Some("txt") | Some("mmd") | Some("mermaid")
        )
}

#[cfg(test)]
mod open_arg_tests {
    use super::*;

    fn args(v: &[&str]) -> Vec<String> {
        std::iter::once("mowl").chain(v.iter().copied()).map(String::from).collect()
    }

    #[test]
    fn position_after_the_file_name() {
        let f = std::env::temp_dir().join("mowl_open_arg_test.md");
        std::fs::write(&f, "# t\n").unwrap();
        let p = f.to_string_lossy().to_string();
        let o = open_arg(&args(&[&format!("{p}:12:5")])).unwrap();
        assert_eq!((o.path.as_str(), o.line, o.col), (p.as_str(), Some(12), Some(5)));
        let o = open_arg(&args(&[&format!("{p}:7")])).unwrap();
        assert_eq!((o.line, o.col), (Some(7), None));
        let o = open_arg(&args(&["--goto", "3:4", &p])).unwrap();
        assert_eq!((o.line, o.col), (Some(3), Some(4)));
        let o = open_arg(&args(&["-g", "9", &p])).unwrap();
        assert_eq!((o.line, o.col), (Some(9), None));
        let o = open_arg(&args(&[&p])).unwrap();
        assert_eq!((o.line, o.col), (None, None));
        assert!(open_arg(&args(&["nothing.md:3"])).is_none());
        std::fs::remove_file(f).ok();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let store = Store::locate();

    // Portable install on Windows: keep the WebView2 cache inside the program
    // folder instead of %LOCALAPPDATA%. Must be set before the webview starts.
    #[cfg(target_os = "windows")]
    if store.portable {
        if let Some(dir) = portable::portable_dir() {
            let data = dir.join("data").join("webview2");
            if std::fs::create_dir_all(&data).is_ok() {
                std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", &data);
            }
        }
    }

    let settings_path = store.path.clone();
    let last_write: LastWrite = Arc::new(Mutex::new(None));
    let watcher_last_write = last_write.clone();

    tauri::Builder::default()
        // single-instance must be registered first
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(open) = open_arg(&argv) {
                let _ = app.emit("open-file", open);
            }
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState {
            store: Mutex::new(store),
            last_write,
        })
        .setup(move |app| {
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                settings::watch(settings_path, watcher_last_write, handle)
            });
            std::thread::spawn(shell_integration::repair_stale);
            std::thread::spawn(update::cleanup_old);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::save_settings,
            commands::list_themes,
            commands::set_title_bar,
            commands::read_document,
            commands::write_document,
            commands::render_html,
            commands::read_image_data_url,
            commands::open_with_status,
            commands::register_open_with,
            commands::unregister_open_with,
            commands::load_languages,
            commands::sync_languages,
            commands::update_supported,
            commands::check_for_update,
            commands::download_update,
            commands::install_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
