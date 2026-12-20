import { useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { ChevronDown, ChevronRight, ChevronUp, RefreshCw, Search } from "lucide-react";
import { paragraphSearchText } from "./codec";
import { segmentKey } from "./documentEditing";
import { findRanges, findTextRanges, showFindRanges } from "./find";
import type { FindRange } from "./find";
import { array, readSegment } from "./model";
import { useLanguage } from "../common/useLanguage";

interface Match extends FindRange { editor?: Editor; id: string; index: number }
interface PendingReplace { mode: "one" | "all"; id?: string; index?: number; ids: string[] }
export function FindBar({ editors, segments, focusRequest, readOnly, onReplace, onClose, onRevealSegment }: {
  onReplace: (edit: () => void) => void;
  editors: ReadonlyMap<string, Editor>; segments: readonly unknown[]; focusRequest: number; readOnly: boolean; onClose: () => void;
  onRevealSegment?: (id: string) => void;
}) {
  const t = useLanguage();
  const open = focusRequest !== 0;
  const [query, setQuery] = useState(""), [replacement, setReplacement] = useState(""), [showReplace, setShowReplace] = useState(false);
  const [active, setActive] = useState(0);
  const [editorRevision, setEditorRevision] = useState(0);
  const [pending, setPending] = useState<PendingReplace | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    const changed = ({ editor: instance, transaction }: { editor: Editor; transaction: Transaction }) => {
      if (transaction.docChanged && !instance.view.composing) setEditorRevision(value => value + 1);
    };
    for (const editor of editors.values()) editor.on("transaction", changed);
    return () => { for (const editor of editors.values()) editor.off("transaction", changed); };
  }, [editors, open]);
  const matches = useMemo(() => {
    const result: Match[] = [];
    if (!open || !query) return result;
    segments.forEach((segment, segmentIndex) => {
      const id = segmentKey(segment, segmentIndex);
      const editor = editors.get(id);
      if (editor) {
        findRanges(editor, query).forEach((range, index) => result.push({ ...range, editor, id, index }));
        return;
      }
      // Segments still parked as inert previews have no editor; search their stored paragraphs so
      // matches in off-screen chunks are not silently skipped.
      const decoded = readSegment(segment);
      if (decoded.kind !== "richText") return;
      let index = 0;
      for (const paragraph of array(decoded.data.paragraphs)) {
        for (const range of findTextRanges(paragraphSearchText(paragraph), query)) {
          result.push({ id, index: index++, from: range.from, to: range.to });
        }
      }
    });
    return result;
  }, [editorRevision, editors, open, query, segments]);
  const selected = active < matches.length ? active : 0;
  const current = matches[selected];
  const reveal = (id: string) => onRevealSegment?.(id);
  useEffect(() => { if (open) input.current?.focus({ preventScroll: true }); }, [focusRequest, open]);
  useEffect(() => { if (open && active !== selected) setActive(selected); }, [open, active, selected]);
  useEffect(() => {
    if (!open) return;
    for (const [id, editor] of editors) showFindRanges(editor, matches.filter(match => match.id === id && match.editor), current?.id === id && current.editor ? current.index : -1);
    if (current?.editor) {
      if (!current.editor.isDestroyed) current.editor.view.dom.querySelector(".ax-editor-find-match.is-current")?.scrollIntoView({ block: "nearest" });
    } else if (current) {
      reveal(current.id);
      const target = Array.from(document.querySelectorAll<HTMLElement>("[data-segment-id]")).find(element => element.dataset.segmentId === current.id);
      target?.scrollIntoView({ block: "center" });
    }
    return () => { for (const editor of editors.values()) showFindRanges(editor, []); };
  }, [editors, open, matches, current]);
  const move = (direction: number) => {
    if (!matches.length) return;
    setPending(null);
    setActive((selected + direction + matches.length) % matches.length);
  };
  const applyReplace = (chosen: Match[], all: boolean, target?: Match) => {
    if (readOnly || !chosen.length) return;
    const groups = new Map<Editor, Match[]>();
    for (const match of chosen) {
      if (!match.editor) continue;
      const ranges = groups.get(match.editor);
      if (ranges) ranges.push(match);
      else groups.set(match.editor, [match]);
    }
    onReplace(() => {
      for (const [editor, ranges] of groups) {
        if (editor.isDestroyed || !editor.isEditable || editor.view.composing) continue;
        const tr = editor.state.tr;
        for (const range of ranges.reverse()) tr.insertText(replacement, range.from, range.to);
        editor.view.dispatch(tr);
        if (!all && target && target.editor === editor) {
          // Resume after the replacement, even if it contains the search term.
          const end = target.from + replacement.length;
          const before = findRanges(editor, query).filter(range => range.from < end).length;
          setActive(target.id === current?.id ? selected - target.index + before : 0);
        }
      }
    });
  };
  const replace = (all: boolean) => {
    if (readOnly || !matches.length) return;
    const chosen = all ? matches : current ? [current] : [];
    if (!chosen.length) return;
    const unmounted = new Set(chosen.filter(match => !match.editor).map(match => match.id));
    if (unmounted.size > 0 && onRevealSegment) {
      for (const id of unmounted) reveal(id);
      setPending(all ? { mode: "all", ids: [...unmounted] } : current ? { mode: "one", id: current.id, index: current.index, ids: [current.id] } : null);
      return;
    }
    if (chosen.some(match => !match.editor)) return;
    applyReplace(chosen, all, all ? undefined : current);
  };
  // Replacing text inside off-screen chunks: wait for the requested chunks to mount, then replace.
  useEffect(() => {
    if (!pending) return;
    if (matches.some(match => pending.ids.includes(match.id) && !match.editor)) return;
    setPending(null);
    if (pending.mode === "all") applyReplace(matches, true);
    else {
      const target = matches.find(match => match.id === pending.id && match.index === pending.index && match.editor);
      if (target) { setActive(matches.indexOf(target)); applyReplace([target], false, target); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, matches, editors]);
  const expanded = showReplace && !readOnly;
  return <div className="ax-editor-find-shell ax-editor-collapse" data-open={open} inert={!open} aria-hidden={!open}>
    <div className="ax-editor-collapse-clip">
      <div className="ax-editor-findbar" role="search" aria-label={t("查找与替换", "Find and Replace")}
        onKeyDown={event => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) { event.preventDefault(); event.stopPropagation(); setPending(null); onClose(); }
        }}>
        <div className="ax-editor-find-row">
          <button className="ax-editor-find-toggle" type="button" disabled={readOnly} aria-label={t("展开/收起替换", "Toggle Replace")} aria-expanded={expanded}
            onClick={() => setShowReplace(value => !value)}><ChevronRight size={13} /></button>
          <div className="ax-editor-search-field"><Search size={13} /><input ref={input} value={query} placeholder={t("在笔记中查找…", "Find in note…")} aria-label={t("查找内容", "Find Text")}
            onChange={event => { setQuery(event.target.value); setActive(0); setPending(null); }} onKeyDown={event => {
              if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              if (event.key === "Enter") { event.preventDefault(); move(event.shiftKey ? -1 : 1); }
            }} /><span className="ax-editor-find-count" aria-live="polite">{query && (matches.length
              ? t(`第 ${selected + 1} / ${matches.length} 项`, `${selected + 1} of ${matches.length}`)
              : t("0 项匹配", "0 matches"))}</span></div>
          <div className="ax-editor-find-step">
            <button type="button" disabled={!matches.length} aria-label={t("上一个匹配项", "Previous Match")} onClick={() => move(-1)}><ChevronUp size={12} /></button>
            <button type="button" disabled={!matches.length} aria-label={t("下一个匹配项", "Next Match")} onClick={() => move(1)}><ChevronDown size={12} /></button>
          </div>
          <button className="ax-editor-find-action ax-editor-find-done" type="button" onClick={onClose}>{t("完成", "Done")}</button>
        </div>
        <div className="ax-editor-collapse" data-open={expanded} inert={!expanded} aria-hidden={!expanded}>
          <div className="ax-editor-collapse-clip">
            <div className="ax-editor-find-row ax-editor-replace-row">
              <div className="ax-editor-search-field"><RefreshCw size={13} />
                <input value={replacement} aria-label={t("替换内容", "Replace With")} placeholder={t("替换为…", "Replace with…")}
                  onChange={event => { setReplacement(event.target.value); setPending(null); }} onKeyDown={event => {
                    if (event.key === "Enter" && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) { event.preventDefault(); replace(false); }
                  }} />
              </div>
              <button className="ax-editor-find-action" type="button" disabled={!matches.length} onClick={() => replace(false)}>{t("替换", "Replace")}</button>
              <button className="ax-editor-find-action" type="button" disabled={!matches.length} onClick={() => replace(true)}>{t("全部替换", "All")}</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>;
}