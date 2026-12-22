import { useEffect, useLayoutEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Code, FileText, LayoutDashboard, LayoutTemplate, Network, Paperclip, Settings, Shapes, Tag, Trash2, Waypoints } from 'lucide-react';
import { request } from '../../api';
import type { WorkspaceSection } from '../../types';
import { isMacPlatform, primaryKey, useSidebarLabels } from './ui';
import './sidebar.css';

// The rail uses one flat line-icon family (Lucide) at a single stroke weight so
// every entry reads as the same glyph language, tinted only by module tone.
const GLYPH_SIZE = 22;
const GLYPH_STROKE = 1.7;

function RailGlyph({ children }: { children: ReactNode }) {
  return <span className="ax-rail-glyph">{children}</span>;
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
  tone: string;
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
  // Rail order follows the user's mental model: documents first, then the
  // drawing canvases (mind map → graph → canvas), then code-driven pages.
  const primaryEntries = [
    { section: 'workbench', label: l('工作台', 'Workbench'), tone: 'teal', icon: <LayoutDashboard size={GLYPH_SIZE} strokeWidth={GLYPH_STROKE} aria-hidden="true" />, help: l('工作台 · 今天、项目与复盘', 'Workbench · Today, Projects & Review') + ' (' + utilityKey + '2)' },
    { section: 'notes', label: l('笔记', 'Notes'), tone: 'blue', icon: <FileText size={GLYPH_SIZE} strokeWidth={GLYPH_STROKE} aria-hidden="true" />, help: l('笔记与页面', 'Notes & Pages') + ' (' + utilityKey + '1)' },
    { section: 'map', label: l('思维导图', 'Mind Map'), tone: 'orange', icon: <Network size={GLYPH_SIZE} strokeWidth={GLYPH_STROKE} aria-hidden="true" />, help: l('思维导图', 'Mind Map') + ' (' + primaryKey() + '4)' },
    { section: 'graph', label: l('图谱', 'Graph'), tone: 'indigo', icon: <Waypoints size={GLYPH_SIZE} strokeWidth={GLYPH_STROKE} aria-hidden="true" />, help: l('图谱 · 知识拓扑', 'Graph · Knowledge Topology') + ' (' + primaryKey() + '9)' },
        { section: 'artboard', label: l('画板', 'Artboard'), tone: 'cyan', icon: <Shapes size={GLYPH_SIZE} strokeWidth={GLYPH_STROKE} aria-hidden="true" />, help: l('画板 · 自由绘图画布', 'Artboard · Free Canvas') + ' (' + primaryKey() + '8)' },
    { section: 'code', label: l('代码页面', 'Code'), tone: 'violet', icon: <Code size={GLYPH_SIZE} strokeWidth={GLYPH_STROKE} aria-hidden="true" />, help: l('代码页面 · 实时渲染与代码绘图', 'Code Pages · Live Preview & Diagrams') + ' (' + primaryKey() + '6)' },
  ] as const;
  // Common destinations sit directly on the rail instead of behind a "more"
  // menu, so tags, attachments, trash and templates are one click away.
  const tools: RailTool[] = [
    {
      key: 'templates', label: l('模板', 'Templates'), name: l('从模板新建笔记', 'New Note from Template'),
      help: l('从模板新建笔记', 'New Note from Template'),
      // Templates opens the picker as a modal action, so the rail keeps the
      // current section highlighted instead of marking this entry active.
      icon: <LayoutTemplate size={19} strokeWidth={GLYPH_STROKE} aria-hidden="true" />, active: false, tone: 'pink',
      onSelect: () => onSectionChange('templates'),
    },
    {
      key: 'tags', label: l('标签', 'Tags'), name: l('标签与智能文件夹', 'Tags & Smart Folders'),
      help: l('标签与智能文件夹', 'Tags & Smart Folders') + ' (' + utilityKey + '3)',
      icon: <Tag size={19} strokeWidth={GLYPH_STROKE} aria-hidden="true" />, active: active === 'tags', onSelect: () => showUtility('tags'), tone: 'amber',
    },
    {
      key: 'attachments', label: l('附件', 'Files'), name: l('附件中心', 'Attachments'),
      help: l('附件中心', 'Attachments') + ' (' + utilityKey + '4)',
      icon: <Paperclip size={19} strokeWidth={GLYPH_STROKE} aria-hidden="true" />, active: active === 'attachments', onSelect: () => showUtility('attachments'), tone: 'cyan',
    },
    {
      key: 'trash', label: l('最近删除', 'Trash'), name: l('最近删除', 'Recently Deleted'),
      help: l('最近删除', 'Recently Deleted') + ' (' + utilityKey + '6)',
      icon: <Trash2 size={19} strokeWidth={GLYPH_STROKE} aria-hidden="true" />, active: active === 'trash', dot: trashCount > 0, onSelect: () => showUtility('trash'), tone: 'red',
    },
  ];
  const settingsName = (updateVersion ? l(`有新版本 v${updateVersion} 可用 · `, `Update v${updateVersion} available · `) : '')
    + l('偏好设置', 'Settings') + ' (' + primaryKey() + ',)';
  return <nav className="ax-activity-rail" aria-label={l('工作区', 'Workspace')}>
    <div className="ax-rail-primary" data-selected={primaryEntries.some(entry => entry.section === active)} data-expanded={sidebarExpanded}>
      {primaryEntries.map(entry => {
        const selected = active === entry.section;
        return <button type="button" key={entry.section} className={'ax-rail-entry' + (selected ? sidebarExpanded ? ' is-active' : ' is-collapsed-selection' : '')}
          title={entry.help} aria-label={entry.help} aria-current={selected ? 'page' : undefined} onClick={() => choose(entry.section)}>
          <span className={'ax-rail-entry-pill ax-tone-' + entry.tone}>
            <RailGlyph>{entry.icon}</RailGlyph>
            <span className="ax-rail-label">{entry.label}</span>
          </span>
        </button>;
      })}
    </div>
    <span className="ax-rail-divider" aria-hidden="true" />
    <div className="ax-rail-tools">
      {tools.map(tool => <button type="button" key={tool.key} data-tool={tool.key} data-dot={tool.dot ? 'true' : undefined}
        className={'ax-rail-tool' + (tool.active ? ' is-active' : '')} title={tool.help} aria-label={tool.name}
        aria-current={tool.active ? 'page' : undefined} onClick={tool.onSelect}>
        <span className={'ax-rail-entry-pill ax-tone-' + tool.tone}>
          <RailGlyph>{tool.icon}</RailGlyph>
          <span className="ax-rail-label">{tool.label}</span>
        </span>
      </button>)}
    </div>
    <div className="ax-rail-utilities">
      <button type="button" className={'ax-rail-utility' + (updateVersion ? ' has-update-badge' : '')}
        title={settingsName} aria-label={l('偏好设置', 'Settings')}
        onClick={() => onSettings ? onSettings() : onSectionChange('settings')}>
        <span className="ax-rail-entry-pill ax-tone-slate">
          <RailGlyph><Settings size={19} strokeWidth={GLYPH_STROKE} aria-hidden="true" /></RailGlyph>
          <span className="ax-rail-label">{l('设置', 'Settings')}</span>
        </span>
      </button>
    </div>
  </nav>;
}
export default ActivityRail;