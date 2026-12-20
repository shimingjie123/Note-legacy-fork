import { createTopic } from './mindmapTypes';
import type { MindMapOptions, MindSheet, MindSkeletonKey, MindTopic } from './mindmapTypes';

export type MindMapTemplateId =
  | 'blank' | 'mindmapClassic' | 'projectPlan' | 'meetingNotes' | 'studyNotes' | 'bookNotes'
  | 'orgChart' | 'timeline' | 'fishbone' | 'swot' | 'logicChart' | 'bracketOutline';

type TopicSpec = readonly [string, string] | readonly [string, string, readonly TopicSpec[]];

export interface MindMapTemplateDef {
  id: MindMapTemplateId;
  categories: string[];
  zh: string;
  en: string;
  descZh: string;
  descEn: string;
  accent: string;
  skeleton: MindSkeletonKey;
  theme: string;
  options?: MindMapOptions;
  children: readonly TopicSpec[];
}

const BASE_OPTIONS: MindMapOptions = {
  rainbow: true,
  branchLineWidth: 2,
  branchLineStyle: 'bezier',
  autoBalance: true,
  compact: false,
  numbering: false,
  taperedBranches: true,
};

export const MIND_MAP_TEMPLATES: readonly MindMapTemplateDef[] = [
  {
    id: 'blank', categories: ['recommend', 'blank'], zh: '空白脑图', en: 'Blank Mind Map',
    descZh: '从中心主题开始自由发散，记录任何想法', descEn: 'Start from a central topic and branch out freely',
    accent: '#3370FF', skeleton: 'mindmap', theme: 'warm', children: [],
  },
  {
    id: 'mindmapClassic', categories: ['recommend', 'layout'], zh: '经典思维导图', en: 'Classic Mind Map',
    descZh: '四向发散的彩色分支，适合头脑风暴与知识梳理', descEn: 'Colorful radiating branches for brainstorming and notes',
    accent: '#FF8800', skeleton: 'mindmap', theme: 'warm',
    children: [
      ['主题一', 'Topic 1', [['要点 A', 'Point A'], ['要点 B', 'Point B'], ['要点 C', 'Point C']]],
      ['主题二', 'Topic 2', [['要点 A', 'Point A'], ['要点 B', 'Point B']]],
      ['主题三', 'Topic 3', [['要点 A', 'Point A'], ['要点 B', 'Point B']]],
      ['主题四', 'Topic 4'],
    ],
  },
  {
    id: 'projectPlan', categories: ['recommend', 'work'], zh: '项目规划', en: 'Project Plan',
    descZh: '目标、里程碑、分工与风险一图理清', descEn: 'Goals, milestones, owners and risks in one view',
    accent: '#3370FF', skeleton: 'mindmap', theme: 'ocean',
    children: [
      ['项目目标', 'Goals', [['背景与价值', 'Background & Value'], ['成功标准', 'Success Criteria']]],
      ['里程碑', 'Milestones', [['需求评审', 'Requirements Review'], ['开发与联调', 'Build & Integration'], ['测试验收', 'QA & Acceptance'], ['上线发布', 'Launch']]],
      ['团队分工', 'Team & Owners', [['负责人', 'Owner'], ['核心成员', 'Core Team'], ['协作方', 'Stakeholders']]],
      ['风险与应对', 'Risks & Mitigation', [['潜在风险', 'Risks'], ['应对预案', 'Mitigation Plan']]],
    ],
  },
  {
    id: 'meetingNotes', categories: ['recommend', 'work'], zh: '会议纪要', en: 'Meeting Notes',
    descZh: '议题、结论、待办与负责人清晰记录', descEn: 'Agenda, decisions and action items with owners',
    accent: '#00A870', skeleton: 'logic', theme: 'classic',
    children: [
      ['会议信息', 'Meeting Info', [['时间与地点', 'Time & Place'], ['参会人员', 'Attendees'], ['记录人', 'Note Taker']]],
      ['议题与讨论', 'Agenda & Discussion', [['议题一', 'Topic 1'], ['议题二', 'Topic 2']]],
      ['结论与决策', 'Decisions', [['结论一', 'Decision 1'], ['结论二', 'Decision 2']]],
      ['待办事项', 'Action Items', [['事项 · 负责人 · 截止时间', 'Task · Owner · Due Date']]],
    ],
  },
  {
    id: 'studyNotes', categories: ['recommend', 'study'], zh: '学习笔记', en: 'Study Notes',
    descZh: '章节框架、核心概念与复习清单一步到位', descEn: 'Chapters, key concepts and a review checklist',
    accent: '#0D9488', skeleton: 'mindmap', theme: 'paper',
    children: [
      ['核心概念', 'Key Concepts', [['定义', 'Definition'], ['关键特征', 'Key Traits']]],
      ['知识框架', 'Framework', [['章节一', 'Chapter 1'], ['章节二', 'Chapter 2'], ['章节三', 'Chapter 3']]],
      ['重点与难点', 'Focus & Pitfalls', [['重点内容', 'Key Points'], ['易错点', 'Common Mistakes']]],
      ['复习清单', 'Review Checklist', [['已掌握', 'Mastered'], ['待巩固', 'To Review']]],
    ],
  },
  {
    id: 'bookNotes', categories: ['study'], zh: '读书笔记', en: 'Book Notes',
    descZh: '核心观点、精彩摘录与行动启发', descEn: 'Core ideas, highlights and actionable takeaways',
    accent: '#2F6F4E', skeleton: 'logic', theme: 'forest',
    children: [
      ['一句话总结', 'One-line Summary'],
      ['核心观点', 'Core Ideas', [['观点一', 'Idea 1'], ['观点二', 'Idea 2'], ['观点三', 'Idea 3']]],
      ['精彩摘录', 'Highlights', [['摘录一', 'Quote 1'], ['摘录二', 'Quote 2']]],
      ['我的启发', 'Takeaways', [['可实践的行动', 'Action to Try']]],
    ],
  },
  {
    id: 'orgChart', categories: ['work', 'layout'], zh: '组织架构图', en: 'Organization Chart',
    descZh: '自上而下展示部门、团队与岗位设置', descEn: 'Top-down view of departments, teams and roles',
    accent: '#E11D48', skeleton: 'organization', theme: 'academic', options: { rainbow: false },
    children: [
      ['产品部', 'Product', [['产品经理', 'Product Manager'], ['设计师', 'Designer']]],
      ['研发部', 'Engineering', [['前端组', 'Frontend'], ['后端组', 'Backend'], ['测试组', 'QA']]],
      ['运营部', 'Operations', [['内容运营', 'Content'], ['用户增长', 'Growth']]],
      ['职能支持', 'Functions', [['人力资源', 'HR'], ['财务', 'Finance']]],
    ],
  },
  {
    id: 'timeline', categories: ['recommend', 'work', 'layout'], zh: '项目时间轴', en: 'Project Timeline',
    descZh: '按阶段推进的里程碑路线图', descEn: 'Milestone roadmap organized by phases',
    accent: '#7B61FF', skeleton: 'timelineHorizontal', theme: 'aurora',
    children: [
      ['阶段一 · 启动', 'Phase 1 · Kickoff', [['目标确认', 'Goal Alignment'], ['团队组建', 'Team Setup']]],
      ['阶段二 · 设计', 'Phase 2 · Design', [['需求分析', 'Discovery'], ['方案评审', 'Design Review']]],
      ['阶段三 · 交付', 'Phase 3 · Delivery', [['开发实现', 'Build'], ['测试上线', 'QA & Launch']]],
      ['阶段四 · 复盘', 'Phase 4 · Review', [['数据回顾', 'Metrics Review'], ['迭代计划', 'Next Iteration']]],
    ],
  },
  {
    id: 'fishbone', categories: ['analysis', 'layout'], zh: '鱼骨图', en: 'Fishbone Diagram',
    descZh: '从人、机、料、法、环拆解问题根因', descEn: 'Root-cause analysis across people, machine, material, method and environment',
    accent: '#8D7B68', skeleton: 'fishboneLeft', theme: 'morandi',
    children: [
      ['人', 'People', [['技能不足', 'Skills Gap'], ['协作不畅', 'Coordination']]],
      ['机', 'Machine', [['工具落后', 'Outdated Tools'], ['设备故障', 'Equipment Issues']]],
      ['料', 'Material', [['数据缺失', 'Missing Data'], ['素材不足', 'Missing Assets']]],
      ['法', 'Method', [['流程不清', 'Unclear Process'], ['标准缺失', 'Missing Standards']]],
      ['环', 'Environment', [['时间紧张', 'Time Pressure'], ['环境干扰', 'Distractions']]],
    ],
  },
  {
    id: 'swot', categories: ['analysis', 'layout'], zh: 'SWOT 分析', en: 'SWOT Analysis',
    descZh: '优势、劣势、机会、威胁四象限分析', descEn: 'Strengths, weaknesses, opportunities and threats matrix',
    accent: '#0EA5E9', skeleton: 'matrix', theme: 'ocean', options: { rainbow: false },
    children: [
      ['优势 Strengths', 'Strengths', [['S1 · 核心能力', 'S1 · Core Strengths'], ['S2 · 资源优势', 'S2 · Unique Resources']]],
      ['劣势 Weaknesses', 'Weaknesses', [['W1 · 能力短板', 'W1 · Gaps'], ['W2 · 资源限制', 'W2 · Constraints']]],
      ['机会 Opportunities', 'Opportunities', [['O1 · 市场趋势', 'O1 · Market Trends'], ['O2 · 外部合作', 'O2 · Partnerships']]],
      ['威胁 Threats', 'Threats', [['T1 · 竞争压力', 'T1 · Competition'], ['T2 · 外部风险', 'T2 · External Risks']]],
    ],
  },
  {
    id: 'logicChart', categories: ['layout'], zh: '逻辑结构图', en: 'Logic Chart',
    descZh: '向右展开的层级论点与论据结构', descEn: 'Rightward hierarchy of arguments and evidence',
    accent: '#3370FF', skeleton: 'logic', theme: 'classic',
    children: [
      ['核心观点', 'Main Argument', [['分论点一', 'Point 1', [['论据 1', 'Evidence 1'], ['论据 2', 'Evidence 2']]], ['分论点二', 'Point 2', [['论据 1', 'Evidence 1'], ['论据 2', 'Evidence 2']]], ['分论点三', 'Point 3']]],
    ],
  },
  {
    id: 'bracketOutline', categories: ['layout'], zh: '括号大纲图', en: 'Brace Outline',
    descZh: '用括号层级快速整理提纲与目录', descEn: 'Organize outlines and sections with brace levels',
    accent: '#64748B', skeleton: 'bracket', theme: 'paper',
    children: [
      ['第一部分', 'Part 1', [['要点 1', 'Point 1'], ['要点 2', 'Point 2']]],
      ['第二部分', 'Part 2', [['要点 1', 'Point 1'], ['要点 2', 'Point 2']]],
      ['第三部分', 'Part 3', [['要点 1', 'Point 1']]],
    ],
  },
];

export function mindMapTemplate(id: string): MindMapTemplateDef {
  return MIND_MAP_TEMPLATES.find((entry) => entry.id === id) ?? MIND_MAP_TEMPLATES[0];
}

export function mindMapTemplateTitle(id: MindMapTemplateId, isChinese: boolean): string {
  const def = mindMapTemplate(id);
  return isChinese ? def.zh : def.en;
}

function buildTopic(spec: TopicSpec, isChinese: boolean): MindTopic {
  const [zh, en] = spec;
  const children = spec.length === 3 ? spec[2] : [];
  return createTopic(isChinese ? zh : en, children.map((child) => buildTopic(child, isChinese)));
}

export function createMindSheetFromTemplate(id: string, title: string, isChinese: boolean): MindSheet {
  const def = mindMapTemplate(id);
  const fallback = isChinese ? def.zh : def.en;
  const sheetTitle = title.trim() || fallback;
  const rootTitle = def.id === 'blank' ? (isChinese ? '中心主题' : 'Central Topic') : sheetTitle;
  return {
    id: crypto.randomUUID().toUpperCase(),
    title: sheetTitle,
    skeleton: def.skeleton,
    theme: def.theme,
    options: { ...BASE_OPTIONS, ...(def.options ?? {}) },
    root: createTopic(rootTitle, def.children.map((child) => buildTopic(child, isChinese))),
    floating: [],
    relationships: [],
    boundaries: [],
    summaries: [],
    taperedDefault: true,
  };
}