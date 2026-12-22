import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  AlertCircle, ArrowDown, Check, Copy, FileText, LoaderCircle, RefreshCw, Send, Settings2, Sparkles, Square, Trash2, X,
} from 'lucide-react';
import { abortAiChat, listAiModels, streamAiChat } from '../../api/ai';
import type { AiChatMessage, AiReasoningEffort } from '../../api/ai';
import { InlineMarkdown } from '../editor/InlineMarkdown';
import { useLanguage } from '../common/useLanguage';
import { writeClipboardText } from '../common/clipboard';
import { useActiveAiDocument, onAiAction } from './aiContext';
import type { AiActionRequest, AiApplyMode, AiDocumentAdapter, AiQuickAction } from './aiContext';
import { isAiReady, reloadAiConfig, useAiConfigState } from './aiConfigStore';
import {
  QUICK_ACTIONS, buildChatMessages, buildQuickActionMessages, chatChipsFor,
} from './aiPrompts';
import './ai-assistant.css';

interface DockMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  status?: 'streaming' | 'done' | 'error' | 'stopped';
  error?: string;
  meta?: string;
  action?: AiQuickAction;
  model?: string;
  applied?: AiApplyMode;
  /** Input snapshot used to regenerate this assistant reply. */
  retry?: { messages: AiChatMessage[]; model: string; reasoningEffort?: AiReasoningEffort };
}

type AiEffortChoice = 'auto' | AiReasoningEffort;

const MODEL_STORAGE_KEY = 'note.ai.model';
const EFFORT_STORAGE_KEY = 'note.ai.reasoningEffort';
const CONTEXT_STORAGE_KEY = 'note.ai.includeContext';

const EFFORT_CHOICES: Array<{ value: AiEffortChoice; labelZh: string; labelEn: string; hintZh: string; hintEn: string }> = [
  { value: 'auto', labelZh: '自动', labelEn: 'Auto', hintZh: '不指定思考强度，由模型服务默认决定', hintEn: 'Leave effort to the model provider default' },
  { value: 'none', labelZh: '关闭', labelEn: 'Off', hintZh: '尽量关闭思考，响应更快（仅部分模型支持）', hintEn: 'Disable reasoning for faster replies (supported models only)' },
  { value: 'low', labelZh: '低', labelEn: 'Low', hintZh: '速度优先，适合格式整理与简单问答', hintEn: 'Faster replies for cleanup and simple questions' },
  { value: 'medium', labelZh: '中', labelEn: 'Medium', hintZh: '速度与质量均衡', hintEn: 'Balanced speed and quality' },
  { value: 'high', labelZh: '高', labelEn: 'High', hintZh: '更深推理，耗时更长', hintEn: 'Deeper reasoning, slower replies' },
];

function readEffortChoice(): AiEffortChoice {
  const raw = readStorage(EFFORT_STORAGE_KEY, 'auto');
  return EFFORT_CHOICES.some(choice => choice.value === raw) ? raw as AiEffortChoice : 'auto';
}

function readStorage(key: string, fallback: string): string {
  try { return window.localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}

function writeStorage(key: string, value: string): void {
  try { window.localStorage.setItem(key, value); } catch { /* storage may be unavailable */ }
}

function toast(message: string): void {
  window.dispatchEvent(new CustomEvent('note:toast', { detail: { message } }));
}

function newMessageId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : String(Date.now()) + Math.random();
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error ?? '未知错误');
}

const DEFAULT_MODE_LABELS: Record<AiApplyMode, [string, string]> = {
  replace: ['替换原文', 'Replace'],
  insert: ['插入到文档', 'Insert into document'],
  append: ['追加到末尾', 'Append to document'],
};

export interface AiAssistantDockProps {
  open: boolean;
  width: number;
  maxWidth: number;
  defaultWidth: number;
  onWidthChange: (width: number) => void;
  onClose: () => void;
  /** Opens Settings; the optional tab index jumps straight to the AI section. */
  onOpenSettings: (tab?: number) => void;
}

export function AiAssistantDock({
  open, width, maxWidth, defaultWidth, onWidthChange, onClose, onOpenSettings,
}: AiAssistantDockProps) {
  const t = useLanguage();
  const { config, loaded } = useAiConfigState();
  const activeAdapter = useActiveAiDocument();
  const ready = isAiReady(config);
  const threadKey = activeAdapter?.key ?? 'general';

  const [threads, setThreads] = useState<Record<string, DockMessage[]>>({});
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [chosenModel, setChosenModel] = useState(() => readStorage(MODEL_STORAGE_KEY, ''));
  const [chosenEffort, setChosenEffort] = useState<AiEffortChoice>(readEffortChoice);
  const [knownModels, setKnownModels] = useState<string[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [includeContext, setIncludeContext] = useState(() => readStorage(CONTEXT_STORAGE_KEY, '1') !== '0');
  const [applyError, setApplyError] = useState<{ messageId: string; text: string } | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const activeRequestRef = useRef<{ requestId: string; threadKey: string; messageId: string } | null>(null);
  // Set synchronously before awaiting document context so a double Enter cannot start two requests.
  const pendingRef = useRef(false);
  const providerKeyRef = useRef<string | null>(null);
  const providerOriginRef = useRef<string | null>(null);
  const threadsRef = useRef(threads); threadsRef.current = threads;
  const effectModel = chosenModel || config?.model || '';
  const modelRef = useRef(effectModel); modelRef.current = effectModel;
  const activeEffortRef = useRef<AiReasoningEffort | undefined>(chosenEffort === 'auto' ? undefined : chosenEffort);
  activeEffortRef.current = chosenEffort === 'auto' ? undefined : chosenEffort;
  const adapterRef = useRef(activeAdapter); adapterRef.current = activeAdapter;
  const includeContextRef = useRef(includeContext); includeContextRef.current = includeContext;
  const configRef = useRef(config); configRef.current = config;
  const followRef = useRef(true);
  const [showJump, setShowJump] = useState(false);
  const [dockDragging, setDockDragging] = useState(false);
  const dockDrag = useRef<{ pointerId: number; startX: number; startWidth: number; live: number; moved: boolean } | null>(null);
  const dockFrame = useRef<number | null>(null);
  const widthRef = useRef({ width, maxWidth, defaultWidth, onWidthChange });
  widthRef.current = { width, maxWidth, defaultWidth, onWidthChange };

  const messages = threads[threadKey] ?? [];

  useEffect(() => { void reloadAiConfig(); }, []);
  useEffect(() => {
    if (!open) return;
    void reloadAiConfig();
    // Focus the composer once the dock is visible.
    const frame = requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [open]);
  useEffect(() => {
    if (!open || !config) return;
    let cancelled = false;
    setModelsLoading(true);
    listAiModels({}).then(ids => { if (!cancelled) setKnownModels(ids); }).catch(() => undefined)
      .finally(() => { if (!cancelled) setModelsLoading(false); });
    return () => { cancelled = true; };
  }, [open, config]);

  const refreshModels = useCallback(async () => {
    if (!isAiReady(configRef.current)) return;
    setModelsLoading(true);
    try {
      const ids = await listAiModels({});
      setKnownModels(ids);
      toast(ids.length
        ? t(`已加载 ${ids.length} 个模型`, `Loaded ${ids.length} models`)
        : t('服务未返回可用模型', 'The service returned no models.'));
    } catch (failure) {
      toast(t('获取模型列表失败：', 'Failed to load models: ') + errorText(failure));
    } finally {
      setModelsLoading(false);
    }
  }, [t]);
  // Switching provider or default model resets the temporary override so it never points at a foreign model.
  // Provider identity is only compared after the config has loaded, otherwise mount would wipe the saved choice.
  useEffect(() => {
    if (!loaded) return;
    const nextKey = `${config?.baseUrl ?? ''}\u0000${config?.model ?? ''}`;
    const previousKey = providerKeyRef.current;
    providerKeyRef.current = nextKey;
    const nextOrigin = config?.baseUrl ?? '';
    const previousOrigin = providerOriginRef.current;
    providerOriginRef.current = nextOrigin;
    // Switching provider resets both the temporary model and the effort (the new provider may not support it).
    if (previousOrigin !== null && previousOrigin !== nextOrigin) {
      setChosenEffort('auto');
      writeStorage(EFFORT_STORAGE_KEY, 'auto');
      // Drop the previous provider's model list immediately instead of flashing stale options.
      setKnownModels([]);
    }
    if (previousKey === null || previousKey === nextKey) return;
    setChosenModel('');
    writeStorage(MODEL_STORAGE_KEY, '');
  }, [loaded, config?.baseUrl, config?.model]);
  useEffect(() => { writeStorage(CONTEXT_STORAGE_KEY, includeContext ? '1' : '0'); }, [includeContext]);

  // Auto-grow the composer like ChatGPT / Cursor instead of keeping a fixed two-line box.
  useEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(140, Math.max(28, element.scrollHeight))}px`;
  }, [input, open, width]);

  useEffect(() => {
    followRef.current = true;
    setShowJump(false);
  }, [open, threadKey]);

  const messageFingerprint = messages.length ? `${messages.length}:${messages[messages.length - 1]?.content.length ?? 0}` : '0';
  useEffect(() => {
    if (!followRef.current) return;
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [messageFingerprint, open, threadKey]);

  const scrollToBottom = useCallback((smooth = false) => {
    const element = scrollRef.current;
    if (!element) return;
    followRef.current = true;
    setShowJump(false);
    if (smooth) element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' });
    else element.scrollTop = element.scrollHeight;
  }, []);

  const handleMessagesScroll = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    const nearBottom = element.scrollHeight - element.scrollTop - element.clientHeight <= 48;
    followRef.current = nearBottom;
    setShowJump(!nearBottom);
  }, []);

  const applyLiveDockWidth = (value: number) => {
    const element = panelRef.current;
    if (!element) return;
    element.style.width = `${value}px`;
    element.style.flexBasis = `${value}px`;
    element.toggleAttribute('data-collapsed', value <= 0);
  };

  const finishDockDrag = useCallback((pointerId: number) => {
    const active = dockDrag.current;
    if (!active || active.pointerId !== pointerId) return;
    dockDrag.current = null;
    if (dockFrame.current !== null) { cancelAnimationFrame(dockFrame.current); dockFrame.current = null; }
    document.documentElement.classList.remove('ax-dock-resizing');
    setDockDragging(false);
    const next = active.moved ? active.live : widthRef.current.width;
    applyLiveDockWidth(next);
    if (active.moved) widthRef.current.onWidthChange(next);
  }, []);

  useEffect(() => () => {
    if (dockFrame.current !== null) cancelAnimationFrame(dockFrame.current);
    document.documentElement.classList.remove('ax-dock-resizing');
  }, []);

  const updateThread = useCallback((key: string, updater: (list: DockMessage[]) => DockMessage[]) => {
    setThreads(prev => ({ ...prev, [key]: updater(prev[key] ?? []) }));
  }, []);

  const patchMessage = useCallback((key: string, messageId: string, patch: (message: DockMessage) => DockMessage) => {
    setThreads(prev => ({ ...prev, [key]: (prev[key] ?? []).map(message => message.id === messageId ? patch(message) : message) }));
  }, []);

  const streamReply = useCallback(async (options: {
    threadKey: string;
    assistantId: string;
    requestId: string;
    messages: AiChatMessage[];
    model: string;
    reasoningEffort?: AiReasoningEffort;
  }): Promise<void> => {
    activeRequestRef.current = { requestId: options.requestId, threadKey: options.threadKey, messageId: options.assistantId };
    followRef.current = true;
    setShowJump(false);
    setStreaming(true);
    let terminal = false;
    try {
      await streamAiChat({
        requestId: options.requestId,
        model: options.model || undefined,
        reasoningEffort: options.reasoningEffort,
        messages: options.messages,
      }, event => {
        if (event.kind === 'delta') {
          if (event.text) patchMessage(options.threadKey, options.assistantId, message => ({ ...message, content: message.content + event.text }));
        } else if (event.kind === 'done') {
          terminal = true;
          patchMessage(options.threadKey, options.assistantId, message => message.status === 'streaming'
            ? { ...message, status: event.reason === 'cancelled' ? 'stopped' : 'done' } : message);
        } else if (event.kind === 'error') {
          terminal = true;
          patchMessage(options.threadKey, options.assistantId, message => ({ ...message, status: 'error', error: event.message }));
        }
      });
      if (!terminal) {
        patchMessage(options.threadKey, options.assistantId, message => message.status === 'streaming'
          ? { ...message, status: message.content.trim() ? 'done' : 'error', error: message.content.trim() ? undefined : t('AI 服务没有返回内容。', 'The AI service returned no content.') }
          : message);
      }
    } catch (failure) {
      patchMessage(options.threadKey, options.assistantId, message => ({ ...message, status: 'error', error: errorText(failure) }));
    } finally {
      activeRequestRef.current = null;
      setStreaming(false);
    }
  }, [patchMessage, t]);

  const runRequest = useCallback(async (options: {
    threadKey: string;
    displayText: string;
    messages: AiChatMessage[];
    meta?: string;
    action?: AiQuickAction;
    model: string;
    reasoningEffort?: AiReasoningEffort;
  }): Promise<void> => {
    if (activeRequestRef.current) return;
    const requestId = newMessageId();
    const assistantId = newMessageId();
    const now = Date.now();
    updateThread(options.threadKey, list => [
      ...list,
      { id: newMessageId(), role: 'user', content: options.displayText, createdAt: now, meta: options.meta },
      {
        id: assistantId, role: 'assistant', content: '', createdAt: now, status: 'streaming',
        action: options.action, model: options.model,
        retry: { messages: options.messages, model: options.model, reasoningEffort: options.reasoningEffort },
      },
    ]);
    await streamReply({
      threadKey: options.threadKey, assistantId, requestId, messages: options.messages,
      model: options.model, reasoningEffort: options.reasoningEffort,
    });
  }, [streamReply, updateThread]);

  const runQuickAction = useCallback(async (request: AiActionRequest): Promise<void> => {
    const adapter = request.adapter;
    if (!adapter) { toast(t('当前没有可用的文档上下文。', 'No document context is available.')); return; }
    if (!isAiReady(configRef.current)) {
      onOpenSettings(4);
      toast(t('请先在设置中配置 AI 助手。', 'Configure the AI assistant in Settings first.'));
      return;
    }
    if (activeRequestRef.current || pendingRef.current) { toast(t('请等待当前回答完成或点击停止。', 'Wait for the current answer or stop it first.')); return; }
    pendingRef.current = true;
    try {
      const context = await adapter.getContext();
      const built = buildQuickActionMessages(request.action, adapter, context);
      await runRequest({
        threadKey: adapter.key,
        displayText: built.display,
        meta: t('快捷操作', 'Quick action'),
        messages: built.messages,
        action: request.action,
        model: modelRef.current,
        reasoningEffort: activeEffortRef.current,
      });
    } catch (failure) {
      toast(t('读取文档内容失败：', 'Failed to read the document: ') + errorText(failure));
    } finally {
      pendingRef.current = false;
    }
  }, [onOpenSettings, runRequest, t]);
  const runQuickRef = useRef(runQuickAction); runQuickRef.current = runQuickAction;
  useEffect(() => onAiAction(request => { void runQuickRef.current(request); }), []);

  const sendChat = useCallback(async (raw: string): Promise<void> => {
    const content = raw.trim();
    if (!content || activeRequestRef.current || pendingRef.current) return;
    if (!isAiReady(configRef.current)) {
      onOpenSettings(4);
      toast(t('请先在设置中配置 AI 助手。', 'Configure the AI assistant in Settings first.'));
      return;
    }
    const adapter = adapterRef.current;
    const key = adapter?.key ?? 'general';
    setInput('');
    pendingRef.current = true;
    try {
      let context = null;
      if (adapter && includeContextRef.current) {
        try { context = await adapter.getContext(); } catch { context = null; }
      }
      const history = (threadsRef.current[key] ?? [])
        .filter(message => message.content.trim() && message.status !== 'error' && message.status !== 'stopped')
        .map(message => ({ role: message.role, content: message.content }));
      history.push({ role: 'user', content });
      const apiMessages = buildChatMessages(history, adapter, context, includeContextRef.current);
      await runRequest({
        threadKey: key, displayText: content, messages: apiMessages,
        model: modelRef.current, reasoningEffort: activeEffortRef.current,
      });
    } finally {
      pendingRef.current = false;
    }
  }, [onOpenSettings, runRequest, t]);

  const stopStreaming = useCallback(() => {
    const active = activeRequestRef.current;
    if (!active) return;
    void abortAiChat(active.requestId).catch(() => undefined);
  }, []);

  const clearThread = useCallback(() => {
    if (streaming) return;
    setApplyError(null);
    setShowJump(false);
    setThreads(prev => ({ ...prev, [threadKey]: [] }));
  }, [streaming, threadKey]);

  const copyMessage = useCallback((content: string) => {
    void writeClipboardText(content).then(() => toast(t('已复制回答', 'Copied answer'))).catch(() => undefined);
  }, [t]);

  const applyMessage = useCallback(async (message: DockMessage, adapter: AiDocumentAdapter, mode: AiApplyMode) => {
    if (!message.content.trim() || adapter.readOnly) return;
    try {
      const ok = await adapter.apply(message.content, mode);
      if (ok) {
        setApplyError(null);
        patchMessage(adapter.key, message.id, current => ({ ...current, applied: mode }));
        toast(t('已应用到文档', 'Applied to the document'));
      } else {
        setApplyError({ messageId: message.id, text: t('未能应用：文档可能已锁定、只读或内容为空。', 'Could not apply: the document may be locked, read-only or empty.') });
      }
    } catch (failure) {
      setApplyError({ messageId: message.id, text: errorText(failure) });
    }
  }, [patchMessage, t]);

  const retryMessage = useCallback(async (message: DockMessage) => {
    if (activeRequestRef.current || pendingRef.current || !message.retry) return;
    if (!isAiReady(configRef.current)) {
      onOpenSettings(4);
      toast(t('请先在设置中配置 AI 助手。', 'Configure the AI assistant in Settings first.'));
      return;
    }
    setApplyError(null);
    const retryModel = modelRef.current || message.retry.model;
    const retryEffort = activeEffortRef.current;
    patchMessage(threadKey, message.id, current => ({
      ...current, content: '', status: 'streaming', error: undefined, applied: undefined,
      model: retryModel, retry: { messages: message.retry!.messages, model: retryModel, reasoningEffort: retryEffort },
    }));
    await streamReply({
      threadKey,
      assistantId: message.id,
      requestId: newMessageId(),
      messages: message.retry.messages,
      model: retryModel,
      reasoningEffort: retryEffort,
    });
  }, [onOpenSettings, patchMessage, streamReply, t, threadKey]);

  const modeLabel = (adapter: AiDocumentAdapter, mode: AiApplyMode): string => {
    if (mode === 'replace' && adapter.kind === 'note') {
      // The note adapter distinguishes selection vs whole note at apply time.
      return adapter.applyLabels?.replace ?? t('替换选区/原文', 'Replace selection');
    }
    const custom = adapter.applyLabels?.[mode];
    if (custom) return custom;
    const [zh, en] = DEFAULT_MODE_LABELS[mode];
    return t(zh, en);
  };

  const chips = useMemo(() => chatChipsFor(activeAdapter?.kind ?? 'general'), [activeAdapter?.kind]);
  const modelOptions = useMemo(() => {
    const values = [chosenModel, config?.model ?? '', ...knownModels].filter(Boolean);
    return Array.from(new Set(values));
  }, [chosenModel, config?.model, knownModels]);

  const renderMessage = (message: DockMessage) => {
    if (message.role === 'user') {
      return <div key={message.id} className="ax-ai-msg ax-ai-msg-user">
        <div className="ax-ai-msg-body">{message.content}</div>
      </div>;
    }
    const adapter = activeAdapter;
    const sameDoc = !!adapter && adapter.key === threadKey && threadKey !== 'general';
    const hasContent = !!message.content.trim();
    const canApply = sameDoc && !adapter.readOnly && adapter.supports.length > 0 && message.status !== 'streaming' && hasContent;
    const canRetry = message.status === 'error' || message.status === 'stopped';
    const isLastAssistant = message.id === messages[messages.length - 1]?.id;
    const preferred: AiApplyMode | null = message.action ? QUICK_ACTIONS[message.action].prefer : (adapter?.supports.includes('insert') ? 'insert' : adapter?.supports[0] ?? null);
    const messageError = applyError?.messageId === message.id ? applyError.text : null;
    const showActions = message.status !== 'streaming' && (hasContent || canRetry);
    return <div key={message.id} className="ax-ai-msg ax-ai-msg-assistant" data-status={message.status ?? 'done'}>
      {message.meta && <div className="ax-ai-msg-meta">{message.meta}</div>}
      <div className="ax-ai-msg-body">
        {message.content
          ? <AiMarkdown text={message.content} />
          : message.status === 'streaming'
            ? <span className="ax-ai-thinking"><LoaderCircle size={13} className="ax-ai-spin" aria-hidden="true" />{t('正在生成…', 'Thinking…')}</span>
            : null}
        {message.status === 'streaming' && message.content && <span className="ax-ai-caret" aria-hidden="true" />}
        {message.status === 'error' && <div className="ax-ai-msg-error"><AlertCircle size={13} aria-hidden="true" /><span>{message.error || t('请求失败', 'Request failed')}</span></div>}
        {message.status === 'stopped' && <div className="ax-ai-msg-note">{t('已停止生成', 'Stopped')}</div>}
      </div>
      {showActions && <div className="ax-ai-msg-actions">
        {canRetry && message.retry && <button type="button" className="ax-ai-retry is-primary"
          title={t('使用相同内容重试', 'Retry with the same input')} onClick={() => { void retryMessage(message); }}>
          <RefreshCw size={12} aria-hidden="true" />{t('重试', 'Retry')}
        </button>}
        {canApply && adapter.supports.map(mode => <button key={mode} type="button" className={'ax-ai-apply' + (mode === preferred && !canRetry ? ' is-primary' : '') + (message.applied === mode ? ' is-applied' : '')}
          onClick={() => { void applyMessage(message, adapter, mode); }}>
          {message.applied === mode && <Check size={12} aria-hidden="true" />}{modeLabel(adapter, mode)}
        </button>)}
        {!sameDoc && threadKey !== 'general' && activeAdapter && message.status === 'done' && <span className="ax-ai-msg-hint">{t('切回该文档后可应用', 'Switch back to this document to apply')}</span>}
        {applyError?.messageId === message.id && messageError && <span className="ax-ai-msg-error-inline">{messageError}</span>}
        {isLastAssistant && message.status === 'done' && message.retry && <button type="button" className="ax-ai-copy ax-ai-regenerate" title={t('重新生成', 'Regenerate')} aria-label={t('重新生成', 'Regenerate')} onClick={() => { void retryMessage(message); }}><RefreshCw size={13} /></button>}
        {hasContent && <button type="button" className="ax-ai-copy" title={t('复制回答', 'Copy answer')} aria-label={t('复制回答', 'Copy answer')} onClick={() => copyMessage(message.content)}><Copy size={13} /></button>}
      </div>}
    </div>;
  };

  const showEmpty = messages.length === 0;
  return <aside ref={panelRef} className="ax-ai-dock" hidden={!open} aria-hidden={!open || undefined} aria-label={t('AI 助手', 'AI Assistant')}
    data-collapsed={open && width <= 0 ? '' : undefined}
    style={open ? { width: `${width}px`, flexBasis: `${width}px` } : undefined}>
    {open && <div
      className={'ax-ai-dock-resizer' + (dockDragging ? ' is-resizing' : '')}
      role="separator" aria-orientation="vertical"
      aria-label={t('调整 AI 助手宽度', 'Resize AI Assistant')}
      aria-valuemin={0} aria-valuemax={maxWidth} aria-valuenow={Math.round(width)} tabIndex={0}
      data-dragging={dockDragging || undefined}
      title={t('拖动调整 AI 助手宽度，双击恢复默认', 'Drag to resize the AI assistant, double-click to reset')}
      onDoubleClick={() => onWidthChange(defaultWidth)}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary || dockDrag.current) return;
        event.preventDefault();
        if (event.detail >= 2) {
          widthRef.current.onWidthChange(widthRef.current.defaultWidth);
          return;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        const startWidth = Math.max(0, Math.round(panelRef.current?.getBoundingClientRect().width ?? widthRef.current.width));
        dockDrag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth, live: startWidth, moved: false };
        document.documentElement.classList.add('ax-dock-resizing');
        setDockDragging(true);
      }}
      onPointerMove={(event) => {
        const active = dockDrag.current;
        if (!active || active.pointerId !== event.pointerId) return;
        // Right-docked panel: dragging left widens it; the range is 0..available host width.
        const movement = active.startX - event.clientX;
        if (!active.moved && Math.abs(movement) < 2) return;
        active.moved = true;
        const limit = widthRef.current.maxWidth;
        active.live = Math.max(0, Math.min(limit, Math.round(active.startWidth + movement)));
        if (dockFrame.current === null) {
          dockFrame.current = requestAnimationFrame(() => {
            dockFrame.current = null;
            const current = dockDrag.current;
            if (current) applyLiveDockWidth(current.live);
          });
        }
      }}
      onPointerUp={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        finishDockDrag(event.pointerId);
      }}
      onPointerCancel={(event) => finishDockDrag(event.pointerId)}
      onLostPointerCapture={(event) => finishDockDrag(event.pointerId)}
      onKeyDown={(event) => {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        const current = widthRef.current;
        let next: number | null = null;
        if (event.key === 'ArrowLeft') next = current.width + 16;
        else if (event.key === 'ArrowRight') next = current.width - 16;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = current.maxWidth;
        else if (event.key === 'Enter') next = current.defaultWidth;
        if (next === null) return;
        event.preventDefault();
        current.onWidthChange(Math.max(0, Math.min(current.maxWidth, next)));
      }} />}
    <header className="ax-ai-dock-header">
      <div className="ax-ai-dock-title">
        <span className="ax-ai-dock-logo"><Sparkles size={15} aria-hidden="true" /></span>
        <span>{t('AI 助手', 'AI Assistant')}</span>
      </div>
      <div className="ax-ai-dock-header-actions">
        <button type="button" title={t('AI 设置', 'AI Settings')} aria-label={t('AI 设置', 'AI Settings')} onClick={() => onOpenSettings(4)}><Settings2 size={15} /></button>
        <button type="button" title={t('清空当前对话', 'Clear conversation')} aria-label={t('清空当前对话', 'Clear conversation')} disabled={!messages.length || streaming} onClick={clearThread}><Trash2 size={15} /></button>
        <button type="button" title={t('关闭', 'Close')} aria-label={t('关闭', 'Close')} onClick={onClose}><X size={16} /></button>
      </div>
    </header>
    <div className="ax-ai-dock-context">
      <div className="ax-ai-doc-chip" data-empty={!activeAdapter || undefined} title={activeAdapter ? `${activeAdapter.kindLabel} · ${activeAdapter.title}` : undefined}>
        <FileText size={13} aria-hidden="true" />
        {activeAdapter
          ? <span>{activeAdapter.kindLabel} · <b>{activeAdapter.title || t('未命名', 'Untitled')}</b>{activeAdapter.readOnly ? t('（只读）', ' (read-only)') : ''}</span>
          : <span>{t('当前没有打开的文档，可自由对话', 'No document open — chat freely')}</span>}
      </div>
      <div className="ax-ai-dock-controls">
        <label className="ax-ai-context-toggle" title={t('关闭后只发送你的问题，不附带文档正文', 'When off, only your message is sent without the document')}>
          <input type="checkbox" checked={includeContext} onChange={event => setIncludeContext(event.currentTarget.checked)} />
          <span>{t('附带文档内容', 'Include document')}</span>
        </label>
        <div className="ax-ai-model-control">
          <label className="ax-ai-model-picker" title={t('本次对话使用的模型', 'Model used in this conversation')}>
            <span>{t('模型', 'Model')}</span>
            <select aria-label={t('选择模型', 'Choose model')} value={effectModel} disabled={!ready}
              onChange={event => { setChosenModel(event.currentTarget.value); writeStorage(MODEL_STORAGE_KEY, event.currentTarget.value); }}>
              {modelOptions.length === 0 && <option value="">{t('未配置', 'Not set')}</option>}
              {modelOptions.map(id => <option key={id} value={id}>{id}</option>)}
            </select>
          </label>
          <button type="button" className="ax-ai-model-refresh" title={t('刷新模型列表', 'Refresh model list')}
            aria-label={t('刷新模型列表', 'Refresh model list')} disabled={!ready || modelsLoading} onClick={() => { void refreshModels(); }}>
            <RefreshCw size={12} className={modelsLoading ? 'ax-ai-spin' : undefined} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="ax-ai-effort-row">
        <span className="ax-ai-effort-label" title={t('思考强度通过 reasoning_effort 参数发送给支持的模型', 'Sent as reasoning_effort to models that support it')}>
          {t('思考强度', 'Thinking')}
        </span>
        <div className="ax-ai-effort-options" role="group" aria-label={t('模型思考强度', 'Model thinking effort')}>
          {EFFORT_CHOICES.map(choice => <button key={choice.value} type="button"
            className={'ax-ai-effort' + (chosenEffort === choice.value ? ' is-active' : '')}
            aria-pressed={chosenEffort === choice.value} disabled={!ready}
            title={t(choice.hintZh, choice.hintEn)}
            onClick={() => { setChosenEffort(choice.value); writeStorage(EFFORT_STORAGE_KEY, choice.value); }}>
            {t(choice.labelZh, choice.labelEn)}
          </button>)}
        </div>
      </div>
    </div>
    <div className="ax-ai-messages-wrap">
      <div ref={scrollRef} className="ax-ai-dock-messages" role="log" aria-live="polite" onScroll={handleMessagesScroll}>
        {showEmpty && loaded && !ready && <div className="ax-ai-empty ax-ai-empty-setup">
          <span className="ax-ai-empty-icon"><Sparkles size={22} aria-hidden="true" /></span>
          <strong>{t('先配置 AI 助手', 'Set up the AI assistant first')}</strong>
          <p>{t('在设置里填写 Base URL、API Key 与模型后，就可以在任何文档里让 AI 整理格式、补充内容或自由对话。', 'Add a base URL, API key and model in Settings to clean up formatting, expand content or chat in any document.')}</p>
          <button type="button" className="ax-ai-cta" onClick={() => onOpenSettings(4)}><Settings2 size={14} aria-hidden="true" />{t('打开 AI 设置', 'Open AI settings')}</button>
        </div>}
        {showEmpty && ready && <div className="ax-ai-empty">
          <span className="ax-ai-empty-icon"><Sparkles size={20} aria-hidden="true" /></span>
          <strong>{activeAdapter ? t(`${activeAdapter.kindLabel} · ${activeAdapter.title || '未命名'}`, `${activeAdapter.kindLabel} · ${activeAdapter.title || 'Untitled'}`) : t('有什么可以帮你？', 'How can I help?')}</strong>
          <p>{activeAdapter
            ? t(`可以直接提问，或让我操作当前${activeAdapter.kindLabel}。`, `Ask anything, or let me work on the current ${activeAdapter.kindLabel}.`)
            : t('在这里输入问题，或打开任意文档后让我整理、续写与补充内容。', 'Type a question, or open a document and let me clean up or expand it.')}</p>
          <div className="ax-ai-chips">
            {chips.map(chip => <button key={chip.labelEn} type="button" className="ax-ai-chip" disabled={!ready || streaming} onClick={() => { void sendChat(chip.prompt); }}>{t(chip.labelZh, chip.labelEn)}</button>)}
          </div>
        </div>}
        {messages.map(renderMessage)}
      </div>
      {showJump && messages.length > 0 && <button type="button" className="ax-ai-jump" title={t('回到最新消息', 'Jump to latest')} aria-label={t('回到最新消息', 'Jump to latest')} onClick={() => scrollToBottom(true)}>
        <ArrowDown size={14} aria-hidden="true" />
      </button>}
    </div>
    <footer className="ax-ai-dock-footer">
      <div className="ax-ai-composer" data-disabled={!ready || undefined}>
        <textarea ref={inputRef} rows={1} value={input} disabled={!ready} spellCheck={false}
          placeholder={ready
            ? (activeAdapter ? t(`向 AI 提问，或让它修改当前${activeAdapter.kindLabel}…`, `Ask AI, or tell it to edit this ${activeAdapter.kindLabel}…`) : t('输入你的问题…', 'Type your question…'))
            : t('请先在设置中配置 AI 助手', 'Configure the AI assistant in Settings first')}
          onChange={event => setInput(event.currentTarget.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (!streaming) void sendChat(input);
            }
          }} />
        {streaming
          ? <button type="button" className="ax-ai-send is-stop" title={t('停止生成', 'Stop generating')} aria-label={t('停止生成', 'Stop generating')} onClick={stopStreaming}><Square size={13} fill="currentColor" /></button>
          : <button type="button" className="ax-ai-send" disabled={!ready || !input.trim()} title={t('发送', 'Send')} aria-label={t('发送', 'Send')} onClick={() => { void sendChat(input); }}><Send size={15} /></button>}
      </div>
      <div className="ax-ai-dock-footnote">{t('Enter 发送 · Shift+Enter 换行 · 回答仅供参考，应用前请核对', 'Enter to send · Shift+Enter for a new line · Review AI output before applying')}</div>
    </footer>
  </aside>;
}

/* ------------------------------------------------------------------ */
/* Lightweight Markdown renderer for assistant answers                  */
/* ------------------------------------------------------------------ */

const HEADING_RE = /^(#{1,6})\s+(.*)$/;
const FENCE_RE = /^(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/;
const RULE_RE = /^(-{3,}|\*{3,}|_{3,})$/;
const BULLET_RE = /^\s*[-*+]\s+(.*)$/;
const ORDERED_RE = /^\s*(\d+)[.)]\s+(.*)$/;

function AiMarkdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let index = 0;
  let key = 0;
  while (index < lines.length) {
    const line = lines[index] ?? '';
    const trimmed = line.trim();
    if (!trimmed) { index += 1; continue; }
    const fence = FENCE_RE.exec(trimmed);
    if (fence) {
      const marker = fence[1] ?? '```';
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !(lines[index] ?? '').trim().startsWith(marker)) {
        code.push(lines[index] ?? '');
        index += 1;
      }
      index += 1;
      blocks.push(<pre key={key++} className="ax-ai-code" data-lang={fence[2] || undefined}><code>{code.join('\n')}</code></pre>);
      continue;
    }
    const heading = HEADING_RE.exec(trimmed);
    if (heading) {
      const level = Math.min(4, (heading[1] ?? '#').length);
      blocks.push(<div key={key++} className={`ax-ai-h ax-ai-h${level}`}><InlineMarkdown value={heading[2] ?? ''} /></div>);
      index += 1;
      continue;
    }
    if (RULE_RE.test(trimmed)) { blocks.push(<hr key={key++} className="ax-ai-hr" />); index += 1; continue; }
    if (trimmed.startsWith('>')) {
      const quote: string[] = [];
      while (index < lines.length && (lines[index] ?? '').trim().startsWith('>')) {
        quote.push((lines[index] ?? '').trim().replace(/^>\s?/, ''));
        index += 1;
      }
      blocks.push(<blockquote key={key++} className="ax-ai-quote"><InlineMarkdown value={quote.join(' ')} /></blockquote>);
      continue;
    }
    if (BULLET_RE.test(line) || ORDERED_RE.test(line)) {
      const items: { marker: string; body: string }[] = [];
      while (index < lines.length) {
        const current = lines[index] ?? '';
        const bullet = BULLET_RE.exec(current);
        const ordered = ORDERED_RE.exec(current);
        if (bullet) items.push({ marker: '•', body: bullet[1] ?? '' });
        else if (ordered) items.push({ marker: `${ordered[1] ?? ''}.`, body: ordered[2] ?? '' });
        else break;
        index += 1;
      }
      blocks.push(<ul key={key++} className="ax-ai-list">{items.map((item, itemIndex) => <li key={itemIndex}>
        <span className="ax-ai-list-marker" aria-hidden="true">{item.marker}</span><span><InlineMarkdown value={item.body} /></span>
      </li>)}</ul>);
      continue;
    }
    const paragraph: string[] = [];
    while (index < lines.length) {
      const current = (lines[index] ?? '').trim();
      if (!current || HEADING_RE.test(current) || FENCE_RE.test(current) || RULE_RE.test(current) || current.startsWith('>') || BULLET_RE.test(current) || ORDERED_RE.test(current)) break;
      paragraph.push(current);
      index += 1;
    }
    if (paragraph.length) blocks.push(<p key={key++} className="ax-ai-p"><InlineMarkdown value={paragraph.join(' ')} /></p>);
    else index += 1;
  }
  return <div className="ax-ai-md">{blocks}</div>;
}