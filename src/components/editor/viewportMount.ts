/**
 * Shared viewport proximity observer for lazily mounted editor segments and blocks.
 *
 * One IntersectionObserver instance serves the whole editor: every entry delivers its callback
 * inside the same observation pass, so React batches all mount state updates into a single render
 * instead of one render per segment, and creating a note no longer allocates hundreds of observer
 * instances.
 */
type MountCallback = () => void;

/** Pre-mount margin around the viewport: segments/blocks this close mount their live view ahead of scroll. */
export const VIEWPORT_MOUNT_MARGIN = '900px 0px';

const pending = new WeakMap<Element, MountCallback>();
let observer: IntersectionObserver | null = null;

function sharedObserver(): IntersectionObserver {
  if (!observer) {
    observer = new IntersectionObserver((entries) => {
      const ready: MountCallback[] = [];
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const callback = pending.get(entry.target);
        if (!callback) continue;
        pending.delete(entry.target);
        observer?.unobserve(entry.target);
        ready.push(callback);
      }
      // Run every callback in the same task so React can coalesce the state updates.
      for (const callback of ready) callback();
    }, { rootMargin: VIEWPORT_MOUNT_MARGIN });
  }
  return observer;
}

/** Calls `onNear` once when `element` enters the pre-mount margin around the viewport. */
export function observeNearViewport(element: Element, onNear: MountCallback): () => void {
  if (typeof IntersectionObserver === 'undefined') {
    onNear();
    return () => undefined;
  }
  const io = sharedObserver();
  pending.set(element, onNear);
  io.observe(element);
  return () => {
    if (pending.get(element) === onNear) pending.delete(element);
    io.unobserve(element);
  };
}