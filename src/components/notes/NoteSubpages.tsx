import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronRight, FilePlus2, Files, FileText, Plus } from 'lucide-react';
import { request } from '../../api';
import { withWorkspaceWriteBarrier } from '../../store';
import { PageBadge } from '../common/PageBadge';
import { docIconKind } from '../common/DocIcon';
import { badgeTokenTone, noteBadgeToken, noteFileKind } from '../common/fileTypes';
import type { NoteFileKind } from '../common/fileTypes';
import { ErrorState } from '../common/ResourceState';
import { formatForDisplay } from '../common/formulaDisplay';
import { message, preferences } from '../common/models';
import { useLanguage } from '../common/useLanguage';
import { makeRichText } from '../editor/model';
import { buildPageCreationItems } from '../sidebar/pageMenuItems';
import { anchorAt, SidebarMenu } from '../sidebar/ui';
import type { MenuAnchor } from '../sidebar/ui';
import { getStudioPageKind } from '../workspace/studioPageCatalog';
import './note-subpages.css';

type Kind = 'notes' | 'notion';
interface PageRef { id: string; kind: Kind }
interface Entry extends PageRef {
  parent: PageRef | null; title: string; icon: string; isDeleted: boolean; isLocked: boolean;
}
interface Props {
  noteId: string; revision: number; readOnly: boolean; zoomScale: number; active?: boolean;
  onOpen: (id: string, kind?: string) => void;
  onChanged: () => void;
  onError: (message: string) => void;
}

function StackedPages() {
  // Stacked pages from the shared icon family; `Files` keeps the "more than one page" read.
  return <Files className="ax-subpages-icon" size={13} strokeWidth={1.7} aria-hidden="true" />;
}

export function NoteSubpages(props: Props) {
  return <SubpageIndex key={props.noteId} {...props} />;
}

function SubpageIndex({ noteId, revision, readOnly, zoomScale, active = true, onOpen, onChanged, onError }: Props) {
  const t = useLanguage();
  const listId = useId();
  const [expanded, setExpanded] = useState(true);
  const [children, setChildren] = useState<Entry[]>([]);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [addMenuAnchor, setAddMenuAnchor] = useState<MenuAnchor | null>(null);
  const closeAddMenu = useCallback(() => setAddMenuAnchor(null), []);
  const generation = useRef(0);
  const writing = useRef(false);
  const writable = useRef(!readOnly);
  useLayoutEffect(() => { writable.current = !readOnly; }, [readOnly]);
  const completedKey = useRef<string | null>(null);
  useLayoutEffect(() => {
    const invalidate = () => {
      generation.current += 1;
      completedKey.current = null;
      flushSync(() => {
        setChildren([]); setError(''); setBusy(false);
        setAttempt(value => value + 1);
      });
    };
    window.addEventListener('note:store-replaced', invalidate);
    window.addEventListener('note:note-visibility-invalidated', invalidate);
    return () => {
      generation.current += 1;
      window.removeEventListener('note:store-replaced', invalidate);
      window.removeEventListener('note:note-visibility-invalidated', invalidate);
    };
  }, []);
  useEffect(() => {
    if (!active) return;
    const owner = generation.current;
    const key = `${noteId}:${revision}:${attempt}:${owner}`;
    if (completedKey.current === key) return;
    let live = true;
    void request<Entry[]>('tree.list', { directParent: { kind: 'notes', id: noteId } }).then(entries => {
      if (!live || generation.current !== owner) return;
      completedKey.current = key;
      // PageLibraryStore.activeChildren preserves the mixed repository order.
      const rows = entries.filter(item => !item.isDeleted && item.parent?.kind === 'notes'
        && item.parent.id === noteId && (item.kind === 'notes' || item.kind === 'notion'));
      setChildren(rows); setError('');
    }).catch((failure: unknown) => {
      if (live && generation.current === owner) { setChildren([]); setError(message(failure)); }
    });
    return () => { live = false; };
  }, [noteId, revision, attempt, active]);

  const create = async (kind: Kind) => {
    if (writing.current || !writable.current) return;
    writing.current = true; setBusy(true);
    const owner = generation.current;
    try {
      const created = await withWorkspaceWriteBarrier(async () => {
        if (owner !== generation.current || !writable.current) return;
        const document = kind === 'notes' ? {
          schemaVersion: 1, segments: [makeRichText('', preferences(await request('settings.get')).newNoteStartsWith)],
        } : undefined;
        if (owner !== generation.current || !writable.current) return;
        return request<{ id: string }>('tree.create', { kind, parent: { id: noteId, kind: 'notes' }, document, ...(kind === 'notes' ? { language: t('zhHans', 'en') } : {}) });
      });
      if (generation.current !== owner || !created) return;
      if (!created.id) throw new Error(t('创建子页的响应缺少 ID。', 'The new subpage has no ID.'));
      onChanged();
      // Shell navigation enters its own barrier after the creation barrier exits.
      onOpen(created.id, kind);
    } catch (failure) {
      if (owner === generation.current) onError(message(failure));
    } finally {
      writing.current = false;
      if (owner === generation.current) setBusy(false);
    }
  };
  if (error) return <section className="ax-note-subpages">
    <ErrorState error={error} onRetry={() => setAttempt(value => value + 1)} />
  </section>;
  if (!children.length) return null;
  const label = t('子页面索引', 'Subpages');
  const scale = Number.isFinite(zoomScale) && zoomScale > 0 ? zoomScale : 1;
  return <section className="ax-note-subpages" aria-label={label} aria-busy={busy}>
    <header className="ax-subpages-header">
      <button type="button" className="ax-subpages-toggle" aria-expanded={expanded} aria-controls={listId}
        onClick={() => setExpanded(value => !value)}>
        <ChevronRight className="ax-subpages-disclosure" size={12} strokeWidth={3} aria-hidden="true" />
        <StackedPages /><span>{label}</span><span className="ax-subpages-count">{children.length}</span>
      </button>
      {!readOnly && <button type="button" className="ax-menu-trigger ax-subpages-add" disabled={busy}
        aria-label={t('新建子页', 'Add Subpage')} aria-haspopup="menu" aria-expanded={Boolean(addMenuAnchor)}
        title={t('在此笔记下新建子笔记或子页面', 'Create a subnote or subpage under this note')}
        onClick={event => {
          const el = event.currentTarget;
          setAddMenuAnchor(prev => prev ? null : { ...anchorAt(el), trigger: el });
        }}>
        <Plus size={11} strokeWidth={3} aria-hidden="true" />{t('新建子页', 'Add Subpage')}
      </button>}
      {addMenuAnchor && <SidebarMenu
        anchor={addMenuAnchor}
        width={198}
        onClose={closeAddMenu}
        items={[
          { label: t('新建子笔记', 'New Subnote'), icon: <FileText size={14} />, onSelect: () => void create('notes') },
          {
            label: t('新建子页面', 'New Subpage'),
            icon: <FilePlus2 size={14} />,
            submenuWidth: 226,
            children: buildPageCreationItems({
              t,
              onCreateBlockPage: () => void create('notion'),
            }),
          },
        ]}
      />}
    </header>
    <div className="ax-subpages-content" data-collapsed={!expanded || undefined} inert={!expanded} aria-hidden={!expanded || undefined}>
      <ul id={listId} className="ax-subpages-list">
        {children.map(child => {
          const title = formatForDisplay(child.title) || t('无标题页面', 'Untitled Page');
          const studioKind = child.kind === 'notion' ? getStudioPageKind({ icon: child.icon }) : null;
          const noteFileLabel = (kind: NoteFileKind, t: (zh: string, en: string) => string): string => ({
            pdf: 'PDF', word: t('Word 文档', 'Word'), sheet: t('表格', 'Sheet'), slides: t('幻灯片', 'Slides'),
            markdown: 'Markdown', text: t('文本', 'Text'), code: t('代码', 'Code'), image: t('图片', 'Image'),
            audio: t('音频', 'Audio'), video: t('视频', 'Video'), archive: t('压缩包', 'Archive'), unknown: t('文件', 'File'),
          }[kind]);
          const noteKind = child.kind === 'notes' && !child.isLocked ? noteFileKind(child.title) : null;
          const kindLabel = child.kind === 'notes'
            ? (noteKind ? noteFileLabel(noteKind, t) : t('笔记', 'Note'))
            : studioKind === 'html' ? 'HTML'
            : studioKind === 'markdown' ? 'MD'
            : studioKind === 'svg' ? 'SVG'
            : studioKind === 'latex' ? 'LaTeX'
            : studioKind === 'slides' ? t('幻灯片', 'Slides')
            : studioKind === 'data' ? t('数据', 'Data')
            : t('页面', 'Page');
          const badgeIcon = child.isLocked ? 'lock.doc' : (child.kind === 'notes' ? noteBadgeToken(child.icon, child.title) : (child.icon.trim() || ''));
          const badgeTile = docIconKind(badgeIcon);
          const badgeTone = badgeIcon && !badgeTile ? badgeTokenTone(badgeIcon) : null;
          return <li key={child.kind + ':' + child.id}>
            <button type="button" className="ax-subpages-row" aria-label={title} onClick={() => onOpen(child.id, child.kind)}>
              <span className={'ax-subpages-badge' + (badgeTone ? ' ax-tone-' + badgeTone : '')} aria-hidden="true"><PageBadge icon={badgeIcon} size={15} /></span>
              <span className="ax-subpages-name" style={{ fontSize: 12.5 * scale }}>{title}</span>
              <span className="ax-subpages-kind">{kindLabel}</span>
              <ChevronRight size={11} strokeWidth={2.5} aria-hidden="true" />
            </button>
          </li>;
        })}
      </ul>
    </div>
  </section>;
}
