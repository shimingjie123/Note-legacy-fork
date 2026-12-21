import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  AlertCircle, Check, Copy, FileText, LoaderCircle, Send, Settings2, Sparkles, Square, Trash2, X,
} from 'lucide-react';
import { abortAiChat, listAiModels, streamAiChat } from '../../api/ai';
import type { AiChatMessage } from '../../api/ai';
import { InlineMarkdown } from '../editor/InlineMarkdown';
import { useLanguage } from '../common/useLanguage';
import { writeClipboardText } from '../common/clipboard';
import { useActiveAiDocument, onAiAction } from './aiContext';
import type { AiActionRequest, AiApplyMode, AiDocumentAdapter, AiQuickAction } from './aiContext';
import { isAiReady, reloadAiConfig, useAiConfigState } from './aiConfigStore';
import {
  QUICK_ACTIONS, buildChatMessages, buildQuickActionMessages, chatChipsFor, quickActionsForKind,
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
}

const MODEL_STORAGE_KEY = 'note.ai.model';
const CONTEXT_STORAGE_KEY = 'note.ai.includeContext';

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
  onClose: () => void;
  /** Opens Settings; the optional tab index jumps straight to the AI section. */
  onOpenSettings: (tab?: number) => void;
}

export function AiAssistantDock({ open, onClose, onOpenSettings }: AiAssistantDockProps) {
  const t = useLanguage();
  const { config, loaded } = useAiConfigState();
  const activeAdapter = useActiveAiDocument();
  const ready = isAiReady(config);
  const threadKey = activeAdapter?.key ?? 'general';

  const [threads, setThreads] = useState<Record<string, DockMessage[]>>({});
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [chosenModel, setChosenModel] = useState(() => readStorage(MODEL_STORAGE_KEY, ''));
  const [knownModels, setKnownModels] = useState<string[]>([]);
  const [includeContext, setIncludeContext] = useState(() => readStorage(CONTEXT_STORAGE_KEY, '1') !== '0');

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const activeRequestRef = useRef<{ requestId: string; threadKey: string; messageId: string } | null>(null);
  // Set synchronously before awaiting document context so a double Enter cannot start two requests.
  const pendingRef = useRef(false);
  const providerKeyRef = useRef<string | null>(null);
  const threadsRef = useRef(threads); threadsRef.current = threads;
  const effectModel = chosenModel || config?.model || '';
  const modelRef = useRef(effectModel); modelRef.current = effectModel;
  const adapterRef = useRef(activeAdapter); adapterRef.current = activeAdapter;
  const includeContextRef = useRef(includeContext); includeContextRef.current = includeContext;
  const configRef = useRef(config); configRef.current = config;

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
    listAiModels({}).then(ids => { if (!cancelled) setKnownModels(ids); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [open, config]);
  // Switching provider or default model resets the temporary override so it never points at a foreign model.
  // Provider identity is only compared after the config has loaded, otherwise mount would wipe the saved choice.
  useEffect(() => {
    if (!loaded) return;
    const nextKey = `${config?.baseUrl ?? ''}\u0000${config?.model ?? ''}`;
    const previousKey = providerKeyRef.current;
    providerKeyRef.current = nextKey;
    if (previousKey === null || previousKey === nextKey) return;
    setChosenModel('');
    writeStorage(MODEL_STORAGE_KEY, '');
  }, [loaded, config?.baseUrl, config?.model]);
  useEffect(() => { writeStorage(CONTEXT_STORAGE_KEY, includeContext ? '1' : '0'); }, [includeContext]);

  const messageFingerprint = messages.length ? `${messages.length}:${messages[messages.length - 1]?.content.length ?? 0}` : '0';
  useEffect(() => {
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [messageFingerprint, open, threadKey]);

  const updateThread = useCallback((key: string, updater: (list: DockMessage[]) => DockMessage[]) => {
    setThreads(prev => ({ ...prev, [key]: updater(prev[key] ?? []) }));
  }, []);

  const patchMessage = useCallback((key: string, messageId: string, patch: (message: DockMessage) => DockMessage) => {
    setThreads(prev => ({ ...prev, [key]: (prev[key] ?? []).map(message => message.id === messageId ? patch(message) : message) }));
  }, []);

  const runRequest = useCallback(async (options: {
    threadKey: string;
    displayText: string;
    messages: AiChatMessage[];
    meta?: string;
    action?: AiQuickAction;
    model: string;
  }): Promise<void> => {
    if (activeRequestRef.current) return;
    const requestId = newMessageId();
    const assistantId = newMessageId();
    const now = Date.now();
    updateThread(options.threadKey, list => [
      ...list,
      { id: newMessageId(), role: 'user', content: options.displayText, createdAt: now, meta: options.meta },
      { id: assistantId, role: 'assistant', content: '', createdAt: now, status: 'streaming', action: options.action, model: options.model },
    ]);
    activeRequestRef.current = { requestId, threadKey: options.threadKey, messageId: assistantId };
    setStreaming(true);
    let terminal = false;
    try {
      await streamAiChat({ requestId, model: options.model || undefined, messages: options.messages }, event => {
        if (event.kind === 'delta') {
          if (event.text) patchMessage(options.threadKey, assistantId, message => ({ ...message, content: message.content + event.text }));
        } else if (event.kind === 'done') {
          terminal = true;
          patchMessage(options.threadKey, assistantId, message => message.status === 'streaming'
            ? { ...message, status: event.reason === 'cancelled' ? 'stopped' : 'done' } : message);
        } else if (event.kind === 'error') {
          terminal = true;
          patchMessage(options.threadKey, assistantId, message => ({ ...message, status: 'error', error: event.message }));
        }
      });
      if (!terminal) {
        patchMessage(options.threadKey, assistantId, message => message.status === 'streaming'
          ? { ...message, status: message.content.trim() ? 'done' : 'error', error: message.content.trim() ? undefined : t('AI 服务没有返回内容。', 'The AI service returned no content.') }
          : message);
      }
    } catch (failure) {
      patchMessage(options.threadKey, assistantId, message => ({ ...message, status: 'error', error: errorText(failure) }));
    } finally {
      activeRequestRef.current = null;
      setStreaming(false);
    }
  }, [patchMessage, t, updateThread]);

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
      await runRequest({ threadKey: key, displayText: content, messages: apiMessages, model: modelRef.current });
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
    setThreads(prev => ({ ...prev, [threadKey]: [] }));
  }, [streaming, threadKey]);

  const copyMessage = useCallback((content: string) => {
    void writeClipboardText(content).then(() => toast(t('已复制回答', 'Copied answer'))).catch(() => undefined);
  }, [t]);

  const [applyError, setApplyError] = useState<{ messageId: string; text: string } | null>(null);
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
  const quickActions = activeAdapter && !activeAdapter.readOnly ? quickActionsForKind(activeAdapter.kind) : [];

  const renderMessage = (message: DockMessage) => {
    if (message.role === 'user') {
      return <div key={message.id} className="ax-ai-msg ax-ai-msg-user">
        <div className="ax-ai-msg-body">{message.content}</div>
      </div>;
    }
    const adapter = activeAdapter;
    const sameDoc = !!adapter && adapter.key === threadKey && threadKey !== 'general';
    const canApply = sameDoc && !adapter.readOnly && adapter.supports.length > 0 && message.status !== 'streaming' && !!message.content.trim();
    const preferred: AiApplyMode | null = message.action ? QUICK_ACTIONS[message.action].prefer : (adapter?.supports.includes('insert') ? 'insert' : adapter?.supports[0] ?? null);
    const messageError = applyError?.messageId === message.id ? applyError.text : null;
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
      {message.status !== 'streaming' && message.content.trim() && <div className="ax-ai-msg-actions">
        {canApply && adapter.supports.map(mode => <button key={mode} type="button" className={'ax-ai-apply' + (mode === preferred ? ' is-primary' : '') + (message.applied === mode ? ' is-applied' : '')}
          onClick={() => { void applyMessage(message, adapter, mode); }}>
          {message.applied === mode && <Check size={12} aria-hidden="true" />}{modeLabel(adapter, mode)}
        </button>)}
        {!sameDoc && threadKey !== 'general' && activeAdapter && message.status === 'done' && <span className="ax-ai-msg-hint">{t('切回该文档后可应用', 'Switch back to this document to apply')}</span>}
        {applyError?.messageId === message.id && messageError && <span className="ax-ai-msg-error-inline">{messageError}</span>}
        <button type="button" className="ax-ai-copy" title={t('复制回答', 'Copy answer')} aria-label={t('复制回答', 'Copy answer')} onClick={() => copyMessage(message.content)}><Copy size={13} /></button>
      </div>}
    </div>;
  };

  const showEmpty = messages.length === 0;
  return <aside className="ax-ai-dock" hidden={!open} aria-hidden={!open || undefined} aria-label={t('AI 助手', 'AI Assistant')}>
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
        <label className="ax-ai-model-picker" title={t('本次对话使用的模型', 'Model used in this conversation')}>
          <span>{t('模型', 'Model')}</span>
          <select aria-label={t('选择模型', 'Choose model')} value={effectModel}
            onChange={event => { setChosenModel(event.currentTarget.value); writeStorage(MODEL_STORAGE_KEY, event.currentTarget.value); }}>
            {modelOptions.length === 0 && <option value="">{t('未配置', 'Not set')}</option>}
            {modelOptions.map(id => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>
      </div>
    </div>
    <div ref={scrollRef} className="ax-ai-dock-messages" role="log" aria-live="polite">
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
          ? t(`可以直接提问，或让我操作当前${activeAdapter.kindLabel}。${quickActions.length ? '也可以使用上方快捷操作。' : ''}`, `Ask anything, or let me work on the current ${activeAdapter.kindLabel}.`)
          : t('在这里输入问题，或打开任意文档后让我整理、续写与补充内容。', 'Type a question, or open a document and let me clean up or expand it.')}</p>
        <div className="ax-ai-chips">
          {chips.map(chip => <button key={chip.labelEn} type="button" className="ax-ai-chip" disabled={!ready || streaming} onClick={() => { void sendChat(chip.prompt); }}>{t(chip.labelZh, chip.labelEn)}</button>)}
        </div>
      </div>}
      {messages.map(renderMessage)}
    </div>
    <footer className="ax-ai-dock-footer">
      {quickActions.length > 0 && <div className="ax-ai-quick-row">
        {quickActions.map(action => {
          const spec = QUICK_ACTIONS[action];
          return <button key={action} type="button" className="ax-ai-quick" disabled={streaming || !ready} onClick={() => { void runQuickAction({ action, adapter: activeAdapter }); }}>
            <Sparkles size={12} aria-hidden="true" />{t(spec.titleZh, spec.titleEn)}
          </button>;
        })}
        {activeAdapter?.kind === 'note' && <span className="ax-ai-quick-hint">{t('选中文字后仅处理选区', 'Processes only the selection when text is selected')}</span>}
      </div>}
      <div className="ax-ai-composer" data-disabled={!ready || undefined}>
        <textarea ref={inputRef} rows={2} value={input} disabled={!ready} spellCheck={false}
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