import { useState } from 'react';
import type { CSSProperties } from 'react';
import { Check, Flame, Plus, Repeat, Trash2 } from 'lucide-react';
import { workbenchApi } from './api';
import { HABIT_COLORS, EmptyState } from './bits';
import { addDays, diffDays, formatDay, startOfWeek, weekdayShort } from './dates';
import { useWorkbenchAction } from './useAction';
import { useWorkbenchStore } from './store';
import type { WorkbenchHabit } from './types';

const HEAT_WEEKS = 12;

export function HabitsView() {
  const overview = useWorkbenchStore(state => state.overview);
  const act = useWorkbenchAction();
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [color, setColor] = useState(HABIT_COLORS[0]);
  const [saving, setSaving] = useState(false);
  if (!overview) return null;
  const { habits, date, today } = overview;

  const openCreate = () => { setTitle(''); setColor(HABIT_COLORS[habits.length % HABIT_COLORS.length]); setCreating(true); };
  const submit = async () => {
    const text = title.trim();
    if (!text || saving) return;
    setSaving(true);
    const created = await act(() => workbenchApi.habitCreate({ title: text, colorHex: color }), '习惯已创建');
    setSaving(false);
    if (created) { setCreating(false); setTitle(''); }
  };

  return <div className="wb-view">
    <div className="wb-view-head">
      <div>
        <h2 className="wb-section-title">习惯</h2>
        <p className="wb-section-sub">每个习惯每天一条打卡记录，存进「习惯打卡」数据库（一行一天）；连续天数和热力图都由这些记录派生。</p>
      </div>
      <div className="wb-view-head-actions">
        <button type="button" className="wb-btn is-primary" onClick={openCreate}><Plus size={15} /> 新建习惯</button>
      </div>
    </div>

    {creating && <div className="wb-card wb-project-form">
      <input className="wb-input" autoFocus value={title} onChange={event => setTitle(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) void submit(); if (event.key === 'Escape') setCreating(false); }}
        placeholder="习惯名称，例如：背 20 个单词、23:30 前睡觉" aria-label="习惯名称" />
      <div className="wb-project-form-row">
        <div className="wb-swatches" role="group" aria-label="习惯颜色">
          {HABIT_COLORS.map(swatch => <button type="button" key={swatch} className={'wb-swatch' + (color === swatch ? ' is-active' : '')}
            style={{ '--swatch': swatch } as CSSProperties} aria-label={`颜色 ${swatch}`} onClick={() => setColor(swatch)} />)}
        </div>
        <div className="wb-project-form-actions">
          <button type="button" className="wb-btn is-primary" disabled={!title.trim() || saving} onClick={() => void submit()}>{saving ? '创建中…' : '创建习惯'}</button>
          <button type="button" className="wb-btn is-ghost" onClick={() => setCreating(false)}>取消</button>
        </div>
      </div>
    </div>}

    {habits.length === 0 && !creating
      ? <div className="wb-card"><EmptyState icon={<Repeat size={22} />} title="还没有习惯"
        hint="先建 1–2 个小习惯。每天点一下，热力图会替你记住坚持。" /></div>
      : <div className="wb-habits-grid">
        {habits.map(habit => <HabitCard key={habit.id} habit={habit} date={date} today={today} />)}
      </div>}
  </div>;
}

function HabitCard({ habit, date, today }: { habit: WorkbenchHabit; date: string; today: string }) {
  const act = useWorkbenchAction();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const checked = new Set(habit.checkedDates);
  const weekStart = startOfWeek(date);
  const weekDays = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  const heatStart = addDays(weekStart, -(HEAT_WEEKS - 1) * 7);
  const heatDays = Array.from({ length: HEAT_WEEKS * 7 }, (_, index) => addDays(heatStart, index));
  const doneCount = heatDays.filter(day => checked.has(day)).length;

  const toggle = async (day: string) => {
    if (diffDays(day, today) > 0 || busy) return;
    setBusy(day);
    await act(() => workbenchApi.habitToggle(habit.id, day));
    setBusy(null);
  };
  const remove = async () => {
    if (!confirmDelete) { setConfirmDelete(true); window.setTimeout(() => setConfirmDelete(false), 3500); return; }
    await act(() => workbenchApi.habitDelete(habit.id), '习惯已删除');
  };

  return <article className="wb-card wb-habit-card" style={{ '--habit-color': habit.colorHex } as CSSProperties}>
    <header className="wb-habit-head">
      <span className="wb-habit-badge"><Repeat size={16} /></span>
      <div className="wb-habit-title-wrap">
        <h3>{habit.title}</h3>
        <span className="wb-muted wb-small-text">近 12 周打卡 {doneCount} 天 · 累计 {habit.totalCheckins} 次</span>
      </div>
      <span className={'wb-habit-streak' + (habit.streak > 0 ? ' is-hot' : '')} title="连续打卡天数"><Flame size={14} /> {habit.streak} 天</span>
    </header>

    <div className="wb-week-strip" role="group" aria-label={`${formatDay(date)} 所在周的打卡`}>
      {weekDays.map(day => {
        const done = checked.has(day);
        const future = diffDays(day, today) > 0;
        return <div key={day} className="wb-week-day">
          <span>{weekdayShort(day)}</span>
          <button type="button" disabled={future || busy === day}
            className={'wb-week-dot' + (done ? ' is-done' : '') + (day === date ? ' is-today' : '')}
            title={`${formatDay(day)} · ${done ? '已打卡，点击取消' : future ? '还没到这一天' : '点击打卡'}`}
            aria-label={`${formatDay(day)} ${done ? '取消打卡' : '打卡'}`} aria-pressed={done}
            onClick={() => void toggle(day)}>{done ? <Check size={14} strokeWidth={3} /> : null}</button>
        </div>;
      })}
    </div>

    <div className="wb-heatmap-wrap">
      <div className="wb-heatmap" role="img" aria-label={`${habit.title} 近 12 周热力图`}>
        {heatDays.map(day => {
          const done = checked.has(day);
          const future = diffDays(day, today) > 0;
          return <span key={day} className={'wb-heat-cell' + (done ? ' is-done' : '') + (day === date ? ' is-today' : '') + (future ? ' is-future' : '')}
            title={`${formatDay(day)} · ${done ? '已打卡' : '未打卡'}`} />;
        })}
      </div>
      <div className="wb-heatmap-legend"><span>12 周前</span><span className="wb-heatmap-scale"><i /><i /><i className="is-mid" /><i className="is-full" /></span><span>本周</span></div>
    </div>

    <footer className="wb-habit-foot">
      <span className="wb-muted wb-small-text">每个圆点都是一条数据库行，可在原生视图查看</span>
      <button type="button" className={'wb-btn is-small ' + (confirmDelete ? 'is-danger-solid' : 'is-ghost')} onClick={() => void remove()}>
        <Trash2 size={13} /> {confirmDelete ? '确认删除？' : '删除'}
      </button>
    </footer>
  </article>;
}