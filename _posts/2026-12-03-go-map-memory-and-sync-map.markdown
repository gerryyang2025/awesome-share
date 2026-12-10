---
layout: post
title: "Go map 删除之后，内存去了哪里？"
date:   2026-12-03 15:27:00 +0800
last_modified_at: 2026-12-03 16:22:25 +0800
description: "通过两个可复现的 Go 实验，观察删除和重建对堆内存与遍历耗时的影响，并比较普通 map、加锁的 map 和 sync.Map 的适用场景。"
categories: GoLang
tags:
  - GoLang
  - Performance
  - Concurrency
---

* Do not remove this line (it will not be displayed)
{:toc}

两张 map 都只有 32 个键，键和值也完全相同。一张从头到尾只装过这 32 项，另一张曾装过 32,768 项，后来删掉了绝大部分。**对两张表调用 `len` 会得到同一个数，逐项遍历需要的时间却可能相差很大**。

长期运行的实例索引也会遇到类似的选择。批量下线后，保留旧表等待下一次高峰，还是把剩余记录搬进小表？如果读取和更新同时发生，又该怎样让读者拿到一份一致的列表？

## 删除 99 万项，再用剩下的 1 万项重建

在 Go 1.24.1、macOS ARM64 上运行下面的程序。每个键都指向一个独立的 64 字节对象，程序在写满、删除、重建三个时刻分别完成一次 GC，再读取整个进程的 Go 堆指标 `HeapAlloc`。这样既能看到值对象何时回收，也能估算保留旧索引的代价。

![GC 后的 HeapAlloc 在写入 100 万项时为 97.3 MiB，删除至 1 万项后为 36.9 MiB，用相同的 1 万项重建后为 1.1 MiB。](/assets/images/202612/go-map-heap.png){: width="760" }
*三次采样来自同一进程。后两次保留完全相同的键和值对象。*

两段下降各有原因。删除 99 万项后，`HeapAlloc` 从 **97.3 降到 36.9 MiB**。消失的约 60.4 MiB，恰好与 99 万个 64 字节对象的总大小接近。再把剩下的键和值指针复制到新 map，`HeapAlloc` 降到 **1.1 MiB**。这一次保留的值一个都没少，节省的约 35.8 MiB 主要来自用小表替换了旧表。

将下面的程序保存为 `main.go`，执行 `go run main.go` 即可复现。`runtime.KeepAlive` 保证采样期间 map 一直可达。这里主动触发 GC 是为了在相同条件下比较数据。具体字节数会随工具链、平台和进程内其他分配变化。

```go
package main

import (
	"fmt"
	"runtime"
)

type index map[int]*[64]byte

func sample(stage string, m index) {
	// 三个阶段都在 GC 完成后采样，HeapAlloc 统计整个进程的 Go 堆。
	runtime.GC()
	var stats runtime.MemStats
	runtime.ReadMemStats(&stats)
	fmt.Printf("%-8s len=%7d  HeapAlloc=%.1f MiB\n",
		stage, len(m), float64(stats.HeapAlloc)/(1<<20))
	// 将 m 的存活期延长到采样结束，避免最后一次测量漏掉这张表。
	runtime.KeepAlive(m)
}

func main() {
	const peak, keep = 1_000_000, 10_000
	m := make(index, peak)
	// 每个键独占一个数组，删除该键就会移除对数组的最后一个引用。
	for id := 0; id < peak; id++ {
		m[id] = new([64]byte)
	}
	sample("peak", m)

	for id := keep; id < peak; id++ {
		delete(m, id)
	}
	sample("delete", m)

	// 新表复用剩余数组的指针。替换 m 后，旧表的存储就可以被 GC 回收。
	next := make(index, len(m))
	for id, value := range m {
		next[id] = value
	}
	m = next
	sample("rebuild", m)
}
```
{: file="main.go" }

## `delete` 删除了什么

在实验的 `m[id]` 中，表的槽位保存一个指针，指针指向单独分配的 64 字节对象。`delete(m, id)` 删除键值关联，也就移除了这条引用。如果其他索引、快照或正在处理的请求仍持有同一个指针，GC 就要继续保留详情对象。如果值改成内联存储的 `[64]byte`，这 64 字节本来就在槽位中，删除时也就没有一个独立的值对象可供回收。[Go 语言规范 · Deletion of map elements](https://go.dev/ref/spec#Deletion_of_map_elements) · [Go GC 指南](https://go.dev/doc/gc-guide)

### 图解 map 的扩容、删除与重建

以 Go 1.24.1 默认的 Swiss Table 实现为例。从 `make(map[string]*Record)` 开始，最初 8 个键可以直接放进一个槽位组。插入第 9 个不同的键时，运行时分配一张有两个组的表，把原有条目重新散列到新表中，再写入新键。对于更大的 map，运行时根据哈希前缀从目录中选择一张表；选中的表需要扩容时，可以单独扩大，达到大小上限时再分裂为两张表。[Go 1.24.1 源码 · 小 map 第一次扩容](https://github.com/golang/go/blob/go1.24.1/src/internal/runtime/maps/map.go#L600-L635) · [Go 官方博客 · Swiss Table 的增量扩容](https://go.dev/blog/swisstable#incremental-growth)

![Go 1.24.1 map 的目录、哈希表、槽位组和控制字节。从 8 个键增加到 9 个时，表从 8 个槽位扩到 16 个。删除到只剩 2 个键后仍保留 16 个槽位，显式重建后新表只需 8 个槽位。](/assets/images/202612/go-map-growth.png){: width="960" }
*字母代表键，槽位位置用于示意。删除到只剩 A 和 H 时，旧表仍引用两个槽位组。*

图中最后两行的 `len(m)` 都是 2。在删除这一步，失去最后一个引用的值对象已经可以被 GC 回收，但两个槽位组仍可供后续插入复用。只有把 A、H 及其值指针复制到新表、切换引用，并等到旧表不再可达，GC 才能回收旧表的存储。这也解释了前面实验中删除和重建后出现的两次堆内存下降。

| 操作 | 业务代码能观察到什么 | 适用情形 |
| --- | --- | --- |
| `delete(m, id)` | 指定键消失，其他键仍可用 | 单个实例下线，后续注册可复用表空间 |
| `clear(m)`（Go 1.21 起） | 所有键消失，指向同一个 map 的其他变量也会看到空表。规范没有承诺收缩底层存储 | 清空一轮数据，很快还会写入相近规模 |
| `m = nil` 或换成新表 | 只改变变量 `m` 的指向。只要还有人引用旧表，旧表就继续存活 | 整张索引到期，可以整体丢弃。若还需写入，先初始化新表 |
| `make` 新表并复制存活项 | 新表保留需要的键值。最后一个旧表引用消失后，GC 才能回收旧表 | 一次峰值过去，少量记录还会长期保留 |

`make(map[K]V, n)` 的 `n` 是预计条目数，`len(m)` 返回当前条目数。Go 没有提供读取 map 底层容量的 `cap(m)`。对低谷期只剩 1 万项的索引，用 `len(m)` 估计新表大小，比沿用 100 万的历史峰值更合适。[Go 语言规范 · Map types](https://go.dev/ref/spec#Map_types) · [Go 语言规范 · Clear](https://go.dev/ref/spec#Clear)

## 两个 Go issue 讨论的是不同的负载

**峰值过去，键数长期处于低位。** Go issue #20135 讨论删除大量元素后能否自动缩小底层表。报告者的生产程序维护多张超过百万条目的 map，曾遇到 OOM。Go 贡献者给出的做法是新建 map，再复制仍然有效的条目，正如前面的实验。2026 年 11 月，issue 又关联了一个尝试在删除时缩小稀疏大表的变更。工程上可依赖的是 `delete` 的语言语义，具体内存收益应在服务实际使用的 Go 版本上测量。[Go issue #20135](https://github.com/golang/go/issues/20135)

**键数基本持平，但每轮都换一批键。** Go issue #16070 的报告来自 **Go 1.6.2**。测试程序预分配一个 `map[uint64]bool`，heap profile 在 `make` 所在行记录了约 176 MB。随后程序反复插入随机键、删除旧键，元素总数大致稳定。报告者观察到，运行约 700 轮后，数小时内进程的堆从不足 500 MB 增至约 1 GB。这些数字来自该 issue 的复现程序。[Go issue #16070 的代码与两次 heap profile](https://github.com/golang/go/issues/16070)

当时的实现使用主桶和链式溢出桶。随机键反复更替，可能在越来越多的主桶上留下溢出桶。2016 年的修复让溢出桶的数量也能触发迁移。当溢出桶积累到一定程度时，运行时把条目迁移到相同大小的主桶数组，旧溢出桶随后可被回收。面对键数稳定、键却频繁更替的负载，可以用实际采用的 Go 版本复现，再根据堆剖析判断哪些分配持续存活。[修复提交和实测结果](https://github.com/golang/go/commit/9980b70cb460f27907a003674ab1b9bea24a847c)

Go 1.24 默认改用基于 **Swiss Table** 的内置 map。这个实现把槽位组织成组，每组 8 个槽位，用控制字记录状态。查找沿探测路径前进，遇到空位可以停止。删除时，如果把槽位直接改成空位会让后续查找过早停止，实现就留下删除标记（tombstone），其余情况可以直接置空。这解释了为什么删除能切断对值的引用，同时仍保留一块可用于后续插入的表空间。[Go 官方博客 · Faster Go maps with Swiss Tables](https://go.dev/blog/swisstable) · [Go 1.24.1 的删除实现](https://github.com/golang/go/blob/go1.24.1/src/internal/runtime/maps/table.go#L436-L471)

![同样三个键分布在旧表的四个槽位组中，重建后一个槽位组就能容纳这三个键。](/assets/images/202612/go-map-scan-groups.png){: width="800" }
*深色槽位保存着键。旧表的空槽位组仍会增加遍历范围，重建后同样的键可以装进一个小表。图中布局用于说明原理。*

## 剩余键相同，遍历一次要多久？

用标准库构造三张 `map[int]int`，每张最终都只保存 0 到 31 这 32 个键，值等于键。每轮基准用 `range` 遍历整张表并把值相加。在 Go 1.24.1、macOS ARM64、Apple M1 Pro 上，以 `-cpu=1` 运行五次，每次的结果是平均每次遍历耗时，下表取这五个结果的中位数。

| map 的构造方式 | 一次完整遍历的耗时中位数 |
| --- | ---: |
| 写入 32,768 项，删除到 32 项，继续用旧表 | 27,028 ns |
| 从上面的旧表复制 32 项到新表 | 249.8 ns |
| 从一开始就只写入相同的 32 项 | 266.4 ns |

这次实验中，稀疏旧表遍历一次约需 27 µs，两张小表都在 0.25 µs 左右。三次遍历的求和结果都是 496。实验只计一次完整扫描的开销。对于主要按键查找的程序，可以把计时循环换成实际的查找操作，再评估重建是否值得。

<details markdown="1">
<summary>展开基准代码和复现命令（Go 1.24 及以上）</summary>

把下面的代码保存为 `scan_test.go`。`b.Loop()` 从第一次进入循环时开始计时，建表和删除的时间都在计时区间之外。

```go
package scan

import (
	"maps"
	"testing"
)

func BenchmarkScan(b *testing.B) {
	const peak, keep = 32_768, 32

	// 先写入 peak 项再删除，让 sparse 保留峰值时分配的表空间。
	sparse := make(map[int]int, peak)
	for k := range peak {
		sparse[k] = k
	}
	for k := keep; k < peak; k++ {
		delete(sparse, k)
	}

	// rebuilt 复制剩余项，small 直接写入相同的键值，作为始终只有 32 项的对照。
	rebuilt := make(map[int]int, keep)
	maps.Copy(rebuilt, sparse)
	small := make(map[int]int, keep)
	for k := range keep {
		small[k] = k
	}

	for _, tc := range []struct {
		name string
		m    map[int]int
	}{
		{"sparse", sparse},
		{"rebuilt", rebuilt},
		{"small", small},
	} {
		b.Run(tc.name, func(b *testing.B) {
			var sum int
			// 每轮遍历整张表并求和。建表和删除都在计时区间之外。
			for b.Loop() {
				sum = 0
				for _, v := range tc.m {
					sum += v
				}
			}
			if sum != keep*(keep-1)/2 {
				b.Fatalf("unexpected sum %d", sum)
			}
		})
	}
}
```
{: file="scan_test.go" }

```sh
# 跳过普通测试，以 GOMAXPROCS=1 将每组遍历基准各运行 5 次。
go test -run '^$' -bench '^BenchmarkScan$' -benchtime=300ms -count=5 -cpu=1 scan_test.go
```

</details>

### 把结果用到按服务查询的索引

假设一个服务注册表要回答“某个服务当前有哪些实例”。如果每次查询都遍历所有服务再按名称筛选，可以先按服务名组织索引，让读者直接找到该服务的成员表。如果单个服务经历大幅缩容，这张成员表本身也可能变得稀疏。前一项改动减少了无关服务带来的扫描，后一种情况才值得评估重建。

一种做法是在写入侧记录每张成员表自上次重建以来的峰值。删除后若成员数为零，就移除这一项服务索引。如果成员长期远少于峰值，且基准表明遍历已成为开销，可在写锁内把存活项复制到新 map、替换旧表，并以当前成员数作为下一轮的起点。触发条件取决于业务的读写频率和可接受的持锁时间。

## 线上怎样判断值不值得重建

1. **把业务规模和堆内存放在同一条时间线上。** 同时记录实例数、历史峰值、每分钟注册和下线次数，以及 GC 后的堆占用。键数在低位稳定，和键数持平却持续换键，是两种不同的测试负载。
2. **在相近负载下比较两份 heap profile。** 有了 `before.pb.gz`、`after.pb.gz`，可运行 `go tool pprof -top -inuse_space -base before.pb.gz after.pb.gz`。观察 map 创建或写入处、实例详情构造处，哪一处的存活字节增加。`inuse_space` 按分配位置估计仍在用的字节。`alloc_space` 还包含已经回收的分配，适合查分配压力。profile 能指向分配点，要找到谁还持有对象，还需检查索引、缓存和快照的生命周期。[runtime/pprof · Heap profile](https://pkg.go.dev/runtime/pprof#hdr-Heap_profile)
3. **把 RSS 与堆指标对照。** GC 回收对象后，运行时可以先留着空闲页供下一轮分配。进程 RSS 还包含栈、映射等其他常驻内存。如果 `HeapAlloc` 已下降而 RSS 仍高，查看 `HeapIdle - HeapReleased`，可以估计 Go 运行时仍保留、尚未归还给操作系统的空闲堆内存。[runtime.MemStats](https://pkg.go.dev/runtime#MemStats)

> 如果下一次高峰很快到来，保留旧表可以省下再次扩容的开销。如果索引在低位停留很久，而且堆剖析确认表空间占用显著，再在低峰期重建。迁移要扫描旧表，期间新旧两张表同时占用内存。在内存上限和查询 P99 延迟上都要留出余量。
{: .prompt-tip }

并发注册表还有一个容易漏掉的条件。最简单的安全重建是让**所有访问遵守同一把锁**，在写锁内完成遍历、复制和替换。如果先在读锁内复制、解锁，等拿到写锁才换表，两次加锁之间收到的注册就可能被旧副本覆盖。锁内扫描时间过长时，可以按服务分别管理索引，或从带版本的数据源生成不可变快照，在发布时校验版本。

## 普通 map、加锁的 map 和 sync.Map 怎样选

| 访问方式 | 适合的容器 | 决定选型的条件 |
| --- | --- | --- |
| 请求内临时索引，或单个 goroutine 独占 | `map[K]V` | 键值类型在编译期检查，直接读写即可 |
| 配置加载后由多个 goroutine 只读 | 安全发布后的 `map[K]V` | 初始化完成后再交给读者，发布后表和读者使用的值都保持只读 |
| 注册、注销要同时改多个索引，或查询必须拿到同一时刻的列表 | `map[K]V` + `Mutex` / `RWMutex` | 一把锁覆盖完整业务操作。用读锁复制快照，可在解锁后排序和编码 |
| 某个键只写一次，随后反复读取，例如缓存编译好的正则 | `sync.Map` | 按键发布和查找，`LoadOrStore` 可以原子地确定该键采用哪个值 |
| 多个 goroutine 长期更新基本不重叠的键集合 | 可选 `sync.Map` | 各键独立，跨键无需协调。用实际键分布和并发度衡量锁竞争 |

普通 map 可供多个 goroutine 并发只读。一旦有写入，同一张表的读取、写入和遍历都需要同步，即使操作的是不同键。`sync.Map` 则允许多个 goroutine 并发调用它的方法，零值可直接使用，首次使用后不可复制。它的接口使用 `any`，取值时需要维护类型约定。存入指针时，对指针所指对象的后续修改仍需自行同步。Go 标准库把表格最后两行列为 `sync.Map` 特别优化的场景。Go 1.24 还替换了它的底层实现，评估性能时要固定工具链版本。[Go 官方博客 · Maps and concurrency](https://go.dev/blog/maps#concurrency) · [sync.Map 文档](https://pkg.go.dev/sync#Map) · [Go 1.24 发布说明](https://go.dev/doc/go1.24#syncpkgsync)

例如，一组已知路由反复使用相同的正则表达式。下面的缓存只在未命中时编译，发布后所有调用者复用同一个结果。

```go
type patternCache struct {
	entries sync.Map // string -> *regexp.Regexp
}

func (c *patternCache) get(pattern string) (*regexp.Regexp, error) {
	if re, ok := c.entries.Load(pattern); ok {
		return re.(*regexp.Regexp), nil
	}
	// 多个 goroutine 同时未命中时，可能各自编译一次相同的表达式。
	compiled, err := regexp.Compile(pattern)
	if err != nil {
		return nil, err
	}
	// 如果已有其他调用先存入结果，actual 指向先存入的对象。
	actual, _ := c.entries.LoadOrStore(pattern, compiled)
	return actual.(*regexp.Regexp), nil
}
```

两个 goroutine 同时首次查询同一条路由时，可能各自完成一次编译，`LoadOrStore` 保证二者拿到最终存入的同一个对象。如果构建过程本身也需要按键合并，可以使用 `singleflight`。这个示例假定路由集合有界。如果键来自持续变化的用户输入，换成 `sync.Map` 也仍然需要设计淘汰策略。[sync.Map.LoadOrStore](https://pkg.go.dev/sync#Map.LoadOrStore) · [站内文章 · singleflight 如何合并重复请求]({% post_url 2026-05-08-singleflight-intro-and-usage %})

以实例列表为例，如果读者需要某一时刻的完整成员，写方可以在同一把锁下更新成员和版本号，读方持读锁复制二者后再释放锁。只要结果中还引用可变对象，就要明确对象的同步方式。允许并发修改时，`sync.Map.Range` 可能组合出不同时间点的值。如果操作只需要按 ID 读取一个已发布的不可变对象，就可以单独比较 `sync.Map.Load` 与加读锁查询的成本。[sync.Map.Range 的遍历语义](https://pkg.go.dev/sync#Map.Range)

## 参考资源

- [Go 语言规范](https://go.dev/ref/spec#Map_types) · [Faster Go maps with Swiss Tables](https://go.dev/blog/swisstable)
- [删除后缩表 #20135](https://github.com/golang/go/issues/20135) · [反复换键时的历史缺陷 #16070](https://github.com/golang/go/issues/16070)
- [sync.Map](https://pkg.go.dev/sync#Map) · [Go GC 指南](https://go.dev/doc/gc-guide) · [站内文章 · Go 性能分析与 pprof]({% post_url 2023-05-31-go-performance-in-action %})
