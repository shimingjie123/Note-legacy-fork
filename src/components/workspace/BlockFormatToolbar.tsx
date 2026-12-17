import { useEffect, useState } from 'react';
import type { Editor } from '@tiptap/core';
import {
  CodeXml, Eraser, Highlighter, IndentDecrease, IndentIncrease, List, ListChecks, ListOrdered,
  Palette, Quote, Redo2, Undo2,
} from 'lucide-react';
import { SmartColorStrip } from '../common/InlineFormatColorMenu';
import type { SmartColorPaletteKind } from '../common/smartColorPalette';
import { recordColorUsage } from '../common/smartColorPalette';
import { UniversalColorPicker } from '../common/UniversalColorPicker';
import type { BlockType, PageBlock } from './domain';
import { Popover, t } from './ui';

interface BlockFormatToolbarProps {
  block: PageBlock | null;
  editor: Editor | null;
  readOnly: boolean;
  canConvert: boolean;
  onConvert: (type: BlockType) => void;
  onIndent: (delta: number) => void;
  onUndo: () => void;
  onRedo: () => void;
}

const styles: [BlockType, string, string, string][] = [
  ['heading1', 'H1', 'title', t('一级标题', 'Heading 1')],
  ['heading2', 'H2', 'heading', t('二级标题', 'Heading 2')],
  ['heading3', 'H3', 'subheading', t('三级标题', 'Heading 3')],
  ['heading4', 'H4', 'heading4', t('四级标题', 'Heading 4')],
  ['heading5', 'H5', 'heading5', t('五级标题', 'Heading 5')],
  ['heading6', 'H6', 'heading6', t('六级标题', 'Heading 6')],
  ['paragraph', t('正文', 'Text'), 'body', t('正文', 'Text')],
];

const lists: [BlockType, typeof List, string][] = [
  ['bulletList', List, t('项目符号列表', 'Bulleted List')],
  ['todo', ListChecks, t('清单', 'Checklist')],
  ['numberedList', ListOrdered, t('编号列表', 'Numbered List')],
  ['quote', Quote, t('引用块', 'Block Quote')],
];

function targetRange(editor: Editor) {
  const { from, to, empty } = editor.state.selection;
  if (!empty) return { from, to };
  const size = editor.state.doc.content.size;
  return size > 2 ? { from: 1, to: size - 1 } : null;
}

/** Always-visible block page formatting bar, placed under the page action bar. */
export function BlockFormatToolbar({
  block, editor, readOnly, canConvert, onConvert, onIndent, onUndo, onRedo,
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
        <button type="button" title={t('撤销', 'Undo')} aria-label={t('撤销', 'Undo')}
          disabled={readOnly} onClick={onUndo}><Undo2 size={18} /></button>
        <button type="button" title={t('重做', 'Redo')} aria-label={t('重做', 'Redo')}
          disabled={readOnly} onClick={onRedo}><Redo2 size={18} /></button>
      </div>
      <span className="ax-format-sep" aria-hidden="true" />
      <div className="ax-format-group ax-format-styles">
        {styles.map(([type, label, dataStyle, title]) => <button type="button" key={type}
          className="ax-format-style" data-style={dataStyle} title={title} aria-label={title}
          disabled={readOnly || !canConvert} aria-pressed={block?.type === type}
          onClick={() => { if (block?.type !== type) onConvert(type); }}>{label}</button>)}
      </div>
      <span className="ax-format-sep" aria-hidden="true" />
      <div className="ax-format-group">
        {([
          ['bold', 'B', t('粗体', 'Bold')],
          ['italic', 'I', t('斜体', 'Italic')],
          ['underline', 'U', t('下划线', 'Underline')],
          ['strike', 'S', t('删除线', 'Strikethrough')],
        ] as const).map(([mark, letter, label]) => <button type="button" key={mark} data-format={mark}
          title={label} aria-label={label} disabled={inlineDisabled} aria-pressed={!!usable?.isActive(mark)}
          onClick={() => { if (usable && !readOnly) usable.chain().focus().toggleMark(mark).run(); }}>{letter}</button>)}
        <button type="button" title={t('行内代码', 'Inline Code')} aria-label={t('行内代码', 'Inline Code')}
          disabled={inlineDisabled} aria-pressed={!!usable?.isActive('code')}
          onClick={() => { if (usable && !readOnly) usable.chain().focus().toggleCode().run(); }}><CodeXml size={17} /></button>
      </div>
      <span className="ax-format-sep" aria-hidden="true" />
      <div className="ax-format-group">
        {lists.map(([type, Icon, label]) => <button type="button" key={type} title={label} aria-label={label}
          disabled={readOnly || !canConvert} aria-pressed={block?.type === type}
          onClick={() => { if (block?.type !== type) onConvert(type); }}><Icon size={17.5} /></button>)}
        <button type="button" title={t('减少缩进', 'Decrease Indent')} aria-label={t('减少缩进', 'Decrease Indent')}
          disabled={readOnly || !canConvert} onClick={() => onIndent(-1)}><IndentDecrease size={17.5} /></button>
        <button type="button" title={t('增加缩进', 'Increase Indent')} aria-label={t('增加缩进', 'Increase Indent')}
          disabled={readOnly || !canConvert} onClick={() => onIndent(1)}><IndentIncrease size={17.5} /></button>
      </div>
      <span className="ax-format-sep" aria-hidden="true" />
      <div className="ax-format-group">
        <Popover title={t('文字颜色', 'Text Color')} label={<Palette size={17} />} width={290}>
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
        <Popover title={t('高亮颜色', 'Highlight Color')} label={<Highlighter size={17} />} width={290}>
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
        <button type="button" title={t('清除格式', 'Clear Formatting')} aria-label={t('清除格式', 'Clear Formatting')}
          disabled={inlineDisabled} onClick={() => { if (usable && !readOnly) usable.chain().focus().unsetAllMarks().run(); }}>
          <Eraser size={17} />
        </button>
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