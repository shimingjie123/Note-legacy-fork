import { useCallback, useState } from 'react';

/** localStorage-backed boolean UI flag (e.g. collapsed toolbars / ribbons). */
export function usePersistedFlag(key: string, fallback: boolean): [boolean, (next: boolean) => void] {
  const [value, setValue] = useState<boolean>(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw !== null) return raw === '1';
    } catch { /* storage unavailable */ }
    return fallback;
  });
  const update = useCallback((next: boolean) => {
    setValue(next);
    try { window.localStorage.setItem(key, next ? '1' : '0'); } catch { /* storage unavailable */ }
  }, [key]);
  return [value, update];
}

export default usePersistedFlag;