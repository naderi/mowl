// Subtle Obsidian-style Markdown syntax hints around the active heading or
// formatted span under the caret (opt-in via settings.show_active_syntax).
// Pure ProseMirror decorations — never mutates the document or serialization.

import { $prose } from "@milkdown/kit/utils";
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import type { EditorState } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";

const MARK_TOKENS: Record<string, [string, string]> = {
  strong: ["**", "**"],
  emphasis: ["*", "*"],
  inlineCode: ["`", "`"],
  strike_through: ["~~", "~~"],
  highlight: ["==", "=="],
  link: ["[", "]"],
};

const activeSyntaxKey = new PluginKey("mowl-active-syntax");

function buildDecorations(state: EditorState): DecorationSet {
  const { $from, empty } = state.selection;
  if (!empty) return DecorationSet.empty;

  const decos: Decoration[] = [];

  // Active heading prefix (# , ## , ### ...)
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (node.type.name === "heading") {
      const level = Math.max(1, Math.min(6, Number(node.attrs.level) || 1));
      const pos = $from.before(d);
      decos.push(
        Decoration.node(pos, pos + node.nodeSize, {
          class: "mowl-syn-heading",
          "data-syn-prefix": `${"#".repeat(level)} `,
        }),
      );
      break;
    }
  }

  // Active inline mark span under/adjacent to the caret
  const parent = $from.parent;
  if (parent.isTextblock && parent.content.size > 0) {
    const parentStart = $from.start();
    const offset = $from.parentOffset;

    let targetIndex = -1;
    let cursor = 0;
    for (let i = 0; i < parent.childCount; i++) {
      const child = parent.child(i);
      const next = cursor + child.nodeSize;
      if (offset >= cursor && offset <= next && child.isText && child.marks.length > 0) {
        targetIndex = i;
        if (offset < next) break; // prefer the mark the caret is strictly inside
      }
      cursor = next;
    }

    if (targetIndex >= 0) {
      const child = parent.child(targetIndex);
      const mark = child.marks.find((m) => m.type.name in MARK_TOKENS);
      if (mark) {
        const [open, close] = MARK_TOKENS[mark.type.name];
        let startIdx = targetIndex;
        let endIdx = targetIndex;
        while (startIdx > 0 && parent.child(startIdx - 1).marks.some((m) => m.eq(mark))) {
          startIdx--;
        }
        while (
          endIdx + 1 < parent.childCount &&
          parent.child(endIdx + 1).marks.some((m) => m.eq(mark))
        ) {
          endIdx++;
        }
        let from = parentStart;
        for (let i = 0; i < startIdx; i++) from += parent.child(i).nodeSize;
        let to = from;
        for (let i = startIdx; i <= endIdx; i++) to += parent.child(i).nodeSize;
        decos.push(
          Decoration.inline(from, to, {
            class: "mowl-syn-mark",
            "data-syn-open": open,
            "data-syn-close": close,
          }),
        );
      }
    }
  }

  return decos.length ? DecorationSet.create(state.doc, decos) : DecorationSet.empty;
}

export const activeSyntaxPlugin = $prose(
  () =>
    new Plugin({
      key: activeSyntaxKey,
      props: {
        decorations(state) {
          return buildDecorations(state);
        },
      },
    }),
);
