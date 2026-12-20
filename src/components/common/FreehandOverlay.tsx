import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { Check, Eraser, Highlighter, PenLine, Redo2, Trash2, Undo2 } from 'lucide-react';
import { useLanguage } from './useLanguage';
import './freehand.css';

type InkTool = 'pen' | 'highlighter';
type Tool = InkTool | 'eraser';

interface Stroke {
  id: string;
  tool: InkTool;
  color: string;
  size: number;
  /** Normalized 0-1 coordinates relative to the overlay canvas, so ink scales with the window. */
  points: [number, number][];
}

interface FreehandOverlayProps {
  active: boolean;
  scopeKey: string;
  onClose: () => void;
}

const STORAGE_PREFIX = 'note.freehand.v1.';
const COLOR_SWATCHES = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#111827', '#ffffff'];
const SIZE_OPTIONS = [2.5, 4.5, 8];
const MAX_STROKES = 2500;

function loadStrokes(scopeKey: string): Stroke[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + scopeKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap(item => {
      if (!item || typeof item !== 'object') return [];
      const value = item as Partial<Stroke>;
      if ((value.tool !== 'pen' && value.tool !== 'highlighter') || typeof value.color !== 'string') return [];
      if (!Array.isArray(value.points) || value.points.length === 0) return [];
      const points = value.points.filter((point): point is [number, number] =>
        Array.isArray(point) && point.length === 2 && Number.isFinite(point[0]) && Number.isFinite(point[1]));
      if (!points.length) return [];
      return [{
        id: typeof value.id === 'string' ? value.id : `s-${Math.random().toString(36).slice(2)}`,
        tool: value.tool,
        color: value.color,
        size: typeof value.size === 'number' && Number.isFinite(value.size) ? Math.max(0.5, Math.min(40, value.size)) : 4.5,
        points,
      }];
    });
  } catch { return []; }
}

function saveStrokes(scopeKey: string, strokes: Stroke[]): void {
  try {
    if (strokes.length === 0) window.localStorage.removeItem(STORAGE_PREFIX + scopeKey);
    else window.localStorage.setItem(STORAGE_PREFIX + scopeKey, JSON.stringify(strokes));
  } catch { /* storage unavailable */ }
}

function cloneStrokes(strokes: Stroke[]): Stroke[] {
  return strokes.map(stroke => ({ ...stroke, points: stroke.points.map(point => [point[0], point[1]] as [number, number]) }));
}

/** Floating pen / highlighter / eraser layer available on every workspace section. */
export function FreehandOverlay({ active, scopeKey, onClose }: FreehandOverlayProps) {
  const t = useLanguage();
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState('#ef4444');
  const [size, setSize] = useState(SIZE_OPTIONS[1]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const layerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const undoStackRef = useRef<Stroke[][]>([]);
  const redoStackRef = useRef<Stroke[][]>([]);
  const scopeKeyRef = useRef(scopeKey);
  const draftRef = useRef<Stroke | null>(null);
  const pointerRef = useRef<{ id: number; mode: 'draw' | 'erase'; snapshot: Stroke[]; changed: boolean } | null>(null);
  const sizeRef = useRef({ w: 0, h: 0 });
  const lastInkToolRef = useRef<InkTool>('pen');

  scopeKeyRef.current = scopeKey;
  if (tool !== 'eraser') lastInkToolRef.current = tool;

  const syncHistoryFlags = useCallback(() => {
    setCanUndo(undoStackRef.current.length > 0);
    setCanRedo(redoStackRef.current.length > 0);
  }, []);

  const paintStroke = useCallback((ctx: CanvasRenderingContext2D, stroke: Stroke) => {
    const { w, h } = sizeRef.current;
    if (!w || !h || !stroke.points.length) return;
    const width = stroke.size * (stroke.tool === 'highlighter' ? 3.2 : 1);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = width;
    ctx.globalAlpha = stroke.tool === 'highlighter' ? 0.32 : 1;
    if (stroke.points.length === 1) {
      const [x, y] = stroke.points[0];
      ctx.beginPath();
      ctx.arc(x * w, y * h, width / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(stroke.points[0][0] * w, stroke.points[0][1] * h);
      for (let i = 1; i < stroke.points.length; i += 1) ctx.lineTo(stroke.points[i][0] * w, stroke.points[i][1] * h);
      ctx.stroke();
    }
    ctx.restore();
  }, []);

  const repaint = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const stroke of strokesRef.current) paintStroke(ctx, stroke);
    ctx.restore();
  }, [paintStroke]);

  const resizeCanvas = useCallback(() => {
    const layer = layerRef.current;
    const canvas = canvasRef.current;
    if (!layer || !canvas) return;
    const w = Math.max(1, Math.floor(layer.clientWidth));
    const h = Math.max(1, Math.floor(layer.clientHeight));
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    sizeRef.current = { w, h };
    const pixelW = Math.round(w * dpr);
    const pixelH = Math.round(h * dpr);
    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW;
      canvas.height = pixelH;
    }
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    repaint();
  }, [repaint]);

  // Load the strokes belonging to the current section/entity and reset transient history.
  useEffect(() => {
    if (!active) return;
    scopeKeyRef.current = scopeKey;
    const loaded = loadStrokes(scopeKey);
    strokesRef.current = loaded;
    undoStackRef.current = [];
    redoStackRef.current = [];
    draftRef.current = null;
    pointerRef.current = null;
    syncHistoryFlags();
    resizeCanvas();
    // ResizeObserver fires once mounted; also repaint on the next frame for late layout shifts.
    const raf = requestAnimationFrame(resizeCanvas);
    return () => cancelAnimationFrame(raf);
  }, [active, scopeKey, resizeCanvas, syncHistoryFlags]);

  useEffect(() => {
    if (!active) return;
    const layer = layerRef.current;
    if (!layer) return;
    resizeCanvas();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', resizeCanvas);
      return () => window.removeEventListener('resize', resizeCanvas);
    }
    const observer = new ResizeObserver(resizeCanvas);
    observer.observe(layer);
    return () => observer.disconnect();
  }, [active, resizeCanvas]);

  const persist = useCallback((next: Stroke[]) => {
    strokesRef.current = next;
    saveStrokes(scopeKeyRef.current, next);
  }, []);

  const commitStrokes = useCallback((next: Stroke[], snapshot?: Stroke[]) => {
    const previous = snapshot ?? cloneStrokes(strokesRef.current);
    undoStackRef.current.push(previous);
    if (undoStackRef.current.length > 80) undoStackRef.current.shift();
    redoStackRef.current = [];
    persist(next);
    syncHistoryFlags();
  }, [persist, syncHistoryFlags]);

  const undo = useCallback(() => {
    if (pointerRef.current) return;
    const previous = undoStackRef.current.pop();
    if (!previous) return;
    redoStackRef.current.push(cloneStrokes(strokesRef.current));
    persist(previous);
    syncHistoryFlags();
    repaint();
  }, [persist, repaint, syncHistoryFlags]);

  const redo = useCallback(() => {
    if (pointerRef.current) return;
    const next = redoStackRef.current.pop();
    if (!next) return;
    undoStackRef.current.push(cloneStrokes(strokesRef.current));
    persist(next);
    syncHistoryFlags();
    repaint();
  }, [persist, repaint, syncHistoryFlags]);

  const clearAll = useCallback(() => {
    if (!strokesRef.current.length || pointerRef.current) return;
    commitStrokes([]);
    repaint();
  }, [commitStrokes, repaint]);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        event.stopPropagation();
        if (event.shiftKey) redo();
        else undo();
      } else if (key === 'y') {
        event.preventDefault();
        event.stopPropagation();
        redo();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [active, onClose, undo, redo]);

  const eventToNormalized = (event: ReactPointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = event.currentTarget.getBoundingClientRect();
    return [
      Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width))),
      Math.max(0, Math.min(1, (event.clientY - rect.top) / Math.max(1, rect.height))),
    ];
  };
  const eventToPixel = (event: ReactPointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = event.currentTarget.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  };

  const eraseAt = (px: number, py: number) => {
    const { w, h } = sizeRef.current;
    if (!w || !h) return false;
    const current = pointerRef.current;
    const radius = Math.max(14, size * 2.4);
    const source = strokesRef.current;
    const next = source.filter(stroke => {
      const strokeWidth = stroke.size * (stroke.tool === 'highlighter' ? 3.2 : 1);
      const hitRadius = radius + strokeWidth / 2;
      const pts = stroke.points.map(([x, y]) => [x * w, y * h] as [number, number]);
      if (pts.length === 1) return Math.hypot(pts[0][0] - px, pts[0][1] - py) > hitRadius;
      for (let i = 1; i < pts.length; i += 1) {
        const [ax, ay] = pts[i - 1];
        const [bx, by] = pts[i];
        const dx = bx - ax, dy = by - ay;
        const lengthSq = dx * dx + dy * dy;
        const t = lengthSq ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq)) : 0;
        const cx = ax + dx * t, cy = ay + dy * t;
        if (Math.hypot(px - cx, py - cy) <= hitRadius) return false;
      }
      return true;
    });
    if (next.length !== source.length) {
      if (current) current.changed = true;
      strokesRef.current = next;
      repaint();
      return true;
    }
    return false;
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 || pointerRef.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const snapshot = cloneStrokes(strokesRef.current);
    if (tool === 'eraser') {
      pointerRef.current = { id: event.pointerId, mode: 'erase', snapshot, changed: false };
      const [px, py] = eventToPixel(event);
      eraseAt(px, py);
      return;
    }
    const point = eventToNormalized(event);
    const draft: Stroke = { id: `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, tool, color, size, points: [point] };
    draftRef.current = draft;
    pointerRef.current = { id: event.pointerId, mode: 'draw', snapshot, changed: false };
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) paintStroke(ctx, draft);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const current = pointerRef.current;
    if (!current || current.id !== event.pointerId) return;
    if (current.mode === 'erase') {
      const [px, py] = eventToPixel(event);
      eraseAt(px, py);
      return;
    }
    const draft = draftRef.current;
    if (!draft) return;
    const point = eventToNormalized(event);
    const last = draft.points[draft.points.length - 1];
    const { w, h } = sizeRef.current;
    if (Math.hypot((point[0] - last[0]) * w, (point[1] - last[1]) * h) < 1.5) return;
    draft.points.push(point);
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const width = draft.size * (draft.tool === 'highlighter' ? 3.2 : 1);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = draft.color;
    ctx.lineWidth = width;
    ctx.globalAlpha = draft.tool === 'highlighter' ? 0.32 : 1;
    ctx.beginPath();
    ctx.moveTo(last[0] * w, last[1] * h);
    ctx.lineTo(point[0] * w, point[1] * h);
    ctx.stroke();
    ctx.restore();
  };

  const finishPointer = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const current = pointerRef.current;
    if (!current || current.id !== event.pointerId) return;
    // Clear first so a re-entrant lostpointercapture from releasePointerCapture is ignored.
    pointerRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (current.mode === 'draw') {
      const draft = draftRef.current;
      draftRef.current = null;
      if (draft) {
        const next = [...strokesRef.current, draft];
        commitStrokes(next.slice(-MAX_STROKES), current.snapshot);
        repaint();
      }
      return;
    }
    const next = strokesRef.current;
    if (current.changed) {
      commitStrokes(next, current.snapshot);
      repaint();
    }
  };

  // A cancelled pointer (OS gesture, touch interruption) must not leave a partial stroke behind.
  const cancelPointer = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const current = pointerRef.current;
    if (!current || current.id !== event.pointerId) return;
    pointerRef.current = null;
    draftRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (current.mode === 'erase') strokesRef.current = current.snapshot;
    repaint();
  };

  if (!active) return null;

  return <div ref={layerRef} className="ax-freehand-layer" data-tool={tool}>
    <canvas ref={canvasRef} className="ax-freehand-canvas"
      aria-label={t('自由书写画布', 'Freehand canvas')}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={finishPointer}
      onPointerCancel={cancelPointer} onLostPointerCapture={finishPointer} />
    <div className="ax-freehand-palette" role="toolbar" aria-label={t('自由画笔工具栏', 'Freehand pen toolbar')}>
      <div className="fh-tools" role="group" aria-label={t('画笔工具', 'Pen tools')}>
        <button type="button" className={tool === 'pen' ? 'is-active' : ''} aria-pressed={tool === 'pen'}
          title={t('画笔（自由书写）', 'Pen (freehand)')} onClick={() => setTool('pen')}><PenLine size={15} /><span>{t('画笔', 'Pen')}</span></button>
        <button type="button" className={tool === 'highlighter' ? 'is-active' : ''} aria-pressed={tool === 'highlighter'}
          title={t('荧光笔（半透明高亮）', 'Highlighter (translucent)')} onClick={() => setTool('highlighter')}><Highlighter size={15} /><span>{t('荧光笔', 'Highlighter')}</span></button>
        <button type="button" className={tool === 'eraser' ? 'is-active' : ''} aria-pressed={tool === 'eraser'}
          title={t('橡皮擦（滑过即可擦除笔画）', 'Eraser (swipe to erase strokes)')} onClick={() => setTool('eraser')}><Eraser size={15} /><span>{t('橡皮擦', 'Eraser')}</span></button>
      </div>
      <span className="fh-divider" aria-hidden="true" />
      <div className={`fh-colors${tool === 'eraser' ? ' is-muted' : ''}`} role="group" aria-label={t('画笔颜色', 'Pen colors')}>
        {COLOR_SWATCHES.map(value => (
          <button key={value} type="button" className={'fh-swatch' + (color.toLowerCase() === value ? ' is-active' : '')}
            style={{ '--fh-swatch': value } as CSSProperties} title={`${t('颜色', 'Color')} ${value}`} aria-label={`${t('颜色', 'Color')} ${value}`}
            aria-pressed={color.toLowerCase() === value}
            onClick={() => { setColor(value); if (tool === 'eraser') setTool(lastInkToolRef.current); }} />
        ))}
        <label className="fh-swatch fh-swatch-custom" title={t('自定义颜色', 'Custom color')}>
          <input type="color" value={color} aria-label={t('自定义画笔颜色', 'Custom pen color')}
            onChange={event => { setColor(event.target.value); if (tool === 'eraser') setTool(lastInkToolRef.current); }} />
        </label>
      </div>
      <span className="fh-divider" aria-hidden="true" />
      <div className="fh-sizes" role="group" aria-label={t('画笔粗细', 'Pen thickness')}>
        {SIZE_OPTIONS.map(value => (
          <button key={value} type="button" className={size === value ? 'is-active' : ''} aria-pressed={size === value}
            title={`${t('粗细', 'Size')} ${value}px`} onClick={() => setSize(value)}>
            <i style={{ width: Math.max(4, value * 1.6), height: Math.max(4, value * 1.6) }} />
          </button>
        ))}
      </div>
      <span className="fh-divider" aria-hidden="true" />
      <div className="fh-actions" role="group" aria-label={t('编辑操作', 'Editing actions')}>
        <button type="button" title={t('撤销 (Ctrl+Z)', 'Undo (Ctrl+Z)')} aria-label={t('撤销', 'Undo')} disabled={!canUndo} onClick={undo}><Undo2 size={15} /></button>
        <button type="button" title={t('重做 (Ctrl+Shift+Z)', 'Redo (Ctrl+Shift+Z)')} aria-label={t('重做', 'Redo')} disabled={!canRedo} onClick={redo}><Redo2 size={15} /></button>
        <button type="button" title={t('清空当前界面的全部笔迹', 'Clear all strokes on this view')} aria-label={t('清空笔迹', 'Clear strokes')} onClick={clearAll}><Trash2 size={15} /></button>
      </div>
      <button type="button" className="fh-exit" title={t('完成并退出画笔模式 (Esc)', 'Finish and leave pen mode (Esc)')} onClick={onClose}>
        <Check size={15} /><span>{t('完成', 'Done')}</span>
      </button>
    </div>
  </div>;
}

export default FreehandOverlay;