import { useEffect, useRef } from "react";
import { AudioLines, CalendarRange, CircleCheck, Code2, Columns3, Command, FileText, FolderCog, Grid2X2, Hash, Heading1, Heading2, Heading3, Heading4, Heading5, Heading6, Image as ImageIcon, LayoutGrid, Link2, List, ListChecks, ListOrdered, Minus, Network, PenLine, PlusCircle, Quote, Shapes, Sigma, SquareMinus, Table2, Workflow } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { FloatingPanel } from "./FloatingPanel";
import { useLanguage } from "../common/useLanguage";
import type { EditorCommandName } from "./types";
import type { SmartTrigger } from "./smartInput";

export interface SlashItem { key: string; label: string; labelEn: string; description: string; descriptionEn: string; command: EditorCommandName; value?: unknown; keywords: string; icon: LucideIcon }
export const SLASH_ITEMS: readonly SlashItem[] = [
  { key: "title", label: "一级标题", labelEn: "Heading 1", description: "笔记顶级大标题", descriptionEn: "Top-level note title", command: "title", keywords: "h1 大标题", icon: Heading1 },
  { key: "heading", label: "二级标题", labelEn: "Heading 2", description: "大号章节标题", descriptionEn: "Large section heading", command: "heading", keywords: "h2", icon: Heading2 },
  { key: "subheading", label: "三级标题", labelEn: "Heading 3", description: "中号小节标题", descriptionEn: "Medium subsection heading", command: "subheading", keywords: "h3 副标题", icon: Heading3 },
  { key: "heading4", label: "四级标题", labelEn: "Heading 4", description: "小号分节标题", descriptionEn: "Small subsection heading", command: "heading4", keywords: "h4", icon: Heading4 },
  { key: "heading5", label: "五级标题", labelEn: "Heading 5", description: "更小号分节标题", descriptionEn: "Minor subsection heading", command: "heading5", keywords: "h5", icon: Heading5 },
  { key: "heading6", label: "六级标题", labelEn: "Heading 6", description: "最小号分节标题", descriptionEn: "Smallest subsection heading", command: "heading6", keywords: "h6", icon: Heading6 },
  { key: "checklist", label: "清单", labelEn: "Checklist", description: "支持分类与截止日期的交互式待办清单", descriptionEn: "Interactive to-do list with categories & due dates", command: "checklist", keywords: "check", icon: ListChecks },
  { key: "todo", label: "待办 / 任务", labelEn: "Todo / Task", description: "页内原生任务，支持分类、截止日期与优先级", descriptionEn: "Native in-page task with category, due date & priority", command: "checklist", keywords: "task", icon: CircleCheck },
  { key: "bullet", label: "项目符号列表", labelEn: "Bulleted List", description: "简洁的无序项目符号列表", descriptionEn: "Simple bullet points", command: "bullet", keywords: "ul list", icon: List },
  { key: "dashed", label: "短划线列表", labelEn: "Dashed List", description: "短划线列表项", descriptionEn: "Dashed list items", command: "dashed", keywords: "dash", icon: Minus },
  { key: "numbered", label: "编号列表", labelEn: "Numbered List", description: "有序编号步骤列表", descriptionEn: "Ordered numbered steps", command: "numbered", keywords: "ol order", icon: ListOrdered },
  { key: "table", label: "表格", labelEn: "Table", description: "结构化可编辑表格", descriptionEn: "Structured editable grid", command: "table", keywords: "grid", icon: Table2 },
  { key: "sketch", label: "手绘涂鸦", labelEn: "Sketch", description: "页内手绘涂鸦画布", descriptionEn: "Inline drawing canvas", command: "sketch", keywords: "draw canvas", icon: PenLine },
  { key: "audio", label: "语音录音", labelEn: "Audio", description: "语音录制与自动转写", descriptionEn: "Voice recording & transcript", command: "audio", keywords: "voice record", icon: AudioLines },
  { key: "code", label: "代码块", labelEn: "Code Block", description: "等宽语法高亮代码块", descriptionEn: "Monostyled syntax-highlighted code", command: "monostyled", keywords: "mono", icon: Code2 },
  { key: "latex", label: "LaTeX 公式", labelEn: "LaTeX Equation", description: "独立展示数学公式块 ($$...$$)", descriptionEn: "Display math formula block ($$...$$)", command: "latex", keywords: "tex math formula", icon: Sigma },
  { key: "mindmap", label: "思维导图", labelEn: "Mind Map", description: "嵌入可实时同步的思维导图，双击可进入完整脑图编辑", descriptionEn: "Embed a live mind map; open the full editor from the preview", command: "mindMap", keywords: "mindmap map xmind 思维导图 脑图 导图", icon: Network },
  { key: "flowchart", label: "流程图", labelEn: "Flowchart", description: "嵌入实时同步的流程图（节点流图）", descriptionEn: "Embed a live synced flowchart / Node Flow diagram", command: "drawioDiagram", keywords: "drawio diagram flow flowchart pad 流程图 节点流图", icon: Workflow },
  { key: "canvas", label: "画板", labelEn: "Canvas", description: "嵌入可实时编辑的飞书画板式画布", descriptionEn: "Embed a live editable canvas board", command: "canvas", keywords: "canvas board whiteboard pad 画板 白板", icon: Shapes },
  { key: "image", label: "图片", labelEn: "Image", description: "从本地选择图片并嵌入笔记", descriptionEn: "Insert an image from your computer", command: "image", keywords: "image picture photo 图片 图像 照片", icon: ImageIcon },
  { key: "quote", label: "引用块", labelEn: "Block Quote", description: "带强调竖线的缩进引用", descriptionEn: "Indented accented quote", command: "quote", keywords: "blockquote", icon: Quote },
  { key: "divider", label: "分割线", labelEn: "Divider", description: "水平视觉分割线", descriptionEn: "Horizontal visual separator", command: "divider", keywords: "hr line", icon: SquareMinus },
  { key: "database", label: "多维表格 · 表格视图", labelEn: "Bitable · Table", description: "嵌入可切换视图的结构化多维表格", descriptionEn: "Embed a structured multi-view bitable", command: "database", value: "table", keywords: "db database table bitable 多维表格 数据库 表格", icon: Grid2X2 },
  { key: "board", label: "多维表格 · 看板视图", labelEn: "Bitable · Board", description: "嵌入任务看板视图", descriptionEn: "Embed a Kanban board view", command: "database", value: "board", keywords: "kanban board 看板", icon: Columns3 },
  { key: "timeline", label: "多维表格 · 甘特图", labelEn: "Bitable · Timeline", description: "嵌入时间线 / 甘特图视图", descriptionEn: "Embed a timeline / Gantt view", command: "database", value: "timeline", keywords: "timeline gantt 甘特图 时间线", icon: CalendarRange },
  { key: "gallery", label: "多维表格 · 画册视图", labelEn: "Bitable · Gallery", description: "嵌入卡片画册视图", descriptionEn: "Embed a gallery card view", command: "database", value: "gallery", keywords: "gallery cards 画册 画廊", icon: LayoutGrid },
  { key: "link", label: "链接", labelEn: "Link", description: "链接到笔记或网页", descriptionEn: "Link to a note or webpage", command: "link", keywords: "url wiki", icon: Link2 },
];
export function matchingSlashItems(query: string): readonly SlashItem[] {
  const needle = query.trim().toLowerCase();
  return needle ? SLASH_ITEMS.filter(item => [item.key, item.label, item.labelEn, item.description, item.descriptionEn, ...item.keywords.split(" ")].some(value => value.toLowerCase().includes(needle))) : SLASH_ITEMS;
}
export interface SmartMenuItem { id: string; title: string; subtitle?: string; shortcut?: string; badge?: string; icon?: LucideIcon; color?: string; activate: () => void }
interface SmartMenuProps { anchor: DOMRect | null; contextElement: HTMLElement; getCaret: () => DOMRect | null; kind: SmartTrigger["kind"]; query: string; items: SmartMenuItem[]; selected: number; onSelect: (index: number) => void; onClose: () => void }
export function SmartMenu({ anchor, contextElement, getCaret, kind, query, items, selected, onSelect, onClose }: SmartMenuProps) {
  const t = useLanguage();
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [query]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const host = list.current;
      const row = host?.querySelector<HTMLElement>("[data-smart-index='" + selected + "']");
      if (!host || !row) return;
      const bounds = host.getBoundingClientRect(), item = row.getBoundingClientRect();
      const adjustment = item.top < bounds.top ? item.top - bounds.top : Math.max(0, item.bottom - bounds.bottom);
      if (adjustment) host.scrollBy({ top: adjustment, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    });
    return () => cancelAnimationFrame(frame);
  }, [selected, items.length, anchor]);
  const title = kind === "note" ? t("链接到笔记", "Link to Note") : kind === "tag" ? t("标签", "Tags") : kind === "category" ? t("任务分类", "Task Category") : t("快捷命令", "Commands");
  const empty = {
    slash: t("没有匹配的命令", "No matching command"),
    category: t("输入分类名称…", "Type a category name…"),
    note: t("输入笔记标题…", "Type a note title…"),
    tag: t("输入标签名称…", "Type a tag name…"),
  }[kind];
  const HeadingIcon = { slash: Command, category: FolderCog, note: Link2, tag: Hash }[kind];
  return <FloatingPanel anchor={anchor} contextElement={contextElement} getCaret={getCaret} onClose={onClose} focus={false} label={title}
    placementOffset={5} className="ax-editor-smart-menu">
    <div className="ax-editor-menu-heading"><span><HeadingIcon size={12} />{title}</span><kbd>{kind === "slash" ? "↑↓ · ↵" : "↵"}</kbd></div>
    <div className="ax-editor-smart-rows" data-kind={kind} ref={list}>
      {items.length === 0 ? <p className="ax-editor-menu-empty">{empty}</p> : items.map((item, index) => {
        const Icon = item.icon ?? (kind === "note" ? FileText : PlusCircle);
        return <button type="button" key={item.id} role="option" aria-selected={index === selected}
          data-smart-index={index} className={"ax-editor-smart-row" + (index === selected ? " is-selected" : "")}
          onMouseDown={event => event.preventDefault()} onMouseEnter={() => onSelect(index)} onClick={item.activate}>
          {kind === "category" && item.color && <i className="ax-editor-category-dot" style={{ background: item.color }} />}
          {kind !== "tag" && <i className="ax-editor-smart-icon" style={item.color ? { color: item.color } : undefined}><Icon size={14} /></i>}
          <span className="ax-editor-smart-text">
            <strong className="ax-editor-smart-title"><span>{item.title}</span>{item.shortcut && <code>{item.shortcut}</code>}</strong>
            {item.subtitle && <small>{item.subtitle}</small>}
          </span>
          {item.badge && <small>{item.badge}</small>}
        </button>;
      })}
    </div>
  </FloatingPanel>;
}
