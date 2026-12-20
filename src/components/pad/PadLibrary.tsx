import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, DragEvent } from 'react';
import {
  ArrowUpToLine, MoreHorizontal, Pencil, Plus, Search, Shapes, Trash2, WandSparkles, X,
} from 'lucide-react';
import { useResource } from '../common/useResource';
import { subscribeNewTemplate } from '../common/newTemplateRequest';
import {
  anchorAt, CodeDiagramSymbol, DisclosureChevronSymbol, EllipsisSymbol, FolderBadgePlusSymbol, FolderSymbol,
  PadFlowchartSymbol, SidebarMenu, SquareAndArrowDownSymbol,
} from '../sidebar/ui';
import type { MenuAnchor, SidebarMenuItem } from '../sidebar/ui';
import {
  buildLibraryTree, canDropLibraryRow, handleLibraryTreeKeyDown, useLibraryDrag, useRestoreDeleteFocus,
} from '../sidebar/libraryTree';
import type { LibraryTreeRow } from '../sidebar/libraryTree';
import { afterWorkspaceInert, isTextEditingTarget, isWorkspaceInert, registerWorkspaceCommand, useWorkspaceStore } from '../../store';
import { registerWorkspaceFlush, withWorkspaceWriteBarrier } from '../../store/transitions';
import { padApi } from './padApi';
import { padVersion } from './padVersion';
import { assertPadStore, padRequest as request, padStoreVersion } from './padStore';
import { deletePad, updatePad, updatePadFields } from './padSessions';
import { PadTemplateGallery } from './PadTemplateGallery';
import type { PadBuiltInTemplateId } from './PadTemplateGallery';
import { PadTextDialog } from './PadDialogs';
import { usePadEnvironment } from './usePadEnvironment';
import { errorMessage, isPrivateNote } from './types';
import type { PadDiagram, PadNoteSummary } from './types';
import './pad.css';

interface PadFolder { id: string; name: string; parentId?: string | null; sortOrder?: number; updatedAt: number }
interface Row extends LibraryTreeRow {
  title: string;
  folder: boolean;
  padFolderId: string | null;
  parentDiagramId: string | null;
  padKind?: 'drawio' | 'code' | 'artboard';
}
interface RenameDraft { key: string; id: string; folder: boolean; value: string; original: string; acknowledged: { updatedAt: number } }
interface DeleteTarget extends Row { acknowledged: { updatedAt: number } }
interface OpenMenu {
  anchor: MenuAnchor;
  row: Row | null;
  mode: 'header' | 'row' | 'quickAdd' | 'rootArea';
}
export interface PadLibraryProps { selectedId?: string | null; kind?: 'flowchart' | 'artboard'; onSelect?: (id: string | null) => void }

const folderKey = (id: string) => `folder:${id}`;
const diagramKey = (id: string) => `diagram:${id}`;

export function PadLibrary({ selectedId, kind = 'flowchart', onSelect }: PadLibraryProps = {}) {
  const { t, isMac, language, dark } = usePadEnvironment();
  const artboard = kind === 'artboard';
  const sectionKey = artboard ? 'artboard' : 'pad';
  const plural = artboard ? t('画板', 'Canvases') : t('流程图', 'Flowcharts');
  const newLabel = artboard ? t('新建画板', 'New Canvas') : t('新建流程图', 'New Flowchart');
  const treeId = useId();
  const revision = useWorkspaceStore((store) => store.revision);
  const storeId = useWorkspaceStore((store) => store.selectedId);
  const activeNoteId = useWorkspaceStore((store) => store.selectedBySection.notes);
  const select = useWorkspaceStore((store) => store.select);
  const refresh = useWorkspaceStore((store) => store.refresh);
  const currentId = selectedId === undefined ? storeId : selectedId;
  const [diagrams, setDiagrams] = useState<PadDiagram[]>([]);
  const [folders, setFolders] = useState<PadFolder[]>([]);
  const [showSearch, setShowSearch] = useState(false);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [renaming, setRenaming] = useState<RenameDraft | null>(null);
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [templatePicker, setTemplatePicker] = useState<{ dest: { padFolderId: string | null; parentDiagramId: string | null }; expandRowKey?: string } | null>(null);
  const renameDraft = useRef<RenameDraft | null>(null);
  const pendingRename = useRef<Promise<void> | null>(null);
  const focusedKeyRef = useRef<string | null>(null);
  const catalog = useRef<{ diagrams: PadDiagram[]; folders: PadFolder[] }>({ diagrams: [], folders: [] });
  const alive = useRef(true);
  const loadGeneration = useRef(0);
  const tree = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const pendingDeleteFocusId = useRef<string | null | undefined>(undefined);
  const menuOpenForNote = menu?.mode === 'header' || menu?.mode === 'quickAdd' || menu?.mode === 'row';
  const { data: activeNote } = useResource<PadNoteSummary>('note.get', { id: activeNoteId }, 0, Boolean(activeNoteId && menuOpenForNote));

  const setFocusKey = (key: string | null) => { focusedKeyRef.current = key; setFocusedKey(key); };
  const closeMenu = useCallback(() => setMenu(null), []);

  useRestoreDeleteFocus({
    section: sectionKey,
    deleting,
    pendingTargetIdRef: pendingDeleteFocusId,
    treeRef: tree,
    isAlive: () => alive.current,
    itemSelector: id => `[role="treeitem"][data-pad-id="${CSS.escape(id)}"]`,
    deps: [diagrams, folders],
  });

  const chooseRef = useRef<(id: string | null) => void>(() => undefined);
  chooseRef.current = (id) => { if (onSelect) onSelect(id); else select(id); };

  const reload = useCallback(async (): Promise<boolean> => {
    const generation = ++loadGeneration.current;
    const store = padStoreVersion();
    const [nextDiagrams, nextFolders] = await Promise.all([padApi.list(), request<PadFolder[]>('canvas.folder.list')]);
    assertPadStore(store);
    if (!alive.current || generation !== loadGeneration.current) return false;
    // Code diagrams live in the 代码页面 section, flowcharts in 流程图 and free
    // drawing boards in 画板; each sidebar lists only its own family.
    const visibleDiagrams = nextDiagrams.filter((entry) => {
      const value = entry.padKind ?? 'drawio';
      return artboard ? value === 'artboard' : value === 'drawio';
    });
    // Folders are shared by both families so a folder created here can hold canvases or flowcharts.
    catalog.current = { diagrams: visibleDiagrams, folders: nextFolders };
    setDiagrams(visibleDiagrams); setFolders(nextFolders);
    if (!renameDraft.current) setError('');
    return true;
  }, [artboard]);

  useEffect(() => {
    alive.current = true;
    const replaced = () => {
      loadGeneration.current += 1;
      renameDraft.current = null; pendingRename.current = null; focusedKeyRef.current = null;
      catalog.current = { diagrams: [], folders: [] };
      setShowSearch(false); setQuery('');
      setRenaming(null); setDeleting(null); setFocusedKey(null); setExpanded(new Set());
      setDiagrams([]); setFolders([]); setMenu(null); clearDragRef.current(); setError('');
      chooseRef.current(null);
      const store = padStoreVersion();
      void reload().catch((reason: unknown) => { if (alive.current && store === padStoreVersion()) setError(errorMessage(reason)); });
    };
    window.addEventListener('note:store-replaced', replaced);
    return () => {
      window.removeEventListener('note:store-replaced', replaced);
      alive.current = false; loadGeneration.current += 1;
      renameDraft.current = null; pendingRename.current = null;
    };
  }, [reload]);

  const isPadActive = useWorkspaceStore((store) => store.section === sectionKey);
  const dirtyRef = useRef(true);
  const lastRevisionRef = useRef<number | null>(null);
  useEffect(() => { if (!isPadActive) setMenu(null); }, [isPadActive]);
  useEffect(() => {
    if (lastRevisionRef.current !== revision) {
      lastRevisionRef.current = revision;
      dirtyRef.current = true;
    }
    if (!isPadActive || !dirtyRef.current) return;
    let active = true;
    const store = padStoreVersion();
    void reload().then((published) => {
      if (published && active && alive.current && store === padStoreVersion()) dirtyRef.current = false;
    }).catch((reason: unknown) => {
      if (active && alive.current && store === padStoreVersion()) setError(errorMessage(reason));
    });
    return () => { active = false; };
  }, [reload, revision, isPadActive]);

  // Auto-expand ancestor folders and parent diagrams when selection changes
  useEffect(() => {
    if (!currentId) return;
    const diagramById = new Map(diagrams.map((d) => [d.id, d]));
    const folderById = new Map(folders.map((f) => [f.id, f]));
    const diagram = diagramById.get(currentId);
    if (!diagram) return;
    const ancestors: string[] = [];
    const seen = new Set<string>();
    let parentDiag = diagram.parentDiagramId ?? null;
    while (parentDiag && !seen.has(diagramKey(parentDiag))) {
      const k = diagramKey(parentDiag);
      seen.add(k); ancestors.push(k);
      parentDiag = diagramById.get(parentDiag)?.parentDiagramId ?? null;
    }
    let parentFolder = diagram.padFolderId ?? null;
    while (parentFolder && !seen.has(folderKey(parentFolder))) {
      const k = folderKey(parentFolder);
      seen.add(k); ancestors.push(k);
      parentFolder = folderById.get(parentFolder)?.parentId ?? null;
    }
    if (ancestors.length) setExpanded((current) => new Set([...current, ...ancestors]));
  }, [currentId, diagrams, folders]);

  const { rows, allRowsByKey, ancestorsOf } = useMemo(() => {
    const needle = showSearch ? query.trim().toLocaleLowerCase() : '';
    return buildLibraryTree<PadFolder, PadDiagram & { folderId?: string | null; parentItemId?: string | null }, Row>({
      folders,
      items: diagrams.map(d => ({ ...d, folderId: d.padFolderId ?? null, parentItemId: d.parentDiagramId ?? null })),
      expanded,
      folderKey,
      itemKey: diagramKey,
      makeFolderRow: (folder, depth, parentKey, hasChildren) => ({
        key: folderKey(folder.id), isFolder: true, id: folder.id, title: folder.name, depth, folder: true,
        parentKey, padFolderId: folder.parentId ?? null, parentDiagramId: null, hasChildren,
      }),
      makeItemRow: (diag, depth, parentKey, hasChildren) => ({
        key: diagramKey(diag.id), isFolder: false, id: diag.id, title: diag.title, depth, folder: false,
        parentKey, padFolderId: diag.padFolderId ?? null, parentDiagramId: diag.parentDiagramId ?? null,
        padKind: diag.padKind ?? 'drawio', hasChildren,
      }),
      filterActive: Boolean(needle),
      matchesRow: row => row.title.toLocaleLowerCase().includes(needle),
    });
  }, [diagrams, folders, expanded, query, showSearch]);

  const canDrop = useCallback((source: Row, target: Row | null): boolean => (
    canDropLibraryRow(source, target, ancestorsOf)
  ), [ancestorsOf]);

  const { dragSource, dropTarget, setDropTarget, clearDrag, hoverDrop, leaveDrop } = useLibraryDrag(canDrop, expanded, setExpanded);
  const clearDragRef = useRef(clearDrag);
  clearDragRef.current = clearDrag;

  const act = (action: () => Promise<void>) => {
    const store = padStoreVersion();
    void action().catch((reason: unknown) => { if (alive.current && store === padStoreVersion()) setError(errorMessage(reason)); });
  };
  const expandBranch = (key: string) => {
    const parents = ancestorsOf(key);
    setExpanded((current) => new Set([...current, ...parents, key]));
  };
  const toggle = (key: string) => setExpanded((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const focusRename = useCallback((field: HTMLInputElement | null) => {
    if (field) afterWorkspaceInert(() => { if (field.isConnected) field.focus(); });
  }, []);
  const installRename = (value: RenameDraft | null) => { renameDraft.current = value; setRenaming(value ? { ...value } : null); };
  const acknowledge = (row: Pick<Row, 'id' | 'folder'>) => ({
    updatedAt: padVersion(row.folder ? catalog.current.folders.find((entry) => entry.id === row.id) : catalog.current.diagrams.find((entry) => entry.id === row.id)),
  });

  const saveRename = (): Promise<void> => {
    if (pendingRename.current) return pendingRename.current;
    const value = renameDraft.current;
    if (!value) return Promise.resolve();
    const store = padStoreVersion();
    const operation = (async () => {
      while (alive.current && renameDraft.current === value) {
        assertPadStore(store);
        const name = value.value.trim();
        if (!name || name === value.original) return;
        const saved = value.folder
          ? await request<PadFolder>('canvas.folder.update', { id: value.id, name, expectedUpdatedAt: value.acknowledged.updatedAt })
          : await updatePadFields(value.id, { title: name }, value.acknowledged);
        assertPadStore(store);
        if (!alive.current || renameDraft.current !== value) return;
        value.acknowledged = { updatedAt: padVersion(saved) }; value.original = name;
        await reload();
        assertPadStore(store);
        if (!alive.current) return;
        refresh();
      }
    })();
    const pending: Promise<void> = operation.finally(() => { if (pendingRename.current === pending) pendingRename.current = null; });
    pendingRename.current = pending;
    return pending;
  };
  const saveRef = useRef(saveRename); saveRef.current = saveRename;
  useEffect(() => registerWorkspaceFlush(() => {
    if (renameDraft.current || pendingRename.current) return saveRef.current();
  }, { priority: 100 }), []);
  const commitRename = async () => {
    const draft = renameDraft.current;
    await saveRename();
    if (draft && renameDraft.current === draft) installRename(null);
  };

  const beginRename = (row: Row) => {
    if (renameDraft.current?.key === row.key) return;
    const store = padStoreVersion();
    act(async () => {
      const value: RenameDraft = { key: row.key, id: row.id, folder: row.folder, value: row.title, original: row.title, acknowledged: acknowledge(row) };
      await withWorkspaceWriteBarrier(() => { assertPadStore(store); if (alive.current) installRename(value); });
    });
  };
  const requestDelete = (row: Row) => {
    try { setDeleting({ ...row, acknowledged: acknowledge(row) }); }
    catch (reason) { setError(errorMessage(reason)); }
  };

  const creationDestination = (row?: Row | null, inside = false): { padFolderId: string | null; parentDiagramId: string | null } => {
    const target = row ?? (focusedKey ? allRowsByKey.get(focusedKey) : undefined) ?? (currentId ? allRowsByKey.get(diagramKey(currentId)) : undefined);
    if (!target) return { padFolderId: null, parentDiagramId: null };
    if (target.folder) return { padFolderId: target.id, parentDiagramId: null };
    if (inside) return { padFolderId: target.padFolderId, parentDiagramId: target.id };
    return { padFolderId: target.padFolderId, parentDiagramId: target.parentDiagramId };
  };

  const createFolder = (parentId: string | null = null) => act(async () => {
    const store = padStoreVersion();
    await withWorkspaceWriteBarrier(async () => {
      assertPadStore(store); if (!alive.current) return;
      setShowSearch(false); setQuery('');
      const value = await request<PadFolder>('canvas.folder.create', { name: t('未命名文件夹', 'Untitled Folder'), parentId });
      assertPadStore(store); if (!alive.current) return;
      const key = folderKey(value.id);
      setFocusKey(key);
      expandBranch(key);
      if (parentId) expandBranch(folderKey(parentId));
      installRename({ key, id: value.id, folder: true, value: value.name, original: value.name, acknowledged: { updatedAt: padVersion(value) } });
      await reload(); assertPadStore(store); if (alive.current) refresh();
    });
  });

  const createDiagram = async (
    dest: { padFolderId: string | null; parentDiagramId: string | null },
    template?: PadBuiltInTemplateId,
    createLinkedNotes = false,
  ) => {
    const store = padStoreVersion();
    if (artboard) template = undefined;
    await withWorkspaceWriteBarrier(async () => {
      assertPadStore(store); if (!alive.current) return;
      setShowSearch(false); setQuery('');
      const value = template
        ? await request<PadDiagram>('canvas.template.create', {
          name: template, createLinkedNotes,
          padFolderId: dest.padFolderId,
          ...(dest.parentDiagramId ? { parentDiagramId: dest.parentDiagramId } : {}),
          language: language === 'zh' ? 'zhHans' : 'en', isDark: dark,
        })
        : await padApi.create(artboard ? t('未命名画板', 'Untitled Canvas') : t('未命名流程图', 'Untitled Flowchart'),
          dest.padFolderId, null, dest.parentDiagramId, artboard ? 'artboard' : 'drawio');
      assertPadStore(store); if (!alive.current) return;
      if (dest.parentDiagramId) expandBranch(diagramKey(dest.parentDiagramId));
      else if (dest.padFolderId) expandBranch(folderKey(dest.padFolderId));
      chooseRef.current(value.id);
      setFocusKey(diagramKey(value.id));
      if (!template) {
        installRename({ key: diagramKey(value.id), id: value.id, folder: false, value: value.title, original: value.title, acknowledged: { updatedAt: padVersion(value) } });
      }
      await reload(); assertPadStore(store); if (alive.current) refresh();
    });
  };
  const openTemplatePicker = (
    dest: { padFolderId: string | null; parentDiagramId: string | null },
    expandRowKey?: string,
  ) => {
    setMenu(null);
    setShowSearch(false); setQuery('');
    setTemplatePicker({ dest, expandRowKey });
  };
  const runCreate = (dest: { padFolderId: string | null; parentDiagramId: string | null }) => {
    void createDiagram(dest).catch((reason: unknown) => { if (alive.current) setError(errorMessage(reason)); });
  };
  const newTemplateRef = useRef<() => void>(() => undefined);
  newTemplateRef.current = () => openTemplatePicker(creationDestination());
  useEffect(() => artboard ? undefined : subscribeNewTemplate('flowchart', () => newTemplateRef.current()), [artboard]);

  const moveRow = (source: Row, target: Row | null, placement: 'before' | 'after' | 'inside' = 'inside') => act(async () => {
    if (!canDrop(source, target)) return;
    const store = padStoreVersion();
    if (source.folder) {
      const nextParentId = target && target.folder ? target.id : null;
      if (source.padFolderId === nextParentId) return;
      const expectedUpdatedAt = acknowledge(source).updatedAt;
      await withWorkspaceWriteBarrier(async () => {
        assertPadStore(store);
        await request('canvas.folder.update', { id: source.id, parentId: nextParentId, expectedUpdatedAt });
      });
      if (nextParentId) expandBranch(folderKey(nextParentId));
    } else if (target && placement !== 'inside' && !target.folder) {
      // Sibling reorder + adopt target's parent if moving across parents
      const sameParent = source.parentDiagramId === target.parentDiagramId && source.padFolderId === target.padFolderId;
      if (!sameParent) {
        await updatePad(
          source.id,
          target.parentDiagramId
            ? { parentDiagramId: target.parentDiagramId, padFolderId: target.padFolderId }
            : { parentDiagramId: null, padFolderId: target.padFolderId },
          acknowledge(source),
        );
      }
      const sortedPads = [...catalog.current.diagrams].sort((a, b) => ((a.sortOrder ?? 0) - (b.sortOrder ?? 0)) || ((b.updatedAt ?? 0) - (a.updatedAt ?? 0)));
      const ids = sortedPads.map((d) => d.id).filter((id) => id !== source.id);
      const targetIndex = ids.indexOf(target.id);
      if (targetIndex >= 0) {
        ids.splice(placement === 'before' ? targetIndex : targetIndex + 1, 0, source.id);
        await withWorkspaceWriteBarrier(async () => { assertPadStore(store); await padApi.reorder(ids); });
      }
    } else {
      const patch = !target
        ? { padFolderId: null, parentDiagramId: null }
        : target.folder
          ? { padFolderId: target.id, parentDiagramId: null }
          : { padFolderId: target.padFolderId, parentDiagramId: target.id };
      await updatePad(source.id, patch, acknowledge(source));
      if (target) expandBranch(target.key);
    }
    assertPadStore(store); if (!alive.current) return;
    await reload(); assertPadStore(store); if (alive.current) refresh();
  });

  const handleDrop = (event: DragEvent, row: Row | null) => {
    event.preventDefault(); event.stopPropagation();
    const source = dragSource.current;
    const placement = dropTarget?.key === row?.key ? dropTarget?.placement : 'inside';
    clearDrag();
    if (!source || !canDrop(source, row)) return;
    moveRow(source, row, placement);
  };

  const createRef = useRef<() => void>(() => undefined);
  createRef.current = () => {
    if (artboard) runCreate(creationDestination());
    else openTemplatePicker(creationDestination());
  };
  useEffect(() => registerWorkspaceCommand('file.new', () => { createRef.current(); return true; }, {
    priority: 100, when: () => useWorkspaceStore.getState().section === sectionKey && useWorkspaceStore.getState().focusContext === 'tree' && !useWorkspaceStore.getState().isComposing,
  }), [sectionKey]);
  useEffect(() => registerWorkspaceCommand('file.delete', () => {
    const focused = document.activeElement?.closest<HTMLElement>('[role="treeitem"]');
    const inTree = Boolean(focused && tree.current?.contains(focused));
    const key = (inTree ? focused?.dataset.padKey : null) ?? focusedKeyRef.current ?? (currentId ? diagramKey(currentId) : null);
    const row = rows.find((item) => item.key === key);
    if (!row) return false;
    requestDelete(row); return true;
  }, { priority: 90, when: () => useWorkspaceStore.getState().section === sectionKey && useWorkspaceStore.getState().focusContext === 'tree' && !useWorkspaceStore.getState().isComposing && !isTextEditingTarget(document.activeElement) }), [rows, currentId, sectionKey]);

  const convertCurrentNoteItem = (): SidebarMenuItem | null => {
    if (artboard || !activeNote || isPrivateNote(activeNote)) return null;
    const noteTitle = activeNote.title.trim() || t('当前笔记', 'Current Note');
    return {
      label: t(`将「${noteTitle}」转为流程图`, `Convert “${noteTitle}” to Flowchart`),
      tone: 'teal',
      icon: <WandSparkles size={14} />,
      onSelect: () => {
        act(() => withWorkspaceWriteBarrier(async () => {
          const diagram = await request<PadDiagram>('note.compileToCanvas', { id: activeNote.id, expectedUpdatedAt: padVersion(activeNote) });
          if (!alive.current) return;
          setShowSearch(false); setQuery(''); setFocusKey(diagramKey(diagram.id)); chooseRef.current(diagram.id); refresh();
        }));
      },
    };
  };

  const menuItems = (): SidebarMenuItem[] => {
    if (!menu) return [];
    if (menu.mode === 'rootArea') {
      const rootDest = { padFolderId: null, parentDiagramId: null };
      return [
        { label: t('新建文件夹', 'New Folder'), tone: 'amber', icon: <FolderBadgePlusSymbol size={14} />, onSelect: () => createFolder(null) },
        { label: newLabel, tone: artboard ? 'cyan' : 'teal', icon: <PadFlowchartSymbol size={14} strokeWidth={1.5} />, onSelect: () => { if (artboard) runCreate(rootDest); else openTemplatePicker(rootDest); } },
      ];
    }
    if (menu.mode === 'header') {
      const focusedRow = focusedKey ? allRowsByKey.get(focusedKey) : null;
      const focusedFolderRow = focusedRow?.folder ? focusedRow : null;
      const items: SidebarMenuItem[] = focusedFolderRow ? [
        { label: t(`在“${focusedFolderRow.title}”中新建子文件夹`, `New Subfolder in “${focusedFolderRow.title}”`), tone: 'amber', icon: <FolderBadgePlusSymbol size={15} />, onSelect: () => createFolder(focusedFolderRow.id) },
        { label: t('新建顶层文件夹', 'New Top-Level Folder'), tone: 'amber', icon: <FolderBadgePlusSymbol size={15} />, onSelect: () => createFolder(null) },
      ] : [
        { label: t('新建文件夹', 'New Folder'), tone: 'amber', icon: <FolderBadgePlusSymbol size={15} />, onSelect: () => createFolder(null) },
      ];
      items.push(
        { type: 'separator' },
        { label: artboard ? t('筛选画板…', 'Filter Canvases…') : t('筛选流程图…', 'Filter Flowcharts…'), tone: 'blue', icon: <Search size={14} />, onSelect: () => { setShowSearch(true); requestAnimationFrame(() => searchInput.current?.focus()); } },
      );
      if (!artboard) items.push({ label: t('导入流程图 (.drawio / .xml)…', 'Import Flowchart (.drawio / .xml)…'), tone: 'teal', icon: <SquareAndArrowDownSymbol size={14} />, onSelect: () => window.dispatchEvent(new Event('note:pad-import')) });
      const convert = convertCurrentNoteItem();
      if (convert) items.push({ type: 'separator' }, convert);
      return items;
    }
    const row = menu.row!;
    const childDest = row.folder
      ? { padFolderId: row.id, parentDiagramId: null }
      : { padFolderId: row.padFolderId, parentDiagramId: row.id };
    const padTone = artboard ? 'cyan' : 'teal';
    const additions: SidebarMenuItem[] = [
      { label: row.folder ? newLabel : (artboard ? t('新建子画板', 'New Sub-Canvas') : t('新建子流程图', 'New Sub-Flowchart')), tone: padTone, icon: <PadFlowchartSymbol size={14} strokeWidth={1.5} />, onSelect: () => { if (artboard) { expandBranch(row.key); runCreate(childDest); } else openTemplatePicker(childDest, row.key); } },
    ];
    if (menu.mode === 'quickAdd') {
      return row.folder
        ? [...additions, { type: 'separator' }, { label: t('新建子文件夹', 'New Subfolder'), tone: 'amber', icon: <FolderBadgePlusSymbol size={15} />, onSelect: () => createFolder(row.id) }]
        : additions;
    }
    const items: SidebarMenuItem[] = [
      { label: t('重命名', 'Rename'), tone: 'amber', icon: <Pencil size={15} />, onSelect: () => beginRename(row) },
    ];
    if (row.folder) {
      if (row.parentKey !== null) {
        items.push({ label: t('移至顶层', 'Move to Top Level'), tone: 'blue', icon: <ArrowUpToLine size={15} />, onSelect: () => moveRow(row, null, 'inside') });
      }
      items.push(
        { type: 'separator' },
        ...additions,
        { type: 'separator' },
        { label: t('新建子文件夹', 'New Subfolder'), tone: 'amber', icon: <FolderBadgePlusSymbol size={15} />, onSelect: () => createFolder(row.id) },
      );
    } else {
      items.push(
        { type: 'separator' },
        ...additions,
        { type: 'separator' },
        { type: 'label', label: t('移动到', 'Move to') },
        { label: t('顶层', 'Top Level'), tone: 'blue', icon: <ArrowUpToLine size={15} />, onSelect: () => moveRow(row, null, 'inside') },
      );
      for (const folder of folders) {
        const target = allRowsByKey.get(folderKey(folder.id));
        if (target && canDrop(row, target)) {
          items.push({ label: folder.name, tone: 'amber', icon: <FolderSymbol className="ax-sidebar-menu-folder" />, onSelect: () => moveRow(row, target, 'inside') });
        }
      }
      const nestCandidates: SidebarMenuItem[] = [...allRowsByKey.values()]
        .filter((c) => !c.folder && canDrop(row, c))
        .map((target) => ({
          label: target.title.trim() || (artboard ? t('未命名画板', 'Untitled Canvas') : t('未命名流程图', 'Untitled Flowchart')),
          tone: padTone,
          icon: <PadFlowchartSymbol size={14} strokeWidth={1.5} />,
          onSelect: () => moveRow(row, target, 'inside'),
        }));
      if (nestCandidates.length) {
        items.push({
          label: artboard ? t('放入画板', 'Nest inside Canvas') : t('放入流程图', 'Nest inside Flowchart'),
          tone: padTone,
          icon: <PadFlowchartSymbol size={14} strokeWidth={1.5} />,
          submenuWidth: 230,
          children: nestCandidates,
        });
      }
    }
    items.push(
      { type: 'separator' },
      { label: row.folder ? t('删除文件夹', 'Delete Folder') : (artboard ? t('删除画板', 'Delete Canvas') : t('删除流程图', 'Delete Flowchart')), tone: 'red', icon: <Trash2 size={15} />, destructive: true, onSelect: () => requestDelete(row) },
    );
    return items;
  };

  const RowGlyph = artboard ? Shapes : PadFlowchartSymbol;

  return <section className="ax-sidebar-panel ax-tree-sidebar" data-sidebar-section={sectionKey} data-workspace-focus="tree" aria-label={plural}>
    <header className="ax-sidebar-header"
      onDragOver={(event) => { if (dragSource.current) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; } }}
      onDrop={(event) => handleDrop(event, null)}>
      <h2>{plural}</h2>
      <div className="ax-sidebar-header-actions">
        <button type="button" className="ax-sidebar-icon-button" title={t('新建文件夹', 'New Folder')} aria-label={t('新建文件夹', 'New Folder')}
          onClick={() => createFolder(focusedKey?.startsWith('folder:') ? focusedKey.slice(7) : null)}><FolderBadgePlusSymbol className="ax-hdr-folder-plus" /></button>
        {!artboard && <button type="button" className="ax-sidebar-icon-button" title={t('导入流程图 (.drawio / .xml)…', 'Import Flowchart (.drawio / .xml)…')} aria-label={t('导入流程图', 'Import Flowchart')}
          onClick={() => window.dispatchEvent(new Event('note:pad-import'))}><SquareAndArrowDownSymbol className="ax-hdr-home" /></button>}
        <button type="button" className="ax-sidebar-icon-button" title={artboard ? t('画板选项', 'Canvas Options') : t('流程图选项', 'Flowchart Options')} aria-label={artboard ? t('画板选项', 'Canvas Options') : t('流程图选项', 'Flowchart Options')} aria-haspopup="menu"
          onClick={(event) => { const el = event.currentTarget; setMenu(prev => prev?.anchor.trigger === el ? null : { anchor: anchorAt(el), row: null, mode: 'header' }); }}><EllipsisSymbol className="ax-hdr-ellipsis" /></button>
      </div>
    </header>
    <div className="ax-sidebar-create-row">
      <button type="button" title={artboard ? t('新建空白画板', 'New Blank Canvas') : t('新建流程图', 'New Flowchart')} onClick={() => { if (artboard) runCreate(creationDestination()); else openTemplatePicker(creationDestination()); }}>
        <Plus className="ax-create-plus" strokeWidth={2.4} /><span>{newLabel}</span>
      </button>
    </div>
    <div className="ax-sidebar-hairline" />
    {showSearch && <label className="ax-sidebar-search"><Search size={13} aria-hidden="true" />
      <input ref={searchInput} autoFocus value={query} placeholder={artboard ? t('筛选画板', 'Filter Canvases') : t('筛选流程图', 'Filter Flowcharts')} aria-label={artboard ? t('筛选画板', 'Filter Canvases') : t('筛选流程图', 'Filter Flowcharts')}
        onChange={(event) => setQuery(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === 'Escape') { setQuery(''); setShowSearch(false); tree.current?.focus(); }
        }} />
      <button type="button" aria-label={t('清除搜索', 'Clear Search')} onClick={() => { setQuery(''); setShowSearch(false); }}><X size={12} /></button>
    </label>}
    {error && <div className="ax-sidebar-error" role="alert"><span>{error}</span><button type="button" onClick={() => act(async () => { await reload(); })}>{t('重试', 'Retry')}</button></div>}
    <div ref={tree} className="ax-sidebar-tree" role="tree" tabIndex={0} aria-label={artboard ? t('画板与文件夹', 'Canvases and Folders') : t('流程图与文件夹', 'Flowcharts and Folders')}
      aria-activedescendant={focusedKey && rows.some(r => r.key === focusedKey) ? treeId + focusedKey : undefined}
      onContextMenu={(event) => {
        if ((event.target as HTMLElement).closest('.ax-tree-row')) return;
        event.preventDefault(); event.stopPropagation();
        setMenu({ anchor: { left: event.clientX, top: event.clientY, bottom: event.clientY }, row: null, mode: 'rootArea' });
      }}
      onKeyDown={(event) => handleLibraryTreeKeyDown({
        event, rows, focusedKey, expanded, isMac, renaming: Boolean(renaming),
        onOpenSearch: () => { setShowSearch(true); requestAnimationFrame(() => searchInput.current?.select()); },
        onFocusKey: key => { setFocusKey(key); if (key) document.getElementById(treeId + key)?.scrollIntoView({ block: 'nearest' }); },
        onToggle: toggle,
        onActivate: row => {
          if (row.folder) { toggle(row.key); return; }
          const store = padStoreVersion();
          act(async () => {
            await withWorkspaceWriteBarrier(() => {
              assertPadStore(store);
              if (!alive.current) return;
              chooseRef.current(row.id);
            });
          });
        },
        onRename: beginRename,
        onDelete: requestDelete,
      })}>
      {rows.map((row) => {
        const selected = renaming ? renaming.key === row.key : focusedKey?.startsWith('folder:') ? focusedKey === row.key : !row.folder && row.id === currentId;
        const target = dropTarget?.key === row.key ? dropTarget.placement : null;
        const title = row.title.trim() || (row.folder ? t('未命名文件夹', 'Untitled Folder') : artboard ? t('未命名画板', 'Untitled Canvas') : t('未命名流程图', 'Untitled Flowchart'));
        const iconNode = <span className={'ax-sidebar-row-icon-box ' + (row.folder ? 'ax-tone-amber' : row.padKind === 'code' ? 'ax-tone-violet' : row.padKind === 'artboard' ? 'ax-tone-cyan' : 'ax-tone-teal')} aria-hidden="true">
          {row.folder ? <FolderSymbol />
            : row.padKind === 'code' ? <CodeDiagramSymbol className="ax-sidebar-row-icon is-note" strokeWidth={1.45} />
              : <RowGlyph className="ax-sidebar-row-icon is-note" strokeWidth={1.36} />}
        </span>;
        return <div id={treeId + row.key} key={row.key} role="treeitem" data-pad-id={row.id} data-pad-key={row.key} data-pad-kind={row.folder ? 'folder' : 'diagram'}
          aria-level={row.depth + 1} aria-selected={selected} aria-expanded={row.hasChildren ? expanded.has(row.key) : undefined}
          className={'ax-tree-row' + (selected ? ' is-selected' : '') + (focusedKey === row.key ? ' is-focused' : '') + (target ? ' drop-' + target : '') + (menu?.row?.key === row.key ? ' is-menu-open' : '')}
          style={{ '--ax-tree-depth': Math.min(row.depth, 8) } as CSSProperties}
          draggable={!renaming}
          onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); setFocusKey(row.key); setMenu({ anchor: { left: event.clientX, top: event.clientY, bottom: event.clientY }, row, mode: 'row' }); }}
          onDragStart={(event) => { dragSource.current = row; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', `${row.folder ? 'pad-folder:' : 'pad-diagram:'}${row.id}`); }}
          onDragOver={(event) => hoverDrop(event, row)}
          onDragLeave={leaveDrop}
          onDrop={(event) => handleDrop(event, row)}
          onDragEnd={clearDrag}>
          <span className="ax-tree-indent" />
          {row.hasChildren
            ? <button type="button" className="ax-tree-chevron" aria-label={(expanded.has(row.key) ? t('折叠 ', 'Collapse ') : t('展开 ', 'Expand ')) + title}
              onClick={() => { toggle(row.key); tree.current?.focus({ preventScroll: true }); }}><DisclosureChevronSymbol expanded={expanded.has(row.key)} /></button>
            : <span className="ax-tree-chevron-placeholder" />}
          {renaming?.key === row.key
            ? <div className="ax-tree-rename">{iconNode}<input ref={focusRename} value={renaming.value} aria-label={t('名称', 'Name')}
              onFocus={(event) => { if (renaming.value === renaming.original) event.target.select(); }}
              onChange={(event) => { const v = renameDraft.current; if (v?.key === row.key) { v.value = event.target.value; setRenaming({ ...v }); } }}
              onBlur={() => { if (!isWorkspaceInert()) act(commitRename); }}
              onKeyDown={(event) => { event.stopPropagation(); if (event.nativeEvent.isComposing || event.keyCode === 229) return; if (event.key === 'Enter') { event.preventDefault(); act(commitRename); } else if (event.key === 'Escape') { event.preventDefault(); installRename(null); } }} /></div>
            : <button type="button" className="ax-tree-label"
              onClick={() => {
                setFocusKey(row.key);
                tree.current?.focus({ preventScroll: true });
                useWorkspaceStore.getState().setFocusContext('tree');
                const store = padStoreVersion();
                act(async () => {
                  await withWorkspaceWriteBarrier(() => {
                    assertPadStore(store); if (!alive.current) return;
                    if (row.folder) toggle(row.key);
                    else {
                      if (row.hasChildren) toggle(row.key);
                      chooseRef.current(row.id);
                    }
                  });
                });
              }}
              onDoubleClick={(event) => { event.stopPropagation(); beginRename(row); }}
              title={row.hasChildren ? title + t('（点击展开/折叠）', ' (Click to expand/collapse)') : title}>{iconNode}<span>{title}</span></button>}
          {!renaming && <span className="ax-tree-actions">
            <button type="button" aria-label={t('更多操作：', 'More actions: ') + title} onClick={(event) => { const el = event.currentTarget; setMenu(prev => prev?.anchor.trigger === el ? null : { anchor: anchorAt(el, true), row, mode: 'row' }); }}><MoreHorizontal size={12} /></button>
            <button type="button" aria-label={(row.folder ? t('添加到文件夹：', 'Add to folder: ') : artboard ? t('添加子画板：', 'Add sub-canvas: ') : t('添加子流程图：', 'Add sub-flowchart: ')) + title} onClick={(event) => { const el = event.currentTarget; setMenu(prev => prev?.anchor.trigger === el ? null : { anchor: anchorAt(el, true), row, mode: 'quickAdd' }); }}><Plus size={12} /></button>
          </span>}
        </div>;
      })}
      {rows.length === 0 && <div className="ax-sidebar-empty">
        <strong>{showSearch && query.trim() ? (artboard ? t('没有匹配的画板', 'No Matching Canvases') : t('没有匹配的流程图', 'No Matching Flowcharts')) : artboard ? t('从一张空白画板开始', 'Start with a blank canvas') : t('从一张空白流程图开始', 'Start with a blank flowchart')}</strong>
        <span>{artboard ? t('新建画板，自由绘制示意图与草图。', 'Create a canvas and sketch freely.') : t('新建流程图或从模板创建图表。', 'Create a new Flowchart or start from a template.')}</span>
      </div>}
      <div className="ax-sidebar-tree-bottom"
        onClick={() => { setFocusKey(null); tree.current?.focus(); }}
        onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); setMenu({ anchor: { left: event.clientX, top: event.clientY, bottom: event.clientY }, row: null, mode: 'rootArea' }); }}
        onDragOver={(event) => { if (dragSource.current) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setDropTarget(null); } }}
        onDrop={(event) => handleDrop(event, null)} />
    </div>
    {menu && <SidebarMenu anchor={menu.anchor} items={menuItems()} onClose={closeMenu} width={menu.mode === 'header' ? 276 : menu.mode === 'rootArea' ? 196 : menu.mode === 'quickAdd' ? 216 : 244} />}
    {templatePicker && <PadTemplateGallery t={t} onClose={() => setTemplatePicker(null)} onSelect={async (templateId, createLinkedNotes) => {
      const picker = templatePicker;
      if (picker.expandRowKey) expandBranch(picker.expandRowKey);
      await createDiagram(picker.dest, templateId === 'blankCanvas' ? undefined : templateId, createLinkedNotes);
    }} />}
    {deleting && <PadTextDialog title={deleting.folder ? t('删除文件夹？', 'Delete Folder?') : artboard ? t('删除画板？', 'Delete Canvas?') : t('删除流程图？', 'Delete Flowchart?')}
      description={deleting.folder ? (artboard ? t('子文件夹将被移除，其中的画板将移至上一级。', 'Nested folders will be removed and their canvases moved up.') : t('子文件夹将被移除，其中的流程图将移至上一级。', 'Nested folders will be removed and their flowcharts moved up.')) : t(`将永久删除「${deleting.title}」。此操作无法撤销。`, `“${deleting.title}” will be permanently deleted. This cannot be undone.`)}
      submitLabel={t('删除', 'Delete')} danger t={t} onClose={() => setDeleting(null)} onSubmit={async () => {
        const store = padStoreVersion();
        const target = deleting;
        const beforeIndex = rows.findIndex((r) => r.key === target.key);
        const isRemoved = (r: Row) => r.key === target.key || (target.folder && r.folder && ancestorsOf(r.key).has(target.key));
        const nextSibling = rows.slice(beforeIndex + 1).find((r) => !isRemoved(r))
          ?? rows.slice(0, Math.max(0, beforeIndex)).reverse().find((r) => !isRemoved(r)) ?? null;
        if (target.folder) {
          await withWorkspaceWriteBarrier(async () => {
            assertPadStore(store);
            await request('canvas.folder.delete', { id: target.id, expectedUpdatedAt: target.acknowledged.updatedAt });
            assertPadStore(store); if (!alive.current) return;
            if (nextSibling?.folder) setFocusKey(nextSibling.key);
            else { setFocusKey(nextSibling?.key ?? null); if (nextSibling) chooseRef.current(nextSibling.id); }
          });
        } else {
          await deletePad(target.id, target.acknowledged);
          assertPadStore(store); if (!alive.current) return;
          if (currentId === target.id) {
            const visible = rows.filter((r) => !r.folder);
            const idx = visible.findIndex((r) => r.id === target.id);
            chooseRef.current(visible[idx + 1]?.id ?? visible[idx - 1]?.id ?? null);
          }
          setFocusKey(nextSibling?.key ?? null);
        }
        pendingDeleteFocusId.current = nextSibling?.id ?? null;
        assertPadStore(store);
        await reload(); assertPadStore(store); if (alive.current) refresh();
      }} />}
  </section>;
}
