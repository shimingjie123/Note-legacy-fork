import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import './common.css';

const STORAGE_PREFIX = 'note.dock.';

function readStoredWidth(key: string, fallback: number): number {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw !== null) {
      const value = Number(raw);
      if (Number.isFinite(value)) return Math.round(Math.max(0, value));
    }
  } catch { /* storage unavailable */ }
  return Math.max(0, Math.round(fallback));
}

function writeStoredWidth(key: string, width: number): void {
  try { window.localStorage.setItem(key, String(width)); } catch { /* storage unavailable */ }
}

export interface ResizableDockProps {
  /** localStorage key used to remember the committed width. */
  storageKey: string;
  defaultWidth: number;
  minWidth: number;
  maxWidth: number;
  /** Accessible label for the resize separator. */
  label: string;
  /** Short tooltip / hint shown on the separator. */
  hint?: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
  onWidthChange?: (width: number) => void;
}

/**
 * Left-docked side panel that can be freely resized left/right like WPS / VS Code
 * sidebars. The width is applied locally during dragging (no parent re-renders per
 * frame) and persisted only when the drag, keyboard step or double-click finishes.
 */
export function ResizableDock({ storageKey, defaultWidth, minWidth, maxWidth, label, hint, className, style, children, onWidthChange }: ResizableDockProps) {
  // `minWidth` / `maxWidth` are kept for API compatibility but intentionally ignored:
  // docks now resize freely between 0 and the available host width.
  void minWidth; void maxWidth;
  const fullKey = STORAGE_PREFIX + storageKey;
  const [available, setAvailable] = useState(100000);
  const limit = Math.max(0, available);
  const clamp = useCallback((value: number) => Math.round(Math.max(0, Math.min(limit, value))), [limit]);
  const [width, setWidth] = useState(() => readStoredWidth(fullKey, defaultWidth));
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; startX: number; startWidth: number; live: number; moved: boolean } | null>(null);
  const frame = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const latest = useRef({ clamp, onWidthChange, storageKey: fullKey });
  latest.current = { clamp, onWidthChange, storageKey: fullKey };

  // Track the host width so the dock can be dragged from fully collapsed to full width.
  useEffect(() => {
    const host = panel.current?.parentElement;
    if (!host) return;
    const measure = () => {
      const next = Math.floor(host.clientWidth);
      if (next > 0) setAvailable(prev => prev === next ? prev : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  // Keep the clamped value in sync when the host narrows (never below 0).
  useEffect(() => {
    setWidth(current => {
      const next = clamp(current);
      return next === current ? current : next;
    });
  }, [clamp]);

  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    document.documentElement.classList.remove('ax-dock-resizing');
  }, []);

  const commit = useCallback((value: number) => {
    const next = latest.current.clamp(value);
    setWidth(next);
    writeStoredWidth(latest.current.storageKey, next);
    latest.current.onWidthChange?.(next);
  }, []);

  const finishDrag = useCallback((pointerId: number) => {
    const active = drag.current;
    if (!active || active.pointerId !== pointerId) return;
    drag.current = null;
    if (frame.current !== null) { cancelAnimationFrame(frame.current); frame.current = null; }
    document.documentElement.classList.remove('ax-dock-resizing');
    setDragging(false);
    const finalWidth = active.moved ? active.live : latest.current.clamp(active.startWidth);
    if (active.moved) commit(finalWidth);
    // Always write the committed width back: if state didn't change React won't
    // re-render, and clearing the inline style would drop the panel's width.
    if (panel.current) panel.current.style.width = `${finalWidth}px`;
  }, [commit]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary || drag.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: width, live: width, moved: false };
    document.documentElement.classList.add('ax-dock-resizing');
    setDragging(true);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const movement = event.clientX - active.startX;
    if (!active.moved && Math.abs(movement) < 2) return;
    active.moved = true;
    active.live = latest.current.clamp(active.startWidth + movement);
    if (frame.current === null) frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const current = drag.current;
      if (current && panel.current) panel.current.style.width = `${current.live}px`;
    });
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    finishDrag(event.pointerId);
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    let next: number | null = null;
    if (event.key === 'ArrowLeft') next = width - 16;
    else if (event.key === 'ArrowRight') next = width + 16;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = limit;
    else if (event.key === 'Enter') next = defaultWidth;
    if (next === null) return;
    event.preventDefault();
    commit(next);
  };

  return <>
    <div ref={panel} className={`ax-resizable-dock${dragging ? ' is-resizing' : ''}${className ? ` ${className}` : ''}`}
      style={{ ...style, width: `${width}px` }} data-dock-width={width}>
      {children}
    </div>
    <div className="ax-dock-resizer" role="separator" aria-orientation="vertical" aria-label={label}
      aria-valuemin={0} aria-valuemax={limit} aria-valuenow={width} tabIndex={0}
      data-dragging={dragging || undefined} title={hint || label}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
      onPointerCancel={event => finishDrag(event.pointerId)}
      onLostPointerCapture={event => finishDrag(event.pointerId)}
      onDoubleClick={() => commit(defaultWidth)}
      onKeyDown={onKeyDown} />
  </>;
}

export default ResizableDock;