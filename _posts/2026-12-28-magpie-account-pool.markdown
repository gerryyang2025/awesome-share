---
layout: post
title:  "基于 Magpie 的 AI 编程账号池搭建方案：多订阅聚合、智能路由与团队配额治理"
date:   2026-12-28 16:42:47 +0800
last_modified_at: 2026-12-29 13:16:44 +0800
description: "横向对比 Magpie、CLIProxyAPI、Sub2API、OmniRoute、New API、LiteLLM、Bifrost 等业界主流 AI 账号池与网关方案，并基于 yetone/magpie 系统讲解多订阅聚合、协议翻译、Prompt Cache 粘性、Docker / systemd 部署、Gateway Key 团队配额治理与 Orca 协同落地。"
categories: AI
tags:
  - Magpie
  - AI Coding
  - AI Agent
  - Codex
  - Claude Code
  - Docker
---

* Do not remove this line (it will not be displayed)
{:toc}

在深度使用 Claude Code、Codex、OpenCode、Grok 等 AI 编程工具一段时间后，个人重度开发者与中小研发团队往往会同时撞上四个工程痛点：

1. **订阅与额度碎片化**：手里散落着 ChatGPT Plus/Pro、Claude Max、GitHub Copilot、GLM / Kimi / 火山引擎编程套餐以及按量计费 API Key，每个平台都有各自的 5 小时滚动窗口或周配额，写到一半撞上限流就得手动切配置。
2. **协议与客户端锁定**：想用 Claude Code 的终端工作流去跑 ChatGPT 订阅额度，或者在 Codex 里调用 Claude 模型与国产编程套餐，各家在 OpenAI Chat、OpenAI Responses、Anthropic Messages 与 Gemini 协议间互不兼容，流式输出、工具调用和推理思考块（Reasoning）极易错位。
3. **团队共用缺乏治理边界**：如果直接把上游账号登录态或主 API Key 发给团队成员，既无法统计每个人的真实消耗、无法防止单人写死循环刷爆整池周额度，离职或密钥泄露时更是牵一发而动全身。
4. **盲目轮询破坏 Prompt Cache**：普通反向代理式轮询每轮请求都换一个上游账号，直接把长上下文编码会话的 Prompt Cache 命中率打回 0%，反而让额度消耗速度翻倍。

本文参考开源项目 [yetone/magpie](https://github.com/yetone/magpie)（MIT 协议，单 Go 二进制跨平台网关），给出一套从**架构设计、Docker/systemd 部署、多源账号纳管、智能路由与缓存粘性、团队按人限额治理，到客户端接入与安全加固**的完整账号池搭建方案。

> 本文所述命令与配置均以 `yetone/magpie` 官方架构与 `docs/reference.md` 为准。在多用户共享场景下，请务必区分**企业 API Key / 团队授权套餐**与**个人消费者订阅**的服务条款边界（详见文末[合规与运维红线](#93-合规与运维红线)）。
{: .prompt-warning }

---

## 一、业界主流账号池方案全景对比与选型

在动手部署之前，有必要先把 2025–2026 年开源社区围绕「AI 编程订阅聚合与账号池」演化出的**四大流派**摸清楚。不同项目的抽象层级差异很大——有的只做极轻代理内核，有的做成带支付充值的重型运营平台，还有的专攻企业合规 API 网关。

### 1.1 主流开源方案核心维度横向对比

| 方案（GitHub） | 归属流派 | 技术栈 / 依赖 | 协议 | 订阅 OAuth 聚合 | 缓存 / 会话粘性 | 多租户治理与计费 | 最适用场景 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **[Magpie](https://github.com/yetone/magpie)** | 轻量全能订阅网关 | Go 单二进制 + 本地文件 / SQLite 索引（零外部 DB） | MIT | 极强（Claude 官方 CLI 桥接、Codex、Copilot、Gemini、Grok + Coding Plan） | 内置 `stays=auto`（5 分钟 + Cache Token 感知，98% 自动让位） | 内置多窗口预算、账号分组、`@Group` / 模型 / MCP ACL、`/me` 自助页、mTLS | **个人多端协同 & 2–50 人研发团队**（低运维、功能最均衡） |
| **[CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI)** (CPA) | 纯执行层代理内核 | Go 单体（YAML + Auth 文件；可选 PG） | MIT | 极强（Claude / Codex / Gemini / Grok OAuth + API Key） | 支持 `session-affinity`、round-robin 与 `fill-first` | 较弱（仅基础鉴权 Key，无完整租户/计费后台，需外挂统计插件） | 极客自用、Sidecar 代理、或通过 Go SDK 嵌入自研系统 |
| **[Sub2API](https://github.com/Wei-Shaw/sub2api)**（原 CRS 2.0） | 平台级运营号池 | Go + Vue + **PostgreSQL + Redis** | LGPL-3.0 | 极强（多平台 OAuth + API Key + 复合分组） | `previous_response_id` / session 粘滞 + 错误率/TTFT EWMA + Top-K 负载调度 | **最强**（账号/用户并发槽位、等待队列、计费倍率、支付充值、运营后台） | **50 人以上大团队、拼车共享平台或商业级运营号池** |
| **[CliRelay](https://github.com/kittors/CliRelay)** | 团队版 CPA 增强 | Go + Web + **PostgreSQL + Redis** | 开源 | 极强（继承 CPA 全部 CLI 订阅与 OAuth 能力） | 支持粘性会话、按负载/配额刷新优先、首字超时切换 | 强（多租户隔离、RBAC、审计日志、用户自助门户） | 偏好 CPA 协议内核、又需要正规团队权限与审计的组织 |
| **[OmniRoute](https://github.com/cheaper-inference/OmniRoute)**（9Router 超集） | 省钱瀑布流路由 | 自托管网关 + Dashboard | MIT | 强（Tier 1 订阅 → Tier 2 低价 API → Tier 3 免费额度） | 支持 `last-known-good`、配额感知回退与熔断器 | 偏向个人/小团队配额追踪，内建 RTK 等 Prompt 压缩引擎 | **极致降本、聚合海量免费与低价模型额度**的个人/小团队 |
| **[New API](https://github.com/QuantumNous/new-api)** | 渠道聚合分发系统 | Go + React + MySQL/PG + Redis | 开源 | 中强（以 API Key 为主，2026 年初已合并原生 Codex OAuth 渠道） | 支持渠道亲和、权重、优先级与重试 | 强（用户组、表达式计费、OIDC/2FA、Web Playground） | 已有 One API / New API 存量体系，想顺带接入部分订阅渠道 |
| **[LiteLLM](https://github.com/BerriAI/litellm)** / **[Bifrost](https://github.com/maximhq/bifrost)** | 企业合规 LLM 网关 | Python (`LiteLLM`) / Go (`Bifrost`) | MIT / Apache-2.0 | 弱（面向标准云 API：Bedrock / Vertex / Azure / 官方 Key） | 侧重负载均衡、故障转移；Bifrost 额外支持**语义缓存**与 `<200µs` 极低延迟 | 强（企业 Virtual Key、部门预算层级、OIDC 目录同步、护栏、MCP Gateway） | **严格合规的中大型企业**（全走官方 API Key / 云厂商账单，不碰个人订阅） |
| **[CC Switch](https://github.com/farion1231/cc-switch)** / **[CCR](https://github.com/musistudio/claude-code-router)** / **[Orca]({% post_url 2026-12-25-orca-in-action %})** | 本机切换与编排 | 桌面 App（Tauri/Electron）或本地路由 | MIT | 本机单端切换或本地代理，**无中心化多租户服务** | 仅限单机本端会话 | 无（仅服务开发者本机） | 个人本机管理 20+ 编码工具配置，或作为前端对接中心号池 |

### 1.2 四类代表方案深度拆解

为了避免“看表都差不多、落地才踩坑”，下面按架构哲学拆开说说各家真正的差异：

#### 1. 轻量订阅聚合派：Magpie vs CLIProxyAPI vs OmniRoute（及极简派）

这一派全部主打**单机/单容器即开即用**，无需维护 PostgreSQL 和 Redis：

- **CLIProxyAPI (CPA)** 是开源社区最早把多 CLI 订阅（Claude / Codex / Gemini / Grok）做成统一 OAuth 代理的标杆之一，甚至衍生出 Cloudflare Workers 容器化部署方案。它的强项在**纯执行层与协议适配速度**（支持 `fill-first` 错开滚动窗口、`session-affinity` 与 Go SDK 嵌入），但定位刻意保持极简：v6.10.0 后连内置用量统计都剥离给了外部插件，缺乏完整的「成员 Key → 预算周期 → 账号组 ACL」原生模型。
- **OmniRoute**（由 `decolua/9router` 演化并完全超集化）走的是**经济分层瀑布流**路线：把几百个上游划分为 **Tier 1 订阅 → Tier 2 低价 API（DeepSeek / GLM / MiniMax 等）→ Tier 3 免费额度**，并自带 RTK 等多层上下文压缩机制，主打“一分钱掰成两半花”。如果你的核心诉求是榨干各大平台免费/廉价额度，OmniRoute 非常亮眼；但团队按人治理与企业安全特性不如 Magpie 聚焦。
- 此外还有社区的极简衍生派，例如用纯 Rust（禁用 `unsafe`）重写 Magpie 理念的 **[nano-switch](https://docs.rs/crate/nano-switch/latest)**，以及主打极简本机多订阅池的 **[underclass](https://github.com/ghuntley/underclass)**，适合追求极致低内存占用、纯自用的开发者。
- **Magpie 的差异化优势**在于它把“轻运维”与“中小团队刚需治理”结合得恰到好处：仍是单 Go 二进制 + 本地扁平存储（零外部数据库依赖），却原生自带 **Gateway Key 多窗口预算**、**`@Group` 账号隔离**、**`/me` 成员自助页**、**Privacy Masking 隐私脱敏**、**mTLS 双向认证**、**Remote Magpie 级联**以及对 Claude 官方 CLI 的 MCP 桥接——并且直接内置 `magpie accounts import`，可以从 CLIProxyAPI、Sub2API、Codex `auth.json`、`codexbar`、`cswap` 一键迁入既有号池。

#### 2. 平台级运营号池派：Sub2API 与 CliRelay

当共享人数跨过 50 人、并发请求经常同时打满上游账号槽位，或者需要做“套餐售卖/内部分账充值”时，单机本地文件架构就会触到天花板：

- **Sub2API**（由早期高人气项目 [claude-relay-service / CRS](https://github.com/wei-shaw/claude-relay-service) 演进为 2.0 架构，CRS 旧版曾披露认证绕过漏洞，官方也明确建议新部署直接选用 Sub2API）把**账号、用户、分组、并发槽位、等待队列、计费倍率与支付系统**都做成一等数据库模型，后端基于 Go + PostgreSQL + Redis，调度器同时考虑 `previous_response_id` 粘滞、账号实时并发数、运行期错误率 EWMA 与首字延迟 EWMA。代价是部署和日常维护复杂度高出一个量级，且采用 **LGPL-3.0** 协议。
- **CliRelay** 则是基于 CLIProxyAPI 重建团队管理层的代表，同样引入 PostgreSQL 15+ 与 Redis 7+，补齐多租户 RBAC、变更审计日志和终端用户门户，适合熟悉 CPA 生态又需要企业管理面的团队。

#### 3. 企业合规 API 网关派：New API、LiteLLM 与 Bifrost

如果你的公司安全合规部门明确规定**“严禁任何个人 OAuth 订阅入池，所有流量必须走对公发票的企业 API Key 或云厂商（AWS Bedrock / GCP Vertex / Azure OpenAI）”**，那选型重心就该直接转向标准 LLM 网关：

- **New API**：国内部署最广的开源中转/分发平台，Web 控制台汉化完善、支持渠道权重/重试/表达式计费与 OIDC/2FA，2026 年初也通过 PR #2652 补齐了原生 Codex OAuth 渠道支持，适合“企业 API 为主 + 少量订阅补充”的混合形态。
- **LiteLLM** 与 **Bifrost**：标准的企业级 AI Gateway。LiteLLM Python 生态沉淀深、覆盖 100+ 厂商；**Bifrost**（Go + Apache-2.0）则以 `<200µs` 极低转发开销、原生**语义缓存（Semantic Caching）**、OIDC 目录同步和 **MCP Gateway** 成为高并发场景的强劲新秀。

#### 4. 本机切换与编排工具派：CC Switch、CCR 与 Orca

这类工具**不是用来替代中心账号池的，而是和账号池配合使用的**：

- **CC Switch**（Tauri 2 桌面端）与 **Claude Code Router (CCR)** 解决的是开发者本机“同时装了十几个编码 CLI，来回改 JSON/TOML 配置、同步 MCP 和 Skills 太痛苦”的问题。
- **Orca** 解决的是单机多任务 Git Worktree 隔离、多 Agent 并行编排与 Diff 审阅。实际落地时，完全可以用中心 **Magpie / Sub2API** 管凭证与配额，成员本机用 **Orca** 或 **CC Switch** 做开发前端。

### 1.3 一眼选型决策建议

- **个人多设备重度玩家（2–10 个订阅混合）**：首选 **Magpie**（综合体验最好）或 **CLIProxyAPI**（偏爱纯配置化代理）；预算极度敏感、想白嫖免费层叠加兜底，选 **OmniRoute**。
- **2–50 人中小研发团队（内部共用、要按人限额与审计、不想养 PG/Redis 集群）**：首选 **Magpie**（本文重点方案），单容器即可拿下多窗口限额、`/me` 自助页、隐私脱敏与 mTLS。
- **50 人以上大型拼车/运营平台（需要并发队列、等待调度、倍率扣费或充值支付）**：直接上 **Sub2API** 或 **CliRelay**。
- **强合规企业研发部（只走官方 API / Bedrock / Vertex / Azure）**：首选 **Bifrost**（Go 高性能 + 语义缓存）、**LiteLLM** 或 **New API**。

### 1.4 规模天花板：为什么推荐 2–50 人？超过 50 人怎么扩展？

需要特别说明的是：**Magpie 代码里并没有写死“50 人硬上限”**（Go 单进程扛几百个并发 HTTP/SSE 连接本身很轻松）。「2–50 人」是一个**工程与运维体验拐点**——人数再往上走，真正卡脖子的不是转发吞吐，而是以下 **5 个架构层面的结构性瓶颈**：

1. **单机本地文件存储，无法跨节点多活扩容**：Magpie 的核心状态以扁平文件存放在 `/config/magpie/`（`caller-keys.json`、`usage.jsonl`、`routing/<date>.jsonl`、`affinity.json` 等，外加 Artifacts 与 Sessions 搜索的本地 SQLite 索引），依赖本地 POSIX `flock` 与 `gateway.serving.lock` 协调。Kubernetes 中必须使用 `ReadWriteOnce` 卷 + `podAffinity` 绑定到同一节点（仅支持滚动发布期短时重叠，无法跨机多活）；百人高频编码时，`usage.jsonl` 快速膨胀也会拖慢统计查询与重启时的预算回放。
2. **扁平 Key 权限模型，缺少组织 / RBAC / SSO**：Magpie 本质是「1 个超级管理口令（`MAGPIE_WEB_KEY`）+ N 把平铺 Gateway Key」，没有企业 OIDC/SSO 登录、没有部门树与分级管理员，也不支持成员自助申请审批。二三十人时手动增删轮换很轻快；超过 50–100 人后，入离职频繁和多部门成本中心分账会让纯手工管理非常吃力。
3. **单机内存态预算预留，缺少重运营级账务与并发队列**：Magpie 虽支持 Provider/账号级并发槽位与 RPM 排队，但在途请求的预算预留（in-flight reservation）在单机内存估算，官方明确说明同一 Key 并发请求可能略微超支约 1 次调用；也不具备 Sub2API 那种基于 Redis 的分布式用户并发槽位、全局等待队列、计费倍率与余额充值账务体系。
4. **上游订阅子进程与 OAuth 池的运维上限**：接入 Claude Pro/Max 订阅时，Magpie 需要驱动本机真实的 `claude` CLI 子进程并做 MCP 工具桥接，百人高并发下常驻 CLI 子进程与工具状态开销远高于纯 HTTP 转发；同时几十上百个订阅账号的代理 IP 分配、Token 续期与风控替换，也超出了轻量面板的舒适区。
5. **OTLP 遥测采用固定有界队列**：开启完整正文采集（`MAGPIE_OTEL_BODIES=true`）时，后台异步队列固定上限为 **128 条记录 / 128 MiB**，百人团队早高峰并发跑大仓库上下文时容易打满队头丢遥测，且开启 `MAGPIE_OTEL_BODIES_WHOLE=true` 会让单机瞬时内存分配成倍升高。

> **超过 50 人怎么破？**
> - **50–150 人研发部最轻量的扩展法**：不必急着重构，直接**按业务线或部门拆多套独立的 Magpie 容器**（每 30–40 人一套，独立 `/config` 卷、独立上游账号池与域名前缀），既隔离了单点故障和文件锁竞争，又天然实现部门级分账。
> - **何时切换到 Sub2API / CliRelay / Bifrost**：当组织明确需要 **SSO/OIDC 接入、多部门分级管理员 RBAC、跨节点高可用多活、按人并发排队或倍率计费** 时，直接选用基于 PostgreSQL + Redis 的平台架构更合适。
{: .prompt-tip }

下文我们聚焦**运维成本最低、个人与中小团队落地阻力最小的 Magpie 方案**，一步步拆解从架构、部署、纳管、路由到团队治理的完整实践。

---

## 二、总体架构设计

一套面向团队落地的 Magpie 账号池可分为三层：**调用方与客户端层**、**Magpie 统一网关控制面**与**上游多源凭证池**。

![Magpie 多订阅账号池与协议转换网关架构](/assets/images/202612/magpie-pool-architecture.png)
_基于 Magpie 的多订阅账号池与多协议转换网关总体架构_

从端口与组件职责来看，服务端只需要暴露极简界面：

- **网关数据面（默认 `:3425`）**：统一承接 `/v1/chat/completions`、`/v1/responses`、`/v1/messages`、`/v1/codex/models`、`/v1/systemone`、Embedding / Rerank 以及图片/视频生成和 MCP 工具转发。任何来自非回环地址（或带有 `X-Forwarded-For`、`Cf-Ray`、`Tailscale-User-Login` 等代理头）的请求，都会被强制校验 **Gateway Key**，未携带或已禁用直接返回 `401`。
- **Web 管理台与自助面（默认 `:3430`）**：`magpie web` 提供的图形控制台，用于管理账号、路由组、Gateway Key 与实时用量；同时 `:3430` 也会代理客户端 `/v1/*` 网关路径，因此在反向代理后面只需暴露一个入口即可同时支持管理台、成员自助页 `/me` 与模型调用。
- **状态与凭证卷（`/config`）**：单一本地目录，存放 `usage.jsonl` 用量账本、`caller-keys.json`、本地 SQLite 索引、账号凭据、路由组与 mTLS CA。**切勿把 `/config` 放到 NFS/SMB 网络文件系统上**，否则本地 `flock` / SQLite 文件锁与升级期服务锁（`gateway.serving.lock`）会导致损坏或死锁。

---

## 三、Magpie 部署逻辑与 10 分钟快速搭建实战

在真正敲命令前，先把 **Magpie 的部署决策逻辑**捋清，能帮你避开 90% 的返工。

### 3.1 部署前的 4 个核心决策逻辑

1. **宿主机形态怎么选？**
   - **团队共享 / NAS / 轻量云主机（首选 Docker Compose）**：单容器集成 Go 网关 + Web UI + Node 24 + `uv`/`uvx`（可直接跑 MCP）+ Debian 13 slim，升级回滚最干净。容器内 `$HOME` 固定在 `/config/home`，因此 `~/.codex`、`~/.claude` 等登录态和插件 Bun 运行时都自动落在 `/config` 卷里，重建容器不丢数据。
   - **宿主机已有桌面或需要原生驱动本地 `claude` CLI（可选 `systemd` 守护进程）**：如果账号池重度依赖 **Claude Pro/Max 订阅**，Magpie 会调用本机真实的 `claude` 官方二进制并走 MCP 桥接；在宿主机裸跑 `magpie daemon install --web` 配置起来最顺手（当然在 Docker 内也可以 `docker exec -it magpie bash` 安装并登录 CLI）。
2. **镜像渠道怎么选？**
   官方镜像 `ghcr.io/yetone/magpie` 提供多条发布通道：`latest` 一天可能发多个版本，**团队生产环境强烈建议用 `stable`（每周稳定版）或 `daily`（每日 20:00 UTC CI 通过版）**，避免半夜自动拉取尝鲜版引入波动。
3. **单入口还是双端口？**
   容器内 `:3425` 是纯网关端口，`:3430` 是 `magpie web` 控制台端口——但 **`:3430` 同时代理 `/v1/*`、`/v1beta/*`、`/mcp/*` 与 `/backend-api/codex/*` 客户端路由**。因此反向代理（Caddy / Nginx）后面只需把整个域名反代到 `127.0.0.1:3430`，就能在一个 HTTPS 域名下同时提供「管理员控制台 `/` + 成员自助门户 `/me` + Agent 模型接口 `/v1`」。
4. **为什么宿主机自己调 Docker 里的 Magpie 也会报 `401`？**
   这是新手最常踩的坑：容器内 Magpie 看到的宿主机请求来自 Docker 网桥（`172.17.x.1`），它不属于容器内 loopback，因此会被当作远端机器**强制校验 Gateway Key**。只要给每个外部调用方（含宿主机自身）签发一把 `sk-magpie-...` Key 即可彻底解决。

---

### 3.2 方案 A：Docker Compose 一键部署（推荐主方案）

> 官方镜像默认入口是 `magpie serve`（只起网关、不带 Web UI）。如果你希望打开浏览器管理台，务必在 Compose 中显式覆盖 `command: [web, --addr, 0.0.0.0:3430, --no-open]`；同时设置 `MAGPIE_DRAIN` 时要配套调大 `stop_grace_period`，否则 `docker stop` 会在 10 秒时强杀正在排空的流式请求。
{: .prompt-warning }

#### 第 1 步：准备目录与非 root 权限

镜像内置非 root 用户 UID/GID `65532`，先在宿主机创建目录并赋权，同时生成一把随机的 Web 管理口令：

```bash
mkdir -p /srv/magpie/config
chown -R 65532:65532 /srv/magpie/config

# 生成随机 Web 管理口令（记下来用于登录管理台）
openssl rand -hex 24
```

#### 第 2 步：编写 `docker-compose.yml` 与 `.env`

将敏感口令放进同目录 `.env` 文件（权限设为 `600`）：

```dotenv
MAGPIE_WEB_KEY=替换为上面生成的48位随机字符串
MAGPIE_PUBLIC_URL=https://ai-gateway.example.com
# 如需启用 Watchtower 自动更新，再填下面这行
WATCHTOWER_TOKEN=替换为另一段随机字符串
```
{: file="/srv/magpie/.env" }

接着编写 `docker-compose.yml`：

```yaml
services:
  magpie:
    # 生产推荐 stable（周更）或 daily（日更），尝鲜可用 latest
    image: ghcr.io/yetone/magpie:stable
    container_name: magpie
    restart: unless-stopped
    # 显式启用 web 模式，同时拉起 :3425 网关与 :3430 管理台/统一入口
    command: [web, --addr, 0.0.0.0:3430, --no-open]
    ports:
      # 默认仅绑定宿主机回环，配合同机 Caddy/Nginx/Tailscale 对外提供 HTTPS
      # 若仅在受信局域网直连，可改为 "3425:3425" 和 "3430:3430"
      - "127.0.0.1:3425:3425"
      - "127.0.0.1:3430:3430"
    environment:
      MAGPIE_ADDR: 0.0.0.0:3425
      MAGPIE_PUBLIC_URL: ${MAGPIE_PUBLIC_URL}
      MAGPIE_WEB_KEY: ${MAGPIE_WEB_KEY}
      MAGPIE_NAME: "Team Pool"
      DO_NOT_TRACK: "1"
      # 优雅关闭：收到 SIGTERM 后先让在途流式响应排空，最多等 60s
      MAGPIE_DRAIN: "60s"
      # 如需在 Web UI 点一下即可升级容器，取消下面两行注释并启用 watchtower
      # MAGPIE_UPDATE_HOOK: http://watchtower:8080/v1/update
      # MAGPIE_UPDATE_HOOK_TOKEN: ${WATCHTOWER_TOKEN}
    stop_grace_period: 70s
    volumes:
      # 必须是本地 SSD / 块存储（ReadWriteOnce），严禁挂载 NFS/SMB
      - /srv/magpie/config:/config
    healthcheck:
      test: ["/magpie", "healthcheck"]
      interval: 30s
      timeout: 5s
      retries: 3

  # 可选：按需响应 Magpie 的更新钩子（仅在被调用时拉新镜像重建容器）
  # watchtower:
  #   image: containrrr/watchtower:latest
  #   container_name: magpie-watchtower
  #   restart: unless-stopped
  #   command: --http-api-update
  #   environment:
  #     WATCHTOWER_HTTP_API_TOKEN: ${WATCHTOWER_TOKEN}
  #   volumes:
  #     - /var/run/docker.sock:/var/run/docker.sock
```
{: file="/srv/magpie/docker-compose.yml" }

#### 第 3 步：启动并确认容器健康

```bash
cd /srv/magpie
chmod 600 .env
docker compose up -d

# 等待约 5-10 秒，确认 STATUS 为 Up (healthy)
docker compose ps
docker compose logs --tail=50 magpie
```

容器启动后，`/config` 下的目录会自动初始化为：

- `/config/magpie/`：`usage.jsonl` 用量账本、本地 SQLite 索引（Artifacts / Sessions 搜索）、账号池配置、Gateway Key、mTLS CA 与 `gateway.json`；
- `/config/home/`：容器内 `$HOME`（各 Agent CLI 的凭证目录如 `.codex`、`.claude` 持久保存在这里）；
- `/config/magpie/runtimes/bun/`：插件运行时（首次启用中间件时自动下载一次）。

---

### 3.3 10 分钟从 0 到 1 跑通清单（实操验通）

容器显示 `healthy` 后，按下面 **5 个步骤** 依次执行，10 分钟内即可完成首条请求的端到端验收。

#### 步骤 1：通过 SSH 隧道安全打开首次配置页

在还没配好公网 HTTPS 反代前，直接从自己电脑拉一条 SSH 隧道连上服务器的 `3430` 端口：

```bash
# 在你的本机终端执行
ssh -L 3430:127.0.0.1:3430 user@your-server-ip
```

然后在浏览器访问（把 `<MAGPIE_WEB_KEY>` 换成 `.env` 里的口令；固定口令后浏览器免登有效期长达 400 天）：

```text
http://127.0.0.1:3430/?k=<MAGPIE_WEB_KEY>
```

#### 步骤 2：往池子里加入首批上游凭证

你可以直接在 Web UI 的 **Providers / Accounts** 页面操作，也可以直接用 `docker exec` 命令行完成（任选其一，推荐至少加 **1 个订阅账号 + 1 个按量 API Key** 验证容错）：

```bash
# 添加一个按量/套餐 API Key（示例：DeepSeek 或 OpenRouter）
docker exec -it magpie /magpie provider add deepseek sk-你的Key

# 添加一个 ChatGPT/Codex 订阅账号（无头服务器会打印授权链接；
# 在本机浏览器登录完，把跳转失败的 http://localhost:1455/auth/callback?code=... 整条粘贴回来）
docker exec -it magpie /magpie accounts add codex
```

#### 步骤 3：创建一个对外暴露的路由组

不要让成员直连具体厂商模型，先建一个统一的 `Daily Coding` 路由组：

```bash
docker exec -it magpie /magpie group add "Daily Coding" \
  models=codex/gpt-5.4,deepseek/deepseek-chat \
  routing=smart \
  stays=auto
```

#### 步骤 4：签发第一把测试用 Gateway Key

```bash
# 创建测试 Key，终端会打印出 Control ID 和 sk-magpie-... 明文密钥
docker exec -it magpie /magpie gateway-key add "Smoke Test"

# （可选）顺手为它设一条每周 $10 的测试预算护栏
docker exec -it magpie /magpie gateway-key limits set <key-id> \
  --period week --amount 10 --reset-day mon --zone Asia/Shanghai
```

#### 步骤 5：用 `curl` 做端到端冒烟验证

在服务器或已打通网络的客户端执行以下两条命令，确认**模型列表拉取**与**流式推理**双双通过：

```bash
export TEST_KEY="sk-magpie-刚刚生成的密钥"
export GATEWAY="http://127.0.0.1:3425"   # 配好反代后换成 https://ai-gateway.example.com

# 1) 验证鉴权与模型目录（应返回包含 group/daily-coding 的 JSON 列表）
curl -sS "$GATEWAY/v1/models" \
  -H "Authorization: Bearer $TEST_KEY" | head -c 400

# 2) 验证实际对话与上游转发（应返回正常回复）
curl -sS "$GATEWAY/v1/chat/completions" \
  -H "Authorization: Bearer $TEST_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "group/daily-coding",
    "messages": [{"role": "user", "content": "Reply with OK only."}]
  }'
```

两条命令都返回 `200 OK`，同时在 Web UI 的 **Usage → Requests** 里能看到归因到 `Smoke Test` 的调用记录，说明整套账号池底座已经 100% 跑通！

---

### 3.4 方案 B：Linux `systemd` 裸机常驻部署

如果服务器不跑 Docker，或你希望直接复用宿主机已登录的 `claude` / `codex` 本地 CLI 与 Node/nvm 环境，直接用官方守护进程安装器即可（支持 Linux `systemd` 用户单元与 macOS `LaunchAgent`）：

```bash
# 1. 安装 Magpie 二进制（Linux / macOS）
curl -fsSL https://usemagpie.ai/install.sh | sh

# 2. 按需设置监听地址与对外访问域名（daemon install 会自动捕获当前 Shell 的 MAGPIE_* 与 PATH）
export MAGPIE_ADDR="0.0.0.0:3425"
export MAGPIE_PUBLIC_URL="https://ai-gateway.example.com"

# 3. 写入并启动用户级 systemd 服务（--web 表示同一进程同时提供 :3430 控制台）
magpie daemon install --web

# 4. 开启 linger，保证退出 SSH 后服务随系统开机自启且不中断
sudo loginctl enable-linger "$USER"

# 5. 查看运行状态、PID、管理台链接（含自动生成的 MAGPIE_WEB_KEY）与日志
magpie daemon status
journalctl --user -u magpie -f
```

> 后续如果你修改了代理环境变量、`PATH` 或升级了二进制，重新执行一次 `magpie daemon install --web` 或 `magpie daemon restart` 即可生效。
{: .prompt-info }

---

### 3.5 方案 C（团队进阶实战）：Hub-and-Spoke 分布式零迁移级联架构

前面两种方案都是**单机集中托管凭证**：把所有订阅账号统一导入一台中心服务器。但在真实团队共建账号池时，往往会遇到三个非常现实的阻力：

1. **号主怕被踢下线**：把 ChatGPT / Codex 订阅导入中心机后，中心机刷新 Refresh Token 会导致号主原开发机登录态失效；
2. **集中出网风控高**：十几个订阅号挤在同一台中心机 IP 出网，还得额外买和维护独立出口代理池；
3. **号主怕额度被刷光**：同事愿意把 `$200` 档位订阅的闲置周配额拿出来共享，但最担心自己急用时发现公共池已经把额度吃成 0%。

在真实业务团队的落地实践中，利用 Magpie 原生的 **`remote-magpie` 级联能力**，可以演化出一套非常优雅的 **Hub-and-Spoke 分布式零迁移集群架构**：**凭证根本不离开号主自己的开发机，中心网关只做纯汇聚路由与实名账本。**

![Hub-and-Spoke 分布式零迁移级联架构（凭证不出号主本机）](/assets/images/202612/magpie-hub-spoke-topology.png)
_Hub-and-Spoke 分布式零迁移级联集群拓扑：纯路由中心 Hub + 号主开发机 Worker 节点_

#### 1. Worker 节点（号主开发机）：原地读凭证 + 6 层硬护栏

每台贡献账号的开发机以**号主本人的 Linux 用户**运行系统级 `magpie.service`（固定校验过的二进制版本并关闭自动更新 `magpie settings set noAutoUpdate on`），把 `CODEX_HOME` 原地指向号主自己的 `.codex` 目录，与本机原 CLI 共享 `auth.json` 与自动续期锁，**单号走本机原 IP 出网、绝不踢号主下线**。同时只给中心 Hub 签发一把最小权限上联 Key：

```bash
# Worker 节点核心环境变量（/etc/magpie/gateway.env）
# HOME=/var/lib/magpie
# MAGPIE_ADDR=0.0.0.0:18317
# MAGPIE_ALLOW_IPS=127.0.0.1/32,<WORKER_IP>/32,<HUB_IP>/32
# CODEX_HOME=/data/home/<owner>/.codex
# MAGPIE_NO_STATS=1

# 签发专供中心 Hub 使用的受限上联 Key，并挂上 6 层硬护栏
magpie gateway-key add hub-main > /etc/magpie/hub-main.key
KEY_ID=$(magpie gateway-key list | awk '$2 == "hub-main" {print $1}')

# 1) 仅暴露 codex/*，不泄露开发机上号主私人的其他订阅
magpie gateway-key models "$KEY_ID" 'codex/*'
# 2) 禁止 Hub 触碰号主本机的个人 MCP
magpie gateway-key mcp "$KEY_ID" none
# 3) 开放只读配额卡片给 Hub 做精准调度与水位播报
magpie gateway-key quotas "$KEY_ID" on
# 4) 单节点并发与活跃会话双护栏，防止单号被打穿限流
magpie gateway-key sessions "$KEY_ID" 10
magpie gateway-key concurrency "$KEY_ID" 10
# 5) 核心制度护栏：公共池最多用掉 70% 周配额，永远为号主保底 30% 自留地
magpie gateway-key limit "$KEY_ID" add account \
  --account "codex/owner@example.com" --window "7 days" --stop-at 70
```

#### 2. 纯中心 Hub：零上游登录态 + `systemd` 沙箱加固 + 隐藏底层节点

中心 Hub 设置 `MAGPIE_NO_ACCOUNTS=1` 忽略本机任何旧凭证，并以独立低权限用户 `magpie` 配合 `ProtectSystem=strict`、`ProtectHome=yes`、`CapabilityBoundingSet=` 运行。注册每台 Worker 时将其底层模型隐藏（`provider listed no`），强制团队成员全部走中心聚合好的模型路由组（推荐 **`routing=pace` + `stays=session`**，让同一次长编码会话死锁同一节点吃满 90%+ Prompt Cache）：

```bash
# 在中心 Hub 注册一台分布式 Worker 节点并纳入统一模型组
magpie provider add remote-magpie "$WORKER_UPSTREAM_KEY" \
  url="http://<WORKER_IP>:18317" id="worker-01" name="Owner-A Pro"
magpie provider refresh-every worker-01 6h
magpie provider listed worker-01 no
magpie provider sessions worker-01 10

# 加入统一模型路由组（pace 按周配额剩余速率均衡，session 强锁会话保缓存）
magpie group set gpt-5.4 "models+=worker-01/codex/gpt-5.4" routing=pace stays=session
```

#### 3. 生产 SRE 细节：运维封装、异构开发机兜底与 IM 群播报

- **封装统一运维命令（`magpie-admin`）**：用 `runuser -u <run_user> -- env -i ...` 读取 `/etc/magpie/gateway.env` 后再执行二进制，彻底避免管理员 `sudo magpie` 读错 `root` 环境变量或搞乱文件权限；
- **版本锁定与软链发布**：把通过校验的二进制按 `/opt/magpie/releases/<hash>/magpie` 归档，通过 `/opt/magpie/current` 软链切换，彻底告别自动升级导致半夜配置不兼容；
- **根盘空间兜底与既有用户服务兼容**：针对 `/` 根分区常年吃紧的开发机，部署脚本可自动检测剩余空间 `< 2 GB` 时切到 `/data/magpie` 并建软链、改用 `TMPDIR=/data/magpie/tmp` 替代 `PrivateTmp=yes`；对号主已经装过个人 `systemd --user` 服务的机器，用 `override.conf` 非侵入注入 `MAGPIE_ALLOW_IPS` 与端口即可；
- **轻量级 IM 定时配额播报**：在 Hub 上配一个 `systemd timer`（如每 4 小时一次、00:00–08:00 静默），用小脚本解析 `magpie quota --json` 与 `magpie usage --csv today`，把公共池总可用水位、扣除 30% 保底后的各节点剩余、重置时间及额外 Reset Card（重置卡）折算容量推送到研发群，比搭一套无人打开的重型监控大盘实用得多。

> **架构权衡提示**：Hub-and-Spoke 模式下，任意 Worker 宕机都会自动无缝摘除；中心 Hub 虽是逻辑单点，但由于设置了 `MAGPIE_NO_ACCOUNTS=1` 不持有任何上游 OAuth 登录态，状态极轻——定期备份 Hub 的 `/var/lib/magpie/.config/magpie/` 与 `/etc/magpie/` 即可几分钟内完成冷备接管。此外建议在路由组末尾追加一层按量 API Key，防止大促/发版高峰全池同时触达 70% 保底线时公共池短暂不可用。
{: .prompt-tip }

---

### 3.6 网络暴露方案：Tailscale、Caddy、Nginx 与 mTLS

为了让团队成员稳定、安全地连上这台网关，按安全与运维成本推荐下面四种暴露姿势：

#### 方式一：内网与跨网首选（Tailscale / WireGuard）

将宿主机加入团队的 Tailscale Tailnet，无需公网 IP、无需申请证书，也不用暴露任何公网端口。若希望通过 Tailscale Serve 自动提供内网 HTTPS，只需一条命令：

```bash
tailscale serve --bg http://127.0.0.1:3430
```

#### 方式二：零配置自动 HTTPS 反代（Caddy）

有独立域名时，Caddy 是最省心的选择：自动申请/续期 Let's Encrypt 证书，且原生支持 SSE 流式输出与 WebSocket（Codex Responses 需要），三行搞定管理台 + `/me` + `/v1` 全部入口：

```caddyfile
ai-gateway.example.com {
    reverse_proxy 127.0.0.1:3430
}
```
{: file="Caddyfile" }

#### 方式三：既有 Nginx 服务器反向代理（必看流式参数）

很多团队服务器上已经有 Nginx。转发 Magpie 时**必须关闭代理缓冲、拉长超时时间，并透传 WebSocket 升级头与 `X-Forwarded-For`**，否则长思考模型会频繁 504 断流、Codex 的 Responses WebSocket 会握手失败：

```nginx
server {
    listen 443 ssl http2;
    server_name ai-gateway.example.com;

    ssl_certificate     /etc/letsencrypt/live/ai-gateway.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/ai-gateway.example.com/privkey.pem;

    # 允许上传较大的多模态上下文/截图
    client_max_body_size 50m;

    location / {
        proxy_pass http://127.0.0.1:3430;
        proxy_http_version 1.1;

        # 必须透传真实客户端头与 WebSocket 升级头（支持 Codex Responses WS）
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade           $http_upgrade;
        proxy_set_header Connection        "upgrade";

        # 关键：关闭缓冲并延长读超时，避免 SSE 流式输出卡顿或 504 中断
        proxy_buffering off;
        proxy_cache off;
        chunked_transfer_encoding on;
        proxy_read_timeout 600s;
        proxy_send_timeout 600s;
    }
}
```
{: file="/etc/nginx/conf.d/magpie.conf" }

#### 方式四：公网高敏场景（内置 mTLS 客户端证书）

如果网关必须暴露在公网且没有 VPN，可以开启内置 mTLS 双向认证——即使某个成员的 Gateway Key 意外泄露，没有签发过的设备证书在 TLS 握手阶段就会被直接拒绝：

```bash
# 开启 mTLS（在配置目录 mtls/ 下自动初始化私有 CA）
magpie mtls on

# 为成员设备签发独立证书（生成 client.pem、client-key.pem、ca.pem）
magpie mtls issue alice-macbook

# 成员离职或设备丢失时立即吊销（对已建立的连接即时生效）
magpie mtls revoke alice-macbook
```

> 使用内置 mTLS 时，前方普通 HTTP 反向代理无法透传客户端证书；若前方由 Nginx 统一校验 mTLS，则需设置 `MAGPIE_TRUST_PROXY=1` 并在 Nginx 完成证书校验，且 `magpie web` 端口（`:3430`）在 mTLS 下不转接网关接口，客户端应直接连接网关端口（`:3425`）。
{: .prompt-info }

---

### 3.7 日常升级、备份与常见部署排坑

#### 平滑升级与数据备份

- **手动升级（Docker）**：`cd /srv/magpie && docker compose pull && docker compose up -d`。因为配置了 `MAGPIE_DRAIN=60s` 和 `stop_grace_period: 70s`，旧容器会等在途流式响应结束再退出。
- **Web UI 一键升级**：取消 `docker-compose.yml` 中 `watchtower` 与 `MAGPIE_UPDATE_HOOK` 的注释，即可在管理台 **Settings → About** 点击升级，或配置为在无在途请求时自动拉新重启。
- **备份与灾备**：既可以在管理台开启内置的**加密配置同步**（支持 WebDAV / S3 / GitHub），也可以在低峰期对 `/srv/magpie/config` 做离线快照打包。

#### 常见部署排坑速查

| 现象 | 根因 | 快速解决 |
| :--- | :--- | :--- |
| 打开 `:3430` 拒绝连接 | 容器使用了默认入口 `serve`，未启动 Web UI | 在 Compose 中加上 `command: [web, --addr, 0.0.0.0:3430, --no-open]` |
| 容器启动即退出，日志报 `permission denied` | 宿主机挂载目录 `/srv/magpie/config` 属主为 `root` | 执行 `chown -R 65532:65532 /srv/magpie/config` 后重启 |
| 宿主机或局域网调用返回 `401` | 经 Docker 网桥或反向代理转发的请求一律视为远端调用 | 用 `magpie gateway-key add` 签发 Key 并在请求头携带 |
| 客户端返回 `403 not on the allow list` | 客户端出网 IP 不在网关 `MAGPIE_ALLOW_IPS` 白名单内 | 将客户端源 IP/网段追加至 `MAGPIE_ALLOW_IPS` 后重启服务 |
| 无头服务器登录 Codex 后跳转 `localhost:1455` 打不开 | OAuth 回调地址指向你本机，而非远端容器 | 这是正常现象：从浏览器地址栏复制完整 URL 粘贴到 **Callback URL** 框 |
| Nginx 反代下输出一整坨延迟蹦出，或 60 秒后报 `504` | Nginx 默认开启 `proxy_buffering` 且 `proxy_read_timeout` 仅 60s | 按 3.6 节关闭 `proxy_buffering` 并将读写超时设为 `600s` |
| 日志出现 `database is locked` 或启动卡死 | `/config` 卷挂载在 NFS / SMB 等网络文件系统上 | 迁回本地 SSD 或云盘 `ReadWriteOnce` 块存储 |
| 裸机开发机 `/` 根分区打满导致服务起不来 | 默认状态目录或 `PrivateTmp` 占用根分区空间 | 迁移到 `/data/magpie` 并建软链，改用 `TMPDIR=/data/magpie/tmp` |

---

## 四、上游账号与多源凭证纳管

网关跑起来后，核心工作就是把零散的订阅、编程套餐和按量 API Key 统一装进池子。在 Docker 部署场景下，所有 CLI 命令均可通过 `docker exec -it magpie /magpie ...` 执行，或直接在 Web UI（`:3430`）中可视化操作。

### 4.1 订阅登录型账号（Subscriptions）

Magpie 支持把同一厂商的**多个订阅账号**放进同一个 Provider 池中统一轮转和容错：

- **ChatGPT / Codex 订阅**：
  本机有桌面浏览器时，直接运行 `magpie accounts add codex` 完成 OAuth 登录；如果 Magpie 运行在**无头服务器或 Docker 容器**里，先在 Web UI 点击添加 Codex 账号，复制授权链接到本机浏览器登录，登录完成后浏览器会跳转到无法打开的 `http://localhost:1455/auth/callback?code=...`，把整条回调 URL 复制粘贴回 Magpie 的 **Callback URL** 输入框即可完成无头入池。
- **Claude 订阅（Pro / Max）**：
  Magpie 对 Claude 订阅采取了颇具工程巧思的集成方式：**它不伪造第三方请求头直接调用接口，而是驱动本地真实的 `claude` 官方 CLI，并将调用方的自定义工具通过 MCP 桥接进去**，从而绕开第三方系统提示词特征识别。
- **其他订阅**：还原生支持 GitHub Copilot、Gemini Code Assist（需配置 `GOOGLE_CLOUD_PROJECT`，仅 Standard/Enterprise 账号）、Grok（SuperGrok）、Devin、Qoder 等。

> 官方文档特别提示：**Antigravity (`agy`)** 账号若被非官方客户端高频调用，存在被 Google 封禁的风险，**切勿将重要主账号直接接入此类风控严苛的渠道**。
{: .prompt-danger }

### 4.2 批量迁移既有账号池

如果你此前已经在用 `codex` CLI、`codexbar`、CLIProxyAPI、Sub2API、Cockpit Tools 或 `cswap`，无需逐个重登，可以直接用 `import` 批量迁入：

```bash
# 从已有工具导出的凭证目录或文件批量导入 Codex 账号
magpie accounts import codex /path/to/auth-or-export-dir

# 同样支持 claude / antigravity / factory
magpie accounts import claude /path/to/claude-export
```

> 导入 ChatGPT/Codex 账号时，Magpie 会刷新一次 Token，这会导致原工具中的旧登录态失效（避免同一 Refresh Token 在两处并发竞争）；Claude 导入则会在首次调用时自动续期。
{: .prompt-info }

### 4.3 编程套餐（Coding Plans）与按量 API Key

订阅账号通常适合作为“高性价比主力池”，但面对团队突发高峰期，一定要在池底铺一层**编程套餐**（智谱 GLM Coding Plan、Kimi、MiniMax、火山引擎 Ark、阿里百炼等）和**按量付费 API Key**（Anthropic / OpenAI / Gemini / DeepSeek / OpenRouter / Vertex AI / AWS Bedrock）作为兜底：

```bash
# 添加按量计费 Provider（也可在 Web UI -> Providers 一键选择预设模板）
magpie provider add deepseek sk-xxxx
magpie provider add openrouter sk-or-xxxx

# 接入私有或自建兼容服务（例如公司内网 vLLM / Ollama）
magpie provider add openai-compat sk-dummy url=http://10.0.1.50:11434/v1 id=local-ollama
```

### 4.4 账号级独立代理与每日预热

在多账号池运营中，有两个极容易被忽略但非常实用的细节：

1. **按账号绑定独立出口代理**：如果团队池里有多个同平台订阅账号，尽量不要让全部账号共用同一个出口 IP 并发撞风控。Magpie 允许在每个账号/Key 上单独配置独立 `http://` 或 `socks5://` 代理（支持按账号隔离出口节点）。
2. **开启每日预热（Daily Warm-up）**：Claude 与 ChatGPT 的 5 小时限额窗口是从**第一次发起请求**才开始计时的。比如团队 9:30 上班，如果 9:30 才发起首轮请求，要等到 14:30 窗口才重置；如果在 Magpie 中配置每天早晨 7:00 自动发一次极小 Token 预热请求（或在每次窗口重置后自动触发），12:00 午休时就能正好白赚一轮全新满血额度。

---

## 五、路由策略、6 步选号流水线与缓存粘性

把十几个账号和 API Key 塞进网关只是第一步，**怎么挑账号**才决定这套池子到底是“省钱提效神器”还是“烧钱又卡顿的转发器”。

### 5.1 单次请求的 6 步选号与容错流水线

每次客户端请求抵达 Magpie 网关后，调度器都会严格执行一条 6 步流水线：

![单次请求进入账号池后的 6 步选号与容错流程](/assets/images/202612/magpie-account-selection-pipeline.png)
_单次请求在 Magpie 网关内的 6 步选号、Prompt Cache 粘性保持与无感接管流程_

这里最值得工程团队关注的是 **Step 04（故障冷却置底）** 与 **Step 05（会话缓存粘性置顶）**：

- **永不把唯一可用账号彻底丢弃**：即便某个账号刚刚因为网络抖动或上游 5xx 进入了冷却期（Resting），Magpie 也只是把它排在候选队列最末尾；如果其它账号全部打满，它仍会被重试，避免池子“假死”。
- **Prompt Cache 粘性（`stays=auto`）**：在 AI 编程里，单次对话往往携带数万 Token 的代码仓库上下文。如果每轮都换账号，每次都要重新全价计费（缓存未命中）。在默认的 `stays=auto` 模式下，只要上一轮命中的账号在 **5 分钟内**有响应且带有 **≥ 1,024 个 Cache Token**，下一轮就会把它置顶复用；但一旦该账号的配额窗口冲到 **98%**，粘性会自动松开并平滑切往下一个账号（除非显式指定 `stays=strict`）。

### 5.2 9 种路由策略如何选型

Magpie 支持在 Provider 多账号维度和跨厂商路由组（Routing Group）维度分别指定策略：

| 策略参数 (`routing=`) | 调度逻辑 | 最适用的账号池场景 |
| :--- | :--- | :--- |
| `smart`（默认） | 优先挑剩余水位低于 90% 且**最快重置窗口**的账号 | 日常多订阅混合池，最大化减少额度过期浪费 |
| `pace` | 按「周剩余额度百分比 ÷ 距离重置小时数」排序 | 多份周配额订阅，确保每份订阅在到期前按均匀节奏消化完 |
| `pace-drain` | 同 `pace` 思路，但逐个打干而不是分散消耗 | 希望把快到期的某个账号集中清空 |
| `usage` | 剩余比例最高（用得最少）的账号优先 | 团队多人并发，期望把负载均匀摊到所有账号上 |
| `order` | 按列表固定顺序，把 1 号打到 100% 再切 2 号 | 主账号包月无限/高额 + 备用按量 API Key 兜底 |
| `rotate` | 严格轮询（In turn） | 多个独立按量 API Key 需要分摊 RPM/TPM 速率限制 |
| `weight` | 平滑加权交错（如 `3:1`） | 两个渠道配额体量不对等，按固定比例分配流量 |
| `fast` | 按近期 TTFT（首字延迟）与吞吐速度打分（20 分钟半衰期） | 对实时补全/交互响应延迟极度敏感的路由组 |
| `cheapest` / `free` | 路由组专属：按模型单价从低到高或免费优先 | 文档总结、提交信息生成、CI 预检等低成本辅助任务 |

### 5.3 构建跨厂商高可用路由组（Routing Groups）

在团队实战中，**强烈建议不要让成员直接写死某个上游 Provider 的模型 ID**，而是统一暴露抽象后的**路由组（Group）**。这样管理员随时可以在后台增删账号、替换低价模型，而所有成员本机配置一行都不用改。

下面示范用 CLI 创建三个典型研发路由组：

```bash
# 1. 核心架构与疑难排障组：多份 Opus/主力旗舰订阅 + 按量 API 兜底
magpie group add "Flagship Coding" \
  models=claude/claude-opus-4-6,copilot/claude-opus-4.6,openrouter/anthropic/claude-opus-4.6 \
  routing=smart \
  stays=auto

# 2. 日常高频编码组：主力 Codex 与 Claude Sonnet 混合 + 国产编程套餐平滑兜底
magpie group add "Daily Coding" \
  models=codex/gpt-5.4,claude/claude-sonnet-4-6,glm/glm-5 \
  routing=pace \
  stays=auto

# 3. 轻量工具组（Commit Message / PR 摘要 / 单测补齐）：成本优先
magpie group add "Fast Utility" \
  models=deepseek/deepseek-chat,glm/glm-4.7-flash \
  routing=cheapest
```

如果你的团队还希望网关按问题复杂度自动决定走“便宜快模型”还是“旗舰推理模型”，Magpie 也内置了 **System One 意图路由**（`/v1/systemone`），可以配置决策模型在入口处自动分流。

---

## 六、团队多成员治理：Gateway Key、预算限额与自助门户

这是把“个人代理工具”升级成“团队生产级账号池”的分水岭。原则只有一条：**上游订阅凭据与主 API Key 永远留在中心服务端，团队成员每人只拿一把独立签发的 `sk-magpie-...` Gateway Key。**

### 6.1 第一步：划定账号分组（Account Groups）

先把池子里的上游账号按业务归属逻辑分组，例如区分“研发正式池”与“个人私有池”，避免团队成员误用管理员的私人主号：

```bash
# 创建名为 Work 的账号分组，装入团队采购的订阅与企业 Key
magpie gateway-key groups add Work \
  codex/team-pool-1@example.com \
  codex/team-pool-2@example.com \
  claude/team-max-1@example.com \
  glm/team-coding-plan
```

### 6.2 第二步：为成员签发独立 Gateway Key 并配置多层护栏

Magpie 单把 Gateway Key 最多支持同时叠加 **5 条预算规则**（5 小时、日、周、月、累计总额、按模型族限额、甚至按上游账号窗口水位提前停用 `--stop-at`）。一旦触线，网关在打向上游之前就会直接拦截，返回符合 OpenAI/Anthropic 规范的 `429` 状态码与 `Retry-After` 响应头，不会白白浪费上游额度。

```bash
# 1. 为成员 Alice 签发一把新 Key（记下返回的控制 ID 与 sk-magpie-... 密钥）
magpie gateway-key add "Alice - Backend"

# 2. 绑定账号分组：只允许调用 @Work 组内的上游账号（支持 !@Group 反向排除）
magpie gateway-key accounts <key-id> @Work

# 3. 限制可访问的模型与路由组（通配符控制，防止误选天价模型）
magpie gateway-key models <key-id> "group/daily-coding" "group/flagship-coding" "group/fast-utility"

# 4. 叠加双窗口预算护栏：每周 $25 上限（周一 0 点北京时间重置）+ 5 小时滚动上限 $4
magpie gateway-key limits set <key-id> \
  --period week --amount 25 --reset-day mon --zone Asia/Shanghai
magpie gateway-key limits set <key-id> \
  --period 5h --amount 4

# 5. 上游水位保护：当某主力共享账号 5h 窗口用到 80% 时，提前对该 Key 熔断，留 20% 缓冲给紧急线上故障
magpie gateway-key limits set <key-id> \
  --account claude/team-max-1@example.com --window 5h --stop-at 80

# 6. 开启配额卡片只读可见，方便成员自助查剩余额度
magpie gateway-key quotas <key-id> on
```

还可以精细限制某个 Key 可用的推理档位（`magpie gateway-key levels <key-id> low medium high`）以及允许调用的网关 MCP 服务（`magpie gateway-key mcp <key-id> ...`）。当成员离职或密钥疑似泄露时，执行 `magpie gateway-key rotate <key-id>` 或 `remove <key-id>` 即可秒级止损，且历史账单记录会完整保留供财务/审计对账。

### 6.3 第三步：启用 `/me` 自助门户与审计导出

团队账号池建好后，管理员最怕每天被私信问“我还剩多少额度？”“Claude Code 怎么配地址？”。

Magpie 在网关与 Web 入口上内置了零管理员干预的 **`/me` 自助门户**（`https://ai-gateway.internal.example.com/me`）：

- 成员输入自己的 `sk-magpie-...` Key 后，只能看到**自己名下**的 1 天 / 7 天 / 30 天消耗曲线、当前各项预算进度条、授权模型清单，完全看不到他人密钥与上游账号信息。
- 页面直接根据 `MAGPIE_PUBLIC_URL` 生成一键复制的客户端配置片段。
- 管理员则在 **Usage → Overview → Gateway keys** 按调用者 Key 维度复盘团队开销，支持导出带 `provider_key_*` 与 `caller_key_*` 双归因字段的 CSV 报表，也支持通过 **OTLP** 对接团队现有的 Prometheus / Grafana / Datadog 监控大盘。

---

## 七、客户端零密文接入与 Orca 团队协同

### 7.1 用环境变量生成干净的客户端配置

不要把 `sk-magpie-...` 明文直接写进仓库或全局明文配置里，先在成员本机 Shell（如 `~/.zshrc`）导出一次环境变量：

```bash
export MAGPIE_KEY="sk-magpie-xxxxxxxxxxxxxxxxxxxx"
```

接着直接利用 Magpie 自带的配置生成器导出对应 Agent 的配置（支持 `claude-code`、`codex`、`opencode`、`dsh`）：

```bash
# 生成引用环境变量而非硬编码密钥的 Claude Code / Codex 配置
magpie agent config claude-code \
  --gateway https://ai-gateway.internal.example.com \
  --key-env MAGPIE_KEY --json

magpie agent config codex \
  --gateway https://ai-gateway.internal.example.com \
  --key-env MAGPIE_KEY --json
```

如果你想手动配置，主流工具的核心要点非常简洁：

- **Claude Code**：指向 `ANTHROPIC_BASE_URL=https://ai-gateway.internal.example.com` 与 `ANTHROPIC_AUTH_TOKEN=$MAGPIE_KEY`（关于 Claude Code 工作流实践可参考[《Claude Code 实战指南》]({% post_url 2025-08-06-claude-code-in-action %})）。
- **OpenAI Codex**：除了 `OPENAI_BASE_URL` 指向网关 `/v1`，务必配置 `wire_api = "responses"` 以及 `model_catalog_url = "https://ai-gateway.internal.example.com/v1/codex/models"`，这样 Codex 才能拉取到账号池里的完整路由组与跨厂商模型列表（可配合[《Codex 实战指南》]({% post_url 2026-04-03-codex-in-action %})使用）。

#### 团队推广最佳实践：零侵入并存模式（推荐）

在团队内推广时，成员最担心改动 `~/.codex` 会覆盖掉自己原有的私人订阅或 MCP 配置。实操中非常推荐用独立的 `CODEX_HOME` + Shell 别名实现**双轨并存**，直接调用中心网关的 `/v1/magpie/agent-config` 接口 30 秒生成隔离配置：

```bash
# 1. 在 ~/.zshrc 或 ~/.bashrc 中添加团队专用别名（不影响原有 codex 命令）
export MAGPIE_KEY="sk-magpie-你的实名专属Key"
alias codex-magpie='CODEX_HOME="$HOME/.codex-magpie" codex'

# 2. 直接从中心网关拉取并写入 ~/.codex-magpie/（零手工编辑）
mkdir -p ~/.codex-magpie
curl -fsSL https://ai-gateway.internal.example.com/v1/magpie/agent-config \
  -H "Authorization: Bearer $MAGPIE_KEY" \
  -H "Content-Type: application/json" \
  -d '{"agent":"codex","gateway":"https://ai-gateway.internal.example.com","key_env":"MAGPIE_KEY","model":"group/daily-coding"}' \
| python3 -c '
import json, os, sys
d = json.load(sys.stdin)
base = os.path.expanduser("~/.codex-magpie")
for f in d["files"]:
    p = os.path.join(base, os.path.basename(f["path"]))
    with open(p, "w") as out:
        out.write(f["content"])
    print("已生成:", p)
'
```

配置完成后，敲 `codex-magpie` 走团队共享池，敲 `codex` 仍走个人原有配置，推广阻力几乎为零。

### 7.2 进阶玩法：Remote Magpie + Orca 团队黄金组合

在[《Orca 实战指南》]({% post_url 2026-12-25-orca-in-action %})里，我们聊过一个很实际的问题：**Orca 本身只做单机多 Agent 编排和 Git Worktree 隔离，不提供团队多租户账号池。** 把 Magpie 放在底层做账号池，把 Orca 放在开发者本机做编排，二者正好形成完美的**职责正交**：

![团队落地拓扑：成员本机 Orca 编排 + 中心 Magpie 账号池](/assets/images/202612/magpie-orca-division.png)
_成员本机 Orca 编排工作台与中心 Magpie 账号池的团队协同拓扑_

对于同时使用多个 Agent CLI 的成员，除了逐个配 Base URL，还可以直接在本机也装一个轻量的 Magpie，把中心服务器加为 **Remote Magpie**：

```bash
# 在开发者本机将团队中心服务器注册为远程源（id 取名 office）
magpie provider add remote-magpie "$MAGPIE_KEY" \
  url=https://ai-gateway.internal.example.com \
  id=office
```

这一步的好处非常明显：

1. **协议只翻译一次**：本机 Magpie 负责自动把 Claude Code、Codex、OpenCode、Grok 等所有客户端一键接好，但请求会保留原协议发给中心 Magpie，由中心统一完成一次协议翻译，不会双重转译导致特性丢失。
2. **动态继承中心路由组与额度卡片**：中心新增或调整的路由组（显示为 `office/group/...`）、配额卡片、MCP 与 Skills 会自动同步到成员本机；若在局域网内服务端重启换了私有 IP，本机还能凭 Key 自动发现新地址继续工作。
3. **代码边界不越界**：代码仓库、Git Worktree、本地测试和 Diff 审阅完全留在成员本机的 Orca 中，中心 Magpie 只处理模型推理流量与账单归因。

---

## 八、用户会话监控与数据落地分析方案

当团队把日常编码流量切进 Magpie 账号池后，管理者和研发效能团队很快会产生进一步诉求：**能不能按人监控每个成员的真实会话内容（Prompt 与模型回复），并把会话数据长期落盘，用于研发效能复盘、高频问题沉淀、Prompt 质量优化或合规审计？**

答案是**可以**，但必须先分清 Magpie 本地落盘与外部持久化的职责边界：

- **Magpie 本地文件**默认只长期保存**结构化元数据**（Token、费用、模型、延迟、路由记录、调用方 Key），并不作为全量历史会话正文的长期仓库；
- 要实现**按用户归因的完整会话正文落地存储与分析**，生产级方案是开启 Magpie 原生内置的 **OTLP + Full Bodies 导出**，将数据持续写入 **自托管 Langfuse** 或 **OpenTelemetry Collector → ClickHouse / Elasticsearch / S3**。

### 8.1 本地原生落盘能拿到什么？

在持久化目录 `/config/magpie/` 中，Magpie 默认维护两份可直接用脚本、DuckDB 或日志采集器消费的 JSONL 账本：

- `usage.jsonl`：逐条记录每次请求的 `caller_key_id`、`caller_key_name`（对应具体成员）、客户端类型、模型、输入/输出/缓存读写/思考 Token、估算费用与耗时，并支持在 Web UI 导出 CSV；
- `routing/<date>.jsonl`：按天记录每轮请求的账号挑选顺序、429 下沉、重试与故障接管轨迹。

> 需要注意：Magpie 的网关中间件运行在内置沙箱 `moejs` 引擎中（无 `fetch`、无定时器、无文件系统 I/O），因此**无法**通过写自定义网关中间件直接把 Prompt 写进本地数据库或推给外部 HTTP 接口；正文采集应优先使用原生 OTLP 导出通道。
{: .prompt-info }

### 8.2 完整会话正文落盘：开启 OTLP + Full Bodies

Magpie 内置 `otel` 观测插件，支持把每次调用的**完整输入（Messages/Prompt）与输出（Response）**以标准 OTLP/HTTP（JSON）格式异步推送到外部持久化存储，且在导出正文时会自动做基础密钥脱敏。

#### 关键环境变量配置

在 `docker-compose.yml` 的 `magpie.environment` 中增加以下配置（也可直接在 Web UI **Settings → Observability** 可视化配置，保存后无需重启）：

```yaml
environment:
  MAGPIE_OTEL_ENABLED: "true"
  # 路线 A：对接自托管 Langfuse（推荐，开箱即用的 LLM 会话分析台）
  MAGPIE_OTEL_ENDPOINT: "http://langfuse-web:3000/api/public/otel"
  # 注意：Basic Auth 与 Langfuse v4 版本头中的空格需 URL 编码为 %20
  MAGPIE_OTEL_HEADERS: "Authorization=Basic%20<base64(pk:sk)>,x-langfuse-ingestion-version=4"

  # 路线 B：对接标准 OpenTelemetry Collector（写入 ClickHouse / ES / S3）
  # MAGPIE_OTEL_ENDPOINT: "http://otel-collector:4318"

  # 核心开关：导出每次请求的完整 Prompt 输入与模型回复输出
  MAGPIE_OTEL_BODIES: "true"
  # 可选：取消默认 256 KiB 截断，完整保留超长编码会话（注意内存评估）
  MAGPIE_OTEL_BODIES_WHOLE: "true"
  # Langfuse 仅接收 Traces，设为 false；若推给 OTel Collector/Prometheus 可设为 true
  MAGPIE_OTEL_METRICS: "false"
  # 多实例部署时附加标准资源标签，方便区分不同集群/环境
  OTEL_RESOURCE_ATTRIBUTES: "deployment.environment.name=production,service.instance.id=magpie-pool-01"
```
{: file="docker-compose.yml (OTLP snippet)" }

开启后，每一条落地的 Trace 会自动携带完整分析维度：

- **精准用户归因**：`magpie.gateway_key.name`（为每位成员签发唯一名称的 Gateway Key 即可精确落到个人；绝不导出 Key 密钥本身或上游订阅账号密码）；
- **客户端与路由轨迹**：`magpie.agent` / `gen_ai.agent.name`（区分 Claude Code / Codex / OpenCode）、模型、提供商、HTTP 状态码，以及 **Parent Request Span + Child Attempt Spans** 的重试/回退耗时瀑布流；
- **精细化成本与 Token**：输入/输出/缓存/思考 Token 数及基于定价目录计算的估算美元费用（`langfuse.observation.cost_details`）；
- **脱敏后的完整对话正文**：Request Body（包含多轮上下文与工具定义）和 Response Body（包含回复文本与 Tool Calls）。

### 8.3 两条主流落地存储与分析架构对比

| 落地架构 | 数据链路 | 持久化底座 | 核心分析能力与适用场景 |
| :--- | :--- | :--- | :--- |
| **路线 A：自托管 Langfuse（开箱即用）** | `Magpie (OTLP)` → **Langfuse** | PostgreSQL + ClickHouse + S3/MinIO | Magpie 原生内置 **Collector → Langfuse** 一键适配；直接提供按成员（`magpie.gateway_key.name`）全文检索对话、费用榜单、重试瀑布流、Prompt 质量打分与评测数据集导出 |
| **路线 B：自建数仓管道（高度定制）** | `Magpie (OTLP)` → **OTel Collector** → **ClickHouse / ES / S3 Parquet** | ClickHouse / Elasticsearch / 对象存储 | 适合已有 BI/数仓体系的团队，可直接用 SQL / DuckDB / Superset / Python 做研发效能统计、高频代码问题聚类、缓存命中率分析与长期冷归档 |

以路线 B 为例，在同宿主机挂载一份极简 `otel-collector-config.yaml`，即可把所有用户会话同时写入 **ClickHouse**（实时 SQL 分析）与 **本地/对象存储 JSONL**（长期归档）：

```yaml
receivers:
  otlp:
    protocols:
      http:
        endpoint: 0.0.0.0:4318

processors:
  batch:
    timeout: 5s
    send_batch_size: 256

exporters:
  clickhouse:
    endpoint: tcp://clickhouse:9000?dial_timeout=10s
    database: magpie_audit
    traces_table_name: otel_traces
    ttl: 2160h # 保留 90 天热数据
  file/archive:
    path: /var/log/magpie-sessions/traces.jsonl
    rotation:
      max_megabytes: 200
      max_days: 180

service:
  pipelines:
    traces:
      receivers: [otlp]
      processors: [batch]
      exporters: [clickhouse, file/archive]
```
{: file="otel-collector-config.yaml" }

### 8.4 落盘监控前必须了解的 4 个工程边界

1. **远端多用户的“多轮 Session 聚合”方式**：Magpie 提供的 `MAGPIE_OTEL_SESSIONS=true`（Trace agent conversations）是通过读取**本机**客户端日志（如 `~/.claude/projects/**/*.jsonl`、Codex JSONL、OpenCode SQLite）来还原会话和本地工具调用的，**只对本机回环调用生效**；远端成员通过 Gateway Key 访问时，服务端导出的是逐次 Gateway Trace。不过每次请求的 Body 里本身就带有当前轮完整 `messages` 历史（以及 Codex 的 `previous_response_id`），在下游 ClickHouse 或 Langfuse 中按 `magpie.gateway_key.name` + `previous_response_id`（或首条用户消息哈希）即可轻松把单轮 Trace 还原成完整的多轮会话。
2. **异步 Best-Effort 机制（不拖慢主链路）**：OTLP 后台导出采用有界队列（上限 128 条记录 / 队列 Body 总量 128 MiB，每 5 秒刷批，网络错误或 `429`/`5xx` 最多重试 2 次）。若下游存储故障导致队满，Magpie 会主动丢弃遥测数据以优先保证开发者编码不断流。如果属于**金融/政企强审计场景，要求 100% 零丢失落盘**，建议在 Magpie 前置一层透明审计代理（如 Nginx Mirror 或 Go 审计 Sidecar）同步写 Kafka/ClickHouse 后再转发。
3. **`MAGPIE_OTEL_BODIES_WHOLE=true` 的内存水位**：编码 Agent 单轮上下文常达数 MB，官方实测 32 MiB 级大包整包导出会让瞬时内存分配接近翻倍。在 1–2 GB 轻量主机上建议先只开 `MAGPIE_OTEL_BODIES=true`（保留默认 256 KiB 截断），确认内存平稳后再按需放开整包。
4. **隐私告知与脱敏叠加**：对团队启用全量会话采集前，应明确告知成员并严格限制分析库的查阅权限；同时建议把第 9.1 节的 **Privacy Masking** 一并打开，防止源码里的数据库连接串、内部密钥和客户 PII 落入持久化分析库。

---

## 九、隐私脱敏、中间件扩展与合规红线

### 9.1 隐私脱敏（Privacy Masking）

研发团队把代码上下文发往外部大模型时，最担心源码里夹带的内部 API Token、数据库连接串、手机号或客户邮箱顺着 Prompt 泄出。Magpie 在 **Settings → Privacy & Security** 中提供了开箱即用的隐私脱敏机制（默认关闭）：

- 支持**正则规则匹配**与可选的 **1.6 GB 本地 CPU 模型**双重识别。
- 请求离开网关前，敏感字段会被替换为确定性的内存占位符（例如 `{% raw %}{{API_KEY_k3v9x2mq}}{% endraw %}`），待上游模型返回流式文本或 Tool Call 参数时，网关再按映射表实时还原回真实值，对 Agent 执行本地命令完全透明。
- **Fail-Closed 安全设计**：一旦开启隐私脱敏，如果脱敏引擎不可用，网关会直接返回 `503` 拒绝放行，绝不会静默裸奔把明文发往外部供应商。

### 9.2 网关中间件插件（Gateway Middleware）

团队常常有统一的治理需求，比如拦截包含绝密项目代号的请求、强制重写模型参数、或统一注入安全 System Prompt。Magpie 在网关内部嵌入了用 Go 编写的轻量 JS 引擎 **`moejs`**（单条流式事件开销仅约微秒级，沙箱隔离、无外部网络/磁盘 I/O，而 OpenCode/pi Provider 认证插件才运行在 Bun 上），开箱提供：

- `word-guard`：敏感词阻断或替换；
- `param-override`：按模型强制修正温度、`max_tokens` 或推理档位；
- `model-map`：把成员旧配置里的老旧模型名透明映射到最新路由组；
- `system-prompt` / `think-tags`：统一追加系统规范或规整思考标签；
- 自定义 `*.middleware.js`：通过 `onRequest` / `onProvider` / `onAccount` / `onEvent` / `onResponse` 钩子实现自定义请求改写、按调用方 Agent 拦截（`ctx.reject`）或账号过滤。

### 9.3 合规与运维红线

最后，结合实际搭建与长期维护经验，列一份必须提前避开的红线清单：

1. **严格区分订阅条款与企业 API**：部分海外 AI 厂商的个人消费者订阅条款（ToS）明确禁止多人商业共享或高频自动化转售。**对外商业分发绝对不要用个人订阅建池**；中小团队内部使用时，建议以**企业版订阅、官方允许的 Coding Plan 及按量 API Key** 为核心主力，个人订阅仅用于本人多设备跨端协同，并对高风控渠道（如 Antigravity）保持克制。
2. **绝不把 `/config` 挂载在 NFS/SMB 上**：SQLite 数据库与 `gateway.serving.lock` 依赖本地 POSIX 文件锁，跨网络挂载极易出现 `database is locked` 或索引损坏。请使用本地 SSD 或云盘 `ReadWriteOnce` 卷，并开启 Magpie 内置的**加密配置同步**（支持 WebDAV / S3 / GitHub）定期做好灾备。
3. **不要给未加护栏的网关裸奔公网端口**：哪怕只开了一小时测试，公网扫描器也能迅速摸到默认端口。务必坚持「`127.0.0.1` 监听 + Tailscale / HTTPS 反代 + 按人独立 Gateway Key +（公网必开）mTLS」的组合。
4. **控制单账号并发与出口集中度**：多账号共用同一机房 IP 高并发打同一厂商极易触发风控验证码或降速；利用好账号级独立代理、`pace`/`usage` 均衡路由以及 `stays=auto` 缓存粘性，既能降低风控概率，也能把每一分订阅预算榨出最高产出。

---

## 十、实战落地方案：10 人混合开发环境全员互助池与按需会话采集

前九章分别拆解了 Magpie 的架构原理、部署方式、多源路由与观测能力。下面把这些模块收拢为一套可直接复制落地的生产方案，面向一个非常典型的中小研发团队场景：

- **团队规模与账号形态**：10 名研发成员，每人各自拥有 1 个个人订阅账号（如 Codex / Claude），希望汇入共享池实现**闲忙错峰互助**，同时保证每个账号为号主本人留出保底额度；
- **混合开发环境**：每位成员既可能直接在 **macOS 笔记本**本地用 IDE、Orca 或终端编码，也可能通过 **SSH 连接各自专属的 Linux CVM** 进行远程开发；
- **可控的会话审计**：团队平时需要统一的 Token 与成本统计，但对话正文（Prompt 与模型回复）必须支持**按人或按次按需开启采集**，避免未经授权的全量明文上报。

### 10.1 落地架构图与设计原则

整套系统由 **1 台独立中心 Hub CVM（2C4G SSD 起步）** 与 **10 台个人常在线 Linux CVM** 组成，macOS 笔记本全部作为纯消费端接入。

![10 人混合开发环境全员互助池与按需会话采集部署架构](/assets/images/202612/magpie-team-landing-arch.png){: width="760" }
*图：10 人混合开发环境的 Magpie 落地拓扑。消费面覆盖 macOS 笔记本与 SSH 远程 Linux CVM，供给面由 10 台常在线 Linux CVM 原地承担 Worker，中心 Hub 仅做无凭证汇聚调度与本机回环按需采集。*

该架构遵循四条核心边界：

1. **消费端与供给端解耦**：macOS 笔记本因存在合盖休眠、Wi-Fi/VPN 出口 IP 漂移和下班断网等问题，**只承担客户端消费与浏览器访问 `/me` 管理台，绝不运行 Worker**；所有订阅账号的 Worker 进程严格落在 7×24 在线的个人 Linux CVM 上。
2. **凭证原地保留、中心零密文**：每台个人 Linux CVM 直接读取本机原有的 `~/.codex/auth.json`（或 Claude 登录态），继续沿用本机原出口 IP 访问上游模型厂商；中心 Hub 强制设置 `MAGPIE_NO_ACCOUNTS=1`，即便 Hub 磁盘泄露也不会暴露任何成员的上游账号凭证。
3. **互助与自用兼顾**：每台 CVM Worker 签发给中心 Hub 的专用 Key 都配置 `--stop-at 70` 水位熔断，共享出前 70% 的窗口额度参与团队互助，同时自动为号主本人保留 30% 保底额度。
4. **原始正文不出本机过滤**：中心 Hub 开启 OTLP 正文导出时，仅向本机回环地址 `127.0.0.1:4318` 的 OTel Collector 推送数据；未开启采集标签的成员请求在离开 Hub 网卡前就会被彻底擦除正文字段。

### 10.2 核心功能设计

| 功能模块 | 实现机制 | 给团队带来的直接收益 |
| :--- | :--- | :--- |
| **10 人 10 账号对称互助池** | 10 台个人 Linux CVM 各自运行轻量 `magpie serve` Worker，中心 Hub 通过 `remote-magpie` 统一汇聚进公共路由组，启用 `routing=pace` + `stays=session` | 平时开会、写文档或休假成员的闲置额度自动借给高强度编码成员；同一会话死锁同一节点，吃满 90%+ Prompt Cache |
| **号主 30% 保底与 6 层防越权护栏** | Worker 侧为 Hub 签发受限 Key：锁定模型白名单（如 `codex/*`）、关闭 MCP（`mcp=none`）、限制会话与并发（`sessions=10`、`concurrency=10`）、开启 `--stop-at 70` 并仅放行 Hub VPC IP | 号主不用担心自己付费的账号被队友刷光；触达 70% 后中心池自动切走，号主直连本机命令随时可用剩余 30% 额度 |
| **双端统一归因与自助门户** | 每名成员在 macOS 和个人 Linux CVM 上复用同一把实名 Gateway Key，单人并发上限预留至 `concurrency=6~8`，并通过 `:18318/me` 自助查看全池水位与个人账单 | 双端用量自动合并归因到个人，不会出现本地 IDE 与远程 CVM 同时跑任务时互相打成 `429` 的问题 |
| **按人 / 按会话按需采集正文** | 利用 Magpie OTLP 原生携带的 `magpie.gateway_key.name` 标签，在 Hub 本机 OTel Collector 中以 Key 名称后缀 `-collect` 作为正文放行开关 | 零重启秒级切换单人是否上报对话正文；既支持管理员改名控制，也支持成员通过双 Alias 按单次会话自主选择是否上报 |
| **全池满载无感兜底** | 中心路由组末尾挂接团队公共按量 API 或编程套餐（GLM / DeepSeek / OpenRouter），并叠加 Hub 隐私脱敏（Privacy Masking） | 当 10 台 CVM 全部触发 70% 保底水位时自动平滑接管，开发不中断，同时防止源码密钥随 Prompt 外泄 |

### 10.3 分步部署方法

#### 第一步：部署中心 Hub CVM（网关 + Web 管理台 + 本机回环 OTel Collector）

在独立中心 Hub CVM（2C4G SSD，建议同 VPC 内网固定 IP，例如 `10.0.0.10`）上创建 `/opt/magpie-hub` 目录，同时编排 Magpie 中心网关与本机回环 OTel Collector。

先编写本机回环过滤配置 `otel-collector-config.yaml`：仅监听 `127.0.0.1:4318`，只有 `magpie.gateway_key.name` 以 `-collect` 结尾的 Span 会保留对话正文并推送到下游分析库，其余成员的 Span 在离开 Hub 本机前自动剥离所有正文属性（仍保留 Token、费用、耗时与状态码元数据）。

```yaml
receivers:
  otlp:
    protocols:
      http:
        # 仅监听本机回环，确保未过滤的对话正文不出 Hub 机器
        endpoint: 127.0.0.1:4318

processors:
  # 策略 A（推荐）：未带 -collect 后缀的 Key 仅擦除对话正文，保留 Token/费用/耗时等元数据
  transform/strip_unopted_bodies:
    error_mode: ignore
    trace_statements:
      - context: span
        statements:
          - delete_matching_keys(attributes, "^(langfuse\\.observation\\.(input|output)|langfuse\\.trace\\.(input|output)|gen_ai\\.(prompt|completion|input|output)|input\\.value|output\\.value).*") where attributes["magpie.gateway_key.name"] == nil or not IsMatch(attributes["magpie.gateway_key.name"], ".*-collect$")

  # 策略 B（可选）：若未开启采集的成员连元数据也不希望外发，取消下面注释并加入 pipeline
  # filter/only_opted_in:
  #   error_mode: ignore
  #   traces:
  #     span:
  #       - 'attributes["magpie.gateway_key.name"] == nil or not IsMatch(attributes["magpie.gateway_key.name"], ".*-collect$")'

  batch:
    timeout: 5s
    send_batch_size: 128

exporters:
  # 按需启用 Langfuse、ClickHouse 或本地 JSONL 归档
  otlphttp/langfuse:
    endpoint: "http://<LANGFUSE_HOST>:3000/api/public/otel"
    headers:
      Authorization: "Basic <base64(pk:sk)>"
      x-langfuse-ingestion-version: "4"
  file/archive:
    path: /var/log/magpie-audit/collected-sessions.jsonl
    rotation:
      max_megabytes: 200
      max_days: 90

service:
  pipelines:
    traces:
      receivers: [otlp]
      processors: [transform/strip_unopted_bodies, batch]
      exporters: [otlphttp/langfuse, file/archive]
```
{: file="/opt/magpie-hub/otel-collector-config.yaml" }

接着编写中心 Hub 的 `docker-compose.yml`。这里让 Magpie 同时开启 `:18317`（VPC 直连网关端口）和 `:18318`（Web 管理台、`/me` 自助页与强制鉴权的 `/v1/*` API 端口），并使用 `network_mode: host` 让 Magpie 与 OTel Collector 经由本机回环 `127.0.0.1:4318` 直接通信、同时完整保留调用方真实内网 IP 供白名单校验。

```yaml
services:
  magpie-hub:
    image: ghcr.io/yetone/magpie:stable
    container_name: magpie-hub
    restart: unless-stopped
    network_mode: host
    stop_grace_period: 70s
    # 同时开放 API 网关（:18317）与 Web 管理台/强制鉴权 API（:18318）
    command: ["serve", "--addr", "0.0.0.0:18317", "--web", "0.0.0.0:18318"]
    environment:
      TZ: "Asia/Shanghai"
      # 中心 Hub 严格零凭证，只通过 remote-magpie 级联下游 Worker
      MAGPIE_NO_ACCOUNTS: "1"
      # 放行 VPC 网段；若办公网/VPN 直达 VPC，可追加办公网 CIDR
      MAGPIE_ALLOW_IPS: "10.0.0.0/16"
      # OTLP 仅推向本机回环 Collector，由 Collector 按 Key 后缀决定是否保留正文
      MAGPIE_OTEL_ENABLED: "true"
      MAGPIE_OTEL_ENDPOINT: "http://127.0.0.1:4318"
      MAGPIE_OTEL_BODIES: "true"
      MAGPIE_OTEL_BODIES_WHOLE: "false"
      MAGPIE_OTEL_METRICS: "false"
    volumes:
      - /opt/magpie-hub/config:/config

  otel-collector:
    image: otel/opentelemetry-collector-contrib:latest
    container_name: magpie-otel-collector
    restart: unless-stopped
    network_mode: host
    command: ["--config=/etc/otelcol-contrib/config.yaml"]
    volumes:
      - /opt/magpie-hub/otel-collector-config.yaml:/etc/otelcol-contrib/config.yaml:ro
      - /var/log/magpie-audit:/var/log/magpie-audit
```
{: file="/opt/magpie-hub/docker-compose.yml" }

执行启动并确认两个容器健康运行：

```bash
mkdir -p /opt/magpie-hub/config /var/log/magpie-audit
cd /opt/magpie-hub && docker compose up -d
docker compose ps
```

#### 第二步：在 10 台个人 Linux CVM 上原地部署轻量 Worker

在每位成员的个人 Linux CVM 上（假设本机已执行过 `codex login`，凭证位于 `~/.codex/auth.json`），安装 Magpie 并运行以下初始化脚本，将本机原账号以“仅限 Hub 访问 + 30% 号主保底”的方式接入共享池：

```bash
# 1. 安装 Magpie（已安装可跳过）
curl -fsSL https://raw.githubusercontent.com/yetone/magpie/main/install.sh | sh

# 2. 为中心 Hub 签发专用受限 Key，并施加 6 层安全与保底护栏
OWNER_ACCOUNT="codex/<成员邮箱>"
HUB_VPC_IP="10.0.0.10"

mkdir -p ~/.config/magpie-worker
magpie gateway-key add hub-main > ~/.config/magpie-worker/hub-main.key
chmod 600 ~/.config/magpie-worker/hub-main.key
KEY_ID=$(magpie gateway-key list | awk '$2 == "hub-main" {print $1}')

magpie gateway-key models "$KEY_ID" 'codex/*'
magpie gateway-key mcp "$KEY_ID" none
magpie gateway-key quotas "$KEY_ID" on
magpie gateway-key sessions "$KEY_ID" 10
magpie gateway-key concurrency "$KEY_ID" 10
# 7 天窗口用量达到 70% 时自动拒绝中心池，留 30% 给号主本人直连使用
magpie gateway-key limit "$KEY_ID" add account \
  --account "$OWNER_ACCOUNT" --window "7 days" --stop-at 70
```

随后用用户级 `systemd`（`~/.config/systemd/user/magpie-worker.service`）常驻运行该 Worker，且把 `MAGPIE_ALLOW_IPS` 锁死为中心 Hub 的单机内网 IP：

```ini
[Unit]
Description=Magpie Personal CVM Worker
After=network-online.target

[Service]
Type=simple
Environment="MAGPIE_ALLOW_IPS=10.0.0.10/32"
ExecStart=%h/.local/bin/magpie serve --addr 0.0.0.0:18317
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
```
{: file="~/.config/systemd/user/magpie-worker.service" }

启动常驻服务并开启 `linger`，确保成员退出 SSH 后 Worker 仍保持 7×24 在线：

```bash
systemctl --user daemon-reload
systemctl --user enable --now magpie-worker
loginctl enable-linger "$USER"
```

#### 第三步：在中心 Hub 纳管 10 台 Worker、组建路由组并签发实名 Key

1. **挂载 10 台个人 CVM Worker 与兜底按量 API**，并隐藏底层单节点模型名，强制流量全部走中心聚合路由组。

   ```bash
   # 在中心 Hub 上对 10 台 CVM Worker 依次执行注册（以 worker-01 为例）
   docker exec magpie-hub /magpie provider add remote-magpie "<WORKER_01_HUB_KEY>" \
     url=http://10.0.0.101:18317 id=worker-01
   docker exec magpie-hub /magpie provider listed worker-01 no

   # 聚合 10 台 Worker 到公共路由组，启用 pace 均衡与 session 缓存粘性
   docker exec magpie-hub /magpie group set gpt-5.4 \
     "models+=worker-01/codex/gpt-5.4" routing=pace stays=session
   # ... 依次将 worker-02 至 worker-10 加入同一路由组

   # 追加团队公共按量 API 作为全池 70% 触线后的自动兜底
   docker exec magpie-hub /magpie provider add openrouter "<TEAM_OPENROUTER_KEY>" id=fallback-or
   docker exec magpie-hub /magpie provider listed fallback-or no
   docker exec magpie-hub /magpie group set gpt-5.4 \
     "fallbacks+=fallback-or/openai/gpt-5.4"
   ```

2. **为 10 位成员签发实名 Gateway Key 并按需配置采集标签**。根据团队偏好选择以下两种按需采集操作方式之一（均无需修改 Collector 配置或重启服务）：

   - **方式 A（管理员按人开关）**：初始统一签发不带 `-collect` 的实名 Key（默认不上报正文），并预留双端并发余量 `concurrency=8`：

     ```bash
     docker exec magpie-hub /magpie gateway-key add "alice"
     ALICE_ID=$(docker exec magpie-hub /magpie gateway-key list | awk '$2 == "alice" {print $1}')
     docker exec magpie-hub /magpie gateway-key quotas "$ALICE_ID" on
     docker exec magpie-hub /magpie gateway-key concurrency "$ALICE_ID" 8
     ```

     当需要开启 Alice 的会话正文采集（且已征得本人同意）时，管理员只需在 Web 管理台（`http://<HUB_IP>:18318`）或调用 Admin API `POST /v1/magpie/admin/gateway-keys/rename-key` 将其名称改为 `alice-collect`，秒级生效且成员客户端无需更换密钥；改回 `alice` 即刻停止采集正文。

   - **方式 B（成员按单次会话自助开关）**：同时为成员签发 `alice`（默认不上报正文）与 `alice-collect`（上报正文）两把 Key，成员在客户端通过不同 Alias 自主决定某次会话是否上报。

3. **开启隐私脱敏与 IM 水位播报**：登录 Hub Web 管理台（`http://<HUB_IP>:18318`），在 **Settings → Privacy & Security** 打开 Privacy Masking（防止源码中的数据库密码与 Token 随采集正文落盘），并配一条定时 `cron` / `systemd timer` 每天把 10 个账号水位与成员用量推送到团队群。

#### 第四步：配置 macOS 笔记本与 SSH Linux CVM 双端客户端

1. **SSH 远程 Linux CVM 端（同 VPC 直连 `:18317`）**：在成员个人 CVM 的 `~/.bashrc` 或 `~/.zshrc` 中追加共存 Alias。平时直接敲 `codex` 走本人账号直连（保底 30% 随时可用），敲 `codex-magpie` 走团队互助池，若采用方式 B 还可配 `codex-share` 主动上报单次标杆会话。

   ```bash
   export MAGPIE_TEAM_KEY="mgp_<成员个人实名Key>"
   export MAGPIE_COLLECT_KEY="mgp_<成员采集Key_可选>"

   # 走团队 10 账号互助池（默认不上报正文）
   alias codex-magpie='OPENAI_BASE_URL=http://10.0.0.10:18317/v1 OPENAI_API_KEY="$MAGPIE_TEAM_KEY" codex'
   # 可选：按单次会话主动开启正文采集
   alias codex-share='OPENAI_BASE_URL=http://10.0.0.10:18317/v1 OPENAI_API_KEY="$MAGPIE_COLLECT_KEY" codex'
   ```

2. **macOS 笔记本端（按网络条件二选一）**：

   - **办公网 / VPN 可直达 VPC**：直接在 macOS 安装本地 Magpie（仅作路由代理，不登录上游账号），通过 Remote Magpie 一键接管本机 Claude Code、Codex、Orca、VS Code / Zed 等多工具：

     ```bash
     brew install yetone/tap/magpie
     magpie provider add remote-magpie "$MAGPIE_TEAM_KEY" \
       url=http://10.0.0.10:18317 id=team
     ```

   - **办公网不直通 VPC 或居家远程（复用既有 SSH 隧道）**：在 macOS 的 `~/.ssh/config` 中加一行 `LocalForward`，把本机 `127.0.0.1:18318` 经个人 CVM 转发到 Hub 的 **`:18318`** 端口：

     ```sshconfig
     Host dev-cvm
       HostName <个人_CVM_公网或跳板地址>
       User <用户名>
       # 必须指向 Hub 的 :18318（同时提供 Web /me 与强制鉴权的 /v1/* API）
       LocalForward 127.0.0.1:18318 10.0.0.10:18318
       ServerAliveInterval 30
       ServerAliveCountMax 3
     ```

     连接 `ssh dev-cvm` 后，macOS 浏览器可直接访问 `http://127.0.0.1:18318/me`，本地工具或 Remote Magpie 直接把上游地址设为 `http://127.0.0.1:18318`（API Base URL 为 `http://127.0.0.1:18318/v1`）即可。

### 10.4 运维与避坑注意事项

1. **严禁在 macOS 笔记本上运行号池 Worker**：笔记本一旦合盖休眠、切 Wi-Fi 或断开 VPN，不仅会造成中心 Hub 频繁健康检查失败和会话断流，频繁变动的出口 IP 也会显著拉高上游订阅账号的风控风险。即便某位成员几乎只在 macOS 上写代码，其账号的 Worker 也应常驻在个人 Linux CVM 上。
2. **SSH 隧道必须转发到 Hub 的 `:18318`，不要直接转发到 Hub 回环 `:18317`**：纯 TCP 隧道（`ssh -L`）不会附加 `X-Forwarded-For` 请求头。若隧道终点落在 Hub 本机回环的 `:18317`（`magpie serve`），网关可能把流量判定为本机免 Key 请求而绕过实名归因与限流；而 `:18318`（`magpie web`）对 `/v1/*` 路由即便来自 loopback 也始终强制校验 Gateway Key，且单条隧道就能兼顾 API 调用与 `/me` 网页查看。
3. **单人 Key 并发上限必须为双端开发留足余量**：混合开发模式下，成员经常一边在 SSH CVM 里跑着长上下文重构或子 Agent，一边在 macOS 本机编辑器或 Orca 里检索代码、写注释。单人 Gateway Key 的 `concurrency` 建议设为 **`6–8`**（而非默认的 2–3），避免双端同时工作时自己触发 `429`。
4. **评估 OTLP 正文采集的内存水位与 Best-Effort 语义**：Magpie 的 OTLP 后台导出队列固定上限为 **128 条记录 / 128 MiB**，队满会主动丢弃遥测以保证编码主链路不卡顿。在 2C4G 的 Hub CVM 上建议保持 `MAGPIE_OTEL_BODIES_WHOLE=false`（保留默认 256 KiB 单条截断）；若团队确需保留完整数 MB 超长上下文，请将 Hub 规格升级至 4C8G 以上再开启 `MAGPIE_OTEL_BODIES_WHOLE=true`。
5. **会话正文采集必须坚持“脱敏前置 + 透明告知”**：启用 `-collect` 正文采集前务必在 Hub 开启 Privacy Masking，并严格收紧下游 Langfuse / ClickHouse 分析库的查询权限；同时在团队内部明确告知“Key 名称带 `-collect` 即上报完整对话正文”，成员在 `/me` 页面可随时核对当前 Key 身份。
6. **做好每日配置备份与成员进出交接**：每天定时备份 Hub 的 `/opt/magpie-hub/config`（或开启内置加密同步）；新成员入组只需在个人 CVM 上跑一遍 Worker 脚本并在 Hub 注册 `remote-magpie` 与实名 Key；成员离职或账号停用时，在 Hub 侧移除对应 Worker Provider 并 `gateway-key remove` 吊销实名 Key，全程不超过 1 分钟且不影响其余 9 人正常开发。

---

## 十一、参考资料

- [yetone/magpie GitHub 仓库](https://github.com/yetone/magpie)
- [Magpie 完整参考手册（`docs/reference.md`）](https://github.com/yetone/magpie/blob/main/docs/reference.md)
- [Magpie 官方网站](https://usemagpie.ai)
- [router-for-me/CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI)
- [Wei-Shaw/sub2api](https://github.com/Wei-Shaw/sub2api)（原 [claude-relay-service](https://github.com/wei-shaw/claude-relay-service) 2.0 演进版）
- [kittors/CliRelay](https://github.com/kittors/CliRelay)
- [cheaper-inference/OmniRoute](https://github.com/cheaper-inference/OmniRoute) 与 [decolua/9router](https://github.com/decolua/9router)
- [QuantumNous/new-api](https://github.com/QuantumNous/new-api)、[BerriAI/litellm](https://github.com/BerriAI/litellm) 与 [maximhq/bifrost](https://github.com/maximhq/bifrost)
- [farion1231/cc-switch](https://github.com/farion1231/cc-switch) 与 [musistudio/claude-code-router](https://github.com/musistudio/claude-code-router)
- [Orca 实战指南：多智能体协同开发与工作树隔离架构]({% post_url 2026-12-25-orca-in-action %})
- [Codex 实战指南]({% post_url 2026-04-03-codex-in-action %})
- [Claude Code 实战指南]({% post_url 2025-08-06-claude-code-in-action %})
