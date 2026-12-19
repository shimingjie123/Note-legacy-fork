import { useId } from 'react';
import type { CSSProperties } from 'react';
import { FILE_CATEGORY_COLORS, noteBadgeToken } from './fileTypes';
import type { FileCategory } from './fileTypes';

/**
 * Feishu / WPS style document tile.
 *
 * A filled document silhouette with a folded corner, a type colour and a white
 * mark (letter or pictogram). It replaces the outline glyphs wherever a
 * document, page or folder is listed, so file kinds stay recognisable at
 * 14–19 px without relying on colour alone.
 */
export type DocIconKind = FileCategory | 'markdown' | 'note' | 'page' | 'locked' | 'folder';

interface Tone { base: string; deep: string }

const FILE_TONES: Record<FileCategory, Tone> = {
  word: { base: '#5b93ff', deep: FILE_CATEGORY_COLORS.word },
  sheet: { base: '#41c784', deep: FILE_CATEGORY_COLORS.sheet },
  slides: { base: '#ff9a45', deep: FILE_CATEGORY_COLORS.slides },
  pdf: { base: '#f5706f', deep: FILE_CATEGORY_COLORS.pdf },
  image: { base: '#2cc9b7', deep: FILE_CATEGORY_COLORS.image },
  audio: { base: '#c07cf5', deep: FILE_CATEGORY_COLORS.audio },
  video: { base: '#f46a9d', deep: FILE_CATEGORY_COLORS.video },
  archive: { base: '#e3a92a', deep: FILE_CATEGORY_COLORS.archive },
  code: { base: '#7c7cf0', deep: FILE_CATEGORY_COLORS.code },
  text: { base: '#98a1ae', deep: FILE_CATEGORY_COLORS.text },
  unknown: { base: '#b3b9c2', deep: FILE_CATEGORY_COLORS.unknown },
};

const PALETTE: Record<DocIconKind, Tone> = {
  ...FILE_TONES,
  markdown: { base: '#6a83ff', deep: '#4357e0' },
  note: { base: '#5b93ff', deep: '#2f6bf0' },
  page: { base: '#3cc292', deep: '#1f946c' },
  locked: { base: '#98a1ae', deep: '#5d6877' },
  folder: { base: '#f8c555', deep: '#dc9a17' },
};

const LETTERS: Partial<Record<DocIconKind, { text: string; size: number; spacing?: number }>> = {
  word: { text: 'W', size: 10.4 },
  slides: { text: 'P', size: 10.4 },
  pdf: { text: 'PDF', size: 6.5, spacing: -0.1 },
  markdown: { text: 'MD', size: 7.2, spacing: -0.1 },
  unknown: { text: '?', size: 10 },
};

function mark(kind: DocIconKind) {
  switch (kind) {
    case 'note':
      return <>
        <rect x="7.2" y="9" width="9.6" height="1.9" rx=".95" />
        <rect x="7.2" y="12.5" width="9.6" height="1.9" rx=".95" />
        <rect x="7.2" y="16" width="5.8" height="1.9" rx=".95" />
      </>;
    case 'page':
      return <>
        <rect x="7" y="8.8" width="3.3" height="3.3" rx=".8" />
        <rect x="11.4" y="9.5" width="5.6" height="1.9" rx=".95" />
        <rect x="7" y="13.4" width="3.3" height="3.3" rx=".8" />
        <rect x="11.4" y="14.1" width="5.6" height="1.9" rx=".95" />
      </>;
    case 'text':
      return <>
        <rect x="7.2" y="9.3" width="9.6" height="1.7" rx=".85" />
        <rect x="7.2" y="12.5" width="9.6" height="1.7" rx=".85" />
        <rect x="7.2" y="15.7" width="6.4" height="1.7" rx=".85" />
      </>;
    case 'sheet':
      return <>
        <rect x="6.9" y="8.6" width="10.2" height="8.8" rx="1.2" fill="none" stroke="#fff" strokeWidth="1.4" />
        <path d="M6.9 11.6h10.2M6.9 14.5h10.2M10.6 8.6v8.8" stroke="#fff" strokeWidth="1.25" fill="none" />
      </>;
    case 'image':
      return <>
        <circle cx="9.2" cy="10.5" r="1.5" />
        <path d="M6.8 17.6l3.3-4.1 2.3 2.7 1.9-2.1 3.1 3.5z" />
      </>;
    case 'audio':
      return <>
        <rect x="7.1" y="11.4" width="1.8" height="4.2" rx=".9" />
        <rect x="9.9" y="9" width="1.8" height="9" rx=".9" />
        <rect x="12.7" y="10.5" width="1.8" height="6" rx=".9" />
        <rect x="15.5" y="12.3" width="1.8" height="2.4" rx=".9" />
      </>;
    case 'video':
      return <path d="M9.1 8.9v8.5a.75.75 0 0 0 1.14.64l6.9-4.25a.75.75 0 0 0 0-1.28l-6.9-4.25A.75.75 0 0 0 9.1 8.9z" />;
    case 'archive':
      return <>
        <rect x="7" y="10.6" width="10" height="7.2" rx="1.3" />
        <path d="M9.3 10.6V9.2c0-.6.5-1.1 1.1-1.1h3.2c.6 0 1.1.5 1.1 1.1v1.4" fill="none" stroke="#fff" strokeWidth="1.3" />
        <rect x="11.2" y="12.5" width="1.6" height="2.8" rx=".7" fill={PALETTE.archive.deep} />
      </>;
    case 'code':
      return <path d="M10.2 10.4 7.4 13.2l2.8 2.8M13.8 10.4l2.8 2.8-2.8 2.8" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />;
    case 'locked':
      return <>
        <rect x="7.4" y="12" width="9.2" height="5.9" rx="1.4" />
        <path d="M9.3 12v-1.7a2.7 2.7 0 0 1 5.4 0V12" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
      </>;
    default:
      return null;
  }
}

export function DocIcon({ kind, size = 16, className, style }: {
  kind: DocIconKind; size?: number; className?: string; style?: CSSProperties;
}) {
  // `useId` may contain colons, which are awkward inside `url(#…)`.
  const gradientId = 'ax-doc-' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const palette = PALETTE[kind] ?? PALETTE.unknown;
  const gradient = <linearGradient id={gradientId} x1="0" y1="2" x2="0" y2="22" gradientUnits="userSpaceOnUse">
    <stop offset="0" stopColor={palette.base} /><stop offset="1" stopColor={palette.deep} />
  </linearGradient>;
  if (kind === 'folder') {
    return <svg className={className} style={style} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <defs>{gradient}</defs>
      <path d="M3.2 7.4c0-1.5 1.2-2.7 2.7-2.7h3.4c.7 0 1.4.3 1.9.8l1.1 1.2h5.8c1.5 0 2.7 1.2 2.7 2.7v7.9c0 1.5-1.2 2.7-2.7 2.7H5.9c-1.5 0-2.7-1.2-2.7-2.7z" fill={`url(#${gradientId})`} />
      <path d="M3.2 10.6h17.6v7.4c0 1.5-1.2 2.7-2.7 2.7H5.9c-1.5 0-2.7-1.2-2.7-2.7z" fill="#fff" fillOpacity=".24" />
    </svg>;
  }
  const letter = LETTERS[kind];
  return <svg className={className} style={style} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <defs>{gradient}</defs>
    <path d="M6.4 2.2h7.3c.55 0 1.07.22 1.46.61l4.5 4.5c.39.39.61.91.61 1.46v11.1a2.3 2.3 0 0 1-2.3 2.3H6.4a2.3 2.3 0 0 1-2.3-2.3V4.5a2.3 2.3 0 0 1 2.3-2.3z" fill={`url(#${gradientId})`} />
    <path d="M13.7 2.5v3.6a1.6 1.6 0 0 0 1.6 1.6h3.6z" fill="#fff" fillOpacity=".4" />
    <g fill="#fff">{mark(kind)}</g>
    {letter && <text x="12.1" y="14" textAnchor="middle" dominantBaseline="central" fontSize={letter.size} fontWeight={800}
      letterSpacing={letter.spacing ?? 0} fontFamily="'Segoe UI', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif" fill="#fff">{letter.text}</text>}
  </svg>;
}

/** Tokens understood by PageBadge / OmniSymbol / RowIcon that map onto a document tile. */
const TOKEN_KIND: Record<string, DocIconKind> = {
  note: 'note', 'note.text': 'note', doc: 'note', 'doc.text': 'note', text: 'text',
  'doc.richtext': 'page', 'lock.doc': 'locked',
  'origin.html': 'code', 'origin.markdown': 'markdown', 'origin.json': 'code', 'origin.rtf': 'word', 'origin.text': 'text',
  'file.word': 'word', 'file.sheet': 'sheet', 'file.slides': 'slides', 'file.pdf': 'pdf', 'file.image': 'image',
  'file.audio': 'audio', 'file.video': 'video', 'file.archive': 'archive', 'file.code': 'code', 'file.markdown': 'markdown',
  'file.text': 'text', 'file.unknown': 'unknown',
  'studio.html': 'code', 'studio.markdown': 'markdown', 'studio.svg': 'image', 'studio.latex': 'code',
  'studio.slides': 'slides', 'studio.data': 'sheet', 'square.stack.3d.up': 'sheet',
};

/** Document tile for a badge token, or null when the token is a symbol / emoji. */
export function docIconKind(token: string | undefined | null): DocIconKind | null {
  const trimmed = (token ?? '').trim();
  if (!trimmed) return null;
  return TOKEN_KIND[trimmed] ?? null;
}

/** Document tile for a note (or block page) row, falling back to the note tile. */
export function docIconKindForNote(icon: string, title: string): DocIconKind {
  return docIconKind(noteBadgeToken(icon, title)) ?? 'note';
}
