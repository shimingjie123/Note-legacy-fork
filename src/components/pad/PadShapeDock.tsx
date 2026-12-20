import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { Layers, PanelLeftClose, PanelLeftOpen, Shapes } from 'lucide-react';
import { PadStencil, PAD_STENCIL_GROUPS, StencilGlyph } from './PadStencil';
import type { PadShapeKind, StencilItem } from './PadStencil';
import { PAD_RECENT_SHAPES_EVENT, readRecentPadShapes, recordRecentPadShape } from './padRecentShapes';
import { ResizableDock } from '../common/ResizableDock';
import type { DrawioMethod, Translate } from './types';
import './pad-ribbon.css';

const SHAPE_INDEX = new Map<string, StencilItem>();
for (const group of PAD_STENCIL_GROUPS) for (const item of group.items) SHAPE_INDEX.set(item[0], item);

interface PadShapeDockProps {
  t: Translate;
  run: (method: DrawioMethod, args?: unknown[]) => void;
  advancedShapesOpen: boolean;
  /** True when the native draw.io stencil sidebar is docked in this same column right below the panel. */
  merged?: boolean;
  onClose: () => void;
  disabled?: boolean;
}

const VERTICAL_STORAGE_KEY = 'note.pad.dockBodyHeight';

function readStoredBodyHeight(): number | null {
  try {
    const raw = window.localStorage.getItem(VERTICAL_STORAGE_KEY);
    if (raw !== null) {
      const value = Number(raw);
      if (Number.isFinite(value) && value >= 0) return Math.round(value);
    }
  } catch { /* storage unavailable */ }
  return null;
}

/** WPS-style docked left panel: 图形库 / 我的组件. */
export function PadShapeDock({ t, run, advancedShapesOpen, merged = false, onClose, disabled = false }: PadShapeDockProps) {
  const [tab, setTab] = useState<'library' | 'mine'>('library');
  const [recent, setRecent] = useState<string[]>(() => readRecentPadShapes());
  const [bodyHeight, setBodyHeight] = useState<number | null>(() => readStoredBodyHeight());
  const bodyRef = useRef<HTMLDivElement>(null);
  const vDrag = useRef<{ pointerId: number; startY: number; startH: number; maxH: number } | null>(null);

  const maxBodyHeight = (dock: HTMLElement, handleHeight = 10) => {
    const head = dock.querySelector<HTMLElement>('.pad-shape-dock-head')?.getBoundingClientRect().height ?? 38;
    return Math.max(0, Math.floor(dock.getBoundingClientRect().height - head - handleHeight));
  };
  const persistBodyHeight = () => {
    try {
      if (bodyHeight === null) window.localStorage.removeItem(VERTICAL_STORAGE_KEY);
      else window.localStorage.setItem(VERTICAL_STORAGE_KEY, String(bodyHeight));
    } catch { /* storage unavailable */ }
  };
  useEffect(() => { persistBodyHeight(); }, [bodyHeight]);
  useEffect(() => () => { document.documentElement.classList.remove('ax-dock-resizing'); }, []);

  const onVResizeDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!merged || event.button !== 0 || !event.isPrimary) return;
    const body = bodyRef.current;
    const dock = body?.parentElement;
    if (!body || !dock) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const handleHeight = event.currentTarget.getBoundingClientRect().height || 10;
    vDrag.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startH: body.getBoundingClientRect().height,
      maxH: maxBodyHeight(dock, handleHeight),
    };
    document.documentElement.classList.add('ax-dock-resizing');
  };
  const onVResizeMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const active = vDrag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const next = Math.round(Math.max(0, Math.min(active.maxH, active.startH + event.clientY - active.startY)));
    setBodyHeight(next);
  };
  const finishVResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const active = vDrag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    vDrag.current = null;
    document.documentElement.classList.remove('ax-dock-resizing');
    const body = bodyRef.current;
    if (body) {
      const next = Math.round(body.getBoundingClientRect().height);
      setBodyHeight(next);
      try { window.localStorage.setItem(VERTICAL_STORAGE_KEY, String(next)); } catch { /* storage unavailable */ }
    }
  };
  const onVResizeKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!merged) return;
    const body = bodyRef.current;
    const dock = body?.parentElement;
    if (!body || !dock) return;
    const maxH = maxBodyHeight(dock);
    const current = Math.round(body.getBoundingClientRect().height);
    let next: number | null = null;
    if (event.key === 'ArrowUp') next = current - 24;
    else if (event.key === 'ArrowDown') next = current + 24;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = maxH;
    else if (event.key === 'Enter') { event.preventDefault(); setBodyHeight(null); return; }
    if (next === null) return;
    event.preventDefault();
    setBodyHeight(Math.round(Math.max(0, Math.min(maxH, next))));
  };
  const resetBodyHeight = () => setBodyHeight(null);
  useEffect(() => {
    const refresh = () => setRecent(readRecentPadShapes());
    window.addEventListener(PAD_RECENT_SHAPES_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(PAD_RECENT_SHAPES_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);
  const insert = (kind: PadShapeKind) => {
    if (disabled) return;
    run('insertQuickShape', [kind, {}]);
    if (kind !== 'smartEdge') recordRecentPadShape(kind);
  };
  const recentItems = recent.map(kind => SHAPE_INDEX.get(kind)).filter((item): item is StencilItem => !!item);
  const drawerLabel = t('专业完整元件库', 'Full Stencil Library');
  return <ResizableDock className="pad-shape-dock" storageKey="pad.shapeDockWidth" defaultWidth={236} minWidth={0} maxWidth={100000} label={t('调整图形库宽度', 'Resize shape library')} hint={t('拖动调整图形库宽度，双击恢复默认', 'Drag to resize the shape library, double-click to reset')}>
    <header className="pad-shape-dock-head">
      <div className="pad-shape-dock-tabs" role="tablist" aria-label={t('图形面板', 'Shape Panel')}>
        <button type="button" role="tab" aria-selected={tab === 'library'} className={tab === 'library' ? 'is-active' : ''} onClick={() => setTab('library')}>
          <Shapes size={14} aria-hidden="true" /><span>{t('图形库', 'Shapes')}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'mine'} className={tab === 'mine' ? 'is-active' : ''} onClick={() => setTab('mine')}>
          <Layers size={14} aria-hidden="true" /><span>{t('我的组件', 'My Components')}</span>
        </button>
      </div>
      <button type="button" className="pad-shape-dock-close" title={t('收起图形库', 'Collapse shape library')} aria-label={t('收起图形库', 'Collapse shape library')} onClick={onClose}>
        <PanelLeftClose size={15} aria-hidden="true" />
      </button>
    </header>
    <div ref={bodyRef} className="pad-shape-dock-body"
      style={merged && bodyHeight !== null ? { height: `${bodyHeight}px`, maxHeight: 'calc(100% - 48px)', flex: '0 0 auto' } : undefined}>
      {tab === 'library' ? (
        <PadStencil t={t} run={run} advancedShapesOpen={advancedShapesOpen} onDismiss={() => undefined} />
      ) : (
        <div className="pad-shape-mine">
          {recentItems.length > 0 ? <>
            <h3>{t('最近使用的图形', 'Recently Used')}</h3>
            <div className="pad-stencil-grid">
              {recentItems.map(([kind, zh, en, tint]) => (
                <button key={kind} type="button" className="pad-stencil-tile" disabled={disabled}
                  title={t(zh, en)} style={{ '--stencil-tint': tint } as CSSProperties} onClick={() => insert(kind as PadShapeKind)}>
                  <i aria-hidden="true"><StencilGlyph kind={kind as PadShapeKind} /></i><span>{t(zh, en)}</span>
                </button>
              ))}
            </div>
          </> : (
            <div className="pad-shape-mine-empty" role="status">
              <Layers size={22} strokeWidth={1.4} aria-hidden="true" />
              <strong>{t('还没有常用组件', 'No components yet')}</strong>
              <span>{t('从「图形库」插入图形后，会在这里自动出现，方便下次一键复用。', 'Shapes you insert from the library appear here for quick reuse.')}</span>
            </div>
          )}
          <div className="pad-stencil-divider" />
          <button type="button" className="pad-stencil-drawer" role="switch" aria-checked={advancedShapesOpen} onClick={() => run('toggleAdvancedShapesDrawer')}>
            <PanelLeftOpen size={15} strokeWidth={2.1} aria-hidden="true" />
            <span><strong>{drawerLabel}</strong><small>{merged && advancedShapesOpen
              ? t('已停靠在下方 · 搜索并展开全部元件', 'Docked below · search & browse all stencils')
              : t('按需显示 UML / AWS / K8s / 电路元件库', 'Show UML, AWS, K8s & engineering stencils')}</small></span>
            <i aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
    {merged && <div className="pad-dock-vresizer" role="separator" aria-orientation="horizontal" tabIndex={0}
      aria-label={t('调整图形库与元件库高度', 'Resize shape library height')}
      title={t('上下拖动调整高度，双击恢复默认', 'Drag up or down to resize, double-click to reset')}
      onPointerDown={onVResizeDown} onPointerMove={onVResizeMove} onPointerUp={finishVResize}
      onPointerCancel={finishVResize} onLostPointerCapture={finishVResize}
      onDoubleClick={resetBodyHeight} onKeyDown={onVResizeKey} />}
  </ResizableDock>;
}