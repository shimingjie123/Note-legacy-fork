import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { CalendarDays, Check, ExternalLink, FolderKanban, Plus, Trash2, X } from 'lucide-react';
import { workbenchApi } from './api';
import { PROJECT_COLORS, ProgressRing, STATUS_META, EmptyState, tint } from './bits';
import { formatDay, formatDayShort, relativeDay } from './dates';
import { useWorkbenchAction } from './useAction';
import { useWorkbenchStore } from './store';
import type { ProjectStatus, WorkbenchProject, WorkbenchTodo } from './types';

const STATUS_ORDER: Record<ProjectStatus, number> = { active: 0, paused: 1, done: 2 };

export function ProjectsView({ onOpenEntity }: { onOpenEntity?: (id: string, kind?: string) => void }) {
  const overview = useWorkbenchStore(state => state.overview);
  const selectedProjectId = useWorkbenchStore(state => state.selectedProjectId);
  const setSelectedProjectId = useWorkbenchStore(state => state.setSelectedProjectId);
  const act = useWorkbenchAction();
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [color, setColor] = useState(PROJECT_COLORS[0]);
  const [target, setTarget] = useState('');
  const [saving, setSaving] = useState(false);
  const projects = useMemo(() => !overview ? [] : [...overview.projects].sort((left, right) =>
    STATUS_ORDER[left.status] - STATUS_ORDER[right.status] || right.updatedAt - left.updatedAt), [overview]);
  if (!overview) return null;
  const selected = projects.find(project => project.id === selectedProjectId) ?? null;
  const selectedTodos = selected ? overview.todos.filter(todo => todo.projectId === selected.id) : [];

  const resetForm = () => { setTitle(''); setColor(PROJECT_COLORS[projects.length % PROJECT_COLORS.length]); setTarget(''); };
  const openCreate = () => { resetForm(); setCreating(true); };
  const submit = async () => {
    const text = title.trim();
    if (!text || saving) return;
    setSaving(true);
    const created = await act(() => workbenchApi.projectCreate({ title: text, colorHex: color, targetDate: target || null }), '项目已创建');
    setSaving(false);
    if (created) { setCreating(false); resetForm(); }
  };

  return <div className="wb-view">
    <div className="wb-view-head">
      <div>
        <h2 className="wb-section-title">项目</h2>
        <p className="wb-section-sub">进度由关联待办的完成率自动派生，不需要手动填写。项目本身也是 Note 数据库中的一行。</p>
      </div>
      <div className="wb-view-head-actions">
        {overview.databases.projects && onOpenEntity && <button type="button" className="wb-btn is-ghost" title="在笔记页以原生数据库视图打开"
          onClick={() => onOpenEntity(overview.databases.projects, 'database')}><ExternalLink size={14} /> 原生视图</button>}
        <button type="button" className="wb-btn is-primary" onClick={openCreate}><Plus size={15} /> 新建项目</button>
      </div>
    </div>

    {creating && <div className="wb-card wb-project-form">
      <input className="wb-input" autoFocus value={title} onChange={event => setTitle(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) void submit(); if (event.key === 'Escape') setCreating(false); }}
        placeholder="项目名称，例如：毕业设计 · 核电厂故障诊断" aria-label="项目名称" />
      <div className="wb-project-form-row">
        <div className="wb-swatches" role="group" aria-label="项目颜色">
          {PROJECT_COLORS.map(swatch => <button type="button" key={swatch} className={'wb-swatch' + (color === swatch ? ' is-active' : '')}
            style={{ '--swatch': swatch } as CSSProperties} aria-label={`颜色 ${swatch}`} onClick={() => setColor(swatch)} />)}
        </div>
        <label className="wb-field"><CalendarDays size={13} /><span>目标日期</span>
          <input type="date" className="wb-date-input" value={target} onChange={event => setTarget(event.target.value)} />
        </label>
        <div className="wb-project-form-actions">
          <button type="button" className="wb-btn is-primary" disabled={!title.trim() || saving} onClick={() => void submit()}>{saving ? '创建中…' : '创建项目'}</button>
          <button type="button" className="wb-btn is-ghost" onClick={() => setCreating(false)}>取消</button>
        </div>
      </div>
    </div>}

    {projects.length === 0 && !creating
      ? <div className="wb-card"><EmptyState icon={<FolderKanban size={22} />} title="还没有项目"
        hint="建一个项目，把待办归属进去，进度就会自动算出来。" /></div>
      : <div className="wb-projects-grid">
        {projects.map(project => <ProjectCard key={project.id} project={project} today={overview.today}
          onOpen={() => setSelectedProjectId(project.id)} />)}
        {projects.length > 0 && <button type="button" className="wb-project-card wb-project-new" onClick={openCreate}>
          <Plus size={18} /> 新建项目
        </button>}
      </div>}

    {selected && <ProjectSheet key={selected.id} project={selected} todos={selectedTodos} today={overview.today}
      onClose={() => setSelectedProjectId(null)} />}
  </div>;
}

function ProjectCard({ project, today, onOpen }: { project: WorkbenchProject; today: string; onOpen: () => void }) {
  const meta = STATUS_META[project.status];
  const { total, done, percent } = project.progress;
  const overdue = project.status !== 'done' && project.targetDate !== null && project.targetDate < today;
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(); }
  };
  return <article role="button" tabIndex={0} aria-label={`打开项目 ${project.title}`} onClick={onOpen} onKeyDown={onKeyDown}
    className={'wb-project-card' + (project.status === 'done' ? ' is-done' : '')}
    style={{ '--project-color': project.colorHex } as CSSProperties}>
    <div className="wb-project-top">
      <span className="wb-status-pill" style={tint(meta.color)}><span className="wb-dot" />{meta.label}</span>
      {project.targetDate && <span className={'wb-pill' + (overdue ? '' : ' wb-pill-muted')} data-tone={overdue ? 'danger' : undefined}>
        <CalendarDays size={11} /> {overdue ? `已逾期 ${Math.max(1, Math.round((new Date(today).getTime() - new Date(project.targetDate).getTime()) / 86400000))} 天` : `${formatDayShort(project.targetDate)} 截止`}
      </span>}
    </div>
    <h3 className="wb-project-title">{project.title}</h3>
    <p className="wb-project-notes">{project.notes?.trim() ? project.notes.trim() : '关联待办后，进度会自动出现在这里。'}</p>
    <div className="wb-project-progress">
      <div className="wb-project-percent-row">
        <span className="wb-project-percent">{percent}<small>%</small></span>
        <span className="wb-muted">{done} / {total} 项待办已完成</span>
      </div>
      <div className="wb-progress"><span className="wb-progress-fill" style={{ width: `${percent}%` }} /></div>
    </div>
    <div className="wb-project-foot">
      <span>{total === 0 ? '还没有关联待办' : percent === 100 ? '全部完成，可以收尾了' : `还剩 ${total - done} 项`}</span>
      <span className="wb-project-open">查看详情 →</span>
    </div>
  </article>;
}

function ProjectSheet({ project, todos, today, onClose }: {
  project: WorkbenchProject;
  todos: WorkbenchTodo[];
  today: string;
  onClose: () => void;
}) {
  const act = useWorkbenchAction();
  const [notes, setNotes] = useState(project.notes ?? '');
  const [newTodo, setNewTodo] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [adding, setAdding] = useState(false);
  useEffect(() => { setNotes(project.notes ?? ''); }, [project.id, project.notes]);
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const meta = STATUS_META[project.status];
  const setStatus = (status: ProjectStatus) => { void act(() => workbenchApi.projectUpdate({ id: project.id, status })); };
  const addTodo = async () => {
    const text = newTodo.trim();
    if (!text || adding) return;
    setAdding(true);
    const created = await act(() => workbenchApi.todoCreate({ title: text, plannedDate: today, projectId: project.id }));
    setAdding(false);
    if (created) setNewTodo('');
  };
  const remove = async () => {
    if (!confirmDelete) { setConfirmDelete(true); window.setTimeout(() => setConfirmDelete(false), 3500); return; }
    await act(() => workbenchApi.projectDelete(project.id), '项目已删除');
    onClose();
  };
  return <div className="wb-sheet-scrim" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <aside className="wb-sheet" role="dialog" aria-modal="true" aria-label={`项目详情：${project.title}`}>
      <header className="wb-sheet-head">
        <span className="wb-sheet-swatch" style={{ background: project.colorHex }} />
        <div className="wb-sheet-title-wrap">
          <span className="wb-sheet-eyebrow">项目 · {meta.label}</span>
          <h3>{project.title}</h3>
        </div>
        <button type="button" className="wb-icon-btn" onClick={onClose} aria-label="关闭"><X size={17} /></button>
      </header>

      <div className="wb-sheet-progress">
        <ProgressRing size={76} stroke={7} percent={project.progress.percent} color={project.colorHex}>
          <span className="wb-sheet-percent">{project.progress.percent}<small>%</small></span>
        </ProgressRing>
        <div>
          <strong>{project.progress.done} / {project.progress.total} 项待办完成</strong>
          <p className="wb-muted">进度 = 已完成待办 ÷ 关联待办总数，自动派生。</p>
        </div>
      </div>

      <div className="wb-sheet-block">
        <span className="wb-sheet-label">状态</span>
        <div className="wb-segmented is-full" role="group" aria-label="项目状态">
          {(['active', 'paused', 'done'] as const).map(status => <button type="button" key={status}
            className={project.status === status ? 'is-active' : ''} onClick={() => setStatus(status)}>{STATUS_META[status].label}</button>)}
        </div>
      </div>

      <div className="wb-sheet-block">
        <label className="wb-sheet-label" htmlFor="wb-project-target">目标日期</label>
        <input id="wb-project-target" type="date" className="wb-input is-small" value={project.targetDate ?? ''}
          onChange={event => { void act(() => workbenchApi.projectUpdate({ id: project.id, targetDate: event.target.value || null })); }} />
        {project.targetDate && <span className="wb-muted wb-small-text">{relativeDay(project.targetDate, today)}{project.targetDate > today ? ` · 还有 ${Math.round((new Date(project.targetDate).getTime() - new Date(today).getTime()) / 86400000)} 天` : ''}</span>}
      </div>

      <div className="wb-sheet-block">
        <label className="wb-sheet-label" htmlFor="wb-project-notes">说明</label>
        <textarea id="wb-project-notes" className="wb-textarea is-compact" value={notes} placeholder="目标、范围、下一步…"
          onChange={event => setNotes(event.target.value)}
          onBlur={() => { if (notes !== (project.notes ?? '')) void act(() => workbenchApi.projectUpdate({ id: project.id, notes })); }} />
      </div>

      <div className="wb-sheet-block">
        <span className="wb-sheet-label">关联待办 <span className="wb-group-count">{todos.length}</span></span>
        <div className="wb-task-list">
          {todos.length === 0 && <div className="wb-quadrant-empty">还没有待办归属到这个项目。</div>}
          {todos.map(todo => <div key={todo.id} className={'wb-task wb-task-compact' + (todo.completed ? ' is-done' : '')} style={{ '--q-color': ['#E5484D', '#4F6BF6', '#E8930C', '#7C8698'][todo.quadrant - 1] } as CSSProperties}>
            <button type="button" className={'wb-check' + (todo.completed ? ' is-checked' : '')} aria-label={todo.completed ? '标记为未完成' : '标记为完成'}
              onClick={() => { void act(() => workbenchApi.todoToggle(todo.id, !todo.completed)); }}><Check size={13} strokeWidth={3} /></button>
            <div className="wb-task-body">
              <div className="wb-task-title">{todo.title}</div>
              {todo.plannedDate && <div className="wb-task-meta"><span className={'wb-pill' + (todo.plannedDate < today && !todo.completed ? '' : ' wb-pill-muted')} data-tone={todo.plannedDate < today && !todo.completed ? 'danger' : undefined}>
                <CalendarDays size={11} /> {relativeDay(todo.plannedDate, today)}</span></div>}
            </div>
          </div>)}
        </div>
        <div className="wb-sheet-add">
          <input className="wb-input is-small" value={newTodo} onChange={event => setNewTodo(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) void addTodo(); }}
            placeholder={`给项目加一条待办（默认 ${formatDay(today)}）…`} aria-label="给项目添加待办" />
          <button type="button" className="wb-btn is-primary is-small" disabled={!newTodo.trim() || adding} onClick={() => void addTodo()}><Plus size={14} /> 添加</button>
        </div>
      </div>

      <footer className="wb-sheet-foot">
        <button type="button" className={'wb-btn is-small ' + (confirmDelete ? 'is-danger-solid' : 'is-danger')} onClick={() => void remove()}>
          <Trash2 size={13} /> {confirmDelete ? '再点一次确认删除' : '删除项目'}
        </button>
      </footer>
    </aside>
  </div>;
}