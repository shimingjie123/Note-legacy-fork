import { useState } from 'react';
import type { ReactNode } from 'react';
import { Columns3, Layers3, Network, PanelsTopLeft, Sigma, SquareDashed } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { TemplateChooser } from '../common/TemplateChooser';
import type { TemplateChooserItem } from '../common/TemplateChooser';
import type { Translate } from './types';

/** These are DrawioBuiltInTemplate IDs, independent of the DSL example catalog. */
export type PadBuiltInTemplateId =
  | 'blankCanvas' | 'basicFlowchart' | 'businessFlowchart' | 'swimlaneFlow' | 'sequenceDiagram'
  | 'stateDiagram' | 'orgChartFlow' | 'scientificPipeline' | 'multiAgentDAG'
  | 'layeredSystemArchitecture' | 'researchPaperMethodology' | 'swimlaneProtocol';

interface TemplateCard {
  id: PadBuiltInTemplateId;
  title: [string, string];
  subtitle: [string, string];
  accent: string;
  Icon: LucideIcon;
  categories: string[];
}

export const templates: readonly TemplateCard[] = [
  { id: 'blankCanvas', title: ['空白流程图', 'Blank Flowchart'], subtitle: ['从空白画布开始，自由拖拽形状与连线', 'Start from a blank canvas and draw freely'], accent: '#3370FF', Icon: SquareDashed, categories: ['recommend', 'blank'] },
  { id: 'basicFlowchart', title: ['基本流程图', 'Basic Flowchart'], subtitle: ['开始、处理、判断与结束的标准流程', 'Standard start, process, decision and end flow'], accent: '#3370FF', Icon: SquareDashed, categories: ['recommend', 'common'] },
  { id: 'businessFlowchart', title: ['业务流程图', 'Business Process Flow'], subtitle: ['从下单、审核到发货签收的端到端流程', 'End-to-end order, review, fulfillment and sign-off flow'], accent: '#00A870', Icon: PanelsTopLeft, categories: ['recommend', 'common'] },
  { id: 'swimlaneFlow', title: ['跨部门泳道图', 'Cross-Functional Swimlane'], subtitle: ['客户、销售与交付团队的职责与协作', 'Responsibilities across customer, sales and delivery lanes'], accent: '#7B61FF', Icon: Columns3, categories: ['recommend', 'common'] },
  { id: 'sequenceDiagram', title: ['交互时序图', 'Sequence Diagram'], subtitle: ['用户、前端、服务与数据库的调用时序', 'Message order across user, app, service and database'], accent: '#0EA5E9', Icon: Network, categories: ['recommend', 'common'] },
  { id: 'stateDiagram', title: ['状态流转图', 'State Machine Diagram'], subtitle: ['草稿、审核、发布与归档的状态变化', 'States and transitions from draft to published and archived'], accent: '#FF8800', Icon: PanelsTopLeft, categories: ['common'] },
  { id: 'orgChartFlow', title: ['组织架构图', 'Organization Chart'], subtitle: ['自上而下展示部门、团队与汇报关系', 'Top-down view of departments, teams and reporting lines'], accent: '#E11D48', Icon: Layers3, categories: ['recommend', 'common'] },
  { id: 'layeredSystemArchitecture', title: ['分层系统架构图', 'Layered System Architecture'], subtitle: ['展现层、核心引擎与存储层清晰分层', 'Presentation, Core Engine, and Storage layers'], accent: '#0D9488', Icon: Layers3, categories: ['recommend', 'academic'] },
  { id: 'scientificPipeline', title: ['科研方法流水线 (MathJax)', 'Scientific Paper Pipeline (MathJax)'], subtitle: ['包含 LaTeX 公式与阶段模块的论文级流程图', 'Publication-ready figure with LaTeX equations & stage modules'], accent: '#2563EB', Icon: Sigma, categories: ['academic'] },
  { id: 'researchPaperMethodology', title: ['研究方法与消融实验', 'Research Methodology & Ablation'], subtitle: ['问题定义、核心方法创新与评估指标矩阵', 'Problem formulation, core methodology, and evaluation matrix'], accent: '#EA580C', Icon: PanelsTopLeft, categories: ['academic'] },
  { id: 'swimlaneProtocol', title: ['跨模块泳道协议流', 'Cross-Module Swimlane Flow'], subtitle: ['多角色泳道与清晰的正交消息路由', 'Multi-actor swimlanes with orthogonal message routing'], accent: '#0284C7', Icon: Columns3, categories: ['academic'] },
  { id: 'multiAgentDAG', title: ['多智能体编排 DAG', 'Multi-Agent Orchestrator DAG'], subtitle: ['规划器 → 并行工作流 → 验证器闭环 DAG', 'Planner → Parallel Workers → Verifier closed-loop DAG'], accent: '#7C3AED', Icon: Network, categories: ['academic'] },
];

const CATEGORIES = [
  { id: 'recommend', zh: '推荐', en: 'Recommended' },
  { id: 'blank', zh: '空白', en: 'Blank' },
  { id: 'common', zh: '常用流程', en: 'Common Flows' },
  { id: 'academic', zh: '进阶与学术', en: 'Advanced & Academic' },
];

const BLUE = '#3370FF';
const GREEN = '#00A870';
const VIOLET = '#7B61FF';
const AMBER = '#FF8800';
const ROSE = '#F54A45';
const SKY = '#0EA5E9';

function Box({ x, y, w, h, fill = '#EEF3FF', stroke = BLUE, rx = 7, label, text = '#1E293B', size = 9 }: { x: number; y: number; w: number; h: number; fill?: string; stroke?: string; rx?: number; label?: string; text?: string; size?: number }) {
  return <g>
    <rect x={x} y={y} width={w} height={h} rx={rx} fill={fill} stroke={stroke} strokeWidth={1.4}/>
    {label && <text x={x + w / 2} y={y + h / 2 + size * .34} textAnchor="middle" fontSize={size} fill={text} fontFamily="PingFang SC, Microsoft YaHei, sans-serif">{label}</text>}
  </g>;
}

function Diamond({ cx, cy, w, h, fill = '#FFF4E5', stroke = AMBER, label, size = 8 }: { cx: number; cy: number; w: number; h: number; fill?: string; stroke?: string; label?: string; size?: number }) {
  const points = `${cx},${cy - h / 2} ${cx + w / 2},${cy} ${cx},${cy + h / 2} ${cx - w / 2},${cy}`;
  return <g>
    <polygon points={points} fill={fill} stroke={stroke} strokeWidth={1.4}/>
    {label && <text x={cx} y={cy + size * .34} textAnchor="middle" fontSize={size} fill="#1E293B" fontFamily="PingFang SC, Microsoft YaHei, sans-serif">{label}</text>}
  </g>;
}

function Arrow({ x1, y1, x2, y2, dashed = false, color = '#64748B', head = true }: { x1: number; y1: number; x2: number; y2: number; dashed?: boolean; color?: string; head?: boolean }) {
  return <g>
    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={1.3} strokeDasharray={dashed ? '4 3' : undefined} markerEnd={head ? 'url(#ax-tpl-arrow)' : undefined}/>
  </g>;
}

function Svg({ children }: { children: ReactNode }) {
  return <svg viewBox="0 0 320 200" role="presentation">
    <defs>
      <marker id="ax-tpl-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#64748B"/>
      </marker>
    </defs>
    {children}
  </svg>;
}

function previewFor(id: PadBuiltInTemplateId): ReactNode {
  if (id === 'blankCanvas') {
    return <Svg>
      <rect x="34" y="28" width="252" height="144" rx="12" fill="none" stroke="#B9CCFF" strokeWidth="1.5" strokeDasharray="6 5"/>
      <line x1="160" y1="82" x2="160" y2="118" stroke="#3370FF" strokeWidth="2.4" strokeLinecap="round"/>
      <line x1="142" y1="100" x2="178" y2="100" stroke="#3370FF" strokeWidth="2.4" strokeLinecap="round"/>
    </Svg>;
  }
  if (id === 'basicFlowchart') {
    return <Svg>
      <Box x={126} y={14} w={68} h={24} rx={12} fill="#EEF3FF" stroke={BLUE} label="开始" size={9}/>
      <Box x={116} y={52} w={88} h={28} fill="#E8F6FD" stroke={SKY} label="填写申请" size={9}/>
      <Diamond cx={160} cy={108} w={82} h={36} label="审批通过？" size={8}/>
      <Box x={52} y={148} w={76} h={26} fill="#E9FAF2" stroke={GREEN} label="执行归档" size={9}/>
      <Box x={190} y={148} w={76} h={26} fill="#FEF0F0" stroke={ROSE} label="修改申请" size={9}/>
      <Arrow x1={160} y1={38} x2={160} y2={52}/>
      <Arrow x1={160} y1={80} x2={160} y2={90}/>
      <Arrow x1={132} y1={122} x2={90} y2={148}/>
      <Arrow x1={188} y1={122} x2={228} y2={148}/>
      <text x="102" y="142" fontSize="8" fill="#64748B">是</text>
      <text x="208" y="142" fontSize="8" fill="#64748B">否</text>
    </Svg>;
  }
  if (id === 'businessFlowchart') {
    return <Svg>
      <Box x={14} y={78} w={58} h={30} fill="#EEF3FF" stroke={BLUE} label="客户下单" size={8}/>
      <Box x={96} y={78} w={58} h={30} fill="#E8F6FD" stroke={SKY} label="订单审核" size={8}/>
      <Diamond cx={202} cy={93} w={64} h={38} label="有货？" size={8}/>
      <Box x={244} y={34} w={62} h={30} fill="#E9FAF2" stroke={GREEN} label="安排发货" size={8}/>
      <Box x={244} y={124} w={62} h={30} fill="#FFF4E5" stroke={AMBER} label="补货采购" size={8}/>
      <Box x={244} y={166} w={62} h={24} fill="#E6FAF7" stroke="#00B8A9" label="客户签收" size={8}/>
      <Arrow x1={72} y1={93} x2={96} y2={93}/>
      <Arrow x1={154} y1={93} x2={170} y2={93}/>
      <Arrow x1={220} y1={74} x2={244} y2={54}/>
      <Arrow x1={224} y1={108} x2={244} y2={136}/>
      <Arrow x1={275} y1={64} x2={275} y2={166}/>
    </Svg>;
  }
  if (id === 'swimlaneFlow') {
    const lanes = [
      { y: 20, title: '客户', fill: '#EEF3FF', stroke: BLUE },
      { y: 74, title: '销售', fill: '#F3F0FF', stroke: VIOLET },
      { y: 128, title: '交付', fill: '#E9FAF2', stroke: GREEN },
    ];
    return <Svg>
      {lanes.map((lane) => <g key={lane.title}>
        <rect x="16" y={lane.y} width="288" height="46" rx="4" fill="#FFFFFF" stroke="#E2E8F0"/>
        <rect x="16" y={lane.y} width="46" height="46" rx="4" fill={lane.fill} stroke={lane.stroke} strokeWidth="1.2"/>
        <text x="39" y={lane.y + 27} textAnchor="middle" fontSize="9" fontWeight="600" fill="#334155">{lane.title}</text>
      </g>)}
      <Box x={78} y={28} w={54} h={24} fill="#EEF3FF" stroke={BLUE} label="提需求" size={8}/>
      <Box x={168} y={28} w={54} h={24} fill="#EEF3FF" stroke={BLUE} label="确认方案" size={8}/>
      <Box x={246} y={28} w={48} h={24} fill="#EEF3FF" stroke={BLUE} label="验收" size={8}/>
      <Box x={120} y={84} w={54} h={24} fill="#F3F0FF" stroke={VIOLET} label="需求评估" size={8}/>
      <Box x={214} y={84} w={54} h={24} fill="#F3F0FF" stroke={VIOLET} label="报价签约" size={8}/>
      <Box x={168} y={138} w={56} h={24} fill="#E9FAF2" stroke={GREEN} label="项目实施" size={8}/>
      <Arrow x1={132} y1={46} x2={132} y2={84} color="#94A3B8"/>
      <Arrow x1={174} y1={96} x2={214} y2={96} color="#94A3B8"/>
      <Arrow x1={222} y1={84} x2={195} y2={52} color="#94A3B8"/>
      <Arrow x1={195} y1={52} x2={196} y2={138} color="#94A3B8"/>
      <Arrow x1={224} y1={150} x2={270} y2={52} color="#94A3B8"/>
    </Svg>;
  }
  if (id === 'sequenceDiagram') {
    return <Svg>
      {[52, 130, 208, 280].map((cx, index) => <g key={cx}>
        <Box x={cx - 32} y={18} w={64} h={24} fill={index % 2 ? '#F3F0FF' : '#EEF3FF'} stroke={index % 2 ? VIOLET : BLUE} label={['用户', '前端', '服务', '数据库'][index]} size={8}/>
        <line x1={cx} y1={44} x2={cx} y2={182} stroke="#94A3B8" strokeWidth="1.2" strokeDasharray="4 4"/>
      </g>)}
      <Arrow x1={52} y1={68} x2={130} y2={68} color="#475569"/>
      <Arrow x1={130} y1={96} x2={208} y2={96} color="#475569"/>
      <Arrow x1={208} y1={124} x2={280} y2={124} color="#475569"/>
      <Arrow x1={280} y1={148} x2={208} y2={148} dashed color="#475569"/>
      <Arrow x1={208} y1={172} x2={130} y2={172} dashed color="#475569"/>
    </Svg>;
  }
  if (id === 'stateDiagram') {
    return <Svg>
      <circle cx="28" cy="100" r="6" fill="#334155"/>
      <Box x={54} y={78} w={62} h={44} rx={20} fill="#EEF3FF" stroke={BLUE} label="草稿" size={9}/>
      <Box x={138} y={78} w={62} h={44} rx={20} fill="#FFF4E5" stroke={AMBER} label="待审核" size={9}/>
      <Box x={224} y={42} w={70} h={44} rx={20} fill="#E9FAF2" stroke={GREEN} label="已发布" size={9}/>
      <Box x={224} y={122} w={70} h={44} rx={20} fill="#FEF0F0" stroke={ROSE} label="已驳回" size={9}/>
      <circle cx="304" cy="64" r="6" fill="#FFFFFF" stroke="#334155" strokeWidth="3"/>
      <Arrow x1={34} y1={100} x2={54} y2={100}/>
      <Arrow x1={116} y1={100} x2={138} y2={100}/>
      <Arrow x1={200} y1={92} x2={230} y2={68}/>
      <Arrow x1={200} y1={110} x2={230} y2={140}/>
      <Arrow x1={224} y1={150} x2={84} y2={122} dashed/>
      <Arrow x1={294} y1={64} x2={304} y2={64}/>
    </Svg>;
  }
  if (id === 'orgChartFlow') {
    return <Svg>
      <Box x={126} y={16} w={68} h={28} fill="#EEF3FF" stroke={BLUE} label="总经理" size={9}/>
      <Box x={34} y={84} w={62} h={28} fill="#E8F6FD" stroke={SKY} label="产品部" size={9}/>
      <Box x={128} y={84} w={64} h={28} fill="#F3F0FF" stroke={VIOLET} label="研发部" size={9}/>
      <Box x={224} y={84} w={64} h={28} fill="#E9FAF2" stroke={GREEN} label="市场部" size={9}/>
      <Box x={18} y={148} w={58} h={24} fill="#E8F6FD" stroke={SKY} label="设计组" size={8}/>
      <Box x={92} y={148} w={58} h={24} fill="#F3F0FF" stroke={VIOLET} label="前端组" size={8}/>
      <Box x={170} y={148} w={58} h={24} fill="#F3F0FF" stroke={VIOLET} label="后端组" size={8}/>
      <Box x={248} y={148} w={58} h={24} fill="#F3F0FF" stroke={VIOLET} label="测试组" size={8}/>
      <path d="M160 44 V64 M65 64 H256 M65 64 V84 M160 64 V84 M256 64 V84" fill="none" stroke="#94A3B8" strokeWidth="1.3"/>
      <path d="M160 112 V130 M47 130 H277 M47 130 V148 M160 130 V148 M277 130 V148" fill="none" stroke="#94A3B8" strokeWidth="1.3"/>
    </Svg>;
  }
  if (id === 'layeredSystemArchitecture') {
    return <Svg>
      <Box x={48} y={26} w={224} h={38} fill="#EEF3FF" stroke={BLUE} label="展现层 · 界面与交互" size={10}/>
      <Box x={48} y={82} w={224} h={38} fill="#F3F0FF" stroke={VIOLET} label="核心引擎 · 业务与融合" size={10}/>
      <Box x={48} y={138} w={224} h={38} fill="#E9FAF2" stroke={GREEN} label="存储层 · 数据与索引" size={10}/>
      <Arrow x1={160} y1={64} x2={160} y2={82} head={false}/>
      <Arrow x1={160} y1={120} x2={160} y2={138} head={false}/>
    </Svg>;
  }
  if (id === 'scientificPipeline') {
    return <Svg>
      <Box x={16} y={78} w={60} h={40} fill="#EEF3FF" stroke={BLUE} label="数据" size={9}/>
      <Box x={94} y={78} w={60} h={40} fill="#F3F0FF" stroke={VIOLET} label="方法" size={9}/>
      <Box x={172} y={78} w={60} h={40} fill="#E9FAF2" stroke={GREEN} label="实验" size={9}/>
      <Box x={250} y={78} w={56} h={40} fill="#FFF4E5" stroke={AMBER} label="评估" size={9}/>
      <Arrow x1={76} y1={98} x2={94} y2={98}/>
      <Arrow x1={154} y1={98} x2={172} y2={98}/>
      <Arrow x1={232} y1={98} x2={250} y2={98}/>
      <text x={122} y={58} textAnchor="middle" fontSize="15" fill="#64748B" fontStyle="italic">∑ ℒ</text>
    </Svg>;
  }
  if (id === 'researchPaperMethodology') {
    return <Svg>
      <Box x={20} y={84} w={62} h={34} fill="#FEF0F0" stroke={ROSE} label="问题定义" size={9}/>
      <Box x={108} y={40} w={62} h={34} fill="#EEF3FF" stroke={BLUE} label="核心方法" size={9}/>
      <Box x={108} y={126} w={62} h={34} fill="#F3F0FF" stroke={VIOLET} label="理论分析" size={9}/>
      <Box x={206} y={84} w={76} h={34} fill="#E9FAF2" stroke={GREEN} label="实验与消融" size={9}/>
      <Arrow x1={82} y1={92} x2={108} y2={62}/>
      <Arrow x1={82} y1={110} x2={108} y2={140}/>
      <Arrow x1={170} y1={62} x2={206} y2={92}/>
      <Arrow x1={170} y1={140} x2={206} y2={110}/>
    </Svg>;
  }
  if (id === 'swimlaneProtocol') {
    return <Svg>
      {[{ x: 26, label: '客户端', fill: '#EEF3FF', stroke: BLUE }, { x: 120, label: '网关', fill: '#E6FAF7', stroke: '#00B8A9' }, { x: 214, label: '服务端', fill: '#E9FAF2', stroke: GREEN }].map((lane) => <g key={lane.x}>
        <rect x={lane.x} y="24" width="80" height="152" rx="9" fill={lane.fill} stroke={lane.stroke} strokeWidth="1.2"/>
        <text x={lane.x + 40} y="44" textAnchor="middle" fontSize="9" fontWeight="600" fill="#334155">{lane.label}</text>
        <Box x={lane.x + 10} y={96} w={60} h={28} fill="#FFFFFF" stroke={lane.stroke} label="请求 / 响应" size={7}/>
      </g>)}
      <Arrow x1={106} y1={110} x2={130} y2={110}/>
      <Arrow x1={200} y1={110} x2={224} y2={110}/>
    </Svg>;
  }
  return <Svg>
    <Box x={20} y={84} w={56} h={32} fill="#F3F0FF" stroke={VIOLET} label="规划器" size={9}/>
    <Box x={108} y={36} w={70} h={30} fill="#EEF3FF" stroke={BLUE} label="Worker A" size={8}/>
    <Box x={108} y={86} w={70} h={30} fill="#EEF3FF" stroke={BLUE} label="Worker B" size={8}/>
    <Box x={108} y={136} w={70} h={30} fill="#EEF3FF" stroke={BLUE} label="Worker C" size={8}/>
    <Box x={214} y={84} w={74} h={32} fill="#E9FAF2" stroke={GREEN} label="验证器" size={9}/>
    <Arrow x1={76} y1={94} x2={108} y2={54}/>
    <Arrow x1={76} y1={100} x2={108} y2={100}/>
    <Arrow x1={76} y1={106} x2={108} y2={146}/>
    <Arrow x1={178} y1={54} x2={214} y2={92}/>
    <Arrow x1={178} y1={100} x2={214} y2={100}/>
    <Arrow x1={178} y1={146} x2={214} y2={108}/>
    <path d="M251 116 C 251 172, 48 172, 48 116" fill="none" stroke="#7B61FF" strokeWidth="1.3" strokeDasharray="4 3"/>
  </Svg>;
}

const ITEMS: TemplateChooserItem[] = templates.map(({ id, title, subtitle, accent, categories }) => ({
  id, categories, accent, zh: title[0], en: title[1], descZh: subtitle[0], descEn: subtitle[1], preview: previewFor(id),
}));

export interface PadTemplateGalleryProps {
  t: Translate;
  onClose: () => void;
  /** Resolve only after the real diagram and optional bound notes have committed. */
  onSelect: (templateId: PadBuiltInTemplateId, createLinkedNotes: boolean) => Promise<void>;
}

/** Feishu-style flowchart template center backed by native Pad templates. */
export function PadTemplateGallery({ t, onClose, onSelect }: PadTemplateGalleryProps) {
  const [createLinked, setCreateLinked] = useState(false);
  return <TemplateChooser
    t={t}
    title={['新建流程图', 'New Flowchart']}
    description={['选择一个常用模板快速开始，或从空白画布自由绘制。', 'Pick a ready-made template to start quickly, or begin with a blank canvas.']}
    categories={CATEGORIES}
    items={ITEMS}
    defaultCategory="recommend"
    busyLabel={['正在创建流程图…', 'Creating flowchart…']}
    checkbox={{ checked: createLinked, onChange: setCreateLinked, label: ['同时为模板中的核心步骤生成关联笔记', 'Also create linked notes for the template steps'] }}
    onClose={onClose}
    onSelect={(id) => onSelect(id as PadBuiltInTemplateId, createLinked)}
  />;
}

export default PadTemplateGallery;