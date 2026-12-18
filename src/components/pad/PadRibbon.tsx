import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { registerWorkspaceFlush } from '../../store';
import {
  AlignCenter, AlignLeft, AlignRight, Baseline, Bold, BringToFront, ChevronDown, ChevronUp, Code2, Copy, CornerDownRight,
  Download, FilePlus2, FileText, Flame, Grid2X2, Hand, ImagePlus, Italic, Layers, Link2, Minus, MousePointer2, PaintBucket, PanelLeft,
  PanelRight, Pencil, Play, Plus, Redo2, Scissors, SendToBack, Spline, SquarePlus, Trash2, Underline, Undo2,
  Upload, WandSparkles, Clipboard, MoveUpRight,
} from 'lucide-react';
import { EllipsisSymbol } from '../sidebar/ui';
import { usePersistedFlag } from '../common/usePersistedFlag';
import { useHorizontalWheel } from '../common/useHorizontalWheel';
import { PadMenu, PadMenuDivider, PadMenuItem } from './PadMenu';
import { PAD_STENCIL_GROUPS, StencilGlyph } from './PadStencil';
import { recordRecentPadShape } from './padRecentShapes';
import { PadViewControls } from './PadViewControls';
import type { PadController, PadState } from './PadController';
import { isPadUnavailable, isPrivateNote } from './types';
import type { DrawioMethod, PadNoteSummary, PadPage, Translate } from './types';
import './pad-ribbon.css';

type RibbonTab = 'home' | 'insert' | 'shapes' | 'page' | 'export';

const FONT_FAMILIES: Array<{ value: string; zh: string }> = [
  { value: 'Microsoft YaHei', zh: '微软雅黑' },
  { value: 'PingFang SC', zh: '苹方' },
  { value: 'SimSun', zh: '宋体' },
  { value: 'KaiTi', zh: '楷体' },
  { value: 'Segoe UI', zh: 'Segoe UI' },
  { value: 'Arial', zh: 'Arial' },
];
const FONT_SIZES = [10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32, 40];
const SWATCHES: Array<{ value: string; zh: string }> = [
  { value: '#1E293B', zh: '墨黑' }, { value: '#64748B', zh: '石板灰' }, { value: '#94A3B8', zh: '浅灰' }, { value: '#FFFFFF', zh: '纯白' },
  { value: '#2563EB', zh: '晴蓝' }, { value: '#0D9488', zh: '青碧' }, { value: '#059669', zh: '翠绿' }, { value: '#D97706', zh: '琥珀' },
  { value: '#E11D48', zh: '绯红' }, { value: '#7C3AED', zh: '鸢紫' }, { value: '#DB2777', zh: '玫红' },
  { value: '#EFF6FF', zh: '浅蓝' }, { value: '#ECFDF5', zh: '浅绿' }, { value: '#FFFBEB', zh: '浅黄' }, { value: '#FFF1F2', zh: '浅红' },
  { value: '#F5F3FF', zh: '浅紫' }, { value: '#F1F5F9', zh: '浅灰蓝' }, { value: '#FEF3C7', zh: '浅琥珀' },
  { value: 'none', zh: '无颜色' },
];
const STROKE_WIDTHS = [0.8, 1.2, 1.6, 2, 2.8, 4];
const DASH_STYLES: Array<{ value: string; zh: string }> = [
  { value: 'solid', zh: '实线' }, { value: 'dashed', zh: '虚线' }, { value: 'dotted', zh: '点线' },
];
const ROUTINGS: Array<{ value: string; zh: string }> = [
  { value: 'orthogonal', zh: '正交折线' }, { value: 'curved', zh: '曲线' }, { value: 'straight', zh: '直线' },
];
const ARROWS: Array<{ value: string; zh: string }> = [
  { value: 'none', zh: '无箭头' }, { value: 'classic', zh: '经典箭头' }, { value: 'block', zh: '实心箭头' },
  { value: 'open', zh: '空心箭头' }, { value: 'oval', zh: '圆点' }, { value: 'diamond', zh: '菱形' },
];
const ALIGNMENTS: Array<{ value: string; zh: string; en: string; icon: ReactNode }> = [
  { value: 'left', zh: '左对齐', en: 'Align Left', icon: <AlignLeft size={17} /> },
  { value: 'center', zh: '居中', en: 'Center', icon: <AlignCenter size={17} /> },
  { value: 'right', zh: '右对齐', en: 'Align Right', icon: <AlignRight size={17} /> },
];

interface PadRibbonProps {
  controller: PadController;
  state: PadState;
  t: Translate;
  shortcut: string;
  codeVisible: boolean;
  noteVisible: boolean;
  heatmap: boolean;
  walkthrough: boolean;
  shapeDockOpen: boolean;
  onToggleShapeDock: () => void;
  onTemplates: () => void;
  onRenamePage: (page: PadPage) => void;
  onDeletePage: (page: PadPage) => void;
  onRename: () => void;
  onCreate: () => void;
  onImport: () => void;
  onCode: () => void;
  onNote: () => void;
  onHeatmap: () => void;
  onWalkthrough: () => void;
  onSynthesize: () => void;
  note?: PadNoteSummary;
  detached?: boolean;
  onOpenNote: () => void;
  onBindNote: () => void;
  onNewNote: () => void;
  onProjectNote: () => void;
  onExpandOutline: () => void;
  run: (method: DrawioMethod, args?: unknown[]) => void;
}

function RibbonButton({ icon, label, title, onClick, disabled, active }: {
  icon: ReactNode; label: ReactNode; title: string; onClick?: () => void; disabled?: boolean; active?: boolean;
}) {
  return <button type="button" className={'pad-rb-btn' + (active ? ' is-active' : '')} title={title} aria-label={title}
    aria-pressed={active === undefined ? undefined : active} disabled={disabled} onClick={onClick}>
    <span className="pad-rb-icon" aria-hidden="true">{icon}</span>
    <span className="pad-rb-label">{label}</span>
  </button>;
}

function RibbonMenu({ icon, label, title, children, disabled, width = 170, popover = false, active }: {
  icon: ReactNode; label: ReactNode; title: string; children: (close: () => void) => ReactNode;
  disabled?: boolean; width?: number; popover?: boolean; active?: boolean;
}) {
  return <PadMenu title={title} label={<><span className="pad-rb-icon" aria-hidden="true">{icon}</span><span className="pad-rb-label">{label}</span></>}
    className={'pad-rb-menu-trigger' + (active ? ' is-active' : '')} disabled={disabled} width={width} maxHeight={360} mode={popover ? 'popover' : 'menu'}>
    {children}
  </PadMenu>;
}

function RibbonGroup({ caption, children }: { caption: string; children: ReactNode }) {
  return <div className="pad-rb-group" role="group" aria-label={caption}>
    <div className="pad-rb-group-items">{children}</div>
    <span className="pad-rb-group-caption">{caption}</span>
  </div>;
}

async function readPadImage(file: File): Promise<{ dataUrl: string; width: number; height: number }> {
  if (!file.type.startsWith('image/')) throw new Error('not an image');
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('decode failed'));
      el.src = url;
    });
    const naturalW = image.naturalWidth || image.width;
    const naturalH = image.naturalHeight || image.height;
    const scale = Math.min(1, 1100 / Math.max(1, naturalW, naturalH));
    const w = Math.max(1, Math.round(naturalW * scale));
    const h = Math.max(1, Math.round(naturalH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas unavailable');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, w, h);
    context.drawImage(image, 0, 0, w, h);
    const sourceIsPng = file.type === 'image/png';
    const dataUrl = sourceIsPng && file.size <= 260 * 1024 && scale === 1 ? await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error ?? new Error('read failed'));
      reader.readAsDataURL(file);
    }) : canvas.toDataURL('image/jpeg', 0.88);
    return { dataUrl, width: w, height: h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function PadLinkForm({ t, run, close }: { t: Translate; run: (method: DrawioMethod, args?: unknown[]) => void; close: () => void }) {
  const [value, setValue] = useState('');
  const apply = (next: string) => {
    const trimmed = next.trim();
    if (!trimmed) return;
    const url = /^(https?:\/\/|mailto:|tel:)/i.test(trimmed) ? trimmed : `https://${trimmed}`;
    run('setSelectionLink', [url]);
    close();
  };
  return <div className="pad-rb-link-form">
    <label htmlFor="pad-ribbon-link-input">{t('链接地址', 'Link URL')}</label>
    <input id="pad-ribbon-link-input" autoFocus type="text" inputMode="url" value={value} placeholder="https://example.com"
      onChange={event => setValue(event.target.value)}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === 'Enter') { event.preventDefault(); apply(value); }
      }} />
    <small>{t('选中形状后应用；未选中时会插入一个可点击的链接文本。', 'Applies to the selected shape, or inserts a clickable link label when nothing is selected.')}</small>
    <div className="pad-rb-link-actions">
      <button type="button" className="pad-rb-text-btn" onClick={() => { run('setSelectionLink', ['']); close(); }}>{t('移除链接', 'Remove Link')}</button>
      <button type="button" className="pad-rb-text-btn is-primary" disabled={!value.trim()} onClick={() => apply(value)}>{t('应用', 'Apply')}</button>
    </div>
  </div>;
}

export function PadRibbon(props: PadRibbonProps) {
  const {
    controller, state, t, shortcut, codeVisible, noteVisible, heatmap, walkthrough, shapeDockOpen,
    onToggleShapeDock, onTemplates, onRenamePage, onDeletePage, onRename, onCreate, onImport, onCode,
    onNote, onHeatmap, onWalkthrough, onSynthesize,
    note, detached, onOpenNote, onBindNote, onNewNote, onProjectNote, onExpandOutline, run,
  } = props;
  const diagram = state.diagram;
  const unavailable = isPadUnavailable(diagram) || state.privacyPending;
  const disabled = unavailable || !state.visualReady || state.loading;
  const selection = state.selection;
  const hasSelection = selection.selectionCount > 0 && !disabled;
  const [tab, setTab] = useState<RibbonTab>('home');
  const [ribbonCollapsed, setRibbonCollapsed] = usePersistedFlag('note.ui.padRibbonCollapsed', false);
  const ribbonScrollRef = useRef<HTMLDivElement>(null);
  useHorizontalWheel(ribbonScrollRef, !ribbonCollapsed);
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const imageInputRef = useRef<HTMLInputElement>(null);
  const draft = useRef({ active: false, title: '', id: '' });
  const pendingRename = useRef<Promise<void> | null>(null);

  const commitRename = (): Promise<void> => {
    if (pendingRename.current) return pendingRename.current;
    const value = draft.current;
    if (!value.active) return Promise.resolve();
    const operation = (async () => {
      while (draft.current === value && value.active) {
        if (value.id !== controller.getSnapshot().diagram?.id) throw new Error(t('画板已切换，请重新打开后重命名。', 'The Pad changed. Reopen it before renaming.'));
        const title = value.title.trim();
        if (!title) {
          const fallback = controller.getSnapshot().diagram?.title ?? '';
          value.title = fallback;
          value.active = false;
          setTitleDraft(fallback);
          setRenaming(false);
          return;
        }
        if (title !== controller.getSnapshot().diagram?.title) await controller.update({ title });
        if (draft.current !== value || !value.active) return;
        if (value.title.trim() === title) { value.active = false; setRenaming(false); }
      }
    })();
    const pending: Promise<void> = operation.finally(() => { if (pendingRename.current === pending) pendingRename.current = null; });
    pendingRename.current = pending;
    return pending;
  };
  const commitRef = useRef(commitRename);
  commitRef.current = commitRename;
  useEffect(() => {
    const unregister = registerWorkspaceFlush(() => {
      if (!pendingRename.current && !draft.current.active) return;
      return commitRef.current();
    }, { priority: 100 });
    const replaced = () => { draft.current.active = false; pendingRename.current = null; setRenaming(false); setTitleDraft(''); };
    window.addEventListener('note:store-replaced', replaced);
    return () => { unregister(); window.removeEventListener('note:store-replaced', replaced); draft.current.active = false; };
  }, []);
  useEffect(() => {
    if (draft.current.active && draft.current.id !== (diagram?.id ?? '')) {
      draft.current.active = false;
      setRenaming(false);
    }
  }, [diagram?.id]);
  const startRename = () => {
    if (!diagram || unavailable) return;
    draft.current = { active: true, title: diagram.title, id: diagram.id };
    setTitleDraft(diagram.title);
    setRenaming(true);
  };

  const currentPage = state.pages.find(page => page.id === state.pageId);
  const shape = (kind: string) => {
    run('insertQuickShape', [kind, {}]);
    if (kind !== 'smartEdge') recordRecentPadShape(kind);
  };
  const patch = (value: Record<string, unknown>) => run('updateSelectionStyle', [value]);
  const command = (name: string) => run('performCommand', [name]);
  const pickImage = () => {
    const input = imageInputRef.current;
    if (!input) return;
    input.value = '';
    input.click();
  };
  const insertChosenImage = async (file: File | undefined) => {
    if (!file) return;
    try {
      const image = await readPadImage(file);
      run('insertImage', [image.dataUrl, { width: image.width, height: image.height }]);
    } catch {
      // Unsupported or unreadable image: keep the canvas untouched.
    }
  };
  const palette = (icon: ReactNode, label: string, title: string, apply: (color: string) => void) => (
    <RibbonMenu icon={icon} label={label} title={title} disabled={!hasSelection} width={214} popover>
      {(close) => <div className="pad-rb-swatches" role="group" aria-label={title}>
        {SWATCHES.map(swatch => <button key={swatch.value} type="button" title={swatch.zh} aria-label={swatch.zh}
          className="pad-rb-swatch" data-none={swatch.value === 'none' || undefined}
          style={{ '--pad-rb-swatch': swatch.value === 'none' ? 'transparent' : swatch.value } as CSSProperties}
          onClick={() => { apply(swatch.value); close(); }} />)}
      </div>}
    </RibbonMenu>
  );
  const tabs: Array<{ key: RibbonTab; zh: string; en: string }> = [
    { key: 'home', zh: '开始', en: 'Home' },
    { key: 'insert', zh: '插入', en: 'Insert' },
    { key: 'shapes', zh: '图形', en: 'Shapes' },
    { key: 'page', zh: '页面', en: 'Page' },
    { key: 'export', zh: '导出', en: 'Export' },
  ];
  const align = selection.textAlign ?? 'center';
  const dashStyle = selection.dashStyle ?? (selection.isDashed ? 'dashed' : 'solid');
  const routing = selection.edgeRouting ?? 'orthogonal';
  const fontFamily = selection.fontFamily ?? 'Microsoft YaHei';
  const fontSize = selection.fontSize ?? 13;
  const canvasMode = diagram?.padKind === 'artboard';
  const docLabel = (zhCanvas: string, enCanvas: string, zhFlow: string, enFlow: string) => t(canvasMode ? zhCanvas : zhFlow, canvasMode ? enCanvas : enFlow);

  return <header className="pad-workspace-header pad-wps-header">
    <div className="pad-wps-title-row">
      <div className="pad-wps-title-group">
        {renaming ? <input className="pad-header-title-input" autoFocus aria-label={docLabel('画板名称', 'Artboard title', '节点流图名称', 'Node Flow title')} value={titleDraft} onFocus={(event) => event.target.select()}
          onChange={(event) => { draft.current.title = event.target.value; setTitleDraft(event.target.value); }}
          onBlur={() => { void commitRename().catch(controller.report); }}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === 'Enter') { event.preventDefault(); void commitRename().catch(controller.report); }
            else if (event.key === 'Escape') { event.preventDefault(); draft.current.active = false; setRenaming(false); }
          }} />
          : <h2 title={diagram?.title} onDoubleClick={startRename}>{diagram?.title || docLabel('画板', 'Artboard', '流程图', 'Flowchart')}</h2>}
        {state.saving && <span className="pad-saving" role="status">{t('保存中…', 'Saving…')}</span>}
      </div>
      <div className="pad-wps-tabs" role="tablist" aria-label={docLabel('画板功能区', 'Artboard Ribbon', '流程图功能区', 'Flowchart Ribbon')}>
        {tabs.map(item => <button key={item.key} type="button" role="tab" aria-selected={tab === item.key}
          className={'pad-wps-tab' + (tab === item.key ? ' is-active' : '')}
          onClick={() => { setTab(item.key); if (ribbonCollapsed) setRibbonCollapsed(false); }}
          onDoubleClick={() => setRibbonCollapsed(!ribbonCollapsed)}>{t(item.zh, item.en)}</button>)}
      </div>
      <div className="pad-wps-side">
        {ribbonCollapsed && <button type="button" className="ax-toolbar-collapse pad-wps-collapse" aria-expanded={false}
          title={t('展开功能区工具栏', 'Expand Ribbon')}
          aria-label={t('展开功能区工具栏', 'Expand Ribbon')}
          onClick={() => setRibbonCollapsed(false)}>
          <ChevronDown size={15} strokeWidth={2} aria-hidden="true" />
          <span>{t('展开', 'Expand')}</span>
        </button>}
        <PadViewControls zoom={state.zoom} pages={state.pages} pageId={state.pageId} disabled={disabled} t={t} run={run}
          onRenamePage={onRenamePage} onDeletePage={onDeletePage} />
        <button type="button" className={`pad-wps-side-btn pad-wps-shapes-btn ${shapeDockOpen ? 'is-active' : ''}`} disabled={!diagram || unavailable}
          title={shapeDockOpen ? t('隐藏图形库侧栏（拖动侧栏右边缘可调宽）', 'Hide shape library (drag its edge to resize)') : t('显示图形库侧栏 / 我的组件', 'Show shape library / My Components')}
          aria-pressed={shapeDockOpen} onClick={onToggleShapeDock}><PanelLeft size={14} strokeWidth={1.75} /><span>{t('图形库', 'Shapes')}</span></button>
        <button type="button" className={`pad-wps-side-btn ${noteVisible ? 'is-active' : ''}`} disabled={!diagram || unavailable}
          title={t('笔记分屏', 'Split Note Pane')} aria-pressed={noteVisible} onClick={onNote}><PanelRight size={14} strokeWidth={1.75} /><span>{t('笔记分屏', 'Notes')}</span></button>
        <button type="button" className={`pad-wps-side-btn ${codeVisible ? 'is-active' : ''}`} disabled={!diagram || unavailable}
          title={t('画布代码 (DSL)', 'Canvas Code (DSL)')} aria-pressed={codeVisible} onClick={onCode}><Code2 size={14} strokeWidth={1.75} /><span>{t('画布代码', 'Code')}</span></button>
        <PadMenu title={docLabel('更多画板操作', 'More Artboard Actions', '更多流程图操作', 'More Flowchart Actions')} className="pad-wps-more"
          label={<><EllipsisSymbol size={14.5} /><span>{t('更多', 'More')}</span></>}>{(close) => <>
            <PadMenuItem icon={<Plus size={14} />} onClick={() => { close(); onCreate(); }}>{docLabel('新建画板', 'New Artboard', '新建流程图', 'New Flowchart')}</PadMenuItem>
            <PadMenuItem icon={<Upload size={14} />} disabled={canvasMode} onClick={() => { close(); onImport(); }}>{t('导入流程图…', 'Import Flowchart…')}</PadMenuItem>
            <PadMenuItem icon={<Pencil size={14} />} disabled={!diagram || unavailable} onClick={() => { close(); onRename(); }}>{t('重命名…', 'Rename…')}</PadMenuItem>
            <PadMenuDivider />
            <PadMenuItem icon={<Undo2 size={14} />} shortcut={`${shortcut}Z`} disabled={disabled} onClick={() => { close(); command('undo'); }}>{t('撤销', 'Undo')}</PadMenuItem>
            <PadMenuItem icon={<Redo2 size={14} />} shortcut={shortcut === '⌘' ? '⇧⌘Z' : 'Ctrl+Shift+Z'} disabled={disabled} onClick={() => { close(); command('redo'); }}>{t('重做', 'Redo')}</PadMenuItem>
            <PadMenuDivider />
            <PadMenuItem icon={<FilePlus2 size={14} />} checked={diagram?.autoBindNewNodes ?? false} disabled={!diagram || unavailable} onClick={() => { close(); void controller.update({ autoBindNewNodes: !diagram?.autoBindNewNodes }).catch(controller.report); }}>{diagram?.autoBindNewNodes ? t('关闭自动创建笔记', 'Disable Auto-Create Notes') : t('开启自动创建笔记', 'Enable Auto-Create Notes')}</PadMenuItem>
            <PadMenuItem checked={diagram?.syncEdgesToNoteLinks ?? false} disabled={!diagram || unavailable} onClick={() => { close(); void controller.update({ syncEdgesToNoteLinks: !diagram?.syncEdgesToNoteLinks }).catch(controller.report); }}>{t('同步节点连线为笔记链接', 'Sync edges to note links')}</PadMenuItem>
            <PadMenuItem icon={<Flame size={14} />} checked={heatmap} disabled={disabled} onClick={() => { close(); onHeatmap(); }}>{heatmap ? t('隐藏节点状态', 'Hide Node Status') : t('显示节点状态', 'Show Node Status')}</PadMenuItem>
            <PadMenuItem icon={<Play size={14} />} checked={walkthrough} disabled={disabled} onClick={() => { close(); onWalkthrough(); }}>{walkthrough ? t('退出演示', 'Exit Walkthrough') : t('演示流程', 'Start Walkthrough')}</PadMenuItem>
            <PadMenuItem icon={<Grid2X2 size={14} />} checked={state.showGrid} disabled={disabled} onClick={() => { close(); run('setGridPreferences', [!state.showGrid, 10]); }}>{state.showGrid ? t('隐藏网格', 'Hide Grid') : t('显示网格', 'Show Grid')}</PadMenuItem>
            <PadMenuDivider />
            <div className="pad-menu-section">{t('导出', 'Export')}</div>
            <PadMenuItem disabled={disabled} onClick={() => { close(); command('exportDrawio'); }}>{docLabel('画板 (.drawio)…', 'Artboard (.drawio)…', '流程图 (.drawio)…', 'Flowchart (.drawio)…')}</PadMenuItem>
            <PadMenuItem disabled={disabled} onClick={() => { close(); command('exportSvg'); }}>SVG…</PadMenuItem>
            <PadMenuItem disabled={disabled} onClick={() => { close(); command('exportPdf'); }}>PDF…</PadMenuItem>
            <PadMenuItem disabled={disabled} onClick={() => { close(); run('exportRasterPng', [2, false]); }}>PNG…</PadMenuItem>
            <PadMenuItem disabled={disabled} onClick={() => { close(); onSynthesize(); }}>{t('生成综合笔记', 'Synthesize to Note')}</PadMenuItem>
            <PadMenuDivider />
            <PadMenuItem icon={<WandSparkles size={14} />} disabled={disabled} onClick={() => { close(); run('autoBindAllUnboundPrimaryVertices'); }}>{t('为未绑定形状创建笔记', 'Create Notes for Unbound Shapes')}</PadMenuItem>
          </>}</PadMenu>
      </div>
    </div>

    {!ribbonCollapsed && <div className="pad-wps-ribbon" role="tabpanel" aria-label={t(`${tabs.find(item => item.key === tab)?.zh ?? '开始'}选项卡`, 'Ribbon tools')}>
      <div className="pad-wps-ribbon-scroll" ref={ribbonScrollRef}>
      {tab === 'home' && <>
        <RibbonGroup caption={t('工具', 'Tools')}>
          <RibbonButton icon={<MousePointer2 size={17} />} label={t('选择', 'Select')} title={t('选择与移动工具 (V)', 'Select & Move Tool (V)')} active={state.tool === 'select'} disabled={disabled} onClick={() => run('setToolMode', ['select'])} />
          <RibbonButton icon={<Hand size={17} />} label={t('抓手', 'Pan')} title={t('抓手平移画布 (H / 按住空格)', 'Hand Pan Tool (H / Hold Space)')} active={state.tool === 'pan'} disabled={disabled} onClick={() => run('setToolMode', ['pan'])} />
          <RibbonButton icon={<PanelLeft size={17} />} label={t('图形库', 'Shapes')} title={t(shapeDockOpen ? '收起左侧图形库侧栏' : '打开左侧图形库侧栏（显示 / 插入图形）', shapeDockOpen ? 'Hide the shape library' : 'Open the shape library')} active={shapeDockOpen} disabled={disabled} onClick={onToggleShapeDock} />
        </RibbonGroup>
        <RibbonGroup caption={t('撤销', 'History')}>
          <RibbonButton icon={<Undo2 size={17} />} label={t('撤销', 'Undo')} title={t('撤销 (Ctrl+Z)', 'Undo (Ctrl+Z)')} disabled={disabled} onClick={() => command('undo')} />
          <RibbonButton icon={<Redo2 size={17} />} label={t('重做', 'Redo')} title={t('重做 (Ctrl+Shift+Z)', 'Redo (Ctrl+Shift+Z)')} disabled={disabled} onClick={() => command('redo')} />
        </RibbonGroup>
        <RibbonGroup caption={t('剪贴板', 'Clipboard')}>
          <RibbonButton icon={<Scissors size={17} />} label={t('剪切', 'Cut')} title={t('剪切 (Ctrl+X)', 'Cut (Ctrl+X)')} disabled={!hasSelection} onClick={() => command('cut')} />
          <RibbonButton icon={<Copy size={17} />} label={t('复制', 'Copy')} title={t('复制 (Ctrl+C)', 'Copy (Ctrl+C)')} disabled={!hasSelection} onClick={() => command('copy')} />
          <RibbonButton icon={<Clipboard size={17} />} label={t('粘贴', 'Paste')} title={t('粘贴 (Ctrl+V)', 'Paste (Ctrl+V)')} disabled={disabled} onClick={() => command('paste')} />
          <RibbonButton icon={<Trash2 size={17} />} label={t('删除', 'Delete')} title={t('删除选中内容 (Delete)', 'Delete Selection')} disabled={!hasSelection} onClick={() => command('delete')} />
        </RibbonGroup>
        <RibbonGroup caption={t('字体', 'Font')}>
          <RibbonMenu icon={<span className="pad-rb-glyph">字</span>} label={FONT_FAMILIES.find(item => item.value === fontFamily)?.zh ?? t('字体', 'Font')} title={t('字体', 'Font Family')} disabled={!hasSelection} width={168}>
            {(close) => <>{FONT_FAMILIES.map(item => <PadMenuItem key={item.value} checked={fontFamily === item.value}
              onClick={() => { close(); patch({ fontFamily: item.value }); }}>{item.zh}</PadMenuItem>)}</>}
          </RibbonMenu>
          <RibbonMenu icon={<span className="pad-rb-glyph">A</span>} label={`${fontSize}px`} title={t('字号', 'Font Size')} disabled={!hasSelection} width={120}>
            {(close) => <>{FONT_SIZES.map(size => <PadMenuItem key={size} checked={fontSize === size}
              onClick={() => { close(); patch({ fontSize: size }); }}>{size} px</PadMenuItem>)}</>}
          </RibbonMenu>
          <RibbonButton icon={<Bold size={17} />} label={t('加粗', 'Bold')} title={t('加粗', 'Bold')} active={hasSelection ? selection.isBold : undefined} disabled={!hasSelection} onClick={() => patch({ isBold: !selection.isBold })} />
          <RibbonButton icon={<Italic size={17} />} label={t('斜体', 'Italic')} title={t('斜体', 'Italic')} active={hasSelection ? selection.isItalic : undefined} disabled={!hasSelection} onClick={() => patch({ isItalic: !selection.isItalic })} />
          <RibbonButton icon={<Underline size={17} />} label={t('下划线', 'Underline')} title={t('下划线', 'Underline')} active={hasSelection ? selection.isUnderline : undefined} disabled={!hasSelection} onClick={() => patch({ isUnderline: !selection.isUnderline })} />
          {palette(<Baseline size={17} />, t('文字颜色', 'Text Color'), t('文字颜色', 'Text Color'), color => patch({ fontColor: color === 'none' ? '#1E293B' : color }))}
        </RibbonGroup>
        <RibbonGroup caption={t('段落与样式', 'Format')}>
          {ALIGNMENTS.map(item => <RibbonButton key={item.value} icon={item.icon} label={t(item.zh, item.en)} title={t(item.zh, item.en)} disabled={!hasSelection}
            active={hasSelection ? align === item.value : undefined} onClick={() => patch({ align: item.value })} />)}
          {palette(<PaintBucket size={17} />, t('填充', 'Fill'), t('填充颜色', 'Fill Color'), color => patch({ fillColor: color }))}
        </RibbonGroup>
        <RibbonGroup caption={t('线条与连线', 'Stroke & Connector')}>
          {palette(<span className="pad-rb-glyph">线</span>, t('线条颜色', 'Line Color'), t('线条颜色', 'Line Color'), color => patch({ strokeColor: color === 'none' ? '#64748B' : color }))}
          <RibbonMenu icon={<Minus size={17} />} label={t('线宽', 'Line Width')} title={t('线条宽度', 'Line Width')} disabled={!hasSelection} width={132}>
            {(close) => <>{STROKE_WIDTHS.map(width => <PadMenuItem key={width} checked={Math.abs((selection.strokeWidth ?? 1.6) - width) < 0.2}
              onClick={() => { close(); patch({ strokeWidth: width }); }}>{width} px</PadMenuItem>)}</>}
          </RibbonMenu>
          <RibbonMenu icon={<MoreHorizontalGlyph />} label={t('线型', 'Line Style')} title={t('线条样式', 'Line Style')} disabled={!hasSelection} width={132}>
            {(close) => <>{DASH_STYLES.map(item => <PadMenuItem key={item.value} checked={dashStyle === item.value}
              onClick={() => { close(); patch({ dashStyle: item.value }); }}>{item.zh}</PadMenuItem>)}</>}
          </RibbonMenu>
          <RibbonMenu icon={<Spline size={17} />} label={t('连线类型', 'Connector')} title={t('连线类型', 'Connector Routing')} disabled={!hasSelection} width={148}>
            {(close) => <>{ROUTINGS.map(item => <PadMenuItem key={item.value} checked={routing === item.value}
              onClick={() => { close(); patch({ edgeRouting: item.value }); }}>{item.zh}</PadMenuItem>)}</>}
          </RibbonMenu>
          <RibbonMenu icon={<CornerDownRight size={17} />} label={t('起点', 'Start')} title={t('起点箭头', 'Start Arrow')} disabled={!hasSelection} width={148}>
            {(close) => <>{ARROWS.map(item => <PadMenuItem key={item.value} checked={(selection.startArrow ?? 'none') === item.value}
              onClick={() => { close(); patch({ startArrow: item.value }); }}>{item.zh}</PadMenuItem>)}</>}
          </RibbonMenu>
          <RibbonMenu icon={<MoveUpRight size={17} />} label={t('终点', 'End')} title={t('终点箭头', 'End Arrow')} disabled={!hasSelection} width={148}>
            {(close) => <>{ARROWS.map(item => <PadMenuItem key={item.value} checked={(selection.endArrow ?? 'none') === item.value}
              onClick={() => { close(); patch({ endArrow: item.value }); }}>{item.zh}</PadMenuItem>)}</>}
          </RibbonMenu>
          <RibbonMenu icon={<Layers size={17} />} label={t('图层', 'Layers')} title={t('图层与层级', 'Layers & Order')} disabled={!hasSelection} width={172}>
            {(close) => <>
              <PadMenuItem icon={<BringToFront size={15} />} onClick={() => { close(); command('toFront'); }}>{t('置于顶层', 'Bring to Front')}</PadMenuItem>
              <PadMenuItem icon={<SendToBack size={15} />} onClick={() => { close(); command('toBack'); }}>{t('置于底层', 'Send to Back')}</PadMenuItem>
              <PadMenuDivider />
              <PadMenuItem icon={<Layers size={15} />} onClick={() => { close(); command('layers'); }}>{t('图层管理…', 'Manage Layers…')}</PadMenuItem>
            </>}
          </RibbonMenu>
        </RibbonGroup>
        <RibbonGroup caption={t('笔记', 'Notes')}>
          <RibbonButton icon={<FileText size={17} />} label={t('打开笔记', 'Open Note')} title={note && !note.isDeleted && !note.isLocked && !isPrivateNote(note)
            ? t(`打开已绑定笔记：${note.title}`, `Open bound note: ${note.title}`)
            : t('打开当前形状绑定的笔记', 'Open Bound Note')} disabled={!hasSelection || !selection.noteId} onClick={onOpenNote} />
          <RibbonButton icon={<Link2 size={17} />} label={t('绑定笔记', 'Bind Note')} title={t('将当前形状绑定到已有笔记', 'Bind Shape to Note')} disabled={!hasSelection} onClick={onBindNote} />
          <RibbonButton icon={<FilePlus2 size={17} />} label={t('新建笔记', 'New Note')} title={t('为当前形状新建绑定笔记', 'Create Bound Note')} disabled={!hasSelection} onClick={onNewNote} />
          <RibbonButton icon={<Clipboard size={17} />} label={t('投射笔记', 'Project Note')} title={t('根据当前形状生成笔记内容（已绑定/需笔记）', 'Project Note Content')} disabled={!hasSelection || !selection.noteId} onClick={onProjectNote} />
          <RibbonButton icon={<MoveUpRight size={17} />} label={t('展开大纲', 'Expand Outline')} title={t('把当前形状的笔记大纲展开到下游', 'Expand Note Outline Downstream')} disabled={!hasSelection || !selection.noteId || detached} onClick={onExpandOutline} />
        </RibbonGroup>
      </>
      }

      {tab === 'insert' && <>
        <RibbonGroup caption={t('插入', 'Insert')}>
          <RibbonButton icon={<span className="pad-rb-glyph">Aa</span>} label={t('文本', 'Text')} title={t('插入文本', 'Insert Text')} disabled={disabled} onClick={() => shape('text')} />
          <RibbonButton icon={<span className="pad-rb-glyph"><StencilGlyph kind="smartEdge" /></span>} label={t('连线', 'Connector')} title={t('智能连线：依次点击两个形状', 'Smart Connector: click two shapes')} active={state.tool === 'connect'} disabled={disabled} onClick={() => shape('smartEdge')} />
          <RibbonMenu icon={<Link2 size={17} />} label={t('链接', 'Link')} title={t('插入或编辑链接', 'Insert or Edit Link')} disabled={disabled} width={318} popover>
            {(close) => <PadLinkForm t={t} run={run} close={close} />}
          </RibbonMenu>
          <RibbonButton icon={<ImagePlus size={17} />} label={t('图片', 'Image')} title={t('插入本地图片（自动压缩嵌入）', 'Insert Local Image')} disabled={disabled} onClick={pickImage} />
          <RibbonButton icon={<span className="pad-rb-glyph"><StencilGlyph kind="callout" /></span>} label={t('便签', 'Note')} title={t('插入高亮批注便签', 'Insert Callout Note')} disabled={disabled} onClick={() => shape('callout')} />
        </RibbonGroup>
        <RibbonGroup caption={t('模板与内容', 'Templates & Content')}>
          <RibbonButton icon={<SquarePlus size={17} />} label={t('模板', 'Templates')} title={canvasMode ? t('模板仅适用于流程图', 'Templates are available for flowcharts') : t('从模板新建流程图', 'Create from Template')} disabled={disabled || canvasMode} onClick={onTemplates} />
          <RibbonButton icon={<PanelLeft size={17} />} label={t('图形库', 'Shape Library')} title={t('显示或隐藏左侧图形库', 'Show or Hide Shape Library')} active={shapeDockOpen} disabled={disabled} onClick={onToggleShapeDock} />
          <RibbonButton icon={<Code2 size={17} />} label={t('画布代码', 'Canvas Code')} title={t('打开画布代码面板', 'Open Canvas Code Panel')} active={codeVisible} disabled={disabled} onClick={onCode} />
        </RibbonGroup>
      </>}

      {tab === 'shapes' && <>
        <RibbonGroup caption={t('图形库', 'Shape Library')}>
          <RibbonButton icon={<PanelLeft size={17} />} label={t('图形库面板', 'Shape Panel')} title={t('显示或隐藏左侧图形库 / 我的组件', 'Show or Hide Shape Library')} active={shapeDockOpen} disabled={disabled} onClick={onToggleShapeDock} />
          <RibbonButton icon={<span className="pad-rb-glyph"><StencilGlyph kind="container" /></span>} label={t('分组容器', 'Container')} title={t('插入分组泳道框', 'Insert Swimlane Container')} disabled={disabled} onClick={() => shape('container')} />
        </RibbonGroup>
        <RibbonGroup caption={t('基础图形', 'Basic Shapes')}>
          {PAD_STENCIL_GROUPS[0].items.map(([kind, zh, en]) => <RibbonButton key={kind} icon={<span className="pad-rb-glyph"><StencilGlyph kind={kind} /></span>}
            label={t(zh, en)} title={t(zh, en)} disabled={disabled} onClick={() => shape(kind)} />)}
        </RibbonGroup>
        <RibbonGroup caption={t('流程与算子', 'Flowchart & Operators')}>
          {PAD_STENCIL_GROUPS[1].items.map(([kind, zh, en]) => <RibbonButton key={kind} icon={<span className="pad-rb-glyph"><StencilGlyph kind={kind} /></span>}
            label={t(zh, en)} title={t(zh, en)} disabled={disabled} onClick={() => shape(kind)} />)}
        </RibbonGroup>
        <RibbonGroup caption={t('系统组件', 'Systems')}>
          {PAD_STENCIL_GROUPS[2].items.filter(([kind]) => kind !== 'smartEdge').map(([kind, zh, en]) => <RibbonButton key={kind} icon={<span className="pad-rb-glyph"><StencilGlyph kind={kind} /></span>}
            label={t(zh, en)} title={t(zh, en)} disabled={disabled} onClick={() => shape(kind)} />)}
        </RibbonGroup>
      </>}

      {tab === 'page' && <>
        <RibbonGroup caption={t('页面', 'Pages')}>
          <RibbonButton icon={<SquarePlus size={17} />} label={t('新建页面', 'New Page')} title={t('新建画布页面', 'Insert New Page')} disabled={disabled} onClick={() => run('insertNewPage')} />
          <RibbonButton icon={<Copy size={17} />} label={t('复制页面', 'Duplicate')} title={t('复制当前页面', 'Duplicate Current Page')} disabled={!currentPage || disabled} onClick={() => run('duplicateCurrentPage')} />
          <RibbonButton icon={<Pencil size={17} />} label={t('重命名', 'Rename')} title={t('重命名当前页面', 'Rename Current Page')} disabled={!currentPage || disabled} onClick={() => { if (currentPage) onRenamePage(currentPage); }} />
          <RibbonButton icon={<Trash2 size={17} />} label={t('删除页面', 'Delete Page')} title={t('删除当前页面', 'Delete Current Page')} disabled={!currentPage || state.pages.length <= 1 || disabled} onClick={() => { if (currentPage) onDeletePage(currentPage); }} />
        </RibbonGroup>
        <RibbonGroup caption={t('切换到页面', 'Switch Page')}>
          {state.pages.map((page, index) => <RibbonButton key={page.id} icon={<span className="pad-rb-glyph">{index + 1}</span>}
            label={page.name || t(`第 ${index + 1} 页`, `Page ${index + 1}`)} title={t(`切换到页面：${page.name}`, `Switch to ${page.name}`)}
            active={page.id === state.pageId} disabled={disabled} onClick={() => run('selectPageById', [page.id])} />)}
        </RibbonGroup>
      </>}

      {tab === 'export' && <>
        <RibbonGroup caption={t('导出为文件', 'Export')}>
          <RibbonButton icon={<Download size={17} />} label=".drawio" title={t('导出为 .drawio 文件', 'Export .drawio')} disabled={disabled} onClick={() => command('exportDrawio')} />
          <RibbonButton icon={<Download size={17} />} label="SVG" title={t('导出为 SVG 矢量图', 'Export SVG')} disabled={disabled} onClick={() => command('exportSvg')} />
          <RibbonButton icon={<Download size={17} />} label="PDF" title={t('导出为 PDF', 'Export PDF')} disabled={disabled} onClick={() => command('exportPdf')} />
          <RibbonButton icon={<Download size={17} />} label="PNG" title={t('导出为 2x PNG 图片', 'Export 2x PNG')} disabled={disabled} onClick={() => run('exportRasterPng', [2, false])} />
        </RibbonGroup>
        <RibbonGroup caption={t('输出到笔记', 'To Notes')}>
          <RibbonButton icon={<WandSparkles size={17} />} label={t('生成综合笔记', 'Synthesize')} title={t('根据画布生成综合笔记', 'Synthesize Canvas to Note')} disabled={disabled} onClick={onSynthesize} />
        </RibbonGroup>
      </>}
      </div>
      <button type="button" className="pad-wps-ribbon-collapse" title={t('收起功能区工具栏', 'Collapse Ribbon')}
        aria-label={t('收起功能区工具栏', 'Collapse Ribbon')} aria-expanded={true} onClick={() => setRibbonCollapsed(true)}>
        <ChevronUp size={16} strokeWidth={2} aria-hidden="true" />
        <span>{t('收起', 'Collapse')}</span>
      </button>
    </div>}
    <input ref={imageInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="pad-file-input"
      aria-label={t('选择要插入的图片', 'Choose an image to insert')} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; void insertChosenImage(file); }} />
  </header>;
}

function MoreHorizontalGlyph() {
  return <EllipsisSymbol size={17} />;
}