---
layout: post
title:  "Grafana MCP Server 实战指南：底层原理、客户端接入与生产安全治理"
date:   2026-12-09 10:53:59 +0800
last_modified_at: 2026-12-09 12:12:05 +0800
description: "结合 grafana/mcp-grafana 源码、官方文档与工程实战经验，系统梳理 Grafana MCP Server 的架构原理、三种传输协议差异、工具体系与上下文窗口治理、主流客户端接入（含 Codex CLI）、响应代理与仪表盘备份恢复规范，以及生产环境安全护栏与分层排查方法。"
categories: 云原生
tags:
  - Grafana
  - MCP
  - Observability
  - AI Agent
math: true
---

* Do not remove this line (it will not be displayed)
{:toc}

在线上故障排查或日常巡检中，工程师往往要在监控面板、日志检索、链路追踪和告警规则之间来回切换，再把查到的指标和日志复制给 AI 助手分析。[Grafana MCP Server](https://github.com/grafana/mcp-grafana)（`grafana/mcp-grafana`）把这套人工搬运链路直接标准化：它基于 [Model Context Protocol (MCP)](https://modelcontextprotocol.io/)，以 Go 单二进制形式将 Grafana 及其周边可观测性生态封装为结构化工具，让 Cursor、Claude Code、Claude Desktop、VS Code 等 AI 客户端能够直接检索仪表盘、执行 PromQL/LogQL/TraceQL 查询、管理告警与值班事件，甚至在宿主界面中渲染可交互的 Grafana 图表。

> **最低版本前提**：完整使用 Grafana MCP Server 需要 **Grafana 9.0 及以上版本**。早期版本缺少 `/datasources/uid/{uid}` 等 API 端点，会导致数据源相关工具直接返回 `400` 错误。该服务端同时兼容自建 Grafana 与 Grafana Cloud。
{: .prompt-warning }

---

# 一、核心架构与底层原理

`grafana/mcp-grafana` 并不是简单的 HTTP 透传脚本，而是一层面向 AI Agent 场景设计的**协议适配、安全治理与查询保护网关**。它向下对接 Grafana HTTP API 与各数据源代理（Datasource Proxy），向上面向本地 IDE 进程或远程 HTTP 客户端暴露统一的 MCP 能力。

## 1.1 端到端系统架构

![Grafana MCP Server 整体架构](/assets/images/202612/grafana-mcp-architecture.png){: width="960" }
*图：Grafana MCP Server 端到端架构。AI 客户端与反向代理经由传输接入层、安全权限中间件、客户端缓存池和查询护栏访问 Grafana API 与底层可观测性数据源。*

从入口到后端，整个服务围绕四个核心层次运转：

1. **传输接入层（Transport）**：支持 `stdio`、`sse` 和 `streamable-http` 三种通信方式，分别适配本地子进程集成与多租户/远程团队部署。
2. **安全与权限中间件（Security & Policy）**：在 HTTP 传输下执行 `Host`/`Origin` DNS Rebinding 校验、调用方 Bearer Token 鉴权（`--server-auth-token`）与按用户 RBAC 过滤工具列表（`--filter-tools-by-permissions`）。
3. **客户端缓存池（`ClientCache`）**：以目标 `GRAFANA_URL`、覆盖 URL、凭据、组织 ID（`orgID`）以及排好序的转发请求头（`GRAFANA_FORWARD_HEADERS`）共同构成缓存键，内部维护上限为 **1000** 的 LRU 缓存，并用 [`singleflight`]({% post_url 2026-05-08-singleflight-intro-and-usage %}) 合并并发初始化请求。这样既避免为每个请求重复建立 TLS 连接与 HTTP 客户端，又确保不同用户、不同组织或轮换后的 Token 之间严格隔离。
4. **查询护栏与工具引擎（Guardrails & Tool Engine）**：在查询真正到达数据源前，先由 `lokiguard` 和 Prometheus 护栏拦截高成本扫描，再按需通过 AST 改写注入强制标签（Enforced Matchers），最后交由具体工具处理器调用 Grafana API，并支持输出 OpenTelemetry 指标、链路追踪与结构化日志。

## 1.2 HTTP API 访问原理与网络前提

理解 `mcp-grafana` 与浏览器访问 Grafana 的差异，能直接避开团队接入时最常见的配置与网络误判：

- **纯 HTTP API 调用，不涉及浏览器**：`mcp-grafana` 将 `search_dashboards`、`query_prometheus` 等工具调用转换为标准的 Grafana HTTP API 请求，获得明确写入授权后也通过 API 修改配置。它**不会打开或控制浏览器，也不会抓取网页 HTML**。
- **`GRAFANA_URL` 必须填写根地址，去掉页面路径**：如果浏览器打开仪表盘列表的地址是 `https://grafana.example.com/subpath/dashboards`，其中 `/dashboards` 只是前端路由路径，配置给 MCP 的 `GRAFANA_URL` 必须是根地址 `https://grafana.example.com/subpath`，再由官方程序拼接对应的后端 API 路径。
- **独立令牌认证与 302 跳转互不矛盾**：Service Account Token 通过 HTTP 认证头独立完成身份校验，**不复用浏览器 Cookie、个人 SSO 登录态或浏览器会话**。因此，用无认证 `curl` 或浏览器访问根地址时返回 `302` 跳转到登录页，与携带有效 Token 的 API 调用正常返回数据并不矛盾；反过来，`302` 重定向只说明网络可达，绝不代表认证通过。
- **网络请求从运行 `mcp-grafana` 进程的机器发出**：该机器必须能够完成 DNS 解析并直连目标 Grafana 地址，且进程所在沙箱/容器允许出站网络访问。在 **Remote SSH** 开发场景下，如果 MCP 进程实际运行在远端 Linux 开发机上，本机 Mac 浏览器能打开监控页面并不能证明远端开发机也能连通，必须在远端运行环境内单独核验网络与凭据。

## 1.3 三种传输协议的底层差异与选型

理解 `stdio`、`sse` 与 `streamable-http` 的区别，是避免线上接入踩坑的第一步。三者在网络暴露面、多用户凭据隔离和运维方式上存在本质差异：

| 维度 | `stdio`（二进制默认） | `sse`（Docker 镜像默认） | `streamable-http`（远程推荐） |
| --- | --- | --- | --- |
| **默认端点 / 通信介质** | 标准输入输出（子进程管道） | `http://localhost:8000/sse` | `http://localhost:8000/mcp`（可由 `--endpoint-path` 修改） |
| **单请求头透传（Token / Org / Cookie）** | 不适用（读取进程环境变量） | **不支持**（工具调用始终使用服务端环境变量凭据） | **支持**（`X-Grafana-*`、`GRAFANA_FORWARD_HEADERS`） |
| **Per-User 独立身份模式** | 不支持 | 不支持 | **支持**（`--require-user-credentials`） |
| **动态目标 `X-Grafana-URL` 覆盖** | 不支持 | 不支持 | **支持**（需开启 `--allow-grafana-url-override`） |
| **服务端 HTTPS / `/metrics` 暴露** | 不支持 `/metrics`（支持 OTLP 日志与追踪） | 支持 `/metrics`、`/healthz`、`--sse-keepalive` | 支持 `/metrics`、`/healthz` 与 `--server.tls-*` |
| **典型适用场景** | 个人本地 IDE（Cursor、Claude Code、Claude Desktop） | 仅兼容旧版 SSE 客户端的内部单租户服务 | 团队共享部署、K8s 集群接入、SSO 网关后置多租户服务 |

> **关键差异标注（SSE 局限与 Docker 默认行为）**：
> 1. **在 `sse` 模式下，单次请求携带的 HTTP 头不会传递到工具调用层**。`X-Grafana-Service-Account-Token`、`X-Grafana-Org-Id`、`X-Grafana-URL` 以及 `GRAFANA_FORWARD_HEADERS` 在 SSE 下均不生效，所有工具调用都会回退到服务端启动时的环境变量凭据。需要按请求区分用户身份、组织或目标实例时，必须使用 `-t streamable-http`。
> 2. **官方 Docker 镜像 `grafana/mcp-grafana` 的入口默认运行在 `sse` 模式**。如果在本地 IDE 中用 Docker 启动 `stdio` 模式，必须显式传入 `-i` 参数并追加 `-t stdio` 覆盖默认传输。
{: .prompt-danger }

在反向代理或 Ingress 后运行 `sse` 模式时，负载均衡器通常会断开超过空闲超时的长连接（例如 `ingress-nginx` 默认的 `proxy-read-timeout` 为 60 秒），导致会话中断、下一次工具调用报错。此时需要配置 `--sse-keepalive`（例如 `--sse-keepalive 30s`），让服务端定期向客户端发送 ping 保活；若连续 3 次 ping 在半个周期内未得到响应，服务端才会主动断开失效客户端。

## 1.4 Streamable HTTP 单次请求执行时序

在团队共享的 `streamable-http` 部署中，一次从「发现工具」到「执行数据源查询」的完整交互会依次穿过 RBAC 权限查询、LRU 客户端缓存、查询成本护栏和 AST 标签改写：

![Streamable HTTP 请求与护栏执行时序](/assets/images/202612/grafana-mcp-request-flow.png){: width="960" }
*图：Streamable HTTP 模式下，MCP 客户端拉取按 RBAC 过滤的工具列表与执行受护栏保护的数据源查询的交互时序。*

图中两条路径分别对应治理体系的两个阶段：

- **工具发现阶段（步骤 1～4）**：当服务端启用 `--filter-tools-by-permissions` 时，客户端请求 `tools/list`，中间件使用当前调用方凭据请求 Grafana 的 `/api/access-control/user/permissions`，并将结果缓存在对应 `GrafanaClient` 上（TTL 为 **1 分钟**，且标记响应的 `CacheScope` 为 `private`）。工具若声明了所需的 RBAC 动作，且调用方在该组织下一个动作都不具备，就会被从返回列表中剔除。
- **工具调用阶段（步骤 5～10）**：客户端发起 `tools/call` 后，服务端从 `ClientCache` 命中或创建该调用方专属的 Grafana 客户端，随后进入查询护栏评估。若评估通过，且启用了强制标签策略，则先在 AST 层面将强制匹配器 `AND` 进每个选择器，再通过 Grafana Datasource Proxy 执行查询；若在 `enforce` 模式下触发护栏阈值，服务端会**直接拦截并返回可供大模型自我修正的改写建议**，避免向后端发起昂贵的 TB 级扫描。

## 1.5 MCP Apps 交互式图表渲染

除了向大模型返回 JSON 文本外，`mcp-grafana` 还内置了 **MCP Apps** 能力，允许在支持 `io.modelcontextprotocol/ui` 扩展的 MCP 宿主（如 Claude Desktop、Cursor、VS Code）中直接内嵌交互式 Grafana 视图。

![Grafana MCP Apps 交互式时序图视图](/assets/images/202612/grafana-mcp-app-timeseries.png){: width="760" }
*图：`render_grafana_app` 在 MCP 宿主中渲染的交互式时序图表，右上角提供时间范围选择器与手动刷新控件。来源：[grafana/mcp-grafana](https://github.com/grafana/mcp-grafana)。*

这一机制的核心入口是 `rendering` 分类下的 `render_grafana_app(toolName, arguments)` 工具：

- **指标与链路自适应视图**：对 `query_prometheus` 的返回结果，视图会根据响应形态与单位自动选择图表类型——范围查询默认渲染为时序图（Time series），包含 `le` 桶标签的累积直方图或超过 20 条序列的范围查询会自动转为热力图（Heatmap），单值瞬时查询展示为 Stat 或 Bullet 图；对 `get_tempo_trace` 的返回结果，则直接渲染带 Span 过滤、属性和异常详情的瀑布流视图（Waterfall）。
- **Grafana Beyond（`query_datasource`）**：默认开启的 `dsquery` 分类将 `query_datasource` 作为 `render_grafana_app` 的通用数据源，同时提供 `save_chart`（将生成的图表一键保存为仪表盘面板）和 `get_chart_options`。为了让未用到该功能的用户不浪费上下文，服务端在初始 `tools/list` 中隐藏 `query_datasource` 的完整 Schema，直到首次调用时才通过按需错误响应下发 Schema；前端渲染脚本（Viz Renderer）则通过 MCP 资源协议（`resources/read`）按需加载，所有凭据始终留在服务端，渲染出的 HTML 为完全自包含沙箱，不请求任何外部域名。
- **数据体量保护**：规范化后的视图数据严格限制在 **1 MiB** 以内；若客户端能力未声明 `io.modelcontextprotocol/ui`，服务端在执行查询前就会直接报错返回，防止大块前端渲染数据涌入模型上下文。

---

# 二、工具体系全景与上下文窗口治理

截至当前 `v2` 版本，`grafana/mcp-grafana` 覆盖了从仪表盘、指标、日志、链路、持续剖析到告警、事件响应和 GitOps 配置校验的完整可观测性闭环。

## 2.1 工具分类：默认启用 vs 按需启用

服务端通过**分类（Category）**管理数十个工具。出于节省大模型上下文窗口的考虑，一部分面向特定云厂商、SQL 数据库或预览特性的分类**默认处于关闭状态**，需要显式启用。

| 启用状态 | 分类名称 | 核心代表工具 | 主要能力与依赖说明 |
| --- | --- | --- | --- |
| **默认启用** | `search`、`dashboard`、`folder` | `search_dashboards`、`get_dashboard_summary`、`get_dashboard_property`、`get_dashboard_panel_queries`、`update_dashboard`、`create_folder` | 仪表盘与目录检索、版本历史、摘要提取、JSONPath 切片与增量 Patch |
| **默认启用** | `datasource` | `list_datasources`、`get_datasource`、`check_datasources_health`、`create_datasource` | 数据源查询、健康检查与配置管理 |
| **默认启用** | `prometheus` | `query_prometheus`、`query_prometheus_histogram`、`list_prometheus_metric_names`、`list_prometheus_label_values` | PromQL 即时/范围查询、分位数计算、指标与标签发现 |
| **默认启用** | `loki` | `query_loki_logs`、`query_loki_stats`、`query_loki_patterns`、`analyze_loki_labels` | LogQL 日志与指标查询、流统计、日志模式识别与标签策略诊断 |
| **默认启用** | `tempo` | `search_tempo_traces`、`get_tempo_trace`、`query_tempo_metrics`、`diff_tempo_traces`、`query_tempo_exceptions` | TraceQL 检索、单链路详情、双链路对比与异常聚合 |
| **默认启用** | `pyroscope` | `list_pyroscope_profile_types`、`query_pyroscope` | 持续性能剖析（CPU/内存火焰图指标与 Profile 数据） |
| **默认启用** | `alerting`、`incident`、`oncall` | `alerting_rules_read`、`alerting_rules_write`、`alerting_silences_*`、`list_incidents`、`get_current_oncall_users`、`update_alert_group` | 告警规则/静默/路由管理、Grafana Incident 与 OnCall 值班排班响应 |
| **默认启用** | `navigation`、`annotations`、`snapshot`、`rendering`、`dsquery` | `generate_deeplink`、`create_annotation`、`get_panel_image`、`render_grafana_app`、`save_chart` | 精准 Deeplink 生成、发布变更标注、面板出图与 MCP Apps 渲染 |
| **默认启用** | `asserts`、`plugin`、`api`、`config`、`provisioning`、`docs`、`user` | `user_info`、`grafana_api_request`、`validate_provisioning_file`、`suggest_loki_alloy_label_config`、`search_docs` | 身份与组织查询、通用 HTTP API 调用、GitOps 配置预校验、Alloy 配置生成 |
| **默认关闭** | `runpanelquery`、`notebooks`、`examples` | `run_panel_query`、`create_notebook`、`render_notebook_pdf`、`get_query_examples` | 直接按面板定义执行查询（支持覆盖时间范围与变量）、Notebooks（Grafana 13.3+ 预览） |
| **默认关闭** | `sql`、`influxdb`、`elasticsearch`、`quickwit`、`graphite` | `list_sql_tables`、`describe_sql_table`、`query_sql`、`query_influxdb`、`query_elasticsearch` | ClickHouse / Snowflake / Athena / MySQL / PostgreSQL / MSSQL / BigQuery 及常见时序/搜索库 |
| **默认关闭** | `cloudwatch`、`xray`、`cloudlogging`、`azuremonitor` | `query_cloudwatch_logs`、`get_xray_trace`、`query_cloud_logging`、`query_azure_log_analytics` | AWS、GCP、Azure 云原生监控、日志与链路数据源 |
| **默认关闭** | `admin`、`agento11y`、`assistant`、`dbo11y`、`errortracking` | `list_users_by_org`、`get_resource_permissions`、`list_dbo11y_top_queries`、`ask_assistant` | 组织用户角色与权限审计、数据库可观测性、LLM Agent 评测与错误追踪 |

> **配置陷阱提示**：命令行参数 `--enabled-tools` 采用**完全替换（Replace）**语义，而不是在默认列表上追加。如果你只想在默认工具基础上额外开启 `runpanelquery` 和 `sql`，直接传 `--enabled-tools=runpanelquery,sql` 会把 Prometheus、Loki、Dashboard 等默认分类全部关掉。正确做法是将完整分类列表一并传入，或改用后文介绍的 `--config` YAML 配置文件统一管理。
{: .prompt-warning }

## 2.2 上下文窗口治理：Dashboard 渐进式读写与 PromQL 自诊断

在真实生产环境中，一个复杂的 Grafana Dashboard JSON 往往动辄数千行、占用数万 Token。如果让 AI 直接调用 `get_dashboard_by_uid` 或全量覆盖 `update_dashboard`，不仅会瞬间挤爆上下文窗口，还极易在修改时丢失无关面板配置。`mcp-grafana` 专门为此提供了渐进式读写工具链：

1. **先用 `search_dashboards` 定位 UID**：按标题、文件夹 UID、标签或星标筛选，仅返回轻量元数据。
2. **再用 `get_dashboard_summary` 掌握全局**：只返回标题、面板数量、面板类型、模板变量与元数据，不拉取完整 JSON。
3. **按需用 `get_dashboard_panel_queries` 或 `get_dashboard_property` 精准切片**：前者直接提取每个面板的标题、查询语句及数据源 UID/类型（支持传入 `variables` 与起止时间展开宏）；后者支持传入 JSONPath（如 `$.panels[0].targets`、`$.templating.list[*].name`），只抽取目标字段。
4. **查看历史版本先调 `list_dashboard_versions`**：仅返回版本号、作者、时间戳和提交说明，确认目标版本后再将 `version` 参数传给 `get_dashboard_by_uid`。
5. **修改仪表盘优先用增量 Patch**：对局部字段做定点更新，避免整份 JSON 反复进出上下文；若 Grafana 已启用 Dashboard Schema v2，可通过 `--dashboard-schema=v2` 约束新建仪表盘使用 v2 结构。

> **建议写入系统提示词（Prompt）或 `--instructions-append`**：通过启动参数 `--instructions-append` 可以在 MCP 初始化握手阶段向所有接入的 AI 客户端注入全局指令。建议明确约束模型「优先使用 `get_dashboard_summary`、`get_dashboard_panel_queries` 和 `get_dashboard_property`，除非必须查看完整定义，否则不要调用 `get_dashboard_by_uid`」。
{: .prompt-tip }

在查询数据源方面，服务端同样内置了防膨胀与自诊断机制：

- **Prometheus 空结果自动诊断（`hints`）**：当 `query_prometheus` 返回空数据时，服务端会发起最多 2 次轻量标签探测，并在响应的 `hints.reason` 与 `hints.suggestedActions` 中告知具体原因——例如 `metric_not_found`（甚至会自动提示是否漏写或多写了 `_total` 后缀）、`native_histogram`（提示对原生直方图改用 `histogram_quantile()` 而非 `_bucket`）、`label_not_found`（列出该指标实际拥有的标签）或 `no_matching_series`。大模型据此即可自主修正 PromQL，减少盲目重试。
- **响应与分页边界**：Prometheus API 解压后的单次响应上限为 **10 MiB**（超出直接报错，不会静默截断）；`list_prometheus_metric_names` 默认每页 10 条，且强制要求 $$\text{page} \times \text{limit} \le 10000$$，超出时需通过正则收窄过滤范围。Loki 的 `query_loki_logs` 默认单次返回上限为 **100 行**（由 `--max-loki-log-limit` 控制），内部会向 Loki 请求 `limit + 1` 条以判断是否存在截断，因此该值应至少比 Loki 服务端的 `max_entries_limit_per_query` 小 1。

### 超大结果的工程化处理：本地响应代理（Response Proxy）

常规查询优先使用直连模式（`客户端 → mcp-grafana → Grafana`）；如果已经缩小时间范围、过滤条件与返回条数，但仍然需要保留完整仪表盘 JSON 或大批量时间序列，而直接返回会导致客户端截断或撑爆上下文时，可以在本地 `stdio` 链路上串联一层轻量**响应代理**：

```text
客户端 → 本地 stdio 响应代理 → 官方 mcp-grafana → Grafana HTTP API
```

这类代理仍是纯 `stdio` 进程，无需额外启动 HTTP 服务端口，核心策略如下：

- **小结果透传、大结果落盘**：低于阈值（例如 `32 KB`）的响应原样透传；超过阈值时，代理将完整内容写入被 `.gitignore` 忽略的本地缓存目录（例如 `.mcp-cache/`），仅向模型返回摘要、约 `4 KB` 预览和文件路径，供客户端按需分段读取。
- **配置复用与平滑切换**：团队可在工程内让直连模式和代理模式共用同一份后端配置（地址、启动参数与环境变量映射），仅通过启动脚本参数（如 `direct` / `proxy`）切换，避免两套配置参数分叉。

> **明确响应代理的能力边界**：响应代理**不替代**官方 `mcp-grafana` 访问 Grafana，也**不是**查询缓存或网络代理——它只改变工具返回内容的交付方式，**不会减少 Grafana 后端查询压力，也无法解决网络不通、令牌失效或权限不足**。此外，在混合环境中使用时，客户端必须能直接读取代理所在机器上的缓存目录；如果本机客户端无法访问远端机器的 `.mcp-cache/`，拿到一个远端文件路径并不等于取得了完整数据。
{: .prompt-info }

---

# 三、安装部署与客户端接入指南

## 3.1 准备 Grafana 认证凭据

生产与日常使用均**强烈推荐使用 Service Account Token**（服务账号令牌），而非用户名/密码（`GRAFANA_USERNAME` / `GRAFANA_PASSWORD`）。

1. 登录 Grafana，进入 **Administration -> Users and access -> Service accounts**。
2. 创建专用服务账号（例如 `mcp-readonly-bot`），按最小权限原则分配角色或细粒度 RBAC 权限（仅做只读查询时建议分配 `Viewer` 角色，并核对目标仪表盘与数据源的读取权限；生产环境细粒度收敛见第五章）。
3. 点击 **Add service account token** 生成令牌并妥善保管，严禁将明文令牌写入代码仓库或项目文档。

在本地开发机上，推荐通过 Bash/Zsh 的隐藏输入将令牌注入当前终端环境变量，避免令牌落入 shell 命令历史：

```bash
printf 'Grafana token: '
read -r -s GRAFANA_SERVICE_ACCOUNT_TOKEN
printf '\n'
export GRAFANA_SERVICE_ACCOUNT_TOKEN
```

需要新终端自动加载时，可将导出语句写入个人 `~/.zshrc`{: .filepath}、`~/.bashrc`{: .filepath} 或仓库外权限为 `600` 的独立凭据文件，并在修改后重新打开终端或 `source` 对应文件。排查环境变量时，只检查变量是否非空（如 `test -n "$GRAFANA_SERVICE_ACCOUNT_TOKEN" && echo set`），绝不打印令牌明文。

> **进程环境继承与组织绑定注意事项**：
> - **环境变量必须落在启动 MCP 的实际进程环境里**：在另一个终端里执行 `export` 不会更新已经运行的 IDE、桌面客户端或 Remote SSH 远端扩展宿主。本机桌面客户端（如 Cursor）需完全退出后从已设置变量的终端拉起（例如 `cursor /path/to/project`）；Remote SSH 场景则必须在远端开发机配置变量并重启远端扩展服务，建议先在远端终端直接运行 CLI 客户端确认环境生效。
> - **Service Account Token 默认已绑定所属组织**：大多数场景无需硬编码 `GRAFANA_ORG_ID`；确需显式指定时，应先通过 `user_info` 或只读请求 `GET /api/org` 核实当前令牌所属组织，再同步更新配置。
{: .prompt-tip }

> **关于废弃变量与 K8s Secret 零重启热轮换**：
> - `GRAFANA_API_KEY` 已被标记为废弃（Deprecated），将在后续版本移除，请统一迁移至 `GRAFANA_SERVICE_ACCOUNT_TOKEN`。
> - 在 Kubernetes 环境中，推荐使用 **`GRAFANA_SERVICE_ACCOUNT_TOKEN_FILE`** 指向挂载的 Secret 文件路径。无论是 HTTP 传输还是 `stdio` 传输，`mcp-grafana` 每次请求都会重新读取该文件并去除首尾空白；配合以 Token 为键的 `ClientCache`，Secret 更新后无需重启 Pod 即可无缝完成凭据轮换。若同时设置了内联变量与文件路径，内联 `GRAFANA_SERVICE_ACCOUNT_TOKEN` 优先级更高。
{: .prompt-info }

Kubernetes 挂载 Secret 文件的典型片段如下：

```yaml
env:
  - name: GRAFANA_URL
    value: https://grafana.internal.example.com
  - name: GRAFANA_SERVICE_ACCOUNT_TOKEN_FILE
    value: /var/run/secrets/grafana/token
volumeMounts:
  - name: grafana-token
    mountPath: /var/run/secrets/grafana
    readOnly: true
volumes:
  - name: grafana-token
    secret:
      secretName: grafana-mcp-token
```
{: file="deployment-secret-snippet.yaml" }

## 3.2 常见安装与部署方式

根据个人本地调试或团队集群部署的需求，可以选择以下任意一种方式运行 `mcp-grafana`：

### 方式一：使用 `uvx` 零安装启动（本地体验推荐）

已安装 [uv](https://docs.astral.sh/uv/getting-started/installation/) 时，无需手工下载二进制或配置环境，`uvx` 会自动拉取并启动：

```bash
GRAFANA_URL=http://localhost:3000 \
GRAFANA_SERVICE_ACCOUNT_TOKEN=<your-token> \
uvx mcp-grafana
```

### 方式二：预编译二进制或 Go 源码安装

从 [GitHub Releases](https://github.com/grafana/mcp-grafana/releases) 下载对应平台的可执行文件放入 `$PATH`，或直接使用 Go 工具链编译安装：

```bash
GOBIN="$HOME/go/bin" go install github.com/grafana/mcp-grafana/v2/cmd/mcp-grafana@latest
mcp-grafana --version
```

> **团队工程化固定版本实践**：多人协作仓库建议在工程内提供轻量安装脚本，锁定官方发布版本（如 `v2.5.0`）并校验下载包的 **SHA-256**，将二进制输出到被 Git 忽略的本地目录（如 `tools/grafana-mcp/bin/`），运行阶段不再自动联网下载；切换操作系统或 CPU 架构时重新执行安装即可。同时需留意版本间的 CLI 标志差异——例如历史旧配置里常见的 `--disable-sift` 在 `v2.5.0` 中已经移除，照搬会直接报错 `flag provided but not defined`；另外，访问纯 HTTP 内网地址时不需要也不能随意堆砌 `--tls-skip-verify`。
{: .prompt-tip }

### 方式三：Docker 容器运行（区分 `stdio` 与 `streamable-http`）

拉取官方镜像后，务必按实际场景选择传输模式：

```bash
docker pull grafana/mcp-grafana

# 1. 本地 IDE 接入（必须带 -i 且显式覆盖为 -t stdio）
docker run --rm -i \
  -e GRAFANA_URL=http://host.docker.internal:3000 \
  -e GRAFANA_SERVICE_ACCOUNT_TOKEN=<your-token> \
  grafana/mcp-grafana -t stdio

# 2. 远程共享服务（推荐 streamable-http + 调用方 Token 鉴权）
docker run --rm -p 8000:8000 \
  -e GRAFANA_URL=https://myinstance.grafana.net \
  -e GRAFANA_SERVICE_ACCOUNT_TOKEN=<your-token> \
  -e MCP_GRAFANA_SERVER_TOKEN=<caller-bearer-token> \
  grafana/mcp-grafana -t streamable-http --disable-write
```

### 方式四：Kubernetes Helm Chart 部署

集群内长期运行的团队服务可直接使用社区维护的 [grafana-mcp Helm Chart](https://github.com/grafana-community/helm-charts/tree/main/charts/grafana-mcp)：

```bash
helm repo add grafana-community https://grafana-community.github.io/helm-charts
helm repo update
helm install grafana-mcp grafana-community/grafana-mcp \
  --set grafana.url=https://grafana.internal.example.com \
  --set grafana.apiKey=<your-service-account-token>
```

## 3.3 主流 AI 客户端接入配置

### 1. Cursor

Cursor 支持全局配置 `~/.cursor/mcp.json`{: .filepath} 与项目级配置 `.cursor/mcp.json`{: .filepath}。推荐生产查询默认附带 `--disable-write` 防止误改仪表盘或告警：

```json
{
  "mcpServers": {
    "grafana": {
      "command": "mcp-grafana",
      "args": ["--disable-write"],
      "env": {
        "GRAFANA_URL": "https://myinstance.grafana.net",
        "GRAFANA_SERVICE_ACCOUNT_TOKEN": "<your-service-account-token>"
      }
    }
  }
}
```
{: file="~/.cursor/mcp.json" }

保存后打开 **Cursor Settings -> Tools & Integrations**，确认 `grafana` 旁亮起绿灯即可在对话中直接调用。若使用 Docker 运行，将 `"GRAFANA_URL"` 指向本机 Grafana 时需改为 `http://host.docker.internal:3000`（macOS/Windows）。

### 2. Claude Code CLI

Claude Code 可通过一行命令完成注入，并支持 `--scope local`（当前项目，默认）、`--scope project`（写入仓库 `.mcp.json`{: .filepath} 共享给团队）和 `--scope user`（全局用户级）：

```bash
claude mcp add-json "grafana" '{
  "command": "mcp-grafana",
  "args": ["--disable-write"],
  "env": {
    "GRAFANA_URL": "http://localhost:3000",
    "GRAFANA_SERVICE_ACCOUNT_TOKEN": "<your-service-account-token>"
  }
}'

# 查看已注册的 MCP 服务状态
claude mcp list
```

### 3. Claude Desktop

编辑 `claude_desktop_config.json`{: .filepath}，通过 `uvx` 或二进制绝对路径启动（若遇到 `Error: spawn mcp-grafana ENOENT`，将 `"command"` 替换为 `which mcp-grafana` 输出的完整绝对路径）：

```json
{
  "mcpServers": {
    "grafana": {
      "command": "uvx",
      "args": ["mcp-grafana"],
      "env": {
        "GRAFANA_URL": "https://myinstance.grafana.net",
        "GRAFANA_SERVICE_ACCOUNT_TOKEN": "<your-service-account-token>"
      }
    }
  }
}
```
{: file="claude_desktop_config.json" }

### 4. VS Code / GitHub Copilot（连接远程 Streamable HTTP）

VS Code 不从 `settings.json`{: .filepath} 读取 MCP 配置，需写入 `~/.copilot/mcp-config.json`{: .filepath} 或工作区根目录的 `.mcp.json`{: .filepath}：

```json
{
  "mcpServers": {
    "grafana": {
      "type": "http",
      "url": "https://mcp-grafana.internal.example.com/mcp",
      "headers": {
        "Authorization": "Bearer <caller-bearer-token>"
      }
    }
  }
}
```
{: file="~/.copilot/mcp-config.json" }

### 5. Codex CLI（项目级 `.codex/config.toml`）

[Codex CLI](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) 支持将服务配置直接保存在仓库的 `.codex/config.toml`{: .filepath} 中（需在客户端正常确认信任当前项目，不要用脚本强行改写全局信任策略）。通过 `env_vars` 转发宿主机已导出的环境变量，即可保证令牌不落盘到仓库：

```toml
[mcp_servers.grafana]
command = "mcp-grafana"
args = ["--disable-write", "--disable-oncall", "--disable-incident", "--disable-asserts"]
env_vars = ["GRAFANA_URL", "GRAFANA_SERVICE_ACCOUNT_TOKEN"]
```
{: file=".codex/config.toml" }

在工程根目录执行 `codex mcp list` 即可确认 `grafana` 状态为 `enabled`，也可以用 `codex mcp get grafana` 核对最终生效的启动命令与参数，进入 `codex` 会话后通过 `/mcp` 查看已加载工具。

> **关于 Codex CLI 状态输出的常见误区**：
> - `codex mcp list` 显示 `enabled` **仅代表配置文件已被发现**，并不证明后端进程已成功启动或认证通过；
> - `stdio` 类型的 MCP 服务在列表中显示 `Auth: Unsupported` 属于正常现象（表明该传输不走 MCP OAuth 流程），**不代表 Service Account Token 失效**，也无需执行任何 OAuth 登录操作。
{: .prompt-info }

## 3.4 多组织、自定义请求头、SSO 透传与 SOCKS5 代理

在企业内网或多租户架构下，常用以下四个环境变量与开关处理网络与身份路由：

- **固定组织与动态跨组织**：通过环境变量 `GRAFANA_ORG_ID`（或在 Streamable HTTP 下通过 `X-Grafana-Org-Id` 请求头，请求头优先级高于环境变量）指定默认组织。若希望单个连接在每次工具调用时动态切换组织，可开启 `--dynamic-multi-org`，此时所有工具都会增加可选的 `orgId` 参数（仅对拥有多组织权限的用户或 On-Behalf-Of 身份有效；Service Account Token 始终绑定单一组织；可先用 `user_info` 查看可见组织列表）。
- **固定附加头（`GRAFANA_EXTRA_HEADERS`）**：传入 JSON 对象字符串（如 `{"X-Tenant-ID": "tenant-123"}`），自动附加到所有发往 Grafana 的 HTTP 请求。
- **SSO 网关头透传（`GRAFANA_FORWARD_HEADERS`，仅限 `streamable-http`）**：当服务端部署在 AWS ALB + OIDC 等 SSO 反向代理之后，设置 `GRAFANA_FORWARD_HEADERS=Cookie,X-Session-Id` 可按白名单把入站请求的指定头复制到出站 Grafana API 请求（同名头覆盖 `GRAFANA_EXTRA_HEADERS`；但 `traceparent`、`tracestate`、`baggage` 例外，始终由服务端自身的 OTel 链路传播接管）。
- **精细化 SOCKS5 代理（`GRAFANA_SOCKS5_PROXY`）**：设置 `socks5://127.0.0.1:1080` 或 `socks5h://user:pass@proxy:1080`，仅将发往 Grafana 的流量经代理转发，不污染全局 `HTTP_PROXY`/`HTTPS_PROXY` 环境变量，也不影响同一主机上的其他 MCP 服务。代理配置错误会在启动时直接报错，运行时建连失败采用 **Fail-Closed** 策略，绝不会静默回退直连。

---

# 四、典型实战场景与使用示例

配置完成后，大模型会自动根据用户意图编排多个工具。下面展示三个高频工程场景的实际用法与底层调用链路。

## 场景一：渐进式排查仪表盘与提取查询语句

假设你需要接手一个不熟悉的支付服务监控大盘，想快速弄清里面有哪些核心告警指标与 PromQL，又不想把几千行 Dashboard JSON 全塞进对话：

> **提问示例**：「帮我找一下名称包含 `Payment API` 的仪表盘，先看下概览，再把 P99 延迟面板的 PromQL 语句和对应数据源 UID 提取出来，最后生成一个最近 1 小时时间范围的 Grafana 跳转链接。」

AI 客户端在底层会按最优上下文路径自动执行 4 步工具调用：

1. 调用 `search_dashboards(query="Payment API")` → 获取目标仪表盘的 `uid` 与所属文件夹。
2. 调用 `get_dashboard_summary(uid="<uid>")` → 获取面板总数、各面板标题、类型与模板变量定义（Token 消耗仅为全量 JSON 的零头）。
3. 调用 `get_dashboard_panel_queries(uid="<uid>", variables={"env": "prod"}, start="now-1h", end="now")` → 提取目标面板已替换变量后的 PromQL 及 Prometheus 数据源 UID（若只需某个面板的阈值配置，也可调用 `get_dashboard_property(uid="<uid>", jsonPath="$.panels[2].fieldConfig")`）。
4. 调用 `generate_deeplink(resourceType="dashboard", dashboardUid="<uid>", panelId=2, timeRange={"from": "now-1h", "to": "now"})` → 返回可直接发在故障群里的一键直达链接。

## 场景二：Metrics + Logs + Traces 根因联动定位

当告警触发「订单服务 5xx 飙升」时，可以在 IDE 里直接发起跨数据源根因排查，将指标异常、错误日志与慢链路串联起来（相关底层监控原理可参考站内文章 [Prometheus 实战]({% post_url 2023-1-30-prometheus-in-action %}) 与 [OpenTelemetry 实战]({% post_url 2024-08-05-opentelemetry-in-action %})）：

> **提问示例**：「订单服务 `order-service` 最近 30 分钟的 HTTP 5xx 错误率在哪个接口突然上升？结合 Loki 错误日志和 Tempo 里的异常链路，定位报错根因。」

服务端依次承接模型的四段式下钻：

1. **指标定界（Prometheus）**：先用 `list_datasources` 确认 Prometheus、Loki、Tempo 的数据源 UID，再用 `query_prometheus` 按 `route` 维度聚合 `sum by (route) (rate(http_requests_total{service="order-service", status=~"5.."}[5m]))`，锁定故障起始时间窗与受损接口 `/api/v1/checkout`。
2. **日志归类（Loki）**：先通过 `query_loki_stats` 评估日志流规模，再结合 `query_loki_patterns` 或精确过滤的 `query_loki_logs`（例如 `{service="order-service", level="error"} |= "/api/v1/checkout"`）快速提炼高频异常堆栈和 `trace_id`。
3. **链路下钻（Tempo）**：调用 `query_tempo_exceptions` 聚合错误 Span 的异常消息，或拿着日志里的 `trace_id` 调用 `get_tempo_trace`（甚至用 `diff_tempo_traces` 将异常请求与正常请求做对比），定位到下游库存服务连接池耗尽的具体 Span。
4. **告警与协同（Alerting / OnCall / Annotations）**：需要通知值班人员时，可调用 `get_current_oncall_users` 查出当前值班人，或通过 `create_annotation` 在仪表盘时间轴打上故障发生与回滚标记。

## 场景三：团队共享的生产级 Streamable HTTP 部署

在团队内部统一部署一台受保护的共享 `mcp-grafana` 服务时，建议将工具策略收敛到独立的 YAML 配置文件，并组合使用 **TLS、调用方鉴权、独立健康检查端口、审计日志与查询护栏**。

第一步，编写最小权限工具策略文件 `mcp-policy.yaml`{: .filepath}：

```yaml
tools:
  # 仅启用团队排障真正需要的分类，减少 Token 消耗与攻击面
  categories:
    - search
    - datasource
    - dashboard
    - prometheus
    - loki
    - tempo
    - alerting
    - navigation
    - user
  # 全局只读模式，禁止所有写操作与原生 SQL 执行
  mode: read-only
  # 允许受控的数据源查询
  query: true
  # 例外放行：仅允许 generate_deeplink 保持短链接功能（POST）
  allow:
    - generate_deeplink
  # 显式剔除可能一次性拉取超大 JSON 的工具
  deny:
    - get_dashboard_by_uid
```
{: file="mcp-policy.yaml" }

第二步，使用 HTTPS、调用方认证、审计日志与护栏参数启动服务：

```bash
export GRAFANA_URL="https://grafana.internal.example.com"
export GRAFANA_SERVICE_ACCOUNT_TOKEN_FILE="/var/run/secrets/grafana/token"
export MCP_GRAFANA_SERVER_TOKEN="mcp-prod-token-v1,mcp-prod-token-v2"

mcp-grafana \
  -t streamable-http \
  --address 0.0.0.0:8443 \
  --server.tls-cert-file /etc/certs/tls.crt \
  --server.tls-key-file /etc/certs/tls.key \
  --allowed-hosts "mcp-grafana.internal.example.com:8443" \
  --config /etc/mcp-grafana/mcp-policy.yaml \
  --filter-tools-by-permissions \
  --log-tool-calls \
  --slow-request-threshold 1s \
  --loki-guardrail-mode enforce \
  --loki-guardrail-max-range 12h \
  --loki-guardrail-max-bytes 53687091200 \
  --prometheus-guardrail-mode enforce \
  --prometheus-guardrail-max-range 72h \
  --prometheus-guardrail-max-points 5000 \
  --metrics --metrics-address :9090 \
  --healthz-address :8080
```

上述配置中，`MCP_GRAFANA_SERVER_TOKEN` 支持逗号分隔的**多令牌无缝轮换**（请求匹配任一令牌即通过，采用 SHA-256 哈希与常量时间比较，验证后立即从请求头剥离以防泄露给 Grafana）。同时，将 `/metrics` 和 `/healthz` 放在独立的 `:9090` 与 `:8080` 侧边监听端口上，使其绕过主端口严格的 `Host`/`Origin` 校验，方便 Kubernetes 探针与 Prometheus 抓取器直接访问。

---

# 五、生产环境安全治理与成本护栏（最佳实践）

当 AI Agent 拥有直接查询生产监控与日志的能力后，最大的风险不再是「连不上」，而是**越权修改、敏感租户数据泄露**，以及大模型随手写出一句无过滤的 `{job=~".+"}` 把 Loki 或 Prometheus 查崩。`mcp-grafana` 为此构建了四层纵深防御机制。

![工具可见性与安全护栏四层决策流](/assets/images/202612/grafana-mcp-tool-policy-flow.png){: width="880" }
*图：mcp-grafana 从启动期策略加载、写与查询门禁、按调用方 RBAC 动态过滤到运行时护栏与强制标签改写的四层决策流程。*

## 5.1 写门禁、查询门禁与 YAML 策略优先级

第一、二层防线发生在服务启动注册工具时，直接决定哪些工具存在：

1. **只读模式（`--disable-write` / YAML `mode: read-only`）**：
   - 移除所有写工具（`update_dashboard`、`create_folder`、`alerting_rules_write`、`alerting_silences_write`、`create_incident`、`create_annotation`、`create_snapshot` 等），且让 `generate_deeplink` 忽略 `shorten=true`。
   - **重要细节**：`--disable-write` **同时会移除 `query_sql` 和 `query_influxdb`**！因为这两类工具直接透传原始查询语句给数据库，一旦数据源账号有写权限，模型就能执行 `DROP TABLE` 或 `DELETE`。只有确认底层数据库账号严格只读时，才应追加 `--enable-query` 重新放行它们。
   - 若只想在只读模式下单独放开某一个可控的写工具（例如只允许生成短链或只允许管理告警规则），可用 `--enable-write-tools=generate_deeplink,alerting_rules_write`（或 YAML 的 `allow` 字段）精准放行。
2. **禁查询模式（`--disable-query` / YAML `query: false`）**：
   - 移除所有向数据源发查询的工具（`query_prometheus`、`query_loki_logs`、`query_sql`、`run_panel_query`、`render_grafana_app` 等），仅保留仪表盘、数据源列表、指标名/标签名和表结构等**元数据发现能力**（`query_loki_stats` 与 `analyze_loki_labels` 仅读索引统计不返回日志内容，因此会保留）。
   - `--disable-query` 拥有**最高优先级**，即使同时传入 `--enable-query` 或 YAML `allow`，也无法把查询工具带回来。
3. **YAML 与命令行参数叠加规则**：
   - 显式传入的 `--enabled-tools`、`--disable-<category>`、`--disable-write`、`--disable-query` 会直接覆盖 `--config` 文件中的对应项；
   - `--enable-write-tools` 与 `--enable-query` 例外，它们会**追加**到 YAML 的 `allow` 列表，并将对应工具从 `deny` 中移除。YAML 文件采用严格校验，存在未知字段、未知工具名，或同一工具同时出现在 `allow` 与 `deny` 中时，服务端会直接拒绝启动。

## 5.2 Per-User 独立身份与动态 RBAC 过滤

在多人共用同一个远程 `mcp-grafana` 实例时，切忌让所有研发共用一把高权限 `Admin`/`Editor` 令牌：

- **强制每请求独立凭据（`--require-user-credentials`，仅限 `streamable-http`）**：开启后，服务端启动时若检测到环境变量配置了共享的 Service Account Token、Basic Auth、`GRAFANA_EXTRA_HEADERS` 里的认证头或客户端 mTLS 证书，会**直接拒绝启动**。每次入站请求都必须自带调用方自己的 `X-Grafana-Service-Account-Token`、Basic Auth，或白名单转发的 `Authorization` / `Cookie` / `--user-identity-headers`（如 Grafana Auth Proxy 的 `X-WEBAUTH-USER`），否则直接返回 `401`。
- **按权限精简工具列表（`--filter-tools-by-permissions`）**：根据调用方在当前组织持有的 RBAC 动作动态隐藏无权使用的工具，既减少无关工具对上下文窗口的占用，也避免模型反复尝试调用必然报错的接口。需要注意的是，**只要调用方持有某工具声明的任意一个动作，该工具就会保留在列表中**（例如 `create_folder` 同时声明了 `folders:read`，因此 Viewer 仍能看到它），所以该参数不能替代 `--disable-write`，且最终安全边界始终由 Grafana 服务端 RBAC 强制执行；开启 `--dynamic-multi-org` 时该过滤会自动跳过。
- **结构化工具审计日志（`--log-tool-calls`）**：为每次工具调用（含失败调用）输出一条结构化 `INFO` 日志，记录工具名、调用方身份（通过 `/api/user` 解析并按凭据缓存 5 分钟，含 `grafana_user`、`user_id`、`grafana_uid`、`org_id`）、耗时、结果状态及 `datasource_uid`，且**绝不记录工具参数与凭据明文**，满足企业安全审计要求：

```text
level=INFO msg="Tool call" tool=query_prometheus grafana_user=jane user_id=42 org_id=1 result=ok identity_status=200 identity_cached=false duration=84ms datasource_uid=prom-main
```

## 5.3 查询成本护栏（Loki & Prometheus Guardrails）

大模型生成 LogQL 和 PromQL 时，常犯两类致命错误：一是不带筛选标签直接扫描全量日志流，二是拉取长达 30 天的细粒度范围查询。`mcp-grafana` 内置了两套低开销前置护栏，均支持 `off`、`shadow`（仅打日志与指标，不拦截）、`enforce`（拦截并返回可执行的改写建议）三种模式。

### 1. Loki 成本护栏（`lokiguard`）

Loki 服务端并不会对没有行过滤器的纯流查询强制执行 `max_query_bytes_read`，因此一句 `{job=~".+"}` 扫 7 天就能穿透后端防线扫描数 TB 数据。`--loki-guardrail-mode` 按成本由低到高依次执行三道检查，前一道不通过即短路返回，省去多余网络开销：

1. **选择性流选择器校验**：强制要求每个流选择器至少包含一个能缩小流集合的正向匹配器，直接拦截 `{}`、`{job=~".+"}` 或纯负向匹配器。
2. **有效时间窗口校验（默认 `--loki-guardrail-max-range=24h`）**：同时计入查询时间窗与表达式中最长的范围向量（例如 `[30d]`）。
3. **字节预算预估（默认 `--loki-guardrail-max-bytes=107374182400`，即 100 GiB）**：在真正拉取日志前，调用 Loki 轻量的 `/loki/api/v1/index/stats` 估算每个独立选择器的扫描字节数并求和。若无法解析或预估失败，默认行为由 `--loki-guardrail-on-estimate-failure` 控制（交互场景可保持默认 `allow`，无人值守 Agent 建议设为 `block`）。

### 2. Prometheus 查询护栏

`--prometheus-guardrail-mode` 覆盖 `query_prometheus`、`query_prometheus_histogram` 以及 `run_panel_query` 中的 Prometheus 面板，包含四项独立防线：

- **有效范围上限（默认 `--prometheus-guardrail-max-range=192h`）**：有效范围等于查询本身时间窗加上嵌套子查询与范围向量之和（例如 `max_over_time(rate(x[5m])[30d:1m])` 会被准确计算为 `30d5m`）。
- **单序列采样点数上限（默认 `--prometheus-guardrail-max-points=11000`）**：与 Prometheus 自身单序列限制对齐，按下列公式预检，超限时会在错误提示中直接给出可满足上限的最小 `stepSeconds` 供模型重试：

$$
\left\lfloor \frac{\text{range}}{\text{step}} \right\rfloor + 1 \le 11000
$$

- **选择性标签策略（`--prometheus-guardrail-require-selective-labels`）**：开启后要求每个向量选择器除指标名外必须包含至少一个非空正向标签匹配器。
- **高基数指标保护（`--prometheus-guardrail-max-metric-cardinality`）**：开启后定期拉取 TSDB Top-N 基数快照（缓存 TTL 默认 10 分钟），当查询命中超过序列数阈值的高基数指标时，强制要求在指定作用域标签（默认 `job,instance,namespace,pod,service,cluster`）上提供精确等值匹配。

> **灰度上线建议（`shadow` → `enforce`）**：首次在生产环境开启护栏时，建议先设 `shadow` 模式运行一周，并搭配 `--metrics` 观察四个分区计数器——`mcp_loki_guardrail_{admitted,would_block,blocked,fail_open}_total` 以及对应的 `mcp_prometheus_guardrail_*_total`。待确认真实业务查询不会误杀、调优完 `max-range` 与 `max-bytes` 后，再切换至 `enforce`。
{: .prompt-tip }

## 5.4 强制标签隔离（Query Enforcement）

开源版 Prometheus 和 Loki 本身通常不具备按数据源或按用户的细粒度标签级访问控制。如果同一个集群里混存了多个环境或敏感租户数据，`--prometheus-enforced-matchers` 与 `--loki-enforced-matchers` 可以在 MCP 服务端完成**不可绕过的租户隔离**：

```bash
# 白名单模式：只允许读取 prod 与 staging 环境的数据
mcp-grafana \
  --prometheus-enforced-matchers 'environment=~"prod|staging"' \
  --loki-enforced-matchers 'environment=~"prod|staging"' \
  --disable-api --disable-rendering --disable-assistant --disable-dbo11y --disable-snapshot

# 排除模式：永远禁止读取 vault 与 payments 命名空间
mcp-grafana \
  --prometheus-enforced-matchers 'namespace!~"vault|payments"' \
  --loki-enforced-matchers 'namespace!~"vault|payments"' \
  --disable-api --disable-rendering --disable-assistant --disable-dbo11y --disable-snapshot
```

该机制在启动时预解析匹配器（语法有误则拒绝启动），并在运行时将匹配器 `AND` 注入每一个向量/流选择器中。它遵循严格的 **Fail-Closed** 原则：凡是无法安全解析的表达式一律拒绝，绝不放行未改写的查询；在 Loki 强制模式下，无法改写 LogsQL 的 VictoriaLogs 数据源也会被直接拒绝；在 Prometheus 强制模式下，无法按标签过滤的 `list_prometheus_metric_metadata` 会被禁用。

> **高危安全红线：启用强制标签时必须同步关闭所有旁路工具！**
> 强制匹配器只拦截原生 Prometheus/Loki 查询工具，若未禁用以下旁路，调用方仍可直接读取未受限的数据：
> - `--disable-api`：`grafana_api_request` 可直接请求数据源代理接口（完全绕过）；
> - `--disable-rendering`：`get_panel_image` 在 Grafana 服务端渲染整张面板截图，`render_grafana_app` 的 `query_datasource` 数据源也会直接下发未改写查询；
> - `--disable-assistant`：`ask_assistant` 会由 Grafana Assistant 在服务端跨全量流读取数据；
> - `--disable-dbo11y`：Database Observability 工具经由自有 API 在服务端读取 Loki 日志；
> - `--disable-snapshot`：已保存的仪表盘快照中可能内嵌未受标签限制的历史面板数据。
{: .prompt-danger }

## 5.5 MCP 服务自身的可观测性

`mcp-grafana` 原生遵循 [OpenTelemetry GenAI / MCP 语义规范](https://opentelemetry.io/docs/specs/semconv/gen-ai/mcp/)，可将自身运行状态反哺回 Grafana 监控体系：

- **Prometheus 指标（`--metrics`）**：仅适用于 `sse` 与 `streamable-http` 模式，暴露 `mcp_server_operation_duration_seconds`（带 `mcp_method_name`、`gen_ai_tool_name`、`error_type` 标签）、`http_server_request_duration_seconds` 以及护栏决策计数器。
- **慢请求日志（`--slow-request-threshold`）**：**不依赖 `--metrics` 且全传输模式通用（含 `stdio`）**，例如 `--slow-request-threshold 500ms` 可精准抓出拖慢 Agent 响应的慢工具调用，而无需开启会产生海量噪音的 `--debug`。
- **OTLP 链路追踪与日志**：配置 `OTEL_EXPORTER_OTLP_ENDPOINT`（或拆分为 `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` / `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`）即可同时导出 Trace 与携带 `trace_id`/`span_id` 的结构化日志（`stdio` 模式也支持日志集中上报）。注意：**当前仅支持 OTLP/gRPC 传输（默认端口 `4317`）**，设置 `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf` 不会生效；若后端仅接收 Trace 不支持 `LogsService`，需设置 `OTEL_LOGS_EXPORTER=none` 避免上报报错。

## 5.6 仪表盘安全修改、备份与恢复规范

在允许 AI 助手调用 `update_dashboard` 修改线上仪表盘的团队中，必须建立严格的变更纪律：**只读查询成功或工具列表里出现写工具，并不代表写权限已验证；用户仅询问能力或排查问题也不构成修改授权。** 对任何已有仪表盘执行写入前，务必先完成可恢复的本地全量备份，备份失败或内容不完整时必须立即停止写入。

### 已有仪表盘的五步安全修改闭环

1. **全量取数，拒绝以摘要代备份**：先确认 Grafana 实例地址、所属组织、目标 Dashboard UID 和本次修改范围，通过完整仪表盘读取工具获取最新 JSON 与元信息，完整保留全部面板、查询、模板变量、布局、时间设置以及 UID、版本号和文件夹信息。仪表盘摘要、JSONPath 局部字段和截图**不能**作为备份。
2. **落盘独立受控目录并记录清单**：在执行机器的独立备份目录（例如加入 `.gitignore` 的 `.grafana-backups/<UTC时间戳>-<随机后缀>/<dashboard-uid>/`）下保存原始完整结果为 `before.json`，同时写入 `manifest.json` 记录实例地址、组织、UID、版本号、文件夹 UID、UTC 备份时间、变更目的及 `before.json` 的 `SHA-256` 校验和。目录权限设为 `700`、文件权限设为 `600`，**严禁写入令牌或认证请求头**，也不覆盖历史备份；需要跨机器留存时另存至受控持久存储。
3. **读回验证，勿用响应缓存顶替备份**：重新从磁盘读取 `before.json`，验证 JSON 可解析、目标 UID 与版本号一致且 `SHA-256` 校验通过。若通过响应代理落盘了大结果，必须将完整内容复制到独立备份目录后再校验——`.mcp-cache/` 存在清理周期，**绝不能充当恢复备份**。
4. **最小改动与乐观锁并发保护**：基于备份生成最小差异变更，保持无关面板与原有 schema 不变。写入前再次核对线上版本号；若已被他人修改，必须重新备份最新版本再重放变更。利用工具和 API 提供的版本冲突保护机制，遇到冲突即停止并重读，**禁止通过强制覆盖绕过版本冲突**（局部 Patch 本身不等于具备并发保护）。
5. **写后复核与超时幂等检查**：保存成功后重新读取仪表盘，核对目标字段与未涉及的配置，记录返回的新版本号与 URL。若写入请求超时或断连，**必须先读取线上实际状态再决定下一步动作**，避免盲目重试引发重复创建或误覆盖。

### 恢复与新建仪表盘要点

- **恢复前先防二次覆盖**：执行恢复前同样需要先读取并保存当前线上配置，对比本次写入后是否有同事做了后续改动；出现并发修改或恢复范围不明确时，先与相关人员确认再执行。提交恢复请求时，应从 `before.json` 提取纯 Dashboard 配置并按当前最新版本号与保存参数提交，**不能直接把包含读取元信息的完整响应包原样回传，也不能用旧版本号强行覆盖**；恢复完成后再次读取核对新版本。
- **新建与复制防 UID 碰撞**：新建仪表盘前先保存待创建 JSON、目标文件夹和拟用 UID，并核实不存在同 UID 资源；复制已有仪表盘时先备份源配置，并使用新 UID 创建，避免覆盖源仪表盘。

> **明确备份覆盖范围**：上述流程仅备份本次涉及的 **Dashboard JSON 配置**，**不包含**底层监控时序数据、数据源密钥、告警规则、RBAC 权限或整个 Grafana 数据库。若变更涉及这些独立资源，必须分别确认各自的导出与恢复方案。
{: .prompt-warning }

---

# 六、分层排查验收与常见问题

## 6.1 四层递进式排查与验收方法

新接入环境、更换开发机或轮换令牌时，切忌把「客户端能看到配置」或「浏览器能打开网页」直接等同于端到端可用。推荐按以下四层从底向上逐级验收与定位故障：

| 层次 | 验证方式 | 能证明什么与常见误判 |
| --- | --- | --- |
| **1. 网络连通层** | 在**运行 `mcp-grafana` 的实际机器**上验证 DNS 解析与有限超时的 HTTP 请求 | 仅证明地址可达；返回 `302` 跳转至登录页不代表认证成功；本机浏览器可达不能替代远端开发机验证 |
| **2. MCP 协议启动层** | 检查客户端配置发现（如 `codex mcp list`），并在新会话中确认 `initialize` 与 `tools/list` 成功 | 仅证明二进制、配置路径和 MCP 协议可用；使用占位令牌跑通此层**不算**认证通过 |
| **3. 身份与仪表盘权限层** | 使用真实令牌执行 `user_info`（或只读 `GET /api/org`）及 `search_dashboards` | 验证令牌身份、所属组织与可见仪表盘；返回空列表不证明对目标仪表盘有权限；缺少令牌时应停在认证前，**切勿要求用户在对话中粘贴明文令牌** |
| **4. 数据源与写权限层** | 对目标面板对应的数据源执行一次有界查询（如短时间窗 PromQL） | 确认该数据源与查询实际可用；仪表盘读取成功**不等于**页面渲染、所有面板数据或写权限已验证 |

## 6.2 高频问题排查清单

1. **报错 `getDataSourceByUidBadRequest {"message":"id is invalid"}`**
   - **根因**：目标 Grafana 版本低于 `9.0`，不支持 `/datasources/uid/{uid}` 接口。
   - **处理**：升级 Grafana 至 `9.0` 及以上版本。
2. **启动报错 `flag provided but not defined`（如照搬旧配置中的 `--disable-sift`）**
   - **根因**：不同版本的 `mcp-grafana` 会随产品演进调整 CLI 标志，沿用历史工程的旧参数会导致进程启动即退出。
   - **处理**：运行 `mcp-grafana --help` 核对当前固定版本的有效参数，移除已废弃标志。
3. **已在终端 `export` 令牌，但 IDE 或 Remote SSH 会话仍提示缺少凭据**
   - **根因**：在另一终端执行 `export` 不会刷新已经运行的 GUI 客户端或远端扩展宿主进程的环境变量。
   - **处理**：本机桌面端需完全退出后从已设置变量的终端启动；Remote SSH 场景需在远端配置环境变量并重启远端客户端/扩展进程，可先在远端终端运行 CLI（如 `codex` 或 `claude`）独立验证。
4. **Docker 在 IDE 里无法通过 `stdio` 握手成功**
   - **根因**：官方 Docker 镜像默认入口为 `sse` 模式，或者 `docker run` 漏了 `-i`（未保持标准输入打开）。
   - **处理**：确保参数包含 `docker run --rm -i ... grafana/mcp-grafana -t stdio`，并在容器访问宿主机本地 Grafana 时将 `localhost` 替换为 `host.docker.internal`。
5. **非回环监听触发 `error` 级安全告警**
   - **根因**：在 `sse` 或 `streamable-http` 模式下监听 `0.0.0.0` 等非回环地址却未设置 `--server-auth-token` / `MCP_GRAFANA_SERVER_TOKEN` 时，服务端会强行打印无法被 `--log-level` 屏蔽的安全错误（并计划在后续大版本中改为直接禁止启动）。
   - **处理**：任何对外或容器内非回环监听都应配置 `MCP_GRAFANA_SERVER_TOKEN` 并启用 TLS（或前置 TLS 终结网关）。若代理已占用 `Authorization` 头传递用户凭据，可用 `--server-auth-header X-MCP-Auth` 将调用方令牌移到自定义头。
6. **Kubernetes `httpGet` 探针或 Prometheus 抓取 `/metrics` 返回 `403`**
   - **根因**：主监听端口默认启用了严格的 `Host` 与 `Origin` 校验（防浏览器 DNS Rebinding 攻击），默认仅放行回环地址变体，且拒绝任何带 `Origin` 头的请求。
   - **处理**：不要轻易把 `--allowed-hosts` 设为 `*`（除非前面有可信反向代理严格校验 `Host`）。推荐做法是用 `--healthz-address :8080` 和 `--metrics-address :9090` 开启独立侧边端口（侧边端口不启用 Host/Origin 校验），且这两个路径始终位于根路径，不受 `--base-path` 前缀影响。
7. **开启 `X-Grafana-URL` 动态覆盖时的 SSRF 风险**
   - **根因**：`--allow-grafana-url-override` 允许调用方在请求头中指定目标 Grafana URL。若不配置 `--allowed-grafana-urls` 精确白名单，攻击者只需伪造一个假 Token 就能诱导服务端访问内网任意 HTTP 服务或云主机元数据接口（`169.254.169.254`）。
   - **处理**：**必须同时配置 `--allowed-grafana-urls` 精确基础 URL 列表**（不支持通配符），并部署在可信认证代理之后，由代理统一校验目标权限并覆盖写入匹配的 `X-Grafana-URL` 与 `X-Grafana-Service-Account-Token`。此时服务端会自动隔离环境变量凭据、强制开启 TLS 校验（忽略 `--tls-skip-verify`）并拦截跨源重定向。
8. **在 Claude Desktop 的 Code 标签页中看不到图表刷新按钮**
   - **根因**：在 Claude Code 的 MCP 配置中注册的服务，在 Claude Desktop Code 标签页中未上报 `serverTools` 宿主能力，导致 MCP App 自动隐藏 Refresh 与时间选择器。
   - **处理**：将服务改配到 `claude_desktop_config.json`{: .filepath} 中即可恢复完整交互控件。
9. **匿名使用统计（Usage Stats）与隐私合规**
   - **说明**：可通过 `--usage-stats=disabled`、`GRAFANA_USAGE_STATS=disabled` 或通用的 `DO_NOT_TRACK=1` 环境变量关闭匿名遥测；使用 `--usage-stats=log` 可在不外发任何数据的前提下将上报内容打印到 stderr 供安全审计。

---

# 七、参考资源

## 官方文档与仓库

- [Grafana MCP Server GitHub 仓库（grafana/mcp-grafana）](https://github.com/grafana/mcp-grafana)
- [Grafana MCP Server 官方文档（Introduction / Set up / Configure / Guides）](https://grafana.com/docs/grafana/latest/developer-resources/mcp/)
- [Grafana Service Accounts 与 RBAC 权限管理文档](https://grafana.com/docs/grafana/latest/administration/roles-and-permissions/access-control/)
- [Model Context Protocol 官方规范](https://modelcontextprotocol.io/)
- [Codex CLI MCP 配置文档](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
- [OpenTelemetry GenAI / MCP 语义规范](https://opentelemetry.io/docs/specs/semconv/gen-ai/mcp/)
- [Grafana Community Helm Chart — grafana-mcp](https://github.com/grafana-community/helm-charts/tree/main/charts/grafana-mcp)

## 站内延伸阅读

- [Grafana in Action]({% post_url 2022-08-19-grafana-in-action %})
- [MCP in Action]({% post_url 2025-04-13-mcp-in-action %})
- [Prometheus 实战]({% post_url 2023-1-30-prometheus-in-action %})
- [OpenTelemetry 实战]({% post_url 2024-08-05-opentelemetry-in-action %})
- [Go singleflight 原理与用法]({% post_url 2026-05-08-singleflight-intro-and-usage %})
