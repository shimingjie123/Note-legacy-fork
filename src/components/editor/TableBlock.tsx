import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Columns3, Rows3, Table2, Trash2 } from "lucide-react";
import { array, number, record, text } from "./model";
import type { JsonRecord, NoteReference } from "./types";
import { useLanguage } from "../common/useLanguage";
import { InlineMarkdown } from "./InlineMarkdown";

export function TableBlock({ data, readOnly, onChange, notes, onOpenNote }: {
  data: JsonRecord; readOnly: boolean; onChange: (data: JsonRecord, streaming?: boolean) => void;
  notes?: readonly NoteReference[]; onOpenNote?: (noteId: string, subId?: string) => void;
}) {
  const t = useLanguage();
  const root = useRef<HTMLDivElement>(null);
  const pendingCell = useRef<string | null>(null);
  const lastEmittedRowsRef = useRef<unknown>(null);
  const lastHeaderRowRef = useRef<unknown>(data.hasHeaderRow);
  // Cells are stored as inline Markdown. They are shown formatted (WPS / Feishu style)
  // and turn into a plain textarea only while that single cell is being edited.
  const [editingCell, setEditingCell] = useState<string | null>(null);
  useEffect(() => { if (readOnly) setEditingCell(null); }, [readOnly]);
  const resizeCells = useCallback(() => {
    const host = root.current;
    if (!host) return;
    const areas = Array.from(host.querySelectorAll<HTMLTextAreaElement>("textarea[data-cell]"));
    if (!areas.length) return;
    for (const area of areas) area.style.height = "auto";
    const heights = areas.map(area => area.scrollHeight);
    for (let i = 0; i < areas.length; i += 1) {
      if (heights[i] > 0) areas[i].style.height = heights[i] + "px";
    }
  }, []);
  useLayoutEffect(() => {
    if (data.rows !== lastEmittedRowsRef.current || lastHeaderRowRef.current !== data.hasHeaderRow) {
      lastHeaderRowRef.current = data.hasHeaderRow;
      resizeCells();
    }
    const cell = pendingCell.current;
    if (!cell) return;
    pendingCell.current = null;
    setEditingCell(cell);
  }, [data.rows, data.hasHeaderRow, resizeCells]);
  useEffect(() => {
    if (!editingCell) return;
    const area = root.current?.querySelector<HTMLTextAreaElement>(`textarea[data-cell="${editingCell}"]`);
    if (!area) return;
    if (document.activeElement !== area) {
      area.focus();
      const end = area.value.length;
      area.setSelectionRange(end, end);
    }
    resizeCells();
  }, [editingCell, resizeCells]);
  useEffect(() => {
    const host = root.current;
    if (!host) return;
    let lastWidth = host.clientWidth;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      const nextWidth = host.clientWidth;
      if (nextWidth > 0 && nextWidth !== lastWidth) {
        lastWidth = nextWidth;
        resizeCells();
      }
    });
    observer?.observe(host);
    const rootStyleObserver = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => {
      resizeCells();
    });
    rootStyleObserver?.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    return () => {
      observer?.disconnect();
      rootStyleObserver?.disconnect();
    };
  }, [resizeCells]);
  const rows = array(data.rows).map(row => array(row));
  const columns = Math.max(1, ...rows.map(row => row.length));
  const patchRows = (next: unknown[][], streaming = false) => {
    lastEmittedRowsRef.current = streaming ? next : null;
    onChange({ ...data, rows: next }, streaming);
  };
  const edit = (row: number, column: number, value: string) => {
    const next = rows.slice();
    next[row] = [...rows[row]];
    while (next[row].length < columns) next[row].push("");
    next[row][column] = value;
    patchRows(next, true);
  };
  const addRow = (column = 0) => {
    pendingCell.current = rows.length + ":" + column;
    patchRows([...rows, Array.from({ length: columns }, () => "")]);
  };
  const removeRow = (row: number) => {
    if (rows.length <= 1) return;
    pendingCell.current = Math.min(row, rows.length - 2) + ":0";
    patchRows(rows.filter((_cells, index) => index !== row));
  };
  const addColumn = () => {
    pendingCell.current = "0:" + columns;
    patchRows((rows.length ? rows : [[]]).map(row => [...row, ...Array<string>(columns + 1 - row.length).fill("")]));
  };
  const removeColumn = (column: number) => {
    if (columns <= 1) return;
    pendingCell.current = "0:" + Math.min(column, columns - 2);
    const widths = array(data.columnWidths);
    onChange({ ...data, rows: rows.map(row => row.filter((_cell, index) => index !== column)),
      ...(widths.length ? { columnWidths: widths.filter((_value, index) => index !== column) } : {}) });
  };
  const openCell = (key: string) => { if (!readOnly) setEditingCell(key); };
  return <div className="ax-editor-table-block" ref={root}>
    {!readOnly && <div className="ax-editor-block-tools">
      <button type="button" onClick={() => addRow()}><Rows3 size={13} />{t("添加行", "Add Row")}</button>
      <button type="button" onClick={addColumn}><Columns3 size={13} />{t("添加列", "Add Column")}</button>
      <button type="button" aria-pressed={data.hasHeaderRow === true}
        onClick={() => onChange({ ...data, hasHeaderRow: data.hasHeaderRow !== true })}><Table2 size={13} />{t("表头", "Header")}</button>
    </div>}
    <div className="ax-editor-table-scroll">
      <table>
        <colgroup>{Array.from({ length: columns }, (_, index) => {
          const width = number(array(data.columnWidths)[index]);
          return <col key={index} style={width > 0 ? { width: Math.max(60, width) } : undefined} />;
        })}</colgroup>
        <tbody>{rows.map((row, rowIndex) => <tr key={rowIndex} className={rowIndex === 0 && data.hasHeaderRow ? "is-header" : ""}>
          {Array.from({ length: columns }, (_, column) => {
            const key = rowIndex + ":" + column;
            const label = t("第" + (rowIndex + 1) + "行，第" + (column + 1) + "列", "Row " + (rowIndex + 1) + ", Column " + (column + 1));
            const editing = !readOnly && editingCell === key;
            return <td key={column} className={!readOnly && rowIndex === 0 && columns > 1 ? "ax-editor-cell-has-remove" : undefined}>
              {editing
                ? <textarea value={text(row[column])} readOnly={false} rows={1} autoFocus aria-label={label}
                    data-cell={key}
                    onBlur={() => { if (editingCell === key) setEditingCell(null); }}
                    onChange={event => edit(rowIndex, column, event.target.value)}
                    onInput={event => { event.currentTarget.style.height = "auto"; event.currentTarget.style.height = event.currentTarget.scrollHeight + "px"; }}
                    onKeyDown={event => {
                      const returnToNextRow = event.key === "Enter" && !event.altKey;
                      // WebKit may report isComposing=false for the Enter that accepts an IME candidate.
                      if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setEditingCell(null); return; }
                      if (!returnToNextRow && event.key !== "Tab") return;
                      const next = returnToNextRow ? (rowIndex + 1) * columns + column
                        : rowIndex * columns + column + (event.shiftKey ? -1 : 1);
                      event.preventDefault(); event.stopPropagation();
                      if (next >= rows.length * columns) {
                        if (returnToNextRow) addRow(next % columns);
                        else setEditingCell(null);
                      } else if (next < 0) setEditingCell(null);
                      else setEditingCell(Math.floor(next / columns) + ":" + next % columns);
                    }} />
                : <div className="ax-editor-table-cell" role="textbox" aria-readonly={readOnly ? "true" : undefined}
                    tabIndex={readOnly ? undefined : 0} data-cell={key} aria-label={label}
                    onClick={() => openCell(key)}
                    onKeyDown={event => {
                      if (readOnly || event.nativeEvent.isComposing) return;
                      if (event.key === "Enter" || event.key === "F2") { event.preventDefault(); openCell(key); }
                    }}>
                    <InlineMarkdown value={text(row[column])} notes={notes} onOpenNote={onOpenNote} />
                  </div>}
              {!readOnly && rowIndex === 0 && columns > 1 && <button type="button" className="ax-editor-cell-remove"
                aria-label={t("删除第" + (column + 1) + "列", "Delete Column " + (column + 1))} title={t("删除列", "Delete Column")} onClick={() => removeColumn(column)}><Trash2 size={10} /></button>}
            </td>;
          })}
          {!readOnly && <td className="ax-editor-row-tools"><button type="button" aria-label={t("删除第" + (rowIndex + 1) + "行", "Delete Row " + (rowIndex + 1))}
            disabled={rows.length <= 1} onClick={() => removeRow(rowIndex)}><Trash2 size={12} /></button></td>}
        </tr>)}</tbody>
      </table>
      {!rows.length && <button type="button" className="ax-editor-add-row" disabled={readOnly} onClick={() => addRow()}>{t("添加第一行", "Add First Row")}</button>}
    </div>
  </div>;
}

export function tableData(segmentData: JsonRecord): JsonRecord { return record(segmentData.data); }