import type { WorkspaceSection } from '../../types';

export type MenuLeaf = {
  kind: 'item';
  id: string;
  label: string;
  shortcut?: string;
  /** Client-side action that does not round-trip through the Rust menu router. */
  action?: 'minimize' | 'maximize' | 'about' | 'cut' | 'copy' | 'paste' | 'selectAll';
  checked?: boolean;
};
export type MenuSeparator = { kind: 'separator' };
export type MenuSubmenu = { kind: 'submenu'; key: string; label: string; items: MenuEntry[] };
export type MenuEntry = MenuLeaf | MenuSeparator | MenuSubmenu;
export type MenuGroup = { id: string; label: string; items: MenuEntry[] };

export interface AppMenuState {
  section: WorkspaceSection;
  viewMode: 'list' | 'gallery';
  language: string;
  focusMode: boolean;
  sidebarVisible: boolean;
  inspectorVisible: boolean;
}

type T = (zh: string, en: string) => string;

const item = (id: string, label: string, shortcut?: string, extra?: Partial<MenuLeaf>): MenuLeaf => ({ kind: 'item', id, label, shortcut, ...extra });
const action = (id: string, label: string, shortcut: string | undefined, kind: NonNullable<MenuLeaf['action']>): MenuLeaf => ({ kind: 'item', id, label, shortcut, action: kind });
const sep = (): MenuSeparator => ({ kind: 'separator' });
const sub = (key: string, label: string, items: MenuEntry[]): MenuSubmenu => ({ kind: 'submenu', key, label, items });

/** Mirrors `src-tauri/src/menu.rs` so the in-app menu bar on Windows/Linux dispatches the same command ids. */
export function buildAppMenu(t: T, state: AppMenuState): MenuGroup[] {
  const file: MenuEntry[] = [
    item('file.quickOpen', t('快速跳转…', 'Quick Open…'), 'Ctrl+O'),
    sep(),
    item('file.newNote', t('新建笔记', 'New Note'), 'Ctrl+N'),
    item('file.newPage', t('新建块页面', 'New Block Page'), 'Ctrl+Alt+N'),
    item('file.newQuickNote', t('新建快速笔记', 'New Quick Note'), 'Ctrl+Alt+Shift+N'),
    item('file.fromTemplate', t('从模板新建笔记…', 'New Note from Template…')),
    sep(),
    item('file.newFolder', t('新建文件夹', 'New Folder'), 'Ctrl+Shift+N'),
    item('file.newSmartFolder', t('新建智能文件夹…', 'New Smart Folder…')),
    sep(),
    item('file.duplicate', t('复制笔记副本', 'Duplicate Note')),
    item('file.delete', t('移到废纸篓', 'Move to Trash')),
    item('file.openInWindow', t('在新窗口中打开笔记', 'Open Note in New Window')),
    sep(),
    sub('file.import', t('导入', 'Import'), [
      item('file.import', t('导入文件…', 'Import Files…')),
      item('file.importFolder', t('导入文件夹…', 'Import Folder…')),
    ]),
    sub('file.export', t('导出', 'Export'), [
      item('file.export', 'Markdown (.md)'),
      item('file.exportDocx', 'Word (.docx)'),
      item('file.exportHtml', 'HTML (.html)'),
      item('file.exportPdf', 'PDF (.pdf)'),
      item('file.exportRtf', t('富文本 (.rtf)', 'Rich Text (.rtf)')),
      item('file.exportText', t('纯文本 (.txt)', 'Plain Text (.txt)')),
      sep(),
      item('file.exportAll', t('导出全部笔记为 Markdown…', 'Export All Notes as Markdown…')),
    ]),
    sub('file.backup', t('备份', 'Backup'), [
      item('file.backup', t('创建备份 (.notebackup)…', 'Create Backup (.notebackup)…')),
      item('file.restore', t('恢复备份…', 'Restore Backup…')),
    ]),
    sep(),
    item('file.attach', t('添加附件…', 'Attach File…')),
    item('file.closeLocked', t('锁定全部加密笔记', 'Close All Locked Notes'), 'Ctrl+L'),
    sep(),
    item('file.print', t('打印 / 存储为 PDF…', 'Print / Save as PDF…'), 'Ctrl+P'),
    item('file.close', t('关闭窗口', 'Close Window'), 'Ctrl+W'),
    sep(),
    item('app.settings', t('设置…', 'Settings…'), 'Ctrl+,'),
    item('app.quit', t('退出 Note', 'Quit Note'), 'Ctrl+Q'),
  ];

  const edit: MenuEntry[] = [
    item('edit.undo', t('撤销', 'Undo'), 'Ctrl+Z'),
    item('edit.redo', t('重做', 'Redo'), 'Ctrl+Shift+Z'),
    sep(),
    action('edit.cut', t('剪切', 'Cut'), 'Ctrl+X', 'cut'),
    action('edit.copy', t('复制', 'Copy'), 'Ctrl+C', 'copy'),
    action('edit.paste', t('粘贴', 'Paste'), 'Ctrl+V', 'paste'),
    action('edit.selectAll', t('全选', 'Select All'), 'Ctrl+A', 'selectAll'),
    sep(),
    item('edit.link', t('全局搜索…', 'Global Search…'), 'Ctrl+K'),
    item('edit.find', t('在笔记中查找…', 'Find in Note…'), 'Ctrl+F'),
    item('edit.searchNotes', t('搜索笔记…', 'Search Notes…'), 'Ctrl+Alt+F'),
    item('edit.searchEverything', t('搜索全部内容…', 'Search Everything…'), 'Ctrl+Shift+F'),
  ];

  const format: MenuEntry[] = [
    item('format.title', t('一级标题', 'Heading 1'), 'Ctrl+Shift+T'),
    item('format.heading', t('二级标题', 'Heading 2'), 'Ctrl+Shift+H'),
    item('format.subheading', t('三级标题', 'Heading 3'), 'Ctrl+Shift+J'),
    item('format.heading4', t('四级标题', 'Heading 4')),
    item('format.heading5', t('五级标题', 'Heading 5')),
    item('format.heading6', t('六级标题', 'Heading 6')),
    item('format.body', t('正文', 'Body'), 'Ctrl+Shift+B'),
    item('format.monostyled', t('等宽文本', 'Monostyled'), 'Ctrl+Shift+M'),
    item('format.quote', t('引用', 'Block Quote'), "Ctrl+'"),
    sep(),
    item('format.checklist', t('核对清单', 'Checklist'), 'Ctrl+Shift+L'),
    item('format.bulletList', t('项目符号列表', 'Bulleted List')),
    item('format.dashedList', t('短横线列表', 'Dashed List')),
    item('format.numberedList', t('编号列表', 'Numbered List')),
    sep(),
    item('format.bold', t('粗体', 'Bold'), 'Ctrl+B'),
    item('format.italic', t('斜体', 'Italic'), 'Ctrl+I'),
    item('format.underline', t('下划线', 'Underline'), 'Ctrl+U'),
    item('format.strikethrough', t('删除线', 'Strikethrough')),
    item('format.inlineCode', t('行内代码', 'Inline Code')),
    item('format.superscript', t('上标', 'Superscript')),
    item('format.subscript', t('下标', 'Subscript')),
    sep(),
    item('format.increaseFontSize', t('增大字号', 'Bigger')),
    item('format.decreaseFontSize', t('减小字号', 'Smaller')),
    item('format.resetFontSize', t('重置字号', 'Reset Font Size')),
    sep(),
    sub('format.highlight', t('高亮', 'Highlight'), [
      item('format.highlight.purple', t('紫色', 'Purple')),
      item('format.highlight.pink', t('粉色', 'Pink')),
      item('format.highlight.orange', t('橙色', 'Orange')),
      item('format.highlight.mint', t('薄荷绿', 'Mint')),
      item('format.highlight.blue', t('蓝色', 'Blue')),
      item('format.highlight.yellow', t('黄色', 'Yellow')),
      item('format.highlight.red', t('红色', 'Red')),
      item('format.highlight.green', t('绿色', 'Green')),
      item('format.highlight.indigo', t('靛蓝', 'Indigo')),
      item('format.highlight.gray', t('灰色', 'Gray')),
      sep(),
      item('format.highlight.none', t('移除高亮', 'Remove Highlight')),
    ]),
    sub('format.color', t('文字颜色', 'Text Color'), [
      item('format.color.graphite', t('灰色', 'Gray')),
      item('format.color.red', t('猩红', 'Crimson Red')),
      item('format.color.orange', t('珊瑚橙', 'Coral Orange')),
      item('format.color.amber', t('琥珀金', 'Amber Gold')),
      item('format.color.green', t('翡翠绿', 'Emerald Green')),
      item('format.color.teal', t('青色', 'Teal')),
      item('format.color.blue', t('钴蓝', 'Cobalt Blue')),
      item('format.color.indigo', t('靛蓝', 'Indigo')),
      item('format.color.purple', t('皇家紫', 'Royal Purple')),
      item('format.color.pink', t('玫瑰粉', 'Rose Pink')),
      sep(),
      item('format.color.custom', t('自定颜色…', 'Custom Color…')),
      item('format.color.default', t('恢复默认颜色', 'Reset to Default')),
    ]),
    item('format.clearFormatting', t('清除格式', 'Clear Formatting')),
    sep(),
    item('format.insertLink', t('添加链接…', 'Add Link…'), 'Ctrl+Alt+K'),
    item('format.table', t('表格', 'Table'), 'Ctrl+Alt+T'),
    item('format.sketch', t('手绘草图', 'Inline Sketch')),
    item('format.audio', t('语音录制', 'Audio Recording')),
    item('format.latex', t('LaTeX 公式', 'LaTeX Equation')),
    item('format.divider', t('分隔线', 'Horizontal Divider')),
    sep(),
    item('format.databaseTable', t('嵌入数据表', 'Inline Database Block')),
    item('format.databaseBoard', t('嵌入看板块', 'Kanban Board Block')),
    item('format.databaseList', t('嵌入列表数据库', 'List Database Block')),
    sep(),
    sub('format.checklistActions', t('清单操作', 'Checklist Actions'), [
      item('format.checkAll', t('全部勾选', 'Check All')),
      item('format.uncheckAll', t('全部取消勾选', 'Uncheck All')),
      item('format.deleteChecked', t('删除已勾选项目', 'Delete Checked Items')),
    ]),
    sub('format.outline', t('大纲与缩进', 'Outline & Indentation'), [
      item('format.indent', t('增加缩进', 'Indent')),
      item('format.outdent', t('减少缩进', 'Outdent')),
      item('format.moveLineUp', t('上移一行', 'Move Line Up')),
      item('format.moveLineDown', t('下移一行', 'Move Line Down')),
      sep(),
      item('format.collapseAll', t('折叠全部标题', 'Collapse All Headings')),
      item('format.expandAll', t('展开全部标题', 'Expand All Headings')),
    ]),
  ];

  const view: MenuEntry[] = [
    item('view.list', t('列表视图', 'as List'), 'Ctrl+1', { checked: state.section === 'notes' && state.viewMode === 'list' }),
    item('view.gallery', t('画廊视图', 'as Gallery'), 'Ctrl+2', { checked: state.section === 'notes' && state.viewMode === 'gallery' }),
    item('view.attachments', t('附件中心', 'Show Attachments Browser'), 'Ctrl+3', { checked: state.section === 'attachments' }),
    sep(),
    item('view.pages', t('页面与数据库', 'Pages & Databases'), 'Ctrl+7', { checked: state.section === 'pages' }),
    item('view.workbench', t('工作台 · 今天、项目与复盘', 'Workbench · Today, Projects & Review'), 'Ctrl+Alt+2', { checked: state.section === 'workbench' }),
    item('view.code', t('代码页面 · 实时渲染与代码绘图', 'Code Pages · Live Preview & Diagrams'), 'Ctrl+6', { checked: state.section === 'code' }),
    item('view.artboard', t('画板 · 流程图与自由绘图', 'Canvas · Flowcharts & Free Canvas'), 'Ctrl+8', { checked: state.section === 'artboard' }),
    item('view.map', t('思维导图', 'Mind Map'), 'Ctrl+4', { checked: state.section === 'map' }),
    item('view.graph', t('图谱 · 知识拓扑', 'Graph · Knowledge Topology'), 'Ctrl+9', { checked: state.section === 'graph' }),
    sep(),
    item('view.zoomIn', t('放大', 'Zoom In'), 'Ctrl+='),
    item('view.zoomOut', t('缩小', 'Zoom Out'), 'Ctrl+-'),
    item('view.actualSize', t('实际大小', 'Actual Size'), 'Ctrl+0'),
    sep(),
    item('view.back', t('返回', 'Back'), 'Ctrl+['),
    item('view.forward', t('前进', 'Forward'), 'Ctrl+]'),
    sep(),
    item('view.sidebar', t('切换侧边栏', 'Toggle Sidebar'), 'Ctrl+Alt+S', { checked: state.sidebarVisible }),
    item('view.inspector', t('显示右侧检查器', 'Show Inspector'), 'Ctrl+Alt+I', { checked: state.inspectorVisible }),
    item('view.focus', t('进入专注模式', 'Enter Focus Mode'), 'Ctrl+Alt+D', { checked: state.focusMode }),
    sep(),
    sub('view.language', t('语言 / Language', 'Language / 语言'), [
      item('view.language.system', t('跟随系统', 'System'), undefined, { checked: state.language === 'system' }),
      item('view.language.zhHans', '简体中文', undefined, { checked: state.language === 'zhHans' }),
      item('view.language.en', 'English', undefined, { checked: state.language === 'en' }),
    ]),
    sep(),
    item('view.notes', t('Notes · 笔记与页面', 'Notes & Pages'), 'Ctrl+Alt+1', { checked: state.section === 'notes' }),
    item('view.tags', t('标签与智能文件夹', 'Tags & Smart Folders'), 'Ctrl+Alt+3', { checked: state.section === 'tags' }),
    item('view.sidebarAttachments', t('附件中心', 'Attachments'), 'Ctrl+Alt+4', { checked: state.section === 'attachments' }),
    item('view.trash', t('最近删除', 'Recently Deleted'), 'Ctrl+Alt+6', { checked: state.section === 'trash' }),
  ];

  const windowMenu: MenuEntry[] = [
    action('window.minimize', t('最小化', 'Minimize'), undefined, 'minimize'),
    action('window.maximize', t('最大化', 'Maximize'), undefined, 'maximize'),
    sep(),
    item('window.floatOnTop', t('窗口置顶', 'Float on Top')),
    item('window.quickNote', t('显示快速笔记窗口', 'Show Quick Note')),
  ];

  const help: MenuEntry[] = [
    item('help.welcome', t('欢迎与交互功能导览…', 'Welcome & Interactive Tour…')),
    item('help.shortcuts', t('快捷键速查…', 'Keyboard Shortcuts…'), 'Ctrl+/'),
    sep(),
    item('help.loadShowcase', t('载入全功能示例工作区', 'Load Showcase Sample Workspace')),
    sep(),
    action('help.about', t('关于 Note', 'About Note'), undefined, 'about'),
  ];

  return [
    { id: 'file', label: t('文件', 'File'), items: file },
    { id: 'edit', label: t('编辑', 'Edit'), items: edit },
    { id: 'format', label: t('格式', 'Format'), items: format },
    { id: 'view', label: t('显示', 'View'), items: view },
    { id: 'window', label: t('窗口', 'Window'), items: windowMenu },
    { id: 'help', label: t('帮助', 'Help'), items: help },
  ];
}