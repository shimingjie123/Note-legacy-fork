import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { getTopicImage, isDescendantTopic, walkTopics } from './mindmapTypes';
import type {
  MindLayoutEdge, MindLayoutNode, MindSheet, MindSheetLayout, MindTopic,
} from './mindmapTypes';
import type { Point } from './types';

export interface MindMapCanvasHandle {
  fit: () => void;
  zoomBy: (factor: number) => void;
  resetZoom: () => void;
  centerOnTopic: (topicId: string) => void;
  focusCanvas: () => void;
  commitEdit: () => void;
}

export interface MindMapCanvasProps {
  sheet: MindSheet;
  layout: MindSheetLayout | null;
  selectedTopicId: string | null;
  selectedTopicIds?: readonly string[];
  editingTopicId: string | null;
  editingInitialText?: string | null;
  noteTitlesByTopicId: ReadonlyMap<string, { label: string; isDetached: boolean; isRedacted?: boolean }>;
  linkingFromId: string | null;
  onSelectTopic: (topicId: string | null) => void;
  onStartEdit: (topicId: string, initialChar?: string) => void;
  onCommitEdit: (topicId: string, title: string) => void;
  onCancelEdit: () => void;
  onAddChild: (parentId: string) => void;
  onAddSibling: (targetId: string, before?: boolean) => void;
  onDeleteTopic: (topicId: string) => void;
  onDeleteTopics?: (topicIds: string[]) => void;
  onToggleCollapse: (topicId: string) => void;
  onReparent: (sourceId: string, targetId: string, placement: 'child' | 'before' | 'after') => void;
  onOpenNoteForTopic: (topicId: string) => void;
  onOpenLinkForTopic?: (topicId: string) => void;
  onContextMenuTopic: (topicId: string, point: Point) => void;
  onCompleteLink?: (sourceId: string, targetId: string) => void;
  onCancelLink?: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onZoomChange?: (zoom: number) => void;
}

interface Camera { x: number; y: number; zoom: number }
interface DropCue { targetId: string; placement: 'child' | 'before' | 'after'; node: MindLayoutNode }

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 3.0;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

function isDarkColor(hex: string | undefined): boolean {
  if (!hex || !hex.startsWith('#') || hex.length < 7) return false;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 110;
}

function pillBadgeRect(node: MindLayoutNode) {
  const size = 20;
  return {
    x: node.x + node.width - size * 0.55,
    y: node.y - size * 0.35,
    width: size,
    height: size,
  };
}

function linkBadgeRect(node: MindLayoutNode) {
  const size = 20;
  return {
    x: node.x + node.width - size * 0.55,
    y: node.y + node.height - size * 0.65,
    width: size,
    height: size,
  };
}

function collapsePillRect(node: MindLayoutNode) {
  const r = 10;
  const cx = node.side < 0 ? node.x - r - 3 : node.x + node.width + r + 3;
  const cy = node.y + node.height / 2;
  return { cx, cy, r, x: cx - r, y: cy - r, width: r * 2, height: r * 2 };
}

function quickAddRect(node: MindLayoutNode) {
  const r = 9.5;
  const offset = node.childCount > 0 ? 36 : 15;
  const cx = node.side < 0 ? node.x - offset : node.x + node.width + offset;
  const cy = node.y + node.height / 2;
  return { cx, cy, r, x: cx - r, y: cy - r, width: r * 2, height: r * 2 };
}

function hitRect(px: number, py: number, r: { x: number; y: number; width: number; height: number }, pad = 0) {
  return px >= r.x - pad && px <= r.x + r.width + pad && py >= r.y - pad && py <= r.y + r.height + pad;
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawTopicShape(ctx: CanvasRenderingContext2D, node: MindLayoutNode, x: number, y: number) {
  const { width: w, height: h, shape } = node;
  if (shape === 'underline') {
    ctx.beginPath();
    ctx.moveTo(x, y + h - 1);
    ctx.lineTo(x + w, y + h - 1);
    return 'strokeOnly' as const;
  }
  if (shape === 'none') return 'none' as const;
  if (shape === 'pill') {
    drawRoundedRect(ctx, x, y, w, h, h / 2);
  } else if (shape === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else if (shape === 'diamond') {
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(x + w / 2, y + h);
    ctx.lineTo(x, y + h / 2);
    ctx.closePath();
  } else if (shape === 'hexagon') {
    const cut = Math.min(14, w * 0.16);
    ctx.beginPath();
    ctx.moveTo(x + cut, y);
    ctx.lineTo(x + w - cut, y);
    ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(x + w - cut, y + h);
    ctx.lineTo(x + cut, y + h);
    ctx.lineTo(x, y + h / 2);
    ctx.closePath();
  } else if (shape === 'rect' || shape === 'rectangle' || shape === 'square') {
    drawRoundedRect(ctx, x, y, w, h, 4);
  } else {
    drawRoundedRect(ctx, x, y, w, h, node.depth === 0 ? 12 : 9);
  }
  return 'fillAndStroke' as const;
}

function dashPattern(dash?: string): number[] {
  switch (dash) {
    case 'dash':
    case 'dashed': return [6, 4];
    case 'dot':
    case 'dotted': return [2, 4];
    case 'dashdot': return [9, 4, 2, 4];
    case 'longdash': return [14, 5];
    case 'dense': return [3, 3];
    default: return [];
  }
}

function drawEdge(ctx: CanvasRenderingContext2D, edge: MindLayoutEdge, lineStyle = 'bezier') {
  const pts = edge.points;
  if (!pts || pts.length < 2) return;
  const shape = lineStyle || 'bezier';
  const dash = dashPattern(edge.dash);
  ctx.save();
  ctx.strokeStyle = edge.color || '#8c7a5b';
  ctx.fillStyle = edge.color || '#8c7a5b';
  ctx.lineWidth = Math.max(1.2, edge.width || 1.8);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (dash.length) ctx.setLineDash(dash);

  if (edge.tapered && pts.length === 4 && shape === 'bezier' && dash.length === 0) {
    // Smooth tapered filled bezier polygon (organic branch feel)
    const [p0, c1, c2, p3] = pts;
    const steps = 16;
    const upper: Point[] = [];
    const lower: Point[] = [];
    const baseHalf = Math.max(2.6, (edge.width || 2) * 1.45);
    const tipHalf = 0.8;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const mt = 1 - t;
      const bx = mt ** 3 * p0.x + 3 * mt ** 2 * t * c1.x + 3 * mt * t ** 2 * c2.x + t ** 3 * p3.x;
      const by = mt ** 3 * p0.y + 3 * mt ** 2 * t * c1.y + 3 * mt * t ** 2 * c2.y + t ** 3 * p3.y;
      const tx = 3 * mt ** 2 * (c1.x - p0.x) + 6 * mt * t * (c2.x - c1.x) + 3 * t ** 2 * (p3.x - c2.x);
      const ty = 3 * mt ** 2 * (c1.y - p0.y) + 6 * mt * t * (c2.y - c1.y) + 3 * t ** 2 * (p3.y - c2.y);
      const len = Math.hypot(tx, ty) || 1;
      const nx = -ty / len;
      const ny = tx / len;
      const hw = baseHalf * (1 - t) + tipHalf * t;
      upper.push({ x: bx + nx * hw, y: by + ny * hw });
      lower.push({ x: bx - nx * hw, y: by - ny * hw });
    }
    ctx.beginPath();
    ctx.moveTo(upper[0].x, upper[0].y);
    for (let i = 1; i < upper.length; i += 1) ctx.lineTo(upper[i].x, upper[i].y);
    for (let i = lower.length - 1; i >= 0; i -= 1) ctx.lineTo(lower[i].x, lower[i].y);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    return;
  }

  const first = pts[0];
  const last = pts[pts.length - 1];
  if (shape === 'straight') {
    ctx.beginPath();
    ctx.moveTo(first.x, first.y);
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (shape === 'elbow' || shape === 'roundedElbow') {
    const midX = (first.x + last.x) / 2;
    const raw: Point[] = pts.length === 4
      ? [first, { x: midX, y: first.y }, { x: midX, y: last.y }, last]
      : pts;
    const corners = raw.filter((point, index) => index === 0 || Math.hypot(point.x - raw[index - 1].x, point.y - raw[index - 1].y) > 0.5);
    if (corners.length < 2) corners.push(last);
    ctx.beginPath();
    ctx.moveTo(corners[0].x, corners[0].y);
    if (shape === 'roundedElbow') {
      for (let i = 1; i < corners.length - 1; i += 1) {
        const prev = corners[i - 1], corner = corners[i], next = corners[i + 1];
        const radius = Math.min(12, Math.hypot(corner.x - prev.x, corner.y - prev.y) / 2, Math.hypot(next.x - corner.x, next.y - corner.y) / 2);
        ctx.arcTo(corner.x, corner.y, next.x, next.y, Math.max(1, radius));
      }
    } else {
      for (let i = 1; i < corners.length - 1; i += 1) ctx.lineTo(corners[i].x, corners[i].y);
    }
    ctx.lineTo(corners[corners.length - 1].x, corners[corners.length - 1].y);
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (shape === 'wave') {
    const dx = last.x - first.x, dy = last.y - first.y;
    const length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length, ny = dx / length;
    const cycles = length > 180 ? 4 : 3;
    const amp = Math.min(7, Math.max(3, length * 0.07));
    const steps = 36;
    ctx.beginPath();
    ctx.moveTo(first.x, first.y);
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const offset = Math.sin(t * Math.PI * 2 * cycles) * amp * Math.sin(Math.PI * t);
      ctx.lineTo(first.x + dx * t + nx * offset, first.y + dy * t + ny * offset);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  // Keep each skeleton's native geometry for its own connector kind (org chart /
  // logic chart elbows, timeline and matrix frames stay polyline); only cubic branch
  // edges draw as a smooth curve when the sheet uses the default "bezier" style.
  if (pts.length === 4 && (edge.kind === 'bezier' || edge.kind === 'brace')) {
    ctx.bezierCurveTo(pts[1].x, pts[1].y, pts[2].x, pts[2].y, pts[3].x, pts[3].y);
  } else {
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.stroke();
  ctx.restore();
}

export const MindMapCanvas = forwardRef<MindMapCanvasHandle, MindMapCanvasProps>(function MindMapCanvas({
  sheet, layout, selectedTopicId, selectedTopicIds, editingTopicId, editingInitialText, noteTitlesByTopicId, linkingFromId,
  onSelectTopic, onStartEdit, onCommitEdit, onCancelEdit,
  onAddChild, onAddSibling, onDeleteTopic, onDeleteTopics, onToggleCollapse, onReparent,
  onOpenNoteForTopic, onOpenLinkForTopic, onContextMenuTopic, onCompleteLink, onCancelLink, onUndo, onRedo, onZoomChange,
}, ref) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const cameraRef = useRef<Camera>(camera);
  cameraRef.current = camera;
  const [viewport, setViewport] = useState({ width: 900, height: 600 });
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [imageTick, setImageTick] = useState(0);
  const imageCacheRef = useRef(new Map<string, { state: 'loading' | 'ready' | 'error'; image?: HTMLImageElement }>());
  const lastFittedRef = useRef<{ sheetId: string; skeleton: string; viewportW: number; viewportH: number } | null>(null);
  const [dragState, setDragState] = useState<{
    sourceId: string;
    startScreen: Point;
    currentWorld: Point;
    active: boolean;
    dropCue: DropCue | null;
  } | null>(null);
  const panState = useRef<{ start: Point; origin: Camera } | null>(null);
  const animPositions = useRef(new Map<string, { x: number; y: number }>());

  const nodesById = useMemo(() => {
    const map = new Map<string, MindLayoutNode>();
    for (const node of layout?.nodes ?? []) map.set(node.id, node);
    return map;
  }, [layout]);

  const topicsById = useMemo(() => {
    const map = new Map<string, MindTopic>();
    if (sheet.root) walkTopics(sheet.root, t => map.set(t.id, t));
    return map;
  }, [sheet]);
  const selectedIdSet = useMemo(() => new Set(selectedTopicIds && selectedTopicIds.length ? selectedTopicIds : selectedTopicId ? [selectedTopicId] : []), [selectedTopicIds, selectedTopicId]);
  const branchLineStyle = sheet.options?.branchLineStyle || 'bezier';
  const topicsByIdRef = useRef(topicsById);
  topicsByIdRef.current = topicsById;
  const lastAnimatedLayoutRef = useRef<MindSheetLayout | null>(null);
  const dotPatternCacheRef = useRef<{ key: string; pattern: CanvasPattern } | null>(null);

  const fit = useCallback(() => {
    if (!layout) return;
    const vw = hostRef.current?.clientWidth || viewport.width;
    const vh = hostRef.current?.clientHeight || viewport.height;
    if (!vw || !vh) return;
    const minX = Number.isFinite(layout.boundsMinX) ? layout.boundsMinX : -120;
    const minY = Number.isFinite(layout.boundsMinY) ? layout.boundsMinY : -80;
    const maxX = Number.isFinite(layout.boundsMaxX) ? layout.boundsMaxX : 120;
    const maxY = Number.isFinite(layout.boundsMaxY) ? layout.boundsMaxY : 80;
    const padX = Math.min(64, Math.max(24, vw * 0.07));
    const padTop = Math.min(56, Math.max(24, vh * 0.08));
    const padBottom = Math.min(96, Math.max(68, vh * 0.14));
    const w = Math.max(120, maxX - minX);
    const h = Math.max(80, maxY - minY);
    const availW = Math.max(120, vw - padX * 2);
    const availH = Math.max(120, vh - padTop - padBottom);
    const zoom = clampZoom(Math.min(availW / w, availH / h, 1.12));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const centerY = padTop + availH / 2;
    const next: Camera = {
      x: vw / 2 - cx * zoom,
      y: centerY - cy * zoom,
      zoom,
    };
    setCamera(next);
  }, [layout, viewport.width, viewport.height]);

  const zoomBy = useCallback((factor: number, screenAnchor?: Point) => {
    setCamera(prev => {
      const nextZoom = clampZoom(prev.zoom * factor);
      const ax = screenAnchor?.x ?? viewport.width / 2;
      const ay = screenAnchor?.y ?? viewport.height / 2;
      const wx = (ax - prev.x) / prev.zoom;
      const wy = (ay - prev.y) / prev.zoom;
      return { x: ax - wx * nextZoom, y: ay - wy * nextZoom, zoom: nextZoom };
    });
  }, [viewport.width, viewport.height]);

  const resetZoom = useCallback(() => {
    setCamera(prev => {
      const ax = viewport.width / 2;
      const ay = viewport.height / 2;
      const wx = (ax - prev.x) / prev.zoom;
      const wy = (ay - prev.y) / prev.zoom;
      return { x: ax - wx, y: ay - wy, zoom: 1 };
    });
  }, [viewport.width, viewport.height]);

  useEffect(() => {
    onZoomChange?.(camera.zoom);
  }, [camera.zoom, onZoomChange]);

  const editingNode = editingTopicId ? nodesById.get(editingTopicId) : null;
  const focusedEditKeyRef = useRef<string | null>(null);
  const editEndedRef = useRef(false);
  const editStateRef = useRef({ editingTopicId, editingNode, editDraft, onCommitEdit });
  editStateRef.current = { editingTopicId, editingNode, editDraft, onCommitEdit };

  const commitActiveEdit = useCallback(() => {
    const { editingTopicId: activeId, editingNode: activeNode, editDraft: draft, onCommitEdit: commit } = editStateRef.current;
    if (!activeId || editEndedRef.current) return;
    editEndedRef.current = true;
    commit(activeId, draft.trim() || activeNode?.title || '');
  }, []);

  const centerOnTopic = useCallback((topicId: string) => {
    let target: MindLayoutNode | undefined;
    for (const node of layout?.nodes ?? []) if (node.id === topicId) { target = node; break; }
    if (!target) return;
    const vw = hostRef.current?.clientWidth || viewport.width;
    const vh = hostRef.current?.clientHeight || viewport.height;
    const cx = target.x + target.width / 2;
    const cy = target.y + target.height / 2;
    setCamera(prev => ({ ...prev, x: vw / 2 - cx * prev.zoom, y: vh / 2 - cy * prev.zoom }));
  }, [layout, viewport.width, viewport.height]);

  useImperativeHandle(ref, () => ({
    fit,
    zoomBy: (f: number) => zoomBy(f),
    resetZoom,
    centerOnTopic,
    focusCanvas: () => hostRef.current?.focus({ preventScroll: true }),
    commitEdit: commitActiveEdit,
  }), [fit, zoomBy, resetZoom, centerOnTopic, commitActiveEdit]);

  // Measure host viewport
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setViewport({ width: el.clientWidth, height: el.clientHeight });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Auto-fit when opening a sheet, when a newly computed skeleton layout lands, or when split-pane resizes the canvas
  useEffect(() => {
    if (!layout || !viewport.width || !viewport.height) return;
    // Ignore stale layouts belonging to a previously open MindMap sheet
    if (!layout.nodes.some(n => n.id === sheet.root.id)) return;
    const layoutSkeleton = layout.nodes[0]?.resolvedSkeleton ?? sheet.skeleton;
    const prev = lastFittedRef.current;
    const sheetChanged = !prev || prev.sheetId !== sheet.id;
    const skeletonChanged = Boolean(prev && prev.skeleton !== layoutSkeleton);
    const viewportChangedSignificantly = Boolean(
      prev && (Math.abs(prev.viewportW - viewport.width) > 80 || Math.abs(prev.viewportH - viewport.height) > 80),
    );
    if (sheetChanged || skeletonChanged || viewportChangedSignificantly) {
      fit();
      lastFittedRef.current = {
        sheetId: sheet.id,
        skeleton: layoutSkeleton,
        viewportW: viewport.width,
        viewportH: viewport.height,
      };
    }
  }, [layout, sheet.id, sheet.root.id, sheet.skeleton, fit, viewport.width, viewport.height]);

  // Sync inline editor text ONLY when editingTopicId activates (never wipe on background sheet refresh)
  useEffect(() => {
    if (!editingTopicId) {
      focusedEditKeyRef.current = null;
      editEndedRef.current = false;
      return;
    }
    editEndedRef.current = false;
    if (editingInitialText !== null && editingInitialText !== undefined) {
      setEditDraft(editingInitialText);
      return;
    }
    const topic = topicsByIdRef.current.get(editingTopicId);
    setEditDraft(topic?.title ?? '');
  }, [editingTopicId, editingInitialText]);

  // Focus & select inline editor strictly AFTER both the layout node has mounted AND React has flushed the initial draft into the textarea!
  useEffect(() => {
    if (!editingTopicId || !editingNode) return;
    const expectedDraft = editingInitialText !== null && editingInitialText !== undefined
      ? editingInitialText
      : (topicsByIdRef.current.get(editingTopicId)?.title ?? '');
    if (editDraft !== expectedDraft) return;
    const focusKey = `${editingTopicId}:${editingInitialText ?? ''}`;
    if (focusedEditKeyRef.current === focusKey) return;
    const el = editorRef.current;
    if (!el || el.value !== expectedDraft) return;
    focusedEditKeyRef.current = focusKey;
    el.focus();
    if (editingInitialText !== null && editingInitialText !== undefined) {
      el.setSelectionRange(el.value.length, el.value.length);
    } else {
      el.setSelectionRange(0, el.value.length);
    }
  }, [editingTopicId, editingInitialText, editingNode, editDraft]);

  // Global Escape cancels inline topic edit cleanly without firing onBlur commit
  useEffect(() => {
    if (!editingTopicId) return;
    const onWindowKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        event.stopPropagation();
        editEndedRef.current = true;
        onCancelEdit();
        hostRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onWindowKeyDown, true);
    return () => window.removeEventListener('keydown', onWindowKeyDown, true);
  }, [editingTopicId, onCancelEdit]);

  // Resize backing canvas buffer ONLY when viewport size changes (never on every pan/hover frame)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.max(1, Math.round(viewport.width * dpr));
    const targetH = Math.max(1, Math.round(viewport.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
  }, [viewport.width, viewport.height]);

  // Native non-passive wheel listener so canvas zoom/pan never triggers scroll warnings
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const onWheel = (event: globalThis.WheelEvent) => {
      if (event.target instanceof HTMLTextAreaElement) return;
      event.preventDefault();
      const unitScale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      const dx = event.deltaX * unitScale;
      const dy = event.deltaY * unitScale;
      const rect = el.getBoundingClientRect();
      const anchor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      if (event.ctrlKey || event.metaKey) {
        const clamped = Math.max(-0.5, Math.min(0.5, -dy * 0.008));
        const factor = Math.exp(clamped);
        zoomBy(factor, anchor);
      } else {
        setCamera(prev => ({ ...prev, x: prev.x - dx, y: prev.y - dy }));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomBy]);

  const screenToWorld = useCallback((clientX: number, clientY: number): Point => {
    const rect = hostRef.current?.getBoundingClientRect();
    const sx = clientX - (rect?.left ?? 0);
    const sy = clientY - (rect?.top ?? 0);
    const c = cameraRef.current;
    return { x: (sx - c.x) / c.zoom, y: (sy - c.y) / c.zoom };
  }, []);

  // Paint Canvas2D with smooth 220ms eased reflow
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !layout) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const layoutChanged = lastAnimatedLayoutRef.current !== layout;
    lastAnimatedLayoutRef.current = layout;

    const prevMap = new Map(animPositions.current);
    const startTime = performance.now();
    const duration = layoutChanged && prevMap.size > 0 ? 180 : 0;
    let rafId = 0;

    const renderFrame = (now: number) => {
      const rawT = duration > 0 ? Math.min(1, (now - startTime) / duration) : 1;
      const ease = 1 - (1 - rawT) ** 3;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Canvas background
      const paperBg = layout.canvasPalette?.paper || '#FAF8F4';
      const darkCanvas = isDarkColor(paperBg);
      ctx.fillStyle = paperBg;
      ctx.fillRect(0, 0, viewport.width, viewport.height);

      // Cached offscreen CanvasPattern dot grid (single fillRect instead of thousands of arc() calls)
      const gridStep = 24 * camera.zoom;
      if (gridStep >= 9) {
        const stepPx = Math.max(9, Math.round(gridStep));
        const dotColor = darkCanvas ? 'rgba(255,255,255,0.08)' : 'rgba(60,50,30,0.09)';
        const patKey = `${stepPx}:${dotColor}`;
        let cached = dotPatternCacheRef.current;
        if (!cached || cached.key !== patKey) {
          const tile = document.createElement('canvas');
          tile.width = stepPx;
          tile.height = stepPx;
          const tctx = tile.getContext('2d');
          if (tctx) {
            tctx.fillStyle = dotColor;
            tctx.beginPath();
            tctx.arc(1, 1, 1, 0, Math.PI * 2);
            tctx.fill();
            const pattern = ctx.createPattern(tile, 'repeat');
            if (pattern) {
              cached = { key: patKey, pattern };
              dotPatternCacheRef.current = cached;
            }
          }
        }
        if (cached) {
          const ox = ((camera.x % stepPx) + stepPx) % stepPx;
          const oy = ((camera.y % stepPx) + stepPx) % stepPx;
          ctx.save();
          ctx.translate(ox, oy);
          ctx.fillStyle = cached.pattern;
          ctx.fillRect(-stepPx, -stepPx, viewport.width + stepPx * 2, viewport.height + stepPx * 2);
          ctx.restore();
        }
      }

      ctx.translate(camera.x, camera.y);
      ctx.scale(camera.zoom, camera.zoom);

      // Compute interpolated positions
      const interp = new Map<string, { x: number; y: number }>();
      for (const node of layout.nodes) {
        const from = prevMap.get(node.id);
        const ix = from ? from.x + (node.x - from.x) * ease : node.x;
        const iy = from ? from.y + (node.y - from.y) * ease : node.y;
        interp.set(node.id, { x: ix, y: iy });
      }

      // 1. Boundaries
      for (const b of layout.boundaries ?? []) {
        ctx.save();
        drawRoundedRect(ctx, b.x, b.y, b.width, b.height, 12);
        ctx.fillStyle = b.fillColor || 'rgba(229,169,0,0.08)';
        ctx.fill();
        ctx.strokeStyle = b.borderColor || '#D99B00';
        ctx.lineWidth = b.borderWidth || 1.5;
        ctx.setLineDash(dashPattern(b.lineStyle));
        ctx.stroke();
        if (b.title) {
          ctx.setLineDash([]);
          ctx.font = '600 11px -apple-system, BlinkMacSystemFont, sans-serif';
          const tw = ctx.measureText(b.title).width + 14;
          drawRoundedRect(ctx, b.x + 10, b.y - 11, tw, 20, 6);
          ctx.fillStyle = b.borderColor || '#D99B00';
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.textBaseline = 'middle';
          ctx.fillText(b.title, b.x + 17, b.y - 1);
        }
        ctx.restore();
      }

      // 2. Edges
      for (const edge of layout.edges ?? []) {
        drawEdge(ctx, edge, branchLineStyle);
      }

      // 3. Summaries
      for (const sum of layout.summaries ?? []) {
        ctx.save();
        ctx.strokeStyle = sum.lineColor || '#B47B00';
        ctx.lineWidth = 2;
        const midY = (sum.braceY1 + sum.braceY2) / 2;
        ctx.beginPath();
        ctx.moveTo(sum.braceX - 6, sum.braceY1);
        ctx.quadraticCurveTo(sum.braceX, sum.braceY1, sum.braceX, sum.braceY1 + 8);
        ctx.lineTo(sum.braceX, midY - 6);
        ctx.quadraticCurveTo(sum.braceX, midY, sum.braceX + 7, midY);
        ctx.quadraticCurveTo(sum.braceX, midY, sum.braceX, midY + 6);
        ctx.lineTo(sum.braceX, sum.braceY2 - 8);
        ctx.quadraticCurveTo(sum.braceX, sum.braceY2, sum.braceX - 6, sum.braceY2);
        ctx.stroke();
        if (sum.title) {
          ctx.font = '600 12px -apple-system, BlinkMacSystemFont, sans-serif';
          ctx.fillStyle = sum.lineColor || '#855B00';
          ctx.textBaseline = 'middle';
          ctx.fillText(sum.title, sum.labelX, sum.labelY);
        }
        ctx.restore();
      }

      // 4. Relationships
      for (const rel of layout.relationships ?? []) {
        ctx.save();
        ctx.strokeStyle = rel.lineColor || '#B47B00';
        ctx.lineWidth = rel.lineWidth || 1.75;
        ctx.setLineDash(dashPattern(rel.lineStyle));
        ctx.beginPath();
        ctx.moveTo(rel.p0.x, rel.p0.y);
        ctx.bezierCurveTo(rel.c1.x, rel.c1.y, rel.c2.x, rel.c2.y, rel.p3.x, rel.p3.y);
        ctx.stroke();
        // End arrow
        const ang = Math.atan2(rel.p3.y - rel.c2.y, rel.p3.x - rel.c2.x);
        ctx.setLineDash([]);
        ctx.fillStyle = rel.lineColor || '#B47B00';
        ctx.beginPath();
        ctx.moveTo(rel.p3.x, rel.p3.y);
        ctx.lineTo(rel.p3.x - 9 * Math.cos(ang - 0.42), rel.p3.y - 9 * Math.sin(ang - 0.42));
        ctx.lineTo(rel.p3.x - 9 * Math.cos(ang + 0.42), rel.p3.y - 9 * Math.sin(ang + 0.42));
        ctx.closePath();
        ctx.fill();
        if (rel.title) {
          const mx = 0.125 * rel.p0.x + 0.375 * rel.c1.x + 0.375 * rel.c2.x + 0.125 * rel.p3.x;
          const my = 0.125 * rel.p0.y + 0.375 * rel.c1.y + 0.375 * rel.c2.y + 0.125 * rel.p3.y;
          ctx.font = '500 11px -apple-system, BlinkMacSystemFont, sans-serif';
          const tw = ctx.measureText(rel.title).width + 12;
          drawRoundedRect(ctx, mx - tw / 2, my - 10, tw, 20, 10);
          ctx.fillStyle = paperBg;
          ctx.fill();
          ctx.strokeStyle = rel.lineColor || '#B47B00';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.fillStyle = rel.lineColor || '#855B00';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(rel.title, mx, my);
        }
        ctx.restore();
      }

      // 5. Callouts
      for (const c of layout.callouts ?? []) {
        ctx.save();
        drawRoundedRect(ctx, c.body.x, c.body.y, c.body.width, c.body.height, c.cornerRadius || 8);
        ctx.fillStyle = layout.canvasPalette?.calloutFill || (darkCanvas ? '#2c271c' : '#FFF8E1');
        ctx.fill();
        ctx.strokeStyle = '#E5A900';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        if (c.tail?.length === 3) {
          ctx.beginPath();
          ctx.moveTo(c.tail[0].x, c.tail[0].y);
          ctx.lineTo(c.tail[1].x, c.tail[1].y);
          ctx.lineTo(c.tail[2].x, c.tail[2].y);
          ctx.closePath();
          ctx.fill();
        }
        ctx.font = `500 ${c.fontSize || 11.5}px -apple-system, BlinkMacSystemFont, sans-serif`;
        ctx.fillStyle = layout.canvasPalette?.calloutText || (darkCanvas ? '#F5E7C1' : '#5D4400');
        ctx.textBaseline = 'middle';
        ctx.fillText(c.text, c.body.x + 10, c.body.y + c.body.height / 2);
        ctx.restore();
      }

      // 6. Topic nodes
      for (const node of layout.nodes) {
        const pos = interp.get(node.id) ?? { x: node.x, y: node.y };
        const x = pos.x;
        const y = pos.y;
        const isSelected = selectedIdSet.has(node.id);
        const isHovered = node.id === hoveredId;
        const isLinkingSrc = node.id === linkingFromId;
        const isDragging = dragState?.active && dragState.sourceId === node.id;

        ctx.save();
        if (isDragging) ctx.globalAlpha = 0.4;

        // Soft paper elevation shadow
        if (node.shape !== 'underline' && node.shape !== 'none') {
          ctx.shadowColor = darkCanvas ? 'rgba(0,0,0,0.45)' : 'rgba(40,30,10,0.08)';
          ctx.shadowBlur = isSelected ? 12 : 6;
          ctx.shadowOffsetY = isSelected ? 3 : 1.5;
        }

        const mode = drawTopicShape(ctx, node, x, y);
        const dashFor = (dash: string | undefined) => {
          ctx.setLineDash(dashPattern(dash));
        };
        if (mode === 'fillAndStroke') {
          const opacity = typeof node.fillOpacity === 'number' ? Math.max(0, Math.min(1, node.fillOpacity)) : 1;
          ctx.save();
          ctx.globalAlpha *= opacity;
          ctx.fillStyle = node.effectiveFill || '#FFFFFF';
          ctx.fill();
          ctx.restore();
          ctx.shadowColor = 'transparent';
          ctx.strokeStyle = isSelected ? '#E5A900' : (node.effectiveBorder || 'rgba(0,0,0,0.12)');
          ctx.lineWidth = isSelected ? 2.2 : Math.max(1, node.borderWidth || 1.2);
          dashFor(node.borderDash);
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (mode === 'strokeOnly') {
          ctx.shadowColor = 'transparent';
          ctx.strokeStyle = isSelected ? '#E5A900' : (node.branchColor || '#8c7a5b');
          ctx.lineWidth = isSelected ? 2.4 : Math.max(1, node.borderWidth || 1.6);
          dashFor(node.borderDash);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Selection or hover aura
        if (isSelected || isLinkingSrc) {
          ctx.shadowColor = 'transparent';
          drawRoundedRect(ctx, x - 3.5, y - 3.5, node.width + 7, node.height + 7, node.depth === 0 ? 14 : 11);
          ctx.strokeStyle = isLinkingSrc ? '#007AFF' : 'rgba(229,169,0,0.42)';
          ctx.lineWidth = 2.5;
          ctx.stroke();
        } else if (isHovered) {
          ctx.shadowColor = 'transparent';
          drawRoundedRect(ctx, x - 2, y - 2, node.width + 4, node.height + 4, node.depth === 0 ? 13 : 10);
          ctx.strokeStyle = 'rgba(229,169,0,0.28)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }

        // Embedded topic image placed by the layout engine (top / bottom / left / right of text)
        const imgRect = node.imageRect;
        if (imgRect && imgRect.width > 0 && imgRect.height > 0) {
          const imageInfo = getTopicImage(topicsByIdRef.current.get(node.id));
          if (imageInfo?.src) {
            let cached = imageCacheRef.current.get(imageInfo.src);
            if (!cached) {
              const img = new Image();
              const entry: { state: 'loading' | 'ready' | 'error'; image?: HTMLImageElement } = { state: 'loading', image: img };
              imageCacheRef.current.set(imageInfo.src, entry);
              img.onload = () => { entry.state = 'ready'; setImageTick(value => value + 1); };
              img.onerror = () => { entry.state = 'error'; setImageTick(value => value + 1); };
              img.src = imageInfo.src;
              cached = entry;
            }
            ctx.shadowColor = 'transparent';
            const ix = x + imgRect.x;
            const iy = y + imgRect.y;
            const imgRadius = Math.min(8, imgRect.width / 2, imgRect.height / 2);
            ctx.save();
            drawRoundedRect(ctx, ix, iy, imgRect.width, imgRect.height, imgRadius);
            ctx.clip();
            if (cached.state === 'ready' && cached.image) {
              ctx.drawImage(cached.image, ix, iy, imgRect.width, imgRect.height);
            } else {
              ctx.fillStyle = darkCanvas ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
              ctx.fill();
            }
            ctx.restore();
            ctx.save();
            drawRoundedRect(ctx, ix, iy, imgRect.width, imgRect.height, imgRadius);
            ctx.strokeStyle = darkCanvas ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.08)';
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.restore();
          }
        }

        // Title text (hidden while inline textarea is open for this node)
        if (editingTopicId !== node.id) {
          ctx.shadowColor = 'transparent';
          const weight = node.bold ? 600 : 500;
          const fontSize = Math.max(11, node.fontSize || (node.depth === 0 ? 15 : 13));
          ctx.font = `${node.italic ? 'italic ' : ''}${weight} ${fontSize}px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;
          ctx.fillStyle = node.effectiveText || (darkCanvas ? '#F5F2EB' : '#1F1D19');
          const align = node.textAlignment === 'left' || node.textAlignment === 'right' ? node.textAlignment : 'center';
          ctx.textAlign = align;
          ctx.textBaseline = 'middle';
          const content = node.textContentRect;
          const boxX = content ? x + content.x : x;
          const boxY = content ? y + content.y : y;
          const boxW = content ? content.width : node.width;
          const boxH = content ? content.height : node.height;
          const pad = Math.min(14, Math.max(8, boxW * 0.08));
          const maxTextW = Math.max(24, boxW - pad * 2);
          const anchorX = align === 'left' ? boxX + pad : align === 'right' ? boxX + boxW - pad : boxX + boxW / 2;
          const lines = (node.title || '').split('\n');
          const lineH = fontSize * 1.32;
          const startY = boxY + boxH / 2 - ((lines.length - 1) * lineH) / 2;
          for (let li = 0; li < lines.length; li += 1) {
            const lineY = startY + li * lineH;
            ctx.fillText(lines[li], anchorX, lineY, maxTextW);
            if (node.underline || node.strikethrough) {
              const textW = Math.min(ctx.measureText(lines[li]).width, maxTextW);
              const leftX = align === 'left' ? anchorX : align === 'right' ? anchorX - textW : anchorX - textW / 2;
              ctx.save();
              ctx.strokeStyle = ctx.fillStyle as string;
              ctx.lineWidth = Math.max(1, fontSize / 15);
              ctx.beginPath();
              if (node.underline) {
                ctx.moveTo(leftX, lineY + fontSize * 0.52);
                ctx.lineTo(leftX + textW, lineY + fontSize * 0.52);
              }
              if (node.strikethrough) {
                ctx.moveTo(leftX, lineY + (node.underline ? 0.02 : 0.05));
                ctx.lineTo(leftX + textW, lineY + (node.underline ? 0.02 : 0.05));
              }
              ctx.stroke();
              ctx.restore();
            }
          }
        }

        // Note binding badge pill (signature Note Note 1-node-binds-1-note indicator!)
        const bound = noteTitlesByTopicId.get(node.id);
        if (bound) {
          const br = pillBadgeRect({ ...node, x, y });
          ctx.shadowColor = 'rgba(0,0,0,0.16)';
          ctx.shadowBlur = 4;
          ctx.shadowOffsetY = 1;
          ctx.beginPath();
          ctx.arc(br.x + br.width / 2, br.y + br.height / 2, br.width / 2, 0, Math.PI * 2);
          ctx.fillStyle = bound.isRedacted ? '#78716C' : '#E5A900';
          ctx.fill();
          ctx.shadowColor = 'transparent';
          ctx.strokeStyle = paperBg;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          // Mini document glyph inside badge
          const cx = br.x + br.width / 2;
          const cy = br.y + br.height / 2;
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.35;
          ctx.beginPath();
          ctx.roundRect(cx - 4, cy - 4.8, 8, 9.6, 1.5);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(cx - 2.2, cy - 1.4); ctx.lineTo(cx + 2.2, cy - 1.4);
          ctx.moveTo(cx - 2.2, cy + 1.4); ctx.lineTo(cx + 1.2, cy + 1.4);
          ctx.stroke();
        }

        // Hyperlink badge (bottom-right corner; click opens the topic link)
        const linked = topicsByIdRef.current.get(node.id)?.link;
        if (linked && linked.trim()) {
          const lr = linkBadgeRect({ ...node, x, y });
          ctx.shadowColor = 'rgba(0,0,0,0.16)';
          ctx.shadowBlur = 4;
          ctx.shadowOffsetY = 1;
          ctx.beginPath();
          ctx.arc(lr.x + lr.width / 2, lr.y + lr.height / 2, lr.width / 2, 0, Math.PI * 2);
          ctx.fillStyle = '#2563EB';
          ctx.fill();
          ctx.shadowColor = 'transparent';
          ctx.strokeStyle = paperBg;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          const lx = lr.x + lr.width / 2;
          const ly = lr.y + lr.height / 2;
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.45;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(lx - 2.1, ly + 1.1, 2.5, Math.PI * 0.25, Math.PI * 1.25);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(lx + 2.1, ly - 1.1, 2.5, Math.PI * 1.25, Math.PI * 2.25);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(lx - 1.4, ly + 1.4);
          ctx.lineTo(lx + 1.4, ly - 1.4);
          ctx.stroke();
        }

        // Collapse pill (always shown when collapsed; shown on hover/select when expanded & has children)
        if (node.childCount > 0 && (node.collapsed || isHovered || isSelected)) {
          const cp = collapsePillRect({ ...node, x, y });
          ctx.shadowColor = 'transparent';
          ctx.beginPath();
          ctx.arc(cp.cx, cp.cy, cp.r, 0, Math.PI * 2);
          ctx.fillStyle = node.collapsed ? (node.branchColor || '#B47B00') : (darkCanvas ? '#2c2924' : '#FFFFFF');
          ctx.fill();
          ctx.strokeStyle = node.branchColor || '#B47B00';
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.font = '600 10px -apple-system, BlinkMacSystemFont, sans-serif';
          ctx.fillStyle = node.collapsed ? '#FFFFFF' : (node.branchColor || '#855B00');
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(node.collapsed ? String(node.childCount) : '−', cp.cx, cp.cy + 0.5);
        }

        // Quick-add "+" orb on hover/selected
        if ((isHovered || isSelected) && !dragState?.active && !editingTopicId) {
          const qa = quickAddRect({ ...node, x, y });
          ctx.shadowColor = 'rgba(0,0,0,0.12)';
          ctx.shadowBlur = 4;
          ctx.beginPath();
          ctx.arc(qa.cx, qa.cy, qa.r, 0, Math.PI * 2);
          ctx.fillStyle = darkCanvas ? '#2c2924' : '#FFFFFF';
          ctx.fill();
          ctx.shadowColor = 'transparent';
          ctx.strokeStyle = '#E5A900';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.strokeStyle = darkCanvas ? '#E5A900' : '#855B00';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(qa.cx - 3.8, qa.cy); ctx.lineTo(qa.cx + 3.8, qa.cy);
          ctx.moveTo(qa.cx, qa.cy - 3.8); ctx.lineTo(qa.cx, qa.cy + 3.8);
          ctx.stroke();
        }

        ctx.restore();
      }

      // 7. Drag ghost & drop cue
      if (dragState?.active) {
        const src = nodesById.get(dragState.sourceId);
        if (dragState.dropCue) {
          const dn = dragState.dropCue.node;
          ctx.save();
          if (dragState.dropCue.placement === 'child') {
            drawRoundedRect(ctx, dn.x - 4, dn.y - 4, dn.width + 8, dn.height + 8, 12);
            ctx.fillStyle = 'rgba(229,169,0,0.16)';
            ctx.fill();
            ctx.strokeStyle = '#E5A900';
            ctx.lineWidth = 2.2;
            ctx.stroke();
          } else {
            const ly = dragState.dropCue.placement === 'before' ? dn.y - 5 : dn.y + dn.height + 5;
            ctx.strokeStyle = '#E5A900';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(dn.x, ly);
            ctx.lineTo(dn.x + dn.width, ly);
            ctx.stroke();
            ctx.fillStyle = '#E5A900';
            ctx.beginPath();
            ctx.arc(dn.x, ly, 4, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
        if (src) {
          ctx.save();
          ctx.globalAlpha = 0.85;
          drawRoundedRect(ctx, dragState.currentWorld.x - src.width / 2, dragState.currentWorld.y - src.height / 2, src.width, src.height, 9);
          ctx.fillStyle = src.effectiveFill || '#FFFDF7';
          ctx.fill();
          ctx.strokeStyle = '#E5A900';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.font = '600 13px -apple-system, BlinkMacSystemFont, sans-serif';
          ctx.fillStyle = src.effectiveText || '#1F1D19';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(src.title, dragState.currentWorld.x, dragState.currentWorld.y, src.width - 16);
          ctx.restore();
        }
      }

      ctx.restore();
      animPositions.current = interp;

      if (rawT < 1) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [layout, camera, viewport, selectedTopicId, selectedIdSet, branchLineStyle, hoveredId, editingTopicId, noteTitlesByTopicId, linkingFromId, dragState, nodesById, imageTick]);

  const hitTest = useCallback((worldPt: Point) => {
    if (!layout) return null;
    for (let i = layout.nodes.length - 1; i >= 0; i -= 1) {
      const node = layout.nodes[i];
      const linked = topicsById.get(node.id)?.link;
      if (!linkingFromId && linked && linked.trim() && hitRect(worldPt.x, worldPt.y, linkBadgeRect(node), 3)) {
        return { kind: 'linkBadge' as const, node };
      }
      if (!linkingFromId && noteTitlesByTopicId.has(node.id) && hitRect(worldPt.x, worldPt.y, pillBadgeRect(node), 3)) {
        return { kind: 'noteBadge' as const, node };
      }
      if (!linkingFromId && node.childCount > 0 && (node.collapsed || node.id === hoveredId || node.id === selectedTopicId)
        && hitRect(worldPt.x, worldPt.y, collapsePillRect(node), 3)) {
        return { kind: 'collapse' as const, node };
      }
      if (!linkingFromId && !editingTopicId && (node.id === hoveredId || node.id === selectedTopicId)
        && hitRect(worldPt.x, worldPt.y, quickAddRect(node), 3)) {
        return { kind: 'quickAdd' as const, node };
      }
      if (hitRect(worldPt.x, worldPt.y, node, 2)) {
        return { kind: 'node' as const, node };
      }
    }
    return null;
  }, [layout, editingTopicId, linkingFromId, hoveredId, selectedTopicId, noteTitlesByTopicId, topicsById]);

  const computeDropCue = useCallback((sourceId: string, worldPt: Point): DropCue | null => {
    if (!layout) return null;
    for (let i = layout.nodes.length - 1; i >= 0; i -= 1) {
      const node = layout.nodes[i];
      if (node.id === sourceId || isDescendantTopic(sheet.root, sourceId, node.id)) continue;
      if (hitRect(worldPt.x, worldPt.y, node, 12)) {
        if (node.id === sheet.root.id) return { targetId: node.id, placement: 'child', node };
        const ratio = (worldPt.y - node.y) / Math.max(1, node.height);
        const placement = ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'child';
        return { targetId: node.id, placement, node };
      }
    }
    return null;
  }, [layout, sheet.root]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if (event.target instanceof HTMLTextAreaElement) return;
    if (editingTopicId) commitActiveEdit();
    hostRef.current?.focus({ preventScroll: true });
    const worldPt = screenToWorld(event.clientX, event.clientY);
    const hit = hitTest(worldPt);
    if (hit?.kind === 'linkBadge') {
      event.stopPropagation();
      onSelectTopic(hit.node.id);
      onOpenLinkForTopic?.(hit.node.id);
      return;
    }
    if (hit?.kind === 'noteBadge') {
      event.stopPropagation();
      onSelectTopic(hit.node.id);
      onOpenNoteForTopic(hit.node.id);
      return;
    }
    if (hit?.kind === 'collapse') {
      event.stopPropagation();
      onToggleCollapse(hit.node.id);
      return;
    }
    if (hit?.kind === 'quickAdd') {
      event.stopPropagation();
      onAddChild(hit.node.id);
      return;
    }
    if (hit?.kind === 'node') {
      event.stopPropagation();
      if (linkingFromId && linkingFromId !== hit.node.id && onCompleteLink) {
        onCompleteLink(linkingFromId, hit.node.id);
        return;
      }
      onSelectTopic(hit.node.id);
      if (hit.node.id !== sheet.root.id) {
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragState({
          sourceId: hit.node.id,
          startScreen: { x: event.clientX, y: event.clientY },
          currentWorld: worldPt,
          active: false,
          dropCue: null,
        });
      }
      return;
    }
    // Background pan
    onSelectTopic(null);
    event.currentTarget.setPointerCapture(event.pointerId);
    panState.current = { start: { x: event.clientX, y: event.clientY }, origin: { ...cameraRef.current } };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (panState.current) {
      const dx = event.clientX - panState.current.start.x;
      const dy = event.clientY - panState.current.start.y;
      setCamera({
        x: panState.current.origin.x + dx,
        y: panState.current.origin.y + dy,
        zoom: panState.current.origin.zoom,
      });
      return;
    }
    const worldPt = screenToWorld(event.clientX, event.clientY);
    if (dragState) {
      const dist = Math.hypot(event.clientX - dragState.startScreen.x, event.clientY - dragState.startScreen.y);
      const active = dragState.active || dist > 6;
      setDragState({
        ...dragState,
        active,
        currentWorld: worldPt,
        dropCue: active ? computeDropCue(dragState.sourceId, worldPt) : null,
      });
      return;
    }
    const hit = hitTest(worldPt);
    const nextHover = hit?.node.id ?? null;
    if (nextHover !== hoveredId) setHoveredId(nextHover);
  };

  const handlePointerUp = () => {
    if (panState.current) {
      panState.current = null;
      return;
    }
    if (dragState) {
      if (dragState.active && dragState.dropCue) {
        onReparent(dragState.sourceId, dragState.dropCue.targetId, dragState.dropCue.placement);
      }
      setDragState(null);
    }
  };

  const handlePointerCancel = () => {
    panState.current = null;
    setDragState(null);
  };

  const handleDoubleClick = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.target instanceof HTMLTextAreaElement) return;
    const worldPt = screenToWorld(event.clientX, event.clientY);
    const hit = hitTest(worldPt);
    if (hit?.kind === 'node') {
      event.stopPropagation();
      onStartEdit(hit.node.id);
    }
  };

  const handleContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    const worldPt = screenToWorld(event.clientX, event.clientY);
    const hit = hitTest(worldPt);
    if (hit?.kind === 'node') {
      onSelectTopic(hit.node.id);
      onContextMenuTopic(hit.node.id, { x: event.clientX, y: event.clientY });
    }
  };

  const navigateArrow = (dir: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight') => {
    if (!layout || !selectedTopicId) {
      if (sheet.root) onSelectTopic(sheet.root.id);
      return;
    }
    const curr = nodesById.get(selectedTopicId);
    if (!curr) return;
    const cx = curr.x + curr.width / 2;
    const cy = curr.y + curr.height / 2;
    let best: MindLayoutNode | null = null;
    let bestScore = Infinity;
    for (const cand of layout.nodes) {
      if (cand.id === curr.id) continue;
      const dx = cand.x + cand.width / 2 - cx;
      const dy = cand.y + cand.height / 2 - cy;
      if (dir === 'ArrowRight' && dx <= 8) continue;
      if (dir === 'ArrowLeft' && dx >= -8) continue;
      if (dir === 'ArrowDown' && dy <= 8) continue;
      if (dir === 'ArrowUp' && dy >= -8) continue;
      const primary = dir === 'ArrowLeft' || dir === 'ArrowRight' ? Math.abs(dx) : Math.abs(dy);
      const ortho = dir === 'ArrowLeft' || dir === 'ArrowRight' ? Math.abs(dy) : Math.abs(dx);
      const score = primary + ortho * 2.2;
      if (score < bestScore) { bestScore = score; best = cand; }
    }
    if (best) onSelectTopic(best.id);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (editingTopicId || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement) return;
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const mod = event.metaKey || event.ctrlKey;
    const lower = event.key.toLowerCase();
    if (mod && lower === 'z') {
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) onRedo(); else onUndo();
      return;
    }
    if (mod && lower === 'y') {
      event.preventDefault();
      event.stopPropagation();
      onRedo();
      return;
    }
    if (mod && event.key === '0') { event.preventDefault(); event.stopPropagation(); fit(); return; }
    if (mod && (event.key === '=' || event.key === '+')) { event.preventDefault(); event.stopPropagation(); zoomBy(1.15); return; }
    if (mod && event.key === '-') { event.preventDefault(); event.stopPropagation(); zoomBy(1 / 1.15); return; }
    if (mod && event.key === '/' && selectedTopicId) { event.preventDefault(); event.stopPropagation(); onToggleCollapse(selectedTopicId); return; }
    if (mod && lower === 'o' && selectedTopicId) { event.preventDefault(); event.stopPropagation(); onOpenNoteForTopic(selectedTopicId); return; }
    if (event.key === 'Tab' && selectedTopicId) { event.preventDefault(); event.stopPropagation(); onAddChild(selectedTopicId); return; }
    if (event.key === 'Enter' && selectedTopicId) { event.preventDefault(); event.stopPropagation(); onAddSibling(selectedTopicId, event.shiftKey); return; }
    if ((event.key === 'F2' || event.key === ' ') && selectedTopicId) { event.preventDefault(); event.stopPropagation(); onStartEdit(selectedTopicId); return; }
    if ((event.key === 'Backspace' || event.key === 'Delete')) {
      const targets = (selectedTopicIds && selectedTopicIds.length ? selectedTopicIds : selectedTopicId ? [selectedTopicId] : [])
        .filter(id => id !== sheet.root.id);
      if (targets.length) {
        event.preventDefault(); event.stopPropagation();
        if (targets.length === 1) onDeleteTopic(targets[0]);
        else if (onDeleteTopics) onDeleteTopics(targets);
        else onDeleteTopic(targets[0]);
        return;
      }
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown' || event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault(); event.stopPropagation(); navigateArrow(event.key); return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (linkingFromId) onCancelLink?.();
      else { setDragState(null); onSelectTopic(null); }
      return;
    }
    if (!mod && !event.altKey && event.key.length === 1 && selectedTopicId) {
      event.preventDefault();
      event.stopPropagation();
      onStartEdit(selectedTopicId, event.key);
    }
  };

  const editorStyle = editingNode ? {
    left: camera.x + editingNode.x * camera.zoom,
    top: camera.y + editingNode.y * camera.zoom,
    width: Math.max(120, Math.round(editingNode.width * camera.zoom)),
    height: Math.max(28, Math.round(editingNode.height * camera.zoom)),
    fontSize: Math.max(12, Math.round((editingNode.fontSize || 13) * camera.zoom)),
  } : undefined;

  return <div ref={hostRef} className={'mind-canvas-host' + (linkingFromId ? ' is-linking' : '')} tabIndex={0}
    onPointerDown={handlePointerDown}
    onPointerMove={handlePointerMove}
    onPointerUp={handlePointerUp}
    onPointerCancel={handlePointerCancel}
    onLostPointerCapture={handlePointerCancel}
    onDoubleClick={handleDoubleClick}
    onContextMenu={handleContextMenu}
    onKeyDown={handleKeyDown}>
    <canvas ref={canvasRef} className="mind-canvas-el" />
    {editingTopicId && editingNode && editorStyle && (
      <textarea ref={editorRef} className="mind-inline-editor" style={editorStyle} value={editDraft}
        onChange={e => setEditDraft(e.target.value)}
        onBlur={() => {
          if (editEndedRef.current) return;
          editEndedRef.current = true;
          onCommitEdit(editingTopicId, editDraft.trim() || editingNode.title);
        }}
        onKeyDown={e => {
          e.stopPropagation();
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === 'Escape') {
            e.preventDefault();
            editEndedRef.current = true;
            onCancelEdit();
            hostRef.current?.focus();
          } else if (e.key === 'Enter' && !e.shiftKey && !e.altKey) {
            e.preventDefault();
            if (editEndedRef.current) return;
            editEndedRef.current = true;
            onCommitEdit(editingTopicId, editDraft.trim() || editingNode.title);
            hostRef.current?.focus();
          } else if (e.key === 'Tab') {
            e.preventDefault();
            if (editEndedRef.current) return;
            editEndedRef.current = true;
            onCommitEdit(editingTopicId, editDraft.trim() || editingNode.title);
            onAddChild(editingTopicId);
          }
        }} />
    )}
  </div>;
});
