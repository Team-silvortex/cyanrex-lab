# 双人审阅 HTTP 接口

[English](../en/review-http.md)

**R4a，0.7.5。** 两个人可以围绕同一个任务版本协作。例如，会议纪要的所有者邀请同事审阅，
查看对方的意见，再决定是否接纳这个版本。没有附件的任务也能走通。双方均无需教学角色、
代码载荷或运行记录。

## 接入范围

在 Unix 上，可信调用方提供已初始化的持久化认证来源、原有的
[会话签发工作区](review-delegation-store.md)、按所有者和审阅者排序的两个不同自然人身份，
以及一个规范的浏览器来源。调用
`platform_http::ReviewHttpState::new(source, workspace, owner, reviewer, origin)`，
将结果交给 `platform_http::build_review_router`。默认并发上限为 4，
可用 `with_capacity` 设为 1 至 16。克隆状态共用配额，响应体传完或丢弃后才释放名额。

每个实例只服务指定的两个人。每次操作都要核对调用者自己的当前会话。
读取和撤销时，账本同时核对双方的主体 ID 和账户实例。同一账本中的各组参与人共用原有总配额。
客户端不能提交账户实例 ID、切换工作区或临时指定另一位收件人。

该模块不会开启监听或安装数据库结构。教学应用和默认平台宿主均未挂载这些路由。
会话签发和安全传输由调用方负责。选择收件人、收件箱投递和 SDK 接入仍需另行处理。

## 分享前由所有者检查

**R4b1，0.7.5。** 单独构造的 Unix 路由只提供 `POST /platform/v1/reviews/preflight`。
例如，会议纪要的所有者可以检查指定同事能否审阅当前选定的版本。预检不会发送邀请、预留名额、
查询已有委托或返回附件。实际分享、邀请时仍须重新验证。

使用原有私有账本的命名空间、所有者、五张表的身份、安装 UUID、配额和保存的会话绑定构造
`platform_host::PlatformReviewLedgerExpectation`。用 `PlatformReviewBinding::new(ledger, origins, policy, owner, reviewer)`
固定人工创建的内容任务来源（结构版本 3）、附件来源（结构版本 1）、策略和参与双方。
再把原有 `PlatformStorageConnector` 交给 `platform_http::build_platform_review_preflight_router(storage, binding)`。
认证、任务、附件和审阅账本使用四个不同的命名空间。默认路由、监听和安装方式不变。

请求头和签发字段与下文的 `invite` 相同，`schema_version` 取 1，**必须省略 `delegation_id`**，也不能传 null。
成功时返回 200，正文只含 `schema_version`、`eligible: true`、`task_id`、`task_revision`、`reviewer_id` 和 `policy`。
版本不可见或已变化、策略不匹配、有效期已过均返回 404。会话失效返回 401，无法核实存储返回 503。
预检结果只反映当次检查，不能授权后续操作。

运行账户对账本只需命名空间的 USAGE 和五张表的 SELECT，拒绝公开授权、账本写权限和转授权。
同一事务内检查原认证来源、账本安装记录、双方当前身份、附件顺序与指定版本的实际字节，
等待后复查安装记录。宿主复核存储后，用同一时刻核对会话及审阅有效期，确认提交后才返回成功。
四个并发名额由路由副本共享，响应体完成或丢弃时释放。请求取消后，已派发的文件读取仍占用工作名额，
直至读取结束。系统不会自动重发请求。

## 从所有者页面分享

**R4b2，0.7.6。** 可信 Unix 宿主可以显式调用
`platform_http::build_platform_review_router(storage, binding, state)`，
传入上述预检所用的 `PlatformStorageConnector`、`PlatformReviewBinding`，以及下文八项命令所用的
`ReviewHttpState`。两端的浏览器来源、工作区、按顺序指定的双方身份及账户实例、资源来源、
策略、账本安装标识、配额和会话绑定必须一致。配置不符时构造失败。九项 POST 操作共用并发名额。

预检连接对账本仍只有读取权限。每条命令都由单独提供的会话来源在独立事务中重新核对权限，
同时核验账本命名空间和五张表的身份与所有者。组合路由不会新建连接池或表。原来的两个路由仍可各自独立使用。

1. 所有者先在宿主登录，再在配置的同一来源打开 `/platform/reviews`，不要加查询参数。
   静态页面支持简体中文、英文和韩文。页面加载后，每个 POST 请求都要独立核对当前会话。
2. 选择只读分享（默认）或邀请对方提交一次意见。填写任务 UUID 和版本、审阅者的公开主体 UUID、
   策略名称和版本。例如，分享无附件的会议纪要时，附件列表留空即可。附件最多 32 项，
   按任务中的原顺序逐项填写 Artifact UUID、版本 UUID 和小写十六进制 SHA-256 摘要。
3. 选择时长并发起预检。有效期从发起预检时的设备时间算起，服务端会独立核验。
   核对 UTC 起止时间、接收人、权限、任务版本和附件后，再明确确认。修改、取消或过期后须重新预检。
   只有确认时才生成委托 UUID 并提交分享或邀请。
4. 确认写入成功后，通过私密渠道把下文的三个选择字段交给审阅者，对方使用自己的会话。
   页面只能对当前回执另行确认撤销。若需以后通过 HTTP 撤销，请在离开前记下这三个字段。
   若响应丢失，保留原委托 ID，将结果视为未知，不能自动重发。

此页供所有者分享和撤销。审阅任务、查看意见和接纳版本仍需调用 HTTP 接口。页面不提供登录或收件箱。

## 请求约定

在 `/platform/v1/reviews/` 后追加下表的操作名，用 `POST` 发送 JSON。请求需携带平台专用会话 Cookie、
匹配的 `Origin`、`X-Cyanrex-Platform-Request: 1` 和 `Content-Type: application/json`，
也可声明 UTF-8 字符集。所有版本和标识都放在正文中。接口拒绝查询参数、替代认证头、未知或
重复字段，以及用位置数组代替对象的写法。正文上限为 32 KiB，读取限时两秒，限时范围止于会话命令执行前。

下表八项操作的请求都包含值为 1 的 `schema_version` 和规范的 `delegation_id`。每次分享或邀请使用新的 UUID。
其余操作还需携带签发时返回的 `delegation_revision`。这三个字段共同指定一条委托及其版本。
收件箱接入前，所有者可通过双方约定的私密渠道传递这三个字段，审阅者使用自己的会话打开任务。
仅凭这些字段无法取得访问权。

| 操作 | 发起人 | 额外请求字段 | 成功结果 |
| --- | --- | --- | --- |
| `share` | 所有者 | 下文的签发字段 | 201，返回只读委托的标识和版本 |
| `invite` | 所有者 | 同上 | 201，允许提交一次人工意见 |
| `open` | 审阅者 | 无 | 指定版本的任务、审阅状态、内容清单和有序附件 |
| `submit` | 审阅者 | `verdict`、`comment` | 独立署名的审阅意见 |
| `opinion` | 所有者 | 无 | 对方提交的意见 |
| `accept` | 所有者 | 下文的接纳字段和 `confirm: true` | 接纳记录和 `accepted_at` |
| `acceptance` | 所有者 | 仅接纳字段 | 当前仍匹配的接纳记录 |
| `revoke` | 所有者 | `confirm: true` | 更新后的委托标识和版本 |

签发字段为 `task_id`、`task_revision`、与配置相符的公开主体标识 `reviewer_id`、
`targets`、`policy` 和 `validity`。按任务原顺序逐项提供 `artifact_id`、`revision_id`
和 `sha256`，没有附件时传 `[]`。策略包含 `name` 和 `version`。有效期使用 UTC Unix 秒，
包含 `not_before`，不含 `expires_at`。具体限制见[审阅委托意向](review-delegation-intent.md)。

除签发外，其他操作成功返回 200。打开任务时应同时展示所有者、标题、状态、版本和附件。
`definition` 只包含该任务保存的目录定义，手工任务返回空值。
每项附件都附有版本、摘要和 `bytes_base64`，解码后的内容按不可信数据处理。
同一事务返回 `review_state` 和 `policy`。只读分享显示 `read_only`，策略为空值。
审阅邀请显示 `invited`（待审阅）或 `submitted`（已提交）及对应策略。
重新打开不会带回意见正文或结论。后续操作仍会重新核对权限。

## 确认接纳的版本

1. 审阅者提交 `approved`、`changes_requested` 或 `commented`。只有通过时允许空意见，
   意见上限为 8192 个 UTF-8 字节。
2. 所有者通过 `opinion` 核对署名、结论、意见和任务版本。从该响应中保留委托标识及版本，
   再取出五个接纳字段 `task_id`、`task_revision`、`policy`、`review_id` 和 `review_revision`。
3. 所有者明确确认后，携带上述字段和 `confirm: true` 调用 `accept`。接纳要求通过意见仍然有效，
   任务状态保持原样。已取消的任务无法接纳。用 `acceptance` 查看时须完全省略 `confirm`。撤销需要单独操作，
   只能阻止后续访问，无法收回已经交付的内容。

响应带有 `no-store`。委托不存在、无权访问或版本过期通常返回 404。重复提交或接纳返回 409。
分发前拒绝的请求在 `error.outcome` 中标记为 `not_attempted`，命令分发后的错误标记为
`unconfirmed`。响应丢失时保留结果未知状态，禁止自动重发写入请求。

## 验证

将 `CYANREX_TEST_DATABASE_URL` 指向可丢弃的 PostgreSQL 测试库，执行
`bash scripts/test-session-review-http.sh`。八项测试通过进程内的真实 Axum 请求覆盖独立会话、
文本附件顺序、二进制输入、目录定义版本、只读分享、撤销、账户与参与人隔离、精确版本接纳、
写入失败和并发配额。
浏览器操作与真实局域网部署仍需另外验收。

另外在允许创建数据库和角色的独占测试环境运行 `bash scripts/test-platform-review-preflight.sh`。
七项宿主预检测试覆盖没有教学角色的双人协作、权限和表身份变化、附件根目录被替换，
以及确认任务行锁阻塞期间的账本绑定变化和有效期届满。测试夹具单独创建账本。
另有四项组合路由测试，覆盖含附件的邀请、审阅、接纳和撤销，以及只读分享、预检后的拒绝、
配置不符和并发名额共享。

运行 `node --test scripts/tests/reviewConfirmationPage.test.mjs` 检查页面行为。
配置好 `CYANREX_PLAYWRIGHT_MODULE` 和 `CYANREX_CHROMIUM_PATH` 后，运行
`node --test scripts/tests/reviewConfirmation.browser.mjs`。Chrome 使用实际页面和内容安全策略，
用模拟响应检查手机上的确认与撤销、修改后重新预检、切换语言和分享结果未知。
数据库进程内测试、浏览器测试和真实局域网部署分别验收。
