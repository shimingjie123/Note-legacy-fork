import { useEffect, useState } from 'react';
import { Check, Pause, Play, RotateCcw, Timer as TimerIcon } from 'lucide-react';
import { useWorkbenchStore } from './store';

const PRESETS = [25, 45, 60];

export function FocusTimer() {
  const timer = useWorkbenchStore(state => state.timer);
  const focus = useWorkbenchStore(state => state.overview?.focus);
  const focusPoints = useWorkbenchStore(state => state.overview?.points.rules.focus ?? 10);
  const startFocus = useWorkbenchStore(state => state.startFocus);
  const pauseFocus = useWorkbenchStore(state => state.pauseFocus);
  const resumeFocus = useWorkbenchStore(state => state.resumeFocus);
  const resetFocus = useWorkbenchStore(state => state.resetFocus);
  const finishFocus = useWorkbenchStore(state => state.finishFocus);
  const setFocusPreset = useWorkbenchStore(state => state.setFocusPreset);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (timer.status !== 'running') return;
    setNow(Date.now());
    const handle = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(handle);
  }, [timer.status, timer.endsAt]);

  const totalMs = Math.max(1, timer.durationSec * 1000);
  const remaining = timer.status === 'running' && timer.endsAt ? Math.max(0, timer.endsAt - now) : Math.max(0, timer.remainingSec * 1000);
  const percent = Math.min(100, Math.max(0, ((totalMs - remaining) / totalMs) * 100));
  const seconds = Math.ceil(remaining / 1000);
  const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
  const rest = String(seconds % 60).padStart(2, '0');
  const idle = timer.status === 'idle';
  const running = timer.status === 'running';
  const activePreset = Math.round(timer.durationSec / 60);

  const ringSize = 168;
  const radius = (ringSize - 10) / 2;
  const circumference = 2 * Math.PI * radius;
  const dash = (percent / 100) * circumference;

  return <section className="wb-focus" aria-label="专注计时">
    <div className="wb-focus-head">
      <span className="wb-focus-brand"><TimerIcon size={15} /> 专注计时</span>
      <span className="wb-focus-badge">{running ? '进行中' : timer.status === 'paused' ? '已暂停' : 'FOCUS'}</span>
    </div>
    <div className="wb-focus-ring" style={{ width: ringSize, height: ringSize }}>
      <svg width={ringSize} height={ringSize} viewBox={`0 0 ${ringSize} ${ringSize}`} aria-hidden="true">
        <circle cx={ringSize / 2} cy={ringSize / 2} r={radius} fill="none" stroke="rgba(255,255,255,.22)" strokeWidth={7} />
        <circle cx={ringSize / 2} cy={ringSize / 2} r={radius} fill="none" stroke="#ffffff" strokeWidth={7} strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference - dash}`} style={{ transition: 'stroke-dasharray .3s linear' }} />
      </svg>
      <div className="wb-focus-time-wrap">
        <span className="wb-focus-time" aria-live="off">{minutes}:{rest}</span>
        <span className="wb-focus-state">{idle ? '准备开始' : running ? '保持专注' : '已暂停'}</span>
      </div>
    </div>
    <div className="wb-focus-task" title={timer.taskTitle || undefined}>
      {timer.taskTitle ? <>正在专注 · {timer.taskTitle}</> : '自由专注 · 从待办点击 ▶ 可绑定任务'}
    </div>
    <div className="wb-focus-presets" role="group" aria-label="专注时长">
      {PRESETS.map(value => <button type="button" key={value} disabled={!idle}
        className={'wb-focus-preset' + (activePreset === value ? ' is-active' : '')}
        onClick={() => setFocusPreset(value * 60)}>{value} 分钟</button>)}
    </div>
    <div className="wb-focus-controls">
      {idle && <button type="button" className="wb-focus-btn" onClick={() => startFocus()}>
        <Play size={15} fill="currentColor" /> 开始专注
      </button>}
      {running && <>
        <button type="button" className="wb-focus-btn" onClick={() => void finishFocus('manual')} title="提前结束并记录已专注的分钟数">
          <Check size={16} /> 完成并记录
        </button>
        <button type="button" className="wb-focus-btn is-ghost" onClick={pauseFocus} title="暂停"><Pause size={15} /></button>
        <button type="button" className="wb-focus-btn is-ghost" onClick={resetFocus} title="放弃本次专注"><RotateCcw size={15} /></button>
      </>}
      {timer.status === 'paused' && <>
        <button type="button" className="wb-focus-btn" onClick={resumeFocus}><Play size={15} fill="currentColor" /> 继续专注</button>
        <button type="button" className="wb-focus-btn is-ghost" onClick={() => void finishFocus('manual')} title="结束并记录"><Check size={15} /></button>
        <button type="button" className="wb-focus-btn is-ghost" onClick={resetFocus} title="放弃本次专注"><RotateCcw size={15} /></button>
      </>}
    </div>
    <div className="wb-focus-foot">
      <span>今日 {focus?.todayMinutes ?? 0} 分钟</span>
      <span>·</span>
      <span>本周 {focus?.weekMinutes ?? 0} 分钟</span>
      <span>·</span>
      <span>每次 +{focusPoints} 积分</span>
    </div>
  </section>;
}