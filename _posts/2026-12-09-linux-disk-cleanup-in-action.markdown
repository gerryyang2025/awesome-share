---
layout: post
title:  "Linux 磁盘空间安全清理实战：模块化运维工具设计与实现"
date:   2026-12-09 12:18:30 +0800
last_modified_at: 2026-12-09 14:48:54 +0800
description: "全面介绍独立模块化 Linux 磁盘清理工具 disk_clean.sh 的六大清理模块（系统盘 /、Go 工具链缓存与 Docker 资源）、预设策略、逐项确认与静默交互机制、安全白名单护栏、典型使用示例、最佳实践及完整源码实现。"
categories: Linux
tags:
  - Linux
  - Bash
  - Cursor
  - Docker
  - 运维
---

* Do not remove this line (it will not be displayed)
{:toc}

在日常使用 Linux 开发机、编译机或 Remote-SSH 远端服务器时，磁盘告警往往同时来自两个方向：一方面，容量相对有限的系统盘（根分区 `/`）会因为 `/tmp`{: .filepath} 临时测试残留、迁盘前遗留在 `$HOME` 下的旧缓存、Cursor 升级堆积的 `~/.cursor-server`{: .filepath} 历史版本以及 systemd journal 与 `dnf` 缓存而不断告急；另一方面，哪怕已经将活跃构建环境迁到数据盘（如 `/data1`{: .filepath}），长期运行累积的 Go 活跃编译/模块缓存和本地 Docker 镜像与构建缓存，同样会在几周内吞掉数十甚至上百 GB 空间。

面对这类高频运维场景，直接运行 `rm -rf /tmp/*`、`go clean -modcache` 或 `docker system prune -a` 的误伤成本极高：正在执行的测试与编译任务会被打断，当前连接的 Cursor Remote-SSH 会话会瞬间掉线，正在使用的容器镜像可能被误清，而在定时任务中调用需要密码的 `sudo` 还会让脚本挂起。`disk_clean.sh` 是一个**独立、模块化**的整机磁盘清理工具，不依赖任何外部清理脚本，在单个 Bash CLI 中统一覆盖系统盘 `/`、Go 工具链缓存与 Docker 资源，并提供**无参数防误触**、**只读巡检面板**、**默认逐项确认（`[y/N/a/q]`）**以及**静默免确认（`-s`）**等安全交互机制。

> 如果你在排查磁盘满告警时发现 `df -h` 显示容量仍有富余，却依然报 `No space left on device`，问题往往出在 `inode` 耗尽而非块空间不足，可结合站内文章 [Linux inode 从元数据到硬链接]({% post_url 2026-03-23-linux-inode %}) 一起定位。
{: .prompt-info }

---

# 一、设计架构与核心原理

`disk_clean.sh` 按照「**安全基线与按需强清理分离、先采集状态再分流执行**」的原则组织架构：把不会影响活跃开发环境的四类系统盘清理收拢在 `--safe` 预设中，把会触发重新编译或重新拉取镜像的 `--go` 与 `--docker` 作为显式按需模块（或在 `-a/--all` 中仅启用温和默认模式），并在所有破坏性步骤前统一接入逐项确认或静默执行引擎。

![Linux 整机磁盘清理六大模块与执行架构](/assets/images/202612/linux-disk-cleanup-modules.png){: width="960" }
*图：`--safe` 四类系统盘安全模块与 `--go`、`--docker` 两类按需模块统一汇入编排与状态采集核心，再分流至只读巡检面板或逐项确认执行引擎。*

## 1.1 六大功能模块与两种预设

脚本将整机常见冗余空间拆解为六个可自由组合的模块，同时提供 `--safe` 和 `-a/--all` 两个高层预设，方便日常运维和定时任务一键调用：

| 模块 | 参数 | 清理范围与核心行为 | 归属预设 |
| :--- | :--- | :--- | :--- |
| **临时文件** | `--tmp` | 清理当前用户在 `/tmp`{: .filepath} 下修改时间超过 60 分钟的常见测试/构建临时文件（`namesvr-*`、`namesvr_test_logs`、`suite[0-9]*-*`、`jmesh-*`、`watch-*`、`go-build*`、`tmp.*`），以及 `/var/tmp/dnf-<user>-*`{: .filepath} | `--safe`、`-a` |
| **用户缓存** | `--cache` | 清理 `$HOME` 下可重建缓存（`~/.npm/_cacache`{: .filepath}、`~/.cache/{puppeteer,uv,pnpm,bazel,bazelisk,node-gyp}`{: .filepath}、`~/.codebuddy/logs`{: .filepath}），以及未在 `go env` 中生效的旧 Go/lint 缓存（`~/.cache/go-build`{: .filepath}、`~/go/pkg/mod`{: .filepath}、`~/.cache/golangci-lint`{: .filepath}、`~/.cache/optools/{go-build,go-mod,golangci-lint}`{: .filepath}） | `--safe`、`-a` |
| **Cursor 残留** | `--cursor` | 清理未运行的旧版 `~/.cursor-server/cli/servers/Stable-*`{: .filepath}、非运行且非最新的 `bin/linux-x64/*`{: .filepath}、扩展安装包缓存 `data/CachedExtensionVSIXs/*`{: .filepath} 及 7 天前的 `data/logs/*`{: .filepath} | `--safe`、`-a` |
| **系统日志与包缓存** | `--system` | 压缩 systemd journal 日志（默认保留 `200M`，可用 `--journal-size` 调整）并执行 `dnf clean all` | `--safe`、`-a` |
| **Go 活跃缓存** | `--go[=MODE]` | 清理当前 `go env` 指向的活跃 Go 缓存，支持 4 种模式：`build`（默认，`go clean -cache` + `-testcache`）、`test`（`-testcache`）、`mod`（`-modcache`）、`all`（`mod` + `build` + `test`） | `-a`（默认 `build`） |
| **Docker 资源** | `--docker[=MODE]` | 清理本地 Docker 资源，支持 4 种模式：`dangling`（默认，悬空 `<none>` 镜像 + 未使用构建缓存）、`unused`（全部未使用镜像 + 构建缓存）、`all`（强删全部容器与全部镜像）、`system`（`docker system prune -a --volumes -f`） | `-a`（默认 `dangling`） |

`--go` 与 `--docker` 均同时支持等号写法（如 `--go=all`、`--docker=unused`）和空格写法（如 `--go all`、`--docker unused`），省略模式值时分别采用温和的默认值 `build` 与 `dangling`。如果传入了无效模式，脚本会在参数解析阶段立即通过 `validate_go_mode` / `validate_docker_mode` 报错并以退出码 `1` 终止，不会进入清理阶段。

### `--go` 四种清理模式对比

| 模式 | 底层执行命令 | 空间释放幅度与副作用说明 |
| :--- | :--- | :--- |
| `build`（默认） | `go clean -cache` + `go clean -testcache` | 释放构建对象缓存与测试结果缓存，不删除已下载依赖模块，下次构建仅需重新编译 |
| `test` | `go clean -testcache` | 仅清除测试缓存，几乎不影响常规构建速度 |
| `mod` | `go clean -modcache` | 清空 `GOMODCACHE`，可释放数 GB 空间，但下次构建需要重新从代理/仓库下载依赖 |
| `all` | `-modcache` → `-cache` → `-testcache` | 彻底重置全部活跃 Go 缓存，适合磁盘紧张或排查依赖污染时使用 |

### `--docker` 四种清理模式对比

关于 Docker 镜像层、悬空镜像与卷管理机制，可结合站内 [Docker in Action]({% post_url 2019-02-22-docker-in-action %}) 对照理解：

| 模式 | 底层执行命令 | 影响范围与风险级别 |
| :--- | :--- | :--- |
| `dangling`（默认） | `docker image prune -f` + `docker builder prune -f` | **温和**：仅删除无标签 `<none>` 悬空镜像与未使用的构建缓存，不影响有标签镜像与容器 |
| `unused` | `docker image prune -a -f` + `docker builder prune -f` | **中等**：删除所有未被任何容器引用的镜像及构建缓存，下次启动未运行镜像需重新拉取 |
| `all` | `docker rm -f $(docker ps -aq)` + `docker rmi -f $(docker images -aq)` | **高危**：强制停止并删除本地**全部容器**（含运行中容器）及**全部镜像**，拆分为两步分别确认 |
| `system` | `docker system prune -a --volumes -f` | **极高危**：一并清理已停止容器、未使用网络、所有未使用镜像、构建缓存以及**未挂载数据卷** |

## 1.2 安全白名单与运行时防护机制

`disk_clean.sh` 在每个模块中都内置了针对真实开发机环境的动态防护逻辑，确保清理边界清晰可控：

1. **活跃临时文件保护（`mod_tmp_inspect`）**：扫描 `/tmp`{: .filepath} 时严格限制 `-maxdepth 1 -mindepth 1`、`-user "${CURRENT_USER}"`（只删当前用户文件）与 `-mmin +60`（只删修改时间严格超过 60 分钟的历史文件），仅匹配业务白名单前缀，显式跳过 `/tmp/cursor-sandbox-cache`{: .filepath}，并用 `-print0` 搭配 `IFS= read -r -d ''` 安全处理含空格或特殊字符的路径。
2. **活跃 Go 缓存与核心工具保护（`mod_cache_inspect`）**：通过 `find_go_bin` 查找 `PATH` 中的 `go`（找不到时回退到 `/usr/local/go/bin/go`{: .filepath}），读取 `go env GOCACHE`、`go env GOMODCACHE` 以及环境变量 `GOLANGCI_LINT_CACHE`，再通过 `canon_path`（`readlink -f`）解析符号链接后与 `$HOME` 候选目录逐一比对。只要路径与当前活跃缓存一致就会跳过；同时候选清单固定排除 `~/go/bin`{: .filepath} 与 `~/.cache/optools/{.tools,node_modules,.venv}`{: .filepath}。只有显式指定 `--go` 时，脚本才会动用 `go clean` 清理活跃 Go 缓存，且清理前会经由 `check_write_permission` 校验目录写权限，无写权限时直接报错并打印当前用户与目录属主（兼容 GNU `stat -c '%U'` 与 BSD `stat -f '%Su'`）。
3. **运行中 Cursor Server 与最新版保护（`mod_cursor_inspect`）**：通过 `ps -u "${CURRENT_USER}" -o args=` 采集当前用户所有进程的完整命令行，用 `grep -Fq` 做字面量匹配过滤正在运行的 `cli/servers/Stable-*` 与 `bin/linux-x64/*`；同时通过 `ls -1dt` 找出 `bin/linux-x64/`{: .filepath} 下最近修改的一版始终保留，即使在无 IDE 连接时清理也不会影响下次重连速度。更多远程架构细节可参见 [Cursor in Action]({% post_url 2025-03-11-cursor-in-action %})。
4. **Docker 守护进程连通性检测（`docker_reachable`）**：在状态预览与清理前同时验证 `command -v docker` 与 `docker info >/dev/null 2>&1`，避免 Docker 未启动或当前用户无 socket 权限时产生杂乱报错。
5. **`sudo` 权限探测与优雅降级（`mod_system_clean`）**：非 `root` 执行 `--system` 时，脚本依次探测 `sudo` 是否存在及 `sudo -n true` 是否免密。在交互模式下需要密码时会提示用户输入；在 `-s/--silent` 无人值守模式下若 `sudo` 需要密码，则打印警告并优雅跳过 `--system`，避免阻塞其余模块清理或挂起定时任务。

## 1.3 底层工程细节：只读模块缓存、逐项门禁与退出码

从脚本实现层面看，还有几处关键的 Shell 工程设计值得关注（更多 Bash 习惯用法可参见 [Bash in Action]({% post_url 2019-09-02-bash-in-action %})）：

- **删除前自动补回写权限（`chmod -R u+w`）**：Go 工具链默认将模块缓存目录中的文件设为只读（`0444` / `0555`），直接执行 `rm -rf` 删除旧的 `~/go/pkg/mod`{: .filepath} 会触发大量 `Permission denied`。`safe_remove_path` 在删除前先执行 `chmod -R u+w "${target}" 2>/dev/null || true`，再执行 `rm -rf -- "${target}"`（用 `--` 防止以 `-` 开头的异常文件名被当成选项），并用 `[[ ! -e "${target}" && ! -L "${target}" ]]` 同时覆盖普通路径与悬空符号链接。
- **非交互输入防死锁（EOF 保护）**：在默认交互模式下，`confirm_action` 通过 `read -r -p ...` 等待用户输入；一旦脚本在管道或无 TTY 环境中被误以交互模式调用导致 `read` 返回非零（EOF），脚本不会无限循环或静默放行，而是立刻打印警告提示改用 `-s/--silent`，置位 `ABORT_REQUESTED=true` 并安全中止。
- **双分区空间观测（`/` 与 `/data1`）**：`show_disk_usage` 自动检测 `/data1`{: .filepath} 目录是否存在，存在时同时展示 `df -h / /data1`，不存在时回退为 `df -h /`，方便在「系统盘 + 数据盘」机型上一次看清清理前后的整机空间变化。
- **容错汇总与清晰退出码**：脚本顶部开启 `set -euo pipefail`，在模块级循环中则通过 `mod_*_clean || failed=1` 收集单点失败，确保某个模块出错或权限不足不会阻断其他模块；用户主动按 `q` 提前终止时返回 `0`，参数非法或存在模块失败时返回 `1`。

---

# 二、交互流程与使用方法

为了防止误操作，`disk_clean.sh` 在交互链路中设置了三道关口：**无参数自动退回帮助**、**`-n` 只读巡检面板**以及**默认逐项确认（`[y/N/a/q]`）**。

![Linux 整机磁盘清理预览、逐项确认与执行流程](/assets/images/202612/linux-disk-cleanup-flow.png){: width="880" }
*图：脚本先解析参数（无参数直接输出帮助退出）并采集模块状态与磁盘现状；随后经由 `-n` 只读分流与单步 `[y/N/a/q]` 确认循环执行清理，最后输出清理后 `df -h` 并汇总退出码。*

## 2.1 四级逐项确认与静默模式

只要未传入 `-s/--silent`（或 `-y/--yes`），脚本在执行**每一个具体删除路径或每一条清理命令之前**（包括 `journalctl`、`dnf`、每条 `go clean` 子命令、每条 `docker` 清理步骤），都会弹出如下交互提示：

```text
[CONFIRM] Delete user cache: /home/gerryyang/.npm/_cacache (3.4G)? [y/N/a(all)/q(quit)]
```

四种按键响应的语义如下：

| 输入 | 行为说明 |
| :--- | :--- |
| `y` / `Y` / `yes` | 确认执行当前这一项清理，完成后继续询问下一项 |
| `N` / 直接回车（默认） | 跳过当前这一项，继续询问下一项 |
| `a` / `A` / `all` | 放行当前项，并在本次运行剩余流程中切换为 `SILENT_MODE=true`，不再重复弹窗 |
| `q` / `Q` / `quit` | 立即终止后续所有模块，输出当前 `df -h` 磁盘占用后以退出码 `0` 结束 |

这种设计既避免了传统脚本「只问一次 `[y/N]` 就一口气删掉十几项」的粗粒度风险，又允许用户在核对过前几项无误后按 `a` 一键放行剩余操作。

## 2.2 安装与命令行选项速查

将文末脚本保存为 `/data/home/gerryyang/disk_clean.sh`{: .filepath}（或 `/usr/local/bin/disk_clean.sh`{: .filepath}）并赋予可执行权限：

```bash
chmod +x /data/home/gerryyang/disk_clean.sh
```

完整命令行参数速查如下：

| 类别 | 选项 | 说明 |
| :--- | :--- | :--- |
| **预设** | `--safe` | 启用安全系统盘四模块：`--tmp` + `--cache` + `--cursor` + `--system` |
| **预设** | `-a`, `--all` | 启用 `--safe` + 温和版 `--go=build` + 温和版 `--docker=dangling` |
| **模块** | `--tmp` | 清理 `/tmp`（>60 分钟）与 `/var/tmp/dnf-<user>-*` 临时文件 |
| **模块** | `--cache` | 清理 `$HOME` 可重建缓存及未在 `go env` 生效的旧 Go/lint 缓存 |
| **模块** | `--cursor` | 清理非运行旧版 `~/.cursor-server`、VSIX 缓存与 7 天前日志 |
| **模块** | `--system` | 压缩 systemd journal（默认 `<= 200M`）并执行 `dnf clean all` |
| **模块** | `--go[=MODE]` | 清理活跃 Go 缓存，模式可选 `build`（默认）\| `test` \| `mod` \| `all` |
| **模块** | `--docker[=MODE]` | 清理 Docker 资源，模式可选 `dangling`（默认）\| `unused` \| `all` \| `system` |
| **通用** | `--journal-size SIZE` | 指定 `--system` 压缩 journal 后的保留上限（默认 `200M`） |
| **通用** | `-n`, `--status`, `--dry-run` | 只读预览模式：仅展示 `/`、`/data1` 占用和各模块明细，不执行删除 |
| **通用** | `-s`, `--silent` | 静默模式：跳过所有逐项确认提示；`sudo` 需密码时自动跳过 `--system` |
| **通用** | `-y`, `--yes` | `-s` / `--silent` 的兼容别名 |
| **通用** | `-h`, `--help` | 输出完整帮助信息后退出（无参数运行时默认触发） |

---

# 三、典型使用示例

以下示例覆盖从初次查看、日常维护到定时巡检的完整高频用法。

## 3.1 无参数查看帮助与六大模块只读巡检

直接执行脚本不会触发任何删除操作，只会输出帮助说明；加上 `-n`（或 `--status` / `--dry-run`）则会以只读方式一次性汇总全部六大模块的可回收情况：

```bash
# 无参数运行：默认输出帮助说明并退出
/data/home/gerryyang/disk_clean.sh
/data/home/gerryyang/disk_clean.sh -h

# 只读预览 6 大模块当前可清理空间（不执行删除）
/data/home/gerryyang/disk_clean.sh -n
```

`-n` 的典型巡检输出如下：

```text
[INFO] Current user: gerryyang
[INFO] Filesystem usage:
  Filesystem      Size  Used Avail Use% Mounted on
  /dev/vda1        50G   41G  6.8G  86% /
  /dev/vdb1       500G  312G  163G  66% /data1
[INFO] Module status summary:
[INFO]   - [tmp] Stale user temp files (/tmp, /var/tmp): 2 item(s), total 1.3G
      820M	/tmp/go-build3819204412
      510M	/tmp/namesvr_test_logs
[INFO]   - [cache] Rebuildable user caches on root disk: 2 item(s), total 7.9G
      4.5G	/home/gerryyang/.cache/go-build
      3.4G	/home/gerryyang/.npm/_cacache
[INFO]   - [cursor] Old Cursor Server versions / VSIX / logs: 2 item(s), total 1.1G
      760M	/home/gerryyang/.cursor-server/cli/servers/Stable-8a1b2c3d4e5f
      340M	/home/gerryyang/.cursor-server/bin/linux-x64/9f8e7d6c5b4a
[INFO]   - [system] journal & dnf: Archived and active journals take up 1.6G in the file system.; /var/cache/dnf=540M (target journal <= 200M)
[INFO]   - [go] Active Go caches (mode=build):
      6.8G	GOCACHE=/data1/cache/go-build
      9.4G	GOMODCACHE=/data1/cache/go-mod
[INFO]   - [docker] Disk usage (mode=dangling):
      TYPE            TOTAL     ACTIVE    SIZE      RECLAIMABLE
      Images          18        4         14.2GB    9.8GB (69%)
      Containers      4         3         120MB     32MB (26%)
      Local Volumes   6         2         2.1GB     1.4GB (66%)
      Build Cache     42        0         8.6GB     8.6GB (100%)
```

如果只想预览某几个模块，也可以将 `-n` 与模块参数组合，例如 `./disk_clean.sh --go --docker -n`。

## 3.2 日常安全清理与整机温和清理

```bash
# 日常安全清理（tmp + cache + cursor + system），逐条确认
/data/home/gerryyang/disk_clean.sh --safe

# 日常安全清理，静默免确认（适合定期维护 / cron）
/data/home/gerryyang/disk_clean.sh --safe -s

# 全模块温和清理（safe + Go build 缓存 + Docker 悬空镜像与构建缓存），静默执行
/data/home/gerryyang/disk_clean.sh -a -s
```

## 3.3 按需单独或组合清理指定模块

```bash
# 仅交互式清理用户态临时文件、用户缓存和 Cursor 残留
/data/home/gerryyang/disk_clean.sh --tmp --cache --cursor

# 清理全部活跃 Go 缓存（按 mod -> build -> test 逐项确认）
/data/home/gerryyang/disk_clean.sh --go=all

# 静默清理所有未被容器引用的 Docker 镜像与构建缓存
/data/home/gerryyang/disk_clean.sh --docker=unused -s

# 仅压缩系统 journal 日志到 100M 并清理 dnf 缓存（静默执行）
/data/home/gerryyang/disk_clean.sh --system --journal-size 100M -s
```

## 3.4 跨用户执行与 Cron 定时巡检

管理员可通过 `sudo -u` 指定目标开发用户执行清理；接入 `crontab` 周期维护时，建议配合 `--safe -s` 并将输出重定向到日志文件，避免 cron 投递本地邮件导致 `/var/spool/postfix/maildrop`{: .filepath} 耗尽 `inode`：

```bash
# 以指定用户身份静默执行日常安全清理
sudo -u gerryyang /data/home/gerryyang/disk_clean.sh --safe -s
```

```cron
# 每周日凌晨 04:00 自动执行静默安全清理
0 4 * * 0 /data/home/gerryyang/disk_clean.sh --safe -s >> /tmp/disk_clean.log 2>&1
```

---

# 四、最佳实践与定制建议

1. **养成「`-n` 先摸底 → 选预设或模块 → 清理」的节奏**：磁盘告警时先执行 `disk_clean.sh -n`，一眼区分空间到底卡在系统盘 `/` 还是数据盘 `/data1`{: .filepath}、主要来自旧缓存还是 Go/Docker，再精准选择 `--safe`、`--go=build` 或 `--docker=unused`，避免盲目清空模块缓存导致重建耗时。
2. **定时任务优先使用 `--safe -s` 或 `-a -s`，避免把破坏性模式写进 cron**：`--safe -s` 只动系统盘可安全回收项，`-a -s` 也仅追加了温和的 `go(build)` 与 `docker(dangling)`；而 `--go=mod`、`--docker=all` 和 `--docker=system` 会显著改变本机构建与容器状态，建议仅在人工核对后手动执行。
3. **配合「活跃缓存迁数据盘 + `--cache` 清理旧残留」**：将 `GOCACHE`、`GOMODCACHE`、`GOLANGCI_LINT_CACHE` 配置到 `/data1`{: .filepath} 等数据盘后，定期运行 `--cache` 即可把系统盘 `$HOME` 下残留的历史目录安全清净，而正在使用的活跃目录会因 `go env` 规范路径比对自动豁免。
4. **按团队项目维护 `/tmp` 白名单前缀**：引入到新项目时，只需在 `mod_tmp_inspect` 的 `-name` 白名单中增删业务测试前缀，保持「属主限定 + 60 分钟窗口 + 白名单 + 沙箱排除」四道防线，不要放宽成 `/tmp/*`。
5. **需要定时任务清理 `--system` 时按最小权限配置 `sudoers`**：可在 `/etc/sudoers.d/disk-clean`{: .filepath} 中仅对 `journalctl --vacuum-size=*` 和 `dnf clean all` 开放 `NOPASSWD`；若不需要触碰系统级日志，直接依赖 `-s` 模式的自动降级即可。

---

# 五、注意事项与边界说明

在生产或共享开发机上运行及二次定制 `disk_clean.sh` 时，建议留意以下边界行为：

> **高危 Docker 模式提醒：`--docker=all` 与 `--docker=system` 不可逆**
>
> - `--docker=all` 会直接执行 `docker rm -f` 删除包括**正在运行容器**在内的所有本地容器，并强删所有镜像。
> - `--docker=system` 会执行 `docker system prune -a --volumes -f`，连带删除未被运行中容器挂载的**数据卷（Volumes）**。
>
> 生产宿主机或承载有状态数据库容器的机器上，切勿盲目在 `-s` 静默模式下运行这两种模式。
{: .prompt-danger }

> **参数语义变更与默认模块回退说明**
>
> - **预览参数为 `-n` / `--status` / `--dry-run`，而 `-s` 表示 `--silent`（静默模式）**：不要将 `-s` 误当作预览开关；如果仅执行 `./disk_clean.sh -s` 而不带模块参数，脚本会默认回退到 `--safe` 四类模块并静默直接开始清理。
> - **单独传入 `--journal-size` 不会限定只跑 `--system`**：未显式选择任何模块时，脚本在非预览模式下默认启用 `--safe` 四类模块；只想调整并压缩系统日志时，务必显式同时传入 `--system --journal-size 100M`。
{: .prompt-warning }

- **`go` 未安装与 `GOLANGCI_LINT_CACHE` 未导出时的判定差异**：只要机器安装了 `go`（在 `PATH` 或 `/usr/local/go/bin/go`{: .filepath}），即使未手动导出 `GOCACHE`/`GOMODCACHE`，`go env` 也会返回生效默认路径并加以保护；但如果未安装 `go`，`get_active_go_env` 返回空串，默认路径会被视为历史缓存回收。对于 `golangci-lint`，脚本只检测环境变量 `GOLANGCI_LINT_CACHE`，若未导出该变量且希望保留 `~/.cache/golangci-lint`{: .filepath}，可在运行前导出它或跳过 `--cache`。
- **`/var/tmp/dnf-<user>-*` 不受 60 分钟窗口限制**：`mod_tmp_inspect` 仅对 `/tmp`{: .filepath} 施加 `-mmin +60`，`/var/tmp/dnf-${CURRENT_USER}-*`{: .filepath} 会按属主直接收集，避免与当前用户的 `dnf` 查询操作并发执行 `--tmp`。
- **发行版与 CPU 架构适配**：`--system` 检测 `journalctl` 与 `dnf`（面向 RPM 系发行版），在 Debian/Ubuntu 上会自动跳过 `dnf`，按需可扩展 `apt-get clean`；`--cursor` 目前针对 `bin/linux-x64`{: .filepath} 做多版本清理，ARM64 Linux 机器可按需扩展 `bin/linux-arm64`{: .filepath}。
- **独立无外部依赖，面向 Linux 宿主机**：脚本将全部模块内置于单文件并采用全局数组缓存扫描结果（不再依赖 Bash 4.3 `local -n` nameref），但清理对象（`journalctl`、`dnf`、`~/.cursor-server/bin/linux-x64`、`/data1`）主要面向 Linux 宿主机环境。

---

# 六、完整脚本源码

下面附上 `disk_clean.sh` 的完整实现，可直接保存为独立脚本运行或按团队环境微调前缀与路径白名单：

```bash
#!/bin/bash
# =============================================================================
# disk_clean.sh - Modular Disk Cleanup Tool
# =============================================================================
#
# DESCRIPTION:
#   Safely reclaims disk space on the root filesystem (/), Go toolchain caches,
#   and Docker resources via a single standalone modular CLI.
#
# MODULES:
#   1. tmp     - Stale user temp files in /tmp (>60m) and /var/tmp/dnf-<user>-*
#   2. cache   - Rebuildable $HOME caches (~/.npm, ~/.cache/*, ~/.codebuddy/logs)
#                and obsolete $HOME Go/lint caches not active in 'go env'
#   3. cursor  - Inactive old ~/.cursor-server versions, VSIX cache, logs (>7d)
#   4. system  - Systemd journal vacuum (<= 200M default) and 'dnf clean all'
#   5. go      - Active Go cache cleanup (modes: build | mod | test | all)
#   6. docker  - Docker cleanup (modes: dangling | unused | all | system)
#
# PRESETS:
#   --safe (default) : tmp + cache + cursor + system
#   -a, --all        : safe modules + go(build) + docker(dangling)
#
# CONFIRMATION & SILENT MODE:
#   - By default, prompts before EVERY deletion operation:
#       [y] Yes (delete this item)
#       [N] No  (skip this item, default)
#       [a] All (approve this and all remaining operations)
#       [q] Quit (stop cleanup immediately)
#   - Use '-s' / '--silent' (or '-y' / '--yes') to run silently without prompts.
#
# SAFETY BOUNDARIES:
#   - Default (--safe) never touches active Go caches or Docker images.
#   - Never deletes /tmp/cursor-sandbox-cache or files modified within 60m.
#   - Never deletes ~/go/bin or ~/.cache/optools/{.tools,node_modules,.venv}.
#   - Never deletes running or newest ~/.cursor-server versions.
#   - Preview first with '-n' / '--status' / '--dry-run'.
#
# QUICK USAGE:
#   ./disk_clean.sh                             # Show help (default with no args)
#   ./disk_clean.sh -n                          # Read-only status dashboard
#   ./disk_clean.sh --safe                      # Safe cleanup (confirm each item)
#   ./disk_clean.sh --safe -s                   # Silent safe cleanup (no prompts)
#   ./disk_clean.sh -a -s                       # Silent safe + Go build + Docker dangling
#   ./disk_clean.sh --go=all                    # Confirm each Go cache cleanup step
#   ./disk_clean.sh --docker=unused -s          # Silently prune all unused Docker images
#   ./disk_clean.sh --system --journal-size 100M -s
#
# CRON EXAMPLE (weekly silent safe cleanup on Sunday 04:00):
#   0 4 * * 0 /data/home/gerryyang/disk_clean.sh --safe -s >> /tmp/disk_clean.log 2>&1
#
# EXIT CODES:
#   0  Success (or user quit during confirmation)
#   1  Invalid CLI arguments or one or more cleanup steps failed
# =============================================================================

set -euo pipefail

# =============================================================================
# Logging & Common Helpers
# =============================================================================

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log_info()    { echo -e "${BLUE}[INFO]${NC} $*"; }
log_success() { echo -e "${GREEN}[SUCCESS]${NC} $*"; }
log_warning() { echo -e "${YELLOW}[WARNING]${NC} $*"; }
log_error()   { echo -e "${RED}[ERROR]${NC} $*" >&2; }

CURRENT_USER="$(whoami)"
JOURNAL_MAX_SIZE="200M"
TMP_MIN_AGE_MINUTES=60
CURSOR_LOG_KEEP_DAYS=7

# Module enable flags & modes
MOD_TMP=false
MOD_CACHE=false
MOD_CURSOR=false
MOD_SYSTEM=false
MOD_GO=false
MOD_DOCKER=false

GO_MODE="build"          # build | mod | test | all
DOCKER_MODE="dangling"   # dangling | unused | all | system

SILENT_MODE=false
SHOW_STATUS=false
ANY_MODULE_SELECTED=false
ABORT_REQUESTED=false

# Cached inspection results
TMP_TARGETS=()
CACHE_TARGETS=()
CURSOR_TARGETS=()

path_size() {
    local target="$1"
    if [[ -e "${target}" ]]; then
        du -sh "${target}" 2>/dev/null | awk '{print $1}'
    else
        echo "0"
    fi
}

canon_path() {
    local target="$1"
    if command -v readlink >/dev/null 2>&1; then
        readlink -f "${target}" 2>/dev/null || echo "${target}"
    else
        echo "${target}"
    fi
}

find_go_bin() {
    if command -v go >/dev/null 2>&1; then
        command -v go
    elif [[ -x /usr/local/go/bin/go ]]; then
        echo "/usr/local/go/bin/go"
    fi
}

get_active_go_env() {
    local key="$1"
    local go_bin
    go_bin="$(find_go_bin)"
    if [[ -n "${go_bin}" ]]; then
        "${go_bin}" env "${key}" 2>/dev/null || true
    fi
}

check_write_permission() {
    local dir="$1"
    if [[ ! -w "${dir}" ]]; then
        log_error "No write permission: ${dir}"
        log_info "Current user: ${CURRENT_USER}, owner: $(stat -c '%U' "${dir}" 2>/dev/null || stat -f '%Su' "${dir}" 2>/dev/null || echo unknown)"
        return 1
    fi
    return 0
}

# Prompt before each destructive action unless SILENT_MODE is true.
# Returns:
#   0 -> approved (proceed)
#   1 -> skipped by user (do not run this action)
#   2 -> quit requested (stop all remaining actions)
confirm_action() {
    local prompt="$1"

    if [[ "${ABORT_REQUESTED}" == true ]]; then
        return 2
    fi

    if [[ "${SILENT_MODE}" == true ]]; then
        return 0
    fi

    local reply=""
    if ! read -r -p "$(echo -e "${YELLOW}[CONFIRM]${NC} ${prompt} [y/N/a(all)/q(quit)] ")" reply; then
        echo ""
        log_warning "No interactive input available; use -s/--silent for non-interactive mode. Aborting."
        ABORT_REQUESTED=true
        return 2
    fi

    case "${reply}" in
        y|Y|yes|YES)
            return 0
            ;;
        a|A|all|ALL)
            SILENT_MODE=true
            log_info "Approved all remaining operations"
            return 0
            ;;
        q|Q|quit|QUIT)
            ABORT_REQUESTED=true
            log_info "Stopped by user"
            return 2
            ;;
        *)
            log_info "Skipped"
            return 1
            ;;
    esac
}

safe_remove_path() {
    local target="$1"
    local label="$2"
    if [[ ! -e "${target}" && ! -L "${target}" ]]; then
        return 0
    fi

    local size_before
    size_before="$(path_size "${target}")"

    local rc=0
    confirm_action "Delete ${label}: ${target} (${size_before})?" || rc=$?
    if [[ "${rc}" -eq 1 || "${rc}" -eq 2 ]]; then
        return 0
    fi

    chmod -R u+w "${target}" 2>/dev/null || true
    if rm -rf -- "${target}"; then
        log_success "Removed ${label}: ${target} (${size_before})"
    else
        log_warning "Failed to remove ${label}: ${target}"
        return 1
    fi
}

print_target_list() {
    local title="$1"
    shift
    local targets=("$@")
    if [[ "${#targets[@]}" -eq 0 ]]; then
        log_info "  - ${title}: nothing to clean"
        return 0
    fi
    local total
    total="$(du -shc "${targets[@]}" 2>/dev/null | tail -n 1 | awk '{print $1}')"
    log_info "  - ${title}: ${#targets[@]} item(s), total ${total}"
    local item
    for item in "${targets[@]}"; do
        echo "      $(path_size "${item}")	${item}"
    done
}

show_disk_usage() {
    log_info "Filesystem usage:"
    if [[ -d /data1 ]]; then
        df -h / /data1 | sed 's/^/  /'
    else
        df -h / | sed 's/^/  /'
    fi
}

# =============================================================================
# Module 1: tmp (Safe user temporary files in /tmp and /var/tmp)
# =============================================================================

mod_tmp_inspect() {
    TMP_TARGETS=()
    local entry

    while IFS= read -r -d '' entry; do
        if [[ "${entry}" == "/tmp/cursor-sandbox-cache" ]]; then
            continue
        fi
        TMP_TARGETS+=("${entry}")
    done < <(
        find /tmp -maxdepth 1 -mindepth 1 -user "${CURRENT_USER}" -mmin +"${TMP_MIN_AGE_MINUTES}" \
            \( -name 'namesvr-*' \
               -o -name 'namesvr_test_logs' \
               -o -name 'suite[0-9]*-*' \
               -o -name 'jmesh-*' \
               -o -name 'watch-*' \
               -o -name 'go-build*' \
               -o -name 'tmp.*' \) \
            -print0 2>/dev/null || true
    )

    while IFS= read -r -d '' entry; do
        TMP_TARGETS+=("${entry}")
    done < <(
        find /var/tmp -maxdepth 1 -mindepth 1 -user "${CURRENT_USER}" -name "dnf-${CURRENT_USER}-*" -print0 2>/dev/null || true
    )
}

mod_tmp_status() {
    print_target_list "[tmp] Stale user temp files (/tmp, /var/tmp)" "${TMP_TARGETS[@]}"
}

mod_tmp_clean() {
    local failed=0 item
    for item in "${TMP_TARGETS[@]}"; do
        [[ "${ABORT_REQUESTED}" == true ]] && break
        safe_remove_path "${item}" "temp path" || failed=1
    done
    return "${failed}"
}

# =============================================================================
# Module 2: cache (Rebuildable user caches & obsolete $HOME Go/lint caches)
# =============================================================================

mod_cache_inspect() {
    CACHE_TARGETS=()

    local active_gocache active_gomodcache active_lint_cache=""
    active_gocache="$(canon_path "$(get_active_go_env GOCACHE)")"
    active_gomodcache="$(canon_path "$(get_active_go_env GOMODCACHE)")"
    if [[ -n "${GOLANGCI_LINT_CACHE:-}" ]]; then
        active_lint_cache="$(canon_path "${GOLANGCI_LINT_CACHE}")"
    fi

    local candidate cpath
    for candidate in "${HOME}/.cache/go-build" "${HOME}/.cache/optools/go-build"; do
        if [[ -d "${candidate}" ]]; then
            cpath="$(canon_path "${candidate}")"
            if [[ "${cpath}" != "${active_gocache}" ]]; then
                CACHE_TARGETS+=("${candidate}")
            fi
        fi
    done

    for candidate in "${HOME}/go/pkg/mod" "${HOME}/.cache/optools/go-mod"; do
        if [[ -d "${candidate}" ]]; then
            cpath="$(canon_path "${candidate}")"
            if [[ "${cpath}" != "${active_gomodcache}" ]]; then
                CACHE_TARGETS+=("${candidate}")
            fi
        fi
    done

    for candidate in "${HOME}/.cache/golangci-lint" "${HOME}/.cache/optools/golangci-lint"; do
        if [[ -d "${candidate}" ]]; then
            cpath="$(canon_path "${candidate}")"
            if [[ "${cpath}" != "${active_lint_cache}" ]]; then
                CACHE_TARGETS+=("${candidate}")
            fi
        fi
    done

    for candidate in \
        "${HOME}/.npm/_cacache" \
        "${HOME}/.cache/puppeteer" \
        "${HOME}/.cache/uv" \
        "${HOME}/.cache/pnpm" \
        "${HOME}/.cache/bazel" \
        "${HOME}/.cache/bazelisk" \
        "${HOME}/.cache/node-gyp" \
        "${HOME}/.codebuddy/logs"; do
        if [[ -d "${candidate}" ]]; then
            CACHE_TARGETS+=("${candidate}")
        fi
    done
}

mod_cache_status() {
    print_target_list "[cache] Rebuildable user caches on root disk" "${CACHE_TARGETS[@]}"
}

mod_cache_clean() {
    local failed=0 item
    for item in "${CACHE_TARGETS[@]}"; do
        [[ "${ABORT_REQUESTED}" == true ]] && break
        safe_remove_path "${item}" "user cache" || failed=1
    done
    return "${failed}"
}

# =============================================================================
# Module 3: cursor (Inactive old ~/.cursor-server versions, VSIX cache, logs)
# =============================================================================

mod_cursor_inspect() {
    CURSOR_TARGETS=()
    local cursor_dir="${HOME}/.cursor-server"
    [[ -d "${cursor_dir}" ]] || return 0

    local running_procs
    running_procs="$(ps -u "${CURRENT_USER}" -o args= 2>/dev/null || true)"

    if [[ -d "${cursor_dir}/cli/servers" ]]; then
        local srv_dir srv_name
        for srv_dir in "${cursor_dir}/cli/servers"/Stable-*; do
            [[ -d "${srv_dir}" ]] || continue
            srv_name="$(basename "${srv_dir}")"
            if grep -Fq "${srv_name}" <<< "${running_procs}"; then
                continue
            fi
            CURSOR_TARGETS+=("${srv_dir}")
        done
    fi

    if [[ -d "${cursor_dir}/bin/linux-x64" ]]; then
        local newest_bin=""
        newest_bin="$(ls -1dt "${cursor_dir}/bin/linux-x64"/*/ 2>/dev/null | head -n 1 || true)"
        newest_bin="${newest_bin%/}"

        local ver_dir ver_name
        for ver_dir in "${cursor_dir}/bin/linux-x64"/*; do
            [[ -d "${ver_dir}" ]] || continue
            [[ "${ver_dir}" == "${newest_bin}" ]] && continue
            ver_name="$(basename "${ver_dir}")"
            if grep -Fq "${ver_name}" <<< "${running_procs}"; then
                continue
            fi
            CURSOR_TARGETS+=("${ver_dir}")
        done
    fi

    if [[ -d "${cursor_dir}/data/CachedExtensionVSIXs" ]]; then
        local entry
        while IFS= read -r -d '' entry; do
            CURSOR_TARGETS+=("${entry}")
        done < <(find "${cursor_dir}/data/CachedExtensionVSIXs" -mindepth 1 -maxdepth 1 -print0 2>/dev/null || true)
    fi

    if [[ -d "${cursor_dir}/data/logs" ]]; then
        local entry
        while IFS= read -r -d '' entry; do
            CURSOR_TARGETS+=("${entry}")
        done < <(find "${cursor_dir}/data/logs" -mindepth 1 -maxdepth 1 -mtime +"${CURSOR_LOG_KEEP_DAYS}" -print0 2>/dev/null || true)
    fi
}

mod_cursor_status() {
    print_target_list "[cursor] Old Cursor Server versions / VSIX / logs" "${CURSOR_TARGETS[@]}"
}

mod_cursor_clean() {
    local failed=0 item
    for item in "${CURSOR_TARGETS[@]}"; do
        [[ "${ABORT_REQUESTED}" == true ]] && break
        safe_remove_path "${item}" "Cursor Server artifact" || failed=1
    done
    return "${failed}"
}

# =============================================================================
# Module 4: system (systemd journal vacuum & dnf cache)
# =============================================================================

mod_system_status() {
    local journal_usage="unavailable"
    if command -v journalctl >/dev/null 2>&1; then
        journal_usage="$(journalctl --disk-usage 2>/dev/null || echo unavailable)"
    fi
    log_info "  - [system] journal & dnf: ${journal_usage}; /var/cache/dnf=$(path_size /var/cache/dnf) (target journal <= ${JOURNAL_MAX_SIZE})"
}

mod_system_clean() {
    local failed=0
    local sudo_prefix=()

    if [[ "$(id -u)" -ne 0 ]]; then
        if ! command -v sudo >/dev/null 2>&1; then
            log_warning "[system] sudo not available, skip"
            return 0
        fi
        if sudo -n true 2>/dev/null; then
            sudo_prefix=(sudo -n)
        elif [[ "${SILENT_MODE}" == true ]]; then
            log_warning "[system] sudo requires password in silent (-s) mode, skip"
            return 0
        else
            sudo_prefix=(sudo)
        fi
    fi

    if [[ "${ABORT_REQUESTED}" != true ]] && command -v journalctl >/dev/null 2>&1; then
        local rc=0
        confirm_action "[system] Vacuum systemd journal to ${JOURNAL_MAX_SIZE}?" || rc=$?
        if [[ "${rc}" -eq 0 ]]; then
            log_info "[system] Vacuuming systemd journal to ${JOURNAL_MAX_SIZE}..."
            if "${sudo_prefix[@]}" journalctl --vacuum-size="${JOURNAL_MAX_SIZE}"; then
                log_success "[system] Journal vacuumed: $(journalctl --disk-usage 2>/dev/null || true)"
            else
                log_error "[system] Failed to vacuum systemd journal"
                failed=1
            fi
        fi
    fi

    if [[ "${ABORT_REQUESTED}" != true ]] && command -v dnf >/dev/null 2>&1; then
        local rc=0
        confirm_action "[system] Clean dnf cache (/var/cache/dnf=$(path_size /var/cache/dnf))?" || rc=$?
        if [[ "${rc}" -eq 0 ]]; then
            log_info "[system] Cleaning dnf cache..."
            if "${sudo_prefix[@]}" dnf clean all; then
                log_success "[system] dnf cache cleaned"
            else
                log_error "[system] Failed to clean dnf cache"
                failed=1
            fi
        fi
    fi

    return "${failed}"
}

# =============================================================================
# Module 5: go (Active Go toolchain caches)
# =============================================================================

mod_go_status() {
    local go_bin
    go_bin="$(find_go_bin)"
    if [[ -z "${go_bin}" ]]; then
        log_warning "  - [go] go binary not found"
        return 0
    fi
    local mod_cache build_cache
    mod_cache="$(get_active_go_env GOMODCACHE)"
    build_cache="$(get_active_go_env GOCACHE)"
    log_info "  - [go] Active Go caches (mode=${GO_MODE}):"
    echo "      $(path_size "${build_cache}")	GOCACHE=${build_cache}"
    echo "      $(path_size "${mod_cache}")	GOMODCACHE=${mod_cache}"
}

run_go_clean_step() {
    local go_bin="$1"
    local label="$2"
    local cache_dir="$3"
    shift 3
    local clean_args=("$@")

    [[ "${ABORT_REQUESTED}" == true ]] && return 0

    local prompt_detail=""
    if [[ -n "${cache_dir}" ]]; then
        if [[ ! -d "${cache_dir}" ]]; then
            log_warning "[go] ${label} directory does not exist, skip: ${cache_dir}"
            return 0
        fi
        if ! check_write_permission "${cache_dir}"; then
            log_warning "[go] Skip ${label} cleanup (insufficient permission)"
            return 1
        fi
        prompt_detail=" ($(path_size "${cache_dir}"), ${cache_dir})"
    fi

    local rc=0
    confirm_action "[go] Clean ${label}${prompt_detail} via '${go_bin} ${clean_args[*]}'?" || rc=$?
    if [[ "${rc}" -ne 0 ]]; then
        return 0
    fi

    log_info "[go] Running: ${go_bin} ${clean_args[*]}"
    if ! "${go_bin}" "${clean_args[@]}"; then
        log_error "[go] ${label} cleanup failed"
        return 1
    fi

    if [[ -n "${cache_dir}" && -d "${cache_dir}" ]]; then
        log_success "[go] ${label} cleaned, size after: $(path_size "${cache_dir}")"
    else
        log_success "[go] ${label} cleaned"
    fi
}

mod_go_clean() {
    local go_bin
    go_bin="$(find_go_bin)"
    if [[ -z "${go_bin}" ]]; then
        log_error "[go] go command not found"
        return 1
    fi

    local mod_cache build_cache failed=0
    mod_cache="$(get_active_go_env GOMODCACHE)"
    build_cache="$(get_active_go_env GOCACHE)"

    case "${GO_MODE}" in
        build)
            run_go_clean_step "${go_bin}" "build cache" "${build_cache}" clean -cache || failed=1
            run_go_clean_step "${go_bin}" "test cache" "" clean -testcache || failed=1
            ;;
        test)
            run_go_clean_step "${go_bin}" "test cache" "" clean -testcache || failed=1
            ;;
        mod)
            run_go_clean_step "${go_bin}" "module cache" "${mod_cache}" clean -modcache || failed=1
            ;;
        all)
            run_go_clean_step "${go_bin}" "module cache" "${mod_cache}" clean -modcache || failed=1
            run_go_clean_step "${go_bin}" "build cache" "${build_cache}" clean -cache || failed=1
            run_go_clean_step "${go_bin}" "test cache" "" clean -testcache || failed=1
            ;;
        *)
            log_error "[go] Unsupported mode: ${GO_MODE}"
            return 1
            ;;
    esac

    return "${failed}"
}

# =============================================================================
# Module 6: docker (Docker images, containers, volumes, and build cache)
# =============================================================================

docker_reachable() {
    command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1
}

mod_docker_status() {
    if ! docker_reachable; then
        log_warning "  - [docker] docker unavailable or daemon unreachable"
        return 0
    fi
    log_info "  - [docker] Disk usage (mode=${DOCKER_MODE}):"
    docker system df 2>/dev/null | sed 's/^/      /' || true
}

run_docker_step() {
    local prompt="$1"
    shift
    [[ "${ABORT_REQUESTED}" == true ]] && return 0

    local rc=0
    confirm_action "[docker] ${prompt}?" || rc=$?
    if [[ "${rc}" -ne 0 ]]; then
        return 0
    fi

    log_info "[docker] Running: $*"
    "$@"
}

mod_docker_clean() {
    if ! docker_reachable; then
        log_error "[docker] docker command not found or daemon unreachable"
        return 1
    fi

    local failed=0
    case "${DOCKER_MODE}" in
        dangling)
            run_docker_step "Remove dangling (<none>) images (docker image prune -f)" docker image prune -f || failed=1
            run_docker_step "Remove unused Docker build cache (docker builder prune -f)" docker builder prune -f || failed=1
            ;;
        unused)
            run_docker_step "Remove ALL unused images (docker image prune -a -f)" docker image prune -a -f || failed=1
            run_docker_step "Remove unused Docker build cache (docker builder prune -f)" docker builder prune -f || failed=1
            ;;
        all)
            local ids
            ids="$(docker ps -aq || true)"
            if [[ -n "${ids}" ]]; then
                local rc=0
                confirm_action "[docker] Force-remove ALL containers?" || rc=$?
                if [[ "${rc}" -eq 0 ]]; then
                    # shellcheck disable=SC2086
                    docker rm -f ${ids} || failed=1
                fi
            else
                log_info "[docker] No containers found"
            fi

            if [[ "${ABORT_REQUESTED}" != true ]]; then
                ids="$(docker images -aq || true)"
                if [[ -n "${ids}" ]]; then
                    local rc=0
                    confirm_action "[docker] Force-remove ALL Docker images?" || rc=$?
                    if [[ "${rc}" -eq 0 ]]; then
                        # shellcheck disable=SC2086
                        docker rmi -f ${ids} || failed=1
                    fi
                else
                    log_info "[docker] No images found"
                fi
            fi
            ;;
        system)
            run_docker_step "Run aggressive cleanup (docker system prune -a --volumes -f)" docker system prune -a --volumes -f || failed=1
            ;;
        *)
            log_error "[docker] Unsupported mode: ${DOCKER_MODE}"
            return 1
            ;;
    esac

    return "${failed}"
}

# =============================================================================
# CLI & Orchestration
# =============================================================================

show_help() {
    cat << EOF
Usage: $0 [options]

Modular disk cleanup tool covering root filesystem temporary files, user caches,
Cursor Server artifacts, system logs, Go toolchain caches, and Docker resources.

Presets:
    --safe                    Run safe root-disk modules: tmp + cache + cursor + system
    -a, --all                 Run safe modules + non-destructive go(build) + docker(dangling)

Module Selectors (combinable):
    --tmp                     Stale user temp files in /tmp (>${TMP_MIN_AGE_MINUTES}m) and /var/tmp
    --cache                   Rebuildable user caches (~/.cache, ~/.npm, logs, obsolete \$HOME Go caches)
    --cursor                  Inactive old ~/.cursor-server versions, VSIX cache, logs (>${CURSOR_LOG_KEEP_DAYS}d)
    --system                  Systemd journal vacuum (<= ${JOURNAL_MAX_SIZE}) and dnf clean all
    --go[=MODE]               Active Go cache cleanup (space or '=' both accepted):
                                build     go clean -cache + -testcache (default)
                                test      go clean -testcache
                                mod       go clean -modcache (re-downloads modules on next build)
                                all       mod + build + test
    --docker[=MODE]           Docker cleanup (space or '=' both accepted):
                                dangling  Remove <none> images + unused build cache (default)
                                unused    Remove all unused images + unused build cache
                                all       Force-remove ALL containers and ALL images
                                system    Run: docker system prune -a --volumes -f

General Options:
    --journal-size SIZE       Target journal size for --system (default: ${JOURNAL_MAX_SIZE})
    -s, --silent              Silent mode: skip all per-operation confirmation prompts
    -y, --yes                 Alias for -s/--silent
    -n, --status, --dry-run   Preview mode: show disk usage and module summaries without deleting
    -h, --help                Show this help

Confirmation Behavior (default):
    Prompts before EVERY deletion operation with [y/N/a(all)/q(quit)]:
      y  Delete this item / run this step
      N  Skip this item (default when pressing Enter)
      a  Approve this and all remaining operations
      q  Stop cleanup immediately

Safety Guarantees:
    - Default (--safe) never deletes active Go caches ('go env') or Docker images
    - Never touches /tmp/cursor-sandbox-cache, ~/go/bin, or ~/.cache/optools/{.tools,node_modules,.venv}
    - Never removes running or newest ~/.cursor-server versions
    - In '-s' silent mode, --system skips gracefully if sudo requires a password

Examples:
    $0                                   # Show this help message (default with no args)
    $0 -n                                # Full 6-module disk status overview (read-only)
    $0 --safe                            # Safe cleanup, prompting before each deletion
    $0 --safe -s                         # Silent safe cleanup (no confirmation prompts)
    $0 -a -s                             # Silent safe + Go build cache + Docker dangling images
    $0 --tmp --cache --cursor            # Confirm each item in selected modules
    $0 --go=all                          # Confirm each active Go cache cleanup step
    $0 --docker=unused -s                # Silently prune all unused Docker images & build cache
    $0 --system --journal-size 100M -s   # Silently vacuum journal to 100M and clean dnf cache

Running as another user / via cron:
    sudo -u gerryyang $0 --safe -s
    0 4 * * 0 $0 --safe -s >> /tmp/disk_clean.log 2>&1

Exit Codes:
    0  Success (or stopped by user)
    1  Invalid arguments or partial module failure
EOF
}

validate_go_mode() {
    case "$1" in
        build|mod|test|all) return 0 ;;
        *)
            log_error "Invalid --go mode: '$1' (expected: build | mod | test | all)"
            exit 1
            ;;
    esac
}

validate_docker_mode() {
    case "$1" in
        dangling|unused|all|system) return 0 ;;
        *)
            log_error "Invalid --docker mode: '$1' (expected: dangling | unused | all | system)"
            exit 1
            ;;
    esac
}

parse_args() {
    if [[ $# -eq 0 ]]; then
        show_help
        exit 0
    fi

    while [[ $# -gt 0 ]]; do
        case "$1" in
            -h|--help)
                show_help
                exit 0
                ;;
            --safe)
                MOD_TMP=true
                MOD_CACHE=true
                MOD_CURSOR=true
                MOD_SYSTEM=true
                ANY_MODULE_SELECTED=true
                shift
                ;;
            -a|--all)
                MOD_TMP=true
                MOD_CACHE=true
                MOD_CURSOR=true
                MOD_SYSTEM=true
                MOD_GO=true
                MOD_DOCKER=true
                ANY_MODULE_SELECTED=true
                shift
                ;;
            --tmp)
                MOD_TMP=true
                ANY_MODULE_SELECTED=true
                shift
                ;;
            --cache)
                MOD_CACHE=true
                ANY_MODULE_SELECTED=true
                shift
                ;;
            --cursor)
                MOD_CURSOR=true
                ANY_MODULE_SELECTED=true
                shift
                ;;
            --system)
                MOD_SYSTEM=true
                ANY_MODULE_SELECTED=true
                shift
                ;;
            --go)
                MOD_GO=true
                ANY_MODULE_SELECTED=true
                if [[ $# -ge 2 && "$2" != -* ]]; then
                    validate_go_mode "$2"
                    GO_MODE="$2"
                    shift 2
                else
                    shift
                fi
                ;;
            --go=*)
                MOD_GO=true
                ANY_MODULE_SELECTED=true
                GO_MODE="${1#--go=}"
                validate_go_mode "${GO_MODE}"
                shift
                ;;
            --docker)
                MOD_DOCKER=true
                ANY_MODULE_SELECTED=true
                if [[ $# -ge 2 && "$2" != -* ]]; then
                    validate_docker_mode "$2"
                    DOCKER_MODE="$2"
                    shift 2
                else
                    shift
                fi
                ;;
            --docker=*)
                MOD_DOCKER=true
                ANY_MODULE_SELECTED=true
                DOCKER_MODE="${1#--docker=}"
                validate_docker_mode "${DOCKER_MODE}"
                shift
                ;;
            --journal-size)
                if [[ $# -lt 2 ]]; then
                    log_error "--journal-size requires a value (e.g. 200M)"
                    exit 1
                fi
                JOURNAL_MAX_SIZE="$2"
                shift 2
                ;;
            -n|--status|--dry-run)
                SHOW_STATUS=true
                shift
                ;;
            -s|--silent|-y|--yes)
                SILENT_MODE=true
                shift
                ;;
            *)
                log_error "Unknown option: $1"
                show_help >&2
                exit 1
                ;;
        esac
    done

    if [[ "${ANY_MODULE_SELECTED}" == false ]]; then
        MOD_TMP=true
        MOD_CACHE=true
        MOD_CURSOR=true
        MOD_SYSTEM=true
        if [[ "${SHOW_STATUS}" == true ]]; then
            # Full dashboard view when running '-n/--status' without module filters.
            MOD_GO=true
            MOD_DOCKER=true
        fi
    fi
}

main() {
    parse_args "$@"

    log_info "Current user: ${CURRENT_USER}"
    show_disk_usage

    if [[ "${MOD_TMP}" == true ]];    then mod_tmp_inspect; fi
    if [[ "${MOD_CACHE}" == true ]];  then mod_cache_inspect; fi
    if [[ "${MOD_CURSOR}" == true ]]; then mod_cursor_inspect; fi

    log_info "Module status summary:"
    if [[ "${MOD_TMP}" == true ]];    then mod_tmp_status; fi
    if [[ "${MOD_CACHE}" == true ]];  then mod_cache_status; fi
    if [[ "${MOD_CURSOR}" == true ]]; then mod_cursor_status; fi
    if [[ "${MOD_SYSTEM}" == true ]]; then mod_system_status; fi
    if [[ "${MOD_GO}" == true ]];     then mod_go_status; fi
    if [[ "${MOD_DOCKER}" == true ]]; then mod_docker_status; fi

    if [[ "${SHOW_STATUS}" == true ]]; then
        exit 0
    fi

    echo ""
    if [[ "${SILENT_MODE}" == true ]]; then
        log_info "Starting modular cleanup (silent mode)..."
    else
        log_info "Starting modular cleanup (interactive confirmation per operation)..."
    fi

    local failed=0

    if [[ "${MOD_TMP}" == true && "${ABORT_REQUESTED}" != true ]];    then mod_tmp_clean    || failed=1; fi
    if [[ "${MOD_CACHE}" == true && "${ABORT_REQUESTED}" != true ]];  then mod_cache_clean  || failed=1; fi
    if [[ "${MOD_CURSOR}" == true && "${ABORT_REQUESTED}" != true ]]; then mod_cursor_clean || failed=1; fi
    if [[ "${MOD_SYSTEM}" == true && "${ABORT_REQUESTED}" != true ]]; then mod_system_clean || failed=1; fi
    if [[ "${MOD_GO}" == true && "${ABORT_REQUESTED}" != true ]];     then mod_go_clean     || failed=1; fi
    if [[ "${MOD_DOCKER}" == true && "${ABORT_REQUESTED}" != true ]]; then mod_docker_clean || failed=1; fi

    echo ""
    show_disk_usage

    if [[ "${ABORT_REQUESTED}" == true ]]; then
        log_info "Cleanup stopped early by user"
        exit 0
    fi

    if [[ "${failed}" -ne 0 ]]; then
        log_warning "Cleanup finished with some skipped or failed modules"
        exit 1
    fi

    log_success "Cleanup completed"
}

main "$@"
```
{: file="disk_clean.sh" }

---

# 七、参考资源

- **官方文档**
  - [GNU Bash Reference Manual](https://www.gnu.org/software/bash/manual/bash.html)
  - [GNU Findutils Manual — Time Tests（`-mmin` 与 `-mtime` 语义）](https://www.gnu.org/software/findutils/manual/html_node/find_html/Time.html)
  - [systemd `journalctl(1)` Manual — `--vacuum-size`](https://www.freedesktop.org/software/systemd/man/latest/journalctl.html)
  - [DNF Command Reference — `clean` Command](https://dnf.readthedocs.io/en/latest/command_ref.html#clean-command-label)
  - [Go Documentation — `go clean` & Environment Variables](https://pkg.go.dev/cmd/go#hdr-Remove_object_files_and_cached_files)
  - [Docker Docs — Prune unused Docker objects](https://docs.docker.com/engine/manage-resources/pruning/)
- **站内延伸阅读**
  - [Linux inode 从元数据到硬链接]({% post_url 2026-03-23-linux-inode %})
  - [Bash in Action]({% post_url 2019-09-02-bash-in-action %})
  - [Cursor in Action]({% post_url 2025-03-11-cursor-in-action %})
  - [Docker in Action]({% post_url 2019-02-22-docker-in-action %})
