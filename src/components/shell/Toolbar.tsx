import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ChevronDown, ChevronLeft, CircleEllipsis, CircleX, Plus, Search, SquarePen, Workflow, Grid2X2, Undo2, Lock, LockOpen, Sparkles } from 'lucide-react';
import { usePersistedFlag } from '../common/usePersistedFlag';
import { SidebarLeftSymbol } from '../sidebar/ui';
import { IconButton } from '../common/IconButton';
import { Dropdown } from '../common/Dropdown';
import type { MenuItem } from '../common/Dropdown';
import { shortcutLabel } from '../../api';
import { isMac, modifierLabel } from '../common/models';
import { useLanguage } from '../common/useLanguage';
import type { EditorCommandName } from '../editor/types';
import { buildInsertItems } from '../editor/insertMenu';

interface Props {
  sidebarVisible: boolean; inspectorVisible: boolean; canEdit: boolean; showEditorTools: boolean; canGoBack: boolean;
  readOnlyMode?: boolean; canToggleReadOnly?: boolean; onToggleReadOnly?: () => void;
  canConvertToPage: boolean; onConvertToPage: () => void; onCompileToPad: () => void;
  showInspectorToggle?: boolean; showNewNote: boolean; zoomScale?: number; searchOpen?: boolean;
  searchQuery: string; searchCount: number; onClearSearch: () => void;
  nodeFlowLabel?: string;
  aiVisible?: boolean; onToggleAi?: () => void;
  onSidebar: () => void; onInspector: () => void; onBack: () => void; onNew: () => void; onSearch: () => void;
  onEditorCommand: (command: EditorCommandName, value?: unknown) => void; moreItems: MenuItem[];
}
type SearchSize = 'full' | 'compact' | 'minimal';

export function Toolbar({
  sidebarVisible, inspectorVisible, canEdit, showEditorTools, canGoBack, canConvertToPage,
  readOnlyMode = false, canToggleReadOnly = false, onToggleReadOnly,
  onConvertToPage, onCompileToPad, showInspectorToggle = showEditorTools, showNewNote, zoomScale = 1, searchOpen = false, searchQuery, searchCount, onClearSearch, nodeFlowLabel,
  onSidebar, onInspector, onBack, onNew, onSearch, onEditorCommand, moreItems, aiVisible = false, onToggleAi,
}: Props) {
  const t = useLanguage(), modifier = modifierLabel(), mac = isMac();
  const toolbar = useRef<HTMLElement>(null), navigation = useRef<HTMLDivElement>(null), actions = useRef<HTMLDivElement>(null);
  const scale = Math.min(1.12, Math.max(.95, Number.isFinite(zoomScale) ? zoomScale : 1));
  const [collapsed, setCollapsed] = usePersistedFlag('note.ui.mainToolbarCollapsed', false);
  const [searchLayout, setSearchLayout] = useState({ size: 'full' as SearchSize, minWidth: 218, maxWidth: 268 });
  // Keep the centered search pill from overlapping the labeled actions on narrow windows.
  const [searchShift, setSearchShift] = useState(0);
  useEffect(() => {
    const root = toolbar.current, left = navigation.current, right = actions.current;
    if (!root || !left || !right) return;
    let frame = 0;
    // Widths come from ResizeObserver entries (measured after layout), so the toolbar never
    // forces a synchronous reflow of the document during commit.
    const widths = { root: 0, left: 0, right: 0 };
    const apply = () => {
      frame = 0;
      const rootWidth = widths.root || root.clientWidth;
      if (!rootWidth) return;
      const style = getComputedStyle(root);
      const padding = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight);
      const gap = Number.parseFloat(style.columnGap) || 0;
      const leftWidth = widths.left || left.offsetWidth;
      const rightWidth = widths.right || right.offsetWidth;
      const leftInset = Number.parseFloat(style.paddingLeft) + leftWidth;
      const rightInset = Number.parseFloat(style.paddingRight) + rightWidth;
      const occupied = window.innerWidth <= 600 ? padding : 2 * Math.max(leftInset, rightInset) + gap * 2;
      const available = Math.max(0, rootWidth - occupied);
      const size: SearchSize = available >= Math.round(218 * scale) ? 'full'
        : available >= Math.round(146 * scale) ? 'compact' : 'minimal';
      const minimum = Math.round((size === 'full' ? 218 : size === 'compact' ? 146 : 84) * scale);
      const maximum = Math.round((size === 'full' ? 268 : size === 'compact' ? 184 : 132) * scale);
      const maxWidth = Math.min(maximum, Math.max(minimum, Math.floor(available)));
      setSearchLayout(previous => previous.size === size && previous.minWidth === minimum && previous.maxWidth === maxWidth
        ? previous : { size, minWidth: minimum, maxWidth });
      // The pill is centered when there is room; on narrow windows nudge it left so it clears the action buttons.
      const centeredLeft = rootWidth / 2 - minimum / 2;
      const clearance = Math.max(gap, 8) + 8;
      const allowedLeft = leftInset + clearance;
      const allowedRight = rootWidth - rightInset - clearance;
      let shift = centeredLeft + minimum > allowedRight ? allowedRight - (centeredLeft + minimum) : 0;
      if (centeredLeft + shift < allowedLeft) shift = allowedLeft - centeredLeft;
      shift = Math.round(shift);
      setSearchShift(previous => previous === shift ? previous : shift);
    };
    const schedule = () => {
      if (frame) return;
      if (typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(apply);
      else frame = window.setTimeout(apply, 0) as unknown as number;
    };
    if (typeof ResizeObserver === 'undefined') {
      widths.root = root.clientWidth; widths.left = left.offsetWidth; widths.right = right.offsetWidth;
      schedule();
      return () => { if (frame) { cancelAnimationFrame(frame); window.clearTimeout(frame); } };
    }
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const inline = entry.borderBoxSize?.[0]?.inlineSize ?? entry.contentRect.width;
        if (entry.target === root) widths.root = inline;
        else if (entry.target === left) widths.left = inline;
        else if (entry.target === right) widths.right = inline;
      }
      schedule();
    });
    observer.observe(root); observer.observe(left); observer.observe(right);
    return () => { observer.disconnect(); if (frame) { cancelAnimationFrame(frame); window.clearTimeout(frame); } };
  }, [collapsed, scale]);
  const insert: MenuItem[] = [
    ...buildInsertItems(t, (command, value) => onEditorCommand(command, value)),
    { id: 'd-page', separator: true }, { id: 'page-tools', section: t('页面', 'Page') },
    { id: 'convert-page', label: t('转为块页面…', 'Convert to Block Page…'), icon: <Grid2X2 size={12.5} />, disabled: !canConvertToPage, onSelect: onConvertToPage },
    { id: 'compile-pad', label: t('编译为画板…', 'Compile to Canvas…'), icon: <Workflow size={12.5} />, disabled: !canEdit, onSelect: onCompileToPad },
  ];
  const searchLabel = searchLayout.size === 'full' ? t('搜索笔记、画板与图谱…', 'Search notes, Pad & Map…')
    : searchLayout.size === 'compact' ? t('搜索…', 'Search…') : t('搜索', 'Search');
  const searchHint = t('搜索笔记、画板与图谱', 'Search notes, Pad & Map')
    + ' (' + shortcutLabel('K') + ' / ' + shortcutLabel('O') + ' / ' + shortcutLabel('F', { shift: true }) + ')';
  const clearSearchLabel = t('清除当前搜索与筛选', 'Clear search and filters');
  // Collapsed: keep a thin, always-visible handle so the toolbar can be restored manually.
  if (collapsed) {
    return <header className="ax-toolbar is-collapsed" data-tauri-drag-region>
      <button type="button" className="ax-toolbar-expand" onClick={() => setCollapsed(false)}
        title={t('展开顶部工具栏', 'Expand Toolbar')} aria-label={t('展开顶部工具栏', 'Expand Toolbar')} aria-expanded={false}>
        <ChevronDown size={13} strokeWidth={2.2} aria-hidden="true" />
        <span>{t('展开工具栏', 'Show Toolbar')}</span>
      </button>
    </header>;
  }
  // The search backdrop starts below this toolbar. Dismiss it before other toolbar actions run.
  return <header ref={toolbar} className="ax-toolbar" data-tauri-drag-region onPointerDownCapture={event => {
    if (searchOpen && event.target instanceof Element && !event.target.closest('.ax-toolbar-search-trigger')) onSearch();
  }}>
    <div ref={navigation} className="ax-toolbar-navigation">
      <IconButton className="ax-toolbar-toned ax-tone-blue" label={(sidebarVisible ? t('隐藏侧边栏', 'Hide Sidebar') : t('显示侧边栏', 'Show Sidebar')) + ' (' + shortcutLabel('S', { alt: true }) + ')'}
        active={sidebarVisible} onClick={onSidebar}><SidebarLeftSymbol size={16.5} strokeWidth={sidebarVisible ? 1.7 : 1.45} /></IconButton>
      {(canGoBack || nodeFlowLabel) && <IconButton className="ax-toolbar-toned ax-tone-indigo" label={(nodeFlowLabel ? t('返回节点流图 · ', 'Back to Node Flow · ') + nodeFlowLabel : t('返回上一篇', 'Back')) + ' (' + modifier + '[)'}
        active={!!nodeFlowLabel} disabled={!canGoBack} onClick={onBack}>{nodeFlowLabel ? <Undo2 size={16.5} strokeWidth={1.85} /> : <ChevronLeft size={17} strokeWidth={1.6} />}</IconButton>}
      <span className="ax-toolbar-window-title" data-tauri-drag-region>Note</span>
    </div>
    <div className="ax-toolbar-search-slot" style={searchShift ? { transform: `translateX(calc(-50% + ${searchShift}px))` } : undefined}>
      <div data-size={searchLayout.size} className={'ax-toolbar-search' + (searchOpen ? ' is-active' : '') + (searchQuery ? ' has-query' : '')}
        style={{ minWidth: searchLayout.minWidth, maxWidth: searchLayout.maxWidth, height: Math.round(32 * scale), '--ax-search-scale': scale } as CSSProperties}>
        <button type="button" className="ax-toolbar-search-trigger" onClick={onSearch} title={searchHint}
          aria-label={t('全局搜索', 'Global Search')} aria-haspopup="dialog" aria-expanded={searchOpen}
          aria-keyshortcuts={mac ? 'Meta+K Meta+O Meta+Shift+F' : 'Control+K Control+O Control+Shift+F'}>
          <Search size={12.5 * scale} aria-hidden="true" /><span>{searchQuery || searchLabel}</span>
          {searchQuery ? <output>{searchCount}</output> : searchLayout.size !== 'minimal' && <kbd>{modifier}K</kbd>}
        </button>
        {searchQuery && <button type="button" className="ax-toolbar-search-clear" title={clearSearchLabel} aria-label={clearSearchLabel} onClick={onClearSearch}><CircleX size={12.5 * scale} /></button>}
      </div>
    </div>
    <div ref={actions} className="ax-toolbar-actions">
      {showNewNote && <IconButton className="ax-toolbar-labeled ax-toolbar-toned ax-tone-blue" label={t('新建笔记', 'New Note') + ' (' + modifier + 'N)'} onClick={onNew}>
        <SquarePen size={16.5} strokeWidth={1.5} /><span className="ax-toolbar-label" aria-hidden="true">{t('新建', 'New')}</span></IconButton>}
      {showEditorTools && <>
        <IconButton className={`ax-toolbar-labeled ax-toolbar-toned ${readOnlyMode ? 'ax-tone-amber' : 'ax-tone-green'}`} label={readOnlyMode
          ? t('只读模式 · 点击切换为编辑', 'Read-only · Switch to Edit')
          : t('编辑模式 · 点击切换为只读', 'Editing · Switch to Read-only')}
          active={readOnlyMode} disabled={!canToggleReadOnly} onClick={() => onToggleReadOnly?.()}>
          {readOnlyMode ? <Lock size={16.5} strokeWidth={1.65} /> : <LockOpen size={17} strokeWidth={1.55} />}
          <span className="ax-toolbar-label" aria-hidden="true">{readOnlyMode ? t('只读', 'Read-only') : t('编辑', 'Edit')}</span>
        </IconButton>
        <Dropdown className="ax-toolbar-labeled ax-toolbar-toned ax-tone-violet" label={t('插入', 'Insert')} disabled={!canEdit}
          trigger={<><Plus size={17} strokeWidth={1.7} /><span className="ax-toolbar-label" aria-hidden="true">{t('插入', 'Insert')}</span></>} items={insert}
          help={t('插入多维表格、思维导图、画板、公式、附件等内容', 'Insert bitable views, mind maps, canvases, equations, attachments and more')}
          minWidth={300} maxWidth={360} maxHeight={680} resignFirstResponderOnOpen={false} />
      </>}
      {onToggleAi && <IconButton className="ax-toolbar-ai ax-toolbar-labeled ax-toolbar-toned ax-tone-cyan" label={aiVisible ? t('隐藏 AI 助手', 'Hide AI Assistant') : t('打开 AI 助手', 'Open AI Assistant')}
        active={aiVisible} onClick={onToggleAi}><Sparkles size={16.5} strokeWidth={1.6} /><span className="ax-toolbar-label" aria-hidden="true">{t('AI 助手', 'AI')}</span></IconButton>}
      {showInspectorToggle && <IconButton className="ax-toolbar-inspector ax-toolbar-labeled ax-toolbar-toned ax-tone-cyan" label={t('切换右侧检查器', 'Toggle Inspector') + ' (' + shortcutLabel('I', { alt: true }) + ')'}
        active={inspectorVisible} onClick={onInspector}><SidebarLeftSymbol size={17} strokeWidth={inspectorVisible ? 1.85 : 1.5} /><span className="ax-toolbar-label" aria-hidden="true">{t('检查器', 'Inspector')}</span></IconButton>}
      <Dropdown className="ax-toolbar-more ax-toolbar-labeled ax-toolbar-toned ax-tone-indigo" label={t('更多操作', 'More Actions')} trigger={<><CircleEllipsis size={17.5} strokeWidth={1.5} /><span className="ax-toolbar-label" aria-hidden="true">{t('更多', 'More')}</span></>}
        help={t('更多操作（模板、画廊、专注模式、锁定、导出、删除）', 'More Actions (Templates, Gallery, Focus, Lock, Export, Delete)')} items={moreItems} minWidth={288} maxWidth={340} maxHeight={780} resignFirstResponderOnOpen />
      <button type="button" className="ax-toolbar-collapse ax-toolbar-collapse-end ax-toolbar-toned ax-tone-slate" aria-expanded={true}
        title={t('收起顶部工具栏，释放更多空间', 'Collapse toolbar to free up space')}
        aria-label={t('收起顶部工具栏', 'Collapse Toolbar')} onClick={() => setCollapsed(true)}>
        <ChevronDown size={15} strokeWidth={2} aria-hidden="true" />
        <span>{t('收起', 'Collapse')}</span>
      </button>
    </div>
  </header>;
}
