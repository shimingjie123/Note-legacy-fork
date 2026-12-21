import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ExternalLink, FilePlus2, FileText, GitBranch,
  ImageOff, ImagePlus, Link, Link2, Link2Off, MessageSquare,
  Pencil, Plus, SquareDashed, StickyNote, Trash2, Waypoints, X,
} from 'lucide-react';
import { downloadTextFile, saveBinaryFile } from '../common/studioUtils';
import { writeClipboardText } from '../common/clipboard';
import type { NoteActionTarget } from '../common/models';
import { ResizableSplit } from '../workspace/ResizableSplit';
import { MindMapOutline } from './MindMapOutline';
import { MindMapRibbon } from './MindMapRibbon';
import { MapBindingPopover } from './MapBindingPopover';
import type { BindingChoice } from './MapBindingPopover';
import { MapConfirmDialog, MapDialog } from './MapDialog';
import { MapInlineField } from './MapObjects';
import { MapNotePane } from './MapNotePane';
import { MapPopover } from './MapPopover';
import type { PopoverAnchor } from './MapPopover';
import { MindMapSymbol } from './MapSymbols';
import { MindMapCanvas } from './MindMapCanvas';
import type { MindMapCanvasHandle } from './MindMapCanvas';
import { errorText, mapApi } from './mapApi';
import { publishMapSummary } from './metadata';
import {
  addChildTopicToSheet, addSiblingTopicToSheet, countSheetTopics, createDefaultMindSheet, createTopic,
  findTopic, findTopicIdByNoteId, findTopicParent, getTopicBinding, mapTopicTree, MIND_SKELETON_GROUPS,
  MIND_THEME_PRESETS, normalizeTopicLink, removeTopicFromSheet, reparentTopicInSheet, resolveMindOptions, updateTopicInSheet,
  walkTopics, withTopicBinding, withTopicImage, withTopicImagePlacement, withTopicLink, withoutTopicImage, isOpenableTopicLink,
} from './mindmapTypes';
import { readMindTopicImage } from './mindmapMedia';
import type { MindSheet, MindSheetLayout, MindSkeletonKey, MindTopic, MindTopicImagePlacement, MindTopicStyle } from './mindmapTypes';
import { useAiDocument } from '../ai/aiContext';
import type { AiApplyMode } from '../ai/aiContext';
import { stripMarkdownFence } from '../ai/aiSerialize';
import { acknowledgeMapFocus, subscribeMapFocus } from './navigation';
import { bindingId, NODE_COLORS } from './types';
import type { DetachedNote, MapDocument, MapNode, NoteBinding, NoteSummary, Point, Translate } from './types';
import { mapVisibility, projectMap, projectNoteSummary } from './mapVisibility';
import { useMapStoreLease } from './storeLifetime';
import { useWorkspaceStore } from '../../store';
import { registerWorkspaceCommand } from '../../store/commands';
import { registerWorkspaceFlush } from '../../store/transitions';
import { isTextInput } from './platform';
import './mindmap.css';

interface MindMapWorkspaceProps {
  map: MapDocument;
  state: {
    loading: boolean;
    saving: boolean;
    error: string | null;
    conflict?: { entity?: string } | null;
    recovery?: { map: MapDocument } | null;
    canUndo: boolean;
    canRedo: boolean;
    notes: DetachedNote[];
    mutate: (recipe: (current: MapDocument) => MapDocument, options?: { detached?: DetachedNote }) => Promise<unknown>;
    undo: () => Promise<unknown>;
    redo: () => Promise<unknown>;
    registerDetached: (note: DetachedNote) => void;
    retry: () => Promise<unknown>;
    reload: () => Promise<unknown>;
  };
  notes: NoteSummary[];
  catalogReady: boolean;
  onNotesChange: (updater: (current: NoteSummary[]) => NoteSummary[]) => void;
  revision: number;
  visibility: number;
  masked: boolean;
  splitWidth: number;
  maximumSplit: number;
  onSplitWidthCommit: (width: number) => void;
  translate: Translate;
  onOpenNote: (noteId: string) => void;
  onActionNoteChange?: (note: NoteActionTarget | null) => void;
  flush: () => Promise<void>;
  onSaveRecoveryDraft?: () => void;
}

type PopoverState =
  | { kind: 'structure'; anchor: PopoverAnchor; branchOnly?: boolean }
  | { kind: 'theme'; anchor: PopoverAnchor }
  | { kind: 'binding'; anchor: PopoverAnchor; topicId: string }
  | { kind: 'topicLink'; anchor: PopoverAnchor; topicId: string }
  | { kind: 'color'; anchor: PopoverAnchor; topicId: string }
  | { kind: 'annotate'; anchor: PopoverAnchor; topicId: string }
  | { kind: 'context'; anchor: Point; topicId: string };

function topicAsMapNode(topic: MindTopic): MapNode {
  return {
    id: topic.id,
    code: topic.id.slice(0, 6),
    title: topic.title,
    x: 0,
    y: 0,
    colorHex: topic.style?.fill ?? null,
    noteBinding: getTopicBinding(topic),
    isRedacted: topic.isRedacted,
  };
}

const IMPORT_SAMPLES: Record<'markdown' | 'mermaid', string> = {
  markdown: '# 中心主题\n\n## 分支一\n- 子主题 A\n- 子主题 B\n\n## 分支二\n- 子主题 C\n',
  mermaid: 'mindmap\n  root((中心主题))\n    分支一\n      子主题 A\n      子主题 B\n    分支二\n      子主题 C\n',
};

function xmlChildElements(parent: Element, name: string): Element[] {
  return Array.from(parent.children).filter(child => (child.localName || child.tagName).toLowerCase() === name);
}

function parseXmlDocument(text: string): Document {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('XML 文件格式无效，无法解析。');
  }
  return doc;
}

function topicFromXmlElement(element: Element, childTag: string, titleAttrs: string[]): MindTopic {
  let title = '';
  for (const attr of titleAttrs) {
    const value = element.getAttribute(attr);
    if (value && value.trim()) { title = value.trim(); break; }
  }
  return createTopic(title || '未命名主题', xmlChildElements(element, childTag).map(child => topicFromXmlElement(child, childTag, titleAttrs)));
}

/** FreeMind / Freeplane .mm — <map><node TEXT="..."><node .../></node></map> */
function parseFreeMindSheet(text: string, fallbackTitle: string, isChinese: boolean): MindSheet {
  const doc = parseXmlDocument(text);
  const mapEl = doc.documentElement.localName?.toLowerCase() === 'map' ? doc.documentElement : doc.getElementsByTagName('map')[0];
  const rootEl = mapEl ? xmlChildElements(mapEl, 'node')[0] : undefined;
  if (!rootEl) throw new Error('未在 .mm 文件中找到 FreeMind 节点。');
  const root = topicFromXmlElement(rootEl, 'node', ['TEXT', 'text']);
  if (!root.title || root.title === '未命名主题') root.title = fallbackTitle || (isChinese ? '中心主题' : 'Central Topic');
  return { ...createDefaultMindSheet(root.title, isChinese), title: root.title, root };
}

/** OPML outline files — <opml><body><outline text="..."><outline .../></outline></body></opml> */
function parseOpmlSheet(text: string, fallbackTitle: string, isChinese: boolean): MindSheet {
  const doc = parseXmlDocument(text);
  const bodyEl = doc.getElementsByTagName('body')[0];
  const outlines = bodyEl ? xmlChildElements(bodyEl, 'outline') : [];
  if (!outlines.length) throw new Error('未在 .opml 文件中找到 outline 节点。');
  const parsed = outlines.map(outline => topicFromXmlElement(outline, 'outline', ['text', 'title', '_note']));
  const root = parsed.length === 1
    ? parsed[0]
    : createTopic(fallbackTitle || (isChinese ? '中心主题' : 'Central Topic'), parsed);
  return { ...createDefaultMindSheet(root.title, isChinese), title: root.title, root };
}

function unwrapImportFence(text: string): { text: string; lang: string } {
  const match = text.match(/^\s*```([a-zA-Z0-9_-]*)\s*\r?\n([\s\S]*?)\r?\n```\s*$/);
  return match ? { text: match[2], lang: match[1].toLowerCase() } : { text, lang: '' };
}

function detectImportFormat(text: string, ext: string): 'markdown' | 'mermaid' {
  if (ext === 'mmd' || ext === 'mermaid') return 'mermaid';
  const body = text.trimStart();
  if (/^mindmap\b/i.test(body)) return 'mermaid';
  if (/^(?:%%[^\n]*\r?\n\s*)+mindmap\b/i.test(body)) return 'mermaid';
  return 'markdown';
}

function readFileAsBase64(file: File): Promise<string> {
  return file.arrayBuffer().then(buffer => {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
  });
}

export function MindMapWorkspace({
  map, state, notes, catalogReady, onNotesChange, revision, visibility, masked,
  splitWidth, maximumSplit, onSplitWidthCommit, translate: t,
  onOpenNote, onActionNoteChange, flush, onSaveRecoveryDraft,
}: MindMapWorkspaceProps) {
  const store = useMapStoreLease();
  const isChinese = t('中文', 'EN') === '中文';
  const [isDark, setIsDark] = useState(
    () => typeof document !== 'undefined' && document.documentElement.dataset.resolvedTheme === 'dark',
  );
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const el = document.documentElement;
    const sync = () => setIsDark(el.dataset.resolvedTheme === 'dark');
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(el, { attributes: true, attributeFilter: ['data-resolved-theme'] });
    return () => obs.disconnect();
  }, []);
  const canvasRef = useRef<MindMapCanvasHandle>(null);
  const pendingCenterRef = useRef<string | null>(null);
  const [viewMode, setViewMode] = useState<'canvas' | 'outline'>('canvas');

  const fallbackSheet = useMemo(
    () => createDefaultMindSheet(map.title, isChinese),
    // Keep fallback sheet topic IDs stable per map.id even if title/language re-renders
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [map.id],
  );
  const sheet: MindSheet = useMemo(
    () => (map.mindmap && map.mindmap.root ? map.mindmap : fallbackSheet),
    [map.mindmap, fallbackSheet],
  );

  const [layout, setLayout] = useState<MindSheetLayout | null>(null);
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([]);
  const setSelectedTopicId = useCallback((id: string | null) => { setSelectedTopicIds(id ? [id] : []); }, []);
  const selectedTopicId = selectedTopicIds[0] ?? null;
  const selectedTopicIdsRef = useRef(selectedTopicIds);
  selectedTopicIdsRef.current = selectedTopicIds;
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [editingInitialText, setEditingInitialText] = useState<string | null>(null);
  const [openTopicId, setOpenTopicId] = useState<string | null>(null);
  const [renamingMap, setRenamingMap] = useState(false);
  const [popover, setPopover] = useState<PopoverState | null>(null);
  const [linkingFromId, setLinkingFromId] = useState<string | null>(null);
  const [confirmUnbind, setConfirmUnbind] = useState<{ topic: MindTopic; choice: BindingChoice } | null>(null);
  const [calloutTarget, setCalloutTarget] = useState<{ topicId: string; draft: string } | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const pendingImageTopicRef = useRef<string | null>(null);
  const [linkDraft, setLinkDraft] = useState('');
  const [codeDialog, setCodeDialog] = useState<{ format: 'markdown' | 'mermaid'; text: string; error?: string | null } | null>(null);
  const [importDialog, setImportDialog] = useState<{ format: 'markdown' | 'mermaid'; text: string; error?: string | null } | null>(null);
  const [zoomPct, setZoomPct] = useState(100);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const layoutSeq = useRef(0);

  const run = useCallback((task: Promise<unknown>) => {
    void task.catch((cause: unknown) => {
      if (store.current()) setMessage(errorText(cause));
    });
  }, [store]);

  // Commit any in-progress inline topic edit BEFORE useMapDocument's priority-0 flush awaits tail.current.
  // Use useLayoutEffect cleanup so commitEdit() runs BEFORE React 19 clears useImperativeHandle refs on unmount.
  const visibilityRef = useRef(visibility);
  visibilityRef.current = visibility;
  useEffect(() => registerWorkspaceFlush(() => {
    if (!maskedRef.current && visibilityRef.current === mapVisibility()) {
      canvasRef.current?.commitEdit();
    }
  }, { priority: -10 }), []);
  useLayoutEffect(() => () => {
    if (!maskedRef.current && visibilityRef.current === mapVisibility()) {
      canvasRef.current?.commitEdit();
    }
  }, [map.id]);

  // Reset UI selection when switching MindMaps
  useEffect(() => {
    setSelectedTopicIds([sheet.root.id]);
    setEditingTopicId(null);
    setOpenTopicId(null);
    setPopover(null);
    setLinkingFromId(null);
    setRenamingMap(false);
    setCodeDialog(null);
    setImportDialog(null);
    setCalloutTarget(null);
    setLinkDraft('');
    setViewMode('canvas');
    pendingCenterRef.current = null;
  }, [map.id]);

  // Compute native Rust layout whenever sheet or theme changes
  useEffect(() => {
    let active = true;
    const seq = ++layoutSeq.current;
    const hostPaper = isDark ? '#1c1b18' : '#FAF8F4';
    const hostInk = isDark ? '#F3EFE6' : '#1F1D19';
    void mapApi.mindLayout(sheet, { dark: isDark, hostPaper, hostInk })
      .then(result => {
        if (active && seq === layoutSeq.current) setLayout(result);
      })
      .catch((cause: unknown) => {
        if (active && seq === layoutSeq.current) setMessage(errorText(cause));
      });
    return () => { active = false; };
  }, [sheet, isDark]);

  // Center a topic once the freshly computed layout includes it (e.g. after expanding collapsed ancestors).
  useEffect(() => {
    const pending = pendingCenterRef.current;
    if (!pending || !layout?.nodes.some(node => node.id === pending)) return;
    pendingCenterRef.current = null;
    canvasRef.current?.centerOnTopic(pending);
  }, [layout, viewMode]);

  const isMapActive = useWorkspaceStore(s => s.section === 'map');

  // Ctrl/Cmd+A selects every topic in the mind map (canvas or outline), unless the
  // focus is inside a text field/dialog where native Select All should win.
  useEffect(() => {
    if (!isMapActive || masked) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== 'a' || event.defaultPrevented) return;
      if (editingTopicId || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input, textarea, [contenteditable="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      const ids = layout?.nodes.map(node => node.id) ?? [];
      if (!ids.length) return;
      const rootId = sheet.root.id;
      setSelectedTopicIds([rootId, ...ids.filter(id => id !== rootId)]);
      setEditingTopicId(null);
      setPopover(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isMapActive, masked, editingTopicId, layout, sheet.root.id]);

  // Support "Focus Note in Map" navigation for MindMap topics too
  useEffect(() => {
    if (!isMapActive || masked || state.loading) return;
    let active = true;
    const unsubscribe = subscribeMapFocus(noteId => {
      const matchedId = findTopicIdByNoteId(sheet, noteId);
      if (matchedId) {
        run(flush().then(() => {
          if (!active) return;
          setSelectedTopicId(matchedId);
          setOpenTopicId(matchedId);
          acknowledgeMapFocus(noteId);
          requestAnimationFrame(() => canvasRef.current?.fit());
        }));
      }
    });
    return () => { active = false; unsubscribe(); };
  }, [isMapActive, masked, state.loading, sheet, flush, run]);

  const mutateSheet = useCallback((recipe: (prev: MindSheet) => MindSheet, options?: { detached?: DetachedNote }) => {
    return state.mutate(doc => {
      // Maps created without a persisted sheet render `fallbackSheet`; reuse that exact instance so the
      // first edit keeps the same topic ids (otherwise the current selection and inline edit are lost).
      const base = doc.mindmap && doc.mindmap.root ? doc.mindmap : fallbackSheet;
      const nextSheet = recipe(base);
      if (nextSheet === base) return doc;
      return { ...doc, mapKind: 'mindmap', mindmap: nextSheet };
    }, options);
  }, [state, fallbackSheet]);

  const sheetRef = useRef(sheet); sheetRef.current = sheet;
  const selectedTopic = useMemo(
    () => (selectedTopicId ? findTopic(sheet.root, selectedTopicId) : null),
    [sheet.root, selectedTopicId],
  );
  const openTopic = useMemo(() => {
    if (!openTopicId) return null;
    const topic = findTopic(sheet.root, openTopicId);
    if (!topic || getTopicBinding(topic).kind === 'none') return null;
    return topic;
  }, [sheet.root, openTopicId]);
  const paneNode = useMemo(() => (openTopic ? topicAsMapNode(openTopic) : null), [openTopic]);

  const noteTitlesByTopicId = useMemo(() => {
    const byNoteId = new Map(notes.map(n => [n.id.toUpperCase(), n]));
    const byDetached = new Map(state.notes.map(n => [n.id.toUpperCase(), n]));
    const out = new Map<string, { label: string; isDetached: boolean; isRedacted?: boolean }>();
    walkTopics(sheet.root, topic => {
      const b = getTopicBinding(topic);
      if (b.kind === 'linkedNote') {
        const note = byNoteId.get(b.noteId.toUpperCase());
        out.set(topic.id, {
          label: note?.title || t('已绑定笔记', 'Linked Note'),
          isDetached: false,
          isRedacted: Boolean(topic.isRedacted || note?.isRedacted),
        });
      } else if (b.kind === 'detachedMapNote') {
        const detached = byDetached.get(b.mapNoteId.toUpperCase());
        out.set(topic.id, {
          label: detached?.title || t('独立笔记', 'Map Note'),
          isDetached: true,
        });
      }
    });
    return out;
  }, [sheet.root, notes, state.notes, t]);

  const stats = useMemo(() => countSheetTopics(sheet), [sheet]);
  
  const handleAddChild = useCallback((parentId: string) => {
    const newId = crypto.randomUUID().toUpperCase();
    const label = t('分支主题', 'Subtopic');
    run(mutateSheet(prev => addChildTopicToSheet(prev, parentId, label, newId).sheet));
    setSelectedTopicId(newId);
    setEditingInitialText(null);
    setEditingTopicId(newId);
  }, [mutateSheet, run, t]);

  const handleAddSibling = useCallback((targetId: string, before = false) => {
    const newId = crypto.randomUUID().toUpperCase();
    const label = t('同级主题', 'Topic');
    run(mutateSheet(prev => addSiblingTopicToSheet(prev, targetId, label, before, newId)?.sheet ?? prev));
    setSelectedTopicId(newId);
    setEditingInitialText(null);
    setEditingTopicId(newId);
  }, [mutateSheet, run, t]);

  const handleDeleteTopic = useCallback((topicId: string) => {
    if (topicId === sheet.root.id) return;
    let fallback: string | null = null;
    run(flush().then(() => mutateSheet(prev => {
      const res = removeTopicFromSheet(prev, topicId);
      if (!res) return prev;
      fallback = res.fallbackId;
      return res.sheet;
    })).then(() => {
      if (!store.current()) return;
      if (openTopicId === topicId) setOpenTopicId(null);
      if (fallback) setSelectedTopicId(fallback);
    }));
    setEditingTopicId(null);
    setEditingInitialText(null);
    setPopover(null);
  }, [sheet.root.id, flush, mutateSheet, openTopicId, run, store]);

  const handleCommitEdit = useCallback((topicId: string, title: string) => {
    setEditingTopicId(null);
    setEditingInitialText(null);
    if (masked || visibility !== mapVisibility()) return;
    const trimmed = title.trim();
    if (!trimmed) return;
    const existing = findTopic(sheet.root, topicId);
    if (existing?.isRedacted) return;
    if (existing && existing.title === trimmed) return;
    run(mutateSheet(prev => {
      const curr = findTopic(prev.root, topicId);
      if (!curr || curr.isRedacted || curr.title === trimmed) return prev;
      return updateTopicInSheet(prev, topicId, topic => ({ ...topic, title: trimmed }));
    }));
  }, [masked, visibility, sheet.root, mutateSheet, run]);

  const handleCancelEdit = useCallback(() => {
    setEditingTopicId(null);
    setEditingInitialText(null);
  }, []);

  const handleToggleCollapse = useCallback((topicId: string) => {
    run(mutateSheet(prev => updateTopicInSheet(prev, topicId, topic => ({ ...topic, collapsed: !topic.collapsed }))));
  }, [mutateSheet, run]);

  const handleAddParent = useCallback((targetId: string) => {
    if (targetId === sheet.root.id) return;
    const newId = crypto.randomUUID().toUpperCase();
    const label = t('上级主题', 'Parent Topic');
    run(mutateSheet(prev => {
      const located = findTopicParent(prev.root, targetId);
      if (!located) return prev;
      const target = located.parent.children[located.index];
      const parentTopic: MindTopic = { ...createTopic(label), id: newId, children: [target], collapsed: false };
      return updateTopicInSheet(prev, located.parent.id, parent => {
        const children = [...(parent.children ?? [])];
        children[located.index] = parentTopic;
        return { ...parent, children };
      });
    }));
    setSelectedTopicId(newId);
    setEditingInitialText(null);
    setEditingTopicId(newId);
  }, [mutateSheet, run, t, sheet.root.id]);

  const handleExpandAll = useCallback(() => {
    run(mutateSheet(prev => ({ ...prev, root: mapTopicTree(prev.root, item => ({ ...item, collapsed: false })) })));
  }, [mutateSheet, run]);

  const handleCollapseLevelOne = useCallback(() => {
    run(mutateSheet(prev => ({
      ...prev,
      root: {
        ...prev.root,
        collapsed: false,
        children: prev.root.children.map(child => ({ ...child, collapsed: child.children.length > 0 })),
      },
    })));
  }, [mutateSheet, run]);

  const handleDeleteTopics = useCallback((topicIds: string[]) => {
    const targets = Array.from(new Set(topicIds)).filter(id => id && id !== sheet.root.id);
    if (!targets.length) return;
    let fallback: string | null = null;
    run(flush().then(() => mutateSheet(prev => {
      let next = prev;
      let changed = false;
      for (const id of targets) {
        const res = removeTopicFromSheet(next, id);
        if (!res) continue;
        next = res.sheet;
        fallback = res.fallbackId;
        changed = true;
      }
      return changed ? next : prev;
    })).then(() => {
      if (!store.current()) return;
      setOpenTopicId(open => open && targets.includes(open) ? null : open);
      setSelectedTopicIds(current => {
        const remaining = current.filter(id => !targets.includes(id));
        if (remaining.length) return remaining;
        return fallback ? [fallback] : sheet.root.id ? [sheet.root.id] : [];
      });
    }));
    setEditingTopicId(null);
    setEditingInitialText(null);
    setPopover(null);
  }, [sheet.root.id, flush, mutateSheet, run, store]);

  const handleUpdateTopicStyle = useCallback((topicId: string, patch: MindTopicStyle | null) => {
    const targets = selectedTopicIdsRef.current.length ? selectedTopicIdsRef.current : [topicId];
    run(mutateSheet(prev => targets.reduce((sheet, targetId) => updateTopicInSheet(sheet, targetId, item => {
      if (item.isRedacted) return item;
      if (patch === null) return { ...item, style: undefined };
      const nextStyle: Record<string, unknown> = { ...(item.style ?? {}) };
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) delete nextStyle[key];
        else nextStyle[key] = value;
      }
      return { ...item, style: nextStyle as MindTopicStyle };
    }), prev)));
  }, [mutateSheet, run]);

  const handleUpdateSheet = useCallback((patch: { numberingStyle?: string | null; options?: Partial<MindSheet['options']> }) => {
    run(mutateSheet(prev => {
      const next: MindSheet = { ...prev };
      if (patch.numberingStyle !== undefined) next.numberingStyle = patch.numberingStyle;
      if (patch.options) next.options = { ...resolveMindOptions(prev.options), ...patch.options };
      return next;
    }));
  }, [mutateSheet, run]);

  const handleRevealTopic = useCallback((topicId: string) => {
    canvasRef.current?.commitEdit();
    setPopover(null);
    setViewMode('canvas');
    setSelectedTopicId(topicId);
    const root = sheet.root;
    if (!findTopic(root, topicId)) return;
    const path: string[] = [];
    const collectPath = (node: MindTopic, trail: string[]): boolean => {
      if (node.id === topicId) { path.push(...trail); return true; }
      for (const child of node.children ?? []) if (collectPath(child, [...trail, node.id])) return true;
      return false;
    };
    collectPath(root, []);
    const ancestors = new Set(path);
    const collapsedAncestor = path.some(id => findTopic(root, id)?.collapsed);
    pendingCenterRef.current = topicId;
    if (collapsedAncestor) {
      run(mutateSheet(prev => ({
        ...prev,
        root: mapTopicTree(prev.root, item => (ancestors.has(item.id) && item.collapsed ? { ...item, collapsed: false } : item)),
      })));
      return;
    }
    window.requestAnimationFrame(() => {
      if (pendingCenterRef.current !== topicId) return;
      pendingCenterRef.current = null;
      canvasRef.current?.centerOnTopic(topicId);
    });
  }, [sheet.root, mutateSheet, run]);

  const handleReparent = useCallback((sourceId: string, targetId: string, placement: 'child' | 'before' | 'after') => {
    run(mutateSheet(prev => reparentTopicInSheet(prev, sourceId, targetId, placement) ?? prev));
  }, [mutateSheet, run]);

  const bindTopic = async (topicId: string, choice: BindingChoice, confirmed = false) => {
    if (busyRef.current) return;
    const topic = findTopic(sheet.root, topicId);
    if (!topic) return;
    const existing = getTopicBinding(topic);
    if (existing.kind === 'detachedMapNote' && !confirmed) {
      setConfirmUnbind({ topic, choice });
      setPopover(null);
      return;
    }
    busyRef.current = true;
    setBusy(true); setMessage(null);
    let createdDetached: DetachedNote | null = null;
    let committedDetached = false;
    try {
      await flush();
      if (visibility !== mapVisibility()) return;
      const safeTitle = topic.isRedacted ? '' : topic.title;
      let noteBinding: NoteBinding = { kind: 'none' };
      if (choice.kind === 'existing') noteBinding = { kind: 'linkedNote', noteId: choice.noteId };
      if (choice.kind === 'notes') {
        const created = await mapApi.createNote(safeTitle || t('未命名笔记', 'Untitled Note'));
        if (visibility !== mapVisibility()) return;
        onNotesChange(current => [...current, projectNoteSummary(created)]);
        noteBinding = { kind: 'linkedNote', noteId: created.id };
      }
      if (choice.kind === 'detached') {
        const created = await mapApi.createDetached(map.id, safeTitle || t('独立笔记', 'Map Note'));
        createdDetached = created;
        if (visibility !== mapVisibility()) return;
        state.registerDetached(created);
        noteBinding = { kind: 'detachedMapNote', mapNoteId: created.id };
      }
      const wasRedacted = Boolean(topic.isRedacted);
      const fallbackUnboundTitle = t('已解除绑定的主题', 'Unbound Topic');
      await state.mutate(doc => {
        const base = doc.mindmap && doc.mindmap.root ? doc.mindmap : fallbackSheet;
        // Inspect projection ONLY for target topicId when catalog is ready; never persist projected copies of untouched topics.
        const projectedTarget = catalogReady && doc.mindmap?.root
          ? findTopic(projectMap(doc, notes).mindmap?.root ?? doc.mindmap.root, topicId)
          : null;
        const shouldSanitize = wasRedacted || Boolean(projectedTarget?.isRedacted);
        const nextSheet = updateTopicInSheet(base, topicId, item => {
          const next = withTopicBinding(item, noteBinding);
          if (shouldSanitize || item.isRedacted) {
            return {
              ...withoutTopicImage(next),
              title: fallbackUnboundTitle,
              callout: null,
              notes: '',
              equation: null,
              link: null,
              labels: [],
              markers: [],
              isRedacted: false,
            };
          }
          return next;
        });
        return { ...doc, mapKind: 'mindmap', mindmap: nextSheet };
      }, createdDetached ? { detached: createdDetached } : undefined);
      committedDetached = true;
      setPopover(null);
      setConfirmUnbind(null);
      if (noteBinding.kind !== 'none') setOpenTopicId(topicId);
      else if (openTopicId === topicId) setOpenTopicId(null);
      useWorkspaceStore.getState().refresh();
    } catch (cause) {
      if (store.current()) setMessage(errorText(cause));
    } finally {
      if (createdDetached && !committedDetached) {
        await mapApi.removeDetached(createdDetached.id, createdDetached.updatedAt).catch(() => undefined);
      }
      busyRef.current = false;
      if (store.current()) setBusy(false);
    }
  };

  const bindTopicRef = useRef(bindTopic);
  bindTopicRef.current = bindTopic;

  const handleOpenOrBindTopicNote = useCallback((topicId: string) => {
    canvasRef.current?.commitEdit();
    setEditingTopicId(null);
    setEditingInitialText(null);
    const topic = findTopic(sheet.root, topicId);
    if (!topic) return;
    const binding = getTopicBinding(topic);
    if (binding.kind !== 'none') {
      run(flush().then(() => setOpenTopicId(curr => curr === topicId ? null : topicId)));
    } else {
      // One-click 1-to-1 Note creation & binding (adjacent "Link" button opens the full binding picker)
      void bindTopicRef.current(topicId, { kind: 'detached' });
    }
  }, [sheet.root, flush, run]);

  // Commit & close inline topic editor whenever a toolbar popover opens or global structure/theme changes
  useEffect(() => {
    if (popover !== null) {
      canvasRef.current?.commitEdit();
      setEditingTopicId(null);
      setEditingInitialText(null);
    }
  }, [popover]);

  useEffect(() => {
    canvasRef.current?.commitEdit();
    setEditingTopicId(null);
    setEditingInitialText(null);
  }, [sheet.skeleton, sheet.theme]);

  const hasRedactedTopics = useCallback((target: MindSheet) => {
    let found = false;
    const visit = (topic: MindTopic) => {
      if (topic.isRedacted) found = true;
    };
    walkTopics(target.root, visit);
    for (const floating of target.floating ?? []) {
      walkTopics(floating, visit);
    }
    return found;
  }, []);

  // AI document adapter: registered only while this section is visible, and only editable for mind maps.
  const aiSection = useWorkspaceStore(state => state.section);
  const aiActive = aiSection === 'map' || aiSection === 'graph';
  const aiIsMindMap = aiSection === 'map';
  const mindAiApply = async (markdown: string, mode: AiApplyMode): Promise<boolean> => {
    if (!aiIsMindMap || maskedRef.current || busyRef.current) return false;
    const clean = stripMarkdownFence(markdown);
    if (!clean.trim()) return false;
    const currentSheet = sheetRef.current;
    if (hasRedactedTopics(currentSheet)) return false;
    const { sheet: parsed } = await mapApi.mindParseCode(clean, 'markdown', currentSheet);
    if (!parsed.root) return false;
    if (mode === 'replace') {
      await mutateSheet(() => parsed);
      return true;
    }
    const parentId = mode === 'insert' ? (selectedTopicIdsRef.current[0] ?? currentSheet.root.id) : currentSheet.root.id;
    if (!findTopic(currentSheet.root, parentId)) return false;
    const additions = parsed.root.children;
    if (!additions.length) return false;
    await mutateSheet(prev => updateTopicInSheet(prev, parentId, topic => ({ ...topic, children: [...topic.children, ...additions] })));
    return true;
  };
  const aiLocked = masked || hasRedactedTopics(sheet);
  useAiDocument(aiActive ? {
    key: `${aiIsMindMap ? 'map' : 'topology'}:${map.id}`,
    kind: aiIsMindMap ? 'mindmap' : 'topology',
    kindLabel: aiIsMindMap ? t('思维导图', 'Mind Map') : t('图谱', 'Graph'),
    title: sheet.title || map.title || t('未命名', 'Untitled'),
    readOnly: aiLocked,
    supports: aiIsMindMap && !aiLocked ? ['replace', 'insert', 'append'] as const : [],
    applyLabels: { replace: t('替换整个脑图', 'Replace whole map'), insert: t('作为子主题插入', 'Add under selected topic'), append: t('追加到中心主题', 'Append to central topic') },
    getContext: async () => {
      if (!aiIsMindMap) {
        // Topology graphs are stored as nodes + edges; serialize them so the assistant can explain the graph.
        const nodes = map.nodes ?? [];
        const edges = map.edges ?? [];
        const labelOf = (id: string) => {
          const node = nodes.find(item => item.id === id);
          return node ? (node.code ? `${node.code} ${node.title}` : node.title) : id;
        };
        const lines = [
          `节点（${nodes.length}）：`,
          ...nodes.map(node => `- ${node.code ? node.code + ' ' : ''}${node.title}`),
          '',
          `关系（${edges.length}）：`,
          ...edges.map(edge => `- ${labelOf(edge.sourceNodeId)} -> ${labelOf(edge.targetNodeId)}${edge.label ? `：${edge.label}` : ''}`),
        ];
        return { text: lines.join('\n').trim() };
      }
      const { text: outline } = await mapApi.mindSerializeCode(sheetRef.current, 'markdown');
      const selected = selectedTopicIdsRef.current[0];
      const topic = selected ? findTopic(sheetRef.current.root, selected) : null;
      return { text: outline, selection: topic?.title ?? '' };
    },
    apply: mindAiApply,
  } : null);

  const exportSvg = async () => {
    if (masked || visibility !== mapVisibility()) return;
    const startVis = mapVisibility();
    const { svg } = await mapApi.mindExportSvg(sheet, isDark);
    if (!store.current() || maskedRef.current || startVis !== mapVisibility()) return;
    await downloadTextFile(`${map.title || 'mindmap'}.svg`, svg, 'image/svg+xml;charset=utf-8');
  };

  const exportXmind = async () => {
    if (masked || visibility !== mapVisibility()) return;
    const startVis = mapVisibility();
    const { base64 } = await mapApi.mindExportXmind(sheet);
    if (!store.current() || maskedRef.current || startVis !== mapVisibility()) return;
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    await saveBinaryFile(`${map.title || 'mindmap'}.xmind`, bytes, 'application/octet-stream');
  };

  const openLiveCode = async (format: 'markdown' | 'mermaid' = 'markdown') => {
    if (masked || visibility !== mapVisibility()) return;
    if (hasRedactedTopics(sheet)) {
      setMessage(t('此脑图包含已锁定笔记关联的主题，请先在设置中解锁隐私空间后再进行实时代码编辑。', 'This mind map contains locked-note topics. Unlock private notes in Settings before editing live code.'));
      return;
    }
    canvasRef.current?.commitEdit();
    const { text } = await mapApi.mindSerializeCode(sheet, format);
    if (visibility !== mapVisibility()) return;
    setCodeDialog({ format, text, error: null });
  };

  const applyLiveCode = async () => {
    if (!codeDialog || busyRef.current || masked || visibility !== mapVisibility()) return;
    if (!codeDialog.text.trim()) {
      setCodeDialog(prev => (prev ? { ...prev, error: t('请输入有效的 Markdown 或 Mermaid 脑图代码。', 'Please enter valid Markdown or Mermaid mind map code.') } : null));
      return;
    }
    if (hasRedactedTopics(sheet)) {
      setCodeDialog(prev => (prev ? { ...prev, error: t('包含已锁定主题时无法覆盖脑图结构。', 'Cannot overwrite a mind map containing locked topics.') } : null));
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      await flush();
      if (visibility !== mapVisibility()) return;
      const { sheet: parsed } = await mapApi.mindParseCode(codeDialog.text, codeDialog.format, sheet);
      if (visibility !== mapVisibility()) return;
      await mutateSheet(() => parsed);
      if (store.current()) setCodeDialog(null);
    } catch (cause) {
      if (store.current()) {
        setCodeDialog(prev => (prev ? { ...prev, error: errorText(cause) } : null));
      }
    } finally {
      busyRef.current = false;
      if (store.current()) setBusy(false);
    }
  };

  const importMindSheet = async (imported: MindSheet, fallbackTitle: string) => {
    const root = imported.root ?? createTopic(fallbackTitle || t('中心主题', 'Central Topic'));
    const title = (fallbackTitle || imported.title?.trim() || root.title?.trim() || t('导入的脑图', 'Imported Mind Map')).trim();
    const sheetToSave: MindSheet = { ...imported, title, root: { ...root, title: root.title?.trim() || title } };
    const created = await mapApi.create(title, map.folderId ?? null, { mapKind: 'mindmap', mindmap: sheetToSave });
    if (!store.current() || maskedRef.current || visibility !== mapVisibility()) return;
    // Publish the new summary before selecting so the sidebar already knows this id
    // and its selection-sync effect does not bounce back to the previous map.
    publishMapSummary(created, created.updatedAt);
    const workspace = useWorkspaceStore.getState();
    workspace.navigateTo('map', created.id);
    workspace.refresh();
    window.dispatchEvent(new CustomEvent('note:toast', { detail: { message: t(`已导入「${title}」`, `Imported "${title}"`) } }));
  };

  const openImport = (kind: 'file' | 'markdown' | 'mermaid') => {
    if (masked || visibility !== mapVisibility()) return;
    if (kind === 'file') { importInputRef.current?.click(); return; }
    canvasRef.current?.commitEdit();
    setImportDialog({ format: kind, text: IMPORT_SAMPLES[kind], error: null });
  };

  const switchImportFormat = (format: 'markdown' | 'mermaid') => {
    setImportDialog(prev => {
      if (!prev) return prev;
      const untouched = !prev.text.trim() || prev.text === IMPORT_SAMPLES[prev.format];
      return { ...prev, format, text: untouched ? IMPORT_SAMPLES[format] : prev.text, error: null };
    });
  };

  const applyImportCode = async () => {
    if (!importDialog || busyRef.current || masked || visibility !== mapVisibility()) return;
    const text = importDialog.text.trim();
    if (!text) {
      setImportDialog(prev => (prev ? { ...prev, error: t('请输入有效的 Mermaid 或 Markdown 大纲内容。', 'Please enter valid Mermaid or Markdown outline content.') } : null));
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      await flush();
      if (visibility !== mapVisibility()) return;
      const { sheet: parsed } = await mapApi.mindParseCode(text, importDialog.format);
      if (!store.current()) return;
      setImportDialog(null);
      if (maskedRef.current || visibility !== mapVisibility()) return;
      await importMindSheet(parsed, '');
    } catch (cause) {
      if (store.current()) {
        setImportDialog(prev => (prev ? { ...prev, error: errorText(cause) } : null));
      }
    } finally {
      busyRef.current = false;
      if (store.current()) setBusy(false);
    }
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file || masked || visibility !== mapVisibility() || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      if (file.size > 30 * 1024 * 1024) {
        throw new Error(t('文件过大（上限 30 MB）。', 'File is too large (limit 30 MB).'));
      }
      await flush();
      if (visibility !== mapVisibility()) return;
      const baseName = file.name.replace(/\.[^.]+$/, '').trim();
      const ext = (file.name.match(/\.([^.]+)$/)?.[1] ?? '').toLowerCase();
      let imported: MindSheet | null = null;
      if (ext === 'xmind') {
        const base64 = await readFileAsBase64(file);
        const result = await mapApi.mindImportXmind(base64);
        imported = result.workbook?.sheets?.[0] ?? null;
        if (!imported) throw new Error(t('未在 .xmind 文件中找到有效画布。', 'No valid sheet found in .xmind file.'));
      } else {
        const raw = (await file.text()).replace(/^\uFEFF/, '');
        if (!raw.trim()) throw new Error(t('文件内容为空。', 'The file is empty.'));
        if (ext === 'mm') {
          imported = parseFreeMindSheet(raw, baseName, isChinese);
        } else if (ext === 'opml') {
          imported = parseOpmlSheet(raw, baseName, isChinese);
        } else {
          const head = raw.trimStart().slice(0, 4096).toLowerCase();
          if (ext !== 'md' && ext !== 'markdown' && ext !== 'txt' && ext !== 'mmd' && ext !== 'mermaid') {
            if (head.includes('<map') && head.includes('<node')) imported = parseFreeMindSheet(raw, baseName, isChinese);
            else if (head.includes('<opml') || head.includes('<outline')) imported = parseOpmlSheet(raw, baseName, isChinese);
          }
          if (!imported) {
            const fenced = unwrapImportFence(raw);
            const fenceIsMermaid = fenced.lang === 'mermaid' || fenced.lang === 'mmd';
            const format = fenceIsMermaid ? 'mermaid' : detectImportFormat(fenced.text, ext);
            const parsed = await mapApi.mindParseCode(fenced.text, format);
            imported = parsed.sheet;
          }
        }
      }
      if (!imported) throw new Error(t('未能将该文件解析为脑图。', 'Could not parse this file as a mind map.'));
      if (!store.current() || maskedRef.current || visibility !== mapVisibility()) return;
      await importMindSheet(imported, baseName);
    } catch (cause) {
      if (store.current()) setMessage(errorText(cause));
    } finally {
      busyRef.current = false;
      if (store.current()) setBusy(false);
    }
  };

  // Clear open modal/inline drafts whenever visibility epoch advances or map is masked to prevent leaking/applying stale pre-lock plaintext.
  useEffect(() => {
    if (masked) {
      setEditingTopicId(null);
      setEditingInitialText(null);
      setCalloutTarget(null);
      setCodeDialog(null);
      setImportDialog(null);
      setPopover(null);
      setConfirmUnbind(null);
    }
  }, [masked]);

  useEffect(() => {
    if (visibility > 0) {
      setEditingTopicId(null);
      setEditingInitialText(null);
      setCalloutTarget(null);
      setCodeDialog(null);
      setImportDialog(null);
      setPopover(null);
      setConfirmUnbind(null);
    }
  }, [visibility]);

  const toggleBoundary = (topicId: string) => {
    run(mutateSheet(prev => {
      const exists = (prev.boundaries ?? []).some(b => b.topicIds.includes(topicId));
      const boundaries = exists
        ? prev.boundaries.filter(b => !b.topicIds.includes(topicId))
        : [...(prev.boundaries ?? []), { id: crypto.randomUUID().toUpperCase(), title: '', topicIds: [topicId], shape: 'rounded', lineStyle: 'dashed' }];
      return { ...prev, boundaries };
    }));
  };

  const addSummary = (topicId: string) => {
    run(mutateSheet(prev => ({
      ...prev,
      summaries: [...(prev.summaries ?? []), {
        id: crypto.randomUUID().toUpperCase(),
        title: t('概要', 'Summary'),
        topicIds: [topicId],
        braceShape: 'curly',
      }],
    })));
  };

  const completeRelationship = (sourceId: string, targetId: string) => {
    setLinkingFromId(null);
    if (sourceId === targetId) return;
    run(mutateSheet(prev => ({
      ...prev,
      relationships: [...(prev.relationships ?? []), {
        id: crypto.randomUUID().toUpperCase(),
        sourceId,
        targetId,
        title: '',
        lineStyle: 'dashed',
        endArrow: 'arrow',
      }],
    })));
  };

  const handleUndo = useCallback(() => {
    run(flush().then(() => state.undo()));
  }, [flush, run, state]);

  const handleRedo = useCallback(() => {
    run(flush().then(() => state.redo()));
  }, [flush, run, state]);

  const handleZoomChange = useCallback((z: number) => {
    setZoomPct(Math.round(z * 100));
  }, []);

  const togglePopover = useCallback((next: PopoverState) => {
    setPopover(prev => {
      if (!prev || prev.kind !== next.kind) return next;
      if (prev.kind === 'structure' && next.kind === 'structure' && Boolean(prev.branchOnly) !== Boolean(next.branchOnly)) {
        return next;
      }
      if ('topicId' in prev && 'topicId' in next && prev.topicId !== next.topicId) {
        return next;
      }
      return null;
    });
  }, []);

  const handleRemoveTopicImage = useCallback((topicId: string) => {
    run(mutateSheet(prev => updateTopicInSheet(prev, topicId, item => (item.isRedacted ? item : withoutTopicImage(item)))));
  }, [mutateSheet, run]);

  const handleSetTopicImagePlacement = useCallback((topicId: string, placement: MindTopicImagePlacement) => {
    run(mutateSheet(prev => updateTopicInSheet(prev, topicId, item => (item.isRedacted ? item : withTopicImagePlacement(item, placement)))));
  }, [mutateSheet, run]);

  const handlePickTopicImage = useCallback((topicId: string) => {
    const topic = findTopic(sheet.root, topicId);
    if (!topic || topic.isRedacted) return;
    pendingImageTopicRef.current = topicId;
    const input = imageInputRef.current;
    if (input) { input.value = ''; input.click(); }
  }, [sheet.root]);

  const handleTopicImageFile = useCallback(async (file: File | undefined) => {
    const topicId = pendingImageTopicRef.current;
    pendingImageTopicRef.current = null;
    if (!file || !topicId) return;
    try {
      const payload = await readMindTopicImage(file);
      if (visibility !== mapVisibility()) return;
      run(mutateSheet(prev => updateTopicInSheet(prev, topicId, item => (item.isRedacted ? item : withTopicImage(item, payload)))));
    } catch {
      if (store.current()) setMessage(t('无法读取图片，请选择 PNG / JPG / WebP 图片。', 'Unable to read the image. Choose a PNG / JPG / WebP image.'));
    }
  }, [mutateSheet, run, store, t, visibility]);

  const openTopicLinkEditor = useCallback((topicId: string, anchor: PopoverAnchor) => {
    const topic = findTopic(sheet.root, topicId);
    if (!topic || topic.isRedacted) return;
    setLinkDraft(topic.link ?? '');
    togglePopover({ kind: 'topicLink', anchor, topicId });
  }, [sheet.root, togglePopover]);

  const saveTopicLink = useCallback((topicId: string) => {
    const link = normalizeTopicLink(linkDraft);
    run(mutateSheet(prev => updateTopicInSheet(prev, topicId, item => (item.isRedacted ? item : withTopicLink(item, link)))));
    setPopover(null);
  }, [linkDraft, mutateSheet, run]);

  const removeTopicLink = useCallback((topicId: string) => {
    run(mutateSheet(prev => updateTopicInSheet(prev, topicId, item => (item.isRedacted ? item : withTopicLink(item, null)))));
    setPopover(null);
  }, [mutateSheet, run]);

  const handleOpenTopicLink = useCallback((topicId: string) => {
    const link = findTopic(sheet.root, topicId)?.link?.trim();
    if (!link) return;
    if (isOpenableTopicLink(link)) {
      window.open(link, '_blank', 'noopener,noreferrer');
      return;
    }
    void writeClipboardText(link).then(() => {
      if (store.current()) setMessage(t('该链接格式不支持直接打开，已复制到剪贴板。', 'This link type cannot be opened directly; copied to clipboard.'));
    }).catch(() => undefined);
  }, [sheet.root, store, t]);

  const mindActionsRef = useRef({
    undo: handleUndo,
    redo: handleRedo,
    addChild: () => handleAddChild(selectedTopicId ?? sheet.root.id),
    remove: () => { if (selectedTopicId && selectedTopicId !== sheet.root.id) handleDeleteTopic(selectedTopicId); },
  });
  mindActionsRef.current = {
    undo: handleUndo,
    redo: handleRedo,
    addChild: () => handleAddChild(selectedTopicId ?? sheet.root.id),
    remove: () => {
      const ids = selectedTopicIdsRef.current.filter(id => id !== sheet.root.id);
      if (ids.length > 1) handleDeleteTopics(ids);
      else if (ids.length === 1) handleDeleteTopic(ids[0]);
    },
  };
  const maskedRef = useRef(masked);
  maskedRef.current = masked;
  const editingRef = useRef(editingTopicId);
  editingRef.current = editingTopicId;

  useEffect(() => {
    const when = () => !maskedRef.current && !editingRef.current && store.current()
      && useWorkspaceStore.getState().section === 'map'
      && !useWorkspaceStore.getState().isComposing
      && useWorkspaceStore.getState().focusContext !== 'editor'
      && !isTextInput(document.activeElement)
      && !document.querySelector('[role="dialog"][aria-modal="true"]');
    const canvasFocused = () => when() && useWorkspaceStore.getState().focusContext === 'canvas';
    const registrations = [
      registerWorkspaceCommand('edit.undo', () => mindActionsRef.current.undo(), { when }),
      registerWorkspaceCommand('edit.redo', () => mindActionsRef.current.redo(), { when }),
      registerWorkspaceCommand('map.addNode', () => mindActionsRef.current.addChild(), { when }),
      registerWorkspaceCommand('map.deleteSelection', () => mindActionsRef.current.remove(), { when }),
      registerWorkspaceCommand('file.delete', () => mindActionsRef.current.remove(), { when: canvasFocused }),
      registerWorkspaceCommand('view.zoomIn', () => canvasRef.current?.zoomBy(1.15), { when }),
      registerWorkspaceCommand('view.zoomOut', () => canvasRef.current?.zoomBy(1 / 1.15), { when }),
      registerWorkspaceCommand('view.actualSize', () => canvasRef.current?.fit(), { when }),
    ];
    return () => registrations.forEach(unregister => unregister());
  }, [store]);

  const bindingTopic = popover?.kind === 'binding' ? findTopic(sheet.root, popover.topicId) : null;
  const contextTopic = popover?.kind === 'context' ? findTopic(sheet.root, popover.topicId) : null;
  const activeSkeleton: MindSkeletonKey = popover?.kind === 'structure' && popover.branchOnly && selectedTopic
    ? (selectedTopic.skeleton ?? sheet.skeleton)
    : sheet.skeleton;

  const handleCopyCode = async (format: 'markdown' | 'mermaid') => {
    if (masked || visibility !== mapVisibility()) return;
    if (hasRedactedTopics(sheet)) {
      setMessage(t('脑图包含已锁定主题，无法复制源码；请先解锁相关笔记。', 'This mind map contains locked topics; unlock their notes before copying source code.'));
      return;
    }
    try {
      const { text } = await mapApi.mindSerializeCode(sheet, format);
      if (masked || visibility !== mapVisibility()) return;
      await writeClipboardText(text);
      window.dispatchEvent(new CustomEvent('note:toast', { detail: { message: t(`已复制 ${format === 'markdown' ? 'Markdown' : 'Mermaid'} 源码`, `Copied ${format === 'markdown' ? 'Markdown' : 'Mermaid'} source`) } }));
    } catch (cause) {
      setMessage(errorText(cause));
    }
  };

  return <section className="note-map-theme mind-workspace" aria-label={t('思维导图工作区', 'Mind Map Workspace')}>
    {!masked && <MindMapRibbon
      sheet={sheet}
      title={<>
        <MindMapSymbol size={19} className="mind-header-icon" strokeWidth={1.75} />
        {renamingMap
          ? <MapInlineField value={map.title} label={t('脑图名称', 'Mind Map Name')}
            onCommit={title => {
              setRenamingMap(false);
              if (title && title !== map.title) {
                run(state.mutate(doc => ({
                  ...doc,
                  title,
                  mindmap: doc.mindmap ? { ...doc.mindmap, title } : doc.mindmap,
                })));
              }
            }}
            onCancel={() => setRenamingMap(false)} />
          : <span className="mind-header-title" onDoubleClick={() => setRenamingMap(true)} onClick={() => setRenamingMap(true)} title={t('点击重命名', 'Click to rename')}>{map.title}</span>}
      </>}
      stats={<span className="mind-header-stats">{t(`${stats.topics} 节点 · ${stats.bound} 笔记`, `${stats.topics} topics · ${stats.bound} notes`)}</span>}
      selectedTopic={selectedTopic}
      canUndo={state.canUndo}
      canRedo={state.canRedo}
      busy={busy}
      zoomPct={zoomPct}
      viewMode={viewMode}
      translate={t}
      popoverKind={popover?.kind ?? null}
      onUndo={handleUndo}
      onRedo={handleRedo}
      onAddChild={handleAddChild}
      onAddSibling={handleAddSibling}
      onAddParent={handleAddParent}
      onDeleteTopic={topicId => { if (selectedTopicIdsRef.current.length > 1) handleDeleteTopics(selectedTopicIdsRef.current); else handleDeleteTopic(topicId); }}
      onToggleCollapse={handleToggleCollapse}
      onExpandAll={handleExpandAll}
      onCollapseLevelOne={handleCollapseLevelOne}
      onStartLink={topicId => { setLinkingFromId(topicId); }}
      onAddBoundary={toggleBoundary}
      onAddSummary={addSummary}
      onEditCallout={topicId => {
        const target = findTopic(sheet.root, topicId);
        setCalloutTarget({ topicId, draft: target?.callout ?? '' });
        setPopover(null);
      }}
      onOpenOrBindNote={topicId => { void handleOpenOrBindTopicNote(topicId); }}
      onManageBinding={(topicId, anchor) => togglePopover({ kind: 'binding', anchor, topicId })}
      onPickImage={handlePickTopicImage}
      onRemoveImage={handleRemoveTopicImage}
      onSetImagePlacement={handleSetTopicImagePlacement}
      onEditTopicLink={(topicId, anchor) => openTopicLinkEditor(topicId, anchor)}
      onRemoveTopicLink={removeTopicLink}
      onUpdateTopicStyle={handleUpdateTopicStyle}
      onUpdateSheet={handleUpdateSheet}
      onOpenStructure={(anchor, branchOnly) => togglePopover({ kind: 'structure', anchor, branchOnly })}
      onOpenTheme={anchor => togglePopover({ kind: 'theme', anchor })}
      onImport={openImport}
      onExportSvg={() => { run(exportSvg()); }}
      onExportXmind={() => { run(exportXmind()); }}
      onCopyCode={format => { void handleCopyCode(format); }}
      onOpenLiveCode={format => { run(openLiveCode(format)); }}
      onRevealTopic={handleRevealTopic}
      onSetViewMode={setViewMode}
      onZoomIn={() => canvasRef.current?.zoomBy(1.15)}
      onZoomOut={() => canvasRef.current?.zoomBy(1 / 1.15)}
      onResetZoom={() => canvasRef.current?.resetZoom()}
      onFit={() => canvasRef.current?.fit()}
    />}

    {!masked && <input ref={imageInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="mind-file-input"
      aria-label={t('选择节点图片', 'Choose topic image')} tabIndex={-1}
      onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; void handleTopicImageFile(file); }} />}

    {!masked && <input ref={importInputRef} type="file" className="mind-file-input" tabIndex={-1}
      accept=".xmind,.md,.markdown,.mmd,.mermaid,.mm,.opml,.txt,text/plain,text/markdown,application/xml,text/xml"
      aria-label={t('选择要导入的脑图文件', 'Choose a mind map file to import')}
      onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; void handleImportFile(file); }} />}

    {masked && (
      <div className="map-workspace-empty" role="status">
        <strong>{t('正在核对笔记访问权限…', 'Checking note access…')}</strong>
        <p>{t('为保护锁定笔记内容，脑图视图已暂时隐藏。', 'The mind map is temporarily hidden while verifying note visibility.')}</p>
      </div>
    )}

    {!masked && (message || state.error || state.recovery) && (
      <div className="map-error" role="alert" data-conflict-entity={state.conflict?.entity}>
        <span>
          {state.conflict ? t('脑图已有较新版本；本地草稿已保留。 ', 'A newer mind map version exists; your local draft is retained. ') : ''}
          {message || state.error || t('本地草稿已保留，可另存为新脑图。', 'Your local draft is retained and can be saved as a new mind map.')}
        </span>
        {state.error && <>
          <button onClick={() => run(state.retry())}>{t('重试保存', 'Retry Save')}</button>
          <button onClick={() => run(state.reload())}>{t('重新载入并保留草稿', 'Reload & Retain Draft')}</button>
        </>}
        {state.recovery && onSaveRecoveryDraft && (
          <button onClick={onSaveRecoveryDraft}>{t('草稿另存为新脑图', 'Save Draft as New Map')}</button>
        )}
        {message && <button className="map-icon-button" aria-label={t('关闭提示', 'Dismiss')} onClick={() => setMessage(null)}><X size={12} /></button>}
      </div>
    )}

    <div className="mind-stage-wrap" inert={masked} style={masked ? { display: 'none' } : undefined}>
      <div className="mind-canvas-stage">
        {viewMode === 'outline' ? (
          <MindMapOutline
            sheet={sheet}
            selectedTopicId={selectedTopicId}
            translate={t}
            onSelect={setSelectedTopicId}
            onToggleCollapse={handleToggleCollapse}
            onAddChild={handleAddChild}
            onRename={(topicId, title) => {
              if (findTopic(sheet.root, topicId)?.isRedacted) return;
              handleCommitEdit(topicId, title);
            }}
          />
        ) : <>
        {linkingFromId && (
          <div className="mind-linking-banner">
            <span>{t('点击目标节点以建立联系线', 'Click a target topic to connect')}</span>
            <button type="button" onClick={() => setLinkingFromId(null)}>{t('取消', 'Cancel')}</button>
          </div>
        )}
        <MindMapCanvas
          ref={canvasRef}
          sheet={sheet}
          layout={layout}
          selectedTopicId={selectedTopicId}
          selectedTopicIds={selectedTopicIds}
          editingTopicId={editingTopicId}
          editingInitialText={editingInitialText}
          noteTitlesByTopicId={noteTitlesByTopicId}
          linkingFromId={linkingFromId}
          onSelectTopic={setSelectedTopicId}
          onStartEdit={(topicId, initialChar) => {
            const topic = findTopic(sheet.root, topicId);
            if (topic?.isRedacted) return;
            setEditingInitialText(initialChar ?? null);
            setEditingTopicId(topicId);
          }}
          onCommitEdit={handleCommitEdit}
          onCancelEdit={handleCancelEdit}
          onAddChild={handleAddChild}
          onAddSibling={handleAddSibling}
          onDeleteTopic={handleDeleteTopic}
          onDeleteTopics={handleDeleteTopics}
          onToggleCollapse={handleToggleCollapse}
          onReparent={handleReparent}
          onOpenNoteForTopic={handleOpenOrBindTopicNote}
          onOpenLinkForTopic={handleOpenTopicLink}
          onContextMenuTopic={(topicId, point) => setPopover({ kind: 'context', anchor: point, topicId })}
          onCompleteLink={completeRelationship}
          onCancelLink={() => setLinkingFromId(null)}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onZoomChange={handleZoomChange}
        />
        </>}
      </div>

      {isMapActive && paneNode && (
        <ResizableSplit handleClass="map-split-handle" paneClass="map-note-container"
          label={t('调整笔记面板宽度', 'Resize note pane')} minimum={280} maximum={maximumSplit} savedWidth={splitWidth}
          onCommit={onSplitWidthCommit}>
          <MapNotePane
            key={bindingId(paneNode.noteBinding)}
            node={paneNode}
            notes={notes}
            revision={revision}
            translate={t}
            masked={masked}
            onActionNoteChange={onActionNoteChange}
            onClose={() => setOpenTopicId(null)}
            onOpenNote={onOpenNote}
            onDetachedSaved={state.registerDetached}
            onNoteSaved={saved => {
              if (visibility === mapVisibility()) {
                onNotesChange(current => [...current.filter(note => note.id !== saved.id), projectNoteSummary(saved)]);
              }
            }}
          />
        </ResizableSplit>
      )}
    </div>

    {/* Structure Popover (Sheet-wide or Per-Branch Mixed Skeleton) */}
    {!masked && popover?.kind === 'structure' && (
      <MapPopover anchor={popover.anchor} onClose={() => setPopover(null)} label={t('骨架结构', 'Structure')}>
        <div className="mind-popover-grid">
          <div className="mind-popover-section">
            {popover.branchOnly ? t('当前分支骨架（混排）', 'Selected Branch Structure') : t('全局骨架结构', 'Sheet Structure')}
          </div>
          {MIND_SKELETON_GROUPS.map(item => (
            <button key={item.key} type="button"
              className={'mind-struct-card' + (activeSkeleton === item.key ? ' is-active' : '')}
              onClick={() => {
                if (popover.branchOnly && selectedTopicId && selectedTopicId !== sheet.root.id) {
                  run(mutateSheet(prev => updateTopicInSheet(prev, selectedTopicId, topic => ({ ...topic, skeleton: item.key }))));
                } else {
                  run(mutateSheet(prev => ({ ...prev, skeleton: item.key })));
                }
                setPopover(null);
              }}>
              <span>{t(item.zh, item.en)}</span>
            </button>
          ))}
          {popover.branchOnly && selectedTopic?.skeleton && (
            <button type="button" className="mind-struct-card" style={{ gridColumn: '1 / -1', justifyContent: 'center' }}
              onClick={() => {
                if (selectedTopicId) run(mutateSheet(prev => updateTopicInSheet(prev, selectedTopicId, topic => ({ ...topic, skeleton: null }))));
                setPopover(null);
              }}>
              {t('恢复跟随全局骨架', 'Inherit Sheet Structure')}
            </button>
          )}
        </div>
      </MapPopover>
    )}

    {/* Theme & Branch Style Popover */}
    {!masked && popover?.kind === 'theme' && (
      <MapPopover anchor={popover.anchor} onClose={() => setPopover(null)} label={t('主题风格', 'Theme')}>
        <div className="mind-theme-grid">
          {MIND_THEME_PRESETS.map(theme => (
            <button key={theme.id} type="button"
              className={'mind-theme-card' + (sheet.theme === theme.id ? ' is-active' : '')}
              style={{ background: theme.bg, color: theme.id === 'midnight' ? '#F8FAFC' : '#1F1D19' }}
              onClick={() => { run(mutateSheet(prev => ({ ...prev, theme: theme.id }))); setPopover(null); }}>
              <span className="mind-theme-dot" style={{ background: theme.swatch }} />
              <span>{t(theme.zh, theme.en)}</span>
            </button>
          ))}
        </div>
        <label className="mind-toggle-row">
          <span>{t('渐细有机分支', 'Tapered Branches')}</span>
          <input type="checkbox" checked={Boolean(sheet.options?.taperedBranches ?? sheet.taperedDefault)}
            onChange={e => run(mutateSheet(prev => ({
              ...prev,
              taperedDefault: e.target.checked,
              options: { ...prev.options, taperedBranches: e.target.checked },
            })))} />
        </label>
        <label className="mind-toggle-row">
          <span>{t('彩虹分支配色', 'Rainbow Branches')}</span>
          <input type="checkbox" checked={Boolean(sheet.options?.rainbow ?? true)}
            onChange={e => run(mutateSheet(prev => ({
              ...prev,
              options: { ...resolveMindOptions(prev.options), rainbow: e.target.checked },
            })))} />
        </label>
      </MapPopover>
    )}

    {/* Annotate Popover */}
    {!masked && popover?.kind === 'annotate' && (
      <MapPopover anchor={popover.anchor} onClose={() => setPopover(null)} label={t('标注', 'Annotate')}>
        <button className="map-menu-row" onClick={() => { toggleBoundary(popover.topicId); setPopover(null); }}>
          <SquareDashed size={14} /><span>{t('切换外框（Boundary）', 'Toggle Boundary')}</span>
        </button>
        <button className="map-menu-row" onClick={() => { addSummary(popover.topicId); setPopover(null); }}>
          <GitBranch size={14} /><span>{t('添加概要（Summary）', 'Add Summary')}</span>
        </button>
        <button className="map-menu-row" onClick={() => {
          const cur = findTopic(sheet.root, popover.topicId);
          setCalloutTarget({ topicId: popover.topicId, draft: cur?.callout ?? '' });
          setPopover(null);
        }}>
          <MessageSquare size={14} /><span>{t('编辑标注气泡（Callout）…', 'Edit Callout…')}</span>
        </button>
        <button className="map-menu-row" onClick={() => { setLinkingFromId(popover.topicId); setPopover(null); }}>
          <Waypoints size={14} /><span>{t('连接到其他节点（联系线）', 'Connect Relationship')}</span>
        </button>
      </MapPopover>
    )}

    {/* Color Popover */}
    {!masked && popover?.kind === 'color' && (
      <MapPopover anchor={popover.anchor} onClose={() => setPopover(null)} label={t('节点颜色', 'Topic Color')} className="map-color-popover">
        {[null, ...NODE_COLORS.map(c => c.hex)].map(hex => (
          <button key={hex || 'none'} className="map-color-swatch" title={hex || t('默认颜色', 'Default')}
            onClick={() => {
              run(mutateSheet(prev => updateTopicInSheet(prev, popover.topicId, topic => ({
                ...topic,
                style: { ...(topic.style ?? {}), fill: hex, border: hex },
              }))));
              setPopover(null);
            }}>
            {hex ? <span style={{ background: hex }} /> : <X size={15} />}
          </button>
        ))}
      </MapPopover>
    )}

    {/* Topic Hyperlink Editor Popover */}
    {!masked && popover?.kind === 'topicLink' && (() => {
      const linkTopic = findTopic(sheet.root, popover.topicId);
      if (!linkTopic || linkTopic.isRedacted) return null;
      return <MapPopover anchor={popover.anchor} onClose={() => setPopover(null)} label={t('节点链接', 'Topic Link')} className="mind-link-popover">
        <div className="mind-link-editor">
          <label htmlFor="mind-link-input">{t('链接地址', 'Link URL')}</label>
          <input id="mind-link-input" data-autofocus="true" autoFocus type="text" inputMode="url" value={linkDraft}
            placeholder="https://example.com" onChange={event => setLinkDraft(event.target.value)}
            onKeyDown={event => {
              event.stopPropagation();
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === 'Enter') { event.preventDefault(); saveTopicLink(linkTopic.id); }
              else if (event.key === 'Escape') { event.preventDefault(); setPopover(null); }
            }} />
          <small>{t('支持网页链接（https://…）、邮箱（mailto:…）和电话（tel:…）；留空可移除链接。', 'Supports web links (https://…), email (mailto:…) and phone (tel:…). Clear to remove.')}</small>
          <div className="mind-link-actions">
            {linkTopic.link && <button type="button" className="map-button is-destructive" disabled={busy} onClick={() => removeTopicLink(linkTopic.id)}>{t('移除链接', 'Remove Link')}</button>}
            <button type="button" className="map-button" onClick={() => setPopover(null)}>{t('取消', 'Cancel')}</button>
            <button type="button" className="map-button is-primary" disabled={busy} onClick={() => saveTopicLink(linkTopic.id)}>{t('保存', 'Save')}</button>
          </div>
        </div>
      </MapPopover>;
    })()}

    {/* Note Binding Popover (reuses MapBindingPopover identically!) */}
    {!masked && popover?.kind === 'binding' && bindingTopic && (
      <MapBindingPopover
        anchor={popover.anchor}
        node={topicAsMapNode(bindingTopic)}
        notes={notes}
        busy={busy}
        translate={t}
        onChoose={choice => { void bindTopic(bindingTopic.id, choice); }}
        onClose={() => setPopover(null)}
      />
    )}

    {/* Topic Right-Click Context Menu */}
    {!masked && popover?.kind === 'context' && contextTopic && (
      <MapPopover anchor={popover.anchor} onClose={() => setPopover(null)} label={t('节点操作', 'Topic Actions')}>
        {!contextTopic.isRedacted && (
          <button className="map-menu-row" onClick={() => { setEditingTopicId(contextTopic.id); setPopover(null); }}><Pencil size={14} /><span>{t('编辑标题', 'Rename Topic')}</span></button>
        )}
        {!contextTopic.isRedacted && <>
          <button className="map-menu-row" onClick={() => { handlePickTopicImage(contextTopic.id); setPopover(null); }}><ImagePlus size={14} /><span>{t('插入 / 更换图片…', 'Insert / Replace Image…')}</span></button>
          {Boolean(findTopic(sheet.root, contextTopic.id)?.image) && <button className="map-menu-row" onClick={() => { handleRemoveTopicImage(contextTopic.id); setPopover(null); }}><ImageOff size={14} /><span>{t('移除图片', 'Remove Image')}</span></button>}
          <button className="map-menu-row" onClick={() => { openTopicLinkEditor(contextTopic.id, popover.anchor); }}><Link2 size={14} /><span>{contextTopic.link ? t('编辑链接…', 'Edit Link…') : t('插入链接…', 'Insert Link…')}</span></button>
          {contextTopic.link && <button className="map-menu-row" onClick={() => { setPopover(null); handleOpenTopicLink(contextTopic.id); }}><ExternalLink size={14} /><span>{t('打开链接', 'Open Link')}</span></button>}
          {contextTopic.link && <button className="map-menu-row" onClick={() => { removeTopicLink(contextTopic.id); }}><X size={14} /><span>{t('移除链接', 'Remove Link')}</span></button>}
        </>}
        <button className="map-menu-row" onClick={() => { handleAddChild(contextTopic.id); setPopover(null); }}><Plus size={14} /><span>{t('添加子主题 (Tab)', 'Add Subtopic')}</span></button>
        {contextTopic.id !== sheet.root.id && (
          <button className="map-menu-row" onClick={() => { handleAddSibling(contextTopic.id); setPopover(null); }}><Plus size={14} /><span>{t('添加同级主题 (Enter)', 'Add Sibling')}</span></button>
        )}
        <div className="map-menu-divider" />
        {getTopicBinding(contextTopic).kind === 'none' ? <>
          <button className="map-menu-row" disabled={busy} onClick={() => { setPopover(null); void bindTopic(contextTopic.id, { kind: 'detached' }); }}><StickyNote size={14} /><span>{t('创建独立脑图笔记', 'Create Decoupled Note')}</span></button>
          <button className="map-menu-row" disabled={busy} onClick={() => { setPopover(null); void bindTopic(contextTopic.id, { kind: 'notes' }); }}><FilePlus2 size={14} /><span>{t('在 Note 中新建笔记并绑定', 'Create & Bind Note in Note')}</span></button>
          <button className="map-menu-row" onClick={() => setPopover({ kind: 'binding', anchor: popover.anchor, topicId: contextTopic.id })}><Link size={14} /><span>{t('绑定已有 Notes 笔记…', 'Bind Existing Note…')}</span></button>
        </> : <>
          <button className="map-menu-row" onClick={() => { setPopover(null); run(flush().then(() => setOpenTopicId(contextTopic.id))); }}><FileText size={14} /><span>{t('打开绑定笔记', 'Open Bound Note')}</span></button>
          <button className="map-menu-row is-destructive" disabled={busy} onClick={() => { setPopover(null); void bindTopic(contextTopic.id, { kind: 'none' }); }}><Link2Off size={14} /><span>{t('解除笔记绑定', 'Unbind Note')}</span></button>
        </>}
        <div className="map-menu-divider" />
        <button className="map-menu-row" onClick={() => { setLinkingFromId(contextTopic.id); setPopover(null); }}><Waypoints size={14} /><span>{t('连接到其他节点…', 'Connect Relationship…')}</span></button>
        <button className="map-menu-row" onClick={() => { toggleBoundary(contextTopic.id); setPopover(null); }}><SquareDashed size={14} /><span>{t('切换外框', 'Toggle Boundary')}</span></button>
        {contextTopic.id !== sheet.root.id && <>
          <div className="map-menu-divider" />
          <button className="map-menu-row is-destructive" onClick={() => handleDeleteTopic(contextTopic.id)}><Trash2 size={14} /><span>{t('删除节点', 'Delete Topic')}</span></button>
        </>}
      </MapPopover>
    )}

    
    {/* Callout Editor Dialog */}
    {!masked && calloutTarget && (
      <MapDialog title={t('编辑标注气泡', 'Edit Callout')} className="mind-callout-dialog" onClose={() => setCalloutTarget(null)} busy={busy}>
        <h2>{t('编辑标注气泡', 'Edit Callout')}</h2>
        <div className="mind-dialog-body">
          <input data-autofocus="true" className="mind-callout-input"
            value={calloutTarget.draft} placeholder={t('输入简短标注（留空则移除）', 'Short callout note (leave empty to remove)')}
            onChange={e => setCalloutTarget({ ...calloutTarget, draft: e.target.value })}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                const text = calloutTarget.draft.trim();
                run(mutateSheet(prev => updateTopicInSheet(prev, calloutTarget.topicId, item => ({ ...item, callout: text || null }))));
                setCalloutTarget(null);
              }
            }} />
        </div>
        <footer>
          <button className="map-button" disabled={busy} onClick={() => setCalloutTarget(null)}>{t('取消', 'Cancel')}</button>
          <button className="map-button is-primary" disabled={busy} onClick={() => {
            const text = calloutTarget.draft.trim();
            run(mutateSheet(prev => updateTopicInSheet(prev, calloutTarget.topicId, item => ({ ...item, callout: text || null }))));
            setCalloutTarget(null);
          }}>{t('保存', 'Save')}</button>
        </footer>
      </MapDialog>
    )}

    {/* Live Code (Markdown / Mermaid) Dialog */}
    {!masked && codeDialog && (
      <MapDialog title={t('脑图实时代码（Markdown / Mermaid）', 'Mind Map Live Code')} className="mind-code-dialog" onClose={() => setCodeDialog(null)} busy={busy}>
        <h2>{t('脑图实时代码（Markdown / Mermaid）', 'Mind Map Live Code')}</h2>
        <div className="mind-dialog-body mind-code-modal-body">
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className={'mind-pill-btn' + (codeDialog.format === 'markdown' ? ' is-primary' : '')}
              onClick={() => run(openLiveCode('markdown'))}>Markdown</button>
            <button type="button" className={'mind-pill-btn' + (codeDialog.format === 'mermaid' ? ' is-primary' : '')}
              onClick={() => run(openLiveCode('mermaid'))}>Mermaid</button>
          </div>
          <textarea data-autofocus="true" className="mind-code-textarea" value={codeDialog.text}
            onChange={e => setCodeDialog({ ...codeDialog, text: e.target.value, error: null })} />
          {codeDialog.error && <div className="mind-code-error" role="alert">{codeDialog.error}</div>}
        </div>
        <footer>
          <button className="map-button" disabled={busy} onClick={() => setCodeDialog(null)}>{t('取消', 'Cancel')}</button>
          <button className="map-button is-primary" disabled={busy} onClick={() => { void applyLiveCode(); }}>{t('应用代码', 'Apply Code')}</button>
        </footer>
      </MapDialog>
    )}

    {/* Import Mind Map Dialog: Mermaid / Markdown outline */}
    {!masked && importDialog && (
      <MapDialog title={t('导入脑图（Mermaid / Markdown 大纲）', 'Import Mind Map (Mermaid / Markdown Outline)')}
        className="mind-code-dialog mind-import-dialog" onClose={() => setImportDialog(null)} busy={busy}>
        <h2>{t('导入脑图', 'Import Mind Map')}</h2>
        <div className="mind-dialog-body mind-code-modal-body">
          <div className="mind-import-hint">{t('导入后会创建一张新的脑图，不会改动当前脑图。', 'Importing creates a new mind map without changing the current one.')}</div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className={'mind-pill-btn' + (importDialog.format === 'markdown' ? ' is-primary' : '')}
              onClick={() => switchImportFormat('markdown')}>{t('Markdown 大纲', 'Markdown Outline')}</button>
            <button type="button" className={'mind-pill-btn' + (importDialog.format === 'mermaid' ? ' is-primary' : '')}
              onClick={() => switchImportFormat('mermaid')}>Mermaid</button>
          </div>
          <textarea data-autofocus="true" className="mind-code-textarea" spellCheck={false}
            placeholder={importDialog.format === 'mermaid'
              ? 'mindmap\n  root((中心主题))\n    分支一\n      子主题'
              : '# 中心主题\n\n## 分支一\n- 子主题 A\n- 子主题 B'}
            value={importDialog.text}
            onChange={e => setImportDialog({ ...importDialog, text: e.target.value, error: null })} />
          {importDialog.error && <div className="mind-code-error" role="alert">{importDialog.error}</div>}
        </div>
        <footer>
          <button className="map-button" disabled={busy} onClick={() => setImportDialog(null)}>{t('取消', 'Cancel')}</button>
          <button className="map-button is-primary" disabled={busy} onClick={() => { void applyImportCode(); }}>{t('导入为新脑图', 'Import as New Mind Map')}</button>
        </footer>
      </MapDialog>
    )}

    {/* Confirm Unbind Detached Note */}
    {!masked && confirmUnbind && (
      <MapConfirmDialog
        title={confirmUnbind.choice.kind === 'none'
          ? t('解除绑定并删除独立脑图笔记？', 'Unbind & Delete Decoupled Note?')
          : t('替换绑定并删除原独立脑图笔记？', 'Replace Binding & Delete Decoupled Note?')}
        message={t('该独立笔记仅存于当前脑图，解除或替换绑定后会删除未被引用的原独立笔记。', 'This detached note belongs to this mind map only and will be deleted if unreferenced.')}
        confirmLabel={confirmUnbind.choice.kind === 'none' ? t('解除并删除', 'Unbind & Delete') : t('替换绑定', 'Replace Binding')}
        translate={t}
        busy={busy}
        onConfirm={() => { void bindTopic(confirmUnbind.topic.id, confirmUnbind.choice, true); }}
        onClose={() => setConfirmUnbind(null)}
      />
    )}
  </section>;
}
