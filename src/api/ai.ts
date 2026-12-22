import { Channel, invoke, isTauri } from '@tauri-apps/api/core';

export interface AiConfigView {
  baseUrl: string;
  model: string;
  hasKey: boolean;
  keyHint: string;
  configured: boolean;
}

export interface AiConfigInput {
  baseUrl: string;
  model: string;
  /** Omit to keep the saved key, pass an empty string to clear it. */
  apiKey?: string | null;
}

export interface AiProbeInput {
  baseUrl?: string;
  model?: string;
  apiKey?: string;
}

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** Values accepted by the OpenAI-compatible `reasoning_effort` field. */
export type AiReasoningEffort = 'none' | 'minimal' | 'low' | 'medium' | 'high';

export type AiStreamEvent =
  | { kind: 'delta'; text: string }
  | { kind: 'done'; reason?: string | null; model?: string | null }
  | { kind: 'error'; message: string };

export interface AiTestResult {
  reply: string;
  model: string;
  latencyMs: number;
}

function ensureDesktop(): void {
  if (!isTauri()) throw new Error('AI 助手仅支持 Windows 桌面版 Note。');
}

export async function getAiConfig(): Promise<AiConfigView> {
  ensureDesktop();
  return invoke<AiConfigView>('ai_config_get');
}

export async function saveAiConfig(input: AiConfigInput): Promise<AiConfigView> {
  ensureDesktop();
  return invoke<AiConfigView>('ai_config_set', {
    input: { baseUrl: input.baseUrl, model: input.model, apiKey: input.apiKey ?? null },
  });
}

export async function listAiModels(input: AiProbeInput): Promise<string[]> {
  ensureDesktop();
  return invoke<string[]>('ai_models', {
    input: { baseUrl: input.baseUrl, model: input.model, apiKey: input.apiKey },
  });
}

export async function testAiConnection(input: AiProbeInput): Promise<AiTestResult> {
  ensureDesktop();
  return invoke<AiTestResult>('ai_test', {
    input: { baseUrl: input.baseUrl, model: input.model, apiKey: input.apiKey },
  });
}

/** Streams a chat completion through a Tauri channel. Resolves when the stream ends. */
export async function streamAiChat(
  request: { requestId: string; model?: string; reasoningEffort?: AiReasoningEffort; messages: AiChatMessage[] },
  onEvent: (event: AiStreamEvent) => void,
): Promise<void> {
  ensureDesktop();
  const channel = new Channel<AiStreamEvent>();
  channel.onmessage = onEvent;
  await invoke<void>('ai_chat', {
    requestId: request.requestId,
    model: request.model ?? null,
    reasoningEffort: request.reasoningEffort ?? null,
    messages: request.messages,
    onEvent: channel,
  });
}

export async function abortAiChat(requestId: string): Promise<void> {
  if (!isTauri()) return;
  await invoke<void>('ai_abort', { requestId });
}