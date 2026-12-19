import { useCallback, useState } from 'react';
import { ChevronDown, MoreHorizontal, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../common/Dialog';
import { useLanguage } from '../common/useLanguage';
import { useWorkspaceStore } from '../../store';
import { withWorkspaceWriteBarrier } from '../../store/transitions';
import { anchorAt, SidebarMenu } from '../sidebar/ui';
import type { MenuAnchor, SidebarMenuItem } from '../sidebar/ui';
import { renameItem } from '../sidebar/sidebarApi';
import type { TreeRow } from '../sidebar/model';
import { workspaceApi } from '../workspace/api';
import { STUDIO_PAGE_SPECS } from '../workspace/studioPageCatalog';
import type { StudioPageKind } from '../workspace/studioPageCatalog';
import { PAD_CODE_DIAGRAM_SPECS, PAD_DIAGRAM_CATEGORIES } from '../pad/padDiagramCatalog';
import type { PadCodeDiagramType } from '../pad/padDiagramCatalog';
import { assertPadStore, padStoreVersion } from '../pad/padStore';
import { deletePad, updatePadFields } from '../pad/padSessions';
import { createCodeDiagramEntry, createStudioPageEntry } from './actions';
import { notifyCodePagesChanged, useCodePagesCatalog } from './catalog';
import type { CodePageEntry } from './catalog';
import { DiagramKindChip, DocChip, StudioKindChip } from './ui';
import './codepages.css';

type MenuState =
  | { anchor: MenuAnchor; kind: 'new' }
  | { anchor: MenuAnchor; kind: 'row'; entry: CodePageEntry }
  | null;

export function CodePagesSidebar({ onNotice, onError = () => undefined }: { onNotice?: (message: string) => void; onError?: (message: string) => void }) {
  const t = useLanguage();
  const english = t('中文', 'EN') === 'EN';
  const { entries, error, reload } = useCodePagesCatalog();
  const selectedId = useWorkspaceStore(state => state.selectedBySection.code);
  const [menu, setMenu] = useState<MenuState>(null);
  const [renaming, setRenaming] = useState<{ entry: CodePageEntry; value: string } | null>(null);
  const [deleting, setDeleting] = useState<CodePageEntry | null>(null);
  const [busy, setBusy] = useState(false);

  const titleOf = useCallback((entry: CodePageEntry) => entry.title || (english ? entry.fallbackTitleEn : entry.fallbackTitleZh), [english]);

  const selectEntry = useCallback((id: string) => {
    void withWorkspaceWriteBarrier(() => {
      const state = useWorkspaceStore.getState();
      if (state.section === 'code') state.select(id);
    }).catch((failure: unknown) => onError(failure instanceof Error ? failure.message : String(failure)));
  }, [onError]);

  const createStudio = (kind: StudioPageKind) => {
    if (busy) return;
    setBusy(true);
    void createStudioPageEntry(kind, english)
      .catch((failure: unknown) => onError(failure instanceof Error ? failure.message : String(failure)))
      .finally(() => setBusy(false));
  };

  const createDiagram = (type: PadCodeDiagramType) => {
    if (busy) return;
    setBusy(true);
    void createCodeDiagramEntry(type, english)
      .catch((failure: unknown) => onError(failure instanceof Error ? failure.message : String(failure)))
      .finally(() => setBusy(false));
  };

  const commitRename = async () => {
    const current = renaming;
    if (!current) return;
    const nextTitle = current.value.trim();
    const oldTitle = current.entry.title;
    setRenaming(null);
    if (nextTitle === oldTitle) return;
    try {
      await withWorkspaceWriteBarrier(async () => {
        if (current.entry.source === 'studio') {
          await renameItem({ kind: 'notion', id: current.entry.id } as TreeRow, nextTitle, current.entry.updatedAt);
        } else {
          const store = padStoreVersion();
          assertPadStore(store);
          await updatePadFields(current.entry.id, { title: nextTitle }, { updatedAt: current.entry.diagramVersion });
        }
        useWorkspaceStore.getState().refresh();
      });
      notifyCodePagesChanged();
    } catch (failure) {
      onError(failure instanceof Error ? failure.message : String(failure));
    }
  };

  const confirmDelete = async () => {
    const target = deleting;
    if (!target) return;
    setDeleting(null);
    try {
      await withWorkspaceWriteBarrier(async () => {
        if (target.source === 'studio') {
          await workspaceApi.deletePage(target.id);
        } else {
          const store = padStoreVersion();
          assertPadStore(store);
          await deletePad(target.id, { updatedAt: target.diagramVersion });
        }
        const state = useWorkspaceStore.getState();
        if (state.section === 'code' && state.selectedBySection.code === target.id) {
          const remaining = (entries ?? []).filter(entry => entry.id !== target.id);
          state.select(remaining[0]?.id ?? null);
        }
        state.refresh();
      });
    } catch (failure) {
      // Keep the dialog dismissed but surface the real failure; no false success notice.
      onError(failure instanceof Error ? failure.message : String(failure));
      void reload();
      return;
    }
    notifyCodePagesChanged();
    onNotice?.(t('已删除“' + titleOf(target) + '”', 'Deleted “' + titleOf(target) + '”'));
  };

  const newMenuItems = (): SidebarMenuItem[] => [
    { type: 'label', label: t('实时渲染页面', 'Live Preview Pages') },
    ...STUDIO_PAGE_SPECS.map(spec => ({
      label: t(spec.menuLabelZh, spec.menuLabelEn),
      icon: <StudioKindChip kind={spec.kind} size="sm" />,
      onSelect: () => createStudio(spec.kind),
    })),
    { type: 'separator' },
    ...PAD_DIAGRAM_CATEGORIES.flatMap(category => {
      const specs = PAD_CODE_DIAGRAM_SPECS.filter(spec => spec.category === category.id);
      if (!specs.length) return [];
      const children: SidebarMenuItem[] = specs.map(spec => ({
        label: t(spec.labelZh, spec.labelEn),
        icon: <DocChip tone={spec.accentHex} icon={spec.icon} size="sm" />,
        onSelect: () => createDiagram(spec.type),
      }));
      return [{ type: 'label' as const, label: t(category.labelZh, category.labelEn) }, ...children];
    }),
  ];

  const rowMenuItems = (entry: CodePageEntry): SidebarMenuItem[] => [
    {
      label: t('重命名', 'Rename'), tone: 'amber', icon: <Pencil size={14} />,
      onSelect: () => setRenaming({ entry, value: titleOf(entry) }),
    },
    { type: 'separator' },
    {
      label: t('删除', 'Delete'), tone: 'red', icon: <Trash2 size={14} />, destructive: true,
      onSelect: () => setDeleting(entry),
    },
  ];

  const studioEntries = (entries ?? []).filter(entry => entry.source === 'studio');
  const diagramEntries = (entries ?? []).filter(entry => entry.source === 'diagram');

  const renderGroup = (label: string, list: CodePageEntry[]) => <section className="ax-code-group" aria-label={label}>
    <div className="ax-code-group-head">
      <span>{label}</span>
      <span className="ax-code-group-count">{list.length}</span>
    </div>
    {list.length === 0
      ? <p className="ax-code-empty">{t('还没有内容，点击上方“新建”开始。', 'Nothing here yet — use “New” above to start.')}</p>
      : list.map(entry => {
        const selected = entry.id === selectedId;
        const isRenaming = renaming?.entry.id === entry.id;
        const title = titleOf(entry);
        if (isRenaming) {
          return <div key={entry.id} className="ax-code-row is-renaming">
            {entry.source === 'studio' ? <StudioKindChip kind={entry.studioKind!} size="md" /> : <DiagramKindChip type={entry.diagramType} size="md" />}
            <input className="ax-code-rename-input" autoFocus value={renaming.value} aria-label={t('重命名', 'Rename')}
              onChange={event => setRenaming({ entry, value: event.currentTarget.value })}
              onBlur={() => { void commitRename(); }}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                if (event.key === 'Enter') { event.preventDefault(); void commitRename(); }
                else if (event.key === 'Escape') { event.preventDefault(); setRenaming(null); }
              }} />
          </div>;
        }
        return <div key={entry.id} className={'ax-code-row' + (selected ? ' is-selected' : '')}
          role="button" tabIndex={0} aria-current={selected || undefined} title={title}
          onClick={() => selectEntry(entry.id)}
          onDoubleClick={() => setRenaming({ entry, value: title })}
          onContextMenu={event => { event.preventDefault(); setMenu({ anchor: { left: event.clientX, top: event.clientY, bottom: event.clientY }, kind: 'row', entry }); }}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectEntry(entry.id); }
            else if (event.key === 'F2') { event.preventDefault(); setRenaming({ entry, value: title }); }
          }}>
          {entry.source === 'studio'
            ? <StudioKindChip kind={entry.studioKind!} size="md" />
            : <DiagramKindChip type={entry.diagramType} size="md" />}
          <span className="ax-code-row-text">
            <span className="ax-code-row-title">{title}</span>
            <span className="ax-code-row-meta">{t(entry.kindLabelZh, entry.kindLabelEn)}</span>
          </span>
          <button type="button" className="ax-code-row-more" aria-label={t('更多操作：', 'More actions: ') + title} aria-haspopup="menu"
            onClick={event => { event.stopPropagation(); const el = event.currentTarget; setMenu(prev => prev?.anchor.trigger === el ? null : { anchor: anchorAt(el, true), kind: 'row', entry }); }}>
            <MoreHorizontal size={14} />
          </button>
        </div>;
      })}
  </section>;

  return <section className="ax-sidebar-panel ax-tree-sidebar ax-code-sidebar" data-sidebar-section="code" data-workspace-focus="tree" aria-label={t('代码页面', 'Code Pages')}
    onContextMenu={event => {
      if ((event.target as HTMLElement).closest('.ax-code-row')) return;
      event.preventDefault(); event.stopPropagation();
      setMenu({ anchor: { left: event.clientX, top: event.clientY, bottom: event.clientY }, kind: 'new' });
    }}>
    <header className="ax-sidebar-header">
      <h2>{t('代码页面', 'Code Pages')}</h2>
      <div className="ax-sidebar-header-actions">
        <button type="button" className="ax-sidebar-icon-button" title={t('刷新列表', 'Refresh List')} aria-label={t('刷新列表', 'Refresh List')}
          onClick={() => { void reload(); }}><RefreshCw size={14} /></button>
      </div>
    </header>
    <div className="ax-sidebar-create-row ax-code-create-row">
      <button type="button" disabled={busy} aria-haspopup="menu" aria-label={t('新建代码页面', 'New Code Page')}
        onClick={event => { const el = event.currentTarget; setMenu(prev => prev?.anchor.trigger === el ? null : { anchor: anchorAt(el), kind: 'new' }); }}>
        <Plus className="ax-create-plus" strokeWidth={2.4} /><span>{t('新建代码页面', 'New Code Page')}</span>
        <ChevronDown size={11} strokeWidth={2.2} style={{ opacity: 0.55, marginLeft: -2 }} />
      </button>
    </div>
    <div className="ax-sidebar-hairline" />
    {error && <div className="ax-sidebar-error" role="alert"><span>{error}</span><button type="button" onClick={() => { void reload(); }}>{t('重试', 'Retry')}</button></div>}
    <div className="ax-code-scroll">
      {entries === null && !error && <p className="ax-code-loading">{t('加载中…', 'Loading…')}</p>}
      {entries !== null && <>
        {renderGroup(t('实时渲染', 'Live Preview'), studioEntries)}
        {renderGroup(t('代码绘图', 'Code Diagrams'), diagramEntries)}
      </>}
    </div>
    {menu?.kind === 'new' && <SidebarMenu anchor={menu.anchor} items={newMenuItems()} onClose={() => setMenu(null)} width={248} />}
    {menu?.kind === 'row' && <SidebarMenu anchor={menu.anchor} items={rowMenuItems(menu.entry)} onClose={() => setMenu(null)} width={184} />}
    {deleting && <ConfirmDialog title={t('删除“' + titleOf(deleting) + '”？', 'Delete “' + titleOf(deleting) + '”?')}
      description={deleting.source === 'studio'
        ? t('页面会移入最近删除，可在那里恢复。', 'The page moves to Recently Deleted, where you can restore it.')
        : t('代码绘图会被永久删除，且无法恢复。', 'The code diagram is deleted permanently and cannot be restored.')}
      confirmLabel={t('删除', 'Delete')} destructive
      onClose={() => setDeleting(null)} onConfirm={confirmDelete} />}
  </section>;
}