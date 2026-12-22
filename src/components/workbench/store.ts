import { create } from 'zustand';
import { workbenchApi } from './api';
import type { WorkbenchOverview, WorkbenchView } from './types';

const TIMER_KEY = 'note.workbench.timer.v1';
const NOTES_KEY = 'note.workbench.notes.v1';

export interface FocusTimer {
  status: 'idle' | 'running' | 'paused';
  durationSec: number;
  /** Absolute epoch milliseconds when the running session ends. */
  endsAt: number | null;
  /** Remaining seconds while paused. */
  remainingSec: number;
  taskId: string | null;
  taskTitle: string;
  /** Epoch milliseconds when the session was first started. */
  startedAt: number | null;
}

export type FlashTone = 'info' | 'success' | 'error';

interface WorkbenchState {
  view: WorkbenchView;
  /** Selected day (YYYY-MM-DD); null follows the real today. */
  date: string | null;
  overview: WorkbenchOverview | null;
  loading: boolean;
  error: string | null;
  flash: { text: string; tone: FlashTone } | null;
  timer: FocusTimer;
  selectedProjectId: string | null;
  groupMode: 'list' | 'quadrant';
  refresh: () => Promise<void>;
  setView: (view: WorkbenchView) => void;
  setDate: (date: string | null) => void;
  setFlash: (text: string, tone?: FlashTone) => void;
  clearFlash: () => void;
  setSelectedProjectId: (id: string | null) => void;
  setGroupMode: (mode: 'list' | 'quadrant') => void;
  startFocus: (task?: { id?: string | null; title?: string } | null, presetSec?: number) => void;
  setFocusPreset: (seconds: number) => void;
  setFocusTask: (task: { id?: string | null; title?: string } | null) => void;
  pauseFocus: () => void;
  resumeFocus: () => void;
  resetFocus: () => void;
  finishFocus: (reason?: 'auto' | 'manual') => Promise<void>;
  hydrateTimer: () => void;
  hydrateNotes: () => void;
  saveNote: (taskId: string, text: string) => void;
  notes: Record<string, string>;
}

const DEFAULT_PRESET = 25 * 60;

function idleTimer(durationSec: number, keepTask?: { taskId: string | null; taskTitle: string }): FocusTimer {
  return {
    status: 'idle', durationSec, endsAt: null, remainingSec: durationSec,
    taskId: keepTask?.taskId ?? null, taskTitle: keepTask?.taskTitle ?? '', startedAt: null,
  };
}

function readTimer(): FocusTimer {
  try {
    const raw = window.localStorage.getItem(TIMER_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<FocusTimer>;
      if (parsed && typeof parsed.durationSec === 'number' && parsed.durationSec > 0) {
        return {
          status: parsed.status === 'running' || parsed.status === 'paused' ? parsed.status : 'idle',
          durationSec: parsed.durationSec,
          endsAt: typeof parsed.endsAt === 'number' ? parsed.endsAt : null,
          remainingSec: typeof parsed.remainingSec === 'number' ? parsed.remainingSec : parsed.durationSec,
          taskId: typeof parsed.taskId === 'string' ? parsed.taskId : null,
          taskTitle: typeof parsed.taskTitle === 'string' ? parsed.taskTitle : '',
          startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : null,
        };
      }
    }
  } catch { /* storage may be unavailable */ }
  return idleTimer(DEFAULT_PRESET);
}

function persistTimer(timer: FocusTimer) {
  try { window.localStorage.setItem(TIMER_KEY, JSON.stringify(timer)); } catch { /* ignore */ }
}

function readNotes(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(NOTES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, string>;
    }
  } catch { /* ignore */ }
  return {};
}

function persistNotes(notes: Record<string, string>) {
  try { window.localStorage.setItem(NOTES_KEY, JSON.stringify(notes)); } catch { /* ignore */ }
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'message' in error) return String((error as { message: unknown }).message);
  return String(error);
}

let bootstrapPromise: Promise<void> | null = null;
let inflightRefresh: Promise<void> | null = null;
let timerHandle: number | undefined;
let flashHandle: number | undefined;
let finishing = false;

function clearTimerHandle() {
  if (timerHandle !== undefined) { window.clearTimeout(timerHandle); timerHandle = undefined; }
}

function scheduleTimer(timer: FocusTimer) {
  clearTimerHandle();
  if (timer.status !== 'running' || !timer.endsAt) return;
  const delay = Math.max(0, timer.endsAt - Date.now());
  timerHandle = window.setTimeout(() => { void useWorkbenchStore.getState().finishFocus('auto'); }, delay + 40);
}

function resetWorkbenchCaches() {
  bootstrapPromise = null;
  inflightRefresh = null;
  clearTimerHandle();
}

export const useWorkbenchStore = create<WorkbenchState>((set, get) => ({
  view: 'overview',
  date: null,
  overview: null,
  loading: false,
  error: null,
  flash: null,
  timer: readTimer(),
  selectedProjectId: null,
  groupMode: 'list',
  notes: {},

  refresh: async () => {
    if (inflightRefresh) return inflightRefresh;
    const run = (async () => {
      set({ loading: get().overview === null, error: null });
      try {
        if (!bootstrapPromise) bootstrapPromise = workbenchApi.bootstrap().then(() => undefined);
        await bootstrapPromise;
        const overview = await workbenchApi.overview(get().date);
        set({ overview, loading: false, error: null });
      } catch (error) {
        bootstrapPromise = null;
        set({ loading: false, error: errorMessage(error) });
      }
    })();
    inflightRefresh = run.finally(() => { inflightRefresh = null; });
    return inflightRefresh;
  },

  setView: (view) => set({ view }),
  setDate: (date) => { set({ date }); void get().refresh(); },
  setFlash: (text, tone = 'info') => {
    if (flashHandle !== undefined) window.clearTimeout(flashHandle);
    set({ flash: { text, tone } });
    flashHandle = window.setTimeout(() => { flashHandle = undefined; set({ flash: null }); }, 4200);
  },
  clearFlash: () => { if (flashHandle !== undefined) { window.clearTimeout(flashHandle); flashHandle = undefined; } set({ flash: null }); },
  setSelectedProjectId: (selectedProjectId) => set({ selectedProjectId }),
  setGroupMode: (groupMode) => set({ groupMode }),

  hydrateTimer: () => {
    const timer = get().timer;
    if (timer.status === 'running' && timer.endsAt !== null) {
      if (timer.endsAt <= Date.now()) { void get().finishFocus('auto'); } else { scheduleTimer(timer); }
    }
  },
  hydrateNotes: () => set({ notes: readNotes() }),
  saveNote: (taskId, text) => {
    const notes = { ...get().notes };
    if (text.trim()) notes[taskId] = text; else delete notes[taskId];
    persistNotes(notes);
    set({ notes });
  },

  startFocus: (task, presetSec) => {
    const current = get().timer;
    const durationSec = presetSec ?? current.durationSec ?? DEFAULT_PRESET;
    const now = Date.now();
    const taskId = task ? (task.id ?? null) : current.taskId;
    const taskTitle = task ? (task.title ?? '') : current.taskTitle;
    const timer: FocusTimer = {
      status: 'running', durationSec, endsAt: now + durationSec * 1000, remainingSec: durationSec,
      taskId, taskTitle, startedAt: now,
    };
    persistTimer(timer);
    set({ timer });
    scheduleTimer(timer);
  },
  setFocusPreset: (seconds) => {
    const current = get().timer;
    if (current.status !== 'idle') return;
    const timer = idleTimer(seconds, { taskId: current.taskId, taskTitle: current.taskTitle });
    persistTimer(timer);
    set({ timer });
  },
  setFocusTask: (task) => {
    const current = get().timer;
    if (current.status !== 'idle') return;
    const timer: FocusTimer = { ...current, taskId: task?.id ?? null, taskTitle: task?.title ?? '' };
    persistTimer(timer);
    set({ timer });
  },
  pauseFocus: () => {
    const current = get().timer;
    if (current.status !== 'running' || !current.endsAt) return;
    const remainingSec = Math.max(0, Math.round((current.endsAt - Date.now()) / 1000));
    clearTimerHandle();
    const timer: FocusTimer = { ...current, status: 'paused', endsAt: null, remainingSec };
    persistTimer(timer);
    set({ timer });
  },
  resumeFocus: () => {
    const current = get().timer;
    if (current.status !== 'paused') return;
    const remaining = current.remainingSec > 0 ? current.remainingSec : current.durationSec;
    const timer: FocusTimer = { ...current, status: 'running', endsAt: Date.now() + remaining * 1000, remainingSec: remaining };
    persistTimer(timer);
    set({ timer });
    scheduleTimer(timer);
  },
  resetFocus: () => {
    const current = get().timer;
    clearTimerHandle();
    const timer = idleTimer(current.durationSec || DEFAULT_PRESET, { taskId: current.taskId, taskTitle: current.taskTitle });
    persistTimer(timer);
    set({ timer });
  },
  finishFocus: async (reason = 'manual') => {
    if (finishing) return;
    const { timer, setFlash } = get();
    if (timer.status === 'idle') return;
    const now = Date.now();
    const remainingMs = timer.status === 'running' && timer.endsAt !== null ? Math.max(0, timer.endsAt - now) : timer.remainingSec * 1000;
    const elapsedMs = Math.max(0, timer.durationSec * 1000 - remainingMs);
    clearTimerHandle();
    if (reason === 'manual' && elapsedMs < 60_000) {
      const reset = idleTimer(timer.durationSec, { taskId: timer.taskId, taskTitle: timer.taskTitle });
      persistTimer(reset);
      set({ timer: reset });
      setFlash('不足 1 分钟，本次专注未记录', 'info');
      return;
    }
    const minutes = reason === 'auto' ? timer.durationSec / 60 : Math.max(1, Math.round(elapsedMs / 60_000));
    const startedMs = timer.startedAt ?? now - elapsedMs;
    const endedMs = reason === 'auto' && timer.endsAt !== null ? Math.min(timer.endsAt, now) : now;
    finishing = true;
    try {
      await workbenchApi.focusRecord({
        itemId: timer.taskId, title: timer.taskTitle || undefined, minutes,
        startedAt: Math.floor(startedMs / 1000), endedAt: Math.floor(endedMs / 1000),
      });
      const reset = idleTimer(timer.durationSec, { taskId: timer.taskId, taskTitle: timer.taskTitle });
      persistTimer(reset);
      set({ timer: reset });
      const gained = get().overview?.points.rules.focus ?? 10;
      setFlash(`已记录 ${minutes} 分钟专注 · +${gained} 积分`, 'success');
      await get().refresh();
    } catch (error) {
      const paused: FocusTimer = { ...timer, status: 'paused', endsAt: null, remainingSec: Math.max(1, Math.round(remainingMs / 1000)) };
      persistTimer(paused);
      set({ timer: paused });
      setFlash(`专注记录失败：${errorMessage(error)}`, 'error');
    } finally {
      finishing = false;
    }
  },
}));

if (typeof window !== 'undefined') {
  window.addEventListener('note:store-replaced', () => {
    resetWorkbenchCaches();
    clearTimerHandle();
    useWorkbenchStore.setState({ overview: null, selectedProjectId: null, date: null, view: 'overview', error: null, flash: null });
    void useWorkbenchStore.getState().refresh();
  });
}