import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { ChevronDown, ChevronUp, FileText, GitBranch, RefreshCw, Shapes, Workflow, ZoomIn, ZoomOut } from 'lucide-react';
import { loadContainmentGraph } from '../../api';
import type { ContainmentGraph, ContainmentSubtype } from '../../api';
import { usePersistedFlag } from '../common/usePersistedFlag';
import { primaryModifier } from '../../api';
import { useWorkspaceStore, withWorkspaceWriteBarrier } from '../../store';
import { MapCanvas } from './MapCanvas';
import type { MapCanvasHandle } from './MapCanvas';
import { MapFitSymbol, TopologySymbol } from './MapSymbols';
import { errorText } from './mapApi';
import { isTextInput } from './platform';
import type { MapDocument, MapEdge, MapNode, Point, Selection, Translate } from './types';
import type { LucideIcon } from 'lucide-react';

/** Sentinel selection id that swaps the graph workspace to its derived containment view. */
export const CONTAINMENT_ID = '__containment__';

interface Props {
  translate: Translate;
  onBackToMaps: () => void;
}

type NodeTarget =
  | { type: 'container'; kind: 'note' | 'blockPage'; entityId: string }
  | { type: 'entity'; subtype: ContainmentSubtype; entityId: string };

const NOTE_COLOR = '#3370FF';
const SUBTYPE_COLOR: Record<ContainmentSubtype, string> = { mindMap: '#F0871F', flowchart: '#0FA697', canvas: '#0B9BB5' };
const SUBTYPE_META: Record<ContainmentSubtype | 'note' | 'blockPage', { icon: LucideIcon; tone: string }> = {
  note: { icon: FileText, tone: 'blue' },
  blockPage: { icon: FileText, tone: 'blue' },
  mindMap: { icon: GitBranch, tone: 'orange' },
  flowchart: { icon: Workflow, tone: 'teal' },
  canvas: { icon: Shapes, tone: 'cyan' },
};

const COLUMN_GAP = 460;
const ROW_GAP = 104;

interface Layout {
  document: MapDocument;
  targets: Map<string, NodeTarget>;
  titles: Map<string, string>;
  counts: { containers: number; entities: number; edges: number };
}

/** Two columns — documents on the left, the diagrams they embed on the right — with containment edges. */
export function layoutContainment(graph: ContainmentGraph, moved: Readonly<Record<string, Point>>, t: Translate): Layout {
  const entityById = new Map(graph.entities.map(entity => [entity.id, entity]));
  const targets = new Map<string, NodeTarget>();
  const titles = new Map<string, string>();
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (!entityById.has(edge.target)) continue;
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge.target]);
    incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), edge.source]);
  }
  const containers = graph.containers.filter(container => (outgoing.get(container.id) ?? []).length > 0);
  const nodes: MapNode[] = [];
  const containerRow = new Map<string, number>();
  containers.forEach((container, row) => {
    containerRow.set(container.id, row);
    const title = container.title.trim() || t('无标题文档', 'Untitled Document');
    targets.set(container.id, { type: 'container', kind: container.kind, entityId: container.entityId });
    titles.set(container.id, title);
    const point = moved[container.id];
    nodes.push({
      id: container.id, code: '', title, x: point?.x ?? 0, y: point?.y ?? row * ROW_GAP,
      colorHex: NOTE_COLOR, noteBinding: { kind: 'none' },
    });
  });
  const ranked = [...incoming.entries()].map(([id, sources]) => {
    const rows = sources.map(source => containerRow.get(source)).filter((value): value is number => value !== undefined);
    return { id, desired: rows.length ? (Math.min(...rows) + Math.max(...rows)) / 2 : 0, title: entityById.get(id)?.title ?? '' };
  }).sort((a, b) => a.desired - b.desired || a.title.localeCompare(b.title));
  let placedRow = -1;
  for (const entry of ranked) {
    const entity = entityById.get(entry.id);
    if (!entity) continue;
    placedRow = Math.max(placedRow + 1, Math.round(entry.desired));
    const title = entity.title.trim() || t('未命名内容', 'Untitled');
    targets.set(entity.id, { type: 'entity', subtype: entity.subtype, entityId: entity.entityId });
    titles.set(entity.id, title);
    const point = moved[entity.id];
    nodes.push({
      id: entity.id, code: '', title, x: point?.x ?? COLUMN_GAP, y: point?.y ?? placedRow * ROW_GAP,
      colorHex: SUBTYPE_COLOR[entity.subtype], noteBinding: { kind: 'none' },
    });
  }
  const nodeIds = new Set(nodes.map(node => node.id));
  const edges: MapEdge[] = graph.edges.filter(edge => nodeIds.has(edge.source) && nodeIds.has(edge.target)).map(edge => ({
    id: edge.id, sourceNodeId: edge.source, targetNodeId: edge.target, label: '',
    style: 'solid' as const, arrowStyle: 'directed' as const, colorHex: null,
  }));
  return {
    document: {
      id: CONTAINMENT_ID, title: t('文档包含关系', 'Document Containment'), folderId: null, parentMapId: null,
      mapKind: 'topology', nodes, edges, sortOrder: 0, createdAt: 0, updatedAt: 0,
    },
    targets, titles,
    counts: { containers: containers.length, entities: ranked.length, edges: edges.length },
  };
}

export function ContainmentWorkspace({ translate: t, onBackToMaps }: Props) {
  const revision = useWorkspaceStore(state => state.revision);
  const [graph, setGraph] = useState<ContainmentGraph | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState<'home' | 'view'>('home');
  const [collapsed, setCollapsed] = usePersistedFlag('note.ui.mapHeaderCollapsed', false);
  const [selection, setSelection] = useState<Selection>(null);
  const [moved, setMoved] = useState<Record<string, Point>>({});
  const canvas = useRef<MapCanvasHandle>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    loadContainmentGraph().then(result => {
      if (!active) return;
      setGraph(result); setError(null); setLoading(false);
    }).catch((cause: unknown) => {
      if (!active) return;
      setError(errorText(cause)); setLoading(false);
    });
    return () => { active = false; };
  }, [revision, attempt]);

  const layout = useMemo(() => layoutContainment(graph ?? { containers: [], entities: [], edges: [] }, moved, t), [graph, moved, t]);
  const { document, targets, titles, counts } = layout;

  const openTarget = useCallback((nodeId: string) => {
    const target = targets.get(nodeId);
    if (!target) return;
    const section = target.type === 'container'
      ? target.kind === 'note' ? 'notes' : 'pages'
      : target.subtype === 'mindMap' ? 'map' : target.subtype === 'canvas' ? 'artboard' : 'pad';
    void withWorkspaceWriteBarrier(() => { useWorkspaceStore.getState().navigateTo(section, target.entityId); })
      .catch((cause: unknown) => { if (mounted.current) setError(errorText(cause)); });
  }, [targets]);

  const selectedNode = selection?.kind === 'node' ? document.nodes.find(node => node.id === selection.id) ?? null : null;
  const selectedTarget = selection?.kind === 'node' ? targets.get(selection.id) : undefined;

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229 || isTextInput(event.target)) return;
    const modifier = primaryModifier(event), key = event.key.toLowerCase();
    if (modifier && ['+', '=', '-', '0'].includes(key)) {
      event.preventDefault(); event.stopPropagation();
      if (key === '0') canvas.current?.fit(); else canvas.current?.zoom(key === '-' ? -0.15 : 0.15);
    } else if (event.key === 'Enter' && selection?.kind === 'node') {
      event.preventDefault(); event.stopPropagation(); openTarget(selection.id);
    } else if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); setSelection(null);
    }
  };

  const tabs: Array<{ key: 'home' | 'view'; zh: string; en: string }> = [
    { key: 'home', zh: '开始', en: 'Home' },
    { key: 'view', zh: '视图', en: 'View' },
  ];
  const refresh = () => { setMoved({}); setAttempt(value => value + 1); };
  const hasGraph = document.nodes.length > 0;

  return <div className="map-wps">
    <header className="map-wps-header" onContextMenu={event => { if (!isTextInput(event.target)) event.preventDefault(); }}>
      <div className="map-wps-title-row">
        <div className="map-wps-title-group">
          <span className="map-wps-mark ax-tone-blue" aria-hidden="true"><TopologySymbol size={18} strokeWidth={1.9} /></span>
          <h2>{t('文档包含关系', 'Document Containment')}</h2>
          <span className="map-header-count">{counts.containers} {t('篇文档', 'documents')} · {counts.entities} {t('个图形', 'diagrams')} · {counts.edges} {t('条包含关系', 'relations')}</span>
        </div>
        <div className="map-wps-tabs" role="tablist" aria-label={t('文档包含关系功能区', 'Containment Ribbon')}>
          {tabs.map(item => <button key={item.key} type="button" role="tab" aria-selected={tab === item.key}
            className={'map-wps-tab' + (tab === item.key ? ' is-active' : '')}
            onClick={() => { setTab(item.key); if (collapsed) setCollapsed(false); }}
            onDoubleClick={() => setCollapsed(!collapsed)}>{t(item.zh, item.en)}</button>)}
        </div>
        <div className="map-wps-side">
          {collapsed && <button type="button" className="ax-toolbar-collapse map-wps-collapse" aria-expanded={false}
            title={t('展开功能区工具栏', 'Expand Ribbon')} aria-label={t('展开功能区工具栏', 'Expand Ribbon')} onClick={() => setCollapsed(false)}>
            <ChevronDown size={15} strokeWidth={2} aria-hidden="true" /><span>{t('展开', 'Expand')}</span>
          </button>}
          <button type="button" className="map-wps-side-btn ax-tone-blue" disabled={loading}
            title={t('重新扫描文档包含关系', 'Rescan document containment')} onClick={refresh}>
            <RefreshCw size={14} strokeWidth={1.9} aria-hidden="true" /><span>{t('刷新', 'Refresh')}</span>
          </button>
          <button type="button" className="map-wps-side-btn ax-tone-indigo" title={t('返回我的图谱', 'Back to My Graphs')} onClick={onBackToMaps}>
            <TopologySymbol size={14} strokeWidth={1.9} aria-hidden="true" /><span>{t('我的图谱', 'My Graphs')}</span>
          </button>
        </div>
      </div>
      {!collapsed && <div className="map-wps-ribbon" role="tabpanel" aria-label={t(`${tabs.find(item => item.key === tab)?.zh ?? '开始'}选项卡`, 'Ribbon tools')}>
        <div className="map-wps-ribbon-scroll">
          {tab === 'home' && <>
            <MapRibbonGroup caption={t('扫描', 'Scan')}>
              <MapRibbonButton icon={<RefreshCw size={17} />} tone="blue" label={t('刷新', 'Refresh')} title={t('重新扫描所有文档的包含关系', 'Rescan containment across all documents')} disabled={loading} onClick={refresh} />
              <MapRibbonButton icon={<TopologySymbol size={17} strokeWidth={1.8} />} tone="indigo" label={t('我的图谱', 'My Graphs')} title={t('返回我创建的图谱', 'Back to authored graphs')} onClick={onBackToMaps} />
            </MapRibbonGroup>
            <MapRibbonGroup caption={t('选中文档', 'Selection')}>
              <MapRibbonButton icon={<FileText size={17} />} tone="green" label={t('打开', 'Open')} title={t('打开选中的文档或图形（双击或 Enter）', 'Open selected document or diagram (double-click or Enter)')}
                disabled={!selectedTarget} onClick={() => { if (selection?.kind === 'node') openTarget(selection.id); }} />
            </MapRibbonGroup>
            <div className="map-rb-legend" aria-label={t('图例', 'Legend')}>
              {([
                ['note', t('笔记 / 页面', 'Note / Page')], ['mindMap', t('思维导图', 'Mind Map')],
                ['flowchart', t('流程图', 'Flowchart')], ['canvas', t('画板', 'Artboard')],
              ] as const).map(([kind, label]) => {
                const meta = SUBTYPE_META[kind];
                const Glyph = meta.icon;
                return <span key={kind} className={`map-rb-legend-item ax-tone-${meta.tone}`}><Glyph size={13} aria-hidden="true" />{label}</span>;
              })}
            </div>
          </>}
          {tab === 'view' && <>
            <MapRibbonGroup caption={t('缩放与布局', 'Zoom & Layout')}>
              <MapRibbonButton icon={<MapFitSymbol size={17} strokeWidth={1.7} />} tone="teal" label={t('适应画布', 'Fit')} title={t('适应画布 (Ctrl+0)', 'Fit to view (Ctrl+0)')} disabled={!hasGraph} onClick={() => canvas.current?.fit()} />
              <MapRibbonButton icon={<ZoomIn size={17} />} tone="teal" label={t('放大', 'Zoom In')} title={t('放大 (Ctrl++)', 'Zoom in (Ctrl++)')} disabled={!hasGraph} onClick={() => canvas.current?.zoom(0.15)} />
              <MapRibbonButton icon={<ZoomOut size={17} />} tone="teal" label={t('缩小', 'Zoom Out')} title={t('缩小 (Ctrl+-)', 'Zoom out (Ctrl+-)')} disabled={!hasGraph} onClick={() => canvas.current?.zoom(-0.15)} />
              <MapRibbonButton icon={<RefreshCw size={17} />} tone="blue" label={t('还原位置', 'Reset Layout')} title={t('还原拖动过的节点位置', 'Restore dragged nodes')} disabled={!Object.keys(moved).length} onClick={() => setMoved({})} />
            </MapRibbonGroup>
          </>}
        </div>
        <button type="button" className="map-wps-ribbon-collapse" title={t('收起功能区工具栏', 'Collapse Ribbon')} aria-label={t('收起功能区工具栏', 'Collapse Ribbon')}
          aria-expanded={true} onClick={() => setCollapsed(true)}><ChevronUp size={16} strokeWidth={2} aria-hidden="true" /><span>{t('收起', 'Collapse')}</span></button>
      </div>}
    </header>
    {error && <div className="map-error" role="alert"><span>{error}</span>
      <button type="button" onClick={() => setAttempt(value => value + 1)}>{t('重试', 'Retry')}</button>
    </div>}
    {loading && !graph ? <div className="map-workspace-empty" role="status">{t('正在分析文档包含关系…', 'Analyzing document containment…')}</div>
      : !hasGraph && !loading ? <div className="map-workspace-empty ax-containment-empty">
        <span className="ax-tone-orange"><TopologySymbol size={36} strokeWidth={1.2} /></span>
        <h2>{t('暂无文档包含关系', 'No Document Containment Yet')}</h2>
        <p>{t('在笔记或块页面中插入思维导图、流程图或画板后，这里会自动显示「文档 → 图形」的包含关系。', 'Insert a mind map, flowchart or artboard into a note or block page and the document → diagram containment appears here automatically.')}</p>
      </div>
      : hasGraph ? <div className="map-workspace-content ax-containment-content">
        <MapCanvas ref={canvas} map={document} selection={selection} editing={null} openNoteNodeId={null} translate={t} bindingTitles={EMPTY_BINDINGS}
          onSelect={setSelection}
          onEdit={next => { if (next?.kind === 'node') openTarget(next.id); }}
          onRenameNode={() => undefined} onRenameEdge={() => undefined}
          onMoveNode={(id, point) => setMoved(current => ({ ...current, [id]: point }))}
          onCreateNode={() => undefined} onConnect={() => undefined} onOpenNote={() => undefined}
          onContext={(_point, nodeId) => { if (nodeId) setSelection({ kind: 'node', id: nodeId }); }}
          onKeyDown={onKeyDown} />
        {selectedNode && selectedTarget && <div className="ax-containment-inspect" role="status">
          <span className={`ax-containment-inspect-kind ax-tone-${selectedTarget.type === 'container' ? 'blue' : SUBTYPE_META[selectedTarget.subtype].tone}`}>
            {selectedTarget.type === 'container' ? <FileText size={13} aria-hidden="true" /> : (() => { const Icon = SUBTYPE_META[selectedTarget.subtype].icon; return <Icon size={13} aria-hidden="true" />; })()}
            {selectedTarget.type === 'container' ? (selectedTarget.kind === 'note' ? t('笔记', 'Note') : t('块页面', 'Block Page')) : t({ mindMap: '思维导图', flowchart: '流程图', canvas: '画板' }[selectedTarget.subtype], { mindMap: 'Mind Map', flowchart: 'Flowchart', canvas: 'Artboard' }[selectedTarget.subtype])}
          </span>
          <strong title={titles.get(selectedNode.id)}>{titles.get(selectedNode.id)}</strong>
          <button type="button" className="map-button is-primary" onClick={() => openTarget(selectedNode.id)}>{t('打开', 'Open')}</button>
        </div>}
        <p className="ax-containment-hint">{t('双击节点打开对应文档；拖动节点可临时整理视角，不会修改图谱。', 'Double-click a node to open it; dragging only rearranges your view and never edits a graph.')}</p>
      </div>
      : <div className="map-workspace-empty" role="status">{t('正在分析文档包含关系…', 'Analyzing document containment…')}</div>}
  </div>;
}

const EMPTY_BINDINGS: ReadonlyMap<string, string> = new Map();

export function MapRibbonGroup({ caption, children }: { caption: string; children: ReactNode }) {
  return <div className="map-rb-group"><div className="map-rb-group-items">{children}</div><span className="map-rb-group-caption">{caption}</span></div>;
}

export function MapRibbonButton({ icon, label, title, tone, disabled, primary, onClick }: {
  icon: ReactNode; label: string; title: string; tone: string; disabled?: boolean; primary?: boolean; onClick: () => void;
}) {
  return <button type="button" className={`map-rb-btn ax-tone-${tone} map-rb-toned${primary ? ' is-primary' : ''}`} title={title} aria-label={title} disabled={disabled} onClick={onClick}>
    <span className="map-rb-icon" aria-hidden="true">{icon}</span><span className="map-rb-label">{label}</span>
  </button>;
}

export default ContainmentWorkspace;