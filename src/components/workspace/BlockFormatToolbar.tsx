import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { Editor } from '@tiptap/core';
import {
  CodeXml, Eraser, Highlighter, Image as ImageIcon, IndentDecrease, IndentIncrease, List, ListChecks, ListOrdered,
  Network, Palette, Plus, Quote, Redo2, Shapes, Undo2, Workflow,
} from 'lucide-react';
import { SmartColorStrip } from '../common/InlineFormatColorMenu';
import type { SmartColorPaletteKind } from '../common/smartColorPalette';
import { recordColorUsage } from '../common/smartColorPalette';
import { UniversalColorPicker } from '../common/UniversalColorPicker';
import type { BlockType, PageBlock } from './domain';
import type { DiagramEmbedKind } from './BlockEmbeds';
import { MenuRow, Popover, t } from './ui';

interface BlockFormatToolbarProps {
  block: PageBlock | null;
  editor: Editor | null;
  readOnly: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  canConvert: boolean;
  onConvert: (type: BlockType) => void;
  onInsert: (kind: DiagramEmbedKind | 'image') => void;
  onIndent: (delta: number) => void;
  onUndo: () => void;
  onRedo: () => void;
}

const styles: [BlockType, string, string, string, string][] = [
  ['heading1', 'H1', '一级', 'title', t('一级标题', 'Heading 1')],
  ['heading2', 'H2', '二级', 'heading', t('二级标题', 'Heading 2')],
  ['heading3', 'H3', '三级', 'subheading', t('三级标题', 'Heading 3')],
  ['heading4', 'H4', '四级', 'heading4', t('四级标题', 'Heading 4')],
  ['heading5', 'H5', '五级', 'heading5', t('五级标题', 'Heading 5')],
  ['heading6', 'H6', '六级', 'heading6', t('六级标题', 'Heading 6')],
  ['paragraph', t('正文', 'Text'), t('正文', 'Text'), 'body', t('正文', 'Text')],
];

const lists: [BlockType, typeof List, string, string][] = [
  ['bulletList', List, t('项目符号', 'Bulleted'), t('项目符号列表', 'Bulleted List')],
  ['todo', ListChecks, t('清单', 'Checklist'), t('清单', 'Checklist')],
  ['numberedList', ListOrdered, t('编号', 'Numbered'), t('编号列表', 'Numbered List')],
  ['quote', Quote, t('引用', 'Quote'), t('引用块', 'Block Quote')],
];

function RibbonButton({ label, title, pressed, disabled, dataFormat, glyph, onClick, children }: {
  label: string; title: string; pressed?: boolean; disabled: boolean; dataFormat?: string; glyph?: string; onClick: () => void; children?: ReactNode;
}) {
  return <button type="button" className="ax-format-item" title={title} aria-label={title}
    aria-pressed={pressed} disabled={disabled} data-format={dataFormat} onClick={onClick}>
    <span className="ax-format-glyph" aria-hidden="true">{glyph ?? children}</span>
    <span className="ax-format-label" aria-hidden="true">{label}</span>
  </button>;
}

function targetRange(editor: Editor) {
  const { from, to, empty } = editor.state.selection;
  if (!empty) return { from, to };
  const size = editor.state.doc.content.size;
  return size > 2 ? { from: 1, to: size - 1 } : null;
}

/** Always-visible block page formatting bar, placed under the page action bar. */
export function BlockFormatToolbar({
  block, editor, readOnly, canUndo = true, canRedo = true, canConvert, onConvert, onInsert, onIndent, onUndo, onRedo,
}: BlockFormatToolbarProps) {
  const [, refresh] = useState(0);
  const [picker, setPicker] = useState<{
    kind: SmartColorPaletteKind;
    origin: { x: number; y: number };
    initialHex: string | null;
    from: number;
    to: number;
  } | null>(null);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const listener = () => refresh(value => value + 1);
    editor.on('transaction', listener);
    return () => {
      if (!editor.isDestroyed) editor.off('transaction', listener);
    };
  }, [editor]);

  const usable = editor && !editor.isDestroyed ? editor : null;
  const activeTextColor = (usable?.getAttributes('textStyle')?.color as string | undefined) ?? null;
  const activeHighlight = (usable?.getAttributes('highlight')?.color as string | undefined) ?? null;

  const applyTextColor = (hex: string | null, range?: { from: number; to: number }, focus = true) => {
    if (!usable || readOnly) return;
    const target = range ?? targetRange(usable);
    if (!target) return;
    const chain = (focus ? usable.chain().focus() : usable.chain()).setTextSelection(target);
    if (hex) chain.setColor(hex).run();
    else chain.unsetColor().run();
  };

  const applyHighlight = (hex: string | null, range?: { from: number; to: number }, focus = true) => {
    if (!usable || readOnly) return;
    const target = range ?? targetRange(usable);
    if (!target) return;
    const chain = (focus ? usable.chain().focus() : usable.chain()).setTextSelection(target);
    if (hex) chain.setHighlight({ color: hex }).run();
    else chain.unsetHighlight().run();
  };

  const inlineDisabled = !usable || readOnly;

  return <>
    <div className="ax-format-toolbar ax-block-format-toolbar" role="toolbar" aria-label={t('文本格式', 'Text Formatting')}
      onMouseDown={event => {
        if (event.target instanceof Element && event.target.closest('button')) event.preventDefault();
      }}>
      <div className="ax-format-group">
        <RibbonButton label={t('撤销', 'Undo')} title={t('撤销', 'Undo')} disabled={readOnly || !canUndo} onClick={onUndo}><Undo2 size={17} /></RibbonButton>
        <RibbonButton label={t('重做', 'Redo')} title={t('重做', 'Redo')} disabled={readOnly || !canRedo} onClick={onRedo}><Redo2 size={17} /></RibbonButton>
      </div>
      <span className="ax-format-sep" aria-hidden="true" />
      <div className="ax-format-group ax-format-styles">
        {styles.map(([type, glyph, caption, dataStyle, title]) => <button type="button" key={type}
          className="ax-format-item ax-format-style" data-style={dataStyle} title={title} aria-label={title}
          disabled={readOnly || !canConvert} aria-pressed={block?.type === type}
          onClick={() => { if (block?.type !== type) onConvert(type); }}>
          <span className="ax-format-glyph" aria-hidden="true">{glyph}</span>
          <span className="ax-format-label" aria-hidden="true">{caption}</span>
        </button>)}
      </div>
      <span className="ax-format-sep" aria-hidden="true" />
      <div className="ax-format-group">
        {([
          ['bold', 'B', t('粗体', 'Bold')],
          ['italic', 'I', t('斜体', 'Italic')],
          ['underline', 'U', t('下划线', 'Underline')],
          ['strike', 'S', t('删除线', 'Strike')],
        ] as const).map(([mark, letter, label]) => <RibbonButton key={mark} dataFormat={mark} glyph={letter}
          label={label} title={label} disabled={inlineDisabled} pressed={!!usable?.isActive(mark)}
          onClick={() => { if (usable && !readOnly) usable.chain().focus().toggleMark(mark).run(); }} />)}
        <RibbonButton label={t('行内代码', 'Code')} title={t('行内代码', 'Inline Code')} disabled={inlineDisabled}
          pressed={!!usable?.isActive('code')}
          onClick={() => { if (usable && !readOnly) usable.chain().focus().toggleCode().run(); }}><CodeXml size={16} /></RibbonButton>
      </div>
      <span className="ax-format-sep" aria-hidden="true" />
      <div className="ax-format-group">
        {lists.map(([type, Icon, caption, label]) => <RibbonButton key={type} label={caption} title={label}
          disabled={readOnly || !canConvert} pressed={block?.type === type}
          onClick={() => { if (block?.type !== type) onConvert(type); }}><Icon size={16} /></RibbonButton>)}
        <RibbonButton label={t('减少缩进', 'Outdent')} title={t('减少缩进', 'Decrease Indent')} disabled={readOnly || !canConvert}
          onClick={() => onIndent(-1)}><IndentDecrease size={16} /></RibbonButton>
        <RibbonButton label={t('增加缩进', 'Indent')} title={t('增加缩进', 'Increase Indent')} disabled={readOnly || !canConvert}
          onClick={() => onIndent(1)}><IndentIncrease size={16} /></RibbonButton>
      </div>
      <span className="ax-format-sep" aria-hidden="true" />
      <div className="ax-format-group">
        <Popover className="ax-format-item" disabled={readOnly} title={t('插入', 'Insert')} width={270}
          label={<><span className="ax-format-glyph" aria-hidden="true"><Plus size={18} /></span><span className="ax-format-label" aria-hidden="true">{t('插入', 'Insert')}</span></>}>
          {close => <><div className="ax-menu-heading">{t('绘图', 'Diagrams')}</div>
            <MenuRow icon={Network} onClick={() => { onInsert('mindMapEmbed'); close(); }}>{t('思维导图', 'Mind Map')}</MenuRow>
            <MenuRow icon={Workflow} onClick={() => { onInsert('flowchartEmbed'); close(); }}>{t('流程图', 'Flowchart')}</MenuRow>
            <MenuRow icon={Shapes} onClick={() => { onInsert('canvasEmbed'); close(); }}>{t('画板', 'Canvas')}</MenuRow>
            <div className="ax-menu-divider" />
            <MenuRow icon={ImageIcon} onClick={() => { onInsert('image'); close(); }}>{t('图片…', 'Image…')}</MenuRow></>}
        </Popover>
      </div>
      <span className="ax-format-sep" aria-hidden="true" />
      <div className="ax-format-group">
        <Popover className="ax-format-item" title={t('文字颜色', 'Text Color')} width={290}
          label={<><span className="ax-format-glyph" aria-hidden="true"><Palette size={16} /></span><span className="ax-format-label" aria-hidden="true">{t('文字颜色', 'Color')}</span></>}>
          {close => <div className="ax-block-color-popover">
            <SmartColorStrip title={t('文字颜色', 'Text Color')} kind="textColor" activeHex={activeTextColor}
              onPickColor={hex => { applyTextColor(hex); close(); }}
              onOpenUniversalPicker={origin => {
                const range = usable ? targetRange(usable) : null;
                close();
                if (range) setPicker({ kind: 'textColor', origin, initialHex: activeTextColor, ...range });
              }} />
          </div>}
        </Popover>
        <Popover className="ax-format-item" title={t('高亮颜色', 'Highlight Color')} width={290}
          label={<><span className="ax-format-glyph" aria-hidden="true"><Highlighter size={16} /></span><span className="ax-format-label" aria-hidden="true">{t('高亮', 'Highlight')}</span></>}>
          {close => <div className="ax-block-color-popover">
            <SmartColorStrip title={t('高亮', 'Highlight')} kind="highlight" activeHex={activeHighlight}
              onPickColor={hex => { applyHighlight(hex); close(); }}
              onOpenUniversalPicker={origin => {
                const range = usable ? targetRange(usable) : null;
                close();
                if (range) setPicker({ kind: 'highlight', origin, initialHex: activeHighlight, ...range });
              }} />
          </div>}
        </Popover>
        <RibbonButton label={t('清除格式', 'Clear')} title={t('清除格式', 'Clear Formatting')} disabled={inlineDisabled}
          onClick={() => { if (usable && !readOnly) usable.chain().focus().unsetAllMarks().run(); }}><Eraser size={16} /></RibbonButton>
      </div>
    </div>
    {picker && usable && !readOnly && <UniversalColorPicker
      anchor={picker.origin}
      initialHex={picker.initialHex}
      kind={picker.kind}
      title={picker.kind === 'textColor' ? t('自定义文字颜色', 'Custom Text Color') : t('自定义高亮颜色', 'Custom Highlight Color')}
      onChange={hex => {
        if (usable.isDestroyed) return;
        const range = { from: Math.min(picker.from, usable.state.doc.content.size), to: Math.min(picker.to, usable.state.doc.content.size) };
        if (picker.kind === 'textColor') applyTextColor(hex, range, false);
        else applyHighlight(hex, range, false);
      }}
      onCommit={hex => {
        if (usable.isDestroyed) return;
        recordColorUsage(picker.kind, hex);
        const range = { from: Math.min(picker.from, usable.state.doc.content.size), to: Math.min(picker.to, usable.state.doc.content.size) };
        if (picker.kind === 'textColor') applyTextColor(hex, range);
        else applyHighlight(hex, range);
      }}
      onReset={() => {
        if (usable.isDestroyed) return;
        const range = { from: Math.min(picker.from, usable.state.doc.content.size), to: Math.min(picker.to, usable.state.doc.content.size) };
        if (picker.kind === 'textColor') applyTextColor(null, range);
        else applyHighlight(null, range);
      }}
      onClose={() => setPicker(null)}
    />}
  </>;
}