export type WorkbenchView = 'overview' | 'today' | 'projects' | 'review' | 'habits' | 'knowledge';

export interface WorkbenchTodo {
  id: string;
  title: string;
  notes: string;
  completed: boolean;
  completedAt: number | null;
  completedDate: string | null;
  plannedDate: string | null;
  plannedTs: number | null;
  important: boolean;
  urgent: boolean;
  quadrant: 1 | 2 | 3 | 4;
  priority: number;
  flagged: boolean;
  tags: string[];
  projectId: string | null;
  columnId: string;
  createdAt: number;
  updatedAt: number;
}

export type ProjectStatus = 'active' | 'paused' | 'done';

export interface WorkbenchProject {
  id: string;
  title: string;
  notes: string;
  status: ProjectStatus;
  colorHex: string;
  startDate: string | null;
  targetDate: string | null;
  progress: { total: number; done: number; open: number; percent: number };
  todoIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface WorkbenchHabit {
  id: string;
  title: string;
  colorHex: string;
  doneSelected: boolean;
  streak: number;
  checkedDates: string[];
  totalCheckins: number;
  createdAt: number;
}

export interface WorkbenchKnowledge {
  id: string;
  title: string;
  icon: string;
  domain: string;
  updatedAt: number;
  createdAt: number;
}

export interface WorkbenchReview {
  id: string;
  pageId: string;
  date: string;
  title: string;
  icon?: string;
  reason: string;
  adjust: string;
  nonEmpty: boolean;
  completed?: string;
  pending?: string;
  createdAt: number;
  updatedAt: number;
}

export interface WorkbenchProposal {
  id: string;
  type: 'note' | 'reschedule' | string;
  text: string;
  targetDate: string;
  itemId: string | null;
  sourceDate?: string;
  status: 'pending' | 'applied' | 'dismissed' | string;
  createdAt: number;
  resolvedAt?: number | null;
}

export interface WorkbenchFocusRecord {
  id: string;
  itemId: string | null;
  title: string;
  minutes: number;
  startedAt: number | null;
  endedAt: number | null;
  date: string | null;
  createdAt: number;
}

export interface WorkbenchDayPoints {
  date: string;
  total: number;
  todo: number;
  todoCount: number;
  project: number;
  projectCount: number;
  review: number;
  reviewDone: boolean;
  focus: number;
  focusCount: number;
  focusMinutes: number;
}

export interface WorkbenchPoints {
  today: WorkbenchDayPoints;
  history: WorkbenchDayPoints[];
  weekTotal: number;
  monthTotal: number;
  allTotal: number;
  activeStreak: number;
  level: number;
  levelCurrent: number;
  levelNext: number;
  levelPercent: number;
  rules: { todo: number; project: number; review: number; focus: number };
}

export interface WorkbenchOverview {
  ready: boolean;
  date: string;
  today: string;
  isToday: boolean;
  now: number;
  databases: Record<string, string>;
  todos: WorkbenchTodo[];
  projects: WorkbenchProject[];
  habits: WorkbenchHabit[];
  knowledge: WorkbenchKnowledge[];
  review: WorkbenchReview | null;
  reviews: WorkbenchReview[];
  proposals: WorkbenchProposal[];
  proposalsResolved: WorkbenchProposal[];
  focus: { todayMinutes: number; todaySessions: number; weekMinutes: number; recent: WorkbenchFocusRecord[] };
  points: WorkbenchPoints;
}