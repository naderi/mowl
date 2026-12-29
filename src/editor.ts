// Thin wrapper around Milkdown Crepe: one editor instance, documents are
// swapped in place (tabbed editing keeps a single instance — see tabs.ts).
import { invoke } from "@tauri-apps/api/core";
import { Crepe } from "@milkdown/crepe";
import {
  commandsCtx,
  editorStateOptionsCtx,
  editorViewCtx,
  parserCtx,
  prosePluginsCtx,
  schemaCtx,
} from "@milkdown/kit/core";
import { EditorState, TextSelection } from "@milkdown/kit/prose/state";
import { isMarkSelectedCommand } from "@milkdown/kit/preset/commonmark";
import { highlightMark, highlightSchema, toggleHighlightCommand } from "./highlight-mark";
import { isMermaidLanguage, renderMermaid } from "./mermaid";
import "@milkdown/crepe/theme/common/style.css";
import type { EditorView } from "@milkdown/kit/prose/view";

import { linkFromClipboard } from "./link-clipboard";
import {
  installBlockMenu,
  runBlockAction,
  type BlockActionId,
  type BlockMenuHandle,
} from "./block-menu";
import { emojiInputRule } from "./emoji";
import { listIndentKeymap } from "./list-indent";
import { t } from "./i18n";
import { colourThemeHighlighting } from "./code-theme";
import {
  configureMarkdownSerializer,
  type ListMarker,
} from "./markdown-serializer";
import { patchImageBlockMarkdown } from "./image-block-markdown";
import { imageToolbarPlugin } from "./image-toolbar";
import {
  patchHtmlMarkdown,
  rawHtmlPresentationPlugin,
  resolveRawHtmlImages,
} from "./html-markdown";
import {
  findKey,
  findPlugin,
  statusOf,
  activeMatch,
  allMatches,
  type FindStatus,
} from "./find";

/** Marker pen, in the size and style of Crepe's toolbar icons. */
const HIGHLIGHT_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M14.2 3.8 20.2 9.8 12.5 17.5H8.9L6.5 15.1V11.5ZM9 11.8V14L10 15H12.2L17.4 9.8 14.2 6.6ZM5.8 16 8 18.2 7.2 19H3.5ZM3 20.5H21V22.5H3Z" fill-rule="evenodd"/></svg>`;

export class Editor {
  private crepe: Crepe | null = null;
  private blockMenu: BlockMenuHandle | null = null;
  private readonly host: HTMLElement;
  private listMarker: ListMarker = "*";
  /** Path of the document in the active tab — the base for relative images. */
  private docPath: string | null = null;
  /** Resolved `data:` URLs, keyed by `docPath \0 src`. */
  private readonly imageCache = new Map<string, string>();

  /** Code blocks take their syntax colours from the active colour theme (applied on the next `init()`). */
  private colourCode = false;

  /** Fires on every content change. */
  onChange: () => void = () => {};

  constructor(host: HTMLElement) {
    this.host = host;
  }

  /** Bullet-list marker written on save. Applied on the next `init()`. */
  setListMarker(marker: ListMarker): void {
    this.listMarker = marker;
  }

  /** Whether code blocks use the colour theme's syntax colours. Returns true if that changed. */
  setColourCode(on: boolean): boolean {
    const changed = on !== this.colourCode;
    this.colourCode = on;
    return changed;
  }

  /** Tell the editor which file is being edited, so relative image paths
   *  (`![](pic.png)`, `![](../assets/pic.png)`) resolve against its folder. */
  setDocPath(path: string | null): void {
    this.docPath = path;
  }

  /** `proxyDomURL` hook: map a Markdown image target to something the WebView
   *  can actually display. Remote / data URLs pass through; local paths are
   *  read by the backend and returned as a `data:` URL. */
  private resolveImageSrc = (src: string): string | Promise<string> => {
    const raw = (src ?? "").trim();
    if (
      !raw ||
      raw.startsWith("#") ||
      raw.startsWith("//") ||
      /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ||
      /^(data|blob):/i.test(raw)
    ) {
      return src;
    }
    const key = `${this.docPath ?? ""}\u0000${raw}`;
    const cached = this.imageCache.get(key);
    if (cached) return cached;
    return invoke<string>("read_image_data_url", { docPath: this.docPath, src: raw })
      .then((url) => {
        this.imageCache.set(key, url);
        return url;
      })
      .catch(() => src);
  };

  /** Create the underlying Crepe instance once. */
  async init(markdown: string): Promise<void> {
    await this.destroy();
    const crepe = new Crepe({
      root: this.host,
      // Content is loaded via `setContent` below, once the image-block Markdown
      // runners are patched — `defaultValue` would be parsed with Crepe's own
      // lossy image handling (see image-block-markdown.ts).
      defaultValue: "",
      featureConfigs: {
        [Crepe.Feature.ImageBlock]: { proxyDomURL: this.resolveImageSrc },
        [Crepe.Feature.Placeholder]: { text: t("editor.placeholder") },
        [Crepe.Feature.Toolbar]: {
          // ==highlight== next to bold / italic / strikethrough in the selection toolbar
          buildToolbar: (builder) => {
            builder.getGroup("formatting").addItem("highlight", {
              icon: HIGHLIGHT_ICON,
              label: t("editor.highlight"),
              shortcut: /Mac/i.test(navigator.platform) ? "⌥⌘H" : "Ctrl+Alt+H",
              active: (ctx) =>
                ctx.get(commandsCtx).call(isMarkSelectedCommand.key, highlightSchema.type(ctx)),
              onRun: (ctx) => {
                ctx.get(commandsCtx).call(toggleHighlightCommand.key);
              },
            });
          },
        },
        [Crepe.Feature.CodeMirror]: {
          ...(this.colourCode ? { theme: colourThemeHighlighting() } : {}),
          // ```mermaid blocks get a diagram below the code (LaTeX is chained in front of this by Crepe)
          renderPreview: (language, content, applyPreview) => {
            if (!isMermaidLanguage(language)) return null;
            if (!content.trim()) return null;
            renderMermaid(content, applyPreview);
            return undefined;
          },
        },
      },
    });
    const marker = this.listMarker;
    crepe.editor
      .config((ctx) => configureMarkdownSerializer(ctx, marker))
      .use(highlightMark)
      .use(linkFromClipboard)
      .use(findPlugin)
      .use(rawHtmlPresentationPlugin)
      .use(imageToolbarPlugin)
      .use(emojiInputRule)
      .use(listIndentKeymap);
    crepe.on((listener) => {
      listener.markdownUpdated(() => {
        this.onChange();
        this.resolveRawHtmlImages();
      });
    });
    await crepe.create();
    this.crepe = crepe;
    patchImageBlockMarkdown(crepe);
    patchHtmlMarkdown(crepe);
    this.blockMenu = installBlockMenu(crepe);
    if (markdown) this.setContent(markdown);
  }

  /** Rebuild the instance in place, keeping the current content. */
  async reload(): Promise<void> {
    if (!this.crepe) return;
    await this.init(this.getMarkdown());
  }

  /** Replace the whole document without tearing the instance down. */
  setContent(markdown: string): void {
    this.crepe?.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const doc = ctx.get(parserCtx)(markdown);
      if (!doc) return;
      const schema = ctx.get(schemaCtx);
      const plugins = ctx.get(prosePluginsCtx);
      const overrideOptions = ctx.get(editorStateOptionsCtx);
      let state = EditorState.create(overrideOptions({ schema, doc, plugins }));
      // `EditorState.create()` skips plugins' `appendTransaction` hooks
      // (trailing paragraph, `prosemirror-tables`' `fixTables`, ordered-list
      // label sync, etc.). Settle them in memory before mounting so
      // `adoptNormalized()` sees the final document, undo history starts empty,
      // and NodeViews mount only once.
      const settled = state.apply(state.tr);
      if (!settled.doc.eq(state.doc)) {
        state = EditorState.create(
          overrideOptions({ schema, doc: settled.doc, plugins }),
        );
      }
      view.updateState(state);
    });
    this.resolveRawHtmlImages();
  }

  /** Let raw-HTML `<img>` tags load local files, like Markdown images do. */
  private resolveRawHtmlImages(): void {
    resolveRawHtmlImages(this.host, this.resolveImageSrc);
  }

  /** The document as Markdown, ending in exactly one line break. The editor
   *  keeps an empty paragraph after a closing list, code block, table etc., and
   *  adds it only some time after loading: written out it would be a blank line
   *  that makes an untouched file look changed. */
  getMarkdown(): string {
    return (this.crepe?.getMarkdown() ?? "").replace(/\n{2,}$/, "\n");
  }

  /** Stable per-block entries straight from ProseMirror's document tree via
   *  `view.nodeDOM(pos)` (top-level nodes + flattened list items). Immune to
   *  dynamic DOM chrome (CodeMirror widgets, line numbers, Copy button,
   *  Mermaid SVG, KaTeX MathML, placeholders) and immune to `<br />` / HTML
   *  node-count mismatches between `pm.children` and `doc`. */
  getBlocks(): { el: HTMLElement; key: string; nestedStart: HTMLElement | null }[] {
    const view = this.view();
    if (!view) return [];
    const out: { el: HTMLElement; key: string; nestedStart: HTMLElement | null }[] = [];
    const walk = (parent: { forEach: (cb: (node: any, offset: number) => void) => void }, contentStart: number) => {
      parent.forEach((node, offset) => {
        const pos = contentStart + offset;
        const name: string = node.type.name;
        if (name === "bullet_list" || name === "ordered_list") {
          walk(node, pos + 1);
        } else if (name === "list_item") {
          let own = "";
          const nested: { node: any; contentStart: number; pos: number }[] = [];
          node.forEach((child: any, childOffset: number) => {
            const childPos = pos + 1 + childOffset;
            if (child.type.name === "bullet_list" || child.type.name === "ordered_list") {
              nested.push({ node: child, contentStart: childPos + 1, pos: childPos });
            } else {
              own += child.textContent;
            }
          });
          const dom = view.nodeDOM(pos);
          if (dom instanceof HTMLElement) {
            const nestedDom = nested.length ? view.nodeDOM(nested[0].pos) : null;
            out.push({
              el: dom,
              key: `list_item\u0000${node.attrs?.checked ?? ""}\u0000${own}`,
              nestedStart: nestedDom instanceof HTMLElement ? nestedDom : null,
            });
          }
          for (const sub of nested) walk(sub.node, sub.contentStart);
        } else {
          const dom = view.nodeDOM(pos);
          if (!(dom instanceof HTMLElement)) return;
          const lang = typeof node.attrs?.language === "string" ? node.attrs.language : "";
          const src = typeof node.attrs?.src === "string" ? node.attrs.src : "";
          const level = typeof node.attrs?.level === "number" ? String(node.attrs.level) : "";
          out.push({
            el: dom,
            key: `${name}\u0000${level}:${lang}:${src}\u0000${node.textContent}`,
            nestedStart: null,
          });
        }
      });
    };
    walk(view.state.doc, 0);
    return out;
  }

  setSpellcheck(on: boolean): void {
    this.host
      .querySelector(".ProseMirror")
      ?.setAttribute("spellcheck", String(on));
  }

  setDirection(dir: "ltr" | "rtl"): void {
    this.host.querySelector(".ProseMirror")?.setAttribute("dir", dir);
    (this.host.querySelector(".milkdown") as HTMLElement | null)?.setAttribute(
      "dir",
      dir,
    );
  }

  focus(): void {
    (this.host.querySelector(".ProseMirror") as HTMLElement | null)?.focus();
  }

  /** Turn the block(s) touched by the selection into `id`'s type — the same
   *  conversion as the matching ⠿ menu entry (see block-menu.ts). */
  runBlockAction(id: BlockActionId): void {
    if (this.crepe) runBlockAction(this.crepe, id);
  }

  /** Re-label UI after a language change (block menu; placeholder waits for a
   *  reload — it is only visible on an empty document). */
  retranslate(): void {
    this.blockMenu?.retranslate();
  }

  /** Insert plain text at the cursor (used for emoji). */
  insertText(text: string): void {
    const view = this.view();
    if (!view) return;
    view.dispatch(view.state.tr.insertText(text));
    view.focus();
  }

  /** Put the cursor where line `line` (0-based), column `col` (0-based) of the Markdown file `md` is. The rendered line is looked up in
   *  the document (the same text, the n-th time it occurs); false if it was not found. */
  gotoSource(md: string, line: number, col: number): boolean {
    const view = this.view();
    if (!view) return false;
    const lines = md.split("\n").map((l) => l.replace(/\r$/, ""));
    line = Math.min(Math.max(line, 0), lines.length - 1);
    const plain = (s: string): { text: string; prefix: number } => {
      const m = /^(\s*(?:>\s*)*(?:(?:[-*+]|\d+[.)])\s+)?(?:\[[ xX]\]\s+)?(?:#{1,6}\s+)?)/.exec(s);
      const prefix = m ? m[1].length : 0;
      const text = s
        .slice(prefix)
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/<[^>]*>/g, "")
        .replace(/[*_~`=]/g, "")
        .trim();
      return { text, prefix };
    };
    // a blank or markup-only line: use the closest text line above it
    let at = line;
    while (at > 0 && !plain(lines[at]).text) at--;
    const target = plain(lines[at]);
    if (!target.text) return false;
    let nth = 0;
    for (let i = 0; i <= at; i++) if (plain(lines[i]).text === target.text) nth++;
    let offset = at === line ? plain(lines[line].slice(0, col)).text.length : 0;
    let seen = 0;
    let found = -1;
    view.state.doc.descendants((node, pos) => {
      if (found >= 0) return false;
      if (!node.isTextblock) return true;
      const text = node.textContent;
      const i = text.indexOf(target.text);
      if (i >= 0 && ++seen === nth) {
        found = pos + 1 + Math.min(text.length, i + offset);
      }
      return false;
    });
    if (found < 0) return false;
    const sel = TextSelection.near(view.state.doc.resolve(found));
    view.dispatch(view.state.tr.setSelection(sel).scrollIntoView());
    view.focus();
    return true;
  }

  /** Viewport rectangle of the caret, for anchoring popups. */
  caretRect(): DOMRect | null {
    const view = this.view();
    if (!view) return null;
    try {
      const c = view.coordsAtPos(view.state.selection.head);
      return new DOMRect(c.left, c.top, c.right - c.left, c.bottom - c.top);
    } catch {
      return null;
    }
  }

  // --- find / replace ----------------------------------------------------

  private view(): EditorView | null {
    return this.crepe?.editor.action((ctx) => ctx.get(editorViewCtx)) ?? null;
  }

  private status(): FindStatus {
    const view = this.view();
    return statusOf(view ? findKey.getState(view.state) : null);
  }

  private scrollToActive(): void {
    const view = this.view();
    if (!view) return;
    const m = activeMatch(findKey.getState(view.state));
    if (!m) return;
    const at = view.domAtPos(m.from);
    const el =
      at.node.nodeType === 1
        ? (at.node as HTMLElement)
        : at.node.parentElement;
    el?.scrollIntoView({ block: "center", inline: "nearest" });
  }

  /** Selected text, for pre-filling the find box. */
  selectionText(): string {
    const view = this.view();
    if (!view) return "";
    const { from, to } = view.state.selection;
    return from === to ? "" : view.state.doc.textBetween(from, to, " ");
  }

  findSet(query: string, caseSensitive: boolean): FindStatus {
    const view = this.view();
    if (!view) return { count: 0, index: 0 };
    view.dispatch(
      view.state.tr.setMeta(findKey, { query, caseSensitive, active: 0 }),
    );
    this.scrollToActive();
    return this.status();
  }

  findStep(dir: 1 | -1): FindStatus {
    const view = this.view();
    if (!view) return { count: 0, index: 0 };
    view.dispatch(view.state.tr.setMeta(findKey, { step: dir }));
    this.scrollToActive();
    return this.status();
  }

  findClear(): void {
    const view = this.view();
    view?.dispatch(view.state.tr.setMeta(findKey, { query: "" }));
  }

  findReplace(replacement: string): FindStatus {
    const view = this.view();
    if (!view) return { count: 0, index: 0 };
    const m = activeMatch(findKey.getState(view.state));
    if (!m) return this.status();
    const tr = view.state.tr;
    if (replacement) tr.insertText(replacement, m.from, m.to);
    else tr.delete(m.from, m.to);
    // Keep the same ordinal so the selection lands on the following match.
    tr.setMeta(findKey, { active: findKey.getState(view.state)?.active ?? 0 });
    view.dispatch(tr);
    this.scrollToActive();
    return this.status();
  }

  findReplaceAll(replacement: string): FindStatus {
    const view = this.view();
    if (!view) return { count: 0, index: 0 };
    const matches = allMatches(findKey.getState(view.state));
    if (!matches.length) return { count: 0, index: 0 };
    const tr = view.state.tr;
    for (let i = matches.length - 1; i >= 0; i--) {
      const m = matches[i];
      if (replacement) tr.insertText(replacement, m.from, m.to);
      else tr.delete(m.from, m.to);
    }
    tr.setMeta(findKey, { active: 0 });
    view.dispatch(tr);
    return this.status();
  }

  async destroy(): Promise<void> {
    this.blockMenu?.dispose();
    this.blockMenu = null;
    if (this.crepe) {
      await this.crepe.destroy();
      this.crepe = null;
    }
    this.host.replaceChildren();
  }
}
