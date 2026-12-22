import type { CSSProperties, ReactNode } from 'react';
import type { ProjectStatus } from './types';

export const QUADRANTS: Record<1 | 2 | 3 | 4, { key: 1 | 2 | 3 | 4; label: string; hint: string; color: string; short: string }> = {
  1: { key: 1, label: '重要且紧急', hint: '马上做', color: '#E5484D', short: '重要紧急' },
  2: { key: 2, label: '重要不紧急', hint: '计划做', color: '#4F6BF6', short: '重要不紧急' },
  3: { key: 3, label: '紧急不重要', hint: '尽快做', color: '#E8930C', short: '紧急不重要' },
  4: { key: 4, label: '不重要不紧急', hint: '有空做', color: '#7C8698', short: '次要' },
};

export const HABIT_COLORS = ['#23A55A', '#3370FF', '#F0871F', '#7C5CFC', '#E5568A', '#0B9BB5', '#E29A0B', '#EA580C'];
export const PROJECT_COLORS = ['#7C5CFC', '#3370FF', '#0B9BB5', '#23A55A', '#F0871F', '#E5568A', '#E29A0B', '#5B6B7F'];
export const DOMAIN_COLORS = ['#4F6BF6', '#0B9BB5', '#23A55A', '#E8930C', '#E5568A', '#7C5CFC', '#EA580C', '#5B6B7F'];

export const STATUS_META: Record<ProjectStatus, { label: string; color: string }> = {
  active: { label: '进行中', color: '#3370FF' },
  paused: { label: '已暂停', color: '#E8930C' },
  done: { label: '已完成', color: '#23A55A' },
};

export function tint(color: string): CSSProperties {
  return { '--tint': color } as CSSProperties;
}

export function ProgressRing({ size, stroke, percent, color = '#4F6BF6', track, children, className }: {
  size: number; stroke: number; percent: number; color?: string; track?: string; children?: ReactNode; className?: string;
}) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const dash = (clamped / 100) * circumference;
  return <span className={'wb-ring' + (className ? ' ' + className : '')} style={{ width: size, height: size }}>
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={track ?? 'color-mix(in srgb, currentColor 14%, transparent)'} strokeWidth={stroke} />
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
        strokeDasharray={`${dash} ${circumference - dash}`} className="wb-ring-fill" />
    </svg>
    {children !== undefined && <span className="wb-ring-content">{children}</span>}
  </span>;
}

export function EmptyState({ icon, title, hint }: { icon: ReactNode; title: string; hint?: string }) {
  return <div className="wb-empty">
    <span className="wb-empty-icon">{icon}</span>
    <strong>{title}</strong>
    {hint && <span className="wb-muted">{hint}</span>}
  </div>;
}

export function domainColor(domain: string, domains: string[]): string {
  const index = domains.indexOf(domain);
  return DOMAIN_COLORS[Math.max(0, index) % DOMAIN_COLORS.length];
}