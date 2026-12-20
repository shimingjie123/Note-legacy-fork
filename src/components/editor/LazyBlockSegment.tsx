import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { Columns3, Rows3, Table2 } from "lucide-react";
import { BlockSegment } from "./BlockSegments";
import type { BlockSegmentProps } from "./BlockSegments";
import { InlineMarkdown } from "./InlineMarkdown";
import { useLanguage } from "../common/useLanguage";
import { array, number, readSegment, text } from "./model";
import { tableData } from "./TableBlock";
import type { JsonRecord, NoteReference } from "./types";

const BLOCK_MOUNT_MARGIN = "900px 0px";

/** Approximate rendered height used only while a block is far outside the viewport. */
function estimatedHeight(segment: unknown): number {
  const { kind, data } = readSegment(segment);
  if (kind === "latex") return 64;
  if (kind === "bookmark") return 104;
  if (kind === "sketch") return 280;
  if (kind === "audio") return 108;
  if (kind === "attachment") {
    const width = number(data.displayWidth, 0);
    return width > 0 ? Math.min(900, Math.max(120, Math.round(width * 0.62))) : 300;
  }
  return 240;
}

/** Text-preserving, interaction-free table used until the real table block scrolls near the viewport. */
function StaticTablePreview({ data, readOnly, notes, onOpenNote, onMount, hostRef }: {
  data: JsonRecord; readOnly: boolean; notes?: readonly NoteReference[];
  onOpenNote?: (noteId: string, subId?: string) => void; onMount: () => void; hostRef: RefObject<HTMLDivElement | null>;
}) {
  const t = useLanguage();
  const rows = array(data.rows).map(row => array(row));
  const columns = Math.max(1, ...rows.map(row => row.length));
  const widths = array(data.columnWidths);
  // The live table keeps its (hidden until hover) tool row in the layout flow; mirror that
  // row here so swapping to the real table does not shift everything below it.
  return <div ref={hostRef} className="ax-editor-table-block ax-editor-table-preview" onPointerDownCapture={onMount}>
    {!readOnly && <div className="ax-editor-block-tools" aria-hidden="true" inert>
      <button type="button" tabIndex={-1}><Rows3 size={13} />{t("添加行", "Add Row")}</button>
      <button type="button" tabIndex={-1}><Columns3 size={13} />{t("添加列", "Add Column")}</button>
      <button type="button" tabIndex={-1} aria-pressed={data.hasHeaderRow === true}><Table2 size={13} />{t("表头", "Header")}</button>
    </div>}
    <div className="ax-editor-table-scroll">
      <table>
        <colgroup>{Array.from({ length: columns }, (_, index) => {
          const width = number(widths[index]);
          return <col key={index} style={width > 0 ? { width: Math.max(60, width) } : undefined} />;
        })}</colgroup>
        <tbody>{rows.map((row, rowIndex) => <tr key={rowIndex} className={rowIndex === 0 && data.hasHeaderRow === true ? "is-header" : ""}>
          {Array.from({ length: columns }, (_, column) => <td key={column}>
            <div className="ax-editor-table-cell"><InlineMarkdown value={text(row[column])} notes={notes} onOpenNote={onOpenNote} /></div>
          </td>)}
          {!readOnly && <td className="ax-editor-row-tools" />}
        </tr>)}</tbody>
      </table>
    </div>
  </div>;
}

/**
 * Non-text blocks (images, tables, embeds) only initialize when they scroll near the
 * viewport. Off-screen placeholders reserve space without resolving attachments or embeds.
 */
export function LazyBlockSegment(props: BlockSegmentProps & { eager?: boolean }) {
  const { kind, data } = readSegment(props.segment);
  const alwaysLive = kind === "divider";
  const [mounted, setMounted] = useState(alwaysLive);
  const host = useRef<HTMLDivElement>(null);
  const live = mounted || props.eager === true || alwaysLive;
  useEffect(() => {
    if (live) return;
    const element = host.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") { setMounted(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setMounted(true);
    }, { rootMargin: BLOCK_MOUNT_MARGIN });
    observer.observe(element);
    return () => observer.disconnect();
  }, [live]);
  if (live) return <BlockSegment {...props} />;
  if (kind === "table") {
    return <StaticTablePreview data={tableData(data)} readOnly={props.readOnly} notes={props.notes} onOpenNote={props.onOpenNote} onMount={() => setMounted(true)} hostRef={host} />;
  }
  return <div ref={host} className="ax-editor-block-placeholder" data-block-kind={kind} style={{ height: estimatedHeight(props.segment) }} onPointerDownCapture={() => setMounted(true)} aria-hidden="true" />;
}