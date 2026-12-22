import { useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { Lightbulb, Plus, Sparkles, Trash2 } from 'lucide-react';
import { workbenchApi } from './api';
import { DOMAIN_COLORS, EmptyState, domainColor, tint } from './bits';
import { formatDayShort, toDay } from './dates';
import { useWorkbenchAction } from './useAction';
import { useWorkbenchStore } from './store';
import type { WorkbenchKnowledge } from './types';

export function KnowledgeView({ onOpenPage }: { onOpenPage?: (pageId: string) => void }) {
  const overview = useWorkbenchStore(state => state.overview);
  const act = useWorkbenchAction();
  const [title, setTitle] = useState('');
  const [domain, setDomain] = useState('');
  const [adding, setAdding] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const groups = useMemo(() => {
    const entries = overview?.knowledge ?? [];
    const order: string[] = [];
    const map = new Map<string, WorkbenchKnowledge[]>();
    for (const entry of entries) {
      if (!map.has(entry.domain)) { map.set(entry.domain, []); order.push(entry.domain); }
      map.get(entry.domain)!.push(entry);
    }
    const domains = order.sort((left, right) => (map.get(right)?.length ?? 0) - (map.get(left)?.length ?? 0) || left.localeCompare(right, 'zh'));
    return { domains, map };
  }, [overview?.knowledge]);

  if (!overview) return null;
  const entries = overview.knowledge;
  const domainNames = groups.domains;

  const submit = async () => {
    const text = title.trim();
    if (!text || adding) return;
    setAdding(true);
    const created = await act(() => workbenchApi.knowledgeCreate({ title: text, domain: domain.trim() || undefined }), '知识条目已创建');
    setAdding(false);
    if (created) { setTitle(''); setDomain(''); }
  };
  const remove = async (entry: WorkbenchKnowledge) => {
    if (removingId !== entry.id) { setRemovingId(entry.id); window.setTimeout(() => setRemovingId(current => current === entry.id ? null : current), 3200); return; }
    await act(() => workbenchApi.knowledgeDelete(entry.id), '已移入最近删除，可从回收站恢复');
    setRemovingId(null);
  };

  return <div className="wb-view">
    <div className="wb-view-head">
      <div>
        <h2 className="wb-section-title">知识</h2>
        <p className="wb-section-sub">每条知识都是 Note 里的一个普通页面，用标签属性区分领域；右侧导图只是这些页面的投影视图。</p>
      </div>
    </div>

    <div className="wb-knowledge-grid">
      <section className="wb-card wb-card-pad">
        <div className="wb-knowledge-form">
          <input className="wb-input is-small" value={title} onChange={event => setTitle(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) void submit(); }}
            placeholder="记录一个概念、方法或灵感…" aria-label="知识条目标题" />
          <div className="wb-knowledge-form-row">
            <input className="wb-input is-small" list="wb-domain-options" value={domain} onChange={event => setDomain(event.target.value)}
              onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) void submit(); }}
              placeholder="领域（可留空）" aria-label="知识领域" />
            <datalist id="wb-domain-options">{domainNames.map(name => <option key={name} value={name} />)}</datalist>
            <button type="button" className="wb-btn is-primary is-small" disabled={!title.trim() || adding} onClick={() => void submit()}><Plus size={14} /> 添加</button>
          </div>
        </div>

        {entries.length === 0
          ? <EmptyState icon={<Lightbulb size={20} />} title="知识库还是空的" hint="先记下一条今天学到的概念，导图会从中心长出枝叶。" />
          : <div className="wb-knowledge-list">
            {groups.domains.map(name => {
              const color = domainColor(name, domainNames);
              return <div key={name} className="wb-domain-group" style={tint(color)}>
                <div className="wb-domain-title"><span className="wb-dot" />{name}<span className="wb-group-count">{groups.map.get(name)?.length ?? 0}</span></div>
                {groups.map.get(name)?.map(entry => <div key={entry.id} className="wb-knowledge-row" role="button" tabIndex={0}
                  title="在笔记中打开这个页面"
                  onClick={() => onOpenPage?.(entry.id)}
                  onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpenPage?.(entry.id); } }}>
                  <span className="wb-knowledge-icon">{entry.icon || '💡'}</span>
                  <span className="wb-knowledge-title">{entry.title}</span>
                  <span className="wb-knowledge-date">{formatDayShort(toDay(new Date(entry.updatedAt * 1000)))}</span>
                  <button type="button" className={'wb-task-action' + (removingId === entry.id ? ' is-confirming' : '')} data-tone="danger"
                    title={removingId === entry.id ? '再点一次移入回收站' : '移入回收站'} aria-label="删除知识条目"
                    onClick={event => { event.stopPropagation(); void remove(entry); }}><Trash2 size={14} /></button>
                </div>)}
              </div>;
            })}
          </div>}
      </section>

      <section className="wb-card wb-card-pad wb-mindmap-card">
        <div className="wb-card-head">
          <span className="wb-card-title"><span className="wb-title-icon" style={tint('#7C5CFC')}><Sparkles size={14} /></span> 灵感枝叶</span>
          <span className="wb-muted wb-small-text">{domainNames.length} 个领域 · {entries.length} 条知识 · 点击节点打开页面</span>
        </div>
        {entries.length === 0
          ? <EmptyState icon={<Sparkles size={20} />} title="导图会在这里展开" hint="根节点是知识库，枝干是领域，叶子是你的页面。" />
          : <MindMap groups={groups} onOpenPage={onOpenPage} />}
      </section>
    </div>
  </div>;
}

function MindMap({ groups, onOpenPage }: {
  groups: { domains: string[]; map: Map<string, WorkbenchKnowledge[]> };
  onOpenPage?: (pageId: string) => void;
}) {
  const width = 660;
  const height = 490;
  const cx = width / 2;
  const cy = height / 2;
  const domains = groups.domains;
  const count = Math.max(1, domains.length);
  // Start at 3 o'clock so two domains sit left/right and use the wide card.
  const rx1 = count <= 2 ? 126 : 138;
  const ry1 = 142;
  const rx2 = 251;
  const ry2 = 184;
  const domainNodes = domains.map((domain, index) => {
    const angle = (index * Math.PI * 2) / count;
    const label = domain.length > 5 ? domain.slice(0, 5) + '…' : domain;
    const boxWidth = Math.max(88, 46 + label.length * 13);
    return {
      domain, label, boxWidth, angle, color: DOMAIN_COLORS[index % DOMAIN_COLORS.length],
      x: cx + Math.cos(angle) * rx1, y: cy + Math.sin(angle) * ry1,
      entries: groups.map.get(domain) ?? [],
    };
  });
  const leaves = domainNodes.flatMap(node => {
    const list = node.entries.slice(0, 8);
    const spread = list.length <= 1 ? 0 : Math.min(1.15, 0.3 * (list.length - 1));
    return list.map((entry, index) => {
      const offset = list.length === 1 ? 0 : -spread / 2 + (spread * index) / (list.length - 1);
      const angle = node.angle + offset;
      const label = entry.title.length > 8 ? entry.title.slice(0, 8) + '…' : entry.title;
      const boxWidth = Math.max(78, Math.min(138, 44 + label.length * 13));
      const rawX = cx + Math.cos(angle) * rx2;
      const x = Math.max(boxWidth / 2 + 8, Math.min(width - boxWidth / 2 - 8, rawX));
      const y = Math.max(28, Math.min(height - 28, cy + Math.sin(angle) * ry2));
      return { entry, label, boxWidth, x, y, parent: node, color: node.color };
    });
  });
  const open = (id: string) => { onOpenPage?.(id); };
  return <svg className="wb-mindmap" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="知识库思维导图投影">
    <defs>
      <linearGradient id="wb-mind-root-grad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#4F6BF6" />
        <stop offset="100%" stopColor="#8A5CF6" />
      </linearGradient>
    </defs>
    <g>
      {domainNodes.map(node => <path key={'link-' + node.domain} className="wb-mind-link" d={curve(cx, cy, node.x, node.y)} style={{ stroke: node.color, strokeWidth: 2.2, opacity: .55 }} />)}
      {leaves.map(({ entry, x, y, parent, color }) => <path key={'leaf-link-' + entry.id} className="wb-mind-link" d={curve(parent.x, parent.y, x, y)} style={{ stroke: color, strokeWidth: 1.6, opacity: .44 }} />)}
    </g>
    <g>
      {leaves.map(({ entry, label, boxWidth, x, y, color }) => <g key={entry.id} className="wb-mind-leaf" role="button" tabIndex={0} style={{ '--node-color': color } as CSSProperties}
        transform={`translate(${(x - boxWidth / 2).toFixed(1)}, ${(y - 14).toFixed(1)})`} onClick={() => open(entry.id)}
        onKeyDown={event => { if (event.key === 'Enter') open(entry.id); }}>
        <rect width={boxWidth} height={28} rx={14} />
        <circle cx={14} cy={14} r={3.4} className="wb-mind-leaf-dot" />
        <text x={boxWidth / 2 + 8} y={18} textAnchor="middle">{label}</text>
        <title>{entry.title} · {entry.domain}</title>
      </g>)}
    </g>
    <g>
      {domainNodes.map(node => <g key={node.domain} className="wb-mind-domain" style={{ '--node-color': node.color } as CSSProperties}
        transform={`translate(${(node.x - node.boxWidth / 2).toFixed(1)}, ${(node.y - 19).toFixed(1)})`}>
        <rect width={node.boxWidth} height={38} rx={19} />
        <circle cx={18} cy={19} r={4.2} className="wb-mind-domain-dot" />
        <text x={node.boxWidth / 2 + 9} y={23.5} textAnchor="middle">{node.label}</text>
        <title>{node.domain} · {node.entries.length} 条</title>
      </g>)}
      <g className="wb-mind-root" transform={`translate(${cx - 66}, ${cy - 29})`}>
        <rect width={132} height={58} rx={18} />
        <text x={66} y={25} textAnchor="middle" className="wb-mind-root-title">知识库</text>
        <text x={66} y={44} textAnchor="middle" className="wb-mind-root-sub">{domains.length} 个领域 · {leaves.length} 条</text>
      </g>
    </g>
  </svg>;
}

function curve(x1: number, y1: number, x2: number, y2: number): string {
  const midX = (x1 + x2) / 2;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${midX.toFixed(1)} ${y1.toFixed(1)}, ${midX.toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}