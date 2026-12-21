import { useSyncExternalStore } from 'react';
import { getAiConfig } from '../../api/ai';
import type { AiConfigView } from '../../api/ai';

export interface AiConfigState {
  loaded: boolean;
  config: AiConfigView | null;
  error: string | null;
}

let state: AiConfigState = { loaded: false, config: null, error: null };
const listeners = new Set<() => void>();
let inflight: Promise<void> | null = null;

function publish(next: AiConfigState): void {
  state = next;
  listeners.forEach(listener => listener());
}

export function reloadAiConfig(): Promise<void> {
  if (inflight) return inflight;
  inflight = getAiConfig()
    .then(config => publish({ loaded: true, config, error: null }))
    .catch((error: unknown) => publish({ loaded: true, config: null, error: error instanceof Error ? error.message : String(error) }))
    .finally(() => { inflight = null; });
  return inflight;
}

export function cacheAiConfig(config: AiConfigView): void {
  publish({ loaded: true, config, error: null });
}

/** Local model servers (Ollama, LM Studio…) usually accept requests without an API key. */
export function isLocalAiBaseUrl(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

export function isAiReady(config: AiConfigView | null): boolean {
  return !!config && config.configured && (config.hasKey || isLocalAiBaseUrl(config.baseUrl));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useAiConfigState(): AiConfigState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}