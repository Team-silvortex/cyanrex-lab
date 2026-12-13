# 当前能力网络与张量语境

[English](../en/current-capability-network.md)

本轮于 **2026-12-07** 对源码 **0.7.2** 重新校准，固定基准提交为
`407ce4c4ed176b3f2dc4531bde5951b9b80bd0bc`，并明确包含**工作区覆盖层**。
评审时，覆盖层包括当时尚未提交的 Runner 作业 DTO／队列／执行器与独立签名时钟迁移。
0.7.3 收录此快照，不改变其评审日期、源码语境、坐标或评分。所记工作区状态描述该次评审，
不是当前提交状态；源码收录不把它转化为新测试运行、发布制品核验、远端 CI 结果或部署验收。

[Schema 2 清单](../current-capability-network.json) 是机器可读的当前图。
本文解释其读法，不建立第二套业务事实库。
[架构地图](architecture-map.md) 负责源码职责，
[平台网络](platform-network.md) 保留组件细节连接及其历史实施阶段。

## 与 Space 张量系统范式的关系

本轮采用 [Space TS 总纲](https://chatgpt.com/space/page_f50918e58ea8819183fbebdc4a4d3bb1)
第 20 节提出的项目本地事实权威边界：
Cyanrex 对自身实现、权限、持久化和验收证据负责。
跨项目张量系统（TS）描述项目间的关系与依赖；
它不替代 Cyanrex 授权检查，也不另建 Task、身份或收据事实库。

这是**项目本地投影**，不是修改团队总纲或产品模型。
TS 依赖标签 **E04**、**E05**、**E11** 在本图中仍为待定关系。
出现标签不代表共享协议、权限委托、已支持适配器、运行连接或跨产品验收已经成立。
具体对端契约仍需单独评审。

[Cyanrex 设计演进](https://chatgpt.com/space/page_df9d171ac64c819198eda0399c8929ed)
提供项目设计语境，不证明提议的依赖或权限已经实现。

长期[下一代架构](next-architecture.md) 仍是包含带日期实现对照的提案。
其中历史实施描述不是当前清单，也不会被改写成通过记录。

## 每个坐标回答六个问题

原来的架构 × 功能 × 实现视角仍有价值，但必须补足语境：

| 问题 | 必须记录的内容 |
|---|---|
| 架构 | 哪个职责拥有能力，而不只是代码位于哪个目录？ |
| 功能 | 支持哪个有界的用户或运维动作？ |
| 实现 | 哪个当前源码入口与证据支撑这条特定断言？ |
| 平面 | 教学应用、本地编辑器、私有宿主、显式库、运维工具还是未接通目标？ |
| 行为者 | 人、教师／学生、运维者、AI 宿主、Runner 工作节点或未信任／已配对节点？ |
| 权威与持久化 | 谁授权动作，哪些事实能够保留，谁负责其提交？ |

这些是稀疏坐标，不要求人为制造所有排列组合。
同一实现可以处于不同语境，权限却不会随它自动转移。
未实现边界需要显式记录；没有观察不等于负面测试结果。

### 成熟度是向量，不能平均

**D / C / V / O** 分别保留：实现深度、接通、验证和运行。
契约定义完整不代表已经接通；工具接通也可能没有部署运维证据。
应结合清单中的有界刻度与证据阅读，不能相加成为完成百分比。

- **D** 区分仅设计、显式契约、功能实现和带边界防护／回归源码的实现，不代表运行授权。
- **C** 区分缺失连接、显式组合及既有产品／工具连接。
- **V** 描述实际复核的证据；源码或测试定义不等于执行通过。
- **O** 在未重新评估运维成熟度时为 `null`；未知不是零，也不是失败。

当前源码投影中 D 为 0–3，C 不高于 2，V 不高于 1，全部 O 保持 `null`。
证据标签 `D / I / R / A / X / F` 属于 `evidence.kind`；其中 `D` 不是实现深度分 `scores.D`。
标签名称或所引用的历史记录，都不会自动提升成熟度分数。

本轮只复核源码与结构；V 不代表新执行了模块、浏览器、SQL、TLS、内核或部署测试。
历史运行保留日期和精确范围。
不能平均子项分数、从组件通过推导整链通过，或把 ignored 测试算成通过。

## 三条不同的应用路径

| 路径 | 实际连接 | 边界 |
|---|---|---|
| 教学应用 | 既有浏览器 → AuthService／路由守卫 → 教学、遥测与执行 | 旧尝试／脚本不会自动成为通用 Task、Artifact 或 Run |
| 本地 Task 编辑器 | `/tasks/new` 与 `/editor` → Task 本地控制器 → 可选文本 → JSON 下载 | 页面内存，没有服务端保存或通用 Task 权限 |
| 显式私有平台宿主 | Linux loopback 明文／TLS CLI → 保留存储 → 专用 Session／Task／文本路由 | 显式配置，不是正常应用／SDK 切换、LAN 宿主或数据迁移 |

[正常 AppState](../../engine/src/state.rs) 和[正常路由](../../engine/src/application.rs)
仍组合教学 Engine，包括特权 Linux 工作。
导出通用存储不会将它挂载到该应用中。
教师权威仍限于领域内，包括单人模式的部署管理。

[私有宿主](../../engine/src/bin/cyanrex-platform/serve_loopback/mod.rs) 则先核对明确低权限进程
与原始已配置存储，再打开 loopback 监听器。
[工作区路由](../../engine/src/platform_http/workspace_router/mod.rs) 组合 Session、私有 Task
和选定文本能力；Task 绑定发布另行显式启用。
TLS 增加传输检查和 Secure Cookie，不增加跨所有者分享或 LAN 部署证明。

## 与 payload 类型无关的工作事实

[TaskSnapshot](../../engine/src/models/collaboration/work.rs) 的定义可为空，输入为精确 Artifact 引用。
工作不要求包含代码、调用领域评估器或执行 Run。
[冻结定义](../../engine/src/services/task_catalog/definitions.rs) 描述获准元数据，
不是安装领域包，也不是执行许可。
eBPF 教学包仍是受支持范例，不是平台组织中心，也不会因本次校准被删除。

[Artifact](../../engine/src/services/artifact_store/mod.rs) 保留不可变版本与摘要。
[Review 记录](../../engine/src/models/collaboration/review.rs) 固定目标／证据版本，并区分人类意见与规则结果。
一次检查成功不会接受 Task。
取消 Task 不会取消 Runner 作业，也不授权清理外部资源。

当前私有资源命令在原始[事务守卫](../../engine/src/services/auth_service/durable_source/private_work/authority.rs)
中由当前 Session 推导所有者。
可信直接存储接收可信归属信息，不是公共权限 API。
2026-12-07 的快照早于支持跨用户审阅和接纳的 [0.7.5 独立审阅路由](review-http.md)。

## 私有浏览器保存链已接通，但范围狭窄

显式 Session 页面可以列出／重开自有 Task，创建仅含标题的空手工 Draft，
并根据预期版本另行替换 manifest。
同时启用默认关闭的 UI／发布标志后，可保存固定文本槽，或显式读取后追加一项文本。
移除一个引用使用独立确认的 PUT，Artifact 文件保持不变。

[保存控制器](../../engine/src/bin/cyanrex-platform/session_ui/task-edit.js) 使用严格的
Artifact POST／201 与 Task PUT／200 收据。
后续失败时，已经确认的 Artifact 前缀可能保留；这不是整个草稿的单一事务。
冲突、拒绝或不确定结果会关闭尝试，不提供盲重试、自动接管、补偿删除或丢失尝试恢复。

[Next 本地控制器](../../frontend/src/features/tasks/useTaskDraftController.ts) 是另一条路径：
经确认导入和受控编辑后，只导出本地 JSON；其中 ID 不是服务端引用。
既有有界明文／前缀／隔离 TLS 证据，不代表 late-ACK／BFCache、安全 Cookie 部署、
正常 Next／SDK 保存桥或已部署 LAN 验收。

## 三种不同的 Agent

| 能力 | 当前实现 | 不代表 |
|---|---|---|
| 本地语义 GUI Agent | [Lese 草稿适配器](../../frontend/src/features/tasks/draftAgent.ts)：同源完整性固定 WASM、注册标题／新增文本控件及可撤销草稿授权 | 自主 AI 身份、服务端 Task 保存或完整平台语义协议 |
| 宿主拥有的 AI 工具桥 | [SDK 桥](../../sdk-js/src/agents/bridge.ts)：显式选工具、有界批次、逐变更审批 | 模型／供应商传输、秘密托管、持久委托或自主参与者 |
| 签名计算工作节点 | [Runner 执行器](../../engine/src/services/runner_agent_executor.rs)：经过认证的 probe 与 compile-check 作业 | AI 规划、通用持久 Run、远程内核加载或沙箱证明 |

因此不能把 Lese 全部列为未实现：本地草稿集成已经存在，但范围明确。
修改草稿或替换／撤销授权会隔离旧效果，已经应用的本地编辑可能保留。
这不是回滚，也不是跨客户端协作收据。
既有流程见[编辑器说明](editor.md#用-lese-整理当前草稿)。

## 已接通与缺失的路径

下图实线表示 2026-12-07 快照中的私有宿主路径，虚线表示当时尚未接通的路径。
这是源码拓扑示意，不是执行轨迹或验收报告。

```mermaid
flowchart LR
  UI[显式启用 Session 页面] --> S[当前 Session 与原始存储]
  S --> T[自有手工 Task]
  S --> A[私有文本 Artifact 版本]
  A --> P[独立预期版本 Task 替换]
  T --> P
  P -.-> G[显式分享与 reviewer grant]
  G -.-> R[版本绑定参与者 Review]
  R -.-> AC[显式 Task 接受]
```

已有独立[人类私有 Review 命令](../../engine/src/services/auth_service/durable_source/review_commands.rs)
可处理精确自有内容。
跨用户审阅需要单独授权。0.7.5 的独立路由为指定的两人接通了
**任务 → 明确分享和邀请 → 审阅指定版本 → 所有者接纳**，无需教学角色或运行记录。
平台宿主可以单独检查分享条件，也可以显式启用[组合路由](review-http.md)，在浏览器中分享和审阅。默认宿主未启用这些路由。

## 文件分发、联合节点与恢复仍然独立

[文件分发路由](../../engine/src/platform_http/file_distribution/mod.rs) 显式组合当前接收者的 manifest／chunk 命令。
受控分发能够校验、组装并保存到宿主选择的目标；这不挂载文件 UI／SDK，也不将文件附加到 Task。
持久续传、桌面交换和物理磁盘策略需要各自契约与证据。

[联合发现](federation-discovery.md) 产生未经验证的候选及兼容性观察；
[本地节点身份](federation-node-identity.md) 只创建／读取本地密钥材料。
远程证明 → 显式配对 → scoped workspace grant → 直连／穿透／中继传输仍未接通。
发现的地址、指纹或加密通道不等于内容权限。
自托管加密中继兜底是目标，不是当前运维传输能力断言。

Outbox、发布 intent、journal 和只读观察是各自独立的已实现辅助能力。
它们不证明通用持久业务事件投递、游标重放、进程重启恢复、多节点一致性或持久 Run 调度。
交付 Unknown 仍为 Unknown；当前元数据匹配不会重新生成历史提交收据。
恢复需要明确评审的命令。

## 当前覆盖层与证据纪律

**0.7.4** 增加 [R0 精确版本审阅委托意向](review-delegation-intent.md)。
[R1a／R1b／R1c 账本](review-delegation-store.md)保存意向和历史，可固定 SQL 来源。
所有者可查看和撤销本人的记录。[R1d 预检](review-delegation-intent.md)核对双方身份、
当前任务、已配置的根目录和指定版本的实际字节。0.7.5 的 R1e 命令允许所有者在独立账本中签发委托。[R2a 审阅者读取](review-delegation-store.md)允许指定审阅者通过引擎打开受委托的版本。所有者通过 [R2b](review-delegation-store.md) 明确邀请后，审阅者可提交一次意见供所有者查看。[R3](review-delegation-store.md) 记录原所有者依据当前通过意见对精确任务版本作出的接纳决定。[R4a](review-http.md) 通过独立 HTTP 路由为指定的两人接通这些命令。R4b1 可按需使用平台宿主原有存储做分享前检查。
0.7.6 的 R4b2 把两者接在一起，增加所有者分享、邀请和撤销页面。

**0.7.7（2026-12-12）** 的 R4b3 增加[回执页](review-http.md)，供审阅者提交意见、所有者接纳已通过的版本。
R4b4 和 R4b5 让审阅者从收件箱找到有效分享，所有者从发件箱跟进每条邀请的审阅和接纳进度。打开条目时再次核对本人会话与精确版本。
R4b6 保留固定双人模式，另允许宿主配置最多 8 名审阅者。所有者按需查看可选名单，逐人分享和跟进，审阅者只查看自己的收件箱。
0.8.3 支持所有者从[发件箱](review-http.md#所有者发件箱)撤销单条分享。[活动中心](review-http.md#活动中心)按需显示每条分享的时间线。接纳和撤销记录仅对所有者可见。启用[协作会话](review-http.md#协作会话)后，双方各自保留已读状态。
启用[双向文字消息](review-http.md#双向文字消息)后，可从[会话列表](review-http.md#会话列表与历史分页)分别查看收到和发出的有效分享。
当前列表页或会话在页面可见时自动更新，也可手动刷新。每次加载 20 条历史消息，每条分享最多 100 条。服务器推送和默认宿主接入仍待完成。

组合路由显式启用 `with_thread_messages` 后，可从分享页或回执页进入[消息中心](review-http.md#消息中心)
（`/platform/reviews/messages`）。进入时不读取个人信息。先选**我收到的**或**我发出的**，名单模式下查看发出的分享还需选择一名审阅者。
**本页未读**按会话计数，同一会话只计一次。点击**查找后续未读**，每次最多检查后续三页列表，
遇到首个含未读会话的页面即停，不读取消息正文。查找结果仅适用于此次检查的页面，分享权限不变。

Linux 原生库另支持[已配对设备间的只读消息同步](review-http.md#已配对设备间的只读消息同步)。
原参与者的另一台设备可按页拉取一条分享中的双方文字。来源端每页复核本地会话及分享权限。
此路径尚未接入网页，不提供跨权威账户授权。内存 TLS 用例不涵盖真实网络，快照评分不变。

0.7.8 新增独立的[委托事件](review-delegation-store.md#委托事件)读取接口，所有者可拉取已提交的签发和撤销事件。快照评分保持不变。

快照评审时，[作业模型](../../engine/src/models/runner_job.rs)、
[队列](../../engine/src/services/runner_job_queue.rs) 和执行器的改动尚未提交。它们使用自有 UTC 值，
不新增调度，也不改变原有到期、保留和进程预算。
独立的[签名验证器](../../engine/src/services/runner_agent_authenticator.rs) 与
[客户端](../../engine/src/services/runner_agent_client.rs) 替换原生 floor 秒采样，
保留原始时间戳／HMAC 文本和 nonce 策略；这不是新协议或公共时钟输入。
0.7.8 的[时间兼容测试](testing-guide.md#时间兼容性)保留旧版结果，不再依赖 Chrono 或其 SQLx 编解码器。

证据归属于特定坐标、命令和源码范围。
源码入口不证明生产挂载；测试定义只证明预期覆盖，不证明运行通过。
默认门禁、显式外部边界夹具、发布制品和部署运维必须区分。
具体见[测试指南](testing-guide.md)与[项目状态](project-status.md)。

## 当前坐标读表

`?` 表示未重评，不是零。每行是能力族，不是所有端点或失败分支；授权、持久化、证据与下一可证伪门槛
保存在所链 JSON。旧 ID 映射只表示职责延续，不继承旧分数，也不表示实现等价。

<!-- current-network:start -->
| 坐标 | 功能 | 运行路径 | 状态 | D/C/V/O |
|---|---|---|---|---|
| UI01 | 多语言应用外壳与安全交互 | teaching-app | 已实现 | 2/2/1/? |
| UI02 | 本地任务草稿与 Lese 语义导引 | local-draft | 已实现 | 2/2/1/? |
| UI03 | 有界载荷导入与本地导出 | local-draft | 已实现 | 2/2/1/? |
| UI04 | 受控载荷编辑器与本地语言辅助 | local-draft | 已实现 | 2/2/1/? |
| UI05 | 外部 LSP 与项目工作区目标 | external-proposal | 待实现 | 1/0/0/? |
| TA01 | 教学认证与实例权威 | teaching-app | 已实现 | 2/2/1/? |
| TA02 | 课堂发现与邀请加入 | teaching-app | 已实现 | 2/2/1/? |
| TA03 | eBPF 教学范例、尝试与脚本 | teaching-app | 已实现 | 2/2/1/? |
| ID01 | 中立协作身份与资源契约 | internal-preparation | 显式准备 | 2/1/1/? |
| ID02 | 身份、成员策略与生命周期审计 | internal-preparation | 显式准备 | 2/1/1/? |
| ID03 | 持久会话、账户与当前权威命令 | internal-preparation | 显式准备 | 2/1/1/? |
| ID04 | 显式预置与只读对账 | operator-tool | 已实现 | 2/2/1/? |
| WK01 | 修订围栏任务内容与所有者命令 | internal-preparation | 显式准备 | 2/1/1/? |
| WK02 | 不可变制品与精确私有文本发布 | internal-preparation | 显式准备 | 2/1/1/? |
| WK03 | 私有人类审阅历史与精确目标 | internal-preparation | 显式准备 | 2/1/1/? |
| WK04 | 草稿规划、检查点与日志化发布 | internal-preparation | 显式准备 | 2/1/1/? |
| WK05 | 低权限保留式平台宿主与原生 TLS | private-host | 已实现 | 2/2/1/? |
| WK06 | 私有任务路由与可选会话界面保存 | private-host | 已实现 | 2/2/1/? |
| WK07 | 跨用户分享与委托审阅目标 | external-proposal | 待实现 | 1/0/0/? |
| WK08 | 证据绑定规则审阅与通用任务验收 | external-proposal | 待实现 | 1/0/0/? |
| DM01 | 中立领域定义与类型化教学适配 | internal-preparation | 显式准备 | 2/1/1/? |
| DM02 | 可执行领域插件与生态适配目标 | external-proposal | 待实现 | 1/0/0/? |
| RN01 | 本地编译器与特权 eBPF 执行 | teaching-app | 已实现 | 2/2/1/? |
| RN02 | 本地容量租约与进程预算 | teaching-app | 已实现 | 2/2/1/? |
| RN03 | 签名算力工作节点探测与编译协议 | operator-tool | 已实现 | 2/2/1/? |
| RN04 | 持久通用运行与受管隔离目标 | external-proposal | 待实现 | 1/0/0/? |
| FL01 | 大文件暂存、上传意图与分块日志 | internal-preparation | 显式准备 | 2/1/1/? |
| FL02 | 已发布文件与独立分享授权 | internal-preparation | 显式准备 | 2/1/1/? |
| FL03 | 授权清单与分块 HTTP 分发 | internal-preparation | 显式准备 | 2/1/1/? |
| FL04 | 受控文件客户端、组装与选择保存 | internal-preparation | 显式准备 | 2/1/1/? |
| FD01 | 不可信发现、兼容判断与显式诊断 | operator-tool | 已实现 | 2/2/1/? |
| FD02 | 显式本地联合节点身份 | operator-tool | 已实现 | 2/2/1/? |
| FD03 | 远端密钥持有证明目标 | external-proposal | 待实现 | 1/0/0/? |
| FD04 | 显式节点配对与撤销目标 | external-proposal | 待实现 | 1/0/0/? |
| FD05 | 有界联合工作区授权目标 | external-proposal | 待实现 | 1/0/0/? |
| FD06 | 加密直连、穿透与自托管中继目标 | external-proposal | 待实现 | 1/0/0/? |
| AI01 | 教师确认的 AI 连接配置 | teaching-app | 已实现 | 2/2/1/? |
| AI02 | 显式 SDK AI 工具格式与调用桥 | internal-preparation | 显式准备 | 2/1/1/? |
| AI03 | 自主语义委托目标 | external-proposal | 待实现 | 1/0/0/? |
| OP01 | 启动、诊断与 SSH 发行包运维 | operator-tool | 已实现 | 2/2/1/? |
| OP02 | 所有者遥测与有界事件恢复 | teaching-app | 已实现 | 2/2/1/? |
| OP03 | 公开 API、SDK 与声明式模块兼容 | teaching-app | 已实现 | 2/2/1/? |
| TM01 | 自有 UTC 兼容边界与待拆分依赖 | shared | 已实现 | 2/2/1/? |
| EV01 | 事务资源发件箱与可靠投递目标 | internal-preparation | 显式准备 | 2/1/1/? |
<!-- current-network:end -->

## 维护当前投影

运行清单的只读结构摘要与聚焦回归：

```bash
node scripts/check-current-capability-network.mjs
node --test scripts/tests/currentCapabilityNetwork.test.mjs
node frontend/scripts/sync-course-docs.mjs --check
```

连接或其权威、持久化、验证边界变化时，同时更新 Schema 2 清单和双语源文档。
课程镜像从 `docs/` 生成，不在镜像中另行创作。
不能悄悄把计划 TS 依赖提升为实现，也不能把本地夹具提升为部署验收。

[0.3.8 功能网络](functional-network.md)及其 [JSON](../functional-network.json)，
以及[带日期能力张量](capability-maturity.md)与其
[0.5.4 清单](../platform-capability-tensor.json)，继续作为历史快照。
本图不刷新它们原来的数量、坐标、分数、哈希和带日期证据。
