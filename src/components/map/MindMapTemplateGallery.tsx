import type { ReactNode } from 'react';
import { TemplateChooser } from '../common/TemplateChooser';
import type { TemplateChooserItem } from '../common/TemplateChooser';
import { MIND_MAP_TEMPLATES, mindMapTemplate } from './mindmapTemplates';
import type { MindMapTemplateId } from './mindmapTemplates';

const CATEGORIES = [
  { id: 'recommend', zh: '推荐', en: 'Recommended' },
  { id: 'blank', zh: '空白', en: 'Blank' },
  { id: 'work', zh: '工作与管理', en: 'Work & Management' },
  { id: 'study', zh: '学习与思考', en: 'Study & Thinking' },
  { id: 'analysis', zh: '分析与复盘', en: 'Analysis & Review' },
  { id: 'layout', zh: '版式与类型', en: 'Layouts & Types' },
];

const BRANCH_COLORS = ['#3370FF', '#00A870', '#FF8800', '#7B61FF', '#0EA5E9', '#F54A45'];

function Swatch({ x, y, w, h, color, rx = 7, line = true }: { x: number; y: number; w: number; h: number; color: string; rx?: number; line?: boolean }) {
  return <g>
    <rect x={x} y={y} width={w} height={h} rx={rx} fill={color} fillOpacity=".16" stroke={color} strokeWidth="1.3"/>
    {line && <rect x={x + 10} y={y + h / 2 - 2.5} width={Math.max(14, w - 20)} height="5" rx="2.5" fill={color} fillOpacity=".55"/>}
  </g>;
}

function Skeleton({ children }: { children: ReactNode }) {
  return <svg viewBox="0 0 320 200" role="presentation">{children}</svg>;
}

function RadialPreview({ accent, branches = 4 }: { accent: string; branches?: number }) {
  // Balanced, non-overlapping card slots: 5 branches -> 3 right + 2 left,
  // 4 -> 2 + 2, 3 -> 1 + 2, 2 -> 2 + 0. Cards stay within the 320x200 viewBox.
  const cardH = 28;
  const rightCount = branches >= 5 ? 3 : branches >= 3 ? 2 : 2;
  const leftCount = branches >= 5 ? 2 : branches === 4 ? 2 : branches === 3 ? 1 : 0;
  const slots = (count: number) => count === 3 ? [26, 86, 146] : count === 2 ? [44, 128] : count === 1 ? [86] : [];
  const right = slots(rightCount);
  const left = slots(leftCount);
  const root = { x: 108, y: 82, w: 66, h: 36 };
  const rootMidY = root.y + root.h / 2;
  return <Skeleton>
    {right.map((y, index) => {
      const color = BRANCH_COLORS[index % BRANCH_COLORS.length];
      const cardX = 200, cardW = 86, cy = y + cardH / 2;
      return <g key={`r-${y}`}>
        <path d={`M ${root.x + root.w} ${rootMidY} C 182 ${rootMidY}, 190 ${cy}, ${cardX} ${cy}`} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round"/>
        <Swatch x={cardX} y={y} w={cardW} h={cardH} color={color} rx={8}/>
      </g>;
    })}
    {left.map((y, index) => {
      const color = BRANCH_COLORS[(index + right.length) % BRANCH_COLORS.length];
      const cardX = 16, cardW = 58, cy = y + cardH / 2;
      return <g key={`l-${y}`}>
        <path d={`M ${root.x} ${rootMidY} C 94 ${rootMidY}, 86 ${cy}, ${cardX + cardW} ${cy}`} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round"/>
        <Swatch x={cardX} y={y} w={cardW} h={cardH} color={color} rx={8} line={false}/>
      </g>;
    })}
    <rect x={root.x} y={root.y} width={root.w} height={root.h} rx="12" fill={accent} fillOpacity=".16" stroke={accent} strokeWidth="1.8"/>
    <rect x={root.x + 15} y={rootMidY - 3} width="36" height="6" rx="3" fill={accent} fillOpacity=".7"/>
  </Skeleton>;
}

function LogicPreview({ accent }: { accent: string }) {
  const rows = [30, 76, 122, 164];
  return <Skeleton>
    <Swatch x={18} y={78} w={70} h={44} color={accent} rx={11}/>
    {rows.map((y, index) => <g key={y}>
      <path d={`M88 100 H 112 V ${y + 16} H 136`} fill="none" stroke={BRANCH_COLORS[index % BRANCH_COLORS.length]} strokeWidth="1.8"/>
      <Swatch x={140} y={y} w={72} h={30} color={BRANCH_COLORS[index % BRANCH_COLORS.length]}/>
      <rect x={224} y={y + 5} width={54} height={7} rx="3.5" fill="var(--tc-muted, #CBD5E1)"/>
      <rect x={224} y={y + 18} width={38} height={7} rx="3.5" fill="var(--tc-muted, #CBD5E1)" opacity=".7"/>
    </g>)}
  </Skeleton>;
}

export function MindMapTemplatePreview({ id }: { id: MindMapTemplateId }) {
  const def = mindMapTemplate(id);
  if (id === 'blank') {
    return <Skeleton>
      <path d="M160 96 C 196 64, 220 62, 246 56" fill="none" stroke={BRANCH_COLORS[0]} strokeWidth="2" strokeLinecap="round" strokeDasharray="4 4"/>
      <path d="M160 106 C 196 138, 220 140, 246 146" fill="none" stroke={BRANCH_COLORS[1]} strokeWidth="2" strokeLinecap="round" strokeDasharray="4 4"/>
      <path d="M154 94 C 118 62, 94 60, 68 54" fill="none" stroke={BRANCH_COLORS[2]} strokeWidth="2" strokeLinecap="round" strokeDasharray="4 4"/>
      <path d="M154 108 C 118 140, 94 142, 68 148" fill="none" stroke={BRANCH_COLORS[3]} strokeWidth="2" strokeLinecap="round" strokeDasharray="4 4"/>
      <circle cx="252" cy="54" r="7" fill="none" stroke={BRANCH_COLORS[0]} strokeWidth="1.5" strokeDasharray="3 3"/>
      <circle cx="252" cy="148" r="7" fill="none" stroke={BRANCH_COLORS[1]} strokeWidth="1.5" strokeDasharray="3 3"/>
      <circle cx="62" cy="52" r="7" fill="none" stroke={BRANCH_COLORS[2]} strokeWidth="1.5" strokeDasharray="3 3"/>
      <circle cx="62" cy="150" r="7" fill="none" stroke={BRANCH_COLORS[3]} strokeWidth="1.5" strokeDasharray="3 3"/>
      <rect x="112" y="80" width="96" height="40" rx="14" fill={def.accent} fillOpacity=".16" stroke={def.accent} strokeWidth="1.8" strokeDasharray="6 4"/>
      <rect x="132" y="97" width="56" height="6" rx="3" fill={def.accent} fillOpacity=".7"/>
    </Skeleton>;
  }
  if (def.skeleton === 'organization') {
    return <Skeleton>
      <Swatch x={118} y={20} w={84} h={34} color={def.accent} rx={9}/>
      <path d="M160 54 V 82 M 56 82 H 264 M 56 82 V 106 M 160 82 V 106 M 264 82 V 106" fill="none" stroke="var(--tc-line-strong, #94A3B8)" strokeWidth="1.6"/>
      <Swatch x={18} y={108} w={76} h={28} color="#0EA5E9" rx={8}/>
      <Swatch x={122} y={108} w={76} h={28} color="#7B61FF" rx={8}/>
      <Swatch x={226} y={108} w={76} h={28} color="#00A870" rx={8}/>
      <path d="M160 136 V 152 M 160 152 H 72 M 72 152 V 168 M 160 152 H 248 M 248 152 V 168" fill="none" stroke="var(--tc-line-strong, #94A3B8)" strokeWidth="1.5"/>
      <Swatch x={40} y={168} w={64} h={22} color="#7B61FF" rx={7} line={false}/>
      <Swatch x={216} y={168} w={64} h={22} color="#7B61FF" rx={7} line={false}/>
    </Skeleton>;
  }
  if (def.skeleton.startsWith('timeline')) {
    return <Skeleton>
      <line x1="24" y1="100" x2="296" y2="100" stroke="var(--tc-line-strong, #94A3B8)" strokeWidth="2.5" strokeLinecap="round"/>
      {[52, 124, 196, 268].map((x, index) => <g key={x}>
        <circle cx={x} cy={100} r="8" fill={BRANCH_COLORS[index]} fillOpacity=".22" stroke={BRANCH_COLORS[index]} strokeWidth="2"/>
        <circle cx={x} cy={100} r="3" fill={BRANCH_COLORS[index]}/>
        {index % 2 === 0
          ? <g><line x1={x} y1={92} x2={x} y2={48} stroke="var(--tc-muted, #CBD5E1)" strokeWidth="1.4"/><Swatch x={x - 27} y={22} w={54} h={26} color={BRANCH_COLORS[index]} rx={8}/></g>
          : <g><line x1={x} y1={108} x2={x} y2={150} stroke="var(--tc-muted, #CBD5E1)" strokeWidth="1.4"/><Swatch x={x - 27} y={150} w={54} h={26} color={BRANCH_COLORS[index]} rx={8}/></g>}
      </g>)}
    </Skeleton>;
  }
  if (def.skeleton.startsWith('fishbone')) {
    return <Skeleton>
      <line x1="22" y1="100" x2="252" y2="100" stroke="#8D7B68" strokeWidth="3" strokeLinecap="round"/>
      <path d="M252 100 L 264 90 V 110 Z" fill={def.accent} fillOpacity=".55"/>
      <Swatch x={272} y={86} w={36} h={28} color={def.accent} rx={9}/>
      {[64, 118, 172, 220].map((x, index) => {
        const up = index % 2 === 0;
        const top = up ? 28 : 126;
        return <g key={x}>
          <line x1={x} y1={100} x2={x + 26} y2={up ? 64 : 136} stroke={BRANCH_COLORS[index]} strokeWidth="2"/>
          <Swatch x={x - 10} y={top} w={56} h={24} color={BRANCH_COLORS[index]} rx={7} line={false}/>
        </g>;
      })}
    </Skeleton>;
  }
  if (def.skeleton === 'matrix') {
    return <Skeleton>
      {[
        { x: 38, y: 20, color: '#00A870' }, { x: 166, y: 20, color: '#F54A45' },
        { x: 38, y: 106, color: '#0EA5E9' }, { x: 166, y: 106, color: '#FF8800' },
      ].map(({ x, y, color }) => <g key={`${x}-${y}`}>
        <rect x={x} y={y} width={116} height={74} rx={10} fill={color} fillOpacity=".12" stroke={color} strokeWidth="1.4"/>
        <rect x={x + 12} y={y + 12} width={48} height={7} rx="3.5" fill={color} fillOpacity=".65"/>
        <rect x={x + 12} y={y + 28} width={86} height={6} rx="3" fill={color} fillOpacity=".28"/>
        <rect x={x + 12} y={y + 42} width={70} height={6} rx="3" fill={color} fillOpacity=".22"/>
      </g>)}
    </Skeleton>;
  }
  if (def.skeleton === 'bracket') {
    return <Skeleton>
      <Swatch x={18} y={82} w={78} h={36} color={def.accent} rx={10}/>
      <path d="M104 44 Q 122 100, 104 156" fill="none" stroke="var(--tc-line-strong, #94A3B8)" strokeWidth="2.2" strokeLinecap="round"/>
      <path d="M104 44 H 128 M 104 156 H 128 M 104 100 H 128" fill="none" stroke="var(--tc-line-strong, #94A3B8)" strokeWidth="2"/>
      {[36, 86, 136].map((y, index) => <g key={y}>
        <Swatch x={128} y={y} w={76} h={28} color={BRANCH_COLORS[index]} rx={8}/>
        <rect x={216} y={y + 4} width={64} height={7} rx="3.5" fill="var(--tc-muted, #CBD5E1)"/>
        <rect x={216} y={y + 18} width={46} height={7} rx="3.5" fill="var(--tc-muted, #CBD5E1)" opacity=".7"/>
      </g>)}
    </Skeleton>;
  }
  if (def.skeleton === 'logic') return <LogicPreview accent={def.accent}/>;
  if (id === 'projectPlan' || id === 'studyNotes' || id === 'mindmapClassic') return <RadialPreview accent={def.accent} branches={id === 'mindmapClassic' ? 5 : 4}/>;
  return <RadialPreview accent={def.accent} branches={4}/>;
}

export interface MindMapTemplateGalleryProps {
  t: (zh: string, en: string) => string;
  onClose: () => void;
  onSelect: (templateId: MindMapTemplateId) => Promise<void>;
}

/** Feishu-style mind map template center: type/layout and scenario templates. */
export function MindMapTemplateGallery({ t, onClose, onSelect }: MindMapTemplateGalleryProps) {
  const items: TemplateChooserItem[] = MIND_MAP_TEMPLATES.map((def) => ({
    id: def.id, categories: def.categories, accent: def.accent, zh: def.zh, en: def.en,
    descZh: def.descZh, descEn: def.descEn, preview: <MindMapTemplatePreview id={def.id}/>,
  }));
  return <TemplateChooser
    t={t}
    title={['新建思维导图', 'New Mind Map']}
    description={['先选择导图类型或常用模板，也可以从空白脑图自由发散。', 'Pick a layout or ready-made template, or start from a blank mind map.']}
    categories={CATEGORIES}
    items={items}
    defaultCategory="recommend"
    busyLabel={['正在创建思维导图…', 'Creating mind map…']}
    onClose={onClose}
    onSelect={(id) => onSelect(id as MindMapTemplateId)}
  />;
}

export default MindMapTemplateGallery;