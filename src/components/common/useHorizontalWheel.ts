import { useEffect, type RefObject } from 'react';

/**
 * Map vertical mouse-wheel scrolling onto horizontal overflow (like the WPS / Office
 * ribbon strips): hovering a toolbar that is wider than its viewport and rolling the
 * wheel scrolls it sideways instead of doing nothing. Ctrl-wheel zoom is left alone.
 */
export function useHorizontalWheel(ref: RefObject<HTMLElement | null>, enabled = true): void {
  useEffect(() => {
    const node = ref.current;
    if (!enabled || !node) return;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return;
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      const max = node.scrollWidth - node.clientWidth;
      if (max <= 1) return;
      const next = Math.max(0, Math.min(max, node.scrollLeft + event.deltaY));
      if (next === node.scrollLeft) return;
      node.scrollLeft = next;
      event.preventDefault();
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [ref, enabled]);
}

export default useHorizontalWheel;