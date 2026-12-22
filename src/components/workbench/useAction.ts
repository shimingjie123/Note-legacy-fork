import { useCallback } from 'react';
import { errorMessage, useWorkbenchStore } from './store';

/** Wraps a workbench mutation: refreshes the overview and surfaces errors as a toast. */
export function useWorkbenchAction() {
  const refresh = useWorkbenchStore(state => state.refresh);
  const setFlash = useWorkbenchStore(state => state.setFlash);
  return useCallback(async <T,>(action: () => Promise<T>, success?: string | ((result: T) => string)): Promise<T | undefined> => {
    try {
      const result = await action();
      await refresh();
      if (success) setFlash(typeof success === 'function' ? success(result) : success, 'success');
      return result;
    } catch (error) {
      setFlash(errorMessage(error), 'error');
      return undefined;
    }
  }, [refresh, setFlash]);
}