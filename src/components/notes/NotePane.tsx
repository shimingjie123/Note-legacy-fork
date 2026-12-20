import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { CSSProperties } from 'react';
import { FilePlus2, Link2, Minus, Plus, SquarePen, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../common/Dialog';
import { DocIcon } from '../common/DocIcon';
import { PadFlowchartSymbol } from '../sidebar/ui';
import { isMac, modifierLabel } from '../common/models';
import { dispatchWorkspaceCommand, nodeFlowReturnIndex, useWorkspaceStore, withWorkspaceWriteBarrier } from '../../store';
import { NodeFlowReturnBanner, NoteTimestamp, NoteStatsStrip } from './NoteChrome';
import { LockedNoteGate } from './LockedNoteGate';
import type { NoteUnlockActions } from './LockedNoteGate';
import { NoteSubpages } from './NoteSubpages';
import NoteEditor from '../editor';
import { NoteEmbed } from './NoteEmbeds';
import { makeRichText } from '../editor/model';
import type { ExternalBlockKind, TaskCategoryReference } from '../editor/types';
import { createAttachment, resolveAttachment } from '../common/files';
import { ErrorState, LoadingState } from '../common/ResourceState';
import { useResource } from '../common/useResource';
import { useLanguage } from '../common/useLanguage';
import { formatForDisplay } from '../common/formulaDisplay';
import { message, record, text } from '../common/models';
import type { AppPreferences, NoteRecord } from '../common/models';
import { request } from '../../api';
import type { LibraryData } from '../sidebar/model';
import { defaultConfig, selectView } from '../workspace/domain';
import { createDefaultMindSheet } from '../map/mindmapTypes';
import { editorTypographyVars } from '../../styles/theme';

type NoteLibrary = Pick<LibraryData, 'notes' | 'folders'>;

interface Props {
  mainScene?: boolean;
  library?: NoteLibrary;
  active?: boolean;
  note: NoteRecord | null; selectedId: string | null; scrollTargetId?: string; loading: boolean; revalidatingMask?: boolean; error: string | null;
  saveState: string; saveError: string | null; saveConflict: boolean; revision: number; preferences: AppPreferences;
  readOnlyMode?: boolean;
  onChange: (document: unknown) => void; onRetry: () => void; onRetrySave: () => void;
  onDiscardDraft: () => void; onSaveDraftAsNew: () => void;
  onSelectTag: (tag: string) => void;
  unlock: NoteUnlockActions;
  onNew: () => void; onRestore: () => void; onOpen: (id: string, kind?: string, subId?: string) => void;
  onError: (message: string) => void; onChanged: () => void;
  /** Page zoom delta in 10% steps (-1 out, +1 in, 0 reset; any integer accepted). */
  onZoom?: (steps: number) => void | Promise<void>;
}
export function NotePane({ mainScene = false, library, active = true, note, selectedId, scrollTargetId, loading, revalidatingMask = false, error, saveState, saveError, saveConflict, revision, preferences, readOnlyMode = false, onChange, onRetry, onRetrySave, onDiscardDraft, onSaveDraftAsNew, onSelectTag, unlock, onNew, onRestore, onOpen, onError, onChanged, onZoom }: Props) {
  const t = useLanguage();
  const [confirmPermanentDelete, setConfirmPermanentDelete] = useState(false);
  useEffect(() => { setConfirmPermanentDelete(false); }, [selectedId]);
  const paneRef = useRef<HTMLElement>(null);
  const zoomRef = useRef(onZoom); zoomRef.current = onZoom;
  const preferencesRef = useRef(preferences); preferencesRef.current = preferences;
  const hudRef = useRef<HTMLDivElement>(null);
  const hudPercentRef = useRef<HTMLSpanElement>(null);
  const hudMinusRef = useRef<HTMLButtonElement>(null);
  const hudPlusRef = useRef<HTMLButtonElement>(null);
  const liveZoomRef = useRef(Math.round(preferences.zoomScale * 100));
  const pendingStepsRef = useRef(0);
  const hideHudTimerRef = useRef(0);
  const commitZoomTimerRef = useRef(0);
  const focus = useWorkspaceStore((state) => state.focusMode);
  const origin = useWorkspaceStore(state => mainScene ? state.navigationHistory[nodeFlowReturnIndex(state)]?.nodeFlowOrigin : undefined);
  const previous = useWorkspaceStore(state => {
    const previousIndex = state.historyIndex - 1;
    return mainScene && previousIndex > nodeFlowReturnIndex(state) ? state.navigationHistory[previousIndex] : undefined;
  });
  const readable = !!note && (!note.isLocked || note.isUnlocked);

  // Apply the zoomed typography directly to the editor DOM so wheel previews skip
  // app-wide React re-renders and the settings RPC until the gesture settles.
  const applyLiveZoom = (percent: number, showHud = true) => {
    const clamped = Math.max(70, Math.min(200, Math.round(percent)));
    liveZoomRef.current = clamped;
    const editor = paneRef.current?.querySelector<HTMLElement>('.ax-note-editor');
    if (editor) {
      const vars = editorTypographyVars({ defaultFontSize: preferencesRef.current.defaultFontSize, zoomScale: clamped / 100 });
      for (const [key, value] of Object.entries(vars)) editor.style.setProperty(key, value);
    }
    if (hudPercentRef.current) hudPercentRef.current.textContent = `${clamped}%`;
    if (hudMinusRef.current) hudMinusRef.current.disabled = clamped <= 70;
    if (hudPlusRef.current) hudPlusRef.current.disabled = clamped >= 200;
    if (showHud && hudRef.current) {
      hudRef.current.classList.add('is-visible');
      hudRef.current.setAttribute('aria-hidden', 'false');
      window.clearTimeout(hideHudTimerRef.current);
      hideHudTimerRef.current = window.setTimeout(() => {
        hudRef.current?.classList.remove('is-visible');
        hudRef.current?.setAttribute('aria-hidden', 'true');
      }, 1600);
    }
  };
  const flushPendingZoom = () => {
    window.clearTimeout(commitZoomTimerRef.current);
    commitZoomTimerRef.current = 0;
    const steps = pendingStepsRef.current;
    pendingStepsRef.current = 0;
    if (steps && zoomRef.current) void Promise.resolve(zoomRef.current(steps)).catch(() => undefined);
  };
  const scheduleZoomCommit = () => {
    window.clearTimeout(commitZoomTimerRef.current);
    commitZoomTimerRef.current = window.setTimeout(flushPendingZoom, 200);
  };
  const stepZoomFromHud = (deltaSteps: number) => {
    const current = liveZoomRef.current;
    const next = Math.max(70, Math.min(200, current + deltaSteps * 10));
    if (next === current) return;
    pendingStepsRef.current += (next - current) / 10;
    applyLiveZoom(next, true);
    scheduleZoomCommit();
  };
  const resetZoomFromHud = () => {
    const current = liveZoomRef.current;
    if (current === 100) { applyLiveZoom(100, true); return; }
    pendingStepsRef.current += (100 - current) / 10;
    applyLiveZoom(100, true);
    scheduleZoomCommit();
  };

  // Sync the live value with external zoom changes (View menu / settings) once no gesture is pending.
  useEffect(() => {
    if (pendingStepsRef.current !== 0) return;
    const percent = Math.round(preferences.zoomScale * 100);
    liveZoomRef.current = percent;
    if (hudPercentRef.current) hudPercentRef.current.textContent = `${percent}%`;
    if (hudMinusRef.current) hudMinusRef.current.disabled = percent <= 70;
    if (hudPlusRef.current) hudPlusRef.current.disabled = percent >= 200;
  }, [preferences.zoomScale]);

  // Ctrl/Cmd + wheel zooms the whole document page (10% steps, 70%-200%): local preview is instant and
  // the settings write is coalesced after the wheel settles, with a floating percentage HUD.
  useEffect(() => {
    const node = paneRef.current;
    if (!node || !active) return;
    let accumulated = 0;
    let lastStep = 0;
    let resetTimer = 0;
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.deltaY === 0) return;
      accumulated += event.deltaMode === 1 ? event.deltaY * 32 : event.deltaMode === 2 ? event.deltaY * 240 : event.deltaY;
      const stepThreshold = event.deltaMode === 0 && Math.abs(event.deltaY) >= 80 ? 22 : 38;
      if (Math.abs(accumulated) < stepThreshold) return;
      const now = performance.now();
      if (now - lastStep < 24) return;
      lastStep = now;
      const direction = accumulated < 0 ? 1 : -1;
      accumulated = 0;
      const current = liveZoomRef.current;
      const next = Math.max(70, Math.min(200, current + direction * 10));
      if (next !== current) {
        pendingStepsRef.current += direction;
        applyLiveZoom(next, true);
        scheduleZoomCommit();
      }
      window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => { accumulated = 0; }, 160);
    };
    node.addEventListener('wheel', onWheel, { passive: false, capture: true });
    return () => {
      window.clearTimeout(resetTimer);
      node.removeEventListener('wheel', onWheel, { capture: true });
    };
  }, [active, note?.id, readable, selectedId]);

  const zoomIdentityRef = useRef('');
  useEffect(() => {
    // Only reset on an actual note/selection switch. Unrelated preference saves
    // (e.g. the debounced zoom commit) can re-run this effect with the same ids,
    // and must not hide the zoom HUD or drop its live percentage.
    const identity = `${selectedId ?? ''}|${note?.id ?? ''}`;
    if (zoomIdentityRef.current === identity) return;
    zoomIdentityRef.current = identity;
    const percent = Math.round(preferencesRef.current.zoomScale * 100);
    liveZoomRef.current = percent;
    pendingStepsRef.current = 0;
    window.clearTimeout(commitZoomTimerRef.current);
    window.clearTimeout(hideHudTimerRef.current);
    hudRef.current?.classList.remove('is-visible');
    hudRef.current?.setAttribute('aria-hidden', 'true');
    if (hudPercentRef.current) hudPercentRef.current.textContent = `${percent}%`;
  }, [note?.id, selectedId]);

  useEffect(() => () => {
    window.clearTimeout(hideHudTimerRef.current);
    window.clearTimeout(commitZoomTimerRef.current);
    const steps = pendingStepsRef.current;
    pendingStepsRef.current = 0;
    if (steps && zoomRef.current) void Promise.resolve(zoomRef.current(steps)).catch(() => undefined);
  }, []);
  // The main editor shares the tree's current projection, including synchronous redaction.
  const catalog = useResource<NoteLibrary>('catalog.snapshot', { projection: 'sidebar' }, revision, !library && readable, active);
  const invalidateCatalog = catalog.invalidate;
  useEffect(() => {
    if (library) return;
    const invalidate = () => flushSync(() => invalidateCatalog());
    window.addEventListener('note:note-visibility-invalidated', invalidate);
    window.addEventListener('note:store-replaced', invalidate);
    return () => {
      window.removeEventListener('note:note-visibility-invalidated', invalidate);
      window.removeEventListener('note:store-replaced', invalidate);
    };
  }, [library, invalidateCatalog]);
  const connections = useResource<unknown[]>('canvas.binding.list', { noteId: note?.id }, revision, readable, active);
  const categories = useResource<unknown[]>('task.category.list', {}, revision, true, active);
  const taskCategories = useMemo(() => (categories.data ?? []).map(record).filter((value) => !!text(value.id)).map((value): TaskCategoryReference => ({ id: text(value.id), name: text(value.name), icon: text(value.icon), colorHex: text(value.colorHex) })), [categories.data]);
  const source = library ?? catalog.data;
  const folders = useMemo(() => new Map(source?.folders.map(entry => [entry.id, entry.name])), [source?.folders]);
  const defaultFolderName = t('笔记', 'Notes');
  const { availableNotes, tags } = useMemo(() => {
    const availableNotes = [], tags = new Map<string, string>();
    for (const entry of source?.notes ?? []) {
      if (entry.isDeleted || entry.isLocked) continue;
      availableNotes.push({ id: entry.id, title: entry.title, folderName: folders.get(entry.folderId ?? '') || defaultFolderName });
      for (const tag of entry.tags) tags.set(tag.toLowerCase(), tag);
    }
    return { availableNotes, tags: [...tags.values()].sort((a, b) => a.localeCompare(b)) };
  }, [source?.notes, folders, defaultFolderName]);
  const previousTitle = previous?.id && ['notes', 'tags', 'smart-folders'].includes(previous.section) && previous.id !== selectedId
    ? formatForDisplay(text(availableNotes.find(entry => entry.id === previous.id)?.title).trim()) || t('上一篇笔记', 'Previous Note') : undefined;
  const returnBanner = origin && <NodeFlowReturnBanner origin={origin} previousTitle={previousTitle} onError={onError} />;
  if (!selectedId) {
    const mod = modifierLabel();
    return <div className="ax-note-empty-hero">
      <div className="ax-note-empty-badge" aria-hidden="true"><DocIcon kind="note" size={34} className="ax-note-empty-symbol" /></div>
      <div><h2>{t('开始记录灵感', 'Capture Your Ideas')}</h2>
        <p>{t('在左侧选择一篇笔记，或新建空白笔记，支持富文本、数学公式、表格与双向链接。', 'Select a note on the left or create a blank one with rich text, math, tables, and bidirectional links.')}</p></div>
      <div className="ax-note-empty-actions">
        <button className="ax-button ax-primary" type="button" onClick={onNew}><SquarePen size={14} />{t('新建笔记', 'New Note')}</button>
        {mainScene && <button className="ax-button" type="button" onClick={() => void dispatchWorkspaceCommand('file.fromTemplate').catch(error => onError(message(error)))}>
          <FilePlus2 size={14} />{t('从模板新建', 'From Template')}
        </button>}
      </div>
      <div className="ax-note-empty-hints" aria-hidden="true">
        <span><kbd>{mod}N</kbd>{t('新建笔记', 'New Note')}</span>
        <span><kbd>{isMac() ? '⌘O' : 'Ctrl+O'}</kbd>{t('快速切换', 'Quick Open')}</span>
        <span><kbd>/</kbd>{t('插入块', 'Insert Block')}</span>
      </div>
    </div>;
  }
  if (error && (!note || note.id !== selectedId || !readable)) return <ErrorState error={error} onRetry={onRetry} />;
  if (!note || note.id !== selectedId) return loading ? <LoadingState /> : <section className="ax-note-pane" aria-busy="true" />;
  if (!readable) return <section className="ax-note-pane">{returnBanner}
    {active && <LockedNoteGate key={note.id} noteId={note.id} noteTitle={formatForDisplay(note.title)} {...unlock} />}
  </section>;
  const insertBlock = async (kind: ExternalBlockKind, options?: { preferredViewType?: string }) => {
    if (kind === 'attachment' || kind === 'audio') return null;
    if (kind === 'database') {
      const config = defaultConfig();
      const viewType = options?.preferredViewType ?? 'table';
      const view = config.viewTabs.find(tab => tab.viewType === viewType);
      if (!view) throw new Error(t('不支持的数据库视图：', 'Unsupported database view: ') + viewType);
      const value = record(await request('workspace.database.create', {
        title: t('无标题多维表格', 'Untitled Base'), folderId: note.folderId ?? null,
        defaultView: view.viewType === 'timeline' ? 'table' : view.viewType,
        advancedConfig: selectView(config, view.id),
      }));
      onChanged();
      return { database: { id: crypto.randomUUID().toUpperCase(), databaseId: text(value.id), preferredViewType: view.viewType } };
    }
    if (kind === 'mindMap') {
      const title = (note.title.trim() || t('无标题', 'Untitled')) + ' · ' + t('思维导图', 'Mind Map');
      const value = record(await request('topology.create', {
        title, folderId: null, mapKind: 'mindmap', nodes: [], edges: [],
        // Persist the same default sheet the workspace renders, so the first edit keeps topic ids.
        mindmap: createDefaultMindSheet(title, t('中文', 'EN') === '中文'),
      }));
      onChanged(); useWorkspaceStore.getState().refresh();
      return { mindMap: { id: crypto.randomUUID().toUpperCase(), mapId: text(value.id), caption: title } };
    }
    if (kind === "canvas") {
      const title = (note.title.trim() || t('无标题', 'Untitled')) + ' · ' + t('画板', 'Canvas');
      const value = record(await request('canvas.create', { autoBindNewNodes: false, syncEdgesToNoteLinks: false, title, folderId: note.folderId, padKind: 'artboard' }));
      onChanged(); useWorkspaceStore.getState().refresh();
      return { drawioDiagram: { id: crypto.randomUUID().toUpperCase(), diagramId: text(value.id), caption: title, mode: "canvas" } };
    }
    const value = record(await request('canvas.create', { autoBindNewNodes: false, syncEdgesToNoteLinks: false, title: note.title || t('无标题流程图', 'Untitled Flowchart'), folderId: note.folderId }));
    onChanged();
    return { drawioDiagram: { id: crypto.randomUUID().toUpperCase(), diagramId: text(value.id) } };
  };
  return <section ref={paneRef} className="ax-note-pane" data-focus-mode={focus ? 'true' : undefined} aria-label={revalidatingMask ? undefined : (note.title || t('笔记', 'Note'))} aria-busy={loading || revalidatingMask} aria-hidden={revalidatingMask || undefined} data-revalidating-mask={revalidatingMask ? 'true' : undefined} style={revalidatingMask ? { opacity: 0, pointerEvents: 'none' } : undefined}>
    {returnBanner}
    {error && <ErrorState error={error} onRetry={onRetry} />}
    {note.isDeleted && (() => {
      const deletedAt = typeof (note as unknown as Record<string, unknown>).deletedAt === 'number'
        ? (note as unknown as Record<string, unknown>).deletedAt as number : null;
      const elapsed = deletedAt ? Math.floor((Date.now() / 1000 - deletedAt) / 86400) : 0;
      const remaining = Math.max(0, 30 - elapsed);
      return <div className="ax-trash-banner">
        <span className="ax-trash-banner-text"><Trash2 size={15} aria-hidden="true" />{t(`此笔记位于最近删除中，将在 ${remaining} 天后永久删除。`, `This note is in Recently Deleted and will be permanently removed in ${remaining} days.`)}</span>
        <div className="ax-trash-banner-actions">
          <button type="button" className="ax-button ax-danger" onClick={() => setConfirmPermanentDelete(true)}>{t('永久删除', 'Delete Permanently')}</button>
          <button type="button" className="ax-button ax-primary" onClick={onRestore}>{t('恢复', 'Restore')}</button>
        </div>
      </div>;
    })()}
    {confirmPermanentDelete && note.isDeleted && <ConfirmDialog
      title={t('永久删除笔记？', 'Delete Note Permanently?')}
      description={t('此操作无法撤销，笔记内容将被永久移除。', 'This action cannot be undone. The note will be permanently removed.')}
      confirmLabel={t('永久删除', 'Delete Permanently')}
      destructive
      onClose={() => setConfirmPermanentDelete(false)}
      onConfirm={async () => {
        await withWorkspaceWriteBarrier(async () => {
          await request('trash.purge', { id: note.id, kind: 'note', expectedUpdatedAt: note.updatedAt });
          useWorkspaceStore.getState().forgetEntity(note.id, 'notes');
          onChanged();
        });
      }}
    />}
    {(catalog.error || connections.error || categories.error) && <ErrorState error={catalog.error || connections.error || categories.error || ''} onRetry={() => { catalog.reload(); connections.reload(); categories.reload(); }} />}
    {saveError && <div><ErrorState error={saveError} onRetry={saveConflict ? undefined : onRetrySave} /><div className="ax-draft-recovery">{!note.isLocked && <button type="button" className="ax-button" onClick={onSaveDraftAsNew}>{t('保存草稿为新笔记', 'Save Draft as a New Note')}</button>}<button type="button" className="ax-button" onClick={onDiscardDraft}>{t('重新载入已保存版本…', 'Reload Saved Version…')}</button></div></div>}
    <div className="ax-note-editor-scroll">
      {mainScene && <NoteTimestamp note={note} folder={folders.get(note.folderId)} zoomScale={preferences.zoomScale} onError={onError} />}
      {connections.data && connections.data.length > 0 && <div className="ax-note-connections">
        <Link2 size={12} className="ax-note-connections-icon" aria-hidden="true" />
        {connections.data.map((raw) => {
          const item = record(raw);
          const diagramTitle = text(item.diagramTitle);
          const pageName = text(item.pageName);
          const label = diagramTitle ? (pageName ? `${diagramTitle} · ${pageName}` : diagramTitle) : (text(item.cellLabel) || t('关联画板', 'Linked Pad'));
          const accent = text(item.diagramAccentHex) || 'var(--ax-accent, #e5a900)';
          return <button key={[item.diagramId, item.pageId, item.cellId].join(':')} title={t('打开对应的节点流图形状', 'Open bound shape in Node Flow')} type="button" style={{ '--conn-accent': accent } as CSSProperties}
            onClick={() => onOpen(text(item.diagramId), 'drawio', text(item.pageId) ? text(item.pageId) + ':' + text(item.cellId) : text(item.cellId) || undefined)}>
            <PadFlowchartSymbol size={11.5} strokeWidth={1.4} /><span>{label}</span>
          </button>;
        })}
      </div>}
      {mainScene && <NoteSubpages noteId={note.id} revision={revision} readOnly={note.isDeleted || readOnlyMode} zoomScale={preferences.zoomScale} active={active} onOpen={onOpen} onChanged={onChanged} onError={onError} />}
      <NoteEditor noteId={note.id} document={note.document} scrollTargetId={scrollTargetId} readOnly={note.isDeleted || readOnlyMode} fontSize={preferences.defaultFontSize} zoom={preferences.zoomScale} enableMarkdownShortcuts={preferences.enableMarkdownShortcuts} enableMathNotes={preferences.enableMathNotes} sortCheckedItemsToBottom={preferences.sortCheckedItemsToBottom} onChange={onChange} onOpenNote={(id, subId) => onOpen(id, 'notes', subId)} onError={onError} availableNotes={availableNotes} availableTags={tags} taskCategories={taskCategories} onCreateTaskCategory={async (name, icon, colorHex) => { const category = record(await request('task.category.create', { name, icon, colorHex })); const id = text(category.id); if (!id) throw new Error(t('任务分类响应缺少有效 ID。', 'The task category response has no valid ID.')); onChanged(); categories.reload(); return { id, name: text(category.name), icon: text(category.icon), colorHex: text(category.colorHex) }; }} onSelectTag={onSelectTag} onCreateNote={async (title) => { const value = record(await request('note.create', { title, document: { schemaVersion: 1, segments: [makeRichText(title, preferences.newNoteStartsWith)] }, folderId: note.folderId })); onChanged(); return text(value.id) || null; }} onCreateAttachment={(file) => createAttachment(note.id, file)} resolveAttachment={resolveAttachment} onOpenEmbed={(kind, id) => onOpen(id, kind === 'drawioDiagram' ? 'drawio' : kind === 'mindMap' ? 'map' : 'database')} onRequestInsertBlock={insertBlock} renderEmbed={(context) => <NoteEmbed context={context} revision={revision} onOpen={onOpen} />} />
    </div>
    <div ref={hudRef} className="ax-note-zoom-hud" role="status" aria-live="polite" aria-label={t('文档缩放比例', 'Document zoom level')} aria-hidden="true">
      <button ref={hudMinusRef} type="button" title={t('缩小 (Ctrl + 滚轮向下)', 'Zoom out')} aria-label={t('缩小', 'Zoom out')} onClick={() => stepZoomFromHud(-1)}><Minus size={14} /></button>
      <button type="button" className="ax-note-zoom-hud-value" title={t('点击重置为 100%', 'Reset to 100%')} onClick={resetZoomFromHud}><span ref={hudPercentRef}>{Math.round(preferences.zoomScale * 100)}%</span></button>
      <button ref={hudPlusRef} type="button" title={t('放大 (Ctrl + 滚轮向上)', 'Zoom in')} aria-label={t('放大', 'Zoom in')} onClick={() => stepZoomFromHud(1)}><Plus size={14} /></button>
    </div>
    {mainScene && (preferences.showWordCountBar || focus || preferences.zoomScale !== 1) &&
      <NoteStatsStrip note={note} saveState={saveState} onSelectTag={onSelectTag} zoomScale={preferences.zoomScale} onError={onError} />}
  </section>;
}
