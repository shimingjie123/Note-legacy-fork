import { useEffect, useRef, useSyncExternalStore } from 'react';

/**
 * A document editor exposes one adapter while it is the visible document.
 * The global AI dock reads the active adapter for context and writes results back
 * through {@link AiDocumentAdapter.apply}; every document type maps the three
 * generic modes onto its own native edit operations.
 */
export type AiApplyMode = 'replace' | 'insert' | 'append';

export interface AiDocContext {
  /** Full document content, as Markdown or source text, for the model to read. */
  text: string;
  /** Text currently selected in the editor (when available). */
  selection?: string;
}

export interface AiDocumentAdapter {
  /** Stable identity, e.g. `note:UUID` / `page:UUID` / `studio:UUID` / `pad:UUID` / `map:UUID` / `database:UUID`. */
  key: string;
  /** Machine kind used for icons and prompts: note | blockPage | studio | pad | mindmap | topology | database. */
  kind: string;
  /** Localized document type label shown in the dock, e.g. 「笔记」「块页面」「Markdown 页面」. */
  kindLabel: string;
  title: string;
  readOnly?: boolean;
  /** Which write-back modes this document supports, in display order. */
  supports: readonly AiApplyMode[];
  /** Localized captions overriding the generic 替换 / 插入 / 追加 labels. */
  applyLabels?: Partial<Record<AiApplyMode, string>>;
  getContext: () => AiDocContext | Promise<AiDocContext>;
  apply: (text: string, mode: AiApplyMode) => boolean | Promise<boolean>;
}

interface Entry {
  get: () => AiDocumentAdapter | null;
  order: number;
}

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
let sequence = 0;
let snapshot: AiDocumentAdapter | null = null;

/** Reads through to the latest adapter render so closures never go stale. */
function liveView(get: () => AiDocumentAdapter | null): AiDocumentAdapter {
  return {
    get key() { return get()?.key ?? ''; },
    get kind() { return get()?.kind ?? ''; },
    get kindLabel() { return get()?.kindLabel ?? ''; },
    get title() { return get()?.title ?? ''; },
    get readOnly() { return get()?.readOnly; },
    get supports() { return get()?.supports ?? []; },
    get applyLabels() { return get()?.applyLabels; },
    getContext: () => { const active = get(); return active ? active.getContext() : { text: '' }; },
    apply: (text, mode) => { const active = get(); return active ? active.apply(text, mode) : false; },
  };
}

function refresh(): void {
  let latest: Entry | null = null;
  for (const entry of entries.values()) {
    if (!latest || entry.order > latest.order) latest = entry;
  }
  snapshot = latest ? liveView(latest.get) : null;
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Registers the visible document for the AI dock. Pass `null` when inactive or unmounted. */
export function useAiDocument(adapter: AiDocumentAdapter | null): void {
  const key = adapter?.key ?? null;
  const ref = useRef<AiDocumentAdapter | null>(adapter);
  // Keep the last visible adapter through the render where a pane becomes hidden;
  // clearing it here would make the still-published snapshot throw before the
  // cleanup effect gets a chance to withdraw this entry.
  if (adapter) ref.current = adapter;
  const meta = adapter ? [adapter.kind, adapter.title, adapter.readOnly ? '1' : '0', adapter.supports.join(',')].join('|') : '';
  useEffect(() => {
    if (!key) return;
    const entry: Entry = { get: () => ref.current, order: entries.get(key)?.order ?? ++sequence };
    entries.set(key, entry);
    refresh();
    return () => {
      if (entries.get(key) === entry) {
        entries.delete(key);
        refresh();
      }
    };
  }, [key, meta]);
}

export function useActiveAiDocument(): AiDocumentAdapter | null {
  return useSyncExternalStore(subscribe, () => snapshot, () => null);
}

export function getActiveAiDocument(): AiDocumentAdapter | null {
  return snapshot;
}

export function hasAiDocuments(): boolean {
  return entries.size > 0;
}

export type AiQuickAction = 'format' | 'continue' | 'expand' | 'shorten';

export interface AiActionRequest {
  action: AiQuickAction;
  /** Capture the adapter at click time so a later focus change cannot retarget the action. */
  adapter: AiDocumentAdapter | null;
}

const actionListeners = new Set<(request: AiActionRequest) => void>();

export function onAiAction(listener: (request: AiActionRequest) => void): () => void {
  actionListeners.add(listener);
  return () => { actionListeners.delete(listener); };
}

/** Asks the AI dock to open and run a quick action on the active document. Returns false when nothing is listening. */
export function requestAiAction(action: AiQuickAction, adapter: AiDocumentAdapter | null = snapshot): boolean {
  if (!actionListeners.size) return false;
  window.dispatchEvent(new CustomEvent('note:ai-open'));
  const request: AiActionRequest = { action, adapter };
  actionListeners.forEach(listener => listener(request));
  return true;
}

/** Opens the AI dock without starting a request. */
export function openAiDock(): void {
  window.dispatchEvent(new CustomEvent('note:ai-open'));
}

export const AI_OPEN_EVENT = 'note:ai-open';