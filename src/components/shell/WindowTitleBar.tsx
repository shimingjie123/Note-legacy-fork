import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getVersion } from '@tauri-apps/api/app';
import { Check, ChevronRight } from 'lucide-react';
import type { WorkspaceSection } from '../../types';
import { isMac } from '../common/models';
import { readClipboardText, writeClipboardText } from '../common/clipboard';
import { useLanguage } from '../common/useLanguage';
import { buildAppMenu } from './appMenu';
import type { MenuEntry, MenuLeaf } from './appMenu';

interface WindowTitleBarProps {
  section: WorkspaceSection;
  viewMode: 'list' | 'gallery';
  language: string;
  focusMode: boolean;
  sidebarVisible: boolean;
  inspectorVisible: boolean;
}

/** Feishu/WPS-style custom title bar: brand mark, in-app menu bar and window controls. */
export function WindowTitleBar({ section, viewMode, language, focusMode, sidebarVisible, inspectorVisible }: WindowTitleBarProps) {
  const t = useLanguage();
  const rootRef = useRef<HTMLDivElement>(null);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [openSub, setOpenSub] = useState<{ key: string; top: number; left: number; maxHeight: number } | null>(null);
  const [maximized, setMaximized] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [version, setVersion] = useState('');
  const desktop = isTauri() && !isMac();

  const groups = useMemo(() => buildAppMenu(t, {
    section, viewMode, language, focusMode, sidebarVisible, inspectorVisible,
  }), [t, section, viewMode, language, focusMode, sidebarVisible, inspectorVisible]);

  const closeAll = useCallback(() => { setOpenMenu(null); setOpenSub(null); }, []);

  useEffect(() => {
    if (!desktop) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const win = getCurrentWindow();
    void win.isMaximized().then(value => { if (!disposed) setMaximized(value); }).catch(() => undefined);
    void win.onResized(() => {
      void win.isMaximized().then(value => { if (!disposed) setMaximized(value); }).catch(() => undefined);
    }).then(stop => { if (disposed) stop(); else unlisten = stop; }).catch(() => undefined);
    return () => { disposed = true; unlisten?.(); };
  }, [desktop]);

  useEffect(() => {
    if (!desktop) return;
    const onPointerDown = (event: PointerEvent) => {
      const insidePopup = event.target instanceof Element && Boolean(event.target.closest('.ax-menubar-popup'));
      if (!insidePopup) closeAll();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpenMenu(null); setOpenSub(null); }
    };
    const onBlur = () => closeAll();
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', onBlur);
    };
  }, [desktop, closeAll]);

  useEffect(() => {
    if (aboutOpen && !version) {
      void getVersion().then(setVersion).catch(() => undefined);
    }
  }, [aboutOpen, version]);

  if (!desktop) return null;

  const dispatch = (id: string) => {
    void invoke('dispatch_menu_command', { id }).catch(() => undefined);
  };

  const runEditAction = (kind: 'cut' | 'copy' | 'paste' | 'selectAll') => {
    if (kind === 'selectAll') { document.execCommand('selectAll'); return; }
    if (kind === 'cut' || kind === 'copy') {
      const handled = document.execCommand(kind);
      if (!handled && kind === 'copy') {
        const text = window.getSelection()?.toString() ?? '';
        if (text) void writeClipboardText(text).catch(() => undefined);
      }
      return;
    }
    void readClipboardText().then(text => {
      if (!text) return;
      const active = document.activeElement;
      const editable = active instanceof HTMLElement
        && (active.isContentEditable || /^(INPUT|TEXTAREA)$/.test(active.tagName));
      if (editable) document.execCommand('insertText', false, text);
    }).catch(() => undefined);
  };

  const runLeaf = (leaf: MenuLeaf) => {
    closeAll();
    switch (leaf.action) {
      case 'minimize': void getCurrentWindow().minimize().catch(() => undefined); return;
      case 'maximize': void getCurrentWindow().toggleMaximize().catch(() => undefined); return;
      case 'about': setAboutOpen(true); return;
      case 'cut':
      case 'copy':
      case 'paste':
      case 'selectAll': runEditAction(leaf.action); return;
      default: dispatch(leaf.id);
    }
  };

  const openSubmenuAt = (key: string, el: HTMLElement, count: number) => {
    const rect = el.getBoundingClientRect();
    const width = 196;
    const left = Math.max(8, Math.min(rect.right - 2, window.innerWidth - width - 8));
    const estimated = count * 29 + 20;
    const top = Math.max(8, Math.min(rect.top - 6, window.innerHeight - estimated - 8));
    setOpenSub({ key, top, left, maxHeight: Math.max(140, window.innerHeight - top - 8) });
  };

  const renderEntries = (entries: MenuEntry[], depth: number) => entries.map((entry, index) => {
    if (entry.kind === 'separator') return <div key={`sep-${depth}-${index}`} className="ax-menubar-separator" role="separator" />;
    if (entry.kind === 'submenu') {
      const open = openSub?.key === entry.key;
      return <div key={entry.key} className={'ax-menubar-row has-submenu' + (open ? ' is-open' : '')}
        role="menuitem" aria-haspopup="menu" aria-expanded={open}
        onPointerEnter={event => openSubmenuAt(entry.key, event.currentTarget, entry.items.length)}>
        <button type="button" className="ax-menubar-entry" onClick={event => openSubmenuAt(entry.key, event.currentTarget, entry.items.length)}>
          <span className="ax-menubar-entry-label">{entry.label}</span>
          <ChevronRight size={12.5} strokeWidth={1.75} className="ax-menubar-chevron" />
        </button>
        {open && createPortal(
          <div className="ax-menubar-popup ax-menubar-submenu" role="menu" aria-label={entry.label}
            style={{ position: 'fixed', top: openSub.top, left: openSub.left, maxHeight: openSub.maxHeight }}>
            {renderEntries(entry.items, depth + 1)}
          </div>, document.body)}
      </div>;
    }
    return <button key={entry.id} type="button" role={entry.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={entry.checked}
      className="ax-menubar-entry" onPointerEnter={() => setOpenSub(null)} onClick={() => runLeaf(entry)}>
      {entry.checked !== undefined && <span className="ax-menubar-check">{entry.checked && <Check size={13} strokeWidth={2.2} />}</span>}
      <span className="ax-menubar-entry-label">{entry.label}</span>
      {entry.shortcut && <kbd className="ax-menubar-shortcut">{entry.shortcut}</kbd>}
    </button>;
  });

  return <>
    <div ref={rootRef} className="ax-titlebar" data-tauri-drag-region>
      <div className="ax-titlebar-brand" data-tauri-drag-region>
        <span className="ax-titlebar-logo" aria-hidden="true">N</span>
        <span className="ax-titlebar-name" data-tauri-drag-region>Note</span>
      </div>
      <nav className="ax-menubar" role="menubar" aria-label={t('应用菜单', 'Application menu')}>
        {groups.map(group => {
          const open = openMenu === group.id;
          return <div key={group.id} className={'ax-menubar-item' + (open ? ' is-open' : '')}>
            <button type="button" className="ax-menubar-trigger" role="menuitem" aria-haspopup="menu" aria-expanded={open}
              onClick={() => { if (open) closeAll(); else { setOpenMenu(group.id); setOpenSub(null); } }}
              onPointerEnter={() => { if (openMenu && openMenu !== group.id) { setOpenMenu(group.id); setOpenSub(null); } }}>
              {group.label}
            </button>
            {open && <div className="ax-menubar-popup" role="menu" aria-label={group.label} onScroll={() => setOpenSub(null)}>{renderEntries(group.items, 0)}</div>}
          </div>;
        })}
      </nav>
      <div className="ax-titlebar-drag" data-tauri-drag-region />
      <div className="ax-titlebar-controls">
        <button type="button" className="ax-titlebar-btn" aria-label={t('最小化', 'Minimize')} title={t('最小化', 'Minimize')}
          onClick={() => void getCurrentWindow().minimize().catch(() => undefined)}>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1 5.5h8" stroke="currentColor" strokeWidth="1" strokeLinecap="round" /></svg>
        </button>
        <button type="button" className="ax-titlebar-btn" aria-label={maximized ? t('还原', 'Restore') : t('最大化', 'Maximize')}
          title={maximized ? t('还原', 'Restore') : t('最大化', 'Maximize')}
          onClick={() => void getCurrentWindow().toggleMaximize().catch(() => undefined)}>
          {maximized
            ? <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M3 3V1.5h5.5V7H7M1.5 3h5.5v5.5H1.5z" fill="none" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" /></svg>
            : <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><rect x="1.5" y="1.5" width="7" height="7" fill="none" stroke="currentColor" strokeWidth="1" /></svg>}
        </button>
        <button type="button" className="ax-titlebar-btn ax-titlebar-close" aria-label={t('关闭', 'Close')} title={t('关闭', 'Close')}
          onClick={() => void getCurrentWindow().close().catch(() => undefined)}>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 1.5l7 7m0-7l-7 7" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" /></svg>
        </button>
      </div>
    </div>
    {aboutOpen && createPortal(
      <div className="ax-about-backdrop" role="presentation" onPointerDown={event => { if (event.target === event.currentTarget) setAboutOpen(false); }}>
        <div className="ax-about-card" role="dialog" aria-modal="true" aria-label={t('关于 Note', 'About Note')}>
          <span className="ax-about-logo" aria-hidden="true">N</span>
          <strong className="ax-about-name">Note</strong>
          <span className="ax-about-version">{version ? `v${version}` : ''}</span>
          <p className="ax-about-desc">{t('本地优先的笔记、页面、画板与知识整理工作区。', 'A local-first workspace for notes, pages, boards and knowledge.')}</p>
          <button type="button" className="ax-about-close" onClick={() => setAboutOpen(false)} autoFocus>{t('关闭', 'Close')}</button>
        </div>
      </div>, document.body)}
  </>;
}