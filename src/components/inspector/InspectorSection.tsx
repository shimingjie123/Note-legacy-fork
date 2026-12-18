import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronRight, Frame, RefreshCw, Waypoints } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { PadFlowchartSymbol } from '../sidebar/ui';

export function GraphCluster({ filled = false }: { filled?: boolean }) {
  return <Waypoints size={13} strokeWidth={2.2} aria-hidden="true" className={filled ? undefined : 'ax-inspector-section-icon'} />;
}

export function PadFlow({ grouped = false }: { grouped?: boolean }) {
  if (!grouped) return <PadFlowchartSymbol size={12.5} strokeWidth={1.9} />;
  return <Frame size={13} strokeWidth={2.2} aria-hidden="true" className="ax-inspector-section-icon" />;
}

interface SectionProps { title: string; icon: LucideIcon | 'cluster' | 'pad'; children: ReactNode; }
export function InspectorSection({ title, icon: Icon, children }: SectionProps) {
  const [expanded, setExpanded] = useState(true);
  const contentId = useId();
  return <section className="ax-inspector-section">
    <button className="ax-inspector-section-heading" type="button" aria-expanded={expanded}
      aria-controls={contentId} onClick={() => setExpanded((value) => !value)}>
      <ChevronRight size={10} strokeWidth={2.8} className={expanded ? 'is-expanded' : ''} aria-hidden="true" />
      {Icon === 'cluster' ? <GraphCluster /> : Icon === 'pad' ? <PadFlow grouped />
        : <Icon size={12} strokeWidth={2.25} className="ax-inspector-section-icon" aria-hidden="true" />}
      <span>{title}</span>
    </button>
    <div id={contentId} inert={!expanded} className="ax-inspector-section-body">
      <div>{children}</div>
    </div>
  </section>;
}

export function InspectorLoadState({ loading, error, onRetry, children, t }: {
  loading: boolean; error: string | null; onRetry: () => void; children: ReactNode;
  t: (zh: string, en: string) => string;
}) {
  if (loading) return <p className="ax-inspector-empty" role="status">{t('正在载入…', 'Loading…')}</p>;
  if (error) return <div className="ax-inspector-error" role="status">
    <span>{t('暂时无法载入此内容', 'This content could not be loaded.')}</span>
    <button type="button" onClick={onRetry} title={error}><RefreshCw size={11} aria-hidden="true" />{t('重试', 'Retry')}</button>
  </div>;
  return children;
}
