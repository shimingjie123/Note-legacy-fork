import { useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import {
  CalendarClock, CalendarDays, Check, CheckCircle2, ChevronDown, ChevronRight, Circle, Flame, ListFilter,
  Pencil, Play, Plus, RotateCcw, Sparkles, Star, StickyNote, Target, Trash2, Trophy, X, Zap,
} from 'lucide-react';
import { workbenchApi } from './api';
import { QUADRANTS, EmptyState, tint } from './bits';
import { FocusTimer } from './FocusTimer';
import { formatClock, formatDay, formatDayShort, relativeDay } from './dates';
import { useWorkbenchAction } from './useAction';
import { useWorkbenchStore } from './store';
import type { WorkbenchHabit, WorkbenchProject, WorkbenchProposal, WorkbenchTodo } from './types';

export function TodayView() {
  const overview = useWorkbenchStore(state => state.overview);
  const groupMode = useWorkbenchStore(state => state.groupMode);
  const setGroupMode = useWorkbenchStore(state => state.setGroupMode);
  const setFlash = useWorkbenchStore(state => state.setFlash);
  const setFocusTask = useWorkbenchStore(state => state.setFocusTask);
  const timerStatus = useWorkbenchStore(state => state.timer.status);
  const act = useWorkbenchAction();
  const [showDone, setShowDone] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  if (!overview) return null;
  const { date, today, todos, projects, proposals } = overview;
  const isToday = overview.isToday;
  const projectById = new Map(projects.map(project => [project.id, project]));
  const open = todos.filter(todo => !todo.completed);
  const overdue = open.filter(todo => todo.plannedDate !== null && todo.plannedDate < date);
  const planned = open.filter(todo => todo.plannedDate === date);
  const undated = isToday ? open.filter(todo => todo.plannedDate === null) : [];
  const completed = todos.filter(todo => todo.completed && todo.completedDate === date);
  const laterCount = open.filter(todo => todo.plannedDate !== null && todo.plannedDate > date).length;
  const pendingProposals = isToday ? proposals.filter(proposal => proposal.targetDate <= today) : [];

  const toggle = (todo: WorkbenchTodo, completedNext: boolean) => {
    void act(() => workbenchApi.todoToggle(todo.id, completedNext));
  };
  const remove = (todo: WorkbenchTodo) => {
    if (editingId === todo.id) setEditingId(null);
    void act(() => workbenchApi.todoDelete(todo.id), '已删除待办');
  };
  const bindFocus = (todo: WorkbenchTodo) => {
    if (timerStatus !== 'idle') { setFlash('专注进行中，请先结束或重置当前专注', 'info'); return; }
    setFocusTask({ id: todo.id, title: todo.title });
    setFlash(`已绑定「${todo.title}」，在右侧点击开始专注`, 'info');
  };

  const renderRow = (todo: WorkbenchTodo) => {
    return <TaskRow key={todo.id} todo={todo}
      date={date} isToday={isToday} project={todo.projectId ? projectById.get(todo.projectId) : undefined}
      editing={editingId === todo.id} projects={projects}
      onEdit={() => setEditingId(todo.id)} onCancelEdit={() => setEditingId(null)}
      onToggle={completedNext => toggle(todo, completedNext)} onDelete={() => remove(todo)}
      onFocus={() => bindFocus(todo)} onSaveEdit={async (patch) => {
        const result = await act(() => workbenchApi.todoUpdate({ id: todo.id, ...patch }));
        if (result !== undefined) setEditingId(null);
      }} />;
  };

  return <div className="wb-today-grid">
    <div className="wb-today-main">
      {pendingProposals.length > 0 && <ProposalsCard proposals={pendingProposals} today={today} />}

      <Composer date={date} projects={projects} />

      <div className="wb-list-toolbar">
        <div>
          <h2 className="wb-section-title">{isToday ? '今日待办' : `${formatDay(date)} 的待办`}</h2>
          <p className="wb-section-sub">
            剩余 {overdue.length + planned.length + undated.length} 件
            {overdue.length > 0 && <> · <span className="wb-text-danger">逾期 {overdue.length} 件</span></>}
            {laterCount > 0 && ` · 之后还有 ${laterCount} 件`}
          </p>
        </div>
        <div className="wb-segmented" role="group" aria-label="待办分组方式">
          <button type="button" className={groupMode === 'list' ? 'is-active' : ''} onClick={() => setGroupMode('list')}>
            <ListFilter size={14} /> 清单
          </button>
          <button type="button" className={groupMode === 'quadrant' ? 'is-active' : ''} onClick={() => setGroupMode('quadrant')}>
            <Target size={14} /> 四象限
          </button>
        </div>
      </div>

      {groupMode === 'list' ? <>
        {overdue.length > 0 && <TaskGroup title="已逾期" color="#E5484D" count={overdue.length}>
          {overdue.map(renderRow)}
        </TaskGroup>}
        <TaskGroup title={isToday ? '今天' : formatDay(date)} color="#4F6BF6" count={planned.length}>
          {planned.length > 0 ? planned.map(renderRow) : <EmptyState icon={<CheckCircle2 size={20} />} title="这一天的待办清空了"
            hint={overdue.length > 0 ? '把上面逾期的事处理掉，或者顺延到明天。' : '在上方输入框添加一条，回车即可保存。'} />}
        </TaskGroup>
        {undated.length > 0 && <TaskGroup title="未安排日期" color="#8B93A1" count={undated.length}>
          {undated.map(renderRow)}
        </TaskGroup>}
        {completed.length > 0 && <div className="wb-group">
          <button type="button" className="wb-group-head is-button" onClick={() => setShowDone(value => !value)} aria-expanded={showDone}>
            {showDone ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <span className="wb-group-dot" style={{ background: '#23A55A' }} />
            已完成
            <span className="wb-group-count">{completed.length}</span>
            <span className="wb-group-extra">每完成一 +{overview.points.rules.todo} 积分</span>
          </button>
          {showDone && <div className="wb-task-list">{completed.map(renderRow)}</div>}
        </div>}
      </> : <QuadrantBoard overdue={overdue} planned={planned} undated={undated} renderRow={renderRow} />}
    </div>

    <div className="wb-rail">
      <FocusTimer />
      <PointsCard />
      <HabitMini habits={overview.habits} date={date} />
    </div>
  </div>;
}

function TaskGroup({ title, color, count, children }: { title: string; color: string; count: number; children: ReactNode }) {
  return <section className="wb-group">
    <div className="wb-group-head">
      <span className="wb-group-dot" style={{ background: color }} />
      {title}
      <span className="wb-group-count">{count}</span>
    </div>
    <div className="wb-task-list">{children}</div>
  </section>;
}

function QuadrantBoard({ overdue, planned, undated, renderRow }: {
  overdue: WorkbenchTodo[]; planned: WorkbenchTodo[]; undated: WorkbenchTodo[];
  renderRow: (todo: WorkbenchTodo) => ReactNode;
}) {
  const pool = [...overdue, ...planned, ...undated];
  return <div className="wb-quadrants">
    {([1, 2, 3, 4] as const).map(key => {
      const meta = QUADRANTS[key];
      const rows = pool.filter(todo => todo.quadrant === key);
      return <section key={key} className="wb-quadrant" style={{ '--q': meta.color } as CSSProperties}>
        <header className="wb-quadrant-head">
          <span className="wb-quadrant-index">Q{key}</span>
          <div>
            <strong>{meta.label}</strong>
            <span>{meta.hint}</span>
          </div>
          <span className="wb-group-count">{rows.length}</span>
        </header>
        <div className="wb-task-list">
          {rows.length > 0 ? rows.map(renderRow) : <div className="wb-quadrant-empty">暂时没有事项</div>}
        </div>
      </section>;
    })}
  </div>;
}

function Composer({ date, projects }: { date: string; projects: WorkbenchProject[] }) {
  const act = useWorkbenchAction();
  const [title, setTitle] = useState('');
  const [important, setImportant] = useState(false);
  const [urgent, setUrgent] = useState(false);
  const [projectId, setProjectId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const submit = async () => {
    const text = title.trim();
    if (!text || submitting) return;
    setSubmitting(true);
    const result = await act(() => workbenchApi.todoCreate({
      title: text, plannedDate: date, important, urgent, projectId: projectId || null,
    }));
    setSubmitting(false);
    if (result !== undefined) {
      setTitle(''); setImportant(false); setUrgent(false);
      inputRef.current?.focus();
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); }
  };
  const quadrant = important ? (urgent ? QUADRANTS[1] : QUADRANTS[2]) : (urgent ? QUADRANTS[3] : QUADRANTS[4]);

  return <div className="wb-card wb-composer">
    <div className="wb-composer-main">
      <span className="wb-composer-plus"><Plus size={16} /></span>
      <input ref={inputRef} className="wb-composer-input" value={title} onChange={event => setTitle(event.target.value)}
        onKeyDown={onKeyDown} placeholder={`添加到 ${formatDay(date)}，回车保存…`} aria-label="新待办标题" />
      <button type="button" className="wb-btn is-primary is-small" disabled={!title.trim() || submitting} onClick={() => void submit()}>
        <Plus size={14} /> 添加
      </button>
    </div>
    <div className="wb-composer-options">
      <button type="button" className={'wb-chip-toggle' + (important ? ' is-on' : '')} data-tone="important"
        onClick={() => setImportant(value => !value)} aria-pressed={important}><Star size={12} /> 重要</button>
      <button type="button" className={'wb-chip-toggle' + (urgent ? ' is-on' : '')} data-tone="urgent"
        onClick={() => setUrgent(value => !value)} aria-pressed={urgent}><Zap size={12} /> 紧急</button>
      <span className="wb-composer-quadrant" style={{ color: quadrant.color }}>
        <span className="wb-group-dot" style={{ background: quadrant.color }} />
        {quadrant.label}
      </span>
      {projects.length > 0 && <select className="wb-select is-small" value={projectId} onChange={event => setProjectId(event.target.value)} aria-label="归属项目">
        <option value="">不归属项目</option>
        {projects.map(project => <option key={project.id} value={project.id}>{project.title}</option>)}
      </select>}
      <span className="wb-composer-hint">待办保存在 Note 的「待办」数据库，可在笔记页原生视图中打开</span>
    </div>
  </div>;
}

function TaskRow({ todo, date, isToday, project, editing, projects, onEdit, onCancelEdit, onToggle, onDelete, onFocus, onSaveEdit }: {
  todo: WorkbenchTodo;
  date: string;
  isToday: boolean;
  project?: WorkbenchProject;
  editing: boolean;
  projects: WorkbenchProject[];
  onEdit: () => void;
  onCancelEdit: () => void;
  onToggle: (completed: boolean) => void;
  onDelete: () => void;
  onFocus: () => void;
  onSaveEdit: (patch: { title: string; plannedDate: string | null; important: boolean; urgent: boolean; projectId: string | null }) => Promise<void>;
}) {
  const notes = useWorkbenchStore(state => state.notes[todo.id] ?? '');
  const saveNote = useWorkbenchStore(state => state.saveNote);
  const [showNote, setShowNote] = useState(false);
  const [draft, setDraft] = useState(notes);
  const [title, setTitle] = useState(todo.title);
  const [editDate, setEditDate] = useState(todo.plannedDate ?? '');
  const [editImportant, setEditImportant] = useState(todo.important);
  const [editUrgent, setEditUrgent] = useState(todo.urgent);
  const [editProject, setEditProject] = useState(todo.projectId ?? '');
  const [saving, setSaving] = useState(false);
  const quadrant = QUADRANTS[todo.quadrant] ?? QUADRANTS[4];
  const style = { '--q-color': quadrant.color } as CSSProperties;

  const startEdit = () => {
    setTitle(todo.title); setEditDate(todo.plannedDate ?? '');
    setEditImportant(todo.important); setEditUrgent(todo.urgent); setEditProject(todo.projectId ?? '');
    onEdit();
  };
  const commitEdit = async () => {
    if (saving) return;
    const text = title.trim();
    if (!text) return;
    setSaving(true);
    await onSaveEdit({ title: text, plannedDate: editDate || null, important: editImportant, urgent: editUrgent, projectId: editProject || null });
    setSaving(false);
  };

  if (editing) {
    return <div className="wb-task is-editing" style={style}>
      <div className="wb-task-edit">
        <input className="wb-input" value={title} autoFocus onChange={event => setTitle(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); void commitEdit(); } if (event.key === 'Escape') onCancelEdit(); }}
          aria-label="待办标题" />
        <div className="wb-task-edit-row">
          <label className="wb-field"><CalendarDays size={13} /><input type="date" className="wb-date-input" value={editDate} onChange={event => setEditDate(event.target.value)} aria-label="计划日期" /></label>
          <button type="button" className={'wb-chip-toggle' + (editImportant ? ' is-on' : '')} data-tone="important" onClick={() => setEditImportant(value => !value)}><Star size={12} /> 重要</button>
          <button type="button" className={'wb-chip-toggle' + (editUrgent ? ' is-on' : '')} data-tone="urgent" onClick={() => setEditUrgent(value => !value)}><Zap size={12} /> 紧急</button>
          {projects.length > 0 && <select className="wb-select is-small" value={editProject} onChange={event => setEditProject(event.target.value)} aria-label="项目">
            <option value="">不归属项目</option>
            {projects.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>}
        </div>
        <div className="wb-task-edit-actions">
          <button type="button" className="wb-btn is-primary is-small" disabled={!title.trim() || saving} onClick={() => void commitEdit()}>{saving ? '保存中…' : '保存'}</button>
          <button type="button" className="wb-btn is-ghost is-small" onClick={onCancelEdit}>取消</button>
          <span className="wb-composer-quadrant" style={{ color: QUADRANTS[editImportant ? (editUrgent ? 1 : 2) : (editUrgent ? 3 : 4)].color }}>
            <span className="wb-group-dot" style={{ background: QUADRANTS[editImportant ? (editUrgent ? 1 : 2) : (editUrgent ? 3 : 4)].color }} />
            {QUADRANTS[editImportant ? (editUrgent ? 1 : 2) : (editUrgent ? 3 : 4)].label}
          </span>
        </div>
      </div>
    </div>;
  }

  const overdue = !todo.completed && todo.plannedDate !== null && todo.plannedDate < date;
  return <div className={'wb-task' + (todo.completed ? ' is-done' : '') + (showNote ? ' is-note-open' : '')} style={style}>
    <button type="button" className={'wb-check' + (todo.completed ? ' is-checked' : '')}
      aria-label={todo.completed ? '标记为未完成' : '标记为完成'} aria-pressed={todo.completed}
      onClick={() => onToggle(!todo.completed)}>
      <Check size={13} strokeWidth={3} />
    </button>
    <div className="wb-task-body">
      <div className="wb-task-title" onDoubleClick={startEdit} title="双击编辑">{todo.title}</div>
      <div className="wb-task-meta">
        {todo.completed && todo.completedAt !== null && <span className="wb-pill" data-tone="done"><CheckCircle2 size={11} /> 完成于 {formatClock(todo.completedAt)}</span>}
        {overdue && <span className="wb-pill" data-tone="danger"><CalendarDays size={11} /> {relativeDay(todo.plannedDate!, date)}</span>}
        {!todo.completed && todo.plannedDate !== null && !overdue && !isToday && <span className="wb-pill" data-tone="accent"><CalendarDays size={11} /> {relativeDay(todo.plannedDate, date)}</span>}
        {!todo.completed && todo.plannedDate !== null && todo.plannedDate > date && isToday && <span className="wb-pill"><CalendarDays size={11} /> {relativeDay(todo.plannedDate, date)}</span>}
        {project && <span className="wb-pill" data-tone="project" style={{ '--tint': project.colorHex } as CSSProperties}><span className="wb-dot" />{project.title}</span>}
        {todo.important && <span className="wb-pill" data-tone="important"><Star size={11} /> 重要</span>}
        {todo.urgent && <span className="wb-pill" data-tone="amber"><Zap size={11} /> 紧急</span>}
        {!todo.completed && todo.quadrant === 4 && <span className="wb-pill wb-pill-muted">{quadrant.hint}</span>}
        {notes && <button type="button" className="wb-pill is-button" onClick={() => { setDraft(notes); setShowNote(value => !value); }}><StickyNote size={11} /> 备注</button>}
      </div>
      {showNote && <div className="wb-note-editor">
        <textarea className="wb-textarea is-compact" value={draft} onChange={event => setDraft(event.target.value)} placeholder="写点上下文、链接或下一步动作…" autoFocus />
        <div className="wb-note-actions">
          <button type="button" className="wb-btn is-small" onClick={() => { saveNote(todo.id, draft); setDraft(draft); setShowNote(false); }}>保存备注</button>
          <button type="button" className="wb-btn is-ghost is-small" onClick={() => { setDraft(notes); setShowNote(false); }}>收起</button>
        </div>
      </div>}
    </div>
    <div className="wb-task-actions">
      {!todo.completed && <button type="button" className="wb-task-action" title="绑定到专注计时" aria-label="绑定到专注计时" onClick={onFocus}><Play size={15} /></button>}
      <button type="button" className="wb-task-action" title="编辑" aria-label="编辑待办" onClick={startEdit}><Pencil size={15} /></button>
      <button type="button" className="wb-task-action" data-tone="danger" title="删除" aria-label="删除待办" onClick={onDelete}><Trash2 size={15} /></button>
    </div>
  </div>;
}

function ProposalsCard({ proposals, today }: { proposals: WorkbenchProposal[]; today: string }) {
  const act = useWorkbenchAction();
  const [busyId, setBusyId] = useState<string | null>(null);
  const apply = async (proposal: WorkbenchProposal) => {
    setBusyId(proposal.id);
    await act(() => workbenchApi.proposalApply(proposal.id), proposal.type === 'reschedule' ? '已确认，待办计划日期已更新' : '已确认这条调整建议');
    setBusyId(null);
  };
  const dismiss = async (proposal: WorkbenchProposal) => {
    setBusyId(proposal.id);
    await act(() => workbenchApi.proposalDismiss(proposal.id));
    setBusyId(null);
  };
  return <section className="wb-proposals" aria-label="待确认提案">
    <div className="wb-proposals-head">
      <span className="wb-proposals-icon"><Sparkles size={16} /></span>
      <div>
        <strong>待确认提案 <span className="wb-group-count">{proposals.length}</span></strong>
        <p>来自复盘的调整建议。确认后才会顺延待办或归档建议，不会绕过你直接改动。</p>
      </div>
    </div>
    <div>
      {proposals.map(proposal => <div key={proposal.id} className="wb-proposal-row">
        <span className="wb-proposal-type" data-type={proposal.type}>
          {proposal.type === 'reschedule' ? <CalendarClock size={15} /> : <Sparkles size={15} />}
        </span>
        <span className="wb-proposal-text">{proposal.text}</span>
        <span className="wb-pill" data-tone={proposal.targetDate <= today ? 'amber' : undefined}>{relativeDay(proposal.targetDate, today)}</span>
        <button type="button" className="wb-btn is-primary is-small" disabled={busyId === proposal.id} onClick={() => void apply(proposal)}>
          <Check size={13} /> 确认
        </button>
        <button type="button" className="wb-btn is-ghost is-small" disabled={busyId === proposal.id} onClick={() => void dismiss(proposal)}>
          <X size={13} /> 忽略
        </button>
      </div>)}
    </div>
  </section>;
}

function PointsCard() {
  const points = useWorkbenchStore(state => state.overview!.points);
  const rules = points.rules;
  const today = points.today;
  const max = Math.max(40, ...points.history.map(day => day.total));
  const rows = [
    { key: 'todo', label: '完成待办', detail: `${today.todoCount} 项 × ${rules.todo}`, value: today.todo, color: '#23A55A' },
    { key: 'project', label: '项目推进', detail: `${today.projectCount} 个项目 × ${rules.project}`, value: today.project, color: '#7C5CFC' },
    { key: 'review', label: '完成复盘', detail: today.reviewDone ? '已复盘' : '写下原因或调整即可', value: today.review, color: '#E8930C' },
    { key: 'focus', label: '专注记录', detail: `${today.focusCount} 次 · ${today.focusMinutes} 分钟`, value: today.focus, color: '#0B9BB5' },
  ];
  return <section className="wb-card wb-card-pad" aria-label="今日积分">
    <div className="wb-card-head">
      <span className="wb-card-title"><span className="wb-title-icon" style={tint('#E8930C')}><Trophy size={14} /></span> 今日积分</span>
      <span className="wb-streak" title={`连续 ${points.activeStreak} 天有积分入账`}><Flame size={13} /> 连续 {points.activeStreak} 天</span>
    </div>
    <div className="wb-points-hero">
      <span className="wb-points-plus">+{today.total}</span>
      <span className="wb-muted">/ 今天由事件自动派生</span>
    </div>
    <div className="wb-points-trend" role="img" aria-label="近 14 天积分趋势">
      {points.history.map((day, index) => <span key={day.date} className={'wb-points-bar' + (index === points.history.length - 1 ? ' is-today' : '') + (day.total === 0 ? ' is-empty' : '')}
        style={{ height: `${Math.max(6, (day.total / max) * 100)}%` }} title={`${formatDayShort(day.date)} · ${day.total} 积分`} />)}
    </div>
    <div className="wb-points-axis"><span>14 天前</span><span>今天</span></div>
    <div className="wb-points-breakdown">
      {rows.map(row => <div key={row.key} className={'wb-points-row' + (row.value === 0 ? ' is-zero' : '')}>
        <span className="wb-points-dot" style={{ background: row.color }} />
        <span className="wb-points-label">{row.label}</span>
        <span className="wb-points-detail">{row.detail}</span>
        <b>+{row.value}</b>
      </div>)}
    </div>
    <div className="wb-level">
      <div className="wb-level-head">
        <span><span className="wb-level-badge">Lv.{points.level}</span> 工作台等级</span>
        <span className="wb-muted">{points.levelCurrent} / {points.levelNext}</span>
      </div>
      <div className="wb-level-bar"><span className="wb-level-fill" style={{ width: `${Math.min(100, points.levelPercent)}%` }} /></div>
      <div className="wb-level-foot">累计 {points.allTotal} 积分 · 本周 {points.weekTotal} · 本月 {points.monthTotal}</div>
    </div>
  </section>;
}

function HabitMini({ habits, date }: { habits: WorkbenchHabit[]; date: string }) {
  const setView = useWorkbenchStore(state => state.setView);
  const act = useWorkbenchAction();
  const [busyId, setBusyId] = useState<string | null>(null);
  const toggle = async (habit: WorkbenchHabit) => {
    setBusyId(habit.id);
    await act(() => workbenchApi.habitToggle(habit.id, date));
    setBusyId(null);
  };
  return <section className="wb-card wb-card-pad" aria-label="习惯打卡">
    <div className="wb-card-head">
      <span className="wb-card-title"><span className="wb-title-icon" style={tint('#23A55A')}><RotateCcw size={14} /></span> 习惯打卡</span>
      <button type="button" className="wb-link-btn" onClick={() => setView('habits')}>{habits.length > 0 ? '管理' : '去创建'}</button>
    </div>
    {habits.length === 0
      ? <EmptyState icon={<Circle size={18} />} title="还没有习惯" hint="每天点一下，积累连续的节奏。" />
      : <div className="wb-mini-habits">
        {habits.map(habit => <div key={habit.id} className="wb-mini-habit" style={{ '--habit-color': habit.colorHex } as CSSProperties}>
          <button type="button" className={'wb-habit-check' + (habit.doneSelected ? ' is-done' : '')} disabled={busyId === habit.id}
            aria-label={habit.doneSelected ? `取消打卡 ${habit.title}` : `打卡 ${habit.title}`} aria-pressed={habit.doneSelected}
            onClick={() => void toggle(habit)}><Check size={14} strokeWidth={3} /></button>
          <span className="wb-mini-habit-title">{habit.title}</span>
          {habit.streak > 0 && <span className="wb-streak" title={`连续 ${habit.streak} 天`}><Flame size={12} /> {habit.streak} 天</span>}
        </div>)}
      </div>}
  </section>;
}