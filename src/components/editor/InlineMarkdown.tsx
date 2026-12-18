import { Fragment, type ReactNode } from "react";
import { record, safeURL, text } from "./model";
import { parseInlineMarkdown } from "./markdown";
import { MathPreview } from "./MathView";
import type { JsonRecord, NoteReference } from "./types";

export interface InlineMarkdownProps {
  value: string;
  notes?: readonly NoteReference[];
  onOpenNote?: (noteId: string, subId?: string) => void;
  className?: string;
}

function renderRun(run: JsonRecord, key: number, onOpenNote?: (noteId: string, subId?: string) => void): ReactNode {
  const body = text(run.text);
  if (!body) return null;
  let node: ReactNode;
  if (run.isInlineCode === true) {
    node = <code className="ax-md-code">{body}</code>;
  } else if (typeof run.latexExpression === "string" && run.latexExpression.length > 0) {
    node = <MathPreview expression={run.latexExpression} />;
  } else {
    node = body;
  }
  const link = record(run.link);
  const note = record(link.note);
  const href = safeURL(record(link.url)._0);
  const noteId = text(note.noteId);
  if (noteId) {
    node = <a className="ax-md-note-link" href={`note://${noteId}`} title={text(note.title)}
      onClick={event => {
        if (!onOpenNote) return;
        event.preventDefault();
        onOpenNote(noteId);
      }}>{node}</a>;
  } else if (typeof href === "string" && href) {
    node = <a className="ax-md-link" href={href} target="_blank" rel="noopener noreferrer" title={href}>{node}</a>;
  }
  if (run.isBold === true) node = <strong>{node}</strong>;
  if (run.isItalic === true) node = <em>{node}</em>;
  if (run.isStrikethrough === true) node = <del>{node}</del>;
  if (run.isSuperscript === true) node = <sup>{node}</sup>;
  if (run.isSubscript === true) node = <sub>{node}</sub>;
  if (text(run.highlight)) node = <mark className="ax-md-mark">{node}</mark>;
  return <Fragment key={key}>{node}</Fragment>;
}

/**
 * Read-only renderer for text stored as inline Markdown (table cells imported from
 * `.md`, etc.). Shows the formatted result instead of leaving `**bold**`, `==mark==`,
 * `~~strike~~`, `` `code` ``, `[link](url)` or `$math$` syntax traces behind.
 */
export function InlineMarkdown({ value, notes = [], onOpenNote, className }: InlineMarkdownProps) {
  const lines = value.replace(/\r\n?/g, "\n").split("\n");
  return <span className={className ? `ax-md-inline ${className}` : "ax-md-inline"}>
    {lines.map((line, lineIndex) => <Fragment key={lineIndex}>
      {lineIndex > 0 && <br />}
      {line ? parseInlineMarkdown(line, notes).map((raw, index) => renderRun(record(raw), index, onOpenNote)) : null}
    </Fragment>)}
  </span>;
}

export default InlineMarkdown;