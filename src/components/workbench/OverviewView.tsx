import { useMemo } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  BookOpen, CalendarDays, Check, ChevronRight, Flame, FolderKanban, Lightbulb, ListChecks, NotebookPen,
  Plus, RefreshCw, Repeat, Search, Sparkles, Star, Target, Timer, Trophy, Zap,
} from 'lucide-react';
import { workbenchApi } from './api';
import { ProgressRing, QUADRANTS, STATUS_META, tint } from './bits';
import { CalendarModule } from './CalendarModule';
import { addDays, formatClock, formatDay, formatDayShort, greeting, relativeDay, startOfWeek } from './dates';
import { useWorkbenchAction } from './useAction';
import { useWorkbenchStore } from './store';
import { useWorkspaceStore } from '../../store';
import type { WorkbenchDayPoints, WorkbenchTodo, WorkbenchView } from './types';

interface ScheduleEntry {
  id: string;
  sortKey: number;
  time: string;
  title: string;
  kind: 'todo' | 'focus';
  done: boolean;
  overdue: boolean;
  color: string;
  todo?: WorkbenchTodo;
}

const PRIORITY_TAG: Record<1 | 2 | 3 | 4, { label: string; tone: string }> = {
  1: { label: '高', tone: 'high' },
  2: { label: '中', tone: 'mid' },
  3: { label: '中', tone: 'mid' },
  4: { label: '低', tone: 'low' },
};

function timeLabel(ts: number | null): string {
  if (ts === null) return '全天';
  const value = new Date(ts * 1000);
  if (Number.isNaN(value.getTime())) return '全天';
  if (value.getHours() === 0 && value.getMinutes() === 0) return '全天';
  return formatClock(ts);
}

export function OverviewView({ onOpenPage, tabs, dateNav }: { onOpenPage?: (pageId: string) => void; tabs?: ReactNode; dateNav?: ReactNode }) {
  const overview = useWorkbenchStore(state => state.overview);
  const setView = useWorkbenchStore(state => state.setView);
  const setSelectedProjectId = useWorkbenchStore(state => state.setSelectedProjectId);
  const refresh = useWorkbenchStore(state => state.refresh);
  const act = useWorkbenchAction();

  const derived = useMemo(() => {
    if (!overview) return null;
    const { date, todos, projects, habits, knowledge, reviews, proposals, focus, points } = overview;
    const weekStart = startOfWeek(date);
    const weekEnd = addDays(weekStart, 6);
    const inWeek = (day: string | null) => day !== null && day >= weekStart && day <= weekEnd;
    const lastStart = addDays(weekStart, -7);
    const lastEnd = addDays(weekStart, -1);
    const inLastWeek = (day: string | null) => day !== null && day >= lastStart && day <= lastEnd;

    const open = todos.filter(todo => !todo.completed);
    const doneWeek = todos.filter(todo => todo.completed && inWeek(todo.completedDate));
    const doingWeek = open.filter(todo => todo.plannedDate !== null && todo.plannedDate <= weekEnd);
    const pendingWeek = open.filter(todo => todo.plannedDate === null || todo.plannedDate > weekEnd);
    const weekTotal = doneWeek.length + doingWeek.length;
    const weekRate = weekTotal > 0 ? Math.round((doneWeek.length / weekTotal) * 100) : 0;

    const doneLast = todos.filter(todo => todo.completed && inLastWeek(todo.completedDate));
    const doingLast = open.filter(todo => todo.plannedDate !== null && inLastWeek(todo.plannedDate));
    const lastTotal = doneLast.length + doingLast.length;
    const lastRate = lastTotal > 0 ? Math.round((doneLast.length / lastTotal) * 100) : null;

    const overdue = open.filter(todo => todo.plannedDate !== null && todo.plannedDate < date);
    const dueToday = open.filter(todo => todo.plannedDate === date);
    const openDue = open.filter(todo => todo.plannedDate !== null && todo.plannedDate <= date);
    const doneToday = todos.filter(todo => todo.completed && todo.completedDate === date);
    const plannedYesterday = todos.filter(todo => todo.plannedDate === addDays(date, -1)).length;

    const byPriority = (left: WorkbenchTodo, right: WorkbenchTodo) =>
      left.quadrant - right.quadrant || right.priority - left.priority
      || (left.plannedDate ?? '').localeCompare(right.plannedDate ?? '')
      || left.createdAt - right.createdAt;
    const keyTasks = [...openDue].sort(byPriority).slice(0, 3);

    const schedule: ScheduleEntry[] = [];
    for (const todo of todos) {
      if (todo.plannedDate !== date) continue;
      schedule.push({
        id: 'todo-' + todo.id,
        sortKey: todo.plannedTs ?? Number.MAX_SAFE_INTEGER,
        time: timeLabel(todo.plannedTs),
        title: todo.title,
        kind: 'todo',
        done: todo.completed,
        overdue: false,
        color: QUADRANTS[todo.quadrant]?.color ?? '#4F6BF6',
        todo,
      });
    }
    for (const record of focus.recent) {
      if (record.date !== date) continue;
      const started = record.startedAt ?? record.createdAt;
      const ended = record.endedAt;
      schedule.push({
        id: 'focus-' + record.id,
        sortKey: started,
        time: ended ? `${formatClock(started)} – ${formatClock(ended)}` : formatClock(started),
        title: record.title?.trim() ? record.title : '专注时段',
        kind: 'focus',
        done: true,
        overdue: false,
        color: '#0B9BB5',
      });
    }
    schedule.sort((left, right) => left.sortKey - right.sortKey);

    const activeProjects = [...projects]
      .filter(project => project.status !== 'done')
      .sort((left, right) => (left.status === 'active' ? 0 : 1) - (right.status === 'active' ? 0 : 1) || right.updatedAt - left.updatedAt);
    const projectById = new Map(projects.map(project => [project.id, project]));

    const domainCounts = new Map<string, number>();
    for (const entry of knowledge) domainCounts.set(entry.domain, (domainCounts.get(entry.domain) ?? 0) + 1);
    const domains = [...domainCounts.entries()]
      .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0], 'zh'))
      .slice(0, 6);

    const lastReview = reviews[0] ?? null;
    const reviewDoneCount = lastReview ? todos.filter(todo => todo.completed && todo.completedDate === lastReview.date).length : 0;
    const reviewAdjustCount = lastReview?.adjust
      ? lastReview.adjust.split('\n').map(line => line.trim()).filter(Boolean).length
      : 0;

    const recent7 = points.history.slice(-7);
    const previous7 = points.history.slice(0, Math.max(0, points.history.length - 7));
    const sum = (days: WorkbenchDayPoints[]) => days.reduce((total, day) => total + day.total, 0);
    const recentPoints = sum(recent7);
    const previousPoints = sum(previous7);
    const recentFocusMinutes = recent7.reduce((total, day) => total + day.focusMinutes, 0);
    const previousFocusMinutes = previous7.reduce((total, day) => total + day.focusMinutes, 0);

    return {
      date, weekStart, weekEnd, weekRate, lastRate, doneWeek, doingWeek, pendingWeek,
      overdue, dueToday, openDue, doneToday, plannedYesterday, keyTasks, schedule,
      activeProjects, projectById, domains, knowledgeTotal: knowledge.length,
      lastReview, reviewDoneCount, reviewAdjustCount,
      recentPoints, previousPoints, recentFocusMinutes, previousFocusMinutes,
      habits, proposals, points, focus,
    };
  }, [overview]);

  if (!overview || !derived) return null;

  const { date, today, isToday } = overview;
  const {
    weekRate, lastRate, doneWeek, doingWeek, pendingWeek, overdue, dueToday, openDue, doneToday,
    plannedYesterday, keyTasks, schedule, activeProjects, projectById, domains, knowledgeTotal,
    lastReview, reviewDoneCount, reviewAdjustCount, recentPoints, previousPoints,
    recentFocusMinutes, previousFocusMinutes, habits, proposals, points, focus,
  } = derived;

  const hour = new Date().getHours();
  const activeProjectCount = overview.projects.filter(project => project.status === 'active').length;
  const pausedProjectCount = overview.projects.filter(project => project.status === 'paused').length;
  const weekDelta = lastRate === null ? null : weekRate - lastRate;
  const pointsDelta = previousPoints > 0 ? Math.round(((recentPoints - previousPoints) / previousPoints) * 100) : null;
  const focusDelta = previousFocusMinutes > 0 ? Math.round(((recentFocusMinutes - previousFocusMinutes) / previousFocusMinutes) * 100) : null;
  const pendingProposals = proposals.filter(proposal => proposal.targetDate <= today).length;

  const openSearch = () => useWorkspaceStore.getState().setGlobalSearchOpen(true);
  const openAi = () => window.dispatchEvent(new CustomEvent('note:ai-open'));
  /** Switches view and then puts the caret where the action actually happens. */
  const openView = (view: WorkbenchView, selector?: string, click = false) => {
    setView(view);
    if (!selector) return;
    window.setTimeout(() => {
      const target = document.querySelector<HTMLElement>(selector);
      if (!target) return;
      if (click) target.click(); else target.focus();
    }, 140);
  };
  const toggleTodo = (todo: WorkbenchTodo) => { void act(() => workbenchApi.todoToggle(todo.id, !todo.completed)); };

  const highlight = doneToday.length > 0
    ? `完成 ${doneToday.length} 项待办${doneToday.length >= 3 ? '，节奏很稳' : ''}`
    : focus.todayMinutes > 0
      ? `专注 ${focus.todayMinutes} 分钟，先把手头的事做完`
      : '今天还没有记录，先挑一件最重要的小事开始';
  const suggestion = overdue.length > 0
    ? `有 ${overdue.length} 项逾期，建议明天优先处理`
    : pendingProposals > 0
      ? `有 ${pendingProposals} 条待确认提案，明天记得确认`
      : !points.today.reviewDone
        ? '今晚花两分钟写下复盘，明天会更清楚'
        : '保持节奏，明天继续推进项目';

  const achievements = [
    { label: `完成待办 ${points.today.todoCount} 项`, value: points.today.todo, on: points.today.todoCount > 0 },
    { label: `推进项目 ${points.today.projectCount} 个`, value: points.today.project, on: points.today.projectCount > 0 },
    { label: points.today.reviewDone ? '完成今日复盘' : '写下复盘即可得分', value: points.today.review, on: points.today.reviewDone },
    { label: `专注 ${points.today.focusCount} 次 · ${points.today.focusMinutes} 分钟`, value: points.today.focus, on: points.today.focusCount > 0 },
  ];

  const quickActions = [
    { label: '新建待办', hint: '今天', icon: <ListChecks size={17} />, color: '#4F6BF6', onClick: () => openView('today', '.wb-composer-input') },
    { label: '新建项目', hint: '项目', icon: <FolderKanban size={17} />, color: '#7C5CFC', onClick: () => openView('projects', '.wb-view-head-actions .wb-btn.is-primary', true) },
    { label: '写复盘', hint: '复盘', icon: <NotebookPen size={17} />, color: '#E8930C', onClick: () => openView('review', '#wb-review-reason') },
    { label: '记知识', hint: '知识', icon: <Lightbulb size={17} />, color: '#0B9BB5', onClick: () => openView('knowledge', '.wb-view input.wb-input.is-small') },
    { label: '习惯打卡', hint: '习惯', icon: <Repeat size={17} />, color: '#23A55A', onClick: () => openView('habits') },
    { label: 'AI 助手', hint: '对话', icon: <Sparkles size={17} />, color: '#E5568A', onClick: openAi },
  ];

  return <div className="wb-ov">
    {/* 顶部标题栏 */}
    <header className="wb-ov-top">
      <div className="wb-ov-top-main">
        <h1 className="wb-ov-title">个人工作台</h1>
        <p className="wb-ov-sub">规划 · 执行 · 复盘 · 成长 <i /> 让 Note 帮你把每一个目标落到每天</p>
      </div>
      <div className="wb-ov-top-side">
        <button type="button" className="wb-ov-search" onClick={openSearch} aria-label="打开全局搜索">
          <Search size={14} /><span>搜索任务、项目、文档或知识…</span>
        </button>
        {dateNav}
        <button type="button" className="wb-ov-icon-btn" onClick={() => void refresh()} aria-label="刷新工作台" title="刷新工作台"><RefreshCw size={15} /></button>
      </div>
    </header>

    {tabs}

    {/* 问候横幅 + AI 助手 */}
    <section className="wb-ov-banner">
      <div className="wb-ov-banner-main">
        <span className="wb-ov-banner-orb"><Target size={26} /></span>
        <div>
          <h2>{greeting(hour)}！</h2>
          <p>{isToday ? '今天是高效推进的好时机' : `${formatDay(date)} 的工作回顾`}</p>
          <span className="wb-ov-banner-tip">聚焦重点任务，稳步推进项目，保持高效节奏！</span>
        </div>
      </div>
      <div className="wb-ov-ai">
        <div className="wb-ov-ai-head"><Sparkles size={15} /><strong>AI 工作助手</strong></div>
        <p>{openDue.length > 0
          ? `今天有 ${openDue.length} 项重点任务待办，需要我为你优化工作安排吗？`
          : '今天的重点任务都安排好了，需要我帮你规划下一步吗？'}</p>
        <button type="button" className="wb-ov-ai-btn" onClick={openAi}>打开 AI 助手 <ChevronRight size={14} /></button>
      </div>
    </section>

    {/* KPI 卡片 */}
    <section className="wb-ov-kpis">
      <article className="wb-ov-kpi" style={tint('#E8930C')}>
        <span className="wb-ov-kpi-icon"><ListChecks size={18} /></span>
        <div>
          <span className="wb-ov-kpi-label">待办任务</span>
          <strong className="wb-ov-kpi-value">{openDue.length}<small>项</small></strong>
          <span className={'wb-ov-kpi-foot' + (overdue.length > 0 ? ' is-down' : '')}>
            {overdue.length > 0 ? `逾期 ${overdue.length} 项` : dueToday.length > 0 ? `今日计划 ${dueToday.length} 项` : '今天没有待办'}
          </span>
        </div>
      </article>
      <article className="wb-ov-kpi" style={tint('#23A55A')}>
        <span className="wb-ov-kpi-icon"><FolderKanban size={18} /></span>
        <div>
          <span className="wb-ov-kpi-label">进行中项目</span>
          <strong className="wb-ov-kpi-value">{activeProjectCount}<small>个</small></strong>
          <span className="wb-ov-kpi-foot">{pausedProjectCount > 0 ? `另有 ${pausedProjectCount} 个已暂停` : `共 ${overview.projects.length} 个项目`}</span>
        </div>
      </article>
      <article className="wb-ov-kpi" style={tint('#7C5CFC')}>
        <span className="wb-ov-kpi-icon"><Target size={18} /></span>
        <div>
          <span className="wb-ov-kpi-label">本周目标完成率</span>
          <strong className="wb-ov-kpi-value">{weekRate}<small>%</small></strong>
          <span className="wb-ov-kpi-foot" data-tone={weekDelta === null ? undefined : weekDelta < 0 ? 'down' : weekDelta > 0 ? 'up' : undefined}>
            {weekDelta === null ? `已完成 ${doneWeek.length} 项` : weekDelta === 0 ? '与上周持平' : `较上周 ${weekDelta > 0 ? '+' : ''}${weekDelta} pct`}
          </span>
        </div>
      </article>
      <article className="wb-ov-kpi" style={tint('#3370FF')}>
        <span className="wb-ov-kpi-icon"><CalendarDays size={18} /></span>
        <div>
          <span className="wb-ov-kpi-label">今日安排</span>
          <strong className="wb-ov-kpi-value">{overview.todos.filter(todo => todo.plannedDate === date).length}<small>项</small></strong>
          <span className="wb-ov-kpi-foot">昨日安排 {plannedYesterday} 项</span>
        </div>
      </article>
      <article className="wb-ov-kpi" style={tint('#E5568A')}>
        <span className="wb-ov-kpi-icon"><Trophy size={18} /></span>
        <div>
          <span className="wb-ov-kpi-label">累计成就</span>
          <strong className="wb-ov-kpi-value">{points.allTotal.toLocaleString('zh-CN')}<small>分</small></strong>
          <span className="wb-ov-kpi-foot is-up">本月 +{points.monthTotal}</span>
        </div>
      </article>
    </section>

    {/* 日历视图：整月待办一览 + 选中日增删改与勾选 */}
    <CalendarModule />

    {/* 本周完成情况 + 今日重点任务 */}
    <div className="wb-ov-row is-2-1">
      <section className="wb-card wb-card-pad wb-ov-card">
        <div className="wb-ov-card-head">
          <span className="wb-ov-card-title"><span className="wb-title-icon" style={tint('#23A55A')}><Check size={14} /></span>本周完成情况</span>
          <button type="button" className="wb-ov-link" onClick={() => setView('today')}>查看详情 <ChevronRight size={13} /></button>
        </div>
        <div className="wb-ov-donut">
          <ProgressRing size={128} stroke={14} percent={weekRate} color="#23A55A">
            <span className="wb-ov-donut-value">{weekRate}<small>%</small><em>本周完成率</em></span>
          </ProgressRing>
          <ul className="wb-ov-legend">
            <li><span className="wb-dot" style={{ background: '#23A55A' }} />已完成<strong>{doneWeek.length}</strong>项</li>
            <li><span className="wb-dot" style={{ background: '#3370FF' }} />进行中<strong>{doingWeek.length}</strong>项</li>
            <li><span className="wb-dot" style={{ background: '#C3C8D2' }} />待处理<strong>{pendingWeek.length}</strong>项</li>
          </ul>
        </div>
        <button type="button" className="wb-ov-goal" onClick={() => setView('projects')}>
          <span className="wb-ov-goal-icon" style={tint('#7C5CFC')}><Target size={14} /></span>
          本周目标：完成 {doneWeek.length + doingWeek.length} 项计划内待办
          <ChevronRight size={14} />
        </button>
      </section>

      <section className="wb-card wb-card-pad wb-ov-card">
        <div className="wb-ov-card-head">
          <span className="wb-ov-card-title"><span className="wb-title-icon" style={tint('#E8930C')}><Star size={14} /></span>今日重点任务 ({keyTasks.length})</span>
          <button type="button" className="wb-ov-link" onClick={() => setView('today')}><Plus size={13} /> 添加任务</button>
        </div>
        {keyTasks.length === 0
          ? <div className="wb-ov-empty">今天没有待办的重点任务，去「今天」添加一条吧。</div>
          : <div className="wb-ov-keytasks">
            {keyTasks.map(todo => {
              const tag = PRIORITY_TAG[todo.quadrant] ?? PRIORITY_TAG[4];
              const project = todo.projectId ? projectById.get(todo.projectId) : undefined;
              return <div key={todo.id} className="wb-ov-keytask">
                <button type="button" className="wb-check" style={{ '--q-color': QUADRANTS[todo.quadrant]?.color } as CSSProperties}
                  aria-label={`标记「${todo.title}」为完成`} onClick={() => toggleTodo(todo)}><Check size={13} strokeWidth={3} /></button>
                <span className="wb-ov-keytask-title">{todo.title}</span>
                {project && <span className="wb-pill" data-tone="project" style={{ '--tint': project.colorHex } as CSSProperties}><span className="wb-dot" />{project.title}</span>}
                <span className="wb-ov-tag" data-tone={tag.tone}>{tag.label}</span>
                <span className="wb-ov-keytask-time">
                  {todo.plannedDate && todo.plannedDate < date ? <><Zap size={12} />{relativeDay(todo.plannedDate, date)}</> : <><Timer size={12} />{timeLabel(todo.plannedTs)}</>}
                </span>
              </div>;
            })}
          </div>}
      </section>
    </div>

    {/* 今日日程 + 项目管理 + 快捷入口 */}
    <div className="wb-ov-row is-3">
      <section className="wb-card wb-card-pad wb-ov-card">
        <div className="wb-ov-card-head">
          <span className="wb-ov-card-title"><span className="wb-title-icon" style={tint('#3370FF')}><CalendarDays size={14} /></span>今日工作日程</span>
          <button type="button" className="wb-ov-link" onClick={() => setView('today')}>全部日程 <ChevronRight size={13} /></button>
        </div>
        {schedule.length === 0
          ? <div className="wb-ov-empty">这一天还没有安排日程。</div>
          : <div className="wb-ov-timeline">
            {schedule.slice(0, 6).map(entry => <div key={entry.id} className={'wb-ov-slot' + (entry.done ? ' is-done' : '')}>
              <span className="wb-ov-slot-dot" style={{ background: entry.color }} />
              <span className="wb-ov-slot-time">{entry.time}</span>
              <span className="wb-ov-slot-title">{entry.title}</span>
              {entry.kind === 'focus' && <span className="wb-ov-slot-badge">专注</span>}
              {entry.todo && <button type="button" className={'wb-check is-mini' + (entry.todo.completed ? ' is-checked' : '')}
                style={{ '--q-color': entry.color } as CSSProperties}
                aria-label={entry.todo.completed ? `取消完成「${entry.title}」` : `完成「${entry.title}」`}
                onClick={() => toggleTodo(entry.todo!)}><Check size={11} strokeWidth={3} /></button>}
            </div>)}
          </div>}
      </section>

      <section className="wb-card wb-card-pad wb-ov-card">
        <div className="wb-ov-card-head">
          <span className="wb-ov-card-title"><span className="wb-title-icon" style={tint('#7C5CFC')}><FolderKanban size={14} /></span>项目管理</span>
          <button type="button" className="wb-ov-link" onClick={() => setView('projects')}>全部项目 <ChevronRight size={13} /></button>
        </div>
        {activeProjects.length === 0
          ? <div className="wb-ov-empty">还没有进行中的项目。</div>
          : <div className="wb-ov-projects">
            {activeProjects.slice(0, 4).map(project => {
              const meta = STATUS_META[project.status];
              return <button type="button" key={project.id} className="wb-ov-project"
                style={{ '--project-color': project.colorHex } as CSSProperties}
                onClick={() => { setSelectedProjectId(project.id); setView('projects'); }}>
                <span className="wb-ov-project-icon"><FolderKanban size={16} /></span>
                <span className="wb-ov-project-body">
                  <span className="wb-ov-project-top">
                    <span className="wb-ov-project-title">{project.title}</span>
                    <span className="wb-status-pill" style={tint(meta.color)}><span className="wb-dot" />{meta.label}</span>
                  </span>
                  <span className="wb-ov-project-bar"><span className="wb-ov-project-fill" style={{ width: `${project.progress.percent}%` }} /></span>
                  <span className="wb-ov-project-foot">
                    <span>进度 {project.progress.percent}%</span>
                    <span className="wb-muted">{project.progress.done} / {project.progress.total} 项</span>
                  </span>
                </span>
              </button>;
            })}
          </div>}
      </section>

      <section className="wb-card wb-card-pad wb-ov-card">
        <div className="wb-ov-card-head">
          <span className="wb-ov-card-title"><span className="wb-title-icon" style={tint('#E5568A')}><Zap size={14} /></span>快捷入口</span>
          <span className="wb-muted wb-small-text">常用操作</span>
        </div>
        <div className="wb-ov-quick">
          {quickActions.map(action => <button type="button" key={action.label} className="wb-ov-quick-item" style={tint(action.color)} onClick={action.onClick}>
            <span className="wb-ov-quick-icon">{action.icon}</span>
            <span className="wb-ov-quick-label">{action.label}</span>
          </button>)}
        </div>
      </section>
    </div>

    {/* 知识库 + 工作复盘 + 习惯打卡 */}
    <div className="wb-ov-row is-3">
      <section className="wb-card wb-card-pad wb-ov-card">
        <div className="wb-ov-card-head">
          <span className="wb-ov-card-title"><span className="wb-title-icon" style={tint('#0B9BB5')}><BookOpen size={14} /></span>知识库</span>
          <button type="button" className="wb-ov-link" onClick={() => setView('knowledge')}>进入知识库 <ChevronRight size={13} /></button>
        </div>
        {domains.length === 0
          ? <div className="wb-ov-empty">知识库还是空的，先记下一条今天学到的概念。</div>
          : <div className="wb-ov-domains">
            {domains.map(([name, count]) => <button type="button" key={name} className="wb-ov-domain" onClick={() => setView('knowledge')}>
              <span className="wb-ov-domain-icon"><Lightbulb size={14} /></span>
              <span className="wb-ov-domain-name">{name || '未分类'}</span>
              <span className="wb-ov-domain-count">{count}</span>
            </button>)}
            <div className="wb-ov-domain-foot">共 {knowledgeTotal} 条知识 · {domains.length} 个领域</div>
          </div>}
      </section>

      <section className="wb-card wb-card-pad wb-ov-card">
        <div className="wb-ov-card-head">
          <span className="wb-ov-card-title"><span className="wb-title-icon" style={tint('#E8930C')}><NotebookPen size={14} /></span>工作复盘</span>
          <button type="button" className="wb-ov-link" onClick={() => setView('review')}>查看历史复盘 <ChevronRight size={13} /></button>
        </div>
        {lastReview
          ? <div className="wb-ov-review">
            <div className="wb-ov-review-date">上一次复盘 · {formatDay(lastReview.date)}</div>
            <p className="wb-ov-review-text">{lastReview.nonEmpty
              ? (lastReview.reason || lastReview.adjust || '已记录复盘内容')
              : '这一篇复盘还没有填写内容。'}</p>
            <div className="wb-ov-review-chips">
              <span className="wb-ov-chip is-good"><Check size={13} /> 完成 {reviewDoneCount} 项</span>
              <span className="wb-ov-chip is-idea"><Lightbulb size={13} /> 改进 {reviewAdjustCount} 项</span>
            </div>
            <button type="button" className="wb-ov-review-btn" onClick={() => setView('review')}>写今天的复盘 <ChevronRight size={13} /></button>
          </div>
          : <div className="wb-ov-empty">还没有复盘记录，今晚花两分钟写一次。</div>}
      </section>

      <section className="wb-card wb-card-pad wb-ov-card">
        <div className="wb-ov-card-head">
          <span className="wb-ov-card-title"><span className="wb-title-icon" style={tint('#23A55A')}><Repeat size={14} /></span>习惯打卡</span>
          <button type="button" className="wb-ov-link" onClick={() => setView('habits')}>管理习惯 <ChevronRight size={13} /></button>
        </div>
        {habits.length === 0
          ? <div className="wb-ov-empty">还没有习惯，先建 1–2 个小习惯。</div>
          : <div className="wb-ov-habits">
            {habits.slice(0, 5).map(habit => <div key={habit.id} className="wb-ov-habit" style={{ '--habit-color': habit.colorHex } as CSSProperties}>
              <button type="button" className={'wb-habit-check' + (habit.doneSelected ? ' is-done' : '')}
                aria-label={habit.doneSelected ? `取消打卡 ${habit.title}` : `打卡 ${habit.title}`} aria-pressed={habit.doneSelected}
                onClick={() => { void act(() => workbenchApi.habitToggle(habit.id, date)); }}><Check size={13} strokeWidth={3} /></button>
              <span className="wb-ov-habit-title">{habit.title}</span>
              {habit.streak > 0 && <span className="wb-streak"><Flame size={12} /> {habit.streak} 天</span>}
            </div>)}
          </div>}
      </section>
    </div>

    {/* 数据概览 */}
    <section className="wb-card wb-card-pad wb-ov-card">
      <div className="wb-ov-card-head">
        <span className="wb-ov-card-title"><span className="wb-title-icon" style={tint('#4F6BF6')}><Timer size={14} /></span>数据概览</span>
        <span className="wb-muted wb-small-text">近 14 天</span>
      </div>
      <div className="wb-ov-stats">
        <div className="wb-ov-stat">
          <span>近 7 天积分</span>
          <strong>{recentPoints.toLocaleString('zh-CN')}</strong>
          <em className={pointsDelta !== null && pointsDelta < 0 ? 'is-down' : 'is-up'}>
            {pointsDelta === null ? `本周 ${points.weekTotal}` : `${pointsDelta >= 0 ? '+' : ''}${pointsDelta}%`}
          </em>
        </div>
        <div className="wb-ov-stat">
          <span>近 7 天专注</span>
          <strong>{recentFocusMinutes}<small>分钟</small></strong>
          <em className={focusDelta !== null && focusDelta < 0 ? 'is-down' : 'is-up'}>
            {focusDelta === null ? `本周 ${focus.weekMinutes} 分钟` : `${focusDelta >= 0 ? '+' : ''}${focusDelta}%`}
          </em>
        </div>
        <div className="wb-ov-stat">
          <span>连续打卡</span>
          <strong>{points.activeStreak}<small>天</small></strong>
          <em className="is-up">Lv.{points.level} · {points.levelPercent}%</em>
        </div>
      </div>
      <PointsChart history={points.history} />
    </section>

    {/* 今日成就总结 */}
    <section className="wb-card wb-card-pad wb-ov-card wb-ov-achv">
      <div className="wb-ov-card-head">
        <span className="wb-ov-card-title"><span className="wb-title-icon" style={tint('#E8930C')}><Trophy size={14} /></span>今日成就总结</span>
        <span className="wb-muted wb-small-text">{formatDay(date)} · 今日获得</span>
      </div>
      <div className="wb-ov-achv-body">
        <div className="wb-ov-medal">
          <span className="wb-ov-medal-crown"><Trophy size={20} /></span>
          <strong>+{points.today.total}<small>分</small></strong>
          <span>今日获得</span>
        </div>
        <ul className="wb-ov-achv-list">
          {achievements.map(item => <li key={item.label} className={item.on ? '' : 'is-off'}>
            <span className="wb-ov-achv-check"><Check size={12} strokeWidth={3} /></span>
            <span className="wb-ov-achv-label">{item.label}</span>
            <b>+{item.value} 分</b>
          </li>)}
        </ul>
        <div className="wb-ov-notes">
          <div className="wb-ov-note is-good">
            <span className="wb-ov-note-icon"><Star size={14} /></span>
            <div><strong>今日亮点</strong><p>{highlight}</p></div>
          </div>
          <div className="wb-ov-note is-idea">
            <span className="wb-ov-note-icon"><Lightbulb size={14} /></span>
            <div><strong>明日建议</strong><p>{suggestion}</p></div>
          </div>
        </div>
      </div>
      {lastReview && onOpenPage && <button type="button" className="wb-ov-link wb-ov-achv-more" onClick={() => onOpenPage(lastReview.pageId)}>在笔记中打开上一次复盘 <ChevronRight size={13} /></button>}
    </section>
  </div>;
}

function PointsChart({ history }: { history: WorkbenchDayPoints[] }) {
  if (history.length === 0) return <div className="wb-ov-empty">还没有积分记录。</div>;
  const width = 720;
  const height = 168;
  const padLeft = 36;
  const padRight = 12;
  const padTop = 14;
  const padBottom = 26;
  const max = Math.max(40, ...history.map(day => day.total));
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;
  const stepX = history.length > 1 ? plotWidth / (history.length - 1) : 0;
  const points = history.map((day, index) => ({
    day,
    x: padLeft + index * stepX,
    y: padTop + (1 - day.total / max) * plotHeight,
  }));
  const line = points.map(point => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
  const area = `${padLeft},${padTop + plotHeight} ${line} ${points[points.length - 1].x.toFixed(1)},${padTop + plotHeight}`;
  const gridLines = [0, 0.5, 1].map(ratio => ({
    value: Math.round(max * ratio),
    y: padTop + (1 - ratio) * plotHeight,
  }));
  return <div className="wb-ov-chart">
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="近 14 天积分趋势">
      <defs>
        <linearGradient id="wb-ov-chart-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#4F6BF6" stopOpacity="0.26" />
          <stop offset="100%" stopColor="#4F6BF6" stopOpacity="0" />
        </linearGradient>
      </defs>
      {gridLines.map(grid => <g key={grid.value}>
        <line x1={padLeft} x2={width - padRight} y1={grid.y} y2={grid.y} className="wb-ov-chart-grid" />
        <text x={padLeft - 8} y={grid.y + 4} textAnchor="end" className="wb-ov-chart-axis">{grid.value}</text>
      </g>)}
      <polygon points={area} fill="url(#wb-ov-chart-grad)" />
      <polyline points={line} className="wb-ov-chart-line" />
      {points.map((point, index) => <g key={point.day.date}>
        <circle cx={point.x} cy={point.y} r={index === points.length - 1 ? 4 : 3} className={'wb-ov-chart-dot' + (index === points.length - 1 ? ' is-last' : '')}>
          <title>{`${formatDay(point.day.date)} · ${point.day.total} 分`}</title>
        </circle>
        {(index % 3 === 0 || index === points.length - 1) && <text x={point.x} y={height - 8} textAnchor="middle" className="wb-ov-chart-axis">{formatDayShort(point.day.date)}</text>}
      </g>)}
    </svg>
  </div>;
}
