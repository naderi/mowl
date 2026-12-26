// Emits `settings.example.toml` next to the built executable on every build.
// Wired into `build.beforeBuildCommand` in src-tauri/tauri.conf.json, so it runs
// for both `tauri dev` and `tauri build`. Never fails the build — worst case it
// logs a warning and exits 0.

import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const CONTENT = `# Mowl — example configuration
#
# Copy this file to "settings.toml" in the same folder and edit it. Mowl also
# creates and maintains settings.toml on its own; hand edits are picked up within
# about a second, no restart needed. Every key is optional and falls back to the
# default shown here.

# --- appearance & behaviour (safe to hand-edit) ---
# All of these can also be changed from the in-app settings screen (the settings
# button in the toolbar, or Ctrl/Cmd+,).

language = "system"         # "system" (follow the OS) | a language code: "en", "de", "es", …
theme = "system"            # "system" | "light" | "dark" (or a legacy theme file name directly)
light_theme = ""            # colour theme for light mode ("" = default Light, or e.g. "github-light", "catppuccin-latte")
dark_theme = ""             # colour theme for dark mode ("" = default Dark, or e.g. "github-dark", "dracula")
direction = "ltr"           # "ltr" | "rtl" — default for new tabs (each file keeps its own direction)
spellcheck = true           # spell-check squiggles in the WYSIWYG editor
quit_on_escape = false      # when true, pressing Esc quits the app
quit_on_last_tab = false    # when true, closing the last tab quits the app instead of opening a blank one
list_marker = "*"           # bullet-list marker written on save: "*" | "-" | "+"
show_path = false           # show the full file path in the title bar, not just the name
source_highlight = true     # colour Markdown syntax in the source view
diagram_engine = "pele"       # "pele" (small and fast, falls back to Mermaid for what it cannot draw) | "mermaid"
open_last_session = true    # reopen the previous session's tabs on startup
always_show_tabbar = false  # keep the tab bar visible even with only one file open
print_page_numbers = true   # page number at the bottom of printed / PDF pages

editor_font = ""            # WYSIWYG font family ("" = built-in default)
editor_font_size = 16       # base editor size in px (headings scale from this)
source_font = ""            # Markdown source-view font ("" = built-in monospace)
source_font_size = 15       # source-view size in px
narrow_column = false       # formatted view: limit the text to a reading column (toolbar button / Ctrl+R)
narrow_width = 38           # width of the reading column in em (20-200)
accent = ""                 # accent colour, e.g. "#0969da" ("" = default)
auto_check_updates = true    # look for a newer release at startup, at most once a day (Windows)

# --- keyboard shortcuts (safe to hand-edit) ---
# Also editable in the settings screen: click a field, then press the new keys.
# Format: optional Mod / Alt / Shift, then one key — "Mod+Shift+S". Mod is Ctrl
# (or Cmd on macOS). A shortcut needs Mod or Alt (or be an F-key); Ctrl+0..7,
# Ctrl+K, Alt+1..9 and the clipboard/undo keys are fixed. Invalid entries fall
# back to the default.

[shortcuts]
new_tab = "Mod+N"
open = "Mod+O"
save = "Mod+S"
save_as = "Mod+Shift+S"
close_tab = "Mod+W"
next_tab = "Mod+Tab"
prev_tab = "Mod+Shift+Tab"
export = "Mod+E"
toggle_source = "Mod+Shift+C"
find = "Mod+F"
replace = "Mod+H"
emoji = "Mod+."
settings = "Mod+,"

# --- written and managed by Mowl — no need to touch these ---
# open_files = []            # files to reopen on next launch (session restore)
# open_dirs = []             # "ltr"/"rtl" per open_files entry (per-file direction)
# active_tab = 0             # index into open_files of the active tab
# last_update_check = 0       # when the update check last ran (Unix seconds)
# [window]                   # width / height / x / y / maximized
`;

let wrote = 0;
for (const profile of ["release", "debug"]) {
  const dir = join(root, "src-tauri", "target", profile);
  // Only seed a profile dir that exists, but always ensure `release` (a clean
  // `tauri build` creates it right after this hook runs).
  if (!existsSync(dir) && profile !== "release") continue;
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "settings.example.toml"), CONTENT);
    wrote++;
  } catch (err) {
    console.warn(`[settings-example] skipped ${profile}: ${err.message}`);
  }
}
console.log(`[settings-example] wrote settings.example.toml (${wrote} location(s))`);
