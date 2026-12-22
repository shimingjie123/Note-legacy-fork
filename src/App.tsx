import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CSSProperties } from 'react';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { resolveSidebarMetrics } from './styles/theme';
import { dispatchWorkspaceCommand, nodeFlowDisplayLabel, nodeFlowReturnIndex, resolveInspectorMode, useWorkspaceStore, WORKSPACE_LAYOUT } from './store';
import Sidebar, { ActivityRail } from './components/sidebar';
import type { LibraryData } from './components/sidebar/model';
import { useSidebarProjection } from './components/sidebar/useSidebarProjection';
import NoteInspector from './components/inspector';
import GalleryView from './components/notes/GalleryView';
import { NotePane } from './components/notes/NotePane';
import { AttachmentView } from './components/notes/AttachmentView';
import { TrashView } from './components/notes/TrashView';
import { TemplatesDialog } from './components/notes/TemplatesDialog';
import { PasswordDialog } from './components/notes/PasswordDialog';
import { ConfirmDialog } from './components/common/Dialog';
import { useLanguage } from './components/common/useLanguage';
import { items, message, record, text } from './components/common/models';
import { checkForAppUpdate, request } from './api';
import type { AppUpdateInfo } from './api';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { GlobalSearch } from './components/shell/GlobalSearch';
import { SettingsPanel } from './components/shell/SettingsPanel';
import { ShortcutDialog } from './components/shell/ShortcutDialog';
import { Toolbar } from './components/shell/Toolbar';
import { WindowTitleBar } from './components/shell/WindowTitleBar';
import { WelcomeDialog } from './components/shell/WelcomeDialog';
import { useAppController } from './components/shell/useAppController';
import { DocumentTabs } from './components/shell/DocumentTabs';
import { useDocumentTabs } from './components/shell/useDocumentTabs';
import { usePanelPresence } from './components/shell/usePanelPresence';
import { useMoreActions } from './components/shell/useMoreActions';
import { NoteDeleteDialog } from './components/notes/NoteDeleteDialog';
import { getNoteWindowId, getQuickNoteWindowId } from './api/note-output';
import { NoteWindowScene } from './components/shell/NoteWindowScene';
import { AiAssistantDock } from './components/ai/AiAssistantDock';
import { usePersistedFlag } from './components/common/usePersistedFlag';
import './components/common/common.css';
import './components/shell/shell.css';
import './components/notes/notes.css';

const PadWorkspace = lazy(() => import('./components/pad'));
const MapWorkspace = lazy(() => import('./components/map'));
const PagesWorkspace = lazy(() => import('./components/workspace'));
const CodePagesWorkspace = lazy(() => import('./components/codepages').then(m => ({ default: m.CodePagesWorkspace })));
const WorkbenchWorkspace = lazy(() => import('./components/workbench').then(m => ({ default: m.WorkbenchWorkspace })));
export default function App() {
  const quickId = getQuickNoteWindowId();
  const sceneId = quickId || getNoteWindowId();
  return sceneId ? <NoteWindowScene key={sceneId} sceneId={sceneId} quick={!!quickId} /> : <WorkspaceApp />;
}

const emptyLibrary: LibraryData = { entries: [], folders: [], notes: [], defaultFolderId: null };
const AI_DOCK_WIDTH_KEY = 'note.ai.dockWidth';
const AI_DOCK_DEFAULT_WIDTH = 392;

function readAiDockWidth(): number | null {
  try {
    const raw = window.localStorage.getItem(AI_DOCK_WIDTH_KEY);
    if (raw === null) return null;
    const value = Number(raw);
    if (Number.isFinite(value)) return Math.round(Math.max(0, value));
  } catch { /* storage may be unavailable */ }
  return null;
}

function persistAiDockWidth(value: number): void {
  try { window.localStorage.setItem(AI_DOCK_WIDTH_KEY, String(Math.round(Math.max(0, value)))); } catch { /* storage may be unavailable */ }
}

function WorkspaceApp() {
  const app = useAppController();
  // The native main window starts hidden; reveal it as soon as the shell is committed so the
  // first visible frame already has a painted title bar, rail, toolbar and sidebar.
  useLayoutEffect(() => {
    if (!isTauri()) return;
    void invoke('reveal_main_window').catch(() => undefined);
  }, []);
  const t = useLanguage();
  const { state, preferences, section, selectedId, session } = app;
  const [library, setLibrary] = useState(emptyLibrary);
  const [searchQuery, setSearchQuery] = useState('');
  const [notesDestination, setNotesDestination] = useState('');
  const [noteSearch, setNoteSearch] = useState<Set<string> | null>(null);
  const searchIsCurrent = useSidebarProjection(() => setNoteSearch(null));
  const activeQuery = searchQuery.trim();
  useEffect(() => {
    if (!activeQuery) { setNoteSearch(null); return; }
    let active = true;
    const timer = window.setTimeout(() => {
      void request('search', { scope: 'notes', projection: 'ids', query: activeQuery }).then(value => {
        if (!active || !searchIsCurrent()) return;
        const ids = items(record(value).results).map(result => text(record(result).id)).filter(Boolean);
        setNoteSearch(new Set(ids));
      }).catch(failure => { if (active && searchIsCurrent()) { setNoteSearch(new Set()); app.onError(message(failure)); } });
    }, 90);
    return () => { active = false; window.clearTimeout(timer); };
  }, [activeQuery, state.revision, searchIsCurrent, app.onError]);
  // Keep previous matching IDs visible while the debounced query is in flight to avoid empty-state flicker.
  const noteSearchIds = activeQuery ? noteSearch : null;
  const scopedNoteSearchIds = useMemo(() => {
    if (!noteSearchIds) return null;
    if (!app.visibleNoteIds) return noteSearchIds;
    const scoped = new Set<string>();
    for (const id of app.visibleNoteIds) if (noteSearchIds.has(id)) scoped.add(id);
    return scoped;
  }, [noteSearchIds, app.visibleNoteIds]);
  const returnIndex = nodeFlowReturnIndex(state);
  const nodeFlowOrigin = returnIndex === state.historyIndex - 1 ? state.navigationHistory[returnIndex]?.nodeFlowOrigin : undefined;
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(window.innerWidth);
  const sidebarHost = useRef<HTMLElement>(null);
  const [discardDraft, setDiscardDraft] = useState(false);
  const drag = useRef<{ pointerId: number; startX: number; startWidth: number; live?: number } | null>(null);
  const [artboardMounted, setArtboardMounted] = useState(section === 'artboard');
  const [aiDockOpen, setAiDockOpen] = usePersistedFlag('note.ui.aiDockOpen', false);
  const [aiDockWidthPref, setAiDockWidthPref] = useState<number | null>(() => readAiDockWidth());
  useEffect(() => {
    const openDock = () => setAiDockOpen(true);
    window.addEventListener('note:ai-open', openDock);
    return () => window.removeEventListener('note:ai-open', openDock);
  }, [setAiDockOpen]);
  const [mapMounted, setMapMounted] = useState(section === 'map');
  const [graphMounted, setGraphMounted] = useState(section === 'graph');
  const [pagesMounted, setPagesMounted] = useState(section === 'pages');
  const [codeMounted, setCodeMounted] = useState(section === 'code');
  const [workbenchMounted, setWorkbenchMounted] = useState(section === 'workbench');
  const [padSplitVisible, setPadSplitVisible] = useState(false);
  useEffect(() => {
    if (section === 'pages') setPagesMounted(true);
    if (section === 'artboard') setArtboardMounted(true);
    if (section === 'map') setMapMounted(true);
    if (section === 'graph') setGraphMounted(true);
    if (section === 'code') setCodeMounted(true);
    if (section === 'workbench') setWorkbenchMounted(true);
  }, [section]);
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const observer = new ResizeObserver((entries) => { const size = entries[0]?.contentRect.width; if (size) setWidth(size); });
    observer.observe(node); return () => observer.disconnect();
  }, []);
  const metrics = resolveSidebarMetrics({ zoomScale: preferences.value.zoomScale, availableWidth: width, isCanvas: section === 'artboard' || section === 'map' || section === 'graph', persistedWidth: state.sidebarWidth });
  // Free resize range: 0 up to the remaining viewport width (no fixed distance limit).
  const minWidth = 0;
  const clampWidth = (value: number) => Math.round(Math.max(minWidth, Math.min(metrics.maxWidth, value)));
  const sidebarVisible = state.sidebarVisible && !state.focusMode;
  const cancelResize = useCallback(() => {
    drag.current = null;
    sidebarHost.current?.style.removeProperty('--ax-live-width');
  }, []);
  useEffect(() => {
    if (!sidebarVisible) cancelResize();
    const reset = () => { cancelResize(); setLibrary(emptyLibrary); setSearchQuery(''); setNoteSearch(null); setNotesDestination(''); };
    window.addEventListener('note:store-replaced', reset);
    return () => window.removeEventListener('note:store-replaced', reset);
  }, [cancelResize, sidebarVisible]);
  const persistSidebarWidth = (width: number) => {
    // Save the unscaled preference only when the visible divider actually moved.
    if (width === metrics.width) return;
    const sidebarWidth = Math.max(0, Math.round(width / metrics.widthFactor));
    if (sidebarWidth === state.sidebarWidth) return;
    state.setSidebarWidth(sidebarWidth);
    app.run(() => preferences.update({ sidebarWidth }));
  };
  const liveNoteId = session.note?.id ?? null;
  const liveNoteTitle = session.note?.title ?? null;
  const liveNote = useMemo(() => liveNoteId && liveNoteTitle !== null ? { id: liveNoteId, title: liveNoteTitle } : null, [liveNoteId, liveNoteTitle]);
  const documentTabs = useDocumentTabs({
    section, selectedId, notesActive: app.notesActive, library, revision: state.revision,
    liveNote, setViewMode: app.setViewMode, onError: app.onError,
  });
  const showEditor = app.notesActive && app.viewMode === 'list';
  const [notePaneMounted, setNotePaneMounted] = useState(showEditor);
  const [readOnlyMode, setReadOnlyMode] = useState(false);
  useEffect(() => {
    if (showEditor) setNotePaneMounted(true);
  }, [showEditor]);
  const canEdit = showEditor && !!session.note && !session.note.isDeleted && (!session.note.isLocked || session.note.isUnlocked);
  const editingEnabled = canEdit && !readOnlyMode;
  const inspectorApplicable = app.notesActive && !!session.note && !session.note.isDeleted && (!session.note.isLocked || session.note.isUnlocked);
  const inspectorVisible = state.inspectorVisible && inspectorApplicable;
  const dockInspector = resolveInspectorMode(width, state, preferences.value.zoomScale) === 'inline';
  const drawerOpen = inspectorVisible && !dockInspector;
  const inspectorHost = useRef<HTMLElement>(null);
  const inspectorDrag = useRef<{ pointerId: number; startX: number; startWidth: number; live?: number } | null>(null);
  const panel = usePanelPresence(inspectorVisible, inspectorApplicable);
  const search = usePanelPresence(state.isGlobalSearchOpen);
  const shortcuts = usePanelPresence(app.shortcutsOpen);
  const toggleInspector = () => app.run(() => dispatchWorkspaceCommand('view.inspector'));
  const remaining = Math.max(0, Math.floor(width - (state.focusMode ? 0 : metrics.railWidth) - (sidebarVisible ? metrics.width : 0)));
  const inspectorScale = metrics.widthFactor;
  // Free resize range for the AI dock mirrors the sidebar/inspector: 0..available
  // workspace width. Reserve the inspector's current inline width when both are docked.
  const aiDockDefaultWidth = width <= 960
    ? Math.min(360, Math.max(0, width - 76))
    : width <= 1100
      ? Math.min(340, Math.max(300, Math.round(width * 0.3)))
      : AI_DOCK_DEFAULT_WIDTH;
  const inspectorInitial = dockInspector ? Math.min(remaining, Math.max(0, state.inspectorWidth * inspectorScale)) : 0;
  const aiDockMax = Math.max(0, Math.floor(width <= 960 ? width : remaining - (inspectorVisible ? inspectorInitial : 0)));
  const aiDockWidth = aiDockOpen ? Math.max(0, Math.min(aiDockMax, Math.round(aiDockWidthPref ?? aiDockDefaultWidth))) : 0;
  const commitAiDockWidth = (value: number) => {
    const next = Math.max(0, Math.min(aiDockMax, Math.round(value)));
    setAiDockWidthPref(next);
    persistAiDockWidth(next);
  };
  const aiDockConsumesLayout = aiDockOpen && width > 960 ? aiDockWidth : 0;
  const inspectorMin = 0;
  const inspectorMax = Math.max(0, Math.floor(remaining - aiDockConsumesLayout));
  const clampInspector = (value: number) => Math.round(Math.max(inspectorMin, Math.min(inspectorMax, value)));
  const inspectorWidth = dockInspector
    ? clampInspector(state.inspectorWidth * inspectorScale)
    : Math.min(295, Math.max(265, width - 80));
  const cancelInspectorResize = useCallback(() => {
    inspectorDrag.current = null;
    inspectorHost.current?.style.removeProperty('--ax-inspector-live-width');
  }, []);
  useEffect(() => {
    if (!dockInspector || !inspectorVisible) cancelInspectorResize();
  }, [dockInspector, inspectorVisible, cancelInspectorResize]);
  const persistInspectorWidth = (value: number) => {
    const stored = Math.max(0, Math.round(value / inspectorScale));
    if (stored === state.inspectorWidth) return;
    state.setInspectorWidth(stored);
    app.run(() => preferences.update({ inspectorWidth: stored }));
  };
  const closeInspector = state.setInspectorVisible;
  useLayoutEffect(() => {
    const drawer = inspectorHost.current;
    if (!drawerOpen || !drawer || document.querySelector('[aria-modal="true"]')) return;
    if (!drawer.contains(document.activeElement)) drawer.focus({ preventScroll: true });
  }, [drawerOpen]);
  useEffect(() => {
    if (!drawerOpen) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [aria-expanded="true"][role="combobox"]')) return;
      event.preventDefault();
      closeInspector(false);
      host.current?.querySelector<HTMLElement>('.ax-toolbar-inspector')?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', dismiss);
    return () => window.removeEventListener('keydown', dismiss);
  }, [drawerOpen, closeInspector]);
  const more = useMoreActions(app);
  const [updateVersion, setUpdateVersion] = useState<string | null>(null);
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    const onChecked = (event: Event) => {
      const detail = (event as CustomEvent<AppUpdateInfo>).detail;
      if (active && detail) setUpdateVersion(detail.hasUpdate ? detail.latestVersion : null);
    };
    window.addEventListener('note:update-checked', onChecked);
    const timer = window.setTimeout(() => {
      void checkForAppUpdate().then((info) => {
        if (active) setUpdateVersion(info.hasUpdate ? info.latestVersion : null);
      }).catch(() => undefined);
    }, 5000);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener('note:update-checked', onChecked);
    };
  }, []);
  const showDrawer = panel.present && !dockInspector;
  const inspector = panel.present && session.note && !session.revalidatingMask ? <NoteInspector onClose={drawerOpen ? () => closeInspector(false) : undefined} noteId={session.note.id} note={session.note} document={session.note.document} revision={state.revision} onOpenNote={app.openNote} onOpenEntity={app.openEntity} onNotice={app.notify} onChanged={state.refresh} onError={app.onError} /> : null;
  return <div ref={host} className={`ax-app${state.focusMode ? ' ax-focus-mode' : ''}`} data-section={section}
    onContextMenu={event => {
      if (event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input, textarea, [contenteditable="true"]')) return;
      event.preventDefault();
    }}>
    <WindowTitleBar section={section} viewMode={app.viewMode} language={preferences.value.language} focusMode={state.focusMode} sidebarVisible={sidebarVisible} inspectorVisible={section === 'artboard' ? padSplitVisible : inspectorVisible} />
    <Toolbar sidebarVisible={sidebarVisible} inspectorVisible={section === 'artboard' ? padSplitVisible : inspectorVisible} canEdit={editingEnabled} showEditorTools={showEditor && (section !== 'tags' || !!session.note)} showInspectorToggle={section === 'artboard' || inspectorApplicable} showNewNote={section !== 'pages' || !sidebarVisible} readOnlyMode={readOnlyMode} canToggleReadOnly={canEdit} onToggleReadOnly={() => setReadOnlyMode(value => !value)} zoomScale={preferences.value.zoomScale} searchOpen={state.isGlobalSearchOpen} searchQuery={activeQuery} searchCount={scopedNoteSearchIds?.size ?? 0} onClearSearch={() => setSearchQuery('')} canGoBack={state.canNavigateBack} nodeFlowLabel={nodeFlowOrigin ? nodeFlowDisplayLabel(nodeFlowOrigin) || t('节点流图', 'Node Flow') : undefined} onSidebar={app.toggleSidebar} onInspector={toggleInspector} onBack={app.goBack} onNew={() => app.run(() => app.create('notes'))} onSearch={app.toggleSearch} onEditorCommand={app.command} onConvertToPage={() => app.run(app.noteActions.convertToPage)} onCompileToPad={() => app.run(app.noteActions.compileToPad)} canConvertToPage={editingEnabled && !session.note?.isLocked && !session.revalidatingMask} moreItems={more} aiVisible={aiDockOpen} onToggleAi={() => setAiDockOpen(!aiDockOpen)} />
    <div className="ax-workspace ax-shell-client">
      {!state.focusMode && <div className="ax-rail-host" inert={drawerOpen} style={{ width: metrics.railWidth }} data-workspace-focus="sidebar"><ActivityRail section={section} sidebarExpanded={sidebarVisible} onSectionChange={app.selectRail} onSettings={app.openSettings} updateVersion={updateVersion} revision={state.revision} /></div>}
      <aside ref={sidebarHost} className="ax-sidebar-host" hidden={!sidebarVisible} inert={!sidebarVisible || drawerOpen} aria-hidden={!sidebarVisible} style={{ '--ax-sidebar-width': `${metrics.width}px` } as CSSProperties} data-workspace-focus="sidebar"><Sidebar library={library} onLibraryChange={setLibrary} section={section} attachmentKind={app.filter.attachmentKind ?? null} selectedId={selectedId} revision={state.revision} onSelect={app.onOpen} onReserveSectionIntent={app.reserveSectionIntent} onSectionChange={app.changeSection} onChanged={state.refresh} onError={app.onError} onNotice={app.notify} onFilterChange={app.setFilter} onBeforeMutation={app.beforeMutation} onCreationDestinationChange={app.setCreationDestination} onVisibleNotesChange={app.setVisibleNoteIds} defaultSort={preferences.value.defaultSort} sortDirection={preferences.value.sortDirection} newNoteStartsWith={preferences.value.newNoteStartsWith} noteQuery={searchQuery} noteSearchIds={noteSearchIds} onNoteQueryChange={setSearchQuery} onNoteDestinationChange={setNotesDestination} onOpenEntity={(id, kind) => { void app.openEntity(id, kind).catch((failure: unknown) => app.onError(failure instanceof Error ? failure.message : String(failure))); }} /></aside>
      {sidebarVisible && <div className="ax-sidebar-resizer" inert={drawerOpen} role="separator" aria-label={t('调整侧边栏宽度', 'Resize Sidebar')} title={t('拖动调整侧边栏宽度，双击恢复默认', 'Drag to resize the sidebar, double-click to reset')} aria-orientation="vertical" aria-valuemin={minWidth} aria-valuemax={metrics.maxWidth} aria-valuenow={metrics.width} tabIndex={0}
        onDoubleClick={() => persistSidebarWidth(clampWidth(WORKSPACE_LAYOUT.sidebarDefault * metrics.widthFactor))}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary || drag.current) return;
          // WebKit can otherwise start dragging the row that slides under the original press.
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: metrics.width };
        }}
        onPointerMove={(event) => {
          const active = drag.current;
          if (!active || active.pointerId !== event.pointerId) return;
          const movement = event.clientX - active.startX;
          if (active.live === undefined && Math.abs(movement) < 1) return;
          active.live = clampWidth(active.startWidth + movement);
          sidebarHost.current?.style.setProperty('--ax-live-width', active.live + 'px');
        }}
        onPointerUp={(event) => {
          const active = drag.current;
          if (!active || active.pointerId !== event.pointerId) return;
          cancelResize();
          if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
          if (active.live !== undefined) persistSidebarWidth(active.live);
        }}
        onLostPointerCapture={(event) => { if (drag.current?.pointerId === event.pointerId) cancelResize(); }}
        onPointerCancel={(event) => { if (drag.current?.pointerId === event.pointerId) cancelResize(); }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          persistSidebarWidth(clampWidth(metrics.width + (event.key === 'ArrowLeft' ? -10 : 10)));
        }} />}
      <main className="ax-detail" inert={drawerOpen} data-workspace-focus={showEditor ? 'editor' : section === 'artboard' || section === 'map' || section === 'graph' ? 'canvas' : section === 'code' ? 'editor' : 'sidebar'}>
        {!state.focusMode && documentTabs.showTabs && <DocumentTabs
          tabs={documentTabs.tabs}
          activeKey={documentTabs.activeKey}
          onActivate={documentTabs.activateTab}
          onClose={documentTabs.closeTab}
          onCloseOthers={documentTabs.closeOtherTabs}
          onCloseRight={documentTabs.closeTabsToRight}
          onCloseAll={documentTabs.closeAllTabs} />}
        <div className="ax-document-stage">
        {(workbenchMounted || section === 'workbench') && <div className="ax-studio-pane" hidden={section !== 'workbench'} aria-hidden={section !== 'workbench'} inert={section !== 'workbench'}><Suspense><WorkbenchWorkspace active={section === 'workbench'} onOpenPage={(id) => { void app.openEntity(id, 'notion').catch((failure: unknown) => app.onError(failure instanceof Error ? failure.message : String(failure))); }} onOpenEntity={(id, kind) => { void app.openEntity(id, kind).catch((failure: unknown) => app.onError(failure instanceof Error ? failure.message : String(failure))); }} /></Suspense></div>}
        {(codeMounted || section === 'code') && <div className="ax-studio-pane" hidden={section !== 'code'} aria-hidden={section !== 'code'} inert={section !== 'code'}><Suspense><CodePagesWorkspace onOpenNote={app.openNote} onNotice={app.notify} onError={(error) => app.onError(error instanceof Error ? error.message : String(error))} /></Suspense></div>}
        {(artboardMounted || section === 'artboard') && <div className="ax-studio-pane" hidden={section !== 'artboard'} aria-hidden={section !== 'artboard'} inert={section !== 'artboard'}><Suspense><PadWorkspace kind="artboard" getTemplateFolderId={app.getTemplateFolderId} isActive={section === 'artboard'} selectedId={state.selectedBySection.artboard} onSelect={(id) => { if (useWorkspaceStore.getState().section === 'artboard') state.select(id); }} onOpenNote={app.openNoteFromNodeFlow} onSplitVisibilityChange={setPadSplitVisible} onActionNoteChange={app.setPadActionNote} /></Suspense></div>}
        {(mapMounted || section === 'map') && <div className="ax-studio-pane" hidden={section !== 'map'} aria-hidden={section !== 'map'} inert={section !== 'map'}><Suspense><MapWorkspace kind="mindmap" selectedId={state.selectedBySection.map} onSelect={(id) => { if (useWorkspaceStore.getState().section === 'map') state.select(id); }} onOpenNote={app.openNote} onActionNoteChange={app.setMapActionNote} /></Suspense></div>}
        {(graphMounted || section === 'graph') && <div className="ax-studio-pane" hidden={section !== 'graph'} aria-hidden={section !== 'graph'} inert={section !== 'graph'}><Suspense><MapWorkspace kind="topology" selectedId={state.selectedBySection.graph} onSelect={(id) => { if (useWorkspaceStore.getState().section === 'graph') state.select(id); }} onOpenNote={app.openNote} onActionNoteChange={app.setMapActionNote} /></Suspense></div>}
        {(pagesMounted || section === 'pages') && <div className="ax-studio-pane" hidden={section !== 'pages'} aria-hidden={section !== 'pages'} inert={section !== 'pages'}><Suspense><PagesWorkspace selectedId={section === 'pages' ? selectedId : state.selectedBySection.pages} onSelect={state.select} onOpenNote={app.openNote} onNotice={app.notify} /></Suspense></div>}
        {section === 'attachments' && <AttachmentView revision={state.revision} selectedId={selectedId} kind={app.filter.attachmentKind} showsCategoryTabs={!sidebarVisible}
          query={app.attachmentQuery} onQueryChange={app.setAttachmentQuery} onKindChange={attachmentKind => app.setFilter({ attachmentKind })}
          onSelect={state.select} onOpenNote={app.openAttachmentNote} onChanged={state.refresh} />}
        {section === 'trash' && <TrashView revision={state.revision} kind={app.filter.trashKind} onOpen={app.onOpen} onChanged={state.refresh} onBeforeMutation={app.beforeMutation} />}
        {app.notesActive && app.viewMode === 'gallery' && <GalleryView revision={state.revision} selectedId={selectedId} noteIds={scopedNoteSearchIds ?? app.visibleNoteIds} destination={activeQuery ? t('搜索结果', 'Search Results') : notesDestination || t('全部笔记', 'All Notes')} query={searchQuery} onQueryChange={setSearchQuery} groupByDate={preferences.value.groupByDate} sort={preferences.value.defaultSort} direction={preferences.value.sortDirection} onSelect={(id) => app.run(() => app.navigate(section, id))} onOpen={(id) => app.onOpen(id, 'notes')} onChanged={state.refresh} onError={app.onError} onLock={(id, mode = 'lock') => app.setPassword({ id, mode })} onOpenInNewWindow={(id) => app.run(() => app.openWindow(id))} />}
        {(notePaneMounted || showEditor) && <div className="ax-studio-pane" hidden={!showEditor} aria-hidden={!showEditor} inert={!showEditor}><NotePane mainScene library={section === 'notes' ? library : undefined} active={showEditor} note={session.note} selectedId={app.sessionNoteId} scrollTargetId={showEditor && state.activeTarget.id === app.sessionNoteId ? state.activeTarget.subId ?? undefined : undefined} loading={session.loading} revalidatingMask={session.revalidatingMask} error={session.error} saveState={session.saveState} saveError={session.saveError} saveConflict={session.saveConflict} revision={state.revision} preferences={preferences.value} readOnlyMode={readOnlyMode} onChange={session.updateDocument} onRetry={session.reload} onRetrySave={() => app.run(session.retrySave)} onDiscardDraft={() => setDiscardDraft(true)} onSaveDraftAsNew={() => app.run(async () => { const id = await session.saveDraftAsNew(); app.openNote(id); })} onNew={() => app.run(() => app.create('notes'))} onSelectTag={app.selectTag} unlock={app.unlock} onRestore={() => app.run(() => app.mutateNote('note.restore'))} onOpen={app.onOpen} onError={app.onError} onChanged={state.refresh} /></div>}
        </div>
      </main>
      {showDrawer && <button type="button" className="ax-inspector-scrim" aria-label={t('关闭检查器', 'Close Inspector')} onClick={() => state.setInspectorVisible(false)} data-closing={panel.closing || undefined} inert={panel.closing} />}
      {panel.present && dockInspector && !panel.closing && <div className="ax-inspector-resizer" inert={panel.closing || undefined} role="separator" aria-label={t('调整右侧栏宽度', 'Resize Inspector')} aria-orientation="vertical" aria-valuemin={inspectorMin} aria-valuemax={inspectorMax} aria-valuenow={Math.round(inspectorWidth)} tabIndex={0}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary || inspectorDrag.current) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          inspectorDrag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: inspectorWidth };
        }}
        onPointerMove={(event) => {
          const active = inspectorDrag.current;
          if (!active || active.pointerId !== event.pointerId) return;
          const movement = active.startX - event.clientX;
          if (active.live === undefined && Math.abs(movement) < 1) return;
          active.live = clampInspector(active.startWidth + movement);
          inspectorHost.current?.style.setProperty('--ax-inspector-live-width', active.live + 'px');
        }}
        onPointerUp={(event) => {
          const active = inspectorDrag.current;
          if (!active || active.pointerId !== event.pointerId) return;
          cancelInspectorResize();
          if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
          if (active.live !== undefined) persistInspectorWidth(active.live);
        }}
        onLostPointerCapture={(event) => { if (inspectorDrag.current?.pointerId === event.pointerId) cancelInspectorResize(); }}
        onPointerCancel={(event) => { if (inspectorDrag.current?.pointerId === event.pointerId) cancelInspectorResize(); }}
        onDoubleClick={() => persistInspectorWidth(WORKSPACE_LAYOUT.inspectorDefault * inspectorScale)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          persistInspectorWidth(clampInspector(inspectorWidth + (event.key === 'ArrowLeft' ? 10 : -10)));
        }} />}
      {panel.present && <aside ref={inspectorHost} tabIndex={drawerOpen ? -1 : undefined} data-workspace-focus="sidebar" aria-label={t('检查器', 'Inspector')} className={`ax-inspector-host${dockInspector ? '' : ' ax-inspector-drawer'}`} style={{ '--inspector-width': inspectorWidth + 'px' } as CSSProperties}
        data-closing={panel.closing || undefined} inert={panel.closing} aria-hidden={panel.closing} onAnimationEnd={panel.finishExit}>{inspector}</aside>}
      <AiAssistantDock open={aiDockOpen} width={aiDockWidth} maxWidth={aiDockMax} defaultWidth={aiDockDefaultWidth} onWidthChange={commitAiDockWidth} onClose={() => setAiDockOpen(false)} onOpenSettings={app.openSettings} />
    </div>
    {search.present && <GlobalSearch initialQuery={activeQuery} folderId={app.searchFolderId} onClose={() => state.setGlobalSearchOpen(false)} onOpen={app.onOpen} onNew={(kind) => app.run(() => app.create(kind))} onShortcuts={() => app.setShortcutsOpen(true)} onInspector={toggleInspector} closing={search.closing} onExit={search.finishExit} />}
    {app.settingsOpen && <SettingsPanel initialTab={app.settingsInitialTab} onImportFiles={app.importFiles} onImportFolder={app.importFolder} authentication={app.authentication} value={preferences.value} error={preferences.error} onChange={preferences.update} onClose={app.closeSettings} onChanged={state.refresh} onNotice={app.notify} onBeforeMutation={app.beforeMutation} onReload={preferences.reload} />}
    {app.templatesOpen && <TemplatesDialog revision={state.revision} getFolderId={app.getTemplateFolderId} sourceNoteId={editingEnabled ? session.note?.id : undefined} onClose={app.closeTemplates} onCreated={app.openNote} onChanged={state.refresh} onBeforeMutation={app.beforeMutation} />}
    {app.welcomeOpen && <WelcomeDialog onClose={app.welcome.close} busy={app.welcome.busy} error={app.welcome.error} />}
    {shortcuts.present && <ShortcutDialog onClose={() => app.setShortcutsOpen(false)} closing={shortcuts.closing} onExit={shortcuts.finishExit} />}
    {discardDraft && <ConfirmDialog title={t('重新载入已保存版本？', 'Reload the Saved Version?')} description={t('当前未保存的草稿会被后端最新版本替换。若要保留内容，请先保存为新笔记。', 'The unsaved draft will be replaced with the latest saved version. Save it as a new note first to keep your changes.')} confirmLabel={t('重新载入', 'Reload')} destructive onClose={() => setDiscardDraft(false)} onConfirm={async () => { await session.discardDraft(); }} />}
    {app.restoreOpen && <ConfirmDialog title={t('恢复工作区备份', 'Restore Workspace Backup')} description={t('恢复会替换当前工作区的笔记、页面、画板和设置。', 'Restoring replaces the notes, pages, pads and settings in this workspace.')} confirmLabel={t('选择备份…', 'Choose Backup…')} destructive onClose={() => app.setRestoreOpen(false)} onConfirm={app.restoreBackup} />}
    {app.password && <PasswordDialog mode={app.password.mode} passwordHint={app.master.hint} onClose={() => app.setPassword(null)} onSubmit={app.submitPassword} />}
    {app.deleting && <NoteDeleteDialog note={app.deleting} onClose={() => app.setDeleting(null)} onDeleted={(id) => { state.forgetEntity(id); state.refresh(); }} />}
    <WorkspaceToast notice={app.notice} elevated={section === 'artboard' || section === 'map' || section === 'graph' || section === 'code'} onDismiss={app.dismissNotice} />
    {preferences.error && !app.settingsOpen && <button type="button" className="ax-settings-error" onClick={() => void app.openSettings()} title={message(preferences.error)}>{t('设置加载失败 · 点击重试', 'Settings unavailable · Open to retry')}</button>}
  </div>;
}

function WorkspaceToast({ notice, elevated, onDismiss }: { notice: { text: string; error: boolean } | null; elevated?: boolean; onDismiss: () => void }) {
  const t = useLanguage();
  const last = useRef(notice);
  useEffect(() => { if (notice) last.current = notice; }, [notice]);
  const presence = usePanelPresence(!!notice);
  const current = notice ?? last.current;
  if (!presence.present || !current) return null;
  const Icon = current.error ? CircleAlert : CircleCheck;
  return createPortal(<div className={`ax-toast${current.error ? ' ax-toast-error' : ''}`} role={current.error ? 'alert' : 'status'}
    data-elevated={elevated ? 'true' : undefined}
    data-closing={presence.closing || undefined} aria-hidden={presence.closing || undefined} onAnimationEnd={presence.finishExit}>
    <Icon size={13} fill="currentColor" aria-hidden="true" /><span>{current.text}</span>
    {current.error && <button type="button" className="ax-toast-dismiss" aria-label={t('关闭提示', 'Dismiss')} onClick={onDismiss}><X size={12} /></button>}
  </div>, document.body);
}
