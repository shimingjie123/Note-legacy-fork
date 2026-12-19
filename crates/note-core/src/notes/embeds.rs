//! Document containment: which notes and block pages embed mind maps,
//! flowcharts and artboards.
//!
//! The relation is derived on read from the stored documents instead of being
//! copied into a link table, so it can never drift from the content after
//! import, restore, undo or a crash between two writes. Only unlocked, live
//! documents are scanned; a locked note's body is never decrypted here.

use crate::util::required_str;
use crate::{Error, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};

pub(crate) const NOTE_CONTAINER_PREFIX: &str = "note:";
pub(crate) const PAGE_CONTAINER_PREFIX: &str = "page:";

/// One embedded entity reference found in a document.
struct EmbedRef {
    entity_kind: &'static str,
    entity_id: String,
    mode: Option<String>,
    caption: Option<String>,
}

fn non_empty<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value.get(key).and_then(Value::as_str).map(str::trim).filter(|text| !text.is_empty())
}

fn push_unique(out: &mut Vec<EmbedRef>, seen: &mut HashSet<(&'static str, String)>, item: EmbedRef) {
    if seen.insert((item.entity_kind, item.entity_id.clone())) {
        out.push(item);
    }
}

/// Embedded mind maps and draw.io diagrams in a rich-text note document.
/// Segment shape follows the Swift enum encoding: `{"mindMap": {"mapId": …}}`
/// and `{"drawioDiagram": {"diagramId": …, "mode": "canvas"}}`.
fn embeds_from_document(document: &Value) -> Vec<EmbedRef> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    collect_document_embeds(document, &mut out, &mut seen);
    out
}

fn collect_document_embeds(value: &Value, out: &mut Vec<EmbedRef>, seen: &mut HashSet<(&'static str, String)>) {
    let Some(segments) = value.get("segments").and_then(Value::as_array) else { return; };
    for segment in segments {
        if let Some(map) = segment.get("mindMap") {
            if let Some(id) = non_empty(map, "mapId") {
                push_unique(out, seen, EmbedRef {
                    entity_kind: "mindMap", entity_id: id.to_owned(), mode: None,
                    caption: non_empty(map, "caption").map(str::to_owned),
                });
            }
        }
        if let Some(diagram) = segment.get("drawioDiagram") {
            if let Some(id) = non_empty(diagram, "diagramId") {
                push_unique(out, seen, EmbedRef {
                    entity_kind: "drawioDiagram", entity_id: id.to_owned(),
                    mode: non_empty(diagram, "mode").map(str::to_owned),
                    caption: non_empty(diagram, "caption").map(str::to_owned),
                });
            }
        }
    }
}

/// Embedded diagrams in a block page. Embed blocks are `mindMapEmbed`,
/// `flowchartEmbed` and `canvasEmbed`; they can sit inside columns, toggles or
/// any other container block, so walk the whole tree.
fn embeds_from_blocks(blocks: &Value) -> Vec<EmbedRef> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    collect_block_embeds(blocks, &mut out, &mut seen);
    out
}

fn collect_block_embeds(value: &Value, out: &mut Vec<EmbedRef>, seen: &mut HashSet<(&'static str, String)>) {
    match value {
        Value::Array(items) => for item in items { collect_block_embeds(item, out, seen); },
        Value::Object(map) => {
            if let Some(kind) = map.get("type").and_then(Value::as_str) {
                let entity_kind = match kind {
                    "mindMapEmbed" => Some("mindMap"),
                    "flowchartEmbed" | "canvasEmbed" => Some("drawioDiagram"),
                    _ => None,
                };
                if let Some(entity_kind) = entity_kind {
                    if let Some(id) = non_empty(value, "embeddedEntityId") {
                        push_unique(out, seen, EmbedRef {
                            entity_kind, entity_id: id.to_owned(),
                            mode: (kind == "canvasEmbed").then(|| "canvas".to_owned()),
                            caption: non_empty(value, "caption").map(str::to_owned),
                        });
                    }
                }
            }
            for child in map.values() {
                if child.is_array() || child.is_object() { collect_block_embeds(child, out, seen); }
            }
        }
        _ => {}
    }
}

fn lookup_mindmap(conn: &Connection, id: &str) -> Result<Option<(String, String)>> {
    // Notes and pages embed mind maps through `topology.create`, so live embeds
    // resolve against `topology_maps`; `mindmap_documents` is the legacy table.
    let live = conn.query_row(
        "SELECT title FROM topology_maps WHERE id=?1", params![id],
        |row| row.get::<_, String>(0),
    ).optional()?;
    if let Some(title) = live {
        return Ok(Some((title, "mindMap".to_owned())));
    }
    let legacy = conn.query_row(
        "SELECT title FROM mindmap_documents WHERE id=?1", params![id],
        |row| row.get::<_, String>(0),
    ).optional()?;
    Ok(legacy.map(|title| (title, "mindMap".to_owned())))
}

fn lookup_diagram(conn: &Connection, id: &str) -> Result<Option<(String, String)>> {
    let found = conn.query_row(
        "SELECT title,pad_kind FROM drawio_diagrams WHERE id=?1", params![id],
        |row| Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?.unwrap_or_else(|| "drawio".to_owned()))),
    ).optional()?;
    Ok(found.map(|(title, pad_kind)| (title, if pad_kind == "artboard" { "canvas".to_owned() } else { "flowchart".to_owned() })))
}

/// Resolve a stored reference to `(title, subtype)`; `None` means the entity
/// no longer exists.
fn resolve_entity(conn: &Connection, embed: &EmbedRef) -> Result<Option<(String, String)>> {
    if embed.entity_kind == "mindMap" {
        return lookup_mindmap(conn, &embed.entity_id);
    }
    let found = lookup_diagram(conn, &embed.entity_id)?;
    Ok(found.map(|(title, subtype)| {
        // A legacy diagram embedded in canvas mode still reads as an artboard.
        let subtype = if subtype == "flowchart" && embed.mode.as_deref() == Some("canvas") { "canvas".to_owned() } else { subtype };
        (title, subtype)
    }))
}

fn default_title(subtype: &str, caption: Option<&str>) -> String {
    if let Some(caption) = caption {
        if !caption.is_empty() { return caption.to_owned(); }
    }
    match subtype {
        "mindMap" => "未命名思维导图".to_owned(),
        "canvas" => "未命名画板".to_owned(),
        _ => "未命名流程图".to_owned(),
    }
}

fn resolved_items(conn: &Connection, embeds: &[EmbedRef]) -> Result<Vec<Value>> {
    let mut items = Vec::with_capacity(embeds.len());
    for embed in embeds {
        let resolved = resolve_entity(conn, embed)?;
        let exists = resolved.is_some();
        let subtype = resolved.as_ref().map(|(_, subtype)| subtype.clone())
            .unwrap_or_else(|| if embed.mode.as_deref() == Some("canvas") { "canvas".to_owned() } else if embed.entity_kind == "mindMap" { "mindMap".to_owned() } else { "flowchart".to_owned() });
        let title = resolved.map(|(title, _)| title).filter(|title| !title.trim().is_empty())
            .unwrap_or_else(|| default_title(&subtype, embed.caption.as_deref()));
        items.push(json!({
            "kind": embed.entity_kind,
            "subtype": subtype,
            "entityId": embed.entity_id,
            "title": title,
            "exists": exists,
        }));
    }
    Ok(items)
}

/// `note.embeds`: the diagrams a single rich-text note embeds, resolved to titles.
pub(crate) fn note_embeds(conn: &Connection, payload: &Value) -> Result<Value> {
    let id = required_str(payload, "id")?;
    let row: Option<(bool, Option<Vec<u8>>)> = conn.query_row(
        "SELECT is_locked,document_json FROM notes WHERE id=?1", params![id],
        |row| Ok((row.get(0)?, super::blob_column(row, 1)?)),
    ).optional()?;
    let Some((locked, bytes)) = row else {
        return Err(Error::Message(format!("Note not found: {id}")));
    };
    if locked || row_is_missing(&bytes) {
        return Ok(json!({"noteId": id, "items": []}));
    }
    let document: Value = bytes.as_deref().and_then(|raw| serde_json::from_slice(raw).ok()).unwrap_or(Value::Null);
    let embeds = embeds_from_document(&document);
    Ok(json!({"noteId": id, "items": resolved_items(conn, &embeds)?}))
}

fn row_is_missing(bytes: &Option<Vec<u8>>) -> bool {
    bytes.as_ref().is_none_or(|raw| raw.is_empty())
}

struct Collector<'a> {
    conn: &'a Connection,
    entities: BTreeMap<String, Value>,
    edges: Vec<Value>,
    seen_edges: HashSet<String>,
}

impl Collector<'_> {
    fn connect(&mut self, container_node: &str, embeds: &[EmbedRef]) -> Result<()> {
        for embed in embeds {
            let Some((title, subtype)) = resolve_entity(self.conn, embed)? else { continue; };
            let node_id = format!("entity:{}:{}", embed.entity_kind, embed.entity_id);
            self.entities.entry(node_id.clone()).or_insert_with(|| json!({
                "id": node_id,
                "kind": embed.entity_kind,
                "subtype": subtype,
                "entityId": embed.entity_id,
                "title": if title.trim().is_empty() { default_title(&subtype, embed.caption.as_deref()) } else { title },
            }));
            let edge_id = format!("{container_node}->{node_id}");
            if self.seen_edges.insert(edge_id.clone()) {
                self.edges.push(json!({
                    "id": edge_id, "source": container_node, "target": node_id, "relation": "contains",
                }));
            }
        }
        Ok(())
    }
}

/// `graph.containment`: every live document that embeds a mind map, flowchart
/// or artboard, with the embedded entities and `contains` edges between them.
pub(crate) fn containment_graph(conn: &Connection) -> Result<Value> {
    let mut collector = Collector { conn, entities: BTreeMap::new(), edges: Vec::new(), seen_edges: HashSet::new() };
    let mut containers = Vec::new();

    // Candidates are narrowed in SQL so large workspaces only parse documents
    // that actually mention an embed segment.
    let mut notes = conn.prepare(
        "SELECT id,title,updated_at,document_json FROM notes
          WHERE is_deleted=0 AND is_locked=0 AND document_json IS NOT NULL
            AND (instr(CAST(document_json AS TEXT),'\"mindMap\"')>0 OR instr(CAST(document_json AS TEXT),'\"drawioDiagram\"')>0)
          ORDER BY updated_at DESC, id ASC",
    )?;
    let mut note_rows = notes.query([])?;
    while let Some(row) = note_rows.next()? {
        let id: String = row.get(0)?;
        let title: String = row.get(1)?;
        let updated_at: f64 = row.get(2)?;
        let raw = super::blob_column(row, 3)?;
        let document: Value = raw.as_deref().and_then(|bytes| serde_json::from_slice(bytes).ok()).unwrap_or(Value::Null);
        let embeds = embeds_from_document(&document);
        if embeds.is_empty() { continue; }
        let node_id = format!("{NOTE_CONTAINER_PREFIX}{id}");
        collector.connect(&node_id, &embeds)?;
        containers.push(json!({
            "id": node_id, "kind": "note", "entityId": id,
            "title": if title.trim().is_empty() { "无标题笔记" } else { title.as_str() }, "updatedAt": updated_at,
        }));
    }

    let mut pages = conn.prepare(
        "SELECT id,title,updated_at,blocks_json FROM block_pages
          WHERE is_deleted=0 AND is_template=0 AND blocks_json LIKE '%embeddedEntityId%'
            AND IFNULL(CASE WHEN json_valid(properties_json) THEN json_extract(properties_json,'$._syncedSource') END,'')!='true'
          ORDER BY updated_at DESC, id ASC",
    )?;
    let mut page_rows = pages.query([])?;
    while let Some(row) = page_rows.next()? {
        let id: String = row.get(0)?;
        let title: String = row.get(1)?;
        let updated_at: f64 = row.get(2)?;
        let blocks_json: String = row.get(3)?;
        let blocks: Value = serde_json::from_str(&blocks_json).unwrap_or(Value::Null);
        let embeds = embeds_from_blocks(&blocks);
        if embeds.is_empty() { continue; }
        let node_id = format!("{PAGE_CONTAINER_PREFIX}{id}");
        collector.connect(&node_id, &embeds)?;
        containers.push(json!({
            "id": node_id, "kind": "blockPage", "entityId": id,
            "title": if title.trim().is_empty() { "无标题页面" } else { title.as_str() }, "updatedAt": updated_at,
        }));
    }

    if containers.is_empty() {
        return Ok(json!({"containers": [], "entities": [], "edges": []}));
    }
    let entities: Vec<Value> = collector.entities.into_values().collect();
    Ok(json!({"containers": containers, "entities": entities, "edges": collector.edges}))
}