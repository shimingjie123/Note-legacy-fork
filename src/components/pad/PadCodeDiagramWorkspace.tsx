import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, MutableRefObject, PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle, Check, ChevronDown, Code2, Columns2, Copy, Download, Eye, FileCode2, Image as ImageIcon,
  LayoutTemplate, Maximize, Minimize2, Minus, Palette, PanelLeft, Plus, RefreshCw, RotateCcw, WrapText, X,
} from 'lucide-react';
import { registerWorkspaceFlush } from '../../store/transitions';
import { writeClipboardText } from '../common/clipboard';
import { ResizableDock } from '../common/ResizableDock';
import { ResizableSplitPane } from '../common/ResizableSplitPane';
import { usePersistedFlag } from '../common/usePersistedFlag';
import { useHorizontalWheel } from '../common/useHorizontalWheel';
import {
  downloadTextFile, exportSvgMarkupToPng, handleCodeTextareaKeyDown, useWheelZoom,
} from '../common/studioUtils';
import {
  getPadDiagramSpec, PAD_CODE_DIAGRAM_SPECS, PAD_DIAGRAM_CATEGORIES, starterPadDiagramCode,
} from './padDiagramCatalog';
import type { PadCodeDiagramType } from './padDiagramCatalog';
import {
  adoptSvgScopedStyles, buildMermaidConfig, cleanupMermaidArtifacts, describeDiagramError, getDiagramThemeInfo,
  isDiagramTheme, normalizeRenderedSvg, PAD_DIAGRAM_THEMES, releaseAdoptedSvgStyles, restoreBlockedInlineStyles,
  themeExportBackground,
} from './codeDiagramRender';
import type { DiagramDiagnostic, DiagramTheme } from './codeDiagramRender';
import { isUseCaseDsl, renderUseCaseDiagramSvg } from './useCaseRenderer';
import type { PadDiagram, Translate } from './types';
import './padCodeDiagram.css';

type ViewMode = 'split' | 'code' | 'preview';
type RibbonTab = 'home' | 'style' | 'export';

const THEME_STORAGE_KEY = 'note.pad.diagramTheme';

export interface PadCodeDiagramWorkspaceProps {
  diagram: PadDiagram;
  dark: boolean;
  t: Translate;
  draftActionsRef?: MutableRefObject<{ getDraft: () => Partial<PadDiagram>; clearDirty: (resetToDiagram?: boolean) => void } | null>;
  onUpdate: (diagramId: string, patch: Partial<PadDiagram>) => Promise<void>;
  onRetry?: () => Promise<void>;
  onSaveConflictCopy?: () => Promise<void>;
  onDiscardAndReload?: () => Promise<void>;
}

let mermaidModulePromise: Promise<typeof import('mermaid')['default']> | null = null;
let mermaidRenderChain: Promise<void> = Promise.resolve();

function loadMermaid() {
  if (!mermaidModulePromise) {
    mermaidModulePromise = import('mermaid')
      .then(mod => mod.default)
      .catch(err => {
        mermaidModulePromise = null;
        throw err;
      });
  }
  return mermaidModulePromise;
}

function enqueueMermaidTask<T>(task: () => Promise<T>): Promise<T> {
  const next = mermaidRenderChain.catch(() => undefined).then(task);
  mermaidRenderChain = next.then(() => undefined, () => undefined);
  return next;
}

let renderSeq = 0;

function readStoredTheme(): DiagramTheme | null {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isDiagramTheme(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function PadCodeDiagramWorkspace({
  diagram, dark, t, draftActionsRef, onUpdate, onRetry, onSaveConflictCopy, onDiscardAndReload,
}: PadCodeDiagramWorkspaceProps) {
  const isChinese = t('中文', 'EN') === '中文';
  const diagramId = diagram.id;
  const initialType = (diagram.diagramType as PadCodeDiagramType | undefined) ?? 'sequence';
  const [diagramType, setDiagramType] = useState<PadCodeDiagramType>(initialType);
  const [title, setTitle] = useState(diagram.title);
  const [source, setSource] = useState(() => diagram.codeSource ?? starterPadDiagramCode(initialType, isChinese));
  const [debouncedSource, setDebouncedSource] = useState(source);
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [wordWrap, setWordWrap] = useState(true);
  const [ribbonTab, setRibbonTab] = useState<RibbonTab>('home');
  const [ribbonCollapsed, setRibbonCollapsed] = usePersistedFlag('note.ui.codeRibbonCollapsed', false);
  const ribbonBodyRef = useRef<HTMLDivElement>(null);
  useHorizontalWheel(ribbonBodyRef, !ribbonCollapsed);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const storedThemeRef = useRef<DiagramTheme | null>(readStoredTheme());
  const userPickedThemeRef = useRef<boolean>(Boolean(storedThemeRef.current));
  const [theme, setTheme] = useState<DiagramTheme>(() => storedThemeRef.current ?? (dark ? 'dark' : 'warm'));
  const themeInfo = getDiagramThemeInfo(theme);
  const [rendered, setRendered] = useState<{ svg: string; key: string; source: string }>({ svg: '', key: '', source: '' });
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<DiagramDiagnostic | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'dirty'>('saved');
  const [copied, setCopied] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{ kind: 'switch'; nextType: PadCodeDiagramType } | { kind: 'reset' } | null>(null);

  const [cam, setCam] = useState({ x: 0, y: 0, zoom: 1 });
  const userTransformedRef = useRef(false);
  const panRef = useRef<{ x: number; y: number; sx: number; sy: number } | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const svgWrapRef = useRef<HTMLDivElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const confirmCancelRef = useRef<HTMLButtonElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  const aliveRef = useRef(true);
  const editSeqRef = useRef(0);
  const dirtyRef = useRef(false);
  const titleDirtyRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const latestDraftRef = useRef({ title, source, diagramType, svgMarkup: rendered.svg, svgSource: rendered.source });
  latestDraftRef.current = { title, source, diagramType, svgMarkup: rendered.svg, svgSource: rendered.source };
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;
  const onRetryRef = useRef(onRetry);
  onRetryRef.current = onRetry;
  const diagramTitleRef = useRef(diagram.title);
  diagramTitleRef.current = diagram.title;

  const diagramPropRef = useRef(diagram);
  diagramPropRef.current = diagram;

  const showToast = useCallback((message: string) => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    setToast(message);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      if (aliveRef.current) setToast(null);
    }, 2200);
  }, []);

  useEffect(() => () => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
  }, []);

  const clearDirtyDraft = useCallback((resetToDiagram = false) => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    editSeqRef.current += 1;
    dirtyRef.current = false;
    titleDirtyRef.current = false;
    if (aliveRef.current) {
      if (resetToDiagram) {
        const cur = diagramPropRef.current;
        const nextType = (cur.diagramType as PadCodeDiagramType | undefined) ?? 'sequence';
        const nextCode = cur.codeSource ?? starterPadDiagramCode(nextType, isChinese);
        setDiagramType(nextType);
        setTitle(cur.title);
        setSource(nextCode);
        setDebouncedSource(nextCode);
        if (nextType !== latestDraftRef.current.diagramType || nextCode.trim() !== latestDraftRef.current.svgSource) {
          setRendered({ svg: '', key: '', source: '' });
        }
      }
      setSaveError(null);
      setSaveState('saved');
    }
  }, [isChinese]);

  useEffect(() => {
    if (!draftActionsRef) return;
    draftActionsRef.current = {
      getDraft: () => {
        const { title: nextTitle, source: nextSource, diagramType: nextType, svgMarkup, svgSource } = latestDraftRef.current;
        return {
          padKind: 'code',
          title: nextTitle.trim() || diagramTitleRef.current,
          diagramType: nextType,
          codeSource: nextSource,
          svgPreview: svgSource === nextSource.trim() ? (svgMarkup || null) : null,
        };
      },
      clearDirty: clearDirtyDraft,
    };
    return () => { draftActionsRef.current = null; };
  }, [draftActionsRef, clearDirtyDraft]);

  // Sync external reloads (e.g., Discard & Reload, sidebar rename, or external CLI updates) when not mid-edit
  useEffect(() => {
    if (!titleDirtyRef.current && diagram.title !== latestDraftRef.current.title) {
      setTitle(diagram.title);
    }
    if (!dirtyRef.current) {
      const nextType = (diagram.diagramType as PadCodeDiagramType | undefined) ?? 'sequence';
      const nextCode = diagram.codeSource ?? starterPadDiagramCode(nextType, isChinese);
      if (nextType !== latestDraftRef.current.diagramType || nextCode !== latestDraftRef.current.source) {
        setDiagramType(nextType);
        setSource(nextCode);
        setDebouncedSource(nextCode);
        setRendered({ svg: '', key: '', source: '' });
      }
    }
  }, [diagram.id, diagram.updatedAt, diagram.title, diagram.codeSource, diagram.diagramType, isChinese]);

  // Follow app light/dark toggle unless the user explicitly picked a theme
  useEffect(() => {
    if (userPickedThemeRef.current) return;
    setTheme(prev => {
      if (dark) return 'dark';
      return prev === 'dark' ? 'warm' : prev;
    });
  }, [dark]);

  // Debounce source rendering
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSource(source), 160);
    return () => window.clearTimeout(timer);
  }, [source]);

  const persistNow = useCallback((rethrow = false): Promise<void> => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const task = saveChainRef.current.catch(() => undefined).then(async () => {
      if (!dirtyRef.current) return;
      const saveSeq = editSeqRef.current;
      const includeTitle = titleDirtyRef.current;
      const { title: nextTitle, source: nextSource, diagramType: nextType, svgMarkup: nextSvg, svgSource } = latestDraftRef.current;
      if (aliveRef.current) {
        setSaveState('saving');
        setSaveError(null);
      }
      try {
        const patch: Partial<PadDiagram> = {
          padKind: 'code',
          diagramType: nextType,
          codeSource: nextSource,
          svgPreview: svgSource === nextSource.trim() ? (nextSvg || null) : null,
        };
        if (includeTitle) {
          patch.title = nextTitle.trim() || diagramTitleRef.current;
        }
        await onUpdateRef.current(diagramId, patch);
        if (editSeqRef.current === saveSeq) {
          dirtyRef.current = false;
          titleDirtyRef.current = false;
          if (aliveRef.current) setSaveState('saved');
        }
      } catch (cause) {
        if (aliveRef.current && editSeqRef.current === saveSeq) {
          setSaveState('dirty');
          setSaveError(cause instanceof Error ? cause.message : String(cause));
        }
        if (rethrow) throw cause;
      }
    });
    saveChainRef.current = task.catch(() => undefined);
    return task;
  }, [diagramId]);

  const persistNowRef = useRef(persistNow);
  persistNowRef.current = persistNow;

  const scheduleSave = useCallback(() => {
    editSeqRef.current += 1;
    dirtyRef.current = true;
    setSaveState('dirty');
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void persistNowRef.current(false);
    }, 550);
  }, []);

  // Register with global workspace flush so switching Pads flushes THIS diagram BEFORE opening the next one.
  useEffect(() => {
    aliveRef.current = true;
    const unregister = registerWorkspaceFlush(() => {
      if (dirtyRef.current) return persistNowRef.current(true);
    }, { priority: 95 });
    return () => {
      aliveRef.current = false;
      unregister();
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (dirtyRef.current) void persistNowRef.current(false);
    };
  }, [diagramId]);

  // Release CSP-workaround stylesheets when leaving the workspace
  useEffect(() => () => { releaseAdoptedSvgStyles(); }, []);

  // Render diagram (Custom UML Use Case renderer OR Mermaid renderer)
  useEffect(() => {
    let active = true;
    const code = debouncedSource.trim();
    const renderKey = `${diagramId}:${diagramType}`;
    if (!code) {
      setRendered({ svg: '', key: renderKey, source: '' });
      setRenderError(null);
      setRendering(false);
      return;
    }

    setRendering(true);
    const doRender = async () => {
      try {
        if (isUseCaseDsl(code)) {
          const svg = renderUseCaseDiagramSvg(code, themeInfo.isDark);
          if (active) {
            setRendered({ svg, key: renderKey, source: code });
            setRenderError(null);
            setRendering(false);
          }
          return;
        }

        const svgResult = await enqueueMermaidTask(async () => {
          if (!active) return null;
          const mermaid = await loadMermaid();
          if (!active) return null;
          let mmdId: string | null = null;
          try {
            mermaid.initialize(buildMermaidConfig(theme));
            mmdId = `note-pad-mmd-${++renderSeq}`;
            const result = await mermaid.render(mmdId, code);
            const normalized = normalizeRenderedSvg(result.svg);
            // Tauri's CSP blocks <style> and style="" inside live DOM; activate both via CSSOM instead.
            adoptSvgScopedStyles(normalized, { keepPrevious: true });
            return normalized;
          } finally {
            if (mmdId) cleanupMermaidArtifacts(mmdId);
          }
        });
        if (active && svgResult !== null) {
          setRendered({ svg: svgResult, key: renderKey, source: code });
          setRenderError(null);
          setRendering(false);
        }
      } catch (err) {
        if (active) {
          const msg = err instanceof Error ? err.message : String(err);
          setRenderError(describeDiagramError(msg, isChinese));
          setRendering(false);
        }
      }
    };

    void doRender();
    return () => { active = false; };
  }, [debouncedSource, theme, themeInfo.isDark, diagramId, diagramType, isChinese]);

  // After the SVG mounts, re-apply any inline style="" attributes that the CSP blocked.
  useEffect(() => {
    if (!rendered.svg) return;
    restoreBlockedInlineStyles(svgWrapRef.current);
  }, [rendered.svg]);

  const fitView = useCallback(() => {
    const vp = viewportRef.current;
    const svg = svgWrapRef.current?.querySelector('svg');
    if (!vp || !svg) {
      setCam({ x: 0, y: 0, zoom: 1 });
      return;
    }
    const vb = svg.viewBox?.baseVal;
    const attrW = Number(svg.getAttribute('width'));
    const attrH = Number(svg.getAttribute('height'));
    let sw = (vb && vb.width > 0) ? vb.width : (Number.isFinite(attrW) && attrW > 0 ? attrW : 0);
    let sh = (vb && vb.height > 0) ? vb.height : (Number.isFinite(attrH) && attrH > 0 ? attrH : 0);
    if (!sw || !sh) {
      try {
        const bbox = svg.getBBox();
        if (bbox.width > 0 && bbox.height > 0) {
          sw = bbox.width + 24;
          sh = bbox.height + 24;
        }
      } catch {
        // fallback below
      }
    }
    sw = sw || 640;
    sh = sh || 420;
    const availW = Math.max(180, vp.clientWidth - 64);
    const availH = Math.max(180, vp.clientHeight - 96);
    const nextZoom = Math.max(0.2, Math.min(1.2, Math.min(availW / sw, availH / sh)));
    userTransformedRef.current = false;
    setCam({ x: 0, y: 0, zoom: Number(nextZoom.toFixed(2)) });
  }, []);

  // Auto-fit strictly AFTER the newly rendered SVG has mounted in DOM (re-fit whenever the displayed svg changes)
  const lastFittedRef = useRef('');
  useEffect(() => {
    if (!rendered.svg || !rendered.key) return;
    if (lastFittedRef.current === rendered.svg) return;
    lastFittedRef.current = rendered.svg;
    requestAnimationFrame(() => fitView());
  }, [rendered, fitView]);

  // Re-fit when viewport resizes (e.g. toggling Split <-> Preview, library panel, fullscreen) unless user manually zoomed/panned
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp || viewMode === 'code' || typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    const observer = new ResizeObserver(() => {
      if (userTransformedRef.current) return;
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => fitView());
    });
    observer.observe(vp);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [viewMode, fullscreen, libraryOpen, fitView, rendered.svg]);

  // Native non-passive wheel listener so zoom never triggers browser scroll warnings
  useWheelZoom(
    viewportRef,
    true,
    factor => {
      userTransformedRef.current = true;
      setCam(c => ({ ...c, zoom: Math.max(0.2, Math.min(5, Number((c.zoom * factor).toFixed(3)))) }));
    },
    [viewMode],
  );

  // Escape exits fullscreen (only when no dialog is open)
  useEffect(() => {
    if (!fullscreen || pendingConfirm) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [fullscreen, pendingConfirm]);

  // Keyboard & focus handling for replace-code confirmation dialog
  useEffect(() => {
    if (!pendingConfirm) return;
    confirmCancelRef.current?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPendingConfirm(null);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [pendingConfirm]);

  const spec = useMemo(() => getPadDiagramSpec(diagramType), [diagramType]);
  const SpecIcon = spec.icon;
  const lineCount = useMemo(() => source.split('\n').length, [source]);
  const charCount = source.length;

  const isSourceStarter = (text: string, type: PadCodeDiagramType) => {
    const trimmed = text.trim();
    return !trimmed
      || trimmed === starterPadDiagramCode(type, true).trim()
      || trimmed === starterPadDiagramCode(type, false).trim();
  };

  const applySwitchDiagramType = (nextType: PadCodeDiagramType) => {
    setPendingConfirm(null);
    setDiagramType(nextType);
    const nextCode = starterPadDiagramCode(nextType, isChinese);
    setRendered({ svg: '', key: '', source: '' });
    setSource(nextCode);
    setDebouncedSource(nextCode);
    scheduleSave();
  };

  const applyResetTemplate = () => {
    setPendingConfirm(null);
    const next = starterPadDiagramCode(diagramType, isChinese);
    setRendered({ svg: '', key: '', source: '' });
    setSource(next);
    setDebouncedSource(next);
    scheduleSave();
  };

  const switchDiagramType = (nextType: PadCodeDiagramType) => {
    if (nextType === diagramType) return;
    if (!isSourceStarter(source, diagramType)) {
      setPendingConfirm({ kind: 'switch', nextType });
      return;
    }
    applySwitchDiagramType(nextType);
  };

  const requestResetTemplate = () => {
    if (!isSourceStarter(source, diagramType)) {
      setPendingConfirm({ kind: 'reset' });
      return;
    }
    applyResetTemplate();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    handleCodeTextareaKeyDown(event, source, setSource, () => { void persistNowRef.current(false); }, scheduleSave);
  };

  const handleCopyCode = async () => {
    try {
      setActionError(null);
      await writeClipboardText(source);
      setCopied(true);
      showToast(t('已复制图表代码', 'Diagram code copied'));
      window.setTimeout(() => { if (aliveRef.current) setCopied(false); }, 1400);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const handleExportSvg = async () => {
    if (!rendered.svg) return;
    try {
      setActionError(null);
      const saved = await downloadTextFile(`${title.trim() || spec.defaultTitleEn}.svg`, rendered.svg, 'image/svg+xml;charset=utf-8');
      if (saved) showToast(t('已导出 SVG 矢量图', 'SVG exported'));
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const handleExportPng = async () => {
    if (!rendered.svg) return;
    try {
      setActionError(null);
      const outcome = await exportSvgMarkupToPng(rendered.svg, title.trim() || spec.defaultTitleEn, themeExportBackground(theme));
      if (outcome === 'png') showToast(t('已导出高清 PNG（2x）', 'PNG exported (2x)'));
      else if (outcome === 'svg') showToast(t('当前环境无法栅格化，已改为导出 SVG', 'Rasterization unavailable — exported SVG instead'));
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const handleRetrySave = async () => {
    setSaveError(null);
    try {
      if (onRetryRef.current) {
        await onRetryRef.current();
      }
      if (dirtyRef.current) {
        await persistNowRef.current(true);
      }
      if (aliveRef.current) {
        setSaveError(null);
        setSaveState(dirtyRef.current ? 'dirty' : 'saved');
      }
    } catch (cause) {
      if (aliveRef.current) {
        setSaveState('dirty');
        setSaveError(cause instanceof Error ? cause.message : String(cause));
      }
    }
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    panRef.current = { x: cam.x, y: cam.y, sx: e.clientX, sy: e.clientY };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    if (!pan) return;
    userTransformedRef.current = true;
    setCam(c => ({ ...c, x: pan.x + (e.clientX - pan.sx), y: pan.y + (e.clientY - pan.sy) }));
  };
  const onPointerUp = () => { panRef.current = null; };

  const pickTheme = (next: DiagramTheme) => {
    userPickedThemeRef.current = true;
    setTheme(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage failures
    }
  };

  const zoomBy = (factor: number) => {
    userTransformedRef.current = true;
    setCam(c => ({ ...c, zoom: Math.max(0.2, Math.min(5, Number((c.zoom * factor).toFixed(3)))) }));
  };

  const rootClass = 'pad-code-studio' + (fullscreen ? ' is-fullscreen' : '');
  const viewportStyle: CSSProperties = {
    backgroundColor: themeInfo.canvasBg,
    backgroundImage: `radial-gradient(${themeInfo.canvasDot} 1px, transparent 1px)`,
    backgroundSize: `${themeInfo.canvasDotSize} ${themeInfo.canvasDotSize}`,
  };

  const saveLabel = saveError
    ? t('保存失败', 'Save failed')
    : saveState === 'saving' ? t('保存中…', 'Saving…') : saveState === 'dirty' ? t('未保存', 'Unsaved') : t('已保存', 'Saved');

  const editorPane = viewMode !== 'preview' && (
          <div className={'pad-code-editor-pane' + (viewMode === 'code' ? ' is-solo' : '')}>
            <div className="pad-code-editor-head">
              <span className="pad-code-dsl-tag">{spec.engine === 'usecase' ? 'UML Use Case' : 'Mermaid'}</span>
              <span className="pad-code-editor-meta">{lineCount} {t('行', 'lines')} · {charCount} {t('字符', 'chars')}</span>
              <span className="pad-code-editor-head-spacer" />
              <button
                type="button"
                className={'pad-code-mini-btn' + (wordWrap ? ' is-active' : '')}
                onClick={() => setWordWrap(w => !w)}
                title={t('自动换行', 'Toggle Word Wrap')}
              >
                <WrapText size={11} /><span>{t('换行', 'Wrap')}</span>
              </button>
              <button
                type="button"
                className="pad-code-mini-btn"
                onClick={requestResetTemplate}
                title={t('重置为示例模板', 'Reset to Starter Template')}
              >
                <RefreshCw size={11} /><span>{t('示例模板', 'Template')}</span>
              </button>
            </div>
            {spec.snippets.length > 0 && (
              <div className="pad-code-snippets" aria-label={t('快捷片段', 'Quick snippets')}>
                <span className="pad-code-snippets-label">{t('快捷片段', 'Snippets')}</span>
                {spec.snippets.map((snip, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className="pad-code-snippet-chip"
                    onClick={() => {
                      setSource(prev => prev + snip.code);
                      scheduleSave();
                      showToast(t(`已追加片段：${snip.labelZh}`, `Inserted snippet: ${snip.labelEn}`));
                    }}
                  >
                    <Plus size={11} />
                    {t(snip.labelZh, snip.labelEn)}
                  </button>
                ))}
              </div>
            )}
            <div className="pad-code-editor-scroll">
              {!wordWrap && (
                <div ref={gutterRef} className="pad-code-gutter" aria-hidden="true">
                  {Array.from({ length: lineCount }, (_, i) => (
                    <div key={i} className={renderError?.line === i + 1 ? 'is-error-line' : ''}>{i + 1}</div>
                  ))}
                </div>
              )}
              <textarea
                className={'pad-code-textarea' + (wordWrap ? ' is-wrapped' : '')}
                spellCheck={false}
                value={source}
                aria-label={t('图表代码编辑器', 'Diagram Code Editor')}
                onChange={e => {
                  setSource(e.currentTarget.value);
                  scheduleSave();
                }}
                onKeyDown={handleKeyDown}
                onScroll={e => {
                  if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                }}
              />
            </div>
            {renderError && viewMode === 'code' && (
              <div className="pad-code-editor-diag" role="alert">
                <AlertCircle size={14} />
                <div>
                  <strong>{renderError.summary}</strong>
                </div>
              </div>
            )}
          </div>
        );
  const canvasPane = viewMode !== 'code' && (
          <div className="pad-code-canvas-pane">
            <div
              ref={viewportRef}
              className="pad-code-viewport"
              style={viewportStyle}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onLostPointerCapture={onPointerUp}
            >
              <div
                ref={svgWrapRef}
                className={'pad-code-svg-wrap' + (rendered.svg && !renderError ? '' : ' is-empty')}
                style={{ transform: `translate(calc(-50% + ${cam.x}px), calc(-50% + ${cam.y}px)) scale(${cam.zoom})` }}
                dangerouslySetInnerHTML={{ __html: rendered.svg }}
              />
            </div>

            {!rendered.svg && !renderError && (
              <div className="pad-code-empty-hint" aria-live="polite">
                {rendering ? (
                  <><span className="pad-code-spinner" aria-hidden="true" />{t('正在渲染图表…', 'Rendering diagram…')}</>
                ) : (
                  <><FileCode2 size={16} />{t('输入图表代码后会自动生成预览', 'Type diagram code to generate a live preview')}</>
                )}
              </div>
            )}

            {rendering && rendered.svg && !renderError && (
              <div className="pad-code-rendering-chip" aria-live="polite">
                <span className="pad-code-spinner" aria-hidden="true" />{t('正在更新…', 'Updating…')}
              </div>
            )}

            {renderError && (
              <div className="pad-code-error-card" role="alert">
                <div className="pad-code-error-card-head">
                  <AlertCircle size={15} />
                  <strong>{renderError.summary}</strong>
                </div>
                {renderError.detail && <pre>{renderError.detail}</pre>}
                <p>
                  {renderError.line !== null
                    ? t(`请检查第 ${renderError.line} 行的语法；修改后会自动重新渲染。`, `Check the syntax near line ${renderError.line}; the preview refreshes as you type.`)
                    : t('修改代码后会自动重新渲染。', 'The preview refreshes automatically after you edit the code.')}
                </p>
              </div>
            )}

            <div className="pad-code-canvas-badge" aria-hidden="true">
              <Palette size={12} />
              {t(themeInfo.labelZh, themeInfo.labelEn)}
            </div>

            <div className="pad-code-hud">
              <button type="button" onClick={() => zoomBy(1 / 1.15)} title={t('缩小', 'Zoom Out')} aria-label={t('缩小', 'Zoom Out')}>
                <Minus size={13} />
              </button>
              <button type="button" className="pad-code-hud-zoom" onClick={() => { userTransformedRef.current = true; setCam({ x: 0, y: 0, zoom: 1 }); }} title={t('重置为 100%', 'Reset to 100%')}>
                {Math.round(cam.zoom * 100)}%
              </button>
              <button type="button" onClick={() => zoomBy(1.15)} title={t('放大', 'Zoom In')} aria-label={t('放大', 'Zoom In')}>
                <Plus size={13} />
              </button>
              <div className="pad-code-hud-sep" />
              <button type="button" onClick={fitView} title={t('适应画布', 'Fit to Canvas')} aria-label={t('适应画布', 'Fit to Canvas')}>
                <Maximize size={13} />
              </button>
            </div>
          </div>
        );

  return (
    <section className={rootClass} aria-label={t('代码绘图工作台', 'Code Diagram Studio')} data-theme-kind={themeInfo.isDark ? 'dark' : 'light'}>
      {/* ── Title bar ─────────────────────────────────────────────── */}
      <header className="pad-code-topbar">
        <div className="pad-code-topbar-left">
          <button
            type="button"
            className={'pad-code-lib-toggle' + (libraryOpen ? ' is-active' : '')}
            onClick={() => setLibraryOpen(v => !v)}
            title={t('打开 / 收起图表模板库', 'Toggle diagram template library')}
            aria-expanded={libraryOpen}
          >
            <PanelLeft size={14} />
            <span>{t('模板库', 'Templates')}</span>
          </button>
          <span className="pad-code-type-pill" title={t(spec.descZh, spec.descEn)}>
            <SpecIcon size={13} />
            <span>{t(spec.labelZh, spec.labelEn)}</span>
          </span>
          <input
            className="pad-code-title-input"
            value={title}
            aria-label={t('图表标题', 'Diagram Title')}
            placeholder={t('未命名图表', 'Untitled diagram')}
            onChange={e => {
              titleDirtyRef.current = true;
              setTitle(e.currentTarget.value);
              scheduleSave();
            }}
            onBlur={() => { if (dirtyRef.current) void persistNow(false); }}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
          <span className="pad-code-save-chip" data-state={saveError ? 'error' : saveState} title={saveError ?? undefined}>
            <i aria-hidden="true" />
            {saveLabel}
          </span>
        </div>

        <div className="pad-code-topbar-right">
          <div className="pad-code-segmented" role="group" aria-label={t('视图模式', 'View Mode')}>
            <button type="button" className={viewMode === 'code' ? 'is-active' : ''} onClick={() => setViewMode('code')} title={t('仅代码', 'Code only')}>
              <Code2 size={13} /><span>{t('代码', 'Code')}</span>
            </button>
            <button type="button" className={viewMode === 'split' ? 'is-active' : ''} onClick={() => setViewMode('split')} title={t('代码 + 预览分屏', 'Split view')}>
              <Columns2 size={13} /><span>{t('分屏', 'Split')}</span>
            </button>
            <button type="button" className={viewMode === 'preview' ? 'is-active' : ''} onClick={() => setViewMode('preview')} title={t('仅预览', 'Preview only')}>
              <Eye size={13} /><span>{t('预览', 'Preview')}</span>
            </button>
          </div>
          <button
            type="button"
            className={'pad-code-icon-btn' + (fullscreen ? ' is-active' : '')}
            onClick={() => setFullscreen(v => !v)}
            title={fullscreen ? t('退出全屏（Esc）', 'Exit fullscreen (Esc)') : t('全屏专注', 'Focus mode')}
            aria-label={fullscreen ? t('退出全屏', 'Exit fullscreen') : t('全屏专注', 'Focus mode')}
          >
            {fullscreen ? <Minimize2 size={15} /> : <Maximize size={15} />}
          </button>
        </div>
      </header>

      {/* ── Ribbon ─────────────────────────────────────────────────── */}
      <div className="pad-code-ribbon" role="tablist" aria-label={t('功能选项卡', 'Ribbon tabs')}>
        {([
          ['home', t('开始', 'Home')],
          ['style', t('样式', 'Style')],
          ['export', t('导出', 'Export')],
        ] as [RibbonTab, string][]).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={ribbonTab === id}
            className={'pad-code-ribbon-tab' + (ribbonTab === id ? ' is-active' : '')}
            onClick={() => { setRibbonTab(id); if (ribbonCollapsed) setRibbonCollapsed(false); }}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className="ax-toolbar-collapse pad-code-ribbon-collapse"
          aria-expanded={!ribbonCollapsed}
          title={ribbonCollapsed ? t('展开功能区工具栏', 'Expand Ribbon') : t('收起功能区工具栏', 'Collapse Ribbon')}
          aria-label={ribbonCollapsed ? t('展开功能区工具栏', 'Expand Ribbon') : t('收起功能区工具栏', 'Collapse Ribbon')}
          onClick={() => setRibbonCollapsed(!ribbonCollapsed)}
        >
          <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
          <span>{ribbonCollapsed ? t('展开', 'Expand') : t('收起', 'Collapse')}</span>
        </button>
      </div>

      {!ribbonCollapsed && <div className="pad-code-ribbon-body" role="tabpanel" ref={ribbonBodyRef}>
        {ribbonTab === 'home' && (
          <>
            <div className="pad-code-rb-group">
              <div className="pad-code-rb-items">
                <button type="button" className="pad-code-rb-btn" onClick={requestResetTemplate} title={t('用当前类型的示例模板替换代码', 'Reset to starter template')}>
                  <RotateCcw size={16} /><span>{t('示例模板', 'Starter')}</span>
                </button>
                <button type="button" className="pad-code-rb-btn" onClick={() => void handleCopyCode()} title={t('复制全部图表代码', 'Copy diagram code')}>
                  {copied ? <Check size={16} /> : <Copy size={16} />}<span>{copied ? t('已复制', 'Copied') : t('复制代码', 'Copy')}</span>
                </button>
              </div>
              <div className="pad-code-rb-label">{t('编辑', 'Edit')}</div>
            </div>
            <div className="pad-code-rb-sep" />
            <div className="pad-code-rb-group">
              <div className="pad-code-rb-items">
                <button type="button" className={'pad-code-rb-btn' + (wordWrap ? ' is-toggled' : '')} onClick={() => setWordWrap(w => !w)} title={t('自动换行（关闭后显示行号）', 'Word wrap (line numbers when off)')}>
                  <WrapText size={16} /><span>{t('自动换行', 'Wrap')}</span>
                </button>
                <button type="button" className="pad-code-rb-btn" onClick={fitView} title={t('缩放至适应预览区域', 'Fit diagram to canvas')}>
                  <Maximize size={16} /><span>{t('适应画布', 'Fit')}</span>
                </button>
              </div>
              <div className="pad-code-rb-label">{t('视图', 'View')}</div>
            </div>
            <div className="pad-code-rb-sep" />
            <div className="pad-code-rb-group pad-code-rb-info">
              <div className="pad-code-rb-hint">
                <FileCode2 size={14} />
                <span>
                  {spec.engine === 'usecase' ? 'UML Use Case DSL' : 'Mermaid'}
                  {' · '}
                  <strong>{spec.labelZh && t(spec.labelZh, spec.labelEn)}</strong>
                  {' — '}
                  {t(spec.descZh, spec.descEn)}
                </span>
              </div>
              <div className="pad-code-rb-label">{t('当前图表', 'Current')}</div>
            </div>
          </>
        )}

        {ribbonTab === 'style' && (
          <div className="pad-code-theme-strip" role="radiogroup" aria-label={t('图表配色主题', 'Diagram theme')}>
            {PAD_DIAGRAM_THEMES.map(item => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={theme === item.id}
                className={'pad-code-theme-card' + (theme === item.id ? ' is-active' : '')}
                onClick={() => pickTheme(item.id)}
                title={t(item.descZh, item.descEn)}
              >
                <span className="pad-code-theme-swatches" aria-hidden="true">
                  <i style={{ background: item.canvasBg }} />
                  <i style={{ background: item.swatch[1] }} />
                  <i style={{ background: item.swatch[2] }} />
                  <i style={{ background: item.swatch[3] }} />
                </span>
                <span className="pad-code-theme-meta">
                  <strong>{t(item.labelZh, item.labelEn)}</strong>
                  <em>{t(item.descZh, item.descEn)}</em>
                </span>
                {theme === item.id && <Check size={13} className="pad-code-theme-check" />}
              </button>
            ))}
          </div>
        )}

        {ribbonTab === 'export' && (
          <>
            <div className="pad-code-rb-group">
              <div className="pad-code-rb-items">
                <button type="button" className="pad-code-rb-btn" onClick={() => void handleExportSvg()} disabled={!rendered.svg} title={t('导出矢量 SVG（可无限放大、可再编辑）', 'Export vector SVG')}>
                  <FileCode2 size={16} /><span>SVG</span>
                </button>
                <button type="button" className="pad-code-rb-btn" onClick={() => void handleExportPng()} disabled={!rendered.svg} title={t('导出 2 倍高清 PNG（带当前主题背景）', 'Export 2x PNG with theme background')}>
                  <ImageIcon size={16} /><span>PNG 2x</span>
                </button>
                <button type="button" className="pad-code-rb-btn" onClick={() => void handleCopyCode()} title={t('复制全部图表代码', 'Copy diagram code')}>
                  {copied ? <Check size={16} /> : <Copy size={16} />}<span>{t('复制代码', 'Copy')}</span>
                </button>
              </div>
              <div className="pad-code-rb-label">{t('文件导出', 'Export')}</div>
            </div>
            <div className="pad-code-rb-sep" />
            <div className="pad-code-rb-group pad-code-rb-info">
              <div className="pad-code-rb-hint">
                <Download size={14} />
                <span>{t('SVG 为矢量格式，适合插入文档与演示；PNG 以 2x 分辨率导出并铺上当前主题底色。', 'SVG stays vector-sharp for docs & slides; PNG exports at 2x on the active theme canvas.')}</span>
              </div>
              <div className="pad-code-rb-label">{t('提示', 'Tip')}</div>
            </div>
          </>
        )}
      </div>}

      {saveError && (
        <div className="pad-code-error-bar" role="alert">
          <AlertCircle size={13} />
          <span>{t('保存失败：', 'Save failed: ')}{saveError}</span>
          <button type="button" className="pad-code-mini-btn" onClick={() => { void handleRetrySave(); }}>
            {t('重试', 'Retry')}
          </button>
          {onSaveConflictCopy && (
            <button type="button" className="pad-code-mini-btn" onClick={() => {
              void onSaveConflictCopy().catch((cause: unknown) => {
                if (aliveRef.current) setActionError(cause instanceof Error ? cause.message : String(cause));
              });
            }}>
              {t('另存为副本', 'Save Copy')}
            </button>
          )}
          {onDiscardAndReload && (
            <button type="button" className="pad-code-mini-btn" onClick={() => {
              clearDirtyDraft(true);
              void onDiscardAndReload().catch((cause: unknown) => {
                if (aliveRef.current) setActionError(cause instanceof Error ? cause.message : String(cause));
              });
            }}>
              {t('放弃并重载', 'Discard')}
            </button>
          )}
        </div>
      )}

      {actionError && (
        <div className="pad-code-error-bar" role="alert">
          <AlertCircle size={13} />
          <span>{actionError}</span>
          <button type="button" className="pad-code-mini-btn" aria-label={t('关闭提示', 'Dismiss')} onClick={() => setActionError(null)}>
            <X size={12} />
          </button>
        </div>
      )}

      {/* ── Body ──────────────────────────────────────────────────── */}
      <div className="pad-code-body">
{libraryOpen && (
          <ResizableDock className="pad-code-library" storageKey="pad.codeLibraryWidth" defaultWidth={236} minWidth={0} maxWidth={100000}
            label={t('调整模板库宽度', 'Resize template library')} hint={t('拖动调整模板库宽度，双击恢复默认', 'Drag to resize the template library, double-click to reset')}>
            <div className="pad-code-library-head">
              <strong><LayoutTemplate size={14} />{t('图表模板库', 'Template Library')}</strong>
              <button type="button" className="pad-code-icon-btn is-ghost" onClick={() => setLibraryOpen(false)} aria-label={t('收起模板库', 'Collapse library')}>
                <X size={14} />
              </button>
            </div>
            <div className="pad-code-library-scroll">
              {PAD_DIAGRAM_CATEGORIES.map(cat => (
                <section key={cat.id} className="pad-code-library-group">
                  <h4>{t(cat.labelZh, cat.labelEn)}</h4>
                  <div className="pad-code-library-list">
                    {PAD_CODE_DIAGRAM_SPECS.filter(item => item.category === cat.id).map(item => {
                      const Icon = item.icon;
                      const activeItem = item.type === diagramType;
                      return (
                        <button
                          key={item.type}
                          type="button"
                          className={'pad-code-lib-item' + (activeItem ? ' is-active' : '')}
                          onClick={() => switchDiagramType(item.type)}
                          title={t(item.descZh, item.descEn)}
                          style={{ '--item-accent': item.accentHex } as CSSProperties}
                          aria-current={activeItem ? 'true' : undefined}
                        >
                          <span className="pad-code-lib-icon" aria-hidden="true"><Icon size={15} /></span>
                          <span className="pad-code-lib-text">
                            <strong>{t(item.labelZh, item.labelEn)}</strong>
                            <em>{t(item.descZh, item.descEn)}</em>
                          </span>
                          {activeItem && <Check size={13} className="pad-code-lib-check" />}
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          </ResizableDock>
        )}

        {viewMode === 'split' ? (
          <ResizableSplitPane
            storageKey="note.pad.codeSplitWidth.v1"
            defaultRatio={0.42}
            minFirst={260}
            minSecond={280}
            className="pad-code-split"
            firstClassName="pad-code-split-first"
            secondClassName="pad-code-split-second"
            label={t('调整分屏宽度', 'Resize split view')}
            hint={t('左右拖动调整代码与画布宽度，双击恢复默认', 'Drag to resize code and canvas · double-click to reset')}
            first={editorPane}
            second={canvasPane}
          />
        ) : <>
          {editorPane}
          {canvasPane}
        </>}
      </div>

      {toast && (
        <div className="pad-code-toast" role="status">
          <Check size={13} />{toast}
        </div>
      )}

      {pendingConfirm && createPortal(
        <div className="pad-code-confirm-backdrop" role="presentation" onClick={() => setPendingConfirm(null)}>
          <div
            className="pad-code-confirm-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={pendingConfirm.kind === 'switch' ? t('切换图表类型', 'Switch Diagram Type') : t('重置示例模板', 'Reset Starter Template')}
            onClick={e => e.stopPropagation()}
          >
            <h3>{t('替换当前图表代码？', 'Replace current diagram code?')}</h3>
            <p>
              {pendingConfirm.kind === 'switch'
                ? t('切换图表类型将用新模板覆盖当前编辑的代码，是否继续？', 'Switching diagram type will replace your edited source with the new template. Continue?')
                : t('重置示例模板将覆盖当前编辑的代码，是否继续？', 'Resetting to the starter template will overwrite your edited source. Continue?')}
            </p>
            <div className="pad-code-confirm-actions">
              <button ref={confirmCancelRef} type="button" className="pad-code-btn" onClick={() => setPendingConfirm(null)}>{t('取消', 'Cancel')}</button>
              <button
                type="button"
                className="pad-code-btn is-primary"
                onClick={() => {
                  if (pendingConfirm.kind === 'switch') applySwitchDiagramType(pendingConfirm.nextType);
                  else applyResetTemplate();
                }}
              >
                {pendingConfirm.kind === 'switch' ? t('切换并替换', 'Switch & Replace') : t('重置并替换', 'Reset & Replace')}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </section>
  );
}