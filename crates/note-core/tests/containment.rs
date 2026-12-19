//! Derived containment between documents and the diagrams they embed.
use note_core::{NoteStore, Result};
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use uuid::Uuid;

fn new_id() -> String { Uuid::new_v4().to_string().to_uppercase() }

fn create_note(store: &mut NoteStore) -> Value {
    store.execute("note.create", json!({"text": "容器笔记"})).expect("note.create")
}

fn rich_segment(text: &str) -> Value {
    json!({"richText": {"id": new_id(), "paragraphs": [{
        "id": new_id(), "style": "body", "isChecked": false, "indentLevel": 0, "isCollapsed": false, "alignment": "leading",
        "runs": [{"id": new_id(), "text": text, "isBold": false, "isItalic": false, "isUnderline": false,
                  "isStrikethrough": false, "isInlineCode": false, "fontSizeDelta": 0}]
    }]}})
}

fn set_segments(store: &mut NoteStore, id: &str, segments: Vec<Value>) {
    let document = json!({"schemaVersion": 1, "segments": segments});
    store.execute("note.update", json!({"id": id, "document": document})).expect("note.update");
}

fn seed_mindmap(db: &Connection, id: &str, title: &str) {
    // Mind maps embedded from notes/pages are stored in topology_maps (map_kind='mindmap').
    db.execute(
        "INSERT INTO topology_maps(id,title,map_kind,created_at,updated_at) VALUES(?1,?2,'mindmap',1,1)",
        params![id, title],
    ).expect("insert topology map");
}

fn seed_legacy_mindmap(db: &Connection, id: &str, title: &str) {
    db.execute(
        "INSERT INTO mindmap_documents(id,title,root_node_id,nodes_json,created_at,updated_at) VALUES(?1,?2,?3,'[]',1,1)",
        params![id, title, new_id()],
    ).expect("insert legacy mindmap");
}

fn seed_diagram(db: &Connection, id: &str, title: &str, pad_kind: &str) {
    db.execute(
        "INSERT INTO drawio_diagrams(id,title,xml_content,pad_kind,created_at,updated_at) VALUES(?1,?2,'<mxfile/>',?3,1,1)",
        params![id, title, pad_kind],
    ).expect("insert diagram");
}

fn seed_page(db: &Connection, id: &str, title: &str, blocks: Value) {
    db.execute(
        "INSERT INTO block_pages(id,title,blocks_json,created_at,updated_at) VALUES(?1,?2,?3,1,1)",
        params![id, title, blocks.to_string()],
    ).expect("insert page");
}

#[test]
fn note_embeds_resolves_titles_subtypes_and_missing_entities() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let mut store = NoteStore::open(temp.path().join("embeds.sqlite"))?;
    let note = create_note(&mut store);
    let note_id = note["id"].as_str().unwrap().to_owned();
    let map_id = new_id();
    let flow_id = new_id();
    let board_id = new_id();
    let missing_id = new_id();
    let legacy_id = new_id();
    let db = Connection::open(store.path())?;
    seed_mindmap(&db, &map_id, "系统复习导图");
    seed_legacy_mindmap(&db, &legacy_id, "旧版导图");
    seed_diagram(&db, &flow_id, "部署流程", "drawio");
    seed_diagram(&db, &board_id, "架构画板", "artboard");
    drop(db);

    set_segments(&mut store, &note_id, vec![
        rich_segment("正文"),
        json!({"mindMap": {"id": new_id(), "mapId": map_id}}),
        json!({"drawioDiagram": {"id": new_id(), "diagramId": flow_id, "caption": "部署说明"}}),
        json!({"drawioDiagram": {"id": new_id(), "diagramId": board_id, "mode": "canvas"}}),
        json!({"mindMap": {"id": new_id(), "mapId": missing_id, "caption": "已删除的导图"}}),
        json!({"mindMap": {"id": new_id(), "mapId": legacy_id}}),
    ]);

    let result = store.execute("note.embeds", json!({"id": note_id}))?;
    let items = result["items"].as_array().unwrap();
    assert_eq!(items.len(), 5);
    assert_eq!((items[0]["kind"].as_str(), items[0]["subtype"].as_str()), (Some("mindMap"), Some("mindMap")));
    assert_eq!(items[0]["title"], "系统复习导图");
    assert_eq!(items[0]["exists"], true);
    assert_eq!((items[1]["subtype"].as_str(), items[1]["title"].as_str()), (Some("flowchart"), Some("部署流程")));
    assert_eq!((items[2]["subtype"].as_str(), items[2]["title"].as_str()), (Some("canvas"), Some("架构画板")));
    assert_eq!(items[3]["entityId"], missing_id);
    assert_eq!(items[3]["exists"], false);
    assert_eq!(items[3]["title"], "已删除的导图");
    assert_eq!((items[4]["title"].as_str(), items[4]["exists"].as_bool()), (Some("旧版导图"), Some(true)));
    Ok(())
}

#[test]
fn containment_graph_joins_notes_pages_and_embedded_entities() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let mut store = NoteStore::open(temp.path().join("containment.sqlite"))?;
    let map_id = new_id();
    let flow_id = new_id();
    let board_id = new_id();
    let note = create_note(&mut store); let note_id = note["id"].as_str().unwrap().to_owned();
    let locked = create_note(&mut store); let locked_id = locked["id"].as_str().unwrap().to_owned();
    let deleted = create_note(&mut store); let deleted_id = deleted["id"].as_str().unwrap().to_owned();
    let page_id = new_id();
    let db = Connection::open(store.path())?;
    seed_mindmap(&db, &map_id, "共享导图");
    seed_diagram(&db, &flow_id, "发布流程", "drawio");
    seed_diagram(&db, &board_id, "配色画板", "artboard");
    seed_page(&db, &page_id, "项目总览", json!([
        {"id": new_id(), "type": "paragraph", "text": "介绍"},
        {"id": new_id(), "type": "columnList", "children": [
            {"id": new_id(), "type": "column", "children": [
                {"id": new_id(), "type": "mindMapEmbed", "embeddedEntityId": map_id, "caption": "导图"},
            ]},
            {"id": new_id(), "type": "column", "children": [
                {"id": new_id(), "type": "canvasEmbed", "embeddedEntityId": board_id},
            ]},
        ]},
    ]));
    drop(db);

    set_segments(&mut store, &note_id, vec![
        rich_segment("文档一"),
        json!({"mindMap": {"id": new_id(), "mapId": map_id}}),
        json!({"drawioDiagram": {"id": new_id(), "diagramId": flow_id}}),
        json!({"mindMap": {"id": new_id(), "mapId": map_id}}),
    ]);
    set_segments(&mut store, &locked_id, vec![json!({"mindMap": {"id": new_id(), "mapId": map_id}})]);
    set_segments(&mut store, &deleted_id, vec![json!({"drawioDiagram": {"id": new_id(), "diagramId": flow_id}})]);
    // Locked and trashed notes hold the same embed but must never surface.
    let db = Connection::open(store.path())?;
    db.execute("UPDATE notes SET is_locked=1 WHERE id=?1", [&locked_id])?;
    db.execute("UPDATE notes SET is_deleted=1 WHERE id=?1", [&deleted_id])?;
    drop(db);

    let graph = store.execute("graph.containment", json!({}))?;
    let containers = graph["containers"].as_array().unwrap();
    let entities = graph["entities"].as_array().unwrap();
    let edges = graph["edges"].as_array().unwrap();
    assert_eq!(containers.len(), 2, "only the live note and the block page contain embeds");
    assert!(containers.iter().any(|item| item["kind"] == "note" && item["entityId"] == note_id));
    assert!(containers.iter().any(|item| item["kind"] == "blockPage" && item["entityId"] == page_id && item["title"] == "项目总览"));
    assert_eq!(entities.len(), 3);
    assert_eq!(edges.len(), 4, "duplicate embed of the same map collapses to one edge");
    let canvas = entities.iter().find(|item| item["entityId"] == board_id).unwrap();
    assert_eq!((canvas["kind"].as_str(), canvas["subtype"].as_str()), (Some("drawioDiagram"), Some("canvas")));
    let flow = entities.iter().find(|item| item["entityId"] == flow_id).unwrap();
    assert_eq!((flow["subtype"].as_str(), flow["title"].as_str()), (Some("flowchart"), Some("发布流程")));
    assert!(edges.iter().all(|edge| edge["relation"] == "contains"));

    // Locking or trashing the note removes it from the containment graph.
    let db = Connection::open(store.path())?;
    db.execute("UPDATE notes SET is_deleted=1 WHERE id=?1", [&note_id])?;
    drop(db);
    let graph = store.execute("graph.containment", json!({}))?;
    assert_eq!(graph["containers"].as_array().unwrap().len(), 1);
    assert_eq!(graph["edges"].as_array().unwrap().len(), 2);
    Ok(())
}