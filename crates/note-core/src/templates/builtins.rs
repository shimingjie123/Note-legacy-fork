//! Built-in note templates. `zh` selects the Simplified Chinese copy; the
//! English copy stays the canonical text stored on disk and returned by default.
use rusqlite::Connection;
use serde_json::{json, Value};
use crate::{document, util, Result};

fn rich(paragraphs: &[(&str, &str)]) -> Value {
    json!({"richText":{"id":util::new_id(),"paragraphs":paragraphs.iter()
        .map(|(style,text)| document::paragraph(text,style)).collect::<Vec<_>>()}})
}

fn table(rows: &[[&str; 3]]) -> Value {
    json!({"table":{"id":util::new_id(),"data":{"rows":rows,"hasHeaderRow":true}}})
}

fn specifications(zh: bool) -> Vec<(&'static str, &'static str, &'static str, &'static str, Vec<Value>)> {
    if zh {
        vec![
            ("0001","会议纪要","person.2.fill","议程、参会人、讨论记录与待办事项。",
                vec![rich(&[("title","会议纪要"),("heading","参会人"),("bulletList","参会人 1"),
                    ("heading","议程与决议"),("body",""),("heading","待办事项"),("checklist","跟进后续事项")])]),
            ("0002","每日手账","sun.max.fill","每日重点、反思与感恩记录。",
                vec![rich(&[("title","每日手账"),("heading","今日重点"),("checklist","今天最重要的一件事"),
                    ("heading","反思"),("body","记录今天值得记住的瞬间。"),("heading","感恩"),("bulletList","今天想感谢的人和事")])]),
            ("0003","项目简报","doc.richtext.fill","目标、里程碑表格、风险与干系人。",
                vec![rich(&[("title","项目简报"),("heading","目标"),("body","描述核心成果与范围。"),
                    ("heading","里程碑")]),table(&[["阶段","负责人","时间"],["调研","待定","第 1 周"],["上线","待定","第 4 周"]])]),
            ("0004","康奈尔笔记","book.closed.fill","线索问题、详细课堂笔记与要点总结。",
                vec![rich(&[("title","康奈尔笔记"),("heading","关键问题与线索"),("bulletList","核心概念或问题"),
                    ("heading","详细笔记"),("body",""),("heading","总结"),("blockQuote","用 2-3 句话概括核心收获。")])]),
            ("0005","缺陷报告","ladybug.fill","环境信息、复现步骤、预期与实际表现。",
                vec![rich(&[("title","缺陷报告"),("heading","复现步骤"),("numberedList","打开 Note"),
                    ("heading","预期与实际"),("body",""),("heading","日志与堆栈"),("monostyled","// 在此粘贴诊断输出")])]),
            ("0006","每周复盘","calendar.badge.checkmark","本周亮点、经验教训与下周重点。",
                vec![rich(&[("title","每周复盘"),("heading","亮点与收获"),("bulletList","本周关键里程碑"),
                    ("heading","待跟进事项"),("checklist","规划下周最重要的 3 个目标")])]),
            ("0007","待办清单","checklist","按优先级整理待办，逐项勾选完成。",
                vec![rich(&[("title","待办清单"),("heading","今日待办"),("checklist","完成最重要的一件事"),
                    ("checklist","处理邮件与消息"),("heading","本周待办"),("checklist","整理本周目标与里程碑"),
                    ("heading","稍后处理"),("bulletList","记录暂时没有时间完成的事项")])]),
            ("0008","读书笔记","book.open.fill","书籍信息、核心观点、金句摘录与行动启发。",
                vec![rich(&[("title","读书笔记"),("heading","书籍信息"),("bulletList","书名与作者"),
                    ("bulletList","阅读进度"),("heading","核心观点"),("body","用自己的话概括书中最重要的 2-3 个观点。"),
                    ("heading","金句摘录"),("blockQuote","在这里摘录触动你的句子。"),
                    ("heading","行动启发"),("checklist","一条可以立刻践行的启发")])]),
            ("0009","学习计划","graduationcap.fill","学习目标、每周安排、资源清单与进度检查。",
                vec![rich(&[("title","学习计划"),("heading","学习目标"),("body","明确要掌握的知识或技能，以及完成标准。"),
                    ("heading","每周安排")]),table(&[["周次","学习内容","产出"],["第 1 周","基础概念","笔记 + 练习"],["第 2 周","核心专题","小项目"]]),
                    rich(&[("heading","学习资源"),("bulletList","课程 / 书籍 / 文档链接"),
                    ("heading","进度检查"),("checklist","每周日复盘学习进度")])]),
            ("0010","需求文档","target.fill","背景目标、用户故事、功能范围与验收标准。",
                vec![rich(&[("title","需求文档"),("heading","背景与目标"),("body","描述要解决的问题、目标用户与预期收益。"),
                    ("heading","用户故事"),("bulletList","作为用户，我希望……以便……"),
                    ("heading","功能范围"),("checklist","必须包含的功能"),("bulletList","暂不包含的范围"),
                    ("heading","验收标准"),("numberedList","列出可验证的验收条件")]),
                    table(&[["阶段","负责人","时间"],["设计","待定","第 1 周"],["开发","待定","第 2-3 周"]])]),
            ("0011","OKR 目标管理","chart.bar.doc.horizontal.fill","季度目标、关键结果表、关键行动与复盘。",
                vec![rich(&[("title","OKR 目标管理"),("heading","目标 O1"),("body","用一句话描述本季度最想达成的目标。"),
                    ("heading","关键结果")]),table(&[["关键结果","目标值","当前进度"],["KR1","100%","0%"],["KR2","100%","0%"]]),
                    rich(&[("heading","关键行动"),("checklist","拆解本周要推进的行动"),
                    ("heading","复盘"),("blockQuote","定期回顾：进度如何？需要调整什么？")])]),
            ("0012","工作周报","briefcase.fill","本周完成、进行中、下周计划与风险支持。",
                vec![rich(&[("title","工作周报"),("heading","本周完成"),("bulletList","关键成果 1"),("bulletList","关键成果 2"),
                    ("heading","进行中"),("bulletList","事项与当前进度"),("heading","下周计划"),("checklist","下周重点目标"),
                    ("heading","风险与需要的支持"),("body","记录阻塞问题与协作需求。")])]),
            ("0013","旅行计划","map.fill","行程概览、每日行程表与行前准备清单。",
                vec![rich(&[("title","旅行计划"),("heading","行程概览"),("bulletList","目的地与日期"),
                    ("bulletList","同行伙伴与预算"),("heading","每日行程")]),
                    table(&[["日期","上午","下午"],["Day 1","出发","入住"],["Day 2","景点 A","景点 B"]]),
                    rich(&[("heading","行前清单"),("checklist","预订交通与住宿"),("checklist","证件、充电器与常用药品")])]),
            ("0014","面试记录","person.2.fill","记录面试问题、回答要点、复盘与跟进事项。",
                vec![rich(&[("title","面试记录"),("heading","基本信息"),("bulletList","公司 / 岗位 / 面试官"),
                    ("bulletList","面试时间与轮次"),("heading","面试问题"),("numberedList","记录被问到的问题"),
                    ("heading","回答要点与改进"),("body","哪些问题回答得好？哪些需要补充？"),
                    ("heading","跟进事项"),("checklist","发送感谢邮件或补充材料")])]),
            ("0015","知识卡片","lightbulb.fill","一页记录一个概念：定义、要点、例子与关联。",
                vec![rich(&[("title","知识卡片"),("heading","概念"),("body","用一句话说明它是什么。"),
                    ("heading","关键要点"),("bulletList","要点 1"),("bulletList","要点 2"),
                    ("heading","例子"),("blockQuote","举一个实际例子帮助理解。"),
                    ("heading","关联"),("bulletList","与哪些已有知识相关？")])]),
            ("0016","项目复盘","star.fill","回顾目标、结果、做得好的与待改进之处。",
                vec![rich(&[("title","项目复盘"),("heading","项目目标"),("body","最初的目标与成功标准。"),
                    ("heading","实际结果"),("bulletList","达成的结果与关键数据"),("heading","做得好的"),
                    ("bulletList","可以继续保持的做法"),("heading","待改进"),("bulletList","下次可以优化的地方"),
                    ("heading","行动项"),("checklist","把经验转化为下一次的行动")])]),
        ]
    } else {
        vec![
            ("0001","Meeting Notes","person.2.fill","Agenda, attendees, discussion notes, and action items.",
                vec![rich(&[("title","Meeting Notes"),("heading","Attendees"),("bulletList","Participant 1"),
                    ("heading","Agenda & Decisions"),("body",""),("heading","Action Items"),("checklist","Follow up on next steps")])]),
            ("0002","Daily Journal","sun.max.fill","Morning priorities, reflections, and gratitude.",
                vec![rich(&[("title","Daily Journal"),("heading","Top Priorities"),("checklist","Most important task today"),
                    ("heading","Reflections"),("body","Capture a moment worth remembering."),("heading","Gratitude"),("bulletList","People or things to be thankful for")])]),
            ("0003","Project Brief","doc.richtext.fill","Goals, milestones table, risks, and stakeholders.",
                vec![rich(&[("title","Project Brief"),("heading","Objective"),("body","Describe the core outcome and scope."),
                    ("heading","Milestones")]),table(&[["Phase","Owner","Target"],["Discovery","TBD","Week 1"],["Launch","TBD","Week 4"]])]),
            ("0004","Cornell Notes","book.closed.fill","Cues, detailed lecture notes, and key summary.",
                vec![rich(&[("title","Cornell Notes"),("heading","Key Questions & Cues"),("bulletList","Core concept or question"),
                    ("heading","Detailed Notes"),("body",""),("heading","Summary"),("blockQuote","Key takeaway in 2-3 sentences.")])]),
            ("0005","Bug Report","ladybug.fill","Environment, repro steps, expected vs actual behavior.",
                vec![rich(&[("title","Bug Report"),("heading","Steps to Reproduce"),("numberedList","Open Note"),
                    ("heading","Expected vs Actual"),("body",""),("heading","Logs & Stack Trace"),("monostyled","// Paste diagnostic output here")])]),
            ("0006","Weekly Review","calendar.badge.checkmark","Wins, lessons learned, and next week's focus.",
                vec![rich(&[("title","Weekly Review"),("heading","Highlights & Wins"),("bulletList","Key milestone achieved"),
                    ("heading","Carry-Over Tasks"),("checklist","Plan next week's top 3 goals")])]),
            ("0007","To-Do List","checklist","Organize tasks by priority and check them off.",
                vec![rich(&[("title","To-Do List"),("heading","Today"),("checklist","Finish the most important task"),
                    ("checklist","Reply to mail and messages"),("heading","This Week"),("checklist","Plan the week's goals and milestones"),
                    ("heading","Later"),("bulletList","Capture items for when there is more time")])]),
            ("0008","Reading Notes","book.open.fill","Book details, key ideas, quotes, and takeaways.",
                vec![rich(&[("title","Reading Notes"),("heading","Book Details"),("bulletList","Title and author"),
                    ("bulletList","Reading progress"),("heading","Key Ideas"),("body","Summarize the 2-3 most important ideas in your own words."),
                    ("heading","Quotes"),("blockQuote","Capture a passage that resonated with you."),
                    ("heading","Takeaways"),("checklist","One idea to apply right away")])]),
            ("0009","Study Plan","graduationcap.fill","Learning goals, weekly schedule, resources, and checkpoints.",
                vec![rich(&[("title","Study Plan"),("heading","Learning Goal"),("body","Define the knowledge or skill to master and how you will know you are done."),
                    ("heading","Weekly Schedule")]),table(&[["Week","Topic","Output"],["Week 1","Fundamentals","Notes + exercises"],["Week 2","Core topics","Mini project"]]),
                    rich(&[("heading","Resources"),("bulletList","Courses, books, and docs"),
                    ("heading","Checkpoints"),("checklist","Review progress every Sunday")])]),
            ("0010","Product Requirements","target.fill","Background, user stories, scope, and acceptance criteria.",
                vec![rich(&[("title","Product Requirements"),("heading","Background & Goal"),("body","Describe the problem, target users, and expected outcome."),
                    ("heading","User Stories"),("bulletList","As a user, I want ... so that ..."),
                    ("heading","Scope"),("checklist","Must-have features"),("bulletList","Out of scope"),
                    ("heading","Acceptance Criteria"),("numberedList","List verifiable acceptance conditions")]),
                    table(&[["Phase","Owner","Target"],["Design","TBD","Week 1"],["Build","TBD","Week 2-3"]])]),
            ("0011","OKR Planner","chart.bar.doc.horizontal.fill","Objectives, key results table, actions, and check-ins.",
                vec![rich(&[("title","OKR Planner"),("heading","Objective O1"),("body","Describe the single most important goal for this quarter."),
                    ("heading","Key Results")]),table(&[["Key Result","Target","Progress"],["KR1","100%","0%"],["KR2","100%","0%"]]),
                    rich(&[("heading","Key Actions"),("checklist","Break down this week's actions"),
                    ("heading","Check-in"),("blockQuote","Review regularly: what is the progress and what needs to change?")])]),
            ("0012","Weekly Work Report","briefcase.fill","Done this week, in progress, next week, and risks.",
                vec![rich(&[("title","Weekly Work Report"),("heading","Done This Week"),("bulletList","Highlight 1"),("bulletList","Highlight 2"),
                    ("heading","In Progress"),("bulletList","Items and current progress"),("heading","Next Week"),("checklist","Top priorities for next week"),
                    ("heading","Risks & Support"),("body","Note blockers and where help is needed.")])]),
            ("0013","Trip Planner","map.fill","Overview, daily itinerary table, and packing checklist.",
                vec![rich(&[("title","Trip Planner"),("heading","Overview"),("bulletList","Destination and dates"),
                    ("bulletList","Companions and budget"),("heading","Daily Itinerary")]),
                    table(&[["Day","Morning","Afternoon"],["Day 1","Depart","Check in"],["Day 2","Spot A","Spot B"]]),
                    rich(&[("heading","Before You Go"),("checklist","Book transport and stay"),("checklist","ID, chargers, and medicine")])]),
            ("0014","Interview Notes","person.2.fill","Questions asked, answer notes, review, and follow-ups.",
                vec![rich(&[("title","Interview Notes"),("heading","Basics"),("bulletList","Company / Role / Interviewer"),
                    ("bulletList","Date and round"),("heading","Questions"),("numberedList","Write down the questions asked"),
                    ("heading","Answers & Improvements"),("body","Which answers went well? What needs more detail?"),
                    ("heading","Follow-ups"),("checklist","Send a thank-you note or extra materials")])]),
            ("0015","Knowledge Card","lightbulb.fill","One concept per page: definition, points, example, links.",
                vec![rich(&[("title","Knowledge Card"),("heading","Concept"),("body","Explain what it is in one sentence."),
                    ("heading","Key Points"),("bulletList","Point 1"),("bulletList","Point 2"),
                    ("heading","Example"),("blockQuote","Give a concrete example to aid understanding."),
                    ("heading","Connections"),("bulletList","What existing knowledge does it relate to?")])]),
            ("0016","Retrospective","star.fill","Review goals, results, what worked, and what to improve.",
                vec![rich(&[("title","Retrospective"),("heading","Goal"),("body","The original goal and success criteria."),
                    ("heading","Results"),("bulletList","Outcomes and key numbers"),("heading","What Went Well"),
                    ("bulletList","Practices worth keeping"),("heading","What to Improve"),("bulletList","Ideas for next time"),
                    ("heading","Action Items"),("checklist","Turn lessons into the next action")])]),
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
    for (suffix,name,icon,description,segments) in specifications(false) {
        // Canonical UUID form; matches the 12-character last group used by legacy seeds.
        let number = suffix.parse::<u32>().unwrap_or(0);
        let id = format!("A0000000-0000-4000-8000-{number:012}");
        let exists: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM templates WHERE id=?1)", [&id], |row| row.get(0),
        )?;
        if exists {
            continue;
        }
        super::store(conn,&json!({
            "id":id,
            "name":name,"icon":icon,"description":description,"isBuiltIn":true,
            "document":{"schemaVersion":1,"segments":segments},"attachments":[]
        }))?;
    }
    Ok(())
}