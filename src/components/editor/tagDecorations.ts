import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Decoration } from "@tiptap/pm/view";

/** A tag name as typed after `#`: no whitespace, starts with a letter/digit/CJK character. */
export const TAG_NAME_PATTERN = /^[A-Za-z0-9_\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}][A-Za-z0-9_/\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}-]*$/u;

const PREPROCESSOR_DIRECTIVES = new Set([
  "if", "ifdef", "ifndef", "else", "elif", "endif", "define", "undef", "include", "include_next",
  "import", "pragma", "error", "warning", "line", "assert", "ident", "sccs",
]);
export function isTagName(value: string): boolean {
  return TAG_NAME_PATTERN.test(value) && !PREPROCESSOR_DIRECTIVES.has(value.toLowerCase());
}

// Tags are explicit editor marks (noteStyle.tagName) created through the `#`
// menu or by typing `#tag `, so plain text like `#include <stdio.h>` in
// imported documents is never decorated or indexed as a tag.

const inlineWiki = /\[\[([^\n\]]+(?:\](?!\])[^\n\]]*)*)\]\]/g;
interface Range { from: number; to: number; tag: string }
interface Run { start: number; end: number; offset: number; protectedText: boolean }
const detectedWiki = new WeakMap<ProseMirrorNode, Range[]>();

function detectWiki(node: ProseMirrorNode): Range[] {
  const ranges: Range[] = [], runs: Run[] = [];
  let source = "";
  node.forEach((child, offset) => {
    // An empty stored run takes one editor position but contributes no visible text.
    if (child.type.name === "noteOpaqueInline" && child.attrs.empty) return;
    const start = source.length;
    source += child.text ?? "\uFFFC";
    const protectedText = !child.isText || child.marks.some(mark => mark.type.name === "code" || mark.type.name === "noteLink");
    runs.push({ start, end: source.length, offset, protectedText });
  });
  for (const match of source.matchAll(inlineWiki)) {
    const title = match[1].trim();
    if (!title || title.includes("\uFFFC")) continue;
    const start = match.index, end = start + match[0].length;
    const spanRuns = runs.filter(run => run.end > start && run.start < end);
    if (!spanRuns.length || spanRuns.some(run => run.protectedText)) continue;
    for (const run of spanRuns) {
      ranges.push({ from: run.offset + Math.max(start - run.start, 0), to: run.offset + Math.min(run.end, end) - run.start, tag: title });
    }
  }
  return ranges;
}

export function wikiLinkDecorations(node: ProseMirrorNode, position: number): Decoration[] {
  if (node.attrs.style === "monostyled") return [];
  let ranges = detectedWiki.get(node);
  if (!ranges) {
    ranges = node.textContent.includes("[[") ? detectWiki(node) : [];
    detectedWiki.set(node, ranges);
  }
  return ranges.map(({ from, to, tag }) => Decoration.inline(position + 1 + from, position + 1 + to,
    { class: "ax-editor-note-link ax-editor-wiki-link", "data-wiki-title": tag }, { inlineKind: "tagOrWiki" }));
}