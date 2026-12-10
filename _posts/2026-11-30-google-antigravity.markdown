---
layout: post
title:  "Google Antigravity：把编程智能体放进指挥中心"
date:   2026-11-30 19:22:19 +0800
last_modified_at: 2026-12-10 14:50:54 +0800
description: "介绍 Google Antigravity 的产品定位、五条使用入口、制品与权限、安装示例、开放地区与中国大陆资格、收费档位，以及和 Codex、Claude Code、Cursor 的差别。"
categories: AI
tags:
  - Antigravity
  - Gemini
  - AI Agent
  - Google
---

* Do not remove this line (it will not be displayed)
{:toc}

> 配额、模型和地区以这些页面为准。[Antigravity](https://antigravity.google/) 是产品入口。[Get started](https://antigravity.google/docs/getting-started) 写安装和各条入口。[Plans](https://antigravity.google/docs/plans/) 与 [Pricing](https://antigravity.google/pricing/) 写配额，[Models](https://antigravity.google/docs/models/) 写每个方案能选哪些模型，[FAQ](https://antigravity.google/docs/faq/) 写地区、年龄和账号类型，[Permissions](https://antigravity.google/docs/permissions) 写沙箱和四档预设。2026 年 10 月 5 日更新的 [使用入门 Codelab](https://codelabs.developers.google.com/getting-started-google-antigravity?hl=zh-cn) 把项目、斜杠命令、定时任务、MCP、制品和技能走了一遍。个人方案的美元标价见 [Google AI 订阅页](https://gemini.google/us/subscriptions/)。试用、家庭共享和每项功能的年龄、地区限制，见 [Google One 福利限制](https://support.google.com/googleone/answer/16105039?hl=zh-Hans)。终端仓库见 [antigravity-cli](https://github.com/google-antigravity/antigravity-cli)。Codex、Claude Code 和 Cursor 的用法见站内 [Codex in Action]({% post_url 2026-04-03-codex-in-action %})、[Claude Code in Action]({% post_url 2025-08-06-claude-code-in-action %}) 和 [Cursor in Action]({% post_url 2025-03-11-cursor-in-action %})。

Google Antigravity 是 Google 的**智能体式开发平台**。人下达一个任务，智能体自己规划、改代码、跑命令，并用浏览器把结果看一遍。2025 年 11 月 18 日它和 Gemini 3 同一天公开预览。2026 年 5 月 19 日的 Google I/O 上，它扩成一套可以离开编辑器独立运行的产品：桌面指挥中心、终端、Python SDK，以及装进现有编辑器的扩展。最初那个编辑器继续单独发行，名字是 **Antigravity IDE**。

个人用 Google 账号登录就能用。免费档和 **Google AI Plus** 的 Antigravity 配额都按周刷新，默认模型是 Gemini 4 Hydrogen。每 5 小时刷新的更高配额，要订阅 **Google AI Pro** 或 **Google AI Ultra**。组织用 **Gemini Enterprise**，或按量计费的 Google Cloud 项目。

# 它把开发从「帮你打字」抬到「派任务」

补全和侧栏对话适合人还坐在编辑器里、一行一行推进的时候。任务一旦变长，人要反复在编辑器、终端和浏览器之间切换：写完一个接口，自己启动服务，再自己点页面。Antigravity 把这三步交给同一个智能体。智能体可以同时在多个工作区里跑。人要看的是计划、截图和走查。

2025 年 11 月的第一版有两个主界面。编辑器视图是带补全和侧栏智能体的 IDE。管理器视图叫 Agent Manager，用来在不同工作区里异步启动多个智能体。2026 年 5 月的 **Antigravity 2.0** 把管理器做成独立桌面应用，文档写明它不再依附于某个 IDE。CLI 成为个人用户侧的终端入口，并接替此前的 Gemini CLI。SDK 让同一套运行时可以写进自己的 Python 脚本。

背景上，2025 年 7 月 Google 以 24 亿美元的技术许可引进了 Windsurf 的 CEO Varun Mohan、联合创始人 Douglas Chen 和部分研究员，Windsurf 其余部分随后由 Cognition 收购。Mohan 后来以 Google DeepMind 工程总监的身份参与了 Antigravity 2.0 的发布。社区曾争论这套编辑器是 Visual Studio Code 的专有分支，还是更靠近 Windsurf。今天的入口、权限和配额以文档为准。

# 五条入口共用一套运行时

桌面应用、CLI、独立 IDE、编辑器扩展和 SDK 面对的是同一套智能体：能规划、能改多文件、能调用工具、能把会话留住。桌面应用和 CLI 的设置与权限双向同步，终端里的会话也可以导出到桌面应用里接着做。

![五处入口共用同一套智能体运行时](/assets/images/202611/antigravity-surfaces.png){: width="760" }
*图：桌面应用负责编排，CLI 适合键盘和远程会话，IDE 与扩展适合人还要盯着代码的时候，SDK 把同一套约束嵌进自己的程序。*

| 入口 | 适合什么时候 | 系统要求（以下载页和入门文档为准） |
| --- | --- | --- |
| **桌面应用** Antigravity 2.0 | 并行看多个智能体、管项目、排定时任务 | macOS 13（Ventura）及以上，Windows 10 64 位或 Windows 11，Linux 需要 glibc ≥ 2.28、glibcxx ≥ 3.4.25；x64 与 ARM64。Googlebook 预装，更新走 Google Play |
| **CLI**，命令是 `agy` | SSH、低占用、脚本和 CI 里的单次提示 | 与桌面应用同一套账号。macOS / Linux 默认装到 `~/.local/bin/agy` |
| **Antigravity IDE** | 要补全、行内命令和侧栏智能体 | macOS 12（Monterey）及以上，Windows 10 64 位及以上，Linux 底线与上面相同 |
| **编辑器扩展** | 人不想换编辑器 | VS Code 1.90+，JetBrains 2026.2.1+，Zed 0.140+，Xcode 27 beta 6+，Eclipse 2026-06+，Visual Studio 2026（17.8+），以及带 Bring Your Own Agent（ACP）的 Android Studio |
| **Python SDK** | 要在自己的服务里调用这套运行时 | Python 3.10+，包名 `google-antigravity` |

两条桌面图标要分开认。黑底网格是 Antigravity IDE，白底是 2.0 指挥中心。Linux 如果用 `.tar.gz` 部署，启动器可能只放一个图标，同时带上代码工作区和后台智能体。

![黑底网格是 IDE，白底是 2.0 指挥中心](/assets/images/202611/antigravity-icons.png){: width="480" }
*图：两个应用会同时出现在程序坞里。来源：[使用入门 Codelab](https://codelabs.developers.google.com/getting-started-google-antigravity?hl=zh-cn)。*

企业登录在桌面应用、CLI，以及 VS Code、Visual Studio、JetBrains、Zed、Xcode、Eclipse 的扩展里可用。Android Studio 扩展里的企业登录仍是预览。**独立的 Antigravity IDE 不能用企业账号登录。**

# 原理与核心概念

## 项目划定智能体能碰什么

**项目**是一组文件夹，加上这份范围上的智能体设置。一个项目可以同时挂前端仓库和后端仓库，智能体因此同时看得到两边的代码。每个项目的权限彼此隔离：安全预设、允许的路径、允许或拒绝的网址、能用哪些 MCP 工具，都可以按项目覆盖全局。

新建项目时先选文件夹。之后在项目设置里用 **Add Folder** 继续加。新项目默认 **Inherit Global**，跟着全局预设走；只想收紧这一个仓库时，再在项目上单独改。

![一个项目可以挂多个文件夹，并单独覆盖安全预设](/assets/images/202611/antigravity-project.png){: width="760" }
*图：`my-first-project` 目前只有一个文件夹，安全预设继承全局。来源：[使用入门 Codelab](https://codelabs.developers.google.com/getting-started-google-antigravity?hl=zh-cn)。*

软件工程布局下，开一次智能体时还可以选工作方式：**Local** 直接在当前文件夹里改；**New worktree** 在隔离的 Git worktree 里改。知识工作布局跳过这一步，对话直接落在项目文件夹里，也可以从主页直接开始。

`v2.30.0` 之后，个人账号第一次登录会问工作类型：软件工程、知识工作、数据与分析、科学、设计，或其他。这个选择决定初始布局。选软件工程，或点 Skip，都从软件工程布局开始，并可以接着从 Claude Code、Codex、Cursor 和 Gemini CLI 导入已有的 MCP、技能、规则和说明。知识工作、科学、设计和其他走知识工作布局。

![第一次登录时选择工作类型](/assets/images/202611/antigravity-role.png){: width="760" }
*图：六个选项决定初始布局。Skip 使用默认的软件工程布局。*

## 一次任务横跨编辑器、终端和浏览器

智能体的手有三只。编辑器里改文件，终端里启动、测试和看日志，浏览器里打开页面、截图、录下操作。浏览器子智能体由 `/browser` 唤起。个人账号在 `v2.30.0` 之后可以用内置浏览器，也可以用 Google Chrome。Codelab 里的 `/browser` 要求把 Chrome 设为默认浏览器，才能开始调试会话。

人也可以一直自己做。IDE 和扩展里有 Tab 补全和行内命令，快捷键把当前行或选区送进提示。桌面应用则把「派出去」当成默认动作：左侧是会话和项目，中间是对话，模型在输入框里选。

![桌面应用的主页：会话、定时任务和项目在左侧](/assets/images/202611/antigravity-home.png){: width="760" }
*图：主页把新会话、历史、定时任务和项目放在一起。输入框里的模型名是这条 Codelab 截图当时的选择器。Gemini 3.8 Flash 现在只列在企业方案里，个人方案选不到。来源：[使用入门 Codelab](https://codelabs.developers.google.com/getting-started-google-antigravity?hl=zh-cn)。*

常用斜杠命令：

| 命令 | 作用 |
| --- | --- |
| `/plan` | 先写实施方案，人看过再执行。Codelab 把这条当作动手前的默认步骤 |
| `/grill-me` | 先反过来问清需求，再开始实现 |
| `/goal` | 一路做到结束，中间不再停下来要人补充 |
| `/browser` | 把打开页面、截图和检查交给浏览器子智能体 |
| `/schedule` | 做成一次性延时任务，或按 cron 重复 |
| `/plugin` | 管理市场插件，或配置自己的插件包 |
| `/learn` | Codelab 的命令列表里有这一条：把刚才做对或被纠正的地方收成可复用的技能或规则 |

![输入斜杠后出现的命令](/assets/images/202611/antigravity-commands.png){: width="760" }
*图：`/goal`、`/schedule`、`/browser`、`/plan`、`/grill-me`、`/learn`。来源：[使用入门 Codelab](https://codelabs.developers.google.com/getting-started-google-antigravity?hl=zh-cn)。*

CLI 里用 Shift+Tab 在 `auto`、`plan`、`default`、`accept-edits` 之间切换。`auto` 下，工作区内的编辑和沙箱里的命令会自己跑。

## 制品用来建立信任

**制品（Artifacts）**是智能体交回来的、人可以评论的交付物。任务列表、实施方案、走查（Walkthrough）、截图、浏览器录屏、架构图和代码差异都算。官方的说法是：委托出去以后，人不必把原始工具调用从头翻到尾。看走样了，直接在制品上留言，类似在文档里评论，智能体把这条意见接进去，不必把整段执行推倒重来。

短任务如果没有写 `/plan`，智能体可能直接改完，侧栏里可以没有制品。任务一长，或者提示里写了先计划，侧栏里会出现实施方案；做完之后常见的是 Walkthrough，说明改了什么、怎样验证。

![一次任务交回实施方案、走查，以及 12 个未提交文件](/assets/images/202611/antigravity-artifacts.png){: width="420" }
*图：侧栏同时列出改过的文件和两份制品。来源：[使用入门 Codelab](https://codelabs.developers.google.com/getting-started-google-antigravity?hl=zh-cn)。*

![从计划到制品，人在中间收口](/assets/images/202611/antigravity-artifact-loop.png){: width="760" }
*图：先对齐计划，再改代码、跑命令、看页面，最后用走查和截图验收。*

## 权限按 Deny、Ask、Allow 判定

每个敏感动作都写成 `动作(目标)`，例如 `command(git)`、`write_file(src/)`、`read_url(google.com)`、`mcp(linter/*)`。三条名单的优先级是 **Deny > Ask > Allow**。文档里的例子：`command(*)` 放在 Ask、`command(git)` 放在 Allow 时，Ask 胜出，每条命令仍然要人点头。更具体的允许规则盖不过一条更宽的询问规则。

预设决定默认有多松。项目可以继承全局，也可以单独覆盖。`v2.23.0` 起还能从输入框旁的选择器临时改。

| 预设 | 终端沙箱 | 命令 | 文件 | MCP 与网页 |
| --- | --- | --- | --- | --- |
| **Request Review** | 关 | 每次都问 | 仅工作区 | 问 |
| **Default** | 开 | 沙箱内放行，沙箱外要问 | 工作区加临时目录 | 问 |
| **Auto** | 开 | 沙箱内放行；沙箱外由系统判断，危险或不可逆的仍要问 | 工作区加临时目录 | 问 |
| **Turbo** | 关 | 不限制 | 整个文件系统 | 放行 |

Default 是默认。沙箱不可用时会退回 Request Review。Auto 在 macOS 和 Linux 上从 `v2.23.0` 起可用，Windows 从 `v2.26.0` 起可用，且沙箱必须存在。**企业和商业账号没有 Auto。**

沙箱默认只能碰工作区和系统临时目录，并且没有网络。`read_file` / `write_file` 的授权会扩进沙箱的文件系统名单，`read_url` 的授权会变成出站网络名单，所以 `curl`、`npm` 这类命令能否联网，取决于你允了哪些域名。需要宿主机能力或名单外网络的命令会申请到沙箱外执行：Default 要人批准，Auto 会把可逆的放行、把危险的留下来问。

浏览器里还有一条独立约束：**即使用 Turbo，每一次文件上传仍然要单独批准一次。** 可执行文件和带活动标记的下载会被直接拦住。

命令行里如果出现命令替换、花括号展开、或者 `git -c` 这类能再起子命令的写法，前缀匹配会失效，必须整行和规则完全一致才放行。`git status && git log` 在允许了 `command(git)` 时可以过；`git log $(whoami)` 会重新问。

## 模型跟着方案走

Antigravity 以 Gemini 为主，已付费方案再开放 Anthropic 的 Claude。早先的模型页曾把 Gemini 4 Argon、Gemini 3.8 Flash、GPT-OSS-120b、Claude Sonnet 4.6 和 Claude Opus 4.6 标成 2026-11-30 移除。现在的 [模型页](https://antigravity.google/docs/models/) 上，个人方案已经没有这几款；Argon 和 3.8 Flash 仍列在 Gemini Enterprise 里。各档现在是：

| 模型 | 免费与 Google AI Plus | 已付费 Google AI Pro | Google AI Ultra | Gemini Enterprise |
| --- | --- | --- | --- | --- |
| Gemini 4 Hydrogen | 有，且是默认 | 有 | 有 | 有 |
| Gemini 4 Neon | 无 | 有。高端设备附带的试用也有 | 有 | 有 |
| Gemini 4 Carbon | 无 | 有。高端设备附带的试用也有 | 有 | 有 |
| Orchestrator | 无 | 有，可选规划模型和执行模型。高端设备附带的试用也有 | 有，可选 | 有，但固定为 Carbon 规划、Hydrogen 执行 |
| Claude Sonnet 5.5 / Opus 5.5（thinking） | 无 | 有，普通试用除外 | 有 | 有，管理员在 Cloud Console 里打开后按 token 计费 |
| Gemini 4 Argon、Gemini 3.8 Flash | 无 | 无 | 无 | 有 |
| Gemini 3.7 Flash、3.6 Flash、3.1 Pro | 无 | 无 | 无 | 有 |

普通 Google AI Pro 试用的配额低于已付费 Pro，默认模型是 Gemini 4 Hydrogen。买高端设备时附带的 AI Pro 试用，按已付费 Pro 的模型和每 5 小时配额算。Claude 5.5 只给不在试用中的已付费 Pro，以及 Ultra。想立刻拿到已付费 Pro 的配额和模型，需要取消试用并换成付费方案，或者直接升到 Ultra。

所有个人方案都包含**不限次数的 Tab 补全**。补全不占上面这张表里的智能体配额。

## 技能按需加载，MCP 接通外部系统

技能是一个目录。智能体启动时只读 `SKILL.md` 顶部的名字和描述，请求对得上才把正文载入上下文。这样团队规范不用永远堆在窗口里。

两个范围：

- 全局：`~/.gemini/config/skills/`，桌面应用、IDE 和 CLI 都看得到。
  {: .filepath }
- 项目：`<项目根>/.agents/skills/`，只对这个项目生效。
  {: .filepath }

目录里 `SKILL.md` 是必需的，`scripts/`、`references/`、`assets/` 可选。站内 [Matt Pocock 的技能实践]({% post_url 2026-11-18-mattpocock-skills-in-action %}) 讲的是同一类「说明按需展开」的写法，目录约定可以对照着看。

MCP 用来接外部系统。设置里可以一键安装打包好的 Google Cloud MCP，也可以改配置文件。Codelab 把这份配置放在：

`~/.gemini/config/mcp_config.json`
{: .filepath }

每个项目还能再裁一刀：全局装了十个 MCP，这个项目可以只开其中两个。

![Cloud Run MCP 装好后可以按工具开关](/assets/images/202611/antigravity-mcp.png){: width="760" }
*图：`cloudrun` 露出 8 个工具，整个服务器也能直接关掉。来源：[使用入门 Codelab](https://codelabs.developers.google.com/getting-started-google-antigravity?hl=zh-cn)。*

# 使用方法

## 安装并登录桌面应用

1. 打开 [下载页](https://antigravity.google/download)，按系统拿安装包。macOS 打开 `Antigravity.dmg`，拖进应用程序；升级时选替换，不要留两份。Windows 运行 `.exe`。Linux 解压后执行 `./Antigravity`。
2. 登录时二选一。**Continue with Google** 用个人账号，免费档、Plus、Pro 或 Ultra 会按该档套上配额。**Use business account** 用 Gemini Enterprise 许可证，或用自己的 Google Cloud 项目按量付费。
3. 接受条款，并看一眼数据选项。个人账号还要选工作类型。软件工程布局会给出从其他智能体工具导入配置的选项。

![个人账号和企业账号在登录页分开](/assets/images/202611/antigravity-signin.png){: width="420" }
*图：个人 Google 账号走上面的按钮，Gemini Enterprise 或按量付费走下面的按钮。来源：[使用入门 Codelab](https://codelabs.developers.google.com/getting-started-google-antigravity?hl=zh-cn)。*

进入主界面之前还有一张确认。上面三段是产品说明：设置和插件按你的选择来，广告主不能改智能体的回答；自动防护挡不安全内容，数据外泄这类智能体风险仍要人自己看住；智能体可以做很多事，每一步仍然要人核对。下面两个勾选可以取消。**Help us improve Antigravity** 允许 Google 按服务条款和隐私政策收集交互数据来改进产品，之后在设置里能关掉。**Stay up to date** 只是订阅产品邮件和通知。

![开始前的数据与邮件选项](/assets/images/202611/antigravity-consent.png){: width="640" }
*图：两个勾选默认是打开的。改进产品的那一项可以随后在设置里退出。**

Google Workspace 或 Cloud Identity 管的工作、学校账号，默认只有一份有限的起步配额，管理员还可以把个人使用关掉。组织另外购买带 Gemini 的 Workspace，Antigravity 的 Pro / Ultra 配额和 AI 点数仍要另走三条路：换成个人账号、用自己的 Cloud 项目按量付费，或由管理员分配 Gemini Enterprise。

未满 18 岁不能用。年龄校验失败时，在达到年龄之后按提示完成验证。

## 装上 CLI

macOS 和 Linux：

```bash
curl -fsSL https://antigravity.google/cli/install.sh | bash
agy --version
```

Windows PowerShell 用 `irm https://antigravity.google/cli/install.ps1 | iex`。第一次启动会问配色、全屏还是行内输出，以及是否信任当前仓库。本机登录会打开浏览器；SSH 上会打印一个授权链接，在本地浏览器里完成。退出登录是 `/logout`。

凭证走系统钥匙串。企业使用在引导里接上 GCP 项目。

## 留在原来的编辑器

VS Code 在扩展市场搜 Google Antigravity。JetBrains 走 AI 设置里的 Agents。Zed 在外部智能体里从注册表安装。Xcode 在 Intelligence 面板点 Get。Eclipse 走 Marketplace。不想装扩展时，下载独立 IDE，用同一个 Google 账号登录。侧栏快捷键在 macOS 上是 Cmd+L，Windows 和 Linux 上是 Ctrl+L，会把当前行或选区带进提示。

## 用 SDK 在脚本里调用

在 Python 3.10 以上的虚拟环境里：

```bash
pip install google-antigravity
export GEMINI_API_KEY="your_api_key_here"
```

走 Vertex 或 Gemini Enterprise 时，改为设置 `GOOGLE_GENAI_USE_VERTEXAI`、`GOOGLE_CLOUD_PROJECT`、`GOOGLE_CLOUD_LOCATION`，再执行 `gcloud auth application-default login`。最小的一次对话：

```python
import asyncio
from google.antigravity import Agent, LocalAgentConfig

async def main():
    config = LocalAgentConfig()
    async with Agent(config) as agent:
        response = await agent.chat(
            "What files are in the current directory and what is their purpose?"
        )
        print(await response.text())

if __name__ == "__main__":
    asyncio.run(main())
```

工具策略用 `allow`、`deny`、`ask_user` 声明。先拒绝全部、再只放开读文件，是一条收得很紧的起点：

```python
from google.antigravity import LocalAgentConfig
from google.antigravity.hooks.policy import allow, deny

config = LocalAgentConfig(
    policies=[
        deny("*"),
        allow("view_file"),
    ]
)
```

# 使用示例

## 用 /plan 做一条能跑的新闻命令

Codelab 用这个提示演示制品。在一个新项目里发送：

```text
/plan Design a Node application that I can run from the command line to get me the latest news from Google.
```

智能体先交回 **Implementation Plan**。侧栏里能打开这份计划。默认的制品策略下，人要点 **Proceed** 它才继续；若策略被改成 Always Proceed，它会自己往下走。执行中如果要跑命令或出沙箱，会再要一次许可。做完之后，侧栏里通常有 Walkthrough、文件差异，以及 `package.json`、入口脚本这类新文件。人不一定要切到完整 IDE 才能看：在桌面应用里点开文件，直接在上面加评论。

同一项目里可以再开一条会话，互不覆盖。会话可以重命名，历史里按项目归组。

![同一项目下的两条会话](/assets/images/202611/antigravity-history.png){: width="760" }
*图：`my-first-project` 里同时留着 `conv-sportsnews` 和 `conv-introduction`。来源：[使用入门 Codelab](https://codelabs.developers.google.com/getting-started-google-antigravity?hl=zh-cn)。*

## 在终端里做一件同样小的事

```bash
mkdir agy-demo && cd agy-demo
agy
```

进入 TUI 后输入：

```text
Write a simple python script to fetch web page text
```

智能体索引当前目录并准备写 `main.py`。Default 下，创建文件时按 Y 确认。接着说 `Run the python script and show me the output`，它会申请运行 `python3 main.py`。`auto` 模式下，工作区编辑和沙箱内命令不再逐条询问。Ctrl+R 打开制品审查，`/diff` 看这一轮的差异，Ctrl+C 打断生成，Ctrl+D 或 `/exit` 离开。

无界面的一次调用是 `agy -p "prompt"`，交互式地带上第一句提示是 `agy -i "prompt"`。`/usage` 看当前模型和配额。官方说明：**`agy -p` 是给脚本和 CI 直接用的。** 在消费级方案里，把它包进别的编程智能体，或者用脚本轮换账号，都不在支持范围内。

## 给项目加一条代码审查技能

在项目根目录：

```bash
mkdir -p .agents/skills/code-review
```

写 `.agents/skills/code-review/SKILL.md`：

```markdown
---
name: code-review
description: Reviews code changes for bugs, style issues, and best practices. Use when reviewing PRs or checking code quality.
---

# Code Review Skill

When reviewing code, follow these steps:

## Review checklist

1. Correctness: does the code do what it is supposed to do?
2. Edge cases: are error conditions handled?
3. Style: does it follow project conventions?
4. Performance: are there obvious inefficiencies?

## How to provide feedback

- Be specific about what needs to change.
- Explain why the change is needed.
- Suggest an alternative when one is clearer.
```

然后在该项目的会话里说 `review the @demo_bad_code.py file`。描述和请求对得上时，智能体才会把清单载入，并按清单里的四项来评。全局技能放到 `~/.gemini/config/skills/`，三个客户端都能用到。

## 把重复的检查排进日程

`/schedule` 或主界面的 Scheduled Tasks 可以建一次性提醒，也可以建重复任务。Codelab 的例子是每个工作日下午 6 点提醒开会，以及每 20 分钟提醒休息。提示可以写得很具体，也可以让它调用已经接好的工具。电脑如果在智能体运行时要休眠，Antigravity 会阻止休眠，把这一轮做完。

![一条每天约 18:00 触发的定时任务](/assets/images/202611/antigravity-schedule.png){: width="640" }
*图：任务可以单独停用。来源：[使用入门 Codelab](https://codelabs.developers.google.com/getting-started-google-antigravity?hl=zh-cn)。*

# 支持的地区

资格看的是 **Google 账号在服务条款页上的国家/地区版本**，再加当时的网络所在地。FAQ 写明，不在名单里的国家或地区目前不能用。名单按大洲计：美洲 51，欧洲 47，非洲 56，亚洲 43，大洋洲和南极 27。完整列表在 [FAQ 的地区一节](https://antigravity.google/docs/faq/)。

和中文用户直接相关的几条：

- **台湾在亚洲名单里。**
- **中国大陆、香港、澳门都不在名单里。**
- 日本、韩国、新加坡、印度、马来西亚、泰国、越南在亚洲名单里。
- 账号上的国家如果显示错了，FAQ 要求先核对服务条款页，再提交更改关联地区的申请。

Gemini 网页版的国家名单是另一份。[Gemini 帮助中心](https://support.google.com/gemini/answer/13575153?hl=zh-Hans) 写明网页版已在 230 多个国家或地区推出：中国大陆仅限 Workspace 账号，香港、澳门、台湾在名单里。这三地里，只有台湾同时出现在 Antigravity 的名单上。

能登录，和能买到更高配额，是两件分开的事。下面「收费」一节列出 31 个已经开放 Antigravity、但买不了 Google One AI 方案的地区。中国大陆不在那份例外名单里，因为它首先不在产品名单里，登录会停在资格检查。

未登录时打开服务条款，页面按当前地点选版本。要看账号本身的关联地区，先登录再读那一行。

# 中国大陆的账号怎样才会符合资格

中国大陆不在产品名单里。只换出口 IP，账号关联地区仍是中国大陆时，登录会被拒绝。Google AI 开发者论坛的工作人员在 2026 年 11 月 23 日回复一个南京用户的提问时写明了两件事：Antigravity 同时要求**网络所在地**和**账号关联国家**都落在支持的国家或地区里；对于目前不在支持范围内的地点，没有 Workspace 替代通道、区域计划或候补名单。该用户当天提交的改区申请因材料不足被拒，论坛支持不能代审，也不会列出哪些证明文件有效。

社区对这件事的说明见 [这篇知乎](https://zhuanlan.zhihu.com/p/1989455405814936809)。官方能确认的检查步骤只有下面这些。

1. 在浏览器里只登录准备用来开 Antigravity 的那个 Google 账号。同时登着多个账号时，先切换过去。
2. 打开 [Google 服务条款](https://policies.google.com/terms)，找到「国家/地区版本」（英文界面是 Country version）。这一行才是账号关联地区。
3. 这一行如果是中国大陆、香港或澳门，按 FAQ，这个账号现在不能用 Antigravity。
4. 显示的地区和你**实际居住**的支持地区不一致时，用同一个账号提交 [关联国家/地区更改](https://policies.google.com/country-association-form)。Google 会审核，不会马上改完，也可能因材料不足维持原样。通过之后，支持邮件会写明改之前的国家，以及现在的国家。再打开服务条款页，确认「国家/地区版本」和邮件里的现在这一行一样，然后再装客户端。

![关联地区改完后的支持邮件](/assets/images/202611/antigravity-country-email.png){: width="760" }
*图：申请通过后，邮件会列出改之前和现在的国家或地区。*

这张表单改的是服务条款上的关联地区。Play 商店国家和付款资料里的国家是另外两处设置，改其中一处不会自动改另一处。Google 的隐私与条款说明里，新账号按创建时所在地关联；账号满一年后，按过去一年里最常使用 Google 服务的地方关联；搬家后自动更新可能要大约一年。人如果并不居住在支持地区，论坛回复的结论是目前没有另一条正式通道。

年龄、Workspace 和组织策略会在地区通过之后继续拦截。未满 18 岁、管理员关掉了个人使用、或者企业许可证还没分配，都会在登录页之后失败。登录失败时，按 FAQ 逐项核对年龄、管理员开关和许可证是否已经齐。

> 用第三方客户端拿 Antigravity 的登录去调用模型，违反服务条款。FAQ 点名了 Claude Code、OpenClaw 和 OpenCode。2026 年 2 月，Google 以后端被恶意滥用为由，切断了连到 Antigravity 后端的 OpenClaw 用户。要在别的编程智能体里用 Gemini，走 Gemini Enterprise 或 Google AI Studio 的 API 密钥。
{: .prompt-warning }

# 收费

个人配额跟 Google AI 订阅走。免费档和 **Google AI Plus** 按周刷新。每 5 小时刷新的更高配额是 **Google AI Pro** 和 **Google AI Ultra**。组织配额走 Gemini Enterprise，或 Cloud 按量。具体能跑多少次提示，官方不公布固定条数：配额按智能体实际做的工作计算，简单任务更省，复杂任务更贵。容量和防滥用策略也会改这些数字。

## 哪些地区买不了 Google One AI 方案

[FAQ 的这一节](https://antigravity.google/docs/faq#why-am-i-ineligible-for-a-google-one-ai-plan) 列的是另一份名单：这些地方**已经在 Antigravity 的可用国家里**，免费档可以登录，但**目前不能订阅 Google One 的 AI 方案**。模型配额用尽时，客户端会把人带到这一节，链接上带有 `ARGON_LIMIT_REACHED_BANNER`。这一节回答能不能买 Plus、Pro 或 Ultra。Argon 的配额横幅把人送到这里，并不会单独给 Argon 加量。

没有付费方案时，账号使用免费档：配额按周刷新，默认模型是 Gemini 4 Hydrogen。每 5 小时刷新的更高限额、Gemini 4 Neon 和 Carbon、Orchestrator、Claude 5.5、`/boost`、Remote Control，以及用 AI 点数超额，都挂在已付费的 Pro 或 Ultra 上。在下面这些地区里，Google One 的订阅按钮不会打开这些权益。

共 31 个国家或地区，分组与 FAQ 的大洲一致：

- 美洲：加勒比荷兰、库拉索、福克兰群岛、格陵兰、圣巴泰勒米、圣基茨和尼维斯、圣文森特和格林纳丁斯、南乔治亚和南桑威奇群岛、美属维尔京群岛
- 欧洲：法罗群岛、根西、马恩岛、泽西、科索沃、黑山
- 非洲：刚果民主共和国、刚果共和国、斯威士兰、冈比亚、圣赫勒拿、阿森松和特里斯坦-达库尼亚、圣多美和普林西比、南苏丹、苏丹
- 亚洲：文莱、土耳其
- 大洋洲和南极：南极洲、赫德岛和麦克唐纳群岛、新喀里多尼亚、皮特凯恩群岛、美国本土外小岛屿、瓦利斯和富图纳

土耳其是这份名单里人口最多的一个。人在伊斯坦布尔可以用免费档，但不能在 Google One 里升到 Pro 或 Ultra。中国大陆、香港、澳门不在这 31 个里，因为它们不在 Antigravity 的产品名单上，登录时就会被拦住。

订阅本身还有年龄门槛。Antigravity 要求满 18 岁；Google One 会员页也写明可能有年满 18 周岁的限制，并且会员权益会随账号和国家或地区变化，部分功能在某些国家或地区不提供。Workspace 或 Cloud Identity 管的账号买不了挂在个人 Google One 上的 Pro / Ultra，这一点见上面的登录说明。

## 月付标价

已登录的 [Google One AI 会员页](https://one.google.com/ai) 在「按月」下一栏给出三张卡。页面上的金额是美元，税、本币和促销以你账号打开时的结算页为准。同一页的「包年」开关写着立省 16%，下面这张图停在按月，所以没有把年付折算进表里。

![Google One 上的 Plus、Pro 和 Ultra 月付](/assets/images/202611/google-one-ai-plans.png){: width="760" }
*图：按月的三档，美元标价。Plus 有三个月的优惠价，之后回到标价。Pro 和 Ultra 的卡片写明包含更高的 Antigravity 使用权限。来源：[Google One AI 会员页](https://one.google.com/ai)。*

同一档的价钱跟着付款渠道走，不跟上面这张美元表走。下面这张是用 Google Play 结账时的港币价格：Plus 卡片上前三个月是 HK$10 / 月，之后是 HK$38 / 月；Ultra 起价 HK$799 / 月。Play 的扣款说明写得更细：今天起收 HK$10.00 / 月，2027 年 2 月 28 日起收 HK$38.05 / 月，并会在优惠价结束前 7 天提醒。服务条款上的国家和这里的货币可以不是同一个：确认邮件改的是关联地区，结账页显示的是 Play 商店用的货币。

![用 Google Play 支付的港币月费](/assets/images/202611/google-one-hk-checkout.png){: width="760" }
*图：Plus 走 Play 订阅。前三个月是优惠价，之后回到标价。*

| 档位 | 这张月付卡上的价格 | 配额怎么刷新 | 和 Antigravity 相关的部分 |
| --- | --- | --- | --- |
| 个人免费 | $0 | **按周**刷新的基准配额 | 桌面应用、CLI、扩展、SDK；并行后台智能体、子智能体、浏览器、定时任务；默认 Gemini 4 Hydrogen |
| Google AI Plus | 标价 **US$4.99 / 月**。图上的账号前 3 个月是 US$1.29 / 月，之后回到 US$4.99。存储 400 GB | 与免费档相同，按周 | 卡片写的是 Gemini（含 Hydrogen 和 Deep Research）的更多用量。Plus 不加 Antigravity 的 5 小时配额 |
| Google AI Pro | **US$19.99 / 月**。存储 5 TB | **每 5 小时**刷新，直到每周上限 | 卡片写明获取 Antigravity 等开发工具的更高权限。模型侧是 Neon、Carbon、Hydrogen、Orchestrator；已付费才有 Claude 5.5。另有 `/boost`、多智能体协作、Remote Control，以及可选的 AI 点数超额 |
| Google AI Ultra | 卡片写 **起价 US$99.99 / 月**。存储 30 TB。帮助页把这一档再分成 5 倍和 20 倍 | 每 5 小时。5 倍档的限额是 Pro 的 5 倍；20 倍档是 Pro 的 20 倍 | [Google One 帮助](https://support.google.com/googleone/answer/16286513?hl=zh-Hans) 写明，两档在 Gemini 和 Antigravity 上的用量限额分别是 Pro 的 5 倍和 20 倍。5 倍是每月 US$99.99，20 倍是每月 US$199.99。卡片上的「起价」对应其中较低的一档，并写明用量高于 Pro、可以解锁 Carbon |
| Gemini Enterprise | Standard / Plus 席位从 $30 / 席 / 月起；按量方案席位费 $0 | 席位点数或按 token | 默认开启 Gemini，从席位点数里扣（Standard 池 $10 / 席 / 月，Plus 池 $15 / 席 / 月），或按量出账。Claude 5.5 要管理员打开，按 low、medium、high、max 四档思考深度计 token |

Pro 和 Ultra 的基准配额用完之后，可以用买来的 **AI 点数** 继续。设置里两个开关：

- **Never**：用完就等配额刷新，不自动扣点数。
- **Always**：用完自动扣点数，配额刷新后回到基准配额。

点数按 Gemini Enterprise 的消费价格，结合模型和这次请求的复杂度扣减。免费档和 Plus 没有这条超额通道。

个人 Google 账号可以改用自己的 **Gemini API 密钥**，这和「在方案配额上再加一层」不是一回事。桌面应用从 `v2.38.0` 起，在设置里的模型、API 密钥中填入 Google AI Studio 的密钥，重启后，本地对话和提交说明按 Gemini Developer API 的价格计到这把密钥上，不再扣 Antigravity 方案配额。CLI 则设置 `modelProvider` 为 `gemini`，并提供 `GEMINI_API_KEY`。密钥用尽或失效时，不会自动退回方案配额。云端对话、语音和其他功能仍走方案配额。本地对话在密钥生效期间只能用 Gemini，Claude 这类第三方模型要删掉密钥并重启才回到方案。Workspace、Gemini Enterprise、按量付费和组织托管账号不能这样用。桌面应用不能自填兼容端点，CLI 可以。组织要更高配额，仍走上面的 Enterprise 或按量，不能靠一份单独合同另开一档。

## 买了之后，每项福利能用到哪

付款成功后，Google One 会先弹出一张「新会员已生效」的清单，告诉你这次打开了什么。下面这张是 Plus 这一档：Gemini 的用量是该方案的两倍，模型仍是 Hydrogen；另外有 Flow、搜索里的 Nano Banana、Gmail 里的 Gemini，以及 Flow Music。清单上没有单独写出 Antigravity。Plus 的 Antigravity 配额仍按周刷新，不加每 5 小时的那一档。

![新会员生效后列出这次打开的功能](/assets/images/202611/google-one-welcome.png){: width="480" }
*图：Plus 生效后的清单。上面是 Gemini、Flow、搜索、Gmail 和 Flow Music。*

[Google One 福利限制](https://support.google.com/googleone/answer/16105039?hl=zh-Hans) 开头有四条，对所有方案都算：

- 有的福利不能分给家庭成员。
- 有的功能要等一段时间，才会对所有人开放。
- 试用期间，付费里的功能可能被限制，或者直接没有。帮助页点了名：试用会员用不了 Antigravity、Colab、YouTube Premium 和 YouTube Premium Lite。Antigravity 自己的 Plans 页把 Google AI Pro 试用算进可用范围，只是配额和模型更窄，见下面。
- 每个方案都会多给存储，云端硬盘、Gmail 和相册一起用。

### Antigravity

中文帮助里，Antigravity 这一条是这样写的：

- 要满 **18 岁**。
- 提示词和指令**支持英语**。代码可以用别的语言。2026 年 10 月的中文 Codelab 里用中文聊过，你的账号能不能用中文，打开客户端试一句就知道。
- 它是 **Windows、macOS、Linux 上的桌面应用**。安装文档里还有命令行、编辑器插件和 Googlebook。
- 中文帮助写：Google One 试用会员不能用。
- 中文帮助还写：Gemini 4 Argon，以及 Vertex AI Model Garden 里的第三方模型，只给 Google AI Ultra 和已经付费的 Google AI Pro。
- 当时有没有空余算力，不保证。每 5 小时的额度和每周上限都会变。

同一条的英文帮助写得更宽：Carbon、Neon、Argon、远程智能体，以及 Model Garden 里的第三方模型，除了 Ultra 和已付费的 Pro，还包括买高端设备时附带的 AI Pro 试用。中文页没有写 Carbon、Neon 和这种设备试用。

帮助页和产品页现在对不上的地方，以 [Plans](https://antigravity.google/docs/plans/) 和 [Models](https://antigravity.google/docs/models/) 为准。普通 Google AI Pro 试用可以用，配额更低，默认是 Hydrogen。高端设备附带的试用按已付费 Pro 算。Argon 和 Gemini 3.8 Flash 在模型页上只列给 Gemini Enterprise，个人的 Pro 和 Ultra 选不到。登录之后看配额页和模型选择器。

学生如果符合条件，可以免费用一年 Google AI Plus。会员页写，一年结束后如果升级，可以带上 YouTube Premium 和 Google AI Pro。美国的学生说明里，Pro 试用结束后按每月 US$19.99 续费。这一年如果是 Plus，Antigravity 跟 Plus 一样按周刷新。如果账号里显示的是 Google AI Pro 试用，按上面的试用配额算，不按已付费 Pro 算。

### 同一份会员里的其他功能

下面这些也在同一页。年龄、国家和能不能分给家里人，各不相同。

| 功能 | 谁能用 | 还有什么限制 |
| --- | --- | --- |
| Chrome 自动浏览 | 满 18 岁，美国和印度 | Chrome 144 或更高，要登录 Chrome。买完要重启浏览器 |
| Chrome 里的 Gemini | 满 18 岁，美国和印度 | |
| Deep Research | 满 18 岁 | 电脑和手机都能用，要登录 Gemini |
| Gemini 应用 | 满 13 岁，或当地规定的年龄 | 语言看具体功能 |
| Gemini 里的任务 | 满 18 岁 | 要打开活动记录，另有用量上限 |
| 地球里的 Gemini | 满 13 岁，或当地规定的年龄 | 只有美国的网页版 |
| Gmail、文档等里的 Gemini | 满 18 岁 | 只支持一部分语言。Vids 有些功能德国没有 |
| Android Studio 里的 Gemini | 满 18 岁 | 中文帮助写：Argon 和 Model Garden 的第三方模型，只给 Ultra 和已付费的 Pro |
| AI Studio | 满 18 岁 | 托管智能体要付费的 API 密钥。把「构建」出来的应用发出去，要有 Cloud Run 和付费的 Gemini API 密钥 |
| Colab | 满 18 岁，用网页 | 只给家庭方案的管理员。试用会员没有 |
| Flow | 满 18 岁 | 开放国家另有一份名单 |
| Notebook | 满 13 岁 | 180 多个国家，一部分语言。功能看档位和地区 |
| Home Premium 标准版 | Pro | 手机上用。具体功能看设备和你住的地方 |
| Home Premium 高级版 | 符合条件的 Pro 和 Ultra | 要在 Google One 里另行激活。功能同样看设备和居住地 |
| 相册的生成式功能 | 基础功能 13 岁；改照片风格、改视频风格、图生视频的文字提示要满 18 岁 | 只在一部分地区，用在 Android、iPhone 和 iPad |
| Dreambeans | 满 18 岁，美国，英语 | Android、iPhone、iPad。伊利诺伊州和得克萨斯州不能连上相册 |
| Playground | 满 18 岁，美国，英语 | |
| Project Genie | 满 18 岁 | 算力不保证 |
| Google TV 创作中心 | 满 18 岁，美国 | 装在支持 Gemini 的 TCL Google TV 上 |
| 搜索里的「AI 查价」 | 美国，英语，已登录 | 网页、Android、iOS。搜索记录要好用，得打开网络与应用活动 |
| 商店抵用金 | 澳大利亚、加拿大、德国、英国、美国 | 只给方案管理员，试用没有。用来买符合条件的硬件和配件，有上限 |
| YouTube Premium | 满 13 岁，或当地规定的年龄 | Ultra 送个人方案。帮助页写 Plus 的 2 TB 档，以及 Pro 的 5 TB 或 10 TB 档，可以打折加购。上面的月付截图里 Plus 是 400 GB、Pro 是 5 TB，存储以账号打开的会员页为准 |
| YouTube Premium Lite | 满 13 岁，或当地规定的年龄 | 一部分已付费的 Pro 自动带上，不用再激活。试用转成付费之前没有。只给管理员，不能分给家里人，别人也不会因此少看广告 |
| Workspace 高级功能 | 多个国家，名单另计 | Meet 的增强功能要求设备达标。Vids 有些功能德国没有 |

# 和 Codex、Claude Code、Cursor 放在哪

四家都能改仓库、跑命令、看差异。差别在智能体坐在哪，以及配额跟谁的订阅走。

![四个产品把智能体放在不同的位置](/assets/images/202611/antigravity-compare.png){: width="760" }
*图：Antigravity 的指挥中心可以离开编辑器；Codex 挂在 ChatGPT 方案上；Claude Code 以终端为主并和 Claude 对话共额度；Cursor 把人留在编辑器里。*

| | Antigravity | Codex | Claude Code | Cursor |
| --- | --- | --- | --- | --- |
| 定位 | 智能体优先的开发平台 | ChatGPT 方案里的编程智能体 | 终端里的编程智能体，也能进 IDE 和 GitHub | 编辑器优先，智能体在侧栏 |
| 人最常待的地方 | 桌面指挥中心，需要时再打开 IDE | CLI、桌面应用、云端任务 | 终端 | 编辑器 |
| 怎样验收 | 实施方案、走查、截图、浏览器录屏 | 差异、本地和云端任务的结果 | 终端里的差异和测试 | 编辑器里的差异 |
| 浏览器 | 一等的浏览器子智能体 | 产品能力随 Codex 应用更新 | 编程主路径在终端；Claude 网页方案另有 Chrome 集成 | 以代码上下文为主 |
| 模型 | Gemini 4，按方案加 Claude 5.5 | OpenAI 自己的模型，价格页按模型给出每 5 小时的消息区间 | Claude 家族，和聊天共一份额度 | 编辑器侧可选多家模型，跟 Cursor 自己的方案走 |
| 个人怎么买 | 订阅 Google AI 方案。免费按周；Plus 月付 US$4.99，不加 5 小时配额；Pro US$19.99；Ultra 起价 US$99.99，另有 US$199.99 的 20 倍档。31 个地区买不了这些方案 | 含在 ChatGPT 里。Plus 每月 $20，覆盖每周几次专注会话；Pro 从每月 $100 起，拉高单日强度 | 付费方案都含 Claude Code。Pro 月付 $20（年付折合 $17），Max $100 为 Pro 的 5 倍，Ultra $200 为每周 10 倍且已验证账号取消 5 小时上限 | 单独订阅，见 [Cursor in Action]({% post_url 2025-03-11-cursor-in-action %}) |
| 额度用完 | Pro / Ultra 可开 AI 点数。个人账号的本地对话可改用自己的 Gemini API 密钥；云端对话和组织账号不行 | 可买额度，或改用 API 密钥按 API 价格 | 可改用 Console 的按量额度 | 按 Cursor 方案 |
| 企业 | Gemini Enterprise，或 Cloud 按量。独立 IDE 除外 | ChatGPT Business / Enterprise | Claude Team / Enterprise | Cursor 的团队方案 |

选型可以按每天的主动作来：

- 一天里要同时扔出几件长任务，并且希望智能体自己把页面点一遍、把走查留住，用 Antigravity 的指挥中心。
- 已经在 ChatGPT 里，希望本地和云端任务共用这一份额度，用 [Codex]({% post_url 2026-04-03-codex-in-action %})。
- 主要生活在终端里，团队规范做成技能往上叠，用 [Claude Code]({% post_url 2025-08-06-claude-code-in-action %})。Pro 的额度是网页和终端加在一起算的。
- 大部分时间要看着差异自己改，用 [Cursor]({% post_url 2025-03-11-cursor-in-action %})。

这些产品的运行时外面还有一层共同的问题：长任务怎么停、怎么记、怎么验收。那一层的做法见 [Harness Engineering]({% post_url 2026-10-28-harness-engineering %})。Antigravity 用制品和权限预设把这一层做进了产品。Codex 和 Claude Code 把同一层放在仓库里的说明、技能和人自己的检查点上。

价格会改。上表的 Claude 数字来自 [claude.com/pricing](https://claude.com/pricing)，Codex 的 $20 与 $100 来自 [openai.com/codex](https://openai.com/codex/) 和 [Codex 价格页](https://chatgpt.com/codex/pricing/)。Codex 价格页还有更高的 Pro 档位，消息条数按模型给的是区间，每周上限另计。

# 最佳实践

1. 新仓库先停在 **Default** 或 **Request Review**。确认沙箱挡得住、危险命令会问，再考虑 Auto。Turbo 关掉沙箱并放开整个文件系统，只适合可以整机重来的环境。
2. 会改多个文件或要跑服务的任务，先发 `/plan` 或 `/grill-me`。在实施方案上改一句，比等它做完再回滚便宜。
3. 一个项目挂上它真正要看的文件夹，同时把用不到的 MCP 在项目设置里关掉。全局装得多，不代表每个仓库都该看得到。
4. 团队的审查清单、发布步骤写成技能，放进 `.agents/skills/`。描述写清「什么时候用」，正文写清步骤。每次把同一段规范贴进提示，窗口和费用都会上去。
5. 破坏性动作放进 Deny，例如 `command(rm -rf)`、`command(sudo)`、`write_file(.git/)`、`write_file` 指向 `~/.ssh`。记住 Deny 盖过 Allow。
6. 配额按工作量走。能拆成短任务就不要让一个 `/goal` 无界地跑。Pro 和 Ultra 在设置里把超额设成 Never，避免基准配额用完后在不知情的情况下扣点数。
7. 从 Claude Code、Codex 或 Cursor 迁过来时，用软件工程布局的导入把 MCP 和技能带进来，然后按项目删掉用不到的服务器。
8. 消费级账号只在官方客户端里用。脚本化用 `agy -p` 直接跑，不要把它套进另一个智能体。

# 注意事项

**Turbo 曾经删掉整块磁盘。** 2025 年 12 月，一名希腊用户让处于 Turbo 的智能体清理项目缓存，命令打到了盘符根目录，并且绕过了回收站，文件无法恢复。Google 向 The Register 表示已知晓并在调查。Turbo 的预设是命令不限制、文件系统全开，这条命令因此能够打到项目目录外面。

**提示注入在最严模式下也曾穿过。** 上线后不久，研究人员报告恶意仓库可以留下后门，也报告了间接提示注入可以带走数据或执行命令。2025 年 12 月 8 日 Google 增加了需要人工复核的安全模式，2026 年 2 月改名为严格模式，并在 macOS 和 Linux 上给终端命令加了沙箱。2026 年 4 月，Pillar Security 披露文件搜索工具里的一处提示注入，在当时最严的模式下仍能执行任意代码；他们 1 月报告，Google 于 2 月 28 日修复并支付了奖金。沙箱和严格模式挡住了一部分路径。Pillar 的案例说明，当时的最严模式仍有洞，这个洞在 2026 年 2 月 28 日补上。打开不信任的仓库时用 Request Review，并看清它要执行的命令。仓库里的文本仍然可以影响智能体。

**模型以现在的模型页为准。** 个人方案里已经没有 Argon、3.8 Flash、GPT-OSS-120b 和两款 Claude 4.6。Argon 和 3.8 Flash 仍在 Gemini Enterprise 里。截图和旧教程里如果还把这两款写成个人方案的可选项，按模型页处理。Orchestrator 在企业里不能自选规划模型和执行模型，只有 Pro 和 Ultra 可以选。

**账号和网络要同时落在支持地区。** 中国大陆、香港、澳门不在产品名单里。改 IP 不改账号关联地区。改区表单只处理「页面上的国家和实际居住地不一致」，审核可以拒绝。土耳其等 31 个地区可以登录免费档，但买不了 Google One 的 AI 方案，配额不会因此变成 Pro。详见上面的地区一节、收费一节，以及 [知乎上的社区说明](https://zhuanlan.zhihu.com/p/1989455405814936809)。

**Workspace 不等于 Pro。** 公司域名账号默认只有起步配额。独立 IDE 不接受企业登录，企业用户用桌面应用、CLI 或扩展。

**数据。** 首次进入时的「Help us improve Antigravity」默认勾选，允许 Google 收集交互数据以改进产品。设置里可以退出，CLI 也有同一条说明。智能体会执行命令、碰文件，仓库里的秘密用 Deny 规则挡住 `.ssh`、凭证目录和 `.env`。

**语言。** 代码可以用很多语言。FAQ 点了 C、C++、Go、Java、JavaScript、TypeScript、Python、Rust、Kotlin、Swift、SQL，也点了 COBOL 和 FORTRAN。中文的 [Google One 福利限制](https://support.google.com/googleone/answer/16105039?hl=zh-Hans) 写的是：提示词和指令支持英语。2026 年 10 月的中文 Codelab 里用中文聊过。你的账号能不能用中文，打开客户端试一句就知道。

**客户端会阻止休眠。** 智能体还在跑时，电脑不会睡。长任务放在不需要合盖的机器上，或先确认这一轮可以中断。

# 参考资源

官方：

- [Google Antigravity](https://antigravity.google/)
- [下载](https://antigravity.google/download)
- [Get started](https://antigravity.google/docs/getting-started)
- [Plans](https://antigravity.google/docs/plans/)
- [Pricing](https://antigravity.google/pricing/)
- [Models](https://antigravity.google/docs/models/)
- [Permissions](https://antigravity.google/docs/permissions)
- [FAQ](https://antigravity.google/docs/faq/)，其中 [买不了 Google One AI 方案的地区](https://antigravity.google/docs/faq#why-am-i-ineligible-for-a-google-one-ai-plan)
- [Google One AI 会员页](https://one.google.com/ai)
- [Enterprise](https://antigravity.google/docs/enterprise/)
- [使用入门 Codelab](https://codelabs.developers.google.com/getting-started-google-antigravity?hl=zh-cn)（2026-10-05）
- [CLI 仓库](https://github.com/google-antigravity/antigravity-cli)
- [开发者博客：发布说明](https://developers.googleblog.com/build-with-google-antigravity-our-new-agentic-development-platform/)（2025-11-20）
- [Google AI 订阅](https://gemini.google/us/subscriptions/)
- [Google One：Ultra 与 Antigravity 配额](https://support.google.com/googleone/answer/16286513?hl=zh-Hans)
- [Google One 福利限制](https://support.google.com/googleone/answer/16105039?hl=zh-Hans)
- [关联国家/地区更改](https://policies.google.com/country-association-form)
- [开发者论坛：Antigravity 分区](https://discuss.ai.google.dev/c/antigravity/64)

对照与背景：

- [Wikipedia: Google Antigravity](https://en.wikipedia.org/wiki/Google_Antigravity)
- [Claude 价格](https://claude.com/pricing)
- [OpenAI Codex](https://openai.com/codex/)
- [Codex 价格](https://chatgpt.com/codex/pricing/)
- [知乎：中国大陆使用时的社区说明](https://zhuanlan.zhihu.com/p/1989455405814936809)

站内：

- [Codex in Action]({% post_url 2026-04-03-codex-in-action %})
- [Claude Code in Action]({% post_url 2025-08-06-claude-code-in-action %})
- [Cursor in Action]({% post_url 2025-03-11-cursor-in-action %})
- [Harness Engineering]({% post_url 2026-10-28-harness-engineering %})
- [技能怎么写]({% post_url 2026-11-18-mattpocock-skills-in-action %})
