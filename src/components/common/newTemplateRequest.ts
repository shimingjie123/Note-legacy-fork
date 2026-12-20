/** Cross-entry request: open the "new from template" chooser after switching sections. */
export type NewTemplateKind = 'flowchart' | 'mindmap';

const listeners = new Map<NewTemplateKind, Set<() => void>>();
let pending: NewTemplateKind | null = null;

export function requestNewTemplate(kind: NewTemplateKind) {
  const set = listeners.get(kind);
  if (set && set.size > 0) {
    pending = null;
    set.forEach((listener) => listener());
    return;
  }
  pending = kind;
}

export function subscribeNewTemplate(kind: NewTemplateKind, listener: () => void): () => void {
  const set = listeners.get(kind) ?? new Set<() => void>();
  set.add(listener);
  listeners.set(kind, set);
  if (pending === kind) {
    pending = null;
    queueMicrotask(listener);
  }
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(kind);
  };
}