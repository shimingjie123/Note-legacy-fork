import { useLayoutEffect, useRef } from "react";
import { getSchema, type JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Code from "@tiptap/extension-code";
import { DOMSerializer, type Schema } from "@tiptap/pm/model";
import { headingFoldLevel } from "./commands";
import { paragraphsToTipTap } from "./codec";
import { NoteLink, NoteMath, NoteOpaqueInline, NoteParagraph, NoteRun, NoteStyle, NoteSubscript, NoteSuperscript } from "./extensions";
import { array, isList, number, record, text } from "./model";

let previewSerializer: { schema: Schema; serializer: DOMSerializer } | null = null;

/** The ProseMirror schema used by text editors, shared so off-screen previews do not create an EditorView. */
function previewCodec() {
  if (!previewSerializer) {
    const schema = getSchema([
      StarterKit.configure({
        paragraph: false, heading: false, bulletList: false, orderedList: false, listItem: false, listKeymap: false,
        blockquote: false, codeBlock: false, horizontalRule: false, hardBreak: false, trailingNode: false, link: false, code: false,
      }),
      Code.extend({ excludes: "" }), NoteParagraph, NoteRun, NoteStyle, NoteSuperscript, NoteSubscript, NoteLink, NoteMath, NoteOpaqueInline,
    ]);
    previewSerializer = { schema, serializer: DOMSerializer.fromSchema(schema) };
  }
  return previewSerializer;
}

/** Adds the layout-affecting paragraph decorations (list numbers, folded sections, grouped code/quotes) that the editor plugin normally draws. */
function decoratePreview(root: HTMLElement, paragraphs: unknown[]) {
  const rows = paragraphs.map(value => {
    const paragraph = record(value);
    return {
      style: text(paragraph.style, "body"),
      indent: Math.max(0, Math.min(6, number(paragraph.indentLevel))),
      collapsed: paragraph.isCollapsed === true,
    };
  });
  const visible: boolean[] = [];
  let hiddenLevel = 0;
  for (const row of rows) {
    const level = headingFoldLevel(row.style);
    if (hiddenLevel && level && level <= hiddenLevel) hiddenLevel = 0;
    const hidden = hiddenLevel > 0;
    if (!hidden && level && row.collapsed) hiddenLevel = level;
    visible.push(!hidden);
  }
  const visibleRows: number[] = [];
  rows.forEach((_, index) => { if (visible[index]) visibleRows.push(index); });
  const visibleIndex = new Map<number, number>();
  visibleRows.forEach((rowIndex, index) => visibleIndex.set(rowIndex, index));
  const children = Array.from(root.children) as HTMLElement[];
  const numberedCounters = new Map<number, number>();
  rows.forEach((row, index) => {
    const element = children[index];
    if (!element) return;
    // ProseMirror inserts a trailing <br> into empty paragraphs; without it an empty block collapses to min-height.
    if (!element.firstChild) element.appendChild(document.createElement("br"));
    if (!visible[index]) { element.classList.add("ax-editor-folded"); return; }
    if (row.style !== "numberedList") {
      if (isList(row.style)) {
        for (const key of numberedCounters.keys()) if (key >= row.indent) numberedCounters.delete(key);
      } else numberedCounters.clear();
    } else {
      const next = (numberedCounters.get(row.indent) ?? 0) + 1;
      numberedCounters.set(row.indent, next);
      for (const key of numberedCounters.keys()) if (key > row.indent) numberedCounters.delete(key);
      element.setAttribute("data-number", next + ".");
    }
    const vIdx = visibleIndex.get(index) ?? -1;
    const prev = vIdx > 0 ? rows[visibleRows[vIdx - 1]] : null;
    const next = vIdx >= 0 && vIdx < visibleRows.length - 1 ? rows[visibleRows[vIdx + 1]] : null;
    if (row.style === "monostyled") {
      const samePrev = prev?.style === "monostyled", sameNext = next?.style === "monostyled";
      element.setAttribute("data-mono-group", samePrev && sameNext ? "mid" : samePrev ? "end" : sameNext ? "start" : "single");
      const language = text(record(paragraphs[index]).codeLanguage).trim();
      if (!samePrev && language) element.setAttribute("data-code-lang", language.toUpperCase());
    } else if (row.style === "blockQuote") {
      const samePrev = prev?.style === "blockQuote" && prev.indent === row.indent;
      const sameNext = next?.style === "blockQuote" && next.indent === row.indent;
      element.setAttribute("data-quote-group", samePrev && sameNext ? "mid" : samePrev ? "end" : sameNext ? "start" : "single");
    }
  });
}

/** Lightweight read-only rendering for rich text segments that are still far from the viewport. */
export function RichTextPreview({ paragraphs, readOnly }: { paragraphs: unknown; readOnly: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    const { schema, serializer } = previewCodec();
    const node = schema.nodeFromJSON(paragraphsToTipTap(paragraphs) as JSONContent);
    const fragment = serializer.serializeFragment(node.content);
    element.replaceChildren(fragment);
    decoratePreview(element, array(paragraphs));
  }, [paragraphs]);
  return <div className="ax-editor-preview-shell" aria-busy="false">
    <div ref={host} className="ax-editor-prosemirror ax-editor-prosemirror-static" data-note-preview="true" data-readonly={readOnly ? "true" : "false"} />
  </div>;
}