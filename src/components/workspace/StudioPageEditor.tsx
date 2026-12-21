import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactElement } from 'react';
import DOMPurify from 'dompurify';
import katex from 'katex';
import { invoke, isTauri } from '@tauri-apps/api/core';
import {
  Braces, Check, ChevronLeft, ChevronRight, Code2, Columns2, Copy, Download,
  Eye, FileCode, Grid2X2, Laptop, Maximize2, Minimize2, Minus, MoreHorizontal,
  PenTool, Plus, Presentation, RefreshCw, Sigma, Smartphone, Tablet, Trash2, WrapText,
} from 'lucide-react';
import { registerWorkspaceFlush } from '../../store/transitions';
import { useWorkspaceStore } from '../../store';
import { useAiDocument } from '../ai/aiContext';
import { stripMarkdownFence } from '../ai/aiSerialize';
import type { AiApplyMode } from '../ai/aiContext';
import { writeClipboardText } from '../common/clipboard';
import { ResizableSplitPane } from '../common/ResizableSplitPane';
import {
  downloadTextFile, exportSvgMarkupToPng, handleCodeTextareaKeyDown, parseSvgIntrinsicSize, useWheelZoom,
} from '../common/studioUtils';
import { workspaceApi } from './api';
import type { BlockPage } from './domain';
import { PageBreadcrumbs, SubpageIndex, usePageRelations } from './PageNavigation';
import type { PageNavigationProps } from './PageNavigation';
import { beginDirtyDraft, discardEntityWrite, endDirtyDraft, retryEntityWrites } from './persistence';
import {
  extractStudioSource, getStudioPageSpec, starterStudioSource, withStudioSource,
} from './studioPageCatalog';
import type { StudioPageKind } from './studioPageCatalog';
import { MenuRow, Modal, Popover, errorText, t } from './ui';
import './studioPage.css';

type ViewMode = 'split' | 'code' | 'preview';
type HtmlViewport = 'full' | 'tablet' | 'mobile';
type SvgBg = 'grid' | 'light' | 'dark';

export interface StudioPageEditorProps {
  page: BlockPage;
  kind: StudioPageKind;
  navigation?: PageNavigationProps;
  onSaved: (page: BlockPage) => void;
  onDelete: (discardCurrentDraft?: boolean) => Promise<void>;
  onDuplicate: () => void;
  onNotice?: (message: string) => void;
  onError?: (error: unknown) => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const INLINE_ESCAPE = /\\([\\`*_{}\[\]()#+\-.!~>|$=])/g;
const SAFE_URL_SCHEMES = new Set(['http:', 'https:', 'mailto:', 'tel:']);

function safeHref(raw: string): string | null {
  const value = raw.trim().replace(/^<|>$/g, '');
  if (!value) return null;
  try {
    const url = new URL(value);
    return SAFE_URL_SCHEMES.has(url.protocol.toLowerCase()) ? value : null;
  } catch {
    return null;
  }
}

function renderKatex(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex.trim(), {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
      maxExpand: 1000,
    });
  } catch {
    return `<code class="ax-studio-math-error">${escapeHtml(tex)}</code>`;
  }
}

/**
 * Renders one line of inline Markdown to sanitized-friendly HTML.
 * Code spans and KaTeX run first and are stashed behind placeholders so their
 * content is never touched by HTML escaping or emphasis rules. Links/images are
 * rendered recursively, then bold / italic / strike / highlight, then escapes.
 */
function renderInlineMarkdown(line: string, depth = 0): string {
  if (depth > 4) return escapeHtml(line);
  const tokens: string[] = [];
  const stash = (html: string) => {
    const id = tokens.length;
    tokens.push(html);
    return `\u0000T${id}\u0000`;
  };

  let s = line;
  // Inline code spans (one or more backticks, content up to the matching run).
  s = s.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (_, _fence: string, body: string) => stash(`<code>${escapeHtml(body.trim())}</code>`));
  // Inline math: \( ... \) and $ ... $ (escaped \$ is left as a literal dollar).
  s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_, tex: string) => stash(renderKatex(tex, false)));
  s = s.replace(/(?<!\\)\$([^$\n]+?)(?<!\\)\$/g, (_, tex: string) => stash(renderKatex(tex, false)));
  // Images and links (recursive label so **bold** inside link text still works).
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (all, alt: string, url: string) => {
    const href = safeHref(url);
    if (!href || !/^https?:/i.test(href)) return all;
    return stash(`<img class="ax-studio-image" src="${escapeHtml(href)}" alt="${escapeHtml(alt)}" loading="lazy" />`);
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (all, label: string, url: string) => {
    const href = safeHref(url);
    if (!href) return all;
    return stash(`<a href="${escapeHtml(href)}" target="_blank" rel="noreferrer">${renderInlineMarkdown(label, depth + 1)}</a>`);
  });
  // A small safe subset of raw inline HTML that authors commonly type by hand
  // (e.g. H<sub>2</sub>O, x<sup>2</sup>, <u>underline</u>). Everything else stays escaped.
  s = s.replace(/<(sup|sub|u|mark|kbd|strong|em|del|s)>([^<]*?)<\/\1>/gi, (_, tag: string, inner: string) => {
    const name = tag.toLowerCase();
    return stash(`<${name}>${renderInlineMarkdown(inner, depth + 1)}</${name}>`);
  });
  s = s.replace(/<br\s*\/?>/gi, () => stash('<br />'));
  // Backslash escapes become literal characters before emphasis parsing.
  s = escapeHtml(s);
  s = s.replace(INLINE_ESCAPE, (_, ch: string) => stash(ch));

  s = s.replace(/\*\*\*([^*\n]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  s = s.replace(/\b___([^_\n]+)___\b/g, '<strong><em>$1</em></strong>');
  s = s.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^\w])__([^_\n]+?)__(?=[^\w]|$)/g, '$1<strong>$2</strong>');
  s = s.replace(/~~([^~\n]+?)~~/g, '<del>$1</del>');
  s = s.replace(/==([^=\n]+?)==/g, '<mark class="ax-studio-mark">$1</mark>');
  s = s.replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^\w_])_([^_\n]+?)_(?=[^\w_]|$)/g, '$1<em>$2</em>');

  s = s.replace(/\u0000T(\d+)\u0000/g, (_, index: string) => tokens[Number(index)] ?? '');
  return s;
}

function parseTableRow(row: string): string[] {
  let value = row.trim();
  if (value.startsWith('|')) value = value.slice(1);
  if (value.endsWith('|') && !value.endsWith('\\|')) value = value.slice(0, -1);
  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (ch === '\\' && value[i + 1] === '|') { current += '|'; i += 1; continue; }
    if (ch === '`') {
      // Keep pipes inside inline code in the same cell.
      const close = value.indexOf('`', i + 1);
      if (close > i) { current += value.slice(i, close + 1); i = close; continue; }
    }
    if (ch === '|') { cells.push(current.trim()); current = ''; continue; }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function isTableSeparator(line: string | undefined): boolean {
  if (line === undefined) return false;
  const cells = parseTableRow(line);
  return cells.length > 0 && cells.every(cell => /^:?-{1,}:?$/.test(cell.trim()));
}

function tableAlign(cell: string): 'left' | 'center' | 'right' | null {
  const value = cell.trim();
  const starts = value.startsWith(':');
  const ends = value.endsWith(':');
  if (starts && ends) return 'center';
  if (ends) return 'right';
  if (starts) return 'left';
  return null;
}

function alignClass(align: 'left' | 'center' | 'right' | null): string {
  return align === 'center' ? ' class="is-center"' : align === 'right' ? ' class="is-right"' : '';
}

function isHrLine(line: string): boolean {
  return /^(\*{3,}|-{3,}|_{3,})\s*$/.test(line.trim());
}

export function renderMarkdownToHtml(source: string): string {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;
  const isTableStart = (index: number) => lines[index]?.includes('|') === true && isTableSeparator(lines[index + 1]);
  const startsBlock = (index: number) => {
    const line = lines[index];
    if (line === undefined) return false;
    const trimmed = line.trim();
    return !trimmed
      || trimmed.startsWith('$$') || trimmed.startsWith('\\[')
      || /^`{3,}/.test(line) || /^#{1,6}\s+/.test(line)
      || trimmed.startsWith('>') || /^\s*[-*+]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)
      || isHrLine(line) || isTableStart(index);
  };

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    // Display math: $$ ... $$ or \[ ... \]
    const trimmed = line.trim();
    if (trimmed.startsWith('$$') || trimmed.startsWith('\\[')) {
      const opener = trimmed.startsWith('$$') ? '$$' : '\\[';
      const closer = opener === '$$' ? '$$' : '\\]';
      const rest = trimmed.slice(opener.length);
      if (rest.endsWith(closer) && rest.length > closer.length) {
        out.push(`<div class="ax-studio-math-block">${renderKatex(rest.slice(0, -closer.length), true)}</div>`);
        i += 1;
        continue;
      }
      const buf: string[] = [];
      if (rest) buf.push(rest);
      i += 1;
      while (i < lines.length && !lines[i].trim().endsWith(closer)) {
        buf.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) {
        const tail = lines[i].trim().slice(0, -closer.length);
        if (tail) buf.push(tail);
        i += 1;
      }
      out.push(`<div class="ax-studio-math-block">${renderKatex(buf.join('\n'), true)}</div>`);
      continue;
    }
    // Fenced code block (supports any language info string like c++, c#, ts title="x", or 3+ backticks)
    const fenceMatch = line.match(/^(\s*)(`{3,})(.*)$/);
    if (fenceMatch) {
      const fence = fenceMatch[2];
      const info = (fenceMatch[3] || '').trim();
      const lang = info.split(/\s+/)[0] || '';
      const buf: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) {
        buf.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      out.push(`<pre><code class="language-${escapeHtml(lang)}">${escapeHtml(buf.join('\n'))}</code></pre>`);
      continue;
    }
    // Headings (h1..h6)
    const headingMatch = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      out.push(`<h${level}>${renderInlineMarkdown(headingMatch[2])}</h${level}>`);
      i += 1;
      continue;
    }
    // Horizontal rule
    if (isHrLine(line)) {
      out.push('<hr />');
      i += 1;
      continue;
    }
    // Blockquote / GFM callout ([!NOTE], [!TIP], [!IMPORTANT], [!WARNING], [!CAUTION])
    if (trimmed.startsWith('>')) {
      const buf: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        buf.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      const firstMatch = buf[0]?.trim().match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i);
      if (firstMatch) {
        const calloutType = firstMatch[1].toLowerCase();
        const defaultLabels: Record<string, string> = {
          note: t('注意', 'Note'), tip: t('提示', 'Tip'), important: t('重要', 'Important'),
          warning: t('警告', 'Warning'), caution: t('小心', 'Caution'),
        };
        const label = firstMatch[2]?.trim() || defaultLabels[calloutType];
        // Keep text written on the marker line itself (e.g. "> [!TIP] 内容") instead of dropping it.
        const bodyLines = [...(firstMatch[2]?.trim() ? [firstMatch[2].trim()] : []), ...buf.slice(1)];
        const body = bodyLines.map(renderInlineMarkdown).join('<br />');
        out.push(`<blockquote class="ax-studio-callout is-${calloutType}"><div class="ax-studio-callout-title">${escapeHtml(label)}</div><div>${body}</div></blockquote>`);
      } else {
        out.push(`<blockquote>${buf.map(renderInlineMarkdown).join('<br />')}</blockquote>`);
      }
      continue;
    }
    // GFM Table
    if (isTableStart(i)) {
      const headers = parseTableRow(line);
      const separators = parseTableRow(lines[i + 1]);
      const aligns = headers.map((_, idx) => tableAlign(separators[idx] ?? ''));
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        bodyRows.push(parseTableRow(lines[i]));
        i += 1;
      }
      const headHtml = headers.map((cell, idx) => `<th${alignClass(aligns[idx])}>${renderInlineMarkdown(cell)}</th>`).join('');
      const bodyHtml = bodyRows.map(row => `<tr>${headers.map((_, idx) => `<td${alignClass(aligns[idx])}>${renderInlineMarkdown(row[idx] ?? '')}</td>`).join('')}</tr>`).join('');
      out.push(`<div class="ax-studio-table-wrap"><table><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`);
      continue;
    }
    // Unordered / task list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const raw = lines[i].replace(/^\s*[-*+]\s+/, '');
        const task = raw.match(/^\[(x|X| )\]\s*(.*)$/);
        if (task) {
          const checked = task[1].toLowerCase() === 'x';
          items.push(`<li class="ax-studio-task-item"><span class="ax-studio-task-box${checked ? ' is-checked' : ''}" aria-hidden="true"></span><span>${renderInlineMarkdown(task[2])}</span></li>`);
        } else {
          items.push(`<li>${renderInlineMarkdown(raw)}</li>`);
        }
        i += 1;
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }
    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const startMatch = line.match(/^\s*(\d+)\./);
      const start = startMatch ? Number(startMatch[1]) : 1;
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${renderInlineMarkdown(lines[i].replace(/^\s*\d+\.\s+/, ''))}</li>`);
        i += 1;
      }
      out.push(`<ol${start > 1 ? ` start="${start}"` : ''}>${items.join('')}</ol>`);
      continue;
    }
    // Paragraph (always consume at least one line to guarantee loop termination)
    const para: string[] = [lines[i]];
    i += 1;
    while (i < lines.length && !startsBlock(i)) {
      para.push(lines[i]);
      i += 1;
    }
    out.push(`<p>${para.map(part => renderInlineMarkdown(part)).join('<br />')}</p>`);
  }

  return DOMPurify.sanitize(out.join('\n'), { ADD_ATTR: ['target', 'rel'] });
}

function renderLatexPaperToHtml(source: string): string {
  const blocks: string[] = [];
  let text = source.replace(/\r\n/g, '\n');

  // Extract theorem/proof/lemma environments into clean cards
  const envLabels: Record<string, [string, string]> = {
    theorem: ['定理', 'Theorem'], lemma: ['引理', 'Lemma'], proposition: ['命题', 'Proposition'],
    corollary: ['推论', 'Corollary'], definition: ['定义', 'Definition'], proof: ['证明', 'Proof'],
  };
  text = text.replace(
    /\\begin\{(theorem|lemma|proposition|corollary|definition|proof)\}([\s\S]*?)\\end\{\1\}/g,
    (_, env: string, body: string) => {
      const pair = envLabels[env] ?? [env, env];
      const inner = renderLatexFragment(body.trim());
      const token = `\u0000ENV${blocks.length}\u0000`;
      blocks.push(`<div class="ax-studio-latex-theorem is-${env}"><div class="ax-studio-latex-theorem-title">${escapeHtml(t(pair[0], pair[1]))}</div>${inner}</div>`);
      return `\n\n${token}\n\n`;
    },
  );

  const html = renderLatexFragment(text).replace(/\u0000ENV(\d+)\u0000/g, (_, idx: string) => blocks[Number(idx)] ?? '');
  return DOMPurify.sanitize(html);
}

function renderLatexFragment(raw: string): string {
  const tokens: string[] = [];
  const stash = (html: string) => {
    const id = tokens.length;
    tokens.push(html);
    return `\u0000TOK${id}\u0000`;
  };

  let s = raw;
  // Display equations: $$...$$, \[...\], \begin{equation|align|gather}...\end{...}
  s = s.replace(/\$\$([\s\S]*?)\$\$/g, (_, tex: string) => stash(`<div class="ax-studio-math-block">${renderKatex(tex, true)}</div>`));
  s = s.replace(/\\\[([\s\S]*?)\\\]/g, (_, tex: string) => stash(`<div class="ax-studio-math-block">${renderKatex(tex, true)}</div>`));
  s = s.replace(/\\begin\{(equation\*?|align\*?|gather\*?)\}([\s\S]*?)\\end\{\1\}/g, (_, env: string, tex: string) => {
    const wrapped = env.startsWith('align') ? `\\begin{aligned}${tex}\\end{aligned}` : tex;
    return stash(`<div class="ax-studio-math-block">${renderKatex(wrapped, true)}</div>`);
  });
  // Inline math: $...$ and \(...\)
  s = s.replace(/\\\(([\s\S]*?)\\\)/g, (_, tex: string) => stash(renderKatex(tex, false)));
  s = s.replace(/\$([^$\n]+?)\$/g, (_, tex: string) => stash(renderKatex(tex, false)));

  // Structural LaTeX macros
  s = s.replace(/\\section\*?\{([^}]+)\}/g, (_, title: string) => `\n\n${stash(`<h1>${escapeHtml(title)}</h1>`)}\n\n`);
  s = s.replace(/\\subsection\*?\{([^}]+)\}/g, (_, title: string) => `\n\n${stash(`<h2>${escapeHtml(title)}</h2>`)}\n\n`);
  s = s.replace(/\\subsubsection\*?\{([^}]+)\}/g, (_, title: string) => `\n\n${stash(`<h3>${escapeHtml(title)}</h3>`)}\n\n`);

  const paragraphs = s.split(/\n{2,}/).map(part => part.trim()).filter(Boolean);
  const rendered = paragraphs.map(part => {
    if (/^\u0000TOK\d+\u0000$/.test(part)) return part;
    let p = escapeHtml(part);
    p = p.replace(/\\textbf\{([^}]+)\}/g, '<strong>$1</strong>');
    p = p.replace(/\\textit\{([^}]+)\}/g, '<em>$1</em>');
    p = p.replace(/\\emph\{([^}]+)\}/g, '<em>$1</em>');
    p = p.replace(/\\texttt\{([^}]+)\}/g, '<code>$1</code>');
    p = p.replace(/\n/g, '<br />');
    return `<p>${p}</p>`;
  });

  return rendered.join('\n').replace(/\u0000TOK(\d+)\u0000/g, (_, idx: string) => tokens[Number(idx)] ?? '');
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      if (row.some(c => c.trim().length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some(c => c.trim().length > 0)) rows.push(row);
  return rows;
}

function JsonTreeNode({ name, value, depth }: { name?: string; value: unknown; depth: number }) {
  const [open, setOpen] = useState(depth < 2);
  const isArray = Array.isArray(value);
  const isObj = value !== null && typeof value === 'object' && !isArray;

  if (!isArray && !isObj) {
    let rendered: ReactElement;
    if (typeof value === 'string') rendered = <span className="ax-json-string">"{value}"</span>;
    else if (typeof value === 'number') rendered = <span className="ax-json-number">{String(value)}</span>;
    else if (typeof value === 'boolean') rendered = <span className="ax-json-boolean">{String(value)}</span>;
    else rendered = <span className="ax-json-null">null</span>;
    return (
      <div className={depth === 0 ? 'ax-json-root' : 'ax-json-node'}>
        {name !== undefined && <><span className="ax-json-key">"{name}"</span>: </>}
        {rendered}
      </div>
    );
  }

  const entries = isArray
    ? (value as unknown[]).map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>);
  const openBracket = isArray ? '[' : '{';
  const closeBracket = isArray ? ']' : '}';

  return (
    <div className={depth === 0 ? 'ax-json-root' : 'ax-json-node'}>
      <button type="button" className="ax-json-toggle" onClick={() => setOpen(v => !v)}>
        {open ? '▾' : '▸'}
      </button>
      {name !== undefined && <><span className="ax-json-key">"{name}"</span>: </>}
      <span>{openBracket}</span>
      {!open && <span className="ax-json-null"> {entries.length} {isArray ? 'items' : 'keys'} </span>}
      {!open && <span>{closeBracket}</span>}
      {open && (
        <>
          {entries.map(([k, v]) => (
            <JsonTreeNode key={k} name={isArray ? undefined : k} value={v} depth={depth + 1} />
          ))}
          <div>{closeBracket}</div>
        </>
      )}
    </div>
  );
}

function StudioKindIcon({ kind, size = 14 }: { kind: StudioPageKind; size?: number }) {
  switch (kind) {
    case 'html': return <Code2 size={size} />;
    case 'markdown': return <FileCode size={size} />;
    case 'svg': return <PenTool size={size} />;
    case 'latex': return <Sigma size={size} />;
    case 'slides': return <Presentation size={size} />;
    case 'data': return <Braces size={size} />;
  }
}

export function StudioPageEditor({
  page, kind, navigation, onSaved, onDelete, onDuplicate, onNotice, onError,
}: StudioPageEditorProps) {
  const spec = getStudioPageSpec(kind);
  const isChinese = t('中文', 'EN') === '中文';
  const relations = usePageRelations(page, navigation?.catalog ?? { tree: [], folders: [] });

  const [title, setTitle] = useState(page.title);
  const [source, setSource] = useState(() => extractStudioSource(page));
  const [debouncedSource, setDebouncedSource] = useState(() => extractStudioSource(page));
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [wordWrap, setWordWrap] = useState(true);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'dirty'>('saved');
  const [saveFailed, setSaveFailed] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const draftOwnerRef = useRef<symbol>(Symbol('studio-draft'));
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const workspaceSection = useWorkspaceStore(state => state.section);

  // Kind-specific preview controls
  const [htmlViewport, setHtmlViewport] = useState<HtmlViewport>('full');
  const [iframeNonce, setIframeNonce] = useState(0);
  // Desktop builds serve live HTML previews from the note-export:// protocol so that the
  // iframe gets its own CSP (inline scripts run inside the sandbox). `srcdoc` iframes inherit
  // the app's strict `script-src 'self'` policy, which blocks every inline script in WebView2.
  const [htmlPreviewUrl, setHtmlPreviewUrl] = useState<string | null>(null);
  useEffect(() => {
    if (kind !== 'html' || viewMode === 'code' || !debouncedSource.trim() || !isTauri()) {
      setHtmlPreviewUrl(null);
      return;
    }
    let cancelled = false;
    invoke<string>('studio_preview_register', { html: debouncedSource })
      .then(url => { if (!cancelled) setHtmlPreviewUrl(url); })
      .catch(() => { if (!cancelled) setHtmlPreviewUrl(null); });
    return () => { cancelled = true; };
  }, [kind, viewMode, debouncedSource]);
  const [svgBg, setSvgBg] = useState<SvgBg>('grid');
  const [svgCam, setSvgCam] = useState({ x: 0, y: 0, zoom: 1 });
  const svgUserZoomedRef = useRef(false);
  const svgPanRef = useRef<{ x: number; y: number; sx: number; sy: number } | null>(null);
  const svgStageRef = useRef<HTMLDivElement>(null);
  const [slideIndex, setSlideIndex] = useState(0);
  const [slideGrid, setSlideGrid] = useState(false);
  const [slideFullscreen, setSlideFullscreen] = useState(false);
  const [csvSort, setCsvSort] = useState<{ col: number; asc: boolean } | null>(null);

  const aliveRef = useRef(true);
  const deletingRef = useRef(false);
  const editSeqRef = useRef(0);
  const latestPageRef = useRef(page);
  latestPageRef.current = page;
  const latestDraftRef = useRef({ title, source });
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const dirtyRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());

  const updateTitle = useCallback((nextTitle: string) => {
    latestDraftRef.current = { ...latestDraftRef.current, title: nextTitle };
    setTitle(nextTitle);
  }, []);

  const updateSource = useCallback((nextSource: string) => {
    latestDraftRef.current = { ...latestDraftRef.current, source: nextSource };
    setSource(nextSource);
  }, []);

  // Sync if external page changes when not dirty
  useEffect(() => {
    if (dirtyRef.current) return;
    const nextSrc = extractStudioSource(page);
    latestDraftRef.current = { title: page.title, source: nextSrc };
    setTitle(page.title);
    setSource(nextSrc);
    setDebouncedSource(nextSrc);
  }, [page.id, page.updatedAt]);

  // Debounce preview updates for smooth typing
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSource(source), 180);
    return () => window.clearTimeout(timer);
  }, [source]);

  const persistNow = useCallback((rethrow = false): Promise<void> => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const task = saveChainRef.current.catch(() => undefined).then(async () => {
      if (!dirtyRef.current || deletingRef.current) return;
      const saveSeq = editSeqRef.current;
      const { title: nextTitle, source: nextSource } = latestDraftRef.current;
      const base = latestPageRef.current;
      const updated = withStudioSource({ ...base, title: nextTitle }, kind, nextSource);
      if (aliveRef.current) setSaveState('saving');
      try {
        const saved = await workspaceApi.savePage(updated);
        latestPageRef.current = saved;
        if (editSeqRef.current === saveSeq) {
          dirtyRef.current = false;
          endDirtyDraft('page', base.id, draftOwnerRef.current);
          if (aliveRef.current) {
            setSaveState('saved');
            setSaveFailed(null);
          }
        }
        onSavedRef.current(saved);
      } catch (cause) {
        if (aliveRef.current) {
          setSaveState('dirty');
          setSaveFailed(errorText(cause));
        }
        onErrorRef.current?.(cause);
        if (rethrow) throw cause;
      }
    });
    saveChainRef.current = task.catch(() => undefined);
    return task;
  }, [kind]);

  const persistNowRef = useRef(persistNow);
  persistNowRef.current = persistNow;

  const scheduleSave = useCallback(() => {
    editSeqRef.current += 1;
    dirtyRef.current = true;
    beginDirtyDraft('page', latestPageRef.current.id, draftOwnerRef.current);
    setSaveState('dirty');
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void persistNowRef.current(false);
    }, 550);
  }, []);

  const studioAiApply = (rawMarkdown: string, mode: AiApplyMode): boolean => {
    const markdown = stripMarkdownFence(rawMarkdown);
    if (!markdown.trim()) return false;
    const currentSource = latestDraftRef.current.source;
    if (mode === 'replace') {
      updateSource(markdown);
      scheduleSave();
      return true;
    }
    const el = textareaRef.current;
    if (mode === 'insert' && el && el.isConnected) {
      const start = Math.min(currentSource.length, Math.max(0, el.selectionStart ?? currentSource.length));
      const end = Math.min(currentSource.length, Math.max(start, el.selectionEnd ?? start));
      const next = currentSource.slice(0, start) + markdown + currentSource.slice(end);
      updateSource(next);
      scheduleSave();
      requestAnimationFrame(() => {
        try {
          const caret = start + markdown.length;
          el.focus(); el.setSelectionRange(caret, caret);
        } catch { /* the editor may have switched to another page */ }
      });
      return true;
    }
    const trimmed = currentSource.replace(/\s+$/, '');
    updateSource(trimmed ? trimmed + '\n\n' + markdown.trim() + '\n' : markdown.trim() + '\n');
    scheduleSave();
    return true;
  };
  useAiDocument(workspaceSection === 'code' ? {
    key: `studio:${page.id}`,
    kind: 'studio',
    kindLabel: t(spec.titleZh, spec.titleEn),
    title: title || t('无标题', 'Untitled'),
    supports: ['replace', 'insert', 'append'] as const,
    applyLabels: { replace: t('替换全文', 'Replace all'), insert: t('在光标处插入', 'Insert at cursor'), append: t('追加到末尾', 'Append to end') },
    getContext: () => {
      const el = textareaRef.current;
      const selection = el && el.isConnected && el.selectionEnd > el.selectionStart ? el.value.slice(el.selectionStart, el.selectionEnd) : '';
      return { text: latestDraftRef.current.source, selection };
    },
    apply: studioAiApply,
  } : null);

  const retryFailedSave = async () => {
    try {
      setSaveState('saving');
      await retryEntityWrites(['page:' + latestPageRef.current.id]);
      if (dirtyRef.current) await persistNowRef.current(true);
      if (aliveRef.current) {
        setSaveFailed(null);
        setSaveState(dirtyRef.current ? 'dirty' : 'saved');
      }
    } catch (cause) {
      if (aliveRef.current) {
        setSaveState('dirty');
        setSaveFailed(errorText(cause));
      }
      onError?.(cause);
    }
  };

  const discardFailedSave = async () => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    try {
      const restored = await discardEntityWrite('page', latestPageRef.current.id);
      dirtyRef.current = false;
      endDirtyDraft('page', latestPageRef.current.id, draftOwnerRef.current);
      if (restored === 'missing') {
        const missingMsg = t('此页面已不存在或已被删除。', 'This page no longer exists or was deleted.');
        if (aliveRef.current) {
          setSaveFailed(missingMsg);
          setSaveState('dirty');
        }
        onError?.(new Error(missingMsg));
        return;
      }
      const nextPage = restored ? restored as BlockPage : latestPageRef.current;
      latestPageRef.current = nextPage;
      const nextSrc = extractStudioSource(nextPage);
      latestDraftRef.current = { title: nextPage.title, source: nextSrc };
      if (aliveRef.current) {
        setTitle(nextPage.title);
        setSource(nextSrc);
        setDebouncedSource(nextSrc);
        setSaveFailed(null);
        setSaveState('saved');
      }
      onSavedRef.current(nextPage);
    } catch (cause) {
      onError?.(cause);
    }
  };

  useEffect(() => {
    aliveRef.current = true;
    const owner = draftOwnerRef.current;
    const targetId = page.id;
    const unregister = registerWorkspaceFlush(() => {
      if (dirtyRef.current && !deletingRef.current) return persistNowRef.current(true);
    }, { priority: 95 });
    return () => {
      aliveRef.current = false;
      unregister();
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (dirtyRef.current && !deletingRef.current) void persistNowRef.current(false);
      endDirtyDraft('page', targetId, owner);
    };
  }, [page.id]);

  // Native non-passive wheel zoom for SVG canvas
  useWheelZoom(
    svgStageRef,
    kind === 'svg',
    factor => {
      svgUserZoomedRef.current = true;
      setSvgCam(c => ({ ...c, zoom: Math.max(0.2, Math.min(6, c.zoom * factor)) }));
    },
    [kind, viewMode],
  );

  const handleEditorKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    handleCodeTextareaKeyDown(event, source, updateSource, () => { void persistNowRef.current(false); }, scheduleSave);
  };

  const handleCopy = async () => {
    try {
      await writeClipboardText(source);
      setCopied(true);
      window.setTimeout(() => { if (aliveRef.current) setCopied(false); }, 1400);
    } catch (cause) {
      onError?.(cause);
    }
  };

  const handleExport = () => {
    const safeName = (title.trim() || spec.titleEn).replace(/[\\/:*?"<>|]/g, '_');
    const isCsv = kind === 'data' && parsedData?.mode === 'csv';
    const ext = isCsv ? 'csv' : spec.fileExt;
    const mime = isCsv ? 'text/csv;charset=utf-8' : spec.mimeType;
    void downloadTextFile(`${safeName}.${ext}`, source, mime)
      .then(exported => {
        if (exported) onNotice?.(t(`已导出 ${safeName}.${ext}`, `Exported ${safeName}.${ext}`));
      })
      .catch(cause => onError?.(cause));
  };

  const handleExportSvgPng = () => {
    const clean = DOMPurify.sanitize(source, { USE_PROFILES: { svg: true, svgFilters: true } });
    void exportSvgMarkupToPng(clean, title.trim() || 'graphic', svgBg === 'dark' ? '#1c1b18' : '#ffffff')
      .then(outcome => {
        if (outcome === 'png') onNotice?.(t('已导出高清 PNG', 'Exported PNG (2x)'));
        else if (outcome === 'svg') onNotice?.(t('画布受限，已回退导出 SVG', 'Exported SVG fallback'));
      })
      .catch(cause => onError?.(cause));
  };

  // Precomputed previews
  const markdownHtml = useMemo(
    () => (kind === 'markdown' ? renderMarkdownToHtml(debouncedSource) : ''),
    [kind, debouncedSource],
  );
  const latexHtml = useMemo(
    () => (kind === 'latex' ? renderLatexPaperToHtml(debouncedSource) : ''),
    [kind, debouncedSource],
  );
  const sanitizedSvg = useMemo(
    () => (kind === 'svg'
      ? DOMPurify.sanitize(debouncedSource, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ['script', 'foreignObject'] })
      : ''),
    [kind, debouncedSource],
  );
  const svgIntrinsicSize = useMemo(
    () => (kind === 'svg' ? (parseSvgIntrinsicSize(sanitizedSvg) ?? { width: 640, height: 360 }) : { width: 640, height: 360 }),
    [kind, sanitizedSvg],
  );
  const svgSandboxSrcDoc = useMemo(() => {
    if (kind !== 'svg' || !sanitizedSvg.trim()) return '';
    return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent;display:flex;align-items:center;justify-content:center}svg{display:block;max-width:100%;max-height:100%}</style></head><body>${sanitizedSvg}</body></html>`;
  }, [kind, sanitizedSvg]);
  const renderedSlides = useMemo(() => {
    if (kind !== 'slides') return [];
    const parts = debouncedSource.replace(/\r\n/g, '\n').split(/\n---\s*\n/).map(s => s.trim()).filter(Boolean);
    const list = parts.length ? parts : [debouncedSource];
    return list.map(slideMd => renderMarkdownToHtml(slideMd));
  }, [kind, debouncedSource]);
  const safeSlideIndex = Math.max(0, Math.min(slideIndex, Math.max(0, renderedSlides.length - 1)));

  // Slides keyboard navigation (ArrowLeft / ArrowRight / Escape to exit Present mode)
  useEffect(() => {
    if (kind !== 'slides' || viewMode === 'code') return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable)) return;
      if (event.key === 'ArrowRight' || event.key === 'PageDown' || (slideFullscreen && event.key === ' ')) {
        event.preventDefault();
        setSlideIndex(i => Math.min(Math.max(0, renderedSlides.length - 1), i + 1));
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        setSlideIndex(i => Math.max(0, i - 1));
      } else if (event.key === 'Escape' && slideFullscreen) {
        event.preventDefault();
        setSlideFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [kind, viewMode, slideFullscreen, renderedSlides.length]);

  const parsedData = useMemo(() => {
    if (kind !== 'data') return null;
    const trimmed = debouncedSource.trim();
    if (!trimmed) return { mode: 'empty' as const };
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return { mode: 'json' as const, value: JSON.parse(trimmed) as unknown };
      } catch (err) {
        return { mode: 'error' as const, message: errorText(err) };
      }
    }
    const rows = parseCsv(trimmed);
    if (rows.length >= 1) {
      return { mode: 'csv' as const, headers: rows[0], rows: rows.slice(1) };
    }
    return { mode: 'empty' as const };
  }, [kind, debouncedSource]);

  const sortedCsvRows = useMemo(() => {
    if (!parsedData || parsedData.mode !== 'csv') return [];
    if (!csvSort) return parsedData.rows;
    const { col, asc } = csvSort;
    return [...parsedData.rows].sort((a, b) => {
      const av = a[col] ?? '';
      const bv = b[col] ?? '';
      const an = Number(av), bn = Number(bv);
      const cmp = Number.isFinite(an) && Number.isFinite(bn) && av !== '' && bv !== ''
        ? an - bn
        : av.localeCompare(bv);
      return asc ? cmp : -cmp;
    });
  }, [parsedData, csvSort]);

  const formatJson = (pretty: boolean) => {
    try {
      const obj = JSON.parse(source);
      const next = pretty ? JSON.stringify(obj, null, 2) : JSON.stringify(obj);
      updateSource(next);
      scheduleSave();
    } catch (cause) {
      onError?.(cause);
    }
  };

  const fitSvgToStage = useCallback((force = false) => {
    if (kind !== 'svg') return;
    if (!force && svgUserZoomedRef.current) return;
    const stage = svgStageRef.current;
    if (!stage) return;
    const sw = stage.clientWidth;
    const sh = stage.clientHeight;
    if (sw <= 0 || sh <= 0) return;
    const iw = svgIntrinsicSize.width;
    const ih = svgIntrinsicSize.height;
    if (iw <= 0 || ih <= 0) return;
    const pad = 28;
    const fitZoom = Number(Math.max(0.2, Math.min(1, (sw - pad * 2) / iw, (sh - pad * 2) / ih)).toFixed(3));
    setSvgCam(prev => (prev.x === 0 && prev.y === 0 && prev.zoom === fitZoom ? prev : { x: 0, y: 0, zoom: fitZoom }));
  }, [kind, svgIntrinsicSize.width, svgIntrinsicSize.height]);

  useEffect(() => {
    if (kind !== 'svg' || viewMode === 'code') return;
    const stage = svgStageRef.current;
    if (!stage) return;
    const runFit = () => fitSvgToStage(false);
    const raf = requestAnimationFrame(runFit);
    const ro = new ResizeObserver(runFit);
    ro.observe(stage);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [kind, viewMode, fitSvgToStage]);

  const onSvgPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    svgUserZoomedRef.current = true;
    svgPanRef.current = { x: svgCam.x, y: svgCam.y, sx: e.clientX, sy: e.clientY };
  };
  const onSvgPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const pan = svgPanRef.current;
    if (!pan) return;
    setSvgCam(c => ({ ...c, x: pan.x + (e.clientX - pan.sx), y: pan.y + (e.clientY - pan.sy) }));
  };
  const onSvgPointerUp = () => { svgPanRef.current = null; };

  const confirmDeletePage = async () => {
    if (deletingRef.current) return;
    const wasDirty = dirtyRef.current;
    deletingRef.current = true;
    setDeleting(true);
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    dirtyRef.current = false;
    endDirtyDraft('page', latestPageRef.current.id, draftOwnerRef.current);
    try {
      await onDelete(Boolean(saveFailed) || wasDirty);
      if (aliveRef.current) setConfirmDelete(false);
    } catch (cause) {
      deletingRef.current = false;
      dirtyRef.current = wasDirty;
      if (wasDirty) beginDirtyDraft('page', latestPageRef.current.id, draftOwnerRef.current);
      if (aliveRef.current) {
        setDeleting(false);
        setConfirmDelete(false);
      }
      onError?.(cause);
    }
  };

  const iframeMaxWidth = htmlViewport === 'mobile' ? '390px' : htmlViewport === 'tablet' ? '768px' : '100%';
  const exportExt = kind === 'data' && parsedData?.mode === 'csv' ? 'csv' : spec.fileExt;

  const codePane = viewMode !== 'preview' && !slideFullscreen && (
          <div className={'ax-studio-code-pane' + (viewMode === 'code' ? ' is-solo' : '')}>
            <div className="ax-studio-subbar">
              <span>{t('源代码', 'Source')} · {spec.codeLanguage.toUpperCase()}</span>
              <div className="ax-studio-subbar-actions">
                {kind === 'data' && <>
                  <button type="button" className="ax-studio-mini-btn" onClick={() => formatJson(true)}>{t('格式化', 'Format')}</button>
                  <button type="button" className="ax-studio-mini-btn" onClick={() => formatJson(false)}>{t('压缩', 'Minify')}</button>
                </>}
                <button
                  type="button"
                  className={'ax-studio-mini-btn' + (wordWrap ? ' is-active' : '')}
                  onClick={() => setWordWrap(w => !w)}
                  title={t('自动换行', 'Toggle Word Wrap')}
                >
                  <WrapText size={12} /><span>{t('换行', 'Wrap')}</span>
                </button>
                <span>{source.split('\n').length} {t('行', 'lines')}</span>
              </div>
            </div>
            <div className="ax-studio-editor-wrap">
              <textarea
                ref={textareaRef}
                className={'ax-studio-textarea' + (wordWrap ? ' is-wrapped' : '')}
                spellCheck={false}
                value={source}
                aria-label={t('源码编辑器', 'Source Code Editor')}
                onChange={e => {
                  updateSource(e.currentTarget.value);
                  scheduleSave();
                }}
                onKeyDown={handleEditorKeyDown}
              />
            </div>
          </div>
        );
  const previewPane = viewMode !== 'code' && (
          <div className={'ax-studio-preview-pane' + (viewMode === 'preview' || slideFullscreen ? ' is-solo' : '')}>
            <div className="ax-studio-subbar">
              <span>{t('实时渲染预览', 'Live Preview')}</span>
              <div className="ax-studio-subbar-actions">
                {kind === 'html' && <>
                  <button type="button" className={'ax-studio-mini-btn' + (htmlViewport === 'full' ? ' is-active' : '')} onClick={() => setHtmlViewport('full')} title={t('桌面视口', 'Desktop')} aria-label={t('桌面视口', 'Desktop')}><Laptop size={12} /><span>{t('桌面', 'Desktop')}</span></button>
                  <button type="button" className={'ax-studio-mini-btn' + (htmlViewport === 'tablet' ? ' is-active' : '')} onClick={() => setHtmlViewport('tablet')} title={t('平板视口', 'Tablet')} aria-label={t('平板视口', 'Tablet')}><Tablet size={12} /><span>{t('平板', 'Tablet')}</span></button>
                  <button type="button" className={'ax-studio-mini-btn' + (htmlViewport === 'mobile' ? ' is-active' : '')} onClick={() => setHtmlViewport('mobile')} title={t('手机视口', 'Mobile')} aria-label={t('手机视口', 'Mobile')}><Smartphone size={12} /><span>{t('手机', 'Mobile')}</span></button>
                  <button type="button" className="ax-studio-mini-btn" onClick={() => setIframeNonce(n => n + 1)} title={t('重新运行', 'Reload')} aria-label={t('重新运行', 'Reload')}><RefreshCw size={12} /><span>{t('刷新', 'Reload')}</span></button>
                </>}
                {kind === 'svg' && <>
                  <button type="button" className={'ax-studio-mini-btn' + (svgBg === 'grid' ? ' is-active' : '')} onClick={() => setSvgBg('grid')}>{t('点阵', 'Grid')}</button>
                  <button type="button" className={'ax-studio-mini-btn' + (svgBg === 'light' ? ' is-active' : '')} onClick={() => setSvgBg('light')}>{t('白底', 'Light')}</button>
                  <button type="button" className={'ax-studio-mini-btn' + (svgBg === 'dark' ? ' is-active' : '')} onClick={() => setSvgBg('dark')}>{t('深色', 'Dark')}</button>
                  <button
                    type="button"
                    className="ax-studio-mini-btn"
                    onClick={() => { svgUserZoomedRef.current = true; setSvgCam(c => ({ ...c, zoom: Math.max(0.2, Number((c.zoom / 1.2).toFixed(3))) })); }}
                    title={t('缩小', 'Zoom Out')}
                    aria-label={t('缩小', 'Zoom Out')}
                  ><Minus size={12} /><span>{t('缩小', 'Out')}</span></button>
                  <button type="button" className="ax-studio-mini-btn" onClick={() => { svgUserZoomedRef.current = false; fitSvgToStage(true); }} title={t('适应画布', 'Fit to Canvas')} aria-label={t('适应画布', 'Fit to Canvas')}><span>{Math.round(svgCam.zoom * 100)}%</span><span>{t('适应', 'Fit')}</span></button>
                  <button
                    type="button"
                    className="ax-studio-mini-btn"
                    onClick={() => { svgUserZoomedRef.current = true; setSvgCam(c => ({ ...c, zoom: Math.min(6, Number((c.zoom * 1.2).toFixed(3))) })); }}
                    title={t('放大', 'Zoom In')}
                    aria-label={t('放大', 'Zoom In')}
                  ><Plus size={12} /><span>{t('放大', 'In')}</span></button>
                </>}
                {kind === 'slides' && <>
                  <button type="button" className={'ax-studio-mini-btn' + (slideGrid ? ' is-active' : '')} onClick={() => setSlideGrid(g => !g)}><Grid2X2 size={12} /><span>{t('总览', 'Grid')}</span></button>
                  <button type="button" className={'ax-studio-mini-btn' + (slideFullscreen ? ' is-active' : '')} onClick={() => setSlideFullscreen(f => !f)}>
                    {slideFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
                    <span>{slideFullscreen ? t('退出放映', 'Exit') : t('放映', 'Present')}</span>
                  </button>
                </>}
              </div>
            </div>

            {kind === 'html' && (
              <div className={'ax-studio-html-stage' + (htmlViewport !== 'full' ? ' is-framed' : '')}>
                {debouncedSource.trim() ? (isTauri() ? (htmlPreviewUrl ? (
                  <iframe
                    key={iframeNonce}
                    className="ax-studio-html-iframe"
                    style={{ maxWidth: iframeMaxWidth }}
                    title={title || 'HTML Live Preview'}
                    sandbox="allow-scripts allow-forms allow-popups allow-modals"
                    src={htmlPreviewUrl}
                  />
                ) : null) : (
                  <iframe
                    key={iframeNonce}
                    className="ax-studio-html-iframe"
                    style={{ maxWidth: iframeMaxWidth }}
                    title={title || 'HTML Live Preview'}
                    sandbox="allow-scripts allow-forms allow-popups allow-modals"
                    srcDoc={debouncedSource}
                  />
                )) : (
                  <div className="ax-studio-empty-preview">
                    <p>{t('源代码为空，输入 HTML 后将在此实时渲染。', 'Source is empty. Type or paste HTML to render a live preview.')}</p>
                    <button
                      type="button"
                      className="ax-studio-btn"
                      onClick={() => {
                        updateSource(starterStudioSource('html', isChinese));
                        scheduleSave();
                      }}
                    >
                      <RefreshCw size={12} />
                      <span>{t('插入示例模板', 'Insert Starter Template')}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {kind === 'markdown' && (
              <div className="ax-studio-doc-preview">
                <article className="ax-studio-doc-inner" dangerouslySetInnerHTML={{ __html: markdownHtml }} />
              </div>
            )}

            {kind === 'latex' && (
              <div className="ax-studio-doc-preview">
                <article className="ax-studio-doc-inner" dangerouslySetInnerHTML={{ __html: latexHtml }} />
              </div>
            )}

            {kind === 'svg' && (
              <div
                ref={svgStageRef}
                className={`ax-studio-svg-stage bg-${svgBg}`}
                onPointerDown={onSvgPointerDown}
                onPointerMove={onSvgPointerMove}
                onPointerUp={onSvgPointerUp}
                onPointerCancel={onSvgPointerUp}
                onLostPointerCapture={onSvgPointerUp}
              >
                {svgSandboxSrcDoc ? (
                  <div
                    className="ax-studio-svg-surface"
                    style={{ transform: `translate(${svgCam.x}px, ${svgCam.y}px) scale(${svgCam.zoom})` }}
                  >
                    <iframe
                      className="ax-studio-svg-iframe"
                      title={title || 'SVG Live Preview'}
                      sandbox=""
                      width={svgIntrinsicSize.width}
                      height={svgIntrinsicSize.height}
                      style={{ width: svgIntrinsicSize.width, height: svgIntrinsicSize.height }}
                      srcDoc={svgSandboxSrcDoc}
                    />
                  </div>
                ) : (
                  <div className="ax-studio-empty-preview">
                    <p>{t('源代码为空，输入 SVG 代码后将在此实时渲染。', 'Source is empty. Paste SVG markup to render a live preview.')}</p>
                  </div>
                )}
              </div>
            )}

            {kind === 'slides' && (
              <div className="ax-studio-slides-stage">
                {slideGrid ? (
                  <div className="ax-studio-slides-grid">
                    {renderedSlides.map((slideHtml, idx) => (
                      <button
                        key={idx}
                        type="button"
                        className={'ax-studio-slide-thumb' + (idx === safeSlideIndex ? ' is-active' : '')}
                        onClick={() => { setSlideIndex(idx); setSlideGrid(false); }}
                      >
                        <div className="ax-studio-doc-inner" style={{ fontSize: 11 }} dangerouslySetInnerHTML={{ __html: slideHtml }} />
                      </button>
                    ))}
                  </div>
                ) : (
                  <>
                    <div className="ax-studio-slide-card">
                      <article className="ax-studio-doc-inner" dangerouslySetInnerHTML={{ __html: renderedSlides[safeSlideIndex] ?? '' }} />
                    </div>
                    <div className="ax-studio-slides-nav">
                      <button type="button" className="ax-studio-mini-btn" disabled={safeSlideIndex <= 0} aria-label={t('上一页', 'Previous Slide')} title={t('上一页', 'Previous Slide')} onClick={() => setSlideIndex(i => Math.max(0, i - 1))}>
                        <ChevronLeft size={14} /><span>{t('上一页', 'Prev')}</span>
                      </button>
                      <span>{safeSlideIndex + 1} / {renderedSlides.length}</span>
                      <button type="button" className="ax-studio-mini-btn" disabled={safeSlideIndex >= renderedSlides.length - 1} aria-label={t('下一页', 'Next Slide')} title={t('下一页', 'Next Slide')} onClick={() => setSlideIndex(i => Math.min(renderedSlides.length - 1, i + 1))}>
                        <span>{t('下一页', 'Next')}</span><ChevronRight size={14} />
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {kind === 'data' && (
              <div className="ax-studio-data-stage">
                {parsedData?.mode === 'json' && <JsonTreeNode value={parsedData.value} depth={0} />}
                {parsedData?.mode === 'csv' && (
                  <table className="ax-csv-table">
                    <thead>
                      <tr>
                        {parsedData.headers.map((header, colIdx) => (
                          <th key={colIdx} onClick={() => setCsvSort(s => (s?.col === colIdx ? { col: colIdx, asc: !s.asc } : { col: colIdx, asc: true }))}>
                            {header} {csvSort?.col === colIdx ? (csvSort.asc ? '↑' : '↓') : ''}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sortedCsvRows.map((row, rowIdx) => (
                        <tr key={rowIdx}>
                          {parsedData.headers.map((_, colIdx) => <td key={colIdx}>{row[colIdx] ?? ''}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {parsedData?.mode === 'error' && (
                  <div className="ax-studio-error-bar">{parsedData.message}</div>
                )}
              </div>
            )}
          </div>
        );

  return (
    <section className="ax-studio-page" aria-label={t(spec.titleZh, spec.titleEn)}>
      {navigation && (
        <div className="ax-studio-breadcrumb-bar">
          <PageBreadcrumbs
            page={page}
            ancestors={relations.ancestors}
            onNavigate={navigation.onNavigate}
            onOpenNote={navigation.onOpenNote}
            onError={cause => onError?.(cause)}
          />
        </div>
      )}
      {saveFailed && (
        <div className="ax-studio-error-bar ax-studio-save-banner" role="alert">
          <span>{t('保存失败：', 'Save failed: ')}{saveFailed}</span>
          <div className="ax-studio-subbar-actions">
            <button type="button" className="ax-studio-btn" onClick={() => void retryFailedSave()}>{t('重试保存', 'Retry Save')}</button>
            <button type="button" className="ax-studio-btn" onClick={() => void discardFailedSave()}>{t('放弃更改', 'Discard Changes')}</button>
          </div>
        </div>
      )}
      <header className="ax-studio-header">
        <div className="ax-studio-title-group">
          <span className="ax-studio-kind-badge">
            <StudioKindIcon kind={kind} size={12} />
            <span>{t(spec.menuLabelZh, spec.menuLabelEn)}</span>
          </span>
          <input
            className="ax-studio-title-input"
            value={title}
            aria-label={t('页面标题', 'Page Title')}
            placeholder={t(spec.titleZh, spec.titleEn)}
            onChange={e => {
              updateTitle(e.currentTarget.value);
              scheduleSave();
            }}
            onBlur={() => { if (dirtyRef.current) void persistNow(false); }}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter') { e.currentTarget.blur(); }
            }}
          />
          <span className="ax-studio-save-pill">
            {saveState === 'saving' ? t('保存中…', 'Saving…') : saveState === 'dirty' ? t('未保存', 'Unsaved') : t('已保存', 'Saved')}
          </span>
        </div>

        <div className="ax-studio-toolbar">
          <div className="ax-studio-segmented" role="group" aria-label={t('视图模式', 'View Mode')}>
            <button type="button" className={viewMode === 'code' ? 'is-active' : ''} onClick={() => setViewMode('code')}>
              <Code2 size={13} /><span>{t('代码', 'Code')}</span>
            </button>
            <button type="button" className={viewMode === 'split' ? 'is-active' : ''} onClick={() => setViewMode('split')}
              title={t('分屏实时预览（可左右拖动调整宽度）', 'Split live preview (drag divider to resize)')}>
              <Columns2 size={13} /><span>{t('分屏', 'Split')}</span>
            </button>
            <button type="button" className={viewMode === 'preview' ? 'is-active' : ''} onClick={() => setViewMode('preview')}>
              <Eye size={13} /><span>{t('预览', 'Preview')}</span>
            </button>
          </div>

          <button type="button" className="ax-studio-btn" onClick={() => void handleCopy()} title={t('复制源码', 'Copy Source')}>
            {copied ? <Check size={13} /> : <Copy size={13} />}
            <span>{copied ? t('已复制', 'Copied') : t('复制', 'Copy')}</span>
          </button>

          <button type="button" className="ax-studio-btn" onClick={handleExport} title={t('导出文件', 'Export File')}>
            <Download size={13} />
            <span>{t('导出', 'Export')} .{exportExt}</span>
          </button>

          <Popover align="end" className="ax-studio-btn is-icon ax-studio-more-btn" title={t('更多操作', 'More Actions')} label={<MoreHorizontal size={15} />} width={210}>
            {close => <>
              {kind === 'svg' && (
                <MenuRow icon={Download} onClick={() => { handleExportSvgPng(); close(); }}>
                  {t('导出高清 PNG (2x)', 'Export PNG (2x)')}
                </MenuRow>
              )}
              <MenuRow icon={Copy} onClick={() => { onDuplicate(); close(); }}>
                {t('创建副本', 'Duplicate Page')}
              </MenuRow>
              <MenuRow icon={RefreshCw} onClick={() => { updateSource(starterStudioSource(kind, isChinese)); scheduleSave(); close(); }}>
                {t('恢复示例模板', 'Reset to Starter Template')}
              </MenuRow>
              <MenuRow icon={Trash2} danger onClick={() => {
                setConfirmDelete(true);
                close();
              }}>
                {t('移到最近删除', 'Move to Recently Deleted')}
              </MenuRow>
            </>}
          </Popover>
        </div>
      </header>

      {navigation && relations.children.length > 0 && (
        <div className="ax-studio-subpages-bar">
          <SubpageIndex
            entries={relations.children}
            readOnly={false}
            onCreateChild={navigation.onCreateChild}
            creating={navigation.creating}
            onNavigate={navigation.onNavigate}
            onOpenNote={navigation.onOpenNote}
          />
        </div>
      )}

      <div className="ax-studio-body">
        {viewMode === 'split' && !slideFullscreen ? (
          <ResizableSplitPane
            storageKey="note.studio.splitWidth.v1"
            defaultRatio={0.46}
            minFirst={240}
            minSecond={260}
            className="ax-studio-split"
            firstClassName="ax-studio-split-first"
            secondClassName="ax-studio-split-second"
            label={t('调整分屏宽度', 'Resize split view')}
            hint={t('左右拖动调整源码与预览宽度，双击恢复默认', 'Drag to resize source and preview · double-click to reset')}
            first={codePane}
            second={previewPane}
          />
        ) : <>
          {codePane}
          {previewPane}
        </>}
      </div>
      {confirmDelete && (
        <Modal
          title={t('移到最近删除', 'Move to Recently Deleted')}
          onClose={() => { if (!deleting) setConfirmDelete(false); }}
          footer={<>
            <button type="button" className="ax-secondary-button" disabled={deleting} onClick={() => setConfirmDelete(false)}>
              {t('取消', 'Cancel')}
            </button>
            <button type="button" className="ax-danger-button" disabled={deleting} onClick={() => void confirmDeletePage()}>
              {deleting ? t('正在删除…', 'Moving…') : t('移到最近删除', 'Move to Recently Deleted')}
            </button>
          </>}
        >
          <p>{t(`确定将“${title.trim() || spec.titleZh}”移到最近删除吗？`, `Move “${title.trim() || spec.titleEn}” to Recently Deleted?`)}</p>
        </Modal>
      )}
    </section>
  );
}
