import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties, DragEvent, KeyboardEvent } from 'react';
import {
  ArrowRight, CalendarDays, Check, ChevronLeft, ChevronRight, Pencil, Plus, Star, Trash2, Zap,
} from 'lucide-react';
import { workbenchApi } from './api';
import { QUADRANTS, tint } from './bits';
import {
  addDays, addMonths, daysInMonth, diffDays, formatDay, monthLabel, relativeDay, sameMonth,
  startOfMonth, startOfWeek, toDate, toDay, weekdayLabel,
} from './dates';
import { useWorkbenchStore } from './store';
import { useWorkbenchAction } from './useAction';
import type { WorkbenchProject, WorkbenchTodo } from './types';

/** Monday-first weekday header, matching startOfWeek(). */
const WEEK_HEAD = ['一', '二', '三', '四', '五', '六', '日'];
/** Chips rendered per day cell before collapsing into a "+N" counter. */
const MAX_CHIPS = 3;
/** Overdue rows listed under the selected-day panel before it says "and N more". */
const MAX_OVERDUE = 6;

function orderTodos(left: WorkbenchTodo, right: WorkbenchTodo): number {
  if (left.completed !== right.completed) return left.completed ? 1 : -1;
  return left.quadrant - right.quadrant
    || right.priority - left.priority
    || (left.plannedTs ?? Number.MAX_SAFE_INTEGER) - (right.plannedTs ?? Number.MAX_SAFE_INTEGER)
    || left.createdAt - right.createdAt;
}

/**
 * Month calendar for the workbench home: browse every day of a month, see the
 * todos planned for each day, and add / check / rename / delete / reschedule them
 * without leaving the dashboard. Data comes from the existing `workbench.overview`
 * payload (all todos carry `plannedDate`), so nothing new is stored.
 */
export function CalendarModule() {
  const overview = useWorkbenchStore(state => state.overview);
  const setView = useWorkbenchStore(state => state.setView);
  const setDate = useWorkbenchStore(state => state.setDate);
  const act = useWorkbenchAction();

  const fallback = toDay(new Date());
  const today = overview?.today ?? fallback;
  const [cursor, setCursor] = useState(() => startOfMonth(overview?.date ?? fallback));
  const [selected, setSelected] = useState(() => overview?.date ?? fallback);
  const [draft, setDraft] = useState('');
  const [important, setImportant] = useState(false);
  const [urgent, setUrgent] = useState(false);
  const [projectId, setProjectId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropDay, setDropDay] = useState<string | null>(null);

  const todos = overview?.todos ?? [];
  const projects = overview?.projects ?? [];
  const habits = overview?.habits ?? [];

  // Follow the dashboard date when the user moves it with the top-bar arrows.
  const overviewDate = overview?.date ?? '';
  useEffect(() => {
    if (!overviewDate) return;
    setSelected(overviewDate);
    setCursor(startOfMonth(overviewDate));
  }, [overviewDate]);

  const byDate = useMemo(() => {
    const map = new Map<string, WorkbenchTodo[]>();
    for (const todo of todos) {
      if (!todo.plannedDate) continue;
      const bucket = map.get(todo.plannedDate);
      if (bucket) bucket.push(todo); else map.set(todo.plannedDate, [todo]);
    }
    for (const bucket of map.values()) bucket.sort(orderTodos);
    return map;
  }, [todos]);

  const todoById = useMemo(() => new Map(todos.map(todo => [todo.id, todo])), [todos]);
  const projectById = useMemo(() => new Map(projects.map(project => [project.id, project])), [projects]);

  const habitByDate = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const habit of habits) {
      for (const day of habit.checkedDates) {
        const bucket = map.get(day);
        if (bucket) bucket.push(habit.colorHex); else map.set(day, [habit.colorHex]);
      }
    }
    return map;
  }, [habits]);

  const cells = useMemo(() => {
    const first = startOfMonth(cursor);
    const gridStart = startOfWeek(first);
    const last = addDays(first, daysInMonth(cursor) - 1);
    const weeks = Math.ceil((diffDays(last, gridStart) + 1) / 7);
    return Array.from({ length: weeks * 7 }, (_, index) => {
      const day = addDays(gridStart, index);
      const value = toDate(day);
      return {
        day,
        dayOfMonth: value.getDate(),
        inMonth: sameMonth(day, cursor),
        weekend: value.getDay() === 0 || value.getDay() === 6,
        todos: byDate.get(day) ?? [],
        habits: habitByDate.get(day) ?? [],
      };
    });
  }, [cursor, byDate, habitByDate]);

  const monthStats = useMemo(() => {
    let total = 0;
    let done = 0;
    for (const [day, bucket] of byDate) {
      if (!sameMonth(day, cursor)) continue;
      total += bucket.length;
      done += bucket.filter(todo => todo.completed).length;
    }
    return { total, done, open: total - done };
  }, [byDate, cursor]);

  const dayTodos = byDate.get(selected) ?? [];
  const overdue = useMemo(
    () => todos.filter(todo => !todo.completed && todo.plannedDate !== null && todo.plannedDate < today).sort(orderTodos),
    [todos, today],
  );

  const select = (day: string) => {
    setSelected(day);
    if (!sameMonth(day, cursor)) setCursor(startOfMonth(day));
  };
  const goToday = () => { setCursor(startOfMonth(today)); setSelected(today); };
  const openInToday = () => {
    setDate(selected === today ? null : selected);
    setView('today');
  };

  const addTodo = async () => {
    const text = draft.trim();
    if (!text || submitting) return;
    setSubmitting(true);
    const result = await act(
      () => workbenchApi.todoCreate({ title: text, plannedDate: selected, important, urgent, projectId: projectId || null }),
      `已添加到 ${formatDay(selected)}`,
    );
    setSubmitting(false);
    if (result !== undefined) { setDraft(''); setImportant(false); setUrgent(false); }
  };
  const onDraftKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); void addTodo(); }
  };
  const toggle = (todo: WorkbenchTodo) => { void act(() => workbenchApi.todoToggle(todo.id, !todo.completed)); };
  const remove = (todo: WorkbenchTodo) => {
    if (editingId === todo.id) setEditingId(null);
    void act(() => workbenchApi.todoDelete(todo.id), '已删除待办');
  };
  const reschedule = (id: string, day: string) => {
    const todo = todoById.get(id);
    if (!todo || todo.plannedDate === day) return;
    void act(() => workbenchApi.todoUpdate({ id, plannedDate: day }), `「${todo.title}」已改到 ${formatDay(day)}`);
  };
  const rename = async (id: string, title: string) => {
    const text = title.trim();
    if (!text) return;
    const result = await act(() => workbenchApi.todoUpdate({ id, title: text }), '已保存标题');
    if (result !== undefined) setEditingId(null);
  };

  const onDragStart = (event: DragEvent<HTMLElement>, todo: WorkbenchTodo) => {
    setDragId(todo.id);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', todo.id);
  };
  const onDragEnd = () => { setDragId(null); setDropDay(null); };
  const onDragOver = (event: DragEvent<HTMLElement>, day: string) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dropDay !== day) setDropDay(day);
  };
  const onDragLeave = (event: DragEvent<HTMLElement>, day: string) => {
    const next = event.relatedTarget as Node | null;
    if (next && event.currentTarget.contains(next)) return;
    setDropDay(current => (current === day ? null : current));
  };
  const onDrop = (event: DragEvent<HTMLElement>, day: string) => {
    event.preventDefault();
    const id = event.dataTransfer.getData('text/plain') || dragId;
    setDragId(null);
    setDropDay(null);
    if (id) reschedule(id, day);
  };

  return <section className="wb-card wb-card-pad wb-cal" aria-label="日历视图">
    <div className="wb-ov-card-head wb-cal-head">
      <span className="wb-ov-card-title">
        <span className="wb-title-icon" style={tint('#3370FF')}><CalendarDays size={14} /></span>
        日历视图
        <em className="wb-cal-month">{monthLabel(cursor)}</em>
      </span>
      <div className="wb-cal-head-right">
        <span className="wb-cal-stat">
          本月 <strong>{monthStats.total}</strong> 项
          <i />
          已完成 <strong>{monthStats.done}</strong>
          <i />
          待办 <strong>{monthStats.open}</strong>
        </span>
        <div className="wb-cal-nav" role="group" aria-label="月份切换">
          <button type="button" className="wb-icon-btn" aria-label="上个月" title="上个月" onClick={() => setCursor(addMonths(cursor, -1))}><ChevronLeft size={16} /></button>
          <button type="button" className="wb-btn is-small" onClick={goToday}>今天</button>
          <button type="button" className="wb-icon-btn" aria-label="下个月" title="下个月" onClick={() => setCursor(addMonths(cursor, 1))}><ChevronRight size={16} /></button>
        </div>
      </div>
    </div>

    <div className="wb-cal-body">
      <div className="wb-cal-grid-wrap">
        <div className="wb-cal-weekdays" aria-hidden="true">
          {WEEK_HEAD.map(label => <span key={label}>{label}</span>)}
        </div>
        <div className="wb-cal-grid" role="group" aria-label={`${monthLabel(cursor)} 日历`}>
          {cells.map(cell => {
            const open = cell.todos.filter(todo => !todo.completed).length;
            return <div key={cell.day} role="button" tabIndex={0}
              aria-pressed={cell.day === selected}
              aria-label={`${formatDay(cell.day)}，${cell.todos.length} 项待办`}
              className={'wb-cal-cell'
                + (cell.inMonth ? '' : ' is-outside')
                + (cell.weekend ? ' is-weekend' : '')
                + (cell.day === today ? ' is-today' : '')
                + (cell.day === selected ? ' is-selected' : '')
                + (dropDay === cell.day ? ' is-drop' : '')}
              onClick={() => select(cell.day)}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(cell.day); }
              }}
              onDragOver={event => onDragOver(event, cell.day)}
              onDragLeave={event => onDragLeave(event, cell.day)}
              onDrop={event => onDrop(event, cell.day)}>
              <span className="wb-cal-cell-top">
                <span className="wb-cal-daynum">{cell.dayOfMonth}</span>
                {cell.todos.length > 0 && <span className={'wb-cal-count' + (open === 0 ? ' is-clear' : '')}>{cell.todos.length - open}/{cell.todos.length}</span>}
              </span>
              <span className="wb-cal-chips">
                {cell.todos.slice(0, MAX_CHIPS).map(todo => <span key={todo.id}
                  className={'wb-cal-chip' + (todo.completed ? ' is-done' : '') + (dragId === todo.id ? ' is-dragging' : '')}
                  style={{ '--q-color': QUADRANTS[todo.quadrant]?.color ?? '#4F6BF6' } as CSSProperties}
                  title={`${todo.title}${todo.completed ? '（已完成）' : ''} · 拖拽可改期`}
                  draggable
                  onDragStart={event => onDragStart(event, todo)}
                  onDragEnd={onDragEnd}>
                  <i className="wb-cal-chip-dot" />{todo.title}
                </span>)}
                {cell.todos.length > MAX_CHIPS && <span className="wb-cal-more">还有 {cell.todos.length - MAX_CHIPS} 项</span>}
              </span>
              {cell.habits.length > 0 && <span className="wb-cal-habits" aria-hidden="true">
                {cell.habits.slice(0, 5).map((color, index) => <i key={index} style={{ background: color }} />)}
              </span>}
            </div>;
          })}
        </div>
        <p className="wb-cal-hint">点击日期查看当天待办；把待办拖到别的日期即可改期。</p>
      </div>

      <aside className="wb-cal-side" aria-label={`${formatDay(selected)} 的待办`}>
        <header className="wb-cal-side-head">
          <div>
            <strong>{formatDay(selected)}</strong>
            <span>{weekdayLabel(selected)} · {relativeDay(selected, today)}</span>
          </div>
          <button type="button" className="wb-link-btn" onClick={openInToday}>在「今天」打开 <ArrowRight size={12} /></button>
        </header>

        <div className="wb-cal-add">
          <input className="wb-input is-small" value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={onDraftKey}
            placeholder={`添加到 ${formatDay(selected)}，回车保存…`} aria-label="新待办标题" />
          <div className="wb-cal-add-opts">
            <button type="button" className={'wb-chip-toggle' + (important ? ' is-on' : '')} data-tone="important"
              aria-pressed={important} onClick={() => setImportant(value => !value)}><Star size={12} /> 重要</button>
            <button type="button" className={'wb-chip-toggle' + (urgent ? ' is-on' : '')} data-tone="urgent"
              aria-pressed={urgent} onClick={() => setUrgent(value => !value)}><Zap size={12} /> 紧急</button>
            {projects.length > 0 && <select className="wb-select is-small" value={projectId} onChange={event => setProjectId(event.target.value)} aria-label="归属项目">
              <option value="">不归属项目</option>
              {projects.map(project => <option key={project.id} value={project.id}>{project.title}</option>)}
            </select>}
            <button type="button" className="wb-btn is-primary is-small wb-cal-add-btn" disabled={!draft.trim() || submitting} onClick={() => void addTodo()}>
              <Plus size={13} /> 添加
            </button>
          </div>
        </div>

        <div className="wb-cal-list">
          {dayTodos.length === 0
            ? <div className="wb-ov-empty wb-cal-empty">这一天还没有安排，在上方输入一条即可添加。</div>
            : dayTodos.map(todo => <CalendarRow key={todo.id} todo={todo}
              project={todo.projectId ? projectById.get(todo.projectId) : undefined}
              editing={editingId === todo.id}
              onEdit={() => setEditingId(todo.id)}
              onCancelEdit={() => setEditingId(null)}
              onToggle={() => toggle(todo)}
              onDelete={() => remove(todo)}
              onRename={title => void rename(todo.id, title)} />)}
        </div>

        {overdue.length > 0 && <div className="wb-cal-overdue">
          <div className="wb-cal-overdue-head">
            逾期未完成 <span className="wb-group-count">{overdue.length}</span>
            <em>可一键改到 {formatDay(selected)}</em>
          </div>
          {overdue.slice(0, MAX_OVERDUE).map(todo => <div key={todo.id} className="wb-cal-row is-overdue">
            <button type="button" className="wb-check is-mini" style={{ '--q-color': '#E5484D' } as CSSProperties}
              aria-label={`完成「${todo.title}」`} onClick={() => toggle(todo)}><Check size={11} strokeWidth={3} /></button>
            <span className="wb-cal-row-title" title={todo.title}>{todo.title}</span>
            <span className="wb-pill" data-tone="danger">{relativeDay(todo.plannedDate!, today)}</span>
            <button type="button" className="wb-btn is-small" onClick={() => reschedule(todo.id, selected)}>改到 {formatDay(selected)}</button>
          </div>)}
          {overdue.length > MAX_OVERDUE && <p className="wb-cal-overdue-more">还有 {overdue.length - MAX_OVERDUE} 项逾期，去「今天」查看全部。</p>}
        </div>}
      </aside>
    </div>
  </section>;
}

function CalendarRow({ todo, project, editing, onEdit, onCancelEdit, onToggle, onDelete, onRename }: {
  todo: WorkbenchTodo;
  project?: WorkbenchProject;
  editing: boolean;
  onEdit: () => void;
  onCancelEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
  onRename: (title: string) => void;
}) {
  const [title, setTitle] = useState(todo.title);
  const quadrant = QUADRANTS[todo.quadrant] ?? QUADRANTS[4];
  const style = { '--q-color': quadrant.color } as CSSProperties;

  if (editing) {
    return <div className="wb-cal-row is-editing">
      <input className="wb-input is-small" value={title} autoFocus onChange={event => setTitle(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') { event.preventDefault(); onRename(title); }
          if (event.key === 'Escape') { setTitle(todo.title); onCancelEdit(); }
        }}
        aria-label="待办标题" />
      <button type="button" className="wb-btn is-primary is-small" disabled={!title.trim()} onClick={() => onRename(title)}>保存</button>
      <button type="button" className="wb-btn is-ghost is-small" onClick={() => { setTitle(todo.title); onCancelEdit(); }}>取消</button>
    </div>;
  }

  return <div className={'wb-cal-row' + (todo.completed ? ' is-done' : '')} style={style}>
    <button type="button" className={'wb-check' + (todo.completed ? ' is-checked' : '')}
      aria-label={todo.completed ? `取消完成「${todo.title}」` : `完成「${todo.title}」`}
      aria-pressed={todo.completed} onClick={onToggle}><Check size={13} strokeWidth={3} /></button>
    <span className="wb-cal-row-title" title={todo.title} onDoubleClick={() => { setTitle(todo.title); onEdit(); }}>{todo.title}</span>
    {project && <span className="wb-pill" data-tone="project" style={{ '--tint': project.colorHex } as CSSProperties}><span className="wb-dot" />{project.title}</span>}
    {todo.quadrant !== 4 && <span className="wb-ov-tag" data-tone={todo.quadrant === 1 ? 'high' : 'mid'}>{quadrant.short}</span>}
    <span className="wb-cal-row-actions">
      <button type="button" className="wb-task-action" title="改名" aria-label={`修改「${todo.title}」`} onClick={() => { setTitle(todo.title); onEdit(); }}><Pencil size={14} /></button>
      <button type="button" className="wb-task-action" data-tone="danger" title="删除" aria-label={`删除「${todo.title}」`} onClick={onDelete}><Trash2 size={14} /></button>
    </span>
  </div>;
}
