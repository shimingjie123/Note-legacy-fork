import { useEffect } from 'react';
import type { ReactNode } from 'react';
import {
  ChevronLeft, ChevronRight, Flame, FolderKanban, LayoutDashboard, LayoutGrid, Lightbulb, NotebookPen, RefreshCw, Repeat, Sun, Trophy, X,
} from 'lucide-react';
import { ProgressRing, tint } from './bits';
import { addDays, formatDay, greeting, weekdayLabel } from './dates';
import { HabitsView } from './HabitsView';
import { KnowledgeView } from './KnowledgeView';
import { OverviewView } from './OverviewView';
import { ProjectsView } from './ProjectsView';
import { ReviewView } from './ReviewView';
import { useWorkbenchStore } from './store';
import { TodayView } from './TodayView';
import type { WorkbenchView } from './types';
import './workbench.css';

const VIEW_TABS: { key: WorkbenchView; label: string; icon: ReactNode }[] = [
  { key: 'overview', label: '总览', icon: <LayoutGrid size={15} /> },
  { key: 'today', label: '今天', icon: <Sun size={15} /> },
  { key: 'projects', label: '项目', icon: <FolderKanban size={15} /> },
  { key: 'review', label: '复盘', icon: <NotebookPen size={15} /> },
  { key: 'habits', label: '习惯', icon: <Repeat size={15} /> },
  { key: 'knowledge', label: '知识', icon: <Lightbulb size={15} /> },
];

export interface WorkbenchWorkspaceProps {
  active: boolean;
  onOpenPage?: (pageId: string) => void;
  onOpenEntity?: (id: string, kind?: string) => void;
}

export function WorkbenchWorkspace({ active, onOpenPage, onOpenEntity }: WorkbenchWorkspaceProps) {
  const overview = useWorkbenchStore(state => state.overview);
  const loading = useWorkbenchStore(state => state.loading);
  const error = useWorkbenchStore(state => state.error);
  const view = useWorkbenchStore(state => state.view);
  const setView = useWorkbenchStore(state => state.setView);
  const setDate = useWorkbenchStore(state => state.setDate);
  const flash = useWorkbenchStore(state => state.flash);
  const clearFlash = useWorkbenchStore(state => state.clearFlash);

  useEffect(() => {
    const state = useWorkbenchStore.getState();
    state.hydrateNotes();
    state.hydrateTimer();
    void state.refresh();
  }, []);
  useEffect(() => {
    if (active) void useWorkbenchStore.getState().refresh();
  }, [active]);

  if (!overview && loading) {
    return <div className="wb-root"><div className="wb-shell">
      <div className="wb-loading">
        <span className="wb-loading-orb"><LayoutDashboard size={22} /></span>
        <strong>正在整理你的工作台…</strong>
        <span className="wb-muted">首次进入会自动创建内置的待办、项目、专注记录与习惯数据库。</span>
      </div>
    </div></div>;
  }
  if (!overview) {
    return <div className="wb-root"><div className="wb-shell">
      <div className="wb-loading">
        <span className="wb-loading-orb is-error"><X size={22} /></span>
        <strong>工作台加载失败</strong>
        <span className="wb-muted">{error ?? '未知错误'}</span>
        <button type="button" className="wb-btn is-primary" onClick={() => void useWorkbenchStore.getState().refresh()}><RefreshCw size={14} /> 重试</button>
      </div>
    </div></div>;
  }
  if (!overview.ready) {
    return <div className="wb-root"><div className="wb-shell">
      <div className="wb-loading">
        <span className="wb-loading-orb"><LayoutDashboard size={22} /></span>
        <strong>正在准备内置数据库…</strong>
        <button type="button" className="wb-btn is-primary" onClick={() => { void useWorkbenchStore.getState().refresh(); }}><RefreshCw size={14} /> 重新加载</button>
      </div>
    </div></div>;
  }

  const { today, date, todos } = overview;
  const isToday = overview.isToday;
  const doneToday = todos.filter(todo => todo.completed && todo.completedDate === today).length;
  const todayPool = todos.filter(todo => todo.plannedDate === today || (todo.completed && todo.completedDate === today) || (!todo.completed && todo.plannedDate !== null && todo.plannedDate < today));
  const totalToday = Math.max(todayPool.length, doneToday);
  const percent = totalToday > 0 ? Math.round((doneToday / totalToday) * 100) : 0;
  const overdue = todos.filter(todo => !todo.completed && todo.plannedDate !== null && todo.plannedDate < today).length;
  const reviewDone = overview.points.today.reviewDone;
  const hour = new Date().getHours();
  const tail = totalToday > 0 && doneToday === totalToday ? '今天的待办都收尾了。' : totalToday === 0 ? '从记下一件小事开始。' : '专注眼前重要的事。';
  const summaryParts = [
    totalToday > 0 ? `今日完成 ${doneToday}/${totalToday}` : '今日暂无计划',
    overdue > 0 ? `逾期 ${overdue} 件` : null,
    overview.focus.todayMinutes > 0 ? `专注 ${overview.focus.todayMinutes} 分钟` : null,
    `复盘${reviewDone ? '已完成' : '未完成'}`,
  ].filter(Boolean) as string[];
  const showDateNav = view === 'today' || view === 'review';
  const isOverview = view === 'overview';

  const tabsNav = <nav className="wb-tabs" aria-label="工作台视图">
    {VIEW_TABS.map(tab => <button type="button" key={tab.key} className={'wb-tab' + (view === tab.key ? ' is-active' : '')}
      aria-current={view === tab.key ? 'page' : undefined} onClick={() => setView(tab.key)}>
      {tab.icon}<span>{tab.label}</span>
      {tab.key === 'today' && totalToday - doneToday > 0 && <em className="wb-tab-badge">{totalToday - doneToday}</em>}
    </button>)}
  </nav>;
  const dateNav = <div className="wb-date-nav">
    <button type="button" className="wb-icon-btn" aria-label="前一天" title="前一天" onClick={() => setDate(addDays(date, -1))}><ChevronLeft size={17} /></button>
    <span className="wb-date-current">{formatDay(date)} · {weekdayLabel(date)}{isToday ? ' · 今天' : ''}</span>
    <button type="button" className="wb-icon-btn" aria-label="后一天" title="后一天" disabled={date >= today} onClick={() => setDate(addDays(date, 1))}><ChevronRight size={17} /></button>
    {!isToday && <button type="button" className="wb-btn is-small" onClick={() => setDate(null)}>回到今天</button>}
  </div>;
  const tabsRow = <div className={'wb-tabs-row' + (isOverview ? ' is-ov' : '')}>
    {tabsNav}
    {showDateNav && dateNav}
  </div>;

  return <div className="wb-root">
    <div className={'wb-shell' + (isOverview ? ' is-ov' : '')}>
      {!isOverview && <header className="wb-hero">
        <div className="wb-hero-main">
          <div className="wb-eyebrow"><span className="wb-eyebrow-line" />{formatDay(today)} · {weekdayLabel(today)}</div>
          <h1 className="wb-title">{greeting(hour)}，{tail}</h1>
          <div className="wb-hero-summary">
            {summaryParts.map((part, index) => <span key={part}>{index > 0 && <i>·</i>}{part}</span>)}
          </div>
        </div>
        <div className="wb-hero-side">
          <div className="wb-hero-ring">
            <ProgressRing size={82} stroke={8} percent={percent} color="#4F6BF6">
              <span className="wb-hero-ring-value">{percent}<small>%</small></span>
            </ProgressRing>
            <div className="wb-hero-ring-caption"><strong>今日完成</strong><span>{doneToday} / {totalToday} 项</span></div>
          </div>
          <div className="wb-hero-chips">
            <span className="wb-hero-chip" title="连续有积分入账的天数" style={tint('#E8930C')}><Flame size={13} /> 连续 {overview.points.activeStreak} 天</span>
            <span className="wb-hero-chip" title="累计积分等级" style={tint('#7C5CFC')}><Trophy size={13} /> Lv.{overview.points.level}</span>
          </div>
        </div>
      </header>}

      {!isOverview && tabsRow}

      {view === 'overview' && <OverviewView onOpenPage={onOpenPage} tabs={tabsRow} dateNav={dateNav} />}
      {view === 'today' && <TodayView />}
      {view === 'projects' && <ProjectsView onOpenEntity={onOpenEntity} />}
      {view === 'review' && <ReviewView onOpenPage={onOpenPage} />}
      {view === 'habits' && <HabitsView />}
      {view === 'knowledge' && <KnowledgeView onOpenPage={onOpenPage} />}
    </div>

    {flash && <div className={'wb-flash' + (flash.tone === 'error' ? ' is-error' : flash.tone === 'success' ? ' is-success' : '')} role="status">
      <span>{flash.text}</span>
      <button type="button" onClick={clearFlash} aria-label="关闭提示"><X size={14} /></button>
    </div>}
  </div>;
}