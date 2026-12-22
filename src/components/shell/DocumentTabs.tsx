import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Code2, FileText, Layers, Network, Share2, Shapes, Table2, X } from 'lucide-react';
import { DocIcon } from '../common/DocIcon';
import { useLanguage } from '../common/useLanguage';
import type { DocumentTab, DocumentTabKind } from '../../store/documentTabs';
import './documentTabs.css';

interface Props {
  tabs: DocumentTab[];
  activeKey: string | null;
  onActivate: (tab: DocumentTab) => void;
  onClose: (key: string) => void;
  onCloseOthers: (key: string) => void;
  onCloseRight: (key: string) => void;
  onCloseAll: () => void;
}

function emojiIcon(icon: string | undefined): string | null {
  if (!icon || icon.includes('.') || !/[^\x00-\x7F]/.test(icon)) return null;
  return icon;
}

function TabGlyph({ tab }: { tab: DocumentTab }) {
  const emoji = emojiIcon(tab.icon);
  if (emoji) return <span className="ax-doc-tab-emoji">{emoji}</span>;
  if (tab.kind === 'note') return <DocIcon kind="note" size={13.5} />;
  if (tab.kind === 'page') return <FileText size={13.5} strokeWidth={1.9} />;
  if (tab.kind === 'database') return <Table2 size={13.5} strokeWidth={1.9} />;
  if (tab.kind === 'studio') return <Layers size={13.5} strokeWidth={1.9} />;
  if (tab.kind === 'code-diagram') return <Code2 size={13.5} strokeWidth={1.9} />;
  if (tab.kind === 'artboard') return <Shapes size={13.5} strokeWidth={1.9} />;
  if (tab.kind === 'mindmap') return <Network size={13.5} strokeWidth={1.9} />;
  return <Share2 size={13.5} strokeWidth={1.9} />;
}

export function DocumentTabs({ tabs, activeKey, onActivate, onClose, onCloseOthers, onCloseRight, onCloseAll }: Props) {
  const t = useLanguage();
  const scrollRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const fallbackTitle = (kind: DocumentTabKind): string => {
    switch (kind) {
      case 'note': return t('无标题笔记', 'Untitled Note');
      case 'page': return t('页面', 'Page');
      case 'database': return t('数据库', 'Database');
      case 'studio': return t('代码页面', 'Code Page');
      case 'code-diagram': return t('代码绘图', 'Code Diagram');
      case 'artboard': return t('画板', 'Canvas');
      case 'mindmap': return t('思维导图', 'Mind Map');
      case 'graph': return t('图谱', 'Graph');
    }
  };

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const reveal = () => {
      const active = scroller.querySelector<HTMLElement>('.ax-doc-tab.is-active');
      if (!active) return;
      const view = scroller.getBoundingClientRect();
      const rect = active.getBoundingClientRect();
      if (rect.left < view.left) scroller.scrollLeft -= view.left - rect.left + 8;
      else if (rect.right > view.right) scroller.scrollLeft += rect.right - view.right + 8;
    };
    reveal();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(reveal) : null;
    observer?.observe(scroller);
    window.addEventListener('resize', reveal);
    return () => { observer?.disconnect(); window.removeEventListener('resize', reveal); };
  }, [activeKey, tabs.length]);

  useEffect(() => {
    if (tabs.length <= 1) setMenuOpen(false);
  }, [tabs.length]);

  useEffect(() => {
    if (!menuOpen) return;
    const closeOnOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (menuRef.current?.contains(target) || moreRef.current?.contains(target))) return;
      setMenuOpen(false);
    };
    const closeOnKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuOpen(false); };
    window.addEventListener('pointerdown', closeOnOutside, true);
    window.addEventListener('keydown', closeOnKey);
    return () => {
      window.removeEventListener('pointerdown', closeOnOutside, true);
      window.removeEventListener('keydown', closeOnKey);
    };
  }, [menuOpen]);

  const activeIndex = tabs.findIndex((tab) => tab.key === activeKey);
  const closeTarget = activeKey ?? tabs[0]?.key ?? null;

  return <nav className="ax-document-tabs" aria-label={t('已打开的文档', 'Open documents')}>
    <div className="ax-document-tabs-scroll" ref={scrollRef} role="tablist" aria-label={t('已打开的文档', 'Open documents')}
      onWheel={(event) => {
        const node = event.currentTarget;
        if (node.scrollWidth <= node.clientWidth) return;
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) node.scrollLeft += event.deltaY;
      }}>
      {tabs.map((tab) => {
        const label = (tab.title.trim() || fallbackTitle(tab.kind)).replace(/\s+/g, ' ');
        const active = tab.key === activeKey;
        return <div key={tab.key} className={`ax-doc-tab${active ? ' is-active' : ''}`} role="presentation" data-kind={tab.kind} data-active={active || undefined}>
          <button type="button" role="tab" aria-selected={active} className="ax-doc-tab-main" title={label}
            onClick={() => onActivate(tab)}
            onMouseDown={(event) => { if (event.button === 1) event.preventDefault(); }}
            onAuxClick={(event) => { if (event.button === 1) { event.preventDefault(); onClose(tab.key); } }}>
            <span className="ax-doc-tab-icon" aria-hidden="true"><TabGlyph tab={tab} /></span>
            <span className="ax-doc-tab-label">{label}</span>
          </button>
          <button type="button" className="ax-doc-tab-close" aria-label={t('关闭标签页：', 'Close tab: ') + label}
            title={t('关闭标签页', 'Close Tab')}
            onClick={(event) => { event.stopPropagation(); onClose(tab.key); }}>
            <X size={12} strokeWidth={2} />
          </button>
        </div>;
      })}
    </div>
    <div className="ax-doc-tabs-more">
      <button ref={moreRef} type="button" className="ax-doc-tabs-more-button"
        aria-label={t('标签页操作', 'Tab actions')} title={t('标签页操作', 'Tab actions')}
        aria-haspopup="menu" aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}>
        <ChevronDown size={14} strokeWidth={2} />
      </button>
      {menuOpen && <div ref={menuRef} className="ax-doc-tabs-menu" role="menu" aria-label={t('标签页操作', 'Tab actions')}>
        <button type="button" role="menuitem" disabled={tabs.length <= 1 || !closeTarget}
          onClick={() => { const target = closeTarget; setMenuOpen(false); if (target) onCloseOthers(target); }}>
          {t('关闭其他标签页', 'Close Other Tabs')}
        </button>
        <button type="button" role="menuitem" disabled={activeIndex < 0 || activeIndex >= tabs.length - 1 || !closeTarget}
          onClick={() => { const target = closeTarget; setMenuOpen(false); if (target) onCloseRight(target); }}>
          {t('关闭右侧标签页', 'Close Tabs to the Right')}
        </button>
        <button type="button" role="menuitem" className="is-destructive"
          onClick={() => { setMenuOpen(false); onCloseAll(); }}>
          {t('关闭全部标签页', 'Close All Tabs')}
        </button>
      </div>}
    </div>
  </nav>;
}