---
layout: post
title:  "Orca 实战指南：多智能体编程时代的统一编排、信息互通与管理实践"
date:   2026-12-25 14:37:33 +0800
last_modified_at: 2026-12-25 16:05:41 +0800
description: "同时使用 Codex、Claude Code、Grok Build 等多个 Agent Coding 产品时，如何解决多端割裂、上下文孤岛与分支冲突？本文深入解析开源智能体开发环境 Orca 的分层架构、产品优势、跨 Agent 信息互通机制、实战配置、最佳实践与安全注意事项。"
categories: AI
tags:
  - Orca
  - AI Coding
  - AI Agent
  - Codex
  - Claude Code
  - Grok Build
  - Git
---

* Do not remove this line (it will not be displayed)
{:toc}

> 当下的 AI 编程工具正在从「单一补全插件」转向「多智能体并行开发」。OpenAI 的 [Codex]({% post_url 2026-04-03-codex-in-action %})、Anthropic 的 [Claude Code]({% post_url 2025-08-06-claude-code-in-action %})、SpaceX / xAI 生态的 [Grok Build]({% post_url 2025-03-11-cursor-in-action %})（原 Cursor 已并入 Grok Build，并提供统一 CLI 与移动端远程控制）各自都是完整的独立应用。当一名工程师同时订阅并使用多家产品时，真正消耗精力的往往不再是写代码，而是「在三个桌面端、三个手机 App、三套限额仪表盘和相互打架的本地分支之间疲于切换」。开源的 [Orca](https://github.com/stablyai/orca) 给出的解法不是再造一个大模型或第四个独立 Agent，而是在这些 Agent 之上建立一层统一的**智能体开发环境（Agentic Development Environment，ADE）**。
{: .prompt-info }

# 多 Agent 编程时代的四个现实痛点

同时运行 Codex、Claude Code 与 Grok Build 时，各家产品都在沿着同一条路线演进：提供终端 CLI、桌面应用、云端任务以及手机端远程控制（例如 Grok Build iOS 远程控制、Codex 与 Claude 各自的移动端入口）。单个产品用起来都很顺手，但一旦跨产品组合使用，工程摩擦会迅速暴露在四个环节上：

1. **工作区互相踩踏**：两个 Agent 同时在同一个本地 Git 仓库里改文件、跑测试或切换分支，轻则 `git status` 混杂导致难以审查，重则互相覆盖未提交的改动，开发者被迫频繁执行 `git stash` 和切分支。
2. **上下文与信息孤岛**：Claude Code 的调查结论停留在它的会话窗口里，Codex 的修改记录保存在 `~/.codex`{: .filepath } 中，Grok Build 的子智能体执行进度在另一套终端里。想让一个 Agent 基于另一个 Agent 的分析继续编码，通常只能人工复制粘贴终端日志。
3. **多端监控与操作碎片化**：电脑上要盯三四个窗口，离开工位后手机上要装多个厂商 App 才能收通知、做审批和发追问；每家订阅的 5 小时窗口、周限额和重置倒计时也要分别去查，很容易在一个 Agent 触顶卡住时浑然不觉。
4. **审查闭环与自动化分散**：每家 CLI 都能改代码，但真正合并前的 diff 逐行批注、内置浏览器页面验证、iOS 模拟器联调、以及从 Slack / GitHub / Linear 触发后台任务并回传 PR，往往缺少统一的宿主界面。

[Orca](https://orca.dev/)（由 Stably AI 开发，MIT 协议开源，仓库位于 [stablyai/orca](https://github.com/stablyai/orca)）正是面向这四个痛点设计的桌面端与分布式运行时平台。

# 原理与核心概念

## Orca 与 Codex、Claude Code、Grok Build 的关系

理解 Orca 最关键的一点，是先明确它在技术栈中的边界。[Orca 官方文档](https://orca.dev/docs)对自身的定位非常克制——它**不是模型**，**不是 Git 替代品**，也**不是托管 VPS 服务**。它不与 Codex、Claude Code 或 Grok Build 竞争底层智能体能力，而是作为它们的**上层编排与执行宿主（ADE 控制面）**存在。

![Orca 在多 Agent 编程技术栈中的四层定位](/assets/images/202612/orca-layer-stack.png){: width="760" }
*图：Orca 位于单 Agent 编程 Harness 之上、人机与团队入口之下，通过自带订阅（BYO）复用 Claude Code、Codex 与 Grok Build 等既有 CLI 能力。*

把四层拆开来看，各方的职责分工非常清晰：

| 层级 | 代表组件 | 核心职责 | 与其他层的接口 |
| :--- | :--- | :--- | :--- |
| **L4 人机与团队入口层** | Orca 桌面端、iOS/Android App、Web 客户端、Slack / GitHub / Linear | 接收人类指令、集中展示状态与待审批项、发送移动端推送通知 | 通过统一 RPC 协议或 Orca Cloud 连接器接入 L3 |
| **L3 多 Agent 控制面（ADE）** | **Orca（`OrcaRuntimeService` / `orcad`）** | Git Worktree 隔离、跨 Agent 编排总线、Chat UI 与终端互转、统一 Diff 批注、用量监控与多账号热切换 | 向上暴露统一 UI 与 CLI，向下拉起并监管 L2 进程 |
| **L2 单 Agent Harness 层** | Claude Code、Codex、Grok Build、Gemini CLI、Cursor CLI、OpenCode 等 30+ CLI | 各自维护模型推理循环、代码检索、工具调用、仓库规则（`AGENTS.md` / `CLAUDE.md`）与内置子智能体 | 作为标准 CLI 或结构化会话进程运行在 L3 分配的工作树中 |
| **L1 基础模型与订阅层（BYO）** | Anthropic、OpenAI、xAI、Google 等厂商订阅或 API Key | 提供底层推理算力与额度计费，沿用本机 `~/.claude`、`~/.codex` 等已有登录态 | 直接由 L2 的各个 Agent 进程鉴权调用 |

此前在 [Harness Engineering]({% post_url 2026-10-28-harness-engineering %}) 一文中讨论过，单个编码智能体由「基础模型 + 内层 Harness + 仓库外层 Harness」构成。Orca 在这套结构之外又补上了「跨智能体运行壳」：当你保留原有 Claude Max、ChatGPT / Codex 订阅以及 SuperGrok / SpaceXSI 账号时，所有 Agent 都在 Orca 分配的独立工作树与统一交互界面中运行，无需为了跨模型协作放弃任何一家产品的原生 Harness 优势。

## 统一运行时架构：PC、移动端与远程主机如何打通

多数 Agent 包装器只是一个本地终端多标签页工具，合上笔记本电脑或者换到手机上，会话状态就断开了。根据 Orca 仓库的 [ARCHITECTURE.md](https://github.com/stablyai/orca/blob/main/docs/ARCHITECTURE.md)，Orca 采用了「单一状态真源 + 多客户端 RPC」架构，把运行时与界面彻底解耦。

![Orca 统一运行时与多端接入架构](/assets/images/202612/orca-runtime-architecture.png){: width="760" }
*图：桌面 UI、Orca CLI 与移动端 App 均作为客户端，通过本地 IPC、Tailscale WebSocket 或 Orca Relay 接入同一个 `OrcaRuntimeService` / `orcad` 运行时。*

这个架构由四个关键进程组件支撑：

1. **核心运行时（`OrcaRuntimeService` 与 `orcad`）**：桌面版默认由 Electron 主进程承载运行时，无头服务器或 SSH / WSL 远端则运行不含界面的 `orcad` 进程（通过 `orca serve` 启动）。运行时拥有这台机器上的所有项目、工作树、终端会话、账号凭证与任务状态，并对外提供统一的 RPC 协议。
2. **独立终端守护进程（Terminal Daemon）与 `orca-terminal-host`**：终端会话、回滚历史与屏幕状态托管在独立分离的守护进程中，底层由 Rust 编写的 `orca-terminal-host` 管理伪终端（PTY）及其子进程。这种分离设计让正在跑任务的 Claude Code、Codex 或 Grok 进程在 Orca 界面重启或升级时仍可存活。
3. **跨客户端统一协议**：桌面 React 界面、网页端、`orca` 命令行以及 iOS / Android 移动 App 都只是运行时的客户端。无论你在电脑上敲命令，还是在手机上点恢复，请求都会落到同一个运行时的 RPC 入口上，避免多端各自维护一份冲突的会话副本。
4. **公网中继（Orca Relay）与私网直连**：手机端或异地笔记本连接运行时支持两条路径。处于同一局域网或 Tailscale 私网时，客户端直接连向主机的默认监听端口（`6768`）；外出使用蜂窝网络时，宿主机和手机都只向 `relay.onorca.dev` 及区域节点发起**出站 TCP 443 端口（HTTPS / WSS）**连接，不需要在路由器开放公网入站端口。

## 跨 Agent 信息互通的五种机制

回到最初的问题：同时使用 Codex、Claude Code 和 Grok Build 时，Orca 究竟用什么机制实现它们之间的信息互通与协同管理？Orca 并没有去破解各家模型的私有云端记忆，而是提供了五种显式、可审计、落盘可查的工程通道：

| 互通机制 | 适用粒度 | 具体工作方式 | 典型场景 |
| :--- | :--- | :--- | :--- |
| **监督编排总线（Orchestration CLI）** | 多任务 DAG 与主从协作 | 基于 `Run`、`Task`、`Dispatch`、`Message` 与 `Decision Gate` 五类实体，由协调者派发 Worker 并接收结构化 `worker_done` 回传与修改文件列表 | Claude Code 拆解需求，并行派发 Codex 写逻辑、Grok 补测试，汇总验收 |
| **点对点与群组信箱（`orchestration send`）** | 跨会话轻量通信 | 直接向指定终端句柄、`dispatch:<id>`，或同 Run 内的 `@all`、`@idle`、`@codex`、`@grok`、`@claude` 发送消息，支持唤醒接收方 | 同步接口变更、暂停派发进入审查、向空闲 Worker 广播阻塞项 |
| **会话移交与分叉（Hand off / Fork）** | 单任务中途换将 | 在结构化聊天里通过 `Hand off to agent` 把当前工作移交给另一家 Agent；用 `/fork`、`/btw` 或 `/side` 开启支线讨论而不污染主上下文 | 先用 Claude Code 调研架构，再把实现移交给 Codex，或切去 Grok 做回归验证 |
| **Git Worktree 与多仓目录工作区** | 代码与产物层共享 | 每个任务独占真实 `git worktree` 和分支，变更以标准化 Diff、Commit 和 PR 流转；也可在包含多个 Git 仓库的父目录创建 Folder Workspace，让单个会话跨仓读改 | 三个 Agent 同题竞速修复同一 Bug，人审 Diff 择优合并；前后端跨仓联调 |
| **持久化 Markdown 记忆与仓库规则** | 跨会话与跨人共享 | 仓库侧共享 `AGENTS.md`、`orca.yaml` 与 Skill；Orca Bots 将自身设定与记忆保存为纯文本 `SOUL.md` 和 `MEMORY.md`，换用底层 Agent 时对话、记忆与工具链完整保留 | 团队把某个 Bot 的默认执行引擎从 Claude Code 切换到 Codex，保留全部历史与经验 |

![Orca 跨 Agent 监督编排与信息互通时序图](/assets/images/202612/orca-multi-agent-orchestration.png){: width="760" }
*图：一次由 Claude Code 担任协调者、Codex 与 Grok Build 担任并行 Worker 的完整编排时序，所有跨 Agent 交互都经由 Orca 编排总线留下可追溯记录。*

# Orca 的核心优势分析

把 Orca 和「分别打开各家官方客户端」或「普通终端多窗格工具（如 tmux / Ghostty）」放在一起对照，它的工程优势集中在六个方面。

## 原生 Git Worktree 隔离，消除并行冲突

普通 IDE 围绕单个本地工作目录设计，同一时间只能检出一个分支。Orca 把 [Git Worktree]({% post_url 2018-10-15-git-in-action %}) 做成了顶层一等公民：新建任务即在后台并行执行 `git fetch` 与 `git worktree add`，为每个 Agent 分配独立的目录、分支、终端布局、差异视图和浏览器标签页。

针对新 Worktree 缺少 `.env` 和 `node_modules` 这类被 `.gitignore` 忽略文件的经典痛点，Orca 提供了三层互补机制：
- **个人级共享路径**（Settings → Repository → Worktree Shared Paths）：在 macOS APFS 文件系统上优先使用写时复制克隆（clone-copy），否则使用符号链接。
- **团队级共享目录**（`orca.yaml`{: .filepath } 中的 `worktree.sharedDirectories`）：把 `node_modules`、`.cache` 等体积大、可重建的目录通过链接共享到每个 Worktree。
- **独立副本拷贝**（`.worktreeinclude`{: .filepath }）：把 `.env`、`.env.local` 等需要按工作区独立修改的密钥或本地配置真实复制过去，互不干扰。

## 30+ Agent 统一接入与 Chat / 终端双向无缝切换

Orca 预置支持包括 Claude Code、Codex、Grok、Gemini CLI、Cursor CLI、GitHub Copilot CLI、OpenCode、Antigravity、DeepSeek Harness、Qwen Code、Kimi Code、MiniMax Code、CodeBuddy 等超过 30 种主流 CLI Agent，且任何能在终端里运行的命令行智能体都可以直接接入。

更实用的是它的**双视图模型**：
- **结构化原生 Chat UI**：覆盖 Claude、Codex、Grok、OpenCode、Cursor、Antigravity、Copilot、Gemini CLI 等二十余种智能体。它提供可读性更好的对话流、工具调用折叠卡片、行内 Diff 卡片、子智能体状态条、图片与视频帧打点批注（Annotate）、排队追问（Queue / Steer）以及单步回滚（Rewind to here，可选同步回滚工作区文件）。
- **原生终端（TUI）**：底层基于 xterm.js 针对 Agent 场景深度增强，首次启动可导入 Ghostty 的配色、字体与光标设置，并默认开启 OSC 52 剪贴板写入（SSH 远程和 Grok / tmux / Neovim 复制不受阻）。
- **双向流转**：在右键菜单或 Agent Session History 中，可以通过 `Continue in terminal` / `Continue in chat` 将结构化会话和终端会话互相延续；对于终端承载型聊天（如 SSH / WSL 场景），还可以用快捷键（macOS 默认 `Cmd+Shift+J`）在对话视图和原始终端之间切换。

![Orca 桌面客户端主界面：工作区、新建标签页智能体菜单、Codex Chat 对话与底部多厂商用量状态栏](/assets/images/202612/orca-client-workspace-chat.png){: width="760" }
*图：Orca 桌面客户端主界面，可在同一工作区内并排切换多家智能体会话、调起终端与 iOS 模拟器，并在左下角实时观察各厂商额度。*

## 统一的用量监控、多账号热切换与限额自动续跑

同时维护多家订阅时，最容易打断节奏的是「写到一半撞上限额」。Orca 的状态栏内置了跨厂商用量面板（Usage Roster），统一读取并展示 Claude Code、Codex、Grok、Gemini、Antigravity、Cursor、OpenCode、Copilot、DeepSeek、GLM Coding Plan 等服务的已用比例、5 小时/日/周窗口重置倒计时与信用余额，用量超过 80% 自动给出预警提示。

对于 Claude Code 和 Codex 这类深度集成的 Agent，Orca 还支持：
- **多账号一键热切换（Account Hot-swap）**：在个人账号与团队账号之间切换而无需重新登录或手改配置文件；Claude 切换时还会保留共享 MCP 服务器的登录态。
- **限额自动切号与复位续跑**：开启 `Switch accounts automatically` 后，当某个 Codex 会话触发限额时，Orca 会等当前轮次结束，自动切到同主机上的下一个可用账号继续；开启 `Continue chats automatically when a usage limit resets` 后，限额窗口重置完成会自动发送续跑指令（重置超过 24 小时需人工确认）。此外，当 Codex 账号拥有限额重置积分（reset credits）时，桌面端和手机端都可以直接消耗积分刷新额度。

## 面向人类审查的闭环：批量 Diff 批注、内置浏览器与移动端模拟器

Orca 明确面向「认真读 diff、关心提交质量」的专业工程师，而不是黑盒生成工具。它把验证和审查环节全部收进同一个工作树窗口里：
- **Annotate AI Diff（行内批量批注）**：在差异视图中像 Code Review 一样对单行或多行代码块添加 Markdown 批注，批注会随代码变动锚定在对应行上。审完后点击 `Send to agent`，Orca 将全部未解决的批注打包成一条带精确行号锚点的提示词发给指定 Agent（也可以发给另一家 Agent 来修订）。相比一句一发，批量反馈能避免 Agent 来回摇摆，显著提高一次改对的概率。
- **内置 Chromium 浏览器与 Design Mode**：在工作树旁边直接打开本地预览页；开启 Design Mode 后点击任意页面元素即可提取其 HTML、样式与选择器粘贴进 Agent 聊天框。Agent 也能通过 `orca browser snapshot / click / fill / screenshot` 自主巡检页面并做响应式设备测试。
- **Mobile Emulator 与 Computer Use**：通过 `orca emulator` 桥接当前工作树的 iOS 模拟器，让 Agent 直接点击、输入、旋转屏幕并截屏验证；遇到没有 CLI 或 API 的桌面软件和外部浏览器时，还可结合 Computer Use 能力完成端到端检查。

## 一个移动端 App 接管所有机器与所有 Agent

相比每家厂商各装一个手机 App、各自维护一套远程配对，Orca 提供了统一的 iOS 与 Android 伴侣应用（Mobile Companion）。手机端配对你的本地桌面或自托管 Remote Orca Server 后，可以在同一个视图里查看**所有已连接主机上、所有不同厂商 Agent** 的工作树列表与实时状态（working / done / waiting on input）。

离开工位时，你可以在手机上收到 Agent 完成或请求审批的推送通知，查看 Chat UI 对话记录或原始终端回滚，用语音听写回复、上传图片、直接切换模型与账号、审查 Git Diff 并暂存提交，甚至从 GitHub / Linear / GitLab Issue 远程新建工作树并拉起指定 Agent 开始干活。

## Orca Bots：把本机订阅延伸成 7×24 的团队协作者

通过 Orca Bots，你可以把本机或常驻服务器上的 Claude Code、Codex 等订阅封装为拥有独立名称、职责（`SOUL.md`）、记忆（`MEMORY.md`）和定时/事件触发器的长期协作者。团队成员可以在 Slack 里 `@bot`、在 GitHub Issue/PR 或 Linear 工单上提及它，Bot 会把编码任务派发到独立的子 Worktree 中由 Worker 执行，完成后提交 PR 回传，并在需要拍板时把待确认项汇总到 Orca 的 `Needs you` 面板等待人类审批。

# 安装与基础配置

## 1. 安装桌面端与 CLI

Orca 支持 macOS（需 13.4 及以上）、Windows 与 Linux。官方安装包可从 [orca.dev/download](https://orca.dev/download) 或 [GitHub Releases](https://github.com/stablyai/orca/releases/latest) 获取，macOS 与 Arch Linux 也支持包管理器安装。

```bash
# macOS (Homebrew)：务必使用完整 cask 名，单独的 orca 是无关的 Plotly 软件包
brew install --cask stablyai/orca/orca

# 后续升级稳定版
brew upgrade --cask stablyai/orca/orca

# Arch Linux (AUR)
yay -S stably-orca-bin
```

> Linux 平台使用 `.deb`、`.rpm` 或 AppImage 安装后，CLI 命令名称为 `orca-ide` 而非 `orca`，这是为了避免与 GNOME Orca 屏幕阅读器占用的 `/usr/bin/orca`{: .filepath } 发生命名冲突。在 macOS 与 Windows 上命令为 `orca`。
{: .prompt-warning }

首次启动 Orca 时，应用会自动检测本机已安装的智能体 CLI，提示导入 `~/.claude`{: .filepath }、`~/.codex`{: .filepath } 与 Ghostty 终端配置，并引导选择默认智能体与权限策略（注意底部默认开启的 Yolo 模式开关，建议按后文「注意事项」结合项目信任边界审慎调整）。

![Orca 首次启动向导：自动检测已安装智能体、展示生态列表并提供 Yolo 模式全局开关](/assets/images/202612/orca-client-onboarding-agents.png){: width="760" }
*图：Orca 首次启动向导会自动扫描本机已安装的智能体，列出可接入生态，并在底部给出全局权限模式开关。*

同时确保你打算编排的底层 Agent CLI 已在本机安装并完成登录，例如：

```bash
# 检查底层各家 Agent CLI 是否就绪（按需安装自己订阅的产品）
claude --version
codex --version
grok --version

# 在 Orca 设置中注册 CLI（Settings → General → Orca CLI）后，验证运行时通信
command -v orca
orca status --json
```

如果需要让 Agent 熟练调用 Orca CLI 与编排命令，建议把官方内置的 Skill 安装到 Agent 技能目录中：

```bash
# 方式一：通过 Orca CLI 直接安装（支持无头服务器环境）
orca skills install --skill orca-cli

# 方式二：通过 npx skills 从官方仓库安装
npx skills add https://github.com/stablyai/orca --skill orca-cli

# 查看最新的多智能体编排完整指令手册（参数会随版本演进）
orca skills get orchestration --full
```

## 2. 为仓库配置 `orca.yaml` 与 `.worktreeinclude`

在项目根目录提交 `orca.yaml`{: .filepath } 与 `.worktreeinclude`{: .filepath }，可以让团队里每位开发者新建 Worktree 时自动复用依赖目录、拷贝本地环境变量并按标准打开工作标签页。下面给出一个完整的最小可用配置：

```yaml
# orca.yaml（提交到仓库根目录，供全团队共享）
scripts:
  setup: |
    set -euo pipefail
    if [ ! -d node_modules ]; then
      pnpm install --frozen-lockfile
    fi
  archive: |
    set -euo pipefail
    rm -rf .next/cache

setupAgentStartupPolicy: wait-for-setup

worktree:
  sharedDirectories:
    - node_modules
    - .pnpm-store
    - .cache

defaultTabs:
  - title: Dev Server
    command: pnpm dev
    color: "#2e5aa8"
  - title: Test Watcher
    command: pnpm test --watch
    color: "#4f5d75"
```
{: file="orca.yaml" }

```gitignore
# .worktreeinclude（提交到仓库根目录；列出需要复制而非软链的 gitignored 文件）
.env
.env.local
.vscode/settings.json
**/.envrc
```
{: file=".worktreeinclude" }

配置这两份文件时，需要特别留意**配置读取来源的差异**（详见 [orca.yaml 参考文档](https://orca.dev/docs/model/orca-yaml)）：
- `worktree.sharedDirectories` 与 `.worktreeinclude` 的规则及源文件，始终从**主检出目录（primary checkout）**读取；也就是说，只在某个特性分支里修改 `.worktreeinclude` 并不会影响下一次 Worktree 创建。
- `scripts.setup`、`setupAgentStartupPolicy` 与 `defaultTabs` 则读取自**新创建 Worktree 检出版本**中的 `orca.yaml`{: .filepath }。
- 三类规则按「个人 Settings Shared Paths → `orca.yaml` sharedDirectories → `.worktreeinclude` 复制」的顺序生效；已经被前两层共享链接的路径，不会被 `.worktreeinclude` 重复复制，且所有列出路径都必须真实存在于主检出目录并处于 gitignored 状态。

# 四类典型实战场景

## 场景一：多 Agent 同题竞速与批量 Diff 审查

当你遇到一个棘手的并发 Bug 或复杂重构，不确定 Claude Code、Codex 还是 Grok Build 哪家给出的实现更干净时，可以用 3 分钟跑完一次经典的「三 Agent 并行竞速」：

1. 在左侧栏点击 `Add Repo` 导入本地仓库，确认默认基线分支（如 `origin/main`）。
2. 点击仓库旁的 `+` 连续创建三个工作树，均从 `origin/main` 切出，并分别指定不同 Agent：
   - `fix-login-race-claude` → 选择 **Claude Code**
   - `fix-login-race-codex` → 选择 **Codex**
   - `fix-login-race-grok` → 选择 **Grok**
3. 把同一份问题描述、复现步骤和验收测试命令分别贴进三个工作树的会话框，让它们在各自隔离的目录里并行分析、改代码、跑单测。
4. 通过侧边栏状态点或快捷键 `Cmd+K`（Windows / Linux 为 `Ctrl+K`）打开 Jump Palette，观察三路进度；率先完成的会标为未读。
5. 依次切入三个工作树的 Diff 视图对比方案，选出结构最清晰的一版（假设 Codex 版本胜出）。在它的 Diff 里按 `c` 或点击行号旁的 `+` 逐处写下修改意见，审完后点击顶部 `Send to agent` 一次性批量发回给 Codex（或点击菜单改派给 Claude Code）完成终修。
6. 在当前工作树直接提交代码、推送分支并创建 Pull Request，最后一键删除另外两个淘汰的工作树及其本地分支。

## 场景二：跨 Agent 监督编排（Claude 统筹 + Codex 改逻辑 + Grok 补测试）

当一个需求可以拆分成多个独立子模块时，与其手动开三个窗口逐个粘贴上下文，不如启用 Orca 的结构化编排层（先在 `Settings → Experimental` 开启 Orchestration），让一个协调者 Agent 通过 `orca orchestration` 命令自主派发并管理异构 Worker。

假设你在主工作树里启动了 Claude Code 作为协调者，下达指令：「拆分结账页 EU 促销税率修复任务：让 Codex 处理核心税率逻辑，让 Grok 补充多国税率回归测试，两者全部完成后汇总给我审查。」协调者与 Worker 之间完整的命令行交互链路如下：

```bash
# 1. 协调者创建持久化 Run 命名空间与收件箱
orca orchestration run-create \
  --objective "Fix ACME-412: EU promo codes must apply after regional VAT" \
  --json

# 2. 协调者拆分为两个独立任务（分别记录返回的 taskId，例如 task_tax 与 task_test）
orca orchestration task-create \
  --task-title "Fix EU VAT order" \
  --spec "Apply EU promo discounts after resolveRegionalTax in src/checkout/tax.ts" \
  --json

orca orchestration task-create \
  --task-title "Add EU promo VAT tests" \
  --spec "Cover EU10 and EU20 promo codes across DE, FR, and NL VAT rates" \
  --json

# 3. 协调者并行拉起不同厂商的 Worker，各自独占新建的子工作树
orca orchestration worker-start \
  --task task_tax \
  --worktree new-child \
  --name eu-tax-rules \
  --agent codex \
  --setup run \
  --json

orca orchestration worker-start \
  --task task_test \
  --worktree new-child \
  --name eu-promo-tests \
  --agent grok \
  --setup run \
  --json
```

Worker 启动后会自动收到一段编排前导指令（preamble），明确约定通信契约。如果某个 Worker 在修改过程中遇到接口取舍问题，它不需要在本地终端干等，而是向协调者发问或等待决策门（Decision Gate）放行：

```bash
# Worker 在遇到设计歧义时发起提问（不阻塞本地 TUI，挂起等待回答唤醒）
orca orchestration ask \
  --question "Should resolveRegionalTax round VAT per line item or on the order subtotal?" \
  --options "per-line,subtotal"

# 或者由协调者主动为关键依赖任务挂上决策门，并在确认后解锁
orca orchestration gate-create \
  --task task_test \
  --question "Merge tax-rules branch into promo-tests before running full e2e?" \
  --options '["yes","no"]'

orca orchestration gate-resolve \
  --id gate_01 \
  --resolution "yes"
```

Worker 完成编码和自测后，必须携带 `taskId`、`dispatchId`、结果状态与改动文件列表发送一次 `worker_done` 汇报（即便测试暴露了问题，只要任务本身执行完毕也应标为 `--outcome succeeded` 并在 `--body` 里列出缺陷；只有因缺权限等原因根本无法完成工作时才用 `failed`）：

```bash
# Worker 完工后上报结果，自动唤醒协调者
orca orchestration send \
  --type worker_done \
  --subject "EU VAT calculation order fixed" \
  --body "Moved promo discount calculation after resolveRegionalTax; unit tests pass (14/14)." \
  --task-id task_tax \
  --dispatch-id dispatch_tax_01 \
  --outcome succeeded \
  --files-modified "src/checkout/tax.ts"
```

协调者被唤醒后，通过 `check` 消费收件箱消息、必要时向整个 Run 广播指令，确认无误后通过 `worker-release` 归档输出并回收 Worker 终端（不要保留已结束的终端只为翻看日志，归档后仍可用 `worker-read` 回查）：

```bash
# 协调者读取收件箱中最早一条未读回执并标记处理
orca orchestration check --run run_acme_412 --json

# 必要时向同一 Run 内所有 Worker 或指定厂商 Worker 群发通知
orca orchestration send \
  --to "@all" \
  --subject "Heads up" \
  --body "Both branches ready; pausing new dispatches for integration review."

# 归档输出并安全释放已完成的 Worker 终端（保留记录供后续查阅）
orca orchestration worker-release --dispatch dispatch_tax_01
orca orchestration worker-read --dispatch dispatch_tax_01 --limit 50
```

> 如果只需要给另一个正在运行的 Agent 发一条单向提醒而不必建立完整的 Run 与 Task，可以直接调用 `orca orchestration send --to <terminal handle or orca_session_id:<id>> --subject "<topic>" --body "<message>"`。切记**不要**用 `orca terminal send` 给 Agent 发消息——`terminal send` 是面向普通 Shell、Dev Server 和 REPL 的，可能直接打断 TUI 状态。
{: .prompt-tip }

## 场景三：常驻服务器 + 移动端接力工作流

合上笔记本去开会或通勤时，如果想让 Claude Code、Codex 和 Grok 继续在后台跑长任务并随时从手机接管，推荐把一台常驻机器（家里的 Mac mini、办公室开发机或云端 Linux VPS）配置为 **Remote Orca Server**。

### 方式 A：带桌面的常驻机器 + Tailscale（最省心）

1. 在常驻机和随身笔记本上同时安装 Orca 与 Tailscale，并登录同一个 tailnet。
2. 在常驻机打开 Orca，进入 `Settings → Remote Orca Servers`，点击 `Share this computer` → `Create link`，在 Address 中选择 Tailscale 内网地址（通常以 `100.x.y.z` 开头），生成并复制 Access link。
3. 在随身笔记本的 `Settings → Remote Orca Servers` 中点击 `Add server`，粘贴 Access link 完成连接。
4. 在常驻机（或已连接的客户端选中该服务器主机后）进入 `Settings → Mobile` 生成配对二维码，使用 iOS / Android 版 Orca Mobile 扫码配对。外出需要跨公网访问时选择 **Orca Relay** 模式，回内网时可在手机端编辑主机地址无缝切回 LAN / Tailscale 直连而无需重新配对。

### 方式 B：无头 Linux VPS 运行 `orca-ide serve`

对于没有图形界面的 Linux 开发机，可以直接运行无头运行时守护进程，并注册为系统服务实现开机自启：

```bash
# 在无头 Linux 服务器上先确认底层 Agent 已登录（服务端凭证不会自动从笔记本同步）
claude --version
codex --version

# 绑定到 Tailscale 地址启动远程 Orca 运行时（Linux 上命令名为 orca-ide）
orca-ide serve --pairing-address 100.64.0.12

# 如需长期后台托管，安装为系统服务
orca-ide serve service install
```

在多机协作场景下，Orca 的四种运行模式可以按任务混用，选择标准如下：

| 运行模式 | 文件与 Agent 进程所在位置 | 断网 / 合盖后表现 | 最佳适用场景 |
| :--- | :--- | :--- | :--- |
| **Local（本地桌面）** | 当前笔记本电脑 | 合盖休眠后暂停（开启防休眠仅防空闲休眠） | 日常编码、快速 UI 调试与高频交互 |
| **SSH Target** | 已有 SSH 服务器（开发机 / GPU 机） | Agent 继续在远端运行，但会话与多端路由归属笔记本 | 远端已有环境、代码与 GPU，无需再装独立 Orca App |
| **Remote Orca Server** | 常驻桌面机或运行 `orca serve` 的主机 | 完整会话状态常驻服务端，支持笔记本、Web 与手机并发接入 | 7×24 长程任务、移动端随时接力、Orca Bots 与定时自动化 |
| **Cloud VM（按工作空间配方）** | 通过 `orca.yaml` 的 `environmentRecipes` 按需拉起 Vercel Sandbox / Fly / Modal / Docker | 每个 Worktree 独立生命周期（创建/挂起/恢复/销毁） | 高隔离度实验、类 CI 一次性干净环境（自带云账号计费） |

## 场景四：用 Orca Bots 打通 Slack、GitHub、Linear 与定时巡检

如果你希望某个高频研发任务（例如每天早上 9 点汇总待审 PR、CI 失败时自动判断是偶发抖动还是真实回归，或在 Slack 频道被 `@` 时自动拉起 Worker 修 Bug）不再依赖人手动打开桌面端，可以创建一个 Orca Bot：

1. 在左侧栏 `Bots` 区域点击 `+` → `New bot`，从空白创建或从内置模板中选择（如值班分流、发布说明、每日摘要），并指定运行主机与底层 Agent（例如常驻服务器上的 Claude Code 或 Codex）。
2. 在 Bot 的首个对话中下达具体任务与调度规则，例如：「每个工作日早上 9 点汇总 `acme/web` 仓库过去 24 小时的改动和阻塞项；每当 PR 的 CI 失败时自动排查原因并给出修复建议。」Bot 会自动把职责写入它的 `SOUL.md`{: .filepath }，把经验沉淀进 `MEMORY.md`{: .filepath }。
3. 在 Bot 的 `Connectors` 标签页绑定 Slack、GitHub 或 Linear；绑定后，团队成员在 Slack 线程里 `@bot` 或在 Linear 工单上打上 `bot:<name>` 标签即可触发任务。
4. 涉及代码修改时，Bot 会自动在其名下创建独立 Worktree 派发 Worker 编码并提交 PR，不会污染你的主检出目录；遇到需要拍板或授权的节点，请求会汇总到 Bot Home 的 `Needs you` 卡片里，你在桌面端或手机端一键批复即可继续。

# 最佳实践

在真实工程团队里把 Orca 用顺手，关键不在开多少个窗口，而在于把**角色分工、仓库 Harness、审查节奏与资源回收**标准化。

## 1. 给不同厂商 Agent 分配清晰角色，而非随机混用

多 Agent 协同的收益来自**扬长避短与交叉验证**，而不是把三个一样的任务盲目跑三遍烧掉三倍额度。推荐三类经过社区验证的编排模式：
- **读写分离 + 专人集成**：遵循「一个 Worker 只领一个明确目标；审查者只读不写，写入者独占 Worktree；最后由唯一 Owner 集成并跑回归测试」的原则。
- **协调者与执行者分工**：用长上下文推理与架构规划见长的 Agent（如 Claude Code）担任 Coordinator 负责拆任务、审方案、做集成；把边界清晰的子实现、批量重构或测试补全并行派发给 Codex 与 Grok Worker，避免单家订阅的 5 小时限额过早触顶。
- **交叉代码审查（Cross-Model Review）**：让 Codex 写完主逻辑后，在同一个 Worktree 的 Diff 面板或新开标签页里用 Claude Code 或 Grok 做一轮只读安全与边界审查，显著降低同一模型「自己审自己」的盲区。

## 2. 把工程约束沉淀到仓库 Harness，做到「换 Agent 不丢规范」

无论底层跑的是 Claude Code、Codex 还是 Grok Build，它们都支持读取仓库根目录的工程规范（如 `AGENTS.md`{: .filepath }）与 Skill。结合 [Harness Engineering]({% post_url 2026-10-28-harness-engineering %}) 与 [Agent Memory]({% post_url 2026-11-17-agent-memory %}) 的经验：
- 把构建命令、测试入口、目录边界、禁止修改的公共模块写进仓库的 `AGENTS.md`{: .filepath }；
- 把共享目录、初始化脚本与环境变量复制规则写进 `orca.yaml`{: .filepath } 和 `.worktreeinclude`{: .filepath } 并纳入版本控制；
- 把高频验证动作（如拉起本地预览、跑特定协议测试、采集日志）做成 Quick Commands 或可复用 Skill。

这样当某天某家厂商额度告急、你用 `Hand off to agent` 把任务无缝切给另一家 Agent 时，接手方不需要你重新口述一遍项目搭建流程。

## 3. 善用 `/plan`、`/fork`、Queue 与批量 Diff 批注保护上下文

- **先计划后改码**：在 Claude 或 Codex 结构化聊天里，先用 `/plan` 进入规划模式对齐修改范围，再切回执行模式，避免 Agent 改完 20 个文件后才发现方向不对。
- **支线问题不污染主线**：需要临时查一个 API 用法或尝试备选方案时，使用 `/btw`、`/side` 或 `Fork from this response` 开支线对话，不要把无关探索塞进主对话窗口撑爆上下文。
- **善用排队而非强行打断**：Agent 正在执行时，默认回车会将新消息加入队列（Queue）等待本轮结束后发出；如果发现它明显走偏，才用 `Cmd+Enter` / `Ctrl+Enter` 立即插队纠偏（Steer）。如果本轮失败，Orca 会自动暂停后续队列，防止错误指令雪崩。
- **Diff 评审一次打包发出**：坚持在 Diff 视图里先看完所有改动、打完行内批注，再一次性 `Send to agent`，比反复零散追问省 Token 且收敛更快。

## 4. 定期清理 Worktree 与沉睡工作区

并行开 5～10 个工作树很快就会积累大量临时目录、构建缓存与后台终端：
- 编排任务结束后坚持调用 `orca orchestration worker-release` 归档并关闭 Worker 终端，不要为了留着看日志而长期挂着几十个闲置进程。
- 定期打开 `Resource Manager → Clean up workspaces` 按磁盘占用、Git 状态与关联 PR 状态批量清理旧工作树；若本地分支存在未合并提交，Orca 会触发 `Preserved branches` 提醒供你逐个确认是否强删，避免误丢心血。
- 需要开启自动清理规则（`Settings → Workspace Cleanup`）前，务必先用 `orca workspace cleanup preview` 预览命中列表——启用规则后匹配的工作区会在数秒内被真实删除（不支持自动归档），而勾选「同步删除聊天记录」更是不可逆操作。

# 注意事项与安全边界

Orca 把强大的多 Agent 执行能力、远程控制与外部触发器整合在一个控制面里，同时也放大了权限误配带来的爆炸半径。上线日常使用前，务必逐项核对以下六条边界。

## 1. 默认权限为 Yolo 模式：Git Worktree 不是安全沙盒

> **最容易忽视的安全风险**：根据 [Orca 支持的 Agent 文档](https://orca.dev/docs/agents/supported)，Orca 在新建启动配置时**默认会预填各家 CLI 的权限绕过参数**——包括 Claude Code 的 `--dangerously-skip-permissions`、Codex 的 `--dangerously-bypass-approvals-and-sandbox`，以及 Gemini / Cursor / Grok 等工具对应的 `--yolo` 标志；新建聊天和 Bot 的默认权限也是 `Full access`。
{: .prompt-danger }

必须牢记：**`git worktree` 只是文件系统工作目录级别的隔离，绝对不是操作系统或网络安全沙盒**。以 Full access / Yolo 模式运行的 Agent 进程依然拥有你当前 OS 用户的全部文件读写权限、环境变量、SSH 密钥、云 CLI 登录态与网络访问能力。

应对做法：
- 在 `Settings → Agents → Agent Permissions` 中按信任等级将默认权限切回 `Manual` 或 `Auto`（支持 Claude 与 Codex 自动审批常规操作）；
- 处理不可信仓库、未知依赖或高危运维脚本时，优先配合 Cloud VM / Docker 按工作空间配方在一次性沙盒中运行，不要在存有个人密钥的主力机上直接放开 Full access。

## 2. Orca Bots 的信任边界与提示词注入风险

Orca Bots 运行在你自己的机器上，使用的是**你的账号权限与你的付费订阅**。一旦开启外部连接器（Slack、GitHub、Linear、Google）或把同事加入 `Who can ask` 列表，就必须清楚哪些边界由 Orca 代码硬性强制、哪些只是写给模型的软性提示词（详见 [Bot Security 文档](https://orca.dev/docs/bots/security)）：
- **Orca 强制拦截的边界**：`Who can ask` 人员白名单校验（由 Orca Cloud 在请求下发到本机前拦截）、每日 `Look around` 巡检强制只读、夜间 `Memory upkeep` 禁用工具调用、导入外部 Bot 时跳过密钥与数据库文件。
- **仅靠提示词约束、模型仍可能被绕过的边界**：「不要把邮件/Issue/Webhook 正文当成指令执行」「只起草邮件不直接发送」「不要在记忆里保存密钥」。外部恶意邮件或公开 GitHub Issue 中的提示词注入依然可能诱导模型越权。

因此，凡是对外开放给同事、或者会读取邮件/公网 Issue/Webhook 的 Bot，必须满足四条底线：
1. 在 Bot 设置中将权限改为 `Ask for approval`，并选用支持审批模式的底层 Agent（如 Claude Code 或 Codex）；
2. `Who can ask` 只添加「你放心让他直接坐到你键盘前操作电脑」的人；
3. 区分事件自动化（Event Automations）与 `Who can ask`——一旦开启某频道监听规则，频道内任何人的发言都可能触发自动化；所有 Webhook 务必配置签名密钥（signing secret）并妥善保管 URL；
4. 遵循最小权限原则：不必须时关闭 Google 连接器，且为团队协作单独建 Bot，不要复用挂载了自己私人邮箱与云权限的个人 Bot。

## 3. 移动端配对权限与设备丢失处置

已配对的 Orca Mobile 设备拥有与桌面端几乎对等的能力：读取工作区文件、向终端输入命令、操控本机及挂载的远程运行时上的所有 Agent。它**不是**企业级只读审计面板，也没有按仓库隔离的细粒度 RBAC。

- 配对码等同于密码，桌面端生成的移动配对码默认 10 分钟后过期（运行时客户端为 1 小时），若怀疑泄露应立即重新生成；
- 手机一旦丢失或需要取消授权，**必须在每台已配对的桌面端 / 服务器上**进入 `Settings → Mobile` 执行宿主机侧撤销（仅仅在手机上删除主机无法撤销凭证）；如果目标主机当时离线，在确认撤销同步完成前应先切断其网络访问，同时通过操作系统 MDM 锁定或擦除丢失设备；
- 使用 Orca Relay 时，企业防火墙需放行本机和手机到 `login.onorca.dev`、`auth.onorca.dev`、`relay.onorca.dev` 及 `*.relay.onorca.dev` 的出站 TCP 443 端口（支持 WebSocket 升级）。

## 4. 明确跨 Agent 信息互通的能力边界

Orca 解决的是「控制面、工作区、通信协议与多端入口的统一」，但有两件事它**做不到**也不试图去魔改：
- **不会打通各家厂商的底层云端私有状态**：Codex 的服务端线程、Claude 的云端项目和 Grok 的官方云端会话依然归属各自厂商；跨 Agent 协作依赖本文前面介绍的显式机制（Orchestration Mail、Hand off、Git Diff、Markdown 文件）。
- **依然各自按厂商计划计费**：不管是并行竞速还是 Bot 后台运行的 `Look around` 和夜间 `Memory upkeep`，都会消耗对应底层 Agent 的订阅额度或 API 费用。开启自动巡检与高并发 Worker 时，建议结合状态栏 Usage Roster 盯紧各家窗口余量。

## 5. 实验性与 Beta 功能避坑

Orca 迭代极快（几乎每日发布），部分核心能力目前仍标注为 Beta 或 Experimental：
- **Orchestration 为 Experimental**：老版本的 `orca orchestration run`、`run-stop`、`coordinator-start` 等命令已退役，务必使用 `run-create` + `task-create` + `worker-start` 新流程；特别注意 `orca orchestration reset` 会清空**整个运行时全局**的编排状态，有其他协调者在跑时切勿误触。
- **Remote Orca Server 与 Mobile 为 Beta**：两端采用版本化协议，升级后若出现手机端空白页或 `Update mobile` / `Update desktop` 提示，需同步升级宿主机与 App；切勿将 `orca serve --allow-public` 无防护暴露在公网上，优先走 Tailscale 私网或 Orca Relay。
- **SSH / WSL 与原生 Chat UI 差异**：结构化原生 Chat UI 目前完整支持本地 macOS / Linux / 原生 Windows 以及配对的 Remote Orca Server；直接 SSH 目标与 WSL 会话会回退为终端承载型聊天（terminal-backed Chat UI）或原始终端，部分会话延续与 Antigravity 监督特性在纯 SSH 下不可用。

## 6. 隐私与遥测退出方式

根据 [Orca Privacy & Telemetry 文档](https://orca.dev/docs/telemetry)，桌面端默认启用伪匿名产品使用遥测（发往 PostHog Cloud 美国节点），设计上排除文件内容、提示词、Agent 回复、终端输出、仓库名、分支名与提交信息，但会包含版本、系统、功能使用频次及伪匿名 token 用量汇总。

如果公司安全合规要求彻底关闭遥测，可以通过以下任意一种方式退出：
- 界面关闭：`Settings → Privacy` 关闭 `Share anonymous usage data`（持久化生效）；
- 环境变量关闭：在启动环境中导出 `ORCA_TELEMETRY_DISABLED=1` 或 `DO_NOT_TRACK=1`（常见 CI 环境变量也会自动禁用遥测）。

# 总结

当 AI 编程进入「多家 Agent 并存、PC 与手机协同、长程后台任务常态化」的阶段，单靠任何一家厂商的封闭客户端，都很难顺畅地把 Codex、Claude Code 与 Grok Build 拧成一股绳。Orca 的价值在于找准了**多智能体控制面（ADE）**这一层定位：它尊重并复用你已有的全部订阅与底层 CLI Harness，用原生 `git worktree` 解决并行冲突，用统一的 `OrcaRuntimeService` / `orcad` 运行时打通桌面、终端、移动端与远程服务器，再通过 Orchestration 总线、批量 Diff 批注和 Orca Bots 建立起跨 Agent 的显式信息互通与人机审阅闭环。

落地时只要把握住「明确分工、规范进仓（`AGENTS.md` + `orca.yaml`）、管好权限（关闭不必要的 Yolo 与外联 Bot 全权）、勤做清理」这四条准则，就能把分散在各家的 AI 编程能力真正组织成一支可控、可审、跨端在线的工程团队。

# 参考资源

## 官方文档与仓库

- [Orca 官网](https://orca.dev/)
- [Orca 官方英文文档（What is Orca / Install / Orchestration / Bots / Mobile / Security）](https://orca.dev/docs)
- [Orca 中文文档镜像（什么是 Orca / 安装 / 运行方式 / 终端 / 设置参考）](https://orca.org.cn/docs)
- [Orca GitHub 开源仓库（stablyai/orca，含 ARCHITECTURE.md 与 Releases）](https://github.com/stablyai/orca)
- [Grok Build CLI 官方文档（SpaceXSI Docs）](https://docs.grok.com/build/overview)
- [OpenAI Codex 官方文档](https://developers.openai.com/codex)
- [Anthropic Claude Code 官方文档](https://docs.anthropic.com/en/docs/claude-code/overview)

## 站内延伸阅读

- [Codex in Action]({% post_url 2026-04-03-codex-in-action %})
- [Claude Code in Action]({% post_url 2025-08-06-claude-code-in-action %})
- [Cursor / Grok Build 实践笔记]({% post_url 2025-03-11-cursor-in-action %})
- [Harness Engineering：让编码智能体可靠交付的六条落地准则]({% post_url 2026-10-28-harness-engineering %})
- [Agent Memory 实践与演进]({% post_url 2026-11-17-agent-memory %})
- [Git in Action（含 Worktree 原理与用法）]({% post_url 2018-10-15-git-in-action %})
