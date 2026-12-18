import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import type { Editor } from "@tiptap/core";
import {
  AlignCenter, AlignLeft, AlignRight, ChevronDown, ChevronUp, CodeXml, Eraser, IndentDecrease, IndentIncrease,
  List, ListChecks, ListOrdered, Minus, Palette, Plus, Quote, Redo2, Undo2,
} from "lucide-react";
import { Dropdown } from "../common/Dropdown";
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
  /** Short Chinese caption shown under the glyph (WPS / Feishu ribbon style). */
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
 * emits a transaction for every keystroke; re-rendering ~80 buttons on each one is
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

/** Always-visible formatting toolbar docked at the top of the note editor (WPS / Feishu ribbon). */
export function FormatToolbar({ editor, onCommand, onHistoryBoundary, canUndo: canUndoOverride, canRedo: canRedoOverride }: Props) {
  const t = useLanguage();
  const [, refresh] = useState(0);
  const [pickerAnchor, setPickerAnchor] = useState<{ x: number; y: number } | null>(null);
  const customColorBtnRef = useRef<HTMLButtonElement>(null);
  // Collapse / expand + drag-to-resize (WPS ribbon behaviour), remembered across sessions.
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
  useEffect(() => { setPickerAnchor(null); }, [editor]);
  useEffect(() => () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    document.documentElement.classList.remove("ax-note-toolbar-resizing");
  }, []);
  const usable = editor && !editor.isDestroyed ? editor : null;
  const paragraph = usable ? usable.getAttributes("noteParagraph") : {};
  const marks = usable ? usable.getAttributes("noteStyle") : {};
  const color = canonicalEditorTextColor(marks.textColorHex);
  const canUndo = canUndoOverride ?? (!!usable && usable.can().chain().undo().run());
  const canRedo = canRedoOverride ?? (!!usable && usable.can().chain().redo().run());

  const changeCollapsed = useCallback((next: boolean, moveFocus = true) => {
    setPickerAnchor(null);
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

  // Glyph + short Chinese caption for every heading / body style.
  const formats: [EditorCommandName, string, string, string][] = [
    ["title", "H1", t("一级标题", "Heading 1"), t("一级", "H1")],
    ["heading", "H2", t("二级标题", "Heading 2"), t("二级", "H2")],
    ["subheading", "H3", t("三级标题", "Heading 3"), t("三级", "H3")],
    ["heading4", "H4", t("四级标题", "Heading 4"), t("四级", "H4")],
    ["heading5", "H5", t("五级标题", "Heading 5"), t("五级", "H5")],
    ["heading6", "H6", t("六级标题", "Heading 6"), t("六级", "H6")],
    ["body", t("正文", "Text"), t("正文", "Body"), t("正文", "Text")],
    ["monostyled", "</>", t("等宽", "Mono"), t("等宽", "Mono")],
  ];
  const inline: [EditorCommandName, string, string, string][] = [
    ["bold", "B", t("粗体", "Bold"), shortcutLabel("B")],
    ["italic", "I", t("斜体", "Italic"), shortcutLabel("I")],
    ["underline", "U", t("下划线", "Underline"), shortcutLabel("U")],
    ["strike", "S", t("删除线", "Strikethrough"), shortcutLabel("X", { shift: true })],
  ];
  const scripts: [EditorCommandName, string, string][] = [
    ["superscript", "X²", t("上标", "Superscript")],
    ["subscript", "X₂", t("下标", "Subscript")],
  ];
  const alignment = [
    ["alignLeft", AlignLeft, t("左对齐", "Align Left"), "leading"], ["alignCenter", AlignCenter, t("居中对齐", "Align Center"), "center"],
    ["alignRight", AlignRight, t("右对齐", "Align Right"), "trailing"],
  ] as const;
  // Short visible captions keep the ribbon compact (WPS/Feishu style); full names stay in title/aria-label.
  const lists = [
    ["checklist", ListChecks, t("清单", "List"), t("清单", "Checklist"), "checklist", shortcutLabel("L", { shift: true })],
    ["bullet", List, t("项目符号", "Bullets"), t("项目符号列表", "Bulleted List"), "bulletList", ""],
    ["dashed", Minus, t("短划线", "Dashed"), t("短划线列表", "Dashed List"), "dashedList", ""],
    ["numbered", ListOrdered, t("编号", "Numbered"), t("编号列表", "Numbered List"), "numberedList", ""],
    ["quote", Quote, t("引用", "Quote"), t("引用块", "Block Quote"), "blockQuote", shortcutLabel("'")],
  ] as const;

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
              disabled={!canUndo} onClick={() => onCommand("undo")}><Undo2 size={20} /></ToolButton>
            <ToolButton label={t("重做", "Redo")} title={t("重做", "Redo") + " (" + shortcutLabel("Z", { shift: true }) + ")"}
              disabled={!canRedo} onClick={() => onCommand("redo")}><Redo2 size={20} /></ToolButton>
          </div>
          <div className="ax-format-group ax-format-styles">
            {formats.map(([command, glyph, title, caption]) => <ToolButton key={command} className="ax-format-style"
              label={caption} ariaLabel={title} title={title} dataStyle={command} pressed={paragraph.style === command}
              onClick={() => onCommand(command)}>{glyph}</ToolButton>)}
          </div>
          <div className="ax-format-group">
            {inline.map(([command, letter, label, shortcut]) => <ToolButton key={command} dataFormat={command}
              label={label} title={shortcut ? label + " (" + shortcut + ")" : label} pressed={!!usable?.isActive(command)}
              onClick={() => onCommand(command)}>{letter}</ToolButton>)}
            <ToolButton dataFormat="inlineCode" label={t("代码", "Code")} ariaLabel={t("行内代码", "Inline Code")}
              title={t("行内代码", "Inline Code") + " (" + shortcutLabel("E") + ")"}
              pressed={!!usable?.isActive("code")} onClick={() => onCommand("inlineCode")}><CodeXml size={19} /></ToolButton>
            {scripts.map(([command, glyph, label]) => <ToolButton key={command} dataFormat={command} label={label} title={label}
              pressed={!!usable?.isActive(command)} onClick={() => onCommand(command)}>{glyph}</ToolButton>)}
            <span className="ax-format-sep ax-format-sep-tight" aria-hidden="true" />
            <ToolButton className="ax-format-eraser" label={t("清除格式", "Clear")} ariaLabel={t("清除格式", "Clear Formatting")}
              title={t("清除格式", "Clear Formatting")} onClick={() => onCommand("clearFormatting")}><Eraser size={19} /></ToolButton>
          </div>
          <div className="ax-format-group">
            <ToolButton className="ax-format-fontsize" label={t("缩小", "Smaller")} ariaLabel={t("缩小字号", "Decrease Font Size")}
              title={t("缩小字号", "Decrease Font Size") + " (" + shortcutLabel("-") + ")"} onClick={() => onCommand("fontDecrease")}>
              <span className="ax-format-glyph ax-format-font-glyph">A−</span></ToolButton>
            <ToolButton className="ax-format-fontsize" label={t("放大", "Larger")} ariaLabel={t("放大字号", "Increase Font Size")}
              title={t("放大字号", "Increase Font Size") + " (" + shortcutLabel("+") + ")"} onClick={() => onCommand("fontIncrease")}>
              <span className="ax-format-glyph ax-format-font-glyph is-large">A+</span></ToolButton>
            <ToolButton className="ax-format-fontsize" label={t("默认", "Reset")} ariaLabel={t("重置字号", "Reset Font Size")}
              title={t("恢复默认字号", "Reset Font Size") + " (" + shortcutLabel("0") + ")"} onClick={() => onCommand("fontReset")}>
              <span className="ax-format-glyph ax-format-font-glyph">A</span></ToolButton>
          </div>
          <div className="ax-format-group">
            {alignment.map(([command, Icon, label, value]) => <ToolButton key={command} label={label} title={label}
              pressed={paragraph.alignment === value} onClick={() => onCommand(command)}><Icon size={19} /></ToolButton>)}
          </div>
          <div className="ax-format-group">
            {lists.map(([command, Icon, caption, label, style, shortcut]) => <ToolButton key={command} label={caption} ariaLabel={label}
              title={shortcut ? label + " (" + shortcut + ")" : label} pressed={paragraph.style === style}
              onClick={() => { if (command !== "checklist" || paragraph.style !== style) onCommand(command); }}><Icon size={19} /></ToolButton>)}
            <ToolButton label={t("减少缩进", "Outdent")} ariaLabel={t("减少缩进", "Decrease Indent")} title={t("减少缩进", "Decrease Indent") + " (" + shortcutLabel("[") + ")"}
              onClick={() => onCommand("outdent")}><IndentDecrease size={19} /></ToolButton>
            <ToolButton label={t("增加缩进", "Indent")} ariaLabel={t("增加缩进", "Increase Indent")} title={t("增加缩进", "Increase Indent") + " (" + shortcutLabel("]") + ")"}
              onClick={() => onCommand("indent")}><IndentIncrease size={19} /></ToolButton>
          </div>
          <div className="ax-format-group">
            <Dropdown className="ax-format-item ax-format-insert" label={t("插入", "Insert")} help={t("插入多维表格、思维导图、流程图等内容", "Insert bitable views, mind maps, flowcharts and more")}
              trigger={<><span className="ax-format-glyph" aria-hidden="true"><Plus size={20} /></span><span className="ax-format-label" aria-hidden="true">{t("插入", "Insert")}</span></>}
              items={buildInsertItems(t, (name, value) => onCommand(name, value))}
              minWidth={284} maxWidth={344} maxHeight={620} resignFirstResponderOnOpen />
          </div>
          <div className="ax-format-colors" role="group" aria-label={t("颜色与高亮", "Colors & Highlight")}>
            <div className="ax-format-color-rows">
              <div className="ax-format-color-row" role="group" aria-label={t("文字颜色", "Text Color")}>
                <span className="ax-format-color-label" aria-hidden="true">{t("文字颜色", "Color")}</span>
                <div className="ax-format-swatches">
                  <button type="button" className="ax-format-swatch ax-format-default-color" title={t("默认（重置）", "Default (Reset)")}
                    aria-label={t("默认（重置）", "Default (Reset)")} aria-pressed={!color} onClick={() => onCommand("textColor", null)}>A</button>
                  {TEXT_COLORS.map(([name, label, value, , english]) => <button type="button" key={name} className="ax-format-swatch" title={t(label, english)}
                    aria-label={t(label, english)} style={{ background: "var(--ax-editor-color-" + name + "," + value + ")" }} aria-pressed={color === value}
                    onClick={() => { if (color !== value) recordColorUsage("textColor", value, english); onCommand("textColor", color === value ? null : value); }} />)}
                  <button ref={customColorBtnRef} type="button" className="ax-format-swatch ax-format-palette" title={t("自定义文字颜色…", "Custom Text Color…")}
                    aria-label={t("自定义文字颜色", "Custom Text Color")} aria-haspopup="dialog" aria-expanded={!!pickerAnchor}
                    onClick={event => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      setPickerAnchor(open => open ? null : { x: Math.max(8, Math.min(rect.left - 190, window.innerWidth - 248)), y: rect.bottom + 8 });
                    }}><Palette size={15} /></button>
                </div>
              </div>
              {pickerAnchor && usable && <UniversalColorPicker
                anchor={pickerAnchor}
                triggerRef={customColorBtnRef}
                initialHex={color ?? "#4B5563"}
                kind="textColor"
                title={t("自定义文字颜色", "Custom Text Color")}
                onChange={hex => onCommand("textColorPreview", hex)}
                onCommit={hex => { recordColorUsage("textColor", hex); onCommand("textColor", hex); }}
                onReset={() => onCommand("textColor", null)}
                onClose={() => { setPickerAnchor(null); onHistoryBoundary?.(); }}
              />}
              <div className="ax-format-color-row" role="group" aria-label={t("高亮", "Highlight")}>
                <span className="ax-format-color-label" aria-hidden="true">{t("高亮", "Highlight")}</span>
                <div className="ax-format-swatches ax-format-highlights">
                  {Object.entries(HIGHLIGHTS).map(([name, value]) => <button type="button" key={name} className="ax-format-swatch" title={t("高亮", "Highlight") + " · " + highlightNames[name]}
                    aria-label={highlightNames[name]} style={{ background: value }} aria-pressed={marks.highlight === name}
                    onClick={() => onCommand("highlight", marks.highlight === name ? null : name)} />)}
                </div>
              </div>
            </div>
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
        <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
        <span>{t("展开工具栏", "Show Toolbar")}</span>
        <small>{t("或向下拖动底边", "or drag the bottom edge down")}</small>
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
  </div>;
}