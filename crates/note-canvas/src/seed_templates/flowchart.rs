//! Feishu-style flowchart templates: standard flow shapes, swimlanes,
//! sequence messages, state transitions and org charts.
use std::collections::BTreeMap;

use super::metadata::Kind;
use crate::xml::escape_attribute as escape;

#[derive(Clone, Copy)]
pub(super) enum Shape {
    Terminator,
    Process,
    Decision,
    Data,
    StartDot,
    EndRing,
}

#[derive(Clone, Copy)]
pub(super) enum Tone {
    Blue,
    Violet,
    Emerald,
    Amber,
    Rose,
    Sky,
    Slate,
    Teal,
}

impl Tone {
    fn colors(self) -> (&'static str, &'static str) {
        match self {
            Self::Blue => ("#EEF3FF", "#3370FF"),
            Self::Violet => ("#F3F0FF", "#7B61FF"),
            Self::Emerald => ("#E9FAF2", "#00A870"),
            Self::Amber => ("#FFF4E5", "#FF8800"),
            Self::Rose => ("#FEF0F0", "#F54A45"),
            Self::Sky => ("#E8F6FD", "#0EA5E9"),
            Self::Slate => ("#F1F5F9", "#64748B"),
            Self::Teal => ("#E6FAF7", "#00B8A9"),
        }
    }
}

#[derive(Clone, Copy)]
pub(super) enum EdgeKind {
    Solid,
    Dashed,
    Link,
    Message,
    MessageDashed,
}

#[derive(Clone, Copy)]
pub(super) enum EdgeRoute {
    Cells { source: &'static str, target: &'static str },
    Points { from: (i32, i32), to: (i32, i32) },
}

pub(super) struct Node {
    pub cell_id: &'static str,
    pub title: &'static str,
    pub label: &'static str,
    pub body: &'static str,
    pub shape: Shape,
    pub tone: Tone,
    pub rect: [i32; 4],
}

pub(super) struct Edge {
    pub cell_id: &'static str,
    pub label: &'static str,
    pub kind: EdgeKind,
    pub route: EdgeRoute,
}

pub(super) struct Lane {
    pub cell_id: &'static str,
    pub title: &'static str,
    pub tone: Tone,
    pub rect: [i32; 4],
}

#[derive(Clone, Copy)]
pub(super) enum ExtraShape {
    LifeLine,
    Activation,
}

pub(super) struct Extra {
    pub cell_id: &'static str,
    pub shape: ExtraShape,
    pub rect: [i32; 4],
}

pub(super) struct FlowchartSpec {
    pub page_name: &'static str,
    pub page_size: [u32; 2],
    pub lanes: &'static [Lane],
    pub extras: &'static [Extra],
    pub nodes: &'static [Node],
    pub edges: &'static [Edge],
}

pub(super) fn specification(kind: Kind) -> Option<&'static FlowchartSpec> {
    match kind {
        Kind::BasicFlowchart => Some(&BASIC),
        Kind::BusinessFlowchart => Some(&BUSINESS),
        Kind::SwimlaneFlow => Some(&SWIMLANE),
        Kind::SequenceDiagram => Some(&SEQUENCE),
        Kind::StateDiagram => Some(&STATE),
        Kind::OrgChartFlow => Some(&ORG_CHART),
        _ => None,
    }
}

const BASIC: FlowchartSpec = FlowchartSpec {
    page_name: "Basic Flowchart",
    page_size: [1400, 920],
    lanes: &[],
    extras: &[],
    nodes: &[
        Node { cell_id: "start", title: "开始", label: "<b>开始</b>", body: "", shape: Shape::Terminator, tone: Tone::Blue, rect: [560, 60, 180, 52] },
        Node { cell_id: "input", title: "填写申请信息", label: "<b>填写申请信息</b>", body: "录入申请人、事项类型、所需资源与期望完成时间。", shape: Shape::Data, tone: Tone::Sky, rect: [520, 160, 260, 64] },
        Node { cell_id: "submit", title: "提交审批", label: "<b>提交审批</b>", body: "校验必填项后提交给直属负责人审批。", shape: Shape::Process, tone: Tone::Blue, rect: [530, 280, 240, 68] },
        Node { cell_id: "review", title: "负责人审核", label: "<b>负责人审核</b>", body: "负责人核对申请内容与预算、资源安排。", shape: Shape::Process, tone: Tone::Violet, rect: [530, 400, 240, 68] },
        Node { cell_id: "decide", title: "审批是否通过？", label: "审批是否通过？", body: "根据审核意见判断是否通过申请。", shape: Shape::Decision, tone: Tone::Amber, rect: [555, 520, 190, 110] },
        Node { cell_id: "revise", title: "修改申请", label: "<b>修改申请</b>", body: "按驳回意见补充材料并重新提交。", shape: Shape::Process, tone: Tone::Rose, rect: [880, 540, 190, 68] },
        Node { cell_id: "execute", title: "执行并归档", label: "<b>执行并归档</b>", body: "按审批结果执行事项，并归档相关记录。", shape: Shape::Process, tone: Tone::Emerald, rect: [530, 690, 240, 68] },
        Node { cell_id: "end", title: "结束", label: "<b>结束</b>", body: "", shape: Shape::Terminator, tone: Tone::Emerald, rect: [560, 800, 180, 52] },
    ],
    edges: &[
        Edge { cell_id: "e1", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "start", target: "input" } },
        Edge { cell_id: "e2", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "input", target: "submit" } },
        Edge { cell_id: "e3", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "submit", target: "review" } },
        Edge { cell_id: "e4", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "review", target: "decide" } },
        Edge { cell_id: "e5", label: "是", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "decide", target: "execute" } },
        Edge { cell_id: "e6", label: "否", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "decide", target: "revise" } },
        Edge { cell_id: "e7", label: "重新提交", kind: EdgeKind::Dashed, route: EdgeRoute::Cells { source: "revise", target: "submit" } },
        Edge { cell_id: "e8", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "execute", target: "end" } },
    ],
};

const BUSINESS: FlowchartSpec = FlowchartSpec {
    page_name: "Business Flowchart",
    page_size: [1400, 860],
    lanes: &[],
    extras: &[],
    nodes: &[
        Node { cell_id: "order", title: "客户下单", label: "<b>客户下单</b>", body: "客户在企业商城或客服渠道提交订单。", shape: Shape::Process, tone: Tone::Blue, rect: [80, 120, 190, 64] },
        Node { cell_id: "audit", title: "订单审核", label: "<b>订单审核</b>", body: "销售核对价格、折扣与客户信用。", shape: Shape::Data, tone: Tone::Sky, rect: [320, 120, 190, 64] },
        Node { cell_id: "stock", title: "库存检查", label: "<b>库存检查</b>", body: "仓储系统检查可售库存与锁定状态。", shape: Shape::Process, tone: Tone::Violet, rect: [560, 120, 190, 64] },
        Node { cell_id: "enough", title: "库存充足？", label: "库存充足？", body: "根据库存检查结果判断能否立即发货。", shape: Shape::Decision, tone: Tone::Amber, rect: [815, 97, 180, 110] },
        Node { cell_id: "ship", title: "安排发货", label: "<b>安排发货</b>", body: "生成出库单并安排物流发货。", shape: Shape::Process, tone: Tone::Emerald, rect: [820, 290, 170, 64] },
        Node { cell_id: "sign", title: "客户签收", label: "<b>客户签收</b>", body: "客户确认收货并完成验收。", shape: Shape::Process, tone: Tone::Teal, rect: [820, 430, 170, 64] },
        Node { cell_id: "done", title: "完成", label: "<b>完成</b>", body: "", shape: Shape::Terminator, tone: Tone::Blue, rect: [815, 570, 180, 52] },
        Node { cell_id: "restock", title: "补货采购", label: "<b>补货采购</b>", body: "库存不足时通知供应商补货采购。", shape: Shape::Process, tone: Tone::Rose, rect: [520, 290, 200, 64] },
        Node { cell_id: "instock", title: "采购入库", label: "<b>采购入库</b>", body: "仓库验收入库后更新可用库存。", shape: Shape::Process, tone: Tone::Amber, rect: [520, 430, 200, 64] },
    ],
    edges: &[
        Edge { cell_id: "e1", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "order", target: "audit" } },
        Edge { cell_id: "e2", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "audit", target: "stock" } },
        Edge { cell_id: "e3", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "stock", target: "enough" } },
        Edge { cell_id: "e4", label: "是", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "enough", target: "ship" } },
        Edge { cell_id: "e5", label: "否", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "enough", target: "restock" } },
        Edge { cell_id: "e6", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "restock", target: "instock" } },
        Edge { cell_id: "e7", label: "补货完成", kind: EdgeKind::Dashed, route: EdgeRoute::Cells { source: "instock", target: "stock" } },
        Edge { cell_id: "e8", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "ship", target: "sign" } },
        Edge { cell_id: "e9", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "sign", target: "done" } },
    ],
};

const SWIMLANE: FlowchartSpec = FlowchartSpec {
    page_name: "Swimlane Flow",
    page_size: [1600, 820],
    lanes: &[
        Lane { cell_id: "lane-customer", title: "客户", tone: Tone::Blue, rect: [100, 60, 1300, 190] },
        Lane { cell_id: "lane-sales", title: "销售顾问", tone: Tone::Violet, rect: [100, 250, 1300, 190] },
        Lane { cell_id: "lane-delivery", title: "交付团队", tone: Tone::Emerald, rect: [100, 440, 1300, 190] },
    ],
    extras: &[],
    nodes: &[
        Node { cell_id: "c1", title: "提交需求", label: "<b>提交需求</b>", body: "客户说明业务背景、目标与期望上线时间。", shape: Shape::Process, tone: Tone::Blue, rect: [280, 122, 180, 64] },
        Node { cell_id: "c2", title: "确认方案", label: "<b>确认方案</b>", body: "客户评审方案与报价，确认合作范围。", shape: Shape::Process, tone: Tone::Blue, rect: [800, 122, 180, 64] },
        Node { cell_id: "c3", title: "验收签字", label: "<b>验收签字</b>", body: "客户验收交付成果并签署验收单。", shape: Shape::Process, tone: Tone::Blue, rect: [1110, 122, 180, 64] },
        Node { cell_id: "s1", title: "需求评估", label: "<b>需求评估</b>", body: "销售顾问评估可行性、范围与关键约束。", shape: Shape::Process, tone: Tone::Violet, rect: [440, 312, 180, 64] },
        Node { cell_id: "s2", title: "报价与签约", label: "<b>报价与签约</b>", body: "输出报价单并推进合同签署。", shape: Shape::Process, tone: Tone::Violet, rect: [670, 312, 180, 64] },
        Node { cell_id: "d1", title: "项目实施", label: "<b>项目实施</b>", body: "交付团队按计划完成部署与配置。", shape: Shape::Process, tone: Tone::Emerald, rect: [640, 502, 180, 64] },
        Node { cell_id: "d2", title: "交付培训", label: "<b>交付培训</b>", body: "为客户团队进行操作培训并移交资料。", shape: Shape::Process, tone: Tone::Emerald, rect: [900, 502, 180, 64] },
    ],
    edges: &[
        Edge { cell_id: "e1", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "c1", target: "s1" } },
        Edge { cell_id: "e2", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "s1", target: "s2" } },
        Edge { cell_id: "e3", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "s2", target: "c2" } },
        Edge { cell_id: "e4", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "c2", target: "d1" } },
        Edge { cell_id: "e5", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "d1", target: "d2" } },
        Edge { cell_id: "e6", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "d2", target: "c3" } },
    ],
};

const SEQUENCE: FlowchartSpec = FlowchartSpec {
    page_name: "Sequence Diagram",
    page_size: [1400, 860],
    lanes: &[],
    extras: &[
        Extra { cell_id: "life-u", shape: ExtraShape::LifeLine, rect: [209, 126, 2, 620] },
        Extra { cell_id: "life-web", shape: ExtraShape::LifeLine, rect: [509, 126, 2, 620] },
        Extra { cell_id: "life-api", shape: ExtraShape::LifeLine, rect: [809, 126, 2, 620] },
        Extra { cell_id: "life-db", shape: ExtraShape::LifeLine, rect: [1109, 126, 2, 620] },
        Extra { cell_id: "act-web", shape: ExtraShape::Activation, rect: [504, 262, 12, 310] },
        Extra { cell_id: "act-api", shape: ExtraShape::Activation, rect: [804, 342, 12, 170] },
        Extra { cell_id: "act-db", shape: ExtraShape::Activation, rect: [1104, 352, 12, 80] },
    ],
    nodes: &[
        Node { cell_id: "u", title: "用户", label: "<b>用户</b>", body: "发起操作并查看结果。", shape: Shape::Process, tone: Tone::Blue, rect: [120, 70, 180, 56] },
        Node { cell_id: "web", title: "前端应用", label: "<b>前端应用</b>", body: "收集输入、调用接口并展示状态。", shape: Shape::Process, tone: Tone::Sky, rect: [420, 70, 180, 56] },
        Node { cell_id: "api", title: "后端服务", label: "<b>后端服务</b>", body: "校验业务规则、处理请求并返回结果。", shape: Shape::Process, tone: Tone::Violet, rect: [720, 70, 180, 56] },
        Node { cell_id: "db", title: "数据库", label: "<b>数据库</b>", body: "持久化业务数据并返回查询结果。", shape: Shape::Process, tone: Tone::Emerald, rect: [1020, 70, 180, 56] },
    ],
    edges: &[
        Edge { cell_id: "m1", label: "1. 提交订单", kind: EdgeKind::Message, route: EdgeRoute::Points { from: (210, 200), to: (510, 200) } },
        Edge { cell_id: "m2", label: "2. 创建订单请求", kind: EdgeKind::Message, route: EdgeRoute::Points { from: (510, 280), to: (810, 280) } },
        Edge { cell_id: "m3", label: "3. 写入订单", kind: EdgeKind::Message, route: EdgeRoute::Points { from: (810, 360), to: (1110, 360) } },
        Edge { cell_id: "m4", label: "4. 返回订单号", kind: EdgeKind::MessageDashed, route: EdgeRoute::Points { from: (1110, 440), to: (810, 440) } },
        Edge { cell_id: "m5", label: "5. 返回创建结果", kind: EdgeKind::MessageDashed, route: EdgeRoute::Points { from: (810, 520), to: (510, 520) } },
        Edge { cell_id: "m6", label: "6. 展示下单成功", kind: EdgeKind::MessageDashed, route: EdgeRoute::Points { from: (510, 600), to: (210, 600) } },
    ],
};

const STATE: FlowchartSpec = FlowchartSpec {
    page_name: "State Diagram",
    page_size: [1400, 760],
    lanes: &[],
    extras: &[],
    nodes: &[
        Node { cell_id: "start", title: "开始", label: "", body: "", shape: Shape::StartDot, tone: Tone::Slate, rect: [120, 180, 22, 22] },
        Node { cell_id: "draft", title: "草稿", label: "<b>草稿</b>", body: "内容编辑中，尚未提交审核。", shape: Shape::Process, tone: Tone::Blue, rect: [210, 157, 160, 68] },
        Node { cell_id: "review", title: "待审核", label: "<b>待审核</b>", body: "等待审核人处理。", shape: Shape::Process, tone: Tone::Amber, rect: [450, 157, 160, 68] },
        Node { cell_id: "published", title: "已发布", label: "<b>已发布</b>", body: "内容正式发布并对读者可见。", shape: Shape::Process, tone: Tone::Emerald, rect: [780, 157, 180, 68] },
        Node { cell_id: "rejected", title: "已驳回", label: "<b>已驳回</b>", body: "审核未通过，需修改后重新提交。", shape: Shape::Process, tone: Tone::Rose, rect: [450, 340, 180, 68] },
        Node { cell_id: "archived", title: "已归档", label: "<b>已归档</b>", body: "内容下线并归档保存。", shape: Shape::Process, tone: Tone::Slate, rect: [780, 340, 180, 68] },
        Node { cell_id: "end", title: "结束", label: "", body: "", shape: Shape::EndRing, tone: Tone::Slate, rect: [1160, 177, 28, 28] },
    ],
    edges: &[
        Edge { cell_id: "e1", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "start", target: "draft" } },
        Edge { cell_id: "e2", label: "提交审核", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "draft", target: "review" } },
        Edge { cell_id: "e3", label: "通过", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "review", target: "published" } },
        Edge { cell_id: "e4", label: "驳回", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "review", target: "rejected" } },
        Edge { cell_id: "e5", label: "重新编辑", kind: EdgeKind::Dashed, route: EdgeRoute::Cells { source: "rejected", target: "draft" } },
        Edge { cell_id: "e6", label: "下线归档", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "published", target: "archived" } },
        Edge { cell_id: "e7", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "published", target: "end" } },
        Edge { cell_id: "e8", label: "", kind: EdgeKind::Solid, route: EdgeRoute::Cells { source: "archived", target: "end" } },
    ],
};

const ORG_CHART: FlowchartSpec = FlowchartSpec {
    page_name: "Org Chart",
    page_size: [1600, 820],
    lanes: &[],
    extras: &[],
    nodes: &[
        Node { cell_id: "ceo", title: "总经理", label: "<b>总经理</b>", body: "统筹公司战略与整体经营目标。", shape: Shape::Process, tone: Tone::Blue, rect: [700, 80, 200, 64] },
        Node { cell_id: "prod", title: "产品部", label: "<b>产品部</b>", body: "负责产品规划、设计与用户体验。", shape: Shape::Process, tone: Tone::Sky, rect: [300, 260, 180, 60] },
        Node { cell_id: "rd", title: "研发部", label: "<b>研发部</b>", body: "负责技术架构、研发交付与质量保障。", shape: Shape::Process, tone: Tone::Violet, rect: [700, 260, 180, 60] },
        Node { cell_id: "mkt", title: "市场部", label: "<b>市场部</b>", body: "负责品牌宣传、市场拓展与客户增长。", shape: Shape::Process, tone: Tone::Emerald, rect: [1100, 260, 180, 60] },
        Node { cell_id: "design", title: "设计组", label: "<b>设计组</b>", body: "负责交互设计与视觉规范。", shape: Shape::Process, tone: Tone::Sky, rect: [280, 440, 150, 56] },
        Node { cell_id: "fe", title: "前端组", label: "<b>前端组</b>", body: "负责 Web 与客户端界面开发。", shape: Shape::Process, tone: Tone::Violet, rect: [500, 440, 150, 56] },
        Node { cell_id: "be", title: "后端组", label: "<b>后端组</b>", body: "负责服务端接口、数据与基础架构。", shape: Shape::Process, tone: Tone::Violet, rect: [700, 440, 150, 56] },
        Node { cell_id: "qa", title: "测试组", label: "<b>测试组</b>", body: "负责自动化测试与发布质量把关。", shape: Shape::Process, tone: Tone::Violet, rect: [900, 440, 150, 56] },
    ],
    edges: &[
        Edge { cell_id: "e1", label: "", kind: EdgeKind::Link, route: EdgeRoute::Cells { source: "ceo", target: "prod" } },
        Edge { cell_id: "e2", label: "", kind: EdgeKind::Link, route: EdgeRoute::Cells { source: "ceo", target: "rd" } },
        Edge { cell_id: "e3", label: "", kind: EdgeKind::Link, route: EdgeRoute::Cells { source: "ceo", target: "mkt" } },
        Edge { cell_id: "e4", label: "", kind: EdgeKind::Link, route: EdgeRoute::Cells { source: "prod", target: "design" } },
        Edge { cell_id: "e5", label: "", kind: EdgeKind::Link, route: EdgeRoute::Cells { source: "rd", target: "fe" } },
        Edge { cell_id: "e6", label: "", kind: EdgeKind::Link, route: EdgeRoute::Cells { source: "rd", target: "be" } },
        Edge { cell_id: "e7", label: "", kind: EdgeKind::Link, route: EdgeRoute::Cells { source: "rd", target: "qa" } },
    ],
};

const SOLID_EDGE: &str = "edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#64748B;strokeWidth=1.6;endArrow=block;endFill=1;fontSize=11;fontColor=#475569;labelBackgroundColor=#FFFFFF;fontFamily=PingFang SC;";
const DASHED_EDGE: &str = "edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=auto;html=1;dashed=1;dashPattern=6 4;strokeColor=#64748B;strokeWidth=1.6;endArrow=block;endFill=1;fontSize=11;fontColor=#475569;labelBackgroundColor=#FFFFFF;fontFamily=PingFang SC;";
const LINK_EDGE: &str = "edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;strokeColor=#94A3B8;strokeWidth=1.6;endArrow=none;startArrow=none;";
const MESSAGE_EDGE: &str = "edgeStyle=none;html=1;strokeColor=#475569;strokeWidth=1.5;endArrow=block;endFill=1;fontSize=11;fontColor=#334155;labelBackgroundColor=#FFFFFF;fontFamily=PingFang SC;";
const MESSAGE_DASHED_EDGE: &str = "edgeStyle=none;html=1;dashed=1;dashPattern=6 4;strokeColor=#475569;strokeWidth=1.5;endArrow=block;endFill=1;fontSize=11;fontColor=#334155;labelBackgroundColor=#FFFFFF;fontFamily=PingFang SC;";

fn edge_style(spec: &FlowchartSpec, edge: &Edge) -> String {
    let base = match edge.kind {
        EdgeKind::Solid => SOLID_EDGE,
        EdgeKind::Dashed => DASHED_EDGE,
        EdgeKind::Link => LINK_EDGE,
        EdgeKind::Message => MESSAGE_EDGE,
        EdgeKind::MessageDashed => MESSAGE_DASHED_EDGE,
    };
    match (spec.page_name, edge.cell_id) {
        // Route the rejection loop back around the right side so it never crosses the diamond.
        ("Basic Flowchart", "e7") => format!("{base}exitX=1;exitY=0.5;entryX=1;entryY=0.5;"),
        // Restock returns along the left side to the stock check.
        ("Business Flowchart", "e7") => format!("{base}exitX=0;exitY=0.5;entryX=0;entryY=0.5;"),
        // Rejected drafts loop underneath the review state.
        ("State Diagram", "e5") => format!("{base}exitX=0.5;exitY=1;entryX=0.5;entryY=1;"),
        _ => base.to_owned(),
    }
}

fn node_style(shape: Shape, tone: Tone) -> String {
    let (fill, stroke) = tone.colors();
    match shape {
        Shape::Terminator => format!("rounded=1;arcSize=50;whiteSpace=wrap;html=1;fillColor={fill};strokeColor={stroke};fontColor=#1E293B;strokeWidth=1.6;fontSize=13;fontFamily=PingFang SC;spacing=4;"),
        Shape::Process => format!("rounded=1;arcSize=16;whiteSpace=wrap;html=1;fillColor={fill};strokeColor={stroke};fontColor=#1E293B;strokeWidth=1.6;fontSize=13;fontFamily=PingFang SC;spacing=6;"),
        Shape::Decision => format!("rhombus;whiteSpace=wrap;html=1;fillColor={fill};strokeColor={stroke};fontColor=#1E293B;strokeWidth=1.6;fontSize=12;fontFamily=PingFang SC;"),
        Shape::Data => format!("shape=parallelogram;perimeter=parallelogramPerimeter;whiteSpace=wrap;html=1;fixedSize=1;size=16;fillColor={fill};strokeColor={stroke};fontColor=#1E293B;strokeWidth=1.6;fontSize=13;fontFamily=PingFang SC;"),
        Shape::StartDot => format!("ellipse;whiteSpace=wrap;html=1;fillColor={stroke};strokeColor={stroke};strokeWidth=1;"),
        Shape::EndRing => format!("ellipse;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor={stroke};strokeWidth=4;"),
    }
}

fn geometry(rect: [i32; 4]) -> String {
    let [x, y, width, height] = rect;
    format!("<mxGeometry x=\"{x}\" y=\"{y}\" width=\"{width}\" height=\"{height}\" as=\"geometry\" />")
}

pub(super) fn render_xml(spec: &FlowchartSpec, note_ids: &BTreeMap<String, String>) -> String {
    let mut cells = vec![
        "        <mxCell id=\"0\" />".to_owned(),
        "        <mxCell id=\"1\" parent=\"0\" />".to_owned(),
    ];
    for lane in spec.lanes {
        let (fill, stroke) = lane.tone.colors();
        let lane_style = escape("rounded=0;whiteSpace=wrap;html=1;fillColor=#F8FAFC;strokeColor=#E2E8F0;strokeWidth=1;");
        let label_style = escape(&format!("rounded=0;whiteSpace=wrap;html=1;fillColor={fill};strokeColor={stroke};fontColor=#334155;strokeWidth=1;fontStyle=1;fontSize=13;fontFamily=PingFang SC;"));
        let id = escape(lane.cell_id);
        let title = escape(lane.title);
        let [x, y, width, height] = lane.rect;
        let head_width = 118;
        cells.push(format!(
            "        <mxCell id=\"{id}\" value=\"\" style=\"{lane_style}\" vertex=\"1\" parent=\"1\">\n          {}\n        </mxCell>",
            geometry([x, y, width, height])
        ));
        cells.push(format!(
            "        <mxCell id=\"{id}-label\" value=\"{title}\" style=\"{label_style}\" vertex=\"1\" parent=\"1\">\n          {}\n        </mxCell>",
            geometry([x, y, head_width, height])
        ));
    }
    for extra in spec.extras {
        let style = match extra.shape {
            ExtraShape::LifeLine => escape("rounded=0;whiteSpace=wrap;html=1;fillColor=#CBD5E1;strokeColor=none;"),
            ExtraShape::Activation => escape("rounded=0;whiteSpace=wrap;html=1;fillColor=#DBEAFE;strokeColor=#3370FF;strokeWidth=1;"),
        };
        let id = escape(extra.cell_id);
        cells.push(format!(
            "        <mxCell id=\"{id}\" value=\"\" style=\"{style}\" vertex=\"1\" parent=\"1\">\n          {}\n        </mxCell>",
            geometry(extra.rect)
        ));
    }
    for node in spec.nodes {
        let cell_id = escape(node.cell_id);
        let label = escape(node.label);
        let style = escape(&node_style(node.shape, node.tone));
        let geometry = geometry(node.rect);
        let cell = match note_ids.get(node.cell_id) {
            Some(note_id) => format!(
                "        <UserObject label=\"{label}\" noteId=\"{}\" id=\"{cell_id}\">\n          <mxCell style=\"{style}\" vertex=\"1\" parent=\"1\">\n            {geometry}\n          </mxCell>\n        </UserObject>",
                escape(note_id)
            ),
            None => format!(
                "        <mxCell id=\"{cell_id}\" value=\"{label}\" style=\"{style}\" vertex=\"1\" parent=\"1\">\n          {geometry}\n        </mxCell>"
            ),
        };
        cells.push(cell);
    }
    for edge in spec.edges {
        let cell_id = escape(edge.cell_id);
        let label = escape(edge.label);
        let style = escape(&edge_style(spec, edge));
        let cell = match edge.route {
            EdgeRoute::Cells { source, target } => format!(
                "        <mxCell id=\"{cell_id}\" value=\"{label}\" style=\"{style}\" edge=\"1\" parent=\"1\" source=\"{}\" target=\"{}\">\n          <mxGeometry relative=\"1\" as=\"geometry\" />\n        </mxCell>",
                escape(source), escape(target)
            ),
            EdgeRoute::Points { from, to } => format!(
                "        <mxCell id=\"{cell_id}\" value=\"{label}\" style=\"{style}\" edge=\"1\" parent=\"1\">\n          <mxGeometry relative=\"1\" as=\"geometry\">\n            <mxPoint x=\"{}\" y=\"{}\" as=\"sourcePoint\" />\n            <mxPoint x=\"{}\" y=\"{}\" as=\"targetPoint\" />\n            <mxPoint x=\"0\" y=\"-12\" as=\"offset\" />\n          </mxGeometry>\n        </mxCell>",
                from.0, from.1, to.0, to.1
            ),
        };
        cells.push(cell);
    }
    let page_name = escape(spec.page_name);
    let [page_width, page_height] = spec.page_size;
    let cells = cells.join("\n");
    format!(
        r#"<mxfile host="Notes" version="32.7.4" type="device">
  <diagram id="page-1" name="{page_name}">
    <mxGraphModel dx="1420" dy="860" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" pageScale="1" pageWidth="{page_width}" pageHeight="{page_height}" math="1" shadow="0">
      <root>
{cells}
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>"#
    )
}