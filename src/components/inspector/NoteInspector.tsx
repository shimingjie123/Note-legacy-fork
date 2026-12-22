import { flushSync } from 'react-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, BarChart3, Boxes, GitBranch, History, FileText, Shapes, Tag, Layers, Link, ListTodo, ListTree, Lock, Network, RectangleVertical, Table2, Workflow, X } from 'lucide-react';
import { DocRichtextSymbol } from '../sidebar/ui';
import { formatForDisplay } from '../common/formulaDisplay';
import type { LucideIcon } from 'lucide-react';
import { request } from '../../api';
import { useWorkspaceStore, withWorkspaceWriteBarrier } from '../../store';
import { loadEmbeds, loadFolders, loadPadBindings, relatedNotes, loadStudios } from './data';
import { inspectDocument } from './document';
import { HistorySection } from './HistorySection';
import { GraphCluster, InspectorLoadState, InspectorSection, PadFlow } from './InspectorSection';
import { LocalGraph } from './LocalGraph';
import { errorMessage, folderColor, object, redacted, string, tagsFor } from './models';
import type { EmbedLink, FolderInfo, NoteInspectorProps, PadBinding, RelatedNote, StudioLink } from './models';
import { TagsSection } from './TagsSection';
import { useInspectorLanguage, useInspectorResource } from './useInspectorResource';
import './inspector.css';

interface NavigationOptions { eventName?: string; detail?: unknown; subId?: string; }

const NO_FOLDERS: FolderInfo[] = [];
const NO_STUDIOS: StudioLink[] = [];
const NO_BINDINGS: PadBinding[] = [];
const NO_EMBEDS: EmbedLink[] = [];
const EMBED_META: Record<EmbedLink['subtype'], { icon: LucideIcon; tone: string }> = {
  mindMap: { icon: GitBranch, tone: 'orange' },
  flowchart: { icon: Workflow, tone: 'teal' },
  canvas: { icon: Shapes, tone: 'cyan' },
};
/** Changes whenever an embedded diagram is inserted/removed so the inspector reloads its containment list mid-edit. */
function embedSignature(document: unknown): string {
  const segments = object(document).segments;
  if (!Array.isArray(segments)) return '';
  const out: string[] = [];
  for (const raw of segments) {
    const segment = object(raw);
    const mapId = string(object(segment.mindMap).mapId);
    if (mapId) out.push('m:' + mapId);
    const diagram = object(segment.drawioDiagram);
    const diagramId = string(diagram.diagramId);
    if (diagramId) out.push('d:' + diagramId + ':' + string(diagram.mode));
  }
  return out.join('|');
}
const NOTE_KINDS = new Set(['note', 'notes']);
const PAGE_KINDS = new Set(['blockPage', 'page', 'notion', 'workspaceDatabase', 'database', 'workspaceItem', 'item']);
const PAD_KINDS = new Set(['drawioDiagram', 'drawio', 'canvas']);
const MAP_KINDS = new Set(['topologyMap', 'topology', 'map']);
const REMOVED_STUDIOS = new Set(['mindMap', 'mindMapNode']);
const STUDIO_ICONS: Record<string, LucideIcon> = {
  note: FileText, notes: FileText, blockPage: FileText, page: FileText, notion: FileText,
  workspaceDatabase: Table2, database: Table2, workspaceItem: ListTodo, item: ListTodo,
  mindMap: GitBranch, mindMapNode: RectangleVertical,
  drawioDiagram: Workflow, drawio: Workflow, canvas: Workflow, topologyMap: Network, topology: Network, map: Network,
};

export function NoteInspector({ noteId, note: noteValue, document: liveDocument, revision, onOpenNote, onOpenEntity, onChanged, onError, onNotice, onClose }: NoteInspectorProps) {
  const note = object(noteValue);
  const noteMatches = !string(note.id) || string(note.id) === noteId;
  const readable = noteMatches && !redacted(note);
  const title = noteMatches ? string(note.title) : '';
  const sourceDocument = readable ? liveDocument ?? note.document : undefined;
  const { currentText, headings, metrics } = useMemo(() => inspectDocument(sourceDocument), [sourceDocument]);
  const { language, t } = useInspectorLanguage();
  const [converting, setConverting] = useState(false), [compiling, setCompiling] = useState(false), [openingMap, setOpeningMap] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [studioRetryVisible, setStudioRetryVisible] = useState(false);
  const mounted = useRef(true), currentId = useRef(noteId); currentId.current = noteId;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { setActionError(null); setConverting(false); setCompiling(false); setOpeningMap(false); setStudioRetryVisible(false); }, [noteId]);
  const key = `${noteId}:${revision}`;
  const folders = useInspectorResource(String(revision), Boolean(noteId), NO_FOLDERS, loadFolders, 'folders');
  const relations = useMemo(() => relatedNotes(note.outgoingLinks, note.backlinks, folders.value),
    [note.outgoingLinks, note.backlinks, folders.value]);
  const linked = relations.outgoing.length + relations.backlinks.length > 0;
  const studios = useInspectorResource(key, readable, NO_STUDIOS, () => loadStudios(noteId), noteId);
  useEffect(() => {
    if (studios.error) setStudioRetryVisible(true);
    else if (!studios.loading && studios.value.length === 0) setStudioRetryVisible(false);
  }, [studios.error, studios.loading, studios.value.length]);
  const displayTitle = formatForDisplay(title) || t('无标题笔记', 'Untitled Note');
  const bindings = useInspectorResource(key, readable, NO_BINDINGS, () => loadPadBindings(noteId), noteId);
  const embeds = useInspectorResource(`${key}:${embedSignature(sourceDocument)}`, readable, NO_EMBEDS, () => loadEmbeds(noteId), noteId);
  const folder = folders.value.find((item) => item.id === string(note.folderId));
  const color = folderColor(string(note.folderId), folder?.colorHex);
  const tags = useMemo(() => [...new Set(tagsFor(noteValue))], [noteValue]);
  const report = (failure: unknown) => {
    const detail = errorMessage(failure);
    if (mounted.current) setActionError(detail);
    onError?.(detail);
  };
  const navigate = async (id: string | null, kind: string, { eventName, detail, subId }: NavigationOptions = {}) => {
    onClose?.();
    if (onOpenEntity && id) await onOpenEntity(id, kind, subId);
    else {
      const itemKind = kind === 'workspaceItem' || kind === 'item';
      const databaseKind = kind === 'workspaceDatabase' || kind === 'database';
      let targetId = id;
      if (itemKind && id) {
        targetId = string(object(await request('workspace.item.get', { id })).databaseId);
        if (!targetId) throw new Error(t('数据库条目缺少所属数据库。', 'The database item has no parent database.'));
      }
      await withWorkspaceWriteBarrier(() => {
        const target = NOTE_KINDS.has(kind) ? 'notes' : PAGE_KINDS.has(kind) ? 'pages' : PAD_KINDS.has(kind) ? 'artboard' : kind === 'map' ? 'map' : 'graph';
        useWorkspaceStore.getState().navigateTo(target, targetId);
      });
      if (itemKind || databaseKind) requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('note:open-database', {
        detail: { databaseId: targetId, ...(itemKind ? { itemId: id } : {}) },
      })));
    }
    if (eventName) requestAnimationFrame(() => window.dispatchEvent(new CustomEvent(eventName, { detail })));
  };
  const openEmbed = (item: EmbedLink) => {
    if (!item.exists) { report(new Error(t('该内容已被删除，无法打开。', 'This item was deleted and cannot be opened.'))); return; }
    const section = item.subtype === 'mindMap' ? 'map' : 'artboard';
    onClose?.();
    void withWorkspaceWriteBarrier(() => { useWorkspaceStore.getState().navigateTo(section, item.entityId); }).catch(report);
  };
  const openNote = (id: string) => {
    if (onOpenNote) { onClose?.(); onOpenNote(id); }
    else void navigate(id, 'note').catch(report);
  };
  const openMap = async () => {
    if (openingMap) return;
    const sourceId = noteId;
    setOpeningMap(true); setActionError(null);
    try {
      const mapId = await withWorkspaceWriteBarrier(async () => {
        const existing = object(await request('topology.findByNote', { noteId: sourceId }));
        const existingId = string(existing.id);
        if (existingId) return existingId;
        const created = object(await request('topology.create', {
          title: displayTitle, folderId: null, mapKind: 'topology', nodes: [], edges: [],
        }));
        const createdId = string(created.id);
        if (!createdId) throw new Error(t('知识图谱响应缺少有效标识。', 'The knowledge graph response has no valid ID.'));
        const node = {
          id: crypto.randomUUID().toUpperCase(), code: 'n1', title: displayTitle,
          x: 0, y: 0, colorHex: null, noteBinding: { kind: 'linkedNote', noteId: sourceId },
        };
        await request('topology.update', { id: createdId, nodes: [node], expectedUpdatedAt: created.updatedAt });
        useWorkspaceStore.getState().refresh();
        return createdId;
      });
      if (!mounted.current || currentId.current !== sourceId) return;
      await navigate(mapId, 'topology', { eventName: 'note:focus-map-note', detail: { noteId: sourceId } });
    } catch (failure: unknown) { report(failure); }
    finally { if (mounted.current && currentId.current === sourceId) setOpeningMap(false); }
  };
  const openPad = (binding: PadBinding) => {
    void navigate(binding.diagramId, 'canvas', {
      eventName: 'note:locate-pad', detail: { diagramId: binding.diagramId, pageId: binding.pageId, cellId: binding.cellId, noteId },
    }).catch(report);
  };
  const canOpenStudio = (item: StudioLink) => NOTE_KINDS.has(item.kind) || PAGE_KINDS.has(item.kind)
    || PAD_KINDS.has(item.kind) || MAP_KINDS.has(item.kind) || REMOVED_STUDIOS.has(item.kind);
  const openStudio = (item: StudioLink) => {
    if (REMOVED_STUDIOS.has(item.kind)) { report(new Error(t('思维导图功能已移除', 'Mind Map is no longer available'))); return; }
    if (!canOpenStudio(item)) return;
    if (!onOpenEntity && PAD_KINDS.has(item.kind) && item.subId) {
      const colon = item.subId.indexOf(':');
      const pageId = colon >= 0 ? item.subId.slice(0, colon) : undefined;
      const cellId = (colon >= 0 ? item.subId.slice(colon + 1) : item.subId) || undefined;
      void navigate(item.entityId, item.kind, {
        eventName: 'note:locate-pad', detail: { diagramId: item.entityId, pageId, cellId },
      }).catch(report);
    } else void navigate(item.entityId, item.kind, { subId: item.subId }).catch(report);
  };
  const convertToPage = async () => {
    if (converting || compiling || !readable || note.isLocked === true) return;
    const sourceId = noteId;
    setConverting(true); setActionError(null);
    try {
      const id = await withWorkspaceWriteBarrier(async () => {
        const latest = object(await request('note.get', { id: sourceId }));
        if (latest.isLocked === true || latest.isDeleted === true) throw new Error(t('请先移除笔记锁后再转换为块页面。', 'Remove the note lock before converting to a block page.'));
        const page = object(await request('pages.fromNote', { noteId: sourceId })), nextId = string(page.id);
        if (!nextId) throw new Error(t('块页面响应缺少有效标识。', 'The block page response has no valid ID.'));
        onChanged?.();
        return nextId;
      });
      if (mounted.current && currentId.current === sourceId) await navigate(id, 'notion');
    } catch (failure: unknown) { report(failure); }
    finally { if (mounted.current && currentId.current === sourceId) setConverting(false); }
  };
  const compileToPad = async () => {
    if (compiling || converting || !readable) return;
    const sourceId = noteId;
    setCompiling(true); setActionError(null);
    try {
      const diagramId = await withWorkspaceWriteBarrier(async () => {
        const latest = object(await request('note.get', { id: sourceId }));
        if (redacted(latest)) throw new Error(t('请先解锁笔记再生成画板节点流图。', 'Unlock the note before compiling it into a Node Flow.'));
        if (typeof latest.updatedAt !== 'number' || !Number.isFinite(latest.updatedAt)) {
          throw new Error(t('笔记响应缺少有效版本标记。', 'The note response has no valid revision token.'));
        }
        const diagram = object(await request('note.compileToCanvas', {
          id: sourceId, expectedUpdatedAt: latest.updatedAt, direction: 'leftToRight', splitHeadingsIntoSubNotes: true,
        }));
        const nextId = string(diagram.id);
        if (!nextId) throw new Error(t('画板节点流图响应缺少有效标识。', 'The Node Flow response has no valid ID.'));
        onChanged?.();
        return nextId;
      });
      if (mounted.current && currentId.current === sourceId) await navigate(diagramId, 'canvas', {
        eventName: 'note:locate-pad', detail: { diagramId, noteId: sourceId },
      });
      onNotice?.(t('已将笔记结构生成画板节点流图', 'Compiled note structure into Node Flow'));
    } catch (failure: unknown) { report(failure); }
    finally { if (mounted.current && currentId.current === sourceId) setCompiling(false); }
  };
  const scrollToHeading = (paragraphId: string) => {
    // The narrow drawer makes the underlying editor inert until this commit.
    if (onClose) flushSync(onClose);
    const handled = !window.dispatchEvent(new CustomEvent('note:editor-scroll', { cancelable: true, detail: { noteId, paragraphId } }));
    // Gallery has no visible editor. Open the note at this heading through normal navigation.
    if (!handled) void navigate(noteId, 'notes', { subId: paragraphId }).catch(report);
  };
  const noteRow = (item: RelatedNote, incoming: boolean) => <button className="ax-inspector-link-row"
    key={item.id} type="button" onClick={() => openNote(item.id)} title={item.contextSnippet || item.title}>
    <span className="ax-inspector-color-dot" style={{ backgroundColor: item.colorHex }} />
    <span className="ax-inspector-row-title">{formatForDisplay(item.title) || t('无标题笔记', 'Untitled')}</span>
    {incoming ? <ArrowDownLeft size={11} aria-hidden="true" /> : <ArrowUpRight size={11} aria-hidden="true" />}
  </button>;

  return <aside className="ax-note-inspector" aria-label={t('笔记检查器', 'Note Inspector')}>
    <div className="ax-inspector-header">
      <div className="ax-inspector-folder-line">
        <span className="ax-inspector-color-dot" style={{ backgroundColor: color }} />
        <span>{folder?.name || t('所有笔记', 'All Notes')}</span>
        {readable && <button className="ax-inspector-mini-button ax-inspector-convert" type="button" disabled={converting || compiling || note.isLocked === true}
          title={note.isLocked === true ? t('先移除笔记锁后再转换', 'Remove the note lock before converting') : undefined}
          onClick={() => void convertToPage()}><DocRichtextSymbol size={10} />{converting ? t('转换中…', 'Converting…') : t('转为块页面', 'Block Page')}</button>}
        {onClose && <button className="ax-inspector-close" type="button" onClick={onClose}
          aria-label={t('关闭检查器', 'Close Inspector')}><X size={13} aria-hidden="true" /></button>}
      </div>
      <h2>{displayTitle}</h2>
    </div>
    {actionError && <p className="ax-inspector-action-error" role="alert">{actionError}</p>}
    {!readable ? <div className="ax-inspector-locked">
      <Lock size={22} aria-hidden="true" />
      <p>{note.isDeleted === true ? t('已删除的笔记不能查看关联信息', 'Deleted notes cannot be inspected.')
        : t('解锁后查看大纲、标签与关联信息', 'Unlock note to inspect outline, tags, and links')}</p>
    </div> : <>
      <InspectorSection title={t('大纲', 'Outline')} icon={ListTree} tone="blue">
        {headings.length === 0 ? <p className="ax-inspector-empty">{t('暂无标题大纲', 'No headings yet')}</p>
          : <div className="ax-inspector-outline">{headings.map((heading) => <button type="button" key={heading.id}
            className={`ax-inspector-heading-row${heading.level === 0 ? ' is-title' : ''}`} title={heading.text}
            style={{ paddingLeft: `${8 + Math.min(heading.level, 5) * 12}px` }} onClick={() => scrollToHeading(heading.id)}>
            <span className="ax-inspector-heading-dot" /><span>{heading.text}</span>
          </button>)}</div>}
      </InspectorSection>
      <InspectorSection title={t('统计', 'Stats')} icon={BarChart3} tone="green">
        {metrics && <div className="ax-inspector-statistics">
          <div className="ax-inspector-stat-grid">
            <div><strong>{metrics.wordCount}</strong><span>{t('字数', 'Words')}</span></div>
            <div><strong>{metrics.characterCount}</strong><span>{t('字符', 'Chars')}</span></div>
            <div><strong>{metrics.readingMinutes} 分钟</strong><span>{t('阅读', 'Read')}</span></div>
          </div>
          {metrics.checklistTotal > 0 && <div className="ax-inspector-checklist">
            <div><span>{t('待办进度', 'Checklist')}</span><strong>{metrics.checklistCompleted}/{metrics.checklistTotal}</strong></div>
            <progress value={metrics.checklistCompleted} max={metrics.checklistTotal}
              className={metrics.checklistCompleted === metrics.checklistTotal ? 'is-complete' : ''}
              aria-label={t('待办进度', 'Checklist progress')} />
          </div>}
        </div>}
      </InspectorSection>
      <InspectorSection title={t('标签', 'Tags')} icon={Tag} tone="orange">
        <TagsSection key={noteId} noteId={noteId} initialTags={tags} onChanged={onChanged} onError={onError} t={t} />
      </InspectorSection>
      <InspectorSection title={t('双向链接', 'Links')} icon={Link} tone="violet">
        {!linked ? <p className="ax-inspector-empty">{t('在正文输入双中括号 [[笔记名]] 创建双链', 'Type [[Note]] in the editor to create links')}</p>
          : <div className="ax-inspector-links">
            {relations.outgoing.length > 0 && <><h3>{t('出链', 'Outgoing')} ({relations.outgoing.length})</h3>{relations.outgoing.map((item) => noteRow(item, false))}</>}
            {relations.backlinks.length > 0 && <><h3>{t('反链', 'Backlinks')} ({relations.backlinks.length})</h3>{relations.backlinks.map((item) => noteRow(item, true))}</>}
          </div>}
      </InspectorSection>
      {(studios.error || studios.value.length > 0 || (studioRetryVisible && studios.loading)) && <InspectorSection title={t('关联工作区', 'Connected Studios')} icon={Layers} tone="cyan">
        <InspectorLoadState loading={studios.loading} error={studios.error} onRetry={studios.reload} t={t}>
          <div className="ax-inspector-links">{studios.value.map((item) => {
            const Icon = STUDIO_ICONS[item.kind] ?? Layers;
            return <button key={item.id} className="ax-inspector-link-row" type="button" disabled={!canOpenStudio(item)}
              onClick={() => openStudio(item)} title={item.title}>
              <Icon size={11} className="ax-inspector-accent" aria-hidden="true" /><span className="ax-inspector-row-title">{item.title}</span><ArrowUpRight size={11} aria-hidden="true" />
            </button>;
          })}</div>
        </InspectorLoadState>
      </InspectorSection>}
      <InspectorSection title={t('包含内容', 'Embedded Contents')} icon={Boxes} tone="orange">
        <InspectorLoadState loading={embeds.loading} error={embeds.error} onRetry={embeds.reload} t={t}>
          {embeds.value.length === 0 ? <p className="ax-inspector-empty">{t('插入思维导图、流程图或画板后，这里会列出包含关系', 'Mind maps, flowcharts and artboards embedded in this note appear here')}</p>
            : <div className="ax-inspector-links">{embeds.value.map((item) => {
              const meta = EMBED_META[item.subtype];
              const Icon = meta.icon;
              return <button key={item.id} className={`ax-inspector-link-row ax-tone-${meta.tone}`} type="button"
                disabled={!item.exists} title={item.exists ? item.title : t(`${item.title}（已删除）`, `${item.title} (deleted)`)} onClick={() => openEmbed(item)}>
                <Icon size={11} aria-hidden="true" style={{ color: 'var(--tone)' }} /><span className="ax-inspector-row-title">{item.title}</span><ArrowUpRight size={11} aria-hidden="true" />
              </button>;
            })}</div>}
        </InspectorLoadState>
      </InspectorSection>
      <InspectorSection title={t('画板', 'Canvases')} icon="pad" tone="cyan">
        <InspectorLoadState loading={bindings.loading} error={bindings.error} onRetry={bindings.reload} t={t}>
          <div className="ax-inspector-links">{bindings.value.map((binding) => <button className="ax-inspector-link-row"
            key={binding.id} type="button" onClick={() => openPad(binding)} title={`${binding.diagramTitle} · ${binding.cellLabel}`}>
            <span className="ax-inspector-color-dot" style={{ backgroundColor: binding.accentHex }} />
            <span className="ax-inspector-row-title">{binding.diagramTitle}</span><small>{binding.cellLabel}</small>
          </button>)}</div>
        </InspectorLoadState>
        <button className={`ax-inspector-full-button ax-inspector-compile-button${bindings.loading || bindings.error || bindings.value.length ? ' has-bindings' : ''}`}
          type="button" disabled={compiling || converting} onClick={() => void compileToPad()}>
          <PadFlow />{compiling ? t('生成中…', 'Compiling…') : t('生成画板节点流图', 'Compile to Artboard Node Flow')}
        </button>
      </InspectorSection>
      <InspectorSection title={t('局部图谱', 'Local Graph')} icon="cluster" tone="indigo">
        {linked ? <LocalGraph noteId={noteId} title={displayTitle} color={color}
          relations={relations} onOpenNote={openNote} label={t('局部图谱', 'Local Graph')} />
          : <p className="ax-inspector-graph-empty">{t('暂无直接关联节点', 'No directly linked notes')}</p>}
        <button className="ax-inspector-full-button" type="button" disabled={openingMap} onClick={() => void openMap()}>
          <GraphCluster filled />{openingMap ? t('打开中…', 'Opening…') : t('在知识图谱中打开', 'Open in Knowledge Graph')}
        </button>
      </InspectorSection>
      <InspectorSection title={t('版本历史', 'History')} icon={History} tone="amber">
        <HistorySection key={noteId} noteId={noteId} revision={revision} currentText={currentText} language={language}
          t={t} onChanged={onChanged} onError={onError} />
      </InspectorSection>
    </>}
  </aside>;
}

export default NoteInspector;
