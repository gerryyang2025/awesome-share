---
layout: post
title:  "Kubernetes 集群 Pod 绑核：用 CPU Manager static 策略做性能优化"
date:   2026-12-22 17:44:38 +0800
last_modified_at: 2026-12-23 16:29:36 +0800
description: "说明 Kubernetes 节点如何用 CPU Manager 的 static 策略给 Pod 绑核：节点要打开 static，Pod 的 QoS 必须是 Guaranteed，需要绑核的容器还要把 CPU 写成完整核心数。文中给出已有节点改策略、Guaranteed 清单、进容器核对 cpuset，以及常见失败原因。"
categories: 云原生
tags:
  - Kubernetes
  - 云原生
  - 资源管理
  - 性能
  - 运维
---

* Do not remove this line (it will not be displayed)
{:toc}

游戏服、接入层和编解码这类对延迟敏感的进程，最怕两件事：线程刚把热点数据装进 L1/L2 缓存，就被调度到另一颗核上；以及同一颗物理核上同时跑着别人的忙循环。Kubernetes 默认用 CFS 配额限制 CPU 用量，容器里的线程仍可能在节点的多颗核之间来回迁移。kubelet 的 CPU Manager 提供 `static` 策略，把符合条件的容器固定到一组独占 CPU 上，从而稳住缓存亲和性，也减少邻居抢核带来的抖动。

绑核要同时满足节点侧和 Pod 侧的条件。节点上的 kubelet 必须把 `--cpu-manager-policy` 设为 `static`，默认值是 `none`。Pod 的 QoS 级别必须是 `Guaranteed`。需要绑核的那个容器，CPU request 还必须是完整的核心数，例如 `1`、`2`、`2000m`。三项里缺任何一项，容器都会继续跑在共享 CPU 池里。

资源 request / limit 的基本含义，见站内 [Kubernetes in Action — Pod 与容器的资源管理]({% post_url 2022-07-31-k8s-in-action %}#pod-与容器的资源管理)。CPU Manager 的官方说明见 [控制节点上的 CPU 管理策略](https://kubernetes.io/zh-cn/docs/tasks/administer-cluster/cpu-management-policies/)。

## 原理与核心概念 {#concepts}

### 默认策略为什么留不住核

kubelet 默认策略是 `none`。在这个策略下，kubelet 用 CFS 配额执行 Pod 的 CPU 上限。节点上同时跑着许多吃 CPU 的 Pod 时，操作系统调度器会按当时哪些核空闲、这个 Pod 有没有被限流，把线程放到不同的核上。多数业务对这种迁移不敏感，所以默认策略就能工作。

对延迟和吞吐都敏感的负载，情况不同。线程换核后，原先那颗核上的缓存要重新填充；如果两颗逻辑核其实是同一颗物理核上的两个超线程，它们还会争同一份执行资源和 L1/L2。`none` 策略把这些选择交给操作系统，kubelet 不再额外约束容器能跑在哪些核上。

### static 策略怎样划分节点上的 CPU

把 kubelet 的 CPU 管理策略改成 `static` 之后，CPU Manager 会把节点上的 CPU 分成三部分：

1. **预留 CPU**：留给 kubelet、容器运行时和操作系统守护进程。数量来自 `--kube-reserved`、`--system-reserved`，或从 Kubernetes 1.17 起可用的 `--reserved-cpus` / `reservedSystemCPUs`。显式 CPU 列表优先于按数量预留。
2. **共享池**：`BestEffort`、`Burstable`，以及 CPU request 不是整数的 `Guaranteed` 容器，都在这个池里跑。
3. **独占 CPU**：只有同时属于 `Guaranteed` Pod、并且 CPU request 为整数的容器，才会从共享池里拿走对应数量的独占核。kubelet 用 cpuset cgroup 把这些核写进容器的 CPU 集合。

![static 策略下的节点 CPU 池](/assets/images/202612/k8s-cpu-pin-pools.png){: width="860" }
*图：static 策略把节点 CPU 分成预留核、共享池和独占核。整数核的 Guaranteed 容器进入独占核，其余工作负载留在共享池。*

官方文档写明：启用 `static` 时，预留 CPU 必须大于 0。预留为 0 时，共享池可能被独占分配掏空，节点上的系统进程会失去可用的 CPU。

独占的范围也有边界。官方说明指出，kubelet 和容器运行时这类系统服务仍可能跑在已经分给容器的独占 CPU 上；独占只约束其他 Pod。如果业务要求系统进程也离开这些核，还要配合 `reservedSystemCPUs`，以及 Kubernetes 1.32 起提供的 `strict-cpu-reservation` 选项，把预留核从所有工作负载的可用集合里拿掉。

绑核成功后，这个容器的 CPU 用量由 cpuset 里的核数限制，kubelet 不再用 CFS 配额去卡它。容器 cpuset 里的 CPU 个数，等于清单里那个整数 CPU limit。

### 绑核要同时满足的三道门

![容器能否拿到独占 CPU](/assets/images/202612/k8s-cpu-pin-eligibility.png){: width="860" }
*图：kubelet 依次检查节点策略、Pod 的 QoS 和容器的整数 CPU。三道门都通过，容器才会拿到独占 CPU。*

这三道门按下面的顺序理解即可：

| 检查项 | 必须满足的条件 | 不满足时的结果 |
| :--- | :--- | :--- |
| 节点策略 | kubelet 使用 `--cpu-manager-policy=static` | 全节点按 `none` 处理，容器可在节点 CPU 间迁移 |
| Pod QoS | Pod 的 QoS 类是 `Guaranteed` | 容器进入共享池 |
| 容器 CPU | 该容器的 CPU request 是完整核心数，且 request 等于 limit | 即使 Pod 已是 Guaranteed，这个容器仍进入共享池 |

`Guaranteed` 是绑核的必要条件。官方 QoS 示例里，容器把 CPU request 和 limit 都写成 `700m`，Pod 的 QoS 类仍是 `Guaranteed`。`700m` 是 0.7 核，CPU Manager 会把这个容器放进共享池。要拿到独占 CPU，这个容器的 CPU 还须写成完整核心数。

## 在节点上打开 static 策略 {#enable-static}

CPU 管理策略由 kubelet 参数 `--cpu-manager-policy` 指定，也可以写在 KubeletConfiguration 的 `cpuManagerPolicy` 字段里。支持的值只有两个：

- `none`：默认策略。
- `static`：允许符合资源特征的 Pod 获得更强的 CPU 亲和性和独占性。

### 新节点：把策略写进 kubelet 参数

新加入集群的节点，应在 kubelet 第一次管理业务 Pod 之前就把策略设成 `static`。自建集群可以改 kubelet 启动参数或配置文件；在 TKEx-IEG 平台上，新增节点可通过节点模板更改 kubelet 自定义参数。

命令行方式的最小改动是：

```bash
--cpu-manager-policy=static
```

同时要给系统预留大于 0 的 CPU。下面是一份可对照的 KubeletConfiguration 片段，预留数量按机器规格调整：

```yaml
apiVersion: kubelet.config.k8s.io/v1beta1
kind: KubeletConfiguration
cpuManagerPolicy: static
kubeReserved:
  cpu: "1"
  memory: "1Gi"
systemReserved:
  cpu: "500m"
  memory: "1Gi"
```

如果希望系统进程固定使用某几颗核，可以改用显式列表。`reservedSystemCPUs` 与按数量预留同时出现时，以显式列表为准：

```yaml
apiVersion: kubelet.config.k8s.io/v1beta1
kind: KubeletConfiguration
cpuManagerPolicy: static
reservedSystemCPUs: "0-1"
```

改完配置后启动 kubelet，再确认进程参数或配置文件里已经是 `static`：

```bash
ps -ef | grep '[k]ubelet'
# 若集群把配置落在默认路径，也可以直接看文件
grep -n cpuManagerPolicy /var/lib/kubelet/config.yaml
```

不同发行版的 kubelet 配置路径可能不同。以节点上实际的启动参数和配置文件为准。

### 已有节点：先腾空，再清状态，再改策略

CPU 管理器策略只在 kubelet 创建新 Pod 时生效。已经在节点上跑着的 Pod 仍保持创建时的 CPU 分配。要把这些 Pod 纳入 `static` 策略，需要在策略生效后重建它们。官方要求按下面的顺序改已有节点。跳过删除状态文件这一步时，kubelet 会因为检查点里的旧策略与新配置不一致而反复退出。

![已有节点更改 CPU 管理器策略](/assets/images/202612/k8s-cpu-pin-policy-change.png){: width="960" }
*图：已有节点从 none 改到 static 时，必须先腾空并停止 kubelet，再删除旧的 CPU 管理器状态文件。*

按节点逐台执行：

1. **腾空节点。** 先把业务 Pod 迁走，避免改策略期间节点上还留着旧的 CPU 分配。

   ```bash
   kubectl drain <node-name> --ignore-daemonsets --delete-emptydir-data
   ```

2. **停止 kubelet。**

   ```bash
   systemctl stop kubelet
   ```

3. **删除旧的 CPU 管理器状态文件。** 默认路径是 `/var/lib/kubelet/cpu_manager_state`。如果改过 kubelet 的 `--root-dir`，文件在配置的 root-dir 下。路径不确定时，查看 `journalctl -u kubelet` 的报错，里面会写出 kubelet 正在读取的检查点路径。删除这个文件，是为了清掉 CPU Manager 维护的旧状态，避免新策略生成的 cpu-set 与旧记录冲突。

   ```bash
   rm -f /var/lib/kubelet/cpu_manager_state
   ```

4. **编辑 kubelet 配置，把 CPU 管理器策略改成目标值。** 已有节点同样要把 `--cpu-manager-policy` 设为 `static`，并保证预留 CPU 大于 0。

5. **启动 kubelet。**

   ```bash
   systemctl start kubelet
   systemctl status kubelet
   ```

kubelet 恢复正常后，再让节点重新接收 Pod：

```bash
kubectl uncordon <node-name>
```

如果跳过删除状态文件，kubelet 日志里通常会出现下面这类错误，进程随后进入反复退出：

```text
could not restore state from checkpoint: configured policy "static" differs from state checkpoint policy "none", please drain this node and delete the CPU manager checkpoint file "/var/lib/kubelet/cpu_manager_state" before restarting Kubelet
```

节点上线后的 CPU 集合如果发生变化，例如热插拔或关闭了部分核，也要再次腾空节点，并删除 `cpu_manager_state`，让 CPU Manager 按新的在线 CPU 重建状态。CPU Manager 不支持在运行期间动态上下线 CPU。

> 已有节点改策略会影响这台机器上的全部业务 Pod。先确认集群里还有足够的剩余容量接住被驱逐的副本，再逐台 drain。
{: .prompt-warning }

## 把 Pod 定义成 Guaranteed {#guaranteed-pod}

Kubernetes 在创建 Pod 时写入 QoS 类，这个类在 Pod 的整个生命周期里保持不变。要把资源改成另一种 QoS，控制面通常会拒绝这次更新。绑核场景下，应在第一次提交清单时就把 Guaranteed 条件写全。

QoS 类为 `Guaranteed` 的 Pod 需要同时满足下面四条。初始化容器、边车容器和业务容器都算在内；临时容器不能声明资源，因此不受这些约束限制。

- Pod 中的每个容器都必须指定内存限制和内存请求。
- 对 Pod 中的每个容器，内存限制必须等于内存请求。
- Pod 中的每个容器都必须指定 CPU 限制和 CPU 请求。
- 对 Pod 中的每个容器，CPU 限制必须等于 CPU 请求。

官方说明见 [创建一个 QoS 类为 Guaranteed 的 Pod](https://kubernetes.io/zh-cn/docs/tasks/configure-pod-container/quality-service-pod/#%E5%88%9B%E5%BB%BA%E4%B8%80%E4%B8%AA-qos-%E7%B1%BB%E4%B8%BA-guaranteed-%E7%9A%84-pod)。如果某个容器只写了 CPU 或内存的 limit、没有写 request，Kubernetes 会把 request 补成与 limit 相同的值，这个 Pod 仍可能成为 Guaranteed。

### 能绑核的最小清单

下面这个 Pod 满足 Guaranteed，并且业务容器申请了 2 个完整核心。节点已经启用 `static`、并且共享池里还剩至少 2 颗可独占 CPU 时，`game-server` 会拿到 2 颗独占 CPU。

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: game-server-pinned
spec:
  containers:
  - name: game-server
    image: registry.example.com/game-server:1.0.0
    resources:
      requests:
        cpu: "2"
        memory: "4Gi"
      limits:
        cpu: "2"
        memory: "4Gi"
```

`cpu: "2"` 和 `cpu: "2000m"` 都表示 2 个完整核心。`cpu: "1.5"` 和 `cpu: "1500m"` 都是小数核。

### Guaranteed 且 CPU 为小数核的清单

下面这个 Pod 的 request 等于 limit，QoS 类是 `Guaranteed`。CPU 写成了 `1500m`，CPU Manager 会把它放进共享池。

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: guaranteed-but-fractional
spec:
  containers:
  - name: game-server
    image: registry.example.com/game-server:1.0.0
    resources:
      requests:
        cpu: "1500m"
        memory: "4Gi"
      limits:
        cpu: "1500m"
        memory: "4Gi"
```

多容器 Pod 要把每个容器都写成 request 等于 limit。业务容器即使申请了整数核，只要旁边的日志边车少写了内存 limit，整个 Pod 就会变成 `Burstable`，业务容器也拿不到独占 CPU。

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: game-server-with-sidecar
spec:
  containers:
  - name: game-server
    image: registry.example.com/game-server:1.0.0
    resources:
      requests:
        cpu: "2"
        memory: "4Gi"
      limits:
        cpu: "2"
        memory: "4Gi"
  - name: log-agent
    image: registry.example.com/log-agent:1.0.0
    resources:
      requests:
        cpu: "1"
        memory: "256Mi"
      limits:
        cpu: "1"
        memory: "256Mi"
```

上面这份清单里，两个容器都满足 Guaranteed 条件，并且 CPU 都是整数核，所以两个容器都可以分别拿到独占 CPU。如果 `log-agent` 并不需要独占核，仍必须把它写成 Guaranteed 所要求的 request 等于 limit；它的 CPU 若写成 `100m`，这个边车自己会留在共享池，业务容器在 Pod 仍为 Guaranteed 的前提下仍可绑核。

创建之后，先确认 QoS 类：

```bash
kubectl get pod game-server-pinned -o jsonpath='{.status.qosClass}{"\n"}'
```

输出应为：

```text
Guaranteed
```

## 确认 Pod 真的绑上了 {#verify}

清单写成 Guaranteed、节点也改成了 `static` 之后，还要进到运行中的容器里看 cpuset。绑核结果写在 cgroup 的 CPU 集合里，YAML 只说明申请条件，容器里的 CPU 集合才是分配结果。

### 先看节点用的是哪一代 cgroup

在节点上执行：

```bash
stat -fc %T /sys/fs/cgroup/
```

- 输出 `cgroup_root` 或 `tmpfs`，节点使用 cgroup v1。
- 输出 `cgroup2fs`，节点使用 cgroup v2。

### 进容器读 cpuset

进入目标容器后，按 cgroup 版本读取 CPU 集合。

cgroup v1：

```bash
cat /sys/fs/cgroup/cpuset/cpuset.cpus
```

cgroup v2 的统一层级里，文件直接放在 `/sys/fs/cgroup/` 下：

```bash
cat /sys/fs/cgroup/cpuset.cpus.effective
```

如果容器里没有上述路径，再读进程自己的允许 CPU 列表，这个字段在两代 cgroup 上都可用：

```bash
grep Cpus_allowed_list /proc/self/status
```

判断时同时看两件事：

1. 列表里的 CPU 个数等于该容器声明的整数 request。`4-5` 表示 2 颗核，`2,7,9` 表示 3 颗核。
2. 列表是节点 CPU 的一个子集。如果一台 32 核机器上，申请 2 核的容器仍读到 `0-31` 或共享池的完整范围，说明这个容器还没有被绑到独占核上。

例如业务容器申请 `cpu: "2"`，绑核成功时可能看到：

```text
8-9
```

这里有 2 个序号，与 request 的核心数一致。cgroup v1 节点上，进 Pod 内执行 `cat /sys/fs/cgroup/cpuset/cpuset.cpus`，序号个数等于指定的 request 数量，就可以认为已经绑核。在 cgroup v2 节点上，把路径换成 `cpuset.cpus.effective`。

也可以从节点上直接读容器 cgroup。下面以 systemd cgroup driver 和 containerd 为例，Pod UID 里的 `-` 要换成 `_`：

```bash
# cgroup v1
cat /sys/fs/cgroup/cpuset/kubepods.slice/kubepods-pod<pod-uid>.slice/cri-containerd-<container-id>.scope/cpuset.cpus

# cgroup v2
cat /sys/fs/cgroup/kubepods.slice/kubepods-pod<pod-uid>.slice/cri-containerd-<container-id>.scope/cpuset.cpus.effective
```

Pod UID 和容器 ID 可以这样取：

```bash
kubectl get pod game-server-pinned -o jsonpath='{.metadata.uid}{"\n"}'
kubectl get pod game-server-pinned -o jsonpath='{.status.containerStatuses[0].containerID}{"\n"}'
```

容器 ID 输出通常带有 `containerd://` 前缀，读 cgroup 路径时去掉这段前缀。

> `/var/lib/kubelet/cpu_manager_state` 是 CPU Manager 的检查点。官方维护者建议把观测放在容器的 cpuset 或 `/proc/self/status` 上，核对绑核结果时读这两处即可。
{: .prompt-info }

## 使用示例：从改节点到核对结果 {#walkthrough}

下面按一台已有节点、一个 2 核游戏服 Pod 的顺序走一遍。假设节点名是 `worker-01`，节点有 16 颗 CPU，预留 2 颗给系统。

1. 确认当前策略仍是默认的 `none`，并记下节点可分配 CPU。

   ```bash
   kubectl describe node worker-01 | sed -n '/Capacity:/,/Allocatable:/p'
   ps -ef | grep '[k]ubelet'
   ```

2. 按上一节的五步，把 `worker-01` 的策略改成 `static`，删除 `cpu_manager_state` 后重新启动 kubelet，再 `uncordon`。

3. 提交 Guaranteed 且 CPU 为 `"2"` 的 Pod，并确认它被调度到 `worker-01`。

   ```bash
   kubectl apply -f game-server-pinned.yaml
   kubectl get pod game-server-pinned -o wide
   kubectl get pod game-server-pinned -o jsonpath='{.status.qosClass}{"\n"}'
   ```

4. 进入容器，按节点的 cgroup 版本读取 CPU 集合。

   ```bash
   kubectl exec -it game-server-pinned -- cat /sys/fs/cgroup/cpuset/cpuset.cpus
   # 若上一条提示文件不存在，改用：
   kubectl exec -it game-server-pinned -- cat /sys/fs/cgroup/cpuset.cpus.effective
   kubectl exec -it game-server-pinned -- grep Cpus_allowed_list /proc/self/status
   ```

5. 看到恰好 2 个 CPU 序号后，再对照业务指标。绑核的收益通常出现在 P99 延迟、CPU 缓存命中和限流次数上。平均值变好、长尾不动时，还要继续查锁竞争、NUMA 远端内存和日志边车是否仍在共享池里抢核。

如果第 4 步读到的仍是一大段连续核号，回到三道门逐项查：节点策略、QoS 类、CPU 是否为整数。三道门都通过而 cpuset 仍不对时，再查这个 Pod 是不是在改策略之前就已经创建，以及节点上可独占的 CPU 是否已经分完。

## 最佳实践 {#best-practices}

1. **先定节点池，再改业务清单。** 把需要绑核的节点单独做成一组，统一打开 `static` 并预留系统 CPU。普通在线服务继续留在 `none` 节点上，避免所有业务都改成整数核 Guaranteed，把集群装箱率打下去。
2. **CPU 按完整核心申请。** 需要绑核的容器使用 `1`、`2`、`4` 这类整数。监控显示长期只用 1.3 核时，先看能否把热点线程收成 2 个完整核，再决定要不要绑核。
3. **内存和边车一起写成 Guaranteed。** 每个容器的 CPU、内存都要 request 等于 limit。漏掉一个 init 容器或边车，整个 Pod 的 QoS 会掉到 Burstable。
4. **给系统留下明确的核。** `static` 要求预留 CPU 大于 0。延迟敏感的节点更适合用 `reservedSystemCPUs` 划出固定核，必要时再打开 `strict-cpu-reservation`，避免共享池里的 Pod 把系统核吃满。
5. **已有节点按官方五步改策略。** drain、停 kubelet、删 `cpu_manager_state`、改配置、启动 kubelet。新节点在 TKEx-IEG 上通过节点模板写入 kubelet 自定义参数，保证节点第一次接业务 Pod 时已经是 `static`。
6. **用 cpuset 验收，再用业务指标验收。** 先确认 CPU 个数等于 request，再比较绑核前后的 P99、限流和上下文切换。YAML 改完之后，仍以容器里的 cpuset 作为绑核是否生效的证据。
7. **超线程机器上考虑整颗物理核。** 默认的 `static` 策略可能把一颗物理核上的两个逻辑核分给不同容器。Kubernetes 1.33 起，`full-pcpus-only` 已是默认可见的稳定选项，打开后 CPU Manager 只分配完整物理核；容器的 CPU 申请必须能被完整物理核满足，否则 Pod 会因 `SMTAlignmentError` 失败。

打开 `full-pcpus-only` 的配置示例：

```yaml
apiVersion: kubelet.config.k8s.io/v1beta1
kind: KubeletConfiguration
cpuManagerPolicy: static
cpuManagerPolicyOptions:
  full-pcpus-only: "true"
reservedSystemCPUs: "0-1"
```

更改 `cpuManagerPolicyOptions` 之后，同样要按“腾空节点、停止 kubelet、删除状态文件、启动 kubelet”的顺序让新选项生效。

## 注意事项 {#notes}

- **策略变更不会追溯旧 Pod。** 节点改成 `static` 之后，已经在跑的 Pod 仍保持创建时的 CPU 分配。需要绑核的工作负载要重建 Pod，让 kubelet 按新策略重新分配。
- **独占 CPU 的数量有上限。** 可独占的核数等于节点 CPU 总量减去预留量。整数核 Guaranteed 容器如果申请的核数超过剩余独占核，Pod 会因为节点资源不足而无法在这台机器上完成分配。
- **小数核 Guaranteed 不会绑核。** `700m`、`1.5`、`1500m` 都可以让 Pod 成为 Guaranteed，CPU Manager 仍把这些容器放进共享池。
- **Burstable 容器留在共享池。** `requests.cpu: "1"` 且 `limits.cpu: "2"` 的 Pod 是 Burstable，即使 limit 是整数，容器也留在共享池。
- **默认独占仍允许系统进程使用这些核。** 未额外隔离时，kubelet 和容器运行时仍可在独占核上运行。对中断和系统抖动特别敏感的负载，需要在节点上再做 CPU 隔离，并同时改 Pod 清单。
- **原地调整 Guaranteed Pod 的 CPU 默认会被拒绝。** 在 `static` 节点上，kubelet 默认把这类原地变更视为不可行。需要原地扩缩独占 CPU 时，要核对该集群版本是否启用了相应特性，并以官方文档为准。
- **状态文件路径可能不在默认位置。** 改过 `--root-dir` 的节点，到配置的 root-dir 下找 `cpu_manager_state`。删除前先停 kubelet，避免进程把旧状态重新写回去。
- **绑核会降低节点装箱弹性。** 独占核不能再分给其他容器。节点上 Guaranteed 整数核 Pod 变多之后，Burstable 工作负载只能挤在更小的共享池里，调度失败和共享池争抢都会增加。

常见现象可以按下面这张表往回查：

| 现象 | 先核对什么 |
| :--- | :--- |
| kubelet 反复退出，日志提到 checkpoint policy | 是否在未删除 `cpu_manager_state` 的情况下改了策略 |
| Pod 是 Guaranteed，cpuset 仍是一大段核号 | 该容器 CPU 是否为整数；节点策略是否已是 `static`；Pod 是否在改策略之后新建 |
| Pod 变成 Burstable | 是否有容器漏写 request/limit，或 request 与 limit 不相等 |
| Pod 一直 Pending | 目标节点剩余可独占 CPU 是否小于该 Pod 的整数申请 |
| 打开 `full-pcpus-only` 后 Pod 失败，消息含 `SMTAlignmentError` | 容器 CPU 申请能否被完整物理核满足 |

## 参考资源 {#references}

### 官方文档

1. [控制节点上的 CPU 管理策略](https://kubernetes.io/zh-cn/docs/tasks/administer-cluster/cpu-management-policies/) — `none` / `static`、更改策略的五步、状态文件路径和 crashloop 报错
2. [Control CPU Management Policies on the Node](https://kubernetes.io/docs/tasks/administer-cluster/cpu-management-policies/) — 英文原文，信息通常新于中文页
3. [配置 Pod 的服务质量](https://kubernetes.io/zh-cn/docs/tasks/configure-pod-container/quality-service-pod/) — Guaranteed / Burstable / BestEffort 的判定条件与示例
4. [Resource managers](https://kubernetes.io/docs/concepts/policy/node-resource-managers/) — CPU Manager 与 Topology Manager 的分工，以及 `static` 策略选项
5. [Reserve Compute Resources for System Daemons](https://kubernetes.io/docs/tasks/administer-cluster/reserve-compute-resources/) — `kubeReserved`、`systemReserved` 与 `reservedSystemCPUs`

### 站内延伸阅读

- [Kubernetes in Action]({% post_url 2022-07-31-k8s-in-action %}) — 调度、资源 request / limit 与 QoS 驱逐顺序
- [Kubernetes ConfigMap 完全指南]({% post_url 2026-03-25-kubernetes-configmap %}) — 同一套集群里的配置管理写法
- [C++ 程序性能优化]({% post_url 2026-11-19-cpp-performance-optimization %}) — 缓存、测量口径和优化顺序，可与绑核后的延迟对比一起看
