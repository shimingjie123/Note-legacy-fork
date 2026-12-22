import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { request } from '../../api';
import { useWorkspaceStore, withWorkspaceWriteBarrier } from '../../store';
import {
  activeDocumentTabKey, documentTabKey, documentTabSectionFor, useDocumentTabsStore,
} from '../../store/documentTabs';
import type { DocumentTab, DocumentTabKind, DocumentTabPatch } from '../../store/documentTabs';
import type { WorkspaceSection } from '../../types';
import { message, record, text } from '../common/models';
import type { LibraryData } from '../sidebar/model';
import { workspaceApi } from '../workspace/api';
import { getStudioPageKind, getStudioPageSpec } from '../workspace/studioPageCatalog';
import type { StudioPageKind } from '../workspace/studioPageCatalog';
import { padApi } from '../pad/padApi';
import type { PadDiagram } from '../pad/types';
import { mapApi } from '../map/mapApi';
import { subscribeMapSummaries } from '../map/metadata';
import type { MapSummary } from '../map/types';

interface PageMeta {
  title: string;
  icon?: string;
  accent?: string;
  studioKind?: StudioPageKind | null;
}

interface PadMeta {
  title: string;
  icon?: string;
  accent?: string;
  padKind: 'drawio' | 'code' | 'artboard';
}

interface MapMeta {
  title: string;
  accent?: string;
}

interface DocumentMetadataSnapshot {
  loaded: {
    notes: boolean;
    pages: boolean;
    databases: boolean;
    pads: boolean;
    maps: boolean;
  };
  notes: Map<string, { title: string }>;
  pages: Map<string, PageMeta>;
  databases: Map<string, PageMeta>;
  pads: Map<string, PadMeta>;
  maps: Map<string, MapMeta>;
  graphs: Map<string, MapMeta>;
}

const EMPTY_METADATA: DocumentMetadataSnapshot = {
  loaded: { notes: false, pages: false, databases: false, pads: false, maps: false },
  notes: new Map(), pages: new Map(), databases: new Map(), pads: new Map(), maps: new Map(), graphs: new Map(),
};

function mergeMetadata(previous: DocumentMetadataSnapshot, settled: PromiseSettledResult<unknown>[]): DocumentMetadataSnapshot {
  const [notesResult, pagesResult, databasesResult, padsResult, mapsResult] = settled;
  const next: DocumentMetadataSnapshot = {
    loaded: { ...previous.loaded },
    notes: previous.notes, pages: previous.pages, databases: previous.databases,
    pads: previous.pads, maps: previous.maps, graphs: previous.graphs,
  };
  if (notesResult?.status === 'fulfilled') {
    const notes = new Map<string, { title: string }>();
    for (const raw of Array.isArray(notesResult.value) ? notesResult.value : []) {
      const value = record(raw);
      const id = text(value.id);
      if (!id) continue;
      notes.set(id, { title: text(value.title) });
    }
    next.notes = notes;
    next.loaded.notes = true;
  }
  if (pagesResult?.status === 'fulfilled') {
    const pages = new Map<string, PageMeta>();
    for (const page of Array.isArray(pagesResult.value) ? pagesResult.value as Awaited<ReturnType<typeof workspaceApi.pages>> : []) {
      if (!page || typeof page !== 'object' || page.isDeleted || page.isTemplate) continue;
      const studioKind = getStudioPageKind(page);
      const spec = studioKind ? getStudioPageSpec(studioKind) : null;
      pages.set(page.id, {
        title: page.title ?? '',
        icon: page.icon || undefined,
        accent: spec?.accentHex,
        studioKind,
      });
    }
    next.pages = pages;
    next.loaded.pages = true;
  }
  if (databasesResult?.status === 'fulfilled') {
    const databases = new Map<string, PageMeta>();
    for (const database of Array.isArray(databasesResult.value) ? databasesResult.value as Awaited<ReturnType<typeof workspaceApi.databases>> : []) {
      if (!database || typeof database !== 'object' || !database.id) continue;
      databases.set(database.id, { title: database.title ?? '', icon: database.icon || undefined });
    }
    next.databases = databases;
    next.loaded.databases = true;
  }
  if (padsResult?.status === 'fulfilled') {
    const pads = new Map<string, PadMeta>();
    for (const pad of Array.isArray(padsResult.value) ? padsResult.value as PadDiagram[] : []) {
      if (!pad || typeof pad !== 'object' || !pad.id) continue;
      const padKind = pad.padKind === 'code' || pad.padKind === 'artboard' ? pad.padKind : 'drawio';
      pads.set(pad.id, { title: pad.title ?? '', icon: pad.icon || undefined, accent: pad.accentHex || undefined, padKind });
    }
    next.pads = pads;
    next.loaded.pads = true;
  }
  if (mapsResult?.status === 'fulfilled') {
    const maps = new Map<string, MapMeta>();
    const graphs = new Map<string, MapMeta>();
    for (const raw of Array.isArray(mapsResult.value) ? mapsResult.value as MapSummary[] : []) {
      if (!raw || typeof raw !== 'object' || !raw.id) continue;
      const meta: MapMeta = { title: raw.title ?? '' };
      if (raw.mapKind === 'mindmap') maps.set(raw.id, meta);
      else graphs.set(raw.id, meta);
    }
    next.maps = maps;
    next.graphs = graphs;
    next.loaded.maps = true;
  }
  return next;
}

function codeMeta(meta: DocumentMetadataSnapshot, id: string): { kind: 'studio' | 'code-diagram'; title: string; icon?: string; accent?: string } | null {
  const pad = meta.pads.get(id);
  if (pad?.padKind === 'code') {
    return { kind: 'code-diagram', title: pad.title, icon: pad.icon, accent: pad.accent };
  }
  const page = meta.pages.get(id);
  if (page) {
    return {
      kind: 'studio', title: page.title, icon: page.icon,
      accent: page.studioKind ? getStudioPageSpec(page.studioKind).accentHex : page.accent,
    };
  }
  return null;
}

function artboardMeta(meta: DocumentMetadataSnapshot, id: string) {
  const pad = meta.pads.get(id);
  if (!pad || pad.padKind === 'code') return null;
  return pad;
}

function libraryNoteTitle(library: LibraryData, id: string): string | undefined {
  const note = library.notes.find((entry) => entry.id === id);
  if (note) return note.title;
  return library.entries.find((entry) => entry.kind === 'notes' && entry.id === id)?.title;
}

function libraryPageEntry(library: LibraryData, id: string) {
  return library.entries.find((entry) => entry.kind === 'notion' && entry.id === id && !entry.isDeleted);
}

function isKnownFolder(library: LibraryData, id: string): boolean {
  return library.folders.some((folder) => folder.id === id);
}

function buildNavigationTab(
  section: WorkspaceSection, selectedId: string | null, notesActive: boolean,
  meta: DocumentMetadataSnapshot, library: LibraryData, live: { id: string; title: string } | null,
): Omit<DocumentTab, 'key'> | null {
  const tabSection = documentTabSectionFor(section, notesActive);
  if (!tabSection || !selectedId) return null;
  if (tabSection === 'notes') {
    const liveTitle = live && live.id === selectedId ? live.title : undefined;
    const title = liveTitle ?? libraryNoteTitle(library, selectedId) ?? meta.notes.get(selectedId)?.title ?? '';
    return { section: 'notes', id: selectedId, kind: 'note', title };
  }
  if (tabSection === 'pages') {
    if (isKnownFolder(library, selectedId)) return null;
    const database = meta.databases.get(selectedId);
    const page = meta.pages.get(selectedId);
    const libraryEntry = libraryPageEntry(library, selectedId);
    if (database) {
      return { section: 'pages', id: selectedId, kind: 'database', title: database.title || libraryEntry?.title || '', icon: database.icon };
    }
    if (page) {
      return { section: 'pages', id: selectedId, kind: 'page', title: page.title || libraryEntry?.title || '', icon: page.icon };
    }
    if (libraryEntry) {
      return { section: 'pages', id: selectedId, kind: 'page', title: libraryEntry.title, icon: libraryEntry.icon };
    }
    if (meta.loaded.pages && meta.loaded.databases) return null;
    return { section: 'pages', id: selectedId, kind: 'page', title: '', provisional: true };
  }
  if (tabSection === 'code') {
    const code = codeMeta(meta, selectedId);
    if (code) return { section: 'code', id: selectedId, kind: code.kind, title: code.title, icon: code.icon, accent: code.accent };
    const libraryEntry = libraryPageEntry(library, selectedId);
    return { section: 'code', id: selectedId, kind: 'studio', title: libraryEntry?.title ?? '', icon: libraryEntry?.icon };
  }
  if (tabSection === 'artboard') {
    const pad = artboardMeta(meta, selectedId);
    return { section: 'artboard', id: selectedId, kind: 'artboard', title: pad?.title ?? '', icon: pad?.icon, accent: pad?.accent };
  }
  if (tabSection === 'map') {
    const map = meta.maps.get(selectedId);
    return { section: 'map', id: selectedId, kind: 'mindmap', title: map?.title ?? '', accent: map?.accent };
  }
  const graph = meta.graphs.get(selectedId);
  return { section: 'graph', id: selectedId, kind: 'graph', title: graph?.title ?? '', accent: graph?.accent };
}

function patchForTab(
  tab: DocumentTab, meta: DocumentMetadataSnapshot, library: LibraryData, live: { id: string; title: string } | null,
): DocumentTabPatch | null {
  let title: string | undefined;
  let kind: DocumentTabKind | undefined;
  let icon: string | undefined;
  let accent: string | undefined;
  let hasIcon = false;
  let hasAccent = false;
  let provisional = tab.provisional;

  if (tab.section === 'notes') {
    if (live && live.id === tab.id) title = live.title;
    else {
      const libraryTitle = libraryNoteTitle(library, tab.id);
      if (libraryTitle !== undefined) title = libraryTitle;
      else if (meta.notes.has(tab.id)) title = meta.notes.get(tab.id)!.title;
    }
  } else if (tab.section === 'pages') {
    const database = meta.databases.get(tab.id);
    const page = meta.pages.get(tab.id);
    const libraryEntry = libraryPageEntry(library, tab.id);
    if (database) {
      title = database.title || libraryEntry?.title || '';
      kind = 'database'; icon = database.icon; hasIcon = true; provisional = false;
    } else if (page) {
      title = page.title || libraryEntry?.title || '';
      kind = 'page'; icon = page.icon; hasIcon = true; provisional = false;
    } else if (libraryEntry) {
      title = libraryEntry.title; kind = 'page'; icon = libraryEntry.icon; hasIcon = true; provisional = false;
    }
  } else if (tab.section === 'code') {
    const code = codeMeta(meta, tab.id);
    if (code) {
      title = code.title; kind = code.kind; icon = code.icon; accent = code.accent; hasIcon = true; hasAccent = true;
    } else {
      const libraryEntry = libraryPageEntry(library, tab.id);
      if (libraryEntry) { title = libraryEntry.title; icon = libraryEntry.icon; hasIcon = true; }
    }
  } else if (tab.section === 'artboard') {
    const pad = artboardMeta(meta, tab.id);
    if (pad) { title = pad.title; icon = pad.icon; accent = pad.accent; hasIcon = true; hasAccent = true; }
  } else if (tab.section === 'map') {
    const map = meta.maps.get(tab.id);
    if (map) { title = map.title; accent = map.accent; hasAccent = true; }
  } else if (tab.section === 'graph') {
    const graph = meta.graphs.get(tab.id);
    if (graph) { title = graph.title; accent = graph.accent; hasAccent = true; }
  }

  const patch: DocumentTabPatch = { key: tab.key };
  let changed = false;
  if (title !== undefined && title !== tab.title) { patch.title = title; changed = true; }
  if (kind !== undefined && kind !== tab.kind) { patch.kind = kind; changed = true; }
  if (hasIcon && (icon ?? undefined) !== tab.icon) { patch.icon = icon; changed = true; }
  if (hasAccent && (accent ?? undefined) !== tab.accent) { patch.accent = accent; changed = true; }
  if (provisional !== !!tab.provisional) { patch.provisional = !!provisional; changed = true; }
  return changed ? patch : null;
}

function restoredTabExists(tab: DocumentTab, meta: DocumentMetadataSnapshot): boolean | null {
  if (tab.section === 'notes') return meta.loaded.notes ? meta.notes.has(tab.id) : null;
  if (tab.section === 'pages') {
    if (!meta.loaded.pages || !meta.loaded.databases) return null;
    return meta.pages.has(tab.id) || meta.databases.has(tab.id);
  }
  if (tab.section === 'code') {
    if (!meta.loaded.pages || !meta.loaded.pads) return null;
    return !!codeMeta(meta, tab.id);
  }
  if (tab.section === 'artboard') return meta.loaded.pads ? !!artboardMeta(meta, tab.id) : null;
  if (tab.section === 'map') return meta.loaded.maps ? meta.maps.has(tab.id) : null;
  return meta.loaded.maps ? meta.graphs.has(tab.id) : null;
}

function provisionalPageConfirmed(tab: DocumentTab, meta: DocumentMetadataSnapshot, library: LibraryData): boolean | null {
  if (tab.section !== 'pages' || !tab.provisional) return null;
  if (!meta.loaded.pages || !meta.loaded.databases) return null;
  if (meta.pages.has(tab.id) || meta.databases.has(tab.id)) return true;
  // A freshly created page can reach the sidebar snapshot before the next catalog refresh.
  if (libraryPageEntry(library, tab.id)) return null;
  return false;
}

interface UseDocumentTabsOptions {
  section: WorkspaceSection;
  selectedId: string | null;
  notesActive: boolean;
  library: LibraryData;
  revision: number;
  liveNote: { id: string; title: string } | null;
  setViewMode: (mode: 'list' | 'gallery') => void;
  onError: (error: string) => void;
}

export function useDocumentTabs({ section, selectedId, notesActive, library, revision, liveNote, setViewMode, onError }: UseDocumentTabsOptions) {
  const tabs = useDocumentTabsStore((state) => state.tabs);
  const [metadata, setMetadata] = useState<DocumentMetadataSnapshot>(EMPTY_METADATA);
  const generation = useRef(0);
  const refreshTimer = useRef<number | null>(null);
  const previousRevision = useRef(revision);
  const previousSection = useRef(section);

  const loadMetadata = useCallback(async () => {
    const current = ++generation.current;
    const settled = await Promise.allSettled([
      request<unknown[]>('note.list', { projection: 'sidebar' }),
      workspaceApi.pages(),
      workspaceApi.databases(),
      padApi.list(),
      mapApi.list(),
    ]);
    if (current !== generation.current) return;
    setMetadata((previous) => mergeMetadata(previous, settled));
  }, []);

  const scheduleRefresh = useCallback((delay: number) => {
    if (typeof window === 'undefined') return;
    if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(() => {
      refreshTimer.current = null;
      void loadMetadata();
    }, delay);
  }, [loadMetadata]);

  useEffect(() => {
    // Metadata validation is secondary to the first paint: run it on idle so note opening is not
    // competing with five list requests and their state updates during startup.
    let cancelInitial: () => void = () => undefined;
    if (typeof window.requestIdleCallback === 'function') {
      const idle = window.requestIdleCallback(() => { void loadMetadata(); }, { timeout: 350 });
      cancelInitial = () => window.cancelIdleCallback(idle);
    } else {
      const timer = window.setTimeout(() => { void loadMetadata(); }, 0);
      cancelInitial = () => window.clearTimeout(timer);
    }
    const entityUpdated = (event: Event) => {
      const detail = record((event as CustomEvent<unknown>).detail);
      const kind = text(detail.kind);
      const id = text(detail.id);
      const title = typeof detail.title === 'string' ? detail.title : null;
      if (id && title !== null && kind === 'notion') {
        setMetadata((previous) => {
          const page = previous.pages.get(id);
          if (!page || page.title === title) return previous;
          const pages = new Map(previous.pages);
          pages.set(id, { ...page, title });
          return { ...previous, pages };
        });
      }
      scheduleRefresh(kind === 'notion' ? 500 : 250);
    };
    const codeChanged = () => scheduleRefresh(180);
    const replaced = () => {
      cancelInitial();
      generation.current += 1;
      setMetadata(EMPTY_METADATA);
      useDocumentTabsStore.getState().resetTabs();
      scheduleRefresh(0);
    };
    window.addEventListener('note:entity-updated', entityUpdated);
    window.addEventListener('note:code-pages-changed', codeChanged);
    window.addEventListener('note:store-replaced', replaced);
    const unsubscribeMaps = subscribeMapSummaries((summary) => {
      setMetadata((previous) => {
        const bucket = summary.mapKind === 'mindmap' ? previous.maps : previous.graphs;
        if (bucket.get(summary.id)?.title === summary.title) return previous;
        const next = new Map(bucket);
        next.set(summary.id, { title: summary.title ?? '' });
        return { ...previous, [summary.mapKind === 'mindmap' ? 'maps' : 'graphs']: next };
      });
    });
    return () => {
      cancelInitial();
      generation.current += 1;
      if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current);
      unsubscribeMaps();
      window.removeEventListener('note:entity-updated', entityUpdated);
      window.removeEventListener('note:code-pages-changed', codeChanged);
      window.removeEventListener('note:store-replaced', replaced);
    };
  }, [loadMetadata, scheduleRefresh]);

  // Keep an open document's tab present as soon as navigation lands on it. Page
  // navigation is confirmed against the catalog because folder ids live in the same slot.
  useEffect(() => {
    if (!selectedId) return;
    const input = buildNavigationTab(section, selectedId, notesActive, metadata, library, liveNote);
    if (!input) return;
    const store = useDocumentTabsStore.getState();
    if (!store.tabs.some((tab) => tab.key === documentTabKey(input.section, input.id))) store.openTab(input);
  }, [section, selectedId, notesActive, metadata, library, liveNote]);

  // Refresh titles, kinds and icons without disturbing tab order or focus.
  useEffect(() => {
    const store = useDocumentTabsStore.getState();
    const patches: DocumentTabPatch[] = [];
    const clearRestored: string[] = [];
    const removeTabs: string[] = [];
    for (const tab of store.tabs) {
      if (tab.restored) {
        const exists = restoredTabExists(tab, metadata);
        if (exists === false) { removeTabs.push(tab.key); continue; }
        if (exists === true) clearRestored.push(tab.key);
      }
      if (tab.provisional) {
        const confirmed = provisionalPageConfirmed(tab, metadata, library);
        if (confirmed === false) { removeTabs.push(tab.key); continue; }
      }
      const patch = patchForTab(tab, metadata, library, liveNote);
      if (patch) patches.push(patch);
    }
    if (removeTabs.length) for (const key of removeTabs) store.removeTab(key);
    if (clearRestored.length) store.clearRestored(clearRestored);
    if (patches.length) store.updateTabs(patches);
  }, [metadata, library, liveNote, tabs]);

  useEffect(() => {
    if (revision === previousRevision.current) return;
    previousRevision.current = revision;
    if (section === 'notes' || section === 'tags' || section === 'smart-folders') return;
    scheduleRefresh(450);
  }, [revision, section, scheduleRefresh]);

  useEffect(() => {
    if (section === previousSection.current) return;
    previousSection.current = section;
    if (section === 'notes' || section === 'tags' || section === 'smart-folders') return;
    scheduleRefresh(80);
  }, [section, scheduleRefresh]);

  const activeKey = useMemo(
    () => activeDocumentTabKey(section, selectedId, notesActive),
    [section, selectedId, notesActive],
  );
  const showTabs = tabs.length > 0 && ['notes', 'pages', 'code', 'artboard', 'map', 'graph', 'tags', 'smart-folders'].includes(section);

  const activateTab = useCallback((tab: DocumentTab) => {
    void withWorkspaceWriteBarrier(() => {
      if (tab.section === 'notes') setViewMode('list');
      useWorkspaceStore.getState().navigateTo(tab.section, tab.id);
    }).catch((failure: unknown) => onError(message(failure)));
  }, [setViewMode, onError]);

  const runWithBarrier = useCallback((action: () => void) => {
    void withWorkspaceWriteBarrier(action).catch((failure: unknown) => onError(message(failure)));
  }, [onError]);

  const closeTab = useCallback((key: string) => {
    const snapshot = useDocumentTabsStore.getState().tabs;
    const index = snapshot.findIndex((tab) => tab.key === key);
    if (index < 0) return;
    if (key !== activeKey) {
      useDocumentTabsStore.getState().removeTab(key);
      return;
    }
    const next = snapshot[index + 1] ?? snapshot[index - 1] ?? null;
    runWithBarrier(() => {
      useDocumentTabsStore.getState().removeTab(key);
      const current = useWorkspaceStore.getState();
      if (next) {
        if (next.section === 'notes') setViewMode('list');
        current.navigateTo(next.section, next.id);
      } else {
        current.navigateTo('notes', null);
      }
    });
  }, [activeKey, runWithBarrier, setViewMode]);

  const closeOtherTabs = useCallback((key: string) => {
    const snapshot = useDocumentTabsStore.getState().tabs;
    const keep = snapshot.find((tab) => tab.key === key) ?? snapshot[0];
    if (!keep) return;
    const shouldNavigate = activeKey !== null && activeKey !== keep.key;
    const remove = () => {
      const remaining = useDocumentTabsStore.getState().tabs;
      for (const tab of remaining) if (tab.key !== keep.key) useDocumentTabsStore.getState().removeTab(tab.key);
    };
    if (!shouldNavigate) { remove(); return; }
    runWithBarrier(() => {
      remove();
      if (keep.section === 'notes') setViewMode('list');
      useWorkspaceStore.getState().navigateTo(keep.section, keep.id);
    });
  }, [activeKey, runWithBarrier, setViewMode]);

  const closeTabsToRight = useCallback((key: string) => {
    const snapshot = useDocumentTabsStore.getState().tabs;
    const index = snapshot.findIndex((tab) => tab.key === key);
    if (index < 0 || index === snapshot.length - 1) return;
    const anchor = snapshot[index];
    const removed = snapshot.slice(index + 1);
    const activeRemoved = removed.some((tab) => tab.key === activeKey);
    const remove = () => {
      for (const tab of removed) useDocumentTabsStore.getState().removeTab(tab.key);
    };
    if (!activeRemoved) { remove(); return; }
    runWithBarrier(() => {
      remove();
      if (anchor.section === 'notes') setViewMode('list');
      useWorkspaceStore.getState().navigateTo(anchor.section, anchor.id);
    });
  }, [activeKey, runWithBarrier, setViewMode]);

  const closeAllTabs = useCallback(() => {
    const hadActive = activeKey !== null;
    const reset = () => useDocumentTabsStore.getState().resetTabs();
    if (!hadActive) { reset(); return; }
    runWithBarrier(() => {
      reset();
      useWorkspaceStore.getState().navigateTo('notes', null);
    });
  }, [activeKey, runWithBarrier]);

  return {
    tabs, activeKey, showTabs, activateTab, closeTab, closeOtherTabs,
    closeTabsToRight, closeAllTabs,
  };
}