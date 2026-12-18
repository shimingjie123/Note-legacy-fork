import type { LucideIcon } from 'lucide-react';
import {
  BookOpen, Braces, Calendar, Code2, Compass, File, FileCode, FileLock2, FileText, Folder,
  GraduationCap, Leaf, Lightbulb, PenTool, Presentation, Scale, Sigma, Sparkles, Sun, Table2, Target,
} from 'lucide-react';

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
]);

export function PageBadge({ icon, size = 15 }: { icon?: string; size?: number }) {
  const raw = icon?.trim() ?? '';
  if (!raw.startsWith('icon:') && !raw.includes('.') && /[^\x00-\x7F]/.test(raw)) {
    return <span className="ax-entity-emoji" style={{ fontSize: size }} aria-hidden="true">{raw}</span>;
  }
  const symbol = raw.startsWith('icon:') ? raw.split(':')[1].toLowerCase() : raw;
  const Icon = symbolIcons.get(symbol);
  if (Icon) return <Icon size={size} strokeWidth={2.05} aria-hidden="true" />;
  // Note pages keep the accent ink so they stand apart from imported documents.
  if (symbol === 'note.text') return <FileText size={size} strokeWidth={2.05} aria-hidden="true" style={{ color: 'var(--ax-accent-ink, #9a6700)' }} />;
  return <File size={size} strokeWidth={1.9} aria-hidden="true" />;
}
