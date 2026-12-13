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
也不授权重试、接管、删除或修复。格式 1 和 2 的 changes 表记录原子历史，**不是投递 outbox**。
借用事务的 pending 写入保留原 pins；后续组合调用方负责授权、deferred flush、最终复核及提交。

## 委托事件

**0.7.8，适用于 Unix 上的格式 3。** 所有者可通过引擎接口
`DurableAuthSource::read_session_review_delegation_outbox(token, workspace, acknowledged)`
主动拉取已经提交的签发和撤销事件。处理状态变化时使用此接口。网页上的[所有者发件箱](review-http.md)
用于查看当前邀请进度，不列出完整的事件历史。

签发或撤销事务追加不可变的变更记录，提交前核对由该行生成的事件。事务回滚时，变更和事件一并回滚。
每次拉取都重新检查原安装、所有者当前会话与账号、参与者配置和历史，确认事务后才返回批次。
每条事件包含稳定的 32 字节事件 ID、委托 ID、修订号、状态和记录时间，不包含正文、凭据或读取任务的权限。
已有格式 3 记录无需迁移即可读取。打开账本不会发送消息。

1. 首次传入空列表可读取历史事件。每批通过 `events()` 获取最多 8 条，按委托 ID 和修订号依次排列。
   撤销后仍可读取原签发事件。不同委托之间不保证按提交时间排序。
2. **成功处理后**再持久保存事件 ID。下次拉取时传入同一安装、所有者和参与者配置下已处理的全部 ID。
   若 `has_more()` 为真，带上更新后的集合继续读取。空批次仅表示本次没有待处理事件。
3. 崩溃或丢失响应后可能重复收到事件。消费方可用完整事件 ID 去重。仅记录最大的 ID 可能漏掉后来签发的委托。

确认记录由消费方保管。重复或未知 ID、只确认撤销却未确认签发、超过委托配额两倍（最多 512 个 ID）
的集合都会被拒绝。名单变化后需要明确核对确认范围。引擎不会代为标记已投递、在后台推送或恢复结果未知的写入。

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

## R1e 所有者签发（0.7.5）

所有者可以通过 Unix 上的 Rust 引擎，为某个任务的精确版本签发委托。签发时审阅者
可以离线。读取时需要审阅者自己的有效会话。[R1d 预检](review-delegation-intent.md)
仍可单独使用，预检结果不能代替签发。

### 建立专用账本

1. 用预期工作区、SQL 来源、已持有的 Artifact 句柄、带版本的策略和可选定义目录构造
   `review_delegation_preflight_workspace`。只有无输入的手工 schema 2 任务可省略 Artifact 存储。
2. 用全新的随机 v4 安装 UUID、专用命名空间、配额和预检工作区调用
   `review_delegation_issue_workspace`。宿主负责选择可信 Source。该步骤核对实际配置，
   不读取或创建账本。
3. 将 `workspace.binding()` 和原安装配置一起私下保存。在空命名空间调用一次
   `install_session_review_delegation_ledger` 安装 schema 3。日后重开时按相同配置
   重新构造工作区即可，无须再安装。

仅凭 TaskRef 和 ArtifactRef 无法区分不同安装。schema 3 保存 SQL 来源和两份 SHA-256
摘要。第一份固定 Source 命名空间和 14 张认证及身份表的名称、OID 和所有者。第二份
固定策略、有序定义目录，以及可选的原始文件根目录的路径字节、设备号、inode、所有者、
组和权限。即使任务没有附件，更换这套配置也无法沿用原账本。宿主仍需信任配置、
数据库端点、管理员和文件系统，物理克隆或标识重用可能保留相同的身份信息。

旧格式继续独立运行。直接调用旧存储接口无法打开 schema 3。当前记录和每份历史记录
都在规范 R0 字节前增加 33 字节前缀，用于核对安装、配置、委托 ID 和原始签发时间。
JSON 上限仍为 32 KiB。该校验能发现复制的旧声明和记录混用，不提供数字签名或投递回执。

### 签发、查看和撤销

`issue_session_review_delegation(token, &workspace, id, intent)` 在同一笔由 Source
持有的 `READ COMMITTED` 事务中，从当前会话确认所有者，取得账本写锁，检查双方
人类账号的具体代次和有效成员资格。签发时核验本人任务的精确版本、有序引用、可选清单和
指定版本的实际字节。教师或管理员身份不能代替任务所有者。数据库签发时间必须落在
意向指定的左闭右开区间内。

写入当前记录和历史并执行延迟操作后，命令核对账本的全部预期变更，再次检查任务与文件，
逐项比较写入前后的完整快照与清单。最后一次数据库取时同时检查会话和委托到期时间。
确认提交后才返回记录。签发不修改原任务，也不创建审阅。相同 ID 再次签发会冲突。
提交结果未知时，查看当前状态无法恢复先前的回执，不能自动重放。

用 `workspace.metadata()` 调用原有会话本人查看和撤销命令。即便审阅者退役或内容丢失，
也可按原声明构造 `review_delegation_metadata_workspace` 并调用
`.with_session_binding(saved_binding)`。这条路径核对原数据库、Source 和当前所有者，
无须打开任务存储或文件根目录。过期后仍可查看和撤销。

## R2a 审阅者读取（0.7.5）

使用审阅者当前会话和宿主原来的签发工作区调用
`read_session_review_delegation(token, &workspace, id, expected_revision)`。
这里的版本号指**委托版本**，有效签发记录的版本为 1。任务版本及附件顺序由账本决定。
调用方不能另选所有者、任务或附件。

例如，所有者分享会议议程后又单独编辑了附件。只要任务版本未变，审阅者仍会看到原来
指定的附件版本。如果所有者保存了新版任务，即使只改了标题，也需要重新签发委托。
所有者可以退出登录，双方账号仍须是原工作区中有效的同一对人类成员。

- `Ok(Some(work))` 返回精确任务快照、可选内容清单和逐份校验过的附件字节。
  `inputs()` 按 `task().input_refs` 顺序排列，可以为空。返回值不包含附件父版本、
  账号代次、会话信息或委托历史。
- 委托不存在、属于别人、版本不符、已经撤销或过期、所有者失效、任务已换版时，
  统一返回 `Ok(None)`。原有私人任务与所有者元数据接口仍只允许本人访问。
  教师和管理员没有额外读取权限。
- 会话校验失败、选中记录的历史不一致、存储或配置被替换、文件缺失或损坏、
  超时或无法确认提交时，返回错误，不交付部分内容。

命令在解码记录前先用 SQL 匹配审阅者及其账号代次，在同一笔 Source 事务中持有账本
共享锁，核验任务、原文件根目录和内容。若撤销先取得锁，读取会等它提交后再判断。
若读取先取得锁，撤销需等这次读取结束。返回前会复核账本、所有者、原安装、审阅者、
会话与委托的有效期，并确认事务提交。撤销会阻止后续读取，无法收回已经交付的字节。

## R2b 独立审阅（0.7.5）

所有者可以选择只分享内容，也可以请对方提交一次意见。两种操作均核对原安装、所有者
会话和精确任务版本。

1. 调用 `issue_session_review_delegation(token, &workspace, id, intent)` 仅授予读取权限。
   调用 `issue_session_review_invitation(token, &workspace, id, intent)` 同时邀请对方审阅。
   已有分享不能直接升级。发出新邀请需要新的委托编号。
2. 指定审阅者用自己的会话调用
   `submit_session_delegated_review(token, &workspace, id, expected_revision, edit)`。
   用 `HumanReviewEdit::new` 选择通过、要求修改或仅评论，评语最多 8,192 个 UTF-8 字节。
   只有通过时可留空。引擎根据当前会话和原委托确定审阅人、规则和附件顺序，生成新的
   Review 编号，版本为 1，采用数据库时间。没有附件的手工任务也可以审阅。
3. 原所有者调用 `read_session_delegated_review(token, &workspace, id, expected_revision)`。
   提交和查看都传**委托版本**。`SessionDelegatedReview` 将委托编号、任务引用和任务版本
   与本人意见一起返回。不接受额外证据或改写意见。审阅通过不会改变任务或任务历史。

例如，同事受邀审阅会议议程后可以要求修改。即使发起者已退出登录，只要双方成员资格和委托
仍然有效，同事仍可提交。保存新版议程后，需要再次邀请，旧意见仍保存在账本中。

0.7.5 的 schema 3 在同一空命名空间内安装第四张表 `collaboration_delegated_reviews`，
固定表的物理标识，不接管旧布局。每次邀请占一行，记录待答复状态或唯一一份意见。
签发邀请时，摘要固定完整任务快照和可选清单。即使版本号和附件引用没有变化，审阅者
读取、提交意见、所有者查看及接纳时也会重新计算摘要，以发现意外替换。数据库管理员
仍在信任范围内。

提交时先锁定账本，再核验双方身份和工作内容。写入后执行延迟操作，核对整个账本的预期
变更，包括其他意见。确认提交前再核对任务、双方身份和有效期。并发提交最多一份成功，
重复提交返回 `AlreadySubmitted`，不返回旧回执。会话有效时，委托不存在、只有只读权限、
参与者不匹配、任务换版、委托过期或已撤销均返回 `Ok(None)`。查看尚未答复的邀请也返回
`Ok(None)`。会话失效、存储不一致、写入后复核失败或提交结果未知会返回错误，不自动重试。
所有者只能查看当前仍有效的意见。

## R3 所有者接纳（0.7.5）

只有任务原所有者能明确接纳指定版本。审阅者提交“通过”后可以退出登录，任务仍待所有者
决定。所有者操作时，双方仍须是同一工作区的有效成员。

1. 用 `read_session_delegated_review` 查看受邀者提交的意见。确认前应让所有者核对任务
   版本、审阅人、评审规则和意见。
2. 调用 `SessionDelegatedReview::acceptance_request()` 从“通过”的人工意见生成请求。
   仅评论或要求修改时不生成请求。请求固定委托编号与版本、任务引用与版本、评审规则
   及其版本和精确的 `ReviewRef`。
3. 原所有者明确确认后，调用 `accept_session_task_revision(token, &workspace, &request)`。
   原所有者可用 `read_session_task_acceptance(token, &workspace, &request)` 查看当前决定。

成功时返回原请求中的引用、所有者、审阅者和数据库记录的接纳时间，不含评语、账号代次
或附件字节。每次操作都复核当前会话、双方身份、原邀请、任务、附件字节及通过意见。
私人意见、已取消的任务、与请求不符的记录、过期或已撤销的委托及旧版本均不能用于接纳。
会话校验失败或存储不一致时返回错误。

全新安装的 schema 3 用第五张表 `collaboration_task_acceptances` 保存决定。同一账本中，
每个任务版本只能接纳一次。摘要绑定原签发记录、完整任务快照、可选清单、通过意见和
接纳时间。写入后执行延迟操作并核对整个账本，提交前再次核对原任务、意见和有效期。
接纳不会改写任务状态、任务历史、附件或审阅意见。

例如，两位同事都通过了同一版会议议程，所有者可选择依据其中哪一份意见接纳。并发操作
只能有一次成功。再次提交返回 `AlreadyAccepted`，不重放旧回执。通过另一份邀请查看
返回 `Ok(None)`。保存新版议程后需要重新邀请、审阅和接纳。原委托撤销或过期后，
当前查询不再返回旧决定，历史记录仍然保留，同一版本也不会因此重新开放接纳。
提交结果未知时不自动重试。

## R4 HTTP、审阅者收件箱和所有者发件箱

[R4a](review-http.md) 为指定的两名参与人提供独立 HTTP 路由，R4b1 支持分享前检查。
R4b2（0.7.6）将两者与所有者确认页面组合。0.7.7（2026-12-12）的 R4b3 支持审阅者凭回执提交意见，
所有者凭同一回执接纳审阅通过的指定版本。

**R4b4 和 R4b5，0.7.7。** 只有显式组合的路由提供审阅者的 `POST /platform/v1/reviews/inbox`
和所有者的 `POST /platform/v1/reviews/outbox`。每条路由固定调用者身份，两份列表直接读取现有账本，
不另存一份记录。SQL 先按双方的主体 ID 和账户实例筛出
版本为 1、未撤销且在有效期内的委托，再按
`issued_at DESC, delegation_id ASC` 排序分页。每页最多核验四条候选委托，
额外只读下一条的 ID，判断是否还有下一页。

会话命令核验指定版本的任务和附件，复查账本，最后用同一次数据库取时核对会话及各条委托的有效期。
任务版本已变化的条目会被略过，不从后页补齐，因此空页也可能带有 `next_offset`。
完整性校验出错时整个请求失败。收件箱摘要和手动粘贴的回执均不授予持续访问权。
打开任务或查看意见时会重新核实权限。

审阅者能看到意见是否已提交。所有者还能看到审阅结论。对于通过意见，发件箱沿用接纳查询的检查，
核对委托、具体意见和已验证的任务快照。所有者根据另一条意见接纳了同一版本时，这条记录仍只显示审阅通过。
默认宿主和 SDK 保持不变。

### R4b6 审阅者名单（0.7.7）

[组合 HTTP 路由](review-http.md#从名单中选择审阅者)可以将一名所有者与 1 至 8 名指定审阅者绑定。
宿主为每个人指定公开主体和确切的账户实例，为审阅者设置显示名称。名称仅保留在宿主配置中。
账本沿用原有结构，各组参与人共用总配额。每次预检、分享或邀请只选择一人。
加载名单不会授予权限，也不会预留账本配额。

调用 `POST /platform/v1/reviews/reviewers` 时，同一事务核验所有者的当前会话和账本绑定，
逐一检查配置的账户实例在当前工作区是否可用，提交前复查绑定并完成会话校验。
响应按配置顺序列出当前可用的审阅者。所有者只会看到公开 ID 和显示名称。
审阅者无法查看名单、他人的收件箱或他人的意见。

所有者的发件箱在 SQL 分页前先限定一名审阅者。审阅者的收件箱从当前会话确定参与双方。
从配置中移除某人后，该路由会拒绝这组参与人的访问，包括所有者对旧回执的操作。
修改配置不会撤销或删除委托。如需终止后续访问，应在移除配置前撤销委托。
即使公开主体相同，新的账户实例也不会继承旧委托。

例如，两名审阅者分别通过了同一版本，所有者须选定一条具体意见作为接纳依据。
只有对应的邀请显示为 `accepted`，另一条仍显示 `approved`，同一版本不能再次接纳。
撤销其中一份邀请不会连带撤销另一份。

### 会话列表和消息历史

已启用[双向文字消息](review-http.md#双向文字消息)的组合路由从 0026 和 0027 的原表读取个人已读标记、文字消息和回执。
[会话列表和历史分页](review-http.md#会话列表与历史分页)无需新迁移。每次读取都重新核对当前会话、参与双方和分享权限。
`conversations` 仅列出有效分享，按 `COALESCE(MAX(sent_at), issued_at) DESC, delegation_id ASC` 排序。
列表不返回文字正文。活动中心仍按审阅进度排序。

`message-page` 每次最多返回 20 条消息的正文。数据库查询仍核对整段会话（最多 100 条）的序号、
发言人和消息绑定，页外记录异常也会导致请求失败。已读位置和最早未读来信序号均按整段会话计算，
仅对本人可见。加载历史或同步新消息不会写入回执。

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
cargo test --manifest-path engine/Cargo.toml --locked --test session_review_delegation_issue_tdd
CYANREX_TEST_DATABASE_URL='postgres://explicit-disposable-test-target' bash scripts/test-session-review-delegation-issue.sh
node --test scripts/tests/sessionReviewDelegationIssue.test.mjs
cargo test --manifest-path engine/Cargo.toml --locked --lib review_delegation_store
CYANREX_TEST_DATABASE_URL='postgres://explicit-disposable-test-target' bash scripts/test-session-review-delegation-read.sh
node --test scripts/tests/sessionReviewDelegationRead.test.mjs
CYANREX_TEST_DATABASE_URL='postgres://explicit-disposable-test-target' bash scripts/test-session-delegated-review.sh
node --test scripts/tests/sessionDelegatedReview.test.mjs
CYANREX_TEST_DATABASE_URL='postgres://explicit-disposable-test-target' bash scripts/test-session-task-acceptance.sh
node --test scripts/tests/sessionTaskAcceptance.test.mjs
```

Runner 强制显式可丢弃数据库，并精确列出每个 opt-in SQL 用例。
R1b 的合成管理员需能创建角色及独立数据库，以运行函数权限拒绝用例；不撤销传入基础数据库
中的 PUBLIC 权限。
默认 Cargo 只编译、忽略真实 SQL 用例；库存／CI 接线不是远端通过结果。
这些检查覆盖引擎存储和命令。浏览器、制品发布和局域网部署需要单独验证。

HTTP 层的 `bash scripts/test-platform-review-preflight.sh` 选取 32 项 SQL 测试，
其中名单、[活动中心](review-http.md#活动中心)、[协作会话](review-http.md#协作会话)和[文字消息](review-http.md#双向文字消息)各 3 项。
另有 2 项检查会话排序、名单隔离、历史分页和页外消息绑定。
还有 1 项检查消息来源，在 Linux 下通过内存 TLS 验证两台已配对设备间的增量读取。
`bash scripts/test-session-review-http.sh` 单独选取 8 项独立路由测试。
前置条件和独立的 Chrome 测试夹具见[测试指南](testing-guide.md)。
