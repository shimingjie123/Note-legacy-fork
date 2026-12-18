import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Editor } from "@tiptap/core";
import {
  AlignCenter, AlignLeft, AlignRight, CodeXml, Eraser, IndentDecrease, IndentIncrease,
  List, ListChecks, ListOrdered, Minus, Palette, Plus, Quote, Redo2, Undo2,
} from "lucide-react";
import { Dropdown } from "../common/Dropdown";
import { buildInsertItems } from "./insertMenu";
import { shortcutLabel } from "../../api";
import { canonicalEditorTextColor } from "../../styles/theme";
import { recordColorUsage } from "../common/smartColorPalette";
import { UniversalColorPicker } from "../common/UniversalColorPicker";
import { useLanguage } from "../common/useLanguage";
import { HIGHLIGHTS, TEXT_COLORS } from "./model";
import type { EditorCommandName } from "./types";

interface Props {
  editor: Editor | null;
  onCommand: (name: EditorCommandName, value?: unknown) => void;
  onHistoryBoundary?: () => void;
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

/** Always-visible formatting toolbar docked at the top of the note editor (WPS / Feishu ribbon). */
export function FormatToolbar({ editor, onCommand, onHistoryBoundary }: Props) {
  const t = useLanguage();
  const [, refresh] = useState(0);
  const [pickerAnchor, setPickerAnchor] = useState<{ x: number; y: number } | null>(null);
  const customColorBtnRef = useRef<HTMLButtonElement>(null);
  const highlightNames: Record<string, string> = {
    purple: t("紫色", "Purple"), pink: t("粉色", "Pink"), orange: t("橙色", "Orange"), mint: t("薄荷绿", "Mint"), blue: t("蓝色", "Blue"),
    yellow: t("黄色", "Yellow"), red: t("红色", "Red"), green: t("绿色", "Green"), indigo: t("靛蓝", "Indigo"), gray: t("灰色", "Gray"),
  };
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const listener = () => refresh(value => value + 1);
    editor.on("transaction", listener);
    return () => { editor.off("transaction", listener); };
  }, [editor]);
  useEffect(() => { setPickerAnchor(null); }, [editor]);
  const usable = editor && !editor.isDestroyed ? editor : null;
  const paragraph = usable ? usable.getAttributes("noteParagraph") : {};
  const marks = usable ? usable.getAttributes("noteStyle") : {};
  const color = canonicalEditorTextColor(marks.textColorHex);
  const canUndo = !!usable && usable.can().chain().undo().run();
  const canRedo = !!usable && usable.can().chain().redo().run();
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
  return <div className="ax-format-toolbar ax-note-format-toolbar" role="toolbar" aria-label={t("文本格式", "Text Formatting")}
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
  </div>;
}