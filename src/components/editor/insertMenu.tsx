import type { ReactNode } from "react";
import {
  CalendarDays, CalendarRange, Columns3, Image as ImageIcon, LayoutGrid, Link, List, ListChecks, Mic, Minus,
  Network, Paperclip, PenTool, Shapes, Sigma, Table2, Workflow,
} from "lucide-react";
import type { MenuItem } from "../common/Dropdown";
import { shortcutLabel } from "../../api";
import type { EditorCommandName } from "./types";

type Translate = (zh: string, en: string) => string;
type RunCommand = (name: EditorCommandName, value?: unknown) => void;

const icon = (node: ReactNode, tone?: string) => <span className={'ax-insert-menu-icon' + (tone ? ` ax-tint ax-tone-${tone}` : '')}>{node}</span>;

/**
 * Feishu-style insert menu shared by the shell toolbar, the note ribbon and slash-style entry points.
 * Every entry routes through the same editor command so all note hosts (Notes / Pad / Map) stay in sync.
 */
export function buildInsertItems(t: Translate, run: RunCommand): MenuItem[] {
  return [
    { id: "sec-block", section: t("基础", "Basic") },
    { id: "checklist", label: t("待办事项", "Checklist"), icon: icon(<ListChecks size={14} />, "blue"), shortcut: shortcutLabel("L", { shift: true }), onSelect: () => run("checklist") },
    { id: "table", label: t("表格", "Table"), icon: icon(<Table2 size={14} />, "green"), shortcut: shortcutLabel("T", { alt: true }), onSelect: () => run("table") },
    { id: "divider", label: t("分隔线", "Divider"), icon: icon(<Minus size={14} />, "slate"), onSelect: () => run("divider") },

    { id: "sec-base", section: t("多维表格", "Bitable") },
    { id: "database-table", label: t("表格视图", "Table view"), icon: icon(<Table2 size={14} />, "blue"), shortcut: "/table", onSelect: () => run("database", "table") },
    { id: "database-board", label: t("看板视图", "Board view"), icon: icon(<Columns3 size={14} />, "violet"), shortcut: "/board", onSelect: () => run("database", "board") },
    { id: "database-timeline", label: t("甘特图 / 时间线", "Timeline view"), icon: icon(<CalendarRange size={14} />, "orange"), shortcut: "/timeline", onSelect: () => run("database", "timeline") },
    { id: "database-gallery", label: t("画册视图", "Gallery view"), icon: icon(<LayoutGrid size={14} />, "pink"), shortcut: "/gallery", onSelect: () => run("database", "gallery") },
    { id: "database-calendar", label: t("日历视图", "Calendar view"), icon: icon(<CalendarDays size={14} />, "red"), shortcut: "/calendar", onSelect: () => run("database", "calendar") },
    { id: "database-list", label: t("列表视图", "List view"), icon: icon(<List size={14} />, "teal"), shortcut: "/list", onSelect: () => run("database", "list") },

    { id: "sec-draw", section: t("绘图", "Diagrams") },
    { id: "mindmap", label: t("思维导图", "Mind map"), icon: icon(<Network size={14} />, "orange"), shortcut: "/mindmap", onSelect: () => run("mindMap") },
    { id: "flowchart", label: t("流程图", "Flowchart"), icon: icon(<Workflow size={14} />, "teal"), shortcut: "/flow", onSelect: () => run("drawioDiagram") },
    { id: "canvas", label: t("画板", "Canvas"), icon: icon(<Shapes size={14} />, "cyan"), shortcut: "/canvas", onSelect: () => run("canvas") },
    { id: "sketch", label: t("手绘草图", "Sketch"), icon: icon(<PenTool size={14} />, "pink"), onSelect: () => run("sketch") },

    { id: "sec-media", section: t("媒体与公式", "Media & Math") },
    { id: "image", label: t("图片…", "Image…"), icon: icon(<ImageIcon size={14} />, "green"), shortcut: "/image", onSelect: () => run("image") },
    { id: "attachment", label: t("文件…", "File…"), icon: icon(<Paperclip size={14} />, "amber"), onSelect: () => run("attachment") },
    { id: "link", label: t("链接…", "Link…"), icon: icon(<Link size={14} />, "blue"), shortcut: shortcutLabel("K", { alt: true }), onSelect: () => run("link") },
    { id: "audio", label: t("语音录制", "Audio recording"), icon: icon(<Mic size={14} />, "coral"), onSelect: () => run("audio") },
    { id: "latex", label: t("LaTeX 公式", "LaTeX equation"), icon: icon(<Sigma size={14} />, "purple"), onSelect: () => run("latex") },
  ];
}