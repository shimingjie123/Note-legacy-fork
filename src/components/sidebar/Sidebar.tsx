import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useWorkspaceStore } from '../../store';
import { useSidebarProjection } from './useSidebarProjection';
import { TagsSidebar } from './TagsSidebar';
import { TreeSidebar } from './TreeSidebar';
import { AttachmentsSidebar, TrashSidebar } from './UtilitySidebars';
import type { SidebarFilter, SidebarProps } from './props';
import type { TagsSidebarViewState } from './viewState';
import './sidebar.css';

const MapLibrary = lazy(() => import('../map').then(m => ({ default: m.MapLibrary })));
const PadLibrary = lazy(() => import('../pad').then(m => ({ default: m.PadLibrary })));
const CodePagesSidebar = lazy(() => import('../codepages').then(m => ({ default: m.CodePagesSidebar })));

export function Sidebar(props: SidebarProps) {
  const generation = useRef(0);
  const [session, setSession] = useState<number | null>(0);
  useLayoutEffect(() => {
    let live = true;
    const replace = () => {
      const next = ++generation.current;
      // The shared store resets navigation immediately after this event. Remove
      // old inputs, portals and command owners before mounting the new tree.
      flushSync(() => setSession(null));
      queueMicrotask(() => {
        if (live && generation.current === next) setSession(next);
      });
    };
    window.addEventListener('note:store-replaced', replace);
    return () => {
      live = false;
      window.removeEventListener('note:store-replaced', replace);
    };
  }, []);
  if (session === null) return null;
  return <SidebarSession key={session} {...props} onSelect={(id, kind) => {
    if (session === generation.current) props.onSelect(id, kind);
  }} />;
}

function SidebarSession(props: SidebarProps) {
  const [folderRequest, setFolderRequest] = useState<number | null>(null);
  const [smartRequest, setSmartRequest] = useState<number | null>(null);
  const [selectTagRequest, setSelectTagRequest] = useState<string | null>(null);
  const [tagsView, setTagsView] = useState<TagsSidebarViewState>();
  const [attachmentKind, setAttachmentKind] = useState<string | null>(null);
  const [trashKind, setTrashKind] = useState<'notes' | 'notion' | null>(null);
  const [attachmentEpoch, setAttachmentEpoch] = useState(0);
  useSidebarProjection(() => {
    setSelectTagRequest(null);
    setTagsView(undefined);
    setAttachmentEpoch(value => value + 1);
  });
  const updateFilter = useCallback((filter: SidebarFilter) => {
    if ('attachmentKind' in filter) setAttachmentKind(filter.attachmentKind ?? null);
    if ('trashKind' in filter) setTrashKind(filter.trashKind ?? null);
    props.onFilterChange?.(filter);
  }, [props.onFilterChange]);
  useEffect(() => {
    const folder = () => setFolderRequest(value => (value ?? 0) + 1);
    const smart = () => setSmartRequest(value => (value ?? 0) + 1);
    const selectTag = (event: Event) => {
      const detail: unknown = (event as CustomEvent<unknown>).detail;
      if (!detail || typeof detail !== 'object' || !('tag' in detail) || typeof detail.tag !== 'string') return;
      const tag = detail.tag.trim().replace(/^#+|#+$/g, '');
      if (tag) setSelectTagRequest(tag);
    };
    window.addEventListener('note:create-folder', folder);
    window.addEventListener('note:create-smart-folder', smart);
    window.addEventListener('note:select-tag', selectTag);
    return () => {
      window.removeEventListener('note:create-folder', folder);
      window.removeEventListener('note:create-smart-folder', smart);
      window.removeEventListener('note:select-tag', selectTag);
    };
  }, []);
  const padSelectedId = useWorkspaceStore(state => state.selectedBySection.pad);
  const artboardSelectedId = useWorkspaceStore(state => state.selectedBySection.artboard);
  const mapSelectedId = useWorkspaceStore(state => state.selectedBySection.map);
  const graphSelectedId = useWorkspaceStore(state => state.selectedBySection.graph);
  const group = props.section === 'pad' ? 'pad'
    : props.section === 'artboard' ? 'artboard'
    : props.section === 'map' ? 'map'
    : props.section === 'graph' ? 'graph'
    : props.section === 'code' ? 'code'
    : props.section === 'tags' || props.section === 'smart-folders' ? 'tags'
    : props.section === 'attachments' ? 'attachments'
    : props.section === 'trash' ? 'trash'
    : 'tree';
  const lastTreeSelectedRef = useRef<string | null>(props.selectedId);
  if (group === 'tree') lastTreeSelectedRef.current = props.selectedId;
  const [mounted, setMounted] = useState<{ tree: boolean; pad: boolean; artboard: boolean; map: boolean; graph: boolean; code: boolean }>(() => ({
    tree: group === 'tree', pad: group === 'pad', artboard: group === 'artboard', map: group === 'map', graph: group === 'graph', code: group === 'code',
  }));
  useEffect(() => {
    if ((group === 'tree' && !mounted.tree) || (group === 'pad' && !mounted.pad) || (group === 'artboard' && !mounted.artboard) || (group === 'map' && !mounted.map) || (group === 'graph' && !mounted.graph) || (group === 'code' && !mounted.code)) {
      setMounted(current => ({ ...current, [group]: true }));
    }
  }, [group, mounted.tree, mounted.pad, mounted.artboard, mounted.map, mounted.graph, mounted.code]);
  return <>
    {(mounted.tree || group === 'tree') && <div className="ax-sidebar-slot" hidden={group !== 'tree'} inert={group !== 'tree'} aria-hidden={group !== 'tree'}>
      <TreeSidebar {...props} selectedId={group === 'tree' ? props.selectedId : lastTreeSelectedRef.current} onSelect={(id, kind) => { if (useWorkspaceStore.getState().section === props.section) props.onSelect(id, kind); }} onReserveSectionIntent={props.onReserveSectionIntent ? () => { const originSection = props.section; return useWorkspaceStore.getState().section === originSection ? props.onReserveSectionIntent!() : () => false; } : undefined} onSectionChange={(next, options) => { const originSection = props.section; if (useWorkspaceStore.getState().section === originSection) props.onSectionChange(next, { ...options, canCommit: () => useWorkspaceStore.getState().section === originSection && options?.canCommit?.() !== false }); }} createFolderRequest={folderRequest} onCreateFolderRequestConsumed={() => setFolderRequest(null)} />
    </div>}
    {(mounted.pad || group === 'pad') && <div className="ax-sidebar-slot" hidden={group !== 'pad'} inert={group !== 'pad'} aria-hidden={group !== 'pad'}>
      <Suspense><PadLibrary kind="flowchart" selectedId={padSelectedId} onSelect={id => { if (useWorkspaceStore.getState().section === 'pad') props.onSelect(id ?? '', id ? 'drawio' : 'none'); }} /></Suspense>
    </div>}
    {(mounted.artboard || group === 'artboard') && <div className="ax-sidebar-slot" hidden={group !== 'artboard'} inert={group !== 'artboard'} aria-hidden={group !== 'artboard'}>
      <Suspense><PadLibrary kind="artboard" selectedId={artboardSelectedId} onSelect={id => { if (useWorkspaceStore.getState().section === 'artboard') props.onSelect(id ?? '', id ? 'drawio' : 'none'); }} /></Suspense>
    </div>}
    {(mounted.map || group === 'map') && <div className="ax-sidebar-slot" hidden={group !== 'map'} inert={group !== 'map'} aria-hidden={group !== 'map'}>
      <Suspense><MapLibrary kind="mindmap" selectedId={mapSelectedId} onSelect={id => { if (useWorkspaceStore.getState().section === 'map') props.onSelect(id ?? '', id ? 'topology' : 'none'); }} /></Suspense>
    </div>}
    {(mounted.graph || group === 'graph') && <div className="ax-sidebar-slot" hidden={group !== 'graph'} inert={group !== 'graph'} aria-hidden={group !== 'graph'}>
      <Suspense><MapLibrary kind="topology" selectedId={graphSelectedId} onSelect={id => { if (useWorkspaceStore.getState().section === 'graph') props.onSelect(id ?? '', id ? 'topology' : 'none'); }} /></Suspense>
    </div>}
    {(mounted.code || group === 'code') && <div className="ax-sidebar-slot" hidden={group !== 'code'} inert={group !== 'code'} aria-hidden={group !== 'code'}>
      <Suspense><CodePagesSidebar onError={props.onError} onNotice={props.onNotice} /></Suspense>
    </div>}
    {group === 'tags' && <TagsSidebar {...props} selectTagRequest={selectTagRequest} onSelectTagRequestConsumed={() => setSelectTagRequest(null)} viewState={tagsView} onViewStateChange={setTagsView} createSmartFolderRequest={smartRequest} onCreateSmartFolderRequestConsumed={() => setSmartRequest(null)} />}
    {group === 'attachments' && <AttachmentsSidebar key={attachmentEpoch} {...props} initialKind={props.attachmentKind === undefined ? attachmentKind : props.attachmentKind} onFilterChange={updateFilter} />}
    {group === 'trash' && <TrashSidebar {...props} initialKind={trashKind} onFilterChange={updateFilter} />}
  </>;
}
export default Sidebar;
