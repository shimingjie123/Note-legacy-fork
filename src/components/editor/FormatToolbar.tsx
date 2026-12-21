import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/core";
import {
  AlignCenter, AlignLeft, AlignRight, ChevronDown, ChevronUp, CodeXml, Eraser, Highlighter, IndentDecrease, IndentIncrease,
  List, ListChecks, ListOrdered, Minus, MoreHorizontal, Palette, Plus, Quote, Redo2, Sparkles, Undo2,
} from "lucide-react";
import { Dropdown, type MenuItem } from "../common/Dropdown";
import { buildInsertItems } from "./insertMenu";
import { shortcutLabel } from "../../api";
import { canonicalEditorTextColor } from "../../styles/theme";
import { recordColorUsage } from "../common/smartColorPalette";
import { UniversalColorPicker } from "../common/UniversalColorPicker";
import { useLanguage } from "../common/useLanguage";
import { usePersistedFlag } from "../common/usePersistedFlag";
import { HIGHLIGHTS, TEXT_COLORS } from "./model";
import type { EditorCommandName } from "./types";

interface Props {
  editor: Editor | null;
  onCommand: (name: EditorCommandName, value?: unknown) => void;
  onHistoryBoundary?: () => void;
  /** Journal-backed undo/redo availability supplied by NoteEditor (falls back to the editor history). */
  canUndo?: boolean;
  canRedo?: boolean;
}

interface ToolButtonProps {
  /** Short Chinese caption shown beside/under the glyph (Feishu / WPS style). */
  label: string;
  /** Full accessible name; defaults to the visible caption. */
  ariaLabel?: string;
  title?: string;
  pressed?: boolean;
  disabled?: boolean;
  dataFormat?: string;
  dataStyle?: string;
  className?: string;
  onClick: () => void;
  children: ReactNode;
}

function ToolButton({ label, ariaLabel, title, pressed, disabled, dataFormat, dataStyle, className, onClick, children }: ToolButtonProps) {
  return <button type="button"
    className={"ax-format-item" + (className ? " " + className : "")}
    title={title ?? ariaLabel ?? label} aria-label={ariaLabel ?? label}
    aria-pressed={pressed === undefined ? undefined : pressed} disabled={disabled}
    data-format={dataFormat} data-style={dataStyle}
    onClick={onClick}>
    <span className="ax-format-glyph" aria-hidden="true">{children}</span>
    <span className="ax-format-label" aria-hidden="true">{label}</span>
  </button>;
}

/**
 * Compact signature of everything the toolbar paints from editor state. The editor
 * emits a transaction for every keystroke; re-rendering the toolbar on each one is
 * wasted work, so the toolbar only refreshes when this signature actually changes.
 */
function readToolbarSnapshot(editor: Editor | null): string {
  if (!editor || editor.isDestroyed) return "";
  const paragraph = editor.getAttributes("noteParagraph");
  const marks = editor.getAttributes("noteStyle");
  const flag = (name: string) => (editor.isActive(name) ? "1" : "0");
  let undo = "0", redo = "0";
  try {
    undo = editor.can().chain().undo().run() ? "1" : "0";
    redo = editor.can().chain().redo().run() ? "1" : "0";
  } catch { /* editor is being torn down */ }
  return [
    paragraph.style ?? "", paragraph.alignment ?? "", canonicalEditorTextColor(marks.textColorHex) ?? "", marks.highlight ?? "",
    flag("bold"), flag("italic"), flag("underline"), flag("strike"), flag("code"), flag("superscript"), flag("subscript"), undo, redo,
  ].join("|");
}

const COLLAPSE_RATIO = 0.58;

/** Always-visible formatting toolbar docked at the top of the note editor (Feishu Docs style). */
export function FormatToolbar({ editor, onCommand, onHistoryBoundary, canUndo: canUndoOverride, canRedo: canRedoOverride }: Props) {
  const t = useLanguage();
  const [, refresh] = useState(0);
  const [pickerAnchor, setPickerAnchor] = useState<{ x: number; y: number } | null>(null);
  const [palette, setPalette] = useState<{ kind: "text" | "highlight"; left: number; top: number } | null>(null);
  const textColorBtnRef = useRef<HTMLButtonElement>(null);
  const highlightBtnRef = useRef<HTMLButtonElement>(null);
  const paletteRef = useRef<HTMLDivElement>(null);
  // Collapse / expand + drag-to-resize (ribbon behaviour), remembered across sessions.
  const [collapsed, setCollapsed] = usePersistedFlag("note.ui.noteToolbarCollapsed", false);
  const [liveHeight, setLiveHeight] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const mainRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const collapseBtnRef = useRef<HTMLButtonElement>(null);
  const expandBtnRef = useRef<HTMLButtonElement>(null);
  const dragRef = useRef<{ pointerId: number; startY: number; startHeight: number; fullHeight: number; last: number; moved: boolean } | null>(null);
  const frameRef = useRef<number | null>(null);
  const snapshotRef = useRef("");
  const highlightNames: Record<string, string> = {
    purple: t("紫色", "Purple"), pink: t("粉色", "Pink"), orange: t("橙色", "Orange"), mint: t("薄荷绿", "Mint"), blue: t("蓝色", "Blue"),
    yellow: t("黄色", "Yellow"), red: t("红色", "Red"), green: t("绿色", "Green"), indigo: t("靛蓝", "Indigo"), gray: t("灰色", "Gray"),
  };
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    snapshotRef.current = readToolbarSnapshot(editor);
    const listener = () => {
      const next = readToolbarSnapshot(editor);
      if (next === snapshotRef.current) return;
      snapshotRef.current = next;
      refresh(value => value + 1);
    };
    editor.on("transaction", listener);
    return () => { editor.off("transaction", listener); };
  }, [editor]);
  useEffect(() => { setPickerAnchor(null); setPalette(null); }, [editor]);
  useEffect(() => () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    document.documentElement.classList.remove("ax-note-toolbar-resizing");
  }, []);
  // Dismiss the floating color palette on outside click, Escape, scroll or resize.
  useEffect(() => {
    if (!palette) return;
    const onOutside = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (paletteRef.current?.contains(target)) return;
      if (textColorBtnRef.current?.contains(target) || highlightBtnRef.current?.contains(target)) return;
      setPalette(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      const trigger = palette.kind === "text" ? textColorBtnRef.current : highlightBtnRef.current;
      setPalette(null);
      requestAnimationFrame(() => trigger?.focus());
    };
    const close = () => setPalette(null);
    document.addEventListener("pointerdown", onOutside, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", onOutside, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [palette]);
  const usable = editor && !editor.isDestroyed ? editor : null;
  const paragraph = usable ? usable.getAttributes("noteParagraph") : {};
  const marks = usable ? usable.getAttributes("noteStyle") : {};
  const color = canonicalEditorTextColor(marks.textColorHex);
  const canUndo = canUndoOverride ?? (!!usable && usable.can().chain().undo().run());
  const canRedo = canRedoOverride ?? (!!usable && usable.can().chain().redo().run());

  const changeCollapsed = useCallback((next: boolean, moveFocus = true) => {
    setPickerAnchor(null);
    setPalette(null);
    setCollapsed(next);
    if (moveFocus) requestAnimationFrame(() => { (next ? expandBtnRef : collapseBtnRef).current?.focus(); });
  }, [setCollapsed]);

  const finishDrag = useCallback((pointerId: number) => {
    const active = dragRef.current;
    if (!active || active.pointerId !== pointerId) return;
    dragRef.current = null;
    if (frameRef.current !== null) { cancelAnimationFrame(frameRef.current); frameRef.current = null; }
    document.documentElement.classList.remove("ax-note-toolbar-resizing");
    setDragging(false);
    setLiveHeight(null);
    if (!active.moved) return;
    // Snap like the WPS ribbon: dragging an open toolbar mostly up collapses it;
    // dragging a collapsed toolbar down a little re-opens it.
    const shouldCollapse = active.startHeight > 0
      ? active.last < active.fullHeight * COLLAPSE_RATIO
      : active.last < active.fullHeight * 0.22;
    changeCollapsed(shouldCollapse, false);
  }, [changeCollapsed]);

  const onResizerPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary || dragRef.current) return;
    const content = contentRef.current;
    if (!content) return;
    event.preventDefault();
    const fullHeight = Math.max(1, Math.round(content.getBoundingClientRect().height));
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, startY: event.clientY, startHeight: collapsed ? 0 : fullHeight, fullHeight, last: collapsed ? 0 : fullHeight, moved: false };
    setPickerAnchor(null);
    setPalette(null);
    document.documentElement.classList.add("ax-note-toolbar-resizing");
    setDragging(true);
  };
  const onResizerPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const active = dragRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const delta = event.clientY - active.startY;
    if (!active.moved && Math.abs(delta) < 3) return;
    active.moved = true;
    active.last = Math.round(Math.min(active.fullHeight, Math.max(0, active.startHeight + delta)));
    if (frameRef.current === null) frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      const current = dragRef.current;
      if (current) setLiveHeight(current.last);
    });
  };
  const onResizerPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    finishDrag(event.pointerId);
  };
  const onResizerKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "ArrowUp" || event.key === "PageUp" || event.key === "Home") { event.preventDefault(); changeCollapsed(true); }
    else if (event.key === "ArrowDown" || event.key === "PageDown" || event.key === "End") { event.preventDefault(); changeCollapsed(false); }
    else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); changeCollapsed(!collapsed); }
  };

  const togglePalette = (kind: "text" | "highlight", button: HTMLButtonElement | null) => {
    if (!button) return;
    setPickerAnchor(null);
    if (palette?.kind === kind) { setPalette(null); return; }
    const rect = button.getBoundingClientRect();
    const width = 232;
    const left = Math.max(8, Math.min(rect.left - 6, window.innerWidth - width - 8));
    setPalette({ kind, left, top: Math.round(rect.bottom + 6) });
  };

  // Paragraph styles live in a Feishu-style dropdown instead of six H1–H6 buttons.
  const formats: [EditorCommandName, string, string][] = [
    ["body", "T", t("正文", "Text")],
    ["title", "H1", t("一级标题", "Heading 1")],
    ["heading", "H2", t("二级标题", "Heading 2")],
    ["subheading", "H3", t("三级标题", "Heading 3")],
    ["heading4", "H4", t("四级标题", "Heading 4")],
    ["heading5", "H5", t("五级标题", "Heading 5")],
    ["heading6", "H6", t("六级标题", "Heading 6")],
    ["monostyled", "</>", t("等宽", "Mono")],
  ];
  const currentStyle = formats.find(([command]) => command === paragraph.style) ?? formats[0];
  const styleItems: MenuItem[] = formats.map(([command, glyph, title]) => ({
    id: command,
    label: title,
    icon: <span className="ax-format-menu-glyph" data-style={command} aria-hidden="true">{glyph}</span>,
    checked: (paragraph.style ?? "body") === command,
    onSelect: () => onCommand(command),
  }));
  const inline: [EditorCommandName, string, string, string][] = [
    ["bold", "B", t("粗体", "Bold"), shortcutLabel("B")],
    ["italic", "I", t("斜体", "Italic"), shortcutLabel("I")],
    ["underline", "U", t("下划线", "Underline"), shortcutLabel("U")],
    ["strike", "S", t("删除线", "Strikethrough"), shortcutLabel("X", { shift: true })],
  ];
  const moreItems: MenuItem[] = [
    { id: "superscript", label: t("上标", "Superscript"), icon: <span className="ax-format-menu-glyph">X²</span>, checked: !!usable?.isActive("superscript"), onSelect: () => onCommand("superscript") },
    { id: "subscript", label: t("下标", "Subscript"), icon: <span className="ax-format-menu-glyph">X₂</span>, checked: !!usable?.isActive("subscript"), onSelect: () => onCommand("subscript") },
    { id: "separator", separator: true },
    { id: "clearFormatting", label: t("清除格式", "Clear Formatting"), icon: <Eraser size={15} />, onSelect: () => onCommand("clearFormatting") },
  ];
  const fontSizeItems: MenuItem[] = [
    { id: "fontIncrease", label: t("增大字号", "Increase Font Size"), icon: <span className="ax-format-menu-glyph">A+</span>, shortcut: shortcutLabel("+"), onSelect: () => onCommand("fontIncrease") },
    { id: "fontDecrease", label: t("减小字号", "Decrease Font Size"), icon: <span className="ax-format-menu-glyph">A−</span>, shortcut: shortcutLabel("-"), onSelect: () => onCommand("fontDecrease") },
    { id: "fontReset", label: t("恢复默认字号", "Reset Font Size"), icon: <span className="ax-format-menu-glyph">A</span>, shortcut: shortcutLabel("0"), onSelect: () => onCommand("fontReset") },
  ];
  const alignment = [
    ["alignLeft", AlignLeft, t("左对齐", "Align Left"), "leading"],
    ["alignCenter", AlignCenter, t("居中对齐", "Align Center"), "center"],
    ["alignRight", AlignRight, t("右对齐", "Align Right"), "trailing"],
  ] as const;
  const currentAlignment = alignment.find(([, , , value]) => value === (paragraph.alignment ?? "leading")) ?? alignment[0];
  const CurrentAlignIcon = currentAlignment[1];
  const alignmentItems: MenuItem[] = alignment.map(([command, Icon, label, value]) => ({
    id: command, label, icon: <Icon size={15} />,
    checked: (paragraph.alignment ?? "leading") === value,
    onSelect: () => onCommand(command),
  }));
  const lists = [
    ["checklist", ListChecks, t("清单", "List"), t("清单", "Checklist"), "checklist", shortcutLabel("L", { shift: true })],
    ["bullet", List, t("项目符号", "Bullets"), t("项目符号列表", "Bulleted List"), "bulletList", ""],
    ["dashed", Minus, t("短划线", "Dashed"), t("短划线列表", "Dashed List"), "dashedList", ""],
    ["numbered", ListOrdered, t("编号", "Numbered"), t("编号列表", "Numbered List"), "numberedList", ""],
    ["quote", Quote, t("引用", "Quote"), t("引用块", "Block Quote"), "blockQuote", shortcutLabel("'")],
  ] as const;
  const indentItems: MenuItem[] = [
    { id: "indent", label: t("增加缩进", "Increase Indent"), icon: <IndentIncrease size={15} />, shortcut: shortcutLabel("]"), onSelect: () => onCommand("indent") },
    { id: "outdent", label: t("减少缩进", "Decrease Indent"), icon: <IndentDecrease size={15} />, shortcut: shortcutLabel("["), onSelect: () => onCommand("outdent") },
  ];
  const highlightHex = marks.highlight ? HIGHLIGHTS[marks.highlight as keyof typeof HIGHLIGHTS] : null;

  const aiItems: MenuItem[] = [
    { id: "ai-format", label: t("整理格式", "Clean Up Formatting"), icon: <Sparkles size={15} className="ax-format-ai-icon" aria-hidden="true" />, onSelect: () => onCommand("ai", { action: "format" }) },
    { id: "ai-continue", label: t("续写", "Continue Writing"), icon: <Sparkles size={15} className="ax-format-ai-icon" aria-hidden="true" />, onSelect: () => onCommand("ai", { action: "continue" }) },
    { id: "ai-expand", label: t("扩写", "Expand"), icon: <Sparkles size={15} className="ax-format-ai-icon" aria-hidden="true" />, onSelect: () => onCommand("ai", { action: "expand" }) },
    { id: "ai-shorten", label: t("精简", "Shorten"), icon: <Sparkles size={15} className="ax-format-ai-icon" aria-hidden="true" />, onSelect: () => onCommand("ai", { action: "shorten" }) },
    { id: "ai-separator", separator: true },
    { id: "ai-chat", label: t("打开 AI 对话", "Open AI Chat"), icon: <Sparkles size={15} className="ax-format-ai-icon" aria-hidden="true" />, onSelect: () => onCommand("ai", { action: "chat" }) },
  ];
  const isLive = liveHeight !== null;
  const showStrip = collapsed && !isLive;
  const collapseTitle = t("收起工具栏（也可向上拖动底边收起，双击底边切换）", "Collapse toolbar (or drag the bottom edge up; double-click the edge to toggle)");

  return <div className="ax-note-toolbar" data-collapsed={showStrip ? "true" : undefined} data-dragging={dragging ? "true" : undefined}>
    <div ref={mainRef} className="ax-note-toolbar-main" inert={showStrip ? true : undefined} aria-hidden={showStrip ? true : undefined}
      style={isLive ? { height: `${liveHeight}px` } : undefined}>
      <div ref={contentRef} className="ax-note-toolbar-content">
        <div className="ax-format-toolbar ax-note-format-toolbar" role="toolbar" aria-label={t("文本格式", "Text Formatting")}
          onMouseDown={event => {
            if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
          }}>
          <div className="ax-format-group">
            <ToolButton label={t("撤销", "Undo")} title={t("撤销", "Undo") + " (" + shortcutLabel("Z") + ")"}
              disabled={!canUndo} onClick={() => onCommand("undo")}><Undo2 size={18} /></ToolButton>
            <ToolButton label={t("重做", "Redo")} title={t("重做", "Redo") + " (" + shortcutLabel("Z", { shift: true }) + ")"}
              disabled={!canRedo} onClick={() => onCommand("redo")}><Redo2 size={18} /></ToolButton>
          </div>
          <div className="ax-format-group">
            <Dropdown className="ax-format-item ax-format-dropdown ax-format-style-picker"
              label={t("段落样式", "Paragraph Style") + "：" + currentStyle[2]}
              trigger={<>
                <span className="ax-format-glyph ax-format-style-mark" data-style={currentStyle[0]} aria-hidden="true">{currentStyle[1]}</span>
                <span className="ax-format-style-name" aria-hidden="true">{currentStyle[2]}</span>
                <ChevronDown className="ax-format-caret" size={12} aria-hidden="true" />
              </>}
              items={styleItems} minWidth={176} maxWidth={240} maxHeight={440} resignFirstResponderOnOpen={false}
              help={t("段落样式", "Paragraph Style")} />
          </div>
          <div className="ax-format-group">
            {inline.map(([command, letter, label, shortcut]) => <ToolButton key={command} dataFormat={command}
              label={label} title={shortcut ? label + " (" + shortcut + ")" : label} pressed={!!usable?.isActive(command)}
              onClick={() => onCommand(command)}>{letter}</ToolButton>)}
            <ToolButton dataFormat="inlineCode" label={t("代码", "Code")} ariaLabel={t("行内代码", "Inline Code")}
              title={t("行内代码", "Inline Code") + " (" + shortcutLabel("E") + ")"}
              pressed={!!usable?.isActive("code")} onClick={() => onCommand("inlineCode")}><CodeXml size={17} /></ToolButton>
            <Dropdown className="ax-format-item ax-format-dropdown ax-format-more" label={t("更多格式", "More Formatting")}
              trigger={<>
                <span className="ax-format-glyph" aria-hidden="true"><MoreHorizontal size={18} /></span>
                <span className="ax-format-label" aria-hidden="true">{t("更多", "More")}</span>
              </>}
              items={moreItems} minWidth={168} maxWidth={240} maxHeight={300} resignFirstResponderOnOpen={false} />
          </div>
          <div className="ax-format-group">
            <Dropdown className="ax-format-item ax-format-dropdown" label={t("字号", "Font Size")}
              trigger={<>
                <span className="ax-format-glyph ax-format-font-glyph" aria-hidden="true">A</span>
                <span className="ax-format-label" aria-hidden="true">{t("字号", "Size")}</span>
              </>}
              items={fontSizeItems} minWidth={196} maxWidth={260} maxHeight={240} resignFirstResponderOnOpen={false} />
            <Dropdown className="ax-format-item ax-format-dropdown" label={t("对齐方式", "Alignment")}
              trigger={<>
                <span className="ax-format-glyph" aria-hidden="true"><CurrentAlignIcon size={18} /></span>
                <span className="ax-format-label" aria-hidden="true">{t("对齐", "Align")}</span>
              </>}
              items={alignmentItems} minWidth={144} maxWidth={200} maxHeight={220} resignFirstResponderOnOpen={false} />
          </div>
          <div className="ax-format-group">
            {lists.map(([command, Icon, caption, label, style, shortcut]) => <ToolButton key={command} label={caption} ariaLabel={label}
              title={shortcut ? label + " (" + shortcut + ")" : label} pressed={paragraph.style === style}
              onClick={() => { if (command !== "checklist" || paragraph.style !== style) onCommand(command); }}><Icon size={17} /></ToolButton>)}
          </div>
          <div className="ax-format-group">
            <Dropdown className="ax-format-item ax-format-dropdown" label={t("缩进", "Indent")}
              trigger={<>
                <span className="ax-format-glyph" aria-hidden="true"><IndentIncrease size={17} /></span>
                <span className="ax-format-label" aria-hidden="true">{t("缩进", "Indent")}</span>
              </>}
              items={indentItems} minWidth={176} maxWidth={240} maxHeight={200} resignFirstResponderOnOpen={false} />
          </div>
          <div className="ax-format-group">
            <Dropdown className="ax-format-item ax-format-insert" label={t("插入", "Insert")} help={t("插入多维表格、思维导图、流程图等内容", "Insert bitable views, mind maps, flowcharts and more")}
              trigger={<><span className="ax-format-glyph" aria-hidden="true"><Plus size={18} /></span><span className="ax-format-label" aria-hidden="true">{t("插入", "Insert")}</span></>}
              items={buildInsertItems(t, (name, value) => onCommand(name, value))}
              minWidth={284} maxWidth={344} maxHeight={620} resignFirstResponderOnOpen />
          </div>
          <div className="ax-format-group">
            <Dropdown className="ax-format-item ax-format-dropdown ax-format-ai" label={t("AI 助手", "AI Assistant")}
              help={t("让 AI 整理选中内容或整篇笔记的格式、续写、扩写与精简", "Let AI clean up formatting, continue, expand or shorten the selection or note")}
              trigger={<><span className="ax-format-glyph" aria-hidden="true"><Sparkles size={17} /></span><span className="ax-format-label" aria-hidden="true">AI</span></>}
              items={aiItems} minWidth={196} maxWidth={260} maxHeight={320} resignFirstResponderOnOpen />
          </div>
          <div className="ax-format-group">
            <button ref={textColorBtnRef} type="button" className="ax-format-item ax-format-color-trigger"
              aria-label={t("文字颜色", "Text Color")} title={t("文字颜色", "Text Color")}
              aria-haspopup="dialog" aria-expanded={palette?.kind === "text"}
              onMouseDown={event => event.preventDefault()}
              onClick={event => togglePalette("text", event.currentTarget)}>
              <span className="ax-format-glyph" aria-hidden="true">
                <span className="ax-format-color-glyph">A<i style={{ background: color ?? "var(--ax-text, #1f2329)" }} /></span>
              </span>
              <span className="ax-format-label" aria-hidden="true">{t("文字颜色", "Color")}</span>
            </button>
            <button ref={highlightBtnRef} type="button" className="ax-format-item ax-format-color-trigger"
              aria-label={t("高亮", "Highlight")} title={t("高亮", "Highlight")}
              aria-haspopup="dialog" aria-expanded={palette?.kind === "highlight"}
              onMouseDown={event => event.preventDefault()}
              onClick={event => togglePalette("highlight", event.currentTarget)}>
              <span className="ax-format-glyph" aria-hidden="true">
                <span className="ax-format-highlight-glyph"><Highlighter size={16} /><i style={{ background: highlightHex ?? "transparent" }} /></span>
              </span>
              <span className="ax-format-label" aria-hidden="true">{t("高亮", "Highlight")}</span>
            </button>
          </div>
        </div>
        <button ref={collapseBtnRef} type="button" className="ax-note-toolbar-rail" title={collapseTitle}
          aria-label={t("收起工具栏", "Collapse Toolbar")} aria-expanded={true} onMouseDown={event => event.preventDefault()}
          onClick={event => changeCollapsed(true, event.detail === 0)}>
          <ChevronUp size={15} strokeWidth={2} aria-hidden="true" />
          <span>{t("收起", "Collapse")}</span>
        </button>
      </div>
    </div>
    {showStrip && <div className="ax-note-toolbar-strip">
      <button ref={expandBtnRef} type="button" className="ax-note-toolbar-expand" title={t("展开工具栏（也可向下拖动底边或双击底边）", "Show toolbar (or drag the bottom edge down / double-click it)")}
        aria-label={t("展开工具栏", "Show Toolbar")} aria-expanded={false} onMouseDown={event => event.preventDefault()}
        onClick={event => changeCollapsed(false, event.detail === 0)}>
        <ChevronDown size={13} strokeWidth={2} aria-hidden="true" />
        <span>{t("展开", "Show")}</span>
      </button>
    </div>}
    <div className="ax-note-toolbar-resizer" role="separator" aria-orientation="horizontal"
      aria-label={t("调整工具栏高度：向上拖动收起，向下拖动展开", "Resize toolbar: drag up to collapse, drag down to expand")}
      aria-valuetext={showStrip ? t("已收起", "Collapsed") : t("已展开", "Expanded")}
      tabIndex={0} data-dragging={dragging ? "true" : undefined}
      title={t("向上拖动收起工具栏，向下拖动展开；双击切换", "Drag up to collapse, drag down to expand; double-click to toggle")}
      onPointerDown={onResizerPointerDown} onPointerMove={onResizerPointerMove} onPointerUp={onResizerPointerUp}
      onPointerCancel={event => finishDrag(event.pointerId)} onLostPointerCapture={event => finishDrag(event.pointerId)}
      onDoubleClick={() => changeCollapsed(!collapsed, false)} onKeyDown={onResizerKeyDown}><i aria-hidden="true" /></div>
    {palette && createPortal(
      <div ref={paletteRef} className="ax-color-popover" style={{ left: palette.left, top: palette.top }} role="dialog"
        aria-label={palette.kind === "text" ? t("文字颜色", "Text Color") : t("高亮", "Highlight")}
        onMouseDown={event => { if (event.target instanceof Element && event.target.closest("button")) event.preventDefault(); }}>
        <div className="ax-color-popover-title">{palette.kind === "text" ? t("文字颜色", "Text Color") : t("高亮", "Highlight")}</div>
        {palette.kind === "text" ? <>
          <div className="ax-format-swatches">
            <button type="button" className="ax-format-swatch ax-format-default-color" title={t("默认（重置）", "Default (Reset)")}
              aria-label={t("默认（重置）", "Default (Reset)")} aria-pressed={!color}
              onClick={() => { onCommand("textColor", null); setPalette(null); }}>A</button>
            {TEXT_COLORS.map(([name, label, value, , english]) => <button type="button" key={name} className="ax-format-swatch" title={t(label, english)}
              aria-label={t(label, english)} style={{ background: "var(--ax-editor-color-" + name + "," + value + ")" }} aria-pressed={color === value}
              onClick={() => {
                if (color !== value) recordColorUsage("textColor", value, english);
                onCommand("textColor", color === value ? null : value);
                setPalette(null);
              }} />)}
          </div>
          <button type="button" className="ax-color-custom" aria-haspopup="dialog" aria-expanded={!!pickerAnchor}
            onClick={event => {
              const rect = event.currentTarget.getBoundingClientRect();
              setPalette(null);
              setPickerAnchor({ x: Math.max(8, Math.min(rect.left - 170, window.innerWidth - 248)), y: rect.bottom + 8 });
            }}><Palette size={14} aria-hidden="true" />{t("自定义颜色…", "Custom color…")}</button>
        </> : (
          <div className="ax-format-swatches ax-format-highlights">
            <button type="button" className="ax-format-swatch ax-format-default-highlight" title={t("无高亮", "No Highlight")}
              aria-label={t("无高亮", "No Highlight")} aria-pressed={!marks.highlight}
              onClick={() => { onCommand("highlight", null); setPalette(null); }}>∅</button>
            {Object.entries(HIGHLIGHTS).map(([name, value]) => <button type="button" key={name} className="ax-format-swatch" title={t("高亮", "Highlight") + " · " + highlightNames[name]}
              aria-label={highlightNames[name] ?? name} style={{ background: value }} aria-pressed={marks.highlight === name}
              onClick={() => { onCommand("highlight", marks.highlight === name ? null : name); setPalette(null); }} />)}
          </div>
        )}
      </div>, document.body)}
    {pickerAnchor && usable && <UniversalColorPicker
      anchor={pickerAnchor}
      triggerRef={textColorBtnRef}
      initialHex={color ?? "#4B5563"}
      kind="textColor"
      title={t("自定义文字颜色", "Custom Text Color")}
      onChange={hex => onCommand("textColorPreview", hex)}
      onCommit={hex => { recordColorUsage("textColor", hex); onCommand("textColor", hex); }}
      onReset={() => onCommand("textColor", null)}
      onClose={() => { setPickerAnchor(null); onHistoryBoundary?.(); }}
    />}
  </div>;
}