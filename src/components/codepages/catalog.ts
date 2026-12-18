import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from '../common/models';
import { workspaceApi } from '../workspace/api';
import type { BlockPage } from '../workspace/domain';
import { getStudioPageKind, getStudioPageSpec } from '../workspace/studioPageCatalog';
import type { StudioPageKind } from '../workspace/studioPageCatalog';
import { padApi } from '../pad/padApi';
import { padVersion } from '../pad/padVersion';
import { getPadDiagramSpec } from '../pad/padDiagramCatalog';
import type { PadCodeDiagramType } from '../pad/padDiagramCatalog';

export const CODE_PAGES_CHANGED_EVENT = 'note:code-pages-changed';

export function notifyCodePagesChanged(): void {
  window.dispatchEvent(new Event(CODE_PAGES_CHANGED_EVENT));
}

export interface CodePageEntry {
  id: string;
  /** `studio` = live-preview block page, `diagram` = Mermaid code drawing. */
  source: 'studio' | 'diagram';
  title: string;
  studioKind?: StudioPageKind;
  diagramType?: PadCodeDiagramType;
  /** Title shown in the sidebar when the stored title is blank. */
  fallbackTitleZh: string;
  fallbackTitleEn: string;
  kindLabelZh: string;
  kindLabelEn: string;
  accentHex: string;
  updatedAt: number;
  /** Optimistic-concurrency version for diagram renames/deletes. */
  diagramVersion?: number;
}

export interface CodePagesCatalogState {
  entries: CodePageEntry[] | null;
  error: string | null;
  reload: () => Promise<void>;
}

function sortEntries(list: CodePageEntry[]): CodePageEntry[] {
  return list.sort((left, right) => right.updatedAt - left.updatedAt || left.title.localeCompare(right.title));
}

function studioEntry(page: BlockPage): CodePageEntry | null {
  const studioKind = getStudioPageKind(page);
  if (!studioKind) return null;
  const spec = getStudioPageSpec(studioKind);
  return {
    id: page.id,
    source: 'studio',
    title: page.title?.trim() ?? '',
    studioKind,
    fallbackTitleZh: spec.titleZh,
    fallbackTitleEn: spec.titleEn,
    kindLabelZh: spec.menuLabelZh,
    kindLabelEn: spec.menuLabelEn,
    accentHex: spec.accentHex,
    updatedAt: typeof page.updatedAt === 'number' ? page.updatedAt : 0,
  };
}

export function useCodePagesCatalog(): CodePagesCatalogState {
  const [entries, setEntries] = useState<CodePageEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  const reload = useCallback(async () => {
    const current = ++generation.current;
    try {
      const [pages, diagrams] = await Promise.all([
        workspaceApi.pages(),
        padApi.list().catch(() => []),
      ]);
      if (current !== generation.current) return;
      const studio: CodePageEntry[] = [];
      for (const page of pages) {
        const entry = studioEntry(page);
        if (entry) studio.push(entry);
      }
      const drawings: CodePageEntry[] = [];
      for (const diagram of diagrams) {
        if ((diagram.padKind ?? 'drawio') !== 'code') continue;
        const type = (diagram.diagramType || 'flowchart') as PadCodeDiagramType;
        const spec = getPadDiagramSpec(type);
        const version = padVersion(diagram);
        drawings.push({
          id: diagram.id,
          source: 'diagram',
          title: (diagram.title ?? '').trim(),
          diagramType: type,
          fallbackTitleZh: spec.defaultTitleZh,
          fallbackTitleEn: spec.defaultTitleEn,
          kindLabelZh: spec.labelZh,
          kindLabelEn: spec.labelEn,
          accentHex: spec.accentHex,
          updatedAt: version,
          diagramVersion: version,
        });
      }
      setEntries([...sortEntries(studio), ...sortEntries(drawings)]);
      setError(null);
    } catch (failure) {
      if (current === generation.current) setError(message(failure));
    }
  }, []);

  useEffect(() => {
    void reload();
    const onChanged = () => { void reload(); };
    window.addEventListener(CODE_PAGES_CHANGED_EVENT, onChanged);
    window.addEventListener('note:entity-updated', onChanged);
    window.addEventListener('note:store-replaced', onChanged);
    return () => {
      window.removeEventListener(CODE_PAGES_CHANGED_EVENT, onChanged);
      window.removeEventListener('note:entity-updated', onChanged);
      window.removeEventListener('note:store-replaced', onChanged);
    };
  }, [reload]);

  return { entries, error, reload };
}