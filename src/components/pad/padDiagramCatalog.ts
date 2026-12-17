import {
  Binary, Boxes, ChartColumn, ChartScatter, CircleDot, ClipboardCheck, Database, GanttChartSquare, GitBranch,
  Grid2x2, History, Layers, MessagesSquare, Network, PieChart, Route, Users, Waypoints, Workflow,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type PadCodeDiagramType =
  | 'sequence'
  | 'architecture'
  | 'flowchart'
  | 'usecase'
  | 'class'
  | 'er'
  | 'state'
  | 'c4'
  | 'requirement'
  | 'git'
  | 'gantt'
  | 'timeline'
  | 'packet'
  | 'block'
  | 'journey'
  | 'quadrant'
  | 'xychart'
  | 'sankey'
  | 'pie';

export type PadDiagramCategory = 'se' | 'eng' | 'biz';

export interface PadDiagramSnippet {
  labelZh: string;
  labelEn: string;
  /** Appended to the end of the current source (starts with a newline). */
  code: string;
}

export interface PadCodeDiagramSpec {
  type: PadCodeDiagramType;
  category: PadDiagramCategory;
  engine: 'mermaid' | 'usecase';
  icon: LucideIcon;
  labelZh: string;
  labelEn: string;
  defaultTitleZh: string;
  defaultTitleEn: string;
  descZh: string;
  descEn: string;
  accentHex: string;
  snippets: PadDiagramSnippet[];
}

export const PAD_DIAGRAM_CATEGORIES: readonly { id: PadDiagramCategory; labelZh: string; labelEn: string }[] = [
  { id: 'se', labelZh: '软件工程 · UML 与架构', labelEn: 'Software Engineering & UML' },
  { id: 'eng', labelZh: '研发工程与计划', labelEn: 'Engineering & Planning' },
  { id: 'biz', labelZh: '产品与数据分析', labelEn: 'Product & Analytics' },
];

export const PAD_CODE_DIAGRAM_SPECS: readonly PadCodeDiagramSpec[] = [
  {
    type: 'sequence',
    category: 'se',
    engine: 'mermaid',
    icon: MessagesSquare,
    labelZh: '时序图',
    labelEn: 'Sequence Diagram',
    defaultTitleZh: '时序图',
    defaultTitleEn: 'Sequence Diagram',
    descZh: '对象与服务之间按时间顺序的消息交互',
    descEn: 'Time-ordered message interactions across participants',
    accentHex: '#2563EB',
    snippets: [
      { labelZh: '异步调用', labelEn: 'Async Call', code: '\n  Client->>Server: 发起异步请求\n  Server-->>Client: 202 Accepted' },
      { labelZh: '条件分支', labelEn: 'Alt Branch', code: '\n  alt 校验通过\n    Server-->>Client: 200 OK\n  else 校验失败\n    Server-->>Client: 401 未授权\n  end' },
      { labelZh: '循环片段', labelEn: 'Loop', code: '\n  loop 每 5 秒轮询\n    Client->>Server: GET /status\n    Server-->>Client: 返回进度\n  end' },
      { labelZh: '说明备注', labelEn: 'Note', code: '\n  Note over Client,Server: 幂等键保证重试安全' },
    ],
  },
  {
    type: 'architecture',
    category: 'se',
    engine: 'mermaid',
    icon: Network,
    labelZh: '架构图',
    labelEn: 'Architecture Diagram',
    defaultTitleZh: '系统架构图',
    defaultTitleEn: 'System Architecture',
    descZh: '分层、网关、消息队列与存储拓扑',
    descEn: 'Layered services, gateway, queue & storage topology',
    accentHex: '#0D9488',
    snippets: [
      { labelZh: '子域分层', labelEn: 'Layer Group', code: '\n  subgraph NewLayer["服务层"]\n    SvcA["工作节点 A"]\n    SvcB["工作节点 B"]\n  end' },
      { labelZh: '数据库节点', labelEn: 'Database', code: '\n  DB2[("PostgreSQL 主库")]' },
      { labelZh: '消息队列', labelEn: 'Queue', code: '\n  MQ[["消息队列 (Kafka)"]]' },
      { labelZh: '调用关系', labelEn: 'Link', code: '\n  SvcA --> DB2' },
    ],
  },
  {
    type: 'flowchart',
    category: 'se',
    engine: 'mermaid',
    icon: Workflow,
    labelZh: '流程图',
    labelEn: 'Flowchart',
    defaultTitleZh: '流程图',
    defaultTitleEn: 'Flowchart',
    descZh: '业务流程、算法分支与决策路径',
    descEn: 'Process steps, decisions & execution paths',
    accentHex: '#D97706',
    snippets: [
      { labelZh: '判断菱形', labelEn: 'Decision', code: '\n  Check{条件是否满足?}\n  Check -- 是 --> NextStep[继续处理]\n  Check -- 否 --> Fallback[异常兜底]' },
      { labelZh: '处理步骤', labelEn: 'Process Step', code: '\n  NextStep --> Finish([流程结束])' },
      { labelZh: '圆角起止', labelEn: 'Terminator', code: '\n  Begin([新流程开始])' },
      { labelZh: '数据存储', labelEn: 'Data Store', code: '\n  Store[(本地数据库)]' },
    ],
  },
  {
    type: 'usecase',
    category: 'se',
    engine: 'usecase',
    icon: Users,
    labelZh: '用例图',
    labelEn: 'Use Case Diagram',
    defaultTitleZh: 'UML 用例图',
    defaultTitleEn: 'UML Use Case Diagram',
    descZh: 'UML 参与者小人、系统边界、用例椭圆与包含/扩展关系',
    descEn: 'UML actors, system boundary, use-case ovals & include/extend',
    accentHex: '#7C3AED',
    snippets: [
      { labelZh: '参与者', labelEn: 'Actor', code: '\n  actor A3 "外部服务" right' },
      { labelZh: '用例椭圆', labelEn: 'Use Case', code: '\n  usecase UC6 "导出报告"' },
      { labelZh: '包含关系', labelEn: '<<include>>', code: '\n  UC1 ..> UC4 : <<include>>' },
      { labelZh: '关联关系', labelEn: 'Association', code: '\n  U1 -- UC6' },
    ],
  },
  {
    type: 'class',
    category: 'se',
    engine: 'mermaid',
    icon: Boxes,
    labelZh: '类图',
    labelEn: 'Class Diagram',
    defaultTitleZh: 'UML 类图',
    defaultTitleEn: 'UML Class Diagram',
    descZh: '类结构、接口、继承、组合与方法签名',
    descEn: 'Classes, interfaces, inheritance & composition',
    accentHex: '#4F46E5',
    snippets: [
      { labelZh: '新类定义', labelEn: 'Class', code: '\n  class RenderService {\n    +String theme\n    +render(source) Svg\n  }' },
      { labelZh: '枚举类型', labelEn: 'Enumeration', code: '\n  class Theme {\n    <<enumeration>>\n    WARM\n    DARK\n  }' },
      { labelZh: '继承关系', labelEn: 'Inheritance', code: '\n  WorkspaceDocument <|-- RenderService' },
      { labelZh: '组合关系', labelEn: 'Composition', code: '\n  CodeDiagramPad "1" *-- "1" Theme : uses' },
    ],
  },
  {
    type: 'er',
    category: 'se',
    engine: 'mermaid',
    icon: Database,
    labelZh: 'ER 数据库图',
    labelEn: 'ER Diagram',
    defaultTitleZh: 'ER 数据库关系图',
    defaultTitleEn: 'ER Database Diagram',
    descZh: '数据表字段、主外键与基数关系建模',
    descEn: 'Database entities, keys & cardinality',
    accentHex: '#0284C7',
    snippets: [
      { labelZh: '新数据表', labelEn: 'Entity', code: '\n  TAG {\n    uuid id PK\n    string name UK\n    uuid note_id FK\n  }' },
      { labelZh: '一对多关系', labelEn: 'Relation', code: '\n  NOTE ||--o{ TAG : labels' },
      { labelZh: '主外键说明', labelEn: 'Keys', code: '\n  NOTE_TAG {\n    uuid note_id PK, FK\n    uuid tag_id PK, FK\n  }' },
    ],
  },
  {
    type: 'state',
    category: 'se',
    engine: 'mermaid',
    icon: CircleDot,
    labelZh: '状态机图',
    labelEn: 'State Diagram',
    defaultTitleZh: '状态机图',
    defaultTitleEn: 'State Machine Diagram',
    descZh: '有限状态机、生命周期流转与复合状态',
    descEn: 'Finite state transitions & composite states',
    accentHex: '#EA580C',
    snippets: [
      { labelZh: '状态转换', labelEn: 'Transition', code: '\n  Archived --> Published : 恢复发布' },
      { labelZh: '复合状态', labelEn: 'Composite State', code: '\n  state 编辑中 {\n    [*] --> 输入\n    输入 --> 自动保存 : 停顿 1 秒\n    自动保存 --> 输入 : 继续输入\n  }' },
      { labelZh: '并行分支', labelEn: 'Choice', code: '\n  state 校验结论 <<choice>>\n  Reviewing --> 校验结论\n  校验结论 --> Approved : 通过\n  校验结论 --> Draft : 驳回' },
    ],
  },
  {
    type: 'c4',
    category: 'se',
    engine: 'mermaid',
    icon: Layers,
    labelZh: 'C4 系统架构图',
    labelEn: 'C4 Architecture',
    defaultTitleZh: 'C4 系统上下文图',
    defaultTitleEn: 'C4 System Context',
    descZh: 'C4 标准的上下文与容器级软件架构视图',
    descEn: 'C4 Context & Container software architecture',
    accentHex: '#0F766E',
    snippets: [
      { labelZh: '容器组件', labelEn: 'Container', code: '\n  Container(worker, "后台索引服务", "Rust", "异步构建全文检索索引")' },
      { labelZh: '外部系统', labelEn: 'External System', code: '\n  System_Ext(cdn, "对象存储", "保存附件与导出产物")' },
      { labelZh: '调用关系', labelEn: 'Relationship', code: '\n  Rel(worker, store, "读取附件", "本地文件 API")' },
    ],
  },
  {
    type: 'requirement',
    category: 'se',
    engine: 'mermaid',
    icon: ClipboardCheck,
    labelZh: '需求追溯图',
    labelEn: 'Requirement Diagram',
    defaultTitleZh: 'SysML 需求图',
    defaultTitleEn: 'Requirement Diagram',
    descZh: '软件需求分解、验证关系与风险等级',
    descEn: 'Requirements traceability & verification links',
    accentHex: '#9333EA',
    snippets: [
      { labelZh: '新需求', labelEn: 'Requirement', code: '\n  requirement p95_latency {\n    id: 3\n    text: 一千节点画布交互保持流畅\n    risk: medium\n    verifymethod: test\n  }' },
      { labelZh: '验证元素', labelEn: 'Test Element', code: '\n  element stress_test {\n    type: test\n  }\n  stress_test - verifies -> p95_latency' },
    ],
  },
  {
    type: 'git',
    category: 'eng',
    engine: 'mermaid',
    icon: GitBranch,
    labelZh: 'Git 分支图',
    labelEn: 'Git Graph',
    defaultTitleZh: 'Git 分支工作流',
    defaultTitleEn: 'Git Branch Graph',
    descZh: '主干开发、特性分支、合并与发布标签',
    descEn: 'Branches, commits, merges & release tags',
    accentHex: '#B45309',
    snippets: [
      { labelZh: '新分支提交', labelEn: 'Branch', code: '\n  branch hotfix/login\n  checkout hotfix/login\n  commit id: "fix-session"\n  checkout main\n  merge hotfix/login' },
      { labelZh: '发布标签', labelEn: 'Tag', code: '\n  commit id: "bump-version" tag: "v2.2.0"' },
      { labelZh: '空提交', labelEn: 'Empty Commit', code: '\n  commit id: "trigger-ci" type: HIGHLIGHT' },
    ],
  },
  {
    type: 'gantt',
    category: 'eng',
    engine: 'mermaid',
    icon: GanttChartSquare,
    labelZh: '甘特图',
    labelEn: 'Gantt Chart',
    defaultTitleZh: '项目甘特图',
    defaultTitleEn: 'Project Gantt Chart',
    descZh: '研发排期、阶段里程碑与任务依赖',
    descEn: 'Project milestones, durations & dependencies',
    accentHex: '#059669',
    snippets: [
      { labelZh: '新任务', labelEn: 'Task', code: '\n  回归测试与缺陷修复 :c2, after c1, 3d' },
      { labelZh: '关键任务', labelEn: 'Critical Task', code: '\n  性能压测 :crit, b3, after b1, 2d' },
      { labelZh: '里程碑', labelEn: 'Milestone', code: '\n  正式发版 :milestone, m1, after c2, 0d' },
    ],
  },
  {
    type: 'timeline',
    category: 'eng',
    engine: 'mermaid',
    icon: History,
    labelZh: '时间轴',
    labelEn: 'Timeline',
    defaultTitleZh: '产品路线时间轴',
    defaultTitleEn: 'Roadmap Timeline',
    descZh: '版本演进、里程碑与事件编年',
    descEn: 'Chronological roadmap & milestone timeline',
    accentHex: '#0891B2',
    snippets: [
      { labelZh: '新阶段', labelEn: 'Period', code: '\n  2027 Q1 : 移动端伴侣应用\n          : 离线增量同步' },
      { labelZh: '补充事件', labelEn: 'Event', code: '\n          : 插件市场开放' },
    ],
  },
  {
    type: 'packet',
    category: 'eng',
    engine: 'mermaid',
    icon: Binary,
    labelZh: '协议数据包图',
    labelEn: 'Packet Diagram',
    defaultTitleZh: '网络协议帧结构',
    defaultTitleEn: 'Network Packet Layout',
    descZh: '按比特位精确展示网络 / 二进制协议头部',
    descEn: 'Bit-level binary & network protocol header',
    accentHex: '#4338CA',
    snippets: [
      { labelZh: '选项字段', labelEn: 'Options', code: '\n  160-191: "Options (可变长度)"' },
      { labelZh: '数据载荷', labelEn: 'Payload', code: '\n  192-255: "应用层数据载荷"' },
    ],
  },
  {
    type: 'block',
    category: 'eng',
    engine: 'mermaid',
    icon: Grid2x2,
    labelZh: '系统框图',
    labelEn: 'Block Diagram',
    defaultTitleZh: '系统模块框图',
    defaultTitleEn: 'System Block Diagram',
    descZh: '网格对齐的硬件 / 系统结构模块布局',
    descEn: 'Grid-aligned hardware & system block layout',
    accentHex: '#6D28D9',
    snippets: [
      { labelZh: '新模块', labelEn: 'Block', code: '\n  Monitor["监控与告警"]' },
      { labelZh: '跨列模块', labelEn: 'Wide Block', code: '\n  Bus["事件总线"]:3' },
      { labelZh: '模块连线', labelEn: 'Link', code: '\n  Monitor --> Core' },
    ],
  },
  {
    type: 'journey',
    category: 'biz',
    engine: 'mermaid',
    icon: Route,
    labelZh: '用户旅程图',
    labelEn: 'User Journey',
    defaultTitleZh: '用户旅程图',
    defaultTitleEn: 'User Journey Map',
    descZh: '用户全链路触点与体验满意度评分',
    descEn: 'End-to-end UX touchpoints & satisfaction',
    accentHex: '#DB2777',
    snippets: [
      { labelZh: '新阶段与触点', labelEn: 'Stage & Step', code: '\n  section 持续使用\n    每日回顾知识图谱: 5: 用户\n    邀请团队成员协作: 4: 用户, 管理员' },
    ],
  },
  {
    type: 'quadrant',
    category: 'biz',
    engine: 'mermaid',
    icon: ChartScatter,
    labelZh: '象限分析图',
    labelEn: 'Quadrant Chart',
    defaultTitleZh: '四象限优先级图',
    defaultTitleEn: 'Priority Quadrant Chart',
    descZh: '优先级矩阵、竞品定位与投入产出评估',
    descEn: 'Priority matrix & impact-vs-effort quadrants',
    accentHex: '#CA8A04',
    snippets: [
      { labelZh: '新数据点', labelEn: 'Data Point', code: '\n  AI 自动摘要: [0.52, 0.78]' },
      { labelZh: '刻度标签', labelEn: 'Axis', code: '\n  %% 修改 x-axis / y-axis 可调整四个端点标签' },
    ],
  },
  {
    type: 'xychart',
    category: 'biz',
    engine: 'mermaid',
    icon: ChartColumn,
    labelZh: '折线 / 柱状图',
    labelEn: 'XY Chart',
    defaultTitleZh: '趋势柱折线图',
    defaultTitleEn: 'XY Bar & Line Chart',
    descZh: '指标增长趋势、对比柱状与折线叠加',
    descEn: 'Bar and line charts for quantitative metrics',
    accentHex: '#2563EB',
    snippets: [
      { labelZh: '对比柱状', labelEn: 'Second Bar', code: '\n  bar [260, 380, 510, 690, 840, 990]' },
      { labelZh: '目标折线', labelEn: 'Target Line', code: '\n  line [360, 520, 680, 840, 1000, 1160]' },
    ],
  },
  {
    type: 'sankey',
    category: 'biz',
    engine: 'mermaid',
    icon: Waypoints,
    labelZh: '桑基流向图',
    labelEn: 'Sankey Diagram',
    defaultTitleZh: '流量桑基图',
    defaultTitleEn: 'Sankey Flow Diagram',
    descZh: '资源分配、漏斗转化与流量去向比例',
    descEn: 'Proportional flows across stages & resources',
    accentHex: '#16A34A',
    snippets: [
      { labelZh: '新增流向', labelEn: 'New Flow', code: '\n  Pad,DesignDoc,6' },
      { labelZh: '新增下游', labelEn: 'Downstream', code: '\n  Slides,Export,10\n  DesignDoc,Export,28' },
    ],
  },
  {
    type: 'pie',
    category: 'biz',
    engine: 'mermaid',
    icon: PieChart,
    labelZh: '饼图',
    labelEn: 'Pie Chart',
    defaultTitleZh: '占比分布饼图',
    defaultTitleEn: 'Distribution Pie Chart',
    descZh: '占比结构与分类统计可视化',
    descEn: 'Proportional breakdown pie chart',
    accentHex: '#E11D48',
    snippets: [
      { labelZh: '新增分类', labelEn: 'New Slice', code: '\n  "其他内容" : 8' },
    ],
  },
];

const SPEC_MAP = new Map<PadCodeDiagramType, PadCodeDiagramSpec>(
  PAD_CODE_DIAGRAM_SPECS.map(spec => [spec.type, spec]),
);

export function getPadDiagramSpec(type: string | null | undefined): PadCodeDiagramSpec {
  if (type && SPEC_MAP.has(type as PadCodeDiagramType)) {
    return SPEC_MAP.get(type as PadCodeDiagramType)!;
  }
  return PAD_CODE_DIAGRAM_SPECS[0];
}

export function starterPadDiagramCode(type: PadCodeDiagramType, isChinese: boolean): string {
  switch (type) {
    case 'sequence':
      return isChinese
        ? `sequenceDiagram
  autonumber
  actor User as 用户
  participant Client as 客户端 UI
  participant Gateway as API 网关
  participant Core as 核心引擎
  participant DB as SQLite WAL

  User->>Client: 发起保存操作
  Client->>Gateway: POST /rpc (带版本令牌)
  Gateway->>Core: 校验权限与乐观锁
  alt 校验通过
    Core->>DB: 开启写事务并提交
    DB-->>Core: 返回新版本号
    Core-->>Gateway: 200 OK
    Gateway-->>Client: 更新本地状态
  else 版本冲突
    Core-->>Client: 409 Conflict (触发自动合并)
  end`
        : `sequenceDiagram
  autonumber
  actor User as User
  participant Client as Desktop UI
  participant Gateway as RPC Gateway
  participant Core as Core Engine
  participant DB as SQLite WAL

  User->>Client: Save document
  Client->>Gateway: POST /rpc (expectedUpdatedAt)
  Gateway->>Core: Validate auth & optimistic lock
  alt Valid
    Core->>DB: Commit WAL transaction
    DB-->>Core: New revision
    Core-->>Gateway: 200 OK
    Gateway-->>Client: Sync UI state
  else Conflict
    Core-->>Client: 409 Conflict (reconcile)
  end`;

    case 'architecture':
      return isChinese
        ? `flowchart LR
  subgraph Client["客户端展示层"]
    Desktop["桌面端 (Tauri + React)"]
    CLI["note CLI 工具"]
  end

  subgraph Edge["接入与编排层"]
    Gateway["统一鉴权与 RPC 路由"]
    Scheduler["任务调度器"]
  end

  subgraph Core["核心领域引擎 (Rust)"]
    NotesCore["笔记与块页面引擎"]
    CanvasCore["画板与图表引擎"]
    MindCore["思维导图布局引擎"]
  end

  subgraph Storage["本地持久化层"]
    FTS[("FTS5 全文检索")]
    SQLite[("SQLite WAL")]
    Files[("附件资源存储")]
  end

  Desktop --> Gateway
  CLI --> Gateway
  Gateway --> NotesCore
  Gateway --> CanvasCore
  Gateway --> MindCore
  Scheduler --> MindCore
  NotesCore --> FTS
  NotesCore --> SQLite
  CanvasCore --> SQLite
  MindCore --> SQLite
  MindCore --> Files`
        : `flowchart LR
  subgraph Client["Presentation Layer"]
    Desktop["Desktop App (Tauri + React)"]
    CLI["note CLI"]
  end

  subgraph Edge["Gateway & Orchestration"]
    Gateway["Auth & RPC Router"]
    Scheduler["Task Scheduler"]
  end

  subgraph Core["Core Domain Engines (Rust)"]
    NotesCore["Notes & Block Pages"]
    CanvasCore["Pad & Diagram Engine"]
    MindCore["Mind Map Layout Engine"]
  end

  subgraph Storage["Local Persistence"]
    FTS[("FTS5 Search Index")]
    SQLite[("SQLite WAL")]
    Files[("Attachment Store")]
  end

  Desktop --> Gateway
  CLI --> Gateway
  Gateway --> NotesCore
  Gateway --> CanvasCore
  Gateway --> MindCore
  Scheduler --> MindCore
  NotesCore --> FTS
  NotesCore --> SQLite
  CanvasCore --> SQLite
  MindCore --> SQLite
  MindCore --> Files`;

    case 'flowchart':
      return isChinese
        ? `flowchart LR
  Start([开始]) --> Valid{参数校验}
  Valid -- 否 --> Err[返回错误码]
  Valid -- 是 --> Cache{命中缓存?}
  Cache -- 是 --> Return[返回结果]
  Cache -- 否 --> Compute[执行计算]
  Compute --> Persist[(写入存储)]
  Persist --> Return`
        : `flowchart LR
  Start([Start]) --> Valid{Valid?}
  Valid -- No --> Err[Return Error]
  Valid -- Yes --> Cache{Cache Hit?}
  Cache -- Yes --> Return[Return Result]
  Cache -- No --> Compute[Run Engine]
  Compute --> Persist[(Persist)]
  Persist --> Return`;

    case 'usecase':
      return isChinese
        ? `usecaseDiagram
  system "Note 知识工作台"

  actor U1 "知识创作者" left
  actor U2 "研发工程师" left
  actor A1 "AI 协作者" right

  usecase UC1 "撰写笔记与公式"
  usecase UC2 "绘制软件工程图表"
  usecase UC3 "构建思维导图与拓扑"
  usecase UC4 "本地加密与备份"
  usecase UC5 "通过 CLI 检索与写入"

  U1 -- UC1
  U1 -- UC3
  U2 -- UC2
  U2 -- UC3
  U2 -- UC5
  A1 -- UC5
  UC1 ..> UC4 : <<include>>
  UC2 ..> UC1 : <<extend>>`
        : `usecaseDiagram
  system "Note Knowledge Workbench"

  actor U1 "Researcher" left
  actor U2 "Software Engineer" left
  actor A1 "AI Agent" right

  usecase UC1 "Author Notes & Math"
  usecase UC2 "Render SE Diagrams"
  usecase UC3 "Build Mind Maps"
  usecase UC4 "Local Encryption & Backup"
  usecase UC5 "Query & Sync via CLI"

  U1 -- UC1
  U1 -- UC3
  U2 -- UC2
  U2 -- UC3
  U2 -- UC5
  A1 -- UC5
  UC1 ..> UC4 : <<include>>
  UC2 ..> UC1 : <<extend>>`;

    case 'class':
      return `classDiagram
  direction LR
  class WorkspaceDocument {
    <<abstract>>
    +String id
    +String title
    +DateTime updatedAt
    +save() Result
    +duplicate() WorkspaceDocument
  }
  class NoteDocument {
    +Segment[] segments
    +Boolean isLocked
    +renderPreview() String
  }
  class CodeDiagramPad {
    +String diagramType
    +String codeSource
    +renderSvg() String
  }
  class MindMapSheet {
    +Topic root
    +String skeleton
    +computeLayout() SheetLayout
  }
  WorkspaceDocument <|-- NoteDocument
  WorkspaceDocument <|-- CodeDiagramPad
  WorkspaceDocument <|-- MindMapSheet
  MindMapSheet "1" o-- "*" NoteDocument : binds`;

    case 'er':
      return `erDiagram
  FOLDER ||--o{ NOTE : contains
  FOLDER ||--o{ PAD_DIAGRAM : organizes
  TOPOLOGY_MAP }o--o{ NOTE : binds

  FOLDER {
    uuid id PK
    string name
    uuid parent_id FK
  }
  NOTE {
    uuid id PK
    string title
    boolean is_locked
  }
  PAD_DIAGRAM {
    uuid id PK
    string diagram_type
    text code_source
  }
  TOPOLOGY_MAP {
    uuid id PK
    string map_kind
    uuid root_note_id FK
  }`;

    case 'state':
      return isChinese
        ? `stateDiagram-v2
  [*] --> 草稿 : 新建
  草稿 --> 评审中 : 提交评审
  评审中 --> 草稿 : 退回修改
  评审中 --> 已发布 : 审核通过
  已发布 --> 已归档 : 归档封存
  已归档 --> [*]`
        : `stateDiagram-v2
  [*] --> Draft : Create
  Draft --> Reviewing : Submit
  Reviewing --> Draft : Rework
  Reviewing --> Published : Approve
  Published --> Archived : Archive
  Archived --> [*]`;

    case 'c4':
      return isChinese
        ? `C4Context
  title Note 平台系统上下文图
  Person(user, "知识工作者", "在本地撰写笔记、图表与思维导图")
  System(note, "Note Note", "本地优先的桌面端与 CLI 知识工作台")
  System_Ext(git, "Git / 云同步", "可选的加密备份与版本管理")
  Rel(user, note, "使用", "桌面界面 / CLI")
  Rel(note, git, "备份快照", "HTTPS / SSH")`
        : `C4Context
  title System Context - Note Platform
  Person(user, "Knowledge Worker", "Authors notes, diagrams, and mind maps locally.")
  System(note, "Note Note", "Local-first desktop & CLI knowledge workbench.")
  System_Ext(git, "Git / Cloud Sync", "Optional encrypted backup & version control.")
  Rel(user, note, "Uses", "Desktop UI / CLI")
  Rel(note, git, "Backs up snapshots", "HTTPS / SSH")`;

    case 'requirement':
      return isChinese
        ? `requirementDiagram
  requirement offline_first {
    id: 1
    text: Diagrams render offline with zero network calls
    risk: low
    verifymethod: test
  }
  functionalRequirement infinite_nesting {
    id: 2
    text: Notes Pads and Maps support arbitrary nesting
    risk: medium
    verifymethod: demonstration
  }
  element diagram_studio {
    type: component
  }
  diagram_studio - satisfies -> offline_first
  diagram_studio - satisfies -> infinite_nesting`
        : `requirementDiagram
  requirement offline_first {
    id: 1
    text: Diagrams render offline with zero network calls
    risk: low
    verifymethod: test
  }
  functionalRequirement infinite_nesting {
    id: 2
    text: Notes Pads and Maps support arbitrary nesting
    risk: medium
    verifymethod: demonstration
  }
  element diagram_studio {
    type: component
  }
  diagram_studio - satisfies -> offline_first
  diagram_studio - satisfies -> infinite_nesting`;

    case 'git':
      return `gitGraph
  commit id: "init"
  branch feat/mindmap
  checkout feat/mindmap
  commit id: "rust-engine"
  commit id: "canvas-ui"
  checkout main
  merge feat/mindmap tag: "v2.0.5"
  branch feat/code-diagrams
  checkout feat/code-diagrams
  commit id: "mermaid-studio"
  commit id: "uml-usecase"
  checkout main
  merge feat/code-diagrams tag: "v2.1.0"`;

    case 'gantt':
      return isChinese
        ? `gantt
  title 版本研发排期计划
  dateFormat YYYY-MM-DD
  axisFormat %m-%d
  tickInterval 3day
  section 架构设计
  数据模型与迁移      :done, a1, 2026-12-01, 3d
  统一侧栏交互规范    :done, a2, after a1, 2d
  section 核心实现
  代码绘图工作台      :active, b1, after a2, 4d
  多格式渲染管线      :b2, after a2, 3d
  section 验收发布
  真实用户视觉验收    :c1, after b1, 2d
  打包签名与安装      :milestone, after c1, 0d`
        : `gantt
  title Release Delivery Schedule
  dateFormat YYYY-MM-DD
  axisFormat %m-%d
  tickInterval 3day
  section Architecture
  Schema & Migrations   :done, a1, 2026-12-01, 3d
  Unified Sidebar Spec  :done, a2, after a1, 2d
  section Implementation
  Code Diagram Studio   :active, b1, after a2, 4d
  Render Pipeline       :b2, after a2, 3d
  section Verification
  Visual E2E Acceptance :c1, after b1, 2d
  Build & Ship          :milestone, after c1, 0d`;

    case 'timeline':
      return isChinese
        ? `timeline
  title Note Note 演进路线
  2026 Q1 : 本地 SQLite WAL 引擎
          : 富文本 + KaTeX 公式
  2026 Q2 : Draw.io 节点流画板
          : 多视图块页面数据库
  2026 Q3 : 知识拓扑图谱分屏直编
          : 原生 Rust 思维导图引擎
  2026 Q4 : 统一三视图无限嵌套
          : 软件工程代码绘图 + HTML 渲染`
        : `timeline
  title Note Note Roadmap
  2026 Q1 : Local SQLite WAL Engine
          : Rich Notes + Live KaTeX Math
  2026 Q2 : Interactive Node Flow Pad
          : Multi-View Block Pages & Databases
  2026 Q3 : Topology Map Split Editing
          : Native Rust Mind Map Engine
  2026 Q4 : Unified Infinite Nesting
          : Full SE Code Diagrams + HTML Live`;

    case 'packet':
      return isChinese
        ? `packet-beta
  title TCP 报文头部 (前 160 比特)
  0-15: "源端口"
  16-31: "目的端口"
  32-63: "序列号"
  64-95: "确认号"
  96-99: "数据偏移"
  100-105: "保留位"
  106-111: "控制标志位"
  112-127: "窗口大小"
  128-143: "校验和"
  144-159: "紧急指针"`
        : `packet-beta
  title TCP Header (First 160 Bits)
  0-15: "Source Port"
  16-31: "Destination Port"
  32-63: "Sequence Number"
  64-95: "Acknowledgment Number"
  96-99: "Data Offset"
  100-105: "Reserved"
  106-111: "Flags"
  112-127: "Window Size"
  128-143: "Checksum"
  144-159: "Urgent Pointer"`;

    case 'block':
      return isChinese
        ? `block-beta
  columns 3
  Frontend["React 19 界面层"]:3
  space:3
  Notes["笔记工作台"] Pad["代码绘图工作台"] Map["导图与拓扑"]
  space:3
  Core["Rust 核心引擎"]:3
  SQLite[("SQLite WAL + FTS5")]:3
  Frontend --> Notes
  Frontend --> Pad
  Frontend --> Map
  Notes --> Core
  Pad --> Core
  Map --> Core
  Core --> SQLite`
        : `block-beta
  columns 3
  Frontend["React 19 UI Layer"]:3
  space:3
  Notes["Notes Studio"] Pad["Code Diagram Studio"] Map["MindMap & Topology"]
  space:3
  Core["Rust Core Engine"]:3
  SQLite[("SQLite WAL + FTS5")]:3
  Frontend --> Notes
  Frontend --> Pad
  Frontend --> Map
  Notes --> Core
  Pad --> Core
  Map --> Core
  Core --> SQLite`;

    case 'journey':
      return isChinese
        ? `journey
  title 工程师撰写架构文档旅程
  section 收集与拆解
    用思维导图梳理结构: 5: 工程师
    节点绑定详细笔记: 5: 工程师
  section 图表与设计
    选择时序图与架构图模板: 5: 工程师
    编写代码并即时预览导出: 5: 工程师
  section 评审与交付
    用 HTML 页面呈现交互原型: 4: 工程师, 评审人`
        : `journey
  title Engineer Architecture Spec Workflow
  section Structure
    Outline ideas in Mind Map: 5: Engineer
    Bind notes to map topics: 5: Engineer
  section Diagrams
    Pick Sequence & Architecture: 5: Engineer
    Live-render & export SVG: 5: Engineer
  section Review
    Share interactive HTML preview: 4: Engineer, Reviewer`;

    case 'quadrant':
      return isChinese
        ? `quadrantChart
  title 功能价值与实现成本象限
  x-axis 实现成本低 --> 实现成本高
  y-axis 用户价值低 --> 用户价值高
  quadrant-1 战略重点
  quadrant-2 立即交付
  quadrant-3 暂缓观察
  quadrant-4 按需优化
  HTML 实时渲染: [0.18, 0.88]
  软件工程代码绘图: [0.36, 0.92]
  统一无限嵌套: [0.28, 0.74]
  原生思维导图: [0.66, 0.90]
  协作冲突合并: [0.80, 0.66]`
        : `quadrantChart
  title Feature Impact vs Effort
  x-axis Low Effort --> High Effort
  y-axis Low Impact --> High Impact
  quadrant-1 Strategic Bets
  quadrant-2 Quick Wins
  quadrant-3 Deprioritize
  quadrant-4 Fill-ins
  HTML Live Studio: [0.18, 0.88]
  SE Code Diagrams: [0.36, 0.92]
  Infinite Nesting: [0.28, 0.74]
  Native Mind Map: [0.66, 0.90]
  CRDT Sync: [0.80, 0.66]`;

    case 'xychart':
      return isChinese
        ? `xychart-beta
  title "月度活跃工作流数量"
  x-axis [W1, W2, W3, W4, W5, W6]
  y-axis "活跃数" 0 --> 1200
  bar [320, 460, 590, 780, 940, 1120]
  line [300, 430, 560, 740, 910, 1080]`
        : `xychart-beta
  title "Monthly Active Workflows"
  x-axis [Jan, Feb, Mar, Apr, May, Jun]
  y-axis "Sessions" 0 --> 1200
  bar [320, 460, 590, 780, 940, 1120]
  line [300, 430, 560, 740, 910, 1080]`;

    case 'sankey':
      return isChinese
        ? `sankey-beta
  Research,Notes,45
  Research,MindMap,35
  Research,Pad,20
  Notes,DesignDoc,30
  Notes,Slides,15
  MindMap,Architecture,25
  MindMap,DesignDoc,10
  Pad,Architecture,20`
        : `sankey-beta
  Research,Notes,45
  Research,MindMap,35
  Research,Pad,20
  Notes,DesignDoc,30
  Notes,Slides,15
  MindMap,Architecture,25
  MindMap,DesignDoc,10
  Pad,Architecture,20`;

    case 'pie':
      return isChinese
        ? `pie showData
  title 知识库内容构成
  "富文本笔记" : 42
  "代码工程图 (Pad)" : 26
  "思维导图与拓扑" : 20
  "HTML / LaTeX 页面" : 12`
        : `pie showData
  title Knowledge Base Breakdown
  "Notes & Pages" : 42
  "Code Diagrams (Pad)" : 26
  "Maps & Mind Maps" : 20
  "HTML / LaTeX Studios" : 12`;
  }
}