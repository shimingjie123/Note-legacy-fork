import type { AiChatMessage } from '../../api/ai';
import type { AiApplyMode, AiDocContext, AiDocumentAdapter, AiQuickAction } from './aiContext';

export const CONTEXT_CHAR_LIMIT = 14000;

/** Keeps the beginning and end of very long documents so both context and conclusions survive. */
export function trimContext(text: string, limit = CONTEXT_CHAR_LIMIT): string {
  const value = text.trim();
  if (value.length <= limit) return value;
  const headLength = Math.floor(limit * 0.68);
  const tailLength = Math.max(0, limit - headLength - 24);
  return value.slice(0, headLength) + '\n…（中间内容已省略）…\n' + value.slice(value.length - tailLength);
}

const CHAT_SYSTEM = [
  '你是 Note 笔记软件内置的 AI 助手，帮助用户整理、修改、补充、理解当前正在编辑的文档。',
  '回答使用简洁清晰的 Markdown。',
  '当用户要求改写、整理、续写或生成可直接放进文档的内容时，直接给出最终可用的正文；需要解释时再简要说明。',
  '当上下文提供了当前文档时，请优先基于它作答，不要编造文档中不存在的事实。',
].join('\n');

const FORMAT_SYSTEM = [
  '你是专业的文档排版助手。用户会粘贴一段格式混乱的文字（可能来自网页、微信、PDF、扫描件或 OCR）。请把它整理成结构清晰、层次分明的 Markdown：',
  '- 合并被错误断开的句子和段落，删除多余空行、页眉页脚、乱码和无意义的换行；',
  '- 按内容语义添加合适的标题层级（#、##、###）、列表、引用、表格、加粗和代码块；',
  '- 修正明显的标点符号与中英文间距问题；',
  '- 严格保留原文的事实、数字、专有名词、链接和代码，不得增删或编造内容；',
  '只输出整理后的 Markdown 正文，不要任何解释说明，不要用代码围栏包裹整篇结果。',
].join('\n');

const CONTINUE_SYSTEM = '你是写作助手。请紧接用户提供的内容自然续写下去：保持原有的语气、视角和格式；只输出新增的续写部分，不要重复已有内容，不要写总结或解释。';

const EXPAND_SYSTEM = '你是写作助手。请在不改变原意和结构的前提下，对用户提供的内容进行扩写：补充细节、例子或解释，使表达更完整充实；保持原有格式，只输出扩写后的完整内容，不要解释。';

const SHORTEN_SYSTEM = '你是编辑助手。请对用户提供的内容进行精简：保留关键信息、数字和结论，删除冗余表达；保持原有格式，只输出精简后的完整内容，不要解释。';

export interface QuickActionSpec {
  titleZh: string;
  titleEn: string;
  system: string;
  instruction: string;
  /** Preferred write-back mode when the document supports it; the dock still shows every supported mode. */
  prefer: AiApplyMode;
}

export const QUICK_ACTIONS: Record<AiQuickAction, QuickActionSpec> = {
  format: {
    titleZh: '整理格式',
    titleEn: 'Clean Up Formatting',
    system: FORMAT_SYSTEM,
    instruction: '请整理下面内容的格式：',
    prefer: 'replace',
  },
  continue: {
    titleZh: '续写',
    titleEn: 'Continue Writing',
    system: CONTINUE_SYSTEM,
    instruction: '请紧接下面内容的末尾继续写下去：',
    prefer: 'insert',
  },
  expand: {
    titleZh: '扩写',
    titleEn: 'Expand',
    system: EXPAND_SYSTEM,
    instruction: '请扩写下面内容：',
    prefer: 'replace',
  },
  shorten: {
    titleZh: '精简',
    titleEn: 'Shorten',
    system: SHORTEN_SYSTEM,
    instruction: '请精简下面内容：',
    prefer: 'replace',
  },
};

/** Chooses the quick actions that make sense for a document type. */
export function quickActionsForKind(kind: string): AiQuickAction[] {
  if (kind === 'note' || kind === 'blockPage') return ['format', 'continue', 'expand', 'shorten'];
  if (kind === 'mindmap') return ['expand', 'shorten', 'format'];
  if (kind === 'studio' || kind === 'pad' || kind === 'database' || kind === 'topology') return [];
  return ['format', 'continue', 'expand', 'shorten'];
}

export function contextBlock(adapter: Pick<AiDocumentAdapter, 'kindLabel' | 'title'>, context: AiDocContext, includeSelection = true): string {
  const parts: string[] = [`当前文档：${adapter.kindLabel}《${adapter.title || '未命名'}》`];
  const document = trimContext(context.text);
  if (document) parts.push('<document>\n' + document + '\n</document>');
  const selection = includeSelection ? (context.selection ?? '').trim() : '';
  if (selection) parts.push('用户在编辑器中选中的内容：\n<selection>\n' + trimContext(selection, 6000) + '\n</selection>');
  return parts.join('\n\n');
}

export function buildQuickActionMessages(
  action: AiQuickAction,
  adapter: Pick<AiDocumentAdapter, 'kind' | 'kindLabel' | 'title'>,
  context: AiDocContext,
): { messages: AiChatMessage[]; target: string; usedSelection: boolean; display: string } {
  const spec = QUICK_ACTIONS[action];
  const selection = (context.selection ?? '').trim();
  const usedSelection = selection.length > 0 && action !== 'continue';
  let target: string;
  if (action === 'continue') {
    // Continue from the end of the selection when present, otherwise the end of the document.
    target = trimContext(selection || context.text, 8000);
  } else {
    target = trimContext(usedSelection ? selection : context.text, CONTEXT_CHAR_LIMIT);
  }
  const scope = action === 'continue'
    ? (selection ? '选中内容' : '当前文档末尾')
    : (usedSelection ? '选中内容' : `当前${adapter.kindLabel}`);
  const display = `${spec.titleZh} · ${scope}（${target.length} 字）`;
  const messages: AiChatMessage[] = [
    { role: 'system', content: spec.system },
    { role: 'user', content: `${spec.instruction}\n\n${target}` },
  ];
  return { messages, target, usedSelection, display };
}

export function buildChatMessages(
  history: readonly { role: 'user' | 'assistant'; content: string }[],
  adapter: Pick<AiDocumentAdapter, 'kind' | 'kindLabel' | 'title'> | null,
  context: AiDocContext | null,
  includeContext: boolean,
): AiChatMessage[] {
  let system = CHAT_SYSTEM;
  if (adapter && includeContext) {
    const block = context ? contextBlock(adapter, context) : '';
    if (block) system += '\n\n' + block;
  } else if (adapter) {
    system += `\n\n用户当前正在编辑：${adapter.kindLabel}《${adapter.title || '未命名'}》（本轮未附带正文，用户可能稍后自行粘贴内容）。`;
  }
  const messages: AiChatMessage[] = [{ role: 'system', content: system }];
  for (const message of history) messages.push({ role: message.role, content: message.content });
  return messages;
}

export interface ChatChip {
  labelZh: string;
  labelEn: string;
  prompt: string;
}

/** Starter prompts shown above the composer, tailored to the active document type. */
export function chatChipsFor(kind: string): ChatChip[] {
  switch (kind) {
    case 'note':
    case 'blockPage':
      return [
        { labelZh: '总结要点', labelEn: 'Summarize', prompt: '请用 5 条以内的要点总结这篇文档的核心内容。' },
        { labelZh: '整理结构', labelEn: 'Restructure', prompt: '请检查这篇文档的结构，给出更清晰的标题层级和大纲建议；如果可以直接改进，请输出整理后的完整 Markdown。' },
        { labelZh: '补充缺失', labelEn: 'Fill Gaps', prompt: '请指出这篇文档还缺少哪些关键信息，并直接补充缺失的内容（Markdown）。' },
        { labelZh: '翻译成英文', labelEn: 'Translate', prompt: '请把这篇文档的内容翻译成英文，保留 Markdown 结构。' },
      ];
    case 'studio':
      return [
        { labelZh: '解释内容', labelEn: 'Explain', prompt: '请解释当前页面源码/内容的含义和结构。' },
        { labelZh: '检查问题', labelEn: 'Review', prompt: '请检查当前页面内容是否存在错误、语法问题或可以改进的地方，并给出修改后的完整版本。' },
        { labelZh: '补充注释', labelEn: 'Add Comments', prompt: '请在不改变功能的前提下，为当前内容补充清晰的中文注释或说明，并输出完整版本。' },
        { labelZh: '美化排版', labelEn: 'Polish Layout', prompt: '请优化当前内容的排版与视觉结构，保持原有技术含义不变，输出完整版本。' },
      ];
    case 'pad':
      return [
        { labelZh: '解释这张图', labelEn: 'Explain Diagram', prompt: '请说明这张图的整体结构、节点关系和表达的含义。' },
        { labelZh: '优化布局', labelEn: 'Improve Layout', prompt: '请检查这张图的布局与连线，给出并直接输出改进后的完整 DSL 代码。' },
        { labelZh: '补充步骤', labelEn: 'Add Steps', prompt: '请找出图中缺失的步骤或节点，并直接输出补充后的完整 DSL 代码。' },
      ];
    case 'mindmap':
      return [
        { labelZh: '扩展分支', labelEn: 'Expand Branches', prompt: '请为当前脑图补充更细的子主题，直接输出完整的新 Markdown 大纲（每级用 - 缩进）。' },
        { labelZh: '重组层级', labelEn: 'Reorganize', prompt: '请把当前脑图整理成更清晰的层级结构，直接输出完整的 Markdown 大纲。' },
        { labelZh: '生成讲解', labelEn: 'Explain', prompt: '请根据这个脑图大纲，写一段连贯的讲解。' },
      ];
    case 'database':
      return [
        { labelZh: '总结表格', labelEn: 'Summarize Table', prompt: '请总结这张数据表的内容和关键发现。' },
        { labelZh: '生成新记录', labelEn: 'Draft Rows', prompt: '请根据现有数据，按相同的列结构生成 3 条新的示例记录，用 Markdown 表格输出。' },
      ];
    case 'topology':
      return [
        { labelZh: '解释图谱', labelEn: 'Explain Graph', prompt: '请说明这张知识图谱的节点类型与主要关系。' },
      ];
    default:
      return [
        { labelZh: '总结当前内容', labelEn: 'Summarize', prompt: '请总结我当前看到的内容。' },
      ];
  }
}