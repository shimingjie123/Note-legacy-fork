import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import './common.css';

const HANDLE_SIZE = 9;

function readStoredWidth(key: string): number | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw !== null && raw.trim() !== '') {
      const value = Number(raw);
      if (Number.isFinite(value)) return Math.round(value);
    }
  } catch { /* storage unavailable */ }
  return null;
}

function writeStoredWidth(key: string, width: number | null): void {
  try {
    if (width === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, String(Math.round(width)));
  } catch { /* storage unavailable */ }
}

export interface ResizableSplitPaneProps {
  /** localStorage key used to remember the committed width. */
  storageKey: string;
  /** First-pane share used until the user drags the divider (0–1). */
  defaultRatio?: number;
  /** Minimum width of the first (left) pane in px. */
  minFirst?: number;
  /** Minimum width of the second (right) pane in px. */
  minSecond?: number;
  className?: string;
  firstClassName?: string;
  secondClassName?: string;
  /** Accessible label for the drag separator. */
  label: string;
  hint?: string;
  first: ReactNode;
  second: ReactNode;
}

/**
 * WPS / Feishu style split workspace: two panes with a draggable vertical divider.
 * Pointer motion stays local (rAF-throttled state) and the width is persisted only
 * when the drag, keyboard step or double-click finishes. Double-click resets to the
 * default ratio; ArrowLeft / ArrowRight nudge by 16px; Home / End jump to the limits.
 */
export function ResizableSplitPane({
  storageKey, defaultRatio = 0.46, minFirst = 240, minSecond = 260,
  className, firstClassName, secondClassName, label, hint, first, second,
}: ResizableSplitPaneProps) {
  const [saved, setSaved] = useState<number | null>(() => readStoredWidth(storageKey));
  const [live, setLive] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [containerWidth, setContainerWidth] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const firstRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; startX: number; startWidth: number; live: number } | null>(null);
  const frame = useRef<number | null>(null);
  const latest = useRef({ minFirst, minSecond, containerWidth });
  latest.current = { minFirst, minSecond, containerWidth };

  // Re-read when the consumer switches between studio documents with different keys.
  useEffect(() => {
    if (!drag.current) setSaved(readStoredWidth(storageKey));
  }, [storageKey]);

  const clamp = useCallback((value: number, available = latest.current.containerWidth) => {
    const { minFirst: minA, minSecond: minB } = latest.current;
    if (available <= 0) return Math.round(Math.max(minA, value));
    const maximum = Math.max(minA, Math.round(available - minB - HANDLE_SIZE));
    return Math.round(Math.min(maximum, Math.max(minA, value)));
  }, []);

  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const measure = () => {
      const width = element.clientWidth;
      if (width > 0) setContainerWidth(previous => (previous === width ? previous : width));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    document.documentElement.classList.remove('ax-dock-resizing');
  }, []);

  const commit = useCallback((value: number | null) => {
    const next = value === null ? null : clamp(value);
    setLive(null);
    setSaved(next);
    writeStoredWidth(storageKey, next);
  }, [clamp, storageKey]);

  const currentWidth = (): number => {
    if (live !== null) return live;
    if (saved !== null) return clamp(saved);
    const fallback = containerWidth > 0 ? Math.round(containerWidth * defaultRatio) : 480;
    return clamp(fallback);
  };

  const finishDrag = (pointerId: number) => {
    const active = drag.current;
    if (!active || active.pointerId !== pointerId) return;
    drag.current = null;
    if (frame.current !== null) { cancelAnimationFrame(frame.current); frame.current = null; }
    document.documentElement.classList.remove('ax-dock-resizing');
    setDragging(false);
    commit(clamp(active.live));
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary || drag.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const measured = firstRef.current?.getBoundingClientRect().width ?? currentWidth();
    const startWidth = clamp(measured);
    drag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth, live: startWidth };
    document.documentElement.classList.add('ax-dock-resizing');
    setDragging(true);
    setLive(startWidth);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const total = latest.current.containerWidth;
    const maximum = Math.max(latest.current.minFirst, Math.round(total - latest.current.minSecond - HANDLE_SIZE));
    active.live = Math.round(Math.min(maximum, Math.max(latest.current.minFirst, active.startWidth + event.clientX - active.startX)));
    if (frame.current === null) frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const current = drag.current;
      if (current) setLive(current.live);
    });
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    finishDrag(event.pointerId);
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const width = currentWidth();
    const maximum = Math.max(minFirst, Math.round(containerWidth - minSecond - HANDLE_SIZE));
    let next: number | null = null;
    if (event.key === 'ArrowLeft') next = width - 16;
    else if (event.key === 'ArrowRight') next = width + 16;
    else if (event.key === 'Home') next = minFirst;
    else if (event.key === 'End') next = maximum;
    else if (event.key === 'Enter') { commit(null); event.preventDefault(); return; }
    if (next === null) return;
    event.preventDefault();
    commit(next);
  };

  const effectiveWidth = live !== null ? clamp(live) : saved !== null ? clamp(saved) : null;
  const firstStyle: CSSProperties = effectiveWidth !== null
    ? { flexBasis: `${effectiveWidth}px` }
    : { flexBasis: `${Math.round(defaultRatio * 1000) / 10}%` };
  const maximum = Math.max(minFirst, Math.round(containerWidth - minSecond - HANDLE_SIZE));

  return <div ref={containerRef} className={'ax-split-container' + (className ? ` ${className}` : '')}>
    <div ref={firstRef} className={'ax-split-pane is-first' + (firstClassName ? ` ${firstClassName}` : '')} style={firstStyle}>{first}</div>
    <div className={'ax-split-handle' + (dragging ? ' is-dragging' : '')} role="separator" aria-orientation="vertical"
      aria-label={label} aria-valuemin={minFirst} aria-valuemax={maximum} aria-valuenow={effectiveWidth ?? undefined}
      tabIndex={0} title={hint || label} data-dragging={dragging || undefined}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
      onPointerCancel={event => finishDrag(event.pointerId)}
      onLostPointerCapture={event => finishDrag(event.pointerId)}
      onDoubleClick={() => commit(null)} onKeyDown={onKeyDown} />
    <div className={'ax-split-pane is-second' + (secondClassName ? ` ${secondClassName}` : '')}>{second}</div>
  </div>;
}

export default ResizableSplitPane;