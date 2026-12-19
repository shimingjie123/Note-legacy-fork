import { request } from './request';

/** Diagrams a document embeds are derived from its stored content, never copied into a link table. */
export type ContainmentSubtype = 'mindMap' | 'flowchart' | 'canvas';
export interface EmbeddedEntity {
  kind: 'mindMap' | 'drawioDiagram';
  subtype: ContainmentSubtype;
  entityId: string;
  title: string;
  exists: boolean;
}
export interface ContainmentContainer {
  id: string;
  kind: 'note' | 'blockPage';
  entityId: string;
  title: string;
  updatedAt: number;
}
export interface ContainmentEntity {
  id: string;
  kind: 'mindMap' | 'drawioDiagram';
  subtype: ContainmentSubtype;
  entityId: string;
  title: string;
}
export interface ContainmentEdge { id: string; source: string; target: string; relation: 'contains'; }
export interface ContainmentGraph {
  containers: ContainmentContainer[];
  entities: ContainmentEntity[];
  edges: ContainmentEdge[];
}

const SUBTYPES: ReadonlySet<string> = new Set(['mindMap', 'flowchart', 'canvas']);
const str = (value: unknown): string => typeof value === 'string' ? value : '';
const subtype = (value: unknown): ContainmentSubtype => SUBTYPES.has(str(value)) ? str(value) as ContainmentSubtype : 'flowchart';
const rows = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => item !== null && typeof item === 'object') : [];

function isEntityKind(value: unknown): value is 'mindMap' | 'drawioDiagram' {
  return value === 'mindMap' || value === 'drawioDiagram';
}

export async function loadNoteEmbeds(noteId: string): Promise<EmbeddedEntity[]> {
  const result = (await request<unknown>('note.embeds', { id: noteId })) as { items?: unknown };
  return rows(result.items).flatMap((item): EmbeddedEntity[] => {
    const entityId = str(item.entityId);
    if (!entityId || !isEntityKind(item.kind)) return [];
    return [{
      kind: item.kind, subtype: subtype(item.subtype), entityId,
      title: str(item.title), exists: item.exists !== false,
    }];
  });
}

export async function loadContainmentGraph(): Promise<ContainmentGraph> {
  const raw = (await request<unknown>('graph.containment', {})) as Record<string, unknown>;
  const containers = rows(raw.containers).flatMap((item): ContainmentContainer[] => {
    const id = str(item.id), entityId = str(item.entityId);
    const kind = item.kind === 'blockPage' ? 'blockPage' : item.kind === 'note' ? 'note' : null;
    if (!id || !entityId || !kind) return [];
    return [{ id, kind, entityId, title: str(item.title), updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : 0 }];
  });
  const entities = rows(raw.entities).flatMap((item): ContainmentEntity[] => {
    const id = str(item.id), entityId = str(item.entityId);
    if (!id || !entityId || !isEntityKind(item.kind)) return [];
    return [{ id, kind: item.kind, subtype: subtype(item.subtype), entityId, title: str(item.title) }];
  });
  const edges = rows(raw.edges).flatMap((item): ContainmentEdge[] => {
    const id = str(item.id), source = str(item.source), target = str(item.target);
    return id && source && target ? [{ id, source, target, relation: 'contains' }] : [];
  });
  return { containers, entities, edges };
}