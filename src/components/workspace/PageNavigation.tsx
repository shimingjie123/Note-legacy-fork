import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Files, FilePlus2, FileText, Folder, House, ListTree, MoreHorizontal, PanelRightClose, Plus } from 'lucide-react';
import { PageBadge } from '../common/PageBadge';
export { PageBadge } from '../common/PageBadge';
import type { TreeNode } from '../../types/tree';
import { useWorkspaceStore, withWorkspaceWriteBarrier } from '../../store';
import { buildPageCreationItems } from '../sidebar/pageMenuItems';
import { anchorAt, SidebarMenu } from '../sidebar/ui';
import type { MenuAnchor } from '../sidebar/ui';
import { getStudioPageKind } from './studioPageCatalog';
import type { StudioPageKind } from './studioPageCatalog';
import type { BlockPage, PageBlock } from './domain';
import { walkBlocks } from './blockTreeModel';
import { IconButton, MenuRow, Popover, t } from './ui';
import { assertWorkspaceGeneration, workspaceGeneration } from './lifecycle';
import './page-navigation.css';

export interface PageCatalog {
  tree: TreeNode[];
  folders: { id: string; parentId?: string | null; name: string; icon?: string }[];
  defaultFolderId?: string;
}
interface Destination { id: string; kind: 'notes' | 'notion' | 'folder'; title: string; icon?: string; isLocked?: boolean }
export type SubpageCreateOption = { kind: 'notes' } | { kind: 'notion'; studioKind?: StudioPageKind };
export interface PageNavigationProps {
  catalog: PageCatalog;
  onNavigate: (id: string | null) => void;
  onOpenNote: (id: string) => void;
  onCreateChild: (option?: SubpageCreateOption) => void;
  creating: boolean;
}
const key = (ref: Pick<Destination, 'kind' | 'id'>) => ref.kind + ':' + ref.id.toUpperCase();
const title = (entry: Destination) => entry.title?.trim() || t('无标题页面', 'Untitled Page');

export function usePageRelations(page: BlockPage, catalog: PageCatalog) {
  return useMemo(() => {
    const active = catalog.tree.filter(entry => !entry.isDeleted);
    const lookup = new Map(active.map(entry => [key(entry), entry]));
    const current = key({ id: page.id, kind: 'notion' });
    const children = active.filter(entry => entry.parent && key(entry.parent) === current)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const ancestors: Destination[] = [];
    const visited = new Set([current]);
    const entry = lookup.get(current);
    let cursor = entry?.parent;
    while (cursor && !visited.has(key(cursor))) {
      visited.add(key(cursor));
      const parent = lookup.get(key(cursor));
      if (!parent) break;
      ancestors.push(parent); cursor = parent.parent;
    }
    let folderId: string | null | undefined = entry?.folderId ?? page.folderId;
    while (folderId && folderId !== catalog.defaultFolderId && !visited.has(folderId)) {
      visited.add(folderId);
      const folder = catalog.folders.find(item => item.id === folderId);
      if (!folder) break;
      ancestors.push({ ...folder, kind: 'folder', title: folder.name });
      folderId = folder.parentId;
    }
    return { ancestors: ancestors.reverse(), children };
  }, [catalog, page.id, page.folderId]);
}

/** Same scalar ranges and punctuation boundaries as BlockTreeEngine.computeStats. */
export function pageMetrics(blocks: PageBlock[]) {
  const all = walkBlocks(blocks);
  let words = 0, todos = 0, done = 0;
  for (const block of all) {
    if (block.type === 'todo') { todos++; if (block.isChecked) done++; }
    const text = block.text || (block.richRuns.length ? block.richRuns.map(run => run.text).join('') : block.bookmarkURL || '');
    let inWord = false;
    for (const scalar of text) {
      if (/[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/u.test(scalar)) { words++; inWord = false; }
      else if (/[\p{White_Space}\p{Punctuation}]/u.test(scalar)) inWord = false;
      else if (!inWord) { words++; inWord = true; }
    }
  }
  return { words, minutes: Math.max(1, Math.ceil(words / 240)), todos, done, blocks: all.length };
}
function DestinationIcon({ entry }: { entry: Destination }) {
  if (entry.kind === 'folder') return <Folder size={14} />;
  if (entry.kind === 'notes') return <PageBadge icon={entry.isLocked ? 'lock.doc' : 'note.text'} />;
  return <PageBadge icon={entry.icon} />;
}
interface RouteProps { onNavigate: (id: string | null) => void; onOpenNote: (id: string) => void }
function follow(entry: Destination, routing: RouteProps) {
  if (entry.kind === 'notes') routing.onOpenNote(entry.id);
  else routing.onNavigate(entry.id);
}
export function PageBreadcrumbs({ page, ancestors, onError, ...routing }: RouteProps & {
  page: BlockPage; ancestors: Destination[]; onError: (error: unknown) => void;
}) {
  const back = useWorkspaceStore(s => s.canNavigateBack), forward = useWorkspaceStore(s => s.canNavigateForward);
  const navigateHistory = (direction: 'navigateBack' | 'navigateForward') => {
    const generation = workspaceGeneration();
    void withWorkspaceWriteBarrier(() => {
      assertWorkspaceGeneration(generation); useWorkspaceStore.getState()[direction]();
    }).catch(onError);
  };
  const explicitIcon = page.icon && !['doc', 'doc.text', 'doc.richtext', 'note.text'].includes(page.icon);
  return <nav className="ax-page-navigation" aria-label={t('页面导航', 'Page navigation')}>
    <div className="ax-page-history">
      <IconButton icon={ChevronLeft} label={t('后退', 'Back')} disabled={!back} onClick={() => navigateHistory('navigateBack')} />
      <IconButton icon={ChevronRight} label={t('前进', 'Forward')} disabled={!forward} onClick={() => navigateHistory('navigateForward')} />
    </div>
    <i className="ax-page-nav-divider" />
    <div className="ax-page-crumbs">
      <IconButton icon={House} label={t('页面主页', 'Pages Home')} onClick={() => routing.onNavigate(null)} />
      {ancestors.length > 0 && <><div className="ax-page-ancestors">{ancestors.map(entry => <div key={key(entry)}>
        <span>/</span><button onClick={() => follow(entry, routing)} title={title(entry)}>
          {!!entry.icon && !['doc', 'doc.text', 'doc.richtext', 'note.text'].includes(entry.icon) && <DestinationIcon entry={entry} />}
          <span>{title(entry)}</span></button></div>)}</div>
        <div className="ax-page-ancestors-menu"><span>/</span><Popover label={<MoreHorizontal size={14} />} title={t('上级页面和文件夹', 'Parent Pages & Folders')}>
          {close => ancestors.map(entry => <MenuRow key={key(entry)} onClick={() => { follow(entry, routing); close(); }}>{title(entry)}</MenuRow>)}
        </Popover></div></>}
      <span>/</span><strong aria-current="page" title={page.title}>{explicitIcon && <PageBadge icon={page.icon} size={14} />}
        <span>{page.title?.trim() || t('无标题页面', 'Untitled Page')}</span></strong>
    </div>
  </nav>;
}
export function SubpageIndex({ entries, readOnly, onCreateChild, creating, ...routing }: RouteProps & {
  entries: Destination[]; readOnly: boolean; onCreateChild: (option?: SubpageCreateOption) => void; creating: boolean;
}) {
  const [addAnchor, setAddAnchor] = useState<MenuAnchor | null>(null);
  const closeAddAnchor = useCallback(() => setAddAnchor(null), []);
  if (!entries.length) return null;
  return <section className="ax-page-child-strip" aria-label={t('子页面索引', 'Subpages')}>
    <header><Files size={13} strokeWidth={1.7} aria-hidden="true" /><span>{t('子页面索引', 'Subpages')}</span><small>{entries.length}</small>
      {!readOnly && <button type="button" aria-haspopup="menu" aria-expanded={Boolean(addAnchor)} disabled={creating}
        onClick={event => {
          const el = event.currentTarget;
          setAddAnchor(prev => prev ? null : { ...anchorAt(el), trigger: el });
        }}>
        <Plus size={11} strokeWidth={2.6} />{t('新建子页', 'Add Subpage')}
      </button>}
      {addAnchor && <SidebarMenu
        anchor={addAnchor}
        width={198}
        onClose={closeAddAnchor}
        items={[
          { label: t('新建子笔记', 'New Subnote'), icon: <FileText size={14} />, onSelect: () => onCreateChild({ kind: 'notes' }) },
          {
            label: t('新建子页面', 'New Subpage'),
            icon: <FilePlus2 size={14} />,
            submenuWidth: 226,
            children: buildPageCreationItems({
              t,
              onCreateBlockPage: () => onCreateChild({ kind: 'notion' }),
            }),
          },
        ]}
      />}
    </header>
    <div>{entries.map(entry => {
      const studioKind = entry.kind === 'notion' ? getStudioPageKind({ icon: entry.icon }) : null;
      const badge = entry.kind === 'notes'
        ? t('笔记', 'Note')
        : studioKind === 'html' ? 'HTML'
        : studioKind === 'markdown' ? 'MD'
        : studioKind === 'svg' ? 'SVG'
        : studioKind === 'latex' ? 'LaTeX'
        : studioKind === 'slides' ? t('幻灯片', 'Slides')
        : studioKind === 'data' ? t('数据', 'Data')
        : t('页面', 'Page');
      return <button key={key(entry)} aria-label={title(entry)} onClick={() => follow(entry, routing)}>
        <i><DestinationIcon entry={entry} /></i><span>{title(entry)}</span>
        <small>{badge}</small><ChevronRight size={11} strokeWidth={2.5} />
      </button>;
    })}</div>
  </section>;
}
/** Docked right-hand table of contents for block documents (Feishu-style outline). */
export function PageOutline({ headings, activeId, collapsed, onToggle, onJump, metrics }: {
  headings: { id: string; level: number; title: string }[]; activeId: string | null;
  collapsed: boolean; onToggle: () => void; onJump: (id: string) => void; metrics: ReturnType<typeof pageMetrics>;
}) {
  const current = headings.find(item => item.id === activeId)?.id ?? headings[0]?.id ?? null;
  const activeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' });
  }, [current, collapsed]);
  if (collapsed) return <aside className="ax-page-outline is-collapsed" aria-label={t('目录导航', 'Outline')}>
    <button type="button" className="ax-outline-expand" onClick={onToggle} title={t('展开目录导航', 'Expand Outline')} aria-label={t('展开目录导航', 'Expand Outline')} aria-expanded={false}>
      <ListTree size={15} aria-hidden="true" /><span>{t('目录', 'Outline')}</span>
    </button>
  </aside>;
  return <aside className="ax-page-outline" aria-label={t('目录导航', 'Outline')}>
    <header className="ax-outline-head">
      <span><ListTree size={14} aria-hidden="true" />{t('目录', 'Outline')}</span>
      <button type="button" className="ax-outline-collapse" onClick={onToggle} title={t('收起目录导航', 'Collapse Outline')} aria-label={t('收起目录导航', 'Collapse Outline')} aria-expanded={true}>
        <PanelRightClose size={14} aria-hidden="true" />
      </button>
    </header>
    {headings.length > 0 ? <nav className="ax-outline-list" aria-label={t('页面目录', 'Page outline')}>
      {headings.map(item => {
        const active = item.id === current;
        return <button key={item.id} type="button" ref={active ? activeRef : undefined}
          className={'ax-outline-item level-' + Math.min(item.level, 6) + (active ? ' is-active' : '')}
          aria-current={active ? 'location' : undefined} title={item.title}
          style={{ paddingInlineStart: 12 + (Math.min(item.level, 6) - 1) * 12 }}
          onClick={() => onJump(item.id)}>{item.title}</button>;
      })}
    </nav> : <div className="ax-outline-empty">
      <ListTree size={22} strokeWidth={1.3} aria-hidden="true" />
      <strong>{t('暂无标题', 'No headings yet')}</strong>
      <span>{t('为正文添加标题后，目录会自动生成。', 'Add headings to the page and the outline builds itself.')}</span>
    </div>}
    {headings.length > 0 && <footer className="ax-outline-foot">
      <span>{metrics.words} {t('字', metrics.words === 1 ? 'word' : 'words')} · {t('约 ' + metrics.minutes + ' 分钟', metrics.minutes + ' min')}</span>
      {metrics.todos > 0 && <span>{metrics.done}/{metrics.todos} ✓</span>}
    </footer>}
  </aside>;
}
