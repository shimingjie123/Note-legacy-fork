/** Native RichNoteTypography.swift metrics; setting changes affect fonts and gutters together. */
export interface TypographySettings {
  defaultFontSize?: number;
  zoomScale?: number;
}

export interface EditorTypography {
  zoomScale: number;
  scale: number;
  body: number;
  title: number;
  heading: number;
  subheading: number;
  heading4: number;
  heading5: number;
  heading6: number;
  mono: number;
  indentStep: number;
  monoIndentStep: number;
  checklistLeading: number;
  checkboxSize: number;
  markerGap: number;
  checklistIndent: number;
  bulletIndent: number;
  numberedIndent: number;
  quoteIndent: number;
  monoIndent: number;
  lineSpacing: number;
  headingLineSpacing: number;
  monoLineSpacing: number;
}

function normalizedZoom(rawZoom = 1): number {
  return Number.isFinite(rawZoom)
    ? Math.round(Math.min(2, Math.max(0.7, rawZoom)) * 100) / 100
    : 1;
}

export function resolveTypography(settings: TypographySettings = {}): EditorTypography {
  const zoomScale = normalizedZoom(settings.zoomScale);
  const preferredBody = settings.defaultFontSize ?? 15.5;
  const bodyBase = Math.max(11, Number.isFinite(preferredBody) && preferredBody > 0 ? preferredBody : 15.5);
  const fontScale = (bodyBase / 15.5) * zoomScale;
  const scale = Math.max(0.55, fontScale);
  const halfPoint = (size: number, minimum: number): number => Math.max(minimum, Math.round(size * 2) / 2);
  const checklistLeading = Math.max(2, Math.round(4 * scale));
  const checkboxSize = Math.max(11, Math.round(15.5 * scale));
  const markerGap = Math.max(6, Math.round(8.5 * scale));
  return {
    zoomScale, scale,
    body: halfPoint(bodyBase * zoomScale, 9),
    title: halfPoint(25 * fontScale, 13),
    heading: halfPoint(20 * fontScale, 11.5),
    subheading: halfPoint(17 * fontScale, 10),
    heading4: halfPoint(15.5 * fontScale, 9.5),
    heading5: halfPoint(14.5 * fontScale, 9),
    heading6: halfPoint(13.5 * fontScale, 8.5),
    mono: halfPoint(13.5 * fontScale, 8.5),
    indentStep: Math.max(14, Math.round(22 * scale)),
    monoIndentStep: Math.max(12, Math.round(18 * scale)),
    checklistLeading, checkboxSize, markerGap,
    checklistIndent: checklistLeading + checkboxSize + markerGap,
    bulletIndent: Math.max(16, Math.round(24 * scale)),
    numberedIndent: Math.max(24, Math.round(36 * scale)),
    quoteIndent: Math.max(12, Math.round(18 * scale)),
    monoIndent: Math.max(10, Math.round(14 * scale)),
    lineSpacing: Math.max(2, Math.round(4 * scale)),
    headingLineSpacing: Math.max(2, Math.round(3 * scale)),
    monoLineSpacing: Math.max(2, Math.round(3.5 * scale)),
  };
}

/** CSS custom properties consumed by `.ax-note-editor` for a given font size + zoom. */
export function editorTypographyVars(settings: TypographySettings = {}): Record<string, string> {
  const metrics = resolveTypography(settings);
  const pixel = (value: number) => value + 'px';
  return {
    '--ax-editor-body-size': pixel(metrics.body), '--ax-editor-title-size': pixel(metrics.title), '--ax-editor-heading-size': pixel(metrics.heading),
    '--ax-editor-subheading-size': pixel(metrics.subheading),
    '--ax-editor-heading4-size': pixel(metrics.heading4), '--ax-editor-heading5-size': pixel(metrics.heading5),
    '--ax-editor-heading6-size': pixel(metrics.heading6), '--ax-editor-mono-size': pixel(metrics.mono),
    '--ax-editor-zoom': String(metrics.zoomScale), '--ax-editor-scale': String(metrics.scale),
    '--ax-editor-indent': pixel(metrics.indentStep), '--ax-editor-mono-indent': pixel(metrics.monoIndentStep),
    '--ax-editor-check-leading': pixel(metrics.checklistLeading), '--ax-editor-checkbox': pixel(metrics.checkboxSize), '--ax-editor-marker-gap': pixel(metrics.markerGap),
    '--ax-editor-checklist-inset': pixel(metrics.checklistIndent), '--ax-editor-bullet-inset': pixel(metrics.bulletIndent),
    '--ax-editor-number-inset': pixel(metrics.numberedIndent), '--ax-editor-quote-inset': pixel(metrics.quoteIndent), '--ax-editor-mono-inset': pixel(metrics.monoIndent),
    '--ax-editor-line-space': pixel(metrics.lineSpacing), '--ax-editor-heading-space': pixel(metrics.headingLineSpacing), '--ax-editor-mono-space': pixel(metrics.monoLineSpacing),
  };
}

/** SidebarStore.uiZoomScale constrains chrome independently of rich text. */
function interfaceScale(zoomScale: number): number {
  return Math.min(1.5, Math.max(0.8, zoomScale));
}

function sidebarWidthFactor(scale: number): number {
  return Math.max(0.85, Math.min(1.3, 1 + (scale - 1) * 0.45));
}

export function applyTypography(settings: TypographySettings = {}, root?: HTMLElement): EditorTypography {
  const metrics = resolveTypography(settings);
  const target = root ?? (typeof document === 'undefined' ? undefined : document.documentElement);
  if (!target) return metrics;
  const uiScale = interfaceScale(metrics.zoomScale);
  target.style.setProperty('--ui-scale', String(uiScale));
  target.style.setProperty('--editor-scale', String(metrics.scale));
  const railScale = Math.min(1.18, Math.max(0.88, uiScale));
  target.style.setProperty('--rail-scale', String(railScale));
  target.style.setProperty('--sidebar-width-factor', String(sidebarWidthFactor(uiScale)));
  const sizes: Record<string, number> = {
    '--rail-width': Math.round(62 * railScale),
    '--rail-item-width': Math.round(50 * railScale),
    '--rail-item-height': Math.round(48 * railScale),
    '--rail-row-height': Math.round(52 * railScale),
    '--rail-icon-size': 17 * railScale,
    '--rail-label-size': Math.max(10, Math.min(12, Math.round(10.5 * railScale * 2) / 2)),
    '--tree-row-height': Math.round(30 * Math.min(1.3, Math.max(0.86, uiScale))) + 1,
    '--tree-indent-step': Math.round(14 * Math.min(1.2, Math.max(0.88, uiScale))),
    '--tree-disclosure-width': Math.round(16 * Math.min(1.2, Math.max(0.88, uiScale))),
    '--font-editor-body': metrics.body,
    '--font-editor-title': metrics.title,
    '--font-editor-heading': metrics.heading,
    '--font-editor-subheading': metrics.subheading,
    '--font-editor-heading4': metrics.heading4,
    '--font-editor-heading5': metrics.heading5,
    '--font-editor-heading6': metrics.heading6,
    '--font-editor-mono': metrics.mono,
    '--editor-indent-step': metrics.indentStep,
    '--editor-mono-indent-step': metrics.monoIndentStep,
    '--editor-checklist-leading': metrics.checklistLeading,
    '--editor-checkbox-size': metrics.checkboxSize,
    '--editor-marker-gap': metrics.markerGap,
    '--editor-checklist-indent': metrics.checklistIndent,
    '--editor-bullet-indent': metrics.bulletIndent,
    '--editor-numbered-indent': metrics.numberedIndent,
    '--editor-quote-indent': metrics.quoteIndent,
    '--editor-mono-indent': metrics.monoIndent,
    '--editor-line-spacing': metrics.lineSpacing,
    '--editor-heading-line-spacing': metrics.headingLineSpacing,
    '--editor-mono-line-spacing': metrics.monoLineSpacing,
  };
  for (const [name, size] of Object.entries(sizes)) target.style.setProperty(name, size + 'px');
  return metrics;
}

export interface SidebarMetricOptions {
  zoomScale?: number;
  availableWidth?: number;
  isCanvas?: boolean;
  persistedWidth?: number;
}

export interface SidebarMetrics {
  railWidth: number;
  widthFactor: number;
  minWidth: number;
  maxWidth: number;
  width: number;
}

/** SidebarView.swift/ActivityRailView.swift, including the narrow Pad/Map rule. */
export function resolveSidebarMetrics(options: SidebarMetricOptions = {}): SidebarMetrics {
  const zoom = interfaceScale(normalizedZoom(options.zoomScale));
  const railWidth = Math.round(62 * Math.min(1.18, Math.max(0.88, zoom)));
  const widthFactor = sidebarWidthFactor(zoom);
  const availableWidth = options.availableWidth;
  const viewport = availableWidth !== undefined && Number.isFinite(availableWidth) && availableWidth > 0
    ? availableWidth : undefined;
  // No artificial minimum/maximum distance: the sidebar can be dragged freely from
  // fully collapsed up to the remaining viewport width.
  const minWidth = 0;
  const maxWidth = viewport !== undefined
    ? Math.max(0, Math.floor(viewport - railWidth - 2))
    : 100000;
  const preferred = options.persistedWidth ?? 286;
  const savedWidth = Number.isFinite(preferred) && preferred >= 0 ? preferred : 286;
  const rawWidth = Math.round(savedWidth * widthFactor);
  return { railWidth, widthFactor, minWidth, maxWidth, width: Math.min(Math.max(rawWidth, minWidth), maxWidth) };
}
