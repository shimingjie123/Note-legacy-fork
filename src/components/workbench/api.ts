import { request } from '../../api';
import type {
  WorkbenchDayPoints, WorkbenchFocusRecord, WorkbenchHabit, WorkbenchKnowledge, WorkbenchOverview,
  WorkbenchPoints, WorkbenchProject, WorkbenchProposal, WorkbenchReview, WorkbenchTodo,
} from './types';

const DAY_ZERO: WorkbenchDayPoints = {
  date: '', total: 0, todo: 0, todoCount: 0, project: 0, projectCount: 0,
  review: 0, reviewDone: false, focus: 0, focusCount: 0, focusMinutes: 0,
};

const POINTS_ZERO: WorkbenchPoints = {
  today: DAY_ZERO, history: [], weekTotal: 0, monthTotal: 0, allTotal: 0, activeStreak: 0,
  level: 1, levelCurrent: 0, levelNext: 300, levelPercent: 0, rules: { todo: 40, project: 20, review: 16, focus: 10 },
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function list<T>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function dayPoints(value: unknown): WorkbenchDayPoints {
  const row = asRecord(value);
  return {
    date: str(row.date), total: num(row.total), todo: num(row.todo), todoCount: num(row.todoCount),
    project: num(row.project), projectCount: num(row.projectCount), review: num(row.review), reviewDone: row.reviewDone === true,
    focus: num(row.focus), focusCount: num(row.focusCount), focusMinutes: num(row.focusMinutes),
  };
}

export function normalizeOverview(raw: unknown): WorkbenchOverview {
  const value = asRecord(raw);
  const points = asRecord(value.points);
  const focus = asRecord(value.focus);
  const ready = value.ready === true;
  const databases: Record<string, string> = {};
  for (const [key, id] of Object.entries(asRecord(value.databases))) if (typeof id === 'string') databases[key] = id;
  return {
    ready,
    date: str(value.date),
    today: str(value.today, str(value.date)),
    isToday: value.isToday === true,
    now: num(value.now, Date.now() / 1000),
    databases,
    todos: list<WorkbenchTodo>(value.todos),
    projects: list<WorkbenchProject>(value.projects),
    habits: list<WorkbenchHabit>(value.habits),
    knowledge: list<WorkbenchKnowledge>(value.knowledge),
    review: value.review && typeof value.review === 'object' ? value.review as WorkbenchReview : null,
    reviews: list<WorkbenchReview>(value.reviews),
    proposals: list<WorkbenchProposal>(value.proposals),
    proposalsResolved: list<WorkbenchProposal>(value.proposalsResolved),
    focus: {
      todayMinutes: num(focus.todayMinutes), todaySessions: num(focus.todaySessions),
      weekMinutes: num(focus.weekMinutes), recent: list<WorkbenchFocusRecord>(focus.recent),
    },
    points: {
      today: dayPoints(points.today ?? { date: value.date }),
      history: list<unknown>(points.history).map(dayPoints),
      weekTotal: num(points.weekTotal), monthTotal: num(points.monthTotal), allTotal: num(points.allTotal),
      activeStreak: num(points.activeStreak), level: Math.max(1, num(points.level, 1)),
      levelCurrent: num(points.levelCurrent), levelNext: num(points.levelNext, 300), levelPercent: num(points.levelPercent),
      rules: { todo: num(asRecord(points.rules).todo, 40), project: num(asRecord(points.rules).project, 20), review: num(asRecord(points.rules).review, 16), focus: num(asRecord(points.rules).focus, 10) },
    },
    ...(ready ? {} : { points: POINTS_ZERO }),
  };
}

export const workbenchApi = {
  bootstrap: () => request<unknown>('workbench.bootstrap', {}),
  overview: async (date?: string | null) => normalizeOverview(await request<unknown>('workbench.overview', date ? { date } : {})),

  todoCreate: (input: { title: string; plannedDate?: string | null; important?: boolean; urgent?: boolean; projectId?: string | null }) =>
    request<{ id: string }>('workbench.todo.create', input),
  todoUpdate: (input: { id: string; title?: string; notes?: string; plannedDate?: string | null; important?: boolean; urgent?: boolean; projectId?: string | null }) =>
    request<WorkbenchTodo>('workbench.todo.update', input),
  todoToggle: (id: string, completed: boolean) => request<WorkbenchTodo>('workbench.todo.toggle', { id, completed }),
  todoDelete: (id: string) => request<unknown>('workbench.todo.delete', { id }),

  projectCreate: (input: { title: string; colorHex?: string; targetDate?: string | null; notes?: string }) =>
    request<{ id: string }>('workbench.project.create', input),
  projectUpdate: (input: { id: string; title?: string; notes?: string; status?: string; targetDate?: string | null; colorHex?: string }) =>
    request<unknown>('workbench.project.update', input),
  projectDelete: (id: string) => request<unknown>('workbench.project.delete', { id }),

  focusRecord: (input: { itemId?: string | null; title?: string; minutes: number; startedAt?: number; endedAt?: number }) =>
    request<unknown>('workbench.focus.record', input),

  habitCreate: (input: { title: string; colorHex?: string }) => request<{ id: string }>('workbench.habit.create', input),
  habitDelete: (id: string) => request<unknown>('workbench.habit.delete', { id }),
  habitToggle: (habitId: string, date: string) => request<{ checked: boolean }>('workbench.habit.toggle', { habitId, date }),

  reviewSave: (input: { date: string; reason: string; adjust: string }) =>
    request<{ pageId: string | null; proposalsCreated: number }>('workbench.review.save', input),

  proposalCreate: (input: { text: string; type?: string; targetDate?: string; itemId?: string | null; sourceDate?: string }) =>
    request<{ added: boolean; proposal: WorkbenchProposal }>('workbench.proposal.create', input),
  proposalApply: (id: string) => request<{ applied: boolean }>('workbench.proposal.apply', { id }),
  proposalDismiss: (id: string) => request<unknown>('workbench.proposal.dismiss', { id }),

  knowledgeCreate: (input: { title: string; domain?: string }) => request<{ id: string }>('workbench.knowledge.create', input),
  knowledgeUpdate: (input: { id: string; title?: string; domain?: string }) => request<unknown>('workbench.knowledge.update', input),
  knowledgeDelete: (id: string) => request<unknown>('workbench.knowledge.delete', { id }),
};