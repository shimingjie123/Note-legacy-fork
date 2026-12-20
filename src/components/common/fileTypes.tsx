import type { CSSProperties, ReactElement } from 'react';
import './fileTypes.css';

/**
 * Unified file-type recognition and artwork.
 *
 * One mapping drives every place a file is shown (attachment centre tiles,
 * the left attachment list, attachment blocks inside notes), so an extension
 * always resolves to the same colour, glyph and badge.
 *
 * Rule order: attachment kind hint (image / sketch / audio / pdf) → file
 * extension → MIME type → unknown.
 */

export type FileCategory =
  | 'word' | 'sheet' | 'slides' | 'pdf' | 'image' | 'audio'
  | 'video' | 'archive' | 'code' | 'text' | 'unknown';

export interface FileTypeInfo {
  category: FileCategory;
  /** Lower-case extension without the dot, '' when the name has none. */
  extension: string;
  /** Short upper-case badge text, '' when there is nothing meaningful to show. */
  badge: string;
  /** Tint shared by the glyph and the badge. */
  color: string;
}

/** Shared type colours: the attachment tiles and the document tiles both read them. */
export const FILE_CATEGORY_COLORS: Record<FileCategory, string> = {
  word: '#3370ff',
  sheet: '#2ba471',
  slides: '#ff7d00',
  pdf: '#e5484d',
  image: '#12b3a6',
  audio: '#af52de',
  video: '#e8457c',
  archive: '#c28a00',
  code: '#5b5bd6',
  text: '#6b7280',
  unknown: '#9aa0a6',
};

const EXTENSION_GROUPS: Record<Exclude<FileCategory, 'unknown'>, readonly string[]> = {
  word: ['doc', 'docx', 'dot', 'dotx', 'odt', 'rtf', 'wps', 'pages', 'epub', 'mobi', 'azw3'],
  sheet: ['xls', 'xlsx', 'xlsm', 'csv', 'tsv', 'ods', 'et', 'numbers'],
  slides: ['ppt', 'pptx', 'pps', 'ppsx', 'odp', 'dps', 'key'],
  pdf: ['pdf'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'tif', 'tiff', 'avif', 'heic', 'heif', 'ico', 'raw', 'psd', 'ai', 'xd', 'fig', 'sketch'],
  audio: ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'oga', 'opus', 'wma', 'amr', 'mid', 'midi'],
  video: ['mp4', 'mkv', 'mov', 'avi', 'wmv', 'flv', 'webm', 'm4v', 'mpg', 'mpeg', '3gp'],
  archive: ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'zst', 'cab', 'jar', 'war', 'iso'],
  // `.ts` resolves to TypeScript: MPEG transport streams are far rarer in notes.
  code: ['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'cts', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'kts',
    'c', 'h', 'cpp', 'cc', 'cxx', 'hpp', 'cs', 'php', 'swift', 'm', 'mm', 'sh', 'bash', 'zsh', 'ps1', 'bat',
    'cmd', 'sql', 'json', 'json5', 'yaml', 'yml', 'toml', 'xml', 'ini', 'conf', 'cfg', 'properties', 'vue', 'svelte', 'tex',
    'html', 'htm', 'css', 'scss', 'less'],
  text: ['txt', 'text', 'md', 'markdown', 'log', 'rst', 'nfo'],
};

const EXTENSION_CATEGORY = new Map<string, FileCategory>();
for (const [category, extensions] of Object.entries(EXTENSION_GROUPS) as [Exclude<FileCategory, 'unknown'>, readonly string[]][]) {
  for (const extension of extensions) EXTENSION_CATEGORY.set(extension, category);
}

const MIME_CATEGORY: readonly (readonly [RegExp, FileCategory])[] = [
  [/^application\/pdf$/i, 'pdf'],
  [/^image\//i, 'image'],
  [/^audio\//i, 'audio'],
  [/^video\//i, 'video'],
  [/wordprocessingml|msword|opendocument\.text|rtf/i, 'word'],
  [/spreadsheetml|ms-excel|opendocument\.spreadsheet|csv/i, 'sheet'],
  [/presentationml|ms-powerpoint|opendocument\.presentation/i, 'slides'],
  [/zip|compressed|tar|rar|7z/i, 'archive'],
  [/json|xml|yaml|javascript|typescript|x-sh|sql/i, 'code'],
  [/^text\//i, 'text'],
];

const KIND_CATEGORY: Record<string, FileCategory> = { image: 'image', sketch: 'image', audio: 'audio', pdf: 'pdf' };
const KIND_BADGE: Record<string, string> = { image: 'IMG', sketch: 'SKETCH', audio: 'AUDIO', pdf: 'PDF' };

/** Split a file name into its base and its extension (extension keeps the dot). */
export function splitFileName(name: string): { base: string; ext: string } {
  const clean = (name ?? '').trim();
  const dot = clean.lastIndexOf('.');
  // Leading-dot names (.gitignore) and trailing dots carry no extension.
  if (dot <= 0 || dot === clean.length - 1) return { base: clean, ext: '' };
  const ext = clean.slice(dot);
  // Only a plain ASCII file extension counts; dotted titles like "3. 定时器 TIM：…"
  // must stay one unbroken string instead of splitting off the leading digit.
  if (/[\\/]/.test(ext) || !/^\.[A-Za-z0-9]{1,10}$/.test(ext)) return { base: clean, ext: '' };
  return { base: clean.slice(0, dot), ext };
}

export function fileExtension(name: string): string {
  return splitFileName(name).ext.slice(1).toLowerCase();
}

/** Source-file kind inferred from a note title ("SOURCE: 面经.pdf" → pdf, "README.md" → markdown). */
export type NoteFileKind = FileCategory | 'markdown';

/** Map a file kind onto the shared sidebar icon/tone vocabulary. */
export const NOTE_FILE_TONE: Record<NoteFileKind, string> = {
  word: 'blue', sheet: 'green', slides: 'orange', pdf: 'red', image: 'teal', audio: 'violet',
  video: 'pink', archive: 'amber', code: 'indigo', text: 'slate', unknown: 'slate', markdown: 'blue',
};

export function noteFileKind(title: string): NoteFileKind | null {
  const clean = (title ?? '').replace(/^SOURCE:\s*/i, '').trim();
  const extension = fileExtension(clean);
  if (!extension) return null;
  if (extension === 'md' || extension === 'markdown') return 'markdown';
  return EXTENSION_CATEGORY.get(extension) ?? null;
}

/** Tone name (ax-tone-*) for a PageBadge / OmniSymbol token, or null when neutral. */
export function badgeTokenTone(token: string): string | null {
  if (token === 'note.text') return 'blue';
  if (token.startsWith('file.')) return NOTE_FILE_TONE[token.slice(5) as NoteFileKind] ?? 'slate';
  switch (token) {
    case 'origin.html': return 'orange';
    case 'origin.markdown': return 'blue';
    case 'origin.json': return 'violet';
    case 'origin.rtf': return 'teal';
    case 'origin.text': return 'slate';
    case 'lock.doc': return 'slate';
    case 'studio.html': return 'orange';
    case 'studio.markdown': return 'blue';
    case 'studio.svg': return 'violet';
    case 'studio.latex': return 'teal';
    case 'studio.slides': return 'coral';
    case 'studio.data': return 'green';
    default: return null;
  }
}

/** Token understood by PageBadge / OmniSymbol for a note's source-file icon. */
export function noteBadgeToken(icon: string, title: string): string {
  const trimmed = (icon ?? '').trim();
  const kind = noteFileKind(title);
  if (trimmed === 'origin.markdown') return 'file.markdown';
  if (trimmed === 'origin.html') return 'origin.html';
  if (trimmed === 'origin.json') return 'origin.json';
  if (trimmed === 'origin.rtf') return 'file.word';
  // A plain-text file stays a text document; never let an extension inside the
  // title (e.g. a converter's "SOURCE: …\x.pdf" header) claim another type.
  if (trimmed === 'origin.text') return 'file.text';
  if (trimmed === '' || trimmed === 'note.text' || trimmed === 'doc.text' || trimmed === 'doc') {
    return kind ? `file.${kind}` : 'note.text';
  }
  return trimmed || 'note.text';
}

export function describeFileType(filename: string, mimeType = '', kind = ''): FileTypeInfo {
  const extension = fileExtension(filename);
  const fromKind = KIND_CATEGORY[kind];
  const fromExtension = extension ? EXTENSION_CATEGORY.get(extension) : undefined;
  const fromMime = MIME_CATEGORY.find(([pattern]) => pattern.test(mimeType))?.[1];
  const category = fromKind ?? fromExtension ?? fromMime ?? 'unknown';
  const badge = (extension || KIND_BADGE[kind] || '').toUpperCase().slice(0, 8);
  return { category, extension, badge, color: FILE_CATEGORY_COLORS[category] };
}

function glyph(category: FileCategory): ReactElement {
  const line = { stroke: '#fff', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;
  switch (category) {
    case 'word':
    case 'text':
      return <path {...line} d="M15 25h18M15 31h18M15 37h11" />;
    case 'sheet':
      return <path {...line} strokeWidth={2} d="M15 21h18v18H15zM15 27h18M15 33h18M22 21v18" />;
    case 'slides':
      return <path {...line} strokeWidth={2} d="M14 21h20v13H14zM24 34v5M19 39h10" />;
    case 'pdf':
      return <text x="23.5" y="35" textAnchor="middle" fontSize="12.5" fontWeight="700" fill="#fff"
        fontFamily="var(--font-ui, 'Segoe UI', sans-serif)">PDF</text>;
    case 'image':
      return <g fill="#fff"><circle cx="18.5" cy="24" r="2.7" /><path d="M13 39l7.5-9.5 5 6 3.2-4 7.3 7.5z" /></g>;
    case 'audio':
      return <g>
        <path {...line} d="M21 35V22l11-2.6V32" />
        <circle cx="18" cy="35" r="3.3" fill="#fff" /><circle cx="29" cy="32" r="3.3" fill="#fff" />
      </g>;
    case 'video':
      return <path d="M19.5 22.5l12.5 8-12.5 8z" fill="#fff" />;
    case 'archive':
      return <g>
        <path d="M24 8v11" stroke="#fff" strokeWidth="2.6" strokeDasharray="2.6 2" />
        <rect x="18.5" y="26" width="11" height="12.5" rx="2.2" fill="#fff" />
      </g>;
    case 'code':
      return <path {...line} d="M19.5 24l-5 6 5 6M28.5 24l5 6-5 6M25.5 22l-3.6 16" />;
    default:
      return <g fill="#fff"><circle cx="16" cy="31" r="2.3" /><circle cx="23.5" cy="31" r="2.3" /><circle cx="31" cy="31" r="2.3" /></g>;
  }
}

export interface FileTypeIconProps {
  filename: string;
  mimeType?: string;
  kind?: string;
  size?: number;
  /** Show the extension badge under the glyph. */
  badge?: boolean;
  /** System-provided icon (Windows shell); only used when the type is unknown. */
  nativeIcon?: string;
  onNativeIconError?: () => void;
  className?: string;
}

/** Colour-coded document glyph shared by every file surface. */
export function FileTypeIcon({ filename, mimeType = '', kind = '', size = 48, badge = true, nativeIcon, onNativeIconError, className }: FileTypeIconProps) {
  const info = describeFileType(filename, mimeType, kind);
  // Recognised types always use the shared artwork so every surface and every
  // machine shows the same icon. The system icon is only a fallback for files
  // whose type could not be identified.
  const useNativeIcon = Boolean(nativeIcon) && info.category === 'unknown';
  return <span className={'ax-file-type' + (className ? ' ' + className : '')} data-category={info.category}
    style={{ '--ax-file-color': info.color } as CSSProperties} aria-hidden="true">
    {useNativeIcon
      ? <img className="ax-file-type-native" alt="" src={nativeIcon} width={size} height={size} onError={onNativeIconError} />
      : <svg viewBox="0 0 48 48" width={size} height={size} focusable="false">
        <path d="M13 4h14l11 11v25a4 4 0 0 1-4 4H13a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4Z" fill="currentColor" />
        <path d="M27 4v8a3 3 0 0 0 3 3h8Z" fill="#fff" fillOpacity=".42" />
        {glyph(info.category)}
      </svg>}
    {badge && info.badge && <span className="ax-file-type-badge">{info.badge}</span>}
  </span>;
}

export interface FileNameProps {
  name: string;
  className?: string;
  /** Tooltip override; defaults to the full name. */
  title?: string;
}

/**
 * File name that never hides its extension: the base truncates with an
 * ellipsis while the extension keeps its own space, and the full name stays
 * available as a tooltip.
 */
export function FileName({ name, className, title }: FileNameProps) {
  const { base, ext } = splitFileName(name);
  return <span className={'ax-file-name' + (className ? ' ' + className : '')} title={title ?? name}>
    <span className="ax-file-name-base">{base}</span>
    {ext && <span className="ax-file-name-ext">{ext}</span>}
  </span>;
}
