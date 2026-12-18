import { Braces, Code2, FileCode, FilePlus2, PenTool, Presentation, Sigma, Table2 } from 'lucide-react';
import type { StudioPageKind } from '../workspace/studioPageCatalog';
import type { Labeler, SidebarMenuItem } from './ui';

export function studioPageIcon(studioKind: StudioPageKind) {
  switch (studioKind) {
    case 'html': return <Code2 size={14} />;
    case 'markdown': return <FileCode size={14} />;
    case 'svg': return <PenTool size={14} />;
    case 'latex': return <Sigma size={14} />;
    case 'slides': return <Presentation size={14} />;
    case 'data': return <Braces size={14} />;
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
    { label: t('块页面', 'Block Page'), icon: <FilePlus2 size={14} />, onSelect: onCreateBlockPage },
  ];
  if (onCreateDatabase) {
    items.push(
      { type: 'separator' },
      { label: t('多视图数据库', 'Database'), icon: <Table2 size={14} />, onSelect: onCreateDatabase },
    );
  }
  return items;
}
