import { array, newId as newEditorId, paragraphText, readSegment, record, text } from '../editor/model';
import { makeBlock, normalizeBlockCodeLanguage, type BlockType, type PageBlock, type TextRun } from '../workspace/domain';

/* ------------------------------------------------------------------ */
/* Notes: document JSON -> Markdown                                    */
/* ------------------------------------------------------------------ */

function runToMarkdown(run: Record<string, unknown>): string {
  const value = text(run.text);
  if (!value) return '';
  if (run.isInlineCode) return '`' + value + '`';
  let result = value;
  if (run.isBold) result = `**${result}**`;
  if (run.isItalic) result = `*${result}*`;
  if (run.isStrikethrough) result = `~~${result}~~`;
  return result;
}

const NOTE_PREFIX: Record<string, string> = {
  title: '# ', heading: '## ', subheading: '### ', heading4: '#### ', heading5: '##### ', heading6: '###### ',
  bulletList: '- ', dashedList: '- ', blockQuote: '> ',
};

/** Serializes a Note document (rich text blocks, tables, embeds) into readable Markdown for the model. */
export function noteDocumentToMarkdown(segments: readonly unknown[]): string {
  const lines: string[] = [];
  let numbered = 0;
  for (const value of segments) {
    const segment = readSegment(value);
    const data = segment.data;
    if (segment.kind === 'richText') {
      const paragraphs = array(data.paragraphs);
      for (const raw of paragraphs) {
        const paragraph = record(raw);
        const style = text(paragraph.style, 'body');
        const runs = array(paragraph.runs).map(item => runToMarkdown(record(item))).join('');
        const value = runs || paragraphText(paragraph);
        if (style === 'numberedList') {
          numbered += 1;
          lines.push(`${numbered}. ${value}`);
          continue;
        }
        numbered = 0;
        if (style === 'checklist') lines.push(`${paragraph.isChecked ? '- [x]' : '- [ ]'} ${value}`);
        else if (style === 'monostyled') lines.push('    ' + value.split('\n').join('\n    '));
        else lines.push((NOTE_PREFIX[style] ?? '') + value);
      }
      lines.push('');
    } else if (segment.kind === 'table') {
      // Table segments store their matrix in `table.data.rows` (see `tableData` in TableBlock).
      const inner = record(data.data);
      const rows = array(inner.rows);
      const cells = rows.slice(0, 30).map(row => array(row).map(cell => {
        if (cell && typeof cell === 'object') return text(record(cell).text);
        return text(cell);
      }).join(' | '));
      if (cells.length) {
        lines.push('[表格]');
        lines.push('| ' + cells[0] + ' |');
        if (cells.length > 1) lines.push('| ' + array(rows[0]).map(() => '---').join(' | ') + ' |');
        lines.push(...cells.slice(1).map(row => '| ' + row + ' |'));
        lines.push('');
      }
    } else if (segment.kind === 'divider') {
      lines.push('---', '');
    } else if (segment.kind === 'attachment') {
      const name = text(data.name, text(data.fileName));
      lines.push(name ? `[附件：${name}]` : '[附件]');
    } else if (segment.kind === 'audio') {
      lines.push(`[音频：${text(data.name, '录音')}]`);
    } else if (segment.kind === 'sketch') {
      lines.push('[手绘草图：' + text(data.title, '未命名草图') + ']');
    } else if (segment.kind === 'bookmark') {
      lines.push(`[书签：${text(data.title)} ${text(data.url)}]`.trim());
    } else if (segment.kind === 'database') {
      lines.push('[内嵌数据库]');
    } else if (segment.kind === 'drawioDiagram') {
      lines.push('[内嵌流程图]');
    } else if (segment.kind === 'mindMap') {
      lines.push('[内嵌思维导图]');
    } else if (segment.kind === 'latex') {
      lines.push('$$' + text(data.expression, text(data.latex, text(data.source, text(data.content)))) + '$$');
    }
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* ------------------------------------------------------------------ */
/* Block pages: Markdown -> PageBlock[]                                */
/* ------------------------------------------------------------------ */

function createRun(value: string, flags: Partial<TextRun> = {}): TextRun {
  return {
    id: newEditorId(), text: value, isBold: false, isItalic: false, isUnderline: false, isStrikethrough: false,
    isInlineCode: false, fontSizeDelta: 0, ...flags,
  };
}

/** Parses inline Markdown emphasis into rich runs so **bold**, *italic*, `code` and ~~strike~~ display natively. */
export function inlineMarkdownRuns(input: string): TextRun[] {
  const source = input.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, label: string, url: string) => {
    return url && url !== label && !url.startsWith('#') ? `${label}` : label;
  });
  const runs: TextRun[] = [];
  let buffer = '';
  let bold = false;
  let italic = false;
  let strike = false;
  let code = false;
  const flush = () => {
    if (!buffer) return;
    runs.push(createRun(buffer, { isBold: bold, isItalic: italic, isStrikethrough: strike, isInlineCode: code }));
    buffer = '';
  };
  const isAlnum = (char: string | undefined) => !!char && /[A-Za-z0-9]/.test(char);
  // `_` / `__` inside words (snake_case, __init__) must stay literal instead of toggling emphasis.
  const underscoreDelimiter = (index: number, length: number) => !(isAlnum(source[index - 1]) && isAlnum(source[index + length]));
  const canOpen = (index: number, marker: string) => !!source[index + marker.length] && !/\s/.test(source[index + marker.length] ?? '');
  const findClosing = (from: number, marker: string): number => {
    let position = from;
    while (position < source.length) {
      const found = source.indexOf(marker, position);
      if (found < 0) return -1;
      const before = source[found - 1];
      if (marker[0] === '_' && !underscoreDelimiter(found, marker.length)) { position = found + marker.length; continue; }
      if (!before || /\s/.test(before)) { position = found + marker.length; continue; }
      if (marker === '*' && before === '*') { position = found + 1; continue; }
      return found;
    }
    return -1;
  };
  const toggle = (marker: string, on: boolean, index: number): boolean => {
    if (!on) {
      if (!canOpen(index, marker) || findClosing(index + marker.length, marker) < 0) return false;
    }
    flush();
    return true;
  };
  let index = 0;
  while (index < source.length) {
    const char = source[index] ?? '';
    const pair = source.slice(index, index + 2);
    if (!code) {
      if (pair === '**' || pair === '__') {
        if (pair === '__' && !bold && !underscoreDelimiter(index, 2)) { buffer += char; index += 1; continue; }
        if (toggle(pair, bold, index)) { bold = !bold; index += 2; continue; }
      }
      if (pair === '~~' && toggle(pair, strike, index)) { strike = !strike; index += 2; continue; }
      if (char === '`' && source.indexOf('`', index + 1) >= 0) { flush(); code = true; index += 1; continue; }
      if (char === '*' || char === '_') {
        const allowed = char === '*' || italic || underscoreDelimiter(index, 1);
        if (allowed && toggle(char, italic, index)) { italic = !italic; index += 1; continue; }
      }
    } else if (char === '`') {
      flush(); code = false; index += 1; continue;
    }
    buffer += char;
    index += 1;
  }
  flush();
  if (!runs.length) return source.trim() ? [createRun(source.trim())] : [];
  return runs;
}

function textBlock(type: BlockType, value: string, indentLevel = 0): PageBlock {
  const block = makeBlock(type);
  const runs = inlineMarkdownRuns(value);
  block.richRuns = runs;
  block.text = runs.map(run => run.text).join('') || value;
  block.indentLevel = Math.max(0, Math.min(6, indentLevel));
  return block;
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line) && line.includes('-');
}

function splitTableRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|')) row = row.slice(0, -1);
  return row.split('|').map(cell => cell.trim());
}

function joinSoftLines(previous: string, next: string): string {
  if (!previous) return next;
  const left = previous[previous.length - 1] ?? '';
  const right = next[0] ?? '';
  const asciiWord = /[A-Za-z0-9,.;:!?)]/.test(left) && /[A-Za-z0-9("']/.test(right);
  return previous + (asciiWord ? ' ' : '') + next;
}

/** Converts Markdown (the format the model returns) into native block-page blocks. */
export function markdownToPageBlocks(markdown: string): PageBlock[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const blocks: PageBlock[] = [];
  let paragraph = '';
  const flushParagraph = () => {
    if (paragraph.trim()) blocks.push(textBlock('paragraph', paragraph.trim()));
    paragraph = '';
  };
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? '';
    const trimmed = line.trim();
    if (!trimmed) { flushParagraph(); index += 1; continue; }
    const fence = /^(`{3,}|~{3,})\s*([\w+#.-]*)/.exec(trimmed);
    if (fence) {
      flushParagraph();
      const marker = fence[1] ?? '```';
      const language = normalizeBlockCodeLanguage(fence[2]);
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !(lines[index] ?? '').trim().startsWith(marker)) {
        code.push(lines[index] ?? '');
        index += 1;
      }
      index += 1;
      const block = makeBlock('codeBlock', code.join('\n'));
      block.codeLanguage = language;
      block.wrapCode = true;
      blocks.push(block);
      continue;
    }
    if (blocks.length && (trimmed === '---' || trimmed === '***' || trimmed === '___') && !paragraph) {
      blocks.push(makeBlock('divider'));
      index += 1;
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(trimmed);
    if (heading) {
      flushParagraph();
      const level = Math.min(6, (heading[1] ?? '#').length);
      blocks.push(textBlock(`heading${level}` as BlockType, (heading[2] ?? '').replace(/\s+#+\s*$/, '')));
      index += 1;
      continue;
    }
    // Markdown table: a header row followed by a separator row.
    if (trimmed.includes('|') && index + 1 < lines.length && isTableSeparator(lines[index + 1] ?? '')) {
      flushParagraph();
      const rows: string[][] = [splitTableRow(trimmed)];
      index += 2;
      while (index < lines.length && (lines[index] ?? '').trim().includes('|')) {
        rows.push(splitTableRow(lines[index] ?? ''));
        index += 1;
      }
      const width = Math.max(...rows.map(row => row.length), 1);
      const normalized = rows.map(row => Array.from({ length: width }, (_, column) => row[column] ?? ''));
      const block = makeBlock('simpleTable');
      block.metadata = { ...block.metadata, tableRowsJSON: JSON.stringify(normalized), tableHasHeaderRow: '1' };
      blocks.push(block);
      continue;
    }
    if (/^>\s?/.test(trimmed)) {
      flushParagraph();
      const quote: string[] = [];
      while (index < lines.length && /^>\s?/.test((lines[index] ?? '').trim())) {
        quote.push((lines[index] ?? '').trim().replace(/^>\s?/, ''));
        index += 1;
      }
      blocks.push(textBlock('quote', quote.join('\n')));
      continue;
    }
    const task = /^([ \t]*)[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(line);
    if (task) {
      flushParagraph();
      const block = textBlock('todo', task[3] ?? '', Math.floor((task[1] ?? '').length / 2));
      block.isChecked = (task[2] ?? '').toLowerCase() === 'x';
      blocks.push(block);
      index += 1;
      continue;
    }
    const bullet = /^([ \t]*)[-*+]\s+(.*)$/.exec(line);
    if (bullet) {
      flushParagraph();
      blocks.push(textBlock('bulletList', bullet[2] ?? '', Math.floor((bullet[1] ?? '').length / 2)));
      index += 1;
      continue;
    }
    const ordered = /^([ \t]*)\d+[.)]\s+(.*)$/.exec(line);
    if (ordered) {
      flushParagraph();
      blocks.push(textBlock('numberedList', ordered[2] ?? '', Math.floor((ordered[1] ?? '').length / 2)));
      index += 1;
      continue;
    }
    paragraph = joinSoftLines(paragraph, trimmed);
    index += 1;
  }
  flushParagraph();
  if (!blocks.length) blocks.push(makeBlock('paragraph', ''));
  return blocks;
}

/** Plain-text blocks for simple documents (used when a foreign document type only supports appending text). */
export function markdownToParagraphBlocks(markdown: string): PageBlock[] {
  return markdownToPageBlocks(markdown).map(block => (block.type === 'simpleTable' ? makeBlock('paragraph', '') : block));
}

/* ------------------------------------------------------------------ */
/* Block pages: PageBlock[] -> Markdown                                */
/* ------------------------------------------------------------------ */

const PAGE_BLOCK_PREFIX: Partial<Record<BlockType, string>> = {
  heading1: '# ', heading2: '## ', heading3: '### ', heading4: '#### ', heading5: '##### ', heading6: '###### ',
  bulletList: '- ', numberedList: '1. ', quote: '> ', todo: '- [ ] ',
};

/** Serializes block-page blocks (recursively) into Markdown for the model. */
export function pageBlocksToMarkdown(blocks: readonly PageBlock[], indentLevel = 0): string {
  const lines: string[] = [];
  const pad = '  '.repeat(Math.min(3, indentLevel));
  for (const block of blocks) {
    const body = block.text || block.richRuns.map(run => run.text).join('');
    if (block.type === 'divider') { lines.push('---'); continue; }
    if (block.type === 'codeBlock') {
      lines.push('```' + (block.codeLanguage || 'text'));
      lines.push(body);
      lines.push('```');
      continue;
    }
    if (block.type === 'simpleTable') {
      try {
        const rows = JSON.parse(block.metadata.tableRowsJSON || '[]') as unknown;
        if (Array.isArray(rows) && rows.length) {
          const matrix = rows.map(row => Array.isArray(row) ? row.map(cell => String(cell ?? '')) : []);
          lines.push('| ' + matrix[0].join(' | ') + ' |');
          lines.push('| ' + matrix[0].map(() => '---').join(' | ') + ' |');
          for (const row of matrix.slice(1)) lines.push('| ' + row.join(' | ') + ' |');
          continue;
        }
      } catch { /* fall through to text */ }
    }
    if (block.children.length && (block.type === 'toggle' || block.type === 'callout')) {
      lines.push(`${pad}- ${body}`);
      const nested = pageBlocksToMarkdown(block.children, indentLevel + 1);
      if (nested) lines.push(nested);
      continue;
    }
    if (block.type === 'toggle' || block.type === 'callout') {
      lines.push('- ' + body);
    } else if (block.type === 'columnList') {
      for (const column of block.columns) {
        const nested = pageBlocksToMarkdown(column.blocks, indentLevel + 1);
        if (nested) lines.push(nested);
      }
    } else if (block.type === 'subpageLink' || block.type === 'syncedBlock' || block.type === 'inlineDatabase' || block.type === 'mindMapEmbed' || block.type === 'flowchartEmbed' || block.type === 'canvasEmbed' || block.type === 'image' || block.type === 'bookmark' || block.type === 'tableOfContents') {
      lines.push(`[${block.type}${body ? '：' + body : ''}]`);
    } else {
      const prefix = block.type === 'todo' ? (block.isChecked ? '- [x] ' : '- [ ] ') : (PAGE_BLOCK_PREFIX[block.type] ?? '');
      lines.push((indentLevel > 0 ? pad : '') + prefix + body);
    }
    if (block.children.length && block.type !== 'toggle' && block.type !== 'callout') {
      const nested = pageBlocksToMarkdown(block.children, indentLevel + 1);
      if (nested) lines.push(nested);
    }
  }
  return lines.join('\n');
}

/* ------------------------------------------------------------------ */
/* Markdown helpers shared with other doc types                        */
/* ------------------------------------------------------------------ */

export function stripMarkdownFence(source: string): string {
  const trimmed = source.trim();
  const fenced = /^(`{3,}|~{3,})[^\n]*\n([\s\S]*?)\n\1\s*$/.exec(trimmed);
  return fenced && fenced[2] !== undefined ? fenced[2].trim() : trimmed;
}

/** Extracts the first Markdown pipe table as rows (used for database record insertion). */
export function extractMarkdownTableRows(markdown: string): string[][] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  for (let index = 0; index < lines.length - 1; index += 1) {
    const header = lines[index] ?? '';
    if (!header.includes('|') || !isTableSeparator(lines[index + 1] ?? '')) continue;
    const rows: string[][] = [splitTableRow(header)];
    let cursor = index + 2;
    while (cursor < lines.length && (lines[cursor] ?? '').trim().includes('|')) {
      rows.push(splitTableRow(lines[cursor] ?? ''));
      cursor += 1;
    }
    return rows.filter(row => row.some(cell => cell.length > 0));
  }
  return [];
}