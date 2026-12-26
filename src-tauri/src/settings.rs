//! `settings.toml` — the single settings file, next to the executable (or in the
//! OS config dir when the program folder is read-only). Holds both app-managed
//! state (window, open tabs) and hand-editable preferences (theme, fonts,
//! accent). External edits are picked up live by `watch()`.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::portable;

pub const SETTINGS_CHANGED_EVENT: &str = "settings-changed";

/// (size, mtime-millis) — a cheap change signature for `settings.toml`.
pub type Signature = (u64, u128);
pub type LastWrite = Arc<Mutex<Option<Signature>>>;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct WindowState {
    pub width: f64,
    pub height: f64,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub maximized: bool,
}

impl Default for WindowState {
    fn default() -> Self {
        Self {
            width: 900.0,
            height: 680.0,
            x: None,
            y: None,
            maximized: false,
        }
    }
}

/// Keyboard shortcuts, e.g. "Mod+Shift+S" (`Mod` = Ctrl or Cmd). The frontend
/// validates and normalises these; here they are just strings.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct ShortcutSettings {
    pub new_tab: String,
    pub open: String,
    pub save: String,
    pub save_as: String,
    pub close_tab: String,
    pub next_tab: String,
    pub prev_tab: String,
    pub export: String,
    pub toggle_source: String,
    pub find: String,
    pub replace: String,
    pub emoji: String,
    pub settings: String,
}

impl Default for ShortcutSettings {
    fn default() -> Self {
        Self {
            new_tab: "Mod+N".to_string(),
            open: "Mod+O".to_string(),
            save: "Mod+S".to_string(),
            save_as: "Mod+Shift+S".to_string(),
            close_tab: "Mod+W".to_string(),
            next_tab: "Mod+Tab".to_string(),
            prev_tab: "Mod+Shift+Tab".to_string(),
            export: "Mod+E".to_string(),
            toggle_source: "Mod+Shift+C".to_string(),
            find: "Mod+F".to_string(),
            replace: "Mod+H".to_string(),
            emoji: "Mod+.".to_string(),
            settings: "Mod+,".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    // --- hand-editable preferences ---
    /// UI language: "system" (OS locale) or the code of a file in the `lang` folder ("en", "de", …)
    pub language: String,
    /// "system" | "light" | "dark", or (legacy) the file name of a colour theme directly.
    pub theme: String,
    /// Colour theme used in light mode ("" = built-in Light, or a light theme id from `Themes`).
    pub light_theme: String,
    /// Colour theme used in dark mode ("" = built-in Dark, or a dark theme id from `Themes`).
    pub dark_theme: String,
    /// "ltr" | "rtl" — base writing direction of the editor.
    pub direction: String,
    pub spellcheck: bool,
    /// When true, pressing Esc quits the app.
    pub quit_on_escape: bool,
    /// When true, closing the last tab quits the app instead of opening a blank tab.
    pub quit_on_last_tab: bool,
    /// Bullet-list marker written on save: "*", "-" or "+".
    pub list_marker: String,
    /// Show the full file path (not just the file name) in the editor header.
    pub show_path: bool,
    /// Colour Markdown syntax in the source view.
    pub source_highlight: bool,
    /// Engine that draws mermaid code blocks: "pele" (small and fast; falls back to Mermaid when it cannot draw a diagram) | "mermaid".
    pub diagram_engine: String,
    /// Reopen the previous session's tabs on startup.
    pub open_last_session: bool,
    /// Keep the tab bar visible even when only one file is open.
    pub always_show_tabbar: bool,
    /// Print the page number ("1 / 5") at the bottom of every printed / PDF page.
    pub print_page_numbers: bool,
    /// WYSIWYG editor font family ("" = built-in default).
    pub editor_font: String,
    /// Base editor font size in px (headings scale from this).
    pub editor_font_size: u16,
    /// Markdown source-view font family ("" = built-in monospace).
    pub source_font: String,
    pub source_font_size: u16,
    /// Preview: limit the text to a reading column (like MowlView / eReader) instead of the full window width.
    pub narrow_column: bool,
    /// Width of that reading column in em (20-200; the toolbar slider covers 20-120).
    pub narrow_width: u16,
    /// Accent colour ("" = default), e.g. "#0969da".
    pub accent: String,
    /// Check GitHub for a newer release at startup (at most once a day).
    pub auto_check_updates: bool,

    // --- app-managed state ---
    /// Files to reopen on next launch (session restore).
    pub open_files: Vec<PathBuf>,
    /// Writing direction ("ltr"|"rtl") per entry in `open_files`, so a restored
    /// tab keeps the orientation it had. Shorter/longer than `open_files` is fine.
    pub open_dirs: Vec<String>,
    /// Index into `open_files` of the tab that was active.
    pub active_tab: usize,
    /// When the last update check ran (Unix seconds); throttles the startup check.
    pub last_update_check: u64,
    /// User-configurable shortcuts (a `[shortcuts]` table; hand-editable).
    pub shortcuts: ShortcutSettings,
    pub window: WindowState,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            language: "system".to_string(),
            theme: "system".to_string(),
            light_theme: String::new(),
            dark_theme: String::new(),
            direction: "ltr".to_string(),
            spellcheck: true,
            quit_on_escape: false,
            quit_on_last_tab: false,
            list_marker: "*".to_string(),
            show_path: false,
            source_highlight: true,
            diagram_engine: "pele".to_string(),
            open_last_session: true,
            always_show_tabbar: false,
            print_page_numbers: true,
            editor_font: String::new(),
            editor_font_size: 16,
            source_font: String::new(),
            source_font_size: 15,
            narrow_column: false,
            narrow_width: 38,
            accent: String::new(),
            auto_check_updates: true,
            open_files: Vec::new(),
            open_dirs: Vec::new(),
            active_tab: 0,
            last_update_check: 0,
            shortcuts: ShortcutSettings::default(),
            window: WindowState::default(),
        }
    }
}

/// Where settings live and whether that location is the portable program folder.
#[derive(Debug, Clone)]
pub struct Store {
    pub path: PathBuf,
    pub portable: bool,
}

impl Store {
    /// Decide the settings location once at startup.
    pub fn locate() -> Self {
        if let Some(dir) = portable::portable_dir() {
            if portable::is_writable(&dir) {
                return Self {
                    path: dir.join("settings.toml"),
                    portable: true,
                };
            }
        }

        let base = portable::config_base().unwrap_or_else(std::env::temp_dir);
        let dir = base.join("Mowl");
        let _ = std::fs::create_dir_all(&dir);
        Self {
            path: dir.join("settings.toml"),
            portable: false,
        }
    }

    pub fn load(&self) -> Settings {
        std::fs::read_to_string(&self.path)
            .ok()
            .and_then(|raw| toml::from_str(&raw).ok())
            .unwrap_or_default()
    }

    /// Write settings; returns the signature of the file just written.
    pub fn save(&self, settings: &Settings) -> anyhow::Result<Signature> {
        let body = toml::to_string_pretty(settings)?;
        if let Some(parent) = self.path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(&self.path, body)?;
        Ok(signature(&self.path).unwrap_or((0, 0)))
    }
}

fn signature(path: &Path) -> Option<Signature> {
    let meta = std::fs::metadata(path).ok()?;
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0);
    Some((meta.len(), mtime))
}

/// Poll `settings.toml` once a second; when it changes on disk from something
/// other than our own last write (i.e. a hand edit), reload and emit
/// `settings-changed` so the UI can update without a restart.
pub fn watch(path: PathBuf, last_write: LastWrite, app: AppHandle) {
    let mut seen = signature(&path);
    loop {
        std::thread::sleep(Duration::from_millis(1000));
        let now = signature(&path);
        if now == seen {
            continue;
        }
        seen = now;
        if now.is_some() && *last_write.lock().unwrap() == now {
            continue; // this was our own save
        }
        if let Ok(raw) = std::fs::read_to_string(&path) {
            if let Ok(settings) = toml::from_str::<Settings>(&raw) {
                let _ = app.emit(SETTINGS_CHANGED_EVENT, settings);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_round_trip_through_toml() {
        let mut s = Settings::default();
        s.shortcuts.save = "Mod+Alt+S".to_string();
        s.quit_on_last_tab = true;
        s.light_theme = "catppuccin-latte".to_string();
        s.dark_theme = "catppuccin-mocha".to_string();
        let raw = toml::to_string_pretty(&s).unwrap();
        let back: Settings = toml::from_str(&raw).unwrap();
        assert!(back.quit_on_last_tab);
        assert_eq!(back.light_theme, "catppuccin-latte");
        assert_eq!(back.dark_theme, "catppuccin-mocha");
        assert_eq!(back.shortcuts.save, "Mod+Alt+S");
        assert_eq!(back.shortcuts.toggle_source, "Mod+Shift+C");
        assert_eq!(back.shortcuts.next_tab, "Mod+Tab");
        assert_eq!(back.shortcuts.prev_tab, "Mod+Shift+Tab");
    }

    #[test]
    fn partial_shortcuts_table_keeps_other_defaults() {
        let s: Settings = toml::from_str("[shortcuts]
find = \"Mod+G\"
").unwrap();
        assert_eq!(s.shortcuts.find, "Mod+G");
        assert_eq!(s.shortcuts.replace, "Mod+H");
        assert_eq!(s.shortcuts.next_tab, "Mod+Tab");
        assert_eq!(s.shortcuts.prev_tab, "Mod+Shift+Tab");
    }

    #[test]
    fn settings_without_shortcuts_table_still_load() {
        let s: Settings = toml::from_str("theme = \"dark\"
").unwrap();
        assert_eq!(s.shortcuts.open, "Mod+O");
        assert!(!s.quit_on_last_tab);
        assert!(s.light_theme.is_empty());
        assert!(s.dark_theme.is_empty());
        assert_eq!(s.shortcuts.next_tab, "Mod+Tab");
        assert_eq!(s.shortcuts.prev_tab, "Mod+Shift+Tab");
    }
}
