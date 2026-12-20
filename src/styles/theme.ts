import { invoke } from '@tauri-apps/api/core';
import { accessibleAccentColor, contrastingAccentColor, normalizeHexColor, parseHexColor, rgbaCss } from './colors';

export type ThemePreference =
  | 'light' | 'dark' | 'system'
  | 'eyecare-green' | 'eyecare-warm' | 'eyecare-mist' | 'eyecare-night'
  | 'feishu';
export type ResolvedTheme = 'light' | 'dark';
export type HostPlatform = 'macos' | 'windows' | 'linux' | 'web';

export interface ThemeOption {
  id: ThemePreference;
  labelZh: string;
  labelEn: string;
  descZh: string;
  descEn: string;
  group: 'base' | 'eyecare' | 'featured';
  /** Base tone the theme settles on; `system` follows the OS. */
  appearance: ResolvedTheme | 'system';
  /** Curated accent paired with the palette; `null` keeps the user's accent color. */
  accent: string | null;
  /** Mini preview swatches: [canvas, panel, ink, accent]. */
  preview: readonly [string, string, string, string];
}

export const THEME_OPTIONS: readonly ThemeOption[] = [
  { id: 'system', labelZh: '跟随系统', labelEn: 'System', descZh: '随系统外观自动切换', descEn: 'Match the operating system', group: 'base', appearance: 'system', accent: null, preview: ['#faf9f6', '#f2f1ed', '#37352f', '#e5a900'] },
  { id: 'light', labelZh: '浅色', labelEn: 'Light', descZh: '经典暖白纸张', descEn: 'Classic warm paper', group: 'base', appearance: 'light', accent: null, preview: ['#ffffff', '#f2f1ed', '#37352f', '#e5a900'] },
  { id: 'dark', labelZh: '深色', labelEn: 'Dark', descZh: '低亮度深灰界面', descEn: 'Dim graphite interface', group: 'base', appearance: 'dark', accent: null, preview: ['#1e1e1f', '#18181a', '#e8e6e1', '#0a84ff'] },
  { id: 'eyecare-green', labelZh: '豆沙绿', labelEn: 'Bean Green', descZh: '经典护眼绿，长时间阅读更轻松', descEn: 'Soft bean-paste green for long reading', group: 'eyecare', appearance: 'light', accent: '#2f8f5b', preview: ['#c7e8cd', '#b5d8bc', '#23352a', '#2f8f5b'] },
  { id: 'eyecare-warm', labelZh: '暖纸', labelEn: 'Warm Paper', descZh: '低蓝光暖米黄，像纸质书页', descEn: 'Low blue-light parchment tone', group: 'eyecare', appearance: 'light', accent: '#b4690e', preview: ['#f6eedb', '#e6d8b8', '#3d3323', '#b4690e'] },
  { id: 'eyecare-mist', labelZh: '雾蓝', labelEn: 'Mist Blue', descZh: '柔雾蓝灰，清爽不刺眼', descEn: 'Calm misty blue-gray', group: 'eyecare', appearance: 'light', accent: '#2e6da4', preview: ['#dce8f2', '#c7d8e7', '#22313f', '#2e6da4'] },
  { id: 'eyecare-night', labelZh: '夜墨', labelEn: 'Night Ink', descZh: '深夜暖墨绿，暗光不刺眼', descEn: 'Warm dark ink for late-night reading', group: 'eyecare', appearance: 'dark', accent: '#4fa97a', preview: ['#1e2422', '#151a18', '#dbe6dd', '#4fa97a'] },
  { id: 'feishu', labelZh: '飞书文档', labelEn: 'Feishu Docs', descZh: '纯净白纸、冷灰侧栏与飞书蓝', descEn: 'Crisp white paper, cool gray panels & Feishu blue', group: 'featured', appearance: 'light', accent: '#3370ff', preview: ['#ffffff', '#f5f6f7', '#1f2329', '#3370ff'] },
];

const THEME_IDS = new Set<string>(THEME_OPTIONS.map(option => option.id));

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === 'string' && THEME_IDS.has(value);
}

export function themeOption(id: ThemePreference): ThemeOption {
  return THEME_OPTIONS.find(option => option.id === id) ?? THEME_OPTIONS[0];
}

/** Curated accent that belongs to a palette; `null` lets the user pick their own. */
export function themeAccent(id: ThemePreference): string | null {
  return themeOption(id).accent;
}

export function effectiveAccentColor(theme: ThemePreference, userAccent: string): string {
  return themeAccent(theme) ?? userAccent;
}

export { applyTypography, editorTypographyVars, resolveTypography, resolveSidebarMetrics } from './typography';
export type { TypographySettings, EditorTypography, SidebarMetricOptions, SidebarMetrics } from './typography';
export {
  EDITOR_TEXT_COLORS, EDITOR_HIGHLIGHTS, FOLDER_COLOR_SWATCHES,
  canonicalEditorTextColor, resolveEditorTextColor, resolveHighlightColors,
  normalizeHexColor, parseHexColor, contrastingAccentColor, accessibleAccentColor,
} from './colors';
export type { ColorScheme, RgbaColor, EditorTextColorPreset, EditorHighlightName } from './colors';

function documentRoot(root?: HTMLElement): HTMLElement | undefined {
  return root ?? (typeof document === 'undefined' ? undefined : document.documentElement);
}

function darkMediaQuery(root?: HTMLElement): MediaQueryList | undefined {
  const view = root?.ownerDocument.defaultView ?? (typeof window === 'undefined' ? undefined : window);
  return view?.matchMedia?.('(prefers-color-scheme: dark)');
}

export function normalizeThemePreference(value: unknown): ThemePreference {
  return isThemePreference(value) ? value : 'system';
}

export function resolveTheme(preference: ThemePreference, systemDark?: boolean): ResolvedTheme {
  const option = themeOption(preference);
  if (option.appearance !== 'system') return option.appearance;
  return (systemDark ?? darkMediaQuery()?.matches ?? false) ? 'dark' : 'light';
}

let lastNativeTheme: string | null = null;

/** No persistence here: settings remain owned by the shared Rust store. */
export function applyTheme(preference: ThemePreference, root?: HTMLElement): ResolvedTheme {
  const target = documentRoot(root);
  const normalized = normalizeThemePreference(preference);
  const resolved = resolveTheme(normalized, darkMediaQuery(target)?.matches);
  if (target) {
    target.dataset.theme = normalized;
    target.dataset.resolvedTheme = resolved;
  }
  // Native window chrome only understands light/dark/system; curated light or
  // dark palettes map onto their resolved tone.
  const nativeAppearance = normalized === 'system' ? 'system' : resolved;
  const nativeKey = `${normalized}:${resolved}`;
  if (!root && typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window && lastNativeTheme !== nativeKey) {
    lastNativeTheme = nativeKey;
    void invoke('set_window_theme', { appearance: nativeAppearance }).catch(() => { lastNativeTheme = null; });
  }
  return resolved;
}

/** Returns a disposer; safe for a React StrictMode effect to install and remove. */
export function watchSystemTheme(
  onChange?: (theme: ResolvedTheme) => void,
  root?: HTMLElement,
): () => void {
  const target = documentRoot(root);
  const query = darkMediaQuery(target);
  if (!query) return () => undefined;
  const update = (): void => {
    if (normalizeThemePreference(target?.dataset.theme) !== 'system') return;
    const resolved = applyTheme('system', root);
    onChange?.(resolved);
  };
  update();
  query.addEventListener('change', update);
  return () => query.removeEventListener('change', update);
}

export function detectHostPlatform(): HostPlatform {
  if (typeof document !== 'undefined') {
    const declared = document.documentElement.dataset.platform;
    if (declared === 'macos' || declared === 'windows' || declared === 'linux' || declared === 'web') return declared;
  }
  if (typeof navigator === 'undefined') return 'web';
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || nav.platform || nav.userAgent;
  if (/mac|iphone|ipad|ipod/i.test(platform)) return 'macos';
  if (/win/i.test(platform)) return 'windows';
  if (/linux/i.test(platform)) return 'linux';
  return 'web';
}

/** OS controls stay native; this only exposes spacing and keyboard hints to CSS. */
export function applyPlatform(platform: HostPlatform = detectHostPlatform(), root?: HTMLElement): HostPlatform {
  const target = documentRoot(root);
  if (target) target.dataset.platform = platform;
  return platform;
}

export function applyAccent(value: string, root?: HTMLElement): string {
  const hex = normalizeHexColor(value) ?? '#E5A900';
  const color = parseHexColor(hex);
  const target = documentRoot(root);
  if (!target || !color) return hex;
  const variables: Record<string, string> = {
    '--notes-accent': hex,
    '--notes-accent-rgb': color.red + ', ' + color.green + ', ' + color.blue,
    '--notes-accent-ink-light': accessibleAccentColor(hex, 'light'),
    '--notes-accent-ink-dark': accessibleAccentColor(hex, 'dark'),
    '--notes-on-accent': contrastingAccentColor(hex),
    '--notes-on-accent-secondary': contrastingAccentColor(hex, true),
    '--notes-selection': rgbaCss(color, 0.24),
    '--notes-selection-border': rgbaCss(color, 0.55),
    '--notes-sidebar-selection': rgbaCss(color, 0.14),
    '--notes-sidebar-selection-border': rgbaCss(color, 0.32),
    '--notes-rail-selection': rgbaCss(color, 0.15),
    '--editor-accent-light': accessibleAccentColor(hex, 'light'),
    '--editor-accent-dark': accessibleAccentColor(hex, 'dark'),
  };
  for (const [name, colorValue] of Object.entries(variables)) target.style.setProperty(name, colorValue);
  return hex;
}
