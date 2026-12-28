import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow, LogicalSize, LogicalPosition } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { open, save, ask, message } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";

import { Editor } from "./editor";
import { isBareMermaid, wrapBareMermaid, unwrapBareMermaid, setDiagramEngine, type DiagramEngine } from "./mermaid";
import { TabBar, baseName, type Tab } from "./tabs";
import { attachSourceHighlight } from "./source-highlight";
import {
  applyTheme,
  isColourTheme,
  loadColourThemes,
  nextTheme,
  onSystemThemeChange,
  themeIconKey,
  type ThemePref,
} from "./theme";
import { FindBar, type FindStatus, type FindTarget } from "./find-bar";
import { EmojiPicker } from "./emoji";
import { SettingsPanel, type SettingKey } from "./settings-panel";
import { UpdateController } from "./update";
import {
  eventKey,
  findShortcutAction,
  formatShortcut,
  withDefaultShortcuts,
  type ShortcutAction,
  type ShortcutSettings,
} from "./shortcuts";
import { isListMarker, type ListMarker } from "./markdown-serializer";
import type { BlockActionId } from "./block-menu";
import {
  t,
  setLang,
  onLangChange,
  applyStaticI18n,
  setLanguages,
  availableLanguages,
  type LangFile,
  type LangPref,
} from "./i18n";

interface WindowState {
  width: number;
  height: number;
  x: number | null;
  y: number | null;
  maximized: boolean;
}

interface Settings {
  /** UI language: "system" (OS locale) or the code of a language file, e.g. "en", "de". */
  language: LangPref;
  theme: ThemePref;
  /** Default writing direction for new tabs; per-file direction lives on each tab. */
  direction: "ltr" | "rtl";
  spellcheck: boolean;
  quit_on_escape: boolean;
  quit_on_last_tab: boolean;
  /** Bullet-list marker written on save: "*", "-" or "+". */
  list_marker: ListMarker;
  /** Show the full file path (not just the name) in the editor header. */
  show_path: boolean;
  source_highlight: boolean;
  /** Engine for ```mermaid blocks: "pele" (falls back to Mermaid on failure) | "mermaid". */
  diagram_engine: DiagramEngine;
  /** Reopen the previous session's tabs on startup. */
  open_last_session: boolean;
  /** Keep the tab bar visible even when only one file is open. */
  always_show_tabbar: boolean;
  show_menubar: boolean;
  /** Page numbers at the bottom of printed / PDF pages. */
  print_page_numbers: boolean;
  editor_font: string;
  editor_font_size: number;
  source_font: string;
  source_font_size: number;
  /** Reading column in the formatted view (instead of the full window width). */
  narrow_column: boolean;
  /** Width of the reading column in em (20-200; the slider covers 20-120). */
  narrow_width: number;
  accent: string;
  /** Check GitHub for a newer release at startup (at most once a day). */
  auto_check_updates: boolean;
  open_files: string[];
  /** "ltr"/"rtl" per open_files entry — restores per-file direction. */
  open_dirs: ("ltr" | "rtl")[];
  active_tab: number;
  /** Unix seconds of the last update check. */
  last_update_check: number;
  shortcuts: ShortcutSettings;
  window: WindowState;
}

interface OpenWithStatus {
  available: boolean;
  registered: boolean;
}

interface SettingsPayload {
  settings: Settings;
  portable: boolean;
  location: string;
  open_with: string | null;
  /** Cursor position that came with it on the command line (file:LINE:COL), from 1. */
  open_line: number | null;
  open_col: number | null;
  version: string;
}

const win = getCurrentWindow();
const editorHost = document.getElementById("editor") as HTMLElement;
const sourceEl = document.getElementById("source") as HTMLTextAreaElement;
const sourceWrap = document.getElementById("source-wrap") as HTMLElement;
const sourceHl = attachSourceHighlight(sourceEl, document.getElementById("source-hl") as HTMLElement);
const editor = new Editor(editorHost);
const tabBar = new TabBar(document.getElementById("tabs") as HTMLElement);
const findBar = new FindBar(editorHost);
const emojiPicker = new EmojiPicker();
const settingsPanel = new SettingsPanel(() => settings);
const updater = new UpdateController({
  autoCheck: () => settings.auto_check_updates !== false,
  lastCheck: () => Number(settings.last_update_check) || 0,
  setLastCheck: (seconds) => {
    settings.last_update_check = seconds;
    persistSoon();
  },
  prepareExit: async () => {
    if (closing) return false;
    if (tabBar.tabs.some((tab) => tab.dirty)) {
      const go = await ask(t("update.unsavedInstall"), { title: "Mowl", kind: "warning" });
      if (!go) return false;
    }
    await captureGeometry();
    await flushSettings();
    return true;
  },
  syncLanguages: () => syncLanguages(),
  languagesMissing: () => availableLanguages().length <= 1,
});

let settings: Settings;
let switching = 0;
let sourceMode = false;
let persistTimer: number | undefined;

/** Current document text, from whichever view is active. */
function readView(): string {
  return sourceMode ? sourceEl.value : editor.getMarkdown();
}

/** Load `md` into the active view (and restore a scroll offset). */
function writeView(md: string, scrollTop = 0): void {
  if (sourceMode) {
    sourceEl.value = md;
    sourceHl.refresh();
    sourceEl.scrollTop = scrollTop;
    return;
  }
  switching++;
  editor.setContent(md);
  requestAnimationFrame(() => {
    editorHost.scrollTop = scrollTop;
    switching = Math.max(0, switching - 1);
  });
}

function viewScrollTop(): number {
  return (sourceMode ? sourceEl : editorHost).scrollTop;
}

/** How far the visible view is scrolled, as a 0..1 fraction of its range.
 *  Used to carry the reading position across a source/preview toggle. */
function viewScrollFraction(): number {
  const el = sourceMode ? sourceEl : editorHost;
  const range = el.scrollHeight - el.clientHeight;
  if (range <= 0) return 0;
  return Math.min(1, Math.max(0, el.scrollTop / range));
}

/** Scroll the visible view to `frac` (0..1) of its range. The editor's height
 *  only settles after layout, so defer a frame there; the textarea is ready
 *  synchronously but must be set after `.focus()` (which scrolls its caret). */
function applyScrollFraction(frac: number): void {
  const el = sourceMode ? sourceEl : editorHost;
  const run = () => {
    const range = el.scrollHeight - el.clientHeight;
    el.scrollTop = range > 0 ? Math.round(frac * range) : 0;
  };
  if (sourceMode) run();
  else requestAnimationFrame(run);
}

/** Push the appearance-related settings into CSS custom properties. */
function applyAppearance(): void {
  const s = document.documentElement.style;
  const setOrClear = (name: string, value: string) => {
    const v = (value ?? "").trim();
    if (v) s.setProperty(name, v);
    else s.removeProperty(name);
  };
  s.setProperty("--editor-font-size", `${settings.editor_font_size || 16}px`);
  s.setProperty("--source-font-size", `${settings.source_font_size || 15}px`);
  setOrClear("--editor-font", settings.editor_font);
  setOrClear("--source-font", settings.source_font);
  setOrClear("--accent", settings.accent);
  const mb = document.getElementById("menubar");
  if (mb) mb.hidden = !settings.show_menubar;
  applyColumn();
}

const COL_MIN = 20;
const COL_MAX = 200;
const COL_SLIDER_MAX = 120;

/** Reading column: on/off and width in em; the toolbar group is only shown in the formatted view. */
function applyColumn(): void {
  const em = Math.max(COL_MIN, Math.min(Number(settings.narrow_width) || 38, COL_MAX));
  const on = !!settings.narrow_column;
  const app = document.getElementById("app");
  app?.classList.toggle("narrow", on);
  document.documentElement.style.setProperty("--column-em", String(em));
  const slider = document.getElementById("width-slider") as HTMLInputElement | null;
  if (slider) {
    slider.value = String(Math.min(em, COL_SLIDER_MAX));
    slider.style.setProperty("--fill", `${((Math.min(em, COL_SLIDER_MAX) - COL_MIN) * 100) / (COL_SLIDER_MAX - COL_MIN)}%`);
  }
  document.getElementById("btn-width")?.classList.toggle("active", !on);
  const group = document.getElementById("width-group");
  if (group) group.hidden = sourceMode;
}

function setColumnWidth(em: number, save: boolean): void {
  settings.narrow_width = Math.max(COL_MIN, Math.min(Math.round(em), COL_MAX));
  settings.narrow_column = true;
  applyColumn();
  if (save) persistSoon();
}

function toggleColumn(): void {
  if (sourceMode) return;
  settings.narrow_column = !settings.narrow_column;
  applyColumn();
  persistSoon();
}

/** Apply the theme setting; code blocks switch between CodeMirror's own colours and the colour theme's, which needs a rebuilt editor. */
function applyThemeSetting(): void {
  applyTheme(settings.theme);
  const changed = editor.setColourCode(isColourTheme(settings.theme));
  if (changed && !sourceMode && /^\s*(```|~~~)/m.test(editor.getMarkdown())) {
    switching++;
    void editor
      .reload()
      .then(() => {
        applyDirection(tabBar.active?.direction ?? "ltr");
        editor.setSpellcheck(settings.spellcheck);
      })
      .finally(() => {
        switching = Math.max(0, switching - 1);
      });
  }
}

function applyDirection(dir: "ltr" | "rtl"): void {
  editor.setDirection(dir);
  editorHost.dir = dir;
  sourceEl.dir = dir;
  document.getElementById("btn-ltr")?.classList.toggle("active", dir === "ltr");
  document.getElementById("btn-rtl")?.classList.toggle("active", dir === "rtl");
}

/** Switch the UI language and refresh every visible string. */
function applyLanguage(pref: LangPref): void {
  setLang(pref); // fires the onLangChange handler below (no-op if unchanged)
}

// One place to re-render every translatable surface after a language change.
onLangChange(() => {
  applyStaticI18n();
  editor.retranslate();
  findBar.retranslate();
  emojiPicker.retranslate();
  settingsPanel.retranslate();
  tabBar.render();
  updateThemeButton();
  updateShortcutTitles();
  updater.retranslate();
  updateTitle();
});

function setDirection(dir: "ltr" | "rtl"): void {
  const tab = tabBar.active;
  if (!tab || tab.direction === dir) return;
  tab.direction = dir;
  applyDirection(dir);
  persistSoon();
}

/** Guess a document's writing direction from its first strong-directional
 *  character (the Unicode bidi "first strong" heuristic). Cheap: stops at the
 *  first letter and only scans the head of the document. */
// Hebrew + Arabic (base, supplement, extended-A, presentation forms A/B). The range
// stops at U+FEFE: U+FEFF is the BOM / zero-width no-break space, not a letter.
const RTL_CHAR =
  /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB1D-\uFB4F\uFB50-\uFDFF\uFE70-\uFEFE]/;
// Latin + Latin-1/Extended + Greek + Cyrillic.
const LTR_CHAR = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/;
function detectDirection(text: string): "ltr" | "rtl" {
  for (const ch of text.slice(0, 4000)) {
    if (RTL_CHAR.test(ch)) return "rtl";
    if (LTR_CHAR.test(ch)) return "ltr";
  }
  return settings?.direction === "rtl" ? "rtl" : "ltr";
}

function stem(path: string | null): string {
  return baseName(path).replace(/\.[^.]+$/, "") || "document";
}

function updateTitle(): void {
  const tab = tabBar.active;
  const mark = tab?.dirty ? "• " : "";
  const name = baseName(tab?.path ?? null);
  const shown = settings?.show_path && tab?.path ? tab.path : name;
  void win.setTitle(`${mark}${shown} — Mowl`);
}

function persistSoon(): void {
  if (closing) return; // quitting: the session was already written
  const withPath = tabBar.tabs.filter((t) => t.path);
  settings.open_files = withPath.map((t) => t.path as string);
  settings.open_dirs = withPath.map((t) => t.direction);
  const activePath = tabBar.active?.path ?? null;
  const idx = activePath ? settings.open_files.indexOf(activePath) : -1;
  settings.active_tab = idx < 0 ? 0 : idx;

  window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => {
    void invoke("save_settings", { settings });
  }, 800);
}

/** Crepe may reformat Markdown on load; adopt that as the tab's baseline so a
 *  freshly loaded document does not show up as dirty. */
function adoptNormalized(tab: Tab): void {
  if (sourceMode) return; // textarea keeps the text verbatim, nothing to adopt
  const md = editor.getMarkdown();
  tab.content = md;
  if (!tab.dirty) tab.saved = md;
}

function markDirtyFromView(): void {
  const tab = tabBar.active;
  if (!tab) return;
  tab.content = readView();
  tab.dirty = tab.content !== tab.saved;
  tabBar.refreshDirty();
  updateTitle();
  // No persist here: editing text changes nothing in settings.toml.
}

/** Take over the diagram engine from the settings and draw the open document's diagrams again. */
function applyDiagramEngine(): void {
  setDiagramEngine(settings.diagram_engine);
  if (sourceMode || !/^\s*```\s*mermaid/im.test(editor.getMarkdown())) return;
  switching++;
  void editor
    .reload()
    .then(() => {
      applyDirection(tabBar.active?.direction ?? "ltr");
      editor.setSpellcheck(settings.spellcheck);
    })
    .finally(() => {
      switching = Math.max(0, switching - 1);
    });
}

// Files that hold only a bare diagram (Pele.md, *.mmd) are shown as one ```mermaid block and written back without the fence.
const bareMermaidPaths = new Set<string>();

function loadedText(path: string, text: string): string {
  const ext = path.split(".").pop()?.toLowerCase();
  if (ext === "mmd" || ext === "mermaid" || isBareMermaid(text)) {
    bareMermaidPaths.add(path);
    return wrapBareMermaid(text);
  }
  bareMermaidPaths.delete(path);
  return text;
}

// --- tab wiring -------------------------------------------------------------

tabBar.onStructureChange = () => persistSoon();

tabBar.onActivate = (next: Tab, prev: Tab | null) => {
  if (prev) {
    prev.content = readView();
    prev.scrollTop = viewScrollTop();
  }
  editor.setDocPath(next.path);
  writeView(next.content, next.scrollTop);
  adoptNormalized(next);
  editor.setSpellcheck(settings.spellcheck);
  applyDirection(next.direction);
  updateTitle();
  (sourceMode ? sourceEl : editor).focus();
  persistSoon();
};

tabBar.onCloseRequest = async (tab: Tab) => {
  if (tab.dirty) {
    const discard = await ask(
      t("dialog.discardChanges", { name: baseName(tab.path) }),
      { title: "Mowl", kind: "warning" },
    );
    if (!discard) return;
  }
  if (closing || !tabBar.tabs.some((x) => x.id === tab.id)) return; // the dialog was open for a while
  if (settings.quit_on_last_tab && tabBar.tabs.length <= 1) {
    // closing the last tab on purpose: do not reopen it with the next start
    settings.open_files = [];
    settings.open_dirs = [];
    settings.active_tab = 0;
    await quitApp(true);
    return;
  }
  tabBar.remove(tab.id);
  persistSoon();
};

editor.onChange = () => {
  if (switching > 0 || sourceMode) return;
  markDirtyFromView();
};

emojiPicker.onPick = (glyph) => {
  if (sourceMode) {
    sourceEdit(glyph, sourceEl.selectionStart, sourceEl.selectionEnd);
  } else {
    editor.insertText(glyph);
    markDirtyFromView();
  }
};
emojiPicker.onClose = () => (sourceMode ? sourceEl : editor).focus();

// The settings GUI reports each change here; we own the object + the save.
settingsPanel.onChange = (key: SettingKey, value) => {
  (settings as unknown as Record<string, unknown>)[key] = value;
  switch (key) {
    case "language":
      applyLanguage(value as LangPref);
      break;
    case "theme":
      applyThemeSetting();
      updateThemeButton();
      break;
    case "spellcheck":
      editor.setSpellcheck(settings.spellcheck);
      break;
    case "show_path":
      updateTitle();
      break;
    case "source_highlight":
      sourceHl.setEnabled(settings.source_highlight);
      break;
    case "diagram_engine":
      applyDiagramEngine();
      break;
    case "always_show_tabbar":
      tabBar.setAlwaysShow(settings.always_show_tabbar);
      break;
    case "show_menubar":
      applyAppearance();
      break;
    case "list_marker":
      if (isListMarker(settings.list_marker)) {
        editor.setListMarker(settings.list_marker);
        if (!sourceMode) {
          switching++;
          void editor.reload().then(
            () => {
              applyDirection(tabBar.active?.direction ?? "ltr");
              editor.setSpellcheck(settings.spellcheck);
              switching = Math.max(0, switching - 1);
              markDirtyFromView();
            },
            () => {
              switching = Math.max(0, switching - 1);
            },
          );
        }
      }
      break;
    case "editor_font":
    case "editor_font_size":
    case "source_font":
    case "source_font_size":
    case "accent":
      applyAppearance();
      break;
    // direction / quit_on_escape / quit_on_last_tab / open_last_session: no immediate effect
  }
  persistSoon();
};
settingsPanel.onShortcutChange = (action, value) => {
  settings.shortcuts[action] = value;
  updateShortcutTitles();
  persistSoon();
};
settingsPanel.onOpenWithToggle = async () => {
  try {
    const current = await invoke<OpenWithStatus>("open_with_status");
    const next = await invoke<OpenWithStatus>(
      current.registered ? "unregister_open_with" : "register_open_with",
    );
    settingsPanel.setOpenWith(next.available, next.registered);
  } catch (e) {
    await message(String(e), { title: "Mowl", kind: "error" });
  }
};
settingsPanel.onCheckUpdates = async () => {
  await updater.check(false);
  return updater.summary();
};
settingsPanel.onClose = () => (sourceMode ? sourceEl : editor).focus();

sourceEl.addEventListener("input", () => {
  if (sourceMode) markDirtyFromView();
});

/** Edit the textarea via `execCommand` so it stays on the native undo stack
 *  (`setRangeText` / `value =` wipe undo history). Falls back if unsupported. */
function sourceEdit(text: string, from: number, to: number): void {
  sourceEl.focus();
  sourceEl.setSelectionRange(from, to);
  const ok = document.execCommand("insertText", false, text);
  if (!ok) {
    sourceEl.setRangeText(text, from, to, "end");
    markDirtyFromView();
  }
}

// Tab / Shift+Tab indent in the raw Markdown view (textarea has no default).
sourceEl.addEventListener("keydown", (e) => {
  if (e.key !== "Tab" || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  const unit = "  "; // two spaces, matching the list indent Mowl saves
  const { selectionStart: a, selectionEnd: b, value } = sourceEl;
  if (a === b && !e.shiftKey) {
    sourceEdit(unit, a, b);
  } else {
    const lineStart = value.lastIndexOf("\n", a - 1) + 1;
    const block = value.slice(lineStart, b);
    const changed = e.shiftKey
      ? block.replace(/^(\t| {1,2})/gm, "")
      : block.replace(/^/gm, unit);
    sourceEdit(changed, lineStart, b);
    sourceEl.setSelectionRange(lineStart, lineStart + changed.length);
  }
});

// --- file operations -------------------------------------------------------

function newTab(): void {
  tabBar.add(null, "", true, settings.direction === "rtl" ? "rtl" : "ltr");
}

async function openPath(path: string): Promise<void> {
  const existing = tabBar.findByPath(path);
  if (existing) {
    tabBar.activate(existing.id);
    return;
  }

  let text: string;
  try {
    text = loadedText(path, await invoke<string>("read_document", { path }));
  } catch (e) {
    await message(String(e), { title: "Mowl", kind: "error" });
    return;
  }

  const dir = detectDirection(text);
  const cur = tabBar.active;
  if (cur && !cur.path && !cur.dirty && cur.content === "") {
    cur.path = path;
    cur.saved = text;
    cur.content = text;
    cur.dirty = false;
    cur.direction = dir;
    editor.setDocPath(path);
    writeView(text);
    adoptNormalized(cur);
    tabBar.render();
    editor.setSpellcheck(settings.spellcheck);
    applyDirection(dir);
    (sourceMode ? sourceEl : editor).focus();
    updateTitle();
  } else {
    tabBar.add(path, text, true, dir); // triggers onActivate -> editor.setContent
  }

  persistSoon();
}

/** Put the cursor at line `line`, column `col` (from 1) of the active document's file — both in the editor and in the source view. */
async function gotoSource(line: number, col: number | null): Promise<void> {
  const tab = tabBar.active;
  if (!tab) return;
  let md = tab.saved;
  if (tab.path && !tab.dirty) {
    try {
      md = loadedText(tab.path, await invoke<string>("read_document", { path: tab.path }));
    } catch {
      /* use the loaded text */
    }
  }
  const lines = md.split("\n");
  const ln = Math.min(Math.max(line, 1), lines.length) - 1;
  const c = Math.max(0, (col ?? 1) - 1);
  // the editor lays out after the document is mounted
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  if (sourceMode) {
    let off = 0;
    for (let i = 0; i < ln; i++) off += lines[i].length + 1;
    off += Math.min(c, lines[ln].replace(/\r$/, "").length);
    sourceEl.focus();
    sourceEl.setSelectionRange(off, off);
    const range = sourceEl.scrollHeight - sourceEl.clientHeight;
    sourceEl.scrollTop = Math.max(0, Math.min(range, (ln / Math.max(1, lines.length)) * sourceEl.scrollHeight - sourceEl.clientHeight / 2));
    return;
  }
  if (!editor.gotoSource(md, ln, c)) {
    applyScrollFraction(ln / Math.max(1, lines.length - 1)); // not found in the rendered text: by the relative position
  }
}

async function openDialog(): Promise<void> {
  const picked = await open({
    multiple: false,
    directory: false,
    filters: [{ name: "Markdown", extensions: ["md", "markdown", "mdx", "txt", "mmd", "mermaid"] }],
  });
  if (typeof picked === "string") await openPath(picked);
}

async function saveDoc(): Promise<boolean> {
  const tab = tabBar.active;
  if (!tab) return false;
  if (!tab.path) return saveAs();

  const md = readView();
  let written: string;
  try {
    // The backend beautifies GFM tables and returns the text it wrote.
    const bare = bareMermaidPaths.has(tab.path) ? unwrapBareMermaid(md) : null;
    if (bareMermaidPaths.has(tab.path) && bare === null) bareMermaidPaths.delete(tab.path); // more than the diagram now: a normal Markdown file
    written = await invoke<string>("write_document", {
      path: tab.path,
      contents: bare ?? md,
    });
    if (bare !== null) written = md; // the editor keeps showing the fenced block
  } catch (e) {
    await message(String(e), { title: "Mowl", kind: "error" });
    return false;
  }
  if (sourceMode) {
    // The textarea shows raw Markdown, so reflect the beautified tables back.
    if (written !== md) writeView(written, viewScrollTop());
    tab.saved = written;
    tab.content = written;
  } else {
    // Preview mode: re-loading the document into Crepe (`replaceAll`) would
    // wipe the undo history, and the backend's table beautification is
    // invisible in the rendered view anyway. Leave the editor untouched and
    // take its own serialization as the new clean baseline — the file on disk
    // holds `written`, which round-trips to the same rendered document.
    tab.saved = md;
    tab.content = md;
  }
  tab.dirty = false;
  tabBar.refreshDirty();
  updateTitle();
  persistSoon();
  return true;
}

async function saveAs(): Promise<boolean> {
  const tab = tabBar.active;
  if (!tab) return false;

  const dest = await save({
    defaultPath: tab.path ?? `${stem(tab.path)}.md`,
    filters: [{ name: "Markdown", extensions: ["md", "markdown", "txt"] }],
  });
  if (!dest) return false;

  tab.path = dest;
  editor.setDocPath(dest);
  const ok = await saveDoc();
  if (ok) {
    tabBar.render();
    updateTitle();
    persistSoon();
  }
  return ok;
}

async function closeActiveTab(): Promise<void> {
  const tab = tabBar.active;
  if (tab) await tabBar.onCloseRequest(tab);
}

function stepTab(delta: 1 | -1): void {
  if (settingsPanel.isOpen || !aboutEl.hidden) return;
  tabBar.step(delta);
}

function jumpToTab(num: number): void {
  if (settingsPanel.isOpen || !aboutEl.hidden) return;
  if (tabBar.tabs.length === 0) return;
  const idx = num === 9 ? tabBar.tabs.length - 1 : num - 1;
  tabBar.activateIndex(idx);
}

// --- export ---------------------------------------------------------------

async function exportHtml(): Promise<void> {
  const tab = tabBar.active;
  const dest = await save({
    defaultPath: `${stem(tab?.path ?? null)}.html`,
    filters: [{ name: "HTML", extensions: ["html"] }],
  });
  if (!dest) return;
  try {
    const html = await invoke<string>("render_html", {
      markdown: readView(),
      title: stem(tab?.path ?? null),
      dir: tab?.direction ?? "ltr",
      docPath: tab?.path ?? null,
    });
    await invoke("write_document", { path: dest, contents: html });
    await message(t("dialog.htmlExported"), { title: "Mowl" });
  } catch (e) {
    await message(String(e), { title: "Mowl", kind: "error" });
  }
}

async function exportPdf(): Promise<void> {
  const tab = tabBar.active;
  const html = await invoke<string>("render_html", {
    markdown: readView(),
    title: stem(tab?.path ?? null),
    dir: tab?.direction ?? "ltr",
    docPath: tab?.path ?? null,
  });
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText =
    "position:fixed;left:-10000px;top:0;width:1200px;height:900px;border:0;visibility:hidden;";
  frame.srcdoc = settings.print_page_numbers === false
    ? html.replace("</head>", "<style>@page { @bottom-center { content: none; } }</style></head>")
    : html;
  frame.onload = () => {
    window.setTimeout(() => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      window.setTimeout(() => frame.remove(), 1500);
    }, 350);
  };
  document.body.appendChild(frame);
}

// --- source view --------------------------------------------------------

const ICON_TO_SOURCE =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M16 18l6-6-6-6"/><path d="M8 6l-6 6 6 6"/></svg>';
const ICON_TO_WYSIWYG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>';

function updateSourceButton(): void {
  const btn = document.getElementById("btn-source");
  if (!btn) return;
  btn.innerHTML = sourceMode ? ICON_TO_WYSIWYG : ICON_TO_SOURCE;
  btn.setAttribute(
    "title",
    withShortcut(
      sourceMode ? t("toolbar.sourceBack.title") : t("toolbar.source.title"),
      "toggle_source",
    ),
  );
}

/** "Label (Ctrl+S)" using the currently configured binding. */
function withShortcut(label: string, ...actions: ShortcutAction[]): string {
  const keys = actions
    .map((a) => settings?.shortcuts?.[a])
    .filter(Boolean)
    .map((k) => formatShortcut(k));
  return keys.length ? `${label} (${keys.join(", ")})` : label;
}

/** Toolbar tooltips show the user's bindings, not the built-in defaults. */
function updateShortcutTitles(): void {
  const set = (id: string, label: string, ...actions: ShortcutAction[]) =>
    document.getElementById(id)?.setAttribute("title", withShortcut(label, ...actions));
  set("btn-open", t("toolbar.open.title"), "new_tab", "open");
  set("btn-save", t("toolbar.save.title"), "save");
  set("btn-export", t("toolbar.export.title"), "export");
  set("btn-settings", t("toolbar.settings.title"), "settings");
  updateSourceButton();
}

// --- theme button -----------------------------------------------------

const SVG_OPEN =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">';
const THEME_ICON: Record<"system" | "light" | "dark", string> = {
  // "auto": half-lit circle
  system: `${SVG_OPEN}<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none"/></svg>`,
  // sun
  light: `${SVG_OPEN}<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`,
  // moon
  dark: `${SVG_OPEN}<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/></svg>`,
};
const THEME_LABEL_KEY: Record<"system" | "light" | "dark", "theme.label.system" | "theme.label.light" | "theme.label.dark"> = {
  system: "theme.label.system",
  light: "theme.label.light",
  dark: "theme.label.dark",
};

function updateThemeButton(): void {
  const btn = document.getElementById("btn-theme");
  if (!btn) return;
  const pref = settings?.theme ?? "system";
  const key = themeIconKey(pref);
  btn.innerHTML = THEME_ICON[key];
  btn.setAttribute("title", t(THEME_LABEL_KEY[key]));
}

function toggleSource(): void {
  const tab = tabBar.active;
  if (!tab) return;

  findBar.close();
  const md = readView();
  tab.content = md;
  const frac = viewScrollFraction(); // reading position in the outgoing view

  sourceMode = !sourceMode;
  editorHost.hidden = sourceMode;
  sourceWrap.hidden = !sourceMode;

  writeView(md);
  adoptNormalized(tab);
  tab.dirty = tab.content !== tab.saved;
  tabBar.refreshDirty();
  updateSourceButton();
  applyColumn();
  updateTitle();
  (sourceMode ? sourceEl : editor).focus();
  // Last: focusing the textarea scrolls its caret (end of the freshly set
  // value) into view, so the reading position must be restored after it.
  applyScrollFraction(frac);
}

// --- find / replace -----------------------------------------------------

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const editorFindTarget: FindTarget = {
  selectionText: () => editor.selectionText(),
  setQuery: (q, cs) => editor.findSet(q, cs),
  step: (dir) => editor.findStep(dir),
  replace: (r) => editor.findReplace(r),
  replaceAll: (r) => editor.findReplaceAll(r),
  clear: () => editor.findClear(),
  focusView: () => editor.focus(),
};

function makeSourceFindTarget(): FindTarget {
  let query = "";
  let caseSensitive = false;
  let positions: number[] = [];
  let active = 0;

  const recompute = () => {
    positions = [];
    if (!query) return;
    const hay = caseSensitive ? sourceEl.value : sourceEl.value.toLowerCase();
    const needle = caseSensitive ? query : query.toLowerCase();
    const stride = Math.max(1, needle.length);
    let i = hay.indexOf(needle);
    while (i !== -1) {
      positions.push(i);
      i = hay.indexOf(needle, i + stride);
    }
    if (active >= positions.length) active = 0;
  };

  const selectActive = () => {
    if (!positions.length) return;
    if (active >= positions.length) active = 0;
    const start = positions[active];
    sourceEl.focus();
    sourceEl.setSelectionRange(start, start + query.length);
    const lines = sourceEl.value.split("\n");
    const row = sourceEl.value.slice(0, start).split("\n").length - 1;
    const lineHeight = sourceEl.scrollHeight / Math.max(1, lines.length);
    sourceEl.scrollTop = Math.max(
      0,
      row * lineHeight - sourceEl.clientHeight / 2,
    );
  };

  const status = (): FindStatus => ({
    count: positions.length,
    index: positions.length ? active + 1 : 0,
  });

  return {
    selectionText: () =>
      sourceEl.value.slice(sourceEl.selectionStart, sourceEl.selectionEnd),
    setQuery(q, cs) {
      query = q;
      caseSensitive = cs;
      active = 0;
      recompute();
      selectActive();
      return status();
    },
    step(dir) {
      if (!positions.length) return status();
      active = (active + dir + positions.length) % positions.length;
      selectActive();
      return status();
    },
    replace(replacement) {
      if (!positions.length || !query) return status();
      if (active >= positions.length) active = 0;
      const start = positions[active];
      const current = sourceEl.value.slice(start, start + query.length);
      const hit = caseSensitive
        ? current === query
        : current.toLowerCase() === query.toLowerCase();
      if (hit) sourceEdit(replacement, start, start + query.length);
      recompute();
      selectActive();
      return status();
    },
    replaceAll(replacement) {
      if (!query) return status();
      const re = new RegExp(escapeRegExp(query), caseSensitive ? "g" : "gi");
      const next = sourceEl.value.replace(re, () => replacement);
      if (next !== sourceEl.value) sourceEdit(next, 0, sourceEl.value.length);
      active = 0;
      recompute();
      return status();
    },
    clear() {
      query = "";
      positions = [];
    },
    focusView: () => sourceEl.focus(),
  };
}

const sourceFindTarget = makeSourceFindTarget();

function openFind(withReplace: boolean): void {
  findBar.bind(() => (sourceMode ? sourceFindTarget : editorFindTarget));
  findBar.open(withReplace);
}

// --- about panel --------------------------------------------------------

const aboutEl = document.getElementById("about") as HTMLElement;

function openAbout(): void {
  findBar.close();
  aboutEl.hidden = false;
}

function closeAbout(): void {
  aboutEl.hidden = true;
}

function wireAbout(): void {
  document.getElementById("btn-about")?.addEventListener("click", openAbout);
  aboutEl.querySelector(".about-close")?.addEventListener("click", closeAbout);
  aboutEl.addEventListener("click", (e) => {
    if (e.target === aboutEl) closeAbout(); // click on the backdrop
  });
  document.getElementById("about-link")?.addEventListener("click", (e) => {
    e.preventDefault();
    void openUrl("https://digitalent.dev");
  });
}

// --- toolbar popup menus (New / Open, Export) ---------------------------

const openMenuEl = document.getElementById("open-menu") as HTMLElement;
const exportMenuEl = document.getElementById("export-menu") as HTMLElement;
const popupMenus = [openMenuEl, exportMenuEl];

function closePopupMenus(): void {
  for (const el of popupMenus) el.hidden = true;
}

function popupMenuOpen(): boolean {
  return popupMenus.some((el) => !el.hidden);
}

/** Show `menu` under the toolbar button `btnId`, closing any other menu. */
function showPopupMenu(menu: HTMLElement, btnId: string): void {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  closePopupMenus();
  const r = btn.getBoundingClientRect();
  menu.hidden = false;
  const left = Math.min(r.left, window.innerWidth - menu.offsetWidth - 8);
  menu.style.left = `${Math.max(8, Math.round(left))}px`;
  menu.style.top = `${Math.round(r.bottom + 4)}px`;
}

function wirePopupMenu(
  btnId: string,
  menu: HTMLElement,
  onAct: (act: string | undefined) => void,
): void {
  document.getElementById(btnId)?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!menu.hidden) closePopupMenus();
    else showPopupMenu(menu, btnId);
  });
  menu.addEventListener("click", (e) => {
    const act = (e.target as HTMLElement).closest<HTMLElement>("button[data-act]")
      ?.dataset.act;
    closePopupMenus();
    onAct(act);
  });
}

function wirePopupMenus(): void {
  wirePopupMenu("btn-open", openMenuEl, (act) => {
    if (act === "new") newTab();
    else if (act === "open") void openDialog();
  });
  wirePopupMenu("btn-export", exportMenuEl, (act) => {
    if (act === "html") void exportHtml();
    else if (act === "pdf") void exportPdf();
  });
  document.addEventListener("pointerdown", (e) => {
    if (popupMenuOpen()) {
      const target = e.target as HTMLElement;
      if (!popupMenus.some((m) => m.contains(target)) && !target.closest("#btn-open, #btn-export")) {
        closePopupMenus();
      }
    }
    if (activeMenubarKey) {
      const target = e.target as HTMLElement;
      if (!menubarEl.contains(target) && !menubarDropEl.contains(target)) {
        closeMenubar();
      }
    }
  });
  window.addEventListener("resize", () => {
    closePopupMenus();
    closeMenubar();
  });
  wireMenubar();
}

// --- optional classic menu bar ------------------------------------------

const menubarEl = document.getElementById("menubar") as HTMLElement;
const menubarDropEl = document.getElementById("menubar-dropdown") as HTMLElement;
let activeMenubarKey: string | null = null;

type MenubarItem =
  | { sep: true }
  | { label: () => string; run: () => void };

function menubarItems(key: string): MenubarItem[] {
  if (key === "file") {
    return [
      { label: () => t("menu.new"), run: () => newTab() },
      { label: () => t("menu.open"), run: () => void openDialog() },
      { sep: true },
      { label: () => t("toolbar.save.aria"), run: () => void saveDoc() },
      { label: () => t("settings.shortcut.saveAs"), run: () => void saveAs() },
      { sep: true },
      { label: () => t("menu.exportHtml"), run: () => void exportHtml() },
      { label: () => t("menu.exportPdf"), run: () => void exportPdf() },
      { sep: true },
      { label: () => t("settings.shortcut.closeTab"), run: () => void closeActiveTab() },
      { label: () => t("menubar.quit"), run: () => void quitApp() },
    ];
  }
  if (key === "edit") {
    return [
      { label: () => t("settings.shortcut.find"), run: () => openFind(false) },
      { label: () => t("settings.shortcut.replace"), run: () => openFind(true) },
      { sep: true },
      { label: () => t("settings.shortcut.emoji"), run: () => emojiPicker.open(sourceMode ? null : editor.caretRect()) },
    ];
  }
  if (key === "view") {
    return [
      { label: () => t("toolbar.source.aria"), run: () => toggleSource() },
      { label: () => t("toolbar.width.title"), run: () => toggleColumn() },
      { sep: true },
      { label: () => t("toolbar.ltr.title"), run: () => setDirection("ltr") },
      { label: () => t("toolbar.rtl.title"), run: () => setDirection("rtl") },
      { sep: true },
      {
        label: () => t("toolbar.theme.aria"),
        run: () => {
          settings.theme = nextTheme(settings.theme);
          applyThemeSetting();
          updateThemeButton();
          settingsPanel.refresh();
          persistSoon();
        },
      },
    ];
  }
  return [
    { label: () => t("toolbar.settings.aria"), run: () => (settingsPanel.isOpen ? settingsPanel.close() : settingsPanel.open()) },
    { label: () => t("toolbar.about.title"), run: () => openAbout() },
  ];
}

function closeMenubar(): void {
  activeMenubarKey = null;
  menubarDropEl.hidden = true;
  menubarEl.querySelectorAll("button.open").forEach((b) => b.classList.remove("open"));
}

function openMenubar(key: string, btn: HTMLElement): void {
  closePopupMenus();
  activeMenubarKey = key;
  menubarEl.querySelectorAll("button.open").forEach((b) => b.classList.remove("open"));
  btn.classList.add("open");
  const frag = document.createDocumentFragment();
  for (const item of menubarItems(key)) {
    if ("sep" in item) {
      const div = document.createElement("div");
      div.className = "mb-sep";
      frag.appendChild(div);
    } else {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "menuitem");
      b.textContent = item.label();
      b.addEventListener("click", () => {
        closeMenubar();
        item.run();
      });
      frag.appendChild(b);
    }
  }
  menubarDropEl.replaceChildren(frag);
  const r = btn.getBoundingClientRect();
  menubarDropEl.hidden = false;
  const left = Math.min(r.left, window.innerWidth - menubarDropEl.offsetWidth - 8);
  menubarDropEl.style.left = `${Math.max(4, Math.round(left))}px`;
  menubarDropEl.style.top = `${Math.round(r.bottom + 2)}px`;
}

function wireMenubar(): void {
  menubarEl.querySelectorAll<HTMLButtonElement>("button[data-menu]").forEach((btn) => {
    const key = btn.dataset.menu!;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (activeMenubarKey === key) closeMenubar();
      else openMenubar(key, btn);
    });
    btn.addEventListener("mouseenter", () => {
      if (activeMenubarKey && activeMenubarKey !== key) openMenubar(key, btn);
    });
  });
}

// --- wiring --------------------------------------------------------------

const SHORTCUT_HANDLERS: Record<ShortcutAction, () => void> = {
  new_tab: () => newTab(),
  open: () => void openDialog(),
  save: () => void saveDoc(),
  save_as: () => void saveAs(),
  close_tab: () => void closeActiveTab(),
  next_tab: () => stepTab(1),
  prev_tab: () => stepTab(-1),
  export: () => showPopupMenu(exportMenuEl, "btn-export"),
  toggle_source: () => toggleSource(),
  find: () => openFind(false),
  replace: () => openFind(true),
  emoji: () => emojiPicker.open(sourceMode ? null : editor.caretRect()),
  settings: () => (settingsPanel.isOpen ? settingsPanel.close() : settingsPanel.open()),
};

function wireShortcuts(): void {
  window.addEventListener(
    "keydown",
    (e) => {
      // A shortcut field in the settings panel is recording this key press.
      if (settingsPanel.isCapturingShortcut) return;

      // Esc-to-quit (opt-in). Runs after the block menu's own Esc handler,
      // which stops propagation while it is open.
      if (
        e.key === "Escape" &&
        !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey
      ) {
        if (settingsPanel.isOpen) {
          e.preventDefault();
          settingsPanel.close();
          return;
        }
        if (emojiPicker.isOpen) {
          e.preventDefault();
          emojiPicker.close();
          return;
        }
        if (popupMenuOpen()) {
          e.preventDefault();
          closePopupMenus();
          return;
        }
        if (activeMenubarKey) {
          e.preventDefault();
          closeMenubar();
          return;
        }
        if (!aboutEl.hidden) {
          e.preventDefault();
          closeAbout();
          return;
        }
        if (findBar.isOpen) {
          e.preventDefault();
          findBar.close();
          return;
        }
        if (settings.quit_on_escape) {
          e.preventDefault();
          void quitApp();
          return;
        }
      }

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && eventKey(e).toLowerCase() === "r") {
        e.preventDefault(); // also stops the webview from reloading
        toggleColumn();
        return;
      }

      const action = findShortcutAction(e, settings.shortcuts);
      if (action) {
        e.preventDefault();
        SHORTCUT_HANDLERS[action]();
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.shiftKey && !e.altKey) {
        if (e.key === "PageDown") {
          e.preventDefault();
          stepTab(1);
          return;
        }
        if (e.key === "PageUp") {
          e.preventDefault();
          stepTab(-1);
          return;
        }
      }

      if (e.altKey && !mod && !e.shiftKey && !e.getModifierState?.("AltGraph")) {
        const k = eventKey(e);
        const digit =
          /^Digit([1-9])$/.exec(e.code)?.[1] ??
          (!/^Numpad/.test(e.code) && k >= "1" && k <= "9" && k.length === 1 ? k : null);
        if (digit) {
          e.preventDefault();
          jumpToTab(Number(digit));
          return;
        }
      }

      if (!mod) return;
      if (
        !e.shiftKey && !e.altKey &&
        e.key >= "0" && e.key <= "7" && e.key.length === 1
      ) {
        // Ctrl+0..7 → block type, mirroring the ⠿ menu (WYSIWYG only).
        if (sourceMode) return;
        e.preventDefault();
        const ids: BlockActionId[] = [
          "text", "h1", "h2", "h3", "bullet", "ordered", "quote", "code",
        ];
        editor.runBlockAction(ids[Number(e.key)]);
      }
    },
    { capture: true },
  );
}

function wireButtons(): void {
  // #btn-open and #btn-export open small popup menus — see wirePopupMenus().
  document.getElementById("btn-save")?.addEventListener("click", () => void saveDoc());
  document.getElementById("btn-source")?.addEventListener("click", () => toggleSource());
  document.getElementById("btn-width")?.addEventListener("click", () => toggleColumn());
  document.getElementById("btn-narrower")?.addEventListener("click", () => setColumnWidth((Number(settings.narrow_width) || 38) - 2, true));
  document.getElementById("btn-wider")?.addEventListener("click", () => setColumnWidth((Number(settings.narrow_width) || 38) + 2, true));
  const slider = document.getElementById("width-slider") as HTMLInputElement | null;
  slider?.addEventListener("input", () => setColumnWidth(Number(slider.value), false)); // dragging: no saving yet
  slider?.addEventListener("change", () => persistSoon());
  document.getElementById("btn-ltr")?.addEventListener("click", () => setDirection("ltr"));
  document.getElementById("btn-rtl")?.addEventListener("click", () => setDirection("rtl"));
  document.getElementById("btn-theme")?.addEventListener("click", () => {
    settings.theme = nextTheme(settings.theme);
    applyThemeSetting();
    updateThemeButton();
    settingsPanel.refresh();
    persistSoon();
  });
  document.getElementById("btn-settings")?.addEventListener("click", () => {
    if (settingsPanel.isOpen) settingsPanel.close();
    else settingsPanel.open();
  });
}

/** Immediately write settings, cancelling any pending debounced write. */
async function flushSettings(): Promise<void> {
  window.clearTimeout(persistTimer);
  try {
    await invoke("save_settings", { settings });
  } catch {
    /* nothing we can do on the way out */
  }
}

let scale = 1;

/** Snapshot the current geometry into `settings.window`. Uses outerPosition so
 *  it round-trips exactly with setPosition (which positions the outer frame). */
async function captureGeometry(): Promise<void> {
  let minimized = false;
  try {
    minimized = await win.isMinimized();
  } catch {
    /* permission absent -> assume not minimized */
  }
  if (minimized) return;

  const maximized = await win.isMaximized();
  settings.window.maximized = maximized;
  if (maximized) return; // keep the last un-maximized size/pos to restore to

  const pos = await win.outerPosition();
  const size = await win.innerSize();
  const x = Math.round(pos.x / scale);
  const y = Math.round(pos.y / scale);
  if (onScreenish(x, y)) {
    settings.window.x = x;
    settings.window.y = y;
  }
  settings.window.width = Math.round(size.width / scale);
  settings.window.height = Math.round(size.height / scale);
}

let closing = false;

/** Save geometry + settings and close, asking about unsaved changes first
 *  (unless the caller already asked, e.g. when the last tab is closed). */
async function quitApp(alreadyAsked = false): Promise<void> {
  if (closing) return;
  closing = true;
  if (!alreadyAsked && tabBar.tabs.some((tab) => tab.dirty)) {
    const quit = await ask(t("dialog.unsavedQuit"), {
      title: "Mowl",
      kind: "warning",
    });
    if (!quit) {
      closing = false;
      return;
    }
  }
  await captureGeometry();
  await flushSettings();
  await win.destroy();
}

const MARKDOWN_FILE = /\.(?:md|markdown|mdx|txt)$/i;

/** Open Markdown files dropped onto the window. With `dragDropEnabled` the OS
 *  file drop is delivered by Tauri (not as an HTML5 drop), so it is handled here;
 *  anything that isn't a Markdown/text file is ignored. */
async function wireFileDrop(): Promise<void> {
  const setHint = (on: boolean) => document.body.classList.toggle("mowl-file-drag", on);
  await win.onDragDropEvent((event) => {
    const p = event.payload;
    if (p.type === "enter") {
      setHint(p.paths.some((f) => MARKDOWN_FILE.test(f)));
    } else if (p.type === "leave") {
      setHint(false);
    } else if (p.type === "drop") {
      setHint(false);
      const paths = p.paths.filter((f) => MARKDOWN_FILE.test(f));
      if (!paths.length) return;
      void (async () => {
        for (const path of paths) await openPath(path);
        try {
          await win.unminimize();
          await win.setFocus();
        } catch {
          /* not critical */
        }
      })();
    }
  });
}

async function wireWindowState(): Promise<void> {
  scale = await win.scaleFactor();

  await win.onResized(async () => {
    await captureGeometry();
    persistSoon();
  });
  await win.onMoved(async () => {
    await captureGeometry();
    persistSoon();
  });

  await win.onCloseRequested(async (event) => {
    event.preventDefault();
    await quitApp();
  });
}

/** Reject positions that are clearly off every reasonable monitor layout
 *  (covers the ~-32000 sentinel Windows reports for a minimized window). */
function onScreenish(x: number, y: number): boolean {
  return x > -16000 && x < 16000 && y > -16000 && y < 16000;
}

async function restoreWindow(): Promise<void> {
  const w = settings.window;
  if (w.width > 200 && w.height > 150) {
    await win.setSize(new LogicalSize(w.width, w.height));
  }
  if (w.x !== null && w.y !== null && onScreenish(w.x, w.y)) {
    await win.setPosition(new LogicalPosition(w.x, w.y));
  }
  if (w.maximized) await win.maximize();
  await win.show();
  try {
    await win.setFocus();
  } catch {
    /* permission may be absent; not critical */
  }
}

async function restoreTabs(openWith: string | null): Promise<void> {
  if (settings.open_last_session === false) {
    if (openWith) {
      await openPath(openWith);
      if (tabBar.tabs.length > 0) return;
    }
    tabBar.add(null, "");
    return;
  }

  const files = settings.open_files ?? [];
  const dirs = settings.open_dirs ?? [];
  // Remember which file was active before any tab is added: every add() runs
  // persistSoon(), which overwrites settings.active_tab (and open_files).
  const activeFile = files[Math.min(Math.max(settings.active_tab ?? 0, 0), files.length - 1)];
  const loaded = await Promise.all(
    files.map(async (path, i) => {
      if (!path) return null;
      try {
        const raw = await invoke<string>("read_document", { path });
        const text = loadedText(path, raw);
        const d = dirs[i];
        return {
          path,
          text,
          dir: d === "ltr" || d === "rtl" ? d : detectDirection(text),
        };
      } catch {
        return null;
      }
    }),
  );

  for (const item of loaded) {
    if (item) tabBar.add(item.path, item.text, false, item.dir);
  }

  if (openWith) {
    await openPath(openWith);
    if (tabBar.active) return;
  }

  if (tabBar.tabs.length === 0) {
    tabBar.add(null, "");
    return;
  }

  // by path, not index: unreadable files are dropped and shift the positions
  const active = tabBar.tabs.find((t) => t.path === activeFile) ?? tabBar.tabs[0];
  tabBar.activate(active.id);
}

/** Read the language files next to the exe (de.json, de.user.json, …). */
async function loadLanguages(): Promise<void> {
  setLanguages(await invoke<LangFile[]>("load_languages").catch(() => []));
}

/** Ask the backend for newer language files; if there are any, use them right away. */
async function syncLanguages(): Promise<void> {
  const changed = await invoke<boolean>("sync_languages").catch(() => false);
  if (!changed) return;
  await loadLanguages();
  settingsPanel.setLanguages();
  setLang(settings.language ?? "system", true);
}

async function bootstrap(): Promise<void> {
  const payload = await invoke<SettingsPayload>("get_settings");
  settings = payload.settings;
  await loadLanguages();
  settings.shortcuts = withDefaultShortcuts(settings.shortcuts);
  void updater.init().then(() => {
    settingsPanel.setUpdatesSupported(updater.supported);
  });
  if (!isListMarker(settings.list_marker)) settings.list_marker = "*";

  setLang(settings.language ?? "system");
  applyStaticI18n();
  settingsPanel.setPath(payload.location);
  void invoke<OpenWithStatus>("open_with_status")
    .then((s) => settingsPanel.setOpenWith(s.available, s.registered))
    .catch(() => {});
  applyAppearance();
  sourceHl.setEnabled(settings.source_highlight ?? true);
  setDiagramEngine(settings.diagram_engine);
  const usesBuiltInTheme =
    settings.theme === "system" ||
    settings.theme === "light" ||
    settings.theme === "dark";
  if (!usesBuiltInTheme) {
    settingsPanel.setThemes(await loadColourThemes());
  }
  applyThemeSetting();
  editor.setListMarker(settings.list_marker);
  tabBar.setAlwaysShow(settings.always_show_tabbar);
  onSystemThemeChange(() => {});
  // Mermaid diagrams are drawn in the colours of the theme they were created in: draw them again after a change
  let drawnTheme = document.documentElement.dataset.theme;
  new MutationObserver(() => {
    const now = document.documentElement.dataset.theme;
    if (now === drawnTheme) return;
    drawnTheme = now;
    if (sourceMode || !/^\s*```\s*mermaid/im.test(editor.getMarkdown())) return;
    switching++;
    void editor
      .reload()
      .then(() => {
        applyDirection(tabBar.active?.direction ?? "ltr");
        editor.setSpellcheck(settings.spellcheck);
      })
      .finally(() => {
        switching = Math.max(0, switching - 1);
      });
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  // React to hand edits of settings.toml (the file watcher emits this).
  void listen<Settings>("settings-changed", (e) => {
    const ext = e.payload;
    settings.language = ext.language ?? "system";
    settings.theme = ext.theme;
    settings.direction = ext.direction;
    settings.spellcheck = ext.spellcheck;
    settings.quit_on_escape = ext.quit_on_escape;
    settings.quit_on_last_tab = ext.quit_on_last_tab;
    settings.show_path = ext.show_path;
    settings.source_highlight = ext.source_highlight;
    sourceHl.setEnabled(settings.source_highlight);
    if (ext.diagram_engine !== settings.diagram_engine) {
      settings.diagram_engine = ext.diagram_engine;
      applyDiagramEngine();
    }
    settings.open_last_session = ext.open_last_session;
    settings.always_show_tabbar = ext.always_show_tabbar;
    settings.show_menubar = ext.show_menubar ?? false;
    settings.print_page_numbers = ext.print_page_numbers;
    tabBar.setAlwaysShow(ext.always_show_tabbar);
    settings.editor_font = ext.editor_font;
    settings.editor_font_size = ext.editor_font_size;
    settings.source_font = ext.source_font;
    settings.source_font_size = ext.source_font_size;
    settings.narrow_column = ext.narrow_column;
    settings.narrow_width = ext.narrow_width;
    settings.accent = ext.accent;
    settings.auto_check_updates = ext.auto_check_updates;
    settings.shortcuts = withDefaultShortcuts(ext.shortcuts);
    updateShortcutTitles();
    applyLanguage(settings.language); // no-op if unchanged
    applyAppearance();
    void loadColourThemes().then((list) => {
      settingsPanel.setThemes(list);
      applyThemeSetting();
      updateThemeButton();
    });
    // `direction` in settings.toml is only the default for new tabs now; the
    // active document keeps its own direction. Just refresh the buttons.
    applyDirection(tabBar.active?.direction ?? "ltr");
    editor.setSpellcheck(settings.spellcheck);
    updateTitle();
    settingsPanel.refresh();

    if (isListMarker(ext.list_marker) && ext.list_marker !== settings.list_marker) {
      settings.list_marker = ext.list_marker;
      editor.setListMarker(ext.list_marker);
      if (!sourceMode) {
        switching++;
        void editor.reload().then(
          () => {
            applyDirection(tabBar.active?.direction ?? "ltr");
            editor.setSpellcheck(settings.spellcheck);
            switching = Math.max(0, switching - 1);
            markDirtyFromView();
          },
          () => {
            switching = Math.max(0, switching - 1);
          },
        );
      }
    }
  });

  const aboutVersion = document.getElementById("about-version");
  if (aboutVersion) aboutVersion.textContent = `v${payload.version}`;
  const aboutPath = document.getElementById("about-settings-path");
  if (aboutPath) aboutPath.textContent = payload.location;

  if (!payload.portable) {
    const hint = document.getElementById("settings-hint") as HTMLElement;
    hint.textContent = t("dialog.readonlyHint", { path: payload.location });
    hint.hidden = false;
  }

  await editor.init("");
  applyDirection(settings.direction === "rtl" ? "rtl" : "ltr");

  // Show the window early so a slow or failing later step can never leave it
  // stuck hidden in the taskbar.
  await restoreWindow();

  await restoreTabs(payload.open_with);
  if (payload.open_with && payload.open_line) await gotoSource(payload.open_line, payload.open_col);

  if (usesBuiltInTheme) {
    void loadColourThemes().then((list) => settingsPanel.setThemes(list));
  }

  // Further "open with" launches are routed here by the single-instance plugin.
  void listen<{ path: string; line: number | null; col: number | null }>("open-file", async (e) => {
    await openPath(e.payload.path);
    if (e.payload.line) await gotoSource(e.payload.line, e.payload.col);
    try {
      await win.unminimize();
      await win.setFocus();
    } catch {
      /* not critical */
    }
  });

  wireButtons();
  wireAbout();
  wirePopupMenus();
  updateShortcutTitles();
  updateThemeButton();
  wireShortcuts();
  await wireWindowState();
  await wireFileDrop();
}

bootstrap().catch(async (e) => {
  try {
    await win.show();
    await win.setFocus();
  } catch {
    /* ignore */
  }
  await message(t("dialog.startupFailed", { err: String(e) }), {
    title: "Mowl",
    kind: "error",
  });
});
