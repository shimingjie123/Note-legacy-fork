//! The six built-in templates from NoteRepository.swift, not sample user notes.
use rusqlite::Connection;
use serde_json::{json, Value};
use crate::{document, util, Result};

fn rich(paragraphs: &[(&str, &str)]) -> Value {
    json!({"richText":{"id":util::new_id(),"paragraphs":paragraphs.iter()
        .map(|(style,text)| document::paragraph(text,style)).collect::<Vec<_>>()}})
}

/// Built-in template catalogue. `zh` selects the Simplified Chinese copy; the
/// English copy stays the canonical text stored on disk and returned by default.
fn specifications(zh: bool) -> Vec<(&'static str, &'static str, &'static str, &'static str, Vec<Value>)> {
    if zh {
        vec![
            ("0001","会议纪要","person.2.fill","议程、参会人、讨论记录与待办事项。",
                vec![rich(&[("body","会议纪要"),("heading","参会人"),("bulletList","参会人 1"),
                    ("heading","议程与决议"),("body",""),("heading","待办事项"),("checklist","跟进后续事项")])]),
            ("0002","每日手账","sun.max.fill","每日重点、反思与感恩记录。",
                vec![rich(&[("body","每日手账"),("heading","今日重点"),("checklist","今天最重要的一件事"),
                    ("heading","反思"),("body","#手账")])]),
            ("0003","项目简报","doc.richtext.fill","目标、里程碑表格、风险与干系人。",
                vec![rich(&[("body","项目简报"),("heading","目标"),("body","描述核心成果与范围。"),
                    ("heading","里程碑")]),json!({"table":{"id":util::new_id(),"data":{"rows":[
                        ["阶段","负责人","时间"],["调研","待定","第 1 周"],["上线","待定","第 4 周"]
                    ],"hasHeaderRow":true}}})]),
            ("0004","康奈尔笔记","book.closed.fill","线索问题、详细课堂笔记与要点总结。",
                vec![rich(&[("body","康奈尔笔记"),("heading","关键问题与线索"),("bulletList","核心概念或问题"),
                    ("heading","详细笔记"),("body",""),("heading","总结"),("blockQuote","用 2-3 句话概括核心收获。")])]),
            ("0005","缺陷报告","ladybug.fill","环境信息、复现步骤、预期与实际表现。",
                vec![rich(&[("body","缺陷报告"),("heading","复现步骤"),("numberedList","打开 Note"),
                    ("heading","预期与实际"),("body",""),("heading","日志与堆栈"),("monostyled","// 在此粘贴诊断输出")])]),
            ("0006","每周复盘","calendar.badge.checkmark","本周亮点、经验教训与下周重点。",
                vec![rich(&[("body","每周复盘"),("heading","亮点与收获"),("bulletList","本周关键里程碑"),
                    ("heading","待跟进事项"),("checklist","规划下周最重要的 3 个目标")])]),
        ]
    } else {
        vec![
            ("0001","Meeting Notes","person.2.fill","Agenda, attendees, discussion notes, and action items.",
                vec![rich(&[("body","Meeting Notes"),("heading","Attendees"),("bulletList","Participant 1"),
                    ("heading","Agenda & Decisions"),("body",""),("heading","Action Items"),("checklist","Follow up on next steps")])]),
            ("0002","Daily Journal","sun.max.fill","Morning priorities, reflections, and gratitude.",
                vec![rich(&[("body","Daily Journal"),("heading","Top Priorities"),("checklist","Most important task today"),
                    ("heading","Reflections"),("body","#journal")])]),
            ("0003","Project Brief","doc.richtext.fill","Goals, milestones table, risks, and stakeholders.",
                vec![rich(&[("body","Project Brief"),("heading","Objective"),("body","Describe the core outcome and scope."),
                    ("heading","Milestones")]),json!({"table":{"id":util::new_id(),"data":{"rows":[
                        ["Phase","Owner","Target"],["Discovery","TBD","Week 1"],["Launch","TBD","Week 4"]
                    ],"hasHeaderRow":true}}})]),
            ("0004","Cornell Notes","book.closed.fill","Cues, detailed lecture notes, and key summary.",
                vec![rich(&[("body","Cornell Notes"),("heading","Key Questions & Cues"),("bulletList","Core concept or question"),
                    ("heading","Detailed Notes"),("body",""),("heading","Summary"),("blockQuote","Key takeaway in 2-3 sentences.")])]),
            ("0005","Bug Report","ladybug.fill","Environment, repro steps, expected vs actual behavior.",
                vec![rich(&[("body","Bug Report"),("heading","Steps to Reproduce"),("numberedList","Open Note"),
                    ("heading","Expected vs Actual"),("body",""),("heading","Logs & Stack Trace"),("monostyled","// Paste diagnostic output here")])]),
            ("0006","Weekly Review","calendar.badge.checkmark","Wins, lessons learned, and next week's focus.",
                vec![rich(&[("body","Weekly Review"),("heading","Highlights & Wins"),("bulletList","Key milestone achieved"),
                    ("heading","Carry-Over Tasks"),("checklist","Plan next week's top 3 goals")])]),
        ]
    }
}

/// Replace a built-in template's displayed name, description and body with the
/// requested language. Custom templates and unknown ids are left untouched.
pub(crate) fn localize(template: &mut Value, zh: bool) {
    if template.get("isBuiltIn").and_then(Value::as_bool) != Some(true) {
        return;
    }
    let Some(id) = template.get("id").and_then(Value::as_str).map(str::to_owned) else { return };
    let Some((_,name,icon,description,segments)) = specifications(zh).into_iter()
        .find(|(suffix,..)| id.ends_with(suffix)) else { return };
    template["name"] = json!(name);
    template["description"] = json!(description);
    template["icon"] = json!(icon);
    template["document"] = json!({"schemaVersion":1,"segments":segments});
}

pub(crate) fn seed(conn: &Connection) -> Result<()> {
    let count: i64 = conn.query_row("SELECT COUNT(*) FROM templates WHERE is_built_in=1",[],|row| row.get(0))?;
    if count >= 6 { return Ok(()); }
    for (suffix,name,icon,description,segments) in specifications(false) {
        super::store(conn,&json!({
            "id":format!("A0000000-0000-4000-8000-0000000000{suffix}"),
            "name":name,"icon":icon,"description":description,"isBuiltIn":true,
            "document":{"schemaVersion":1,"segments":segments},"attachments":[]
        }))?;
    }
    Ok(())
}