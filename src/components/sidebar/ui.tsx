import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlignLeft, Braces, Check, ChevronRight, Code2, CornerDownRight, Download, Ellipsis, FileArchive, FileAudio, FileCode, FileCode2, FileImage, FileJson, FileLock, FileSpreadsheet, FileTerminal, FileText, FileType, FileVideo, Folder, FolderPlus, Hand, Layers, Paintbrush, PanelLeft, PenTool, Presentation, Sigma, Spline, StickyNote, Workflow, X } from 'lucide-react';
import { primaryModifier } from '../../api/platform';
import { PageBadge } from '../common/PageBadge';
import { NOTE_FILE_TONE, noteFileKind } from '../common/fileTypes';
import type { NoteFileKind } from '../common/fileTypes';
import { isMac as isMacPlatform } from '../common/models';
import { useLanguage } from '../common/useLanguage';
import type { TreeRow } from './model';

export type Labeler = (chinese: string, english: string) => string;
export function useSidebarLabels(): Labeler {
  return useLanguage();
}
export { isMacPlatform, primaryModifier };
export function primaryKey(): string { return isMacPlatform() ? '⌘' : 'Ctrl+'; }
export function FolderSymbol({ className = 'ax-sidebar-row-icon is-folder', filled = false, size }: { className?: string; filled?: boolean; size?: number }) {
  // Feishu-style flat folder from the shared Lucide family; expanded folders get
  // a soft tinted fill instead of a second artwork.
  return <Folder className={className} size={size ?? 16} strokeWidth={1.7}
    fill={filled ? 'currentColor' : 'none'} fillOpacity={filled ? 0.18 : undefined} aria-hidden="true" />;
}
/** New folder: the folder glyph plus a plus, from the shared Lucide family. */
export function FolderBadgePlusSymbol({ className = 'ax-sf-folder-plus', size }: { className?: string; size?: number }) {
  return <FolderPlus className={className} size={size ?? 15} strokeWidth={1.7} aria-hidden="true" />;
}
/** Node-flow canvas: two connected nodes, the same mark the rail uses. */
export function PadFlowchartSymbol({ className = 'ax-sf-flowchart', size, strokeWidth = 1.7 }: { className?: string; size?: number; strokeWidth?: number }) {
  return <Workflow className={className} size={size ?? 15} strokeWidth={strokeWidth} aria-hidden="true" focusable="false" />;
}
/** Code-driven page: braces read as code at 14-15 px where `</>` turns to mush. */
export function CodeDiagramSymbol({ className = 'ax-sf-flowchart', size, strokeWidth = 1.7 }: { className?: string; size?: number; strokeWidth?: number }) {
  return <Braces className={className} size={size ?? 15} strokeWidth={strokeWidth} aria-hidden="true" focusable="false" />;
}
/** Import / download into the library. */
export function SquareAndArrowDownSymbol({ className = 'ax-sf-import', size, strokeWidth = 1.7 }: { className?: string; size?: number; strokeWidth?: number }) {
  return <Download className={className} size={size ?? 15} strokeWidth={strokeWidth} aria-hidden="true" />;
}
/** Horizontal overflow menu (crisp uniform dots). */
export function EllipsisSymbol({ className = 'ax-sf-ellipsis', size }: { className?: string; size?: number }) {
  return <Ellipsis className={className} size={size ?? 16} strokeWidth={2} aria-hidden="true" />;
}
// Matches macOS SF Symbol `doc.richtext` for Inspector Block Page button and page icons.
export function DocRichtextSymbol({ className, size = 12 }: { className?: string; size?: number }) {
  return <FileText className={className} size={size} strokeWidth={1.7} aria-hidden="true" />;
}
export function NoteTextSymbol({ className = 'ax-sidebar-row-icon is-note', size }: { className?: string; size?: number }) {
  return <FileText className={className} size={size ?? 15} strokeWidth={1.7} aria-hidden="true" />;
}
export function DocTextSymbol({ className = 'ax-sidebar-row-icon is-doc', size }: { className?: string; size?: number }) {
  return <FileType className={className} size={size ?? 15} strokeWidth={1.7} aria-hidden="true" />;
}
/** Block page: the page metaphor reads best as a sticky note in the same icon family. */
export function BlockPageSymbol({ className = 'ax-sidebar-row-icon is-doc is-block-page', size }: { className?: string; size?: number }) {
  return <StickyNote className={className} size={size ?? 15} strokeWidth={1.7} aria-hidden="true" />;
}
/** Imported HTML document: page with a crisp code mark. */
function HtmlFileSymbol({ className = 'ax-sidebar-row-icon is-doc is-origin-html' }: { className?: string }) {
  return <FileCode2 className={className} size={15} strokeWidth={1.7} aria-hidden="true" />;
}
/** Imported Markdown document. */
function MarkdownFileSymbol({ className = 'ax-sidebar-row-icon is-doc is-origin-markdown' }: { className?: string }) {
  return <FileCode className={className} size={15} strokeWidth={1.7} aria-hidden="true" />;
}
function LockDocSymbol({ className = 'ax-sidebar-row-icon is-doc is-note' }: { className?: string }) {
  return <FileLock className={className} size={15} strokeWidth={1.7} aria-hidden="true" />;
}
/** Distinct Lucide glyph per source-file kind (PDF / Word / table / slides / media / …). */
function NoteFileSymbol({ kind, className }: { kind: NoteFileKind; className: string }) {
  const props = { className, size: 15, strokeWidth: 1.7, 'aria-hidden': true } as const;
  switch (kind) {
    case 'word': return <FileType {...props} />;
    case 'sheet': return <FileSpreadsheet {...props} />;
    case 'slides': return <Presentation {...props} />;
    case 'pdf': return <FileText {...props} />;
    case 'image': return <FileImage {...props} />;
    case 'audio': return <FileAudio {...props} />;
    case 'video': return <FileVideo {...props} />;
    case 'archive': return <FileArchive {...props} />;
    case 'code': return <FileTerminal {...props} />;
    case 'markdown': return <FileCode {...props} />;
    case 'text': return <AlignLeft {...props} />;
    default: return <FileText {...props} />;
  }
}
export function DisclosureChevronSymbol({ expanded }: { expanded: boolean }) {
  return <ChevronRight className={'ax-tree-chevron-icon' + (expanded ? ' is-expanded' : '')} size={11} strokeWidth={2.5} aria-hidden="true" />;
}
/** Sidebar / inspector visibility toggle. */
export function SidebarLeftSymbol({ size = 16.5, strokeWidth = 1.7 }: { size?: number; strokeWidth?: number }) {
  return <PanelLeft size={size} strokeWidth={strokeWidth} aria-hidden="true" />;
}
/** Backlinks: incoming links fold into the current note. */
export function ArrowTriangleBranchSymbol({ size = 12, strokeWidth = 1.8 }: { size?: number; strokeWidth?: number }) {
  return <CornerDownRight size={size} strokeWidth={strokeWidth} aria-hidden="true" />;
}
export function HandRaisedSymbol({ size = 15, strokeWidth = 1.7 }: { size?: number; strokeWidth?: number }) {
  return <Hand size={size} strokeWidth={strokeWidth} aria-hidden="true" />;
}
export function CurvedConnectorSymbol({ size = 15, strokeWidth = 1.7 }: { size?: number; strokeWidth?: number }) {
  return <Spline size={size} strokeWidth={strokeWidth} aria-hidden="true" />;
}
export function PaintbrushPointedSymbol({ size = 14.5, strokeWidth = 1.7 }: { size?: number; strokeWidth?: number }) {
  return <Paintbrush size={size} strokeWidth={strokeWidth} aria-hidden="true" />;
}
/** Soft pastel chip hue per document type (Feishu-style colourful glyphs). */
function rowIconTone(row: Pick<TreeRow, 'kind' | 'icon' | 'isLocked'> & { title?: string }, trimmed: string): string | null {
  // Emoji icons render as-is on a transparent chip.
  if (trimmed && /[^\x00-\x7F]/.test(trimmed) && !trimmed.includes('.')) return null;
  if (row.isLocked) return 'slate';
  if (row.kind === 'folder') return 'amber';
  if (row.kind === 'notes') {
    switch (trimmed) {
      case 'origin.html': return 'orange';
      case 'origin.markdown': return 'blue';
      case 'origin.json': return 'violet';
      case 'origin.rtf': return 'teal';
      default: break;
    }
    const kind = noteFileKind(row.title ?? '');
    if (kind) return NOTE_FILE_TONE[kind];
    return trimmed === 'origin.text' ? 'slate' : 'blue';
  }
  switch (trimmed) {
    case 'origin.html': return 'orange';
    case 'origin.markdown': return 'blue';
    case 'origin.text': return 'slate';
    case 'origin.rtf': return 'teal';
    case 'origin.json': return 'violet';
    case 'square.stack.3d.up': return 'violet';
    case 'studio.html': return 'orange';
    case 'studio.markdown': return 'blue';
    case 'studio.svg': return 'violet';
    case 'studio.latex': return 'teal';
    case 'studio.slides': return 'coral';
    case 'studio.data': return 'green';
    default: break;
  }
  if (row.kind === 'notion') return ['', 'doc', 'doc.text', 'doc.richtext', 'note.text'].includes(trimmed) ? 'green' : 'slate';
  return 'slate';
}

export function RowIcon({ row }: { row: Pick<TreeRow, 'kind' | 'icon' | 'isLocked'> & { title?: string } }) {
  const trimmed = row.icon.trim();
  const tone = rowIconTone(row, trimmed);
  const isNote = row.kind === 'notes';
  const isBlockPage = row.kind === 'notion';
  const fileKind = isNote ? noteFileKind(row.title ?? '') : null;
  let glyph: ReactNode;
  if (row.isLocked) {
    glyph = <LockDocSymbol className={isNote ? 'ax-sidebar-row-icon is-doc is-note' : 'ax-sidebar-row-icon is-doc'} />;
  } else if (trimmed && /[^\x00-\x7F]/.test(trimmed) && !trimmed.includes('.')) {
    glyph = <span className="ax-sidebar-page-icon" aria-hidden="true">{trimmed}</span>;
  } else if (row.kind === 'folder') {
    glyph = <FolderSymbol />;
  } else if (isBlockPage && ['', 'doc', 'doc.text', 'doc.richtext', 'note.text'].includes(trimmed)) {
    glyph = <BlockPageSymbol />;
  } else if (isNote) {
    if (trimmed === 'origin.html') glyph = <HtmlFileSymbol />;
    else if (trimmed === 'origin.markdown') glyph = <MarkdownFileSymbol />;
    else if (trimmed === 'origin.json') glyph = <FileJson className="ax-sidebar-row-icon is-symbol is-origin-json" size={15} strokeWidth={1.7} aria-hidden="true" />;
    else if (trimmed === 'origin.rtf') glyph = <NoteFileSymbol kind="word" className="ax-sidebar-row-icon is-doc is-origin-rtf" />;
    else if (fileKind) glyph = <NoteFileSymbol kind={fileKind} className="ax-sidebar-row-icon is-doc" />;
    else if (trimmed === 'origin.text') glyph = <NoteFileSymbol kind="text" className="ax-sidebar-row-icon is-doc is-origin-text" />;
    else glyph = <NoteTextSymbol />;
  } else if (trimmed === 'origin.html') {
    glyph = <HtmlFileSymbol />;
  } else if (trimmed === 'origin.markdown') {
    glyph = <MarkdownFileSymbol />;
  } else if (trimmed === 'origin.text') {
    glyph = <DocTextSymbol className="ax-sidebar-row-icon is-doc is-origin-text" />;
  } else if (trimmed === 'origin.rtf') {
    glyph = <DocTextSymbol className="ax-sidebar-row-icon is-doc is-origin-rtf" />;
  } else if (trimmed === 'origin.json') {
    glyph = <Braces className="ax-sidebar-row-icon is-symbol is-origin-json" strokeWidth={1.7} aria-hidden="true" />;
  } else if (trimmed.startsWith('origin.')) {
    glyph = <DocTextSymbol className="ax-sidebar-row-icon is-doc is-origin-text" />;
  } else if (trimmed === 'square.stack.3d.up') {
    glyph = <Layers className="ax-sidebar-row-icon is-symbol" strokeWidth={1.6} aria-hidden="true" />;
  } else if (trimmed === 'studio.html') {
    glyph = <Code2 className="ax-sidebar-row-icon is-symbol" strokeWidth={1.65} aria-hidden="true" />;
  } else if (trimmed === 'studio.markdown') {
    glyph = <FileCode className="ax-sidebar-row-icon is-symbol" strokeWidth={1.6} aria-hidden="true" />;
  } else if (trimmed === 'studio.svg') {
    glyph = <PenTool className="ax-sidebar-row-icon is-symbol" strokeWidth={1.6} aria-hidden="true" />;
  } else if (trimmed === 'studio.latex') {
    glyph = <Sigma className="ax-sidebar-row-icon is-symbol" strokeWidth={1.65} aria-hidden="true" />;
  } else if (trimmed === 'studio.slides') {
    glyph = <Presentation className="ax-sidebar-row-icon is-symbol" strokeWidth={1.6} aria-hidden="true" />;
  } else if (trimmed === 'studio.data') {
    glyph = <Braces className="ax-sidebar-row-icon is-symbol" strokeWidth={1.65} aria-hidden="true" />;
  } else if (trimmed === 'doc.richtext') {
    glyph = <DocRichtextSymbol className="ax-sidebar-row-icon is-doc" />;
  } else if (trimmed && !['doc', 'doc.text', 'note.text'].includes(trimmed)) {
    glyph = <span className="ax-sidebar-row-icon is-symbol" aria-hidden="true"><PageBadge icon={trimmed} size={14} /></span>;
  } else {
    glyph = <DocTextSymbol />;
  }
  return <span className={'ax-sidebar-row-icon-box' + (tone ? ' ax-tone-' + tone : ' is-emoji')} aria-hidden="true">{glyph}</span>;
}
export interface MenuAnchor {
  left: number; top: number; bottom: number; right?: number;
  trigger?: HTMLElement; initialFocus?: 'first' | 'last' | 'pointer';
}
export function anchorAt(element: HTMLElement, side = false): MenuAnchor {
  const rect = element.getBoundingClientRect();
  return { left: side ? rect.right + 4 : rect.left, top: rect.top, bottom: side ? rect.top : rect.bottom + 4, right: side ? rect.left - 4 : undefined, trigger: element };
}
export type SidebarMenuItem =
  | { type: 'separator' }
  | { type: 'label'; label: string }
  | {
      type?: 'item';
      label: string;
      description?: string;
      icon?: ReactNode;
      /** Semantic icon tone (Feishu-style colored menu glyphs). */
      tone?: string;
      shortcut?: string;
      selected?: boolean;
      destructive?: boolean;
      disabled?: boolean;
      onSelect?: () => void;
      children?: SidebarMenuItem[];
      submenuWidth?: number;
    };

function SidebarMenuPanel({
  anchor,
  items,
  onCloseAll,
  onCloseSelf,
  width = 244,
  railLabel,
  depth = 0,
  panelsRef,
  onPointerEnterPanel,
}: {
  anchor: MenuAnchor;
  items: SidebarMenuItem[];
  onCloseAll: () => void;
  onCloseSelf: () => void;
  width?: number;
  railLabel?: string;
  depth?: number;
  panelsRef: React.MutableRefObject<Set<HTMLElement>>;
  onPointerEnterPanel?: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [openSub, setOpenSub] = useState<{ index: number; anchor: MenuAnchor; width: number; trigger: HTMLButtonElement; flippedLeft: boolean } | null>(null);
  const [hasMoreBelow, setHasMoreBelow] = useState(false);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const clearTimers = () => {
    if (openTimerRef.current !== null) { window.clearTimeout(openTimerRef.current); openTimerRef.current = null; }
    if (closeTimerRef.current !== null) { window.clearTimeout(closeTimerRef.current); closeTimerRef.current = null; }
  };
  useEffect(() => () => clearTimers(), []);

  const syncScrollCue = () => {
    const el = menuRef.current;
    if (!el) return;
    setHasMoreBelow(el.scrollHeight - el.clientHeight - el.scrollTop > 4);
  };

  const closeSubmenu = () => {
    setOpenSub(null);
    requestAnimationFrame(() => {
      const menu = menuRef.current;
      if (!menu || !menu.isConnected) return;
      const active = document.activeElement;
      if (!active || active === document.body || !menu.contains(active)) {
        const insideAnyPanel = Array.from(panelsRef.current).some(panel => panel.contains(active));
        if (!insideAnyPanel) menu.focus({ preventScroll: true });
      }
    });
  };

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    panelsRef.current.add(menu);
    const place = () => {
      const vw = window.innerWidth, vh = window.innerHeight;
      const availableBelow = Math.max(0, vh - anchor.bottom - 8);
      const availableAbove = Math.max(0, anchor.top - 12);
      const placeBelow = depth === 0 && !railLabel && (availableBelow >= 260 || availableBelow >= availableAbove);
      const maxH = depth > 0
        ? Math.max(180, Math.min(460, vh - 24))
        : railLabel
          ? Math.max(200, vh - 16)
          : placeBelow
            ? Math.max(160, availableBelow)
            : Math.max(160, availableAbove);
      menu.style.maxHeight = maxH + 'px';
      const bounds = menu.getBoundingClientRect();
      const renderedH = Math.min(bounds.height, maxH);
      const shouldFlipLeft = anchor.right !== undefined && anchor.left + bounds.width > vw - 8;
      let preferredLeft = shouldFlipLeft ? anchor.right! - bounds.width : anchor.left;
      if (depth > 0 && shouldFlipLeft && preferredLeft < 8) {
        preferredLeft = Math.max(8, vw - bounds.width - 8);
      }
      let preferredTop: number;
      if (depth > 0) {
        preferredTop = anchor.top;
      } else if (railLabel) {
        preferredTop = anchor.bottom;
      } else if (placeBelow) {
        preferredTop = anchor.bottom;
      } else {
        preferredTop = anchor.top - renderedH - 4;
      }
      const bottomMargin = depth > 0 ? 12 : 8;
      menu.style.left = Math.max(8, Math.min(preferredLeft, vw - bounds.width - 8)) + 'px';
      menu.style.top = Math.max(8, Math.min(preferredTop, vh - renderedH - bottomMargin)) + 'px';
      syncScrollCue();
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(menu);
    return () => {
      observer.disconnect();
      panelsRef.current.delete(menu);
    };
  }, [anchor, railLabel, depth, panelsRef]);

  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    if (depth === 0) {
      const before = anchor.trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      const buttons = menu.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled)');
      if (anchor.initialFocus === 'pointer') menu.focus({ preventScroll: true });
      else if (buttons.length) buttons[anchor.initialFocus === 'last' ? buttons.length - 1 : 0]?.focus();
      const outside = (event: Event) => {
        if (!(event.target instanceof Node)) return;
        for (const panel of panelsRef.current) {
          if (panel.contains(event.target)) return;
        }
        if (anchor.trigger?.contains(event.target)) return;
        onCloseAll();
      };
      const resize = () => onCloseAll();
      document.addEventListener('pointerdown', outside, true);
      document.addEventListener('focusin', outside, true);
      window.addEventListener('resize', resize);
      window.addEventListener('blur', resize);
      return () => {
        const activeInPanels = Array.from(panelsRef.current).some(panel => panel.contains(document.activeElement));
        document.removeEventListener('pointerdown', outside, true);
        document.removeEventListener('focusin', outside, true);
        window.removeEventListener('resize', resize);
        window.removeEventListener('blur', resize);
        if (before?.isConnected && (document.activeElement === document.body || menu.contains(document.activeElement) || activeInPanels)) {
          before.focus({ preventScroll: true });
        }
      };
    }
    if (anchor.initialFocus === 'first') {
      const firstBtn = menu.querySelector<HTMLButtonElement>(':scope > button:not(:disabled)');
      firstBtn?.focus({ preventScroll: true });
    }
  }, [anchor, depth, onCloseAll, panelsRef]);

  const openSubmenuFor = (index: number, button: HTMLButtonElement, submenuWidth: number, focusFirst = false) => {
    const rect = button.getBoundingClientRect();
    const clampedW = Math.min(submenuWidth, window.innerWidth - 16);
    const flippedLeft = rect.right + 2 + clampedW > window.innerWidth - 8 && rect.left - 2 - clampedW >= 8;
    const subAnchor: MenuAnchor = {
      left: rect.right + 2,
      right: rect.left - 2,
      top: rect.top - 5,
      bottom: rect.top - 5,
      trigger: button,
      initialFocus: focusFirst ? 'first' : 'pointer',
    };
    setOpenSub({ index, anchor: subAnchor, width: submenuWidth, trigger: button, flippedLeft });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); onCloseAll(); return; }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (depth > 0) {
        onCloseSelf();
        anchor.trigger?.focus({ preventScroll: true });
      } else {
        onCloseAll();
      }
      return;
    }
    if (event.key === 'ArrowLeft' && depth > 0) {
      event.preventDefault();
      event.stopPropagation();
      onCloseSelf();
      anchor.trigger?.focus({ preventScroll: true });
      return;
    }
    if (event.key === 'ArrowRight') {
      const active = document.activeElement as HTMLButtonElement | null;
      const itemIndex = active?.dataset.menuItemIndex ? Number(active.dataset.menuItemIndex) : -1;
      const targetItem = itemIndex >= 0 ? items[itemIndex] : undefined;
      if (targetItem && targetItem.type !== 'separator' && targetItem.type !== 'label' && targetItem.children?.length && active) {
        event.preventDefault();
        event.stopPropagation();
        clearTimers();
        openSubmenuFor(itemIndex, active, targetItem.submenuWidth ?? 226, true);
      }
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled)') ?? []);
    if (buttons.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (openSub) { clearTimers(); setOpenSub(null); }
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : event.key === 'ArrowDown' ? (index + 1) % buttons.length : index <= 0 ? buttons.length - 1 : index - 1;
    buttons[next]?.focus();
  };

  const style: CSSProperties = {
    width: Math.max(0, Math.min(width, window.innerWidth - 16)),
    maxHeight: Math.max(240, window.innerHeight - 16),
    zIndex: `calc(var(--z-popover, 1500) + ${depth})`,
  };

  const liveSubItem = openSub ? items[openSub.index] : undefined;
  const liveSubItems = liveSubItem && liveSubItem.type !== 'separator' && liveSubItem.type !== 'label' ? liveSubItem.children : undefined;

  return <>
    {createPortal(
      <div
        ref={menuRef}
        className={'ax-sidebar-menu' + (railLabel ? ' ax-rail-menu' : '') + (depth > 0 ? ' ax-sidebar-submenu' : '')}
        data-has-more-below={hasMoreBelow || undefined}
        role="menu"
        aria-label={railLabel}
        tabIndex={-1}
        style={style}
        onKeyDown={onKeyDown}
        onScroll={() => {
          syncScrollCue();
          if (openSub) { clearTimers(); closeSubmenu(); }
        }}
        onPointerEnter={() => {
          clearTimers();
          onPointerEnterPanel?.();
        }}
      >
        {items.map((item, index) => {
          if (item.type === 'separator') {
            return <div className="ax-sidebar-menu-divider" role="separator" key={index} />;
          }
          if (item.type === 'label') {
            return <div className="ax-sidebar-menu-label" key={index}>{item.label}</div>;
          }
          const hasSub = Boolean(item.children && item.children.length > 0);
          const isSubOpen = hasSub && openSub?.index === index;
          const isSubFlipped = isSubOpen && openSub?.flippedLeft;
          const classes = [
            item.destructive ? 'is-destructive' : '',
            hasSub ? 'has-submenu' : '',
            isSubOpen ? 'is-submenu-open' : '',
            isSubFlipped ? 'is-submenu-flipped' : '',
          ].filter(Boolean).join(' ') || undefined;
          return (
            <button
              type="button"
              key={index}
              data-menu-item-index={index}
              role={item.selected === undefined ? 'menuitem' : 'menuitemcheckbox'}
              aria-checked={item.selected}
              aria-haspopup={hasSub ? 'menu' : undefined}
              aria-expanded={hasSub ? isSubOpen : undefined}
              className={classes}
              disabled={item.disabled}
              onPointerEnter={event => {
                if (item.disabled) return;
                clearTimers();
                if (hasSub && item.children) {
                  const target = event.currentTarget;
                  if (openSub && openSub.index !== index) {
                    openTimerRef.current = window.setTimeout(() => {
                      openSubmenuFor(index, target, item.submenuWidth ?? 226, false);
                    }, 45);
                  } else {
                    openSubmenuFor(index, target, item.submenuWidth ?? 226, false);
                  }
                } else if (openSub) {
                  closeTimerRef.current = window.setTimeout(() => {
                    closeSubmenu();
                  }, 140);
                }
              }}
              onClick={event => {
                if (hasSub && item.children) {
                  event.stopPropagation();
                  clearTimers();
                  openSubmenuFor(index, event.currentTarget, item.submenuWidth ?? 226, event.detail === 0);
                  return;
                }
                onCloseAll();
                item.onSelect?.();
              }}
            >
              <span className={'ax-sidebar-menu-icon' + (item.tone ? ` ax-tint ax-tone-${item.tone}` : '')}>{item.icon}</span>
              <span className="ax-sidebar-menu-copy">
                <span className="ax-sidebar-menu-title">{item.label}</span>
                {item.description && <span className="ax-sidebar-menu-desc">{item.description}</span>}
              </span>
              {item.shortcut && <kbd>{item.shortcut}</kbd>}
              {item.selected && <Check className="ax-sidebar-menu-check" size={railLabel ? 11 : 13} strokeWidth={railLabel ? 3 : 2} aria-hidden="true" />}
              {hasSub && <ChevronRight className="ax-sidebar-menu-chevron" size={13} strokeWidth={2} aria-hidden="true" />}
            </button>
          );
        })}
      </div>,
      document.body,
    )}
    {openSub && liveSubItems && liveSubItems.length > 0 && (
      <SidebarMenuPanel
        key={openSub.index}
        anchor={openSub.anchor}
        items={liveSubItems}
        onCloseAll={onCloseAll}
        onCloseSelf={() => setOpenSub(null)}
        width={openSub.width}
        depth={depth + 1}
        panelsRef={panelsRef}
        onPointerEnterPanel={() => {
          clearTimers();
          onPointerEnterPanel?.();
        }}
      />
    )}
  </>;
}

export function SidebarMenu({ anchor, items, onClose, width = 244, railLabel }: {
  anchor: MenuAnchor; items: SidebarMenuItem[]; onClose: () => void; width?: number; railLabel?: string;
}) {
  const panelsRef = useRef<Set<HTMLElement>>(new Set());
  return (
    <SidebarMenuPanel
      anchor={anchor}
      items={items}
      onCloseAll={onClose}
      onCloseSelf={onClose}
      width={width}
      railLabel={railLabel}
      depth={0}
      panelsRef={panelsRef}
    />
  );
}
export interface TextDialogState { title: string; initialValue: string; description?: string; submitLabel: string; onSubmit: (value: string) => Promise<void> }
export function SidebarTextDialog({ state, onClose, onError }: { state: TextDialogState; onClose: () => void; onError: (message: string) => void }) {
  const l = useSidebarLabels();
  const [value, setValue] = useState(state.initialValue);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    inputRef.current?.focus(); inputRef.current?.select();
    return () => { if (before?.isConnected) before.focus({ preventScroll: true }); };
  }, []);
  const keyboard = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) {
      if (event.key === 'Enter') event.preventDefault();
      return;
    }
    if (event.key === 'Escape' && !busy) { event.preventDefault(); onClose(); }
    if (event.key === 'Tab') {
      const controls = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('input:not(:disabled), button:not(:disabled)') ?? []);
      if (!controls.length) return;
      const first = controls[0], last = controls[controls.length - 1];
      const inside = document.activeElement instanceof HTMLElement && controls.includes(document.activeElement);
      if (!inside) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  };
  return createPortal(<div className="ax-sidebar-dialog-backdrop" onPointerDown={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <form ref={dialogRef} className="ax-sidebar-dialog" role="dialog" aria-modal="true" data-workspace-focus="dialog" aria-label={state.title} onKeyDown={keyboard}
      onSubmit={event => { event.preventDefault(); if (!value.trim() || busy) return; setBusy(true);
        void state.onSubmit(value.trim()).then(onClose).catch(reason => { const message = reason instanceof Error ? reason.message : String(reason); setError(message); onError(message); setBusy(false); }); }}>
      <header><h2>{state.title}</h2><button type="button" className="ax-sidebar-icon-button" onClick={onClose} disabled={busy} aria-label={l('关闭', 'Close')}><X size={15} /></button></header>
      {state.description && <p>{state.description}</p>}
      {error && <p className="ax-sidebar-error" role="alert">{error}</p>}
      <input ref={inputRef} value={value} onChange={event => setValue(event.currentTarget.value)} disabled={busy} aria-label={state.title} />
      <footer><button type="button" onClick={onClose} disabled={busy}>{l('取消', 'Cancel')}</button><button type="submit" className="is-primary" disabled={busy || !value.trim()}>{state.submitLabel}</button></footer>
    </form>
  </div>, document.body);
}

export function SidebarConfirmDialog({ title, description, confirmLabel, onConfirm, onClose }: { title: string; description: string; confirmLabel: string; onConfirm: () => Promise<void>; onClose: () => void }) {
  const l = useSidebarLabels();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    return () => { if (before?.isConnected) before.focus({ preventScroll: true }); };
  }, []);
  return createPortal(<div className="ax-sidebar-dialog-backdrop"><section className="ax-sidebar-dialog" role="alertdialog" aria-modal="true" data-workspace-focus="dialog" aria-label={title}
    onKeyDown={event => { if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape' && !busy) { event.preventDefault(); onClose(); }
      if (event.key === 'Tab') { event.preventDefault(); if (document.activeElement === cancelRef.current) confirmRef.current?.focus(); else cancelRef.current?.focus(); } }}>
    <h2>{title}</h2><p>{description}</p>{error && <p className="ax-sidebar-error" role="alert">{error}</p>}
    <footer><button ref={cancelRef} type="button" disabled={busy} onClick={onClose}>{l('取消', 'Cancel')}</button><button ref={confirmRef} type="button" disabled={busy} className="is-destructive"
      onClick={() => { setBusy(true); setError(null); void onConfirm().then(onClose).catch(reason => { setError(reason instanceof Error ? reason.message : String(reason)); setBusy(false); }); }}>{confirmLabel}</button></footer>
  </section></div>, document.body);
}
