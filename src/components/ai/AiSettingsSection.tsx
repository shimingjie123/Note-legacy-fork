import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, KeyRound, ListRestart, PlugZap, Save, Sparkles } from 'lucide-react';
import { listAiModels, saveAiConfig, testAiConnection } from '../../api/ai';
import { useLanguage } from '../common/useLanguage';
import { cacheAiConfig, reloadAiConfig, useAiConfigState } from './aiConfigStore';

interface ProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  models: string[];
  hintZh?: string;
  hintEn?: string;
}

const PRESETS: ProviderPreset[] = [
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', models: ['deepseek-chat', 'deepseek-reasoner'] },
  { id: 'qwen', label: '通义千问 / DashScope', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', models: ['qwen-plus', 'qwen-max', 'qwen-turbo', 'qwen-long'] },
  { id: 'kimi', label: 'Kimi / Moonshot', baseUrl: 'https://api.moonshot.cn/v1', models: ['moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-128k'] },
  { id: 'zhipu', label: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', models: ['glm-4-plus', 'glm-4-air', 'glm-4-flash'] },
  { id: 'siliconflow', label: '硅基流动 SiliconFlow', baseUrl: 'https://api.siliconflow.cn/v1', models: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct'] },
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', models: ['gpt-4o-mini', 'gpt-4o'] },
  { id: 'ollama', label: 'Ollama 本地', baseUrl: 'http://localhost:11434/v1', models: ['qwen2.5:7b', 'llama3.1:8b'], hintZh: '本地模型通常不需要 API Key，请先在本机启动 Ollama。', hintEn: 'Local models usually need no API key; start Ollama on this machine first.' },
];

type Tone = 'ok' | 'error' | 'info';

export function AiSettingsSection() {
  const t = useLanguage();
  const { config, loaded, error } = useAiConfigState();
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [clearKey, setClearKey] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [presetId, setPresetId] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'models' | 'test' | null>(null);
  const [status, setStatus] = useState<{ tone: Tone; text: string } | null>(null);
  const initialized = useRef(false);

  useEffect(() => { void reloadAiConfig(); }, []);
  useEffect(() => {
    if (!config || initialized.current) return;
    initialized.current = true;
    setBaseUrl(config.baseUrl);
    setModel(config.model);
  }, [config]);

  const draftKey = (): string | undefined => (clearKey ? '' : (apiKey.trim() || undefined));

  const applyPreset = (preset: ProviderPreset) => {
    setPresetId(preset.id);
    setBaseUrl(preset.baseUrl);
    setModels(preset.models);
    if (!preset.models.includes(model)) setModel(preset.models[0] ?? '');
    setStatus(preset.hintZh ? { tone: 'info', text: t(preset.hintZh, preset.hintEn ?? preset.hintZh) } : null);
  };

  const fetchModels = async () => {
    if (busy) return;
    setBusy('models');
    setStatus(null);
    try {
      const ids = await listAiModels({ baseUrl, apiKey: draftKey() });
      setModels(ids);
      setStatus({ tone: 'ok', text: t(`已获取 ${ids.length} 个可用模型，可在下拉列表中选择或直接手动输入。`, `Fetched ${ids.length} models. Pick one from the list or type a model name.`) });
    } catch (failure) {
      setStatus({ tone: 'error', text: failure instanceof Error ? failure.message : String(failure) });
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (busy) return;
    setBusy('save');
    setStatus(null);
    try {
      const view = await saveAiConfig({ baseUrl, model, apiKey: clearKey ? '' : (apiKey.trim() || null) });
      cacheAiConfig(view);
      setApiKey('');
      setClearKey(false);
      setStatus({ tone: 'ok', text: t('已保存。打开任意文档后，点击右上角「AI 助手」即可使用。', 'Saved. Open any document and click "AI Assistant" to start.') });
    } catch (failure) {
      setStatus({ tone: 'error', text: failure instanceof Error ? failure.message : String(failure) });
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    if (busy) return;
    setBusy('test');
    setStatus(null);
    try {
      const result = await testAiConnection({ baseUrl, model, apiKey: draftKey() });
      setStatus({
        tone: 'ok',
        text: t(`连接成功（${result.model}，${result.latencyMs} ms）：${result.reply || '模型已响应'}`, `Connected (${result.model}, ${result.latencyMs} ms): ${result.reply || 'the model replied'}`),
      });
    } catch (failure) {
      setStatus({ tone: 'error', text: failure instanceof Error ? failure.message : String(failure) });
    } finally {
      setBusy(null);
    }
  };

  const originOf = (raw: string): string => {
    try {
      const url = new URL(raw.trim());
      return url.protocol === 'http:' || url.protocol === 'https:' ? `${url.protocol}//${url.host}` : '';
    } catch {
      return '';
    }
  };
  const reusesSavedKey = !!config?.hasKey && originOf(config.baseUrl) !== '' && originOf(config.baseUrl) === originOf(baseUrl);
  const keyPlaceholder = config?.hasKey
    ? (clearKey
      ? t('保存后将清除已保存的 Key', 'The saved key will be cleared on save')
      : reusesSavedKey
        ? t(`已保存：${config.keyHint}（留空保持不变）`, `Saved: ${config.keyHint} (leave blank to keep)`)
        : t('已更换服务地址，请重新填写 API Key', 'Base URL changed — enter the API key again'))
    : t('粘贴你的 API Key', 'Paste your API key');
  const suggestions = Array.from(new Set([...(model ? [model] : []), ...models, ...(config?.model ? [config.model] : [])]));

  return <div className="ax-ai-settings">
    <div className="ax-ai-settings-intro">
      <span className="ax-ai-settings-badge"><Sparkles size={15} aria-hidden="true" /></span>
      <div>
        <strong>{t('AI 助手', 'AI Assistant')}</strong>
        <p>{t('支持任何 OpenAI 兼容接口：可自由选择服务商、Base URL 与模型。API Key 使用 Windows 系统凭据加密保存，不会明文写入磁盘，也不会显示在其他位置。', 'Works with any OpenAI-compatible API: choose the provider, base URL and model freely. The API key is protected with Windows DPAPI and never written in plain text.')}</p>
      </div>
    </div>

    <div className="ax-ai-settings-field">
      <label>{t('服务商预设（可选，点击自动填写）', 'Provider presets (optional)')}</label>
      <div className="ax-ai-presets">
        {PRESETS.map(preset => <button key={preset.id} type="button" className="ax-ai-preset" data-active={presetId === preset.id ? 'true' : undefined}
          onClick={() => applyPreset(preset)}>{preset.label}</button>)}
      </div>
    </div>

    <div className="ax-ai-settings-field">
      <label htmlFor="ax-ai-base-url">{t('Base URL（服务地址）', 'Base URL')}</label>
      <input id="ax-ai-base-url" type="url" spellCheck={false} autoComplete="off" value={baseUrl}
        placeholder="https://api.deepseek.com/v1" onChange={event => { setBaseUrl(event.currentTarget.value); setPresetId(null); }} />
      <small>{t('填到 /v1 即可，也可以直接粘贴完整的 …/chat/completions 地址。', 'Use the base ending in /v1, or paste a full …/chat/completions URL.')}</small>
    </div>

    <div className="ax-ai-settings-field">
      <label htmlFor="ax-ai-api-key"><KeyRound size={13} aria-hidden="true" /> API Key</label>
      <div className="ax-ai-key-row">
        <input id="ax-ai-api-key" type={showKey ? 'text' : 'password'} spellCheck={false} autoComplete="off" value={apiKey}
          placeholder={keyPlaceholder} disabled={clearKey}
          onChange={event => { setApiKey(event.currentTarget.value); setClearKey(false); }} />
        <button type="button" className="ax-ai-icon-btn" aria-label={showKey ? t('隐藏 Key', 'Hide key') : t('显示 Key', 'Show key')}
          title={showKey ? t('隐藏', 'Hide') : t('显示', 'Show')} onClick={() => setShowKey(value => !value)}>
          {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
        {config?.hasKey && <button type="button" className="ax-ai-link-btn" onClick={() => { setClearKey(value => !value); setApiKey(''); }}>
          {clearKey ? t('撤销清除', 'Undo') : t('清除已保存的 Key', 'Clear saved key')}
        </button>}
      </div>
    </div>

    <div className="ax-ai-settings-field">
      <label htmlFor="ax-ai-model">{t('模型', 'Model')}</label>
      <div className="ax-ai-model-row">
        <input id="ax-ai-model" list="ax-ai-model-options" spellCheck={false} autoComplete="off" value={model}
          placeholder={t('例如 deepseek-chat，可直接输入或从列表选择', 'e.g. deepseek-chat — type or pick from the list')}
          onChange={event => setModel(event.currentTarget.value)} />
        <datalist id="ax-ai-model-options">{suggestions.map(id => <option key={id} value={id} />)}</datalist>
        <select aria-label={t('从已获取的模型中选择', 'Pick from available models')} value={models.includes(model) ? model : ''}
          onChange={event => { if (event.currentTarget.value) setModel(event.currentTarget.value); }}>
          <option value="">{models.length ? t(`从 ${models.length} 个模型中选择…`, `Choose from ${models.length} models…`) : t('先点击右侧获取列表', 'Fetch the list first')}</option>
          {suggestions.map(id => <option key={id} value={id}>{id}</option>)}
        </select>
        <button type="button" className="ax-ai-btn" disabled={busy !== null} onClick={() => { void fetchModels(); }}>
          <ListRestart size={14} aria-hidden="true" />{busy === 'models' ? t('获取中…', 'Fetching…') : t('获取模型列表', 'Fetch models')}
        </button>
      </div>
      <small>{t('模型可以随时在这里更换；在 AI 对话窗口顶部也能临时切换模型与思考强度。', 'Change the model anytime here, or switch it and the thinking effort temporarily from the AI dock.')}</small>
    </div>

    {error && <div className="ax-ai-settings-status" data-tone="error">{error}</div>}
    {status && <div className="ax-ai-settings-status" data-tone={status.tone}>{status.text}</div>}

    <div className="ax-ai-settings-actions">
      <button type="button" className="ax-ai-btn is-primary" disabled={busy !== null || !baseUrl.trim() || !model.trim()} onClick={() => { void save(); }}>
        <Save size={14} aria-hidden="true" />{busy === 'save' ? t('保存中…', 'Saving…') : t('保存设置', 'Save')}
      </button>
      <button type="button" className="ax-ai-btn" disabled={busy !== null || !baseUrl.trim() || !model.trim()} onClick={() => { void test(); }}>
        <PlugZap size={14} aria-hidden="true" />{busy === 'test' ? t('连接测试中…', 'Testing…') : t('测试连接', 'Test connection')}
      </button>
      {loaded && !config?.configured && <span className="ax-ai-settings-hint">{t('尚未配置，填写后点击保存即可启用。', 'Not configured yet — fill in the fields and save.')}</span>}
    </div>
  </div>;
}