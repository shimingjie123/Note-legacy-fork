import { useEffect, useState } from 'react';
import { ArrowRight, CalendarDays, CheckCircle2, CircleDot, ExternalLink, NotebookPen, Save, Sparkles } from 'lucide-react';
import { workbenchApi } from './api';
import { EmptyState, tint } from './bits';
import { addDays, formatDay, relativeDay, weekdayLabel } from './dates';
import { useWorkbenchAction } from './useAction';
import { useWorkbenchStore } from './store';

export function ReviewView({ onOpenPage }: { onOpenPage?: (pageId: string) => void }) {
  const overview = useWorkbenchStore(state => state.overview);
  const setDate = useWorkbenchStore(state => state.setDate);
  const setFlash = useWorkbenchStore(state => state.setFlash);
  const act = useWorkbenchAction();
  const review = overview?.review ?? null;
  const [reason, setReason] = useState(review?.reason ?? '');
  const [adjust, setAdjust] = useState(review?.adjust ?? '');
  const [saved, setSaved] = useState({ reason: review?.reason ?? '', adjust: review?.adjust ?? '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const nextReason = review?.reason ?? '';
    const nextAdjust = review?.adjust ?? '';
    setReason(nextReason); setAdjust(nextAdjust); setSaved({ reason: nextReason, adjust: nextAdjust });
  }, [overview?.date, review?.updatedAt]);

  if (!overview) return null;
  const date = overview.date;
  const today = overview.today;
  const nextDay = addDays(date, 1);
  const completed = overview.todos.filter(todo => todo.completed && todo.completedDate === date);
  const pending = overview.todos.filter(todo => !todo.completed && todo.plannedDate !== null && todo.plannedDate <= date)
    .sort((left, right) => (left.plannedDate ?? '').localeCompare(right.plannedDate ?? ''));
  const rescheduleByItem = new Map<string, string>();
  for (const proposal of overview.proposals) {
    if (proposal.type === 'reschedule' && proposal.itemId) rescheduleByItem.set(proposal.itemId, proposal.id);
  }
  const dirty = reason !== saved.reason || adjust !== saved.adjust;
  const reviewPoints = overview.points.rules.review;

  const save = async () => {
    if (saving) return;
    if (!dirty) { setFlash('没有需要保存的修改', 'info'); return; }
    setSaving(true);
    const result = await act(() => workbenchApi.reviewSave({ date, reason, adjust }),
      res => res.proposalsCreated > 0 ? `复盘已保存，并生成 ${res.proposalsCreated} 条待确认提案` : '复盘已保存');
    setSaving(false);
    if (result !== undefined) setSaved({ reason, adjust });
  };
  const reschedule = async (todoId: string, title: string) => {
    if (rescheduleByItem.has(todoId)) { setFlash('已经为这条待办生成顺延提案，明天在「今天」顶部确认即可', 'info'); return; }
    await act(() => workbenchApi.proposalCreate({
      type: 'reschedule', text: `顺延「${title}」到 ${formatDay(nextDay)}`, itemId: todoId, targetDate: nextDay, sourceDate: date,
    }), '已生成顺延提案，明天在「今天」顶部确认后才会生效');
  };

  return <div className="wb-view">
    <div className="wb-view-head">
      <div>
        <h2 className="wb-section-title">复盘 <span className="wb-section-date">{formatDay(date)} · {weekdayLabel(date)}</span></h2>
        <p className="wb-section-sub">本期完成 / 未完成自动从待办拉取，是只读区块；你只需要写下原因和下期调整。</p>
      </div>
      <div className="wb-view-head-actions">
        {review && onOpenPage && <button type="button" className="wb-btn is-ghost" onClick={() => onOpenPage(review.pageId)}>
          <ExternalLink size={14} /> 在笔记中打开
        </button>}
        {!overview.isToday && <button type="button" className="wb-btn is-ghost" onClick={() => setDate(null)}>回到今天</button>}
      </div>
    </div>

    <div className="wb-review-grid">
      <section className="wb-card wb-card-pad">
        <div className="wb-review-section">
          <div className="wb-review-label"><span className="wb-review-bullet" style={{ background: '#23A55A' }}><CheckCircle2 size={14} /></span>
            本期完成 <span className="wb-group-count">{completed.length}</span><span className="wb-readonly-tag">只读 · 自动拉取</span></div>
          {completed.length === 0
            ? <div className="wb-readonly-empty">这一天还没有完成的待办。</div>
            : <div className="wb-readonly-list">
              {completed.map(todo => <div key={todo.id} className="wb-readonly-row is-done">
                <CheckCircle2 size={15} /><span className="wb-readonly-title">{todo.title}</span>
                <span className="wb-readonly-note">已完成 +{overview.points.rules.todo}</span>
              </div>)}
            </div>}
        </div>

        <div className="wb-review-section">
          <div className="wb-review-label"><span className="wb-review-bullet" style={{ background: '#E8930C' }}><CircleDot size={14} /></span>
            未完成 <span className="wb-group-count">{pending.length}</span><span className="wb-readonly-tag">只读 · 自动拉取</span></div>
          {pending.length === 0
            ? <div className="wb-readonly-empty">这一天没有滞留的待办，干净收尾。</div>
            : <div className="wb-readonly-list">
              {pending.map(todo => {
                const proposed = rescheduleByItem.has(todo.id);
                return <div key={todo.id} className="wb-readonly-row">
                  <CircleDot size={15} /><span className="wb-readonly-title">{todo.title}</span>
                  {todo.plannedDate && <span className="wb-pill" data-tone={todo.plannedDate < date ? 'danger' : undefined}>{relativeDay(todo.plannedDate, date)}</span>}
                  <button type="button" className={'wb-btn is-small' + (proposed ? ' is-ghost' : '')} disabled={proposed} onClick={() => void reschedule(todo.id, todo.title)}>
                    {proposed ? '已提议顺延' : <><ArrowRight size={12} /> 顺延到明天</>}
                  </button>
                </div>;
              })}
            </div>}
        </div>

        <div className="wb-review-section">
          <label className="wb-review-label" htmlFor="wb-review-reason"><span className="wb-review-bullet" style={{ background: '#4F6BF6' }}><NotebookPen size={14} /></span>原因分析</label>
          <textarea id="wb-review-reason" className="wb-textarea" value={reason} onChange={event => setReason(event.target.value)}
            placeholder="今天哪些做得好？哪些被打断了？真实记录即可，不必写成报告。" />
        </div>

        <div className="wb-review-section">
          <label className="wb-review-label" htmlFor="wb-review-adjust"><span className="wb-review-bullet" style={{ background: '#7C5CFC' }}><Sparkles size={14} /></span>下期调整</label>
          <textarea id="wb-review-adjust" className="wb-textarea" value={adjust} onChange={event => setAdjust(event.target.value)}
            placeholder={`每行一条，保存后会生成 ${formatDay(nextDay)} 的待确认提案。例如：\n上午先写 2 小时再回消息`} />
          <p className="wb-hint">每一条新调整都会变成一条待确认提案；明天在「今天」顶部由你确认后才会生效。</p>
          <div className="wb-review-actions">
            <span className="wb-review-status">{dirty ? '有未保存的修改' : review ? '已与复盘页面同步' : '尚未保存'}</span>
            <button type="button" className="wb-btn is-primary" disabled={saving || !dirty} onClick={() => void save()}>
              <Save size={14} /> {saving ? '保存中…' : '保存复盘'}
            </button>
          </div>
        </div>
      </section>

      <aside className="wb-rail">
        <section className="wb-card wb-card-pad wb-review-reward">
          <span className="wb-title-icon" style={tint('#E8930C')}><Sparkles size={15} /></span>
          <div>
            <strong>完成复盘 +{reviewPoints} 积分</strong>
            <p className="wb-muted">写下原因或下期调整并保存，当天积分自动计入；没有填写内容的空页面不计分。</p>
          </div>
        </section>

        <section className="wb-card wb-card-pad">
          <div className="wb-card-head"><span className="wb-card-title"><CalendarDays size={15} /> 复盘记录</span><span className="wb-muted wb-small-text">{overview.reviews.length} 篇</span></div>
          {overview.reviews.length === 0
            ? <EmptyState icon={<NotebookPen size={18} />} title="还没有复盘记录" hint="今晚花两分钟写一次，明天会更清楚。" />
            : <div className="wb-review-history">
              {overview.reviews.slice(0, 12).map(item => <button type="button" key={item.date}
                className={'wb-review-history-item' + (item.date === date ? ' is-active' : '')} onClick={() => setDate(item.date)}>
                <span className={'wb-history-dot' + (item.nonEmpty ? ' is-done' : '')} />
                <span className="wb-history-main">
                  <strong>{formatDay(item.date)} <small>{weekdayLabel(item.date)}</small></strong>
                  <span>{item.nonEmpty ? (item.reason || item.adjust).replace(/\s+/g, ' ').slice(0, 42) : '空白复盘'}</span>
                </span>
                {item.date === today && <span className="wb-pill" data-tone="accent">今天</span>}
              </button>)}
            </div>}
        </section>
      </aside>
    </div>
  </div>;
}