# 精确版本审阅授权账本

[English](../en/review-delegation-store.md)

0.7.4 收录的 **R1a／R1b／R1c** 属于[提案 #6](https://github.com/Team-silvortex/cyanrex-lab/issues/6)，
通过独立组合的 `ReviewDelegationStore` 持久化 [R0 意向](review-delegation-intent.md)。
这是**可信调用方的元数据，不是已经认证的共享权限**。原私人 Review、教学登录和私人宿主
路由不变；不要求代码、领域定义或 Run，零内容目标的 Task 意向也有效。

## 显式构造与安装

`new(pool, scope, installation_id, namespace, max_delegations)` 只固定配置。
宿主显式选择专用 namespace、非空 random-v4 安装 UUID 及 1–256 条记录配额。
只有 `install_empty_namespace` 创建三张独立表；已有内容或不完整 namespace 都拒绝，
不修复、不接管已有安装，也不接入正常应用启动或现用数据库安装器。

Marker 固定 Workspace、安装、配额、namespace OID 和全部 relation OID。
原始 search_path 只能选择这个 namespace，不能隐藏不存在的额外项或临时 schema。
读写均拒绝身份、表结构或 shadow table 漂移。重开必须提供相同显式配置，重建同名表不是恢复。

## 元数据操作

- `issue(id, intent)` 为新 `ReviewDelegationId` 记录 revision 1／`Issued`。
  归属来自意向声明的精确 owner 账号，不代表已认证 actor。重复 ID 即使完整内容相同也冲突，
  不重放成功回执。
- `get(id, owner)` 返回仅该所有者的元数据或不存在。先按精确 principal 和账号 incarnation
  进行 SQL 过滤，再解码目标正文；不是接收者读取，也不证明传入 owner 当前已登录。
- `revoke(id, owner, expected_revision)` 只允许精确原所有者进行
  `1/Issued → 2/Revoked`。缺失／非本人选择返回不存在，过时／重复迁移冲突。
  完整意向不可变，包括 Task revision、有序 Artifact 引用、policy、双方账号 incarnation
  及有效期；撤销不要求 reviewer 账号或内容仍然可用。

`StoredReviewDelegation` 只暴露已确认元数据及自有 UTC 签发／撤销时间。
数据库 Unix 整秒在转换为整数前有界检查；时间观察不强制单调递增，也不制造钳制时间，
生命周期顺序由 revision／history 确立。账本不检查意向当前有效期，也不查询 Session、账号、
成员资格、Task／Artifact 业务行、字节或策略实现。已过期意向仍只是元数据；过期／撤销记录
继续占配额。`Issued` 不等于 `authorized`，返回记录不是可复用能力凭据。

## 原子历史与确认

每次迁移在同一事务更新 head 并追加不可变历史。验证选中记录完整历史、有界 canonical
意向字节、全部精确标量和指纹，并核对整个账本预期增量，包括孤儿／超量历史。
写入直接取得固定 writer fence，不先读锁再升级。配额等待后使用新鲜读取，不覆盖只读事务策略。
借用事务的写入／最终复核要求 `READ COMMITTED`；快照隔离会被拒绝，不擅自改调用方设置。
等待 fence 不会让已捕获的 repeatable-read 快照变新。
执行 deferred work 后再次核对原 schema／记录／账本 pins，并在请求 COMMIT 前恢复同步提交；
只有确认 COMMIT 才返回成功元数据。

触发器故障、替换表、被抑制写入或未确认提交都不是成功。超时、取消或丢失确认不证明回滚，
也不授权重试、接管、删除或修复。changes 表是原子历史，**不是投递 outbox 或可靠业务事件服务**。
借用事务的 pending 写入保留原 pins；后续组合调用方负责授权、deferred flush、最终复核及提交。

## R1b：显式 SQL 元数据来源

`new_with_sql_origins(..., origins)` 选择独立的新建 schema 2 账本。不可变 marker 保存完整
canonical `ReviewDelegationSqlOrigins` 声明；schema 1／2 句柄互相拒绝，不升级或首次读取接管旧记录。

可信宿主提供 `ReviewSqlDatabaseOrigin`（PostgreSQL system identifier、数据库 OID 与所有者 OID）、
`ReviewTaskSqlOrigin`（schema 2 或 3、namespace 身份与全部三张表身份），以及可选的
`ReviewArtifactSqlOrigin`（schema 1、namespace 身份与全部四张表身份）。每张表均包含所有者。
这些纯构造器不连接数据库，也不发现或填补缺失值。未声明 Artifact 来源时只能记录零目标意向；
已经声明时，即使意向无目标也要核验。新格式仍提供同一组元数据签发／读取／撤销操作。

安装与签发在原始操作事务中，于写入前和 deferred work 后核验冻结声明。通过固定限定表名
持有锁，不执行业务行查询；全部物理身份核验完成后才读取 schema marker。与此同时检查 marker
scope／版本／形态及普通表约束，保留原账本 search_path。读取 PostgreSQL system identifier
需要已有的显式权限；失败不降级，也不自动授权。每次账本操作均核对原数据库及声明字节。
读取／撤销不依赖原 Task／Artifact namespace 仍然可用，因此内容丢失不会阻止记录撤销。

此处只绑定 SQL 元数据来源，不证明 Task 存在、所有者／版本匹配、业务表结构健康或 Artifact
根目录／字节可用。资源 marker 核验是操作前后观察，不是保持至 COMMIT 的行锁授权；后续命令
仍须保留自己的资源／权威守卫。
PostgreSQL 物理坐标不是密码学身份，刻意物理克隆整个 cluster 可以保留这些坐标；可信连接端点
和操作员边界仍然成立。两种格式都不认证输入的参与者，也不记录当前 Session 签发来源证明。

## R1c：当前 Session 的本人元数据管理

`DurableAuthSource::review_delegation_metadata_workspace` 固定显式 schema 2 配置，
不连接、安装、签发或接管；不接受 owner 或 manager 字段。
`get_session_review_delegation_metadata` 与 `revoke_session_review_delegation_metadata`
从当前 Session 及经过审计的有效 Human 工作区成员资格推导精确 owner Principal 与账号
incarnation。教师／manager 角色不授予他人元数据访问权。

两个命令都使用原 Source 拥有的 `READ COMMITTED` 事务。读取先持有三张表的 SHARE fence，
把原 schema 及选中历史（含不存在）保留至最终复核。撤销直接取得 writer fence，执行 deferred
work 后核对原 pins 和整个账本的精确预期增量。最终 Source／Session／成员资格复核及确认
COMMIT 之后才返回元数据，包括缺失／非本人结果。不把配置的只读策略升级为可写；超时或
丢失确认不证明回滚，也不授权重试。

这些命令只认证当前查看／撤销，**不追溯认证历史签发**。过期意向仍可作为元数据查看。
Reviewer 退役或 Task／Artifact 资源缺失不阻止有效所有者撤销；失效所有者仍不能操作。
宿主负责可信 Source 连接池路由：R1b 不绑定独立认证 Source 安装，也不阻止刻意物理克隆
整个 cluster。不新增已认证签发、内容读取、reviewer 权限、HTTP／SDK／UI 挂载或接纳。

## 尚未成为 Session 授权

独立的 [R1d 所有者预检](review-delegation-intent.md)按配置的 SQL 来源和已持有的根目录
核验拟委托的任务与本人内容。预检不访问本账本，通过预检也不能认证旧记录或覆盖撤销。

TaskRef／ArtifactRef 不包含数据库 namespace 或安装身份。不同独立资源存储可以拥有相同
Workspace 和 Task ID；仅账本自身的安装 pin 不证明 Task／Artifact 来源。R1b 另行固定并核验
SQL 来源；Session 签发／共享使用仍须绑定原认证 Source 与 Artifact 根目录，在同一受守卫事务
中检查选中 Task 和精确所有者字节。

后续命令必须把原始 Source 事务、当前 owner Session、双方有效人类账号／incarnation 与成员
资格、可信 Task／Artifact 来源、精确 Task revision、全部原内容及当前撤销检查保持至最终确认。
Reviewer 退役或内容丢失后仍须可撤销。已有元数据不能被静默接管为已认证授权。
本轮不挂载 HTTP／SDK／UI／宿主，也不接通共享 Review 或 Task 接纳。

## 定向验证

```bash
cargo test --manifest-path engine/Cargo.toml --locked --test review_delegation_store_tdd
CYANREX_TEST_DATABASE_URL='postgres://explicit-disposable-test-target' bash scripts/test-review-delegation-store.sh
node --test scripts/tests/reviewDelegationStore.test.mjs
cargo test --manifest-path engine/Cargo.toml --locked --test review_delegation_sql_origin_tdd
CYANREX_TEST_DATABASE_URL='postgres://explicit-disposable-test-target' bash scripts/test-review-delegation-sql-origin.sh
node --test scripts/tests/reviewDelegationSqlOrigin.test.mjs
cargo test --manifest-path engine/Cargo.toml --locked --test session_review_delegation_metadata_tdd
CYANREX_TEST_DATABASE_URL='postgres://explicit-disposable-test-target' bash scripts/test-session-review-delegation-metadata.sh
node --test scripts/tests/sessionReviewDelegationMetadata.test.mjs
```

Runner 强制显式可丢弃数据库，并精确列出每个 opt-in SQL 用例。
R1b 的合成管理员需能创建角色及独立数据库，以运行函数权限拒绝用例；不撤销传入基础数据库
中的 PUBLIC 权限。
默认 Cargo 只编译、忽略真实 SQL 用例；库存／CI 接线不是远端通过结果。
这些账本检查不代表当前 Session 共享、双人 Review、Task 接纳、浏览器、制品发布或局域网／部署验收。
