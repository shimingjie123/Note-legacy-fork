import { Braces, Code2, FileCode, FilePlus2, LayoutTemplate, NotebookPen, PenTool, Presentation, Sigma, Table2 } from 'lucide-react';
import type { StudioPageKind } from '../workspace/studioPageCatalog';
import type { Labeler, SidebarMenuItem } from './ui';

export function studioPageIcon(studioKind: StudioPageKind) {
  const tone = studioKind === 'html' ? 'ax-tone-orange'
    : studioKind === 'markdown' ? 'ax-tone-blue'
    : studioKind === 'svg' ? 'ax-tone-pink'
    : studioKind === 'latex' ? 'ax-tone-violet'
    : studioKind === 'slides' ? 'ax-tone-coral'
    : 'ax-tone-teal';
  const className = `ax-tint ${tone}`;
  switch (studioKind) {
    case 'html': return <Code2 size={14} className={className} />;
    case 'markdown': return <FileCode size={14} className={className} />;
    case 'svg': return <PenTool size={14} className={className} />;
    case 'latex': return <Sigma size={14} className={className} />;
    case 'slides': return <Presentation size={14} className={className} />;
    case 'data': return <Braces size={14} className={className} />;
  }
}

/**
 * Page creation menu for Notes / Pages. Code-driven, split-preview pages
 * (`实时渲染页面` and Mermaid code diagrams) live in their own 代码页面 section,
 * so this menu only creates block pages and databases.
 */
export function buildPageCreationItems(options: {
  t: Labeler;
  onCreateBlockPage: () => void;
  onCreateDatabase?: () => void;
}): SidebarMenuItem[] {
  const { t, onCreateBlockPage, onCreateDatabase } = options;
  const items: SidebarMenuItem[] = [
    { label: t('块页面', 'Block Page'), tone: 'green', icon: <FilePlus2 size={14} />, onSelect: onCreateBlockPage },
  ];
  if (onCreateDatabase) {
    items.push(
      { type: 'separator' },
      { label: t('多视图数据库', 'Database'), tone: 'violet', icon: <Table2 size={14} />, onSelect: onCreateDatabase },
    );
  }
  return items;
}

/** Unified "新建笔记" chooser: ordinary note, block page, database, or start from a template. */
export function buildNewNoteItems(options: {
  t: Labeler;
  onCreateNote: () => void;
  onCreateBlockPage: () => void;
  onCreateDatabase?: () => void;
  onOpenTemplates?: () => void;
}): SidebarMenuItem[] {
  const { t, onCreateNote, onCreateBlockPage, onCreateDatabase, onOpenTemplates } = options;
  const items: SidebarMenuItem[] = [
    { label: t('普通笔记', 'Note'), description: t('轻量富文本笔记，支持 Markdown 快捷输入', 'Lightweight rich-text note with Markdown shortcuts'), tone: 'blue', icon: <NotebookPen size={16} />, onSelect: onCreateNote },
    { label: t('块页面', 'Block Page'), description: t('像飞书文档一样自由编排内容块', 'Free-form blocks like a Feishu document'), tone: 'green', icon: <FilePlus2 size={16} />, onSelect: onCreateBlockPage },
  ];
  if (onCreateDatabase) {
    items.push({ label: t('多视图数据库', 'Database'), description: t('表格、看板、日历等多视图数据管理', 'Table, board, calendar and other database views'), tone: 'violet', icon: <Table2 size={16} />, onSelect: onCreateDatabase });
  }
  if (onOpenTemplates) {
    items.push(
      { type: 'separator' },
      { label: t('从模板新建…', 'New from Template…'), description: t('挑选模板快速开始', 'Pick a template to get started'), tone: 'pink', icon: <LayoutTemplate size={16} />, onSelect: onOpenTemplates },
    );
  }
  return items;
}
