import { freeNodePosition } from './geometry';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Boxes, CodeXml, ChevronDown, ChevronUp, FilePlus2, FileText, Link, Link2Off, Pencil, Plus, Redo2, StickyNote, Trash2, Undo2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { usePersistedFlag } from '../common/usePersistedFlag';
import { MapFitSymbol, MapLayoutSymbol, MindMapSymbol, TopologySymbol } from './MapSymbols';
import { MindMapWorkspace } from './MindMapWorkspace';
import { createMindSheetFromTemplate, mindMapTemplateTitle } from './mindmapTemplates';
import type { MindMapTemplateId } from './mindmapTemplates';
import { MindMapTemplateGallery } from './MindMapTemplateGallery';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { primaryModifier } from '../../api';
import { useWorkspaceStore } from '../../store';
import { registerWorkspaceCommand } from '../../store/commands';
import { flushWorkspaceChanges } from '../../store/transitions';
import { MapBindingPopover } from './MapBindingPopover';
import { CONTAINMENT_ID, ContainmentWorkspace, MapRibbonButton, MapRibbonGroup } from './ContainmentWorkspace';
import type { BindingChoice } from './MapBindingPopover';
import { MapCanvas } from './MapCanvas';
import { ResizableSplit } from '../workspace/ResizableSplit';
import type { MapCanvasHandle } from './MapCanvas';
import { MapCodeDialog } from './MapCodeDialog';
import { MapConfirmDialog } from './MapDialog';
import { MapInlineField } from './MapObjects';
import { MapNotePane } from './MapNotePane';
import { MapPopover } from './MapPopover';
import type { PopoverAnchor } from './MapPopover';
import { MapSelectionActions } from './MapSelectionActions';
import { errorText, mapApi } from './mapApi';
import { acknowledgeMapFocus, subscribeMapFocus } from './navigation';
import { isTextInput, useMapLanguage } from './platform';
import { bindingId, canRenameNode, newMapEdge, newMapNode, NODE_COLORS } from './types';
import type { DetachedNote, MapDocument, MapEdge, MapNode, MapWorkspaceProps, NoteBinding, NoteSummary, Point, Selection } from './types';
import { useMapDocument } from './useMapDocument';
import { copyMapDraft } from './mapRecovery';
import { createMapFromCode, materializeCodeNotes } from './mapCode';
import { useMapStoreGeneration, useMapStoreLease } from './storeLifetime';
import { mapVisibility, projectMap, projectNoteSummary, useMapVisibility } from './mapVisibility';
import './map.css';

type Menu =
  | { kind: 'context'; anchor: Point; nodeId?: string }
  | { kind: 'binding'; anchor: PopoverAnchor; nodeId: string }
  | { kind: 'color'; anchor: PopoverAnchor; selection: NonNullable<Selection> }
  | { kind: 'overflow'; anchor: PopoverAnchor };
export function MapWorkspace(props: MapWorkspaceProps = {}) {
  const generation = useMapStoreGeneration();
  return <MapWorkspaceOwner key={generation} {...props} />;
}
function MapWorkspaceOwner({ selectedId, onSelect, onOpenNote, onActionNoteChange, kind = 'topology' }: MapWorkspaceProps) {
  const expectedKind = kind;
  const sectionName: 'map' | 'graph' = expectedKind === 'mindmap' ? 'map' : 'graph';
  const store = useMapStoreLease();
  const request = store.request;
  const flush = useCallback(async () => { store.assert(); await flushWorkspaceChanges(); store.assert(); }, [store]);
  const sharedId = useWorkspaceStore(state => state.selectedId);
  const revision = useWorkspaceStore(state => state.revision);
  const id = selectedId === undefined ? sharedId : selectedId;
  const containment = expectedKind === 'topology' && id === CONTAINMENT_ID;
  const state = useMapDocument(containment ? null : id, revision, sectionName);
  const visibility = useMapVisibility();
  const t = useMapLanguage();
  const [selection, setSelection] = useState<Selection>(null);
  const [editing, setEditing] = useState<Selection>(null);
  const [openNodeId, setOpenNodeId] = useState<string | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [codeTarget, setCodeTarget] = useState<MapDocument | null>(null);
  const [codeVisibility, setCodeVisibility] = useState(visibility);
  const [renamingMap, setRenamingMap] = useState(false);
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [topTab, setTopTab] = useState<'home' | 'view' | 'code'>('home');
  const [headerCollapsed, setHeaderCollapsed] = usePersistedFlag('note.ui.mapHeaderCollapsed', false);
  const [confirmUnbind, setConfirmUnbind] = useState<{ node: MapNode; choice: BindingChoice } | null>(null);
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [catalogVisibility, setCatalogVisibility] = useState(-1);
  const catalogReady = catalogVisibility === visibility;
  const masked = state.checkingVisibility || (visibility > 0 && !catalogReady);
  const maskedRef = useRef(masked); maskedRef.current = masked;
  const projectedNotes = useMemo(() => notes.map(projectNoteSummary), [notes, t]);
  const map = useMemo(() => state.map ? (catalogReady ? projectMap(state.map, projectedNotes) : state.map) : null, [state.map, projectedNotes, catalogReady, t]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [splitWidth, setSplitWidth] = useState(420);
  const splitWrite = useRef<Promise<unknown> | null>(null);
  const [workspaceWidth, setWorkspaceWidth] = useState(900);
  const workspace = useRef<HTMLDivElement>(null);
  const canvas = useRef<MapCanvasHandle>(null);
  const actions = useRef({ undo: state.undo, redo: state.redo, create: () => undefined as void, remove: () => undefined as void });
  const run = useCallback((task: Promise<unknown>) => { void task.catch((cause: unknown) => { if (store.current()) setMessage(errorText(cause)); }); }, [store]);
  const selectMap = useCallback((nextId: string | null) => {
    store.assert();
    if (onSelect) onSelect(nextId);
    else useWorkspaceStore.getState().navigateTo(sectionName, nextId);
  }, [onSelect, sectionName, store]);
  const openNote = useCallback((noteId: string) => {
    run(flush().then(() => {
      if (onOpenNote) onOpenNote(noteId);
      else {
        useWorkspaceStore.getState().navigateTo('notes', noteId);
      }
    }));
  }, [onOpenNote, run]);
  const isMapActive = useWorkspaceStore(state => state.section === sectionName);
  useEffect(() => {
    if (!isMapActive) {
      setMenu(null); setConfirmUnbind(null); setEditing(null); setRenamingMap(false); setCodeTarget(null);
    }
  }, [isMapActive]);
  const notesDirtyRef = useRef(true);
  const lastNotesKeyRef = useRef('');
  useEffect(() => {
    const key = `${revision}:${visibility}`;
    if (lastNotesKeyRef.current !== key) {
      lastNotesKeyRef.current = key;
      notesDirtyRef.current = true;
    }
    if (!isMapActive) return;
    if (!notesDirtyRef.current) return;
    let active = true;
    void mapApi.notes().then(result => {
      if (!active || !store.current() || visibility !== mapVisibility()) return;
      notesDirtyRef.current = false;
      setNotes(result.map(projectNoteSummary)); setCatalogVisibility(visibility);
    }).catch((cause: unknown) => { if (active && store.current() && visibility === mapVisibility()) setMessage(errorText(cause)); });
    return () => { active = false; };
  }, [revision, visibility, isMapActive, store]);
  useEffect(() => {
    if (visibility === 0) return;
    setMenu(null); setEditing(null); setConfirmUnbind(null); setMessage(null);
  }, [visibility]);
  useEffect(() => {
    setSelection(null); setEditing(null); setOpenNodeId(null); setMenu(null); setCodeTarget(null); setRenamingMap(false);
  }, [id]);
  useEffect(() => {
    const element = workspace.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth > 0) setWorkspaceWidth(element.clientWidth);
    });
    if (element.clientWidth > 0) setWorkspaceWidth(element.clientWidth);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    let active = true;
    void request<Record<string, unknown>>('settings.get').then(settings => {
      const width = settings['note.map.splitNoteWidth.v1'];
      if (active && !splitWrite.current && typeof width === 'number' && Number.isFinite(width)) setSplitWidth(width);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    if (!isMapActive || masked || state.loading || (id && map?.id !== id)) return;
    const unsubscribe = subscribeMapFocus(noteId => {
      const targetKey = noteId.toUpperCase();
      const node = map?.nodes.find(item => bindingId(item.noteBinding)?.toUpperCase() === targetKey);
      if (node) {
        run(flush().then(() => {
          if (!active) return;
          setSelection({ kind: 'node', id: node.id }); setOpenNodeId(node.id);
          acknowledgeMapFocus(noteId); requestAnimationFrame(() => canvas.current?.fit());
        }));
      } else {
        run(mapApi.findByNote(noteId).then(async owner => {
          if (!active) return;
          if (!owner || owner.id === id) {
            acknowledgeMapFocus(noteId);
            return;
          }
          await flush();
          if (active) selectMap(owner.id);
        }));
      }
    });
    return () => { active = false; unsubscribe(); };
  }, [id, map, masked, isMapActive, state.loading, run, selectMap]);

  const editSelection = (next: Selection) => {
    if (next?.kind === 'node') {
      const node = map?.nodes.find(value => value.id === next.id);
      if (!node || !canRenameNode(node)) return;
    }
    setEditing(next);
    if (next) setSelection(next);
  };
  const commitNodeTitle = (nodeId: string, title: string) => {
    setEditing(null);
    if (!title || maskedRef.current || visibility !== mapVisibility() || !store.current()) return;
    const current = state.current();
    if (!current || current.id !== id) return;
    const node = projectMap(current, projectedNotes).nodes.find(value => value.id === nodeId);
    // mutate records history and sends a versioned write even for an unchanged document.
    if (!node || !canRenameNode(node) || title === node.title) return;
    run(state.mutate(doc => ({
      ...doc, nodes: doc.nodes.map(item => item.id === nodeId ? { ...item, title } : item),
    })));
  };
  const updateNode = (nodeId: string, patch: Partial<Pick<MapNode, 'x' | 'y' | 'colorHex'>>) => state.mutate(current => ({
    ...current, nodes: current.nodes.map(node => node.id === nodeId ? { ...node, ...patch } : node),
  }));
  const updateEdge = (edgeId: string, patch: Partial<MapEdge>) => state.mutate(current => ({
    ...current, edges: current.edges.map(edge => edge.id === edgeId ? { ...edge, ...patch } : edge),
  }));
  const createMap = async (kind: 'topology' | 'mindmap' = expectedKind) => {
    if (kind === 'mindmap') { setTemplatePickerOpen(true); return; }
    setBusy(true); setMessage(null);
    try {
      await flush();
      const title = t('未命名图谱', 'Untitled Map');
      const created = await mapApi.create(title, null, { mapKind: kind, mindmap: null });
      selectMap(created.id); useWorkspaceStore.getState().refresh();
    } catch (cause) { setMessage(errorText(cause)); }
    finally { setBusy(false); }
  };
  const createMindMapFromTemplate = async (templateId: MindMapTemplateId) => {
    setBusy(true); setMessage(null);
    try {
      await flush();
      const isChinese = t('中文', 'EN') === '中文';
      const title = templateId === 'blank' ? t('未命名脑图', 'Untitled Mind Map') : mindMapTemplateTitle(templateId, isChinese);
      const created = await mapApi.create(title, null, {
        mapKind: 'mindmap',
        mindmap: createMindSheetFromTemplate(templateId, title, isChinese),
      });
      selectMap(created.id); useWorkspaceStore.getState().refresh();
      setTemplatePickerOpen(false);
    } catch (cause) {
      setMessage(errorText(cause));
      throw cause;
    } finally { setBusy(false); }
  };
  const createNode = (point: Point, sourceId?: string) => {
    if (!map) return;
    const newId = crypto.randomUUID().toUpperCase();
    run(state.mutate(current => {
      const created = { ...newMapNode(current.nodes, t('新节点', 'New Node'), freeNodePosition(point, current.nodes)), id: newId };
      const edges = sourceId && current.nodes.some(node => node.id === sourceId)
        ? [...current.edges, newMapEdge(sourceId, created.id)] : current.edges;
      return { ...current, nodes: [...current.nodes, created], edges };
    }));
    setSelection({ kind: 'node', id: newId }); setEditing({ kind: 'node', id: newId });
  };
  const addAtCenter = () => {
    if (canvas.current) createNode(canvas.current.newNodePoint());
  };
  const connectNodes = (sourceId: string, targetId: string) => {
    if (!map || sourceId === targetId) return;
    const existing = map.edges.find(edge => edge.sourceNodeId === sourceId && edge.targetNodeId === targetId);
    const edge = existing ?? newMapEdge(sourceId, targetId);
    if (!existing) run(state.mutate(current => ({ ...current, edges: [...current.edges, edge] })));
    setSelection({ kind: 'edge', id: edge.id }); setEditing(null);
  };
  const selectedNode = selection?.kind === 'node' ? map?.nodes.find(node => node.id === selection.id) ?? null : null;
  const selectedEdge = selection?.kind === 'edge' ? map?.edges.find(edge => edge.id === selection.id) ?? null : null;
  const openNode = map?.nodes.find(node => node.id === openNodeId && node.noteBinding.kind !== 'none') ?? null;
  const removeSelection = async (target = selection) => {
    if (!target) return;
    await flush();
    if (target.kind === 'node') {
      await state.mutate(current => ({ ...current, nodes: current.nodes.filter(node => node.id !== target.id),
        edges: current.edges.filter(edge => edge.sourceNodeId !== target.id && edge.targetNodeId !== target.id) }));
      if (openNodeId === target.id) setOpenNodeId(null);
    } else await state.mutate(current => ({ ...current, edges: current.edges.filter(edge => edge.id !== target.id) }));
    setSelection(null); setEditing(null); setMenu(null);
  };
  const toggleNote = (nodeId: string) => {
    run(flush().then(() => setOpenNodeId(current => current === nodeId ? null : nodeId)));
  };
  const revealBoundNote = (nodeId: string) => {
    run(flush().then(() => setOpenNodeId(nodeId)));
  };
  const bind = async (nodeId: string, choice: BindingChoice, confirmed = false) => {
    const node = map?.nodes.find(item => item.id === nodeId);
    if (!map || !node) return;
    if (node.noteBinding.kind === 'detachedMapNote' && !confirmed) {
      setConfirmUnbind({ node, choice }); setMenu(null); return;
    }
    setBusy(true); setMessage(null);
    let createdDetached: DetachedNote | null = null;
    try {
      await flush();
      if (visibility !== mapVisibility()) return;
      let noteBinding: NoteBinding = { kind: 'none' };
      if (choice.kind === 'existing') noteBinding = { kind: 'linkedNote', noteId: choice.noteId };
      if (choice.kind === 'notes') {
        const created = await mapApi.createNote(node.title);
        if (visibility !== mapVisibility()) return;
        setNotes(current => [...current, projectNoteSummary(created)]); noteBinding = { kind: 'linkedNote', noteId: created.id };
      }
      if (choice.kind === 'detached') {
        const created = await mapApi.createDetached(map.id, node.title);
        createdDetached = created;
        if (visibility !== mapVisibility()) {
          await mapApi.removeDetached(created.id, created.updatedAt).catch(() => undefined);
          createdDetached = null;
          return;
        }
        state.registerDetached(created); noteBinding = { kind: 'detachedMapNote', mapNoteId: created.id };
      }
      if (visibility !== mapVisibility()) {
        if (createdDetached) {
          await mapApi.removeDetached(createdDetached.id, createdDetached.updatedAt).catch(() => undefined);
          createdDetached = null;
        }
        return;
      }
      // Unbinding must not republish a title retained by a pre-lock optimistic draft.
      await state.mutate(current => {
        const visible = projectMap(current, projectedNotes).nodes.find(item => item.id === nodeId);
        if (!visible) throw new Error(t('节点不存在。', 'Node no longer exists.'));
        const rebound = { ...visible, noteBinding };
        // The prior binding's redaction flag is not the new binding's access state.
        delete rebound.isRedacted;
        createdDetached = null;
        return { ...current, nodes: current.nodes.map(item => item.id === nodeId ? rebound : item) };
      });
      setOpenNodeId(noteBinding.kind === 'none' ? null : nodeId); setMenu(null); setConfirmUnbind(null);
      useWorkspaceStore.getState().refresh();
    } catch (cause) {
      if (createdDetached) {
        await mapApi.removeDetached(createdDetached.id, createdDetached.updatedAt).catch(() => undefined);
      }
      setMessage(errorText(cause));
    }
    finally { setBusy(false); }
  };
  const travelHistory = (direction: 'undo' | 'redo') => flush().then(() => direction === 'undo' ? state.undo() : state.redo());
  const autoLayout = async () => {
    if (!map) return;
    await flush();
    const current = state.current();
    if (!current || current.id !== map.id || maskedRef.current || visibility !== mapVisibility()) return;
    const result = await mapApi.layout(current);
    // The user may have dragged a node, switched maps or lost access during layout.
    if (!store.current() || state.current() !== current || maskedRef.current || visibility !== mapVisibility()) return;
    const positions = new Map(result.nodes.map(node => [node.id, node]));
    await state.mutate(current => ({ ...current, nodes: current.nodes.map(node => {
      const position = positions.get(node.id);
      return position && Number.isFinite(position.x) && Number.isFinite(position.y) ? { ...node, x: position.x, y: position.y } : node;
    }) }));
    if (state.current()?.id !== current.id || visibility !== mapVisibility()) return;
    requestAnimationFrame(() => {
      if (store.current() && state.current()?.id === current.id && visibility === mapVisibility()) canvas.current?.fit();
    });
    setMenu(null);
  };
  const openCode = async () => {
    await flush();
    const current = state.current();
    if (current && visibility === mapVisibility() && !maskedRef.current) {
      setCodeVisibility(visibility); setCodeTarget(structuredClone(projectMap(current, projectedNotes)));
    }
  };
  const applyCode = async (source: string, createNew: boolean) => {
    if (!codeTarget || masked || visibility !== mapVisibility()) return;
    await flush();
    if (visibility !== mapVisibility()) return;
    const parsed = await mapApi.parseCode(source, createNew ? null : codeTarget, projectedNotes.filter(note => !note.isRedacted));
    if (visibility !== mapVisibility()) return;
    // Resolve explicit note-id and inherited bindings before any detached note is created.
    const projected = projectMap({ ...codeTarget, nodes: parsed.nodes }, projectedNotes);
    if (projected.nodes.some((node, index) => !canRenameNode(node) && node.title !== parsed.nodes[index]?.title)) {
      throw new Error(t('受保护的关联节点无法重命名。请先解除绑定或恢复笔记访问权限。', 'A protected linked node cannot be renamed. Unbind it or restore access to the note first.'));
    }
    if (createNew) {
      const created = await createMapFromCode(parsed, codeTarget.folderId, t('未命名图谱', 'Untitled Map'));
      selectMap(created.id);
    } else {
      const next = await materializeCodeNotes(codeTarget, parsed, state.registerDetached);
      await state.replace(next, true, codeTarget.updatedAt);
    }
    setSelection(null); setEditing(null); setOpenNodeId(null);
    useWorkspaceStore.getState().refresh(); requestAnimationFrame(() => canvas.current?.fit());
  };
  const onCanvasKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229 || isTextInput(event.target)) return;
    const modifier = primaryModifier(event), key = event.key.toLowerCase();
    if (modifier && key === 'z') { event.preventDefault(); event.stopPropagation(); run(travelHistory(event.shiftKey ? 'redo' : 'undo')); }
    else if (modifier && key === 'y') { event.preventDefault(); event.stopPropagation(); run(travelHistory('redo')); }
    else if (modifier && ['+', '=', '-','0'].includes(key)) {
      event.preventDefault(); event.stopPropagation();
      if (key === '0') canvas.current?.fit(); else canvas.current?.zoom(key === '-' ? -0.15 : 0.15);
    } else if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); event.stopPropagation(); run(removeSelection()); }
    else if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation();
      if (editing) setEditing(null); else if (openNodeId) run(flush().then(() => setOpenNodeId(null))); else setSelection(null);
    } else if ((event.key === 'F2' || (event.key === 'Enter' && event.target === event.currentTarget)) && selection) { event.preventDefault(); event.stopPropagation(); editSelection(selection); }
  };
  const isMindMapRef = useRef(false);
  isMindMapRef.current = map?.mapKind === 'mindmap';
  actions.current = { undo: () => travelHistory('undo'), redo: () => travelHistory('redo'), create: addAtCenter, remove: () => run(removeSelection()) };
  useEffect(() => {
    const when = () => !isMindMapRef.current && !maskedRef.current && store.current() && useWorkspaceStore.getState().section === sectionName && !useWorkspaceStore.getState().isComposing
      && useWorkspaceStore.getState().focusContext !== 'editor' && !isTextInput(document.activeElement) && !document.querySelector('[role="dialog"][aria-modal="true"]');
    const canvasFocused = () => when() && useWorkspaceStore.getState().focusContext === 'canvas';
    const registrations = [
      registerWorkspaceCommand('edit.undo', () => actions.current.undo(), { when }),
      registerWorkspaceCommand('edit.redo', () => actions.current.redo(), { when }),
      registerWorkspaceCommand('map.addNode', () => actions.current.create(), { when }),
      registerWorkspaceCommand('map.deleteSelection', () => actions.current.remove(), { when }),
      registerWorkspaceCommand('file.delete', () => actions.current.remove(), { when: canvasFocused }),
      registerWorkspaceCommand('view.zoomIn', () => canvas.current?.zoom(0.15), { when }),
      registerWorkspaceCommand('view.zoomOut', () => canvas.current?.zoom(-0.15), { when }),
      registerWorkspaceCommand('view.actualSize', () => canvas.current?.fit(), { when }),
    ];
    return () => registrations.forEach(unregister => unregister());
  }, []);
  const bindingTitles = useMemo(() => {
    const normal = new Map(projectedNotes.map(note => [note.id, note.title]));
    const detached = new Map(state.notes.map(note => [note.id, note.title]));
    return new Map((map?.nodes ?? []).map(node => [node.id, node.noteBinding.kind === 'linkedNote' ? normal.get(node.noteBinding.noteId) ?? ''
      : node.noteBinding.kind === 'detachedMapNote' ? detached.get(node.noteBinding.mapNoteId) ?? '' : '']));
  }, [map, projectedNotes, state.notes]);
  const maximumSplit = Math.max(280, Math.min(680, workspaceWidth * .56, workspaceWidth - 320));
  const contextNode = menu?.kind === 'context' && menu.nodeId ? map?.nodes.find(node => node.id === menu.nodeId) ?? null : null;
  const bindingNode = menu?.kind === 'binding' ? map?.nodes.find(node => node.id === menu.nodeId) ?? null : null;
  const lastOpenNodeRef = useRef<{ mapId: string; node: NonNullable<typeof openNode> } | null>(null);
  if (openNode && map) lastOpenNodeRef.current = { mapId: map.id, node: openNode };
  else if (!openNodeId || (!state.loading && map)) lastOpenNodeRef.current = null;
  useEffect(() => {
    if (!state.loading && map && openNodeId && !openNode) {
      lastOpenNodeRef.current = null;
      setOpenNodeId(null);
    }
  }, [state.loading, map, openNodeId, openNode]);
  const paneNode = openNode ?? (state.loading && openNodeId && lastOpenNodeRef.current?.mapId === (map?.id ?? id)
    ? lastOpenNodeRef.current.node : null);

  if (containment) {
    return <section ref={workspace} className="note-map-theme map-workspace" data-workspace-focus="canvas" aria-label={t('文档包含关系', 'Document Containment')}>
      <ContainmentWorkspace translate={t} onBackToMaps={() => selectMap(null)} />
    </section>;
  }

  if (map && map.mapKind !== expectedKind) {
    const mindmapMode = expectedKind === 'mindmap';
    return <section ref={workspace} className="note-map-theme map-workspace" data-workspace-focus="canvas" aria-label={mindmapMode ? t('思维导图', 'Mind Map') : t('图谱', 'Graph')}>
      <div className="map-workspace-empty">
        {mindmapMode ? <MindMapSymbol size={36} strokeWidth={1.2} /> : <TopologySymbol size={36} strokeWidth={1.2} />}
        <h2>{mindmapMode ? t('请选择一个思维导图', 'Select a mind map') : t('请选择一个图谱', 'Select a graph')}</h2>
        <button className="map-button is-primary" disabled={busy} onClick={() => { void createMap(); }}><Plus size={17} />{mindmapMode ? t('新建脑图', 'New Mind Map') : t('新建图谱', 'New Graph')}</button>
      </div>
    </section>;
  }

  if (map && map.mapKind === 'mindmap') {
    return <section ref={workspace} className="note-map-theme map-workspace" data-workspace-focus="canvas" aria-label={t('思维导图', 'Mind Map')}>
      <MindMapWorkspace
        map={map}
        state={state}
        notes={projectedNotes}
        catalogReady={catalogReady}
        onNotesChange={setNotes}
        revision={revision}
        visibility={visibility}
        masked={masked}
        splitWidth={splitWidth}
        maximumSplit={maximumSplit}
        onSplitWidthCommit={width => {
          setSplitWidth(width);
          const previous = splitWrite.current ?? Promise.resolve();
          const write = previous.catch(() => undefined).then(() =>
            request('settings.update', { settings: { 'note.map.splitNoteWidth.v1': width } }));
          splitWrite.current = write;
          run(write);
        }}
        translate={t}
        onOpenNote={openNote}
        onActionNoteChange={onActionNoteChange}
        flush={flush}
        onSaveRecoveryDraft={() => {
          const draft = state.recovery;
          if (!draft) return;
          run(copyMapDraft({ ...draft, map: projectMap(draft.map, projectedNotes) }, draft.map.title + t(' 恢复副本', ' Recovered Copy')).then(async created => {
            state.clearRecovered();
            await flush();
            selectMap(created.id);
            useWorkspaceStore.getState().refresh();
          }));
        }}
      />
    </section>;
  }

  return <section ref={workspace} className="note-map-theme map-workspace" data-workspace-focus="canvas" aria-label={t('图谱', 'Map')}>
    {masked && <div className="map-pane-status" role="status">
      <span>{message || (state.error && !state.recovery) ? t('暂时无法确认笔记访问权限。', 'Unable to verify note access.')
        : t('正在重新核对笔记访问权限。', 'Rechecking note access.')}</span>
      <button className="map-button" type="button" onClick={() => useWorkspaceStore.getState().refresh()}>{t('重试', 'Retry')}</button>
    </div>}
    <header hidden={masked} inert={masked} style={masked ? { display: 'none' } : undefined} className={'map-header map-wps-header' + (headerCollapsed ? ' is-collapsed' : '')}
      onContextMenu={event => {
        if (!map || isTextInput(event.target)) return;
        event.preventDefault();
        setMenu({ kind: 'overflow', anchor: { x: event.clientX, y: event.clientY } });
      }}>
      {headerCollapsed ? <button type="button" className="ax-toolbar-expand map-header-expand" onClick={() => setHeaderCollapsed(false)}
        title={t('展开顶部工具栏', 'Expand Toolbar')} aria-label={t('展开顶部工具栏', 'Expand Toolbar')} aria-expanded={false}>
        <ChevronDown size={13} strokeWidth={2.2} aria-hidden="true" /><span>{t('展开工具栏', 'Show Toolbar')}</span>
      </button> : <>
      <div className="map-wps-title-row">
        <div className="map-wps-title-group">
          <span className="map-wps-mark ax-tone-orange" aria-hidden="true"><TopologySymbol size={18} strokeWidth={1.9} /></span>
          {renamingMap && map ? <MapInlineField value={map.title} label={t('图谱名称', 'Map title')} onCancel={() => setRenamingMap(false)}
            onCommit={title => { setRenamingMap(false); if (title && title !== map.title) run(state.mutate(current => ({ ...current, title })).then(() => useWorkspaceStore.getState().refresh())); }} />
            : <h2 title={map?.title} onDoubleClick={() => { if (map) setRenamingMap(true); }}>{map?.title || (expectedKind === 'mindmap' ? t('思维导图', 'Mind Map') : t('图谱', 'Graph'))}</h2>}
          {map && <span className="map-header-count">{map.nodes.length} {t('节点', map.nodes.length === 1 ? 'node' : 'nodes')} · {map.edges.length} {t('连线', map.edges.length === 1 ? 'edge' : 'edges')}</span>}
          {state.saving && <span className="map-save-dot" aria-label={t('正在保存', 'Saving')} />}
        </div>
        <div className="map-wps-tabs" role="tablist" aria-label={t('图谱功能区', 'Graph Ribbon')}>
          {([['home', '开始', 'Home'], ['view', '视图', 'View'], ['code', '代码', 'Code']] as const).map(([key, zh, en]) =>
            <button key={key} type="button" role="tab" aria-selected={topTab === key} disabled={!map}
              className={'map-wps-tab' + (topTab === key ? ' is-active' : '')}
              onClick={() => { setTopTab(key); if (headerCollapsed) setHeaderCollapsed(false); }}
              onDoubleClick={() => setHeaderCollapsed(!headerCollapsed)}>{t(zh, en)}</button>)}
        </div>
        <div className="map-wps-side">
          <button type="button" className="map-wps-side-btn ax-tone-violet" title={t('查看文档与所嵌入图形的包含关系', 'See which documents embed which diagrams')}
            onClick={() => selectMap(CONTAINMENT_ID)}><Boxes size={14} strokeWidth={1.9} aria-hidden="true" /><span>{t('文档包含', 'Containment')}</span></button>
          <button type="button" className="ax-toolbar-collapse map-header-collapse" aria-expanded={true}
            title={t('收起顶部工具栏，释放更多空间', 'Collapse toolbar to free up space')}
            aria-label={t('收起顶部工具栏', 'Collapse Toolbar')} onClick={() => setHeaderCollapsed(true)}>
            <ChevronUp size={15} strokeWidth={2} aria-hidden="true" /><span>{t('收起', 'Collapse')}</span>
          </button>
        </div>
      </div>
      <div className="map-wps-ribbon" role="tabpanel" aria-label={t(`${topTab === 'home' ? '开始' : topTab === 'view' ? '视图' : '代码'}选项卡`, 'Ribbon tools')}>
        <div className="map-wps-ribbon-scroll">
          {topTab === 'home' && <>
            <MapRibbonGroup caption={t('节点', 'Node')}>
              <MapRibbonButton icon={<Plus size={17} />} tone="blue" primary label={t('新建节点', 'New Node')} title={t('在画布中央快速新建节点（双击空白处也可新建）', 'Create a new node on canvas (or double-click empty space)')} disabled={!map} onClick={addAtCenter} />
              <MapRibbonButton icon={<Pencil size={17} />} tone="violet" label={t('重命名', 'Rename')} title={t('重命名图谱（也可双击标题）', 'Rename graph (or double-click the title)')} disabled={!map} onClick={() => { if (map) setRenamingMap(true); }} />
              <MapRibbonButton icon={<Trash2 size={17} />} tone="red" label={t('删除', 'Delete')} title={t('删除选中的节点或连线 (Delete)', 'Delete selected node or edge (Delete)')} disabled={!selection} onClick={() => run(removeSelection())} />
            </MapRibbonGroup>
            <MapRibbonGroup caption={t('图谱', 'Graph')}>
              <MapRibbonButton icon={<FilePlus2 size={17} />} tone="orange" label={expectedKind === 'mindmap' ? t('新建脑图', 'New Mind Map') : t('新建图谱', 'New Graph')} title={expectedKind === 'mindmap' ? t('新建一个空白思维导图', 'Create a blank mind map') : t('新建一个空白图谱', 'Create a blank graph')} disabled={busy} onClick={() => { void createMap(); }} />
              {expectedKind === 'topology' && <MapRibbonButton icon={<Boxes size={17} />} tone="violet" label={t('文档包含关系', 'Containment')} title={t('查看笔记、页面与所嵌入思维导图 / 流程图 / 画板之间的包含关系', 'See how notes and pages contain embedded mind maps, flowcharts and artboards')} onClick={() => selectMap(CONTAINMENT_ID)} />}
            </MapRibbonGroup>
            <MapRibbonGroup caption={t('历史', 'History')}>
              <MapRibbonButton icon={<Undo2 size={17} />} tone="blue" label={t('撤销', 'Undo')} title={t('撤销 (Ctrl+Z)', 'Undo (Ctrl+Z)')} disabled={!state.canUndo} onClick={() => run(travelHistory('undo'))} />
              <MapRibbonButton icon={<Redo2 size={17} />} tone="indigo" label={t('重做', 'Redo')} title={t('重做 (Ctrl+Shift+Z)', 'Redo (Ctrl+Shift+Z)')} disabled={!state.canRedo} onClick={() => run(travelHistory('redo'))} />
            </MapRibbonGroup>
          </>}
          {topTab === 'view' && <>
            <MapRibbonGroup caption={t('布局', 'Layout')}>
              <MapRibbonButton icon={<MapLayoutSymbol size={17} strokeWidth={1.7} />} tone="violet" label={t('自动整理', 'Auto Layout')} title={t('自动整理布局', 'Auto Layout')} disabled={!map} onClick={() => run(autoLayout())} />
              <MapRibbonButton icon={<MapFitSymbol size={17} strokeWidth={1.7} />} tone="teal" label={t('适应画布', 'Fit')} title={t('适应画布 (Ctrl+0)', 'Fit to View (Ctrl+0)')} disabled={!map} onClick={() => canvas.current?.fit()} />
            </MapRibbonGroup>
            <MapRibbonGroup caption={t('缩放', 'Zoom')}>
              <MapRibbonButton icon={<ZoomIn size={17} />} tone="teal" label={t('放大', 'Zoom In')} title={t('放大 (Ctrl++)', 'Zoom In (Ctrl++)')} disabled={!map} onClick={() => canvas.current?.zoom(0.15)} />
              <MapRibbonButton icon={<ZoomOut size={17} />} tone="teal" label={t('缩小', 'Zoom Out')} title={t('缩小 (Ctrl+-)', 'Zoom Out (Ctrl+-)')} disabled={!map} onClick={() => canvas.current?.zoom(-0.15)} />
            </MapRibbonGroup>
          </>}
          {topTab === 'code' && <>
            <MapRibbonGroup caption={t('拓扑代码', 'Topology Code')}>
              <MapRibbonButton icon={<CodeXml size={17} />} tone="violet" label={t('打开拓扑代码', 'Open Topology Code')} title={t('导出拓扑代码或根据代码渲染图谱', 'Export topology code or render a graph from code')} disabled={!map} onClick={() => run(openCode())} />
            </MapRibbonGroup>
          </>}
        </div>
        <button type="button" className="map-wps-ribbon-collapse" title={t('收起功能区工具栏', 'Collapse Ribbon')} aria-label={t('收起功能区工具栏', 'Collapse Ribbon')}
          aria-expanded={true} onClick={() => setHeaderCollapsed(true)}><ChevronUp size={16} strokeWidth={2} aria-hidden="true" /><span>{t('收起', 'Collapse')}</span></button>
      </div>
      </>}
    </header>
    {!masked && (message || state.error || state.recovery) && <div className="map-error" role="alert" data-conflict-entity={state.conflict?.entity}><span>{state.conflict ? t('图谱已有较新版本；本地草稿已保留。 ', 'A newer map version exists; your local draft is retained. ') : ''}{message || state.error || t('本地草稿已保留，可另存为新图谱。', 'Your local draft is retained and can be saved as a new map.')}</span>
      {state.error && map && <>
        <button onClick={() => run(state.retry())}>{t('重试保存', 'Retry Save')}</button>
        <button onClick={() => run(state.reload())}>{t('重新载入并保留草稿', 'Reload & Retain Draft')}</button>
      </>}
      {state.recovery && <button onClick={() => {
        const draft = state.recovery;
        if (!draft) return;
        run(copyMapDraft({ ...draft, map: projectMap(draft.map, projectedNotes) }, draft.map.title + t(' 恢复副本', ' Recovered Copy')).then(async created => {
          state.clearRecovered(); await flush(); selectMap(created.id); useWorkspaceStore.getState().refresh();
        }));
      }}>{t('草稿另存为新图谱', 'Save Draft as New Map')}</button>}
      {message && <button className="map-icon-button" onClick={() => setMessage(null)} aria-label={t('关闭提示', 'Dismiss')}><X size={12} /></button>}
    </div>}
    {state.loading && !map ? (!masked && <div className="map-workspace-empty">{t('正在载入图谱…', 'Loading map…')}</div>) : map ? <div className="map-workspace-content" inert={masked} style={masked ? { display: 'none' } : undefined}>
      {state.loading ? (!masked && <div className="map-workspace-empty">{t('正在载入图谱…', 'Loading map…')}</div>) : !masked && <MapCanvas ref={canvas} map={map} selection={selection} editing={editing} openNoteNodeId={openNodeId} translate={t} bindingTitles={bindingTitles}
        onSelect={setSelection} onEdit={editSelection}
        onRenameNode={commitNodeTitle}
        onRenameEdge={(edgeId, label) => { setEditing(null); if (map.edges.find(edge => edge.id === edgeId)?.label !== label) run(updateEdge(edgeId, { label })); }}
        onMoveNode={(nodeId, point) => run(updateNode(nodeId, point))} onCreateNode={createNode} onConnect={connectNodes}
        onOpenNote={toggleNote} onContext={(point, nodeId) => { if (nodeId) setSelection({ kind: 'node', id: nodeId }); setMenu({ kind: 'context', anchor: point, nodeId }); }}
        onKeyDown={onCanvasKey}>
        <MapSelectionActions node={selectedNode} edge={selectedEdge} openNoteNodeId={openNodeId} translate={t}
          onOpenNote={() => { if (selectedNode) toggleNote(selectedNode.id); }}
          onBinding={anchor => { if (selectedNode) setMenu({ kind: 'binding', anchor, nodeId: selectedNode.id }); }}
          onColor={anchor => { if (selection) setMenu({ kind: 'color', anchor, selection }); }}
          onRename={() => editSelection(selection)} onDelete={() => run(removeSelection())}
          onEdgeChange={patch => { if (selectedEdge) run(updateEdge(selectedEdge.id, patch)); }}
          onReverse={() => { if (selectedEdge) run(updateEdge(selectedEdge.id, { sourceNodeId: selectedEdge.targetNodeId, targetNodeId: selectedEdge.sourceNodeId })); }} />
      </MapCanvas>}
      {isMapActive && paneNode && <ResizableSplit handleClass="map-split-handle" paneClass="map-note-container"
        label={t('调整笔记面板宽度', 'Resize note pane')} minimum={280} maximum={maximumSplit} savedWidth={splitWidth}
        onCommit={width => {
          setSplitWidth(width);
          const previous = splitWrite.current ?? Promise.resolve();
          const write = previous.catch(() => undefined).then(() =>
            request('settings.update', { settings: { 'note.map.splitNoteWidth.v1': width } }));
          splitWrite.current = write;
          run(write);
        }}>
        <MapNotePane key={bindingId(paneNode.noteBinding)} node={paneNode} notes={projectedNotes} revision={revision} translate={t} masked={masked} sectionName={sectionName} onActionNoteChange={onActionNoteChange}
          onClose={() => { lastOpenNodeRef.current = null; setOpenNodeId(null); }} onOpenNote={openNote} onDetachedSaved={state.registerDetached}
          onNoteSaved={saved => {
            if (visibility === mapVisibility()) setNotes(current => [...current.filter(note => note.id !== saved.id), projectNoteSummary(saved)]);
          }} />
      </ResizableSplit>}
    </div> : !masked && <div className="map-workspace-empty">
      {expectedKind === 'mindmap' ? <MindMapSymbol size={36} strokeWidth={1.2} /> : <TopologySymbol size={36} strokeWidth={1.2} />}
      <h2>{expectedKind === 'mindmap' ? t('暂无思维导图', 'No Mind Maps') : t('暂无图谱', 'No Graphs')}</h2>
      <div style={{ display: 'flex', gap: 10 }}>
        <button className="map-button is-primary" disabled={busy} onClick={() => { void createMap(expectedKind); }}><Plus size={17} />{expectedKind === 'mindmap' ? t('新建脑图', 'New Mind Map') : t('新建图谱', 'New Graph')}</button>
      </div></div>}
    {!masked && menu?.kind === 'binding' && bindingNode && <MapBindingPopover anchor={menu.anchor} node={bindingNode} notes={projectedNotes} busy={busy} translate={t}
      onChoose={choice => { void bind(bindingNode.id, choice); }} onClose={() => setMenu(null)} />}
    {!masked && menu?.kind === 'color' && <MapPopover anchor={menu.anchor} onClose={() => setMenu(null)} label={t('颜色', 'Color')} className="map-color-popover">
      {[null, ...NODE_COLORS.map(color => color.hex)].map(color => <button key={color || 'none'} className="map-color-swatch"
        title={color || t('默认颜色', 'Default Color')} aria-label={color || t('默认颜色', 'Default Color')}
        onClick={() => { run(menu.selection.kind === 'node' ? updateNode(menu.selection.id, { colorHex: color }) : updateEdge(menu.selection.id, { colorHex: color })); setMenu(null); }}>
        {color ? <span style={{ background: color }} /> : <X size={15} />}
      </button>)}
    </MapPopover>}
    {!masked && (menu?.kind === 'context' || menu?.kind === 'overflow') && <MapPopover anchor={menu.anchor} onClose={() => setMenu(null)} label={t('图谱操作', 'Map Actions')}>
      {contextNode ? <>
        {canRenameNode(contextNode) && <button className="map-menu-row" onClick={() => { editSelection({ kind: 'node', id: contextNode.id }); setMenu(null); }}>
          <Pencil size={14} /><span>{t('重命名节点', 'Rename Node')}</span>
        </button>}
        {contextNode.noteBinding.kind === 'none' ? <>
          <button className="map-menu-row" disabled={busy} onClick={() => { setMenu(null); void bind(contextNode.id, { kind: 'detached' }); }}><StickyNote size={14} /><span>{t('创建独立 Map 笔记（与 Notes 解耦）', 'Create Decoupled Map Note')}</span></button>
          <button className="map-menu-row" disabled={busy} onClick={() => { setMenu(null); void bind(contextNode.id, { kind: 'notes' }); }}><FilePlus2 size={14} /><span>{t('在 Note 中新建笔记并绑定', 'Create & Bind Note in Note')}</span></button>
          <button className="map-menu-row" onClick={() => setMenu({ kind: 'binding', anchor: menu.anchor, nodeId: contextNode.id })}><Link size={14} /><span>{t('绑定已有 Notes 笔记…', 'Bind Existing Note…')}</span></button>
        </> : <>
          <button className="map-menu-row" onClick={() => { revealBoundNote(contextNode.id); setMenu(null); }}><FileText size={14} /><span>{t('打开绑定笔记', 'Open Bound Note')}</span></button>
          <button className={'map-menu-row' + (contextNode.noteBinding.kind === 'detachedMapNote' ? ' is-destructive' : '')} disabled={busy}
            onClick={() => { setMenu(null); void bind(contextNode.id, { kind: 'none' }); }}><Link2Off size={14} /><span>{contextNode.noteBinding.kind === 'detachedMapNote'
              ? t('解除绑定并删除 Map 笔记…', 'Unbind & Delete Map Note…') : t('解除笔记绑定', 'Unbind Note')}</span></button>
        </>}
        <div className="map-menu-divider" /><button className="map-menu-row is-destructive" onClick={() => run(removeSelection({ kind: 'node', id: contextNode.id }))}><Trash2 size={14} /><span>{t('删除节点', 'Delete Node')}</span></button>
      </> : <>
        <button className="map-menu-row" onClick={() => {
          if (menu.kind === 'context' && canvas.current) createNode(canvas.current.newNodePoint(menu.anchor));
          else addAtCenter();
          setMenu(null);
        }}><Plus size={14} /><span>{t('新建节点', 'New Node')}</span></button>
        {menu.kind === 'overflow' && <>
          <button className="map-menu-row" onClick={() => { setMenu(null); void createMap(); }}><FilePlus2 size={14} /><span>{t('新建图谱', 'New Map')}</span></button>
          <button className="map-menu-row" onClick={() => { setRenamingMap(true); setMenu(null); }}><Pencil size={14} /><span>{t('重命名图谱', 'Rename Map')}</span></button>
          <div className="map-menu-divider" />
          <button className="map-menu-row" disabled={!state.canUndo} onClick={() => { run(travelHistory('undo')); setMenu(null); }}><Undo2 size={14} /><span>{t('撤销', 'Undo')}</span></button>
          <button className="map-menu-row" disabled={!state.canRedo} onClick={() => { run(travelHistory('redo')); setMenu(null); }}><Redo2 size={14} /><span>{t('重做', 'Redo')}</span></button>
        </>}
        <div className="map-menu-divider" />
        <button className="map-menu-row" onClick={() => { run(autoLayout()); setMenu(null); }}><MapLayoutSymbol size={14} /><span>{t('自动整理布局', 'Auto Layout')}</span></button>
        <button className="map-menu-row" onClick={() => { canvas.current?.fit(); setMenu(null); }}><MapFitSymbol size={14} /><span>{t('适应画布', 'Fit to View')}</span></button>
        {menu.kind === 'context' && <div className="map-menu-divider" />}
        <button className="map-menu-row" onClick={() => { run(openCode()); setMenu(null); }}><CodeXml size={14} /><span>{t('拓扑代码…', 'Topology Code…')}</span></button>
      </>}
    </MapPopover>}
    {codeTarget && <MapCodeDialog key={codeVisibility} openedAt={codeVisibility} onReload={() => run(openCode())} masked={masked} map={codeTarget} notes={projectedNotes} translate={t} onApply={applyCode} onClose={() => setCodeTarget(null)} />}
    {!masked && confirmUnbind && <MapConfirmDialog
      title={confirmUnbind.choice.kind === 'none'
        ? t('解除绑定并删除独立 Map 笔记？', 'Unbind & Delete Decoupled Map Note?')
        : t('替换绑定并删除原独立 Map 笔记？', 'Replace Binding & Delete Decoupled Map Note?')}
      message={confirmUnbind.choice.kind === 'none'
        ? t('这篇笔记仅存于当前 Map。解除绑定后，系统会删除不再被引用的独立笔记。', 'This note belongs to Map only. Unbinding deletes the detached note when it is no longer referenced.')
        : t('当前节点绑定了一篇仅存于 Map 的独立笔记。更改绑定后，系统会删除不再被引用的原独立笔记。', 'This node is bound to a Map-only detached note. Replacing its binding deletes the previous detached note when it is no longer referenced.')}
      confirmLabel={confirmUnbind.choice.kind === 'none'
        ? t('解除绑定并删除', 'Unbind & Delete')
        : t('替换绑定', 'Replace Binding')}
      translate={t} busy={busy}
      onConfirm={() => { void bind(confirmUnbind.node.id, confirmUnbind.choice, true); }} onClose={() => setConfirmUnbind(null)} />}
    {templatePickerOpen && <MindMapTemplateGallery t={t} onClose={() => setTemplatePickerOpen(false)} onSelect={async (templateId) => {
      await createMindMapFromTemplate(templateId);
    }} />}
  </section>;
}
export default MapWorkspace;
