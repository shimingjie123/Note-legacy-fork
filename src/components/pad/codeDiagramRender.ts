/**
 * Code Diagram rendering pipeline (Mermaid + theme system + CSP-safe SVG styling).
 *
 * Why this file exists:
 * Tauri's desktop WebView runs with a strict Content-Security-Policy that carries a
 * per-launch `nonce-…` in `style-src`. Per CSP3 the presence of a nonce makes
 * `'unsafe-inline'` ineffective, so the `<style>` element that Mermaid embeds inside
 * every rendered SVG is silently blocked. Shapes then fall back to the SVG default
 * fill (solid black) and labels disappear — every diagram looked like a black blob
 * in the installed desktop app while the browser dev server looked fine.
 *
 * Fix: after rendering we parse the SVG's scoped stylesheet into a constructable
 * CSSStyleSheet and append it to `document.adoptedStyleSheets`. CSSOM-created sheets
 * are exempt from `style-src`, are scoped by Mermaid's unique `#note-pad-mmd-N`
 * prefix, and keep the original `<style>` inside the markup for standalone
 * SVG export, `<img>` embeds and PNG rasterization.
 */

import type { MermaidConfig } from 'mermaid';

export type DiagramTheme = 'warm' | 'default' | 'neutral' | 'forest' | 'dark';

export interface DiagramThemeInfo {
  id: DiagramTheme;
  labelZh: string;
  labelEn: string;
  descZh: string;
  descEn: string;
  isDark: boolean;
  /** Canvas (paper) background behind the diagram. */
  canvasBg: string;
  /** Dot-grid colour on the canvas. */
  canvasDot: string;
  /** Dot grid cell size in px. */
  canvasDotSize: string;
  /** Colours used by the theme swatch preview. */
  swatch: [string, string, string, string];
}

export const PAD_DIAGRAM_THEMES: readonly DiagramThemeInfo[] = [
  {
    id: 'warm', labelZh: '暖纸', labelEn: 'Warm', descZh: '暖白纸感 · 琥珀描边', descEn: 'Warm paper with amber strokes',
    isDark: false, canvasBg: '#F7F4EE', canvasDot: 'rgba(120, 96, 48, 0.16)', canvasDotSize: '22px',
    swatch: ['#FAF8F4', '#FFFDF7', '#C68A12', '#1F1D19'],
  },
  {
    id: 'default', labelZh: '经典', labelEn: 'Classic', descZh: '晴空蓝 · 清晰商务', descEn: 'Crisp blue business look',
    isDark: false, canvasBg: '#F3F5FA', canvasDot: 'rgba(37, 99, 235, 0.10)', canvasDotSize: '22px',
    swatch: ['#EFF6FF', '#FFFFFF', '#3B82F6', '#1E293B'],
  },
  {
    id: 'neutral', labelZh: '极简', labelEn: 'Minimal', descZh: '黑白灰 · 飞书式克制', descEn: 'Monochrome, Feishu-style calm',
    isDark: false, canvasBg: '#F6F6F6', canvasDot: 'rgba(0, 0, 0, 0.07)', canvasDotSize: '22px',
    swatch: ['#FFFFFF', '#F3F4F6', '#64748B', '#111827'],
  },
  {
    id: 'forest', labelZh: '森系', labelEn: 'Forest', descZh: '青翠自然 · 清新护眼', descEn: 'Fresh botanical greens',
    isDark: false, canvasBg: '#F2F7F0', canvasDot: 'rgba(22, 101, 52, 0.13)', canvasDotSize: '22px',
    swatch: ['#F0FDF4', '#DCFCE7', '#16A34A', '#14532D'],
  },
  {
    id: 'dark', labelZh: '暗夜', labelEn: 'Dark', descZh: '深色画布 · 夜间专注', descEn: 'Deep charcoal canvas',
    isDark: true, canvasBg: '#1B1A17', canvasDot: 'rgba(255, 255, 255, 0.09)', canvasDotSize: '22px',
    swatch: ['#1B1A17', '#26231D', '#D9A13B', '#F2ECDF'],
  },
];

const THEME_MAP = new Map<DiagramTheme, DiagramThemeInfo>(PAD_DIAGRAM_THEMES.map(info => [info.id, info]));

export function isDiagramTheme(value: unknown): value is DiagramTheme {
  return typeof value === 'string' && THEME_MAP.has(value as DiagramTheme);
}

export function getDiagramThemeInfo(theme: DiagramTheme): DiagramThemeInfo {
  return THEME_MAP.get(theme) ?? PAD_DIAGRAM_THEMES[0];
}

interface Palette {
  isDark: boolean;
  pageBg: string;
  main: string;
  mainText: string;
  mainBorder: string;
  line: string;
  secondary: string;
  tertiary: string;
  clusterBg: string;
  clusterBorder: string;
  edgeLabelBg: string;
  noteBg: string;
  noteBorder: string;
  noteText: string;
  task: string;
  taskBorder: string;
  taskActive: string;
  taskActiveBorder: string;
  taskDone: string;
  taskDoneBorder: string;
  crit: string;
  critBorder: string;
  grid: string;
  series: string[];
  quadrants: [string, string, string, string];
  sequenceNumberBg: string;
  sequenceNumberText: string;
  labelBoxBg: string;
}

const PALETTES: Record<DiagramTheme, Palette> = {
  warm: {
    isDark: false,
    pageBg: '#FAF8F4', main: '#FFFDF7', mainText: '#1F1D19', mainBorder: '#C68A12', line: '#8A7350',
    secondary: '#F3EFE6', tertiary: '#FEF3C7', clusterBg: '#FFFEFB', clusterBorder: '#D9CFBC', edgeLabelBg: '#F7F4EC',
    noteBg: '#FEF3C7', noteBorder: '#D9A13B', noteText: '#1F1D19',
    task: '#FBE7BC', taskBorder: '#C68A12', taskActive: '#F6C667', taskActiveBorder: '#B45309',
    taskDone: '#E9E3D5', taskDoneBorder: '#9A8F7A', crit: '#FBD5D5', critBorder: '#C53030', grid: '#E8DFCF',
    series: ['#D9973F', '#5E9C8F', '#5B8DB8', '#C77B9A', '#9B86C9', '#7FA37C', '#D4775E', '#8C7A5B'],
    quadrants: ['#FEF3C7', '#DBEAFE', '#F1ECE1', '#DCFCE7'],
    sequenceNumberBg: '#B47A0C', sequenceNumberText: '#FFFFFF', labelBoxBg: '#F3EFE6',
  },
  default: {
    isDark: false,
    pageBg: '#FFFFFF', main: '#EFF6FF', mainText: '#1E293B', mainBorder: '#3B82F6', line: '#64748B',
    secondary: '#F1F5F9', tertiary: '#DBEAFE', clusterBg: '#F8FAFC', clusterBorder: '#CBD5E1', edgeLabelBg: '#FFFFFF',
    noteBg: '#FEF9C3', noteBorder: '#EAB308', noteText: '#1E293B',
    task: '#BFDBFE', taskBorder: '#3B82F6', taskActive: '#93C5FD', taskActiveBorder: '#1D4ED8',
    taskDone: '#E2E8F0', taskDoneBorder: '#64748B', crit: '#FECACA', critBorder: '#DC2626', grid: '#E2E8F0',
    series: ['#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#06B6D4', '#EC4899', '#64748B'],
    quadrants: ['#DBEAFE', '#DCFCE7', '#F1F5F9', '#FEF3C7'],
    sequenceNumberBg: '#2563EB', sequenceNumberText: '#FFFFFF', labelBoxBg: '#E2E8F0',
  },
  neutral: {
    isDark: false,
    pageBg: '#FFFFFF', main: '#FFFFFF', mainText: '#111827', mainBorder: '#94A3B8', line: '#64748B',
    secondary: '#F3F4F6', tertiary: '#E5E7EB', clusterBg: '#FAFAFA', clusterBorder: '#D1D5DB', edgeLabelBg: '#FFFFFF',
    noteBg: '#F3F4F6', noteBorder: '#9CA3AF', noteText: '#111827',
    task: '#D1D5DB', taskBorder: '#6B7280', taskActive: '#9CA3AF', taskActiveBorder: '#374151',
    taskDone: '#F3F4F6', taskDoneBorder: '#9CA3AF', crit: '#FEE2E2', critBorder: '#B91C1C', grid: '#E5E7EB',
    series: ['#475569', '#0F766E', '#9A6B16', '#B45309', '#64748B', '#7C3AED', '#BE123C', '#94A3B8'],
    quadrants: ['#F3F4F6', '#FFFFFF', '#FAFAFA', '#E5E7EB'],
    sequenceNumberBg: '#374151', sequenceNumberText: '#FFFFFF', labelBoxBg: '#F3F4F6',
  },
  forest: {
    isDark: false,
    pageBg: '#FFFFFF', main: '#F0FDF4', mainText: '#14532D', mainBorder: '#16A34A', line: '#4D7C5F',
    secondary: '#DCFCE7', tertiary: '#BBF7D0', clusterBg: '#F7FBF5', clusterBorder: '#B7DFC0', edgeLabelBg: '#F4FAF2',
    noteBg: '#FEF9C3', noteBorder: '#CA8A04', noteText: '#14532D',
    task: '#BBF7D0', taskBorder: '#16A34A', taskActive: '#86EFAC', taskActiveBorder: '#15803D',
    taskDone: '#DCE7DC', taskDoneBorder: '#6B8F75', crit: '#FECACA', critBorder: '#B91C1C', grid: '#D6E9D8',
    series: ['#16A34A', '#0D9488', '#65A30D', '#0891B2', '#4D7C0F', '#059669', '#CA8A04', '#3F6212'],
    quadrants: ['#DCFCE7', '#D1FAE5', '#F7FBF5', '#FEF9C3'],
    sequenceNumberBg: '#15803D', sequenceNumberText: '#FFFFFF', labelBoxBg: '#DCFCE7',
  },
  dark: {
    isDark: true,
    pageBg: '#1B1A17', main: '#26231D', mainText: '#F2ECDF', mainBorder: '#C9993F', line: '#A8A296',
    secondary: '#2E2A23', tertiary: '#3B3222', clusterBg: '#221F1A', clusterBorder: '#4A4335', edgeLabelBg: '#221F1A',
    noteBg: '#3B3222', noteBorder: '#C9993F', noteText: '#F2ECDF',
    task: '#4A3B1E', taskBorder: '#C9993F', taskActive: '#6B5320', taskActiveBorder: '#E0B050',
    taskDone: '#33302A', taskDoneBorder: '#7C7668', crit: '#5B2323', critBorder: '#E06C6C', grid: '#3B372E',
    series: ['#E0A84A', '#4FB3A5', '#6EA8E0', '#E08BB0', '#A893E0', '#8CC084', '#E0885E', '#B9AE94'],
    quadrants: ['#3A3222', '#22303F', '#2A2823', '#223326'],
    sequenceNumberBg: '#C9993F', sequenceNumberText: '#1B1A17', labelBoxBg: '#2E2A23',
  },
};

function clampHexText(series: string[], isDark: boolean): string[] {
  // Text on coloured pie slices / git branches: white on saturated light-theme colours, near-black on dark-theme pastels.
  return series.map(() => (isDark ? '#1B1A17' : '#FFFFFF'));
}

function parseHex(hex: string): [number, number, number] | null {
  const value = hex.replace('#', '').trim();
  if (value.length === 3) {
    return [parseInt(value[0] + value[0], 16), parseInt(value[1] + value[1], 16), parseInt(value[2] + value[2], 16)];
  }
  if (value.length === 6) {
    return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
  }
  return null;
}

function mixHex(color: string, target: string, weightOfTarget: number): string {
  const a = parseHex(color);
  const b = parseHex(target);
  if (!a || !b) return color;
  const w = Math.min(1, Math.max(0, weightOfTarget));
  const channel = (i: number) => Math.round(a[i] * (1 - w) + b[i] * w).toString(16).padStart(2, '0');
  return `#${channel(0)}${channel(1)}${channel(2)}`;
}

function buildThemeVariables(p: Palette): Record<string, string> {
  const series = p.series;
  const onSeries = clampHexText(series, p.isDark);
  const vars: Record<string, string> = {
    darkMode: p.isDark ? 'true' : 'false',
    background: p.pageBg,
    mainBkg: p.main,
    primaryColor: p.main,
    primaryTextColor: p.mainText,
    primaryBorderColor: p.mainBorder,
    secondaryColor: p.secondary,
    secondaryTextColor: p.mainText,
    secondaryBorderColor: p.line,
    tertiaryColor: p.tertiary,
    tertiaryTextColor: p.mainText,
    tertiaryBorderColor: p.line,
    lineColor: p.line,
    textColor: p.mainText,
    titleColor: p.mainText,
    nodeTextColor: p.mainText,
    clusterBkg: p.clusterBg,
    clusterBorder: p.clusterBorder,
    edgeLabelBackground: p.edgeLabelBg,
    labelBackgroundColor: p.edgeLabelBg,
    labelTextColor: p.mainText,
    // Notes
    noteBkgColor: p.noteBg,
    noteBorderColor: p.noteBorder,
    noteTextColor: p.noteText,
    // Sequence
    actorBkg: p.main,
    actorBorder: p.mainBorder,
    actorTextColor: p.mainText,
    actorLineColor: p.clusterBorder,
    signalColor: p.line,
    signalTextColor: p.mainText,
    labelBoxBkgColor: p.labelBoxBg,
    labelBoxBorderColor: p.mainBorder,
    loopTextColor: p.mainText,
    activationBkgColor: p.tertiary,
    activationBorderColor: p.mainBorder,
    sequenceNumberColor: p.sequenceNumberText,
    // Alt / loop sections
    sectionBkgColor: p.pageBg,
    altSectionBkgColor: p.clusterBg,
    sectionBkgColor2: p.pageBg,
    // Gantt
    gridColor: p.grid,
    taskBkgColor: p.task,
    taskBorderColor: p.taskBorder,
    activeTaskBkgColor: p.taskActive,
    activeTaskBorderColor: p.taskActiveBorder,
    doneTaskBkgColor: p.taskDone,
    doneTaskBorderColor: p.taskDoneBorder,
    critBkgColor: p.crit,
    critBorderColor: p.critBorder,
    taskTextColor: p.mainText,
    taskTextDarkColor: p.mainText,
    taskTextLightColor: p.mainText,
    taskTextOutsideColor: p.mainText,
    taskTextClickableColor: p.isDark ? '#E0B050' : '#8A5A00',
    todayLineColor: p.isDark ? '#F08A5C' : '#C2410C',
    // Class / state / ER
    classText: p.mainText,
    stateBkg: p.main,
    stateBorder: p.mainBorder,
    stateLabelColor: p.mainText,
    transitionColor: p.line,
    transitionLabelColor: p.mainText,
    compositeBackground: p.clusterBg,
    compositeTitleBackground: p.secondary,
    innerEndBackground: p.mainText,
    specialStateColor: p.mainBorder,
    attributeBackgroundColorOdd: p.main,
    attributeBackgroundColorEven: p.clusterBg,
    fillColor: p.clusterBg,
    // Pie
    pieTitleTextColor: p.mainText,
    pieSectionTextColor: p.isDark ? '#1B1A17' : '#FFFFFF',
    pieLegendTextColor: p.mainText,
    pieStrokeColor: p.isDark ? '#221F1A' : '#FFFFFF',
    pieStrokeWidth: '2px',
    pieOuterStrokeWidth: '1.5px',
    pieOuterStrokeColor: p.clusterBorder,
    pieOpacity: '1',
    // Quadrant
    quadrant1Fill: p.quadrants[0],
    quadrant2Fill: p.quadrants[1],
    quadrant3Fill: p.quadrants[2],
    quadrant4Fill: p.quadrants[3],
    quadrant1TextFill: p.mainText,
    quadrant2TextFill: p.mainText,
    quadrant3TextFill: p.mainText,
    quadrant4TextFill: p.mainText,
    quadrantPointFill: p.mainBorder,
    quadrantPointTextFill: p.mainText,
    quadrantXAxisTextFill: p.mainText,
    quadrantYAxisTextFill: p.mainText,
    quadrantTitleFill: p.mainText,
    quadrantInternalBorderStrokeFill: p.clusterBorder,
    quadrantExternalBorderStrokeFill: p.clusterBorder,
    // C4
    personBkg: p.main,
    personBorder: p.mainBorder,
    personTextColor: p.mainText,
    systemBkg: p.secondary,
    systemBorder: p.mainBorder,
    systemTextColor: p.mainText,
    containerBkg: p.clusterBg,
    containerBorder: p.clusterBorder,
    containerTextColor: p.mainText,
    componentBkg: p.main,
    componentBorder: p.mainBorder,
    componentTextColor: p.mainText,
    externalPersonBkg: p.secondary,
    externalPersonBorder: p.clusterBorder,
    externalSystemBkg: p.clusterBg,
    externalSystemBorder: p.clusterBorder,
    boundaryBackground: p.clusterBg,
    boundaryBorder: p.clusterBorder,
  };
  for (let i = 0; i < 8; i += 1) {
    const color = series[i % series.length];
    vars[`git${i}`] = color;
    vars[`gitBranchLabel${i}`] = onSeries[i % onSeries.length];
    vars[`pie${i + 1}`] = color;
  }
  // Timeline, journey and other cScale-driven diagrams: soft pastel fills + deep, readable labels.
  for (let i = 0; i < 12; i += 1) {
    const base = series[i % series.length];
    const fill = p.isDark ? mixHex(base, p.pageBg, 0.78) : mixHex(base, '#FFFFFF', 0.82);
    const label = p.isDark ? p.mainText : mixHex(base, '#1A1A1A', 0.35);
    vars[`cScale${i}`] = fill;
    vars[`cScaleLabel${i}`] = label;
    vars[`cScalePeer${i}`] = label;
    vars[`cScalePeerText${i}`] = label;
  }
  vars.gitInv0 = p.isDark ? '#1B1A17' : '#FFFFFF';
  vars.commitLabelColor = p.mainText;
  vars.commitLabelBackground = p.secondary;
  vars.tagLabelColor = p.isDark ? '#1B1A17' : '#FFFFFF';
  vars.tagLabelBackground = p.mainBorder;
  vars.tagLabelBorder = p.mainBorder;
  vars.gitBranchLabelColor = '#FFFFFF';
  return vars;
}

interface ThemeExtras {
  flowchart: Record<string, unknown>;
  sequence: Record<string, unknown>;
  gantt: Record<string, unknown>;
  pie: Record<string, unknown>;
  er: Record<string, unknown>;
  xyChart: Record<string, unknown>;
  journey: Record<string, unknown>;
  timeline: Record<string, unknown>;
  sankey: Record<string, unknown>;
  quadrant: Record<string, unknown>;
  themeCSS?: string;
}

function buildExtras(p: Palette): ThemeExtras {
  return {
    flowchart: {
      htmlLabels: true,
      curve: 'basis',
      padding: 16,
      nodeSpacing: 52,
      rankSpacing: 56,
      diagramPadding: 12,
      wrappingWidth: 320,
      useMaxWidth: false,
      subGraphTitleMargin: { top: 8, bottom: 14 },
    },
    sequence: {
      useMaxWidth: false,
      wrap: true,
      width: 168,
      height: 56,
      boxMargin: 10,
      boxTextMargin: 6,
      noteMargin: 12,
      messageMargin: 38,
      mirrorActors: false,
      bottomMarginAdj: 6,
      diagramMarginX: 14,
      diagramMarginY: 14,
      actorMargin: 58,
      actorFontSize: 14,
      noteFontSize: 13,
      messageFontSize: 13,
      wrapPadding: 12,
    },
    gantt: {
      useMaxWidth: false,
      fontSize: 13,
      sectionFontSize: 13,
      barHeight: 26,
      barGap: 8,
      topPadding: 52,
      leftPadding: 110,
      rightPadding: 28,
      gridLineStartPadding: 36,
    },
    pie: {
      useMaxWidth: false,
      textPosition: 0.62,
    },
    er: {
      useMaxWidth: false,
      diagramPadding: 12,
      fontSize: 13,
      minEntityWidth: 100,
      entityPadding: 16,
      stroke: p.mainBorder,
      fill: p.main,
    },
    xyChart: {
      width: 720,
      height: 420,
      titleFontSize: 16,
      titlePadding: 12,
      showDataLabel: true,
      xAxis: { labelFontSize: 13, titleFontSize: 13, labelPadding: 6 },
      yAxis: { labelFontSize: 13, titleFontSize: 13, labelPadding: 6 },
      chartOrientation: 'vertical',
      plotReservedSpacePercent: 46,
    },
    journey: { useMaxWidth: false, diagramMarginX: 12, diagramMarginY: 12, taskMargin: 46, actorMargin: 34, boxMargin: 10 },
    timeline: { useMaxWidth: false, disableMulticolor: false, padding: 12 },
    sankey: { useMaxWidth: false, width: 860, height: 420, nodeAlignment: 'justify', linkColor: 'gradient', showValues: true },
    quadrant: {
      pointRadius: 5,
      textSize: 13,
      titleTopMargin: 10,
      quadrantPadding: 8,
      xAxisLabelFontSize: 13,
      yAxisLabelFontSize: 13,
      quadrantLabelFontSize: 14,
      useMaxWidth: false,
    },
    themeCSS: [
      `.label, .nodeLabel, .edgeLabel, .cluster-label, text { font-weight: 500; }`,
      `.node rect, .node polygon, .node circle, .node ellipse, .node path { stroke-width: 1.4px; }`,
      `.edgeLabel { font-weight: 500; }`,
      `.messageText { font-weight: 500; }`,
      `.sectionTitle, .titleText { font-weight: 600; }`,
      // Timeline axes / lifelines follow the theme line colour instead of hard black.
      `.node-line--1, .lineWrapper line { stroke: ${p.line} !important; }`,
      `.timeline-node text, .timeline-node tspan { fill: ${p.mainText}; }`,
      // Journey tasks & sections: pastel fills from the theme's cScale instead of near-white grays.
      ...Array.from({ length: 12 }, (_, i) => {
        const base = p.series[i % p.series.length];
        const fill = p.isDark ? mixHex(base, p.pageBg, 0.78) : mixHex(base, '#FFFFFF', 0.82);
        const stroke = p.isDark ? mixHex(base, p.pageBg, 0.42) : mixHex(base, '#FFFFFF', 0.42);
        return `.task-type-${i}, .section-type-${i} { fill: ${fill} !important; stroke: ${stroke} !important; }`;
      }),
      // Packet header blocks
      `.packetBlock { fill: ${p.main} !important; stroke: ${p.mainBorder} !important; }`,
      `.packetTitle { fill: ${p.mainText} !important; }`,
      `.packetLabel { fill: ${p.mainText} !important; }`,
      `.packetByte { fill: ${p.line} !important; }`,
    ].join('\n'),
  };
}

/** Builds the complete Mermaid initialize() config for a studio theme. */
export function buildMermaidConfig(theme: DiagramTheme): MermaidConfig {
  const palette = PALETTES[theme] ?? PALETTES.warm;
  const vars = buildThemeVariables(palette);
  const extras = buildExtras(palette);
  const { themeCSS, ...diagramConfig } = extras;
  const xy = {
    backgroundColor: 'transparent',
    titleColor: palette.mainText,
    xAxisLabelColor: palette.mainText,
    xAxisTitleColor: palette.mainText,
    xAxisTickColor: palette.line,
    xAxisLineColor: palette.line,
    yAxisLabelColor: palette.mainText,
    yAxisTitleColor: palette.mainText,
    yAxisTickColor: palette.line,
    yAxisLineColor: palette.line,
    plotColorPalette: palette.series.slice(0, 4).join(', '),
  };
  return {
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    look: 'classic',
    fontFamily: '"PingFang SC", "Microsoft YaHei", "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif',
    fontSize: 14,
    themeVariables: { ...vars, xyChart: xy },
    themeCSS,
    ...diagramConfig,
  } as unknown as MermaidConfig;
}

/** Canvas colour used as PNG export backdrop for the active theme. */
export function themeExportBackground(theme: DiagramTheme): string {
  return getDiagramThemeInfo(theme).canvasBg;
}

// ---------------------------------------------------------------------------
// CSP-safe SVG style adoption
// ---------------------------------------------------------------------------

let adoptedSheets: CSSStyleSheet[] = [];

function extractSvgStyleText(svgMarkup: string): string {
  let css = '';
  const re = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(svgMarkup))) css += '\n' + match[1];
  return css.trim();
}

function supportsConstructableStyleSheets(): boolean {
  return typeof CSSStyleSheet !== 'undefined'
    && typeof CSSStyleSheet.prototype.replaceSync === 'function'
    && Array.isArray(document.adoptedStyleSheets);
}

/**
 * Activates the scoped stylesheet embedded in a rendered SVG document so it also
 * applies in WebViews whose CSP blocks inline `<style>` elements (Tauri desktop).
 * Harmless in browsers that already apply the inline style.
 */
export function adoptSvgScopedStyles(svgMarkup: string, options: { keepPrevious?: boolean } = {}): void {
  if (!supportsConstructableStyleSheets()) return;
  const css = extractSvgStyleText(svgMarkup);
  if (!css) {
    if (!options.keepPrevious) releaseAdoptedSvgStyles();
    return;
  }
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    const previous = options.keepPrevious ? adoptedSheets : [];
    if (!options.keepPrevious) releaseAdoptedSvgStyles();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    adoptedSheets = [...previous, sheet];
  } catch {
    // Keep the SVG's own inline <style> as the fallback path.
  }
}

export function releaseAdoptedSvgStyles(): void {
  if (adoptedSheets.length === 0) return;
  const stale = adoptedSheets;
  adoptedSheets = [];
  try {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(entry => !stale.includes(entry));
  } catch {
    // ignore
  }
}

/**
 * Mermaid also positions some labels/shapes through inline `style="…"` attributes
 * (C4 shapes, state/ER/class HTML labels, requirement notes…). A nonce-based CSP
 * blocks those attributes as well, so elements silently lose `display: table`,
 * `fill`, `color`, … We re-apply every blocked declaration through CSSOM
 * (`style.cssText = attr`), which is not subject to `style-src`.
 * Returns the number of repaired elements.
 */
export function restoreBlockedInlineStyles(root: ParentNode | null): number {
  if (!root) return 0;
  let repaired = 0;
  root.querySelectorAll<HTMLElement | SVGElement>('[style]').forEach((el) => {
    const raw = el.getAttribute('style');
    if (!raw || !raw.trim()) return;
    const decl = (el as HTMLElement).style;
    // A parsed & applied inline style has declarations; a CSP-blocked one is empty.
    if (!decl || decl.length > 0) return;
    try {
      decl.cssText = raw;
      if (decl.length > 0) repaired += 1;
    } catch {
      // ignore malformed declarations
    }
  });
  return repaired;
}

/**
 * Gives the rendered Mermaid SVG crisp integer dimensions from its viewBox so the
 * studio canvas can size and fit it deterministically.
 */
export function normalizeRenderedSvg(svgMarkup: string): string {
  const vbMatch = svgMarkup.match(/viewBox="[\s\d.eE+-]+\s+[\s\d.eE+-]+\s+([\d.eE+-]+)\s+([\d.eE+-]+)"/);
  if (!vbMatch) return svgMarkup;
  const vbW = Math.ceil(Number(vbMatch[1]));
  const vbH = Math.ceil(Number(vbMatch[2]));
  if (!Number.isFinite(vbW) || !Number.isFinite(vbH) || vbW <= 0 || vbH <= 0) return svgMarkup;
  return svgMarkup.replace(/<svg\b([^>]*)>/, (_m, attrs: string) => {
    const cleaned = attrs
      .replace(/\s+width="[^"]*"/g, '')
      .replace(/\s+height="[^"]*"/g, '')
      .replace(/\s+style="[^"]*"/g, '');
    return `<svg${cleaned} width="${vbW}" height="${vbH}">`;
  });
}

export interface DiagramDiagnostic {
  /** One-line Chinese/English headline for the diagnostics card. */
  summary: string;
  /** Raw parser output, cleaned up for display. */
  detail: string;
  /** 1-based source line when the parser reported one. */
  line: number | null;
}

/** Turns noisy Mermaid parser exceptions into a compact, human-readable diagnostic. */
export function describeDiagramError(rawError: string, isChinese: boolean): DiagramDiagnostic {
  const raw = (rawError || '').replace(/\r/g, '').trim();
  let line: number | null = null;
  const lineMatch = raw.match(/(?:Parse error on line|Syntax error in text[^\d]*line|line)\s*(\d+)/i) || raw.match(/第\s*(\d+)\s*行/);
  if (lineMatch) {
    const parsed = Number(lineMatch[1]);
    if (Number.isFinite(parsed) && parsed > 0) line = parsed;
  }
  let detail = raw
    .split('\n')
    .map(entry => entry.replace(/\t/g, '  ').trimEnd())
    .filter(entry => entry.trim().length > 0 && !/^mermaid version/i.test(entry.trim()))
    .slice(0, 8)
    .join('\n')
    .trim();
  if (detail.length > 520) detail = detail.slice(0, 520) + '…';
  if (!detail) detail = raw.slice(0, 300);
  const summary = line !== null
    ? (isChinese ? `第 ${line} 行附近有语法错误` : `Syntax problem near line ${line}`)
    : (isChinese ? '图表语法有误，暂时无法渲染' : 'The diagram could not be rendered');
  return { summary, detail, line };
}

/** Removes rendering leftovers Mermaid drops into <body> when parsing fails. */
export function cleanupMermaidArtifacts(id: string): void {
  document.getElementById(`d${id}`)?.remove();
  document.getElementById(id)?.remove();
}