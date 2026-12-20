import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { Check, Copy, Database, ExternalLink, File, Link2, Maximize2, Minimize2, Network, Shapes, Sigma, SlidersHorizontal, Trash2, Workflow } from "lucide-react";
import { revealAttachment } from "../../api/attachment-output";
import { AudioBlock } from "./AudioBlock";
import { MathPreview } from "./MathView";
import { noteDestination, readSegment, record, safeURL, text } from "./model";
import { SketchBlock } from "./SketchBlock";
import { TableBlock, tableData } from "./TableBlock";
import { writeClipboardText } from "../common/clipboard";
import { FileName, FileTypeIcon } from "../common/fileTypes";
import { useLanguage } from "../common/useLanguage";
import { editorText } from "./localization";
import type { AttachmentReference, JsonRecord, NoteEditorProps, NoteReference } from "./types";
import type { AudioTranscriptionRequest } from "./useAudioRequests";

export interface BlockSegmentProps {
  noteId: string;
  segment: unknown;
  autoTranscription?: AudioTranscriptionRequest;
  onAutoTranscribe: (segmentId: string, attachmentId: string, file: File) => void;
  onAutoConsumed: (segmentId: string, requestId: string) => void;
  readOnly: boolean;
  notes?: readonly NoteReference[];
  onChange: (patch: JsonRecord, streaming?: boolean) => void;
  onReplace: (segment: unknown) => void;
  onError: (message: string) => void;
  onCreateAttachment?: NoteEditorProps["onCreateAttachment"];
  resolveAttachment?: NoteEditorProps["resolveAttachment"];
  renderEmbed?: NoteEditorProps["renderEmbed"];
  onOpenEmbed?: NoteEditorProps["onOpenEmbed"];
  onOpenNote?: NoteEditorProps["onOpenNote"];
}

function useAttachment(id: string, resolve: NoteEditorProps["resolveAttachment"], onError: (message: string) => void) {
  const [source, setSource] = useState<AttachmentReference | null>(null);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState("");
  useEffect(() => {
    let active = true;
    setSource(null); setFailure("");
    if (!id || !resolve) { setLoading(false); return; }
    setLoading(true);
    resolve(id).then(value => {
      if (!active) return;
      if (!value || (value.id !== undefined && value.id.toLowerCase() !== id.toLowerCase())) {
        setFailure(editorText("附件不可用", "Attachment Unavailable"));
        return;
      }
      setSource({ ...value, id });
    })
      .catch(error => {
        if (!active) return;
        const message = error instanceof Error ? error.message : editorText("无法读取附件", "Unable to load the attachment");
        setFailure(message); onError(message);
      }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id, resolve, onError]);
  return { source: source?.id === id ? source : null, loading, failure };
}

const IMAGE_MIN_WIDTH = 60;
const IMAGE_SMALL_WIDTH = 280;

function MediaBlock(props: BlockSegmentProps) {
  const t = useLanguage();
  const { kind, data } = readSegment(props.segment);
  const id = text(data.attachmentId);
  const { source, loading, failure } = useAttachment(id, props.resolveAttachment, props.onError);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const liveRef = useRef<number | null>(null);
  const dragRef = useRef<{ startX: number; startWidth: number; maxWidth: number; pointerId: number; moved: boolean } | null>(null);
  const parsedWidth = Math.round(Number(data.displayWidth));
  const savedWidth = Number.isFinite(parsedWidth) && parsedWidth >= IMAGE_MIN_WIDTH ? parsedWidth : null;
  const [liveWidth, setLiveWidth] = useState<number | null>(null);
  useEffect(() => { liveRef.current = null; setLiveWidth(null); }, [savedWidth, data.displaySize]);
  if (kind === "audio") return <AudioBlock noteId={props.noteId} data={data} source={source} sourceLoading={loading} sourceError={failure} readOnly={props.readOnly}
    onChange={props.onChange} onCreateAttachment={props.onCreateAttachment} onError={props.onError}
    autoRequest={props.autoTranscription} onAutoTranscribe={props.onAutoTranscribe} onAutoConsumed={props.onAutoConsumed} />;
  const legacySmall = data.displaySize === "small" && savedWidth === null;
  const isImage = source?.mimeType?.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg|avif|heic)$/i.test(source?.name ?? "");
  const isVideo = source?.mimeType?.startsWith("video/");
  const fallbackWidth = savedWidth ?? (legacySmall && isImage ? IMAGE_SMALL_WIDTH : null);
  const displayedWidth = isImage ? (liveWidth ?? fallbackWidth) : null;
  const small = displayedWidth === null && legacySmall;
  const maxWidth = () => Math.max(160, Math.floor(containerRef.current?.parentElement?.clientWidth ?? 680) - 2);
  const clampWidth = (value: number, ceiling: number) => Math.max(IMAGE_MIN_WIDTH, Math.min(Math.round(value), ceiling));
  const commitWidth = (next: number | null) => {
    const ceiling = maxWidth();
    const width = next === null ? null : clampWidth(next, ceiling);
    props.onChange({ displayWidth: width ?? undefined, displaySize: "large" });
  };
  const measureStartWidth = (ceiling: number) => {
    if (displayedWidth !== null) return clampWidth(displayedWidth, ceiling);
    const rendered = containerRef.current?.querySelector("img")?.getBoundingClientRect().width ?? ceiling;
    return clampWidth(rendered, ceiling);
  };
  const startResize = (event: ReactPointerEvent<HTMLElement>) => {
    if (props.readOnly || !isImage) return;
    event.preventDefault(); event.stopPropagation();
    const ceiling = maxWidth();
    const startWidth = measureStartWidth(ceiling);
    dragRef.current = { startX: event.clientX, startWidth, maxWidth: ceiling, pointerId: event.pointerId, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
    liveRef.current = startWidth; setLiveWidth(startWidth);
  };
  const moveResize = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const next = clampWidth(drag.startWidth + (event.clientX - drag.startX), drag.maxWidth);
    if (Math.abs(next - drag.startWidth) > 1) drag.moved = true;
    liveRef.current = next; setLiveWidth(next);
  };
  const endResize = (event: ReactPointerEvent<HTMLElement>, commit: boolean) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* pointer already released */ }
    if (commit && drag.moved && liveRef.current !== null) commitWidth(liveRef.current);
    else { liveRef.current = null; setLiveWidth(null); }
  };
  const resetWidth = () => { liveRef.current = null; setLiveWidth(null); commitWidth(null); };
  const resizeByKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (props.readOnly || !isImage) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault(); event.stopPropagation();
    const ceiling = maxWidth();
    const base = liveWidth ?? measureStartWidth(ceiling);
    const next = clampWidth(base + (event.key === "ArrowRight" ? (event.shiftKey ? 40 : 10) : -(event.shiftKey ? 40 : 10)), ceiling);
    liveRef.current = next; setLiveWidth(next); commitWidth(next);
  };
  const openAttachment = async () => {
    if (!source) return;
    if (id && isTauri()) {
      try { await revealAttachment(id); return; }
      catch (err) { props.onError(err instanceof Error ? err.message : String(err)); return; }
    }
    if (source.url.startsWith("data:")) {
      try {
        const comma = source.url.indexOf(",");
        if (comma < 0) throw new Error("Invalid data URL");
        const meta = source.url.slice(5, comma);
        const body = source.url.slice(comma + 1);
        const mime = meta.split(";")[0] || source.mimeType || "application/octet-stream";
        const bytes = meta.split(";").includes("base64")
          ? Uint8Array.from(atob(body.replace(/\s+/g, "")), ch => ch.charCodeAt(0))
          : new TextEncoder().encode(decodeURIComponent(body));
        const blobUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
        window.open(blobUrl, "_blank", "noopener,noreferrer");
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
      } catch (err) { props.onError(err instanceof Error ? err.message : String(err)); }
      return;
    }
    window.open(source.url, "_blank", "noopener,noreferrer");
  };
  const resizing = liveWidth !== null && isImage;
  return <div ref={containerRef} className={"ax-editor-attachment" + (small ? " is-small" : "") + (displayedWidth !== null ? " is-custom-width" : "") + (resizing ? " is-resizing" : "")}
    style={displayedWidth !== null ? { width: `${displayedWidth}px`, maxWidth: "100%" } : undefined}>
    {source && isImage && <div className="ax-editor-attachment-image">
      <button type="button" className="ax-editor-attachment-preview-trigger" tabIndex={-1} title={t("单击放大查看图片", "Click to view image larger")} onClick={() => void openAttachment()}><img src={source.url} alt={source.name || t("图片附件", "Image Attachment")} loading="lazy" draggable={false} style={displayedWidth !== null || resizing ? { width: "100%" } : undefined} /></button>
      {!props.readOnly && <>
        <button type="button" className="ax-editor-image-handle is-edge" aria-label={t("拖动调整图片宽度", "Drag to resize image width")} title={t("拖动调整图片大小（双击恢复适应宽度）", "Drag to resize (double-click to fit width)")}
          onPointerDown={startResize} onPointerMove={moveResize} onPointerUp={event => endResize(event, true)} onPointerCancel={event => endResize(event, false)} onDoubleClick={resetWidth} onKeyDown={resizeByKey} />
        <span className="ax-editor-image-handle is-corner" aria-hidden="true" onPointerDown={startResize} onPointerMove={moveResize} onPointerUp={event => endResize(event, true)} onPointerCancel={event => endResize(event, false)} onDoubleClick={resetWidth}><i /></span>
        {resizing && <span className="ax-editor-image-badge" role="status">{Math.round(liveWidth)} px</span>}
      </>}
    </div>}
    {source && isVideo && <video src={source.url} controls preload="metadata" />}
    <div className="ax-editor-media-heading"><FileTypeIcon filename={source?.name ?? ""} mimeType={source?.mimeType ?? ""} kind={kind === "audio" ? "audio" : ""} size={18} badge={false} /><strong><FileName name={source?.name || t("附件", "Attachment")} /></strong>
      {displayedWidth !== null && <span className="ax-editor-image-width-label">{Math.round(displayedWidth)} px</span>}
      {source && <button type="button" className="ax-editor-icon-button" onClick={() => void openAttachment()} aria-label={t("打开附件", "Open Attachment")} title={t("打开附件", "Open Attachment")}><ExternalLink size={14} /></button>}
      {!props.readOnly && (isImage
        ? <button type="button" title={displayedWidth !== null ? t("恢复适应宽度", "Fit full width") : t("缩小图片", "Use small size")} aria-label={displayedWidth !== null ? t("恢复适应宽度", "Fit full width") : t("缩小图片", "Use small size")}
            onClick={() => displayedWidth !== null ? resetWidth() : commitWidth(IMAGE_SMALL_WIDTH)}>{displayedWidth !== null ? <Maximize2 size={13} /> : <Minimize2 size={13} />}</button>
        : <button type="button" title={small ? t("以大图显示", "View as Large") : t("以小图显示", "View as Small")} aria-label={small ? t("以大图显示", "View as Large") : t("以小图显示", "View as Small")}
            onClick={() => props.onChange({ displaySize: small ? "large" : "small" })}>{small ? <Maximize2 size={13} /> : <Minimize2 size={13} />}</button>)}
    </div>
    {!source && <p className="ax-editor-muted">{loading ? t("正在载入附件…", "Loading attachment…") : failure || t("附件暂不可预览", "Attachment preview unavailable")}</p>}
  </div>;
}

function LatexBlock({ data, readOnly, onChange, onDelete, onError }: {
  data: JsonRecord; readOnly: boolean; onChange: (patch: JsonRecord, streaming?: boolean) => void; onDelete: () => void; onError: (message: string) => void;
}) {
  const t = useLanguage();
  const expression = text(data.expression);
  const [editing, setEditing] = useState(() => !expression.trim() && !readOnly);
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null), preview = useRef<HTMLButtonElement>(null);
  const copyTimer = useRef<number>(undefined);
  const expanded = editing && !readOnly;
  useLayoutEffect(() => { if (expanded) input.current?.focus(); }, [expanded]);
  useEffect(() => () => window.clearTimeout(copyTimer.current), []);
  const toggle = () => {
    if (expanded) preview.current?.focus();
    setEditing(!expanded);
  };
  const copy = async () => {
    try {
      await writeClipboardText(expression);
      setCopied(true);
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1400);
    } catch (failure) { onError(failure instanceof Error ? failure.message : String(failure)); }
  };
  const rendered = expression.trim() ? <MathPreview expression={expression} display /> :
    <span className="ax-editor-equation-placeholder"><i><Sigma size={14} /></i>{t(
      "点击输入 LaTeX 公式（例如 \\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}）",
      "Click to write a LaTeX equation (e.g. \\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2})",
    )}</span>;
  return <div className="ax-editor-latex-block" data-editing={expanded}>
    <div className="ax-editor-latex-preview">
      {readOnly ? <div className="ax-editor-display-math">{rendered}</div> :
        <button ref={preview} type="button" className="ax-editor-display-math" aria-label={t("切换公式编辑", "Toggle equation editing")}
          aria-expanded={expanded} onClick={toggle}>{rendered}</button>}
      <div className="ax-editor-latex-actions" data-copied={copied}>
        {!readOnly && <button type="button" className="ax-editor-edit-tex" aria-expanded={expanded} onClick={toggle}>
          {expanded ? <Check size={11} /> : <SlidersHorizontal size={11} />}{expanded ? t("完成", "Done") : t("编辑公式", "Edit TeX")}
        </button>}
        <button type="button" title={t("拷贝 LaTeX 源码", "Copy LaTeX source")} aria-label={t("拷贝 LaTeX 源码", "Copy LaTeX source")}
          onClick={() => void copy()}>{copied ? <><Check size={11} />{t("已拷贝", "Copied")}</> : <Copy size={11} />}</button>
        {!readOnly && <button type="button" title={t("删除公式块", "Delete equation block")} aria-label={t("删除公式块", "Delete equation block")}
          onClick={onDelete}><Trash2 size={11} /></button>}
      </div>
    </div>
    <div className="ax-editor-collapse" data-open={expanded} inert={!expanded} aria-hidden={!expanded}>
      <div className="ax-editor-collapse-clip">
        <div className="ax-editor-equation-input">
          <span aria-hidden="true">$$</span>
          <textarea ref={input} className="ax-editor-equation-source" value={expression} aria-label={t("LaTeX 公式源代码", "LaTeX Equation Source")}
            rows={Math.min(6, expression.split("\n").length)} placeholder={String.raw`E = mc^2, \frac{-b \pm \sqrt{b^2-4ac}}{2a}, \sum_{i=1}^n i`}
            spellCheck={false} onChange={event => onChange({ expression: event.target.value }, true)} onKeyDown={event => {
              if (event.key === "Escape" && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) { event.preventDefault(); event.stopPropagation(); toggle(); }
            }} />
          <span aria-hidden="true">$$</span><kbd aria-hidden="true">esc</kbd>
        </div>
      </div>
    </div>
  </div>;
}

export function BlockSegment(props: BlockSegmentProps) {
  const t = useLanguage();
  const { kind, data } = readSegment(props.segment);
  switch (kind) {
    case "table": return <TableBlock data={tableData(data)} readOnly={props.readOnly} notes={props.notes} onOpenNote={props.onOpenNote} onChange={(value, streaming) => props.onChange({ data: value }, streaming)} />;
    case "sketch": return <SketchBlock data={record(data.sketchData)} readOnly={props.readOnly} onChange={(value, streaming) => props.onChange({ sketchData: value }, streaming)} />;
    case "attachment": case "audio": return <MediaBlock {...props} />;
    case "divider": return <hr className="ax-editor-divider" />;
    case "latex": return <LatexBlock data={data} readOnly={props.readOnly} onChange={props.onChange} onDelete={() => props.onReplace(null)} onError={props.onError} />;
    case "bookmark": {
      const url = safeURL(data.url), note = noteDestination(url);
      return <div className="ax-editor-bookmark-block">
        <div className="ax-editor-media-heading"><Link2 size={16} />
          {props.readOnly ? <strong>{text(data.title, text(data.url))}</strong>
            : <input aria-label={t("书签标题", "Bookmark Title")} value={text(data.title)} placeholder={t("书签标题", "Bookmark Title")} onChange={event => props.onChange({ title: event.target.value }, true)} />}
          {note ? <button type="button" disabled={!props.onOpenNote} title={url} aria-label={t("打开笔记", "Open Note")}
            onClick={() => props.onOpenNote?.(note.id, note.subId)}><ExternalLink size={14} /></button>
            : url && <a href={url} target="_blank" rel="noopener noreferrer" aria-label={t("打开网页", "Open Webpage")}><ExternalLink size={14} /></a>}
        </div>
        {props.readOnly ? <p>{text(data.descriptionText)}</p> : <textarea aria-label={t("书签描述", "Bookmark Description")} rows={2}
          value={text(data.descriptionText)} placeholder={t("描述…", "Description…")} onChange={event => props.onChange({ descriptionText: event.target.value }, true)} />}
        <input readOnly={props.readOnly} aria-label={t("书签网址", "Bookmark URL")} value={text(data.url)} placeholder="https://example.com"
          onChange={event => props.onChange({ url: event.target.value }, true)} />
      </div>;
    }
    case "database": case "drawioDiagram": case "mindMap": {
      const id = text(data[kind === "database" ? "databaseId" : kind === "drawioDiagram" ? "diagramId" : "mapId"]);
      const supplied = props.renderEmbed?.({ kind, id, segment: props.segment, readOnly: props.readOnly, onChange: props.onReplace });
      if (supplied !== undefined && supplied !== null) return <div className="ax-editor-live-embed">{supplied}</div>;
      const isCanvas = kind === "drawioDiagram" && text(data.mode) === "canvas";
      const Icon = kind === "database" ? Database : kind === "mindMap" ? Network : isCanvas ? Shapes : Workflow;
      const fallbackTitle = kind === "database" ? t("数据库", "Database") : kind === "mindMap" ? t("思维导图", "Mind Map") : isCanvas ? t("画板", "Canvas") : t("节点流图", "Node Flow");
      return <div className="ax-editor-embedded-block">
        <div className="ax-editor-media-heading"><Icon size={19} /><strong>{text(data.caption, fallbackTitle)}</strong>
          {props.onOpenEmbed && <button type="button" onClick={() => props.onOpenEmbed?.(kind, id)}><ExternalLink size={13} />{t("打开", "Open")}</button>}
        </div>
        {(kind === "drawioDiagram" || kind === "mindMap") && !props.readOnly && <input aria-label={t("说明", "Caption")} placeholder={t("添加说明…", "Add a caption…")} value={text(data.caption)}
          onChange={event => props.onChange({ caption: event.target.value }, true)} />}
        {kind === "database" && <div className="ax-editor-view-options" aria-label={t("数据库视图", "Database Views")}>
          {([["table", t("表格", "Table")], ["board", t("看板", "Board")], ["timeline", t("甘特图", "Timeline")], ["gallery", t("画册", "Gallery")], ["calendar", t("日历", "Calendar")], ["list", t("列表", "List")]] as const).map(([view, label]) =>
            <button type="button" key={view} disabled={props.readOnly} aria-pressed={text(data.preferredViewType, "table") === view}
              onClick={() => props.onChange({ preferredViewType: view })}>{label}</button>)}
        </div>}
        {!props.renderEmbed && <p className="ax-editor-muted">{t("关联内容已保留，可打开对应工作区查看。", "Open the linked workspace to view this content.")}</p>}
      </div>;
    }
    default: return <div className="ax-editor-unknown-block" role="note"><File size={17} /><span>{t("此内容暂不支持编辑，原始内容已完整保留。", "Editing this content is not supported. Its original data is preserved.")}</span></div>;
  }
}
