// Optional line-number gutter + change-history bar for the Markdown source view.
// Marks unsaved edits in orange and lines saved during this session in green
// (Notepad++ / Scintilla style), and stays aligned with soft-wrapped lines.

const MAX_GUTTER_LINES = 5000;
const MAX_MEASURE_LINES = 2000;

export interface SourceGutter {
  /** Recompute line numbers & change markers (call after tab switch, load, or save). */
  refresh(original: string, saved: string): void;
  setEnabled(on: boolean): void;
}

type LineState = "clean" | "modified" | "saved";

/** Mark lines/blocks in `current` that differ from `reference` using
 *  prefix/suffix trimming plus a bounded LCS so insertions don't paint the
 *  entire rest of the document as modified. */
function markDiff(current: string[], reference: string[]): boolean[] {
  const flags = new Array<boolean>(current.length).fill(false);
  let start = 0;
  const minLen = Math.min(current.length, reference.length);
  while (start < minLen && current[start] === reference[start]) start++;

  let curEnd = current.length - 1;
  let refEnd = reference.length - 1;
  while (curEnd >= start && refEnd >= start && current[curEnd] === reference[refEnd]) {
    curEnd--;
    refEnd--;
  }

  const m = curEnd - start + 1;
  const n = refEnd - start + 1;
  if (m <= 0) return flags;
  if (n <= 0 || m * n > 200_000) {
    for (let i = start; i <= curEnd; i++) flags[i] = true;
    return flags;
  }

  const width = n + 1;
  const dp = new Uint16Array((m + 1) * width);
  for (let i = m - 1; i >= 0; i--) {
    const a = current[start + i];
    const row = i * width;
    const nextRow = (i + 1) * width;
    for (let j = n - 1; j >= 0; j--) {
      if (a === reference[start + j]) dp[row + j] = dp[nextRow + j + 1] + 1;
      else dp[row + j] = dp[nextRow + j] >= dp[row + j + 1] ? dp[nextRow + j] : dp[row + j + 1];
    }
  }

  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (current[start + i] === reference[start + j]) {
      i++;
      j++;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
      flags[start + i] = true;
      i++;
    } else {
      j++;
    }
  }
  while (i < m) {
    flags[start + i] = true;
    i++;
  }
  return flags;
}

/** Compute per-line/block change status against the last saved and initial snapshots. */
function computeLineStates(current: string[], saved: string[], original: string[]): LineState[] {
  const modified = markDiff(current, saved);
  const savedChanged = markDiff(current, original);
  const states: LineState[] = new Array(current.length);
  for (let i = 0; i < current.length; i++) {
    if (modified[i]) states[i] = "modified";
    else if (savedChanged[i]) states[i] = "saved";
    else states[i] = "clean";
  }
  return states;
}

export function attachSourceGutter(
  wrap: HTMLElement,
  ta: HTMLTextAreaElement,
  gutter: HTMLElement,
): SourceGutter {
  let enabled = false;
  let lastOriginal = "";
  let lastSaved = "";

  const measure = document.createElement("div");
  measure.className = "sg-measure";
  measure.setAttribute("aria-hidden", "true");
  wrap.appendChild(measure);

  const syncScroll = () => {
    gutter.scrollTop = ta.scrollTop;
  };

  const paint = () => {
    wrap.classList.toggle("has-gutter", enabled);
    gutter.hidden = !enabled;
    if (!enabled) return;

    const lines = ta.value.split("\n");
    if (lines.length > MAX_GUTTER_LINES) {
      gutter.innerHTML = "";
      return;
    }

    const states = computeLineStates(lines, lastSaved.split("\n"), lastOriginal.split("\n"));
    const cs = getComputedStyle(ta);
    const padLeft = parseFloat(cs.paddingLeft) || 0;
    const padRight = parseFloat(cs.paddingRight) || 0;
    const contentWidth = Math.max(40, ta.clientWidth - padLeft - padRight);
    const lineHeight = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 15) * 1.7;

    let heights: number[] | null = null;
    if (lines.length <= MAX_MEASURE_LINES) {
      if (!ta.offsetParent || ta.clientWidth === 0) {
        requestAnimationFrame(paint);
      } else {
        measure.style.width = `${contentWidth}px`;
        measure.style.font = cs.font;
        measure.style.lineHeight = cs.lineHeight;
        measure.style.tabSize = cs.tabSize;
        const frag = document.createDocumentFragment();
        for (const line of lines) {
          const row = document.createElement("div");
          row.textContent = line || " ";
          frag.appendChild(row);
        }
        measure.replaceChildren(frag);
        heights = new Array(lines.length);
        const children = measure.children;
        for (let i = 0; i < children.length; i++) {
          heights[i] = Math.max(lineHeight, (children[i] as HTMLElement).offsetHeight);
        }
        measure.replaceChildren();
      }
    }

    const frag = document.createDocumentFragment();
    for (let i = 0; i < lines.length; i++) {
      const el = document.createElement("div");
      el.className =
        states[i] === "modified"
          ? "sg-line sg-modified"
          : states[i] === "saved"
            ? "sg-line sg-saved"
            : "sg-line";
      el.textContent = String(i + 1);
      if (heights) el.style.height = `${heights[i]}px`;
      frag.appendChild(el);
    }
    gutter.replaceChildren(frag);
    gutter.style.paddingTop = cs.paddingTop;
    gutter.style.paddingBottom = cs.paddingBottom;
    syncScroll();
  };

  ta.addEventListener("input", paint);
  ta.addEventListener("scroll", syncScroll);
  new ResizeObserver(() => {
    if (!enabled || !ta.offsetParent) return;
    paint();
  }).observe(ta);

  return {
    refresh(original: string, saved: string) {
      lastOriginal = original;
      lastSaved = saved;
      paint();
    },
    setEnabled(on: boolean) {
      if (enabled === on) return;
      enabled = on;
      paint();
    },
  };
}

export interface EditorGutter {
  /** Recompute block numbers & change markers in the WYSIWYG editor. */
  refresh(tabId: string, savedTick?: boolean): void;
  setEnabled(on: boolean): void;
}

export interface EditorGutterBlock {
  el: HTMLElement;
  key: string;
  nestedStart: HTMLElement | null;
}

/** Lightweight block-number + orange/green change-history gutter for the WYSIWYG editor.
 *  Lives inside `#editor` as an `aria-hidden` overlay so it scrolls natively with the document.
 *  Re-attaches itself whenever `editor.init()` / `editor.reload()` clears `#editor`. */
export function attachEditorGutter(
  editorHost: HTMLElement,
  getBlocks?: () => EditorGutterBlock[],
): EditorGutter {
  let enabled = false;
  let activeTabId = "";
  let observedPm: HTMLElement | null = null;
  const originals = new Map<string, string[]>();
  const savedMap = new Map<string, string[]>();

  const gutter = document.createElement("div");
  gutter.id = "editor-gutter";
  gutter.setAttribute("aria-hidden", "true");
  gutter.hidden = true;
  editorHost.appendChild(gutter);

  const ensureAttached = () => {
    if (gutter.parentElement !== editorHost) {
      editorHost.appendChild(gutter);
    }
  };

  const isIgnorableChild = (el: HTMLElement): boolean => {
    const tag = el.tagName;
    return (
      tag === "BR" ||
      el.hidden ||
      el.style.display === "none" ||
      el.classList.contains("ProseMirror-widget") ||
      el.classList.contains("ProseMirror-gapcursor") ||
      el.classList.contains("ProseMirror-separator")
    );
  };

  const fallbackKey = (el: HTMLElement): string => {
    const tag = el.tagName;
    if (el.classList.contains("milkdown-code-block")) {
      const code = el.querySelector<HTMLElement>(".cm-content");
      return `CODE\u0000${code?.textContent ?? ""}`;
    }
    return `${tag}\u0000${el.textContent ?? ""}`;
  };

  const collectBlocks = (pm: HTMLElement): { els: HTMLElement[]; texts: string[]; nestedStarts: (HTMLElement | null)[] } => {
    const els: HTMLElement[] = [];
    const texts: string[] = [];
    const nestedStarts: (HTMLElement | null)[] = [];
    const walk = (container: HTMLElement) => {
      for (const child of Array.from(container.children)) {
        const el = child as HTMLElement;
        if (isIgnorableChild(el)) continue;
        const tag = el.tagName;
        if (tag === "UL" || tag === "OL") {
          walk(el);
        } else if (tag === "LI") {
          let own = "";
          let firstNested: HTMLElement | null = null;
          for (const node of Array.from(el.childNodes)) {
            if (node.nodeType === 1) {
              const childEl = node as HTMLElement;
              if (childEl.tagName === "UL" || childEl.tagName === "OL") {
                if (!firstNested) firstNested = childEl;
                continue;
              }
            }
            own += node.textContent ?? "";
          }
          els.push(el);
          texts.push(`LI\u0000${own}`);
          nestedStarts.push(firstNested);
          for (const sub of Array.from(el.children)) {
            const subEl = sub as HTMLElement;
            if (subEl.tagName === "UL" || subEl.tagName === "OL") walk(subEl);
          }
        } else {
          els.push(el);
          texts.push(fallbackKey(el));
          nestedStarts.push(null);
        }
      }
    };
    walk(pm);
    return { els, texts, nestedStarts };
  };

  const readBlocks = () => {
    const pm = editorHost.querySelector<HTMLElement>(".milkdown .ProseMirror");
    if (!pm) return { pm: null, els: [] as HTMLElement[], texts: [] as string[], nestedStarts: [] as (HTMLElement | null)[] };
    const docBlocks = getBlocks?.();
    if (docBlocks && docBlocks.length > 0) {
      return {
        pm,
        els: docBlocks.map((b) => b.el),
        texts: docBlocks.map((b) => b.key),
        nestedStarts: docBlocks.map((b) => b.nestedStart),
      };
    }
    return { pm, ...collectBlocks(pm) };
  };

  const resizeObserver = new ResizeObserver(() => {
    if (enabled && !editorHost.hidden) schedulePaint();
  });
  resizeObserver.observe(editorHost);

  const syncObservedPm = (pm: HTMLElement | null) => {
    if (pm === observedPm) return;
    if (observedPm) resizeObserver.unobserve(observedPm);
    observedPm = pm;
    if (pm) resizeObserver.observe(pm);
  };

  let raf = 0;
  const paint = () => {
    raf = 0;
    ensureAttached();
    editorHost.classList.toggle("has-gutter", enabled);
    gutter.hidden = !enabled;
    if (!enabled) {
      gutter.style.height = "";
      return;
    }

    const { pm, els, texts, nestedStarts } = readBlocks();
    syncObservedPm(pm);
    if (!els.length || els.length > MAX_GUTTER_LINES) {
      gutter.replaceChildren();
      gutter.style.height = "";
      return;
    }

    if (activeTabId && !originals.has(activeTabId)) {
      originals.set(activeTabId, [...texts]);
      savedMap.set(activeTabId, [...texts]);
    }
    const orig = originals.get(activeTabId) ?? texts;
    const sav = savedMap.get(activeTabId) ?? texts;
    const states = computeLineStates(texts, sav, orig);

    const hostRect = editorHost.getBoundingClientRect();
    const scrollTop = editorHost.scrollTop;
    let maxBottom = editorHost.clientHeight;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < els.length; i++) {
      const r = els[i].getBoundingClientRect();
      const top = Math.round(r.top - hostRect.top + scrollTop);
      const nested = nestedStarts[i];
      const rawHeight = nested ? nested.getBoundingClientRect().top - r.top : r.height;
      const height = Math.max(18, Math.round(rawHeight));
      if (top + height > maxBottom) maxBottom = top + height;
      const row = document.createElement("div");
      row.className =
        states[i] === "modified"
          ? "eg-line sg-modified"
          : states[i] === "saved"
            ? "eg-line sg-saved"
            : "eg-line";
      row.style.top = `${top}px`;
      row.style.height = `${height}px`;
      row.textContent = String(i + 1);
      frag.appendChild(row);
    }
    gutter.style.height = `${maxBottom + 32}px`;
    gutter.replaceChildren(frag);
  };

  const schedulePaint = () => {
    if (!enabled) return;
    if (raf) cancelAnimationFrame(raf);
    raf = requestAnimationFrame(paint);
  };

  editorHost.addEventListener("input", schedulePaint, { passive: true });

  // `editor.init()` and `editor.reload()` call `editorHost.replaceChildren()`,
  // which detaches `#editor-gutter`. Re-attach and repaint once the new DOM lands.
  new MutationObserver((mutations) => {
    if (!enabled) return;
    let relevant = false;
    for (const m of mutations) {
      if (m.removedNodes.length > 0) {
        relevant = true;
        break;
      }
      for (const n of Array.from(m.addedNodes)) {
        if (n !== gutter) {
          relevant = true;
          break;
        }
      }
      if (relevant) break;
    }
    if (relevant) schedulePaint();
  }).observe(editorHost, { childList: true });

  return {
    refresh(tabId: string, savedTick = false) {
      activeTabId = tabId;
      if (savedTick && tabId) {
        const { texts } = readBlocks();
        if (texts.length) {
          if (!originals.has(tabId)) originals.set(tabId, [...texts]);
          savedMap.set(tabId, [...texts]);
        }
      }
      schedulePaint();
    },
    setEnabled(on: boolean) {
      if (enabled === on) return;
      enabled = on;
      if (!on) {
        editorHost.classList.remove("has-gutter");
        gutter.hidden = true;
        gutter.style.height = "";
      } else {
        ensureAttached();
        schedulePaint();
      }
    },
  };
}
