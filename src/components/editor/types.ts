import type { ReactNode } from "react";

export type JsonRecord = Record<string, unknown>;
export type SegmentKind = "richText" | "table" | "attachment" | "sketch" | "audio" | "bookmark" | "divider" | "database" | "drawioDiagram" | "mindMap" | "latex";
export type ExternalBlockKind = "attachment" | "audio" | "database" | "drawioDiagram" | "mindMap" | "canvas";
export type ParagraphStyle = "title" | "heading" | "subheading" | "heading4" | "heading5" | "heading6" | "body" | "monostyled" | "blockQuote" | "checklist" | "bulletList" | "dashedList" | "numberedList";
export interface NoteReference { id: string; title: string; folderName?: string }
export interface FormatAnchor { element: HTMLButtonElement; onOpenChange: (open: boolean) => void }
export interface TaskCategoryReference { id: string; name: string; colorHex?: string; icon?: string }
export interface AttachmentReference { id?: string; url: string; name?: string; mimeType?: string }
export interface CreatedAttachment { id: string; url?: string; name?: string; mimeType?: string }
export interface EmbedContext {
  kind: "database" | "drawioDiagram" | "mindMap";
  id: string;
  segment: unknown;
  readOnly: boolean;
  /** Pass a replacement segment, or null to remove this embedded block. */
  onChange: (segment: unknown) => void;
}
export interface NoteEditorProps {
  noteId: string;
  document: unknown;
  /** Native note subId: resolve a segment first, then a paragraph after content becomes available. */
  scrollTargetId?: string;
  readOnly?: boolean;
  fontSize?: number;
  zoom?: number;
  onChange: (document: unknown) => void;
  onOpenNote?: (id: string, subId?: string) => void;
  onError?: (message: string) => void;
  availableNotes?: readonly NoteReference[];
  availableTags?: readonly string[];
  taskCategories?: readonly TaskCategoryReference[];
  onCreateTaskCategory?: (name: string, icon: string, colorHex: string) => TaskCategoryReference | null | Promise<TaskCategoryReference | null>;
  onSelectTag?: (tag: string) => void;
  onCreateNote?: (title: string) => string | null | Promise<string | null>;
  onCreateAttachment?: (file: File) => Promise<CreatedAttachment>;
  resolveAttachment?: (id: string) => Promise<AttachmentReference | null>;
  onOpenEmbed?: (kind: "database" | "drawioDiagram" | "mindMap", id: string) => void;
  renderEmbed?: (context: EmbedContext) => ReactNode;
  /** Runs inside the editor workspace write barrier; create the entity without nesting another barrier. */
  onRequestInsertBlock?: (kind: ExternalBlockKind, options?: { preferredViewType?: string }) => unknown | null | Promise<unknown | null>;
  enableMarkdownShortcuts?: boolean;
  enableMathNotes?: boolean;
  sortCheckedItemsToBottom?: boolean;
  /** Title shown in the global AI assistant dock; when omitted the note is not exposed to AI. */
  aiTitle?: string;
  /** Whether this editor instance is the visible one (hidden note panes must not claim the AI dock). */
  aiActive?: boolean;
  className?: string;
}

export type EditorCommandName =
  | "bold" | "italic" | "underline" | "strike" | "strikethrough" | "inlineCode" | "superscript" | "subscript"
  | "title" | "heading" | "subheading" | "heading4" | "heading5" | "heading6" | "body" | "monostyled" | "quote"
  | "checklist" | "bullet" | "dashed" | "numbered" | "indent" | "outdent"
  | "table" | "link" | "divider" | "latex" | "sketch" | "audio" | "attachment" | "image" | "canvas"
  | "database" | "drawioDiagram" | "mindMap" | "find" | "undo" | "redo" | "focus"
  | "highlight" | "textColor" | "textColorPreview" | "clearFormatting" | "alignLeft" | "alignCenter" | "alignRight"
  | "fontIncrease" | "fontDecrease" | "fontReset" | "checkAll" | "uncheckAll" | "deleteChecked"
  | "collapseAll" | "expandAll" | "moveLineUp" | "moveLineDown" | "task" | "format" | "ai";
export interface EditorCommandDetail {
  noteId: string;
  command: EditorCommandName;
  value?: unknown;
}
export interface EditorScrollDetail { noteId: string; paragraphId: string }
