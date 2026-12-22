//! The workbench is a view/rule layer on top of Note's own databases and pages:
//! bootstrapping creates ordinary workspace databases, todos keep living in the
//! native database, review pages are ordinary block pages, and points are
//! derived from events rather than stored.
use note_core::{NoteStore, Result};
use serde_json::{json, Value};

fn open() -> Result<NoteStore> {
    let mut store = NoteStore::open(":memory:")?;
    store.execute("workbench.bootstrap", json!({}))?;
    Ok(store)
}

fn date_of(value: &Value) -> String { value["today"].as_str().unwrap().to_owned() }

#[test]
fn bootstrap_is_idempotent_and_creates_native_databases() -> Result<()> {
    let mut store = open()?;
    let second = store.execute("workbench.bootstrap", json!({}))?;
    assert_eq!(second["createdCount"], 0);
    let overview = store.execute("workbench.overview", json!({}))?;
    assert_eq!(overview["ready"], true);
    let databases = store.execute("workspace.database.list", json!({}))?;
    let ids: Vec<String> = databases.as_array().unwrap().iter().filter_map(|db| db["id"].as_str().map(str::to_owned)).collect();
    for key in ["todos", "projects", "focus", "habits", "habitLogs"] {
        let id = overview["databases"][key].as_str().unwrap();
        assert!(ids.iter().any(|value| value == id), "missing database {key}");
    }
    let todos_db = overview["databases"]["todos"].as_str().unwrap().to_owned();
    let database = store.execute("workspace.database.get", json!({"id": todos_db}))?;
    let views: Vec<&str> = database["advancedConfig"]["viewTabs"].as_array().unwrap().iter().filter_map(|tab| tab["name"].as_str()).collect();
    assert!(views.contains(&"四象限"), "todo database ships a quadrant view: {views:?}");
    assert_eq!(database["advancedConfig"]["relations"][0]["targetDatabaseId"], overview["databases"]["projects"]);
    // The built-in databases hydrate and query like any other Note database.
    let queried = store.execute("workspace.query", json!({"databaseId": todos_db}))?;
    assert!(queried.is_object(), "native query returns a snapshot");
    let quadrant = store.execute("workspace.query", json!({
        "databaseId": todos_db,
        "tabId": database["advancedConfig"]["viewTabs"][1]["id"],
        "viewType": "board"
    }));
    assert!(quadrant.is_ok(), "quadrant tab queries cleanly: {quadrant:?}");
    Ok(())
}

#[test]
fn todos_projects_focus_and_review_feed_derived_points_and_proposals() -> Result<()> {
    let mut store = open()?;
    let today = date_of(&store.execute("workbench.overview", json!({}))?);

    let project = store.execute("workbench.project.create", json!({"title": "毕业设计", "targetDate": today}))?;
    let project_id = project["id"].as_str().unwrap().to_owned();

    let urgent_todo = store.execute("workbench.todo.create", json!({
        "title": "写开题报告", "plannedDate": today, "important": true, "urgent": true, "projectId": project_id
    }))?;
    let todo_id = urgent_todo["id"].as_str().unwrap().to_owned();
    assert_eq!(urgent_todo["quadrant"], 1);
    assert_eq!(urgent_todo["priority"], 3);
    assert_eq!(urgent_todo["projectId"], project_id);

    // The same row is visible through Note's native workspace API.
    let native = store.execute("workspace.item.list", json!({"databaseId": urgent_todo["databaseId"]}))?;
    assert!(native.as_array().unwrap().iter().any(|item| item["id"] == todo_id));

    let backlog = store.execute("workbench.todo.create", json!({"title": "整理文献", "plannedDate": today}))?;
    assert_eq!(backlog["quadrant"], 4);

    let toggled = store.execute("workbench.todo.toggle", json!({"id": todo_id}))?;
    assert_eq!(toggled["completed"], true);
    assert_eq!(toggled["completedDate"], today);

    let overview = store.execute("workbench.overview", json!({}))?;
    let project_view = &overview["projects"][0];
    assert_eq!(project_view["progress"]["total"], 1);
    assert_eq!(project_view["progress"]["done"], 1);
    assert_eq!(project_view["progress"]["percent"], 100);
    // 完成待办 +40, 项目推进 +20
    assert_eq!(overview["points"]["today"]["todo"], 40);
    assert_eq!(overview["points"]["today"]["project"], 20);
    assert_eq!(overview["points"]["today"]["total"], 60);

    store.execute("workbench.focus.record", json!({"itemId": todo_id, "minutes": 25}))?;
    store.execute("workbench.habit.create", json!({"title": "背单词"}))?;
    let overview = store.execute("workbench.overview", json!({}))?;
    let habit_id = overview["habits"][0]["id"].as_str().unwrap().to_owned();
    let checked = store.execute("workbench.habit.toggle", json!({"habitId": habit_id, "date": today}))?;
    assert_eq!(checked["checked"], true);

    let saved = store.execute("workbench.review.save", json!({
        "date": today,
        "reason": "上午效率高，下午被消息打断。",
        "adjust": "1. 把「整理文献」顺延到明天\n- 上午先写 2 小时再回消息"
    }))?;
    assert_eq!(saved["proposalsCreated"], 2);
    let page_id = saved["pageId"].as_str().unwrap().to_owned();
    let page = store.execute("pages.get", json!({"id": page_id}))?;
    assert!(page["plainText"].as_str().unwrap().contains("本期完成"));
    assert!(page["plainText"].as_str().unwrap().contains("写开题报告"));
    assert!(page["plainText"].as_str().unwrap().contains("整理文献"));

    let overview = store.execute("workbench.overview", json!({}))?;
    // +10 focus, +16 review
    assert_eq!(overview["points"]["today"]["focus"], 10);
    assert_eq!(overview["points"]["today"]["review"], 16);
    assert_eq!(overview["points"]["today"]["total"], 86);
    assert_eq!(overview["focus"]["todayMinutes"], 25);
    assert_eq!(overview["habits"][0]["doneSelected"], true);
    assert_eq!(overview["habits"][0]["streak"], 1);
    assert_eq!(overview["review"]["pageId"], page_id);
    assert_eq!(overview["proposals"].as_array().unwrap().len(), 2);

    // Saving again with the same adjustment text does not duplicate proposals.
    let again = store.execute("workbench.review.save", json!({
        "date": today, "reason": "补充：晚上状态不错。", "adjust": "- 把「整理文献」顺延到明天\n- 上午先写 2 小时再回消息"
    }))?;
    assert_eq!(again["proposalsCreated"], 0);
    assert_eq!(store.execute("workbench.overview", json!({}))?["proposals"].as_array().unwrap().len(), 2);

    // A reschedule proposal changes nothing until confirmed.
    let tomorrow = store.execute("workbench.overview", json!({"date": today}))?["today"].as_str().unwrap().to_owned();
    let _ = tomorrow;
    let backlog_id = backlog["id"].as_str().unwrap().to_owned();
    let reschedule = store.execute("workbench.proposal.create", json!({
        "type": "reschedule", "text": "顺延「整理文献」", "itemId": backlog_id, "targetDate": today, "sourceDate": today
    }))?;
    let proposal_id = reschedule["proposal"]["id"].as_str().unwrap().to_owned();
    let before = store.execute("workbench.overview", json!({}))?;
    let backlog_before = before["todos"].as_array().unwrap().iter().find(|todo| todo["id"] == backlog_id).unwrap().clone();
    assert_eq!(backlog_before["plannedDate"], today);
    store.execute("workbench.proposal.apply", json!({"id": proposal_id}))?;
    let after = store.execute("workbench.overview", json!({}))?;
    let backlog_after = after["todos"].as_array().unwrap().iter().find(|todo| todo["id"] == backlog_id).unwrap().clone();
    // Target date equals today in this fixture, so the stored plan date stays the same;
    // the proposal must have left the pending list.
    assert!(after["proposals"].as_array().unwrap().iter().all(|proposal| proposal["id"] != proposal_id.as_str()));
    assert_eq!(backlog_after["plannedDate"], today);
    assert_eq!(after["proposalsResolved"][0]["status"], "applied");
    Ok(())
}

#[test]
fn reschedule_proposal_moves_todo_only_after_confirmation() -> Result<()> {
    let mut store = open()?;
    let today = date_of(&store.execute("workbench.overview", json!({}))?);
    let todo = store.execute("workbench.todo.create", json!({"title": "清理收件箱", "plannedDate": "2026-01-05"}))?;
    let todo_id = todo["id"].as_str().unwrap().to_owned();
    let reschedule = store.execute("workbench.proposal.create", json!({
        "type": "reschedule", "text": "顺延「清理收件箱」", "itemId": todo_id, "targetDate": today
    }))?;
    let proposal_id = reschedule["proposal"]["id"].as_str().unwrap().to_owned();
    let pending = store.execute("workbench.overview", json!({}))?;
    let todo_before = pending["todos"].as_array().unwrap().iter().find(|row| row["id"] == todo_id).unwrap().clone();
    assert_eq!(todo_before["plannedDate"], "2026-01-05");
    store.execute("workbench.proposal.apply", json!({"id": proposal_id}))?;
    let applied = store.execute("workbench.overview", json!({}))?;
    let todo_after = applied["todos"].as_array().unwrap().iter().find(|row| row["id"] == todo_id).unwrap().clone();
    assert_eq!(todo_after["plannedDate"], today);
    Ok(())
}

#[test]
fn quadrant_updates_habits_toggle_and_knowledge_pages() -> Result<()> {
    let mut store = open()?;
    let today = date_of(&store.execute("workbench.overview", json!({}))?);
    let todo = store.execute("workbench.todo.create", json!({"title": "复习嵌入式", "plannedDate": today}))?;
    let todo_id = todo["id"].as_str().unwrap().to_owned();
    let updated = store.execute("workbench.todo.update", json!({"id": todo_id, "important": true, "urgent": false}))?;
    assert_eq!(updated["quadrant"], 2);
    assert_eq!(updated["priority"], 2);
    let moved = store.execute("workbench.todo.update", json!({"id": todo_id, "plannedDate": null}))?;
    assert!(moved["plannedDate"].is_null());
    let deleted = store.execute("workbench.todo.delete", json!({"id": todo_id}))?;
    assert_eq!(deleted["ok"], true);

    store.execute("workbench.habit.create", json!({"title": "喝八杯水"}))?;
    let overview = store.execute("workbench.overview", json!({}))?;
    let habit_id = overview["habits"][0]["id"].as_str().unwrap().to_owned();
    store.execute("workbench.habit.toggle", json!({"habitId": habit_id, "date": today}))?;
    let unchecked = store.execute("workbench.habit.toggle", json!({"habitId": habit_id, "date": today}))?;
    assert_eq!(unchecked["checked"], false);
    let overview = store.execute("workbench.overview", json!({}))?;
    assert_eq!(overview["habits"][0]["totalCheckins"], 0);

    let note = store.execute("workbench.knowledge.create", json!({"title": "STM32 时钟树", "domain": "嵌入式"}))?;
    let note_id = note["id"].as_str().unwrap().to_owned();
    let overview = store.execute("workbench.overview", json!({}))?;
    let entry = overview["knowledge"].as_array().unwrap().iter().find(|item| item["id"] == note_id.as_str()).unwrap().clone();
    assert_eq!(entry["domain"], "嵌入式");
    store.execute("workbench.knowledge.update", json!({"id": note_id, "domain": "硬件"}))?;
    let overview = store.execute("workbench.overview", json!({}))?;
    let entry = overview["knowledge"].as_array().unwrap().iter().find(|item| item["id"] == note_id.as_str()).unwrap().clone();
    assert_eq!(entry["domain"], "硬件");
    store.execute("workbench.knowledge.delete", json!({"id": note_id}))?;
    let overview = store.execute("workbench.overview", json!({}))?;
    assert!(overview["knowledge"].as_array().unwrap().iter().all(|item| item["id"] != note_id.as_str()));
    Ok(())
}

#[test]
fn overview_accepts_another_date_and_reports_unready_cleanly() -> Result<()> {
    let mut store = NoteStore::open(":memory:")?;
    let before = store.execute("workbench.overview", json!({}))?;
    assert_eq!(before["ready"], false);
    store.execute("workbench.bootstrap", json!({}))?;
    let overview = store.execute("workbench.overview", json!({"date": "2026-03-01"}))?;
    assert_eq!(overview["ready"], true);
    assert_eq!(overview["date"], "2026-03-01");
    assert_eq!(overview["isToday"], false);
    assert_eq!(overview["points"]["history"].as_array().unwrap().len(), 14);
    assert_eq!(overview["points"]["history"][13]["date"], "2026-03-01");
    Ok(())
}