# Note 项目总纲（最高优先级）

> 本文件是 Note / Note 仓库的产品与工程总纲，适用于所有后续迭代、重构、新功能与界面优化。
> 除非用户明确另有指示，否则本总纲中的体验标准视为**最高优先级（P0，不可妥协）**。

## 一、产品体验最高准则：对标飞书文档与 WPS

**Note 的前端界面、功能设计与综合使用体验，以「飞书文档（Lark Docs）」和「WPS 365」为长期标杆。**

这不是一次性任务，而是本项目之后所有优化的默认标准。任何新需求、代码修改、界面调整、功能补齐在验收前，都必须先对照本总纲自检；优先级高于内部实现便利、纯技术重构和非核心功能扩张。

### 1. 飞书文档标准（文档 / 笔记 / 阅读与编辑体验）

- **干净、克制、留白充分**：浅色纸感背景、清晰的字号层级、统一圆角与间距，避免视觉噪音和密集边框。
- **所见即所得**：标题、待办、表格、公式、图片、链接、代码块、引用等块级内容直接编辑、即时生效。
- **上下文工具触手可及**：选中内容出现轻量浮动工具栏；顶部工具栏的每个工具都能一眼看懂。
- **安静而可靠**：保存状态明确但不打扰；删除、锁定、只读等高风险/隐私状态有清晰反馈与恢复路径。
- **高效输入**：常用操作有快捷键与清晰入口，图标、文字、空状态、加载态、错误态保持统一语言和语气。

### 2. WPS 365 标准（流程图 / 图形 / 思维导图 / 画布类编辑器）

- **顶部选项卡式功能区**：如「开始 / 插入 / 图形 / 页面 / 导出」等中文选项卡，下方为按功能分组的工具区。
- **图标必须配中文说明**：顶部工具栏和功能区中的工具图标**必须在图标旁边或下边直接显示中文文字说明**，不能只依赖鼠标悬停提示（tooltip）；选中/禁用状态清楚可辨。
- **左侧图形库与我的组件**：绘图/图形编辑器应提供可折叠的左侧面板，包含可搜索的「图形库」分类（基础节点、流程图形、系统组件等）以及记录常用形状的「我的组件」。
- **插入面板齐全且真实可用**：文本、连线、链接、图片、模板等以「图标 + 中文文字」的大按钮呈现，并且每个按钮都对应真实能力，不做占位假按钮。
- **画布操作高效**：选择/平移、撤销/重做、复制/剪切/粘贴/删除、字体字号、加粗/斜体/下划线、文字/填充/线条颜色、线宽/线型/连线类型、起终点箭头、对齐分布、图层、页面管理、缩放与导出等常用能力集中在功能区中。

### 3. 硬性界面规则（每次改动必须满足）

1. **工具栏中文可见**：顶部工具栏、思维导图功能区、流程图（Pad）功能区等所有图标工具，必须在图标旁或图标下方显示中文标签；窄宽度下用换行或横向滚动，不允许把中文标签直接隐藏。
2. **中文优先的界面文案**：功能选项卡、分组标题、按钮、空状态、提示信息以自然、准确的中文呈现（英文界面可保留对应英文）。
3. **图形编辑器结构统一**：流程图（Pad）与思维导图（Map）共享一致的 WPS/飞书式视觉语言：顶部标题与选项卡、分组功能区、当前工具高亮、选中态清晰、左侧面板可折叠。
4. **思维导图节点能力**：节点必须支持插入图片与超链接；图片可在节点上/下/左/右布局并随导图导出，链接可编辑、移除并可从画布打开。
5. **真实可用优先**：界面上的每个按钮都要触发真实行为；如果一个能力暂未实现，不要把它做成看起来可用的按钮。
6. **不破坏核心数据**：保持 Schema v7 兼容、SQLite 主存储、加密笔记、备份恢复、导入导出、升级逻辑不被破坏；涉及存储的改动必须通过 `cargo test` 与本地构建。
7. **交付前验证**：每次前端/功能改动至少完成 `npm run typecheck`、`npm run build`、相关 `cargo test`；涉及桌面端发布时运行 `scripts/build-windows.ps1`，确认无误后再提交并推送 GitHub。
8. **仅维护 Windows 平台（2026-12-18 用户确认）**：本项目后续只更新、构建、测试并发布 Windows 桌面版（`Note.exe` / NSIS 安装包 / Windows WebView2）。macOS、Linux 的菜单、更新器、打包配置与构建脚本不再投入维护，也不作为验收或回归范围；除非用户明确要求，不要再为其他系统新增功能、修 bug 或占用验证时间。

## 二、当前落实情况（2026-12-18）

- 实时文档（Studio：Markdown / LaTeX 论文 / 幻灯片 / HTML / SVG / JSON·CSV）分屏可左右拖动：新增通用 `ResizableSplitPane`（拖动分隔条、双击复位、键盘 ←/→ 微调、记忆宽度、拖动时屏蔽 iframe 抢事件），Markdown 实时文档与代码绘图（Mermaid 流程图等）的「代码 ↔ 实时预览」分屏均支持左右拖动调整宽度，单屏/预览模式保持铺满。
- 实时文档渲染修复：KaTeX 布局 CSS（`katex/dist/katex.min.css`）统一在 `main.tsx` 入口全局引入，确保懒加载的 Markdown / 编辑器分块在未打开笔记编辑器时也始终加载公式布局样式，行内公式禁止断行，块级公式改为居中浅底卡片并可在卡片内横向滚动；Tauri CSP 显式增加 `style-src-attr 'unsafe-inline'`，避免 Tauri 为内联 `<style>` 注入 nonce 后导致 KaTeX 的 `style` 内联定位/高度属性被 CSP 拦截（这是桌面端公式错位、分式被裁切的真正根因）；`[!TIP]` 等 Callout 默认标题本地化（提示/注意/重要/警告/小心），并修复 `> [!TIP] 同行内容` 被丢弃的问题；Markdown 渲染器继续支持 `$…$` / `\(…\)` / `$$…$$` / `\[…\]`、转义 `\$` 与 `\*`、代码段内不误解析公式、表格对齐与横向滚动、`==高亮==`、`***粗斜体***`、安全内联 HTML、链接与图片、`<ol start>`、GFM 任务清单、定理/引理/证明中文标题卡片；HTML 实时预览在 Tauri 下由 `note-export://` 专用协议 + 独立 CSP 承载并补齐 `frame-src` / `object-src 'none'` / `base-uri 'self'`。
- 笔记文档顶部工具栏（WPS / 飞书式图标 + 中文说明）：新增「上标 X²」「下标 X₂」（互斥、可撤销、参与清除格式、右键格式菜单、格式面板与原生菜单；对应 raw run 字段 `isSuperscript` / `isSubscript`，Rust HTML/Markdown 导出同步支持 `<sup>/<sub>`；快捷键 `Ctrl+Shift+=` / `Ctrl+=`）；工具栏每个功能图标下方都显示中文标签（一级~六级、正文、等宽、粗体、斜体、下划线、删除线、行内代码、上标、下标、对齐、清单/项目符号/短划线/编号/引用、缩进、文字颜色/高亮/清除格式等）；块页面顶部格式栏 `BlockFormatToolbar` 同步改造为图标 + 中文标签。
- 实时预览子工具栏按钮补齐中文说明（桌面 / 平板 / 手机 / 刷新、缩小 / 适应 / 放大、上一页 / 下一页），并移除窄屏下隐藏代码绘图视图切换中文标签的规则。
- 中文优先细节（2026-12-18 续）：内置的 6 个笔记模板（会议纪要、每日手账、项目简报、康奈尔笔记、缺陷报告、每周复盘）按界面语言返回中文名称、简介与正文，`template.list / get / preview / apply` 均支持 `language`；新建空白笔记（含快速笔记）在中文界面默认标题为「新建笔记」而非英文 "New Note"。
- 笔记工具栏 WPS/飞书式重构（2026-12-18 二轮）：改为单一弹性流式布局，分组按「撤销重做 → 标题样式 → 行内格式与清除 → 字号（缩小/放大/默认）→ 对齐 → 列表缩进 → 插入 → 颜色与高亮」从左到右先填满第一行再换第二行；2026-12-18 十轮进一步压缩上下高度：仅作用于笔记工具栏，图标约 17px、中文短标签 10.5px 始终可见，按钮最小高度 44px，18px 色点与 10.5px 颜色标签，1920 宽下格式工具收为一行、配色整行并排，工具栏整体约 86px（1366 宽约 109px，无标签裁切）；分割线内联在分组尾部随组换行，不再留下悬空分隔线；配色卡片弹性伸展，宽度 ≥720px 时「文字颜色 / 高亮」自动并排；窄屏时各组可继续自然换行；撤销/重做按历史可用性禁用；块页面格式栏保持自身紧凑尺寸且配色组靠右对齐。
- 主框架顶部工具栏操作按钮（新建 / 编辑·只读 / 插入 / 检查器 / 更多）统一为图标 + 中文文字；窗口较窄时为搜索框让位（不再与右侧按钮重叠），中文标签不隐藏。
- 飞书式「插入」能力（2026-12-18）：主工具栏、笔记功能区及各标签页统一复用 `src/components/editor/insertMenu.tsx`，分组提供基础块、多维表格六种视图（表格 / 看板 / 甘特图时间线 / 画册 / 日历 / 列表，创建时写入对应默认视图配置）、绘图（思维导图 / 流程图 / 手绘草图）、媒体与公式；执行 `/mindmap`、`/flow`、`/table` 等斜杠命令与右键插入子菜单同样可用。新增笔记内嵌思维导图段 `mindMap`：插入时创建真实 `mapKind: "mindmap"` 拓扑实体并写入 `mapId/caption`，笔记内通过 `MindMapEmbed` 实时拉取 `mind.exportSvg` 预览（双击或「编辑思维导图」进入完整思维导图工作区，支持刷新与亮暗主题），Notes / Pad / Map 三类笔记宿主与 Markdown 导出均已适配。
- 块页面内嵌思维导图与流程图（2026-12-18 十轮）：块页面新增 `mindMapEmbed`（实时思维导图预览，支持打开/刷新/移除）与 `flowchartEmbed`（实时流程图预览，支持打开编辑、切换已有流程图、移除）两种块；可在块选项「转换为」、斜杠命令（`/mindmap`、`/flow`）与块页面工具栏「插入」三处直接创建真实实体并嵌入，斜杠插入后自动补空段落继续输入；空白流程图展示「空白流程图 / 开始绘制」引导，避免无内容的空画布框；页面保存、刷新回显、只读模式、目录索引、链接解析与 Markdown 导出均同步支持。
- 笔记 / 块页面插入画板与图片，支持复制粘贴与保真导出（2026-12-18 十一轮）：① 笔记插入菜单、右键插入子菜单、斜杠命令（`/canvas`、`/image`）新增「画板」与「图片…」，画板创建真实 Pad 画布实体并以 `drawioDiagram.mode = "canvas"` 嵌入实时预览（空白态显示「空白画板 / 开始绘制」，原「文件…」保留给非图片附件）；② 块页面新增 `canvasEmbed`（真实 Pad 画布实体，`PadEmbed variant="canvas"`）与 `image` 块（`metadata.imageData/imageName/imageSize`，支持大图/小图切换、移除），可从工具栏「插入」、斜杠命令（`/canvas`、`/image`）与块选项「转换为」创建；③ 笔记编辑器与块页面均支持剪贴板图片直接粘贴（`Ctrl+V`）及拖入图片文件：笔记经既有附件链路 `importFiles` 保存，块页面内嵌为自包含图片块；④ Markdown 导出将笔记图片、手绘草图、画板预览及块页面图片/画板全部内联为 base64 data URI（HTML 导出同样内联 `<img>`），单文件导出即保留图像与画板画面，不依赖外部资源路径。

- 流程图图形库易找可见（2026-12-18 四轮）：Pad 标题行新增「图形库」开关按钮（与「开始」选项卡内同名入口双通道，带 `aria-pressed` 高亮），图形库默认展开（`note.pad.shapeDockOpen.v2`，工作区窄于 860px 时以浮层覆盖画布，窄于 1080px 侧栏按钮收为图标）；侧栏宽度 168–520px 可自由拖拽、双击复位、记忆宽度；图形库新增「椭圆」「三角形」图元（含 drawio-bridge `insertQuickShape` 预设），插入后写入「我的组件 / 最近使用」；修复流程图标题被压缩成几个字的问题。
- 流程图「专业完整元件库」单列合并（2026-12-18 五轮）：打开「我的组件 → 专业完整元件库」后，draw.io 原生元件侧栏（搜索 + 通用 / 基础 / 流程图 / UML / AWS / K8s 等全部分类 + 更多图形）不再占用画布左侧第二列，而是直接停靠在「我的组件」顶部面板正下方，共用同一列宽度，画布因此回收约 236px 宽度。实现：`PadWorkspace` 在 `is-drawer-merged` 状态下将画布区左移一个 dock 宽度，dock 顶部面板（标题栏 + 当前内容区）保持不透明可交互、其余区域透明穿透；`ResizeObserver` + rAF 实时测量 dock 宽度与面板高度，经新的 `note-drawio-layout` 通道（`postDrawioDockUnderlay` → `PostConfig.setDockUnderlay`）写入 `--note-sidebar-w` / `--note-dock-top` CSS 变量，驱动原生侧栏宽度、`grid-template-columns` 与 `padding-top`；拖拽 dock 宽度、切换页签、明暗主题均无缝对齐，宽度 <860px 的浮层模式复用同一对齐逻辑，关闭 dock 时联动收起完整元件库；合并态下 `.pad-shape-dock-body` 限高滚动，避免「图形库」页签把原生侧栏挤出视口。
- 思维导图分支主题 / 功能区修复与增强（2026-12-18 五轮）：① `crates/note-mind/src/layout/paint.rs` 移除把 depth ≥ 2 的默认 `rounded` 节点重映射成「仅下划线」的旧逻辑，分支主题在所有主题下默认渲染为圆角方框（仍可用形状选择器显式选「下划线 / 无边框」），并补充回归测试 `layout::tests::default_branch_topics_keep_a_box_in_every_theme`；② 画布根节点加粗权重改由 `node.bold` 决定（此前 `depth === 0` 强制 600，导致根节点「加粗」无视觉变化）；③ 主题弹窗「彩虹分支配色」改正为写入 Rust 识别的 `options.rainbow` 键，并用 `resolveMindOptions` 补全缺省字段；④ `mutateSheet` 与 `bindTopic` 对 `mindmap` 为空（接口创建 / 笔记内嵌脑图 / 旧数据）的图谱复用同一 `fallbackSheet`，修复首次编辑后主题 ID 失配、选中主题丢失、功能区按钮全部禁用（表现为「点按钮没反应」）的问题；`NotePane` 创建内嵌脑图时直接持久化默认 sheet；⑤ 「开始」选项卡新增带迷你预览图的「节点形状」选择器（显示当前形状名），并把「填充 / 边框」快捷入口前置到「开始」，样式页签共用同一形状选择器；⑥ 「渐细分支」按钮按 Rust 实际规则（`taperedDefault` 只作用于一级分支）显示默认高亮，并在中心主题上禁用（无上级分支）。
- 中文默认标题补齐（2026-12-18 五轮）：主框架「新建笔记」/ 空状态新建 / 笔记子页新建的 `tree.create` 请求补传 `language`，中文界面下新建空白笔记默认标题为「新建笔记」，不再出现英文 `New Note`。
- 全应用体检补充（2026-12-18 五轮）：核对内置模板中英文切换（`template.list { language }`）、暗色主题下 Pad 单列元件库 / 思维导图 / 笔记编辑区对比度、168–520px 图形库拖拽同步与浮层布局；确认生产构建分包（react / editor / math / pages / pad / map / mermaid 动态分块）无超大首屏 chunk，布局同步仅在元件库合并态开启且按 rAF 去重。
- 笔记顶部格式工具栏可收起、可拖拽伸缩（2026-12-18 四轮）：对标飞书 / WPS，工具栏最右端新增竖向「收起工具栏」按钮（`ax-note-toolbar-rail`），收起后变为 27px 细条 + 「展开工具栏」按钮；工具栏底边为拖拽热区（7px，`role=separator`），向上拖动实时收拢、松手按阈值吸附为展开/收起，双击底边切换，键盘 ↑/PageUp/Home 收起、↓/PageDown/End 展开、Enter/Space 切换；状态持久化（`note.ui.noteToolbarCollapsed`），打印时隐藏。
- 撤销 / 重做按钮与真实历史对齐：工具栏改为读取 NoteEditor 的文档 journal（`canUndo / canRedo` props）而非 ProseMirror 内部历史；修复编辑区首次挂载 flush 未编辑文档导致的「幻影撤销记录」（RichTextSegment 首次 flush 守卫 + `patch` 对未变化段落的去重），打开笔记时撤销与重做均为禁用，输入后可撤销、撤销后可重做。
- 性能优化（2026-12-18 四轮）：`FormatToolbar` 以「工具栏快照签名」门控重渲染，仅当段落样式 / 对齐 / 行内格式 / 颜色 / 撤销重做可用性变化时才刷新；`RichTextSegment` 用 `useMemo` 缓存任务展示签名与数学公式上文；`useAudioRequests` 将段落扫描移入状态回调并在无旧请求时短路；`vite.config.ts` 增加 `optimizeDeps.entries` 与 `server.watch.ignored`（忽略 `target/`、`dist/`、`Resources/`、`.vite-cache/`、`*.log`），修复开发模式首次访问长时间卡顿（由 150s+ 降至约 1s 内首屏）。
- 侧边栏自由伸缩：主框架左侧栏最小宽度降至 176px（检查器 200px）、最大 640px，可一路向左拖到底；Pad「图形库 / 我的组件」可拖至 168–520px（窄于 212px 自动隐藏页签图标），代码绘图「图表模板库」160–520px；所有面板记忆宽度、双击复位、支持键盘 ←/→ 微调，拖拽时屏蔽画布 iframe 抢事件；元件网格随面板宽度自动增减列数。
- 功能区结构：Pad 功能区拆为「独立横向滚动区 + 右侧固定『收起』按钮」，去掉与标题栏重复的半透明 sticky 缩放组（缩放统一放在标题栏的 − / 110% / + / 适应窗口），工具图标不再重叠；收起后标题行显示「展开」按钮，点击任意选项卡也可展开。Pad、思维导图、代码绘图三处功能区支持鼠标滚轮横向滚动（滚轮上下→左右，Ctrl+滚轮缩放不拦截）。
- 顶部工具栏手动收起/展开：主框架顶部工具栏（收起为 18px 细条 + 「展开工具栏」按钮）、流程图功能区（收起工具行，保留标题与选项卡，双击选项卡或点击可折叠/展开）、思维导图功能区、代码绘图功能区、图谱顶部工具栏均提供「收起 / 展开」按钮并记忆状态。
- 元件库开关修复：「我的组件」中的「专业完整元件库」开关此前因样式作用域缺失被拉伸为整行灰色条；现改为自包含卡片式开关（32×18 轨道 + 14px 滑块），与「图形库」页内的同名开关保持一致。
- 细节优化：流程图标题栏标题不再被压缩成「节…」；功能区工具组标题字号提升到 10px 并提高对比度；「我的组件」空状态改用图层图标并修正引导文案。
- 思维导图（Map · 思维导图）：顶部功能区已升级为 WPS 风格中文选项卡（开始 / 插入 / 样式 / 视图 / 导出），所有工具按钮图标旁/下方显示中文标签；新增节点插入图片（可调整图片位置、移除图片）与超链接（编辑、打开、移除）能力。
- 流程图（Pad · 节点流图）：顶部升级为 WPS 风格选项卡功能区（开始 / 插入 / 图形 / 页面 / 导出），工具以「图标 + 中文文字」呈现；新增可折叠的左侧「图形库 / 我的组件」面板，并补齐图片插入、链接设置、字体字号、字形、颜色、线宽/线型、连线类型、起终点箭头、对齐、图层、页面管理与导出等入口。
- 代码绘图（Pad · 代码绘图工作台 / Mermaid）：重做为 WPS 风格工作台——顶部标题栏（模板库开关、类型徽标、可编辑标题、保存状态、代码/分屏/预览、全屏专注）＋「开始 / 样式 / 导出」中文选项卡功能区（每个按钮均为「图标 + 中文」并真实可用）；左侧可折叠「图表模板库」按三类分组列出 19 种图表；编辑区含快捷片段、字数/行数与错误诊断卡片；预览画布带点阵主题背景、缩放 HUD 与 5 套配色主题（暖纸 / 经典 / 极简 / 森系 / 暗夜，可记忆）；修复桌面端 WebView2 在 Tauri CSP 下 Mermaid `<style>` 与 `style=""` 被拦截导致的全黑节点问题（CSSOM 接管样式），并修复 2x PNG 导出（data URL 栅格化）。
- 主框架顶部工具栏：关键操作按钮（新建、插入、检查器、更多等）在图标旁显示中文说明。
- 最顶部窗口栏（Windows/Linux，对标飞书 / WPS）：主窗口改为无边框 `decorations:false`，前端自绘 36px 标题栏（渐变「N」标识 + Note + 「文件 / 编辑 / 格式 / 显示 / 窗口 / 帮助」HTML 菜单栏 + 拖拽区 + 最小化 / 最大化还原 / 关闭按钮）；菜单项与 `menu.rs` 命令 ID 一一对应，经 `dispatch_menu_command` 复用 Rust 路由，子菜单（导入 / 导出 / 备份 / 高亮 / 文字颜色 / 清单操作 / 大纲与缩进 / 语言）用 Portal 浮层定位避免被裁切，显示菜单带当前视图 / 语言勾选状态；「关于 Note」为自绘弹窗；macOS 保留原生菜单栏与交通灯布局。Windows 去掉了 Win32 菜单加速键，快捷键统一走 JS key map（补齐 `Ctrl+Alt+Shift+N` 等），无边框窗口沿用 tao 的阴影与边缘拖拽缩放。
- 启动与退出可靠性（防「双击打不开」）：新增 `src-tauri/src/process_guard.rs`——①退出看门狗：退出投票通过（`RunEvent::ExitRequested` 未被拦截）或进入 `RunEvent::Exit` 时启动一次性看门狗线程，若 5 秒内 WebView2 / tao 收尾仍未结束进程，直接 `TerminateProcess` 强制结束，避免留下「无窗口却占着单实例锁」的僵尸进程；②启动自愈：Windows 下在打开数据库和初始化 Tauri 之前先做单实例预检——若已存在本程序的单实例事件窗口（`*-sic` / `*-siw`）则照常交给单实例插件转发；若同名进程存活却没有该事件窗口（僵尸状态），最多等待 1.5 秒确认后终止较旧 PID 的僵尸进程并等待其退出，再由本次启动正常接管。`gui_links::forwarded` 在主窗口缺失且没有任何其他窗口时也会立刻硬退出自身，避免残留。
- Markdown 只读渲染修复：表格单元格（`TableBlock` / `SimpleTable`）在只读模式不再显示原始 `**粗体**` 等语法的 textarea/input，改为 `InlineMarkdown` 渲染粗体、斜体、删除线、高亮、行内代码、链接、`[[笔记]]`、`$公式$`；编辑模式改为 WPS / 飞书式混合单元格——默认显示格式化内容，点击、Enter 或 F2 才进入文本框编辑（Enter 下一行、Tab 下一格、末行自动加行、Esc 退出）。

- 流程图「专业完整元件库」开关闪烁修复（2026-12-18 六轮）：此前点击开关后 iframe 会立刻打开原生侧栏并上报状态，而宿主 React 要等状态回流才给画布区加 `is-drawer-merged` 位移，原生侧栏先在画布区闪一帧再消失。现引入 `armed` 门控（`DrawioDockUnderlay.armed` → `PostConfig.setDockUnderlay` → `body[data-note-dock-armed="true"]`）：开关已打开但合并位移尚未完成时（`!data-note-dock-merged`），drawio-bridge 先用 CSS 隐藏 `.geSidebarContainer` / `.geHsplit` 并保持 grid 为 `0 0 1fr 0`；宿主在 `drawerMergeable = shapeDockOpen && !unavailable && Boolean(state.diagram) && !narrow` 时发送 `armed:true`，直到 `merged:true`（位移同步完成）后才显示原生侧栏，视觉零闪烁。`drawerMerged = drawerMergeable && state.advancedShapesOpen`。
- 「代码页面」一级分区（2026-12-18 六轮）：左侧 ActivityRail 主入口改为四个——笔记 / 代码页面 / 流程图 / 思维导图（原第二、三功能按钮文案改名为「流程图」「思维导图」）；新增 `WorkspaceSection = 'code'`（视图菜单 `view.code`、Ctrl+6、`useShellCommands` / `useAppController` / `native.ts` 接线）。把「代码驱动 + 分屏实时预览」的页面统一收拢到 `src/components/codepages/`：6 种 Studio 实时渲染页（HTML / Markdown / SVG / LaTeX / 幻灯片 / 数据）与 19 种 Mermaid 代码绘图（时序图、架构图、流程图、用例图等），提供 `CodePagesSidebar`（分组列表、新建菜单、内联重命名、删除）与 `CodePagesWorkspace`（空状态卡片首页；Studio 走 `StudioPageEditor`，代码绘图复用 `PadWorkspace` 仅渲染代码绘图）；目录数据由 `useCodePagesCatalog` 并行合并 `workspaceApi.pages()` 与 `padApi.list()` 并监听 `note:code-pages-changed` / `note:entity-updated` / `note:store-replaced`。同时从笔记/页面「新建」菜单（`pageMenuItems.tsx` 及 `TreeSidebar` / `PageNavigation` / `NoteSubpages` 调用方）移除「实时渲染页面」组，`PadLibrary`（流程图分区）移除「代码绘图」新建入口并过滤 `padKind === 'code'` 条目。
- 图标飞书风美化（2026-12-18 六轮）：`ActivityRail` 的 4 个主入口与工具入口改为「浅色圆角底 + 彩色线性图标」glyph（`ax-rail-glyph ax-tone-*`：27px 圆角 8 浅底 `color-mix(tone 13%)`，选中时实心渐变 + 白字 + 彩影）；`RowIcon` 按文档类型自动着色（文件夹 amber、笔记 blue、块页面 green、HTML/幻灯片 orange、Markdown blue、SVG/JSON violet、LaTeX/RTF teal、导入的 txt/其他 slate；emoji 图标保持透明底），`.ax-sidebar-row-icon-box` 统一为 21px 圆角 6px 浅色 chip，暗色主题自动提亮；`PadLibrary`（文件夹 amber / 代码 violet / 画板 teal）与 `MapLibrary`（文件夹 amber / 脑图 orange / 图谱 indigo）同步着色；通用 `.ax-tone-*` 与 `.ax-doc-chip` 定义在 `common.css`。
- 护眼主题与飞书风主题（2026-12-18 六轮）：`ThemePreference` 扩展为 `light / dark / system / eyecare-green（豆沙绿）/ eyecare-warm（暖纸）/ eyecare-mist（雾蓝）/ eyecare-night（夜墨）/ feishu（飞书文档）`，`THEME_OPTIONS` 携带中英文名称、说明、明暗外观、固定强调色与四色预览；`palettes.css` 为 5 套新主题定义 `--ax-tone-*` 并统一映射到 `--notes-* / --native-* / --note-* / --workspace-* / --page-* / --menu-* / --scrollbar-*`；设置面板「外观」改为带迷你预览的主题卡片（基础外观 / 护眼主题 / 精选主题），固定强调色的主题隐藏自定义色板并显示提示；`usePreferences` 通过 `effectiveAccentColor` 应用强调色，`applyTheme` 把自定义明暗映射给原生窗口 chrome（`system` 保持跟随系统）。

- 无法关闭 / 设置报「Unknown appearance」修复（2026-12-18 七轮）：Rust 侧 `settings::normalize` 的 `appearance` 白名单原来只认 `system/light/dark`，新增的护眼与飞书主题一保存就被拒绝，失败的设置写入被保留在待写队列中，导致每次关窗的工作区写入屏障都失败 —— 表现出来就是「窗口关不掉 + 一直提示 Workspace close cancelled」，同时设置面板显示 `Unknown appearance`。修复：`note-core` 抽出 `APPEARANCES` 白名单（`system/light/dark/eyecare-green/eyecare-warm/eyecare-mist/eyecare-night/feishu`），`settings.update` 严格校验、`settings.get` 读到未知值只把该字段修复为 `system`（不再整份设置回退默认值，避免误丢用户配置）；`menu.rs::parse_theme` 把夜墨映射为深色、其余护眼/飞书主题映射为浅色，启动时的原生窗口 chrome 与主题一致；CLI `settings set appearance` 与 `note settings` 帮助同步；前端 `usePreferences` 的设置 flush 改为「尽力保存」——写失败只报错、不再阻塞关窗与导航屏障，待写内容保留到下次保存重试。
- 左侧栏图标飞书化修正（2026-12-18 七轮）：`.ax-rail-glyph` 里硬写了 `--tone: var(--sb-secondary)`，与 `common.css` 的 `.ax-tone-*` 同权重且后加载，把主入口与工具入口的色相全部压回灰色。移除该覆盖后统一为「浅色圆角底 + 彩色线性图标」：底色 `color-mix(tone 13%, 卡片色)` + `inset` 描边，悬停加深到 21%，选中态实心渐变 + 白字 + 彩色阴影，暗色主题自动提亮；文档树 `.ax-sidebar-row-icon-box` 与流程图/思维导图侧栏同步使用同一套 `--tone` 语汇。
- 左侧栏图标二次重做：统一线性图标族 + 去掉彩色底块（2026-12-18 八轮）：① `ActivityRail` 四个主入口与模板/标签/附件/最近删除/设置入口不再使用手绘路径，全部换成同一 Lucide 线性图标族（笔记 `FileText`、思维导图 `Network`、流程图 `Workflow`、代码页面 `Code`、模板 `LayoutTemplate`、标签 `Tag`、附件 `Paperclip`、最近删除 `Trash2`、设置 `Settings`），统一 1.7 线宽、随 `--rail-scale` 缩放；② 去掉每项背后的彩色圆角底块、滑动白卡与左侧指示条，改为「彩色线条图标 + 小号中文标签」，选中态是模块色淡底 pill（`--tone` 14%）+ 加粗标签，悬停是文字色 7% 淡底；`--tone` 由 pill 承载（CSS 变量只向下继承），暗色主题图标提亮到 72% 白、选中底 26%；③ 文档树与菜单图标同族化：`FolderSymbol / NoteTextSymbol / DocTextSymbol / BlockPageSymbol / HtmlFileSymbol / MarkdownFileSymbol / LockDocSymbol / DocRichtextSymbol` 内部改为 Lucide（`Folder / FileText / FileType / StickyNote / FileCode2 / FileCode / FileLock / FileText`），`.ax-sidebar-row-icon-box` 去掉彩色底块与 `inset` 描边、只保留类型色，Pad 图形库、思维导图库与各菜单同步生效。
- 复查修复（2026-12-18 八轮）：① 设置面板主题卡片改为四列等宽网格（原 `auto-fill minmax(132px,1fr)` 让 3 项与 4 项分组卡片宽度不一致）；② 代码页面侧栏删除成功提示此前被丢弃 —— `SidebarProps` 增加 `onNotice`，`App` 透传 `app.notify`；③ `scripts/cross/rpc_bridge.py` 在 Windows 下第二次绑定同一端口会静默成功（`SO_REUSEADDR` 允许劫持已监听端口），旧桥接会把新会话的请求全部吞掉并返回 `Rust RPC process exited` —— 现在 Windows 关闭地址复用，端口占用时直接报错退出；④ `pageMenuItems.tsx` 末尾补回换行。
- 全量图标收口到同一线性图标族（2026-12-18 九轮）：侧栏、顶部工具栏、检查器、回收站、子页面索引里剩下的手绘 SVG 全部换成 Lucide —— `FolderBadgePlusSymbol→FolderPlus`、`PadFlowchartSymbol→Workflow`、`CodeDiagramSymbol→Braces`、`SquareAndArrowDownSymbol→Download`、`EllipsisSymbol→Ellipsis`、`DisclosureChevronSymbol→ChevronRight`（8→9px、2.5 描边）、`SidebarLeftSymbol→PanelLeft`、`ArrowTriangleBranchSymbol→CornerDownRight`（反向链接）、`HandRaisedSymbol→Hand`（抓手）、`CurvedConnectorSymbol→Spline`（连线）、`PaintbrushPointedSymbol→Paintbrush`（样式）；`PageBadge` 的 `note.text` 与未知图标回落到 `FileText`/`File`；回收站里块页面改 `StickyNote`；子页面索引用 `Files`；检查器 `GraphCluster→Waypoints`、`PadFlow` 分组态→`Frame`；Pad 功能区「更多」改 `Ellipsis`，思维导图「骨架结构」改 `LayoutGrid`。保留不动：应用 Logo（`OmniSymbol`）、窗口标题栏的最小化/最大化/关闭、画布内容图形（图形库、便签、连线、时间轴依赖线、局部图连线）与彩色文件类型图标 —— 它们不是 UI 图标，换成线性图标会丢语义。模板入口是「打开模板选择弹窗」的模态动作，rail 不高亮任何一项，保持当前分区高亮。

- 图片自由缩放 + 块文档右侧目录 + 独立「画板」入口（2026-12-19）：① 块页面图片块新增 `metadata.imageWidth`（px 字符串），图片右下角/右侧边缘拖拽手柄可实时拖动改宽（带 px 浮标、`role=slider` 键盘 ←/→ 每次 10px、Shift 40px、双击恢复适应宽度），图注显示当前宽度并提供「适应宽度 / 缩小」按钮，旧 `imageSize: small` 数据兼容为 360px；笔记编辑器图片附件（`attachment` 段）新增 `displayWidth`（px），同样支持右缘/右下角拖拽、键盘微调、双击复位与标题栏宽度标签，`displaySize` 旧数据兼容为 280px；HTML 导出按 `displayWidth` / `displaySize` 写入 `<img style>`；② 块文档右侧常驻停靠式「目录」导航（`PageOutline`，随 `.ax-page-body` 作为独立列，不再悬停才出现）：显示标题层级缩进、当前阅读标题随滚动高亮（左侧强调条 + 淡色底）、点击平滑跳转、底部字数与阅读时长；无标题时展示空态提示，可一键收起为 38px 竖排「目录」条（状态记忆 `note.ui.blockOutlineCollapsed`），页面菜单提供「收起/展开右侧目录导航」；③ 左侧 ActivityRail 在「流程图」下方新增一级入口「画板」（Ctrl+8，`view.artboard`，`WorkspaceSection = 'artboard'`，`Shapes` 图标 / cyan 色）：Rust `canvas.rs` 允许 `padKind = "artboard"`，新建画板、笔记内嵌画板、块页面内嵌画板（`canvasEmbed`）与导入旧画板均写入该类型；`PadLibrary` 按类型拆分——流程图分区仅列 `drawio`（文案改为流程图 / 新建流程图，导入与模板仅保留在流程图），画板分区仅列 `artboard`（新建画板、无模板/导入入口）；`PadController` 按 `kind` 过滤目录与创建类型；`PadWorkspace kind="artboard"` 挂载独立工作区（`selectedBySection.artboard`），PadRibbon 标题/菜单/空态/对话框随 `padKind` 切换文案并禁用模板；`PadEmbed` 打开时按 `padKind` 跳转对应分区，全局搜索 `openEntity` 对 drawio/canvas 结果用 `canvas.get` 识别 artboard 并路由。

## 三、维护方式

- 本总纲随代码库版本管理；新增功能或调整界面时，如与总纲冲突，必须在提交说明或回复中解释原因并征得用户同意。
- 后续如需沉淀更细的组件规范、交互规范或验收清单，在 `docs/` 中扩展并在本文件引用，不得削弱本总纲的优先级。