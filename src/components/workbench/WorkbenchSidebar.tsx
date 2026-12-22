import { useEffect } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  CalendarClock, Database, Flame, FolderKanban, LayoutDashboard, LayoutGrid, Lightbulb, NotebookPen, Repeat, Sun, Timer,
} from 'lucide-react';
import { formatDay, toDay, weekdayLabel } from './dates';
import { useWorkbenchStore } from './store';
import type { WorkbenchView } from './types';

export function WorkbenchSidebar({ onOpenEntity }: { onOpenEntity?: (id: string, kind?: string) => void }) {
  const view = useWorkbenchStore(state => state.view);
  const setView = useWorkbenchStore(state => state.setView);
  const overview = useWorkbenchStore(state => state.overview);

  useEffect(() => {
    if (!useWorkbenchStore.getState().overview) void useWorkbenchStore.getState().refresh();
  }, []);

  const today = overview?.today ?? '';
  const todos = overview?.todos ?? [];
  const openToday = today ? todos.filter(todo => !todo.completed && todo.plannedDate !== null && todo.plannedDate <= today).length : 0;
  const activeProjects = overview?.projects.filter(project => project.status === 'active').length ?? 0;
  const habits = overview?.habits ?? [];
  const habitsDone = habits.filter(habit => habit.doneSelected).length;
  const items: { key: WorkbenchView; label: string; hint: string; icon: ReactNode; color: string; badge?: string }[] = [
    { key: 'overview', label: '总览', hint: '工作台仪表盘', icon: <LayoutGrid size={17} />, color: '#4F6BF6' },
    { key: 'today', label: '今天', hint: formatDay(today || toDay(new Date())) + (today ? ' · ' + weekdayLabel(today) : ''), icon: <Sun size={17} />, color: '#4F6BF6', badge: openToday > 0 ? String(openToday) : undefined },
    { key: 'projects', label: '项目', hint: `${activeProjects} 个进行中`, icon: <FolderKanban size={17} />, color: '#7C5CFC', badge: activeProjects > 0 ? String(activeProjects) : undefined },
    { key: 'review', label: '复盘', hint: overview?.points.today.reviewDone ? '今日已完成' : '写下今天的得失', icon: <NotebookPen size={17} />, color: '#E8930C' },
    { key: 'habits', label: '习惯', hint: habits.length > 0 ? `今日 ${habitsDone}/${habits.length}` : '还没有习惯', icon: <Repeat size={17} />, color: '#23A55A', badge: habits.length > 0 ? `${habitsDone}/${habits.length}` : undefined },
    { key: 'knowledge', label: '知识', hint: `${overview?.knowledge.length ?? 0} 条 · 灵感枝叶`, icon: <Lightbulb size={17} />, color: '#0B9BB5' },
  ];
  const databases = overview?.databases ?? {};
  const nativeItems: { id: string | undefined; label: string; icon: ReactNode; color: string }[] = [
    { id: databases.todos, label: '待办', icon: <CalendarClock size={15} />, color: '#3370FF' },
    { id: databases.projects, label: '项目', icon: <FolderKanban size={15} />, color: '#7C5CFC' },
    { id: databases.focus, label: '专注记录', icon: <Timer size={15} />, color: '#0B9BB5' },
    { id: databases.habits, label: '习惯', icon: <Repeat size={15} />, color: '#23A55A' },
    { id: databases.habitLogs, label: '习惯打卡', icon: <CalendarClock size={15} />, color: '#E29A0B' },
  ];
  const points = overview?.points;

  return <div className="wb-side">
    <header className="wb-side-head">
      <span className="wb-side-logo"><LayoutDashboard size={17} /></span>
      <div>
        <strong>工作台</strong>
        <span>规划 · 执行 · 复盘</span>
      </div>
    </header>

    <nav className="wb-side-nav" aria-label="工作台视图">
      {items.map(item => <button type="button" key={item.key} className={'wb-side-item' + (view === item.key ? ' is-active' : '')}
        aria-current={view === item.key ? 'page' : undefined} onClick={() => setView(item.key)} style={{ '--side-color': item.color } as CSSProperties}>
        <span className="wb-side-icon">{item.icon}</span>
        <span className="wb-side-text"><strong>{item.label}</strong><small>{item.hint}</small></span>
        {item.badge && <span className="wb-side-badge">{item.badge}</span>}
      </button>)}
    </nav>

    {points && <section className="wb-side-card" aria-label="积分概览">
      <div className="wb-side-points-top">
        <div>
          <span className="wb-side-card-label">今日积分</span>
          <strong>+{points.today.total}</strong>
        </div>
        <span className="wb-side-streak"><Flame size={13} /> 连续 {points.activeStreak} 天</span>
      </div>
      <div className="wb-side-level">
        <span>Lv.{points.level}</span>
        <div className="wb-level-bar"><span className="wb-level-fill" style={{ width: `${Math.min(100, points.levelPercent)}%` }} /></div>
        <span>{points.levelPercent}%</span>
      </div>
      <div className="wb-side-points-foot">
        <span>完成待办 +{points.rules.todo}</span>
        <span>项目推进 +{points.rules.project}</span>
        <span>复盘 +{points.rules.review}</span>
        <span>专注 +{points.rules.focus}</span>
      </div>
    </section>}

    {onOpenEntity && Object.keys(databases).length > 0 && <section className="wb-side-native" aria-label="原生数据库">
      <span className="wb-side-section-label"><Database size={12} /> 原生数据库 · 在笔记中打开</span>
      {nativeItems.filter(item => item.id).map(item => <button type="button" key={item.label} className="wb-side-native-item"
        onClick={() => onOpenEntity(item.id!, 'database')} style={{ '--side-color': item.color } as CSSProperties}>
        <span className="wb-side-native-dot">{item.icon}</span>{item.label}
      </button>)}
    </section>}

    <p className="wb-side-foot">待办、项目、专注与习惯都是 Note 里的普通数据库行，复盘与知识是普通页面——工作台只是它们的一层视图与规则。</p>
  </div>;
}