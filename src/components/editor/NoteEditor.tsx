import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { editorTypographyVars } from "../../styles/theme";
import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { ArrowDown, ArrowUp, Copy, Trash2 } from "lucide-react";
import { registerWorkspaceCommand, registerWorkspaceFlush, useWorkspaceStore, withWorkspaceWriteBarrier } from "../../store";
import { notifyNoteEditorSettled, registerNoteEditorProbe } from "../../store/workspace";
import { BlockSegment } from "./BlockSegments";
import { headingFoldLevel, NATIVE_EDITOR_MENU_COMMANDS, runEditorCommand, selectedParagraphs } from "./commands";
import { insertSegmentsAtSelection, mergeAdjacentRichText, rememberInsertion, segmentKey, splitOversizedRichText } from "./documentEditing";
import { FindBar } from "./FindBar";
import { LinkPanel, TaskPanel } from "./EditorPanels";
import { FormatToolbar } from "./FormatToolbar";
import { LazyBlockSegment } from "./LazyBlockSegment";
import { RichTextSegment } from "./RichTextSegment";
import type { SegmentFlushHandle } from "./RichTextSegment";
import { array, changeSegment, jsonKey, makeRichText, makeSegment, newId, paragraphText, readDocument, readSegment, record, text } from "./model";
import { useLanguage } from "../common/useLanguage";
import { ImageLightbox } from "../common/ImageLightbox";
import { editorText } from "./localization";
import { useAudioRequests } from "./useAudioRequests";
import { useEditorRegistry } from "./useEditorRegistry";
import { parseMarkdownDocument } from "./markdown";
import { noteDocumentToMarkdown, stripMarkdownFence } from "../ai/aiSerialize";
import { openAiDock, requestAiAction, useAiDocument } from "../ai/aiContext";
import type { AiApplyMode } from "../ai/aiContext";
import type { DecodedDocument } from "./model";
import type { TaskTarget } from "./extensions";
import type { EditorCommandDetail, EditorCommandName, EditorScrollDetail, ExternalBlockKind, NoteEditorProps } from "./types";
import "./editor.css";

interface Panel { kind: "link"; editor: Editor; anchor: DOMRect }
interface AudioDraft { segment: unknown; target: ReturnType<typeof rememberInsertion>; }
interface SavedSelection { segmentId: string; from: number; to: number }
interface HistoryEntry { doc: DecodedDocument; selection?: SavedSelection }
interface History { undo: HistoryEntry[]; redo: HistoryEntry[]; group: string; time: number }
interface NoteAiBridge {
  read: () => { text: string; selection: string };
  apply: (markdown: string, mode: AiApplyMode) => boolean;
}
const nativeCommands: Readonly<Record<string, EditorCommandName>> = {
  ...NATIVE_EDITOR_MENU_COMMANDS,
  "view.back": "outdent",
  "view.forward": "indent",
};
const EMPTY_NOTES: NonNullable<NoteEditorProps["availableNotes"]> = [];
const EMPTY_TAGS: readonly string[] = [];
const EMPTY_CATEGORIES: NonNullable<NoteEditorProps["taskCategories"]> = [];
const editorFocusOrder = new WeakMap<HTMLElement, number>();
let nextEditorFocusOrder = 0;

function isVisibleEditorHost(element: HTMLElement): boolean {
  return !element.closest("[hidden], [inert]") && element.getClientRects().length > 0;
}
function commandOwner(noteId: string, ownerDocument: Document): HTMLElement | null {
  const candidates = Array.from(ownerDocument.querySelectorAll<HTMLElement>(".ax-note-editor[data-note-id]"))
    .filter(element => element.dataset.noteId === noteId && isVisibleEditorHost(element));
  const focused = ownerDocument.activeElement?.closest<HTMLElement>(".ax-note-editor");
  if (focused && candidates.includes(focused)) return focused;
  // Toolbar focus leaves the text selection in the last focused copy of a shared note.
  return candidates.reduce<HTMLElement | null>((owner, candidate) => !owner || (editorFocusOrder.get(candidate) ?? 0) > (editorFocusOrder.get(owner) ?? 0) ? candidate : owner, null);
}

function initialDocument(value: unknown): DecodedDocument {
  const document = readDocument(value);
  const segments = splitOversizedRichText(document.segments);
  const normalized = segments === document.segments ? document : { ...document, segments };
  return normalized.valid && !normalized.segments.length ? { ...normalized, segments: [makeRichText()] } : normalized;
}
// Opening a very large note (hundreds of segments) must not commit, style and lay out the whole
// document in one task: the first batch covers the visible top of the note and the remaining
// segments stream in on subsequent animation frames, keeping every individual task short enough
// for the window to stay draggable and interactive while the note fills in.
const INITIAL_RENDER_BUDGET = 56;
const RENDER_BATCH_BUDGET = 240;
function segmentRenderWeight(value: unknown): number {
  const segment = readSegment(value);
  if (segment.kind === "richText") return 1 + Math.min(24, array(segment.data.paragraphs).length * 2);
  if (segment.kind === "table") {
    let cells = 0;
    for (const row of array(segment.data.rows)) cells += array(row).length;
    // Tables are the most expensive preview to build and lay out, so they weigh in by cell count.
    return 4 + Math.min(56, Math.ceil(cells * 1.5));
  }
  if (segment.kind === "attachment" || segment.kind === "image") return 3;
  return 1;
}
/** Returns the exclusive end index of the segments that fit `budget` starting at `start` (always advances by at least one). */
function segmentBatchEnd(segments: readonly unknown[], start: number, budget: number): number {
  let weight = 0;
  let index = start;
  while (index < segments.length) {
    const next = segmentRenderWeight(segments[index]);
    if (weight > 0 && weight + next > budget) break;
    weight += next;
    index += 1;
  }
  return index;
}
function NoteEditorSession(props: NoteEditorProps) {
  const t = useLanguage();
  const latest = useRef(props); latest.current = props;
  const host = useRef<HTMLDivElement>(null), fileInput = useRef<HTMLInputElement>(null), imageInput = useRef<HTMLInputElement>(null);
  const [document, setDocument] = useState(() => initialDocument(props.document));
  const [syncVersion, setSyncVersion] = useState(0);
  const [renderLimit, setRenderLimit] = useState(() => props.scrollTargetId
    ? Number.MAX_SAFE_INTEGER
    : segmentBatchEnd(document.segments, 0, INITIAL_RENDER_BUDGET));
  const current = useRef(document);
  const activeId = useRef<string | null>(null);
  const aiBridgeRef = useRef<NoteAiBridge | null>(null);
  const aiAdapter = props.aiTitle !== undefined && (props.aiActive ?? true) ? {
    key: `note:${props.noteId}`,
    kind: "note",
    kindLabel: t("笔记", "Note"),
    title: props.aiTitle,
    readOnly: !!props.readOnly,
    supports: (props.readOnly ? [] : ["replace", "insert", "append"]) as readonly AiApplyMode[],
    applyLabels: { replace: t("替换选区/原文", "Replace selection"), insert: t("在光标处插入", "Insert at cursor"), append: t("追加到文末", "Append to note") },
    getContext: () => aiBridgeRef.current ? aiBridgeRef.current.read() : { text: "" },
    apply: (markdown: string, mode: AiApplyMode) => aiBridgeRef.current ? aiBridgeRef.current.apply(markdown, mode) : false,
  } : null;
  useAiDocument(aiAdapter);
  const focusAfterMount = useRef<{ segmentId: string; paragraphIndex: number; edge?: "start" | "end" } | null>(null);
  const lastScrollTarget = useRef({ requested: "", resolved: false });
  const lastReceivedDoc = useRef<unknown>(props.document);
  const forceResyncRef = useRef(false);
  const currentKeyCache = useRef<string | null>(null);
  const currentDocKey = () => currentKeyCache.current ?? (currentKeyCache.current = jsonKey({ ...current.current.root, segments: current.current.segments }));
  const flushers = useRef(new Map<string, SegmentFlushHandle>());
  const registerFlusher = useCallback((id: string, handle: SegmentFlushHandle) => {
    flushers.current.set(id, handle);
    return () => { if (flushers.current.get(id) === handle) flushers.current.delete(id); };
  }, []);
  const isAnySegmentComposing = useCallback(() => (
    composing.current
    || Array.from(flushers.current.values()).some(handle => handle.isComposing())
    || Array.from(registry.current.values()).some(editor => !editor.isDestroyed && editor.view.composing)
  ), []);
  const flushAllSegments = useCallback((): boolean => {
    let flushed = false;
    for (const handle of flushers.current.values()) flushed = handle.flush() || flushed;
    return flushed;
  }, []);
  const discardAllPendingSegments = useCallback(() => {
    forceResyncRef.current = true;
    for (const handle of flushers.current.values()) handle.discard();
  }, []);
  useEffect(() => registerNoteEditorProbe(props.noteId, {
    flushIfSettled: () => isAnySegmentComposing() ? "composing" : (flushAllSegments() ? "flushed" : "clean"),
    discardPending: discardAllPendingSegments,
  }), [props.noteId, isAnySegmentComposing, flushAllSegments, discardAllPendingSegments]);
  const publishedDocuments = useRef(new WeakSet<object>());
  const composing = useRef(false), pendingImports = useRef(0), mounted = useRef(true);
  const compositionWaiters = useRef<(() => void)[]>([]);
  const waitForComposition = () => isAnySegmentComposing() ? new Promise<void>(resolve => compositionWaiters.current.push(resolve)) : Promise.resolve();
  const history = useRef<History>({ undo: [], redo: [], group: "", time: 0 });
  const replacing = useRef(false);
  const replaceMatches = (edit: () => void) => {
    if (isAnySegmentComposing()) return;
    flushAllSegments();
    replacing.current = true;
    try { edit(); flushAllSegments(); }
    finally { replacing.current = false; history.current.group = ""; }
  };
  const [panel, setPanel] = useState<Panel | null>(null), [task, setTask] = useState<TaskTarget | null>(null);
  const [imagePreview, setImagePreview] = useState<{ src: string; alt: string } | null>(null);
  const closeImagePreview = useCallback(() => setImagePreview(null), []);
  const [findFocusRequest, setFindFocusRequest] = useState(0), [importing, setImporting] = useState(false);
  const [activeSegment, setActiveSegment] = useState<string | null>(null);
  // Segments requested by focus restoration, paste/append or heading navigation must mount immediately.
  const [mountRequest, setMountRequest] = useState<string | null>(null);
  const requestMount = useCallback((id: string | null | undefined) => {
    if (!id) return;
    // A target outside the already-rendered prefix must exist in the DOM before it can be focused or scrolled to.
    const index = current.current.segments.findIndex((value, i) => segmentKey(value, i) === id);
    if (index >= 0) setRenderLimit(limit => Math.max(limit, index + 1));
    setMountRequest(id);
  }, []);
  useEffect(() => {
    const total = document.segments.length;
    if (renderLimit >= total) return;
    let cancelled = false;
    let frame = 0, timer = 0;
    const advance = () => {
      frame = 0; timer = 0;
      if (cancelled) return;
      setRenderLimit(limit => {
        const segments = current.current.segments;
        if (limit >= segments.length) return limit;
        return Math.max(limit, segmentBatchEnd(segments, limit, RENDER_BATCH_BUDGET));
      });
    };
    // An animation frame lets the browser paint and process input between batches; hidden windows
    // fall back to a timer because animation frames are suspended while nothing is visible.
    if (window.document.hidden) timer = window.setTimeout(advance, 0);
    else frame = window.requestAnimationFrame(advance);
    return () => {
      cancelled = true;
      if (frame) window.cancelAnimationFrame(frame);
      if (timer) window.clearTimeout(timer);
    };
  }, [document.segments, renderLimit]);
  const { registry, editors } = useEditorRegistry(true);
  const toolbarEditor = (activeSegment ? editors.get(activeSegment) : null)
    ?? Array.from(editors.values()).find(editor => !editor.isDestroyed) ?? null;
  const [audioDraft, setAudioDraft] = useState<AudioDraft | null>(null);
  const audioDraftRef = useRef<AudioDraft | null>(null);
  const audioRequests = useAudioRequests(props.noteId, document.segments, audioDraft?.segment);
  const report = useCallback((message: string) => latest.current.onError?.(message), []);
  const visible = () => !!host.current && isVisibleEditorHost(host.current);
  const captureSelection = (): SavedSelection | undefined => {
    const id = activeId.current;
    if (!id) return undefined;
    const editor = registry.current.get(id);
    if (!editor || editor.isDestroyed) return undefined;
    return { segmentId: id, from: editor.state.selection.from, to: editor.state.selection.to };
  };
  const pendingSelection = useRef<SavedSelection | null>(null);
  const restoreSelection = useCallback((selection?: SavedSelection) => {
    focusAfterMount.current = null;
    pendingSelection.current = selection ?? null;
    if (!selection) return;
    activeId.current = selection.segmentId;
    setActiveSegment(selection.segmentId);
    requestMount(selection.segmentId);
    requestAnimationFrame(() => {
      if (!mounted.current || pendingSelection.current !== selection) return;
      const editor = registry.current.get(selection.segmentId);
      // Undo can recreate a segment. Its ready callback will retry once mounted.
      if (!editor || editor.isDestroyed) return;
      pendingSelection.current = null;
      if (!editor.isEditable || !visible() || isAnySegmentComposing() || activeId.current !== selection.segmentId) return;
      const max = Math.max(1, editor.state.doc.content.size - 1);
      const from = Math.max(1, Math.min(max, selection.from));
      const to = Math.max(1, Math.min(max, selection.to));
      editor.chain().focus().setTextSelection({ from, to }).run();
    });
  }, [registry, isAnySegmentComposing, requestMount]);
  const apply = (next: DecodedDocument, group = "", recordHistory = true, beforeSelection?: SavedSelection) => {
    if (latest.current.readOnly || !current.current.valid) return;
    let nextKey: string | null = null;
    const isProseMirrorStreaming = group.startsWith("text:") || group === "color-preview";
    const isStreaming = isProseMirrorStreaming || group.startsWith("block-text:");
    if (!isStreaming) {
      nextKey = jsonKey({ ...next.root, segments: next.segments });
      if (nextKey === currentDocKey()) return;
    }
    const previous = current.current;
    if (recordHistory) {
      const journal = history.current, now = Date.now();
      if (replacing.current) group = "replace";
      if (!group || journal.group !== group || (!replacing.current && group !== "color-preview" && now - journal.time > 700)) {
        journal.undo.push({ doc: previous, selection: beforeSelection ?? captureSelection() });
        if (journal.undo.length > 100) journal.undo.shift();
      }
      journal.redo = []; journal.group = group; journal.time = now;
    }
    current.current = next; currentKeyCache.current = nextKey;
    const payload = { ...next.root, segments: next.segments };
    publishedDocuments.current.add(payload);
    latest.current.onChange(payload);
    if (isProseMirrorStreaming) startTransition(() => setDocument(() => current.current));
    else setDocument(() => current.current);
    // Newly appended segments (insert/append/paste) must appear at once so focus restoration finds them.
    if (next.segments.length > previous.segments.length) setRenderLimit(limit => Math.max(limit, next.segments.length));
  };
  const patch = (id: string, changes: Record<string, unknown>, group = "", beforeSelection?: SavedSelection) => {
    const value = current.current;
    const target = value.segments.find((segment, index) => segmentKey(segment, index) === id);
    // A segment editor may flush its untouched document right after mounting (before its first edit).
    // Ignore that no-op echo so opening a note never creates a phantom undo step or marks it dirty.
    if (target && "paragraphs" in changes) {
      const beforeParagraphs = readSegment(target).data.paragraphs;
      if (beforeParagraphs === changes.paragraphs || jsonKey(beforeParagraphs) === jsonKey(changes.paragraphs)) return;
    }
    apply({ ...value, segments: value.segments.map((segment, index) => segmentKey(segment, index) === id ? changeSegment(segment, changes) : segment) }, group, true, beforeSelection);
  };
  const activeEditor = () => {
    const chosen = activeId.current ? registry.current.get(activeId.current) : null;
    return chosen && !chosen.isDestroyed ? chosen : Array.from(registry.current.values()).find(editor => !editor.isDestroyed) ?? null;
  };
  const anchorFor = (editor: Editor): DOMRect => {
    try { const coordinates = editor.view.coordsAtPos(editor.state.selection.from); return new DOMRect(coordinates.left, coordinates.bottom, 1, 1); }
    catch { return host.current?.getBoundingClientRect() ?? new DOMRect(16, 64, 1, 1); }
  };
  const focusSegmentTarget = useCallback((id: string, editor: Editor, paragraphIndex: number, edge: "start" | "end" = "start") => {
    if (!mounted.current || registry.current.get(id) !== editor || activeId.current !== id
      || editor.isDestroyed || !editor.isEditable || !visible()) return;
    const count = editor.state.doc.childCount;
    if (count <= 0) { editor.commands.focus(edge); return; }
    const targetIdx = Math.max(0, Math.min(count - 1, paragraphIndex));
    let pos = 0;
    for (let i = 0; i < targetIdx; i += 1) pos += editor.state.doc.child(i).nodeSize;
    const child = editor.state.doc.child(targetIdx);
    const caret = edge === "end" ? pos + Math.max(1, child.nodeSize - 1) : pos + 1;
    editor.chain().focus().setTextSelection(caret).run();
  }, []);
  const insert = (segments: unknown[], editor = activeEditor(), focusTrailing = false, spliceAtParagraphBoundary = false): boolean => {
    if (latest.current.readOnly || isAnySegmentComposing()) return false;
    flushAllSegments();
    let id = activeId.current;
    if (editor) id = Array.from(registry.current).find(([, instance]) => instance === editor)?.[0] ?? id;
    const beforeSelection = captureSelection();
    const next = insertSegmentsAtSelection(current.current.segments, id, editor, segments, spliceAtParagraphBoundary);
    if (focusTrailing && next.focusId) {
      const target = { segmentId: next.focusId, paragraphIndex: next.focusParagraphIndex, edge: next.focusEdge };
      focusAfterMount.current = target;
      activeId.current = target.segmentId;
      requestMount(target.segmentId);
      requestAnimationFrame(() => {
        const currentTarget = focusAfterMount.current;
        if (!currentTarget || currentTarget.segmentId !== target.segmentId) return;
        const existing = registry.current.get(target.segmentId);
        if (existing) {
          focusAfterMount.current = null;
          focusSegmentTarget(target.segmentId, existing, target.paragraphIndex, target.edge);
        }
      });
    }
    apply({ ...current.current, segments: next.segments }, "", true, beforeSelection);
    return true;
  };
  const importFiles = async (files: File[]) => {
    if (!files.length || latest.current.readOnly) return;
    const create = latest.current.onCreateAttachment;
    if (!create) { report(t("附件保存服务不可用。", "Attachment saving is unavailable.")); return; }
    const target = rememberInsertion(activeEditor());
    try {
      await withWorkspaceWriteBarrier(async () => {
        pendingImports.current += 1; setImporting(true);
        const uploaded: unknown[] = [];
        try {
          for (const file of files) {
            const attachment = await create(file);
            uploaded.push(makeSegment("attachment", { attachmentId: attachment.id, displaySize: "large" }));
            if (!mounted.current) return;
          }
        } finally {
          try {
            await waitForComposition();
            if (uploaded.length && mounted.current) {
              const editor = target?.restore() ? target.editor : null;
              insert(uploaded, editor);
            }
          } finally {
            pendingImports.current -= 1; if (mounted.current) setImporting(pendingImports.current > 0);
          }
        }
      });
    } catch (failure) { report(failure instanceof Error ? failure.message : String(failure)); }
    finally { target?.dispose(); }
  };
  const insertExternal = async (kind: ExternalBlockKind, value: unknown) => {
    const handler = latest.current.onRequestInsertBlock;
    if (!handler) { report(t("关联工作区不可用。", "The linked workspace is unavailable.")); return; }
    const target = rememberInsertion(activeEditor());
    try {
      await withWorkspaceWriteBarrier(async () => {
        const segment = await handler(kind, kind === "database" ? { preferredViewType: typeof value === "string" ? value : "table" } : undefined);
        await waitForComposition();
        if (segment !== null && segment !== undefined && mounted.current) insert([segment], target?.restore() ? target.editor : null);
      });
    } catch (failure) { report(failure instanceof Error ? failure.message : String(failure)); }
    finally { target?.dispose(); }
  };
  const execute = (name: EditorCommandName, value?: unknown, supplied?: Editor): boolean => {
    if (!visible() || !current.current.valid || composing.current || isAnySegmentComposing()) return false;
    const editor = supplied ?? activeEditor();
    if (name === "find") { setFindFocusRequest(value => value + 1); setPanel(null); return true; }
    if (latest.current.readOnly) return name === "focus" ? !!editor?.commands.focus() : false;
    if (name !== "focus") flushAllSegments();
    if (name === "ai") {
      const action = record(value).action;
      if (action === "chat") { openAiDock(); return true; }
      if (action === "format" || action === "continue" || action === "expand" || action === "shorten") {
        const adapter = props.aiTitle !== undefined ? aiAdapter : null;
        if (!requestAiAction(action, adapter)) report(t("AI 助手尚未就绪，请在主窗口中打开 AI 助手。", "The AI assistant is not ready; open it in the main window."));
        return true;
      }
      openAiDock();
      return true;
    }
    if (name === "undo" || name === "redo") {
      if (host.current?.querySelector('[data-audio-busy="true"]')) { report(t("请先停止并保存录音。", "Stop and save the recording first.")); return true; }
      const journal = history.current, source = name === "undo" ? journal.undo : journal.redo, target = name === "undo" ? journal.redo : journal.undo;
      const previous = source.pop();
      if (!previous) return true;
      target.push({ doc: current.current, selection: captureSelection() });
      journal.group = "";
      apply(previous.doc, "", false);
      setSyncVersion(version => version + 1);
      restoreSelection(previous.selection);
      return true;
    }
    if (name === "attachment") { fileInput.current?.click(); return true; }
    if (name === "image") { imageInput.current?.click(); return true; }
    if (name === "table") { insert([makeSegment("table", { data: { rows: [["", "", ""], ["", "", ""]], hasHeaderRow: true } })], editor); return true; }
    if (name === "divider") { insert([makeSegment("divider")], editor); return true; }
    if (name === "latex") { insert([makeSegment("latex", { expression: typeof value === "string" ? value : "" })], editor); return true; }
    if (name === "sketch") { insert([makeSegment("sketch", { sketchData: { strokes: [], paperStyle: "blank", canvasHeight: 240 } })], editor); return true; }
    if (name === "audio") {
      if (!audioDraftRef.current) {
        const draft = { segment: makeSegment("audio", { attachmentId: "", duration: 0 }), target: rememberInsertion(editor) };
        audioDraftRef.current = draft; setAudioDraft(draft);
      }
      return true;
    }
    if (name === "database" || name === "drawioDiagram" || name === "mindMap" || name === "canvas") { void insertExternal(name, value); return true; }
    if (!editor) return false;
    if (name === "format") return true;
    if (name === "link") {
      setTask(null);
      setPanel({ kind: "link", editor, anchor: anchorFor(editor) });
      return true;
    }
    if (name === "task") {
      const selected = selectedParagraphs(editor)[0];
      if (!selected || selected.node.attrs.style !== "checklist") return false;
      setPanel(null); setTask({ editor, paragraphId: String(selected.node.attrs.id), position: selected.pos, anchor: anchorFor(editor) }); return true;
    }
    if (["checkAll", "uncheckAll", "deleteChecked"].includes(name)) {
      if (runEditorCommand(editor, name, "activeGroupOnly")) return true;
      let applied = false;
      for (const instance of registry.current.values()) applied = runEditorCommand(instance, name, value) || applied;
      return applied;
    }
    if (["collapseAll", "expandAll"].includes(name)) {
      let applied = false;
      for (const instance of registry.current.values()) applied = runEditorCommand(instance, name, value) || applied;
      return applied;
    }
    if (name === "fontIncrease" || name === "fontDecrease" || name === "fontReset") {
      const previousGroup = history.current.group;
      history.current.group = "";
      const changed = runEditorCommand(editor, name, value, latest.current.fontSize);
      history.current.group = changed ? "" : previousGroup;
      return changed;
    }
    if (name === "textColor" || name === "highlight") {
      const changed = runEditorCommand(editor, name, value);
      history.current.group = "";
      return changed;
    }
    return runEditorCommand(editor, name, value);
  };
  const aiRead = (): { text: string; selection: string } => {
    const editor = activeEditor();
    let selection = "";
    if (editor && !editor.isDestroyed) {
      const { from, to, empty } = editor.state.selection;
      if (!empty) selection = editor.state.doc.textBetween(from, to, "\n");
    }
    return { text: noteDocumentToMarkdown(current.current.segments), selection };
  };
  const aiFirstTitleParagraph = (segments: unknown[]): unknown | null => {
    for (const segment of segments) {
      const decoded = readSegment(segment);
      if (decoded.kind !== "richText") continue;
      for (const raw of array(decoded.data.paragraphs)) {
        const paragraph = record(raw);
        if (text(paragraph.style) === "title" && paragraphText(paragraph).trim()) return raw;
      }
    }
    return null;
  };
  const aiHasTitleParagraph = (segments: unknown[]): boolean => aiFirstTitleParagraph(segments) !== null;
  const aiApply = (markdown: string, mode: AiApplyMode): boolean => {
    if (latest.current.readOnly || !current.current.valid || isAnySegmentComposing()) return false;
    const clean = stripMarkdownFence(markdown);
    if (!clean) return false;
    const segments = parseMarkdownDocument(clean, latest.current.availableNotes ?? EMPTY_NOTES);
    if (!segments.length) return false;
    if (mode === "append") {
      flushAllSegments();
      const merged = mergeAdjacentRichText([...current.current.segments, ...segments]);
      apply({ ...current.current, segments: merged }, "ai", true, captureSelection());
      return true;
    }
    const editor = activeEditor();
    if (!editor || editor.isDestroyed) return false;
    // "insert" inserts at the caret / replaces the current selection exactly; so does "replace"
    // when text is selected (the editor handles partial paragraphs without dropping surrounding text).
    if (mode === "insert") return insert(segments, editor, true, false);
    const selection = editor.state.selection;
    if (!selection.empty) return insert(segments, editor, true, false);
    flushAllSegments();
    let next = mergeAdjacentRichText(segments);
    // Whole-note replace: if the model omitted the `# Title` line, keep the original title paragraph so the note is not renamed to empty.
    if (!aiHasTitleParagraph(next)) {
      const title = current.current.segments.find(segment => aiFirstTitleParagraph([segment]) !== null);
      const titleParagraph = title !== undefined ? aiFirstTitleParagraph([title]) : null;
      if (titleParagraph) next = mergeAdjacentRichText([makeSegment("richText", { paragraphs: [titleParagraph] }), ...next]);
    }
    apply({ ...current.current, segments: next }, "ai", true, captureSelection());
    return true;
  };
  aiBridgeRef.current = { read: aiRead, apply: aiApply };
  const executeRef = useRef(execute); executeRef.current = execute;
  const receive = useCallback(() => {
    const incoming = latest.current.document;
    const forced = forceResyncRef.current;
    // Skip the already-processed prop instance (e.g. IME settlement before the new transition commits).
    if (!forced && incoming === lastReceivedDoc.current) return;
    // A parent may commit an earlier controlled echo after another keystroke.
    if (!forced && incoming && typeof incoming === "object" && publishedDocuments.current.has(incoming)) {
      lastReceivedDoc.current = incoming;
      return;
    }
    if (isAnySegmentComposing()) return;
    forceResyncRef.current = false;
    lastReceivedDoc.current = incoming;
    const key = jsonKey(incoming);
    if (!forced && key === currentDocKey()) return;
    const next = initialDocument(incoming);
    currentKeyCache.current = key;
    current.current = next; setDocument(next);
    setSyncVersion(version => version + 1);
    history.current = { undo: [], redo: [], group: "", time: 0 };
  }, [isAnySegmentComposing]);
  const handleCompositionSettled = useCallback((committed = false) => {
    if (isAnySegmentComposing()) return;
    if (committed) lastReceivedDoc.current = latest.current.document;
    notifyNoteEditorSettled(latest.current.noteId);
    if (!committed) receive();
    queueMicrotask(() => {
      if (!isAnySegmentComposing()) compositionWaiters.current.splice(0).forEach(resolve => resolve());
    });
  }, [isAnySegmentComposing, receive]);
  const isCurrentParagraphs = useCallback((id: string, paragraphs: unknown) =>
    current.current.segments.some((value, index) => segmentKey(value, index) === id && readSegment(value).data.paragraphs === paragraphs), []);
  useEffect(receive, [props.document, receive]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      audioDraftRef.current?.target?.dispose();
      mounted.current = false;
      if (composing.current) {
        composing.current = false;
        useWorkspaceStore.getState().setComposing(false);
      }
      compositionWaiters.current.splice(0).forEach(resolve => resolve());
    };
  }, []);
  useEffect(() => registerWorkspaceFlush(() => {
    const finalize = () => {
      if (isAnySegmentComposing()) throw new Error(editorText("输入法正在组合文字，请完成输入后重试。", "Finish the current text composition before continuing."));
      if (pendingImports.current) throw new Error(editorText("附件正在保存，请完成后重试。", "Wait for the attachment to finish saving."));
      if (audioDraftRef.current) throw new Error(editorText("请先完成或取消新录音，再切换或关闭笔记。", "Finish or cancel the new recording before switching or closing the note."));
      flushAllSegments();
    };
    if (isAnySegmentComposing() && !host.current?.contains(window.document.activeElement)) {
      return Promise.race([
        waitForComposition(),
        new Promise<void>(resolve => window.setTimeout(resolve, 200)),
      ]).then(() => {
        if (!mounted.current) return;
        finalize();
      });
    }
    finalize();
  }, { priority: -10 }), [flushAllSegments, isAnySegmentComposing]);
  const ready = useCallback((id: string, editor: Editor) => {
    const unregister = registry.register(id, editor);
    if (pendingSelection.current?.segmentId === id) {
      restoreSelection(pendingSelection.current);
    } else if (focusAfterMount.current?.segmentId === id) {
      const target = focusAfterMount.current;
      focusAfterMount.current = null; activeId.current = id; setActiveSegment(id);
      requestAnimationFrame(() => focusSegmentTarget(id, editor, target.paragraphIndex, target.edge));
    }
    return unregister;
  }, [registry, focusSegmentTarget, restoreSelection]);
  const scrollToTarget = useCallback((targetId: string): boolean => {
    if (!targetId || !visible()) return false;
    const segment = Array.from(host.current?.querySelectorAll<HTMLElement>("[data-segment-id]") ?? []).find(element => element.dataset.segmentId === targetId);
    if (segment) {
      if (segment.classList.contains("ax-editor-rich-preview") || segment.querySelector(".ax-editor-block-placeholder")) {
        // Mount the target chunk first so folded headings can expand before the final scroll.
        requestMount(targetId);
        requestAnimationFrame(() => { if (segment.isConnected) segment.scrollIntoView({ block: "center" }); });
        return false;
      }
      requestAnimationFrame(() => { if (segment.isConnected) segment.scrollIntoView({ block: "center", behavior: "smooth" }); });
      return true;
    }
    for (const editor of registry.current.values()) {
      if (editor.isDestroyed) continue;
      const ancestors: { level: number; pos: number }[] = [];
      let start = 0;
      editor.state.doc.forEach((node, pos) => {
        if (start) return;
        const level = headingFoldLevel(node.attrs.style);
        if (level) while (ancestors.length && ancestors[ancestors.length - 1].level >= level) ancestors.pop();
        if (node.attrs.id === targetId) start = pos + 1;
        else if (level && node.attrs.isCollapsed) ancestors.push({ level, pos });
      });
      if (!start) continue;
      if (editor.isEditable && !editor.view.composing) {
        const tr = editor.state.tr;
        for (const { pos } of ancestors) tr.setNodeAttribute(pos, "isCollapsed", false);
        tr.setSelection(TextSelection.create(tr.doc, start));
        editor.view.dispatch(tr.setMeta("addToHistory", false));
        editor.view.focus();
      }
      requestAnimationFrame(() => {
        if (editor.isDestroyed) return;
        const element = Array.from(editor.view.dom.querySelectorAll<HTMLElement>("[data-paragraph-id]")).find(node => node.dataset.paragraphId === targetId);
        element?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
      return true;
    }
    // The paragraph may live in a rich text chunk that is still an inert preview.
    for (let index = 0; index < current.current.segments.length; index += 1) {
      const value = current.current.segments[index];
      const segment = readSegment(value);
      if (segment.kind !== "richText") continue;
      if (array(segment.data.paragraphs).some(paragraph => text(record(paragraph).id) === targetId)) {
        requestMount(segmentKey(value, index));
        return false;
      }
    }
    return false;
  }, [requestMount]);
  useEffect(() => {
    const target = props.scrollTargetId ?? "";
    if (lastScrollTarget.current.requested !== target) lastScrollTarget.current = { requested: target, resolved: false };
    if (target && !lastScrollTarget.current.resolved) {
      // Deep links can point anywhere in the note: make sure its segment is rendered before searching.
      setRenderLimit(limit => Math.max(limit, current.current.segments.length));
      lastScrollTarget.current.resolved = scrollToTarget(target);
    }
  }, [props.scrollTargetId, editors, document.segments, scrollToTarget]);
  useEffect(() => {
    const onCommand = (event: Event) => {
      const detail = (event as CustomEvent<EditorCommandDetail>).detail;
      const element = host.current;
      if (detail?.noteId !== latest.current.noteId || !element || commandOwner(detail.noteId, element.ownerDocument) !== element) return;
      if (executeRef.current(detail.command, detail.value)) event.stopImmediatePropagation();
    };
    const onScroll = (event: Event) => {
      const detail = (event as CustomEvent<EditorScrollDetail>).detail;
      if (detail?.noteId !== latest.current.noteId) return;
      if (scrollToTarget(detail.paragraphId)) { event.preventDefault(); event.stopImmediatePropagation(); }
    };
    window.addEventListener("note:editor-command", onCommand); window.addEventListener("note:editor-scroll", onScroll);
    const when = () => visible() && window.document.activeElement?.closest(".ax-note-editor") === host.current && !!window.document.activeElement?.closest(".ProseMirror");
    const stop = Object.entries(nativeCommands).map(([id, name]) => registerWorkspaceCommand(id, () => executeRef.current(name), { priority: 40, when }));
    for (const [id, name] of [["view.zoomIn", "fontIncrease"], ["view.zoomOut", "fontDecrease"], ["view.actualSize", "fontReset"]] as const) {
      stop.push(registerWorkspaceCommand(id, () => {
        const editor = activeEditor();
        if (!editor || editor.state.selection.empty || !editor.isEditable || latest.current.readOnly) return false;
        if (composing.current || editor.view.composing) return true;
        const changed = executeRef.current(name, undefined, editor);
        return name !== "fontReset" || changed;
      }, { priority: 40, when }));
    }
    stop.push(registerWorkspaceCommand("edit.link", () => {
      const editor = activeEditor(); if (!editor || editor.state.selection.empty || !editor.isEditable || latest.current.readOnly) return false; return executeRef.current("link", undefined, editor);
    }, { priority: 40, when }));
    return () => { window.removeEventListener("note:editor-command", onCommand); window.removeEventListener("note:editor-scroll", onScroll); stop.forEach(dispose => dispose()); };
  }, [scrollToTarget]);
  const linesBefore = useMemo(() => {
    const all: string[] = [], result = new Map<string, string[]>();
    if (props.enableMathNotes === false) return result;
    // Only assignments influence subsequent math segments. Avoid reading the
    // final segment (the entire document for ordinary text-only notes).
    const rich = document.segments.flatMap((value, index) => {
      const segment = readSegment(value);
      return segment.kind === "richText" ? [{ id: segmentKey(value, index), paragraphs: segment.data.paragraphs }] : [];
    });
    rich.forEach(({ id, paragraphs }, index) => {
      if (all.length) result.set(id, all.slice());
      if (index === rich.length - 1) return;
      for (const paragraph of array(paragraphs)) {
        const line = paragraphText(paragraph);
        if (line.includes("=")) all.push(line);
      }
    });
    return result;
  }, [document.segments, props.enableMathNotes]);
  const style = editorTypographyVars({ defaultFontSize: props.fontSize, zoomScale: props.zoom }) as CSSProperties;
  const reorder = (id: string, delta: number) => {
    flushAllSegments();
    const segments = [...current.current.segments], index = segments.findIndex((segment, index) => segmentKey(segment, index) === id), next = index + delta;
    if (index < 0 || next < 0 || next >= segments.length) return;
    const [segment] = segments.splice(index, 1); segments.splice(next, 0, segment); apply({ ...current.current, segments });
  };
  const remove = (id: string) => {
    const block = Array.from(host.current?.querySelectorAll<HTMLElement>("[data-segment-id]") ?? []).find(element => element.dataset.segmentId === id);
    if (block?.querySelector('[data-audio-busy="true"]')) { report(t("请先停止并保存录音。", "Stop and save the recording first.")); return; }
    flushAllSegments();
    const segments = current.current.segments.filter((segment, index) => segmentKey(segment, index) !== id);
    apply({ ...current.current, segments: mergeAdjacentRichText(segments) });
  };
  const duplicate = (id: string) => {
    flushAllSegments();
    const segments = [...current.current.segments], index = segments.findIndex((segment, index) => segmentKey(segment, index) === id);
    if (index < 0) return;
    const segment = readSegment(segments[index]); segments.splice(index + 1, 0, { ...segment.wrapper, [segment.kind]: { ...segment.data, id: newId() } });
    apply({ ...current.current, segments });
  };
  const cancelAudio = () => {
    audioDraftRef.current?.target?.dispose(); audioDraftRef.current = null; setAudioDraft(null);
  };
  const changeAudioDraft = async (changes: Record<string, unknown>) => {
    const pending = audioDraftRef.current; if (!pending) return;
    const next = { ...pending, segment: changeSegment(pending.segment, changes) };
    audioDraftRef.current = next; setAudioDraft(next);
    if (!text(readSegment(next.segment).data.attachmentId)) return;
    while (isAnySegmentComposing()) {
      await waitForComposition();
      if (!mounted.current || audioDraftRef.current !== next) return;
    }
    if (insert([next.segment], next.target?.restore() ? next.target.editor : null)) {
      cancelAudio();
    }
  };
  const append = () => {
    flushAllSegments();
    const tail = current.current.segments[current.current.segments.length - 1];
    if (readSegment(tail).kind === "richText") { registry.current.get(segmentKey(tail, current.current.segments.length - 1))?.commands.focus("end"); return; }
    const segment = makeRichText(); focusAfterMount.current = { segmentId: readSegment(segment).id, paragraphIndex: 0, edge: "start" };
    requestMount(readSegment(segment).id);
    apply({ ...current.current, segments: [...current.current.segments, segment] });
  };
  return <div ref={host} className={"ax-note-editor " + (props.className ?? "")} style={style} data-note-id={props.noteId} data-readonly={props.readOnly === true} data-workspace-focus="editor"
    onClickCapture={event => {
      // Left-click any image inside the document body to open the enlarged viewer.
      // Handled in capture so attachment buttons keep their own open/reveal behavior otherwise.
      if (event.button !== 0) return;
      const target = event.target;
      if (!(target instanceof HTMLImageElement)) return;
      if (!target.closest(".ax-editor-segments")) return;
      const src = target.currentSrc || target.src;
      if (!src) return;
      event.preventDefault();
      event.stopPropagation();
      setImagePreview({ src, alt: target.alt || "" });
    }}
    onPaste={event => {
      if (event.defaultPrevented || props.readOnly) return;
      const files = Array.from(event.clipboardData?.files ?? []).filter(file => file.type.startsWith("image/"));
      if (!files.length) return;
      event.preventDefault();
      void importFiles(files);
    }}
    onDrop={event => {
      if (event.defaultPrevented || props.readOnly) return;
      const files = Array.from(event.dataTransfer?.files ?? []).filter(file => file.type.startsWith("image/"));
      if (!files.length) return;
      event.preventDefault();
      void importFiles(files);
    }}
    onFocusCapture={event => { editorFocusOrder.set(event.currentTarget, ++nextEditorFocusOrder); }}
    onCompositionStart={() => { composing.current = true; useWorkspaceStore.getState().setComposing(true); }}
    onCompositionEnd={() => { composing.current = false; useWorkspaceStore.getState().setComposing(false); requestAnimationFrame(() => handleCompositionSettled(false)); }}>
    <input ref={fileInput} type="file" multiple hidden onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ""; void importFiles(files); }} />
    <input ref={imageInput} type="file" accept="image/*" multiple hidden onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ""; void importFiles(files); }} />
    <div className="ax-editor-top">
      {!props.readOnly && document.valid && <FormatToolbar editor={toolbarEditor}
        canUndo={history.current.undo.length > 0} canRedo={history.current.redo.length > 0}
        onCommand={(name, value) => { execute(name, value, toolbarEditor ?? undefined); }}
        onHistoryBoundary={() => { history.current.group = ""; }} />}
      <FindBar editors={editors} segments={document.segments} focusRequest={findFocusRequest} readOnly={props.readOnly === true} onReplace={replaceMatches}
        onRevealSegment={id => {
          requestMount(id);
          requestAnimationFrame(() => {
            const element = Array.from(host.current?.querySelectorAll<HTMLElement>("[data-segment-id]") ?? []).find(node => node.dataset.segmentId === id);
            element?.scrollIntoView({ block: "center" });
          });
        }}
        onClose={() => { setFindFocusRequest(0); activeEditor()?.commands.focus(); }} />
    </div>
    {!document.valid ? <div className="ax-editor-invalid" role="alert">{document.error}</div> : <div className="ax-editor-segments">
      {(renderLimit >= document.segments.length ? document.segments : document.segments.slice(0, renderLimit)).map((value, index) => {
        const segment = readSegment(value), id = segmentKey(value, index);
        if (segment.kind === "richText") return <RichTextSegment key={id} noteId={props.noteId} segmentId={id} paragraphs={segment.data.paragraphs} syncVersion={syncVersion}
          forceMount={mountRequest === id || activeSegment === id}
          isCurrentParagraphs={isCurrentParagraphs}
          onHistoryBoundary={() => { history.current.group = ""; }}
          readOnly={props.readOnly === true} markdown={props.enableMarkdownShortcuts !== false} mathNotes={props.enableMathNotes !== false} sortChecked={props.sortCheckedItemsToBottom === true}
          linesBefore={linesBefore.get(id) ?? []} notes={props.availableNotes ?? EMPTY_NOTES} tags={props.availableTags ?? EMPTY_TAGS} categories={props.taskCategories ?? EMPTY_CATEGORIES}
          onChange={(paragraphs, options) => patch(id, { paragraphs }, options?.historyGroup ?? (options?.breakHistory ? "" : "text:" + id), options?.beforeSelection ? { segmentId: id, ...options.beforeSelection } : undefined)} onReady={ready} onFlushRegister={registerFlusher} onCompositionSettled={handleCompositionSettled} onFocus={id => { activeId.current = id; setActiveSegment(id); }}
          onCommand={execute} onTask={target => { setPanel(null); setTask(target); }} onOpenNote={(id, subId) => latest.current.onOpenNote?.(id, subId)}
          onSelectTag={tag => latest.current.onSelectTag?.(tag)} onFiles={files => void importFiles(files)} onPasteSegments={(segments, editor) => { insert(segments, editor, true, true); }}
          onCreateNote={props.onCreateNote} onCreateTaskCategory={props.onCreateTaskCategory} onError={report} />;
        return <div className="ax-editor-block-segment" data-segment-id={id} key={id}>
          {!props.readOnly && segment.kind !== "latex" && <div className="ax-editor-segment-actions">
            <button type="button" title={t("上移", "Move Up")} aria-label={t("上移内容块", "Move Block Up")} disabled={index === 0} onClick={() => reorder(id, -1)}><ArrowUp size={12} /></button>
            <button type="button" title={t("下移", "Move Down")} aria-label={t("下移内容块", "Move Block Down")} disabled={index === document.segments.length - 1} onClick={() => reorder(id, 1)}><ArrowDown size={12} /></button>
            <button type="button" title={t("复制", "Duplicate")} aria-label={t("复制内容块", "Duplicate Block")} onClick={() => duplicate(id)}><Copy size={12} /></button>
            <button type="button" title={t("删除", "Delete")} aria-label={t("删除内容块", "Delete Block")} onClick={() => remove(id)}><Trash2 size={12} /></button>
          </div>}
          <LazyBlockSegment eager={mountRequest === id || activeSegment === id || !!audioRequests.requests.get(segment.id)} noteId={props.noteId} segment={value} autoTranscription={audioRequests.requests.get(segment.id)} onAutoTranscribe={audioRequests.enqueue} onAutoConsumed={audioRequests.consume}
            readOnly={props.readOnly === true} notes={props.availableNotes ?? EMPTY_NOTES} onChange={(changes, streaming) => patch(id, changes, streaming ? "block-text:" + id : "")} onReplace={replacement => {
            if (replacement === null) { remove(id); return; }
            flushAllSegments();
            apply({ ...current.current, segments: current.current.segments.map((entry, index) => segmentKey(entry, index) === id ? replacement : entry) });
          }} onError={report} onCreateAttachment={props.onCreateAttachment} resolveAttachment={props.resolveAttachment} renderEmbed={props.renderEmbed} onOpenEmbed={props.onOpenEmbed} onOpenNote={props.onOpenNote} />
        </div>;
      })}
      {audioDraft && !props.readOnly && <div className="ax-editor-block-segment ax-editor-recording-draft">
        <div className="ax-editor-media-heading"><strong>{t("新录音", "New Recording")}</strong><button type="button" onClick={cancelAudio}>{t("取消录音", "Cancel Recording")}</button></div>
        <BlockSegment noteId={props.noteId} segment={audioDraft.segment} onAutoTranscribe={audioRequests.enqueue} onAutoConsumed={audioRequests.consume}
          readOnly={false} onChange={changes => void changeAudioDraft(changes).catch(failure => report(String(failure)))}
          onReplace={segment => void changeAudioDraft(readSegment(segment).data).catch(failure => report(String(failure)))} onError={report} onCreateAttachment={props.onCreateAttachment} resolveAttachment={props.resolveAttachment} />
      </div>}
      {!props.readOnly && <div className="ax-editor-trailing-space" aria-hidden="true" onMouseDown={event => { event.preventDefault(); append(); }} />}
    </div>}
    {importing && <div className="ax-editor-import-status" role="status">{t("正在保存附件…", "Saving attachments…")}</div>}
    {panel?.kind === "link" && !panel.editor.isDestroyed && <LinkPanel editor={panel.editor} anchor={panel.anchor} notes={props.availableNotes ?? EMPTY_NOTES} noteId={props.noteId} onClose={() => setPanel(null)} onCreateNote={props.onCreateNote} onError={report} />}
    {task && !task.editor.isDestroyed && <TaskPanel key={task.paragraphId} target={task} categories={props.taskCategories ?? EMPTY_CATEGORIES} onCreateCategory={props.onCreateTaskCategory} onClose={() => setTask(null)} />}
    <ImageLightbox src={imagePreview?.src ?? null} alt={imagePreview?.alt} onClose={closeImagePreview} />
  </div>;
}
export function NoteEditor(props: NoteEditorProps) { return <NoteEditorSession key={props.noteId} {...props} />; }
export default NoteEditor;
