import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import {
  AlignCenter, AlignLeft, AlignRight, CodeXml, Eraser, IndentDecrease, IndentIncrease,
  List, ListChecks, ListOrdered, Minus, Palette, Quote, Redo2, Undo2,
} from "lucide-react";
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

/** Always-visible formatting toolbar docked at the top of the note editor. */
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
  const formats: [EditorCommandName, string, string][] = [
    ["title", "H1", t("一级标题", "Heading 1")], ["heading", "H2", t("二级标题", "Heading 2")],
    ["subheading", "H3", t("三级标题", "Heading 3")], ["heading4", "H4", t("四级标题", "Heading 4")],
    ["heading5", "H5", t("五级标题", "Heading 5")], ["heading6", "H6", t("六级标题", "Heading 6")],
    ["body", t("正文", "Text"), t("正文", "Body")], ["monostyled", t("等宽", "Mono"), t("等宽", "Mono")],
  ];
  const inline = [
    ["bold", "B", t("粗体", "Bold"), shortcutLabel("B")], ["italic", "I", t("斜体", "Italic"), shortcutLabel("I")],
    ["underline", "U", t("下划线", "Underline"), shortcutLabel("U")], ["strike", "S", t("删除线", "Strikethrough"), shortcutLabel("X", { shift: true })],
  ] as const;
  const alignment = [
    ["alignLeft", AlignLeft, t("左对齐", "Align Left"), "leading"], ["alignCenter", AlignCenter, t("居中对齐", "Align Center"), "center"],
    ["alignRight", AlignRight, t("右对齐", "Align Right"), "trailing"],
  ] as const;
  const lists = [
    ["checklist", ListChecks, t("清单", "Checklist"), "checklist", shortcutLabel("L", { shift: true })],
    ["bullet", List, t("项目符号列表", "Bulleted List"), "bulletList", ""],
    ["dashed", Minus, t("短划线列表", "Dashed List"), "dashedList", ""],
    ["numbered", ListOrdered, t("编号列表", "Numbered List"), "numberedList", ""],
    ["quote", Quote, t("引用块", "Block Quote"), "blockQuote", shortcutLabel("'")],
  ] as const;
  return <div className="ax-format-toolbar" role="toolbar" aria-label={t("文本格式", "Text Formatting")}
    onMouseDown={event => {
      if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
    }}>
    <div className="ax-format-group">
      <button type="button" title={t("撤销", "Undo") + " (" + shortcutLabel("Z") + ")"} aria-label={t("撤销", "Undo")}
        onClick={() => onCommand("undo")}><Undo2 size={18} /></button>
      <button type="button" title={t("重做", "Redo") + " (" + shortcutLabel("Z", { shift: true }) + ")"} aria-label={t("重做", "Redo")}
        onClick={() => onCommand("redo")}><Redo2 size={18} /></button>
    </div>
    <span className="ax-format-sep" aria-hidden="true" />
    <div className="ax-format-group ax-format-styles">
      {formats.map(([command, label, title]) => <button type="button" key={command} className="ax-format-style" data-style={command}
        title={title} aria-label={title} aria-pressed={paragraph.style === command} onClick={() => onCommand(command)}>{label}</button>)}
    </div>
    <span className="ax-format-sep" aria-hidden="true" />
    <div className="ax-format-group">
      {inline.map(([command, letter, label, shortcut]) => <button type="button" key={command} data-format={command}
        title={shortcut ? label + " (" + shortcut + ")" : label} aria-label={label} aria-pressed={!!usable?.isActive(command)}
        onClick={() => onCommand(command)}>{letter}</button>)}
      <button type="button" title={t("行内代码", "Inline Code") + " (" + shortcutLabel("E") + ")"} aria-label={t("行内代码", "Inline Code")}
        aria-pressed={!!usable?.isActive("code")} onClick={() => onCommand("inlineCode")}><CodeXml size={17} /></button>
    </div>
    <span className="ax-format-sep" aria-hidden="true" />
    <div className="ax-format-group">
      {alignment.map(([command, Icon, label, value]) => <button type="button" key={command}
        title={label} aria-label={label} aria-pressed={paragraph.alignment === value} onClick={() => onCommand(command)}><Icon size={17} /></button>)}
    </div>
    <span className="ax-format-sep" aria-hidden="true" />
    <div className="ax-format-group">
      {lists.map(([command, Icon, label, style, shortcut]) => <button type="button" key={command} title={shortcut ? label + " (" + shortcut + ")" : label}
        aria-label={label} aria-pressed={paragraph.style === style}
        onClick={() => { if (command !== "checklist" || paragraph.style !== style) onCommand(command); }}><Icon size={17.5} /></button>)}
      <button type="button" title={t("减少缩进", "Decrease Indent") + " (" + shortcutLabel("[") + ")"} aria-label={t("减少缩进", "Decrease Indent")}
        onClick={() => onCommand("outdent")}><IndentDecrease size={17.5} /></button>
      <button type="button" title={t("增加缩进", "Increase Indent") + " (" + shortcutLabel("]") + ")"} aria-label={t("增加缩进", "Increase Indent")}
        onClick={() => onCommand("indent")}><IndentIncrease size={17.5} /></button>
    </div>
    <span className="ax-format-sep" aria-hidden="true" />
    <div className="ax-format-group ax-format-swatches" role="group" aria-label={t("文字颜色", "Text Color")}>
      <button type="button" className="ax-format-swatch ax-format-default-color" title={t("默认（重置）", "Default (Reset)")}
        aria-label={t("默认（重置）", "Default (Reset)")} aria-pressed={!color} onClick={() => onCommand("textColor", null)}>A</button>
      {TEXT_COLORS.map(([name, label, value, , english]) => <button type="button" key={name} className="ax-format-swatch" title={t(label, english)}
        aria-label={t(label, english)} style={{ background: "var(--ax-editor-color-" + name + "," + value + ")" }} aria-pressed={color === value}
        onClick={() => { if (color !== value) recordColorUsage("textColor", value, english); onCommand("textColor", color === value ? null : value); }} />)}
      <button ref={customColorBtnRef} type="button" className="ax-format-palette" title={t("自定义文字颜色…", "Custom Text Color…")}
        aria-label={t("自定义文字颜色", "Custom Text Color")} aria-haspopup="dialog" aria-expanded={!!pickerAnchor}
        onClick={event => {
          const rect = event.currentTarget.getBoundingClientRect();
          setPickerAnchor(open => open ? null : { x: Math.max(8, Math.min(rect.left - 190, window.innerWidth - 248)), y: rect.bottom + 8 });
        }}><Palette size={17} /></button>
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
    </div>
    <span className="ax-format-sep" aria-hidden="true" />
    <div className="ax-format-group ax-format-swatches ax-format-highlights" role="group" aria-label={t("高亮", "Highlight")}>
      {Object.entries(HIGHLIGHTS).map(([name, value]) => <button type="button" key={name} className="ax-format-swatch" title={t("高亮", "Highlight") + " · " + highlightNames[name]}
        aria-label={highlightNames[name]} style={{ background: value }} aria-pressed={marks.highlight === name}
        onClick={() => onCommand("highlight", marks.highlight === name ? null : name)} />)}
      <button type="button" className="ax-format-eraser" title={t("清除格式", "Clear Formatting")} aria-label={t("清除格式", "Clear Formatting")}
        onClick={() => onCommand("clearFormatting")}><Eraser size={17} /></button>
    </div>
  </div>;
}