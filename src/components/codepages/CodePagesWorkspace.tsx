import { useCallback, useEffect, useRef, useState } from 'react';
import { Code2, FilePlus2, Layers, LoaderCircle, RefreshCw } from 'lucide-react';
import { useLanguage } from '../common/useLanguage';
import { message } from '../common/models';
import { useWorkspaceStore } from '../../store';
import { withWorkspaceWriteBarrier } from '../../store/transitions';
import { workspaceApi } from '../workspace/api';
import type { BlockPage } from '../workspace/domain';
import { StudioPageEditor } from '../workspace/StudioPageEditor';
import { getStudioPageKind, STUDIO_PAGE_SPECS } from '../workspace/studioPageCatalog';
import type { StudioPageKind } from '../workspace/studioPageCatalog';
import { PAD_CODE_DIAGRAM_SPECS, PAD_DIAGRAM_CATEGORIES } from '../pad/padDiagramCatalog';
import PadWorkspace from '../pad';
import { createCodeDiagramEntry, createStudioPageEntry } from './actions';
import { notifyCodePagesChanged, useCodePagesCatalog } from './catalog';
import type { CodePageEntry } from './catalog';
import { DocChip, StudioKindChip } from './ui';
import './codepages.css';

interface CodePagesWorkspaceProps {
  onOpenNote: (id: string) => void;
  onNotice: (message: string) => void;
  onError: (error: unknown) => void;
}

function StudioCodePane({ entry, entries, onNotice, onError }: {
  entry: CodePageEntry;
  entries: CodePageEntry[];
  onNotice: (message: string) => void;
  onError: (error: unknown) => void;
}) {
  const t = useLanguage();
  const [page, setPage] = useState<BlockPage | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const lastSavedTitle = useRef<string>('');

  useEffect(() => {
    let cancelled = false;
    setPage(null);
    setLoadError(null);
    workspaceApi.page(entry.id).then(loaded => {
      if (cancelled) return;
      lastSavedTitle.current = loaded.title ?? '';
      setPage(loaded);
    }).catch((failure: unknown) => {
      if (cancelled) return;
      setLoadError(message(failure));
    });
    return () => { cancelled = true; };
  }, [entry.id, attempt]);

  const kind = page ? getStudioPageKind(page) : null;

  const onSaved = useCallback((saved: BlockPage) => {
    setPage(saved);
    if ((saved.title ?? '') !== lastSavedTitle.current) {
      lastSavedTitle.current = saved.title ?? '';
      notifyCodePagesChanged();
    }
  }, []);

  const onDelete = useCallback(async () => {
    await withWorkspaceWriteBarrier(async () => {
      await workspaceApi.deletePage(entry.id);
      const state = useWorkspaceStore.getState();
      state.forgetEntity(entry.id, 'code');
      const remaining = entries.filter(candidate => candidate.id !== entry.id);
      if (state.section === 'code' && state.selectedBySection.code === entry.id) state.select(remaining[0]?.id ?? null);
      state.refresh();
    });
    notifyCodePagesChanged();
    onNotice(t('已删除代码页面', 'Code page deleted'));
  }, [entry.id, entries, onNotice, t]);

  const onDuplicate = useCallback(() => {
    void withWorkspaceWriteBarrier(async () => {
      const copy = await workspaceApi.duplicatePage(entry.id);
      const state = useWorkspaceStore.getState();
      state.refresh();
      if (state.section === 'code') state.select(copy.id);
    }).then(() => { notifyCodePagesChanged(); })
      .catch((failure: unknown) => onError(failure));
  }, [entry.id, onError]);

  if (loadError) {
    return <div className="ax-code-message" role="alert">
      <p>{loadError}</p>
      <button type="button" onClick={() => setAttempt(value => value + 1)}><RefreshCw size={13} />{t('重试', 'Retry')}</button>
    </div>;
  }
  if (!page || !kind) {
    return <div className="ax-code-message" role="status"><LoaderCircle className="ax-code-spinner" size={18} /><span>{t('正在打开页面…', 'Opening page…')}</span></div>;
  }
  return <div className="ax-code-editor-host">
    <StudioPageEditor key={page.id} page={page} kind={kind} onSaved={onSaved} onDelete={onDelete} onDuplicate={onDuplicate} onNotice={onNotice} onError={onError} />
  </div>;
}

function CodePagesHome({ onError }: Pick<CodePagesWorkspaceProps, 'onError'>) {
  const t = useLanguage();
  const english = t('中文', 'EN') === 'EN';
  const [busy, setBusy] = useState<string | null>(null);
  const createStudio = (kind: StudioPageKind) => {
    if (busy) return;
    setBusy('studio:' + kind);
    void createStudioPageEntry(kind, english)
      .catch((failure: unknown) => onError(failure))
      .finally(() => setBusy(null));
  };
  const createDiagram = (type: typeof PAD_CODE_DIAGRAM_SPECS[number]['type']) => {
    if (busy) return;
    setBusy('diagram:' + type);
    void createCodeDiagramEntry(type, english)
      .catch((failure: unknown) => onError(failure))
      .finally(() => setBusy(null));
  };
  return <div className="ax-code-home">
    <header className="ax-code-home-hero">
      <span className="ax-code-home-mark" aria-hidden="true"><Code2 size={22} strokeWidth={2.1} /></span>
      <div>
        <h1>{t('代码页面', 'Code Pages')}</h1>
        <p>{t('用代码驱动、左右分屏实时预览的页面都集中在这里：实时渲染文档与 Mermaid 代码绘图。', 'Every code-driven, split-preview page lives here: live-rendered documents and Mermaid code diagrams.')}</p>
      </div>
    </header>
    <section className="ax-code-home-section" aria-labelledby="ax-code-home-studio">
      <h2 id="ax-code-home-studio"><Layers size={14} />{t('实时渲染页面', 'Live Preview Pages')}</h2>
      <div className="ax-code-home-grid">
        {STUDIO_PAGE_SPECS.map(spec => <button type="button" key={spec.kind} className="ax-code-home-card" disabled={busy !== null}
          onClick={() => createStudio(spec.kind)}>
          <StudioKindChip kind={spec.kind} size="lg" />
          <span className="ax-code-home-card-text">
            <strong>{t(spec.menuLabelZh, spec.menuLabelEn)}</strong>
            <small>{t(spec.descZh, spec.descEn)}</small>
          </span>
          {busy === 'studio:' + spec.kind && <LoaderCircle className="ax-code-spinner" size={14} />}
        </button>)}
      </div>
    </section>
    <section className="ax-code-home-section" aria-labelledby="ax-code-home-diagrams">
      <h2 id="ax-code-home-diagrams"><FilePlus2 size={14} />{t('代码绘图 · Mermaid', 'Code Diagrams · Mermaid')}</h2>
      {PAD_DIAGRAM_CATEGORIES.map(category => {
        const specs = PAD_CODE_DIAGRAM_SPECS.filter(spec => spec.category === category.id);
        if (!specs.length) return null;
        return <div key={category.id} className="ax-code-home-diagram-group">
          <span className="ax-code-home-diagram-label">{t(category.labelZh, category.labelEn)}</span>
          <div className="ax-code-home-chips">
            {specs.map(spec => <button type="button" key={spec.type} className="ax-code-home-chip" disabled={busy !== null}
              title={t(spec.descZh, spec.descEn)} onClick={() => createDiagram(spec.type)}>
              <DocChip tone={spec.accentHex} icon={spec.icon} size="sm" />
              <span>{t(spec.labelZh, spec.labelEn)}</span>
              {busy === 'diagram:' + spec.type && <LoaderCircle className="ax-code-spinner" size={12} />}
            </button>)}
          </div>
        </div>;
      })}
    </section>
  </div>;
}

export function CodePagesWorkspace({ onOpenNote, onNotice, onError }: CodePagesWorkspaceProps) {
  const t = useLanguage();
  const section = useWorkspaceStore(state => state.section);
  const selectedId = useWorkspaceStore(state => state.selectedBySection.code);
  const { entries, error, reload } = useCodePagesCatalog();
  const active = section === 'code';
  const entry = selectedId ? (entries ?? []).find(candidate => candidate.id === selectedId) ?? null : null;

  if (!selectedId) return <div className="ax-code-workspace"><CodePagesHome onError={onError} /></div>;

  if (entries === null) {
    return <div className="ax-code-workspace"><div className="ax-code-message" role="status">
      <LoaderCircle className="ax-code-spinner" size={18} /><span>{t('正在载入代码页面…', 'Loading code pages…')}</span>
    </div></div>;
  }

  if (error && !entry) {
    return <div className="ax-code-workspace"><div className="ax-code-message" role="alert">
      <p>{error}</p>
      <button type="button" onClick={() => { void reload(); }}><RefreshCw size={13} />{t('重试', 'Retry')}</button>
    </div></div>;
  }

  if (!entry) {
    return <div className="ax-code-workspace"><CodePagesHome onError={onError} /></div>;
  }

  if (entry.source === 'diagram') {
    return <div className="ax-code-workspace ax-code-workspace-diagram">
      <PadWorkspace isActive={active} selectedId={entry.id}
        onSelect={(id) => { if (useWorkspaceStore.getState().section === 'code') useWorkspaceStore.getState().select(id); }}
        onOpenNote={onOpenNote} />
    </div>;
  }

  return <div className="ax-code-workspace">
    <StudioCodePane key={entry.id} entry={entry} entries={entries} onNotice={onNotice} onError={onError} />
  </div>;
}