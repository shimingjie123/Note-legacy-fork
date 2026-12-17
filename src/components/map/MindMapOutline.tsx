import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
import type { MindSheet, MindTopic } from './mindmapTypes';
import type { Translate } from './types';

interface MindMapOutlineProps {
  sheet: MindSheet;
  selectedTopicId: string | null;
  translate: Translate;
  onSelect: (topicId: string) => void;
  onToggleCollapse: (topicId: string) => void;
  onAddChild: (topicId: string) => void;
  onRename: (topicId: string, title: string) => void;
}

/** Accessible outline view of the same mind sheet; the canvas stays the primary editor. */
export function MindMapOutline({ sheet, selectedTopicId, translate: t, onSelect, onToggleCollapse, onAddChild, onRename }: MindMapOutlineProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  useEffect(() => { setEditingId(null); }, [sheet.id]);

  const startEdit = (topic: MindTopic) => {
    if (topic.isRedacted) return;
    setDraft(topic.title);
    setEditingId(topic.id);
  };
  const commit = (topic: MindTopic) => {
    if (editingId !== topic.id) return;
    const trimmed = draft.trim();
    setEditingId(null);
    if (trimmed && trimmed !== topic.title) onRename(topic.id, trimmed);
  };

  const rows: ReactNode[] = [];
  const visit = (topic: MindTopic, depth: number) => {
    const children = topic.children ?? [];
    const collapsed = Boolean(topic.collapsed);
    const selected = topic.id === selectedTopicId;
    rows.push(<div key={topic.id}
      className={'mind-ol-row' + (selected ? ' is-selected' : '') + (topic.isRedacted ? ' is-redacted' : '')}
      style={{ paddingLeft: 14 + Math.min(depth, 12) * 22 }}
      role="treeitem" aria-level={depth + 1} aria-selected={selected}
      aria-expanded={children.length ? !collapsed : undefined}>
      {children.length > 0
        ? <button type="button" className="mind-ol-toggle" aria-label={collapsed ? t('展开分支', 'Expand Branch') : t('折叠分支', 'Fold Branch')}
          onClick={() => onToggleCollapse(topic.id)}>{collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}</button>
        : <span className="mind-ol-toggle" aria-hidden="true" />}
      {editingId === topic.id
        ? <input className="mind-ol-input" autoFocus value={draft} aria-label={t('编辑主题标题', 'Edit Topic Title')}
          onChange={event => setDraft(event.target.value)}
          onBlur={() => commit(topic)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            event.stopPropagation();
            if (event.key === 'Enter') { event.preventDefault(); commit(topic); }
            else if (event.key === 'Escape') { event.preventDefault(); setEditingId(null); }
          }} />
        : <button type="button" className="mind-ol-title" onClick={() => onSelect(topic.id)} onDoubleClick={() => startEdit(topic)}
          title={topic.isRedacted ? t('已锁定主题', 'Locked Topic') : t('单击选中，双击重命名', 'Click to select, double-click to rename')}>
          <span className={'mind-ol-dot mind-ol-depth-' + Math.min(depth, 3)} aria-hidden="true" />
          <span className="mind-ol-text">{topic.isRedacted ? t('已锁定主题', 'Locked Topic') : (topic.title || t('未命名主题', 'Untitled Topic'))}</span>
          {collapsed && children.length > 0 && <span className="mind-ol-count">{children.length}</span>}
        </button>}
      {!topic.isRedacted && <button type="button" className="mind-ol-add" title={t('添加子主题', 'Add Subtopic')} aria-label={t('添加子主题', 'Add Subtopic')}
        onClick={() => onAddChild(topic.id)}><Plus size={13} /></button>}
    </div>);
    if (!collapsed) for (const child of children) visit(child, depth + 1);
  };
  visit(sheet.root, 0);

  return <div className="mind-outline" role="tree" aria-label={t('大纲模式', 'Outline Mode')}>
    <div className="mind-outline-head">
      <strong>{t('大纲模式', 'Outline Mode')}</strong>
      <span>{t('单击选中，双击重命名；编辑结果与脑图实时同步。', 'Click to select, double-click to rename. Edits stay in sync with the map.')}</span>
    </div>
    <div className="mind-outline-tree">{rows}</div>
  </div>;
}