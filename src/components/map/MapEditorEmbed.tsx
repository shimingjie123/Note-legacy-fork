import { PadEmbed } from '../pad';
import { DatabaseEmbed } from '../workspace';
import { changeSegment, readSegment, text } from '../editor/model';
import type { EmbedContext } from '../editor';
import { MindMapEmbed } from './MindMapEmbed';

interface Props {
  context: EmbedContext;
  revision: number;
  onOpen: (kind: 'database' | 'drawioDiagram' | 'mindMap', id: string) => void;
  onOpenNote: (id: string) => void;
}
export function MapEditorEmbed({ context, revision, onOpen, onOpenNote }: Props) {
  if (context.kind === 'database') return <DatabaseEmbed databaseId={context.id} revision={revision} readOnly={context.readOnly}
    onOpenNote={onOpenNote} onOpenDatabase={id => onOpen('database', id)} />;
  if (context.kind === 'mindMap') {
    const { data } = readSegment(context.segment);
    return <MindMapEmbed mapId={context.id} caption={text(data.caption)} readOnly={context.readOnly} revision={revision}
      onOpen={id => onOpen('mindMap', id)} />;
  }
  const { data } = readSegment(context.segment);
  return <PadEmbed diagramId={context.id} caption={text(data.caption)} revision={revision} readOnly={context.readOnly}
    onOpen={id => onOpen('drawioDiagram', id)}
    onChange={(diagramId, caption) => context.onChange(changeSegment(context.segment, { diagramId, caption }))} />;
}