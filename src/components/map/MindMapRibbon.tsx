import { useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import {
  AlignCenter, AlignLeft, AlignRight, Baseline, Bold, Check, ChevronDown, ChevronsDownUp, ChevronsUpDown,
  CodeXml, Copy, CornerDownRight, Crosshair, Download, FileCode2, FileText, GitBranch, ImagePlus, Italic, LayoutGrid, Link, Link2, List,
  FolderOpen, ListTree, LocateFixed, MessageSquare, Minus, MoreHorizontal, PaintBucket, Palette, Plus, Redo2, Search,
  Shapes, SquareDashed, Strikethrough, Trash2, Underline, Undo2, Upload, Waypoints, X, ImageOff,
} from 'lucide-react';
import { MapFitSymbol } from './MapSymbols';
import { MapPopover } from './MapPopover';
import { usePersistedFlag } from '../common/usePersistedFlag';
import { useHorizontalWheel } from '../common/useHorizontalWheel';
import { getTopicBinding, getTopicImage, getTopicImagePlacement, resolveMindOptions } from './mindmapTypes';
import type { MindSheet, MindTopic, MindTopicImagePlacement, MindTopicStyle } from './mindmapTypes';
import { NODE_COLORS } from './types';
import type { Translate } from './types';

type TabKey = 'home' | 'style' | 'insert' | 'view';
type PickerKey = 'fontSize' | 'shape' | 'borderWidth' | 'borderDash' | 'fillOpacity' | 'lineWidth' | 'branchShape' | 'branchDash' | 'numbering';
type PaletteField = 'fill' | 'border' | 'textColor' | 'branchColor';
type LocalMenu =
  | { id: string; kind: 'picker'; key: PickerKey; anchor: HTMLElement }
  | { id: string; kind: 'palette'; field: PaletteField; anchor: HTMLElement }
  | { id: 'header-import' | 'header-export'; kind: 'headerMenu'; which: 'import' | 'export'; anchor: HTMLElement }
  | { id: string; kind: 'search'; anchor: HTMLElement };

const FONT_SIZES = [12, 14, 16, 18, 20, 24, 28, 32, 40];
const SHAPES: { value: string; zh: string; en: string }[] = [
  { value: 'rounded', zh: '圆角矩形', en: 'Rounded' },
  { value: 'rectangle', zh: '矩形', en: 'Rectangle' },
  { value: 'pill', zh: '胶囊形', en: 'Pill' },
  { value: 'ellipse', zh: '椭圆', en: 'Ellipse' },
  { value: 'diamond', zh: '菱形', en: 'Diamond' },
  { value: 'hexagon', zh: '六边形', en: 'Hexagon' },
  { value: 'underline', zh: '下划线', en: 'Underline' },
  { value: 'none', zh: '无边框', en: 'None' },
];
const BORDER_WIDTHS = [0, 1, 1.5, 2, 3, 4];
const LINE_WIDTHS = [1, 1.5, 2, 2.5, 3, 4];
const DASHES: { value: string; zh: string; en: string }[] = [
  { value: 'solid', zh: '实线', en: 'Solid' },
  { value: 'dashed', zh: '虚线', en: 'Dashed' },
  { value: 'dotted', zh: '点线', en: 'Dotted' },
  { value: 'dashdot', zh: '点划线', en: 'Dash-dot' },
  { value: 'longdash', zh: '长虚线', en: 'Long Dash' },
  { value: 'dense', zh: '短点线', en: 'Dense Dots' },
];
const LINE_SHAPES: { value: string; zh: string; en: string }[] = [
  { value: 'bezier', zh: '贝塞尔曲线', en: 'Curve' },
  { value: 'straight', zh: '直线', en: 'Straight' },
  { value: 'elbow', zh: '直角折线', en: 'Elbow' },
  { value: 'roundedElbow', zh: '圆角折线', en: 'Rounded Elbow' },
  { value: 'wave', zh: '波浪线', en: 'Wave' },
];
const OPACITIES = [1, 0.85, 0.7, 0.5, 0.3, 0.15];
const NUMBERINGS: { value: string; zh: string; en: string }[] = [
  { value: '1', zh: '1, 2, 3 数字', en: '1, 2, 3' },
  { value: 'a', zh: 'A, a, b 字母', en: 'A, a, b' },
  { value: 'i', zh: 'I, i, ii 罗马数字', en: 'I, i, ii' },
];
const SWATCHES: (string | null)[] = [
  null, '#1F1D19', '#FFFFFF', '#F2F2F7', '#FFE6A8', '#FFD8CC', '#D9F2E0', '#D7E8FF', '#E9DEFF', '#FCE1F0',
  ...NODE_COLORS.map(color => color.hex),
];

function topicDepth(root: MindTopic, targetId: string): number {
  let found = 0;
  const visit = (topic: MindTopic, depth: number): boolean => {
    if (topic.id === targetId) { found = depth; return true; }
    for (const child of topic.children ?? []) if (visit(child, depth + 1)) return true;
    return false;
  };
  visit(root, 0);
  return found;
}

export interface MindMapRibbonProps {
  sheet: MindSheet;
  title: ReactNode;
  stats: ReactNode;
  selectedTopic: MindTopic | null;
  canUndo: boolean;
  canRedo: boolean;
  busy: boolean;
  zoomPct: number;
  viewMode: 'canvas' | 'outline';
  translate: Translate;
  popoverKind?: string | null;
  onUndo: () => void;
  onRedo: () => void;
  onAddChild: (topicId: string) => void;
  onAddSibling: (topicId: string) => void;
  onAddParent: (topicId: string) => void;
  onDeleteTopic: (topicId: string) => void;
  onToggleCollapse: (topicId: string) => void;
  onExpandAll: () => void;
  onCollapseLevelOne: () => void;
  onStartLink: (topicId: string) => void;
  onAddBoundary: (topicId: string) => void;
  onAddSummary: (topicId: string) => void;
  onEditCallout: (topicId: string) => void;
  onOpenOrBindNote: (topicId: string) => void;
  onManageBinding: (topicId: string, anchor: HTMLElement) => void;
  onPickImage: (topicId: string) => void;
  onRemoveImage: (topicId: string) => void;
  onSetImagePlacement: (topicId: string, placement: MindTopicImagePlacement) => void;
  onEditTopicLink: (topicId: string, anchor: HTMLElement) => void;
  onRemoveTopicLink: (topicId: string) => void;
  onUpdateTopicStyle: (topicId: string, patch: MindTopicStyle | null) => void;
  onUpdateSheet: (patch: { numberingStyle?: string | null; options?: Partial<MindSheet['options']> }) => void;
  onOpenStructure: (anchor: HTMLElement, branchOnly: boolean) => void;
  onOpenTheme: (anchor: HTMLElement) => void;
  onImport: (kind: 'file' | 'markdown' | 'mermaid') => void;
  onExportSvg: () => void;
  onExportXmind: () => void;
  onCopyCode: (format: 'markdown' | 'mermaid') => void;
  onOpenLiveCode: (format: 'markdown' | 'mermaid') => void;
  onRevealTopic: (topicId: string) => void;
  onSetViewMode: (mode: 'canvas' | 'outline') => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onFit: () => void;
}

interface RibbonButtonProps {
  icon: ReactNode;
  label?: ReactNode;
  title: string;
  onClick?: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  active?: boolean;
  expanded?: boolean;
  danger?: boolean;
  accent?: boolean;
  chevron?: boolean;
}

function RibbonButton({ icon, label, title, onClick, disabled, active, expanded, danger, accent, chevron }: RibbonButtonProps) {
  return <button type="button"
    className={'mind-rb-btn' + (active ? ' is-active' : '') + (danger ? ' is-danger' : '') + (accent ? ' is-accent' : '')}
    title={title} aria-label={title} aria-pressed={active === undefined ? undefined : active} aria-expanded={expanded}
    disabled={disabled} onClick={onClick}>
    <span className="mind-rb-icon" aria-hidden="true">{icon}</span>
    {label !== undefined && label !== null && label !== '' && <span className="mind-rb-label">{label}</span>}
    {chevron && <ChevronDown className="mind-rb-chevron" size={12} strokeWidth={2} aria-hidden="true" />}
  </button>;
}

function RibbonGroup({ children }: { children: ReactNode }) {
  return <div className="mind-rb-group" role="group">{children}</div>;
}

function RibbonSeparator() {
  return <span className="mind-rb-sep" aria-hidden="true" />;
}

export function MindMapRibbon(props: MindMapRibbonProps) {
  const {
    sheet, title, stats, selectedTopic, canUndo, canRedo, busy, zoomPct, viewMode, translate: t,
    onUndo, onRedo, onAddChild, onAddSibling, onAddParent, onDeleteTopic, onToggleCollapse,
    onExpandAll, onCollapseLevelOne, onStartLink, onAddBoundary, onAddSummary, onEditCallout,
    onOpenOrBindNote, onManageBinding, onPickImage, onRemoveImage, onSetImagePlacement, onEditTopicLink, onRemoveTopicLink,
    onUpdateTopicStyle, onUpdateSheet, onOpenStructure, onOpenTheme,
    onImport, onExportSvg, onExportXmind, onCopyCode, onOpenLiveCode, onRevealTopic, onSetViewMode,
    onZoomIn, onZoomOut, onResetZoom, onFit,
  } = props;
  const [tab, setTab] = useState<TabKey>('home');
  const [ribbonCollapsed, setRibbonCollapsed] = usePersistedFlag('note.ui.mindRibbonCollapsed', false);
  const ribbonRowRef = useRef<HTMLDivElement>(null);
  useHorizontalWheel(ribbonRowRef, !ribbonCollapsed);
  const [menu, setMenu] = useState<LocalMenu | null>(null);
  const [query, setQuery] = useState('');
  const options = resolveMindOptions(sheet.options);
  const topic = selectedTopic;
  const editable = !!topic && !topic.isRedacted;
  const isRoot = !!topic && topic.id === sheet.root.id;
  const style: MindTopicStyle = topic?.style ?? {};
  const depth = useMemo(() => (topic ? topicDepth(sheet.root, topic.id) : 0), [sheet.root, topic]);
  const hasChildren = (topic?.children?.length ?? 0) > 0;
  const binding = getTopicBinding(topic);
  const hasImage = Boolean(getTopicImage(topic));
  const imagePlacement = getTopicImagePlacement(topic);
  const hasLink = Boolean(topic?.link && topic.link.trim());
  const imagePlacementLabel = imagePlacement === 'right' ? t('图片居右', 'Image Right')
    : imagePlacement === 'bottom' ? t('图片居下', 'Image Bottom')
      : imagePlacement === 'left' ? t('图片居左', 'Image Left') : t('图片居上', 'Image Top');
  const nextImagePlacement = (): MindTopicImagePlacement => imagePlacement === 'top' ? 'right' : imagePlacement === 'right' ? 'bottom' : imagePlacement === 'bottom' ? 'left' : 'top';
  const currentShape = style.shape ?? 'rounded';
  const currentShapeInfo = SHAPES.find(item => item.value === currentShape);
  const shapeLabel = currentShapeInfo ? t(currentShapeInfo.zh, currentShapeInfo.en) : t('形状', 'Shape');
  const isBold = style.bold ?? (!!topic && (isRoot || depth <= 1));
  const alignment = style.textAlignment ?? 'center';
  // Mirrors the Rust branch router: taperedDefault only applies to depth-1 branches
  // (parent is the root); deeper branches are tapered only when explicitly opted in.
  const tapered = Boolean(style.tapered ?? (sheet.taperedDefault && depth === 1));
  const numbering = options.numbering ? (sheet.numberingStyle || '1') : '';
  const lineShape = options.branchLineStyle || 'bezier';
  const lineShapeInfo = LINE_SHAPES.find(item => item.value === lineShape);
  const lineShapeLabel = t('连线形状', 'Line Shape');

  const tabs: { key: TabKey; zh: string; en: string }[] = [
    { key: 'home', zh: '开始', en: 'Home' },
    { key: 'insert', zh: '插入', en: 'Insert' },
    { key: 'style', zh: '样式', en: 'Style' },
    { key: 'view', zh: '视图', en: 'View' },
  ];

  const toggle = (next: LocalMenu) => setMenu(prev => (prev?.id === next.id ? null : next));
  const closeMenu = () => setMenu(null);
  const guard = () => {
    if (!topic) return false;
    return true;
  };
  const setStyle = (patch: MindTopicStyle) => {
    if (!guard() || !topic) return;
    onUpdateTopicStyle(topic.id, patch);
    setMenu(null);
  };
  const toggleFlag = (key: 'bold' | 'italic' | 'underline' | 'strikethrough') => {
    if (!topic) return;
    const current = key === 'bold' ? isBold : Boolean(style[key]);
    setStyle({ [key]: !current });
  };

  const paletteTrigger = (field: PaletteField, icon: ReactNode, label: ReactNode, tip: string) => (
    <RibbonButton key={field} icon={icon} label={label} title={tip} chevron
      expanded={menu?.id === 'palette:' + field} disabled={!editable}
      onClick={event => toggle({ id: 'palette:' + field, kind: 'palette', field, anchor: event.currentTarget })} />
  );
  const pickerTrigger = (key: PickerKey, icon: ReactNode, label: ReactNode, tip: string) => (
    <RibbonButton key={key} icon={icon} label={label} title={tip} chevron
      expanded={menu?.id === 'picker:' + key} disabled={!editable && key !== 'numbering' && key !== 'branchShape'}
      onClick={event => toggle({ id: 'picker:' + key, kind: 'picker', key, anchor: event.currentTarget })} />
  );

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [] as { id: string; title: string; depth: number }[];
    const out: { id: string; title: string; depth: number }[] = [];
    const visit = (item: MindTopic, level: number) => {
      if (!item.isRedacted && item.title.toLowerCase().includes(q)) out.push({ id: item.id, title: item.title, depth: level });
      for (const child of item.children ?? []) visit(child, level + 1);
    };
    visit(sheet.root, 0);
    return out.slice(0, 60);
  }, [query, sheet.root]);

  const renderPopover = () => {
    if (!menu) return null;
    if (menu.kind === 'palette') {
      const field = menu.field;
      const current = field === 'fill' ? style.fill
        : field === 'border' ? style.border
          : field === 'textColor' ? style.textColor : style.branchColor;
      return <MapPopover anchor={menu.anchor} onClose={closeMenu} label={t('选择颜色', 'Pick a Color')} className="mind-rb-popover">
        <div className="mind-rb-swatches">
          {SWATCHES.map(hex => (
            <button key={hex ?? 'default'} type="button" className={'mind-rb-swatch' + ((current ?? null) === hex ? ' is-active' : '')}
              title={hex ?? t('默认颜色', 'Default')} aria-label={hex ?? t('默认颜色', 'Default')}
              onClick={() => setStyle({ [field]: hex })}>
              {hex ? <span style={{ background: hex }} /> : <X size={15} />}
              {(current ?? null) === hex && <Check className="mind-rb-swatch-check" size={12} />}
            </button>
          ))}
        </div>
      </MapPopover>;
    }
    if (menu.kind === 'picker') {
      const key = menu.key;
      if (key === 'shape') {
        return <MapPopover anchor={menu.anchor} onClose={closeMenu} label={t('节点形状', 'Topic Shape')}>
          <div className="mind-rb-menu mind-rb-shape-menu">
            {SHAPES.map(item => (
              <button key={item.value} type="button" className={'mind-rb-menu-item' + (currentShape === item.value ? ' is-active' : '')}
                onClick={() => setStyle({ shape: item.value })}>
                <span className="mind-rb-shape-row">
                  <span className="mind-rb-shape-preview" aria-hidden="true"><ShapePreview shape={item.value} /></span>
                  <span>{t(item.zh, item.en)}</span>
                </span>
                {currentShape === item.value && <Check size={13} />}
              </button>
            ))}
          </div>
        </MapPopover>;
      }
      if (key === 'numbering') {
        return <MapPopover anchor={menu.anchor} onClose={closeMenu} label={t('主题编号', 'Topic Numbering')}>
          <div className="mind-rb-menu">
            <button type="button" className={'mind-rb-menu-item' + (!options.numbering ? ' is-active' : '')}
              onClick={() => { onUpdateSheet({ options: { ...sheet.options, numbering: false } }); setMenu(null); }}>
              <span>{t('不编号', 'No Numbering')}</span>{!options.numbering && <Check size={13} />}
            </button>
            {NUMBERINGS.map(item => (
              <button key={item.value} type="button" className={'mind-rb-menu-item' + (numbering === item.value ? ' is-active' : '')}
                onClick={() => { onUpdateSheet({ numberingStyle: item.value, options: { ...sheet.options, numbering: true } }); setMenu(null); }}>
                <span>{t(item.zh, item.en)}</span>{numbering === item.value && <Check size={13} />}
              </button>
            ))}
          </div>
        </MapPopover>;
      }
      if (key === 'branchShape') {
        return <MapPopover anchor={menu.anchor} onClose={closeMenu} label={t('连线形状', 'Branch Line Shape')}>
          <div className="mind-rb-menu mind-rb-shape-menu">
            {LINE_SHAPES.map(item => (
              <button key={item.value} type="button" className={'mind-rb-menu-item' + (lineShape === item.value ? ' is-active' : '')}
                onClick={() => { onUpdateSheet({ options: { ...sheet.options, branchLineStyle: item.value } }); setMenu(null); }}>
                <span className="mind-rb-shape-row">
                  <span className="mind-rb-shape-preview" aria-hidden="true"><LineShapePreview shape={item.value} /></span>
                  <span>{t(item.zh, item.en)}</span>
                </span>
                {lineShape === item.value && <Check size={13} />}
              </button>
            ))}
          </div>
        </MapPopover>;
      }
      const items: { value: string | number; label: string }[] = key === 'fontSize' ? FONT_SIZES.map(v => ({ value: v, label: `${v} px` }))
        : key === 'borderWidth' ? BORDER_WIDTHS.map(v => ({ value: v, label: `${v} px` }))
          : key === 'lineWidth' ? LINE_WIDTHS.map(v => ({ value: v, label: `${v} px` }))
            : key === 'fillOpacity' ? OPACITIES.map(v => ({ value: v, label: `${Math.round(v * 100)}%` }))
              : DASHES.map(item => ({ value: item.value, label: t(item.zh, item.en) }));
      const current = key === 'fontSize' ? style.fontSize
        : key === 'borderWidth' ? style.borderWidth
          : key === 'lineWidth' ? style.lineWidth
            : key === 'fillOpacity' ? style.fillOpacity
              : key === 'borderDash' ? (style.borderDash ?? 'solid')
                : (style.branchDash ?? 'solid');
      const apply = (value: string | number) => {
        if (key === 'fontSize') setStyle({ fontSize: value as number });
        else if (key === 'borderWidth') setStyle({ borderWidth: value as number });
        else if (key === 'lineWidth') setStyle({ lineWidth: value as number });
        else if (key === 'fillOpacity') setStyle({ fillOpacity: value as number });
        else if (key === 'borderDash') setStyle({ borderDash: value as string });
        else setStyle({ branchDash: value as string });
      };
      return <MapPopover anchor={menu.anchor} onClose={closeMenu} label={t('选择参数', 'Pick a Value')}>
        <div className="mind-rb-menu mind-rb-menu-compact">
          {items.map(item => (
            <button key={item.value} type="button" className={'mind-rb-menu-item' + (current === item.value ? ' is-active' : '')}
              onClick={() => apply(item.value)}>
              <span>{item.label}</span>{current === item.value && <Check size={13} />}
            </button>
          ))}
        </div>
      </MapPopover>;
    }
    if (menu.kind === 'headerMenu') {
      const runItem = (action: () => void) => { setMenu(null); action(); };
      if (menu.which === 'import') {
        return <MapPopover anchor={menu.anchor} onClose={closeMenu} label={t('导入脑图', 'Import Mind Map')} className="mind-rb-popover mind-rb-io-popover">
          <div className="mind-rb-menu mind-rb-menu-io">
            <div className="mind-rb-menu-section">{t('从本地文件导入', 'Import from File')}</div>
            <button type="button" className="mind-rb-menu-item mind-rb-menu-item-rich" onClick={() => runItem(() => onImport('file'))}>
              <FolderOpen size={16} />
              <span className="mind-rb-menu-rich-text">
                <strong>{t('选择本地文件…', 'Choose Local File…')}</strong>
                <small>.xmind · .md · .mmd · .mm · .opml · .txt</small>
              </span>
            </button>
            <div className="mind-rb-menu-section">{t('用语法或代码导入', 'Import from Syntax')}</div>
            <button type="button" className="mind-rb-menu-item mind-rb-menu-item-rich" onClick={() => runItem(() => onImport('mermaid'))}>
              <FileCode2 size={16} />
              <span className="mind-rb-menu-rich-text">
                <strong>Mermaid mindmap</strong>
                <small>{t('粘贴缩进式 Mermaid 脑图代码', 'Paste indented Mermaid mind map code')}</small>
              </span>
            </button>
            <button type="button" className="mind-rb-menu-item mind-rb-menu-item-rich" onClick={() => runItem(() => onImport('markdown'))}>
              <FileText size={16} />
              <span className="mind-rb-menu-rich-text">
                <strong>{t('Markdown 大纲', 'Markdown Outline')}</strong>
                <small>{t('标题、列表与缩进大纲均可', 'Headings, lists, or indented outlines')}</small>
              </span>
            </button>
          </div>
        </MapPopover>;
      }
      return <MapPopover anchor={menu.anchor} onClose={closeMenu} label={t('导出脑图', 'Export Mind Map')} className="mind-rb-popover mind-rb-io-popover">
        <div className="mind-rb-menu mind-rb-menu-io">
          <div className="mind-rb-menu-section">{t('导出文件', 'Export File')}</div>
          <button type="button" className="mind-rb-menu-item mind-rb-menu-item-rich" onClick={() => runItem(onExportSvg)}>
            <Download size={16} />
            <span className="mind-rb-menu-rich-text">
              <strong>SVG</strong>
              <small>{t('导出为 .svg 矢量图', 'Export as .svg vector image')}</small>
            </span>
          </button>
          <button type="button" className="mind-rb-menu-item mind-rb-menu-item-rich" onClick={() => runItem(onExportXmind)}>
            <Download size={16} />
            <span className="mind-rb-menu-rich-text">
              <strong>XMind</strong>
              <small>{t('导出为 .xmind 文件', 'Export as .xmind file')}</small>
            </span>
          </button>
          <div className="mind-rb-menu-section">{t('复制源码', 'Copy Source')}</div>
          <button type="button" className="mind-rb-menu-item mind-rb-menu-item-rich" onClick={() => runItem(() => onCopyCode('markdown'))}>
            <Copy size={16} />
            <span className="mind-rb-menu-rich-text">
              <strong>{t('复制 Markdown 大纲', 'Copy Markdown Outline')}</strong>
              <small>{t('复制为 Markdown 大纲语法', 'Copy as Markdown outline syntax')}</small>
            </span>
          </button>
          <button type="button" className="mind-rb-menu-item mind-rb-menu-item-rich" onClick={() => runItem(() => onCopyCode('mermaid'))}>
            <Copy size={16} />
            <span className="mind-rb-menu-rich-text">
              <strong>{t('复制 Mermaid 代码', 'Copy Mermaid Code')}</strong>
              <small>{t('复制为 Mermaid mindmap 语法', 'Copy as Mermaid mindmap syntax')}</small>
            </span>
          </button>
          <div className="mind-rb-menu-section">{t('代码编辑', 'Edit as Code')}</div>
          <button type="button" className="mind-rb-menu-item mind-rb-menu-item-rich" onClick={() => runItem(() => onOpenLiveCode('markdown'))}>
            <CodeXml size={16} />
            <span className="mind-rb-menu-rich-text">
              <strong>{t('实时代码编辑', 'Live Code Editor')}</strong>
              <small>{t('用 Markdown / Mermaid 编辑当前脑图', 'Edit this mind map in Markdown / Mermaid')}</small>
            </span>
          </button>
          <button type="button" className="mind-rb-menu-item mind-rb-menu-item-rich" onClick={() => runItem(() => onOpenLiveCode('mermaid'))}>
            <FileCode2 size={16} />
            <span className="mind-rb-menu-rich-text">
              <strong>Mermaid</strong>
              <small>{t('打开 Mermaid 实时代码编辑', 'Open Mermaid live code editor')}</small>
            </span>
          </button>
        </div>
      </MapPopover>;
    }
    return <MapPopover anchor={menu.anchor} onClose={closeMenu} label={t('查找主题', 'Find Topic')} className="mind-rb-search-popover">
      <div className="mind-rb-search">
        <Search size={14} />
        <input autoFocus value={query} onChange={event => setQuery(event.target.value)}
          placeholder={t('输入主题文字…', 'Search topics…')}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === 'Enter' && matches[0]) { onRevealTopic(matches[0].id); setMenu(null); }
          }} />
      </div>
      {query.trim() && <div className="mind-rb-search-results" role="listbox">
        {matches.length === 0 && <div className="mind-rb-search-empty">{t('没有匹配的主题', 'No matching topics')}</div>}
        {matches.map(item => (
          <button key={item.id} type="button" className="mind-rb-search-row"
            style={{ paddingLeft: 8 + Math.min(6, item.depth) * 14 }} onClick={() => { onRevealTopic(item.id); setMenu(null); }}>
            <CornerDownRight size={12} /><span>{item.title}</span>
          </button>
        ))}
      </div>}
    </MapPopover>;
  };

  const topicActions = (
    <>
      <RibbonButton icon={<Plus size={17} />} label={t('子主题', 'Subtopic')} title={t('添加子主题 (Tab)', 'Add Subtopic (Tab)')}
        disabled={!editable || busy} onClick={() => topic && onAddChild(topic.id)} />
      <RibbonButton icon={<CornerDownRight size={17} />} label={t('同级主题', 'Sibling')} title={t('添加同级主题 (Enter)', 'Add Sibling (Enter)')}
        disabled={!editable || isRoot || busy} onClick={() => topic && onAddSibling(topic.id)} />
      <RibbonButton icon={<GitBranch size={17} />} label={t('父主题', 'Parent')} title={t('插入上级主题', 'Insert Parent Topic')}
        disabled={!editable || isRoot || busy} onClick={() => topic && onAddParent(topic.id)} />
    </>
  );

  const annotateActions = (
    <>
      <RibbonButton icon={<Waypoints size={17} />} label={t('关联', 'Relate')} title={t('连接到其他节点（联系线）', 'Connect Relationship')}
        disabled={!editable || !!busy} onClick={() => topic && onStartLink(topic.id)} />
      <RibbonButton icon={<SquareDashed size={17} />} label={t('外框', 'Boundary')} title={t('切换外框（Boundary）', 'Toggle Boundary')}
        disabled={!editable || busy} onClick={() => topic && onAddBoundary(topic.id)} />
      <RibbonButton icon={<List size={17} />} label={t('概要', 'Summary')} title={t('添加概要（Summary）', 'Add Summary')}
        disabled={!editable || busy} onClick={() => topic && onAddSummary(topic.id)} />
      <RibbonButton icon={<MessageSquare size={17} />} label={t('标注', 'Callout')} title={t('编辑标注气泡（Callout）', 'Edit Callout')}
        disabled={!editable || busy} onClick={() => topic && onEditCallout(topic.id)} />
    </>
  );

  return <header className="mind-header">
    <div className="mind-header-top">
      <div className="mind-header-title-wrap">{title}</div>
      <div className="mind-ribbon-tabs" role="tablist" aria-label={t('脑图工具栏', 'Mind Map Toolbar')}>
        {tabs.map(item => (
          <button key={item.key} type="button" role="tab" aria-selected={tab === item.key} aria-controls="mind-ribbon-panel"
            className={'mind-ribbon-tab' + (tab === item.key ? ' is-active' : '')}
            onClick={() => { setMenu(null); setTab(item.key); if (ribbonCollapsed) setRibbonCollapsed(false); }}>{t(item.zh, item.en)}</button>
        ))}
      </div>
      <div className="mind-header-side">
        <div className="mind-header-io" role="group" aria-label={t('导入与导出', 'Import & Export')}>
          <button type="button" className={'mind-header-action' + (menu?.id === 'header-import' ? ' is-open' : '')}
            aria-haspopup="menu" aria-expanded={menu?.id === 'header-import'}
            title={t('导入脑图：本地文件、Mermaid、Markdown 大纲', 'Import mind map: local file, Mermaid, Markdown outline')}
            onClick={event => toggle({ id: 'header-import', kind: 'headerMenu', which: 'import', anchor: event.currentTarget })}>
            <Upload size={14} strokeWidth={1.9} aria-hidden="true" />
            <span>{t('导入', 'Import')}</span>
            <ChevronDown size={12} strokeWidth={2} aria-hidden="true" />
          </button>
          <button type="button" className={'mind-header-action' + (menu?.id === 'header-export' ? ' is-open' : '')}
            aria-haspopup="menu" aria-expanded={menu?.id === 'header-export'}
            title={t('导出与复制脑图', 'Export and copy mind map')}
            onClick={event => toggle({ id: 'header-export', kind: 'headerMenu', which: 'export', anchor: event.currentTarget })}>
            <Download size={14} strokeWidth={1.9} aria-hidden="true" />
            <span>{t('导出', 'Export')}</span>
            <ChevronDown size={12} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
        {stats}
        <button type="button" className="ax-toolbar-collapse mind-ribbon-collapse" aria-expanded={!ribbonCollapsed}
          title={ribbonCollapsed ? t('展开功能区工具栏', 'Expand Ribbon') : t('收起功能区工具栏', 'Collapse Ribbon')}
          aria-label={ribbonCollapsed ? t('展开功能区工具栏', 'Expand Ribbon') : t('收起功能区工具栏', 'Collapse Ribbon')}
          onClick={() => { setMenu(null); setRibbonCollapsed(!ribbonCollapsed); }}>
          <ChevronDown size={15} strokeWidth={2} aria-hidden="true" />
          <span>{ribbonCollapsed ? t('展开', 'Expand') : t('收起', 'Collapse')}</span>
        </button>
      </div>
    </div>
    {!ribbonCollapsed && <div className="mind-ribbon-row" ref={ribbonRowRef}>
      {tab === 'home' && <RibbonGroup>
        <RibbonButton icon={<Undo2 size={17} />} label={t('撤销', 'Undo')} title={t('撤销 (Ctrl+Z)', 'Undo (Ctrl+Z)')} disabled={!canUndo} onClick={onUndo} />
        <RibbonButton icon={<Redo2 size={17} />} label={t('重做', 'Redo')} title={t('重做 (Ctrl+Shift+Z)', 'Redo (Ctrl+Shift+Z)')} disabled={!canRedo} onClick={onRedo} />
      </RibbonGroup>}
      {tab === 'home' && <RibbonSeparator />}
      {tab === 'home' && <RibbonGroup>
        <RibbonButton icon={<GrowFont />} label={style.fontSize ? `${style.fontSize}px` : t('字号', 'Size')} title={t('节点字号', 'Font Size')} chevron expanded={menu?.id === 'picker:fontSize'} onClick={event => toggle({ id: 'picker:fontSize', kind: 'picker', key: 'fontSize', anchor: event.currentTarget })} />
        <RibbonButton icon={<Bold size={17} />} label={t('加粗', 'Bold')} title={t('加粗', 'Bold')} active={editable ? isBold : undefined} disabled={!editable} onClick={() => toggleFlag('bold')} />
        <RibbonButton icon={<Italic size={17} />} label={t('斜体', 'Italic')} title={t('斜体', 'Italic')} active={editable ? Boolean(style.italic) : undefined} disabled={!editable} onClick={() => toggleFlag('italic')} />
        <RibbonButton icon={<Underline size={17} />} label={t('下划线', 'Underline')} title={t('下划线', 'Underline')} active={editable ? Boolean(style.underline) : undefined} disabled={!editable} onClick={() => toggleFlag('underline')} />
        <RibbonButton icon={<Strikethrough size={17} />} label={t('删除线', 'Strikethrough')} title={t('删除线', 'Strikethrough')} active={editable ? Boolean(style.strikethrough) : undefined} disabled={!editable} onClick={() => toggleFlag('strikethrough')} />
        {paletteTrigger('textColor', <Baseline size={17} />, t('文字颜色', 'Text Color'), t('文字颜色', 'Text Color'))}
        <RibbonButton icon={<AlignLeft size={17} />} label={t('左对齐', 'Left')} title={t('左对齐', 'Align Left')} active={editable ? alignment === 'left' : undefined} disabled={!editable} onClick={() => setStyle({ textAlignment: 'left' })} />
        <RibbonButton icon={<AlignCenter size={17} />} label={t('居中', 'Center')} title={t('居中', 'Align Center')} active={editable ? alignment === 'center' : undefined} disabled={!editable} onClick={() => setStyle({ textAlignment: 'center' })} />
        <RibbonButton icon={<AlignRight size={17} />} label={t('右对齐', 'Right')} title={t('右对齐', 'Align Right')} active={editable ? alignment === 'right' : undefined} disabled={!editable} onClick={() => setStyle({ textAlignment: 'right' })} />
      </RibbonGroup>}
      {tab === 'home' && <RibbonSeparator />}
      {tab === 'home' && <RibbonGroup>
        {pickerTrigger('shape', <Shapes size={17} />, shapeLabel, t('节点形状（方框 / 矩形 / 胶囊 / 椭圆 / 下划线…）', 'Topic Shape (box, rectangle, pill, ellipse, underline…)'))}
        {paletteTrigger('fill', <PaintBucket size={17} />, t('填充', 'Fill'), t('节点背景填充色', 'Topic Fill Color'))}
        {paletteTrigger('border', <SquareDashed size={17} />, t('边框', 'Border'), t('节点边框颜色', 'Topic Border Color'))}
      </RibbonGroup>}
      {tab === 'home' && <RibbonSeparator />}
      {tab === 'home' && <RibbonGroup>
        {topicActions}
        <RibbonButton icon={<SquareDashed size={17} />} label={t('外框', 'Boundary')} title={t('切换外框（Boundary）', 'Toggle Boundary')}
          disabled={!editable || busy} onClick={() => topic && onAddBoundary(topic.id)} />
        <RibbonButton icon={<List size={17} />} label={t('概要', 'Summary')} title={t('添加概要（Summary）', 'Add Summary')}
          disabled={!editable || busy} onClick={() => topic && onAddSummary(topic.id)} />
        <RibbonButton icon={<MessageSquare size={17} />} label={t('标注', 'Callout')} title={t('编辑标注气泡（Callout）', 'Edit Callout')}
          disabled={!editable || busy} onClick={() => topic && onEditCallout(topic.id)} />
      </RibbonGroup>}
      {tab === 'home' && <RibbonSeparator />}
      {tab === 'home' && <RibbonGroup>
        <RibbonButton icon={<ChevronsDownUp size={17} />} label={t('收起', 'Fold')} title={t('折叠 / 展开当前分支 (Ctrl+/)', 'Fold / Unfold Branch')}
          disabled={!editable || !hasChildren} onClick={() => topic && onToggleCollapse(topic.id)} active={editable && hasChildren ? Boolean(topic?.collapsed) : undefined} />
        <RibbonButton icon={<ChevronsUpDown size={17} />} label={t('展开全部', 'Expand All')} title={t('展开全部分支', 'Expand All')} disabled={busy} onClick={onExpandAll} />
        <RibbonButton icon={<Trash2 size={17} />} label={t('删除', 'Delete')} title={t('删除当前主题', 'Delete Topic')} danger
          disabled={!editable || isRoot || busy} onClick={() => topic && onDeleteTopic(topic.id)} />
      </RibbonGroup>}

      {tab === 'style' && <RibbonGroup>
        {paletteTrigger('fill', <PaintBucket size={17} />, t('节点填充', 'Fill'), t('节点背景填充色', 'Topic Fill Color'))}
        {pickerTrigger('shape', <Shapes size={17} />, shapeLabel, t('节点形状（方框 / 矩形 / 胶囊 / 椭圆 / 下划线…）', 'Topic Shape (box, rectangle, pill, ellipse, underline…)'))}
        {paletteTrigger('border', <SquareDashed size={17} />, t('边框颜色', 'Border'), t('节点边框颜色', 'Topic Border Color'))}
        {pickerTrigger('borderWidth', <Minus size={17} />, style.borderWidth !== undefined ? `${style.borderWidth}px` : t('边框粗细', 'Border Width'), t('节点边框粗细', 'Border Width'))}
        {pickerTrigger('borderDash', <MoreHorizontal size={17} />, t('边框线型', 'Border Style'), t('节点边框线型', 'Border Style'))}
        {pickerTrigger('fillOpacity', <Shapes size={17} />, style.fillOpacity != null ? `${Math.round(style.fillOpacity * 100)}%` : t('透明度', 'Opacity'), t('节点填充不透明度', 'Fill Opacity'))}
        <RibbonButton icon={<X size={17} />} label={t('清除样式', 'Clear')} title={t('清除当前节点的自定义样式', 'Clear Topic Style')}
          disabled={!editable || busy} onClick={() => { if (topic) { onUpdateTopicStyle(topic.id, null); setMenu(null); } }} />
      </RibbonGroup>}
      {tab === 'style' && <RibbonSeparator />}
      {tab === 'style' && <RibbonGroup>
        {paletteTrigger('branchColor', <GitBranch size={17} />, t('连线颜色', 'Branch Color'), t('分支连线与边框颜色', 'Branch Color'))}
        {pickerTrigger('lineWidth', <Minus size={17} />, style.lineWidth !== undefined ? `${style.lineWidth}px` : t('连线粗细', 'Branch Width'), t('分支连线粗细', 'Branch Line Width'))}
        {pickerTrigger('branchShape', <Waypoints size={17} />, lineShape === 'bezier' ? lineShapeLabel : (lineShapeInfo ? t(lineShapeInfo.zh, lineShapeInfo.en) : lineShapeLabel), t('分支连线形状（曲线 / 直线 / 折线 / 波浪线）', 'Branch Line Shape (curve, straight, elbow, rounded, wave)'))}
        {pickerTrigger('branchDash', <MoreHorizontal size={17} />, t('连线线型', 'Branch Style'), t('分支连线线型', 'Branch Line Style'))}
        <RibbonButton icon={<GitBranch size={17} />} label={t('渐细分支', 'Tapered')} title={isRoot ? t('中心主题没有上级分支', 'The central topic has no incoming branch') : t('渐细有机分支（一级分支默认开启）', 'Tapered organic branch (on by default for level 1)')}
          active={editable && !isRoot ? tapered : undefined} disabled={!editable || isRoot} onClick={() => setStyle({ tapered: !tapered })} />
      </RibbonGroup>}
      {tab === 'style' && <RibbonSeparator />}
      {tab === 'style' && <RibbonGroup>
        <RibbonButton icon={<Palette size={17} />} label={t('主题风格', 'Theme')} title={t('主题与配色方案', 'Theme & Palette')} chevron
          expanded={props.popoverKind === 'theme'} onClick={event => onOpenTheme(event.currentTarget)} />
        <RibbonButton icon={<LayoutGridIcon />} label={t('骨架结构', 'Structure')} title={t('整体骨架结构与当前分支骨架', 'Sheet / Branch Structure')} chevron
          expanded={props.popoverKind === 'structure'} onClick={event => onOpenStructure(event.currentTarget, false)} />
        {pickerTrigger('numbering', <ListTree size={17} />, t('主题编号', 'Numbering'), t('自动为主题添加编号', 'Topic Numbering'))}
        <RibbonButton icon={<Shapes size={17} />} label={t('紧凑布局', 'Compact')} title={t('更紧凑的节点间距', 'Compact Spacing')}
          active={Boolean(options.compact)} disabled={busy} onClick={() => onUpdateSheet({ options: { ...sheet.options, compact: !options.compact } })} />
        <RibbonButton icon={<GitBranch size={17} />} label={t('彩虹分支', 'Rainbow')} title={t('不同分支使用不同颜色', 'Rainbow Branches')}
          active={Boolean(options.rainbow ?? true)} disabled={busy} onClick={() => onUpdateSheet({ options: { ...sheet.options, rainbow: !(options.rainbow ?? true) } })} />
      </RibbonGroup>}

      {tab === 'insert' && <RibbonGroup>
        {topicActions}
        <RibbonButton icon={<Trash2 size={17} />} label={t('删除主题', 'Delete')} title={t('删除当前主题', 'Delete Topic')} danger
          disabled={!editable || isRoot || busy} onClick={() => topic && onDeleteTopic(topic.id)} />
      </RibbonGroup>}
      {tab === 'insert' && <RibbonSeparator />}
      {tab === 'insert' && <RibbonGroup>{annotateActions}</RibbonGroup>}
      {tab === 'insert' && <RibbonSeparator />}
      {tab === 'insert' && <RibbonGroup>
        <RibbonButton icon={<ImagePlus size={17} />} label={hasImage ? t('更换图片', 'Replace Image') : t('插入图片', 'Insert Image')}
          title={t('为当前节点插入图片（PNG / JPG / WebP，自动压缩嵌入）', 'Insert an image into the selected topic (PNG / JPG / WebP)')}
          disabled={!editable || busy} onClick={() => topic && onPickImage(topic.id)} />
        {hasImage && <>
          <RibbonButton icon={<ImageOff size={17} />} label={t('移除图片', 'Remove Image')} title={t('移除当前节点的图片', 'Remove the image from this topic')}
            disabled={!editable || busy} onClick={() => topic && onRemoveImage(topic.id)} />
          <RibbonButton icon={<Shapes size={17} />} label={imagePlacementLabel} title={t('点击切换图片位置：上 → 右 → 下 → 左', 'Click to cycle image placement: top → right → bottom → left')}
            disabled={!editable || busy} onClick={() => topic && onSetImagePlacement(topic.id, nextImagePlacement())} />
        </>}
        <RibbonButton icon={<Link2 size={17} />} label={hasLink ? t('编辑链接', 'Edit Link') : t('插入链接', 'Insert Link')}
          title={t('为当前节点设置超链接', 'Set a hyperlink for the selected topic')} active={editable ? hasLink : undefined}
          disabled={!editable || busy} onClick={event => topic && onEditTopicLink(topic.id, event.currentTarget)} />
        {hasLink && <RibbonButton icon={<X size={17} />} label={t('移除链接', 'Remove Link')} title={t('移除当前节点的超链接', 'Remove the link from this topic')}
          disabled={!editable || busy} onClick={() => topic && onRemoveTopicLink(topic.id)} />}
      </RibbonGroup>}
      {tab === 'insert' && <RibbonSeparator />}
      {tab === 'insert' && <RibbonGroup>
        <RibbonButton icon={<FileText size={17} />} accent label={binding.kind !== 'none' ? t('打开笔记', 'Open Note') : t('绑定笔记', 'Bind Note')}
          title={t('为当前主题打开或创建 1:1 绑定的笔记 (Ctrl+O)', 'Open or create the bound note (Ctrl+O)')}
          disabled={!editable || busy} onClick={() => topic && onOpenOrBindNote(topic.id)} />
        <RibbonButton icon={<Link size={17} />} label={t('笔记绑定', 'Note Binding')} title={t('管理笔记绑定', 'Manage Note Binding')} chevron
          expanded={props.popoverKind === 'binding'} disabled={!editable || busy}
          onClick={event => topic && onManageBinding(topic.id, event.currentTarget)} />
      </RibbonGroup>}
      {tab === 'insert' && <RibbonSeparator />}
      {tab === 'insert' && <RibbonGroup>
        <RibbonButton icon={<CodeXml size={17} />} label={t('实时代码', 'Live Code')} title={t('用 Markdown / Mermaid 实时编辑脑图', 'Edit mind map as Markdown / Mermaid')} disabled={busy}
          onClick={() => onOpenLiveCode('markdown')} />
        <RibbonButton icon={<FileCode2 size={17} />} label="Mermaid" title={t('打开 Mermaid 实时代码', 'Open Mermaid live code')} disabled={busy}
          onClick={() => onOpenLiveCode('mermaid')} />
      </RibbonGroup>}

      {tab === 'view' && <RibbonGroup>
        <RibbonButton icon={<GitBranch size={17} />} label={t('脑图模式', 'Mind Map')} title={t('脑图画布模式', 'Canvas Mode')}
          active={viewMode === 'canvas'} onClick={() => onSetViewMode('canvas')} />
        <RibbonButton icon={<ListTree size={17} />} label={t('大纲模式', 'Outline')} title={t('大纲列表模式', 'Outline Mode')}
          active={viewMode === 'outline'} onClick={() => onSetViewMode('outline')} />
      </RibbonGroup>}
      {tab === 'view' && <RibbonSeparator />}
      {tab === 'view' && <RibbonGroup>
        <RibbonButton icon={<LocateFixed size={17} />} label={t('定位到中心主题', 'Center Root')} title={t('滚动并居中显示中心主题', 'Center the central topic')}
          onClick={() => onRevealTopic(sheet.root.id)} />
        <RibbonButton icon={<Minus size={17} />} label={t('缩小', 'Zoom Out')} title={t('缩小', 'Zoom Out')} disabled={viewMode !== 'canvas'} onClick={onZoomOut} />
        <RibbonButton icon={<span className="mind-rb-zoom">{zoomPct}%</span>} label={t('重置缩放', 'Reset Zoom')} title={t('重置缩放为 100%', 'Reset Zoom to 100%')} disabled={viewMode !== 'canvas'} onClick={onResetZoom} />
        <RibbonButton icon={<Plus size={17} />} label={t('放大', 'Zoom In')} title={t('放大', 'Zoom In')} disabled={viewMode !== 'canvas'} onClick={onZoomIn} />
        <RibbonButton icon={<MapFitSymbol size={17} />} label={t('适应画布', 'Fit')} title={t('适应画布 (Ctrl+0)', 'Fit to View (Ctrl+0)')} disabled={viewMode !== 'canvas'} onClick={onFit} />
      </RibbonGroup>}
      {tab === 'view' && <RibbonSeparator />}
      {tab === 'view' && <RibbonGroup>
        <RibbonButton icon={<Crosshair size={17} />} label={t('查找主题', 'Find Topic')} title={t('按标题查找并定位主题', 'Find and reveal a topic by title')} chevron
          expanded={menu?.id === 'search'} onClick={event => toggle({ id: 'search', kind: 'search', anchor: event.currentTarget })} />
        <RibbonButton icon={<ChevronsUpDown size={17} />} label={t('展开全部', 'Expand All')} title={t('展开全部分支', 'Expand All')} disabled={busy} onClick={onExpandAll} />
        <RibbonButton icon={<ChevronsDownUp size={17} />} label={t('折叠到一级', 'Level 1')} title={t('折叠到一级分支', 'Collapse to Level 1')} disabled={busy} onClick={onCollapseLevelOne} />
      </RibbonGroup>}

      </div>}
    {renderPopover()}
  </header>;
}

function GrowFont() {
  return <span className="mind-rb-glyph" aria-hidden="true">A<small>A</small></span>;
}

function LayoutGridIcon() {
  return <LayoutGrid size={17} strokeWidth={1.8} aria-hidden="true" />;
}

/** Mini preview for each branch line shape offered by the line-shape picker. */
function LineShapePreview({ shape }: { shape: string }) {
  const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return <svg width="30" height="18" viewBox="0 0 30 18" aria-hidden="true">
    {shape === 'bezier' && <path d="M3 14 C 9 14, 11 4, 27 4" {...stroke} />}
    {shape === 'straight' && <path d="M3 14 L 27 4" {...stroke} />}
    {shape === 'elbow' && <path d="M3 14 H 15 V 4 H 27" {...stroke} />}
    {shape === 'roundedElbow' && <path d="M3 14 H 11 Q 15 14 15 10 V 8 Q 15 4 19 4 H 27" {...stroke} />}
    {shape === 'wave' && <path d="M3 10 C 6 3, 9 3, 12 10 S 18 17, 21 10 S 25 6, 27 7" {...stroke} />}
  </svg>;
}

/** Mini outline preview for each topic shape offered by the shape picker. */
function ShapePreview({ shape }: { shape: string }) {
  const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinejoin: 'round' as const };
  return <svg width="30" height="18" viewBox="0 0 30 18" aria-hidden="true">
    {shape === 'rounded' && <rect x="3" y="3" width="24" height="12" rx="4" {...stroke} />}
    {shape === 'rectangle' && <rect x="3" y="3" width="24" height="12" rx="0.8" {...stroke} />}
    {shape === 'pill' && <rect x="2" y="3" width="26" height="12" rx="6" {...stroke} />}
    {shape === 'ellipse' && <ellipse cx="15" cy="9" rx="12" ry="6.2" {...stroke} />}
    {shape === 'diamond' && <path d="M15 2 L28 9 L15 16 L2 9 Z" {...stroke} />}
    {shape === 'hexagon' && <path d="M8 3 H22 L28 9 L22 15 H8 L2 9 Z" {...stroke} />}
    {shape === 'underline' && <path d="M4 14 H26" {...stroke} strokeLinecap="round" />}
    {shape === 'none' && <path d="M4 14 H26" fill="none" stroke="currentColor" strokeWidth="1.1" strokeDasharray="2 3" strokeLinecap="round" opacity="0.55" />}
  </svg>;
}