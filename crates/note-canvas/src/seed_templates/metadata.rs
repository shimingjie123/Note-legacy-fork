//! Gallery strings come from DrawioTemplateGallerySheet.localizedMeta, while
//! persisted titles/icons come from DrawioBuiltInTemplate and DrawioStudioStore.
use serde_json::{json, Value};

#[derive(Clone, Copy)]
pub(super) enum Kind {
    BlankCanvas,
    ScientificPipeline,
    MultiAgentDag,
    LayeredSystemArchitecture,
    ResearchPaperMethodology,
    SwimlaneProtocol,
    BasicFlowchart,
    BusinessFlowchart,
    SwimlaneFlow,
    SequenceDiagram,
    StateDiagram,
    OrgChartFlow,
}

impl Kind {
    pub(super) const ALL: [Self; 12] = [
        Self::BlankCanvas, Self::ScientificPipeline, Self::MultiAgentDag,
        Self::LayeredSystemArchitecture, Self::ResearchPaperMethodology, Self::SwimlaneProtocol,
        Self::BasicFlowchart, Self::BusinessFlowchart, Self::SwimlaneFlow,
        Self::SequenceDiagram, Self::StateDiagram, Self::OrgChartFlow,
    ];

    pub(super) fn parse(value: &str) -> Result<Self, String> {
        Self::ALL.into_iter().find(|kind| kind.id() == value)
            .ok_or_else(|| format!("Unknown Pad template: {value}"))
    }

    fn id(self) -> &'static str {
        match self {
            Self::BlankCanvas => "blankCanvas",
            Self::ScientificPipeline => "scientificPipeline",
            Self::MultiAgentDag => "multiAgentDAG",
            Self::LayeredSystemArchitecture => "layeredSystemArchitecture",
            Self::ResearchPaperMethodology => "researchPaperMethodology",
            Self::SwimlaneProtocol => "swimlaneProtocol",
            Self::BasicFlowchart => "basicFlowchart",
            Self::BusinessFlowchart => "businessFlowchart",
            Self::SwimlaneFlow => "swimlaneFlow",
            Self::SequenceDiagram => "sequenceDiagram",
            Self::StateDiagram => "stateDiagram",
            Self::OrgChartFlow => "orgChartFlow",
        }
    }

    pub(super) fn metadata(self, english: bool) -> Value {
        let (chinese_title, english_title, chinese_subtitle, english_subtitle) = match self {
            Self::BlankCanvas => (
                "空白节点流图", "Blank Node Flow",
                "纯净点阵节点流图画布，任意形状均可绑定笔记",
                "Clean infinite Node Flow canvas with universal shape-to-note binding",
            ),
            Self::ScientificPipeline => (
                "科研方法流水线 (MathJax)", "Scientific Paper Pipeline (MathJax)",
                "包含 LaTeX 公式与阶段模块的论文级流程图",
                "Publication-ready figure with LaTeX equations & stage modules",
            ),
            Self::MultiAgentDag => (
                "多智能体编排 DAG", "Multi-Agent Orchestrator DAG",
                "规划器 → 并行工作流 → 验证器闭环 DAG",
                "Planner → Parallel Workers → Verifier closed-loop DAG",
            ),
            Self::LayeredSystemArchitecture => (
                "分层系统架构图", "Layered System Architecture",
                "展现层、核心引擎与存储层清晰分层",
                "Presentation, Core Engine, and Storage layers",
            ),
            Self::ResearchPaperMethodology => (
                "研究方法与消融实验", "Research Methodology & Ablation",
                "问题定义、核心方法创新与评估指标矩阵",
                "Problem formulation, core methodology, and evaluation matrix",
            ),
            Self::SwimlaneProtocol => (
                "跨模块泳道协议流", "Cross-Module Swimlane Flow",
                "多角色泳道与清晰的正交消息路由",
                "Multi-actor swimlanes with orthogonal message routing",
            ),
            Self::BasicFlowchart => (
                "基本流程图", "Basic Flowchart",
                "开始、处理、判断与结束的标准流程",
                "Standard start, process, decision and end flow",
            ),
            Self::BusinessFlowchart => (
                "业务流程图", "Business Process Flow",
                "从下单、审核到发货签收的端到端业务流",
                "End-to-end order, review, fulfillment and sign-off flow",
            ),
            Self::SwimlaneFlow => (
                "跨部门泳道图", "Cross-Functional Swimlane",
                "客户、销售与交付团队的职责与协作路径",
                "Responsibilities across customer, sales and delivery lanes",
            ),
            Self::SequenceDiagram => (
                "交互时序图", "Sequence Diagram",
                "用户、前端、服务与数据库之间的调用时序",
                "Message order across user, app, service and database",
            ),
            Self::StateDiagram => (
                "状态流转图", "State Machine Diagram",
                "内容从草稿、审核到发布归档的状态变化",
                "States and transitions from draft to published and archived",
            ),
            Self::OrgChartFlow => (
                "组织架构图", "Organization Chart",
                "自上而下展示部门、团队与汇报关系",
                "Top-down view of departments, teams and reporting lines",
            ),
        };
        json!({
            "id": self.id(),
            "title": if english { english_title } else { chinese_title },
            "subtitle": if english { english_subtitle } else { chinese_subtitle },
            "icon": self.gallery_icon(), "accentHex": self.accent_hex()
        })
    }

    pub(super) fn build_title(self, english: bool) -> &'static str {
        match (self, english) {
            (Self::BlankCanvas, false) => "未命名节点流图",
            (Self::BlankCanvas, true) => "Untitled Node Flow",
            (Self::ScientificPipeline, false) => "科研方法流水线 (MathJax)",
            (Self::ScientificPipeline, true) => "Scientific Paper Pipeline (MathJax)",
            (Self::MultiAgentDag, false) => "多智能体编排 DAG",
            (Self::MultiAgentDag, true) => "Multi-Agent Orchestrator DAG",
            (Self::LayeredSystemArchitecture, false) => "分层系统架构图",
            (Self::LayeredSystemArchitecture, true) => "Layered System Architecture",
            (Self::ResearchPaperMethodology, false) => "研究方法与消融实验",
            (Self::ResearchPaperMethodology, true) => "Research Methodology & Ablation",
            (Self::SwimlaneProtocol, false) => "跨模块泳道协议流",
            (Self::SwimlaneProtocol, true) => "Cross-Module Swimlane Flow",
            (Self::BasicFlowchart, false) => "基本流程图",
            (Self::BasicFlowchart, true) => "Basic Flowchart",
            (Self::BusinessFlowchart, false) => "业务流程图",
            (Self::BusinessFlowchart, true) => "Business Process Flow",
            (Self::SwimlaneFlow, false) => "跨部门泳道图",
            (Self::SwimlaneFlow, true) => "Cross-Functional Swimlane",
            (Self::SequenceDiagram, false) => "交互时序图",
            (Self::SequenceDiagram, true) => "Sequence Diagram",
            (Self::StateDiagram, false) => "状态流转图",
            (Self::StateDiagram, true) => "State Machine Diagram",
            (Self::OrgChartFlow, false) => "组织架构图",
            (Self::OrgChartFlow, true) => "Organization Chart",
        }
    }

    fn gallery_icon(self) -> &'static str {
        match self {
            Self::BlankCanvas => "square.dashed",
            Self::ScientificPipeline => "function",
            Self::MultiAgentDag => "point.3.connected.trianglepath.dotted",
            Self::LayeredSystemArchitecture => "square.3.layers.3d",
            Self::ResearchPaperMethodology => "sparkles.rectangle.stack",
            Self::SwimlaneProtocol => "rectangle.split.3x1",
            Self::BasicFlowchart => "rectangle.3.group",
            Self::BusinessFlowchart => "arrow.triangle.branch",
            Self::SwimlaneFlow => "rectangle.split.3x1",
            Self::SequenceDiagram => "arrow.up.arrow.down",
            Self::StateDiagram => "arrow.triangle.2.circlepath",
            Self::OrgChartFlow => "person.3",
        }
    }

    pub(super) fn build_icon(self) -> &'static str {
        match self {
            Self::BlankCanvas => "square.on.circle",
            _ => self.gallery_icon(),
        }
    }

    pub(super) fn accent_hex(self) -> &'static str {
        match self {
            Self::BlankCanvas => "#F08705",
            Self::ScientificPipeline => "#2563EB",
            Self::MultiAgentDag => "#7C3AED",
            Self::LayeredSystemArchitecture => "#0D9488",
            Self::ResearchPaperMethodology => "#EA580C",
            Self::SwimlaneProtocol => "#0284C7",
            Self::BasicFlowchart => "#3370FF",
            Self::BusinessFlowchart => "#00A870",
            Self::SwimlaneFlow => "#7B61FF",
            Self::SequenceDiagram => "#0EA5E9",
            Self::StateDiagram => "#FF8800",
            Self::OrgChartFlow => "#E11D48",
        }
    }
}

pub(super) fn is_english(payload: &Value) -> Result<bool, String> {
    let language = match payload.get("language") {
        None | Some(Value::Null) => return Ok(true),
        Some(Value::String(value)) => value.trim().to_lowercase(),
        Some(_) => return Err("language must be a string.".into()),
    };
    // AppLanguage.fromStorageString's explicit Chinese aliases. English aliases
    // and unresolved/system/unknown values use the documented pure English fallback.
    Ok(!matches!(language.as_str(),
        "zhhans" | "zh-hans" | "zh_hans" | "zh" | "zh-cn" | "zh_cn"
        | "zh-hant" | "zh_hant" | "chinese" | "cn"
    ))
}
