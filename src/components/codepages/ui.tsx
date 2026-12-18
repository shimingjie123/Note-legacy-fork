import { Braces, Code2, FileCode2, PenTool, Presentation, Sigma } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { StudioPageKind } from '../workspace/studioPageCatalog';
import type { PadCodeDiagramType } from '../pad/padDiagramCatalog';
import { getPadDiagramSpec } from '../pad/padDiagramCatalog';

/** Lucide glyph + signature accent for each live-preview page kind. */
export const STUDIO_KIND_ICONS: Record<StudioPageKind, { icon: LucideIcon; accentHex: string }> = {
  html: { icon: Code2, accentHex: '#D97706' },
  markdown: { icon: FileCode2, accentHex: '#2563EB' },
  svg: { icon: PenTool, accentHex: '#7C3AED' },
  latex: { icon: Sigma, accentHex: '#0D9488' },
  slides: { icon: Presentation, accentHex: '#EA580C' },
  data: { icon: Braces, accentHex: '#059669' },
};

export function diagramIcon(type: PadCodeDiagramType | string | null | undefined): { icon: LucideIcon; accentHex: string } {
  const spec = getPadDiagramSpec(type);
  return { icon: spec.icon, accentHex: spec.accentHex };
}

/** Soft tinted rounded-square chip behind an icon (Feishu-style colorful glyphs). */
export function DocChip({ tone, icon: Icon, size = 'md', className = '' }: {
  tone: string;
  icon: LucideIcon;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  return <span className={`ax-doc-chip${className ? ' ' + className : ''}`} data-size={size}
    style={{ '--tone': tone } as CSSProperties} aria-hidden="true">
    <Icon strokeWidth={2} />
  </span>;
}

export function StudioKindChip({ kind, size = 'md' }: { kind: StudioPageKind; size?: 'sm' | 'md' | 'lg' }) {
  const { icon, accentHex } = STUDIO_KIND_ICONS[kind];
  return <DocChip tone={accentHex} icon={icon} size={size} />;
}

export function DiagramKindChip({ type, size = 'md' }: { type: PadCodeDiagramType | string | null | undefined; size?: 'sm' | 'md' | 'lg' }) {
  const { icon, accentHex } = diagramIcon(type);
  return <DocChip tone={accentHex} icon={icon} size={size} />;
}