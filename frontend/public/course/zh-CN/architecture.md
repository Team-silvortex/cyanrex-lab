# 系统架构

源码 **0.6.6** 已收录显式回环／TLS 宿主、受限 Session、私人 Task 命令、原绑定／Task 绑定文本发布，
以及默认关闭、支持显示信息与固定槽正文保存的 Session／Task 壳。正文保存须同时启用
`--task-text-publication` 和 `--session-ui`；不接正常应用／SDK 保存、局域网宿主或存储迁移。
限定明文／前缀／隔离 TLS 核验不等于迟到确认／BFCache 或部署验收；早期实施阶段标签保留原范围与证据。

0.6.4 收录的[原绑定文本发布](platform-text-artifact-connection.md)另加无池创建连接器及独立 POST 适配，
核原存储及延期后的准确 head，由两个回环 CLI 宿主显式选择，不接教学 AppState 或浏览器／SDK 保存。

0.6.5 增加 [Task 绑定连接器与严格 HTTP 适配](platform-text-artifact-connection.md#unreleased绑定-task-的发布能力)，
新文件工作前必须由当前 Session 拥有完整手动 Draft 基线。只有新工作区构造器或默认关闭的
`--task-text-publication` 才选择九路由／八响应通道；默认 CLI 仍为八／七，旧构造器仍为七／六。
全部八容量验证后才拆分同一原存储 Arc；两个文本连接器各保留四个真实 worker，全局仍最多 16 连接。
发布只创建 Artifact，不修改 Task；0.6.6 双开关页面另行确认清单 PUT。

[原生 HTTPS 回环模式](platform-loopback-tls-host.md)在原宿主启动／存储／HTTP
驱动上增加显式私有 TLS 身份及握手准入，客户端信任、Cookie 安全域及局域网／浏览器部署仍独立。

可选[服务状态通知](platform-host-notifications.md)在进程检查后增加可信显式 Unix datagram
生命周期通道，不安装服务托管，也不改变 Session 授权。

0.6.2 之后引入的独立 [Linux 回环 Session 宿主](platform-loopback-host.md)，现组合进程／
私有输入守卫、一份原存储绑定、三条 Session 路由、[私人任务索引](platform-task-index-connection.md)、[只读重开](platform-task-content-connection.md)
及[手动空 Draft 创建](platform-task-create-connection.md)；独立[Draft 清单换版](platform-task-replace-connection.md)
修改标题或已有的本人准确文本引用，不要求代码或 Run。原绑定文本发布使默认 CLI 组合成为
同一原存储 Arc 上八路由／七个独立响应通道；旧构造器保持七路由／六通道且不启用发布。
先验证全部七容量再拆分；全局仍最多 16 连接，文本真实 worker 名额仍为四。
不挂旧连接池 Artifact 读取、状态写入、正常教学 AppState、局域网或代理后端；固定槽正文保存须显式双开关。

先读精简的[当前架构图](architecture-map.md)：[运行接线](architecture-map.md#runtime-wiring)、
职责与[变更边界](architecture-map.md#change-boundaries)。本文保留展开的实施决策及分日期
跟进，不把所有切片合成一个已部署方案。

源码版本 **0.5.8**（**2026-10-13**）已收录这些跟进；分日期的 `Unreleased`/未发布标记保留
当时实施阶段、源码版本和验证范围。源码收录不代表准备层 API 已挂载、浏览器保存已接通、
在线认证已切换、存储已迁移或运行实例已经验收。

[顺序下载](large-file-download-client.md)、[清单 HTTP](large-file-manifest-http.md)及
[准确清单客户端](large-file-manifest-client.md)、所选保存、观察／取消和配对分发路由现收录于
0.5.8；分日期的 0.5.7 证据仍保持原范围。

Cyanrex Lab 正从 eBPF 教学应用转向面向人、未来 AI 参与者和计算资源的自部署协作平台。
任务及其内容是组织工作的核心；eBPF 教学是第一个已实现的领域，不是所有未来任务必须遵循的形态。
部署范围仍是可信工作站和受保护局域网，不面向公网多租户。

本文是维护者了解当前组合方式、代码职责与信任边界的依据。平台转型不等于迁移已经完成：现有教学
应用、显式组合的后端准备层、本地任务 payload 编辑器仍是三条独立路径。AI 参与者、通用任务执行
和平台多人审阅尚未实现。目标设计见[下一代架构](next-architecture.md)，已连接与待连接边界见
[平台链路地图](platform-network.md)、[项目进度](project-status.md)和[测试指南](testing-guide.md)。

### 当前连接到哪里

| 层次 | 已实现行为 | 尚未打通的边界 |
|---|---|---|
| 在线教学应用 | 浏览器登录、eBPF 编辑与检查运行、学习记录和教师反馈、事件、部署运维 | 仍使用原 AuthService、AppState 和教学存储；没有通用 Task HTTP 工作流 |
| 共享领域契约 | 冻结定义元数据独立于绑定提供器的类型化评估；教学门面已使用内置 eBPF 教学包 | 没有动态提供器加载、通用调度器或自动类型化证据适配 |
| 显式后端准备层 | 持久身份/Session 命令及私人 Task、Artifact、Review 操作，已有数据库回归覆盖 | 不由 AppState 构建、不暴露公共路由，不是已有数据迁移 |
| 本地任务 payload 编辑器 | 任务草稿持有可选文本项，支持 14 种本地语言配置及 JSON 导入导出 | 没有服务端 Task/Artifact 保存、可靠浏览器恢复、LSP 进程或执行 |
| 目标平台 | 人与 AI、计算资源协作，领域无关工作流及隔离执行 | 没有明确标为已实现的部分仍是目标设计 |

源码版本 0.5.0 收录 C2-K 至 C2-N 内容准备层及本地导航/文件名修复。
Session 输入、Review、目录任务、Draft 换版及本地 payload 编辑器收录于 0.4.9；
C2-A 至 C2-F 首次收录于 0.4.8。源码发布不等于部署，各决策文档保留自己的日期与验证证据，不表示其中所有路径
已经上线。
收录于 0.5.1 的准备层认证现要求全新来源 Schema 2，OTP 消费与登录/改密共同提交；已有 Schema 1 原样拒绝，
不迁移或替换在线 AuthService。

### 0.5.3 的 AI Agent 宿主接入

[AI 接入层](ai-agent-integration.md)新增教师管理的设置元数据和明确选出已有操作的 SDK 工具桥。
模型传输及密钥留在宿主，写工具需逐次可信批准，仍使用现有 Engine 会话权限。这不是 Runner 签名
协议、自主参与者或通用 Task 编排；此前尚未实现的 AI 身份/委托边界保持不变。

### 跨平台客户端与插件边界

客户端的目标是跨平台协作。操作在哪里发生，就在哪里检查兼容性和授权。

| 操作 | 判断位置 | 约束 |
|---|---|---|
| 读写本地草稿、查看目录、转换已有教学材料或报告 | 浏览器 | 通用文本操作不要求 Linux |
| [第三方映射](task-draft-publication.md#插件的系统兼容性) | 浏览器 | 按清单和当前环境判断，再单独授权。未知环境停用受限插件 |
| [模型文本处理](ai-agent-integration.md#用自己的模型处理文本) | 独立 Node.js 宿主 | 用户选定服务、模型和密钥引用，结果回到浏览器后再核对 |
| 使用 Linux 内核能力 | 受控运行时 | 仍依赖实际宿主环境与现有运行策略，客户端系统信息不授予权限 |

eBPF 的模板类型、输入上限和事件提示可由多个工作流复用。教学包拥有具体课程模板、实验标识和评估规则。
此处描述客户端与能力的分工，各平台原生安装包和实机验收另行记录。

## 1. 系统全景

下图是当前运行的教学应用，不是目标平台已经部署的拓扑。

```mermaid
flowchart LR
    U["学生 / 教师（教学与部署管理）"] -->|HTTP + WebSocket| F["Next.js 前端"]
    F -->|Cookie 身份 API| E["Rust / Axum Engine"]
    E -->|用户、会话、脚本、事件| P[(PostgreSQL)]
    E -->|clang 与 bpftool| T["Linux 工具链"]
    E -->|Aya 或 bpftool| K["Linux 内核 / eBPF"]
    K -->|Ring Buffer 或 Trace Log| E
    E -->|头文件与脚本降级存储| D["实例数据目录"]
```

浏览器是控制界面，不直接执行内核特权操作。控制与执行尚未隔离成服务：同一个 Engine 进程
负责身份、权限、编译、加载、挂载、事件投递与持久化。PostgreSQL 保存持久数据，Linux 工具链
和内核组成特权执行边界，不是多学生安全沙箱。Rust 模块拆分和新权限模型都不会消除这一进程风险。

### 转型期间的三条路径

| 路径 | 当前序列 | 不应由此推断的能力 |
|---|---|---|
| 教学运行时 | `/ebpf` → 现有 HTTP 权限与 AppState → Runner/加载器 → 学习记录和 EventBus | 不自动创建通用 Task、Artifact、Review 或持久 Run |
| 后端准备层 | 可信显式组合 → DurableAuthSource 和身份注册表 → 私人存储与原子 outbox | 没有公共 API、启动安装、在线认证替换或事件投递服务 |
| 本地 payload 编辑 | `/tasks/new` 或 `/editor` → TaskDraftWorkspace → 所选文本编辑器 → 本地 JSON 导出 | 本地 ID/修订不是服务端引用；不发送发布、换版或执行请求 |

目前只有教学规则路径真正接入共享 TaskCatalog。未来浏览器保存适配器需要把本地内容连接到
Session 授权的 Artifact 发布，再显式更换 Task 输入；执行适配器还须单独把持久 Task 连接到 Run。
存在各自的类型或后端方法，不代表这两条连接已经实现。

2026-10-08 未发布的[目录跟进](task-domain-boundary.md)将非泛型 `TaskDefinitionCatalog` 与绑定
提供器的 `TaskCatalog<P>` 分开。冻结的 `Arc` 元数据可直接配置 `TaskDraft::from_definitions`
和 `SessionCatalogTaskWorkspace::from_definitions`，无需评估器；旧构造器兼容委托。
精确定义准入与 Session 事务不变，也不授予类型化证据、评估、执行或验收能力。

**2026-10-11 多包跟进，源码 0.5.4，Unreleased** 新增显式 `TaskDefinitionCatalog::compose`：
1–256 个可信元数据句柄组合为最多 256 个展平定义，嵌套组合也受同一总上限约束。准确包/任务
版本及同包互不重叠分片按输入顺序共存；完整引用重复一律失败，即使元数据相同也不合并。
冻结结果直接接入已有 Task 草稿、Schema 2 会话目录及 Schema 3 存储/会话内容的
`from_definitions` 路径。类型化评估器仍独立且只配置一个包；不增加发现、权限、Schema 或
公共/浏览器连接。

独立的 **2026-10-11 评估绑定跟进，源码 0.5.4，Unreleased** 允许定义同时具有两项自动评估引用，
或明确同时不绑定。两个 JSON 字段仍必须存在，无绑定用双 null 表示，漏字段或只绑定一项直接
拒绝。有绑定和无绑定定义可共享冻结目录及原 Schema 2/3 工作路径；无绑定目录工作仍保存
`Some(TaskDefinition)`，不是手工 Task。完整定义相等检查在两个方向拒绝绑定漂移；类型化
提供器构造/派发及 `TaskAssessment` 仍要求两项引用。内部 Rust 调用方须适配成对 `Option`
字段；旧已绑定 JSON 编码不变，但旧二进制不能读取新双 null 记录。不改变 Schema 编号、迁移、
授权、HTTP/编辑器连接，也不增加 Review/执行流程。

0.5.0 收录的 [C2-K 内容元数据](task-content-manifest.md)独立描述标题、显示标签与准确 Artifact 引用，
不复用本地草稿身份。纯校验器只检查给定快照，不是持久化、当前 Session 授权或缺失的浏览器适配。

同样收录于 0.5.0 的 [C2-L 内容存储](task-content-store.md)在独立 Schema 3 命名空间中原子保存 Task/清单/outbox。
可信句柄不暴露旧 Schema 2 写入口，两种格式互不接管。[C2-M](session-task-content.md)另行在同一事务
组合当前 Session 授权与 Artifact 文本验证，现用应用及浏览器链路仍未接通。

**2026-10-08 目录内容跟进，源码 0.5.4，Unreleased** 为该存储增加显式纯元数据构造器，并提供
独立的 `SessionCatalogTaskContentWorkspace`。准确定义与文本清单可在不需要评估器的情况下
共同保存：创建准入配置元数据，读取/编辑/状态转移拒绝完整定义漂移。复用原内容执行器检查
旧新字节、当前所有权和最终授权。手动与目录句柄互相拒绝对方记录，Schema 3 不变。
HTTP 和 C2-P–W 发布路径仍使用手动句柄，不隐式提升任务、不执行规则，也不连接浏览器。

源码 0.5.5 上独立的 **2026-10-11 未发布[元数据索引](task-content-index.md)**新增 Schema 3
之上的只读 `TaskContentIndexStore` 与 `SessionTaskContentIndexWorkspace` 路径。
显式 `from_definitions` 同时索引手动及完整配置目录记录，不改变原写入/get 模式策略。
有限任务头与前瞻仍严格校验记录；会话路径派生所有者，提交前复核当前权限。不增加 Artifact
命名空间、文件读取、安装、HTTP/SDK/UI、写入、迁移或恢复路径。

源码 0.5.5 上同日独立的 **2026-10-11 未发布[索引 HTTP 跟进](task-content-index-http.md)**
新增另行构造的 `TaskContentIndexHttpState`，在只允许 GET 的精确 `/platform/v1/task-index`
投影该已有 Session 命令。严格原始查询只选择位置与页大小，作用域和准入模式仍来自可信工作区。
复用私有响应头及覆盖响应正文生命周期的名额，不改变旧集合/查询行为、不增加 SQL，也不挂载
应用、浏览器、OpenAPI 或 SDK。

[C2-N](task-content-http.md)新增手动命令之上的独立 HTTP 路由，采用专用 Session Cookie、固定
可信 Origin 与有界请求准入。它没有挂载到 `build_router`，现用 OpenAPI/SDK 也不声明它；登录
签发、部署组合、内容发布及浏览器保存仍独立推进，不把旧 Session 变成平台权限。

2026-10-08 未发布的 C2-N 跟进为该显式状态新增共享请求/响应预算：默认四个名额，可信配置
允许 1 至 16；状态克隆及分别用其构造的路由共享名额。超额请求在正文/SQL 处理前拒绝，
已准入名额保留至返回响应正文完成或丢弃，而非只到处理函数返回。这不是全进程内存/工作线程
上限；取消会释放准入名额，不证明回滚，也不终止已派发阻塞 I/O。适配器仍未挂载，
C2-M 原授权与命令期限不变。

0.5.5 收录的独立 [C2-X 文本 Artifact 路由](text-artifact-http.md)适配已有会话 Artifact 创建/精确读取。
其 2 MiB 传输正文与 256 KiB 解码文本限制不改变 C2-N 的 64 KiB 限制。可信调用者可在独立 Task
请求中使用返回的精确引用；两个路由不互相调用或自动合并，状态预算相互独立且相加。
这只是准备层的独立 HTTP 调用序列，不是原子草稿保存、浏览器连接、Session 签发、日志化流程
或 `AppState` 接线。

源码 0.5.4 上独立的 **2026-10-11 未发布 [C2-Y 目录内容路由](catalog-task-content-http.md)**
通过 `CatalogTaskContentHttpState` 接收强类型 `SessionCatalogTaskContentWorkspace`，不属于
已发布标签。其 `/platform/v1/catalog-tasks` 前缀只在创建中增加准确定义引用，不接客户端定义
正文或模式切换。读、编辑、状态变更保留完整配置元数据及原旧新文本/当前 Session 事务检查，
不执行提供器或评估。原手动状态与 JSON 不变。两适配复用安全、64 KiB/两秒准入、响应投影及
响应正文名额存活期，但独立构造的状态族预算相加。C2-Y 仍未挂载，与 C2-P–W 独立；
不签发 Session、不自动合并、不迁移，也不接 OpenAPI/SDK 或浏览器保存。

0.5.3 收录的 [C2-O 草稿导入器](task-draft-publication.md)增加纯整份草稿校验、有界发布值，以及
将给定精确 `ArtifactContent` 绑定为 C2-K 清单的能力。空白标题拒绝，经过校验的本地 ID/修订丢弃，
扩展语言提示仍只是标签。不派发发布、Session 命令、HTTP 请求或浏览器保存；给定字节相符不能
证明来源、发布已确认或当前权限。

0.5.3 收录的 [C2-P](session-task-draft-publication.md)将计划与已有会话授权 Artifact 发布、C2-M 仅创建
Task 命令显式组合。调用者持有的内存尝试固定 ID、来源、工作区和 Session 指纹，每次至多派发
一个写入。等待前记录未知步骤，后续失败或 future 被丢弃仍保留已确认进度。没有整份草稿事务、
重试、清理、持久恢复、HTTP 或浏览器连接；各底层命令保留原授权与提交边界。

源码 0.5.4 上独立的 **2026-10-11 未发布 [C2-Z 目录步骤流程](session-catalog-task-draft-publication.md)**
从强类型目录内容工作区、准确定义引用及原 C2-O 计划准备独立不透明尝试，不属于已发布标签。
准备不做 I/O：先核验 token 外形/来源权限域，冻结完整准入定义，再分配随机目标和摘要。
每次推进发布一个 Artifact，或最后创建一个目录 Draft；确认要求冻结的完整 `Some` 定义，
不能只匹配引用。未知步骤在调用者内存中保留已确认 Artifact 前缀。与 C2-P 只共享两项纯回执/
清单检查，其 `None` matcher 及 C2-Q–W 类型/传输格式不变。新尝试不进入观察/检查点/日志/
恢复路径，不接提供器、HTTP、签发、OpenAPI/SDK/浏览器保存、整份草稿事务、重试、迁移或部署。

同一源码版本上独立的 **2026-10-11 未发布 [C2-AA 目录观察](session-catalog-task-draft-observation.md)**
为仍存活的 C2-Z 尝试增加不可变读取分支，不属于已发布标签。一个已有 Artifact 或目录 Task
读取器核验当前 Session 权限，比较准确未知目标、冻结的完整 `Some` 定义和有序字节。
同编号元数据损坏仍是类型化读取错误，有效后续数据则可不匹配。不含正文的结果不确认先前
写入、不改变尝试、不允许重试，也不接旧手动/日志/恢复类型。

0.5.3 收录的 [C2-Q](session-task-draft-observation.md)只经一次已有当前会话 Artifact 或 Task 内容读取，
观察 C2-P 尝试的未知步骤目标，返回不含正文的比较结果，不追加确认、不改状态，也不允许重试。
Task 读取校验其当前引用字节；Task 不存在时不会触发 Artifact 命名空间检查。各次观察时点独立，
不可见不证明回滚或整个工作区健康。

0.5.3 收录的 [C2-R](session-task-draft-checkpoint.md)另加有界元数据检查点 codec。C2-P 可导出已分配
目标及报告进度，不含正文或认证材料；解析仅得到调用者提供的数据，不是尝试、当前权限或
历史提交证据。codec 自身没有保存、持久意图日志、导入后读取，也不接 C2-Q 恢复或重试。

0.5.3 收录的 [C2-S](session-task-draft-inspection.md)另接收已解析检查点、显式受信任工作区和当前
Session，只执行一次已有 Artifact 或 Task 内容读取。它比较当前元数据，不证明原始字节或调用者
来源，也不要求尝试仍存。解析仍不读取，C2-Q 保留原尝试/指纹要求。结果不会被收编为确认、恢复
或重试权限，也不新增日志或原存储代次证明。

0.5.4 收录的 [C2-T](session-task-draft-intent.md)另从真实 Ready/零确认尝试登记不可变意图元数据。
当前 Session 事务在仅全新安装的 Schema 1 日志中绑定精确所有者和账号代次，日志具有配置的
安装 UUID。读取可使用新 Session，但所有者和账号代次必须相同，返回值不会复活尝试。
认证源/登记/日志的身份固定不证明原 Task/Artifact 存储代次，两个操作也不查询这些目标。
现有 C2-P 写入不要求此记录；下方独立 C2-U 包装器另提供写前步骤与绑定身份守卫。

0.5.4 收录的 [C2-U](session-task-draft-dispatch.md)消耗初始尝试，构造调用者持有的日志化包装器，
使用显式安装的 Schema 2 日志，不升级 Schema 1。每次推进先在事务 A 确认 Unknown 步骤，再由
事务 B 重新核验精确所有者/账号及 nonce，在业务校验前更新未提交的标记，并创建一个 Artifact
或 Task。最终只读意图/完整前缀/身份复验及新鲜授权先于资源与标记的共同 COMMIT。不确定结果
使包装器停止；丢弃后不能重启恢复或重试。原未日志化 C2-P API 及公共/浏览器边界仍独立保留。

0.5.4 收录的 [C2-V](session-task-draft-journal-inspection.md)另以精确所有者/账号代次匹配的当前
Session 读取 Schema 2 意图与完整步骤前缀。来源层事务复验路由标签、已固定关系身份和新鲜
权限后，返回已记录提交数及可选 Unknown 目标；不读取资源或文件、不暴露 nonce，也不修改
Ready/零进度检查点。缺失或全步骤已记录都不提供回滚证明、包装器复活、重试、清理或公共/浏览器连接。

0.5.4 收录的 [C2-W](session-task-draft-journal-observation.md)另经共享私有机制捕获同一 Schema 2
日志，再在来源层持有的同一事务中读取一个已记录目标。借用事务的 Artifact/C2-M 读取器校验
实际内容，末尾复核原完整意图、步骤/nonce 及首次日志身份，再做新鲜授权和 COMMIT。
返回记录状态及不含正文的元数据比较，不是回执或恢复的权限；C2-V 仍只读日志。
不增加业务 DML、新 Schema、重试或公共/浏览器连接。

### 教师权威与单人使用

教师是本实例的教学和部署权威：课堂审阅、模块/头文件、编译设置、Runner Agent 运维和管理终端
共用同一教师会话，不再需要切换管理员身份。单人使用时，初始化的部署账号默认就是教师，也能
直接做实验，无需注册或切换课堂模式；登录验证和重要操作确认仍然保留。

为兼容已有部署，默认用户名 `admin` 和 `CYANREX_ADMIN_*` 凭据配置保留；登录/会话返回的角色
改为 `teacher`。教师名单和旧管理员名单都授予完整教师权威。公开注册不能抢占这些预留用户名，
也不能选择角色；默认部署教师不能通过删号接口删除自己。开通和升级注意事项见[教师指南](teacher-guide.md)。

权威由当前 Engine 的服务端配置决定，不接受浏览器开关或远程 Agent 自报身份。学生自管的个人
实例中拥有教师身份，不代表获得另一课堂实例的教师权限。[局域网目标](classroom-isolation.md)
仍由教师控制教学与可信验收；本轮角色统一不等于已经实现无特权独立控制服务或受管 VM 生命周期。

### 接入入口（0.3.7）

教师工作站通过 Rust `cyanrex-release ssh plan/apply` 管理 Linux 目标机上已安装的离线包；
学生通过教师发布的 `/join` 链接和 Engine `/.well-known/cyanrex-classroom` 最小描述找到
教师。发现不等于认证，绑定学生用户名的教师邀请、已核实的 HTTPS 地址、独立接入协议/能力检查，
以及正常密码/TOTP 登录分别执行。`ClassroomService` 管理可选配置和有界临时邀请摘要，账号与
会话仍由 `AuthService` 管理。

SSH 凭据留在系统客户端，不进入 Engine/浏览器；没有新增 Runner 或特权执行模式。自动组播
发现、安装包上传、独立控制服务和 VM 生命周期尚未实现，详见[课堂接入指南](classroom-connection.md)。

## 2. 仓库边界

| 路径 | 职责 | 定位 |
|---|---|---|
| `frontend/` | Next.js 页面、编辑器、界面状态与多语言 | 浏览器应用 |
| `engine/` | Axum API、业务服务、持久化与 eBPF 运行时 | 服务端行为 |
| `docs/` | 双语平台、架构、教学与运维文档 | 维护文档源 |
| `frontend/public/course/` | `docs/` 的构建副本 | 由 `npm run sync:course` 生成 |
| `docker/` | Docker 与分发拓扑 | 容器部署 |
| `scripts/` | 启动、打包、审计、质量和性能脚本 | 运维流程 |
| `modules/` | 版本化模块清单、目录项与协议边界 | 模块目录契约 |
| `sdk-js/` | 面向浏览器与 Node.js 的类型化 Engine HTTP 客户端 | 可选集成面 |

Engine 启动时会发现直接子目录中的合法 v1 `module.json`。`ModuleManager` 会拒绝格式错误、
过大、重复或名称与目录不一致的清单，并在内存中保存 start/stop 控制状态；发现过程不会加载
动态库、启动进程或执行模块目录中的文件。

平台代码的职责边界比顶层目录更具体：

| 源码位置 | 职责与依赖边界 |
|---|---|
| `engine/src/models/collaboration/` | 领域无关身份、准确引用、Task/Artifact/Review 契约与业务事件信封；解码不等于授权 |
| `engine/src/services/task_catalog/definitions.rs` | 冻结定义注册、有界显式多包组合与准确查找；不保留提供器、不负责发现或权限 |
| `engine/src/services/task_catalog.rs` | 已有单包元数据与类型化评估调用；不负责发现、调度或权限 |
| `engine/src/domain_packs/ebpf_teaching/` | 实验定义、源码证据与 eBPF 评估规则；教学假设留在此处 |
| `engine/src/services/learning_catalog.rs` | 从现有教学操作到共享目录的兼容门面 |
| `engine/src/services/collaboration_identity_store/` | 显式身份绑定、工作区成员、部署策略及审计存储 |
| `engine/src/services/auth_service/durable_source/` | 独立持久账号/会话来源，以及由同一事务持有的命令授权 |
| `engine/src/services/{task_store,artifact_store,review_store}/` | 显式私人工作存储；直接接口要求可信调用方，Session 适配器提供授权 |
| `engine/src/services/prepared_resource_sql.rs` | 上述存储私有共用的命名空间、事务初始化及普通表检查；不是通用仓储或授权服务 |
| `engine/src/services/task_draft_import/` | 严格原始草稿解析、发布值及给定内容绑定；无 I/O、权限或保存编排 |
| `engine/src/services/auth_service/durable_source/draft_publication/` | 仅创建步骤、观察、检查点 codec、检查、意图登记/读取及显式日志化包装器；资源/标记连接保持在认证源拥有的 Artifact/C2-M 事务内 |
| `engine/src/services/auth_service/durable_source/catalog_draft_publication/` | 独立不透明目录创建步骤与准确目标只读观察；冻结完整定义并使用已有 Session 命令，不转换手动检查点/日志，也不重试 |
| `engine/src/services/draft_intent_journal/` | 不可变意图及独立安装的 Schema 2 步骤标记；绑定身份的发布经显式包装器，不是恢复或对旧 API 的强制约束 |
| `frontend/src/features/tasks/` | 本地草稿归属、payload 修订及导入导出；不是持久 Task 存储 |
| `frontend/src/features/editor/` | 受控文本模型及本地语言服务；不负责任务策略或执行授权 |
| `frontend/src/transport/privateRequest.ts` | 共享携带会话的请求策略与浏览器等待期限；响应解码和业务确认仍由 feature 持有 |

声明式 `modules/` 目录、内置 TaskProvider、Runner Agent 是三类不同扩展边界。发现模块不等于
安装提供器，注册它们也不会获得代码执行权限或创建 AI 参与者。

## 3. 前端架构

```text
pages/                    页面路由与流程编排
src/components/           共享界面和导航组件
src/features/learning/    教程来源选择、文档解析、章节导航和学习记录
src/features/personal/    本机草稿与资料库的语言选择和离线入口
src/features/files/       资料清单、本机保存、原件关联和快照交接
src/features/ebpf/        eBPF 编辑器状态与工作流
src/features/tasks/       本地任务草稿与可选文本 payload
src/features/editor/      受控文本内容编辑及本地语言服务
src/features/runner/      Runner Agent 清单与教师部署运维
src/features/settings/    经核实的设置表单、请求、指标轮询与面板
src/transport/            共享私有请求策略与浏览器取消/期限
src/config/               运行端点和产品级设置
src/i18n/                 翻译目录与语言上下文
src/utils/                分析器、安全与页面状态工具
```

主要规则：

- 页面只编排交互和请求，内核相关逻辑必须留在 Engine。
- Engine 默认地址和 WebSocket 地址转换统一放在 `src/config/runtime.ts`，新页面不要直接读取
  `NEXT_PUBLIC_ENGINE_URL`。
- 前端 CSP 会从同一个 `NEXT_PUBLIC_ENGINE_URL` 提取并校验 HTTP(S) Origin，写入 `connect-src`，
  因而自部署时使用非默认 Engine 地址也不会被浏览器拦截。
- 身份使用 HTTP-only Session Cookie，需要身份的请求必须带 `credentials: "include"`。
- `SidebarLayout` 按路径和查询参数检查会话，筛选可见入口，管理退出状态。只有通过检查才挂载正文。
  `WorkspaceSidebar` 展示这些入口，处理菜单和键盘焦点。最终权限始终由 Engine 判断。
  同页章节跳转沿用当前页面，保留未保存的草稿和等待回执的退出操作。
- `pages/learn/[...slug].tsx` 校验地址并提供可选的编辑器链接。`CourseReader` 随文档或界面语言更换，
  `courseDocument.ts` 选择首份含正文块的译本，连同实际语言交给阅读页。旧请求即使晚到也不能替换新正文。
  `markdownReader.ts` 每份译本只解析一次，同时生成目录和正文块。`MarkdownDocument` 负责渲染、焦点和宽表格滚动。
  阅读样式在 `styles/reader.css`。
- `src/i18n/localeRegistry.ts` 提供语言代码、名称、顺序和词典类型。各功能词典直接引用它，
  由 `translations.ts` 汇总到主站。单独检查某份词典时不需要加载主站的完整词典。
  本机入口共用 `PersonalLanguage`，各自保留书签规则和独立文案，切换语言不改工作区偏好。
- `shelfState.ts` 一起更新清单内容、当前行和修改标记。`useFileCollection.ts` 管理弹窗和正在进行的读写，
  `useCollectionStore.ts` 提供上次确认保存的清单。比较修改时保留指纹，忽略本次打开的文件句柄。
  `FileLibrary.tsx` 在切换条目、进入弹窗或开始处理文件时撤下旧选择器。只有载入另一份清单才重置标题的撤销历史。
- `useConfirmedAction` 负责绑定目标的界面确认、键盘焦点和重复点击保护。导航会丢弃待确认操作
  与过期的本地文件导入，但不能撤销已发给 Engine 的变更。进入实验保留草稿，加载模板需单独确认。
- `pages/ebpf.tsx` 只挂载[教学工作区](../../frontend/src/features/ebpf/EbpfWorkspace.tsx)。编辑器控制和 C 补全放在同一目录，通用任务编辑器只引入教学包的本地文本转换器。
- `/tasks/new` 持有任务草稿及可选 payload，`/editor` 是同一容器的兼容入口。受控文本编辑器提供
  14 种本地语言配置，不依赖具体任务类型或 eBPF 控制器。仍沿用侧栏登录门禁；语言工具不授予执行权，
  服务端 Task/Artifact 保存尚未接通。
- 可移植 payload 语言提示由任务层校验，独立于这 14 种配置。合法未知提示在草稿/导出中原样保留；
  编辑器只将实际能力解析为纯文本并提示没有工具。此解析不是草稿编辑，也不重置撤销历史。
- 设置页指标与 Agent 运维逻辑放在各自 feature 中，`pages/settings.tsx` 只协调事件/编译器设置并组合
  教师部署管理面板。
- `docs/` 是文档源；`frontend/public/course/` 是为 Docker 构建保留的同步副本。

0.4.9 收录的[任务 payload 编辑器](editor.md)由父任务草稿持有全部已接受内容，切换内容项或实际编辑
配置时替换显示模型，保留正文但不保留撤销历史；仅解析纯文本能力不替换模型。
预期内容修订、任务代次和目标确认共同拒绝过期回调，父内容同步
不重复产生编辑。每项文本上限为 256 KiB、最多 32 项，严格 JSON 导入导出上限为 8 MiB。
本地草稿 ID 不是服务端 Task/Artifact 身份；后台已有不可变版本发布及授权换版准备层，但编辑器尚未接通。
发起下载不证明文件已经落盘，没有自动保存或可靠的导航恢复。
内置工作线程使用本地资源，不连接外部 Schema、包下载或 LSP 传输。自定义提供器核对模型身份和
语言，销毁时释放注册。JS/TS 默认配置及工作线程仍共享；强制模块解析不等于安全沙箱或多工作区隔离。

`src/transport/privateRequest.ts` 统一请求生命周期：携带会话、禁止缓存和重定向、上游取消、
等待期限及监听器清理。Runner 运维和性能指标直接依赖这一中立传输，不再借用 `settingsRequest`。
DTO 校验、精确回执与响应策略仍归各 feature：严格 JSON 是可选策略，事件导出保留 blob/格式解码，
Runtime 错误保留类型化的响应内容。共享等待让完整的 fetch/解码操作与取消或超时竞争完成，
即使 fetch 或响应体读取忽略 abort，也不会让调用方一直等待；迟到结果不能把已结束的等待改成成功。
这不停止服务端工作、不保证回滚，也不会重试请求。原有限时不变：Settings、Metrics、Runner
读取为 10 秒，Settings/Runner 写入为 20 秒；事件请求为 20 秒，未读数/已读确认请求为 10 秒；
Runtime 变更为 330 秒，挂载读取为 20 秒。这些都是浏览器等待期限，不是服务端执行期限。

`useSettingsForm` 负责读取代次、确认后的草稿以及顺序执行的事件/编译器保存；`settingsRequest`
校验响应结构和精确回执，并把携带会话的请求及头部/响应体等待交给共享传输：每次读取 10 秒、
每次写入 20 秒，含响应体。缓存草稿不代表服务端状态。导航中止浏览器等待并排除迟到结果，
不撤销 Engine 已接受的操作。未确认或部分成功后，须显式重新读取才能编辑保存；编译器不可用时，
明确标注仅保存事件设置。重新读取不重试写入，丢弃已编辑草稿需确认。两步仍非事务，
指标与 Agent 请求独立于设置表单。见[沿链路抓虫 13](functional-network-bug-hunt-13.md)。

性能指标读取复用有界私有请求，校验两类操作快照后才计算热点。每个挂载的 Engine/导航代次只拥有
一个活跃读取，完成后等 10 秒再自动读取；头部和响应体共用 10 秒期限。后台失败可见：保留上次成功
样本，但标明非当前数据，取消当前健康标签/配色。指标提示留在自身面板，保存设置不能清掉它；
指标刷新也不等待无关设置读取。切换语言只翻译提示，不重新请求。计数及显示用加总必须是非负
安全整数，时延允许安全数值范围内的有限小数；不把 Engine 独立采样计数误当成原子快照。
这是前端隔离，不等于 Runner 传输已加固。见[沿链路抓虫 14](functional-network-bug-hunt-14.md)。

Runner 运维现在先校验 Agent 与任务两份响应，再成对发布到界面，不代表服务端事务快照。
每个 Engine/导航代次拥有读取、操作和完成后延迟的轮询；私有请求复用读 10 秒、写 20 秒的期限，
包含响应体。读取失败时保留带说明的只读清单。探针和取消都需确认，发出前再次核对当前清单、
已审阅身份/状态及按 Engine 相对时间计算的 Agent 有效期。刷新期间不发出操作，写入期间暂停轮询。
只有匹配的任务回执才确认操作成功；回读失败不抹去已确认的操作。结果不确定时，必须显式成功刷新
后才能再次操作，后台读取不能解锁重试。导航/卸载只中止浏览器等待，不撤销服务端操作。
教师权限、Agent 签名和队列语义不变。见[沿链路抓虫 15](functional-network-bug-hunt-15.md)。

内联编译诊断只在当前编辑器挂载期间保留有界的 8 秒缓存，用 Engine URL、目标、源码和头文件上下文
的完整组合区分，不跨编辑器共享请求或取消归属。输入变化时在防抖期隐藏旧标记，已取消的异步回调
不能写回界面或缓存。`compilerCheck.ts` 负责传输及整次请求期限：本地 20 秒、远程 35 秒（含提交）。
远程取消/过期显示不可用，而不是代码问题；清理仅尽力而为，不代表回滚，也不自动回退本地。
这只是浏览器生命周期隔离，不检测其他位置改变的 HttpOnly 会话，也不代替服务端权限。
复现与限制见[沿链路抓虫 03](functional-network-bug-hunt-03.md)。

eBPF 语义补全等语言服务只作用于所属编辑器的当前 C 模型，销毁编辑器时注销全部 6 个服务。
`semanticCompletion.ts` 独立保留 5 秒/18 条完整键缓存，整次请求限时 10 秒；模型版本、光标请求、语言
切换和头文件刷新会使旧回调失效。语言切换还会清空缓存，从 C 切走再切回也不能恢复旧请求结果。
服务失败仍提供静态片段，不运行代码，也不切换到 Agent。
`useSelectedHeaders` 负责后发优先、限时 10 秒的元数据读取，主动刷新会递增上下文版本，即使文件名
不变也会失效旧检查。失败时保留并明确标注上次成功列表，不伪装成空选择。
`useHeaderInjectionCheck` 复用本地 20 秒检查传输，阻止重复派发，源码/上下文变化或离开时丢弃旧结果。
检查和补全的用户归属、已选头文件仍由 Engine 获取；浏览器元数据不是原子编译快照。认证学生可读
已选元数据，只有教师可修改选择或下载头文件。详见[沿链路抓虫 04](functional-network-bug-hunt-04.md)；
诊断标记也改为写入所属编辑器模型。

`useRuntimeActions` 负责运行/卸载的同步互斥门、导航取消，以及绑定草稿、实验和运行设置的结果版本。
编辑只让旧输出失效，不取消已派发的内核操作。`runtimeRequest.ts` 校验响应，并把变更请求的浏览器
等待（含响应体读取）限制为 330 秒；这不是服务端事务期限，也不保证回滚。普通编译/校验失败仍显示
运行报告，传输结果不确定则保留确认框的失败视图。`useAttachmentInventory` 独立刷新当前用户挂载，
采用后发优先、20 秒限时读取。失败保留并明确标注旧列表，只有有效空响应才表示列表无挂载；运行完成
不等待这些补充读取。卸载必须收到明确的 `clean: true`，确认移除后停用结果中的 pin/调试会话。
详见[沿链路抓虫 05](functional-network-bug-hunt-05.md)。

断点观察绑定 Engine、调试会话和运行报告中归一化的已插桩行集合。上下文变化的首次渲染即隐藏旧命中
与缺口状态，不等待副作用重置订阅。只展示匹配的内核断点事件及声明过的正整数行号。
行高亮、快捷键与清理绑定明确的编辑器/文档，不跟随之后改变的共享引用；非法行号不会交给 Monaco
钳制成误导性高亮。F9/侧栏修改为下次显式运行准备，清空请求断点不会卸载已运行的探针。
共用事件恢复采用私有、禁止重定向的快照读取；异常实时帧提示可能缺失，但不因此重连。追踪解析拒绝
零行号以及 `47abc` 等数字前缀。这些是数据完整性/展示检查，不是事件来源认证或新增内核隔离。
详见[沿链路抓虫 06](functional-network-bug-hunt-06.md)。

事件历史由 `useEventHistory` 绑定筛选、导航和刷新版本；首次渲染即隐藏异域记录，非法时间/筛选
不扩大查询范围，相对时间窗口每秒只更新展示，不反复联网。`useEventActions` 将导出/删除等待
（含响应体消费）限制为 20 秒，禁止重定向并丢弃过期回调。删除保留已审阅的绝对截止时间，
必须收到准确的 `ok: true` 与非负整数计数。`useEventReadAcknowledgement` 串行、防抖调用现有的
全账号已读接口；筛选切换取消旧工作，失败后需手动重试。`useUnreadEvents` 在上次读取完成后
等待 4 秒再轮询，10 秒超时，并显式显示不可用；已读/删除确认会作废旧徽标读取。
这些不改变 Engine 认证、事件格式、持久化或无事件 ID 的限制，见[沿链路抓虫 07](functional-network-bug-hunt-07.md)。

## 4. Engine 架构

```text
main.rs           进程启动与 TCP 监听
lib.rs            公共模块与兼容性导出
application.rs    HTTP 路由、CORS 与权限层组合
state.rs          依赖构造和共享 AppState
metrics.rs        编译检查的进程内指标
config.rs         环境变量、进程与实例配置
routes/           HTTP/WebSocket 处理器和权限守卫
models/           请求、响应和领域数据结构
services/         在线服务与显式组合的平台准备层
domain_packs/     内置任务定义及领域专属证据和规则
migrations/       PostgreSQL 表结构模板
```

依赖方向如下：

```mermaid
flowchart LR
    M["main"] --> A["application"]
    A --> R["routes"]
    A --> S["AppState"]
    R --> S
    R --> DTO["models"]
    S --> SV["services"]
    SV --> DTO
    SV --> DB["PostgreSQL / 文件系统 / Linux 工具"]
```

`AppState` 是 Axum 的依赖组合根，只负责连接服务实例，不承载路由定义或基础设施算法。
路由负责转换 HTTP 输入输出，可复用行为必须进入服务层。当前字段不包含 DurableAuthSource、
CollaborationIdentityStore、TaskStore、ArtifactStore 或 ReviewStore。Rust 服务可导入、集成测试
可运行，都不表示启动或 HTTP 路由已经使用它们。

### 路由权限层

`application.rs` 先将[教学路由](../../engine/src/application/ebpf_teaching.rs)合入对应权限组，再由宿主统一应用会话、角色与 CSRF 检查。独立平台宿主不挂载这组路由。服务端按下表执行权限检查。

| 层级 | 典型端点 | 服务端约束 |
|---|---|---|
| 公共 | `/health`、`/auth/login`、`/auth/me` | 无需 Session |
| 公共状态修改 | `/auth/logout` | CSRF 来源检查 |
| 已登录 | `/ebpf/*`、`/events*`、`/scripts*`、`/learning/labs` | Session，写操作附加 CSRF |
| 教师（旧 `staff` 层） | 模块/头文件读取、`/learning/teacher/overview` | 教师角色守卫 |
| 教师部署管理（旧 `admin` 层） | 模块修改、编译设置、命令分发、Runner 管理 | 同一教师角色守卫 |

新增端点必须准确放入其中一层。隐藏前端菜单不能替代 Engine 权限检查。

`staff` / `admin` 保留为稳定的 API/SDK 分类标识，不代表两级教师权威；这两类的 OpenAPI
`x-cyanrex-roles` 都列出 `admin`（旧兼容值）与 `teacher`。

### 服务职责

| 服务 | 负责内容 |
|---|---|
| `AuthService` | 用户、密码摘要、TOTP、登录限速、Session 与角色 |
| `EbpfLoader` | clang 检查/补全、缓存、加载、挂载记录和 Aya Session |
| `EventBus` | 用户历史与实时队列、共享惰性事件 JSON、未读数、保留策略和异步落库；兼容旧全局订阅接口 |
| `ScriptStore` | 用户脚本 CRUD 及数据库/文件降级 |
| `LearningStore` | 实验尝试、共享本地快照、有界最近记录选择、单次遍历进度聚合及数据库/文件降级 |
| `CHeaderModule` | 可信头文件目录、摘要校验和选中元数据 |
| `EnvironmentChecker` | 内核、工具链和运行环境检查 |
| `ModuleManager` | 版本化清单发现、目录校验与内存生命周期状态 |
| `CommandDispatcher` | 把管理命令分发到对应服务 |

大型服务可以拆成私有子模块或 `include!` 片段，但调用者只依赖公开服务类型，不得跨层引用内部文件。

私有 `prepared_resource_sql` 只收敛 Task、Artifact、Review 存储重复的机械步骤：启动直接存储事务，
按原请求设置只读可重复读，并保留事务局部的 5 秒语句/2 秒锁超时；检查专用命名空间，以及选中关系
是否为没有 RLS、分区、继承和解析遮蔽的持久普通表。各存储继续持有具体表锁与查询、预期表清单、
Schema 版本、工作区范围、错误映射和提交职责；schema 2 Task 与 schema 3 Task 内容仍然分离。
辅助模块不修改 `search_path`，也不接管或提交 Session 命令的事务。原命名空间固定、所有者解析及
最终 Session/记录复核仍留在现有命令边界内。这次内部共用不把准备层组合进 `AppState`、挂载 HTTP
路由或改变在线认证路径。

独立[大文件核心](large-file-core.md)依据
[提案 #2](https://github.com/Team-silvortex/cyanrex-lab/issues/2)增加共享不可变清单及同步有界
流式校验，接收调用方 IO 而非磁盘路径，不授予发布或读取权限。可选预开 Unix 描述符观察
只检测元数据变化，不证明路径/根身份或持久存储。单独的 Unix [私有暂存 API](large-file-staging.md)
持有描述符相对独占分块和按真实任务存活期计的独立工作额度，确认本地块同步/读回，
不证明整文件发布或历史上传进度。独立[上传账本](large-file-upload-intent.md)预留不可变受信任元数据
和逻辑配额。另行的[上传绑定适配](large-file-upload-staging.md)确认本地原文件暂存，
不是持久进度或当前 Session 权限。独立[分块日志](large-file-chunk-journal.md)在派发前记录
Unknown，之后准确记录确认，不恢复尝试，也不以元数据证明当前字节。
另行的[整上传核验](large-file-whole-verification.md)有序读取当前绑定块，检查整文件摘要并
复核原来源/文件快照；元数据观察不确认发布、不恢复回执，也不读取日志状态。
另行[发布元数据](large-file-publication.md)要求准确完整已确认日志与新鲜真实字节，只插入一条
不可变记录，之后继续复核原来源、日志、发布身份及同一个文件观察。存储行不是当前文件健康或
授权；提交确认之后的失败可能保留记录，而原调用方仍 Unknown。
另行[Session 私有元数据](large-file-session-metadata.md)从当前审计过的 Human 绑定推导 owner／
账号代次，在一笔 READ COMMITTED 认证源事务内预留本人上传、读取本人上传／Published 元数据。
借用存储助手保留原身份及选中行锁；共享私有工作守卫在最终检查复核最初认证源／注册表关系身份。
它不调用发布器或读取文件。另行[纯文件授权契约](large-file-access-contract.md)按准确工作区／
账号或版本／发布者／接收者快照匹配，带明确活跃／撤销状态及有界有效期，不认证所提供授权，
也不进入这些命令。发布及接收撤权独立。物理磁盘分配、持久审计文件权限及无特权集中数据服务
仍需分别审阅，桌面配对在集中分发之后。此模块不进入 `AppState` 或路由。

另行[未发布的发布权限账本](large-file-publisher-grants.md)不在 0.5.6 标签内，固定全新命名空间、
不可变可信签发者／主体及有界修订历史。本人 Session 元数据读取推导当前账号，以写屏障保留
授权记录至最终认证源授权及提交确认。它不认证授权管理或消费发布权限；后续明确的
`ManageFileGrants` 边界与教师身份、工作区角色标签及部署管理分开。接收授权和字节尚未接线。

后续 [Session 管理适配](large-file-grant-management.md)补上独立宿主配置 `ManageFileGrants`，
不新增 Registry 策略。它固定准确管理者及账号代次，从当前审计成员推导签发／撤销者，
通过原认证源固定复核签发目标。借用写入、延迟刷新、全账本复核及最终新鲜 Session 授权
共用一个认证源事务。旧配置 clone 排空／销毁前仍可生效；持久在线管理权撤销及实际
该管理适配本身不消费发布权限。

独立 [Session 文件发布](large-file-session-publication.md)为不透明可信 attempt 消费当前发布授权。
初始准确审计操作者／授权准入后释放全部 SQL，再校验真实字节；原认证源／Registry／授权固定
跨越工作间隙。新认证源事务重取原授权／上传／日志屏障，将插入、延迟工作／全账本／最终操作者
及新鲜有效期检查共享提交；确认后才进入既有原对象复核。旧可信发布器保持独立，无接收者、传输、恢复或在线挂载。

后续[接收账本](large-file-recipient-grants.md)独立保存准确文件版本及签发者／发布者／接收者
账号代际。借用本人读取持有原固定和三表历史屏障直到最终认证源授权及提交；发布撤权不级联，
认证接收授权管理和下载准入仍是独立门槛。

10 月 12 日[发布者本人分享](large-file-sharing.md)补上管理消费端：当前准确发布权限、本人
可信 Published 版本及活跃接收者，与新接收写入共享一个认证源事务复核。原发布者可在原
写屏障内不依赖当前发布许可停止旧分享；不增加字节 IO、全局管理代办、下载准入或在线挂载。

独立[接收者下载清单观察](large-file-download-manifest.md)将本人当前接收授权与记录原发布者／
账号下准确 Published 版本相连。SQL 文件／版本条件在他人发布正文解码前过滤；原记录及
新鲜接收授权／Session 有效期共用一次认证源提交。返回的是私有元数据，不是缓存字节权限；
不做文件工作，不检查发布许可／发布者生命周期，也不增加传输。

独立[已校验分块读取](large-file-chunk-read.md)先确认当前准确接收资格及原 Published／根绑定，
释放全部 SQL 锁后进行私有文件工作。限定长度／EOF／单块摘要及原文件／根核对完成后，新事务
重入同一份原 Session／来源／Registry 及元数据观察，再允许披露。工作与结果额度覆盖真实任务
和返回字节；不增加传输或新鲜整文件摘要。

独立[二进制分块 HTTP 适配](large-file-chunk-http.md)把严格准确版本 GET 接到同一条认证源命令。
专用 cookie／标记／Origin 及空正文准入先于 SQL；成功的 `Bytes::from_owner` 将 HTTP 和认证源
响应名额保留到数据 clone／slice 的最后所有者丢弃。首帧十秒窗口拒绝过晚披露，没有后台计时器；
不追加 IO 或授权，未接正常应用挂载或客户端保存。

另行 [HTTP 分块接收器](large-file-chunk-receiver.md)校验已提供响应的准确头、有界帧、真正 EOF
及单块摘要，再复用独占 `ChunkStaging`。私有 reader 将缓冲／控制名额移入真实排队／运行保存
任务，取消等待者也不提前释放。不透明成功元数据只确认本次本地调用；不增加主动联网、远端
回执、整文件拼装／续传或运行挂载。

显式[单块客户端](large-file-chunk-client.md)现组合可信固定 HTTPS／字面环回 HTTP、逐次原生
Session cookie、有界响应头等待及同一接收器。禁重试／跳转／代理／解码，私有额外请求名额进入
真实保存任务。默认正常证书／SAN 校验，可由可信宿主补充有界公共 CA 根；不挂监听、不签发
Session；`fetch_and_stage` 入口不获取清单、不拼装整文件或续传。

另行[私有拼装](large-file-chunk-assembly.md)只读取已有旧式 `v1` 分块，在同一个原私有根独占
创建 `f1` 文件。预核验、校验复制、原 inode 读回及最终原输入／根复核都包含实际整文件摘要。
一个任务共享暂存准入并跨取消持有；只移动元数据不授予恢复、网络调度、用户选目标路径、
发布或运行挂载。Source `u1` 路径保持独立。

## 5. 核心数据流

0.5.8 收录的[顺序下载调用](large-file-download-client.md)等每块真实确认后才请求下一块，
最后使用同一个原根拼装。独立克隆共享流程门限默认 4（1–16），名额进入真实保存／拼装任务，
取消不续跑循环；其他门限仍独立。首个失败保留文件，不是进度或最终远端权限。此提供清单
入口不获取元数据；界面保存、续传及正常启动仍未接通。

独立未发布的[清单 HTTP 适配](large-file-manifest-http.md)接受六项准确原始选择器，从可信原
配置取 scope，恰好调用一次既有当前接收者元数据命令。有界直接 JSON 及错误正文持续持有
独立克隆共享名额至正文结束／丢弃；不读文件、不挂载。

新增[准确清单客户端](large-file-manifest-client.md)通过原私有传输及独立元数据 gate 获取
固定端点，严格帧 EOF／JSON／完整版本核验先于可选顺序下载核心。整流程准入先于 GET，
不重复获取；即使空获授权文件也须 GET。匹配元数据不是后续字节权限或续传。

新增[显式私有保存](large-file-save.md)借用原拼装确认，其内部只读输出／根描述符及完整
清单绑定保有准确对象。宿主另选已有私有父目录和新 basename；一个原暂存 worker 跨取消
保有独占校验复制／同步／原 inode 读回。不接界面对话框、覆盖、采用、远端授权、续传或挂载。

新增[授权交付调用](large-file-delivery-client.md)将这些阶段合为一次显式操作，原整流程名额跨真实
块／拼装／保存任务及取消存活；首失败停止，不重试／采用，界面保存、续传和正常挂载仍独立。

独立[本人普通目录目标](large-file-user-save.md)以明确选择允许 0700／0750／0755，不放宽
私有暂存；核对原目录 UID／GID／模式并沿用实际保存，文件选择、共享可写目录、续传和挂载仍独立。

可选[实时交付观察](large-file-delivery-progress.md)仅提供单调用最新阶段与真实块ACK前缀，
不加回调或消费队列；全部暂存不是保存完成，关闭不是任务终止或回执，界面／持久进度／续传仍独立。

可选[协作式取消句柄](large-file-delivery-cancellation.md)在请求被选定时停止单调用等待。
丢句柄不取消，已派发任务仍持资源并可能完成；请求不是即时派发屏障，也不授予清理许可。

显式[整交付HTTPS验证](large-file-delivery-https.md)以一次性原生TLS对端测试既有链路；
传输身份不是当前文件授权，loopback验收不等于已部署局域网、界面或无特权服务隔离。

显式[分发路由组合](large-file-distribution-router.md)现从同一个所给Source及固定分块workspace
派生两个端点，HTTP预算仍独立；缓存配置一致性不是Session签发、正常挂载或特权隔离。

0.5.8 标签之后未发布的[真实Source／HTTPS联验](large-file-source-https.md)增加同一条原生
授权／文件／router／TLS／保存测试链，覆盖派发前撤权及真实响应正文取消；不改生产监听、
策略或分日期张量评分。

### 平台工作与授权

显式准备层将工作、内容、判断和执行分开：

| 对象 | 含义 | 不能混同为 |
|---|---|---|
| TaskDefinition | 准确包/任务版本及明确自动评估绑定：证据 Schema/策略引用同时存在或同时不绑定 | 调度器、已安装插件或权限 |
| TaskSnapshot | 有归属的工作项，可含冻结定义、准确输入引用、状态及预期修订 | 源码、内核作业或已验收结果 |
| ArtifactRevision | 不可变字节及其所有者、类型、继承关系、准确版本 ID 和摘要 | 浮动最新版、执行安全证明或按相同摘要共享的权限 |
| ReviewRecord | 绑定版本的人工/规则判断、目标与证据引用、不可变修改历史 | 自动 Task 验收、跨用户访问或仅靠解码成立的证据验证 |
| Run | 未来持久执行身份，与工作状态独立 | 已实现的通用执行存储；当前 Runner 租约/作业仍是教学运行时状态 |
| EventEnvelope 与 outbox | 业务状态事件契约及存储侧原子记录 | EventBus 遥测、投递服务或恰好一次执行 |

Task 当前状态包括 Draft、Ready、InProgress、Blocked、InReview、Cancelled，没有 Accepted/Done。
取消 Task 不会取消 Runner 租约、卸载程序或清理文件；规则 Passed 和人工 Approved 也不自动推进任务。

当前 Session 适配器在同一个来源持有的数据库事务内解析有效账号代次、身份绑定、活跃工作区成员
及经审计策略。所有者来自这一核实后的上下文，不来自客户端 Principal 或角色名。私人工作 API
默认不允许教师或工作区管理者访问他人的 Task/Artifact/Review，实例部署权也独立于工作区成员身份。
提交前会再次检查命名空间身份、当前 Session 和受影响记录；超时不证明回滚，也不允许盲目重试。
详见[Session 命令](collaboration-session-commands.md)。

Task 输入命令在任务/outbox 写入前后验证准确且属于本人的 Artifact 引用，先锁 Task，再按统一顺序
锁 Artifact。手工输入适配器要求 1–32 项，目录适配器允许 0–32 项；零输入仍须验证 Artifact
命名空间元数据。目录准入比较完整冻结定义，但不把字节转换成类型化证据，也不执行提供器评估策略。

修改内容分两步：先发布新的不可变 Artifact 版本，再用预期修订替换 Draft Task 的输入引用。
换版同时检查旧、新引用，包括被移除的输入；保留 Task 身份、定义及早期内容/审阅记录。
旧修订、未改变的输入列表和非 Draft 换版都会明确失败。发布与换版是两个事务：后者失败不会撤销
前者、授权删除文件或证明可以安全重试。浏览器尚未调用这条流程。

这些存储只使用 PostgreSQL，失败时拒绝操作，不继承在线教学服务的内存/文件降级。Schema 只能
显式安装到空命名空间。通用定义/输入 Task 存储使用 Schema **2**；独立标题/文本清单存储使用
Schema **3**，包括其显式手动与目录模式。核心契约 Schema 仍为 **1**；旧格式或不兼容存储
会被拒绝，不自动升级。不可将全新安装模板直接用于在线命名空间，也不能修改旧元数据
绕过检查。准备层账号/身份生命周期、本地 `cyanrex-provision` 工具和只读核对器，同样不会迁移
或替换在线认证。

### 从历史提交继续

学习中心只把实验 ID 和提交 ID 带到编辑器。编辑器调用
`GET /learning/attempt?attempt_id=...`，服务端按当前 Session 所有者查询，教师/管理员也不能
通过该接口指定其他学生。返回原始提交与当前评语，并设置 `Cache-Control: no-store`；不存在和
他人记录统一返回 `404`，非法 ID 返回 `400`，存储错误返回 `500`。启用中的 PostgreSQL 按所有者
和 ID 绑定查询，失败不静默读取旧文件副本；本地沿用快照加载，记录、评语和存储格式不变。

编辑器先预览记录，明确确认后才替换草稿并恢复实验/模板上下文，清除旧结果与断点，但不运行、
挂载或卸载。之后手动运行沿用既有执行路径并新增尝试。界面状态绑定目标链接，取消和实验/记录
匹配检查拒绝过期响应，实验模板不会因导航而自动加载。保留/重试和模板不可用的行为见
[学生指南](student-guide.md)。

### 身份流程

```mermaid
sequenceDiagram
    participant B as 浏览器
    participant R as Auth 路由
    participant A as AuthService
    participant P as PostgreSQL
    B->>R: 密码 + TOTP
    R->>A: 身份验证
    A->>P: 读取用户 / 保存 Session 摘要
    A-->>R: Session Token 与角色
    R-->>B: HTTP-only Cookie
    B->>R: 后续请求携带 Cookie
    R->>A: 验证 Session 与角色
```

原始 Session Token 只进入浏览器 Cookie，持久化层只保存 SHA-256 摘要。密码使用 Argon2；
旧摘要校验只为迁移兼容保留。

### eBPF 执行流程

```mermaid
flowchart LR
    C["编辑器源码"] --> V["POST /ebpf/check"]
    C --> X["POST /ebpf/complete"]
    C --> R["POST /ebpf/run"]
    V --> CL["clang 诊断"]
    X --> CL
    R --> RM["RunnerManager 租约"]
    RM --> CL
    CL --> L["bpftool 或 Aya"]
    L --> K["Verifier + 内核 Hook"]
    K --> O["Ring Buffer 或 Trace Log"]
    O --> EB["EventBus"]
    EB --> WS["WebSocket 订阅者"]
    EB --> P[(PostgreSQL)]
```

仅检查请求不会加载程序；运行请求必须通过身份和输入校验后才会编译、加载。`bpftool` 是兼容性
最广的路径，Aya 当前负责已支持的 tracepoint 路径。

`RunnerManager` 为每次运行创建唯一租约，执行全局和单用户容量限制，并在成功、失败、超时或
任务取消时释放租约。用户可通过 `GET /runner/status` 查看当前容量；教师专用的
`GET /runner/overview` 还会列出活动租约的所有者和截止时间。本地 Runner 会明确报告
`isolation=shared_kernel`：配额属于资源控制，不是安全隔离边界。临时工作区和 bpffs pin 按实例
及匿名化用户命名空间分开，运行作用域结束后会删除临时编译文件。

运行请求把 `RunnerExecutionRequest` 交给 `RunnerDriver`，Manager 在分发前检查请求用户与租约
所有者一致。挂载清单、卸载以及 Aya 调试重试前的清理也使用选定驱动；驱动在自己的执行环境验证
卸载结果。清单和卸载都有超时上限，不要求短期执行容量租约仍然存活。后端不可用时，不会返回成功
的本机空清单或退回本机卸载。`LocalProcessRunnerDriver` 保留原有 `EbpfLoader` 和共享内核行为。

编译检查和语义补全也使用选定驱动，携带 Session 用户、源码、所选头文件元数据和光标位置。
每个 Runner Manager 独立提供 2 个检查、3 个补全名额，不占用运行租约；整个驱动调用分别最多
15 秒、8 秒，若 Runner 配置的超时更短则取更短值。容量不足返回 `429`，后端不可用或不支持返回
`503`，超时返回 `408`，不回退本地。诊断结果保持现有 HTTP/JSON 契约，未知缓存状态不记为未命中。
取消请求会释放名额并归还进行中统计；本地适配器按用户区分缓存，编译源码工作区使用私有权限并随
作用域结束清理。

这层接口仍未完整：挂载验证、事件流、环境探测和编译设置还有本机路径。所选头文件元数据仍包含
本机路径，远程驱动还需可验证的头文件包，不能把这些路径直接当作客体可读文件。后续隔离驱动必须
覆盖完整生命周期，并如实报告边界。未知 `CYANREX_RUNNER_MODE` 仍会让 Engine 启动失败，不会静默降级
到特权本地执行。[Linux 桌面/局域网目标架构](classroom-isolation.md)定义了环境归属和 VM 恢复要求；
目前尚未开启 VM 执行。

Runner 模式由 `CYANREX_RUNNER_MODE` 配置（当前为 `local_process`）；配额由
`CYANREX_RUNNER_MAX_CONCURRENT`（默认 `2`）、
`CYANREX_RUNNER_MAX_PER_USER`（默认 `1`）和 `CYANREX_RUNNER_TIMEOUT_SECS`（默认 `45`，范围
`5`～`300`）配置。不能只修改模式名称来暗示更强的隔离能力。

### Runner Agent 控制面 v1

可选的内存 Agent 注册表连接远程 VM 或容器编译节点，但不会让远程执行变成隐式行为。
`POST /runner/agent/register` 登记协议版本、真实隔离类型、容量、能力和标签；
`POST /runner/agent/heartbeat` 更新健康状态与空闲容量。节点超过 TTL 后显示为 `offline`，超过保留期
后自动删除。`GET /runner/agents` 仅允许教师读取节点清单，并明确返回控制面是否启用。设置页将它
与 `GET /runner/jobs` 组合为每 10 秒刷新的运维面板，且不展示源码或作业输出。注册表不会持久化，
Engine 重启后需要 Agent 重新注册。注册请求体上限为 64 KiB，注册表最多保存 256 个节点。

只有配置至少 32 个字符的 `CYANREX_RUNNER_AGENT_TOKEN` 后才会启用 Agent 接口；Bearer Token
仅在注册时使用。注册会一次性返回每节点独立的 256-bit 凭据，重新注册会轮换凭据。
`CYANREX_RUNNER_AGENT_TTL_SECS` 默认 30 秒，`CYANREX_RUNNER_AGENT_RETENTION_SECS` 默认 300 秒，
`CYANREX_RUNNER_AGENT_SIGNATURE_WINDOW_SECS` 默认 60 秒。

注册示例：

```bash
curl -sS -X POST http://127.0.0.1:8080/runner/agent/register \
  -H "Authorization: Bearer $CYANREX_RUNNER_AGENT_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "agent_id":"lab-vm-01",
    "protocol_version":1,
    "agent_version":"0.3.7",
    "isolation":"virtual_machine",
    "max_concurrent":2,
    "capabilities":["bpftool","btf","ringbuf"],
    "labels":{"room":"a","arch":"x86_64"}
  }'
```

注册响应包含 `credential` 和 `signature_scheme=hmac-sha256-v1`，并设置
`Cache-Control: no-store`。后续所有 Agent 请求都携带以下 Header：

- `X-Cyanrex-Agent-Id`；
- `X-Cyanrex-Agent-Timestamp`：当前 Unix 秒；
- `X-Cyanrex-Agent-Nonce`：每次新生成的 16～64 字符标识；
- `X-Cyanrex-Agent-Signature`：小写十六进制 HMAC-SHA256。

HMAC Key 是注册返回的凭据字符串，规范化 UTF-8 输入为：

```text
CYANREX-RUNNER-V1\n
POST\n
/runner/agent/heartbeat\n
lab-vm-01\n
<unix-seconds>\n
<nonce>\n
<exact-body-sha256-lowercase-hex>
```

`POST /runner/agent/heartbeat`、`POST /runner/agent/jobs/claim`、
`POST /runner/agent/jobs/sync` 和 `POST /runner/agent/jobs/result` 都使用相同签名格式。计算摘要的
正文必须与实际发送字节完全一致。签名超过时效、正文被修改或 Nonce 被重复使用都会返回 `401`。

教师可以通过 `POST /runner/jobs/probe` 投递探针，通过 `POST /runner/jobs/compile-check` 显式投递
只编译作业，还可请求取消并查看队列。健康 Agent 按容量和能力领取作业，取得 256-bit Lease 和截止
时间，通过 `/sync` 获取取消请求，最后回传有大小限制的结果。内存队列最多保留 512 个作业，终态
保留 15 分钟。编译源码只出现在带签名的领取响应中，清单只记录字节数。

已登录的编辑器用户可通过 `GET /ebpf/check/backends` 获取脱敏后的合格节点子集。显式选择 Agent 后，
编辑器使用异步的 `POST /ebpf/check/remote`、同名状态 GET 和取消接口。队列按 Session 用户名绑定
作业，对其他用户隐藏，每个用户最多同时进行两个远程检查。检查默认留在本地；所选 Agent 不可用时
明确报错，不会静默回退。`/ebpf/run` 仍在本地执行。

用户绑定的检查未领取排队窗口为 35 秒，在下一次队列交互时清理；过期释放源码和用户活跃名额，
不修改已领取执行期限。教师管理的无用户归属任务保留原有排队/取消规则。Agent 领取按上报的
进行中加空闲容量计算总可用量，未完成租约只扣一次，并保留主动预留容量。执行前同步发现租约
丢失即拒绝执行/上报，客户端继续轮询；响应解码逐块执行 640 KiB 正文限制，包括无长度头响应。
这些边界不增加远程加载或执行中的持续取消监控。

独立的 `cyanrex-runner-agent` 二进制为 Linux、WSL2 和无特权容器实现了这套协议。它使用 Rustls
HTTPS 客户端，禁用重定向和环境代理，只在内存保存签发凭据，并在 Engine 状态丢失后自动重新注册。
探针只读取 `/proc/sys/kernel/osrelease`；可选编译模式以固定参数和资源限制调用 Clang，不经过 Shell、
不加载 eBPF、不返回目标文件。客户端和服务端都会拒绝 `shared_kernel` 的编译能力。部署方式见
[Runner Agent 使用指南](runner-agent.md)。

打包产物包含相同 Agent 二进制和显式启用的 `runner-agent` Compose Profile。独立管理脚本准备私有
Bootstrap Secret，并启动加固后的无特权编译容器；配套冒烟测试使用已配置的部署教师身份登录、发现脱敏
后端、提交用户私有编译作业、轮询并验证归一化结果。

Engine 重启或记录被回收后，Agent 必须重新注册；使用相同 ID 注册会替换旧记录。凭据错误返回
`401`，控制面未启用返回 `503`，元数据或容量无效返回 `400`，未注册节点的心跳返回 `404`，请求体
过大返回 `413`。

源码断点会在编译前加入不改变行号的 `bpf_printk` 探针。API 返回每次运行独立的调试会话标识，
以及已插桩和被拒绝的源码行。匹配的 Trace Log 会转换成 `ebpf.debug_breakpoint_hit` 事件，其他
调试会话的标记会被丢弃。如果插桩后的源码无法编译，加载器会使用未改写源码重试，避免调试功能
让原本可编译的实验直接失败。这类探针只观察执行，不会暂停内核程序。调试 tracepoint 时，如果
bpftool 能加载却不能挂载程序，系统会清理未激活的 pin 并通过 Aya 自动重试。

### 持久化与降级

PostgreSQL 优先保存用户、Session、事件、事件设置、脚本和学习尝试。启用 `CYANREX_DB_FALLBACK` 后，
各服务可以独立降级：

- 账号/会话读取、注册与登录可降级到进程内存；
- 事件降级到有上限的用户内存缓冲；
- 脚本降级到 `CYANREX_DATA_DIR` 下按实例隔离的 JSON；
- 学习尝试降级到 `CYANREX_DATA_DIR` 下按实例隔离的 JSON；
- 已下载头文件及选择状态始终使用文件系统。

降级可保证课堂在数据库短暂故障时继续运行，但内存用户、Session 和事件在 Engine 重启后会丢失。

配置认证持久化后，退出、改密和删账号不能只改内存就确认成功。未确认的存储写入返回 `503`
并保留 Cookie；账号与会话删除采用同一事务。如果此前的读取失败已锁定认证数据库降级，需
恢复存储并重启 Engine 后才能继续这些操作。主动采用纯内存模式的实例仍沿用易失行为。
重试与撤销限制详见[安全指南](security.md#会话与数据库故障)。

在 SQL 启用时开始的登录，会在同一事务中插入会话、复核已验证凭据，再发布缓存与 Cookie。
SQL 写入失败或登录期间账号被删除/重建时，不会静默改为内存写入成功；此前已进入的降级仍是易失的。

本地脚本沿用 JSON 数组格式。克隆存储实例共用写入准入锁，覆盖冷加载、同目录私有临时文件、
flush/原子 rename 与缓存发布；已交接请求取消后仍完成此序列，排队时取消则不变更数据。
仅缺失文件视为空；损坏、不可读或所有者不符的存档不覆盖，也不缓存为空。新 Unix 文件/目录采用
0600/0700 权限。这不提供 fsync 持久性或跨进程写锁。

事件筛选删除原地保留不匹配记录，不再从有界缓存重写 SQL 数据。历史与未读数按同一锁顺序更新，
存活记录保持已读状态。HTTP 删除在变更前拒绝非法值、未知字段与无效时间范围，SQL 与内存共用
冻结时间截点；不带筛选仍明确表示删除本人全部事件。

事件发布与变更按账号串行准入。变更先等待原有 2,048 格持久队列中的屏障，再操作 SQL；同账号后续
发布等待缓存更新完成，其他账号保持独立准入。设置与保留裁剪、历史替换分别使用 SQL 事务，批量/
替换写入绑定原生 JSON。同时间戳保留发布顺序，SQL 分页用行 ID 打破并列；私有替换接口拒绝异账号
记录。内存设置/历史/未读取得全部锁后才变更，迟到的冷设置读取不覆盖新缓存；删除/设置/替换清除
DropNew 容量缓存。

等待准入时取消不产生变更；SQL 操作一旦交接，即使调用方离开也会完成该序列。屏障及选定的建表/
设置/变更存储阶段各有 10 秒等待限制，不是整个请求的统一期限，也不是 SQL 已回滚的证明。队列满/
关闭、屏障失败和存储超时会记录警告，并锁定原有易失内存降级直到重启，不另起绕过队列的写任务。
HTTP 读取使用下述明确失败策略；旧不可失败的服务快照/未读帮助函数为兼容调用方与 benchmark 保留
尽力内存回退。这仅保证单 Engine 内的顺序，不是跨进程锁、崩溃恢复、持久
重放；旧帮助函数并未新增持久 HTTP 确认，HTTP 变更现遵循下文单独的确认策略。
见[沿链路抓虫 08](functional-network-bug-hunt-08.md)。

DropNew 冷准入在发布前读取本账号 SQL 行数，随后独立计算持久行与本地已接受但可能未入库的事件，
不复用会过期的写任务 SQL 计数缓存。删除/设置/替换在屏障后清除两份计数；取消准入不占名额。
计数读取失败沿用锁定的易失内存降级。写任务不再持有自己的生产者句柄，最后一个外部生产者退出后，
运行时仍存活且 SQL 健康时可排空队列并释放任务；这不是进程退出排空、写入期限、崩溃恢复或外部
SQL 写入协调。见[沿链路抓虫 09](functional-network-bug-hunt-09.md)。

HTTP 历史、JSON/CSV 导出和未读读取区分显式内存模式与已配置存储。建表/查询/行解码失败或读取
等待达到 10 秒，返回不带存储细节的 no-store `503`，不把持久化锁定关闭，也不改用内存冒充成功。
此前已锁定的存储降级、非法数据库 URL 同样返回 `503`；仅恢复 SQL 不能合并易失事件。历史 SELECT
不跨读取缓存预编译计划，以便列类型修复后重试；该读取策略不改变其他 SQL 缓存和事件发布降级。
非法查询字段、格式、溢出或反向时间范围返回 no-store `400`；成功格式和会话所有权不变，读取仍
不等待待写事件排空。见[沿链路抓虫 10](functional-network-bug-hunt-10.md)。

HTTP 标记已读/删除现在使用可失败确认，与旧 Rust 尽力返回帮助函数分开。配置了存储就必须确认
SQL 成功；屏障失败、非法配置、此前已降级或写入未确认均返回通用 no-store `503`。明确的查询/建表
错误保留内存，可修复后重试。服务层协作式等待最多 10 秒，包含账号准入；SQL 已交接后即使调用方
离开，仍持有准入直到缓存发布完成。超时/取消不代表回滚，须核实状态后手动重试；原有屏障/存储
超时仍可能锁定降级，需要修复存储并重启，不自动对账。显式内存模式保持易失行为，删除在取得全部
缓存锁后才变更。成功结构、所有权、CSRF 和无筛选删全部的语义不变；删除参数解析/校验错误统一
为 no-store JSON `400`。不新增崩溃恢复、多 Engine 或恰好一次保证。
见[沿链路抓虫 11](functional-network-bug-hunt-11.md)。

HTTP 保留设置现在也遵循明确失败/确认边界。GET 直接读取已配置存储，不写运行时策略缓存；缺行
使用有效的 500/DropOldest 默认值，但非法持久上限/策略、解码失败或存储不可用返回私有 `503`。
读取等待最多 10 秒，可修复后重试。POST 在同一事务确认策略与裁剪后，按账号准入一起发布本地
设置/历史/未读/容量状态；调用方 10 秒期限或取消不代表回滚，已交接操作可能稍后完成。明确 SQL
错误不改内存。请求 50..50000 截断、成功结构、所有权及 CSRF 不变；JSON/类型/请求体大小错误
保留原 HTTP 状态，统一通用 no-store JSON。旧运行时策略缓存/降级与外部写入一致性不变。
见[沿链路抓虫 12](functional-network-bug-hunt-12.md)。

本地学习记录采用共享只读快照：读取不复制所有源码，新增共享未修改记录，评语只替换被编辑的
记录。首次加载的文件 I/O、UTF-8 校验和解析在阻塞工作线程执行，与提交共用同一写锁，交接后
请求取消不丢弃成功初始化；仅缺失文件视为空记录，其余错误可以重试。仍需完整输入字符串和
全部解码记录。最近页先做有界选择再复制返回载荷，进度以单次遍历聚合；阻塞工作线程以 64 KiB 缓冲流式
写入整份 JSON，flush、rename 后发布内存，请求取消后仍持有写锁完成提交。未新增 fsync、
崩溃恢复、跨进程协调、SQL 投影、HTTP 分页契约或保留策略。
历史、进度和教师读取现会把本地加载或选中的 PostgreSQL 模式/查询失败返回为通用 `500`，不再
投影成空记录或零进度；成功读取和存储错误均为 no-store。选中 SQL 后不会为这次读取静默转到
旧本地快照或关闭连接池，原有运行记录写入降级仍保留。本地提交排他创建同目录随机临时文件，
新建 Unix 文件/目录采用 0600/0700，失败后尝试清理临时文件；不更改既有父目录权限，数据路径
仍需可信所有权。详见[学习记录存储](learning-storage.md)。

### 事件流恢复

`/ws/events` 保持按用户发送原始 Event JSON。即使是 GET，握手也检查会话及 Origin/Referer。
订阅在握手完成前按会话用户建立；本人队列 lag 时发送 `1013` 关闭码，socket 发送有超时上限。
同一用户的连接共享不可变事件及惰性 JSON，最后一个订阅退出时清理队列。他人流量不能挤掉
该队列中的事件，但总内存随活跃用户和载荷增长，共享进程资源并未隔离；旧全局服务订阅接口仍兼容。
事件中心和断点面板共用有界重连及快照恢复逻辑，恢复后仍显示可能缺失的提示。
这只是最近历史视图，不是持久或恰好一次的重放协议。超时、客户端迁移、快照竞态与异步持久化
限制见[事件流恢复](event-stream.md)。

## 6. 部署拓扑

| 模式 | 前端 | Engine | 数据库 | 实际观测内核 |
|---|---|---|---|---|
| Docker | 容器 | 特权容器 | 容器 | Linux 宿主机或 Docker VM |
| WSL2 | 本地 Node | 本地特权进程 | Docker | WSL2 内核 |
| Native Linux | 本地 Node | 本地特权进程 | Docker | 本机 Linux 内核 |

所有模式统一从 `start.sh` 启动。`CYANREX_INSTANCE_ID` 用于隔离本地数据、Compose 资源、
启动锁和默认卷名；多实例还必须使用不同的前端、Engine 和 PostgreSQL 主机端口。

Engine 容器需要内核能力、宿主 PID、bpffs、tracefs 和内核模块挂载，因此必须视为特权教学沙箱：

- 默认只绑定回环地址；
- 远程访问优先使用 SSH 隧道或 TLS 反向代理；
- 局域网访问必须显式配置 CORS 来源；
- 不接受不可信或匿名用户提交代码；
- 不要让无关业务与 Engine 共用特权运行环境。

### 多学生局域网目标

规划默认 Linux 桌面机支持硬件虚拟化，独立课堂服务器不是必要条件。目标是把无特权教学控制服务与
学生独占 VM 分开；VM 可以运行在学生桌面或受管虚拟化服务器上。环境在实验期间保留，换用户前重建。
这是待实现的部署拓扑，不是现有本地 Engine 的隔离保证。具体要求和缺口见
[课堂隔离设计](classroom-isolation.md)。

## 7. 扩展规则

1. 请求、响应与领域结构进入 `engine/src/models/`。
2. 可复用行为和外部系统访问进入 `engine/src/services/`。
3. 路由只做提取、权限上下文、校验和响应映射。
4. 新端点在 `application.rs` 中注册到准确的权限层。
5. 行为修改前先在 `engine/tests/routes_tdd/` 增加回归测试。
6. 前端页面逻辑变复杂时，移入 `src/features/<feature>/`。
7. 用户文本先补英文目录，再覆盖其他支持语言。
8. 信任边界或部署拓扑变化时，同步修改架构和运维文档。
9. 路由或线上数据模型变化时，重新生成 OpenAPI 文档并同步维护组件 Schema。
10. 任务类型假设、证据解析和规则留在 `domain_packs/`，用非教学夹具证明共享改动。不能让编辑器
    语言或扩展名隐式选择任务策略或执行权限。
11. 私人平台操作通过当前 Session 授权组合，不能把浏览器提供的所有者直接交给可信存储接口。
    同一事务中保留命名空间固定、锁顺序、写后检查及最后授权复核。
12. Task 修改、Artifact 发布、Review 与执行各自独立。连接前必须有显式适配器与失败契约；
    不增加双写者，不静默收编旧数据、孤立内容或未知 Schema 版本。

维护源码不得超过 600 行，文档不得超过 2000 行。CI 会检查文件长度、Rust 格式与测试、
前端构建、权限回归和安全审计，并从新构建、新解压的离线发行包执行真实安装冒烟测试。

<a id="collaboration-ui"></a>

### 协作界面的迭代入口

小组和审阅分别使用独立工作身份与工作区会话。先选要改的流程，再从下表定位状态的持有者。
小组文件位于 `engine/src/bin/cyanrex-platform/session_ui/groups/`，审阅和会话文件位于
`engine/src/platform_http/review/ui/`。

| 想改什么 | 从哪里改 | 应保留的行为 |
|---|---|---|
| 小组导航、发言、成员或档案交接 | `view.js` 组合 `lobby.js`、`discussion.js`、`members.js`、`archive.js`，通用控件在 `controls.js` | `app.js` 持有本次解锁的客户端与回执。面板只接收所需操作。交接格式由入口注入 `handoff.js`。 |
| 草稿、刷新和锁定 | `drafts.js` 核对发言者、可见成员和回执，`updates.js` 管理刷新与空闲期限 | 刷新和重新进入房间共用规则。成员身份变更或锁定后不带入旧草稿。 |
| 收发件箱、会话和审阅决定 | `receipt.js` 连接 `receipt-mailboxes.js`、`receipt-thread-view.js`、`receipt-decision-view.js`，共用 `receipt-dom.js` | 状态转换留在 `receipt-flow.js`。切换语言或重绘不会提交、接纳或撤销。 |
| 原话对照与键盘位置 | `receipt-comparison.js` 从当前会话读取消息，管理选中的两条原话和返回位置。`receipt-thread-view.js` 管理刷新后的焦点。 | 输入框保留未发送的草稿。按钮换了用途，原回调就失效。刷新前主动滚开时保留阅读位置。 |
| 审阅请求与回复 | `receipt-api.js` 负责传输。工作内容、活动分页、消息历史分别由 `receipt-work.js`、`receipt-activity.js`、`receipt-thread.js` 核对 | 发请求前固定本次选择和校验规则。保留单次请求、大小上限、取消与错误脱敏。 |
| 快照和原件 | `receipt-files.js` 管理确认步骤，`file-card.js` 显示卡片并统一按钮和点击判断，`file-jobs.js` 管理每次传输 | 同一面板一次只处理一个操作。旧进度不得覆盖新选择。落盘后停止回读只能说明校验未完成。 |

本机清单与会话文件通过导出的 `.cyanrex` 交接。会话只接收用户选中并确认的一项。
切换卡片或重开面板后，旧文件选择的结果不能再进入预览或启用原件检查。即使卡片编号相同也要重新选择。

在仓库根目录运行 `node scripts/check-collaboration-ui.mjs`。可选 `groups`、`reviews`、`files`
缩小范围，省略时检查三者。加 `--list` 可先看清单。默认只需 Node，无需数据库或 Rust 构建。

```bash
node scripts/check-collaboration-ui.mjs groups
node scripts/check-collaboration-ui.mjs reviews --browser
node scripts/check-collaboration-ui.mjs files --browser --list
```

`--browser` 追加本机浏览器测试，使用 `CYANREX_PLAYWRIGHT_MODULE` 和 `CYANREX_CHROMIUM_PATH`。
审阅和文件测试用合成回复，小组测试通过 Bash 和 Cargo 构建回环宿主。
改动跨页面的授权流程时，按[测试指南](testing-guide.md)使用一次性数据库验证真实会话。
涉及离线草稿交接时，再运行 `bash scripts/test-platform-browser-groups.sh --with-draft`。

增加页面脚本时，小组在 `engine/src/bin/cyanrex-platform/groups/assets.rs` 登记。
审阅在 `engine/src/platform_http/review/ui.rs` 选择基础页、消息中心或文件功能对应的资源表，
并同步 `scripts/tests/reviewPageAssets.mjs` 的浏览器夹具。基础页只能按已启用的功能动态加载可选入口。

只拆分源码时，无需增加页面请求。小组的身份入口为 `identity.js`，会话入口为 `session.js`。
审阅的校验、视图和文件面板分别用 `receipt-contracts.js`、`receipt-views.js`、`file-panel.js`。
按相同顺序更新入口的导出列表和对应的 Rust 资源表。Rust 编译时合并这些独立模块，
顶层变量和导入名称不能重复。无需手动生成文件。

快速检查会核对资源顺序、合并后的语法和静态依赖。浏览器测试还会清点实际的脚本请求。
小组冷启动最多 13 个，审阅页最多 6 个，启用会话文件后最多另外加载 7 个。
消息中心只在专用页面加载。

## 8. 当前有意保留的限制

- 平台方向仍是可信自部署/局域网协作；在线运行时仍为教学应用，不面向公网多租户。
- AI 参与、通用持久 Run 调度、平台跨用户审阅、Task 验收及 outbox 投递尚未实现，契约名称和
  私有集成测试不提供这些能力。
- 浏览器 payload 保存与在线认证/存储切换仍未连接。切换前需要既有数据核对、旧写入栅栏、
  生命周期恢复及经过验证的迁移/回滚方案。
- Engine 是单进程；挂载、模块和降级状态不会在多个副本间共享。
- PostgreSQL 可以共享，但 Engine 横向扩容前必须先设计 eBPF 挂载所有权与协调机制。
- `sdk-js` 保留稳定的人工分组接口，并为全部非 Agent 操作增加生成的 operationId 调用层。
  公共线上模型、操作输入/响应及运行时权限/传输元数据均由 OpenAPI 生成；CI 会拒绝路由、权限层、
  覆盖范围和生成代码漂移，并以冻结的 1.0 前基线阻止输入/输出破坏。包消费冒烟会验证产物形态；
  77 项 additive-only 命名空间基线和明确的弃用窗口会保护人工接口；Registry 发布与长期支持归属仍待确定。
- `modules/` 是动态发现的版本化目录，不是可执行插件运行时；start/stop 只修改单进程状态，
  未知模块名会被拒绝。

这些是显式架构约束。若要移除某项限制，应同时提供协调模型、安全审计、迁移方案和回归测试。

## 9. 决策与实现指南

下列记录说明当前模型背后的详细契约和历史测试证据，与本文互补；某项准备层决策已接受，不代表
功能已经部署。

| 主题 | 详细记录 |
|---|---|
| 基线与身份 | [基础契约和旧系统映射](collaboration-foundation.md)、[身份注册表](collaboration-identity-store.md)、[成员与部署策略](collaboration-access-store.md) |
| 带审计的权限 | [策略审计](collaboration-policy-audit.md)、[身份绑定与退役](collaboration-identity-lifecycle.md) |
| Session 生命周期 | [持久认证来源](collaboration-auth-source.md)、[Session 命令](collaboration-session-commands.md)、[账号删除](collaboration-account-deletion.md)、[密码轮换](collaboration-password-change.md) |
| 显式开通 | [空命名空间引导](collaboration-bootstrap.md)、[本地开通工具](collaboration-provisioning.md)、[只读核对](collaboration-reconciliation.md) |
| 领域无关性 | [任务目录与 eBPF 适配](task-domain-boundary.md) |
| 工作存储 | [Task 存储](task-instance-store.md)、[不可变 Artifact 版本](artifact-revision-store.md)、[Review 历史](review-record-store.md) |
| 私人 Session 操作 | [手工 Task](session-task-commands.md)、[Artifact](session-artifact-commands.md)、[Task 输入](session-task-inputs.md)、[人工 Review](session-review-commands.md) |
| 定义与内容版本 | [目录任务](session-catalog-tasks.md)、[Draft 输入换版](session-task-revisions.md) |
| 显式内容 HTTP 组合 | [手动适配](task-content-http.md)、[目录适配](catalog-task-content-http.md)、[文本发布](text-artifact-http.md) |
| 显式仅创建草稿发布 | [手动尝试](session-task-draft-publication.md)、[目录尝试](session-catalog-task-draft-publication.md) |
| 用户内容编辑 | [本地任务 payload 编辑器](editor.md) |
