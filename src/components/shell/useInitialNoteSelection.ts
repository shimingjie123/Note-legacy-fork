import { useEffect } from 'react';
import { request } from '../../api';
import { useWorkspaceStore } from '../../store';
import { message, record, text } from '../common/models';

/** Selection belongs to the current workspace epoch and may be superseded by any user navigation. */
export function useInitialNoteSelection(onReplaced: () => void, onError: (error: string) => void) {
  useEffect(() => {
    let live = true;
    let generation = 0;
    const unsubscribe = useWorkspaceStore.subscribe((current, previous) => {
      if (current.section !== previous.section || current.selectedId !== previous.selectedId || current.activeTarget !== previous.activeTarget) generation += 1;
    });
    const selectFirst = () => {
      const start = useWorkspaceStore.getState();
      const token = ++generation;
      if (start.section !== 'notes' || start.selectedId) return;
      void request<unknown[]>('note.list', { limit: 1 }).then((notes) => {
        if (!live || token !== generation) return;
        const current = useWorkspaceStore.getState();
        if (current.section !== 'notes' || current.selectedId || current.activeTarget !== start.activeTarget) return;
        const id = notes[0] ? text(record(notes[0]).id) : '';
        if (id) current.select(id);
      }).catch((failure: unknown) => { if (live && token === generation) onError(message(failure)); });
    };
    let replacement = 0;
    const replaced = () => {
      generation += 1;
      const token = ++replacement;
      onReplaced();
      // The shared dispatcher retires all owners first, then resets navigation synchronously.
      // Start only after that reset so it cannot invalidate its own replacement request.
      queueMicrotask(() => { if (live && token === replacement) selectFirst(); });
    };
    window.addEventListener('note:store-replaced', replaced);
    // Let the shell paint its first frame before opening the most recent note; a large note then
    // streams in behind an already interactive window instead of delaying the first paint.
    let cancelInitial = (): void => undefined;
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(selectFirst, { timeout: 280 });
      cancelInitial = () => window.cancelIdleCallback(id);
    } else {
      const id = window.setTimeout(selectFirst, 0);
      cancelInitial = () => window.clearTimeout(id);
    }
    return () => {
      cancelInitial();
      live = false; generation += 1; unsubscribe();
      window.removeEventListener('note:store-replaced', replaced);
    };
  }, [onReplaced, onError]);
}
