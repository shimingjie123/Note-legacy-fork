//! Personal workbench layered on Note's existing workspace databases, pages and relations.
//!
//! Nothing here is a parallel data store:
//! - 待办 / 项目 / 专注记录 / 习惯 / 习惯打卡 are ordinary `workspace_databases` rows, so they show up
//!   and stay editable in Note's native six-view database workspace;
//! - 复盘 and 知识条目 are ordinary `block_pages`;
//! - 积分 is derived from those events on read and never stored as a manual ledger;
//! - 待确认提案 lives in the metadata table as a small JSON list and only touches a todo after the
//!   user confirms it.

use crate::workspace::{self, store, views};
use crate::{pages, settings, util, Error, Result};
use chrono::{Datelike, Days, Local, NaiveDate, TimeZone};
use rusqlite::Connection;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};

const PROPOSALS_KEY: &str = "workbench.proposals.v1";
const PROPOSAL_LIMIT: usize = 400;
const TODO_POINTS: i64 = 40;
const PROJECT_POINTS: i64 = 20;
const REVIEW_POINTS: i64 = 16;
const FOCUS_POINTS: i64 = 10;
const HISTORY_DAYS: i64 = 14;
const LEVEL_STEP: i64 = 300;
const HABIT_PALETTE: [&str; 8] = ["#23A55A", "#3370FF", "#F0871F", "#7C5CFC", "#E5568A", "#0B9BB5", "#E29A0B", "#EA580C"];
const PROJECT_PALETTE: [&str; 8] = ["#7C5CFC", "#3370FF", "#0B9BB5", "#23A55A", "#F0871F", "#E5568A", "#E29A0B", "#5B6B7F"];

// ── Stable ids ──────────────────────────────────────────────────────────────

fn id(key: &str) -> String {
    views::stable_id(&format!("workbench:{key}"))
}

fn todos_db() -> String { id("database:todos") }
fn projects_db() -> String { id("database:projects") }
fn focus_db() -> String { id("database:focus") }
fn habits_db() -> String { id("database:habits") }
fn habit_logs_db() -> String { id("database:habit-logs") }

fn col_todo() -> String { id("todos:column:todo") }
fn col_doing() -> String { id("todos:column:doing") }
fn col_done() -> String { id("todos:column:done") }
fn p_planned() -> String { id("todos:prop:planned") }
fn p_important() -> String { id("todos:prop:important") }
fn p_urgent() -> String { id("todos:prop:urgent") }
fn rel_project() -> String { id("todos:relation:project") }

fn col_project() -> String { id("projects:column:project") }
fn p_project_status() -> String { id("projects:prop:status") }
fn opt_status_active() -> String { id("projects:option:active") }
fn opt_status_paused() -> String { id("projects:option:paused") }
fn opt_status_done() -> String { id("projects:option:done") }
fn p_project_start() -> String { id("projects:prop:start") }
fn p_project_target() -> String { id("projects:prop:target") }

fn col_focus() -> String { id("focus:column:log") }
fn p_focus_item() -> String { id("focus:prop:item") }
fn p_focus_minutes() -> String { id("focus:prop:minutes") }
fn p_focus_started() -> String { id("focus:prop:started") }
fn p_focus_ended() -> String { id("focus:prop:ended") }

fn col_habit() -> String { id("habits:column:habit") }
fn col_habit_log() -> String { id("habit-logs:column:done") }
fn p_log_habit() -> String { id("habit-logs:prop:habit") }
fn p_log_date() -> String { id("habit-logs:prop:date") }

// ── Dispatch ────────────────────────────────────────────────────────────────

pub(crate) fn execute(conn: &Connection, operation: &str, payload: &Value) -> Result<Value> {
    match operation {
        "workbench.bootstrap" => bootstrap(conn),
        "workbench.overview" => overview(conn, payload),
        "workbench.todo.create" => todo_create(conn, payload),
        "workbench.todo.update" => todo_update(conn, payload),
        "workbench.todo.toggle" => todo_toggle(conn, payload),
        "workbench.todo.delete" => todo_delete(conn, payload),
        "workbench.project.create" => project_create(conn, payload),
        "workbench.project.update" => project_update(conn, payload),
        "workbench.project.delete" => project_delete(conn, payload),
        "workbench.focus.record" => focus_record(conn, payload),
        "workbench.habit.create" => habit_create(conn, payload),
        "workbench.habit.delete" => habit_delete(conn, payload),
        "workbench.habit.toggle" => habit_toggle(conn, payload),
        "workbench.review.save" => review_save(conn, payload),
        "workbench.proposal.create" => proposal_create_op(conn, payload),
        "workbench.proposal.apply" => proposal_apply(conn, payload),
        "workbench.proposal.dismiss" => proposal_dismiss(conn, payload),
        "workbench.knowledge.create" => knowledge_create(conn, payload),
        "workbench.knowledge.update" => knowledge_update(conn, payload),
        "workbench.knowledge.delete" => knowledge_delete(conn, payload),
        _ => Err(Error::Message(format!("Unsupported workbench operation: {operation}"))),
    }
}

// ── Dates ───────────────────────────────────────────────────────────────────

fn day_str(day: NaiveDate) -> String { day.format("%Y-%m-%d").to_string() }

fn parse_day(raw: &str) -> Result<NaiveDate> {
    NaiveDate::parse_from_str(raw.trim(), "%Y-%m-%d").map_err(|_| Error::Message(format!("Invalid date (expected YYYY-MM-DD): {raw}")))
}

fn day_start(day: NaiveDate) -> f64 {
    let naive = day.and_hms_opt(0, 0, 0).unwrap_or_default();
    Local.from_local_datetime(&naive).earliest()
        .map(|value| value.timestamp() as f64)
        .unwrap_or_else(|| naive.and_utc().timestamp() as f64)
}

fn ts_day(ts: f64) -> Option<NaiveDate> {
    crate::formula::local_datetime(ts).map(|value| value.date_naive())
}

fn next_day(day: NaiveDate) -> NaiveDate { day.checked_add_days(Days::new(1)).unwrap_or(day) }
fn prev_day(day: NaiveDate) -> NaiveDate { day.checked_sub_days(Days::new(1)).unwrap_or(day) }

fn week_start(day: NaiveDate) -> NaiveDate {
    day.checked_sub_days(Days::new(u64::from(day.weekday().num_days_from_monday()))).unwrap_or(day)
}

fn subtract_days(day: NaiveDate, amount: i64) -> NaiveDate {
    if amount <= 0 { day } else { day.checked_sub_days(Days::new(amount as u64)).unwrap_or(day) }
}

// ── Property helpers ────────────────────────────────────────────────────────

fn pv_date(item: &Value, prop: &str) -> Option<f64> {
    item.pointer(&format!("/propertyValues/{prop}/date/_0")).and_then(Value::as_f64)
}

fn pv_checkbox(item: &Value, prop: &str) -> bool {
    item.pointer(&format!("/propertyValues/{prop}/checkbox/_0")).and_then(Value::as_bool).unwrap_or(false)
}

fn pv_number(item: &Value, prop: &str) -> Option<f64> {
    item.pointer(&format!("/propertyValues/{prop}/number/_0")).and_then(Value::as_f64)
}

fn pv_text(item: &Value, prop: &str) -> Option<String> {
    item.pointer(&format!("/propertyValues/{prop}/text/_0")).and_then(Value::as_str).map(str::to_owned)
}

fn pv_select(item: &Value, prop: &str) -> Option<String> {
    item.pointer(&format!("/propertyValues/{prop}/select/_0")).and_then(Value::as_str).map(str::to_owned)
}

fn quadrant_priority(important: bool, urgent: bool) -> i64 {
    match (important, urgent) {
        (true, true) => 3,
        (true, false) => 2,
        (false, true) => 1,
        (false, false) => 0,
    }
}

fn quadrant(important: bool, urgent: bool) -> i64 {
    match (important, urgent) {
        (true, true) => 1,
        (true, false) => 2,
        (false, true) => 3,
        (false, false) => 4,
    }
}

fn normalize_project_status(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "paused" | "pause" | "暂停" => "paused",
        "done" | "completed" | "已完成" => "done",
        _ => "active",
    }
}

fn status_option_id(status: &str) -> String {
    match status {
        "paused" => opt_status_paused(),
        "done" => opt_status_done(),
        _ => opt_status_active(),
    }
}

// ── Bootstrap ───────────────────────────────────────────────────────────────

fn db_exists(conn: &Connection, database_id: &str) -> Result<bool> {
    Ok(conn.query_row("SELECT EXISTS(SELECT 1 FROM workspace_databases WHERE id=?1)", [database_id], |row| row.get(0))?)
}

fn empty_filter() -> Value {
    json!({"id": id("view:filter"), "conjunction": "and", "rules": [], "subgroups": []})
}

fn none_group() -> Value {
    json!({"field": "none", "ascending": true, "hideEmptyGroups": false, "collapsedGroupKeys": []})
}

fn tab(view_id: String, name: &str, view_type: &str, group_by: Value) -> Value {
    json!({
        "id": view_id, "name": name, "viewType": view_type,
        "filterGroup": empty_filter(), "sortRules": [], "groupBy": group_by,
        "columnSummaries": {}, "timelineScale": "month", "hiddenPropertyKeys": [], "columnWidths": {}
    })
}

fn base_config(active: &Value, view_type: &str, tabs: Vec<Value>) -> Value {
    json!({
        "activeViewTabId": active["id"], "activeViewType": view_type, "viewTabs": tabs,
        "filterGroup": empty_filter(), "sortRules": [],
        "groupBy": {"field": "none", "ascending": true, "hideEmptyGroups": false, "collapsedGroupKeys": []},
        "columnSummaries": {}, "formulas": [], "relations": [], "rollups": [], "itemRelationsByKey": {},
        "timelineScale": "month", "timelineSpansByKey": {}, "dependencies": [], "templates": [],
        "columnWidths": {}, "wrapTableCells": false
    })
}

fn column(column_id: String, name: &str, color: &str, order: i64, default: bool, completed: bool) -> Value {
    json!({
        "id": column_id, "name": name, "colorHex": color, "sortOrder": order,
        "isCompletedStage": completed, "isDefaultNewItemStage": default, "wipLimit": null
    })
}

fn property(prop_id: String, name: &str, kind: &str, options: Value) -> Value {
    json!({"id": prop_id, "name": name, "type": kind, "options": options, "isVisibleInTable": true, "isVisibleInCard": true})
}

fn legacy_views(prefix: &str) -> Value {
    let mut views = Vec::new();
    for (key, name, kind) in [("board", "看板", "board"), ("table", "表格", "table"), ("list", "列表", "list"), ("calendar", "日历", "calendar")] {
        views.push(json!({"id": id(&format!("{prefix}:legacy:{key}")), "name": name, "type": kind, "sortAscending": true, "showCompleted": true}));
    }
    Value::Array(views)
}

fn todos_definition() -> Value {
    let status_view = tab(id("todos:view:board"), "看板", "board", none_group());
    let quadrant_view = tab(id("todos:view:quadrant"), "四象限", "board",
        json!({"field": "priority", "ascending": false, "hideEmptyGroups": false, "collapsedGroupKeys": []}));
    let table_view = tab(id("todos:view:table"), "表格", "table", none_group());
    let calendar_view = tab(id("todos:view:calendar"), "日历", "calendar", none_group());
    let list_view = tab(id("todos:view:list"), "列表", "list", none_group());
    let mut config = base_config(&status_view, "board", vec![status_view.clone(), quadrant_view, table_view, calendar_view, list_view]);
    config["relations"] = json!([{
        "id": rel_project(), "name": "项目", "targetDatabaseId": projects_db(),
        "allowMultiple": false, "isBidirectional": false, "reversePropertyName": null,
        "isVisibleInTable": true, "isVisibleInCard": true
    }]);
    config["columnSummaries"] = json!({"builtin:title": "count", "builtin:isCompleted": "checked_percent"});
    json!({
        "id": todos_db(), "title": "待办", "icon": "checklist", "colorHex": "#3370FF",
        "columns": [
            column(col_todo(), "待办", "#3370FF", 0, true, false),
            column(col_doing(), "进行中", "#F0871F", 1, false, false),
            column(col_done(), "已完成", "#23A55A", 2, false, true)
        ],
        "properties": [
            property(p_planned(), "计划日期", "date", json!([])),
            property(p_important(), "重要", "checkbox", json!([])),
            property(p_urgent(), "紧急", "checkbox", json!([]))
        ],
        "views": legacy_views("todos"), "defaultView": "board", "advancedConfig": config
    })
}

fn projects_definition() -> Value {
    let table_view = tab(id("projects:view:table"), "全部项目", "table", none_group());
    let board_group = format!("prop:{}", p_project_status());
    let board_view = tab(id("projects:view:board"), "看板", "board", json!({"field": board_group, "ascending": true, "hideEmptyGroups": false, "collapsedGroupKeys": []}));
    let list_view = tab(id("projects:view:list"), "列表", "list", none_group());
    let config = base_config(&table_view, "table", vec![table_view.clone(), board_view, list_view]);
    json!({
        "id": projects_db(), "title": "项目", "icon": "folder", "colorHex": "#7C5CFC",
        "columns": [column(col_project(), "项目", "#7C5CFC", 0, true, false)],
        "properties": [
            property(p_project_status(), "状态", "select", json!([
                {"id": opt_status_active(), "label": "进行中", "colorHex": "#3370FF"},
                {"id": opt_status_paused(), "label": "暂停", "colorHex": "#F0871F"},
                {"id": opt_status_done(), "label": "已完成", "colorHex": "#23A55A"}
            ])),
            property(p_project_start(), "开始日期", "date", json!([])),
            property(p_project_target(), "目标日期", "date", json!([]))
        ],
        "views": legacy_views("projects"), "defaultView": "table", "advancedConfig": config
    })
}

fn focus_definition() -> Value {
    let table_view = tab(id("focus:view:table"), "全部记录", "table", none_group());
    let list_view = tab(id("focus:view:list"), "记录列表", "list", none_group());
    let config = base_config(&list_view, "list", vec![list_view.clone(), table_view]);
    json!({
        "id": focus_db(), "title": "专注记录", "icon": "timer", "colorHex": "#0B9BB5",
        "columns": [column(col_focus(), "专注记录", "#0B9BB5", 0, true, false)],
        "properties": [
            property(p_focus_item(), "关联待办", "text", json!([])),
            property(p_focus_minutes(), "分钟", "number", json!([])),
            property(p_focus_started(), "开始时间", "date", json!([])),
            property(p_focus_ended(), "结束时间", "date", json!([]))
        ],
        "views": legacy_views("focus"), "defaultView": "list", "advancedConfig": config
    })
}

fn habits_definition() -> Value {
    let table_view = tab(id("habits:view:table"), "全部习惯", "table", none_group());
    let list_view = tab(id("habits:view:list"), "习惯清单", "list", none_group());
    let config = base_config(&list_view, "list", vec![list_view.clone(), table_view]);
    json!({
        "id": habits_db(), "title": "习惯", "icon": "repeat", "colorHex": "#23A55A",
        "columns": [column(col_habit(), "习惯", "#23A55A", 0, true, false)],
        "properties": [property(id("habits:prop:note"), "说明", "text", json!([]))],
        "views": legacy_views("habits"), "defaultView": "list", "advancedConfig": config
    })
}

fn habit_logs_definition() -> Value {
    let table_view = tab(id("habit-logs:view:table"), "打卡记录", "table", none_group());
    let calendar_view = tab(id("habit-logs:view:calendar"), "打卡日历", "calendar", none_group());
    let config = base_config(&table_view, "table", vec![table_view.clone(), calendar_view]);
    json!({
        "id": habit_logs_db(), "title": "习惯打卡", "icon": "checkmark.circle", "colorHex": "#E29A0B",
        "columns": [column(col_habit_log(), "打卡记录", "#E29A0B", 0, true, false)],
        "properties": [
            property(p_log_habit(), "习惯", "text", json!([])),
            property(p_log_date(), "日期", "date", json!([]))
        ],
        "views": legacy_views("habit-logs"), "defaultView": "table", "advancedConfig": config
    })
}

fn ensure_db(conn: &Connection, database_id: &str, created: &mut Vec<String>, definition: impl FnOnce() -> Value) -> Result<()> {
    if db_exists(conn, database_id)? { return Ok(()); }
    store::save_database(conn, &definition())?;
    created.push(database_id.to_owned());
    Ok(())
}

fn bootstrap(conn: &Connection) -> Result<Value> {
    let mut created = Vec::new();
    ensure_db(conn, &todos_db(), &mut created, todos_definition)?;
    ensure_db(conn, &projects_db(), &mut created, projects_definition)?;
    ensure_db(conn, &focus_db(), &mut created, focus_definition)?;
    ensure_db(conn, &habits_db(), &mut created, habits_definition)?;
    ensure_db(conn, &habit_logs_db(), &mut created, habit_logs_definition)?;
    let _ = created.iter().map(|value| value.as_str()).collect::<Vec<_>>();
    Ok(json!({
        "ok": true, "createdCount": created.len(),
        "databases": {
            "todos": todos_db(), "projects": projects_db(), "focus": focus_db(),
            "habits": habits_db(), "habitLogs": habit_logs_db()
        }
    }))
}

// ── Reading the workbench model ─────────────────────────────────────────────

fn todo_project_map(config: &Value) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let relation = rel_project();
    if let Some(entries) = config["itemRelationsByKey"].as_object() {
        for (item_id, by_relation) in entries {
            if let Some(target) = by_relation[&relation].as_array().and_then(|targets| targets.first()).and_then(Value::as_str) {
                map.insert(item_id.clone(), target.to_owned());
            }
        }
    }
    map
}

fn map_todo(item: &Value, project_id: Option<&str>) -> Value {
    let planned_ts = pv_date(item, &p_planned()).or_else(|| item["dueDate"].as_f64());
    let planned = planned_ts.and_then(ts_day).map(day_str);
    let important = pv_checkbox(item, &p_important());
    let urgent = pv_checkbox(item, &p_urgent());
    let mut quadrant_no = quadrant(important, urgent);
    // A todo edited in Note's native database may only carry the builtin priority; keep the
    // four-quadrant projection meaningful for those rows too.
    if !important && !urgent {
        match item["priority"].as_i64().unwrap_or(0) {
            3 => quad_override(&mut quadrant_no, 1),
            2 => quad_override(&mut quadrant_no, 2),
            1 => quad_override(&mut quadrant_no, 3),
            _ => {}
        }
    }
    json!({
        "id": item["id"], "title": item["title"], "notes": item["notes"],
        "completed": item["isCompleted"].as_bool().unwrap_or(false),
        "completedAt": item["completedAt"], "completedDate": item["completedAt"].as_f64().and_then(ts_day).map(day_str),
        "plannedDate": planned, "plannedTs": planned_ts,
        "important": important, "urgent": urgent, "quadrant": quadrant_no,
        "priority": item["priority"].as_i64().unwrap_or(0),
        "flagged": item["isFlagged"].as_bool().unwrap_or(false),
        "tags": item["tags"], "projectId": project_id, "columnId": item["columnId"],
        "createdAt": item["createdAt"], "updatedAt": item["updatedAt"]
    })
}

fn quad_override(target: &mut i64, value: i64) { *target = value; }

fn read_todos(conn: &Connection) -> Result<Vec<Value>> {
    let config = store::config(conn, &todos_db())?;
    let project_of = todo_project_map(&config);
    Ok(store::items(conn, Some(&todos_db()))?.iter().map(|item| {
        let project = item["id"].as_str().and_then(|item_id| project_of.get(item_id)).map(String::as_str);
        map_todo(item, project)
    }).collect())
}

fn read_todo(conn: &Connection, item_id: &str) -> Result<Value> {
    let item = store::item(conn, item_id)?;
    let config = store::config(conn, &todos_db())?;
    let project_of = todo_project_map(&config);
    Ok(map_todo(&item, project_of.get(item_id).map(String::as_str)))
}

fn map_project(item: &Value, todos: &[Value]) -> Value {
    let project_id = item["id"].as_str().unwrap_or("");
    let status_id = pv_select(item, &p_project_status());
    let active_id = opt_status_active();
    let paused_id = opt_status_paused();
    let done_id = opt_status_done();
    let status = if status_id.as_deref() == Some(done_id.as_str()) { "done" }
        else if status_id.as_deref() == Some(paused_id.as_str()) { "paused" }
        else { "active" };
    let _ = active_id;
    let linked: Vec<&Value> = todos.iter().filter(|todo| todo["projectId"].as_str() == Some(project_id)).collect();
    let total = linked.len() as i64;
    let done = linked.iter().filter(|todo| todo["completed"].as_bool() == Some(true)).count() as i64;
    let percent = if total > 0 { ((done as f64 / total as f64) * 100.0).round() as i64 } else { 0 };
    json!({
        "id": item["id"], "title": item["title"], "notes": item["notes"],
        "status": status, "colorHex": item["coverColorHex"].as_str().unwrap_or("#7C5CFC"),
        "startDate": pv_date(item, &p_project_start()).and_then(ts_day).map(day_str),
        "targetDate": pv_date(item, &p_project_target()).and_then(ts_day).map(day_str),
        "progress": {"total": total, "done": done, "open": total - done, "percent": percent},
        "todoIds": linked.iter().filter_map(|todo| todo["id"].as_str()).collect::<Vec<_>>(),
        "createdAt": item["createdAt"], "updatedAt": item["updatedAt"]
    })
}

fn read_projects(conn: &Connection, todos: &[Value]) -> Result<Vec<Value>> {
    Ok(store::items(conn, Some(&projects_db()))?.iter().map(|item| map_project(item, todos)).collect())
}

fn map_focus(item: &Value) -> Value {
    let started = pv_date(item, &p_focus_started());
    let ended = pv_date(item, &p_focus_ended());
    json!({
        "id": item["id"], "itemId": pv_text(item, &p_focus_item()).filter(|value| !value.is_empty()),
        "title": item["title"], "minutes": pv_number(item, &p_focus_minutes()).unwrap_or(0.0),
        "startedAt": started, "endedAt": ended,
        "date": started.and_then(ts_day).map(day_str),
        "createdAt": item["createdAt"]
    })
}

fn read_habits(conn: &Connection, selected: NaiveDate) -> Result<Vec<Value>> {
    let habits = store::items(conn, Some(&habits_db()))?;
    let logs = store::items(conn, Some(&habit_logs_db()))?;
    let mut by_habit: HashMap<String, HashSet<NaiveDate>> = HashMap::new();
    for log in &logs {
        let Some(habit_id) = pv_text(log, &p_log_habit()) else { continue; };
        let Some(day) = pv_date(log, &p_log_date()).and_then(ts_day) else { continue; };
        by_habit.entry(habit_id).or_default().insert(day);
    }
    let window_start = subtract_days(selected, 140);
    Ok(habits.iter().map(|habit| {
        let habit_id = habit["id"].as_str().unwrap_or("").to_owned();
        let dates = by_habit.remove(&habit_id).unwrap_or_default();
        let done_selected = dates.contains(&selected);
        let streak = habit_streak(&dates, selected);
        let mut checked: Vec<String> = dates.iter().filter(|day| **day <= selected && **day >= window_start).map(|day| day_str(*day)).collect();
        checked.sort();
        json!({
            "id": habit["id"], "title": habit["title"],
            "colorHex": habit["coverColorHex"].as_str().unwrap_or("#23A55A"),
            "doneSelected": done_selected, "streak": streak,
            "checkedDates": checked, "totalCheckins": dates.len(),
            "createdAt": habit["createdAt"]
        })
    }).collect())
}

fn habit_streak(dates: &HashSet<NaiveDate>, reference: NaiveDate) -> i64 {
    if dates.is_empty() { return 0; }
    let mut cursor = if dates.contains(&reference) { reference } else { prev_day(reference) };
    let mut count = 0;
    while dates.contains(&cursor) {
        count += 1;
        cursor = prev_day(cursor);
    }
    count
}

fn read_workbench_pages(conn: &Connection) -> Result<(HashMap<String, Value>, Vec<Value>)> {
    let mut statement = conn.prepare(
        "SELECT id,title,icon,properties_json,created_at,updated_at FROM block_pages \
         WHERE is_deleted=0 AND is_template=0 AND properties_json LIKE '%workbench_kind%' ORDER BY updated_at DESC"
    )?;
    let rows = statement.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1).unwrap_or_default(), row.get::<_, String>(2).unwrap_or_default(),
            row.get::<_, String>(3).unwrap_or_default(), row.get::<_, f64>(4).unwrap_or(0.0), row.get::<_, f64>(5).unwrap_or(0.0)))
    })?;
    let mut reviews: HashMap<String, Value> = HashMap::new();
    let mut knowledge: Vec<Value> = Vec::new();
    for row in rows {
        let (page_id, title, icon, props_raw, created_at, updated_at) = row?;
        let props: Value = serde_json::from_str(&props_raw).unwrap_or_else(|_| json!({}));
        match props["workbench_kind"].as_str().unwrap_or("") {
            "review" => {
                let date = props["workbench_date"].as_str().unwrap_or("").trim().to_owned();
                if date.is_empty() { continue; }
                let reason = props["workbench_reason"].as_str().unwrap_or("").to_owned();
                let adjust = props["workbench_adjust"].as_str().unwrap_or("").to_owned();
                let entry = json!({
                    "id": page_id, "pageId": page_id, "date": date, "title": title, "icon": icon,
                    "reason": reason, "adjust": adjust,
                    "nonEmpty": !reason.trim().is_empty() || !adjust.trim().is_empty(),
                    "completed": props["workbench_completed"].as_str().unwrap_or("0"),
                    "pending": props["workbench_pending"].as_str().unwrap_or("0"),
                    "createdAt": created_at, "updatedAt": updated_at
                });
                let replace = reviews.get(&date).and_then(|existing| existing["updatedAt"].as_f64()).is_none_or(|previous| updated_at >= previous);
                if replace { reviews.insert(date, entry); }
            }
            "knowledge" => {
                knowledge.push(json!({
                    "id": page_id, "title": title, "icon": if icon.is_empty() { "💡".to_owned() } else { icon },
                    "domain": props["workbench_domain"].as_str().map(str::trim).filter(|value| !value.is_empty()).unwrap_or("未分类"),
                    "updatedAt": updated_at, "createdAt": created_at
                }));
            }
            _ => {}
        }
    }
    Ok((reviews, knowledge))
}

fn load_proposals(conn: &Connection) -> Result<Vec<Value>> {
    let Some(bytes) = settings::metadata(conn, PROPOSALS_KEY)? else { return Ok(Vec::new()); };
    Ok(match serde_json::from_slice::<Value>(&bytes) {
        Ok(Value::Array(items)) => items,
        _ => Vec::new(),
    })
}

fn save_proposals(conn: &Connection, items: &[Value]) -> Result<()> {
    settings::set_metadata(conn, PROPOSALS_KEY, Some(&serde_json::to_vec(items)?))
}

fn add_proposal(items: &mut Vec<Value>, proposal: Value) -> bool {
    let duplicate = items.iter().any(|existing| {
        existing["status"].as_str() == Some("pending")
            && existing["type"] == proposal["type"]
            && existing["text"] == proposal["text"]
            && existing["targetDate"] == proposal["targetDate"]
            && existing["itemId"] == proposal["itemId"]
    });
    if duplicate { return false; }
    items.push(proposal);
    while items.len() > PROPOSAL_LIMIT {
        if let Some(index) = items.iter().position(|existing| existing["status"].as_str() != Some("pending")) {
            items.remove(index);
        } else {
            break;
        }
    }
    true
}

// ── Overview ────────────────────────────────────────────────────────────────

fn overview(conn: &Connection, payload: &Value) -> Result<Value> {
    let today = Local::now().date_naive();
    let selected = match payload.get("date").and_then(Value::as_str).map(str::trim).filter(|value| !value.is_empty()) {
        Some(raw) => parse_day(raw)?,
        None => today,
    };
    if !db_exists(conn, &todos_db())? || !db_exists(conn, &projects_db())? || !db_exists(conn, &focus_db())?
        || !db_exists(conn, &habits_db())? || !db_exists(conn, &habit_logs_db())? {
        return Ok(json!({"ready": false, "today": day_str(today), "date": day_str(selected)}));
    }
    let todos = read_todos(conn)?;
    let projects = read_projects(conn, &todos)?;
    let focus: Vec<Value> = store::items(conn, Some(&focus_db()))?.iter().map(map_focus).collect();
    let habits = read_habits(conn, selected)?;
    let (reviews_map, knowledge) = read_workbench_pages(conn)?;
    let proposals = load_proposals(conn)?;

    // Points are derived from events: completed todos, project advances, completed reviews and
    // recorded focus sessions.
    let mut todo_by_day: HashMap<NaiveDate, i64> = HashMap::new();
    let mut project_pairs: HashMap<NaiveDate, HashSet<String>> = HashMap::new();
    for todo in &todos {
        if todo["completed"].as_bool() != Some(true) { continue; }
        let Some(day) = todo["completedAt"].as_f64().and_then(ts_day) else { continue; };
        *todo_by_day.entry(day).or_insert(0) += 1;
        if let Some(project_id) = todo["projectId"].as_str() {
            project_pairs.entry(day).or_default().insert(project_id.to_owned());
        }
    }
    let mut focus_by_day: HashMap<NaiveDate, (i64, f64)> = HashMap::new();
    for record in &focus {
        let Some(day) = record["date"].as_str().and_then(|raw| parse_day(raw).ok()) else { continue; };
        let entry = focus_by_day.entry(day).or_insert((0, 0.0));
        entry.0 += 1;
        entry.1 += record["minutes"].as_f64().unwrap_or(0.0);
    }
    let review_days: HashSet<NaiveDate> = reviews_map.iter()
        .filter(|(_, review)| review["nonEmpty"].as_bool() == Some(true))
        .filter_map(|(date, _)| parse_day(date).ok())
        .collect();

    let day_points = |day: NaiveDate| -> Value {
        let todo_count = todo_by_day.get(&day).copied().unwrap_or(0);
        let project_count = project_pairs.get(&day).map(|set| set.len() as i64).unwrap_or(0);
        let review_done = review_days.contains(&day);
        let (focus_count, focus_minutes) = focus_by_day.get(&day).copied().unwrap_or((0, 0.0));
        let todo_points = todo_count * TODO_POINTS;
        let project_points = project_count * PROJECT_POINTS;
        let review_points = if review_done { REVIEW_POINTS } else { 0 };
        let focus_points = focus_count * FOCUS_POINTS;
        json!({
            "date": day_str(day), "total": todo_points + project_points + review_points + focus_points,
            "todo": todo_points, "todoCount": todo_count,
            "project": project_points, "projectCount": project_count,
            "review": review_points, "reviewDone": review_done,
            "focus": focus_points, "focusCount": focus_count, "focusMinutes": focus_minutes.round() as i64
        })
    };

    let today_points = day_points(selected);
    let mut history = Vec::new();
    for offset in (0..HISTORY_DAYS).rev() {
        history.push(day_points(subtract_days(selected, offset)));
    }
    let week_begin = week_start(selected);
    let mut week_total = 0;
    let mut cursor = week_begin;
    while cursor <= selected {
        week_total += day_points(cursor)["total"].as_i64().unwrap_or(0);
        cursor = next_day(cursor);
    }
    let month_total: i64 = (0..30).map(|offset| day_points(subtract_days(selected, offset))["total"].as_i64().unwrap_or(0)).sum();
    let all_total: i64 = todo_by_day.values().sum::<i64>() * TODO_POINTS
        + project_pairs.values().map(|set| set.len() as i64).sum::<i64>() * PROJECT_POINTS
        + review_days.len() as i64 * REVIEW_POINTS
        + focus_by_day.values().map(|(count, _)| *count).sum::<i64>() * FOCUS_POINTS;
    let active_streak = points_streak(&day_points, selected);
    let level = all_total / LEVEL_STEP + 1;
    let level_floor = (level - 1) * LEVEL_STEP;

    let selected_key = day_str(selected);
    let today_focus: Vec<&Value> = focus.iter().filter(|record| record["date"].as_str() == Some(selected_key.as_str())).collect();
    let today_minutes: f64 = today_focus.iter().filter_map(|record| record["minutes"].as_f64()).sum();
    let week_minutes: f64 = focus.iter().filter_map(|record| {
        let day = record["date"].as_str().and_then(|raw| parse_day(raw).ok())?;
        (day >= week_begin && day <= selected).then(|| record["minutes"].as_f64().unwrap_or(0.0))
    }).sum();
    let mut recent_focus: Vec<Value> = focus.clone();
    recent_focus.sort_by(|left, right| right["startedAt"].as_f64().unwrap_or(0.0).partial_cmp(&left["startedAt"].as_f64().unwrap_or(0.0)).unwrap_or(std::cmp::Ordering::Equal));
    recent_focus.truncate(8);

    let mut reviews: Vec<Value> = reviews_map.values().cloned().collect();
    reviews.sort_by(|left, right| right["date"].as_str().cmp(&left["date"].as_str()));
    reviews.truncate(40);

    let mut pending: Vec<Value> = proposals.iter().filter(|proposal| proposal["status"].as_str() == Some("pending")).cloned().collect();
    pending.sort_by(|left, right| left["targetDate"].as_str().cmp(&right["targetDate"].as_str())
        .then_with(|| left["createdAt"].as_f64().unwrap_or(0.0).partial_cmp(&right["createdAt"].as_f64().unwrap_or(0.0)).unwrap_or(std::cmp::Ordering::Equal)));
    let mut resolved: Vec<Value> = proposals.iter().filter(|proposal| proposal["status"].as_str() != Some("pending")).cloned().collect();
    resolved.sort_by(|left, right| right["resolvedAt"].as_f64().unwrap_or(0.0).partial_cmp(&left["resolvedAt"].as_f64().unwrap_or(0.0)).unwrap_or(std::cmp::Ordering::Equal));
    resolved.truncate(10);

    Ok(json!({
        "ready": true, "date": selected_key, "today": day_str(today), "isToday": selected == today, "now": util::now(),
        "databases": {
            "todos": todos_db(), "projects": projects_db(), "focus": focus_db(),
            "habits": habits_db(), "habitLogs": habit_logs_db()
        },
        "todos": todos, "projects": projects, "habits": habits, "knowledge": knowledge,
        "review": reviews_map.get(&selected_key).cloned().unwrap_or(Value::Null),
        "reviews": reviews,
        "proposals": pending, "proposalsResolved": resolved,
        "focus": {
            "todayMinutes": today_minutes.round() as i64, "todaySessions": today_focus.len(),
            "weekMinutes": week_minutes.round() as i64, "recent": recent_focus
        },
        "points": {
            "today": today_points, "history": history, "weekTotal": week_total, "monthTotal": month_total,
            "allTotal": all_total, "activeStreak": active_streak,
            "level": level, "levelCurrent": all_total - level_floor, "levelNext": LEVEL_STEP,
            "levelPercent": if LEVEL_STEP > 0 { (((all_total - level_floor) as f64 / LEVEL_STEP as f64) * 100.0).round() as i64 } else { 0 },
            "rules": {"todo": TODO_POINTS, "project": PROJECT_POINTS, "review": REVIEW_POINTS, "focus": FOCUS_POINTS}
        }
    }))
}

fn points_streak(day_points: &impl Fn(NaiveDate) -> Value, reference: NaiveDate) -> i64 {
    let mut cursor = if day_points(reference)["total"].as_i64().unwrap_or(0) > 0 { reference } else { prev_day(reference) };
    let mut count = 0;
    while day_points(cursor)["total"].as_i64().unwrap_or(0) > 0 && count < 3660 {
        count += 1;
        cursor = prev_day(cursor);
    }
    count
}

// ── Todos ───────────────────────────────────────────────────────────────────

fn todo_item(conn: &Connection, item_id: &str) -> Result<Value> {
    let item = store::item(conn, item_id)?;
    if item["databaseId"].as_str() != Some(todos_db().as_str()) {
        return Err(Error::Message(format!("Not a workbench todo: {item_id}")));
    }
    Ok(item)
}

fn ensure_project(conn: &Connection, project_id: &str) -> Result<()> {
    let item = store::item(conn, project_id)?;
    if item["databaseId"].as_str() != Some(projects_db().as_str()) {
        return Err(Error::Message(format!("Not a workbench project: {project_id}")));
    }
    Ok(())
}

fn todo_create(conn: &Connection, payload: &Value) -> Result<Value> {
    let title = util::required_str(payload, "title")?.trim();
    if title.is_empty() { return Err(Error::Message("待办标题不能为空".into())); }
    let day = payload.get("plannedDate").and_then(Value::as_str).map(str::trim).filter(|value| !value.is_empty()).map(parse_day).transpose()?;
    let important = payload.get("important").and_then(Value::as_bool).unwrap_or(false);
    let urgent = payload.get("urgent").and_then(Value::as_bool).unwrap_or(false);
    let notes = payload.get("notes").and_then(Value::as_str).unwrap_or("");
    let project_id = payload.get("projectId").and_then(Value::as_str).map(str::trim).filter(|value| !value.is_empty()).map(str::to_owned);
    if let Some(project) = &project_id { ensure_project(conn, project)?; }
    let mut props = Map::new();
    if let Some(day) = day { props.insert(p_planned(), json!({"date": {"_0": day_start(day)}})); }
    props.insert(p_important(), json!({"checkbox": {"_0": important}}));
    props.insert(p_urgent(), json!({"checkbox": {"_0": urgent}}));
    let requested_column = payload.get("columnId").and_then(Value::as_str).unwrap_or("todo");
    let doing = col_doing();
    let column_id = if requested_column == doing || requested_column == "doing" || requested_column == "进行中" { doing } else { col_todo() };
    let created = workspace::execute(conn, "workspace.item.create", &json!({
        "databaseId": todos_db(), "title": title, "notes": notes, "columnId": column_id,
        "isCompleted": false, "priority": quadrant_priority(important, urgent), "isFlagged": important,
        "dueDate": day.map(day_start).map(Value::from).unwrap_or(Value::Null), "hasTime": false,
        "propertyValues": Value::Object(props)
    }))?;
    let new_id = created["id"].as_str().ok_or_else(|| Error::Message("Todo creation returned no id".into()))?.to_owned();
    if let Some(project) = project_id {
        workspace::execute(conn, "workspace.relation.set", &json!({
            "databaseId": todos_db(), "itemId": new_id, "relationId": rel_project(), "targetIds": [project]
        }))?;
    }
    read_todo(conn, &new_id)
}

fn todo_update(conn: &Connection, payload: &Value) -> Result<Value> {
    let item_id = util::required_str(payload, "id")?;
    let existing = todo_item(conn, item_id)?;
    let important = payload.get("important").and_then(Value::as_bool).unwrap_or_else(|| pv_checkbox(&existing, &p_important()));
    let urgent = payload.get("urgent").and_then(Value::as_bool).unwrap_or_else(|| pv_checkbox(&existing, &p_urgent()));
    let mut patch = Map::new();
    patch.insert("id".into(), json!(item_id));
    if let Some(title) = payload.get("title").and_then(Value::as_str) {
        let title = title.trim();
        if title.is_empty() { return Err(Error::Message("待办标题不能为空".into())); }
        patch.insert("title".into(), json!(title));
    }
    if let Some(notes) = payload.get("notes").and_then(Value::as_str) { patch.insert("notes".into(), json!(notes)); }
    if let Some(completed) = payload.get("isCompleted").and_then(Value::as_bool) { patch.insert("isCompleted".into(), json!(completed)); }
    let mut props_patch = Map::new();
    if let Some(value) = payload.get("plannedDate") {
        let day = if value.is_null() { None } else {
            Some(parse_day(value.as_str().ok_or_else(|| Error::Message("plannedDate must be a date string or null".into()))?)?)
        };
        props_patch.insert(p_planned(), json!({"date": {"_0": day.map(day_start)}}));
        patch.insert("dueDate".into(), day.map(day_start).map(Value::from).unwrap_or(Value::Null));
    }
    if payload.get("important").is_some() || payload.get("urgent").is_some() {
        props_patch.insert(p_important(), json!({"checkbox": {"_0": important}}));
        props_patch.insert(p_urgent(), json!({"checkbox": {"_0": urgent}}));
        patch.insert("priority".into(), json!(quadrant_priority(important, urgent)));
        patch.insert("isFlagged".into(), json!(important));
    }
    if !props_patch.is_empty() { patch.insert("propertyValuesPatch".into(), Value::Object(props_patch)); }
    if patch.len() > 1 { workspace::execute(conn, "workspace.item.update", &Value::Object(patch))?; }
    if payload.get("projectId").is_some() {
        let project_id = payload.get("projectId").and_then(Value::as_str).map(str::trim).filter(|value| !value.is_empty()).map(str::to_owned);
        if let Some(project) = &project_id { ensure_project(conn, project)?; }
        let targets: Vec<Value> = project_id.iter().map(|project| json!(project)).collect();
        workspace::execute(conn, "workspace.relation.set", &json!({
            "databaseId": todos_db(), "itemId": item_id, "relationId": rel_project(), "targetIds": targets
        }))?;
    }
    read_todo(conn, item_id)
}

fn todo_toggle(conn: &Connection, payload: &Value) -> Result<Value> {
    let item_id = util::required_str(payload, "id")?;
    let existing = todo_item(conn, item_id)?;
    let completed = payload.get("completed").or_else(|| payload.get("isCompleted")).and_then(Value::as_bool)
        .unwrap_or(!existing["isCompleted"].as_bool().unwrap_or(false));
    workspace::execute(conn, "workspace.item.complete", &json!({"id": item_id, "isCompleted": completed}))?;
    read_todo(conn, item_id)
}

fn todo_delete(conn: &Connection, payload: &Value) -> Result<Value> {
    let item_id = util::required_str(payload, "id")?;
    todo_item(conn, item_id)?;
    workspace::execute(conn, "workspace.item.delete", &json!({"id": item_id}))?;
    Ok(json!({"ok": true, "id": item_id}))
}

// ── Projects ────────────────────────────────────────────────────────────────

fn project_create(conn: &Connection, payload: &Value) -> Result<Value> {
    let title = util::required_str(payload, "title")?.trim();
    if title.is_empty() { return Err(Error::Message("项目名称不能为空".into())); }
    let status = normalize_project_status(payload.get("status").and_then(Value::as_str).unwrap_or("active"));
    let target = payload.get("targetDate").and_then(Value::as_str).map(str::trim).filter(|value| !value.is_empty()).map(parse_day).transpose()?;
    let existing = store::items(conn, Some(&projects_db()))?.len();
    let color = payload.get("colorHex").and_then(Value::as_str).filter(|value| !value.trim().is_empty())
        .map(str::to_owned).unwrap_or_else(|| PROJECT_PALETTE[existing % PROJECT_PALETTE.len()].to_owned());
    let mut props = Map::new();
    props.insert(p_project_status(), json!({"select": {"_0": status_option_id(status)}}));
    if let Some(day) = target { props.insert(p_project_target(), json!({"date": {"_0": day_start(day)}})); }
    workspace::execute(conn, "workspace.item.create", &json!({
        "databaseId": projects_db(), "title": title, "notes": payload.get("notes").and_then(Value::as_str).unwrap_or(""),
        "columnId": col_project(), "isCompleted": false, "coverColorHex": color, "propertyValues": Value::Object(props)
    }))
}

fn project_update(conn: &Connection, payload: &Value) -> Result<Value> {
    let project_id = util::required_str(payload, "id")?;
    ensure_project(conn, project_id)?;
    let mut patch = Map::new();
    patch.insert("id".into(), json!(project_id));
    if let Some(title) = payload.get("title").and_then(Value::as_str) {
        let title = title.trim();
        if title.is_empty() { return Err(Error::Message("项目名称不能为空".into())); }
        patch.insert("title".into(), json!(title));
    }
    if let Some(notes) = payload.get("notes").and_then(Value::as_str) { patch.insert("notes".into(), json!(notes)); }
    if let Some(color) = payload.get("colorHex").and_then(Value::as_str).filter(|value| !value.trim().is_empty()) { patch.insert("coverColorHex".into(), json!(color)); }
    let mut props = Map::new();
    if let Some(status) = payload.get("status").and_then(Value::as_str) {
        props.insert(p_project_status(), json!({"select": {"_0": status_option_id(normalize_project_status(status))}}));
    }
    if let Some(value) = payload.get("targetDate") {
        let day = if value.is_null() { None } else {
            Some(parse_day(value.as_str().ok_or_else(|| Error::Message("targetDate must be a date string or null".into()))?)?)
        };
        props.insert(p_project_target(), json!({"date": {"_0": day.map(day_start)}}));
    }
    if !props.is_empty() { patch.insert("propertyValuesPatch".into(), Value::Object(props)); }
    if patch.len() > 1 { workspace::execute(conn, "workspace.item.update", &Value::Object(patch))?; }
    store::item(conn, project_id)
}

fn project_delete(conn: &Connection, payload: &Value) -> Result<Value> {
    let project_id = util::required_str(payload, "id")?;
    ensure_project(conn, project_id)?;
    workspace::execute(conn, "workspace.item.delete", &json!({"id": project_id}))?;
    let mut config = store::config(conn, &todos_db())?;
    if let Some(map) = config["itemRelationsByKey"].as_object_mut() {
        let relation = rel_project();
        for by_relation in map.values_mut() {
            if let Some(targets) = by_relation.get_mut(relation.as_str()).and_then(Value::as_array_mut) {
                targets.retain(|target| target.as_str() != Some(project_id));
            }
        }
        map.retain(|_, by_relation| by_relation.as_object().is_some_and(|entries| entries.values().any(|targets| targets.as_array().is_some_and(|targets| !targets.is_empty()))));
    }
    store::save_config(conn, &todos_db(), &config)?;
    Ok(json!({"ok": true, "id": project_id}))
}

// ── Focus ───────────────────────────────────────────────────────────────────

fn focus_record(conn: &Connection, payload: &Value) -> Result<Value> {
    let minutes = payload.get("minutes").and_then(Value::as_f64).filter(|value| value.is_finite() && *value > 0.0)
        .ok_or_else(|| Error::Message("专注时长必须大于 0 分钟".into()))?.min(24.0 * 60.0);
    let now = util::now();
    let ended = payload.get("endedAt").and_then(Value::as_f64).filter(|value| value.is_finite()).unwrap_or(now);
    let started = payload.get("startedAt").and_then(Value::as_f64).filter(|value| value.is_finite()).unwrap_or(ended - minutes * 60.0);
    let item_id = payload.get("itemId").and_then(Value::as_str).map(str::trim).filter(|value| !value.is_empty()).map(str::to_owned);
    let title = match payload.get("title").and_then(Value::as_str).map(str::trim).filter(|value| !value.is_empty()) {
        Some(title) => title.to_owned(),
        None => item_id.as_deref().and_then(|item_id| store::item(conn, item_id).ok())
            .and_then(|item| item["title"].as_str().map(str::to_owned)).unwrap_or_else(|| "自由专注".to_owned()),
    };
    let linked_item = item_id.clone().unwrap_or_default();
    workspace::execute(conn, "workspace.item.create", &json!({
        "databaseId": focus_db(), "title": title, "columnId": col_focus(), "isCompleted": false,
        "propertyValues": {
            (p_focus_item()): {"text": {"_0": linked_item}},
            (p_focus_minutes()): {"number": {"_0": minutes}},
            (p_focus_started()): {"date": {"_0": started}},
            (p_focus_ended()): {"date": {"_0": ended}}
        }
    }))
}

// ── Habits ──────────────────────────────────────────────────────────────────

fn habit_create(conn: &Connection, payload: &Value) -> Result<Value> {
    let title = util::required_str(payload, "title")?.trim();
    if title.is_empty() { return Err(Error::Message("习惯名称不能为空".into())); }
    let existing = store::items(conn, Some(&habits_db()))?.len();
    let color = payload.get("colorHex").and_then(Value::as_str).filter(|value| !value.trim().is_empty())
        .map(str::to_owned).unwrap_or_else(|| HABIT_PALETTE[existing % HABIT_PALETTE.len()].to_owned());
    workspace::execute(conn, "workspace.item.create", &json!({
        "databaseId": habits_db(), "title": title, "columnId": col_habit(), "isCompleted": false, "coverColorHex": color,
        "notes": payload.get("notes").and_then(Value::as_str).unwrap_or("")
    }))
}

fn habit_delete(conn: &Connection, payload: &Value) -> Result<Value> {
    let habit_id = util::required_str(payload, "id")?;
    let habit = store::item(conn, habit_id)?;
    if habit["databaseId"].as_str() != Some(habits_db().as_str()) {
        return Err(Error::Message(format!("Not a workbench habit: {habit_id}")));
    }
    let log_ids: Vec<String> = store::items(conn, Some(&habit_logs_db()))?.iter()
        .filter(|log| pv_text(log, &p_log_habit()).as_deref() == Some(habit_id))
        .filter_map(|log| log["id"].as_str().map(str::to_owned)).collect();
    for log_id in log_ids {
        workspace::execute(conn, "workspace.item.delete", &json!({"id": log_id}))?;
    }
    workspace::execute(conn, "workspace.item.delete", &json!({"id": habit_id}))?;
    Ok(json!({"ok": true, "id": habit_id}))
}

fn habit_toggle(conn: &Connection, payload: &Value) -> Result<Value> {
    let habit_id = util::required_str(payload, "habitId")?;
    let habit = store::item(conn, habit_id)?;
    if habit["databaseId"].as_str() != Some(habits_db().as_str()) {
        return Err(Error::Message(format!("Not a workbench habit: {habit_id}")));
    }
    let day = match payload.get("date").and_then(Value::as_str).map(str::trim).filter(|value| !value.is_empty()) {
        Some(raw) => parse_day(raw)?,
        None => Local::now().date_naive(),
    };
    let target_start = day_start(day);
    let matching: Vec<String> = store::items(conn, Some(&habit_logs_db()))?.iter()
        .filter(|log| pv_text(log, &p_log_habit()).as_deref() == Some(habit_id) && pv_date(log, &p_log_date()) == Some(target_start))
        .filter_map(|log| log["id"].as_str().map(str::to_owned)).collect();
    if !matching.is_empty() {
        for log_id in matching {
            workspace::execute(conn, "workspace.item.delete", &json!({"id": log_id}))?;
        }
        return Ok(json!({"ok": true, "checked": false, "date": day_str(day)}));
    }
    workspace::execute(conn, "workspace.item.create", &json!({
        "databaseId": habit_logs_db(), "title": habit["title"], "columnId": col_habit_log(), "isCompleted": false,
        "propertyValues": {
            (p_log_habit()): {"text": {"_0": habit_id}},
            (p_log_date()): {"date": {"_0": target_start}}
        }
    }))?;
    Ok(json!({"ok": true, "checked": true, "date": day_str(day)}))
}

// ── Reviews & proposals ─────────────────────────────────────────────────────

fn clean_line(raw: &str) -> String {
    raw.replace(['\r', '\n'], " ").trim().chars().take(160).collect()
}

fn proposal_lines(adjust: &str) -> Vec<String> {
    adjust.lines().filter_map(|line| {
        let mut text = line.trim();
        for prefix in ["- ", "* ", "• ", "· "] {
            if let Some(rest) = text.strip_prefix(prefix) { text = rest.trim(); break; }
        }
        if let Some(index) = text.find(['.', '、', ')', '）']) {
            let head = &text[..index];
            if !head.is_empty() && head.chars().all(|ch| ch.is_ascii_digit()) { text = text[index..].trim_start_matches(['.', '、', ')', '）']).trim(); }
        }
        (!text.is_empty()).then(|| text.chars().take(240).collect::<String>())
    }).collect()
}

fn review_markdown(completed: &[&Value], pending: &[&Value], reason: &str, adjust: &str) -> String {
    let mut out = String::new();
    out.push_str("## 本期完成\n");
    if completed.is_empty() { out.push_str("（无）\n"); }
    else { for todo in completed { out.push_str(&format!("- [x] {}\n", clean_line(todo["title"].as_str().unwrap_or("")))); } }
    out.push_str("\n## 未完成\n");
    if pending.is_empty() { out.push_str("（无）\n"); }
    else { for todo in pending { out.push_str(&format!("- [ ] {}\n", clean_line(todo["title"].as_str().unwrap_or("")))); } }
    out.push_str("\n## 原因分析\n");
    let reason_trim = reason.trim();
    if reason_trim.is_empty() { out.push_str("（待填写）\n"); } else { out.push_str(reason_trim); out.push('\n'); }
    out.push_str("\n## 下期调整\n");
    let lines = proposal_lines(adjust);
    if lines.is_empty() { out.push_str("（暂无）\n"); }
    else { for line in &lines { out.push_str(&format!("- {line}\n")); } }
    out.trim_end().to_owned()
}

fn review_save(conn: &Connection, payload: &Value) -> Result<Value> {
    let day = match payload.get("date").and_then(Value::as_str).map(str::trim).filter(|value| !value.is_empty()) {
        Some(raw) => parse_day(raw)?,
        None => Local::now().date_naive(),
    };
    let date = day_str(day);
    let reason = payload.get("reason").and_then(Value::as_str).unwrap_or("").trim().to_owned();
    let adjust = payload.get("adjust").and_then(Value::as_str).unwrap_or("").trim().to_owned();
    let (reviews_map, _) = read_workbench_pages(conn)?;
    let existing = reviews_map.get(&date).cloned();
    let todos = read_todos(conn)?;
    let completed: Vec<&Value> = todos.iter().filter(|todo| todo["completedDate"].as_str() == Some(date.as_str())).collect();
    let pending: Vec<&Value> = todos.iter().filter(|todo| todo["completed"].as_bool() != Some(true)
        && todo["plannedDate"].as_str().is_some_and(|planned| planned <= date.as_str())).collect();
    let markdown = review_markdown(&completed, &pending, &reason, &adjust);

    let mut props = Map::new();
    props.insert("workbench_kind".into(), json!("review"));
    props.insert("workbench_date".into(), json!(date));
    props.insert("workbench_reason".into(), json!(reason));
    props.insert("workbench_adjust".into(), json!(adjust));
    props.insert("workbench_completed".into(), json!(completed.len().to_string()));
    props.insert("workbench_pending".into(), json!(pending.len().to_string()));
    props.insert("workbench_saved_at".into(), json!(util::now().to_string()));
    let title = format!("{date} 复盘");

    let page_id = if let Some(page) = &existing {
        let page_id = page["pageId"].as_str().unwrap_or("").to_owned();
        pages::execute(conn, "pages.update", &json!({
            "id": page_id, "title": title, "propertiesPatch": Value::Object(props), "markdown": markdown
        }))?;
        page_id
    } else if reason.is_empty() && adjust.is_empty() {
        return Ok(json!({"ok": true, "pageId": Value::Null, "date": date, "proposalsCreated": 0}));
    } else {
        let created = pages::execute(conn, "pages.create", &json!({
            "title": title, "icon": "📝", "properties": Value::Object(props), "markdown": markdown
        }))?;
        created["id"].as_str().unwrap_or("").to_owned()
    };

    // Every new "下期调整" line becomes a pending proposal for the next day. Nothing changes
    // until the user confirms it from the Today view.
    let previous_lines: HashSet<String> = existing.as_ref()
        .map(|page| proposal_lines(page["adjust"].as_str().unwrap_or("")).into_iter().collect())
        .unwrap_or_default();
    let mut items = load_proposals(conn)?;
    let target = next_day(day);
    let mut created_proposals = 0;
    for line in proposal_lines(&adjust) {
        if previous_lines.contains(&line) { continue; }
        let proposal = json!({
            "id": util::new_id(), "type": "note", "text": line, "targetDate": day_str(target),
            "itemId": Value::Null, "sourceDate": date, "status": "pending",
            "createdAt": util::now(), "resolvedAt": Value::Null
        });
        if add_proposal(&mut items, proposal) { created_proposals += 1; }
    }
    if created_proposals > 0 { save_proposals(conn, &items)?; }
    Ok(json!({"ok": true, "pageId": page_id, "date": date, "proposalsCreated": created_proposals}))
}

fn proposal_create_op(conn: &Connection, payload: &Value) -> Result<Value> {
    let text = payload.get("text").and_then(Value::as_str).map(str::trim).filter(|value| !value.is_empty())
        .ok_or_else(|| Error::Message("提案内容不能为空".into()))?.chars().take(240).collect::<String>();
    let item_id = payload.get("itemId").and_then(Value::as_str).map(str::trim).filter(|value| !value.is_empty()).map(str::to_owned);
    let kind = payload.get("type").and_then(Value::as_str).map(str::to_owned)
        .unwrap_or_else(|| if item_id.is_some() { "reschedule".to_owned() } else { "note".to_owned() });
    let today = Local::now().date_naive();
    let target = match payload.get("targetDate").and_then(Value::as_str).map(str::trim).filter(|value| !value.is_empty()) {
        Some(raw) => parse_day(raw)?,
        None => next_day(today),
    };
    let proposal = json!({
        "id": util::new_id(), "type": kind, "text": text, "targetDate": day_str(target), "itemId": item_id,
        "sourceDate": payload.get("sourceDate").and_then(Value::as_str).map(str::to_owned).unwrap_or_else(|| day_str(today)),
        "status": "pending", "createdAt": util::now(), "resolvedAt": Value::Null
    });
    let mut items = load_proposals(conn)?;
    let added = add_proposal(&mut items, proposal.clone());
    if added { save_proposals(conn, &items)?; }
    Ok(json!({"ok": true, "added": added, "proposal": proposal}))
}

fn proposal_apply(conn: &Connection, payload: &Value) -> Result<Value> {
    let proposal_id = util::required_str(payload, "id")?;
    let mut items = load_proposals(conn)?;
    let index = items.iter().position(|proposal| proposal["id"].as_str() == Some(proposal_id))
        .ok_or_else(|| Error::Message(format!("Proposal not found: {proposal_id}")))?;
    if items[index]["status"].as_str() != Some("pending") {
        return Err(Error::Message("该提案已经处理过了".into()));
    }
    let kind = items[index]["type"].as_str().unwrap_or("note").to_owned();
    let target = items[index]["targetDate"].as_str().unwrap_or("").to_owned();
    let item_id = items[index]["itemId"].as_str().filter(|value| !value.is_empty()).map(str::to_owned);
    let mut applied_item = Value::Null;
    if kind == "reschedule" {
        if let Some(item_id) = item_id.as_deref() {
            if let Ok(existing) = store::item(conn, item_id) {
                if existing["databaseId"].as_str() == Some(todos_db().as_str()) && !target.is_empty() {
                    if let Ok(day) = parse_day(&target) {
                        let updated = workspace::execute(conn, "workspace.item.update", &json!({
                            "id": item_id, "dueDate": day_start(day),
                            "propertyValuesPatch": { (p_planned()): {"date": {"_0": day_start(day)}} }
                        }))?;
                        applied_item = updated;
                    }
                }
            }
        }
    }
    items[index]["status"] = json!("applied");
    items[index]["resolvedAt"] = json!(util::now());
    save_proposals(conn, &items)?;
    Ok(json!({"ok": true, "applied": true, "id": proposal_id, "item": applied_item}))
}

fn proposal_dismiss(conn: &Connection, payload: &Value) -> Result<Value> {
    let proposal_id = util::required_str(payload, "id")?;
    let mut items = load_proposals(conn)?;
    let index = items.iter().position(|proposal| proposal["id"].as_str() == Some(proposal_id))
        .ok_or_else(|| Error::Message(format!("Proposal not found: {proposal_id}")))?;
    if items[index]["status"].as_str() != Some("pending") {
        return Err(Error::Message("该提案已经处理过了".into()));
    }
    items[index]["status"] = json!("dismissed");
    items[index]["resolvedAt"] = json!(util::now());
    save_proposals(conn, &items)?;
    Ok(json!({"ok": true, "dismissed": true, "id": proposal_id}))
}

// ── Knowledge pages ─────────────────────────────────────────────────────────

fn knowledge_page(conn: &Connection, page_id: &str) -> Result<Value> {
    let page = pages::get(conn, page_id)?;
    if page["properties"]["workbench_kind"].as_str() != Some("knowledge") {
        return Err(Error::Message(format!("Not a workbench knowledge page: {page_id}")));
    }
    Ok(page)
}

fn knowledge_create(conn: &Connection, payload: &Value) -> Result<Value> {
    let title = util::required_str(payload, "title")?.trim();
    if title.is_empty() { return Err(Error::Message("知识条目标题不能为空".into())); }
    let domain = payload.get("domain").and_then(Value::as_str).map(str::trim).filter(|value| !value.is_empty()).unwrap_or("未分类");
    pages::execute(conn, "pages.create", &json!({
        "title": title, "icon": "💡",
        "properties": {"workbench_kind": "knowledge", "workbench_domain": domain, "workbench_created": util::now().to_string()},
        "markdown": "## 要点\n\n"
    }))
}

fn knowledge_update(conn: &Connection, payload: &Value) -> Result<Value> {
    let page_id = util::required_str(payload, "id")?;
    knowledge_page(conn, page_id)?;
    let mut patch = Map::new();
    patch.insert("id".into(), json!(page_id));
    if let Some(title) = payload.get("title").and_then(Value::as_str).map(str::trim).filter(|value| !value.is_empty()) {
        patch.insert("title".into(), json!(title));
    }
    if let Some(domain) = payload.get("domain").and_then(Value::as_str).map(str::trim).filter(|value| !value.is_empty()) {
        patch.insert("propertiesPatch".into(), json!({"workbench_domain": domain}));
    }
    if patch.len() > 1 { pages::execute(conn, "pages.update", &Value::Object(patch)) } else { pages::get(conn, page_id) }
}

fn knowledge_delete(conn: &Connection, payload: &Value) -> Result<Value> {
    let page_id = util::required_str(payload, "id")?;
    knowledge_page(conn, page_id)?;
    pages::execute(conn, "pages.delete", &json!({"id": page_id}))?;
    Ok(json!({"ok": true, "id": page_id}))
}