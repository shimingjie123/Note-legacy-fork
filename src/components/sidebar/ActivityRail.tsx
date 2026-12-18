import { useEffect, useLayoutEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Paperclip, Settings, Tag, Trash2 } from 'lucide-react';
import { request } from '../../api';
import type { WorkspaceSection } from '../../types';
import { isMacPlatform, primaryKey, useSidebarLabels } from './ui';
import './sidebar.css';

// ActivityRailView uses a 20 pt frame, with the filled paper symbol reserved
// for an expanded Notes selection. All contours follow the rail's ink colour.
function RailSymbol({ entry, active }: { entry: 'notes' | 'pad' | 'map'; active: boolean }) {
  return <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor"
    strokeWidth={active ? 1.75 : 1.5} strokeLinejoin="round" strokeLinecap="round">
    {entry === 'notes' && (active
      ? <g fill="currentColor" stroke="none">
        <path d="M5.4 2.5v-.6Q5.4-.6 8-.6h4.4v4.7q0 1.8 1.8 1.8h4.6v8q0 2.5-2.6 2.5h-.5v-5.1q0-1.3-1-2.3L9.3 3.5q-.95-1-2.4-1Z" />
        <path d="M13.55-.35l5 5.1h-4.1q-.9 0-.9-.9Z" />
        <path d="M1.25 6.2q0-2.55 2.6-2.55h3.3v5.9q0 1.8 1.8 1.8h5.6v6.7q0 2.55-2.6 2.55h-8.1q-2.6 0-2.6-2.55Z" />
        <path d="M8.3 3.9l6 6.3H9.2q-.9 0-.9-.9Z" />
      </g>
      : <g>
        <path d="M6.1 1.9Q6.1.25 8 .25h5l5 5v8.5q0 1.9-1.65 1.9M13 .45v3.6q0 1.2 1.2 1.2h3.6" />
        <path d="M2 6.4q0-2 2-2h3.8l6 6v7.4q0 2-2 2H4q-2 0-2-2ZM7.8 4.65v4.55q0 1.2 1.2 1.2h4.55" />
      </g>)}
    {entry === 'pad' && <g>
      <rect x="1.7" y="1.1" width="16.6" height="5.45" rx="1.1" />
      <rect x="1.7" y="9.1" width="16.6" height="5.45" rx="1.1" />
      <path d="M10 6.55V9.1M10 14.55v2.5" />
      <path fill="currentColor" strokeWidth=".95" d="M7.85 16.7h4.3L10 19.55Z" />
    </g>}
    {entry === 'map' && <g>
      <circle cx="3.75" cy="5.4" r="2.1" />
      <circle cx="16.25" cy="5.4" r="2.1" />
      <circle cx="10" cy="14.6" r="2.1" />
      <g fill="currentColor" stroke="none">
        {[7.9, 10, 12.1].map(x => <circle key={x} cx={x} cy="5.4" r={active ? .77 : .68} />)}
        {[1, -1].map(side => <g key={side} transform={`translate(10 0) scale(${side} 1)`}>
          <circle cx="4.25" cy="8.3" r={active ? .77 : .68} />
          <circle cx="3.125" cy="10" r={active ? .77 : .68} />
          <circle cx="2" cy="11.7" r={active ? .77 : .68} />
        </g>)}
      </g>
    </g>}
  </svg>;
}

/** Template artwork shares the rail's 20 pt contour frame and 1.5 stroke. */
function TemplateSymbol() {
  return <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true" focusable="false">
    <path d="M4.6 9.4V3.3q0-1.5 1.5-1.5h5.2l5.1 5.1v8.4q0 1.5-1.5 1.5H9.6" />
    <path d="M11.3 1.8v4.2q0 1 1 1h4.1" />
    <circle cx="5.1" cy="14.3" r="3.7" />
    <path d="M3.3 14.3h3.6M5.1 12.5v3.6" />
  </svg>;
}

export interface ActivityRailProps {
  section: WorkspaceSection;
  onSectionChange: (section: WorkspaceSection) => void;
  onSettings?: () => void;
  sidebarExpanded?: boolean;
  updateVersion?: string | null;
  /** Store revision; refreshes the trash indicator after local or external changes. */
  revision?: number;
}

interface RailTool {
  key: string;
  /** Always-visible Chinese label under the glyph. */
  label: string;
  /** Clean accessible name; shortcuts live in the tooltip only. */
  name: string;
  /** Tooltip text, including the keyboard shortcut. */
  help: string;
  icon: ReactNode;
  active: boolean;
  dot?: boolean;
  onSelect: () => void;
}

export function ActivityRail({ section, onSectionChange, onSettings, sidebarExpanded = true, updateVersion, revision = 0 }: ActivityRailProps) {
  const l = useSidebarLabels();
  const utilityKey = isMacPlatform() ? '⌃' : 'Ctrl+Alt+';
  const [trashCount, setTrashCount] = useState(0);
  const [dataEpoch, setDataEpoch] = useState(0);
  useLayoutEffect(() => {
    const replace = () => { setTrashCount(0); setDataEpoch(value => value + 1); };
    window.addEventListener('note:store-replaced', replace);
    return () => window.removeEventListener('note:store-replaced', replace);
  }, []);
  useEffect(() => {
    let active = true;
    void request<unknown[]>('trash.list').then(rows => {
      if (active) setTrashCount(Array.isArray(rows) ? rows.length : 0);
    }).catch(() => { if (active) setTrashCount(0); });
    return () => { active = false; };
  }, [section, dataEpoch, revision]);
  const active = section === 'pages' ? 'notes' : section === 'smart-folders' ? 'tags' : section;
  const choose = (next: WorkspaceSection) => { onSectionChange(next); };
  const showUtility = (next: WorkspaceSection) => {
    if (active !== next || !sidebarExpanded) onSectionChange(next);
  };
  const primaryEntries = [
    { section: 'notes', label: l('笔记', 'Notes'), help: l('笔记与页面', 'Notes & Pages') + ' (' + utilityKey + '1)' },
    { section: 'pad', label: l('节点流图', 'Pad'), help: l('节点流图', 'Node Flow') + ' (' + primaryKey() + '5)' },
    { section: 'map', label: l('图谱', 'Map'), help: l('图谱与思维导图', 'Maps & Mind Maps') + ' (' + primaryKey() + '4)' },
  ] as const;
  const activeEntry = primaryEntries.findIndex(entry => entry.section === active);
  // Common destinations sit directly on the rail instead of behind a "more"
  // menu, so tags, attachments, trash and templates are one click away.
  const tools: RailTool[] = [
    {
      key: 'templates', label: l('模板', 'Templates'), name: l('从模板新建笔记', 'New Note from Template'),
      help: l('从模板新建笔记', 'New Note from Template'), icon: <TemplateSymbol />, active: false,
      onSelect: () => onSectionChange('templates'),
    },
    {
      key: 'tags', label: l('标签', 'Tags'), name: l('标签与智能文件夹', 'Tags & Smart Folders'),
      help: l('标签与智能文件夹', 'Tags & Smart Folders') + ' (' + utilityKey + '3)',
      icon: <Tag aria-hidden="true" />, active: active === 'tags', onSelect: () => showUtility('tags'),
    },
    {
      key: 'attachments', label: l('附件', 'Files'), name: l('附件中心', 'Attachments'),
      help: l('附件中心', 'Attachments') + ' (' + utilityKey + '4)',
      icon: <Paperclip aria-hidden="true" />, active: active === 'attachments', onSelect: () => showUtility('attachments'),
    },
    {
      key: 'trash', label: l('最近删除', 'Trash'), name: l('最近删除', 'Recently Deleted'),
      help: l('最近删除', 'Recently Deleted') + ' (' + utilityKey + '6)',
      icon: <Trash2 aria-hidden="true" />, active: active === 'trash', dot: trashCount > 0, onSelect: () => showUtility('trash'),
    },
  ];
  const settingsName = (updateVersion ? l(`有新版本 v${updateVersion} 可用 · `, `Update v${updateVersion} available · `) : '')
    + l('偏好设置', 'Settings') + ' (' + primaryKey() + ',)';
  return <nav className="ax-activity-rail" aria-label={l('工作区', 'Workspace')}>
    <div className="ax-rail-primary" data-selected={activeEntry >= 0} data-expanded={sidebarExpanded}
      style={{ '--ax-rail-active-index': Math.max(0, activeEntry) } as CSSProperties}>
      <span className="ax-rail-indicator" aria-hidden="true" />
      <span className="ax-rail-backdrop" aria-hidden="true" />
      {primaryEntries.map(entry => {
        const selected = active === entry.section;
        return <button type="button" key={entry.section} className={'ax-rail-entry' + (selected ? sidebarExpanded ? ' is-active' : ' is-collapsed-selection' : '')}
          title={entry.help} aria-label={entry.help} aria-current={selected ? 'page' : undefined} onClick={() => choose(entry.section)}>
          <span className="ax-rail-entry-pill"><RailSymbol entry={entry.section} active={selected && sidebarExpanded} /><span>{entry.label}</span></span>
        </button>;
      })}
    </div>
    <span className="ax-rail-divider" aria-hidden="true" />
    <div className="ax-rail-tools">
      {tools.map(tool => <button type="button" key={tool.key} data-tool={tool.key} data-dot={tool.dot ? 'true' : undefined}
        className={'ax-rail-tool' + (tool.active ? ' is-active' : '')} title={tool.help} aria-label={tool.name}
        aria-current={tool.active ? 'page' : undefined} onClick={tool.onSelect}>
        <span className="ax-rail-entry-pill">{tool.icon}<span>{tool.label}</span></span>
      </button>)}
    </div>
    <div className="ax-rail-utilities">
      <button type="button" className={'ax-rail-utility' + (updateVersion ? ' has-update-badge' : '')}
        title={settingsName} aria-label={l('偏好设置', 'Settings')}
        onClick={() => onSettings ? onSettings() : onSectionChange('settings')}>
        <span className="ax-rail-entry-pill"><Settings strokeWidth={1.5} aria-hidden="true" /><span>{l('设置', 'Settings')}</span></span>
      </button>
    </div>
  </nav>;
}
export default ActivityRail;