import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CircleX, LoaderCircle } from 'lucide-react';
import { errorMessage } from '../pad/types';
import './templateChooser.css';

export interface TemplateChooserCategory {
  id: string;
  zh: string;
  en: string;
}

export interface TemplateChooserItem {
  id: string;
  categories: string[];
  zh: string;
  en: string;
  descZh: string;
  descEn: string;
  accent: string;
  preview: ReactNode;
}

export interface TemplateChooserProps {
  t: (zh: string, en: string) => string;
  title: [string, string];
  description: [string, string];
  categories: TemplateChooserCategory[];
  items: TemplateChooserItem[];
  defaultCategory?: string;
  busyLabel: [string, string];
  checkbox?: { checked: boolean; onChange: (next: boolean) => void; label: [string, string] };
  onClose: () => void;
  onSelect: (id: string) => Promise<void>;
}

/** Shared Feishu-style template center shell: category rail + live preview cards. */
export function TemplateChooser({ t, title, description, categories, items, defaultCategory, busyLabel, checkbox, onClose, onSelect }: TemplateChooserProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const alive = useRef(true);
  const busyRef = useRef(false);
  const [category, setCategory] = useState(() => defaultCategory ?? categories[0]?.id ?? '');
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState('');
  const busy = pending !== null;
  const visible = items.filter((item) => item.categories.includes(category));

  useLayoutEffect(() => {
    alive.current = true;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.focus({ preventScroll: true });
    const replaced = () => { alive.current = false; closeRef.current(); };
    window.addEventListener('note:store-replaced', replaced);
    return () => {
      alive.current = false;
      window.removeEventListener('note:store-replaced', replaced);
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  const choose = async (templateId: string) => {
    if (busyRef.current || !alive.current) return;
    busyRef.current = true; setPending(templateId); setError('');
    try {
      await onSelect(templateId);
      if (alive.current) closeRef.current();
    } catch (reason: unknown) {
      if (alive.current) setError(errorMessage(reason));
    } finally {
      busyRef.current = false;
      if (alive.current) setPending(null);
    }
  };

  return createPortal(<div className="ax-tc-backdrop" onPointerDown={(event) => event.stopPropagation()}>
    <div ref={panel} className="ax-tc-panel" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId} aria-busy={busy} data-workspace-focus="dialog" tabIndex={-1} onKeyDown={(event) => {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation();
        if (!busyRef.current) closeRef.current();
      }
      if (event.key === 'Tab') {
        const targets = [...(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex="0"]') ?? [])];
        const first = targets[0], last = targets.at(-1);
        if (!first) { event.preventDefault(); return; }
        if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && (document.activeElement === last || document.activeElement === panel.current)) { event.preventDefault(); first.focus(); }
      }
    }}>
      <header className="ax-tc-header">
        <div>
          <h2 id={titleId}>{t(...title)}</h2>
          <p id={descriptionId}>{t(...description)}</p>
        </div>
        <button type="button" className="ax-tc-close" disabled={busy} onClick={onClose} aria-label={t('关闭', 'Close')}><CircleX size={20}/></button>
      </header>
      <div className="ax-tc-body">
        <nav className="ax-tc-nav" aria-label={t('模板分类', 'Template categories')}>
          {categories.map((entry) => (
            <button key={entry.id} type="button" className="ax-tc-nav-item" aria-current={category === entry.id ? 'true' : undefined}
              disabled={busy} onClick={() => { setCategory(entry.id); setError(''); }}>
              <span>{t(entry.zh, entry.en)}</span>
              <span className="ax-tc-nav-count">{items.filter((item) => item.categories.includes(entry.id)).length}</span>
            </button>
          ))}
        </nav>
        <div className="ax-tc-main">
          <div className="ax-tc-grid" role="list">
            {visible.map((item) => (
              <button key={item.id} type="button" role="listitem" className="ax-tc-card" disabled={busy} onClick={() => { void choose(item.id); }}
                data-pending={pending === item.id || undefined} style={{ '--tc-accent': item.accent } as CSSProperties}>
                <span className="ax-tc-thumb" aria-hidden="true">
                  {item.preview}
                  {pending === item.id && <span className="ax-tc-thumb-busy"><LoaderCircle size={22} className="ax-tc-spinner"/></span>}
                </span>
                <span className="ax-tc-card-copy">
                  <strong>{t(item.zh, item.en)}</strong>
                  <span>{t(item.descZh, item.descEn)}</span>
                </span>
              </button>
            ))}
            {visible.length === 0 && <p className="ax-tc-empty">{t('暂无模板', 'No templates yet')}</p>}
          </div>
        </div>
      </div>
      {error && <p className="ax-tc-error" role="alert">{error}</p>}
      <footer className="ax-tc-footer">
        {checkbox ? <label className="ax-tc-check"><input type="checkbox" checked={checkbox.checked} disabled={busy} onChange={(event) => checkbox.onChange(event.target.checked)}/><span>{t(...checkbox.label)}</span></label> : <span/>}
        <span className="ax-tc-status" role="status">{busy ? t(...busyLabel) : ''}</span>
        <button type="button" className="ax-tc-cancel" disabled={busy} onClick={onClose}>{t('取消', 'Cancel')}</button>
      </footer>
    </div>
  </div>, document.body);
}

export default TemplateChooser;