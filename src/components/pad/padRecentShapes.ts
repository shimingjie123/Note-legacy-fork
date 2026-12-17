export const PAD_RECENT_SHAPES_KEY = 'note.pad.recentShapes.v1';
export const PAD_RECENT_SHAPES_EVENT = 'note:pad-shape-used';
const MAX_RECENT = 12;

export function readRecentPadShapes(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PAD_RECENT_SHAPES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string').slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

export function recordRecentPadShape(kind: string): void {
  if (typeof window === 'undefined' || !kind) return;
  const next = [kind, ...readRecentPadShapes().filter(item => item !== kind)].slice(0, MAX_RECENT);
  try {
    window.localStorage.setItem(PAD_RECENT_SHAPES_KEY, JSON.stringify(next));
  } catch {
    // Storage may be unavailable (private mode); recent components simply stay empty.
  }
  window.dispatchEvent(new CustomEvent(PAD_RECENT_SHAPES_EVENT, { detail: { kind } }));
}