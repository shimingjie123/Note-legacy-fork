import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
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

/** WPS-style docked left panel: 图形库 / 我的组件. */
export function PadShapeDock({ t, run, advancedShapesOpen, merged = false, onClose, disabled = false }: PadShapeDockProps) {
  const [tab, setTab] = useState<'library' | 'mine'>('library');
  const [recent, setRecent] = useState<string[]>(() => readRecentPadShapes());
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
  return <ResizableDock className="pad-shape-dock" storageKey="pad.shapeDockWidth" defaultWidth={236} minWidth={168} maxWidth={520}
    label={t('调整图形库宽度', 'Resize shape library')} hint={t('拖动调整图形库宽度，双击恢复默认', 'Drag to resize the shape library, double-click to reset')}>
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
    <div className="pad-shape-dock-body">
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
  </ResizableDock>;
}