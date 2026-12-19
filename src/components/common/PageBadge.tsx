import type { LucideIcon } from 'lucide-react';
import {
  AlignLeft, BookOpen, Braces, Calendar, Code2, Compass, File, FileArchive, FileAudio, FileCode, FileImage,
  FileJson, FileLock2, FileSpreadsheet, FileText, FileType, FileVideo, Folder, GraduationCap, Leaf, Lightbulb,
  PenTool, Presentation, Scale, Sigma, Sparkles, Sun, Table2, Target,
} from 'lucide-react';
import { DocIcon, docIconKind } from './DocIcon';

const symbolIcons = new Map<string, LucideIcon>([
  ['sun', Sun], ['cloudsun', Sun], ['sun.max.fill', Sun], ['calendardays', Calendar], ['calendar', Calendar],
  ['folder', Folder], ['folder.fill', Folder], ['target', Target], ['bookopen', BookOpen], ['book', BookOpen], ['book.pages', BookOpen],
  ['clipboardlist', Table2], ['database', Table2], ['tablecells', Table2], ['leaf', Leaf], ['sprout', Leaf],
  ['leaf.fill', Leaf], ['microscope', Sparkles], ['sparkles.rectangle.stack', Sparkles],
  ['graduationcap', GraduationCap], ['graduationcap.fill', GraduationCap], ['compass', Compass], ['safari', Compass],
  ['scale', Scale], ['scalemass.fill', Scale], ['sparkles', Lightbulb], ['lightbulb', Lightbulb],
  ['lightbulb.fill', Lightbulb], ['doc.text', FileText], ['lock.doc', FileLock2],
  ['studio.html', Code2], ['studio.markdown', FileCode], ['studio.svg', PenTool],
  ['studio.latex', Sigma], ['studio.slides', Presentation], ['studio.data', Braces],
  // Imported-note source formats and shorthand tokens (see `noteBadgeToken`).
  ['note', FileText], ['text', AlignLeft], ['doc.richtext', FileText],
  ['origin.html', Code2], ['origin.markdown', FileCode], ['origin.json', FileJson], ['origin.rtf', FileType], ['origin.text', AlignLeft],
  ['file.word', FileType], ['file.sheet', FileSpreadsheet], ['file.slides', Presentation], ['file.pdf', FileText],
  ['file.image', FileImage], ['file.audio', FileAudio], ['file.video', FileVideo], ['file.archive', FileArchive],
  ['file.code', FileCode], ['file.markdown', FileCode], ['file.text', AlignLeft], ['file.unknown', File],
]);

export function PageBadge({ icon, size = 15 }: { icon?: string; size?: number }) {
  const raw = icon?.trim() ?? '';
  if (!raw.startsWith('icon:') && !raw.includes('.') && /[^\x00-\x7F]/.test(raw)) {
    return <span className="ax-entity-emoji" style={{ fontSize: size }} aria-hidden="true">{raw}</span>;
  }
  const symbol = raw.startsWith('icon:') ? raw.split(':')[1].toLowerCase() : raw;
  // Documents, pages and files use the coloured tile so kinds read at a glance;
  // an unset page icon falls back to the page tile instead of a bare outline.
  const tile = docIconKind(symbol) ?? (symbol === '' ? 'page' : null);
  if (tile) return <DocIcon kind={tile} size={size} className="ax-doc-tile" />;
  const Icon = symbolIcons.get(symbol);
  if (Icon) return <Icon size={size} strokeWidth={2.05} aria-hidden="true" />;
  return <File size={size} strokeWidth={1.9} aria-hidden="true" />;
}
