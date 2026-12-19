//! Built-in template catalogue stays stable across opens and does not duplicate
//! legacy built-ins that used the same 12-character UUID suffix.
use note_core::{NoteStore, Result};
use serde_json::json;

#[test]
fn seeds_sixteen_unique_builtin_templates() -> Result<()> {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("notes.sqlite");
    {
        let mut store = NoteStore::open(&path)?;
        let listed = store.execute("template.list", json!({"language": "zhHans"}))?;
        let templates = listed.as_array().unwrap();
        assert_eq!(templates.len(), 16);
        assert!(templates.iter().all(|item| item["isBuiltIn"] == json!(true)));
        let names: Vec<_> = templates.iter().map(|item| item["name"].as_str().unwrap()).collect();
        for expected in ["会议纪要", "待办清单", "读书笔记", "学习计划", "需求文档", "OKR 目标管理", "旅行计划", "项目复盘"] {
            assert!(names.contains(&expected), "missing built-in template {expected}");
        }
        let ids: std::collections::HashSet<_> = templates.iter()
            .map(|item| item["id"].as_str().unwrap().to_owned()).collect();
        assert_eq!(ids.len(), 16);
        for id in &ids {
            assert_eq!(id.len(), 36, "built-in id must be a canonical UUID: {id}");
            assert!(id.ends_with(|c: char| c.is_ascii_digit()));
        }
    }
    {
        let mut store = NoteStore::open(&path)?;
        let listed = store.execute("template.list", json!({}))?;
        assert_eq!(listed.as_array().unwrap().len(), 16);
        let preview = store.execute("template.preview", json!({
            "id": "A0000000-0000-4000-8000-000000000013", "format": "text", "language": "zhHans"
        }))?;
        assert!(preview["content"].as_str().unwrap().contains("旅行计划"));
    }
    Ok(())
}