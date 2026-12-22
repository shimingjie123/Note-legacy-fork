import { create } from 'zustand';
import type { WorkspaceSection } from '../types';

/** Sections whose selection is a long-lived document that can live in a tab. */
export type DocumentTabSection = 'notes' | 'pages' | 'code' | 'artboard' | 'map' | 'graph';

export type DocumentTabKind =
  | 'note'
  | 'page'
  | 'database'
  | 'studio'
  | 'code-diagram'
  | 'artboard'
  | 'mindmap'
  | 'graph';

export interface DocumentTab {
  key: string;
  section: DocumentTabSection;
  id: string;
  /** Raw stored title. Empty means the UI shows a localized kind fallback. */
  title: string;
  kind: DocumentTabKind;
  /** Optional page emoji or entity icon token. */
  icon?: string;
  accent?: string;
  /** Restored from localStorage and not yet validated against the workspace. */
  restored?: boolean;
  /** Optimistic page tab waiting for the pages/databases catalog to confirm it. */
  provisional?: boolean;
}

const STORAGE_KEY = 'note.openDocumentTabs.v1';

export function documentTabKey(section: DocumentTabSection, id: string): string {
  return `${section}:${id}`;
}

/** Maps workspace rail sections to the document section owning the tab. Notes stay one
 * family across smart views (tags and smart folders show the same note editor). */
export function documentTabSectionFor(section: WorkspaceSection, notesActive: boolean): DocumentTabSection | null {
  if (notesActive || section === 'notes' || section === 'tags' || section === 'smart-folders') return 'notes';
  if (section === 'pages' || section === 'code' || section === 'artboard' || section === 'map' || section === 'graph') return section;
  return null;
}

export function activeDocumentTabKey(section: WorkspaceSection, selectedId: string | null, notesActive: boolean): string | null {
  if (!selectedId) return null;
  const tabSection = documentTabSectionFor(section, notesActive);
  return tabSection ? documentTabKey(tabSection, selectedId) : null;
}

function isTabSection(value: unknown): value is DocumentTabSection {
  return value === 'notes' || value === 'pages' || value === 'code' || value === 'artboard' || value === 'map' || value === 'graph';
}

function isTabKind(value: unknown): value is DocumentTabKind {
  return value === 'note' || value === 'page' || value === 'database' || value === 'studio'
    || value === 'code-diagram' || value === 'artboard' || value === 'mindmap' || value === 'graph';
}

function readStoredTabs(): DocumentTab[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    const list = parsed && typeof parsed === 'object' && Array.isArray((parsed as { tabs?: unknown }).tabs)
      ? (parsed as { tabs: unknown[] }).tabs : [];
    const tabs: DocumentTab[] = [];
    const seen = new Set<string>();
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const value = item as Record<string, unknown>;
      if (typeof value.id !== 'string' || !value.id || !isTabSection(value.section) || !isTabKind(value.kind)) continue;
      const key = documentTabKey(value.section, value.id);
      if (seen.has(key)) continue;
      seen.add(key);
      tabs.push({
        key, id: value.id, section: value.section, kind: value.kind,
        title: typeof value.title === 'string' ? value.title : '',
        ...(typeof value.icon === 'string' ? { icon: value.icon } : {}),
        ...(typeof value.accent === 'string' ? { accent: value.accent } : {}),
        restored: true,
      });
    }
    return tabs;
  } catch {
    return [];
  }
}

function persistTabs(tabs: DocumentTab[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (tabs.length === 0) {
      window.localStorage.removeItem(STORAGE_KEY);
      return;
    }
    const payload = {
      version: 1,
      tabs: tabs.map(({ section, id, title, kind, icon, accent }) => ({
        section, id, title, kind, ...(icon ? { icon } : {}), ...(accent ? { accent } : {}),
      })),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch { /* storage may be unavailable */ }
}

export interface OpenDocumentTabInput {
  section: DocumentTabSection;
  id: string;
  title?: string;
  kind: DocumentTabKind;
  icon?: string;
  accent?: string;
  provisional?: boolean;
  restored?: boolean;
}

export interface DocumentTabPatch {
  key: string;
  title?: string;
  kind?: DocumentTabKind;
  icon?: string | undefined;
  accent?: string | undefined;
  provisional?: boolean;
}

interface DocumentTabsState {
  tabs: DocumentTab[];
  openTab: (input: OpenDocumentTabInput) => void;
  updateTab: (input: OpenDocumentTabInput) => void;
  updateTabs: (patches: readonly DocumentTabPatch[]) => void;
  removeTab: (key: string) => void;
  removeEntity: (id: string) => void;
  clearRestored: (keys: readonly string[]) => void;
  resetTabs: () => void;
}

function normalizedTab(input: OpenDocumentTabInput, existing?: DocumentTab): DocumentTab {
  const key = documentTabKey(input.section, input.id);
  return {
    key,
    section: input.section,
    id: input.id,
    title: input.title ?? existing?.title ?? '',
    kind: input.kind,
    ...(input.icon !== undefined ? (input.icon ? { icon: input.icon } : {}) : existing?.icon ? { icon: existing.icon } : {}),
    ...(input.accent !== undefined ? (input.accent ? { accent: input.accent } : {}) : existing?.accent ? { accent: existing.accent } : {}),
    ...(input.provisional ?? existing?.provisional ? { provisional: true } : {}),
    ...(input.restored ?? existing?.restored ? { restored: true } : {}),
  };
}

function sameTab(left: DocumentTab, right: DocumentTab): boolean {
  return left.title === right.title && left.kind === right.kind && left.icon === right.icon
    && left.accent === right.accent && left.provisional === right.provisional && left.restored === right.restored;
}

export const useDocumentTabsStore = create<DocumentTabsState>((set) => ({
  tabs: readStoredTabs(),
  openTab: (input) => set((state) => {
    const key = documentTabKey(input.section, input.id);
    const existing = state.tabs.find((tab) => tab.key === key);
    if (!existing) return { tabs: [...state.tabs, normalizedTab(input)] };
    const next = normalizedTab(input, existing);
    if (sameTab(existing, next)) return state;
    return { tabs: state.tabs.map((tab) => tab.key === key ? next : tab) };
  }),
  updateTab: (input) => set((state) => {
    const key = documentTabKey(input.section, input.id);
    const existing = state.tabs.find((tab) => tab.key === key);
    if (!existing) return state;
    const next = normalizedTab(input, existing);
    if (sameTab(existing, next)) return state;
    return { tabs: state.tabs.map((tab) => tab.key === key ? next : tab) };
  }),
  updateTabs: (patches) => set((state) => {
    if (patches.length === 0) return state;
    const byKey = new Map(patches.map((patch) => [patch.key, patch]));
    let changed = false;
    const tabs = state.tabs.map((tab) => {
      const patch = byKey.get(tab.key);
      if (!patch) return tab;
      const next: DocumentTab = { ...tab };
      if (patch.title !== undefined) next.title = patch.title;
      if (patch.kind !== undefined) next.kind = patch.kind;
      if (patch.provisional !== undefined) next.provisional = patch.provisional || undefined;
      if (Object.prototype.hasOwnProperty.call(patch, 'icon')) {
        if (patch.icon) next.icon = patch.icon; else delete next.icon;
      }
      if (Object.prototype.hasOwnProperty.call(patch, 'accent')) {
        if (patch.accent) next.accent = patch.accent; else delete next.accent;
      }
      if (!sameTab(tab, next)) changed = true;
      return next;
    });
    return changed ? { tabs } : state;
  }),
  removeTab: (key) => set((state) => state.tabs.some((tab) => tab.key === key)
    ? { tabs: state.tabs.filter((tab) => tab.key !== key) } : state),
  removeEntity: (id) => set((state) => {
    const needle = id.toLocaleLowerCase();
    const next = state.tabs.filter((tab) => tab.id.toLocaleLowerCase() !== needle);
    return next.length === state.tabs.length ? state : { tabs: next };
  }),
  clearRestored: (keys) => set((state) => {
    if (keys.length === 0) return state;
    const target = new Set(keys);
    let changed = false;
    const tabs = state.tabs.map((tab) => {
      if (!target.has(tab.key) || !tab.restored) return tab;
      changed = true;
      const { restored: _restored, ...rest } = tab;
      return rest;
    });
    return changed ? { tabs } : state;
  }),
  resetTabs: () => set((state) => state.tabs.length === 0 ? state : { tabs: [] }),
}));

if (typeof window !== 'undefined') {
  useDocumentTabsStore.subscribe((state, previous) => {
    if (state.tabs !== previous.tabs) persistTabs(state.tabs);
  });
}