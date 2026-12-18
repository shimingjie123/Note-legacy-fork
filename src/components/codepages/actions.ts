import { request } from '../../api';
import { record, text } from '../common/models';
import { useWorkspaceStore } from '../../store';
import { withWorkspaceWriteBarrier } from '../../store/transitions';
import { createPage } from '../sidebar/sidebarApi';
import { createStudioPageInit } from '../workspace/studioPageCatalog';
import type { StudioPageKind } from '../workspace/studioPageCatalog';
import { getPadDiagramSpec, starterPadDiagramCode } from '../pad/padDiagramCatalog';
import type { PadCodeDiagramType } from '../pad/padDiagramCatalog';
import { padApi } from '../pad/padApi';
import { assertPadStore, padStoreVersion } from '../pad/padStore';
import { notifyCodePagesChanged } from './catalog';

async function resolveDefaultFolderId(): Promise<string | null> {
  const snapshot = record(await request('catalog.snapshot', { projection: 'sidebar' }));
  return text(snapshot.defaultFolderId) || text(record(snapshot.defaultFolder).id) || '';
}

/** Creates a live-preview studio page, selects it inside 代码页面 and returns its id. */
export async function createStudioPageEntry(kind: StudioPageKind, english: boolean): Promise<string> {
  const store = padStoreVersion();
  const init = createStudioPageInit(kind, !english);
  const id = await withWorkspaceWriteBarrier(async () => {
    assertPadStore(store);
    const folderId = await resolveDefaultFolderId();
    const ref = await createPage('notion', { folderId: folderId || null }, init.title, undefined, {
      icon: init.icon,
      properties: init.properties,
      blocks: init.blocks,
    });
    const state = useWorkspaceStore.getState();
    state.refresh();
    if (state.section === 'code') state.select(ref.id);
    return ref.id;
  });
  notifyCodePagesChanged();
  return id;
}

/** Creates a Mermaid code diagram, selects it inside 代码页面 and returns its id. */
export async function createCodeDiagramEntry(type: PadCodeDiagramType, english: boolean): Promise<string> {
  const store = padStoreVersion();
  const spec = getPadDiagramSpec(type);
  const title = english ? spec.defaultTitleEn : spec.defaultTitleZh;
  const id = await withWorkspaceWriteBarrier(async () => {
    assertPadStore(store);
    const created = await padApi.createCodeDiagram(title, type, starterPadDiagramCode(type, !english), null, null);
    const state = useWorkspaceStore.getState();
    state.refresh();
    if (state.section === 'code') state.select(created.id);
    return created.id;
  });
  notifyCodePagesChanged();
  return id;
}