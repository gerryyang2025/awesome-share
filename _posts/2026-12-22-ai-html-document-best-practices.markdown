---
layout: post
title:  "AI 生成 HTML 文档的最佳实践与工具指南"
date:   2026-12-22 14:56:19 +0800
last_modified_at: 2026-12-22 14:59:40 +0800
description: "探讨相比 Markdown，自包含 HTML 文档在信息密度、交互浏览和跨端可读性上的优势；系统介绍 Archify、Next AI Draw.io、Diagram Design、Beautiful HTML Templates 以及 Visual Explainer、Frontend Slides 等工具，并给出从模板约束到自动校验门禁的工程化最佳实践。"
categories: AI
tags:
  - AI Coding
  - AI Agent
  - Agent Skills
  - MCP
  - HTML
  - 技术文档
---

* Do not remove this line (it will not be displayed)
{:toc}

在日常研发中，Markdown 依然是最顺手的编写格式。它纯文本、易做 Git Diff、写起来几乎没有心智负担。可一旦内容进入**阅读、评审和对外分享**阶段，Markdown 的表达上限就会很快暴露出来。

当一份方案设计同时包含多维度对比表、调用链路、状态流转和代码证据时，纯文本表格在窄屏或终端里容易折行错位，ASCII 框图超过三个节点就难以辨认，Mermaid 自动布局常常把关键路径挤在角落里。相比之下，**自包含 HTML 文档（Single-File Self-Contained HTML）**把排版、矢量图形、亮暗主题和轻量交互都封装进一个 `.html` 文件：读者双击就能在浏览器里打开，不必安装环境，也能顺着目录、高亮路径或步骤面板按需展开信息。

借助 [Agent Skills]({% post_url 2025-12-12-agent-skills-in-action %}) 与 [MCP]({% post_url 2025-04-13-mcp-in-action %})，用 AI 生成高质量 HTML 文档的成本已经大幅下降。真正拉开成品差距的，不是让模型「直接写一个漂亮的网页」，而是**如何约束版式、保留可编辑源，并在交付前跑完自动校验**。

## 为什么选择自包含 HTML，而不是直接让 AI 裸写网页

### Markdown 与自包含 HTML 的适用边界

Markdown 和 HTML 并不是替代关系，它们分别对应「高效记录与版本协作」和「高信噪比阅读与展示」两个环节。把二者放到具体工程维度下对照，边界会非常清楚：

| 对比维度 | Markdown（含常见扩展） | 自包含 HTML（单文件内联 CSS/SVG/JS） |
| :--- | :--- | :--- |
| **源码可维护性** | 纯文本、结构扁平，非常适合 Git Diff 与多人 PR 评审 | 标签和样式噪音多，直接审查 HTML 源码成本高 |
| **复杂版式与视觉层级** | 依赖渲染器主题，多栏对照、卡片布局和印刷级字号层级较难控制 | 原生支持 CSS Grid/Flex、语义化设计 Token 与打印样式 |
| **图表与空间表达** | 依赖静态图片或 Mermaid 自动排版，长文本和复杂连线易重叠 | 可内联精确坐标 SVG、交互式节点聚焦、路径追踪与分步演示 |
| **信息渐进披露** | 只能线性向下滚动阅读，结论与细节容易互相淹没 | 支持结论前置、侧栏导航、步骤联动图表、角色筛选与主题切换 |
| **分发与归档寿命** | 发给非技术同事或离线查看时，常需要额外转换 PDF 或搭建站点 | 单文件零构建依赖，任意浏览器双击即看，十年后依然能直接打开 |

> Markdown 适合做**长期演进的事实源（Source of Truth）**；自包含 HTML 适合做**面向人类的阅读成品（Reading Artifact）**，例如架构评审页、PR 改动解读、故障复盘报告、交互式图谱与演讲幻灯片。
{: .prompt-tip }

### 现代 AI HTML 工具链的共同工程架构

如果只给大模型一句「帮我把这份设计文档做成好看的 HTML」，产出往往会掉进社区常说的「AI Slop」陷阱：千篇一律的深色紫青渐变背景、滥用的卡片阴影、互相穿透的箭头文字，以及每次重新生成都彻底走样的排版。

2026 年流行起来的几款高星工具（Archify、Diagram Design、Visual Explainer、Beautiful HTML Templates）虽然面向不同场景，但在底层工程思路上高度一致——它们都把「自由生成网页」拆解成了**受控生成与校验流水线**：

![AI 生成可验证 HTML 文档的工程流水线](/assets/images/202612/ai-html-doc-pipeline.png){: width="760" }
*图：将自由生成拆解为「结构化中间层 + 自包含渲染器 + 自动校验门禁」，校验未通过时携带诊断信息驱动 Agent 自动回修。*

这条流水线里有两个关键控制点，决定了成品是否稳定可用：

1. **结构化中间层（IR / Design Tokens / 模板槽位）**：不让模型从零手写全部 HTML/CSS/坐标，而是先输出受 Schema 约束的 JSON 中间表示，或者先锁定一套经过设计验证的视觉模板与色彩 Token，再让模型填充真实内容。这样迭代修改时，局部改动不会破坏整体视觉一致性。
2. **自动校验门禁（Geometry + Real Browser Gate）**：模型无法直接「看见」自己写出的重叠文字或溢出表格。工具层通过静态几何脚本检查节点碰撞、连线交叉和对比度，再在无头浏览器里验证不同视口下的溢出与字号，把结构化报错回传给 Agent 自动修正，只有全部通过的产物才原子替换目标文件。

这种做法与 [Harness Engineering]({% post_url 2026-10-28-harness-engineering %}) 的思路一脉相承：不是指望模型一次蒙对，而是把排版审美和几何约束变成机器可验证的反馈闭环。

## 核心工具详解与产品示例

下面逐一拆解当前实践中最具代表性的四款核心工具，覆盖单页交互图解、可手调画布、出版级静态插图和演示级 HTML 幻灯片四个典型方向。

### Archify：面向 AI Agent 的可验证交互图解与架构诊断

- **项目地址**：[tt-a1i/archify](https://github.com/tt-a1i/archify) · [archify.si](https://archify.si/)（Apache-2.0 协议，稳定版 v3.4.0）
- **核心定位**：把想法、文档或真实代码库，转化为经过严格校验的**单文件交互式 HTML 图表**与**单页解读文档（One-Page Explainer）**。

Archify 不要求使用者学习任何绘图 DSL。Agent 根据任务先写出强类型 JSON 中间表示（绘制图表）或 Markdown 草稿（生成单页解读），再由内置渲染器完成中文友好的自动布局，并通过 `validate → deliver → check → browser-check` 四道门禁（包含 9 项 SVG/路由/标签间距校验与多分辨率 Chrome 渲染检测），确认无误后才原子写入最终的 `.html` 文件。如果渲染失败，它会保留上一次验证通过的文件，并输出带修复建议的机器可读回执。

**突出能力**：

- **10 类原生交互图表**：涵盖 Architecture、Workflow、Sequence、Data Flow、Lifecycle、ERD、Class、Tree、Timeline 和 Waterfall，提供 8 套 SVG 视觉预设（含 4 套工程风与 4 套手绘风），内置亮暗主题与 10 种界面语言，支持离线 **Direct Edit** 直接编辑模式。
- **One-Page Explainer（单页答案）**：针对复杂排障或方案分析，采用「结论前置 + 单面板回答一个子问题」的版式，把文字步骤、表格、代码片段与验证过的交互图表并排联动，阅读步骤时对应图元会同步高亮，且支持按单个面板发起追问修订。
- **内置 Code Analysis（架构诊断）**：支持 JS/TS、Python、Java、Kotlin、Go、Rust、C 和 C++ 八种语言适配器，静态分析代码仓后生成一个离线 HTML 工作台，同时展示环形依赖星图（Atlas）、可旋转 3D 依赖模型，以及循环依赖、高耦合模块、复杂度热点和分层违规清单，每条问题直接链接到源码并附带可交给 Agent 的修复任务。
- **Story 演示、PR 导览与多格式导出**：支持把图表编排成带时间轴和字幕的 1080p 视频或可编辑 `.pptx`；配套 `archify-pr` Skill 与 `archify-action` GitHub Action，可在 PR 中标注架构变更并在架构漂移时触发检查；支持导出 PNG、SVG、WebM/MP4 以及离线 `.excalidraw` 文件。

![Archify 单页解读页面示例](/assets/images/202612/archify-explainer-tls.png){: width="760" }
*图：Archify 生成的 One-Page Explainer（以 HTTPS 首次访问为例），顶部给出核心结论，下方将分步说明与可交互时序图并排联动。来源：[tt-a1i/archify](https://github.com/tt-a1i/archify)。*

![Archify 交互式工作流图与上下游追踪面板](/assets/images/202612/archify-demo-reach.png){: width="760" }
*图：Archify 交互式 Workflow 产物，选中节点后可在左侧语义卡片中追踪上游（Upstream）与下游（Downstream）依赖链路。来源：[archify.si](https://archify.si/)。*

![Archify 代码仓架构诊断 Atlas 星图](/assets/images/202612/archify-atlas-diagnosis.png){: width="760" }
*图：Archify 内置的 Code Analysis 工作台，通过环形依赖星图与侧栏指标展示文件依赖、圈复杂度分布与高耦合模块。来源：[tt-a1i/archify](https://github.com/tt-a1i/archify)。*

**安装与使用示例**：

```bash
# 为 Cursor 全局安装 archify 与 archify-pr 两个 Skill
npx -y skills@latest add https://archify.si \
  --skill archify --skill archify-pr \
  --agent cursor --global --copy --yes

# 或仅在 Codex 中临时试用，不写入全局目录
npx skills use tt-a1i/archify@archify --agent codex
```

安装完成后，可以直接在对话中用自然语言调用，也可以在本地通过 CLI 执行带浏览器门禁的校验交付：

```text
# 生成单页深度解读
Use Archify to answer as one page: our API's P99 went from 80 ms to 600 ms
while the mean barely moved. What is the likely cause, and how should we investigate?

# 对当前代码仓库执行静态架构诊断
Use archify Code Analysis on this repository: show module coupling, dependency cycles and hotspots.
```

```bash
# 通过 CLI 校验 JSON 中间表示并附带无头浏览器检查
archify finalize sequence cache-miss.json cache-miss.html --browser-check
```

### Next AI Draw.io：人机共享画布的对话式 draw.io 绘图

- **项目地址**：[DayuanJiang/next-ai-draw-io](https://github.com/DayuanJiang/next-ai-draw-io) · [在线演示](https://next-ai-drawio.jiang.jp/)（Apache-2.0 协议）
- **核心定位**：通过自然语言对话在**真实的 draw.io 画布**上绘制与增量修改专业图表，同时提供 Web 应用、桌面客户端与面向 AI 编程工具的 MCP Server。

许多纯代码或纯 SVG 生成工具都有一个共同痛点：出图后如果只想把某个框往左拖 20 像素，或者微调一条折线，往往还要反复和 AI 对话。Next AI Draw.io 选择把 AI 接入真实的 draw.io（diagrams.net）编辑环境，让开发者和 AI **共享同一块画布**。

**突出能力**：

- **人机协同实时编辑**：AI 生成的图形会流式出现在画布上并高亮标出刚改动的区域；开发者可以直接在画布上手拖改名、调整样式，或者圈选其中两三个图形告诉 AI「只改选中的这几个」，AI 会先读取当前画布状态再做局部修改。
- **版本卡片与一键撤销**：AI 的每一次修改都会沉淀为带缩略图的版本卡片，支持对比和回滚，在画布上按 `Ctrl+Z` 也能一步撤回 AI 改动。
- **丰富的云厂商与工程图标库**：原生调用 draw.io 的 AWS、Azure、GCP、Kubernetes 等官方图标集，支持给连接线加流动动画，也可上传截图、草图、PDF 或通过 MCP 读取 Terraform、CDK、CloudFormation 文件直接还原架构图。
- **灵活的模型与离线能力**：支持 25 家模型提供商（含 Bedrock、OpenAI、Anthropic、Gemini、DeepSeek、Ollama 及任意 OpenAI 兼容端点），API Key 保存在浏览器本地；MCP Server 内置完整 draw.io 编辑器，预览不依赖外网，可随时导出 `.drawio`、`.png`、`.svg` 与 `.drawio.svg`。

![Next AI Draw.io 生成的 AWS 高可用架构图](/assets/images/202612/next-ai-drawio-aws.png){: width="760" }
*图：Next AI Draw.io 根据自然语言描述生成的跨可用区 AWS 高可用架构图，使用官方 AWS 图标并保持标准 draw.io 可编辑结构。来源：[DayuanJiang/next-ai-draw-io](https://github.com/DayuanJiang/next-ai-draw-io)。*

**安装与使用示例**：

在 Cursor 或 VS Code 中以 MCP Server 接入（无需克隆仓库）：

```json
{
  "mcpServers": {
    "drawio": {
      "command": "npx",
      "args": ["@next-ai-drawio/mcp-server@latest"]
    }
  }
}
```

在 Claude Code 中一行命令即可注册为用户级 MCP 服务：

```bash
claude mcp add --scope user drawio -- npx @next-ai-drawio/mcp-server@latest
```

如果团队希望在内网自部署 Web 版，可以直接拉取仓库并在 `.env.local` 中配置模型密钥：

```bash
git clone https://github.com/DayuanJiang/next-ai-draw-io
cd next-ai-draw-io
npm install
cp env.example .env.local
npm run dev
```

### Diagram Design：54 种出版级编辑风 HTML+SVG 图表 Skill

- **项目地址**：[cathrynlavery/diagram-design](https://github.com/cathrynlavery/diagram-design) · [图库预览](https://cathrynlavery.github.io/diagram-design/)（MIT 协议）
- **核心定位**：面向博客、白皮书和技术出版物的编辑风（Editorial）Agent Skill，产出零阴影、零 JS 依赖、可品牌定制的单文件 HTML + 内联 SVG 图表。

Diagram Design 的设计哲学非常鲜明——**「最高质量的动作通常是删减」**。它明确反对给所有盒子加阴影和彩虹色，而是用严格的工程与平面设计约束消灭 AI 图表的廉价感：所有节点坐标与间距落在 4px 网格上；默认每张图不超过 9 个节点、12 条连线；全图只允许 1–2 个焦点节点使用强调色，其余全部退居墨色与灰蓝层级；连线强制采用圆角正交折线，标签放在不透明遮罩矩形上并与线段保持 6–10px 留白。

**突出能力**：

- **54 种专业视觉类型**：不仅包含 Architecture、Flowchart、Sequence、State Machine、ER、Timeline、Swimlane、Quadrant、Layer Stack，还覆盖 Architecture Delta（前后拓扑变更对照）、Exploded Axonometric（爆炸轴测图）、Wardley Map、Service Blueprint、Sankey、Heatmap、Treemap、Git Graph、Packet Structure 等细分图型，每种均提供浅色、深色和长文卡片三种变体。
- **60 秒品牌 Onboarding 与对比度门禁**：输入目标网站 URL，Agent 会抓取站点背景色、主文字色、强调色与字体栈，自动映射到 `paper`、`ink`、`muted`、`accent`、`link` 语义 Token，并校验 WCAG AA 文本对比度（正文对比度至少达到 4.5:1，该约束在 CI 中强制执行）；支持为不同客户或项目保存多套 Profile。
- **旧图重绘与确定性校验导出**：内置提取脚本，可读取已有 `.drawio`、Mermaid、`.excalidraw` 和 PlantUML 源文件，丢弃原有粗糙样式后按编辑风重新构图；交付前运行 `self_check.py`（检查无障碍 `<title>`/`<desc>`、越界文本、离线字体）和 `verify_geometry.py`（检查节点重叠、斜线、共点连线和标签遮挡），最后通过 Playwright 一键导出高清 PNG、SVG 或 PDF。

![Diagram Design 生成的编辑风架构图示例](/assets/images/202612/diagram-design-architecture.png){: width="760" }
*图：Diagram Design 生成的浅色编辑风架构图，采用 4px 网格、1px 细线框、圆角正交连线与单一焦点强调色，底部配有独立水平图例。来源：[cathrynlavery/diagram-design](https://github.com/cathrynlavery/diagram-design)。*

> 本文前面的「AI 生成可验证 HTML 文档的工程流水线」与后文的「工具选型决策树」均通过 `diagram-design` Skill 生成中间 HTML、通过 `self_check.py` 与 `verify_geometry.py` 校验零报错后再导出 PNG 嵌入正文。
{: .prompt-info }

**安装与使用示例**：

```bash
# 为 Cursor、Codex、Claude Code 等支持 Agent Skills 的客户端安装
npx skills add cathrynlavery/diagram-design

# Claude Code 插件市场安装（包含 /import-*、/export-diagram、/profile 等斜杠命令）
# /plugin marketplace add cathrynlavery/diagram-design
# /plugin install diagram-design@diagram-design
```

对生成好的自包含 HTML 图表执行自动化静态检查、几何检查与 2 倍高清 PNG 导出：

```bash
cd ~/.cursor/skills/diagram-design
python3 scripts/self_check.py /path/to/my-architecture.html
python3 scripts/verify_geometry.py /path/to/my-architecture.html
python3 scripts/export_png.py /path/to/my-architecture.html /path/to/my-architecture.png 2
```

### Beautiful HTML Templates：面向 Agent 自动选型的 HTML 幻灯片模板库

- **项目地址**：[gerryyang2025/beautiful-html-templates](https://github.com/gerryyang2025/beautiful-html-templates)（源自 [zarazhangrui/beautiful-html-templates](https://github.com/zarazhangrui/beautiful-html-templates)，MIT 协议）
- **核心定位**：一套专为编程 Agent 设计的 34 种风格化 HTML 幻灯片模板库，通过机器可读索引与明确操作手册，让 Agent 替用户完成视觉定调与整套网页 Deck 制作。

相比让模型临场发挥 CSS 样式，Beautiful HTML Templates 把最难的审美决策前置为**34 套封闭且完整的视觉系统**（如 `Soft Editorial`、`Editorial Forest`、`Cobalt Grid`、`Vellum`、`Neo-Grid Bold`、`Broadside`、`Signal`、`Retro Windows` 等），每套模板都有成套字体、配色变量、网格节奏、装饰元素与翻页运行时。

它真正值得借鉴的设计在于根目录的 `AGENTS.md`{: .filepath } 与 `index.json`{: .filepath } 协作协议——把「选模板 → 试预览 → 建全稿 → 扩展缺页」固化成六步工作流：

1. **先问场合与氛围（Tone-first）**：不按行业死板归类，而是先询问演示场合（如融资路演、季度复盘、技术分享）与期望氛围（如克制学术、明快编辑风、复古粗野主义）。
2. **检索 `index.json`{: .filepath } 选出 3 个差异化候选**：按 `mood`、`tone`、`formality`、`density`、`scheme` 与 `best_for` 字段，挑出三个真正有风格区分度的模板。
3. **用真实标题生成 3 份封面预览并自动打开浏览器**：不靠文字描述审美，而是直接把用户真实的标题、副标题和日期填入三个模板的封面页，用系统浏览器打开让用户「看图选型」。
4. **锁死设计系统生成全套幻灯片**：克隆选中模板目录，严格保留原始字体、`:root` 色彩变量、栅格和装饰语法，只替换正文、数字和图片占位；如果某个内容页在原模板里没有现成版式，要求 Agent 沿用同一套字体、颜色和留白节奏从零补齐，严禁把两个模板的页面混拼在一起。

![Beautiful HTML Templates 模板风格展示](/assets/images/202612/beautiful-html-templates-showcase.png){: width="760" }
*图：Beautiful HTML Templates 中的四套代表性视觉系统（左上 Cobalt Grid、右上 Editorial Forest、左下 Soft Editorial、右下 Neo-Grid Bold），每套模板包含独立字体、色彩变量与装饰语法。来源：[gerryyang2025/beautiful-html-templates](https://github.com/gerryyang2025/beautiful-html-templates)。*

**使用方式与 `index.json`{: .filepath } 结构参考**：

将下面指令发给支持读仓和执行命令的编程 Agent，即可启动完整的六步出稿流程：

```text
Clone https://github.com/gerryyang2025/beautiful-html-templates and follow
the instructions in AGENTS.md to build me a beautiful HTML slide deck.
```

仓库根目录的 `index.json`{: .filepath } 用结构化字段描述每套模板的情绪与密度边界，Agent 无需先读取 34 份完整 CSS 就能快速初筛，大幅节省上下文 Token：

```json
{
  "slug": "neo-grid-bold",
  "name": "Neo-Grid Bold",
  "tagline": "Editorial neo-brutalism with a single neon yellow accent on off-white paper.",
  "mood": ["confident", "punchy", "editorial", "modern"],
  "occasion": ["product launch", "design review", "founder pitch"],
  "tone": ["bold", "minimal", "design-led", "graphic"],
  "formality": "medium",
  "density": "high",
  "scheme": "light",
  "best_for": "Anything that should feel confident and editorial-graphic",
  "avoid_for": "Contexts that need to feel quiet, traditional, or warm",
  "slide_count": 12
}
```

## 同类热门工具补充

除了上面四款工具，社区里还有几类非常活跃的同类方案，分别补齐了「终端长输出可视化」「从零或从 PPT 转网页演示」以及「Markdown 源码编译出版」等场景。

### Visual Explainer：把复杂终端输出变成可交互 HTML 评审页

- **项目地址**：[nicobailon/visual-explainer](https://github.com/nicobailon/visual-explainer)（MIT 协议）
- **核心场景**：日常在 CLI 里跑 Claude Code、Codex 或 Cursor 时，一旦需要对比 15 条需求、审查大型 Git Diff、梳理状态机或者做项目回顾，终端里的 ASCII 框图和 Markdown 管道表格极难阅读。Visual Explainer 在这类场景下直接输出单文件 HTML 并在浏览器打开。

它内置了一组紧贴研发日常的命令模板，包括 `/diff-review`（带架构对照的视觉 Diff 评审）、`/plan-review`（对照真实代码检查方案并可在网页内逐项勾选采纳或拒绝）、`/state-machine`（从源码直接提取状态机并支持逐事件回放队列堆积、重试与死信路径）、`/compare`（多方案并排比较并在页内点选回传给 Agent）以及 `/fact-check`（逐条核对文档陈述与真实代码是否一致）。当本地装有 Chrome 和 `playwright-core` 时，它还会在手机和桌面宽度下渲染接触表截图 `filename.sheet.png`，由 Agent 自动检查首屏与图元是否异常，并可按需同步生成一份 `filename.md` 伴生文件方便后续被其他 AI 读取。

![Visual Explainer 状态机逐事件回放界面](/assets/images/202612/visual-explainer-state-machine.png){: width="760" }
*图：Visual Explainer 直接根据任务队列源码生成的状态机交互页面，支持点击或拖动进度条按事件回放队列状态变化，并在底部标注对应源码位置。来源：[nicobailon/visual-explainer](https://github.com/nicobailon/visual-explainer)。*

### Frontend Slides：零依赖 16:9 HTML 幻灯片与 PPT 逆向转换

- **项目地址**：[zarazhangrui/frontend-slides](https://github.com/zarazhangrui/frontend-slides)（MIT 协议）
- **核心场景**：与 `beautiful-html-templates` 出自同一作者，是把「Show, don't tell」视觉发现流程普及开来的代表性 Skill。它除了内置 12 套精选风格预设（分深色、浅色与特色三大类），还以渐进披露的方式整合了 `beautiful-html-templates` 的 34 套 **Bold Template Pack**——先读轻量 `selection-index.json`{: .filepath }，只在初筛后加载候选模板的 `preview.md`，最终定稿时才载入唯一选中模板的完整设计规范。

相比纯模板库，Frontend Slides 额外补齐了端到端演示链路：支持用 `scripts/extract-pptx.py`{: .filepath } 提取现有 `.pptx` 的文本、图片和备注并重构为现代网页演示稿；内置固定 16:9 舞台响应式 CSS 与键盘翻页；并提供一键部署到 Vercel（`scripts/deploy.sh`{: .filepath }）以及通过 Playwright 截取 1920×1080 每一页合并成 PDF（`scripts/export-pdf.sh`{: .filepath }）的脚本。

### 更多生态工具速览

如果你的工作流偏向在线对话预览或传统 Docs-as-Code 出版，还可以结合以下工具一并考量：

| 工具 / 项目 | 形态 | 核心特点 | 典型适用场景 |
| :--- | :--- | :--- | :--- |
| **[Explain This](https://github.com/analyticalmonk/explain-this)** | Agent Skill | 生成 Distill.pub 风格单文件 `index.html`，带粘性双栏布局、手写 Canvas 交互图，并内置 `fact-checking-explainers` 事实核查门禁 | 论文精读、底层原理解析、新员工代码库导读长文 |
| **[Claude Artifacts](https://claude.ai/) / OpenAI Canvas** | 对话内嵌沙盒 | 零配置，在聊天窗口右侧实时预览交互式 HTML/React/SVG 并即时对话修改 | 探索性原型、临时交互计算器、轻量数据看板 |
| **[Slidev](https://sli.dev/) / [Marp](https://marp.app/)** | Markdown 编译框架 | 源码仍是纯 Markdown，通过生态主题编译为 HTML 幻灯片或 PDF，支持代码高亮与组件扩展 | 需要长期存放在 Git 里、频繁迭代且多人协作的技术演讲稿 |
| **[Quarto](https://quarto.org/)** | 科学出版工具链 | 支持把 Markdown 与 Python/R 代码块、交互图表统一编译为高质量 HTML 报告、电子书或论文 | 数据分析报告、压测基准报告、可复现研究文档 |

## 横向对比与选型决策

把前文提到的几类主流方案放在同一张表里比较，可以清楚看到各自在「源码形态、交互能力、手调成本和验证机制」上的取舍：

| 工具 | 主要交付物 | 源码 / 中间层 | 是否支持画布手调 | 自动化质量门禁 | 最适合的场景 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Archify** | 10 类交互图、单页解读页、架构诊断工作台 | Typed JSON IR / Markdown | 支持离线 Direct Edit | 9 项几何校验 + Chrome 视口检测 + 原子替换 | 架构评审、排障单页报告、代码库依赖诊断、PR 架构导览 |
| **Next AI Draw.io** | 标准 `.drawio` / PNG / SVG | draw.io XML | 原生完整 draw.io 画布 | 截图自查 + 版本卡片对比回滚 | 云架构图（AWS/K8s）、需要反复手工微调的长期架构资产 |
| **Diagram Design** | 54 种编辑风静态 HTML + SVG | HTML + Inline SVG | 偏向通过 Agent 重绘 | `self_check.py` + `verify_geometry.py` + 对比度校验 | 博客配图、白皮书、品牌化静态出版插图、旧图批量翻新 |
| **Beautiful HTML Templates** | 多页风格化 HTML 幻灯片 | 34 套静态 HTML/CSS 模板 | 直接改 HTML/CSS | 3 份真标题预览对比 + 设计系统锁定 | 主题鲜明、审美要求高的产品发布、复盘与分享演示 |
| **Visual Explainer** | 交互审查页、状态机回放页、演示稿 | `.src.html` + 共享样式包 | 轻交互（页内批注/点选） | Playwright 桌面/手机接触表截图自检 | 替代终端长表格与 ASCII 图、PR Diff 评审、方案核查 |
| **Frontend Slides** | 单文件 16:9 HTML 演示稿 + PDF | 单文件 HTML + 预设/模板包 | 直接改 HTML/CSS | 视觉预览三选一 + 16:9 舞台规则 | 零基础快速出精美网页 PPT、已有 `.pptx` 现代化翻新 |

落到实际项目中，可以顺着下面这条决策树在几秒钟内完成选型：

![AI 生成 HTML 文档与图表工具选型决策](/assets/images/202612/ai-html-tool-selection.png){: width="760" }
*图：按交付形态（演示幻灯片、手调云架构图、交互式单页报告、出版级静态插图）快速定位匹配的工具组合。*

## AI 生成 HTML 文档的工程化最佳实践

工具选好之后，真正决定团队能否把 HTML 文档用顺手的，是围绕它建立的一套可复用工程习惯。以下四条实践可以直接落到日常仓库与写作工作流里。

### 实践一：保留「纯文本源 + 生成物」双轨，不要让 HTML 替代真相源

直接把几千行自包含 HTML 提交进代码库并让同事在 PR 里审查正文改动，很快会因为样式和 SVG 路径噪音导致评审瘫痪。更稳妥的做法是**把「人类和 AI 共同维护的源」与「给人看的 HTML 成品」明确分层**：

```text
docs/
├── rfcs/
│   ├── 014-payment-retry.md              # 事实源：Git Diff 清晰，用于 PR 评审与 AI 检索
│   ├── 014-payment-retry.architecture.json  # 结构化图源（如 Archify JSON IR）
│   └── rendered/
│       ├── 014-payment-retry.html        # 生成物：面向评审会与跨团队分享的交互页
│       └── 014-payment-retry-arch.png    # 静态快照：嵌入 Markdown、Wiki 或博客
└── .gitattributes                        # 将 rendered/*.html 标为 linguist-generated
```

在仓库根目录配置 `.gitattributes`{: .filepath }，能让 GitHub / GitLab 在 PR Diff 中默认折叠生成的 HTML 文件，把评审注意力集中在 Markdown 和 JSON 源文件的语义变化上：

```gitattributes
docs/**/rendered/*.html linguist-generated=true diff=false
```

如果采用「先生成单页 HTML 解读，再补写纯文本摘要」的逆向流程，可以参考 Visual Explainer 的做法：在生成 `report.html` 的同时输出一份极简 `report.md` 伴生索引，记录核心结论、关键指标和源码引用路径，方便后续会话中的 Agent 快速检索，而不必每次都把整份带样式的 HTML 塞进上下文窗口。

### 实践二：先锁定 Design Tokens 与单文件骨架，再让 AI 填充内容

如果你不借助现成 Skill，而是直接让 Claude Code、Cursor 或 Codex 生成一份定制 HTML 技术报告（比如压测报告、故障复盘或架构白皮书），**千万不要让模型在空白画布上自由发挥 CSS**。先在团队规则或 Prompt 中固定一份最小、零外部依赖、支持亮暗主题和打印友好的 HTML 文档骨架，只让 AI 往语义区块里填数据与内联 SVG。

下面是一份可直接复用的单文件技术文档最小骨架，内置语义化 CSS 变量、响应式表格防溢出、亮暗切换以及 `@media print` 纸张适配，打开即可离线浏览：

```html
<!DOCTYPE html>
<html lang="zh-CN" data-theme="light">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>接口 P99 抖动根因复盘报告</title>
  <style>
    :root {
      --bg: #f6f6f4;
      --surface: #ffffff;
      --ink: #1f2430;
      --muted: #525d73;
      --border: rgba(31, 36, 48, 0.14);
      --accent: #b8421f;
      --accent-soft: rgba(184, 66, 31, 0.08);
      --font-sans: -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif;
      --font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }

    html[data-theme="dark"] {
      --bg: #1b1f2a;
      --surface: #242938;
      --ink: #f0f2f7;
      --muted: #aeb6c7;
      --border: rgba(240, 242, 247, 0.16);
      --accent: #f08a59;
      --accent-soft: rgba(240, 138, 89, 0.14);
    }

    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--ink);
      font-family: var(--font-sans);
      line-height: 1.65;
    }

    .page {
      max-width: 980px;
      margin: 0 auto;
      padding: 32px 24px 64px;
    }

    header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      padding-bottom: 20px;
      border-bottom: 1px solid var(--border);
    }

    .eyebrow {
      font-family: var(--font-mono);
      font-size: 12px;
      letter-spacing: 0.08em;
      color: var(--muted);
      text-transform: uppercase;
    }

    h1 { margin: 6px 0 8px; font-size: 28px; line-height: 1.25; }
    .meta { font-size: 13px; color: var(--muted); font-family: var(--font-mono); }

    .theme-btn {
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--ink);
      border-radius: 6px;
      padding: 6px 12px;
      font-size: 13px;
      cursor: pointer;
    }

    .summary {
      margin: 24px 0;
      padding: 18px 20px;
      background: var(--accent-soft);
      border-left: 3px solid var(--accent);
      border-radius: 0 6px 6px 0;
    }

    .summary strong { color: var(--accent); }

    section {
      margin-top: 28px;
      padding: 20px 24px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
    }

    h2 { margin: 0 0 12px; font-size: 18px; }

    .table-wrap { width: 100%; overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; }
    th, td {
      text-align: left;
      padding: 10px 12px;
      border-bottom: 1px solid var(--border);
      white-space: nowrap;
    }
    th { color: var(--muted); font-weight: 600; }

    @media print {
      html[data-theme="dark"] {
        --bg: #ffffff;
        --surface: #ffffff;
        --ink: #111111;
        --muted: #444444;
        --border: #cccccc;
      }
      .theme-btn { display: none; }
      section { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <main class="page">
    <header>
      <div>
        <div class="eyebrow">Incident Postmortem · 2026-12-22</div>
        <h1>结算接口 P99 延迟飙升根因复盘</h1>
        <div class="meta">Commit: 9f1a1cf · Scope: checkout-api · Owner: Platform Team</div>
      </div>
      <button class="theme-btn" id="themeToggle" type="button">切换暗色</button>
    </header>

    <div class="summary">
      <strong>核心结论：</strong>P99 延迟从 80 ms 升至 600 ms，均值仅上涨 4 ms，原因是缓存击穿时并发回源触发了连接池排队。将热点 Key 改为 <code>singleflight</code> 合并回源后，P99 恢复至 76 ms。
    </div>

    <section>
      <h2>关键指标前后对照</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>指标</th>
              <th>故障窗口（14:10–14:25）</th>
              <th>修复后（15:00–15:15）</th>
              <th>证据来源</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>平均耗时（Mean）</td>
              <td>38 ms</td>
              <td>34 ms</td>
              <td>Prometheus <code>http_req_duration_avg</code></td>
            </tr>
            <tr>
              <td>P99 耗时</td>
              <td>612 ms</td>
              <td>76 ms</td>
              <td>Prometheus <code>http_req_duration_p99</code></td>
            </tr>
            <tr>
              <td>DB 连接池等待超时</td>
              <td>142 次 / 分钟</td>
              <td>0 次 / 分钟</td>
              <td><code>internal/store/pool.go:84</code></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </main>

  <script>
    const root = document.documentElement;
    const btn = document.getElementById("themeToggle");
    btn.addEventListener("click", () => {
      const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
      root.setAttribute("data-theme", next);
      btn.textContent = next === "dark" ? "切换浅色" : "切换暗色";
    });
  </script>
</body>
</html>
```

这份骨架刻意守住了四条底线：零外部字体与 CDN 依赖（内网断网也能秒开）、不使用 `box-shadow` 堆砌层次、宽表格单独套 `.table-wrap` 防止撑破手机屏幕，以及在打印模式下强制回退到白底黑字并隐藏交互按钮。

### 实践三：在交付前运行自动化校验脚本，拦截溢出与断链

模型生成的 HTML 经常出现两类肉眼扫代码很难发现的问题：一是依赖了外网 CDN 脚本或未内联的本地相对路径，发给同事后样式丢失；二是在窄屏或 1280px 笔记本屏幕上发生横向溢出、文字截断或元素重叠。

可以在项目里放一个极简的静态 + 浏览器验收脚本，作为 Agent 交付前的必跑步骤。下面的 Python 脚本检查单文件 HTML 是否完全自包含（无外链脚本/样式、无未闭合标题）、是否满足离线安全要求，并调用本地 Chrome 无头模式生成桌面与窄屏两张预览图供复查：

```python
#!/usr/bin/env python3
"""Verify self-contained HTML deliverables and render desktop/mobile previews."""

from __future__ import annotations

import pathlib
import re
import shutil
import subprocess
import sys

EXTERNAL_ASSET_RE = re.compile(
    r"""<(?:script|link|img)\b[^>]+(?:src|href)=["'](https?://[^"']+)["']""",
    re.IGNORECASE,
)


def check_html_static(html_path: pathlib.Path, allow_google_fonts: bool = False) -> list[str]:
    text = html_path.read_text(encoding="utf-8")
    errors: list[str] = []

    if not re.search(r"<title>.+?</title>", text, re.IGNORECASE | re.DOTALL):
        errors.append("missing non-empty <title> element")
    if "viewport" not in text:
        errors.append("missing <meta name=\"viewport\"> tag for responsive rendering")
    if "@media print" not in text:
        errors.append("missing @media print rules for PDF/paper export")

    for match in EXTERNAL_ASSET_RE.finditer(text):
        url = match.group(1)
        if allow_google_fonts and url.startswith("https://fonts.googleapis.com/"):
            continue
        errors.append(f"external runtime dependency breaks offline viewing: {url}")

    return errors


def find_chrome() -> str | None:
    candidates = [
        shutil.which("google-chrome"),
        shutil.which("chromium"),
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ]
    for path in candidates:
        if path and pathlib.Path(path).exists():
            return path
    return None


def capture_previews(html_path: pathlib.Path, out_dir: pathlib.Path) -> None:
    chrome = find_chrome()
    if not chrome:
        print("skip screenshot: Chrome/Chromium not found", file=sys.stderr)
        return

    out_dir.mkdir(parents=True, exist_ok=True)
    uri = html_path.resolve().as_uri()
    for name, width, height in [("desktop", 1440, 900), ("mobile", 390, 844)]:
        out_png = out_dir / f"{html_path.stem}-{name}.png"
        subprocess.run(
            [
                chrome,
                "--headless=new",
                "--disable-gpu",
                "--hide-scrollbars",
                "--force-device-scale-factor=2",
                f"--window-size={width},{height}",
                f"--screenshot={out_png}",
                uri,
            ],
            check=True,
        )
        print(f"preview saved: {out_png}")


def main() -> int:
    if len(sys.argv) < 2:
        print(f"usage: {sys.argv[0]} <file.html> [preview_dir]", file=sys.stderr)
        return 2

    html_path = pathlib.Path(sys.argv[1])
    errors = check_html_static(html_path)
    if errors:
        for err in errors:
            print(f"FAIL: {err}", file=sys.stderr)
        return 1

    print(f"PASS: static checks ok for {html_path}")
    if len(sys.argv) >= 3:
        capture_previews(html_path, pathlib.Path(sys.argv[2]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
```

把这个脚本写进项目级规则（如 `AGENTS.md`{: .filepath } 或 `.cursor/rules/`{: .filepath }）后，Agent 每次生成或修订 HTML 文档都会自动执行检查；一旦检测到外部 CDN 依赖、缺少打印样式或预览图里出现截断，就会在同一轮对话内完成修复。更多关于 Skill 规则与验证脚本编排的经验，可以参考 [OpenAI Skills 最佳实践]({% post_url 2026-06-29-openai-skills-best-practices %})。

### 实践四：按交付环节组合工具链，而非用一款工具包打天下

实际团队协作中，很少有一款工具能同时做到「出版级视觉克制」「随时手拖微调」「全仓库静态诊断」和「16:9 演讲动效」。更高效的做法是按环节分工：

1. **需求对齐与 PR 评审**：使用 **Archify** 或 **Visual Explainer** 读取真实仓库与 Git Diff，生成单页交互报告发到群里或挂到 PR 评论，让评审者顺着高亮链路和源码引用快速确认改动范围。
2. **长期维护的云基础设施拓扑**：使用 **Next AI Draw.io**（通过 MCP 接入）生成标准 `.drawio` 文件存入仓库；后续小改动直接在画布上手拖或圈选对话微调，避免整图重排。
3. **技术博客、RFC 附图与对外发布**：使用 **Diagram Design** 按本站或公司品牌色生成内联 SVG，通过 `verify_geometry.py` 校验后导出 2 倍分辨率 PNG 嵌入 Markdown 正文（类似本博客 [Chirpy 主题使用指南]({% post_url 2026-03-21-chirpy-theme-in-action %}) 中的插图管理方式）。
4. **季度汇报、技术分享与路演**：使用 **Beautiful HTML Templates** 配合 **Frontend Slides**，先用真实标题对比三套风格封面，定调后再产出整套单文件网页 Deck，线下发邮件时附带导出的 PDF 快照。

## 注意事项与防坑指南

### 警惕「精致排版掩盖事实幻觉」

这是 AI 生成 HTML 文档最容易踩的坑。纯文本 Markdown 里出现一个可疑的调用关系或性能数字时，读者往往会保持警惕；但当同样的内容被包装成杂志级排版、带高亮节点的架构图和色彩统一的指标卡片后，人的心理防线会明显降低，很容易把模型臆造的组件关系当成系统现状。

防范手段必须在生成阶段介入：

- 要求工具或 Prompt 为关键架构节点、指标数字和代码结论**标注明确出处**（文件名、行号、Commit Hash 或监控查询语句），像 Archify 的 `SRC` 证据卡片和 Visual Explainer 的 `/fact-check` 那样把核验路径留在页面里。
- 明确区分**实测数据（Measured）**与**示意数据（Illustrative）**：在时序图、瀑布图或压测对比表里，凡是用于举例的占位耗时，必须在图注或副标题显式注明，避免流转几次后被同事当成真实基准值引用。

### 离线可用性与外链脆弱性

许多 AI 生成的 HTML 默认在 `<head>` 里引入 `cdn.jsdelivr.net`、`unpkg.com` 或 Google Fonts。在内网环境、飞书/企微离线预览或几个月后某个 CDN 路径变更时，页面会直接白屏或排版崩坏：

- **样式与脚本尽量全部内联**，不依赖运行时拉取 React、Tailwind CDN 或 Chart.js；优先使用原生 CSS 和内联 SVG。
- **字体明确降级策略**：如果文档需要内网离线打开或发给外部客户，提前在 `font-family` 中配好中文系统字体栈（如 `PingFang SC`、`Noto Sans SC`、`Microsoft YaHei`），并开启工具的离线/系统字体模式（例如 Diagram Design 的 `Font source: system` 与 `self_check.py --offline`）。

### 信息不能只藏在悬停或点击交互里

交互面板（Tooltip、折叠抽屉、Tab 切换）能显著提升浏览器里的阅读体验，但**静态首屏必须承载全部核心事实**。一旦读者按 `Cmd+P` 打印成 PDF、把页面转成长图发进群里，或者在禁用 JavaScript 的安全预览器里打开，所有依赖 `hover` 或点击后才渲染的内容都会丢失。设计交互页面时，应当把交互作为「聚焦高亮与辅助导览」，而不是隐藏正文结论的抽屉。

### 安全边界：切勿把不可信输入直接拼接进 HTML

当 Agent 读取外部仓库、Issue 文本、日志或第三方文档并生成 HTML 时，源文本里的 `<script>`、`onerror` 属性或恶意链接如果未经转义直接拼进模板，生成的本地 `.html` 文件在浏览器打开后就会触发 XSS。使用成熟工具的强类型 IR 渲染器（如 Archify）或静态无脚本模板（如 Diagram Design 默认静态模式）能从根源上规避大部分注入风险；若自行编写生成脚本，务必对所有动态文本执行 HTML 实体转义，且不要在生成页面里嵌入可执行的第三方远程脚本。

## 参考资源

### 官方仓库与文档

- [Archify 官方网站](https://archify.si/) 与 [GitHub 仓库（tt-a1i/archify）](https://github.com/tt-a1i/archify)
- [Next AI Draw.io（DayuanJiang/next-ai-draw-io）](https://github.com/DayuanJiang/next-ai-draw-io) 与 [MCP Server 文档](https://next-ai-drawio.jiang.jp/en/mcp)
- [Diagram Design（cathrynlavery/diagram-design）](https://github.com/cathrynlavery/diagram-design) 与 [在线图库](https://cathrynlavery.github.io/diagram-design/)
- [Beautiful HTML Templates（gerryyang2025/beautiful-html-templates）](https://github.com/gerryyang2025/beautiful-html-templates) 与 [上游仓库（zarazhangrui/beautiful-html-templates）](https://github.com/zarazhangrui/beautiful-html-templates)
- [Visual Explainer（nicobailon/visual-explainer）](https://github.com/nicobailon/visual-explainer)
- [Frontend Slides（zarazhangrui/frontend-slides）](https://github.com/zarazhangrui/frontend-slides)
- [Explain This（analyticalmonk/explain-this）](https://github.com/analyticalmonk/explain-this)

### 站内延伸阅读

- [Agent Skills 实践指南]({% post_url 2025-12-12-agent-skills-in-action %})
- [OpenAI Skills 最佳实践]({% post_url 2026-06-29-openai-skills-best-practices %})
- [MCP（Model Context Protocol）实战]({% post_url 2025-04-13-mcp-in-action %})
- [Harness Engineering：让 AI 编程智能体稳定交付的工程环境]({% post_url 2026-10-28-harness-engineering %})
- [Chirpy 主题使用指南]({% post_url 2026-03-21-chirpy-theme-in-action %})
