import { useEffect, useState } from 'react';
import { ExternalLink, LoaderCircle, Network, RefreshCw, Trash2 } from 'lucide-react';
import { useWorkspaceStore } from '../../store';
import { useLanguage } from '../common/useLanguage';
import { mapApi, errorText } from './mapApi';
import { createDefaultMindSheet } from './mindmapTypes';
import type { MindSheet } from './mindmapTypes';
import './mindMapEmbed.css';

interface Props {
  mapId: string;
  caption?: string;
  readOnly?: boolean;
  revision?: number;
  onOpen?: (id: string) => void;
  onDelete?: () => void;
}

/** Live mind map preview embedded in a note; edits happen in the Map studio and sync back on return. */
export function MindMapEmbed({ mapId, caption, readOnly = false, revision, onOpen, onDelete }: Props) {
  const t = useLanguage();
  const storeRevision = useWorkspaceStore(state => state.revision);
  const [title, setTitle] = useState(caption || t('思维导图', 'Mind Map'));
  const [svg, setSvg] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const doc = await mapApi.get(mapId);
        if (cancelled) return;
        const english = (window.document.documentElement.lang || navigator.language || 'zh').toLowerCase().startsWith('en');
        const fallbackTitle = t('未命名思维导图', 'Untitled Mind Map');
        const nextTitle = doc.title?.trim() || fallbackTitle;
        const sheet: MindSheet = doc.mapKind === 'mindmap' && doc.mindmap?.root
          ? doc.mindmap
          : createDefaultMindSheet(nextTitle, !english);
        const dark = window.document.documentElement.dataset.theme === 'dark'
          || window.matchMedia?.('(prefers-color-scheme: dark)').matches;
        const result = await mapApi.mindExportSvg(sheet, dark);
        if (cancelled) return;
        setTitle(nextTitle);
        setSvg(result.svg);
        setLoading(false);
      } catch (failure) {
        if (cancelled) return;
        setError(errorText(failure));
        setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [mapId, revision, storeRevision, refreshToken, t]);

  const open = () => { if (onOpen) onOpen(mapId); };
  return <section className="ax-mindmap-embed" aria-label={t('思维导图', 'Mind map')} data-loading={loading || undefined}>
    <header className="ax-mindmap-embed-head">
      <span className="ax-mindmap-embed-icon" aria-hidden="true"><Network size={18} /></span>
      <div className="ax-mindmap-embed-title">
        <strong>{title}</strong>
        <small>{readOnly ? t('只读预览', 'Read-only preview') : t('实时同步 · 双击画布或点击编辑', 'Live preview · Double-click or edit to open')}</small>
      </div>
      <button type="button" className="ax-mindmap-embed-iconbtn" title={t('刷新预览', 'Refresh preview')} aria-label={t('刷新预览', 'Refresh preview')}
        onClick={() => setRefreshToken(value => value + 1)}><RefreshCw size={15} /></button>
      {!readOnly && onDelete && <button type="button" className="ax-mindmap-embed-iconbtn" title={t('移除内嵌卡片', 'Remove embedded card')}
        aria-label={t('移除内嵌卡片', 'Remove embedded card')} onClick={onDelete}><Trash2 size={14} /></button>}
      {onOpen && <button type="button" className="ax-mindmap-embed-open" onClick={open}>
        <ExternalLink size={14} /><span>{t('编辑思维导图', 'Edit mind map')}</span></button>}
    </header>
    <div className="ax-mindmap-embed-canvas" onDoubleClick={open} title={t('双击在思维导图工作区打开', 'Double-click to open in Mind Map')}>
      {loading && !svg ? <div className="ax-mindmap-embed-state"><LoaderCircle size={18} className="ax-spin" />{t('正在载入思维导图…', 'Loading mind map…')}</div>
        : error ? <div className="ax-mindmap-embed-state is-error" role="alert">
          <span>{t('无法加载思维导图：', 'Unable to load mind map: ')}{error}</span>
          <button type="button" onClick={() => setRefreshToken(value => value + 1)}>{t('重试', 'Retry')}</button>
        </div>
        : <div className="ax-mindmap-embed-svg" dangerouslySetInnerHTML={{ __html: svg }} />}
      {loading && svg && <div className="ax-mindmap-embed-mask" aria-hidden="true"><LoaderCircle size={18} className="ax-spin" /></div>}
    </div>
  </section>;
}