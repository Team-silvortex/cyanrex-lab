# 当前项目测试指南

0.7.4 的 [R1a 审阅账本](review-delegation-store.md)新增显式可信元数据存储，不接当前 Session
签发或共享使用。`review_delegation_store_tdd` 包含默认无 IO 检查及 opt-in 真实 SQL 故障／并发
用例；`bash scripts/test-review-delegation-store.sh` 强制显式可丢弃的 `CYANREX_TEST_DATABASE_URL`
并精确选择每项，独立 CI 步骤不安装现用服务。选中 head／history、canonical 字节、原存储
pins 和整本账本增量都不是认证、Task／Artifact 来源证明或事件投递。脚本库存及默认 ignore
标记不代表真实 SQL 用例已经运行。

可选 R1b `review_delegation_sql_origin_tdd` 增加两项无 IO 默认测试及 17 项准确 SQL 用例，
由 `scripts/test-review-delegation-sql-origin.sh` 按相同的显式可丢弃数据库规则执行。
覆盖 schema 2 不可变声明、格式隔离、物理来源／marker 漂移、回滚、仅元数据权限及资源丢失后
撤销；另有五项默认私有来源构造单测。这里只核验 SQL 元数据来源，不验收业务表结构健康、
Session／根目录／字节授权、共享读取或远端运行。

R1c `session_review_delegation_metadata_tdd` 增加当前 Session 本人元数据读取／撤销，包含
三项无 IO 默认测试及 16 项显式 SQL 用例；`scripts/test-session-review-delegation-metadata.sh`
还精确选择三项私有借用读取 SQL 测试。覆盖精确 principal／账号隐私、格式隔离、资源丢失／
reviewer 退役、CAS、只读策略、deferred Source／Registry／账本回滚，以及真实锁等待跨越
Session 到期。这里只认证元数据管理，不认证历史签发、内容可用性或共享访问，不挂载现用路由。

[R1d 所有者预检](review-delegation-intent.md)包含 `session_review_delegation_preflight_tdd`
的两项默认测试。用 `CYANREX_TEST_DATABASE_URL` 显式指定可丢弃的独占数据库后，运行
`bash scripts/test-session-review-delegation-preflight.sh` 执行 13 项 PostgreSQL 测试。
覆盖双方身份、策略与定义目录、两种任务格式、输入顺序、历史版本字节、SQL 来源及根目录
替换。两项真实锁等待分别验证等待任务时委托到期、等待附件时所有者会话到期。测试不签发
授权，也不向审阅者开放内容。

[R1e 所有者签发](review-delegation-store.md)的 `session_review_delegation_issue_tdd`
默认检查 Source 不可用的情况。在同样的独占测试库配置下运行
`bash scripts/test-session-review-delegation-issue.sh` 执行 14 项 PostgreSQL 测试，
覆盖旧记录隔离、邀请表和接纳表的标识与约束、认证来源或根目录被替换、策略更换、同 ID 并发签发、延迟操作回滚、
等待时过期以及审阅者退役和内容丢失后的撤销。

[R2a 审阅者读取](review-delegation-store.md)使用同样的独占测试库配置。运行
`bash scripts/test-session-review-delegation-read.sh` 执行 15 项 PostgreSQL 测试，
覆盖无附件、目录定义、文本和二进制任务，历史版本与顺序，任务换版、内容丢失、无关账号，
撤销与读取的两种加锁顺序，以及等待任务和附件时分别过期。这些用例只调用引擎内部命令，
不使用浏览器或现用账号。

[R2b 独立审阅](review-delegation-store.md)使用同一独占测试库配置。运行
`bash scripts/test-session-delegated-review.sh` 执行 18 项 PostgreSQL 测试，
覆盖只读分享、明确邀请、意见署名、所有者查看、任务换版、内容丢失、并发提交、撤销、
写入后过期和意外改动回滚。审阅通过后，任务和任务历史均须保持原样。

[R3 所有者接纳](review-delegation-store.md)使用同一独占测试库。运行
`bash scripts/test-session-task-acceptance.sh` 执行 18 项 PostgreSQL 测试，覆盖手工任务、
内容任务、精确意见和策略选择、多份邀请并发接纳、接纳前后清单变化、任务取消、
成员资格变化、撤销和写入时过期。保存新版后仍要保留旧决定，不能把它沿用到新版。

[R4a 双人审阅 HTTP 接口](review-http.md)使用独占测试库。执行 `bash scripts/test-session-review-http.sh`，
八项进程内路由测试覆盖无教学角色的独立会话、无附件任务、指定版本的附件、同一账本中不同参与人的隔离、
明确接纳和响应丢失。“要求修改”和“仅评论”均须原样读回，不能生成接纳记录。后者使用修订至第二版的纪要，
核对意见绑定的准确版本，以及尝试接纳后原文和意见仍然不变。另在允许创建角色和数据库的独占 PostgreSQL 实例运行
`bash scripts/test-platform-review-preflight.sh`。七项 R4b1 宿主预检测试覆盖无教学角色的双方、
账本权限、存储绑定和等待任务锁期间过期。0.7.6 的 R4b2 增加四项组合路由测试，覆盖双人审阅、
接纳和撤销，以及只读分享、预检后的拒绝、配置不符和并发名额共享。

0.7.7（2026-12-12）的 R4b4、R4b5 共增加六项收发件箱测试，覆盖分页顺序、旧版本过滤、账号隔离、严格请求格式、
等待同页后续任务时授权过期，以及同一版本多条通过意见中只有一条被用于接纳。

R4b6（0.7.7）为组合路由增加三项名单测试，覆盖 1 至 8 名审阅者的配置范围与配置一致性、
仅所有者可见的名单、失效的账户实例、暂停或移除审阅者，以及两人分别审阅通过同一版本。
只有选定的那条意见可以作为唯一一次接纳的依据。
三项[活动中心](review-http.md#活动中心)测试检查可见范围、排序、撤销、空页和严格请求字段。
三项[协作会话](review-http.md#协作会话)测试检查已读标记在断开并重连后仍然生效、重复确认、参与人隔离和表替换。
三项[文字消息](review-http.md#双向文字消息)测试覆盖独立连接并发发言、重复提交、新回复到达时的已读进度、会话隔离和存储异常。
两项[会话列表与历史分页](review-http.md#会话列表与历史分页)测试检查名单隔离、会话排序、前后翻页、
未读位置和页外消息绑定异常。加上下面的设备同步与报告审阅用例，该脚本共选取 **33 项 SQL 测试**
（7 + 4 + 6 + 3 + 3 + 3 + 3 + 2 + 1 + 1），另有上述 **8 项独立 HTTP 测试**。

`gewyvern::postgres_platform_review_gewyvern_report` 通过所有者会话发布一份[离线摘要](review-http.md#审阅-gewyvern-报告)，
核对精确正文、拒绝代审，验证接纳前撤销的效果。无需数据库即可单独运行
`cargo test --manifest-path engine/Cargo.toml --locked --test gewyvern_review_tdd --test task_payload_adapter_tdd --test teaching_task_adapter_tdd`
检查格式与版本选择、输入上限、输出脱敏、三份[示例草稿](task-draft-publication.md#内置负载适配器)和全部模板的文本往返。
`cargo test --manifest-path engine/Cargo.toml --locked --lib domain_packs::`
检查清单重排、重复条目、错误版本、输出约束和模板顺序指纹。
`test:task-payload-browser` 包含[教学包浏览器测试](../../frontend/tests/ebpfTeachingPayload.browser.mjs)，
覆盖教学页导出、任务草稿重开、编辑和再次导出。[边界测试](../../scripts/tests/ebpfTeachingBoundary.test.mjs)
检查依赖方向。用例使用样例和模拟账号，不执行真实内核操作。

两套路由共用[迁移前的 27 个操作](../../engine/tests/fixtures/teaching-routes.json)。
[教学宿主测试](../../engine/tests/routes_tdd/teacher_authority.inc.rs)核对匿名请求、学生角色限制和跨来源写入。
[独立工作区测试](../../engine/src/platform_http/workspace_router/tests.rs)要求每个操作在读取正文前返回 404。
[接口契约测试](../../scripts/tests/openapiContract.test.mjs)按方法、路径和权限组逐项比对教学路由。

前端 `test:editor-languages` 的[教学包转换用例](../../frontend/tests/ebpfTeachingPayload.test.mjs)使用相同的输入和预期草稿，
并逐项核对目录文案和输出文件。`test:task-payload-browser` 使用模拟账号，检查窄屏目录搜索、选择文件、
取消预览、读取时改稿、重置助手授权、触屏操作、导出和重开。
针对[第三方文本映射](task-draft-publication.md#第三方文本映射)，`test:editor-languages` 检查清单和输入上限、
文件指纹和目录满额时的升级与撤权。[浏览器用例](../../frontend/tests/taskPayloadImport.browser.mjs)
覆盖初始停用、仅预览、同名拒绝、读取或计算指纹时撤权、移除与替换确认，以及替换整份草稿后清除授权。
还检查手机上指纹提示的可见性、Web Crypto 不可用、同版冲突、降级拒绝和[升级后重新授权](task-draft-publication.md#核对和升级插件)。

`sync::postgres_platform_review_replica_source` 检查 21 条双向文字的来源及撤销后拒绝读取。
Linux 下的[设备同步](review-http.md#已配对设备间的只读消息同步)使用两个临时身份目录，各自保存配对，
每页通过内存管道建立独立 TLS 连接。首批取 20 条，断开后续取 1 条，再取为空，已读回执数仍为零。
协议、订阅、会话或任务版本不匹配，以及分享或配对撤销时，游标均不得前进。该用例不验证真实网络或双机部署。

运行 `cargo test --manifest-path engine/Cargo.toml --locked --lib platform_http::review::page_tests`
检查静态页面。未启用文字消息时，[消息中心](review-http.md#消息中心)及专用资源应返回 404。
启用后，核对页面标记、携带和未携带会话 Cookie 时的 HTML 一致性、同源限制，
以及页面入口对查询参数和 POST 请求的拒绝。

运行 `node --test scripts/tests/reviewConfirmationPage.test.mjs scripts/tests/reviewReceipt*.test.mjs scripts/tests/reviewActivityFlow.test.mjs scripts/tests/reviewThread*.test.mjs scripts/tests/reviewLiveFlow.test.mjs`
检查所有者确认、R4b3 回执页、选择审阅者、收发件箱、活动中心、消息分页、取消未读查找和同步时的迟到响应。配置 `CYANREX_PLAYWRIGHT_MODULE` 和
`CYANREX_CHROMIUM_PATH` 后，运行
`node --test scripts/tests/reviewConfirmation.browser.mjs scripts/tests/reviewReceipt.browser.mjs scripts/tests/reviewActivity.browser.mjs scripts/tests/reviewThread.browser.mjs scripts/tests/reviewSync.browser.mjs scripts/tests/reviewCenter.browser.mjs scripts/tests/reviewThreadDates.browser.mjs`
执行七组模拟接口响应的 Chrome 测试。日期对照要核实同一事项的两条提议有入口，第三条同名日期条目出现时撤下入口。另用“交稿需要等编辑签字”验证键盘能跳到补充原话再返回，既有选择和未发回复保持不变。手改一个日期后，其他项仍可改选，草稿不能自动发送。重点核对改选或重新加载名单使原确认失效，
以及返回发件箱时仍限定原先选中的审阅者。在窄屏触控模式下核对四种语言、本地时间和收发件箱与活动中心的双向切换。
核对隐藏页面时暂停同步、重新显示后更新、加载更早消息时保持阅读位置、来信不覆盖草稿，以及同步失败后清空会话并停止读取。

进入消息中心时应无个人数据请求。选择**我收到的**或**我发出的**，名单模式查看发出的分享还需先选一名审阅者。
核对**本页未读**只统计当前页，同一会话两类消息都未读时只计一次。返回原页应保留筛选，
切换方向、改选审阅者或清空页面后应复位。点击**查找后续未读**应只请求列表摘要，
遇到首个含未读会话的页面即停止，每次最多检查后续三页。检查能否中途取消，
以及无匹配时能否从最后检查的一页继续。无匹配提示应只涵盖此次检查的页面。

保留浏览器配置，将 `CYANREX_TEST_DATABASE_URL` 指向上述独占测试库，再运行
`bash scripts/test-platform-review-browser.sh`。同一项 Rust 测试驱动五个独立的真实 Chrome 场景，
各自创建 PostgreSQL 夹具。固定双人场景预期 29 次 POST。名单场景选择两名候选人中的第二位，
预期 34 次 POST，其中 5 次由所有者读取名单。两者都从活动中心打开已接纳的意见并返回时间线。
第三个场景关闭原分享页，从新打开的名单模式发件箱撤销，共 32 次 POST。
第四个场景在固定双人模式启用会话，共 35 次 POST，包含双方各一次打开会话、标为已读、重新读取活动页。
夹具直接核对 PostgreSQL 中有两位不同的已读者。前四个场景都核对邀请消息和撤销后双方的动态。
第五个场景中，审阅者从活动中心打开会话并提问。所有者从回执页进入**消息中心**，打开同一分享并回复。
回复自动出现时，审阅者的草稿应保持原样。双方各自标记文字已读。审阅者重新加载后，所有者撤销，
下一次自动读取应被拒绝，消息和草稿应随即清空。额外的只读轮询次数随时序变化。
数据库中应有两条文字和两条个人已读记录，审阅进度仍未读，也没有正式意见。
每个场景分别隔离所有者和审阅者的浏览器会话，
私有管道最多交互 64 次，包含 GET、POST 和结束消息。测试适配器将请求交给组合 Axum 路由，
核对从邀请到撤销、再到重新读取被拒绝的操作顺序。会话由夹具提供。
宿主登录、TLS 和实际局域网部署仍需单独验收。

### 同一工作区的三份登录会话

在 Linux 上验证[显式协作宿主](platform-loopback-host.md#可选的邀请与审阅)时，用前述三个显式测试变量和 OpenSSL。测试进程须非 root，且 effective、permitted、inheritable、ambient 能力均为空。
运行 `node --test scripts/tests/platformTaskInvitation.browser.mjs` 检查界面，再用 `bash scripts/test-platform-browser-collaboration.sh` 在一次性 PostgreSQL 上验证五组场景。

- 存储标识、成员映射或授权有误时，在监听前拒绝启动。
- 普通客户端应拒绝临时证书。仅在测试客户端信任临时 CA 后，登录读取收件人名单。命令角色权限变化时，即使复用连接也应拒绝下一次读取。
- 三个隔离的 Chrome 上下文通过本机明文回环分别登录。核对交付、只读分享和独立邀请、确认中撤销、讨论、提交意见及接纳。重启宿主并重新登录，再改版。新邀请不会沿用旧版决定或讨论。接纳后撤销会停止后续访问，数据库中两版决定都应原样保留。
- [会话文件](conversation-files.md)启用前，拒绝错误的存储配置、额外权限与不匹配的账本。
- 在三个会话中查看同一邀请。先验证快照和原件授权相互独立，再核对重启后分块上传、下载前取消、撤权中断、逐字节保存和第三方拒绝。

运行 `node --test scripts/tests/reviewFiles.browser.mjs` 检查四种界面语言、窄屏、会话失效和失败反馈。生成前端本机页面后，运行 `node --test frontend/tests/localHandoff.browser.mjs` 验证离线导出、导入和重新关联。前者使用模拟宿主，两项都需要 Chrome 和 Playwright。

单独验证资料库恢复时，先运行 `npm --prefix frontend run build:personal`，再运行
`node --test --test-name-pattern='offline shelf with the host stopped' frontend/tests/localFiles.browser.mjs`。
测试会关掉临时站点，分别在原标签页刷新书签、关闭原页后新开标签页，确认两次都由离线脚本提供页面。
操作期间若发起网页请求，检查会失败。用例覆盖原件移走、中止读取、浏览器拒绝下载、同名条目选择及过期文件选择。
核对再次导出的快照没有先前排除的条目，并确认键盘可以直接到达出错条目的重新关联入口。
在短屏上，出错的输入框和提示必须同时可见。改另一栏时，原提示要保留，光标也要留在当前输入框。

验证登录页入口和独立 HTML 时，把 `CYANREX_UI_BASE_URL` 指向本机生产构建的前端，
运行不带名称筛选的 `node --test frontend/tests/localFiles.browser.mjs`。
资料库用例、`reviewCenter.browser.mjs`、`reviewSync.browser.mjs` 和 `reviewFiles.browser.mjs`
也可在安装了对应 Playwright 浏览器的环境中单独复测。
取消设置 `CYANREX_CHROMIUM_PATH`，将 `CYANREX_TASK_TEST_BROWSER` 设为 `firefox` 或 `webkit`。
Firefox 保留窄屏和触控，不使用移动视口标志。Playwright 的 WebKit 模拟断网开关可能阻断本地 Blob 读取、
本地 HTML 和离线脚本导航，因此要检查停站后能否重开、响应来源和网页请求。Chromium 和 Firefox 还同时打开模拟断网。
输入法验证在 Chromium 上使用浏览器的输入法控制接口，其他内核使用合成的组合输入事件。

直接保存用例模拟文件夹选择器。写后回读时，Chromium 和 Firefox 必须使用浏览器私有文件系统（OPFS）。
缺少 OPFS 的 WebKit 用临时目录里的单个文件，通过文件输入控件回读。测试在写入前标明使用哪种方式。
这组结果不覆盖系统文件夹选择器、真机权限或 WebKit 原生 OPFS 支持。

可选规模检查 `node --test scripts/tests/reviewFileScale.browser.mjs` 需要 Linux、Chrome、Playwright 和支持稀疏文件的临时目录。将 `TMPDIR` 指向空闲空间充足的本机测试目录。它生成 20 GiB 加 19 字节的合成文件，分别在 4 GiB、16 GiB 和文件末尾附近写入不同内容。发送方从界面顺序读取 5,121 段，最大 4 MiB，分块指纹和整件摘要与 Node 独立计算结果一致。测试在确认前取消，工作区响应由测试提供。此项不测网络吞吐量。

当 Rust 和前端依赖都已装好时，运行 `bash scripts/test-platform-browser-library.sh`。这会先构建资料库书签，再运行上述五组检查。第五组将离线编辑器实际下载的第 3 版交给工作区的文件选择器。双方对照日期后，离线重开核对私人的第 4 版和之前下载的第 3 版。常规宿主检查使用同样的合成字节，不打开离线编辑器。

第五组还会直接使用断网资料库导出的清单，接收方用工作区下载的快照和原件，在另一个离线配置中改名、保存、重启并确认关联。宿主、浏览器进程和登录会话都重新建立过。已保留 2 块的 9 块文件只应请求余下 7 块。另查目标名不符、权限已撤销和本机副本内容变化时均停止。系统目录选择器由临时浏览器的独立文件系统替代，写入、取消和重启后的校验都在真实 Chrome 上运行。另用零字节原件区分授权下载的空文件与中断留下的空目标。

在上述双工具链命令前设置 `CYANREX_TEST_GIB_HANDOFF=1` 或 `CYANREX_TEST_GIB_HANDOFF=4`，可额外收发 1 GiB 或 4 GiB 加 19 字节的文件。分别用 257 或 1,025 块核对原件，后一项的末块从第 4,294,967,296 字节偏移处开始。请把 `TMPDIR` 指向符合[暂存目录要求](conversation-files.md#宿主准备)的独占磁盘目录，分别留出至少 5 GiB 或 20 GiB 可用空间。测试每传输 64 MiB 报告一次进度，本机核对大样本时每经过 1 GiB 也会报告进度。在本地，只有启用该大样本的协作测试会指定 `profile.test.package.sha2.opt-level=3`，避免未优化的双重摘要计算耗尽单阶段时限。Rust CI 作业会为常规测试单独启用这项依赖优化。断言和时限保持一致。写入完成后重新打开文件，用 Web Crypto 逐块核对独立生成的摘要。若中止，请确认专用测试进程已退出，再检查临时目录。此项不进入默认 CI。

TLS 验证使用独立 HTTP 客户端，不安装系统证书。这些检查不覆盖跨设备组网。

0.7.4 的 [R0 授权意向](review-delegation-intent.md)新增纯精确版本契约；其测试不证明当前权限、
跨用户读取或验收。

### 时间兼容性

0.7.8 从测试和锁文件中移除 Chrono 及 SQLx 对应特性。之前的迁移已将 Rust 类型
改为 `UtcTimestamp` 和 `TimestampSpan`。本次保留这些类型、HTTP 和 SDK 时间字符串、存储格式及既有记录。
下文早期检查点中的 Chrono 对照说明记录了当时的取样方式。

- 用 `cargo tree --manifest-path engine/Cargo.toml --locked --offline --edges all` 检查完整依赖图，
  运行 `node --test scripts/tests/timestampDependencyBoundary.test.mjs` 和 `bash scripts/check-security-audit.sh`。
- [固定样本](../../engine/tests/fixtures/utc/)覆盖扩展年份、负纪元、原始闰秒、偏移、精度和算术。
  保留输入顺序和各解析模式的接受结果，不能用被测实现重新生成期望值。
- 在独占临时 PostgreSQL 中运行 `bash scripts/test-utc-timestamp-postgres.sh` 和
  `bash scripts/test-durable-session-boundary.sh`。后者用数据库直接写入历史值，核对二进制写入，
  并以数据库时钟验证会话签发。另运行下文的注册表审计、OTP、对账、任务存储及浏览器测试。

0.7.2 源码已收录 Classroom 邀请、准备层 OTP、本地 Runner 租约和 Agent 注册表四个自有时间
切片；其 `Unreleased` 标签保留实施阶段上下文，不表示仍待源码收录。在该发布检查点，远程作业、
执行器、签名时钟及完整移除 Chrono 仍为后续工作。此前 SQL／HTTP／门禁库存和分日期结果保留原范围，
不是 0.7.2 新增的 Schema、TLS／局域网、容器／内核、CI、发布产物或部署验收。

未发布作业时间迁移另覆盖 DTO／队列／执行器值，签名时钟由下方独立切片覆盖。
用 `cargo test --manifest-path engine/Cargo.toml --locked --test runner_job_timestamp_tdd`
选择独立 Chrono JSON／输入对照；单条命令 `cargo test --manifest-path engine/Cargo.toml --locked --lib services::runner_`
选择原相邻回归与新增私有队列／执行器时间测试。`runnerJobTimestampMigration.test.mjs` 守住
原取时点和比较式，区分含等号的 35 秒排队期限、严格租约截止、有符号含等号的 900 秒保留和
向零截断的带符号毫秒编译准入，包含原始闰秒。合成编译器标记夹具仅确认提前拒绝、不派发，
不是 Clang、网络、SQL 或内核验收；现有 opt-in HTTP／Clang 选择独立保留。
[Runner 范围](runner-agent.md#未发布的远程作业时间)及上述库存不等于本轮通过结果。

独立的未发布签名切片增加私有 `runner_agent_authenticator::timestamp_tests` 与
`runner_agent_client::timestamp_tests`，纳入相同 `--lib services::runner_` 选择。
`runnerSignatureTimestampMigration.test.mjs` 守住两处原生采样、原始 i64／canonical HMAC
文本、freshness／nonce 边界及凭据／序列化／签名／HTTP 顺序。固定 floor 秒和字面 HMAC 对照
保留独立实现，真实验证器语法／账本测试不注入生产时钟。有界合成回环 heartbeat 捕获实际请求
并重算 HMAC，不打印正文、header 或凭据；前置失败确认不派发。这不代表完整注册、Clang、SQL、
内核或部署验收。0.7.8 的[兼容性测试](runner-agent.md#未发布的签名-floor-秒时钟)使用固定的旧版结果。

源码 **0.6.3** 已收录显式回环／TLS 宿主、受限 Session 签发及私人 Task 创建／列举／重开／清单换版。
不接通浏览器／SDK 保存、局域网或存储迁移；早期实施阶段标签保留原范围与证据。

Unreleased [原绑定文本发布](platform-text-artifact-connection.md)新增
`bash scripts/test-platform-text-publication-host.sh` 六条真实 SQL／工作区／明文／TLS 选择库存，
覆盖原七路由／六通道构造器和显式八路由／七通道 CLI 组合、原绑定、当前权限、独立响应通道、
最小新增 INSERT、私人遗留文件及发布／关联／重开。库存不是通过结果，也不证明浏览器／SDK 验收；
全局 16 连接、四个真实文本 worker 和既有登录／Task／读取权限不变。

未发布的[手动 Draft 清单换版](platform-task-replace-connection.md)增加十条 HTTP 单测及
`bash scripts/test-platform-task-replace-connection.sh` 十条准确 SQL／HTTP／真实宿主选择，覆盖
预期修订、空／仅标题修改与已有文本引用、严格 PUT、原绑定和旧／新字节、当前授权、延期故障
及第六响应通道；不代表 Artifact 发布、状态写入或浏览器／SDK 集成。

未发布的[空任务创建](platform-task-create-connection.md)增加十条 HTTP 单测及
`bash scripts/test-platform-task-create-connection.sh` 八条准确 SQL／HTTP／真实宿主选择，覆盖
私人手动 Draft、严格版本／标识／标题输入、原绑定、受限写入、最终会话检查、冲突／未知结果
及独立第五响应通道；不代表载荷发布、浏览器保存、SDK/OpenAPI 或自动重试。

未发布的[原绑定内容读取](platform-task-content-connection.md)新增八条只读 HTTP 单测、原根／worker
单测及 `bash scripts/test-platform-task-content-connection.sh` 八条准确 SQL／真实宿主选择，覆盖空任务、
按序准确文本、所有者／账号、原描述符、损坏、窄权限、实际过期等待与取消；旧 Task／Artifact 写入及
索引／宿主仍按独立回归组验证。

未发布的[原绑定任务索引](platform-task-index-connection.md)增加四条工作区路由单测，以及
`bash scripts/test-platform-task-index-connection.sh` 八条准确 SQL／HTTP／真实宿主用例，覆盖
空 payload、双所有者隔离、原对象漂移、真实等待／最终过期、严格预读、受限权限及响应存活期；
浏览器保存仍独立。

可选[服务状态通知](platform-host-notifications.md)增加真实 Unix datagram、清空能力 CLI 默认测试，
及下列 TLS 宿主 runner 的三条准确 SQL 选择，覆盖 Ready／Stopping、启动拒绝与发送失败后真实
排空；不证明已安装服务托管。

未发布的[原生 HTTPS 回环宿主](platform-loopback-tls-host.md)，增加默认私有材料／真实 TLS
传输和 CLI 测试，以及 `bash scripts/test-platform-loopback-tls-host.sh` 的原五条 SQL；
加上通知三条，runner 现共八条准确选择。
需要 OpenSSL 生成一次性测试身份，产品宿主不调用它。客户端 CA／IP、SNI／ALPN、握手准入及
Secure Cookie 不证明浏览器或已部署局域网验收。

未发布的[回环宿主](platform-loopback-host.md)新增真实 CLI 拒绝、私有 TCP 传输测试及
`bash scripts/test-platform-loopback-host.sh` 的八条准确 SQL／子进程用例，覆盖原启动绑定、
真实 HTTP 登录／查询／退出、权限及可观测信号排空。合成 TCP 路由不绕过生产启动，也不证明
浏览器／局域网／TLS 验收。

未发布的[共享 Session 路由](platform-session-router.md)新增默认组合传输测试及
`bash scripts/test-platform-session-router.sh` 七条准确 SQL 用例，覆盖同一真实绑定、独立通道、
原对象漂移及确认后交付取消。默认关闭 Source 夹具只证明后端失败，真实查询／退出须由 SQL 验证。

未发布的[声明式存储打开](platform-storage-open.md)新增默认本地探针测试及
`bash scripts/test-platform-storage-open.sh` 的七条准确一次性 PostgreSQL 选择，验证声明到保留
绑定、只读权限、身份漂移及真实锁等待取消，不证明已挂载宿主或浏览器／局域网验收。

独立未发布的[登录 HTTP 适配](platform-login-http.md)新增私有默认传输测试及
`bash scripts/test-platform-login-http.sh` 的七条准确受限角色 SQL 用例，覆盖有界准入、
敏感 Cookie 投影及确认后未交付响应；不证明浏览器送达、丢失 COMMIT 确认、TLS 或已挂载宿主。

未发布的[保留绑定登录连接器](platform-login-connection.md)新增 API／默认测试及
`bash scripts/test-platform-login-connection.sh`：十二条受限角色 SQL 用例，加三条观察真实排队
密码工作的准确库测试，核对连接／锁释放、取消后名额保留、原绑定漂移和最初账号缺失。
只使用一次性 `CYANREX_TEST_DATABASE_URL`；这是内部签发验证，不是公共登录或局域网验收。

[格式 3 标记声明](platform-marker-expectation.md)新增三条纯值、九条严格输入测试，以及
`bash scripts/test-platform-marker-expectation.sh` 的五条显式 SQL 选择，验证原身份声明／当前
诊断兼容，不是已部署宿主或局域网安全验收。

**2026-10-16 未发布**的[绑定会话连接](platform-session-connection.md)新增
`platform_session_backend_tdd` 传输回归及显式数据库／角色／锁／触发器脚本
`bash scripts/test-platform-session-connection.sh`。只使用一次性 `CYANREX_TEST_DATABASE_URL`，
测试不挂载宿主或公开签发 Session。

未发布的[本地文本文件导入](local-text-file-import.md)有 12 条纯测试、6 条浏览器用例及
5 条结构守卫，入口为 `test:editor-languages` 与 `test:task-text-import-browser`；
受控浏览器身份不证明服务端保存或部署。

职责索引见[当前架构图](architecture-map.md)。`scripts/tests/architectureMap.test.mjs`检查原44个
服务声明、可见性／Unix条件、未挂载组合及双语导航；这是结构守卫，编译后的文件错误矩阵和
显式Source／HTTPS runner分别验证自己的实际行为。

源码版本 **0.5.8**（**2026-10-13**）已收录分日期的跟进及其测试选择。未发布标记保留当时
实施阶段，库存和此前 0.5.4 执行记录不是新鲜的 0.5.8 SQL 运行或部署验收；实际发布门禁结果
及未覆盖范围记录于[项目状态](project-status.md)。

[顺序下载](large-file-download-client.md)、[清单 HTTP](large-file-manifest-http.md)及
[准确清单客户端](large-file-manifest-client.md)、所选保存、观察／取消和配对分发路由现收录于
0.5.8；分日期的 0.5.7 证据仍保持原范围。

本文按 **2026-10-08 的 0.5.4 源码** 核对，包含 C2-T–W 意图、派发与检查边界、Next.js 15.5.27
下限，以及此前 AI 适配、草稿准备层、清理器加固、认证防护与独立内容 HTTP 适配。
它说明各模块和边界应测什么、每层通过能证明什么，以及如何避免使用线上数据。本文是测试方案和
源码清单，不是一次新的测试结果。先用[平台链路地图](platform-network.md) 区分已连接与未连接路径。
[功能张量](capability-maturity.md)将实现切片关联到测试源码与分日期证据；公共脚本检查其结构、引用
及中英文评分表一致性，不执行被引用的产品测试，也不建立部署成熟度。

仍基于源码 0.5.4 的 **2026-10-11 未发布多包跟进**扩展元数据组合测试及下方两个精确会话 runner。
这只是库存更新；分日期通过结果仍记于项目进度，原评审和证据日期保持不变。

独立的 **2026-10-11 未发布评估绑定跟进**另增成对可空定义契约用例，并给这两个 runner 各增加
一条用例。两个字段必须显式存在，有绑定/无绑定混合元数据仍保留目录身份，类型化评估仍只接纳
有绑定定义。下方当前数量只是库存，不是执行或旧二进制兼容证据。

独立的 **2026-10-11 未发布 C2-Y 跟进**另增显式配置的目录任务内容 HTTP 路由。下方将其默认、
精确 SQL 和公共守卫清单单列；该库存和旧手动路由结果都不构成本轮执行或部署验收。

独立的 **2026-10-11 未发布 C2-Z 跟进**新增强类型目录草稿发布尝试，与手动 C2-P–W 流程
分开。下方准备、受控确认及精确 SQL 选择属于源码库存，不继承旧手动发布验收。

独立的 **2026-10-11 未发布 C2-AA 跟进**只读观察一个未知目录尝试目标。其当前读取比较及
类型化失败与 C2-Z 发布、旧手动 C2-Q 观察分开，早期两组结果都不证明本轮执行。

源码 0.5.5 上独立的 **2026-10-11 未发布[任务内容索引](task-content-index.md)**新增
`task_content_index_tdd` 与 `session_task_content_index_tdd`。独立精确 runner
`scripts/test-task-content-index.sh` 选择**四条可信存储 + 八条会话 SQL 用例**，共 **12** 条。
这是源码库存，不是执行结果，也不继承旧发布或内容读取验收。选择范围为分页/游标上限、
手动/中立目录准入、完整记录及前瞻校验、私人所有权、Artifact 独立性、当前生命周期和
观察到锁等待后的取消/到期。

源码 0.5.5 上同日独立的**未发布[索引 HTTP 适配](task-content-index-http.md)**新增
`task_content_index_http_tdd` 和**八条 SQL 源码选择**，与十二条服务层索引用例分开。
检查严格原始查询、私有投影、旧路由不变、当前 Session 故障/等待及响应正文容量；
该库存不证明执行、公共挂载、浏览器接线或交叉平台编译。精确 runner 为
`scripts/test-task-content-index-http.sh`，源码库存/接线守卫为
`scripts/tests/taskContentIndexHttp.test.mjs`，不替代数据库执行。

## 测试分层

| 层次 | 维护入口 | 通过能够证明 | 不能证明 |
|---|---|---|---|
| 公共源码和工具检查 | [`quality-gate.sh`](../../scripts/quality-gate.sh)、[`scripts/tests`](../../scripts/tests) | 长度、版本、课程同步、公共 API/SDK 契约及脚本/合成工具夹具回归 | 实际部署流程、真实 SSH/Docker/内核验收 |
| 默认 Rust 测试 | `cargo test --manifest-path engine/Cargo.toml --locked` | 模型、服务、进程内路由、默认集成夹具与编译期契约 | 显式忽略的 PostgreSQL、真实 Agent 传输和性能用例 |
| 显式 PostgreSQL 测试 | CI 的精确用例与下方存储 runner | 一次性数据中的真实 SQL 事务、命名空间/schema、锁、竞争、取消和故障注入 | 浏览器集成、部署数据迁移或线上授权切换 |
| 前端构建与单元测试 | 前端质量门禁和 [`frontend/package.json`](../../frontend/package.json) | 生产构建、TypeScript、状态/请求/权限/编辑器回归，以及生成资源异常时的拒绝检查 | 真实浏览器渲染或真实 Engine 连接 |
| 浏览器回归 | 显式 `test:*-browser` 脚本 | 真实 Next 页面或本地生成资源夹具、交互、Monaco 模型/worker 与夹具定义的请求行为 | Engine 被模拟时的真实服务授权、数据库/内核端到端链路 |
| SDK 与契约 | `quality-gate.sh --sdk-only`、[`sdk-js/package.json`](../../sdk-js/package.json) | 生成模型/操作、兼容性、运行请求、类型检查和打包消费者导入 | 公共契约之外的能力，包括通用准备层命令 |
| 工具与发布夹具 | `test-runner-agent-tools.sh`、`test-distribution-tools.sh`、`test-live-kernel-smoke.sh`、`test-release-candidate.sh` | 模拟环境中的密钥处理、目标/元数据/归档校验、清理和失败报告 | 真实安装、远程 SSH 改动、Agent 部署或内核执行 |
| 显式真实验收 | `runner-agent-smoke.sh`、`live-kernel-smoke.sh`、`distribution-install-smoke.sh`、原生 `cyanrex-release` | 该轮记录的实际环境、候选包和操作 | 其它内核、机器、版本或隔离保证 |
| 性能测量 | `bench-mainline.mjs`、`bench-event-stream.mjs`、`bench-event-history-reads.mjs` | 被测负载、构建配置和源码快照的测量结果 | 正确性验收或未经测量的整机吞吐结论 |

所有质量门禁模式都会先跑公共预检与工具夹具；默认模式再跑后端、前端和 SDK。`--security` 加入
Rust 公告审计，前端/SDK 检查也包含生产依赖的 npm 审计。因此 `--format-only` 并非只检查格式。
门禁**不会**自动跑所有 ignored 用例、浏览器套件或真实特权冒烟。
[CI 配置](../../.github/workflows/ci.yml) 额外执行具名 PostgreSQL 用例与真实回环 Agent 编译；
应核对其中的显式清单，不能认为 `cargo test` 已覆盖它们。

未发布的 [Chrono 迁移提案 #5](https://github.com/Team-silvortex/cyanrex-lab/issues/5)新增默认目标
`timestamp_compatibility_tdd`（旧 JSON 与实际发布读取器）、`utc_timestamp_tdd`（值边界）、
`utc_timestamp_parse_tdd`（四种语法／serde、Unicode 扰动及固定长数字向量）和
`utc_timestamp_arithmetic_tdd`（有界时长与旧闰秒运算）。四者可一起运行：
`cargo test --manifest-path engine/Cargo.toml --locked --test timestamp_compatibility_tdd --test utc_timestamp_tdd --test utc_timestamp_parse_tdd --test utc_timestamp_arithmetic_tdd`。
发布读取器已使用新解析器；纯对照测试暂保留 Chrono，直到最终移除。
`utc_timestamp_clock_tdd` 覆盖检查型 SystemTime 转换、原生时钟形状及固定毫秒输出；原生负纪元／
越界拒绝使用私有合成采样验证，不改变主机时钟，不声称单调或新鲜度。纳秒向量限定 Unix，完整
SystemTime 范围与确定性转换向量限定 Linux64；纯格式测试仍覆盖完整年份范围。
`release_tool_tdd` 另查真实 CLI 的固定毫秒、格式往返及验证器接纳。
`scripts/tests/timestampMigration.test.mjs` 检查发布／UserScript／Artifact／Review／Task 时钟和类型接线及这些
源码中无 Chrono 调用，不验证运行时授权；其余模型／认证时钟另行迁移。
默认 `utc_timestamp_postgres_tdd` 增加 SQL 类型／编码字节契约，库内 `timestamp::postgres::tests`
覆盖错误长度、有限边界及独立的旧 SQL 文本语法，含确定性全宽字节与 Unicode 扰动。
显式 `CYANREX_TEST_DATABASE_URL=... bash scripts/test-utc-timestamp-postgres.sh` 精确选择三项真实
协议检查：二进制边界／NULL／数组与确认命中的临时类型遮蔽、损坏拒绝、原始 ISO 文本与非 UTC 归一及旧 BC／无符号扩展年
拒绝。CI 单独运行该选择器。这些只隔离验证 codec，不能单独证明模型／服务切换。
首个消费者 `UserScript` 的公共 Rust `created_at`／`updated_at` 字段已改成 `UtcTimestamp`，
成功 HTTP JSON 与 SDK 时间字符串保持兼容。库内 `script_store::timestamp_tests` 覆盖旧偏移／
Unicode／非补零／闰秒／扩展年份 JSON 冷读、文件原字节保留、坏字段阻止写入和缓存后原 store
修复重读、所有者隔离及新保存后冷重载；没有自动 JSON 重写或数据迁移。
`CYANREX_TEST_DATABASE_URL=... bash scripts/test-script-timestamps.sh` 选择一次性 ScriptStore SQL
用例，覆盖旧 BC／偏移／纪元边界、微秒精度、闰秒折叠与冷读所有者隔离。保存返回原生采样纳秒，
冷 SQL 返回沿用相对 PG 纪元有符号向零截断的微秒量化，不强行等同原保存结果。
Rust 列表接口改为 `Result<Vec<UserScript>, ScriptListError>`；所选 SQL 行解码失败必须整份返回固定
HTTP 503 `{"error":"script storage unavailable"}`，不 panic、不返回部分行、不回退本地或锁存禁用
数据库。既有 schema／查询错误回退、非法用户名空结果及本地读取错误策略不变。这些针对性检查
不代表通用 SQL 安全、当前 Session 过期切换、部署数据验收或已经移除 Chrono。

`ArtifactRevision.created_at` 单独切换为 `UtcTimestamp`，属于 Rust 源类型迁移；原生 create／revise
使用其时钟，成功 JSON 字符串契约不变。调用方使用检查型 `parse_wire`／`from_unix_parts` 构造及
`unix_seconds`／`subsec_nanoseconds` 访问器，不再传 Chrono 值，也不压平闰秒分量。
六项纯 `artifact_timestamp_tdd` 用例覆盖旧 JSON／AutoSi 字面向量、偏移相等、原始闰秒不等及
严格字段／类型拒绝，不验证持久字节保留或授权。
Artifact 版本／outbox 快照是 TEXT JSON，与脚本 TIMESTAMPTZ 不同，保留纳秒与原始闰秒而不量化／
折叠。`artifact_store_tdd` 中的 `artifact_store/timestamps.rs` 增加两项 ignored SQL：独立连接池
冷读核对真实 snapshot／outbox 文本及 blob 字节／inode 不变；坏时间或不等时间阻止读取／修订且
不写入，显式修复夹具后原 store 可恢复。既有 16 KiB／所有者／摘要／blob 门禁仍分别回归。运行
`CYANREX_TEST_DATABASE_URL=... bash scripts/test-artifact-storage.sh` 执行扩展后的直接存储 SQL 清单，
再为 `bash scripts/test-session-artifact-storage.sh` 显式设置同一可销毁数据库 URL，验证当前 Session
创建／修订／准确读取。原绑定宿主／HTTP、Task 输入／Review 消费者仍有各自的具名选择器；编译
夹具或默认门禁不代表已执行这些 SQL 路径。此切片不迁移 schema、命名空间／OID 门禁、Task／Review
时间或认证时钟，不自动重写快照，也不代表部署数据验收。既有授权投影门禁保持不变；其余
Chrono 消费者／认证仍待迁移；0.7.0 源码收录此阶段切换。

`ReviewRecord.created_at` 另行改为 `UtcTimestamp`，Review create／revise 使用其原生时钟，不移动
既有采样位置。改变的是 Rust 字段类型，不是成功 JSON 输出：调用方使用检查型
`parse_wire`／`from_unix_parts` 构造及 `unix_seconds`／`subsec_nanoseconds` 访问器。
七项 `review_timestamp_tdd` 用于纯模型 serde／值检查，含首修订 `supersedes: null`，不代表数据库
或 Session 验收。
`review_store_tdd` 的 `review_store/timestamps.rs` 增加两项 ignored SQL，覆盖旧 snapshot／outbox
TEXT JSON 及解码／值错配失败且不写入。完整纳秒、原始闰秒表示保留，不使用 TIMESTAMPTZ codec、
微秒量化或读时重写。运行 `CYANREX_TEST_DATABASE_URL=... bash scripts/test-review-storage.sh`，
验证准确当前／历史修订、`supersedes`、固定审阅对象、整条记录／outbox 相等、64 KiB 上限及
命名空间／审阅者／证据边界；这是扩展原选择器，不是改 schema 或 CI job。旧修订时间刻意晚于
新修订的正控仍应作为合法历史接纳：修订／supersedes 顺序不是创建时间顺序。再为
`bash scripts/test-session-review-storage.sh` 显式设置同一可销毁数据库 URL，核验不变的当前 Session
授权及最终提交边界。历史读取不是当前批准、已验证证据或 Task 验收，创建时间不增加顺序／新鲜度
规则。该 Review 切片不涉及 Task 或认证时间类型，不代表数据迁移、移除依赖或新一轮测试已通过；
0.7.0 源码收录此阶段切换，不代表 Chrono 已移除。

后续 Task 切片将 `TaskSnapshot` 两时间字段、`TaskContentIndexEntry.updated_at`、私有索引响应和
Task 绑定发布的 map-only 完整条件 DTO 改为 `UtcTimestamp`。六处原生时钟仍在原创建／转态／替换
位置采样；Rust 调用方改用检查型构造／访问器与 `TimestampSpan`，成功 JSON 保留 AutoSi。
七项 `task_timestamp_tdd` 纯测试覆盖手工／目录字面记录、两个字段、完整纳秒、扩展年份、原始闰秒
相等、必需／重复／类型拒绝及独立创建／更新时间。库内 HTTP 测试经过原严格解析器和索引响应投影，
不证明真实监听器或当前授权。
Task schema 2 与内容 schema 3 仍用 32 KiB snapshot／outbox TEXT JSON，schema 3 另有 64 KiB
清单；不做 TIMESTAMPTZ 量化／折叠、读时重写或新年代顺序规则。`task_store/timestamps.rs`、
`task_content_store/timestamps.rs`、`task_content_index/timestamps.rs` 各新增两条显式 SQL：独立连接池
旧文本读取、准确头／outbox 相等及坏／不等时间拒绝且不写入；索引预读行仍核验而不是跳过。
为 `scripts/` 下的 `test-task-storage.sh`、`test-task-content-storage.sh`、`test-task-content-index.sh`
显式设置 `CYANREX_TEST_DATABASE_URL`；相邻 Session Task／内容／输入、索引 HTTP 和 Task 绑定完整
条件快照 runner 仍需分别选择，默认 Cargo 只编译、不执行其 ignored SQL。
`storageRunnerDocs.test.mjs` 守卫当前双语资源用例清单与总数，不改写历史执行证据。认证和其余服务
仍用 Chrono，不代表 schema／数据迁移、移除依赖、新权威、远端 CI 或部署验收；0.7.0 源码收录此阶段迁移。

独立的 `event_timestamp_tdd` 只检查准备层 `EventEnvelope` 值：Rust
`occurred_at: Option<UtcTimestamp>` 与必填的 `recorded_at: UtcTimestamp`。覆盖旧 JSON 偏移／
扩展年份输入、UTC AutoSi／完整纳秒／原始闰秒、完整值相等及严格字段／类型／重复拒绝。发生时间
缺省／null 仍为 `None` 并输出 null；记录时间仍必填，不采样或默认填入 now。不新增发生早于记录／
新鲜度规则、数据库／SQL runner、持久重写、资源 outbox 适配、EventBus 转换、分发器或在线服务
接线。原 `collaboration_contract_tdd` 与 `timestamp_compatibility_tdd` 的冻结 Chrono 对照不变。
此纯值切片收录于 0.7.0 源码，不证明运行时授权或 SQL／部署通过证据，也不移除 Chrono。

策略审计单独切片将 `LegacyPolicyAuditEntry.recorded_at` 及六处策略范围绑定改为 `UtcTimestamp`，
不动身份审计、退役或 Session 时钟。`policy_audit_timestamp_tdd` 检查合成公共条目／回执值及相等，
不证明 serde、SQL 往返、有效账本历史或授权；构造值的纳秒／原始闰秒不承诺 TIMESTAMPTZ
存储精度。既有 `collaboration_policy_audit_tdd` 时间用例及
`scripts/test-registry-timestamps.sh` 覆盖必填有限／上界门禁、BC／扩展年、旧历史／重放与追加回滚；
还须显式选择 `durable_reconciliation_tdd` 和 Session 命令用例。新增两条 SQL 将策略时间模块从
三条扩到五条、完整策略 CI 选择从 19 扩到 21 条、专题注册表 runner 从十条扩到十二条；实际观察
数据库默认事务时间采样、有限触发器的微秒读回与当前管理权撤销后的重放拒绝，并固定 owned bind
相对 PG 纪元的向零截断／闰秒折叠及独立连接池的准确重放。这是当前源码选择，不是已执行通过结果；
下方分日期库存保持原样。SQL 记录时间仍是数据库
`DEFAULT NOW()` 和微秒，不是资源 JSON 的纳秒／原始闰秒。Sequence／状态历史、固定错误分类与
当前授权不变，不新增年代顺序、回退或持久行转换。默认编译不代表 ignored SQL 已执行、新一轮通过
证据或已经移除 Chrono；0.7.0 源码只收录此阶段迁移。

独立身份审计切片只迁移 `LegacyIdentityAuditEntry.recorded_at` 和六处范围绑定。
`identity_audit_timestamp_tdd` 检查合成自有类型条目／回执值，不证明 SQL、serde、有效账本历史或授权。
既有 `collaboration_identity_audit_tdd`、专题注册表时间、对账及 Session 命令／删除仍是分别选择的
SQL 边界。新增两条 SQL 将身份时间模块从两条扩到四条、身份 CI 选择从 18 扩到 20 条，当时专题
注册表 runner 从十二条扩到十四条。核对数据库默认采样、有限触发器微秒读回、当前管理权撤销后的
重放拒绝及 owned bind 量化／闰秒折叠；该记录时间单独切片未改退役。这些是源码
选择，不是通过结果。必填有限／上界门禁和 `InvalidRecord`／`IdentityHistoryMismatch` 不变，数据库
`DEFAULT NOW()`／微秒不被原生纳秒／原始闰秒替代。该切片未迁退役和前后 JSON，账号代次／状态／
摘要及当前管理权／最终 Session 核验保留，不新增 schema、持久行转换、时钟排序或通过结果声明。

后续可空退役切片将直接记录及身份审计前后 JSONB 中的 `StoredLegacyIdentity.retired_at` 改为
`Option<UtcTimestamp>`。`retirement_timestamp_tdd` 分别冻结缺省／null→None→显式 null、旧偏移／扩展年输入、UTC AutoSi／
完整纳秒／原始闰秒及完整状态相等，不能混同 SQL 微秒。仍须选择原退役损坏、审计历史、对账与
Session／删除边界；默认编译不会执行 ignored SQL。核对两处原 CASE／`valid_retired_at`、原位置
单次 `statement_timestamp()`、重复退役旧值，以及有限触发器改值时读回拒绝而不是收编。
不代表 schema／数据转换、新时钟排序、原生时钟、Session 时间迁移或新一轮通过证据。
新增两条 SQL 将身份存储选择从 17 扩到 18 条、身份审计从 20 扩到 21 条，当前注册表 runner 从
14 扩到 16 条。存储时间用例只在自有测试 schema 中观测并调用真实数据库 statement 时钟，核对
一次采样、重复旧值和有限触发器错配回滚；`collaboration_identity_audit/retired_timestamps.rs`
区分历史分页解码／重放所保留的结构合法单条 JSON 快照与当前头／当前 SQL 错配，不任意按 SQL
精度量化。此故障夹具不证明完整对账连续性，既有 before／after 链检查仍须拒绝不一致历史。
数量是源码库存，不是通过证据；生产不新增时钟 override 或采样钩子。

只读对账切片将 `AuthorityReconciliation.observed_at`、原结构查询的时钟返回值及来源截止／
上界绑定改为 `UtcTimestamp`。`reconciliation_timestamp_tdd` 只检查构造出的 Serialize／Eq 报告值，
包含旧时间拼法、AutoSi、纳秒／原始闰秒和不变的汇总字段，不提供报告 Deserialize／输入契约，
也不证明数据库时钟精度或当前授权。原命名空间查询的 `clock_timestamp()` 采样、READ ONLY
REPEATABLE READ 及 SQL 内有限／上界／到期布尔判断不变。真实快照、到期、命名空间／历史／管理权
及无写入边界仍须分别显式选择 `scripts/test-durable-reconciliation.sh` 与 CLI 用例。
runner 仍选择 17 条 SQL。原有限 Session 边界用例另用真实数据库时钟前后夹住报告时间，直接绑定
返回的 owned 观察值核对固定截止计数，检查相等／相邻微秒 SQL 正控，并保留摘要无写／秘密脱敏断言。
这些 SQL 正控不能单独证明私有 reader 的比较；源码守卫固定其真实有限／MAX／截止查询和绑定顺序。
不引入短期到期或限时锁竞争。在线
Session／OTP／共享授权时钟和最终检查未迁移；不暗示 schema／数据重写、新时钟排序、新一轮通过
结果或移除 Chrono；0.7.0 源码收录此阶段迁移。

独立环境切片只将 Rust `EnvironmentReport.generated_at` 及原末尾原生采样改为 `UtcTimestamp`。
`environment_timestamp_tdd` 冻结构造出的仅 Serialize 值：五字段、UTC AutoSi／纳秒／原始闰秒、
运行模式拼法与有序检查元数据，不新增报告 Deserialize／Eq 契约或主机就绪证明。
`environment_checker_timestamp_tdd` 通过子进程／私有 PATH 隔离诊断命令夹具，用真实 SystemTime
前后包围 checker 采样；原已认证 helper 路由用例包围／解析 HTTP 时间，核对五键、全部十一项检查
顺序和总结果。`timestampMigration.test.mjs` 源码守卫另固定所有原探测、有序检查及 `overall_ok`
之后唯一 `UtcTimestamp::now()`、原 `inspect()` 返回类型与直接 JSON 路由。夹具命令或时间包围
不证明实际 kernel／eBPF 就绪或壁钟单调；没有 SQL 路径／runner、数据库时钟、Session／OTP／授权
切换，也不声明新的通过结果。

后续未发布切片只将 `TeacherLearningOverview.generated_at` 及聚合／学生排序后的唯一原生采样
改为自有时间。`teacher_overview_timestamp_tdd` 冻结构造出的四键 Serialize 输出、旧时间／AutoSi／
纳秒／原始闰秒及嵌套元数据，不增加报告 Deserialize／Eq 或真实聚合保证。实际私有
`learning_store::queries` 用例在迭代耗尽后包围空／单遍聚合采样，保留未知课程总数、活动排序与
用户名同序处理。`module_boundaries::learning_reads` 的 teacher-overview 用例另覆盖冷文件读取、
当前 staff／student 筛选、401／403／200、private no-store、四个 HTTP 键／原生时间及不写文件／
不执行实验。局部源码守卫保留先加载再聚合的错误、末尾排序后采样及 HTTP 响应前角色筛选。
该阶段的 LabAttempt／进度／活动仍为独立工作，后续切片见下文；`generated_at` 不对应 SQL 列／
绑定／解码，不新增 SQL runner、存储错误 API、年代规则、授权时钟切换或新一轮通过证据。
该切片实施时的源码版本为 0.7.0。

独立的未发布 Learning SQL 解码修复不迁移持久时间或写入时钟。`learningDecode.test.mjs`
固定共用显式投影、二进制解码前有限／等值 owned 上界门禁、3／3／2／1 上界参数槽、原所有者条件／
真实列排序／limit、可失败收集／可空行 transpose，以及独立 attempt 的 owned 字段和时钟。必填
`created_at` 为 NULL 或坏值必须失败；修订零仍表示没有反馈，不要求其余可空列，非零反馈则须
能解码 reviewer／comment／time 且修订可表示为 u32。五条公共读取路径均传播所选行失败，不能
变成空／部分成功、隐藏反馈、本地回退或 DB 禁用锁存。原 Result 签名、固定 HTTP 500／no-store
及 staff／所有者检查不变。显式运行
`CYANREX_TEST_DATABASE_URL=... CYANREX_DB_FALLBACK=true bash scripts/test-learning-sql-reads.sh`
选择可销毁数据库的损坏、合法边界及所有者／limit 用例；CI 另保留原反馈写入 SQL 集成。
这些源码选择不是新一轮通过证据。PostgreSQL 有限下界已在 Chrono 范围内，不新增年代／排序
规则、schema／数据重写、本地 JSON 转换、写入行为或授权时钟切换。

后续反馈切片只将公共 Rust `LabTeacherFeedback.updated_at` 改为 `UtcTimestamp`；调用方使用检查型
`parse_wire`／`from_unix_parts` 构造及 `unix_seconds`／`subsec_nanoseconds` 访问器。唯一原生保存
采样仍在输入／comment／修订溢出检查后、schema／SQL／本地锁前；只有 CAS 第四绑定使用自有
codec。七个绑定、所有者／修订条件、四种读取的等值 MAX 绑定／有限投影、修订零无反馈及
可失败解码规则不变。本地 JSON 保留旧语法／偏移／纳秒／原始闰秒，冷读不重写；SQL 延续相对
PG epoch 的有符号微秒向零截断／闰秒折叠，保存返回采样纳秒、冷 SQL 读反映已存微秒。
`teacher_feedback_timestamp_tdd` 冻结值／serde 契约；`learning_store::snapshot_tests` 增加冷文件／
COW／CAS／失败用例。显式运行
`CYANREX_TEST_DATABASE_URL=... CYANREX_DB_FALLBACK=true bash scripts/test-learning-feedback-timestamps.sh`
选择三项旧值、原生保存／CAS／冷读及负 epoch codec SQL 用例，原反馈写入及五项选中行读取
SQL 仍保留。这不声明新的通过结果、schema／数据转换、授权或 attempt／progress／活动时钟
迁移；该切片实施时的源码版本为 0.7.0。

之后的未发布 attempt 切片一并迁移 `LabAttempt.created_at`、两个进度时间和学生活动时间，
包括内部聚合载体，不回桥 Chrono。`learning_attempt_timestamp_tdd` 先在旧实现冻结完整
Attempt serde 及 Progress／Student Serialize 字面量，再固定实际 owned 字段。本地快照回归
覆盖冷文件字节、缺省反馈、原始闰秒、保存／重开、整文件失败／恢复和原生采样持久化。
查询回归保留有界稳定选择、原始闰秒排序、等时首条反馈、最早完成和未知实验活动时间。
运行的唯一采样、十三个 INSERT 绑定和四个 MAX 参数槽不移位，派生投影不采样时间。
SQL 读取 runner 现选择四个存储及两个 HTTP 用例，新增真实旧 codec seed、负 PG epoch 舍入、
BC／MAX 及原生返回与冷 SQL 精度差异；三项反馈时间和原反馈写入验收仍保留。
准备层认证／OTP／Session、Classroom、Runner 仍需单独迁移；不新增 schema、Task 映射、SQL 等时
tie-break 或授权时钟切换。

下个在线遥测切片一并迁移 `Event.timestamp`、公共／内部查询起止值和原生发布／截止采样。
`event_record_timestamp_tdd` 先冻结完整八键 serde、独立枚举及原始时间，再固定自有字段类型；
`utc_timestamp_format_tdd` 单独固定 CSV 的 AutoSi `+00:00` 和紧凑文件名格式，不混同 JSON `Z`。
实际路由测试保留 CSV 字节、trim 后严格 RFC3339 的接受／拒绝；内存读取测试覆盖含端点的原始
闰秒起止值、等时发布顺序及一次冻结的相对截止采样窗口。三项显式
`event_bus::tests::persistence::timestamps` PostgreSQL 用例覆盖旧类型 seed、事件写入／冷 SQL
微秒、所有者／筛选／排序、坏存储值与同 bus 修复；CI 将它们加入原事件 SQL 循环，仅可用
可销毁测试库运行[事件流恢复](event-stream.md)中的命令。原 HTTP／WS 权限、存储失败、保留
及队列测试仍在；`eventTimestampMigration.test.mjs` 固定自有值、严格输入、独立输出格式和
原采样点。这不连接准备层 `EventEnvelope`、新增重放身份或证明内核执行／联合／部署验收。

随后的未发布在线认证切片一并迁移 `LoginResponse`／`SessionResponse` 的过期值及
`LoginOk`／`SessionRecord`／锁定载体，不改 `DurableSession`、准备层 OTP 或数据库时钟。
`auth_timestamp_tdd` 先冻结完整五／四键 Serialize-only JSON、显式 null、角色／消息与原时间，
再固定实际自有字段。私有原生回归包围真实十二小时签发、五次失败／五分钟锁定，并检查过去／
未来内存 Session 及原生 OTP 窗口，不 sleep、重试或注入时钟。源码守卫另固定七处原采样、
SQL `<=`、内存／锁定 `>` 和独立准备层时钟。三项显式
`auth_service::postgres_timestamp_tests` 加入原在线认证 SQL 循环：旧类型 seed、UTC／null、
相对 PG epoch 的有符号微秒与原生返回／冷读精度；坏时间只拒绝／忘记该 token，不改行并允许
同 pool 修复恢复；后续查询故障不复活它，但其他旧缓存降级不变。实际 `/auth/me` 仍为
200／false／null，受保护路由为原固定 401，不发新 Cookie。显式选择器只可连接可销毁
`CYANREX_TEST_DATABASE_URL`，不得带 `DATABASE_URL`。不新增准备层启用、schema 转换、
分布式撤销或时钟可信保证。

后续未发布准备层 Session 切片覆盖 `DurableSession`、私有 `PreparedLoginWrite` 到期值、
数据库时钟结果、清理的到期／创建快照和截止值，以及等值自有 MAX。
`durable_session_timestamp_tdd` 新增六项所供值／类型纯测试，不增加 Session／登录 serde，
也不证明认证。两项 `owned_timestamps` SQL 将 `scripts/test-durable-session-boundary.sh`
从原 17 条扩为 19 条准确选择：真实旧类型 seed、相对 PG epoch 的有符号微秒／闰秒折叠、
BC／MAX、冷独立读取、以数据库 `clock_timestamp()` 加十二小时前后夹住真实签发、不改行及
同 pool 人工修复恢复。一项实际 HTTP 回归将 `scripts/test-platform-session-http.sh` 从原七条
扩为八条：选中坏到期值仍为 `InvalidRecord`，在 Session 状态 GET 映射为 503、
`service_unavailable`／`unconfirmed`，不新发或清除 Cookie；成功状态仅保留
`schema_version`／`authenticated`，不暴露到期值。这不是在线 `/auth/me` 的 false／null 或受保护
路由的 401。原边界／HTTP 用例均保留。源码守卫保留等待后的新鲜数据库到期检查、finite CASE／
MAX 参数槽（Session 读取为 $2，清理两种查询均为 $3）、原 128 条上限、单截止值、整批解码、
RETURNING 准确比较及复插检查。保留原九项清理 SQL，以及相邻 OTP 时效／消费／Schema、密码、
存量和当前 Session 命令回归。该 Session 专属切片当时保留准备层 OTP 输入／原生采样／仅测试回调、消费策略及标准
`Instant` 准入／期限预算仍独立。仅使用可销毁 `CYANREX_TEST_DATABASE_URL` 且不带
`DATABASE_URL`；以上是测试库存，不是新增通过、Schema 迁移、部署或完整移除 Chrono 的声明。

独立的未发布准备层 OTP 迁移保留原 27 项纯验证／消费用例，并增加私有 `otp::timestamp_tests`：
独立 Chrono／HMAC 对照、原始负秒／闰秒 parts、计数器碰撞、凭据绑定与直接自有类型检查。
源码守卫保留三阶段采样位置、私有测试入口及独立 DB／`Instant` 时钟。真实边界选择仍为原时效 7、
消费 11、Schema 4、登录密码 7、Session 存量 8 项准确用例，共 37 项，仅在显式可销毁 PG 运行；
库存不证明已执行通过、启用、Schema 迁移、单调墙钟或依赖完整移除。

未发布的本地 Runner 租约时间切片另将公共 `RunnerLeaseView` 与私有 `ActiveLease` 的
`started_at`／`deadline` 改为自有 UTC。`runner_lease_timestamp_tdd` 保留独立 Chrono 对照，检查
字面 JSON 字节与实际自有字段；私有 `runner_manager::timestamp_tests` 选择原生采样加准确
配置时长、原始值／相等值排序、克隆／Drop 所有权、容量拒绝，以及展示墙钟与实际
`Instant`／Tokio 超时的分离。保留原本地管理器测试与 `routes_tdd` 的 `runner_` 选择，其中
`runner_active_lease_overview_keeps_wire_times_and_teacher_only_visibility` 使用进程内 HTTP 路由请求
及活跃租约，检查时间响应与教师专属可见性，不执行内核。
`scripts/tests/runnerLeaseTimestampMigration.test.mjs` 守卫源码边界，不证明部署行为。
不新增公开时钟覆盖或所供时间的租约领取 API；远程作业队列、执行器和签名
时钟由上方独立后续切片迁移。不新增 SQL runner、调度、VM 隔离、权威、部署验收或完整移除 Chrono 的
声明。边界见 [Runner 指南](runner-agent.md#未发布的本地-runner-租约时间)。

独立的未发布 Agent 注册表时间切片覆盖 View 的 `registered_at`／`last_seen_at`／`expires_at`、
清单 `generated_at` 及私有记录两处时间值。`runner_agent_timestamp_tdd` 保留独立旧 JSON／
输入语法对照、实际自有字段、flatten 注册响应与客户端解码，包含必填／重复／未知字段行为
和原排序。私有 `runner_agent_registry::timestamp_tests` 固定原五处原生取时（各方法单次）、
两处完整标准时长／span 转换、严格 `now > expires_at` 才离线（相等保留原状态），以及
`now - last_seen_at <= retention` 保留判断，包含负 age，不重写截止值比较。
`scripts/tests/runnerAgentTimestampMigration.test.mjs` 守卫源码接线。保留 `routes_tdd` 的
`runner_` 选择，包括原 `runner_agent_can_register_heartbeat_and_appear_in_admin_inventory`
中的带类型注册响应／签名心跳／清单检查，以及相邻签名／防重放和授权回归。
环境默认／边界、256 节点上限、锁与 Token／HMAC 处理不变。远程作业队列、执行器和签名
时钟由上方独立后续切片迁移。进程内路由 `oneshot` 请求不证明真实 TCP、SQL、内核、调度、隔离或部署
验收，也不代表 Chrono 已完整移除；边界见
[Agent 注册表指南](runner-agent.md#未发布的-agent-注册表时间)。

独立的 opt-in Agent 客户端检查要求回环 TCP 监听器与支持 BPF Target 的 Linux Clang。
须使用专用可销毁临时／数据目录，且不带应用数据库配置，再明确选择：

```bash
cargo test --manifest-path engine/Cargo.toml --locked --test runner_agent_client_tdd \
  runner_agent_client_completes_signed_probe_and_compile_jobs_over_http -- --ignored --exact
```

该选择验证真实 HTTP 注册／签名请求与只编译工作，不加载内核程序；它不是 SQL、真实容器／
VM 隔离或部署验收，列出命令也不代表已执行通过。

## 按模块选择边界测试

| 改动范围 | 主要测试 | 应一并覆盖的相邻边界 |
|---|---|---|
| 旧认证与角色 | `routes_tdd`、`auth_service` 单元/显式 SQL；前端 `authSession`、`sidebarPermissions` | 账户生命周期、CSRF、教师权威、课堂注册取消、UI 退出失败 |
| 课堂发现与邀请 | `classroom_tdd`、`classroomConnection` 工具/单元/浏览器套件 | 版本/协议/能力拒绝、已确认来源、一次性邀请 → 旧账户创建 |
| 未发布的邀请时间 | `classroom_timestamp_tdd`、私有 `classroom::timestamp_tests`、`classroomTimestampMigration` | 冻结 Chrono JSON 对照、自有强类型载体、原始闰秒／纳秒排序、原生取时加精确 600 秒的夹界及到期／克隆／撤销行为；原取消注册 SQL 选择器仍独立，不加时钟覆盖或 SQL 时间路径 |
| 脚本与学习持久化 | `module_boundaries_tdd`、`learning_store` | 所有者隔离、损坏/失败 JSON 写入、真实脚本 SQL、反馈修订竞争、历史恢复不重跑 |
| 模块、头文件和终端 | `routes_tdd` 模块/命令用例、头文件/分发器服务测试、前端 `terminalCommand` | 教师专有修改、校验和错误下载、选用元数据 → 编译器、不得分发任意 shell |
| eBPF 编辑与执行 | 编译器/加载器/Runner；`compilerCheck`、`semanticCompletion`、运行/断点浏览器套件 | 检查与运行分离、诊断源码新鲜度、取消/租约所有权、精确卸载；真实内核验收另跑 |
| Runner Agent | 认证器、注册表、作业队列/执行器/客户端；`runner_agent_client_tdd`、清单/管理浏览器测试 | 签名/防重放 → 租约/结果、超时/取消、所有者远程检查、不得回退执行 |
| 未发布本地 Runner 租约时间 | `runner_lease_timestamp_tdd`、私有 `runner_manager::timestamp_tests`、`routes_tdd` 的 `runner_` 选择与 `runnerLeaseTimestampMigration` 守卫；[范围](runner-agent.md#未发布的本地-runner-租约时间) | 自有展示时间及单次原生采样加配置时长；执行仍由 `Instant` 限时。作业／执行器／签名时钟属上方独立切片，本切片不增加 SQL、调度或隔离 |
| 未发布 Agent 注册表时间 | `runner_agent_timestamp_tdd`、私有 `runner_agent_registry::timestamp_tests`、`runnerAgentTimestampMigration` 守卫及 `routes_tdd` 的 `runner_` 选择；[范围](runner-agent.md#未发布的-agent-注册表时间) | 原取时点／完整时长、严格 TTL／有符号 age 保留、响应／flatten／客户端兼容、容量／锁与原凭据／权限边界；进程内路由与显式 HTTP／Clang 检查、SQL、内核或部署验收分开 |
| 教学包与通用目录 | `task_catalog_tdd`、`teaching_task_adapter_tdd`、`collaboration_contract_tdd` | 类型化证据、精确定义/策略身份；目录准入不执行规则、不验收 Task |
| 纯元数据目录组合 | `task_definition_catalog/composition.rs`、`taskCatalogComposition` 公共守卫、会话目录/内容组合 SQL 用例 | 显式包/版本、顺序、完整引用冲突及嵌套 256 定义总上限；已有 Schema 2/3 命令保留私人所有权和完整定义检查，不依赖提供器或执行规则 |
| 明确评估绑定选择 | `task_definition_catalog/assessment_binding.rs`、`taskAssessmentBinding` 公共守卫、会话目录/内容绑定 SQL 用例 | 必需的可空 JSON 字段、成对无绑定、旧已绑定编码、混合元数据、派发前拒绝无绑定的类型化提供器及两个方向的绑定漂移；不升级手工模式、不自动创建 Review，也不保证旧二进制降级 |
| 事件和设置 | `module_boundaries_tdd`、EventBus、显式事件 SQL、事件/设置单元与浏览器套件 | 发布顺序 → 持久化历史 → 重新同步、导出/删除筛选安全、确认设置写入和读取失败 |
| 通用身份与权威 | `collaboration_*_tdd`、`legacy_workspace_projection_tdd` | 审计绑定/成员/授权修订、缺席键竞争、最后管理者、角色与部署权限分离 |
| 注册表时间 | `test-registry-timestamps.sh` 从四个既有目标准确选择十六条用例 | 可空退役有效性、必填身份/策略审计时间、有限边界、旧历史/重放、数据库采样/触发器读回、owned bind 量化、对账错误及 Session 命令拒绝；不新增年代/排序规则 |
| 持久化认证源与生命周期 | `durable_auth_source_tdd`、`durable_session_boundary_tdd`、`durable_collaboration_tdd`、删除/改密/初始化/核对测试目标 | 来源命名空间/表身份 → 账户世代 → 精确当前 Session → 同事务身份/策略、命名空间替换、写后事实 |
| 准备层密码工作 | 默认 `auth_service::durable_source::password_work` 单测及源码接线守卫 | 派发/排队容量、取消/超时生命周期、panic 回收与真实哈希；各入口另重跑来源、改密和初始化 SQL |
| 缺失账号密码工作 | `test-durable-login-password.sh`，固定 PHC 单测及源码/CI 守卫 | 观察共享门控真实派发到被占用的执行器、SQL 资源释放、取消、同名并发注册及占位密码匹配仍拒绝；不是计时基准或完整抗枚举证明 |
| 显式过期会话清理 | `test-durable-session-cleanup.sh`：九条准确库内 SQL、默认关闭连接池测试及源码/CI 守卫 | 128 条分批、有效会话保留、独立写者、锁后截止时间、文本/时间预检、孤儿/坏候选及命中证明的删除/提交/取消故障；不自动清理或操作线上数据 |
| 准备层密码参数 | `test-durable-password-profile.sh`，默认 `password_profile`/`password_work` 单测与源码/CI 守卫 | 六条准确 SQL 覆盖坏记录、写入兼容、已有 Session 和回滚；极端数字仅做纯预检测试，不执行巨量计算 |
| 准备层 OTP 时效 | `test-durable-otp-freshness.sh` 准确选择七条 `--lib` SQL；默认 `otp::tests` 及源码/CI 守卫 | 观察 SQL 等待，或执行器占用时读事务释放后，再推进私有时钟；不证明准确入队时刻。覆盖回滚、成功与时效/组合消费区别，不改机器时间或提供公开时钟覆盖 |
| OTP 消费策略 | 默认 `otp_consumption::tests` 与 `durableOtpConsumption` 源码守卫 | 纯计数器选择、真实碰撞、凭据绑定、准确末次计数器和输入/时间边界；纯单测不证明持久化/原子性。策略现用于准备层登录/改密 |
| OTP 原子消费 | `test-durable-otp-consumption.sh`：11 条准确库内 SQL | 独立来源、重开/退出、登录改密竞争、账号代次、版本/格式拒绝、抑制/篡改/延迟失败/取消及真实碰撞 |
| OTP 来源格式 | `test-durable-otp-schema.sh`：四条准确 SQL | 真实 Schema 1 原样拒绝、Schema 2 列/默认值/约束损坏拒绝、注册/初始化水位 -1 及命中证明的初始化故障；不测试或宣称存量迁移 |
| 运维初始化 | `provision_cli_tdd`、`provision_postgres_tdd` | 只读计划、目标绑定 apply、私密配置交付、确认丢失与取消；不收编现有配置 |
| 通用 Task、Artifact 与 Review | 下方显式存储 runner 及对应默认 Rust 测试 | 精确修订/摘要、Task/outbox 原子性、不可变文件边界、私人所有权、Review 历史、当前 Session 检查 |
| 本地任务 payload 与编辑器 | `test:editor-languages`、`test:task-payload-browser`、`test:multi-language-editor-browser` | 可选 payload、导入导出、过期编辑、模型释放与禁止网络写入。payload 套件也包含下述 Lese 浏览器验收。 |
| DOMPurify 与生成的 Monaco 资源 | `frontendDependencySecurity` 公共守卫、默认 `test:tooling`、显式 `test:dompurify-browser` | 锁定副本和 override → 精确替换第三方代码 → 新 chunk 引用 → Monaco 实际使用的清理器；依赖审计与部署行为另行验证 |
| 内部任务内容元数据 | Rust `task_content_contract_tdd`、`task_content_binding_tdd` | 严格对象结构、字段/数量上限、有序准确引用、给定所有者/字节/摘要一致性；默认纯测试，不验证存储或 Session 授权 |
| 大文件清单及流式核心 | 默认 `file_transfer_tdd`、私有 Unix 来源检查单元及 `fileTransfer` 公共库存守卫；[边界](large-file-core.md) | 严格有界元数据、真实分块/整文件摘要、精确流结束、固定缓冲、部分输出/IO 故障及预开普通文件检查；不验收私有暂存、持久进度、配额、认证传输、基准或桌面互通 |
| Unix 私有分块暂存 | 默认 `file_chunk_staging_tdd` 及私有排队工作单元；[边界](large-file-staging.md) | 准确清单绑定、独占私有文件、失败保留、可观察根/文件项漂移及实际取消/排队生命周期；不是上传回执、预留配额、真实 fsync/磁盘满故障验收、恢复、网络或基准 |
| 受信任上传意图与逻辑额度 | 默认 `file_upload_intent_tdd` 准入用例、显式 `scripts/test-file-upload-intent.sh`、`fileUploadIntent` 源码守卫；[边界](large-file-upload-intent.md) | 全新 Schema、准确所有者/账号代次、跨代次字节/条数竞争、有界损坏账本拒绝与真实触发器/取消正控；仅元数据，不证明分块回执、物理分配、当前 Session、续传或传输 |
| 上传绑定本地暂存 | 默认 `file_upload_staging_tdd` 准入用例、显式 `scripts/test-file-upload-staging.sh`、`fileUploadStaging` 源码守卫；[边界](large-file-upload-staging.md) | 真实跨块字节、锁等待后的原来源/记录复核、原 inode 回执、共享准入/取消及失败保留；不验收持久分块日志、Session 权限、续传、网络、真实磁盘满/fsync 故障或基准 |
| 分块写前日志 | 默认 `file_upload_chunk_journal_tdd`、显式 `scripts/test-file-upload-chunk-journal.sh`、`fileUploadChunkJournal` 源码守卫；[边界](large-file-chunk-journal.md) | 任何文件派发前提交 Unknown、准确日志坐标、真实 SQL 等待/取消、文件保留及仅元数据观察；不是恢复执行、状态证明的当前完整性、整文件最终核验、Session 权限或传输 |
| 整上传当前字节核验 | 默认 `file_upload_whole_tdd`、显式 `scripts/test-file-upload-whole.sh`、私有工作单元及 `fileUploadWhole` 公共守卫；[边界](large-file-whole-verification.md) | 有序绑定块/整文件摘要、原来源/文件快照漂移、只读结果及共享工作准入；不是历史回执、日志收编、持久发布、恢复、Session 权限或传输 |
| 持久文件发布元数据 | 默认 `file_upload_publication_tdd`、显式 `scripts/test-file-upload-publication.sh`、`fileUploadPublication` 公共守卫；[边界](large-file-publication.md) | 准确完整已确认日志与真实整字节、不可变上传/版本唯一、有界全局容量、原身份与提交确认后失败；不是恢复回执、永久物理封存、当前 Session、授权或传输 |
| Session 私有文件元数据 | 默认 `session_file_metadata_tdd`、显式 `scripts/test-session-file-metadata.sh`、`sessionFileMetadata` 公共守卫；[边界](large-file-session-metadata.md) | 单一认证源事务推导 owner／账号代次，精确读取本人上传／Published、新鲜策略及到期检查、配额、真实等待／故障及原认证源／目标身份；不是真正 Session 发布、字节健康、授权、恢复或传输 |
| 纯文件发布／接收授权 | 默认 `file_access_tdd` 及 `fileAccess` 公共组合／文档守卫；[边界](large-file-access-contract.md) | 准确账号／版本选择器、独立撤权、半开时间区间及严格有界 JSON；不是签发来源、审计当前授权、Session／SQL 授权、字节访问或传输 |
| 未发布的持久发布权限元数据 | `file_publisher_grant_tdd`、`session_file_publisher_grant_tdd`、显式 `scripts/test-file-publisher-grants.sh` 和 `scripts/test-session-file-publisher-grants.sh`、`filePublisherGrant` 组合守卫；[边界](large-file-publisher-grants.md) | 可信签发／撤销归属、有界全账本写入、CAS 撤权、当前 Session 本人读取和历史写屏障；不是管理员认证、发布权限消费、接收授权、字节或在线挂载 |
| 未发布的宿主配置 Session 授权管理 | `session_file_grant_management_tdd`、显式 `scripts/test-session-file-grant-management.sh`、`fileGrantManagement` 守卫；[边界](large-file-grant-management.md) | 准确配置管理者／账号、推导操作者、目标生命周期、延迟工作／原固定／新鲜 Session 复核；不是继承角色、持久在线配置撤权、发布消费、接收者、字节或在线挂载 |
| 未发布的 Session 授权文件发布 | `session_file_publication_tdd`、显式 `scripts/test-session-file-publication.sh`、`fileSessionPublication` 守卫；[边界](large-file-session-publication.md) | 当前准确操作者／授权、真实字节、跨工作间隙原固定、屏障内插入／延迟／新鲜有效期及原确认后复核；不是接收者、传输、在线挂载、恢复或丢失确认回滚保证 |
| 未发布准确文件接收账本及本人读取 | `file_recipient_grant_tdd`、`session_file_recipient_grant_tdd`、显式 `scripts/test-file-recipient-grants.sh` 和 `scripts/test-session-file-recipient-grants.sh`、`fileRecipientGrant` 守卫；[边界](large-file-recipient-grants.md) | 独立准确文件／账号绑定、CAS／历史／额度及认证源当前接收者读取；不是接收授权管理、下载权限、字节或传输 |
| 未发布发布者本人分享 | `session_file_sharing_tdd`、显式 `scripts/test-session-file-sharing.sh`、`fileSharing` 守卫；[边界](large-file-sharing.md) | 本人准确 Published、活跃发布权限／当前接收者、延迟原固定／增量／最终新鲜时间及独立原所有者撤销；不是全局管理、下载、字节 IO 或传输 |
| 未发布接收者下载清单 | `session_file_download_tdd`、显式 `scripts/test-session-file-download.sh`、`fileDownloadManifest` 守卫；[边界](large-file-download-manifest.md) | 本人 Active 接收授权、准确原发布者／Published 版本、原记录及最终同钟授权／Session 有效期；只有元数据，不是字节健康、可复用许可或传输 |
| 未发布授权分块快照 | `session_file_chunk_read_tdd`、显式 `scripts/test-session-file-chunk-read.sh`、私有读取单元与 `fileChunkRead` 守卫；[边界](large-file-chunk-read.md) | 真实有界单块字节、无锁间隙前后原根／记录、最终接收授权／Session 到期及保留预算；不是整文件重哈希、HTTP／客户端送达或恢复 |
| 未发布未挂载二进制分块 HTTP | `file_chunk_read_http_tdd`、显式 `scripts/test-file-chunk-http.sh`、私有 query／正文单元及 `fileChunkHttp` 守卫；[边界](large-file-chunk-http.md) | 严格空 GET、原当前接收者命令、固定二进制帧、Bytes 所有者跨两种预算及首帧期限；不是已挂载局域网送达、客户端保存／续传或恢复 |
| 未发布已提供响应 Unix 接收器 | `file_chunk_receiver_tdd`、显式 `scripts/test-file-chunk-receiver.sh`、私有任务存活单元及 `fileChunkReceiver` 守卫；[边界](large-file-chunk-receiver.md) | 准确单例头、私有有界帧／真正 EOF／摘要及 idle／total 后独占暂存；不是主动获取、远端回执、整文件拼装／保存、续传或在线挂载 |
| 未发布显式单块 HTTP 客户端 | `file_chunk_client_tdd`、显式 `scripts/test-file-chunk-client.sh`、私有请求／工作单元及 `fileChunkClient` 守卫；[边界](large-file-chunk-client.md) | 真实环回请求／文件、准确输入、独立头／正文期限及任务持有准入，另有 ignored 当前 Source SQL 和 OpenSSL CA／SAN 对照；不是正常应用挂载或整文件／续传验收 |
| 未发布本地整文件拼装 | `file_chunk_assembly_tdd`、暂存私有任务／变动单元及 `fileChunkAssembly` 守卫；[边界](large-file-chunk-assembly.md) | 真实旧式输入、独占实际整文件输出／EOF／摘要／读回、冲突及取消所有权；不是用户选路径保存、网络调度、恢复进度或部署验收 |
| 0.5.8 顺序私有下载 | `file_download_client_tdd`、私有流程／工作单元、显式 `scripts/test-file-download-client.sh` 及 `fileDownloadClient` 守卫；[边界](large-file-download-client.md) | 实际有序 HTTP 到整文件字节、首失败保留及排队／运行取消所有权；独立当前 Source SQL 桥接，不是界面保存／续传或已挂载部署 |
| 0.5.8 接收者清单 HTTP | `file_download_manifest_http_tdd`、私有契约单元、显式 `scripts/test-file-download-manifest-http.sh` 及 `fileManifestHttp` 守卫；[边界](large-file-manifest-http.md) | 严格六项选择器／当前接收者及有界私人 JSON／正文准入，不是客户端获取、字节、已挂载送达或续传 |
| 0.5.8 准确清单客户端 | `file_manifest_client_tdd`、私有帧 Body／工作单元、显式 `scripts/test-file-manifest-client.sh` 及 `fileManifestClient` 守卫；[边界](large-file-manifest-client.md) | 真实元数据 GET／严格完整版本及顺序私有整文件字节，含空文件 GET 与实际 Source 撤权；不是界面保存／续传或已挂载部署 |
| 0.5.8 宿主选择私有保存 | `file_save_tdd`、私有源／输出漂移和工作单元、`fileSave` 守卫及扩展的显式清单客户端 SQL 桥接；[边界](large-file-save.md) | 原描述符／完整清单连续性，独占实际复制／读回、保留不确定输出及真实 worker 生命周期；不是普通目录／界面保存、续传或在线挂载 |
| 未发布授权下载及私有保存 | `file_delivery_tdd`、私有整流程／任务生命周期、`fileDelivery` 守卫及 `test-file-delivery.sh`；[边界](large-file-delivery-client.md) | 一次准入跨真实清单／块／拼装／保存，独立输出读回及首失败／取消留存；不是界面、续传或在线挂载 |
| 未发布显式本人普通目录保存 | `file_user_save_tdd`、私有目录／任务／阶段单元、`fileUserSave` 守卫及扩展的既有交付 SQL；[边界](large-file-user-save.md) | 固定原父目录 UID／GID／模式、拒绝危险路径／权限、实际副本与取消；私有暂存仍 0700，不验收共享可写目录或界面 |
| 未发布实时交付进度观察 | `file_delivery_progress_tdd`、私有实际任务生命周期、`fileDeliveryProgress` 守卫及扩展既有交付SQL；[边界](large-file-delivery-progress.md) | 单最新快照、真实ACK前缀、失败／取消／慢读取与实际输出；不是持久回执、恢复、续传、界面或部署验收 |
| 未发布显式交付等待取消 | `file_delivery_cancel_tdd`、私有实际任务／通道选择单元、`fileDeliveryCancel` 守卫及扩展既有Source；[边界](large-file-delivery-cancellation.md) | 明确请求／句柄丢弃区别、输入／取消／容量优先级、真实Cancelled后任务资源／输出留存；不是即时kill、回滚、恢复或界面 |
| 未发布完整HTTPS交付验证 | 三条显式原生 `file_delivery_tls_tdd`、`test-file-delivery-tls.sh` 及 `fileDeliveryTls` 库存守卫；[范围](large-file-delivery-https.md) | 实际一次性TLS、完整保存字节、凭据前身份拒绝及显式等待取消；与SQL权威和已部署局域网验收分开 |
| 未发布配对分发路由 | `file_distribution_http_tdd`、`fileDistributionHttp` 及 `test-file-delivery.sh` 六条显式Source（含三条原生HTTPS联验）；[边界](large-file-distribution-router.md) | 一套缓存配置、两个独立HTTP门、实际binary owner／元数据／撤权，不是Session签发或隔离服务 |
| 未发布真实Source与HTTPS联验 | `file_delivery_tdd` 三条 `source::source_https`、同一 `test-file-delivery.sh` 及 `fileSourceHttps` 守卫；[范围](large-file-source-https.md) | 当前真实grant、原Published字节、单router、原生HTTPS、所选保存、派发前撤权及正文取消；不是局域网部署、签发或隔离 |
| 草稿导入与发布计划 | Rust `task_draft_publication_tdd`、`taskDraftPublication` 公共守卫、前端 `taskDraft` 共享夹具 | 严格有界 JSON、空白标题拒绝、本地身份剥离、给定准确内容映射及标准导出兼容；不发布内容、不检查当前 Session、不保存浏览器草稿 |
| 会话草稿发布步骤 | Rust `session_task_draft_publication_tdd`、`scripts/test-session-task-draft-publication.sh`、`sessionTaskDraftPublication` 公共守卫 | 固定分配与 Session 绑定、每次推进一个写入、空/多项成功、确认前缀与未知步骤、取消、撤权及最终真实字节检查；无持久恢复或浏览器保存 |
| 独立目录草稿发布 | `session_catalog_draft_publication_tdd`、内部 `catalog_draft_publication::tests`、`scripts/test-session-catalog-draft-publication.sh`、`sessionCatalogDraftPublication` 守卫 | 无 I/O 的准确完整定义冻结、独立 token 域、每次推进一个已有 Session 写入、完整 `Some` 确认、保留前缀与未知目标及手动/日志类型隔离；C2-AA 比较另列，不提供恢复、重试或 HTTP/浏览器保存 |
| 目录未知目标观察 | `session_catalog_draft_observation_tdd`、内部 `catalog_draft_publication::observation_tests`、`scripts/test-session-catalog-draft-observation.sh`、`sessionCatalogDraftObservation` 守卫 | 一个已有当前 Session 读取、冻结完整 `Some` 与有序字节、有效差异与类型化损坏、缺失/他人目标范围、取消和尝试不变；不收编确认、不推导历史提交/回滚、不恢复或重试 |
| 未知草稿目标观察 | Rust `session_task_draft_observation_tdd`、`scripts/test-session-task-draft-observation.sh` | 原 Session/状态准入、精确只读比较、类型化错误、尝试不变、当前 Task 字节与历史前缀区别及 Task 缺席范围；无回滚证明或恢复推进 |
| 草稿元数据检查点 | 默认 Rust `draft_publication::tests::checkpoint`、`session_task_draft_checkpoint_tdd`、`sessionTaskDraftCheckpoint` 公共守卫 | 严格有界元数据 codec、有序分配/长度、状态/计数关系及往返；导入进度是数据，不是授权、来源证明、持久化或尝试恢复 |
| 检查点目标显式检查 | 默认 `draft_publication::tests::inspection`、`session_task_draft_inspection_tdd`、`scripts/test-session-task-draft-inspection.sh`、`sessionTaskDraftInspection` 公共守卫 | 显式范围/当前 Session、一个已有读取器、精确元数据/文本检查、类型化故障、缺席/空 Task 边界及数据不变；不证明原身份/正文来源，不提供日志或恢复 |
| 不可变会话草稿意图 | `session_task_draft_intent_tdd`、`scripts/test-session-task-draft-intent.sh`、`sessionTaskDraftIntent` 公共守卫 | 真实 Ready/零进度准入、有界规范元数据、重复冲突、精确所有者/账号代次、当前认证源/登记/日志身份及失败结果；不派发资源、不复活尝试、不实现写前执行 |
| 日志化会话草稿派发 | `session_task_draft_dispatch_tdd`、`scripts/test-session-task-draft-dispatch.sh`、`sessionTaskDraftDispatch` 公共守卫 | 显式 Schema 2、消耗初始尝试、确认 Unknown 预留、准确所有者/账号/nonce 守卫、资源/标记原子性及完整前缀/身份复验；无重启/重试或公共/浏览器验收 |
| 会话草稿日志检查 | `session_task_draft_journal_inspection_tdd`、`scripts/test-session-task-draft-journal-inspection.sh`、`sessionTaskDraftJournalInspection` 公共守卫 | 仅 Schema 2、当前精确所有者/账号、完整已提交前缀加可选 Unknown、最终 Task 计数、身份/新鲜权限复验及类型化错误；不读取资源/文件，不恢复尝试 |
| 日志步骤资源观察 | `session_task_draft_journal_observation_tdd`、`scripts/test-session-task-draft-journal-observation.sh`、`sessionTaskDraftJournalObservation` 公共守卫 | 序号准入、同事务精确资源读取、读取后原完整日志/nonce/首次身份复验、新鲜权限及不含正文结果；不写业务、不提供回执或恢复 |
| 独立内容存储 | Rust `task_content_store_tdd`、`scripts/test-task-content-storage.sh` | Schema 2/3 隔离、完整元数据/outbox 原子性、修订冲突与存储故障；不是 Session 内容或浏览器适配 |
| 会话任务内容 | Rust `session_task_content_tdd`、`scripts/test-session-task-content.sh` | 同一事务内当前授权、旧新精确文本、元数据编辑、移除、命名空间身份及写后复验；不是公共/浏览器验收 |
| 私人任务内容元数据索引 | `task_content_index_tdd`、`session_task_content_index_tdd`、`scripts/test-task-content-index.sh` | 有界 UUID 页面、仅位置游标、严格任务头/前瞻、显式中立目录准入及无 Artifact 访问的当前会话；不验收完整清单、内容可用性、HTTP/SDK/UI 或恢复 |
| 独立元数据索引 HTTP | `task_content_index_http_tdd`、`scripts/test-task-content-index-http.sh`、`taskContentIndexHttp` 守卫；[契约](task-content-index-http.md) | 精确 GET 传输、严格原始游标/上限、私有七字段投影、当前会话委托、损坏/空页缺列拒绝、Artifact 独立性与响应存活期容量；不验收公共/浏览器/SDK 接线、交叉平台或部署 |
| 独立目录任务内容 HTTP | `catalog_task_content_http_tdd`、`scripts/test-platform-catalog-task-content-http.sh`、`catalogTaskContentHttp` 公共守卫 | 严格精确引用对象 → 可信完整定义、有绑定/无绑定目录身份、手动/所有者隔离、当前 Session/完整元数据/文本检查及共用传输/准入结果；不评估，也未接公共/浏览器路径 |
| UI 导航与安全 | `test:ui-permissions`、布局/动作/账户/运行浏览器套件 | 绑定目标的确认、防重复操作、路由切换、键盘操作、未保存草稿保护 |
| API、SDK、打包与部署 | 公共契约测试、SDK 门禁、发布/SSH Rust 目标与工具夹具 | Engine 路由 → OpenAPI → 生成 SDK；归档来源 → 精确已审阅 SSH 目标；夹具与实际安装分离 |

`authSession` 等简写指 `frontend/tests` 中的对应文件；精确 npm 脚本名以 `frontend/package.json`
为准。Rust 精确筛选前先执行 `--list`，避免名称拼错后“零条测试通过”。存储 runner 自带这一步检查。

AI Agent 配置另选 `ai_agent_settings_tdd`、私有存储取消单元、`test:ai-agents`、显式
`test:ai-agents-browser` 及 SDK Agent 运行/类型/包测试。边界为教师/CSRF → 修订配置 → 准确 UI 确认，
以及有限工具、逐次批准、恶意调用与禁止自动重试；合成协议格式不证明真实模型服务验收。

## 文本模型实测

在已安装锁定依赖的测试检出目录运行。修改文本宿主后，可先选一个样本检查协议和回复。
改动[结果核对界面](editor.md#用模型处理一个条目)后，重新构建网页，再加 `--editor` 验证完整往返。
默认门禁只跑离线替身。以下两条命令只构建 SDK 和预览目标，`attempts` 为 0。

```bash
npm --prefix sdk-js run build
node scripts/check-text-model.mjs reminder-zh responses --openai
```

### OpenAI 官方接口

`--openai` 指定 [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini)
和 `https://api.openai.com/v1`。默认使用 `responses`，也可显式选 `chat`。
先核对预览里的模型和目标地址。只有同时指定 `--openai --live` 时才读取仓库根目录私有
`.env.local` 中唯一的 `OPENAI_API_KEY`，不使用继承的同名变量。请用已获授权的专用密钥，
保持文件不被 Git 跟踪，Linux 和 macOS 上仅限当前用户读写。不要把密钥填进命令或网页。

下面每条 `--live` 命令**各发一次可能计费的请求**，按需选择。只发送固定合成文本和处理要求，
专用密钥仅供独立宿主向官方接口认证。脚本不把密钥写入配置、请求文件或结果摘要。

```bash
node scripts/check-text-model.mjs reminder-zh responses --openai --live
npm --prefix frontend run build
node scripts/check-text-model.mjs deadline chat --openai --live --editor
node scripts/check-text-model.mjs reading-zh responses --openai --live --editor --revise
```

### 本机模型 API 快速验证

省略 `--openai` 时，目标固定为 `http://127.0.0.1:11434/v1` 下的本机接口。
不读取项目密钥。仅在本机已提供 `llama3.2:3b` 时选择需要的那条命令。

```bash
node scripts/check-text-model.mjs
node scripts/check-text-model.mjs reminder-zh chat --live
npm --prefix frontend run build
node scripts/check-text-model.mjs deadline responses --live --editor
```

### 如何判断结果

两种入口都不接受自定义正文、模型、地址或密钥参数，不安装模型、不切换服务商、不自动重试。

- `reminder`（默认）和 `reminder-zh` 检查英、中文单行提醒的时间、会议室编号、数字数量和文字特征。
  `deadline` 分别检查约定日期、提议日期、待签字要求及三行格式。`room` 只保留编号，故意省略时间。
- `reading-zh` 核对读书会时间、房间编号、所带物品和单行格式。搭配 `--editor` 时，用支持 Wasm JSPI
  的 Chrome [汇编两份资料](editor.md#用-lese-汇编资料)，再手写要带的物品。请求必须与固定样本完全一致。
  草稿标题和未选项不进入请求。回复省略合稿标题序号时会触发数字核对提示。`assembled: true` 表示经过汇编步骤，
  还要核对 `status` 和 `review`。不带 `--editor` 时只检查固定样本。
- `responses`（默认）、`chat`、`messages` 分别对应 `/responses`、`/chat/completions`、`/messages`。
  `messages` 只供本机兼容性测试。每次查看输出中的样本、协议、`checks` 和退出码。
- `--editor` 使用[浏览器测试](#插件适配和模型文本交换)的工具。将 `CYANREX_PLAYWRIGHT_MODULE` 设为
  Playwright 1.62.1 模块入口的绝对路径，`CYANREX_CHROMIUM_PATH` 设为 Chrome 可执行文件的绝对路径。脚本在本机临时端口
  打开当前构建的编辑器。登录态与未读数使用夹具。浏览器导出请求，独立宿主调用模型。
  脚本核对预览、取消和草稿不变。样本符合检查时默认再确认一次追加，拒绝旧结果复用，并在全新浏览器上下文中
  重新导入、核对正文。`build` 标明所用的网页构建。
- `--revise` 只和 `--live --editor` 一起使用。在上面的命令末尾加上该选项，改为验证一次经确认的
  Lese 正文修订。需要支持 Wasm JSPI 的 Chrome。检查默认未勾选、核对报告、原条目版号加一、
  其他条目和标题不变、旧回复失效，以及独立重开。`revise: true` 仅表示所选模式，请同时核对
  `status`、`checks` 和 `review`。每次带 `--live` 的运行都可能产生一次新的请求费用。
- `sample-mismatch` 以非零状态退出。编辑器模式下会取消写入，检查能否回到原要求继续编辑。
  `attempts` 统计宿主提交尝试，无法证明服务端已执行。`hostMs` 含子进程与文件交接，
  `elapsedMs` 还含预览和所选界面操作。脚本只输出摘要，清理本次临时文件。
  字面检查不能证明语义正确，模型表现波动和界面故障要分别记录。

## 安全的默认流程

从用于测试的检出目录开始。启动前清除继承的部署配置，尤其是 `DATABASE_URL`、`CYANREX_*`、
PostgreSQL 连接变量和 dotenv 预加载设置，再只添加所选夹具需要的变量。仅清除
`CYANREX_TEST_DATABASE_URL` 不能保护仍向普通服务继承了 `DATABASE_URL` 的进程。
不要复用部署数据目录、私有 Artifact 根目录、凭据或 Agent token。

准备好隔离环境后，选择最小相关门禁及其边界测试：

```bash
./scripts/quality-gate.sh --backend-only
./scripts/quality-gate.sh --frontend-only --no-npm-install
./scripts/quality-gate.sh --sdk-only --no-npm-install
```

只有依赖已匹配锁文件时才用 `--no-npm-install`。常规前端构建会从 `docs/` 同步课程副本；不要把
`frontend/public/course` 当成文档源。仅改文档时检查长度、版本同步、课程同步和链接，不把这些检查
描述成新一轮运行时回归。

前端门禁还运行 `test:private-request`，检查共享传输生命周期。各功能测试保留自身的响应/回执
策略；显式组件浏览器夹具分别检查 Settings、Metrics、Runner、Events 与 Runtime 状态。
浏览器等待被取消不代表服务端回滚。

<a id="local-workspace"></a>

### 本地协调器与工作区服务

在仓库根目录用 Bash 按改动范围选择命令。第一组检查[离线记录和交付副本](next-architecture.md#本地协调器)，需要支持 TypeScript 擦除的 Node。第二组检查[工作区装配](platform-loopback-host.md#工作区服务的装配)，第三组运行 Rust 配置和路由测试。三组都不需要连接 PostgreSQL。

```bash
(cd frontend && node --experimental-strip-types --test \
  tests/{localDraft,localCollection,personalEntry,fileSnapshots,filePreviews,taskDraft}.test.mjs)

node --test scripts/tests/platform{HttpConfiguration,Loopback*Host,RetainedTextHttp,ReviewPreflight,SessionRouter}.test.mjs \
  scripts/tests/platform{Task*Connection,*TextPublicationHost,TextArtifactConnection}.test.mjs scripts/tests/sessionReviewHttp.test.mjs

cargo test --manifest-path engine/Cargo.toml --locked --lib -- \
  platform_http::workspace_router platform_http::session_router platform_http::config \
  services::auth_service::durable_source::task_workspace
```

涉及离页、重开或下载时，构建前端后运行 `bash scripts/test-frontend-task-browser-ci.sh`。重点核对旧读取不会触发新下载，也不会清除新操作的忙碌状态。改动通道时，用下节的独占测试环境运行 `bash scripts/test-platform-task-text-publication-host.sh`，检查不同容量、共用通道和名额释放。提交前仍需完整门禁。

## 显式数据库套件

使用新建的一次性 PostgreSQL 实例、专用测试库和私有临时文件。可用私有 Unix socket 或受限回环
监听，绝不能指向部署数据库。夹具会主动创建/删除 schema、替换记录、注入触发器并破坏合成内容，
部分用例需要普通应用角色没有的 schema/对象权限。[验收说明](acceptance.md) 的隔离流程与当前 CI
夹具可作为例子，但不是复用旧本地数据库凭据和目录的授权。

将 `CYANREX_TEST_DATABASE_URL` 显式设为该一次性数据库，保持 `DATABASE_URL` 未设置。部分旧 SQL
套件还要求 `CYANREX_DB_FALLBACK=true`，这只是夹具设置，不能把回退当成持久化成功。
初始化 CLI 的 SQL 夹具还使用 `CYANREX_TEST_DATABASE_PASSWORD`。以各套件夹具和 CI 环境为准。

| Runner | 当前源码快照的用例数 | 主要边界 |
|---|---:|---|
| `scripts/test-task-storage.sh` | 17 | 受信任 Task 存储、生命周期修订与 outbox |
| `scripts/test-task-content-storage.sh` | 23 | 独立 Schema 3 手工 Task/清单持久化、原子编辑、旧格式拒绝与故障/并发检查 |
| `scripts/test-artifact-storage.sh` | 19 | 精确不可变内容、私有文件故障与固定输入 |
| `scripts/test-review-storage.sh` | 19 | Review 历史、人工/规则分离、非教学集成 |
| `scripts/test-session-task-storage.sh` | 17 | 当前 Session → 私人手工 Task |
| `scripts/test-session-artifact-storage.sh` | 18 | 当前 Session → 私有发布与精确读取 |
| `scripts/test-session-task-inputs.sh` | 20 | Task → 精确本人 Artifact 输入与写后验证 |
| `scripts/test-session-review-storage.sh` | 18 | Session → 带精确目标/证据的私人人工 Review |
| `scripts/test-session-catalog-tasks.sh` | 20 | 精确准入有绑定/无绑定定义元数据、无提供器的单包/组合目录和 0–32 个输入 |
| `scripts/test-session-task-revisions.sh` | 17 | Draft 换版、旧/新输入并集、schema 2 兼容性与并发保存 |
| `scripts/test-session-task-content.sh` | 33 | Schema 3 手动/目录内容、有绑定/无绑定组合元数据、精确定义/文本、旧新复验、命名空间替换、生命周期与并发故障 |
| `scripts/test-platform-task-content-http.sh` | 13 | 独立 HTTP → C2-M、私有归属、等待锁时 Session 过期、精确文本、提交/outbox 故障、并发编辑及覆盖响应正文完成的共享准入 |

十二个 runner 共选择 **234 条用例**（此前资源 165 条、内容存储 23 条、会话内容 33 条、独立 HTTP 13 条），
不是仓库全部 PostgreSQL 覆盖。两条目录新增用例覆盖无评估器的元数据构造与精确准入；这是当前
源码库存，不改写旧执行数量。六条目录内容新增用例沿用 Schema 3，覆盖显式模式隔离、完整定义
一致性、文本/修订守卫，以及故障和等待前后的当前授权。旧认证/事件/脚本/学习与通用
身份/认证源/生命周期/初始化用例在 CI 中另有精确清单。
[`postgresCi.test.mjs`](../../scripts/tests/postgresCi.test.mjs) 检查 runner 清单完整性。
多包跟进在 `session_catalog_task/composition.rs` 和 `session_task_content/catalog_composition.rs`
各增加一条用例，通过维护的精确 runner 选择。纯组合测试或源码守卫不能代替数据库执行。
独立评估绑定跟进另增 `session_catalog_task/assessment_binding.rs` 和
`session_task_content/catalog_assessment_binding.rs`，检查有绑定/无绑定定义经过原 Schema 2/3
路径、显式 null 持久化、私人内容不变，以及同编号下增减绑定的拒绝。两条用例已经计入上方
库存，不在其精确 runner 之外额外加计。

**2026-10-08 未发布的 C2-N 准入跟进**需检查状态克隆及分别构造路由共享容量、正文轮询/SQL
之前的拒绝，以及成功和错误响应正文持续持有名额。覆盖收集/取消、最终帧/结束/丢弃时释放与
私有错误结果不变。显式 SQL 回归应包含保留成功内容正文、等待中的变更、超额请求不产生业务
副作用、取消及原 Session 检查。当前 HTTP 清单在原十一条基础上新增两条精确 SQL 用例，
库存不代表已完成运行。这些是适配器边界，不是全局工作线程配额或回滚证明；
原 0.5.0 结果不作为本次跟进的执行证据。

独立的 **2026-10-08 未发布 C2-X** 目标 `text_artifact_http_tdd` 和精确 runner
`scripts/test-platform-text-artifact-http.sh` 用十条精确 SQL 覆盖文本发布与精确修订投影，
不计入上述十二个 runner；十二条默认用例和三项新增公共守卫另行选择。
检查独立的 2 MiB 传输 / 256 KiB 解码文本限制、私有错误与当前授权、历史修订、响应正文名额
保持，以及文本/Task 独立预算。通用读取器可在投影前物化 1 MiB；C2-N 的 64 KiB 请求限制不变。
将返回引用用于另一次 Task 请求只是调用者控制的进程内夹具序列，不是原子批次、路由合并或
浏览器测试。源码守卫与默认传输测试不能替代显式一次性数据库执行；实际分日期结果记录于
[项目状态](project-status.md)。

独立的 **2026-10-11 未发布 C2-Y** 目标 `catalog_task_content_http_tdd` 包含 **28 条默认用例**，
`scripts/test-platform-catalog-task-content-http.sh` 精确选择 **八条 SQL 用例**，不计入上述十二个
runner。默认用例由一条漏引用、三条精确引用、八条目录正文，以及在真实目录路由上复用的
六条传输、十条准入用例构成。三项 `catalogTaskContentHttp` 公共守卫核对源码边界和精确清单；
这些是选择库存，不是通过记录。

SQL 覆盖组合包/版本与评估绑定元数据经过四个命令、双向手动/目录/所有者隐私、完整定义漂移和
未知坐标、旧新字节、当前 Session/账号生命周期、写后/提交故障、已观察锁等待，以及响应正文/
取消容量。拒绝快照比较**七张 Task/Artifact 资源表**的全部行和私有目录全部文件名/字节，
并非认证/身份/审计所有表。路由保留 C2-N 的 64 KiB / 两秒正文边界，但使用独立的强类型状态族；
分别配置的手动/目录/文本预算相加，不是全局配额。
未知定义在已调用 Session 命令后返回通用 `400 invalid_request / unconfirmed`，不提供 HTTP
回滚保证。源码/默认检查和旧手动 SQL 结果都不能替代该适配器的一次性数据库执行。它仍未挂载，
不自动合并路由、不发现目录、不让客户端选择模式、不调用评估提供器、不接日志 P–W，也不保存
浏览器草稿。契约见 [C2-Y 文档](catalog-task-content-http.md)，分日期结果见[项目状态](project-status.md)。

0.5.3 C2-P 另加 `scripts/test-session-task-draft-publication.sh`，精确选择 12 条用例，不计入上述十二个 runner 总数。
它在一次性存储上准确选择 `session_task_draft_publication_tdd` 的仅创建流程用例；默认准备/状态
测试不能替代这些 SQL 运行。分日期执行结果仍记录于[项目状态](project-status.md)。

独立的 **2026-10-11 未发布 C2-Z** 目标 `session_catalog_draft_publication_tdd` 选择
**四条默认准备用例**；内部 `catalog_draft_publication/tests.rs` 选择**八条受控回执/取消用例**。
六条 `sessionCatalogDraftPublication` 守卫检查不透明类型、两个共享纯 helper、源码接线及精确
库存。这些选择都不是新增通过记录，也不能替代数据库/文件执行。

`scripts/test-session-catalog-draft-publication.sh` 选择**八条不同的精确 SQL 用例**：behavior 两条、
faults 三条、lifecycle 一条、waits 两条，不计入上方十二个 runner 总数。它们覆盖组合包/版本和
有绑定/无绑定定义、有序/空计划、原 Session 替换、有效故障计数器、完整定义/manifest 确认、
已确认字节损坏、预分配 Artifact/Task 冲突但不接管，以及每步当前退出/过期/成员状态。
wait 夹具必须先证明 PostgreSQL 阻塞，再在 Artifact 与最终 Task 两类步骤测试取消或数据库
时钟 Session 过期。

快照比较覆盖七张 Task/Artifact 资源表全行与私有目录文件名/字节，不涵盖所有 auth/identity 表。
需区分拒绝时不变快照与第二次 Artifact 失败夹具中准确新增的孤立 blob：之前已提交前缀保留，
SQL 不接管失败目标，未知 blob 不删除也不重试。冻结定义和 `Some` 确认不认证准备、不评估
provider，也不让旧手动检查点/日志/观察 API 接收此尝试。参见[C2-Z 契约](session-catalog-task-draft-publication.md)；
实际结果和未覆盖范围仍在[项目状态](project-status.md)中分日期记录。

独立的 **2026-10-11 未发布 C2-AA** 目标 `session_catalog_draft_observation_tdd` 选择
**四条默认用例**，检查 Ready/原 token 准入、准确 Artifact 和空 Task 读取错误、尚未 poll 的
观察及进度不变。内部 `catalog_draft_publication/observation_tests.rs` 选择**六条受控比较/准入
用例**；其中给定值损坏检查不是实际读取器验收。六条源码守卫检查当前读取器委托、共用不含正文的
DTO、不收编状态及精确库存，不执行数据库/文件测试。

`scripts/test-session-catalog-draft-observation.sh` 选择**八条不同的精确 SQL 用例**：behavior
三条、faults 两条、lifecycle 一条、concurrency 两条，不计入上方十二个 runner 总数。
它们区分合法注册定义/状态/内容变化与有效注入的同编号元数据、手动 `None` 及双向绑定损坏；
类型化 `InvalidRecord` 不得改成报告。还覆盖组合版本、有绑定/无绑定及有序/空内容、当前
Session/成员、字节损坏或丢失、缺失/他人目标及 Task 缺席时不检查 Artifact 命名空间的路径。
等待用例必须先证明真实 PostgreSQL 阻塞，再检查取消或数据库时钟过期。

观察不变快照比较选定来源、Artifact、Task Schema 中每张表的排序行 MD5，以及私有文件名、
长度、mode、SHA-256 和根目录 device/inode/mode。这是限定范围的摘要，不是原始行/字节逐字
相等或全部部署 Schema 审计。故障夹具先证明计数器/存储改写确实生效，再观察；Artifact SQL
回滚仍可能留下准确不可变 blob，资源数量另行测量，`NotVisible` 从不证明回滚。进行中写者
用例通过观察到的 outbox 屏障运行另一条显式命令，不伪造响应丢失；之后可见也不确认尝试的
先前写入。契约见[C2-AA 说明](session-catalog-task-draft-observation.md)，实际结果及限制见
分日期的[项目状态](project-status.md)。

0.5.3 C2-Q 使用独立精确 runner `scripts/test-session-task-draft-observation.sh` 与
`session_task_draft_observation_tdd` 目标。12 条只读用例与 C2-P 的 12 条创建用例分开：观察须保持
尝试状态，区分当前可见与过去提交确认。Task 缺席不要求检查 Artifact 命名空间，读取错误不能
转成缺席；这些用例也不计入上方十二个 runner 总数。

0.5.3 C2-R 检查点测试是默认纯契约/库内检查，不新增 PostgreSQL runner。须拒绝畸形/超限数据及
不一致的目标或进度，并使解析数据与活跃尝试保持分离。往返通过不证明崩溃耐久性，也不允许
重启后调用 C2-Q；存储与恢复须由后续独立测试验证。

0.5.3 C2-S 使用 `scripts/test-session-task-draft-inspection.sh` 验证独立检查入口，提供当前
Session 权限而非重建 C2-Q 原尝试。其精确数据库用例与 C2-R codec、C2-Q 观察套件分别选择；
元数据相符不能计作历史确认、原正文比较或安全重试依据。

0.5.4 C2-T 使用 `scripts/test-session-task-draft-intent.sh` 从 `session_task_draft_intent_tdd`
选择登记/读取用例，面向显式安装的一次性日志。全新 Schema/安装 ID、精确账号代次、重复冲突
和事务故障检查须与 C2-P 写入分开；认证源/登记/日志核验不验证原 Task/Artifact 代次。
记录确认不等于资源已派发，也不证明派发前持久化；数据库 COMMIT 设置不能代替宿主恢复或备份
回放测试。分日期执行结果记于[项目状态](project-status.md)，不合入上方原有 runner 总数。

0.5.4 C2-U 使用 `scripts/test-session-task-draft-dispatch.sh` 与 `session_task_draft_dispatch_tdd`。
检查不升级 Schema 1 的显式 Schema 2 准入、先确认 A 再派发 B 的顺序、授权变化、精确 nonce/
前缀、业务校验前的标记触发器及末尾只读日志复验。资源 SQL 与标记必须共享 B 的提交；回执未知
不能成为回滚证明或重试权限。原 C2-T 登记/读取用例独立保留，不能证明这些派发行为。

0.5.4 C2-V 使用 `scripts/test-session-task-draft-journal-inspection.sh` 从
`session_task_draft_journal_inspection_tdd` 精确选择十条 SQL 用例，另有两项默认测试和三项
公共守卫；分日期执行结果见[项目状态](project-status.md)。检查合法前缀、空 payload 仍需末尾 Task 计数、精确
所有者/账号可见性、Schema/身份故障、等待过期及取消，并保持资源和文件不读。记录缺失不证明
回滚，已记录进度不能恢复包装器或授权重试；C2-T/U 证据保持独立。

0.5.4 C2-W 通过 `scripts/test-session-task-draft-journal-observation.sh` 与
`session_task_draft_journal_observation_tdd` 精确选择十二条 SQL，另有两项默认用例及三项公共
守卫；分日期执行见[项目状态](project-status.md)。检查序号纯拒绝，区分缺失意图、未记录步骤和不可见
资源，覆盖原精确 Artifact 修订、编辑后的当前 Task 内容、类型化 blob 错误及资源读取后原完整
日志/身份复验。不返回正文仍会读取文件；等待/取消不能授予回执、写入或重试。C2-V 保持不读
资源，其既有执行不证明此独立路径。
外部写者阻塞不验证同一读取事务内篡改；首次快照复用由源码守卫约束。

独立的 `scripts/test-prepared-resource-sql.sh` 另选择两条库内用例，检查 Task/Artifact/Review 共用
机制的普通表拒绝及解码顺序，以及单一池连接上的读写事务设置和回滚/drop 后局部超时恢复。
`architectureBoundaries.test.mjs` 检查精确清单与 CI 接线；这两条不包含在上述十二个 runner 总数内，
也不替代各存储及 Session 回归。

截至 2026-10-07 到期时间解码改动，`scripts/test-durable-session-boundary.sh` 精确选择
**17 条来源层 Session 用例**（原 14 条加三条时间用例），覆盖
歧义/临时命名空间、过滤或不兼容关系、写后路径/关系替换、元数据变化、登录两段事务身份以及
退出/过期锁顺序，以及会话验证、登录写后读回和改密守卫中的坏值/有限边界到期时间，不需要
协作注册表。`durableSessionBoundaryCi.test.mjs` 检查其清单；它与上述
212 条资源用例、原 `durable_auth_source_tdd` 的 14 条 SQL 分开计数。入口数量不证明全部已重跑，
实际执行见带日期的项目进度。

`scripts/test-durable-reconciliation.sh` 现精确选择 **17 条用例**：原十二条生命周期检查、
两条 Session 到期用例，以及 2026-10-07 随后增加的三条注册表时间用例。Session 检查只取 SQL
过期布尔值；注册表用例覆盖准确错误阶段、有限审计时间和 Session 授权绑定被拒绝。runner 执行前
核对准确名称；这些是源码选择数量，不是新的通过结果，原 C1-K 历史结果不改写。

2026-10-07 注册表后续新增 **10 条独立 SQL 用例**：身份存储两条、身份审计两条、策略审计三条、
对账三条；对应完整套件库存分别为 **17、18、19、17 条**。`scripts/test-registry-timestamps.sh`
只是这十条的精确专题入口，不能在完整套件之上重复累计；CI 通过维护的全套选择清单收录它们。
范围防护只针对三个存储注册表列，不代表任意时间字段安全或新增墙上时钟排序规则。

例如，在一次性 URL 已配置后运行：

```bash
bash scripts/test-session-task-revisions.sh
```

记录实际执行的每个套件，不只写总数。结束后停止这次创建的准确 PostgreSQL 实例，仅清理核实过的
夹具目录。失败或取消不证明事务回滚，应检查测试断言和保留证据。同样，Artifact 发布或 Task 换版
失败不构成自动删除残留内容的许可。

## 浏览器与传输套件

[独立身份与小组](work-groups.md)用 `bash scripts/test-platform-browser-groups.sh` 在 Linux 启动临时回环宿主。设置 `CYANREX_PLAYWRIGHT_MODULE` 与 `CYANREX_CHROMIUM_PATH`。加 `--with-draft` 还会从离线草稿交付已保存版本。覆盖独立成员资格、委托、试读、撤权、回执和重启，无需应用数据库。基础套件中的 `workGroupAccess.browser.mjs` 还检查键盘切换、取消后焦点、长文预览、消息到达时的草稿选区和六种语言下的窄屏大字布局。

### 插件适配和模型文本交换

使用锁定依赖运行 `npm --prefix frontend run test:editor-languages` 和 `npm --prefix sdk-js test`。
构建生产前端后，`bash scripts/test-frontend-task-browser-ci.sh` 包含 `taskPluginPlatform.browser.mjs`
及 `textJob.browser.mjs`。使用相同的 Chrome 和 Playwright 环境运行
`npm --prefix frontend run test:ai-agents-browser`，核对已启用配置下载和导航取消。

跨内核复测时，先启动受测的本机生产前端，将 `CYANREX_UI_BASE_URL` 指向该页面的源地址。
在已安装对应浏览器的 Playwright 环境中取消设置 `CYANREX_CHROMIUM_PATH`，分别运行
`CYANREX_TASK_TEST_BROWSER=webkit npm --prefix frontend run test:task-client-browser` 和
`CYANREX_TASK_TEST_BROWSER=firefox npm --prefix frontend run test:task-client-browser`。
两者都检查设置页、插件目录和文本交换，覆盖触控和 320 像素窄屏。Firefox 不使用移动视口标志。
替换草稿的第一轮渲染就必须移除旧请求编号和文件选择器。

目录测试模拟桌面、移动、ChromeOS 和未知环境，包括确认中途系统信号变化。编辑器测试覆盖单份正文导出、
畸形与错配结果、读取期间编辑、页面退出、对照原文、数字提醒、取消、放弃后继续编辑要求和确认追加。
SDK 测试使用模拟传输。这些测试不需要服务商密钥，不会产生模型账单。如需独立验证实际推理，
可选[文本模型实测](#文本模型实测)或[手动示例](ai-agent-integration.md#先试本机示例)。
请区分实机、模拟环境和实际服务商。

### Android 触屏和键盘

针对本地生产构建运行 `npm --prefix frontend run test:layout-browser` 和
`npm --prefix frontend run test:safety-browser`。触控用例覆盖登录控件、正文组合输入、
编辑器切换、文件选择与取消。独立的 `platformTaskBody`、`reviewConfirmation` 和
`reviewReceipt` 浏览器用例以合成响应检查任务编辑、审阅邀请和意见输入。
自动化工具滚动页面之前就要检查输入框是否可见。

设备验收使用临时草稿。点“添加文本”，输入两行文字，保持键盘打开，转到横屏继续输入后再转回竖屏。
确认光标始终可见，文字完整。Android 15 WebView 实测横屏可用高度一度只有 121 CSS 像素。
桌面用例以 802 × 121 模拟这个空间，系统输入法、文件选择器和下载落盘位置需要在 Android 上另验。

### Android 文件选择、下载和恢复

在独立测试设备上用 Chrome 打开 `/tasks/new`。使用合成账号和本地样本，将原件放在“文档”中，
记录“下载”目录的初始内容。通过系统文件选择器操作，下载完成后从设备读回文件核对。

1. 长按多选两个 UTF-8 文件，其中一个混用 CRLF、CR 和 LF。取消追加，检查草稿未变，
   再选同一组并确认。下载单项正文，逐字节比对原件。设置标题并下载整份草稿。
2. 在从未处理过相机权限的新浏览器环境中打开该 JSON。点“从文件替换”应直接进入文件选择器。
   选择中文文件名、含韩文和表情的文本。先取消，再重选并确认。下载并比对文件名和内容。
3. 再次下载整份草稿。若出现重名提示，先取消并检查没有新增文件，再确认另存，核对旧文件未变。
   新草稿应保留标题、顺序和各项 ID，只有被替换项的修订号递增。
4. 重启浏览器，从空白草稿打开“下载”中的新副本，重新导出并逐字节比对。若选择器允许误选普通
   文本作为草稿，确认后应提示格式错误，并保留当前草稿。用再次导出的文件核对。

2026-12-13 在两个 Android 15 模拟器上使用 Chrome 124.0.6367.219 和系统文件选择器验证。
原件与下载的单项正文一致，重启前后导出的 JSON 一致。未覆盖实体设备、厂商文件管理器或云盘。

### 可选的独立宿主 Session 网页

原生宿主尾部的 `--session-ui` 参数在 `/platform/` 提供十三个固定资源，含原八个、`body-contract.js`
及四个生成的 `task-save` 镜像，默认关闭。只开 UI 时，六种语言私人 Task 页读取正文并确认手动 Draft
标题／显示标签保存，不改引用／顺序／字节／条数。同时开启发布／UI 开关才启用下述固定槽正文流程。
不接创建、Run 写入、正常 Next 本地草稿／SDK、认证 API／权限或教学认证回退。以下显式测试均需绝对路径
`CYANREX_PLAYWRIGHT_MODULE` 与 `CYANREX_CHROMIUM_PATH`：

默认 `scripts/tests/platformSessionRequest.test.mjs` 检查实际挂载传输的规范路径／正文准入、
固定响应预算、原生流、失权／交出请求钩子、取消／迟到回复与资源释放。它使用本地 fetch 替身，
加上 Task 绑定规范及十项生命周期测试，32 项原生 Node22 传输测试已通过。clone 必须在原字节／
帧预算内完整 EOF 且通过 fatal UTF-8，才能开始原 Response 的原生 `arrayBuffer()`，再核长度和
每个字节。失败并行取消两个 tee 分支，保留中止／迟到守卫，不回退、不补 HTTP。会同时保留多份
有界字节／字符串副本，不是一份 buffer 或进程级配额。原生 tee source 在真实关闭后仍可内部
locked；断言现核 EOF／error／cancel 一次及无继续 pull、双取消都 settle、owned guard 已释放，
clone 前拒绝仍检查 body 未锁。fetch 替身不证明真实认证或 COMMIT。

`scripts/tests/platformRequestCdp.browser.mjs` 新增八项真实 Chrome：挂载实际帮助层、合成真实 HTTP，
不伪造响应。已复现同类 `ERR_ABORTED`，修正后必须 helper 字节准确且原请求 CDP 完整结束，不补
GET 或忽略 loadingFailed；八项全部通过，原 55 项 Chrome、真实显示信息链及三条明文正文／前缀链
也通过。这修复本机确凿复现的生命周期故障，不证明旧远端故障唯一根因；探针已纳入原 CI bootstrap。

```bash
bash scripts/test-platform-session-ui-browser.sh
bash scripts/test-platform-task-reader-browser.sh
bash scripts/test-platform-task-metadata-browser.sh
bash scripts/test-platform-task-create-browser.sh
bash scripts/test-platform-task-body-browser.sh
bash scripts/test-platform-task-first-body-browser.sh
bash scripts/test-platform-task-append-body-browser.sh
bash scripts/test-platform-task-reference-removal-browser.sh
# 另需显式一次性 PostgreSQL URL、OpenSSL 和 certutil：
bash scripts/test-platform-browser-session.sh
# 只读 Task 路径使用真实明文宿主，不证明 TLS 浏览器验收：
bash scripts/test-platform-browser-tasks.sh
bash scripts/test-platform-browser-task-metadata.sh
bash scripts/test-platform-browser-task-create.sh
bash scripts/test-platform-browser-task-body.sh
bash scripts/test-platform-browser-task-first-body.sh
bash scripts/test-platform-browser-task-append-body.sh
bash scripts/test-platform-browser-task-reference-removal.sh
```

Session UI runner 使用真实 Chrome、生产资源与 CSP，但 **Session API 为 mock**，检查确认锁、
有界响应、未知结果不重放写入、六种语言和 360px 触控布局。恢复事件由合成的 persisted
`pagehide/pageshow` 触发，不代表真实 BFCache 导航验收；空帧及迟到响应用例明确使用 fetch 替身。

空创建 runner 精确选择 14 条 mock Chrome 用例：默认取消、准确一次集合 POST、严格空 Draft 回执、
本地丢弃后仍保留已知 workspace／owner、终态未知结果、拒绝／生命周期隔离和六种语言 360px 布局。
这些不证明 SQL 权限或真实 BFCache。独立真实明文 SQL／浏览器选择使用自然密码／TOTP／Cookie，
核取消零写入、准确 owner／Task head／outbox 且 Artifact 不变、显式新 GET 后才编辑、Session
撤销后拒绝创建；不证明 TLS、新 payload 槽位、重放／恢复或部署验收。
首份文本 mock runner 独立选择 12 条 Chrome 用例：仅已显式读取的空手动 Draft 可在双开关下
添加恰好一项本地文本。取消零写，空正文也须 POST 201 后独立 PUT 200；覆盖原基线／原标题、
准确提交字节、未知前缀不重放、拒绝／生命周期隔离、非空兼容及六种语言 360px 控件，不证明 SQL 权限。
独立 `platform_browser_task_first_body_tdd` runner 精确选择两条明文 SQL／浏览器用例：首项保存成功，
及 PUT 前 Session 撤销。两者通过真实 SQL 锁队列观察已确认 Artifact、仍为空且修订 1 的 Task，
以及不同 backend 的实际 PUT 等待 Session 行；放行有效 Session 才能 PUT 200，撤销则为 401，
Artifact 保留而 Task／outbox 不变。复用旧正文角色、自然 Cookie 登录与独立行／文件预言，
不增加权限、不代表 TLS／局域网／BFCache 验收。

追加 mock runner 独立覆盖非空读取基线的一份新尾文本：旧前缀不变才准入、旧项只读、31→32／
32 拒绝、取消及仅一次新发布后独立换版。`taskBoundTextAppend.test.mjs` 进入正常前端内容保存
门禁，`platformTaskBodyAppendContract.test.mjs` 进入公共检查；这些给定值契约不提供授权。
独立 `platform_browser_task_append_body_tdd` runner 精确选择成功及 PUT 等待时 Session 撤销，
使用原 SQL 队列、旧 Artifact 行／文件／pins 不变与准确的新 Artifact／Task 独立结果预言。
不增加权限或重试，也不代表 TLS、真实 BFCache、正常应用接入或部署验收。

独立引用移除 mock runner 覆盖显式读取的干净手动 Draft、默认取消的预览、按原位置区分重名、
首／中／末／唯一项移除、剩余 CRLF／pins 不变、单次 PUT 且无 POST／DELETE／自动 GET、严格
回执及再次编辑前须显式新读。还核对 dirty／pending／终态拒绝、拒绝响应头隔离、受控迟到响应、
合成页面生命周期及六种语言 360px；这些是 mock API 观察，不证明 SQL 授权或真实 BFCache。
`platformTaskReferenceRemovalContract.test.mjs` 独立核对窄范围给定值描述符／回执，不放宽原
元数据保存的同引用契约。真实 `platform_browser_task_reference_removal_tdd` runner 精确选择
两条明文 SQL／浏览器用例：中间／唯一引用成功移除，以及 PUT 前 Session 撤销拒绝。使用自然登录／
Cookie、原 metadata-only 宿主权限和独立 Task／outbox、Artifact 行／文件身份／字节／摘要预言，
不等于 TLS、已部署局域网或丢失 COMMIT 确认验收。

Session SQL runner 精确选择两条 ignored 用例：真实明文／原生 TLS 浏览器登录、Cookie 回读、取消与
确认退出，独立核对 Session／OTP／账号以及 Task／Artifact 资源不变。明文用例另注入真实的
退出删除权限失败，检查 Cookie／Session 保留；手动检查状态后仍须再次显式确认退出。

Task-reader 夹具列举 12 条真实 Chrome、**mock API** 用例：显式每页 20 项、惰性纯文本／空
payload／未知语言、有序引用与摘要、畸形／超限响应、撤权形状错误、Session 变化、合成页面
生命周期及迟到代次拒绝。这些 UI 断言不证明 SQL 权限。公共套件中的
`platformTaskReaderContract.test.mjs` 另有 20 条纯 Node 用例，核解析前重复／转义键、深度／token、
安全数值、准确作用域／修订／清单／内容、UTF-8 上限和本地 SHA-256。读取限制为索引报文
128 KiB、内容报文 50 MiB、16,384 帧及解码后 32 × 256 KiB；十秒等待不抢占同步解析或服务端
工作。Task 401／403、Session 检查、确认退出开始派发及 pagehide 必须清旧数据，迟到响应不能恢复。

Task SQL／浏览器 runner 精确选择一条 ignored 明文宿主用例，经真实当前权限验证私人分页／
重开与撤权，同时核 Task／Artifact 无写入。库存不等于选择已通过，也不证明 TLS 浏览器、
局域网、编辑或保存验收。

Unreleased 显示信息夹具列举 12 条 mock API 浏览器用例：默认取消的预览确认、单次 PUT、严格
HTTP 200 回执、空 Draft／非 Draft 边界、本地校验、dirty／未知导航守卫、冲突不重放、畸形／
超限／丢失响应，以及失权／pagehide 隔离且不跨 Session 恢复。预览／私人 DOM 清空，受控迟到
ACK 不能恢复尝试。`platformTaskMetadataContract.test.mjs` 另列举 20 条纯 Node 用例，核仅改
显示信息的描述和严格三键回执：安全修订加一、同 Task／owner／创建时间、不改有序引用，
不重新 hash 或宣称来源证明。请求／回执为 64 KiB／128 KiB，回执最多 4,096 帧，浏览器等待
十秒，不是解析／服务端硬期限。元数据保存后正文仍是先前未变副本，不证明新鲜读取。

Unreleased `scripts/tests/platformTaskBody.browser.mjs` 另列举 13 条真实 Chrome、**mock API** 用例。
只有正文变化才按原槽顺序逐项发布全部既有槽，每次使用同一完整原基线；严格 HTTP 201 回执匹配
原 Task 标题后，最后才以原修订 PUT，并由严格 HTTP 200 Task 回执确认。仅元数据修改仍只有
一次 PUT／零 POST；能力关闭时保持仅元数据编辑。覆盖默认取消的预览、固定顺序／CRLF、独立
确认前缀、冲突／未知不重放、POST／最终 PUT 超时及迟到成功封闭、401／403 响应头隔离、
pagehide／迟到响应、六种语言和 360px 布局。
mock 结果不证明 SQL 权限或真实部分前缀／迟到确认。成功视图组合确认元数据与冻结的已提交文本，
不是新鲜正文读取。

独立 `test-platform-browser-task-body.sh` 列举并必须执行 `platform_browser_task_body_tdd` 四条准确
ignored 选择；不会把被阻挡的 TLS 选择替换为明文：

- `behavior::postgres_platform_browser_task_body_plain_confirmed_replace_conflict_and_revocation`
- `behavior::postgres_platform_browser_task_body_tls_confirmed_replace_conflict_and_revocation`
- `partial::postgres_platform_browser_task_body_partial_prefix_second_lock_timeout_retains_confirmed_artifact`
- `partial::postgres_platform_browser_task_body_partial_prefix_second_session_revoked_retains_confirmed_artifact`

**2026-11-13** 明文选择已分别在 Node 24.21 和 22.23.3、Google Chrome 156.0.8078.73、
Playwright 1.57.0、一次性 PG 16.15 通过。自然密码／OTP 登录和 Cookie 回读后，两次按序 POST
使用相同完整原基线／原标题并核严格 201，随后独立原修订 PUT／严格 200。另行 SQL 核验 Artifact
head、revision／outbox，以及私有单链接 `0400` 文件字节／摘要和 Task head／修订／outbox。
竞争修订与撤销 Session 均在首 POST 拒绝，不产生新 Artifact／Task 写入或 PUT；不代表真实迟到
确认／BFCache、TLS 正文或部署验收。原明文 Session 与显示信息 SQL／浏览器回归也已通过；
这是限定范围的运行，不是完整门禁。

新增部分前缀选择使用自然登录、真实原生明文宿主及独占 owner 行锁连接，准确观察数据库／角色／
application／PID／语句／blocker。首 Artifact 确认后，第二请求才等待；一条保留 Task 锁直到
原产品锁期限返回 503，另一条在第二请求等待时撤销准确已签发 Session。两条均已通过。
断言要求首 head／revision／outbox 与单链接 `0400` 文件／摘要准确保留、第二目标
零行／零字节、Task／outbox 不变、仅两次 POST／无 PUT／重试，以及终止草稿或私人隔离状态。
401 夹具最初在通知 parent 撤销前，等待 Playwright 依赖 response 的 `allHeaders()` 而阻塞；
现将 provisional 请求／正文通知置于等待前，终态全部响应头检查仍必须通过。修复的是夹具协调，
不是产品授权。不靠 DDL／trigger、伪造响应、更改期限或 kill backend 协调；不证明浏览器超时、丢失 ACK、
真实导航／BFCache 或自动恢复。

被动 CDP 观察器通过 `expectMany` 在动作前一次预登记有界队列，以独立 requestId 绑定同 URL
请求，不必等前一正文读取完成。完成批次 guard 与 `check()` 拒绝多余请求，批次失败会拒绝所有
仍待观察的工作。现在每个已绑定请求从自身 `requestWillBeSent` 起独立计时；下一未发送步骤只在
前项全部确认后才开始独立发送等待，整批另有 `(2 × count + 1) × timeoutMs` 保守上界。
已完成 guard 不保留 timer，旧单项 `expect` 仍从 arm 起计时。虚拟时钟 Red 复现两次各 75ms 请求
错误共享 120ms；原 140 加 12 项期限测试（**152**）及六项 Chrome 合成用例在 Node 24.21／22.23.3
均通过。这是确凿观察器缺陷，但不能认定为旧远端故障唯一根因。缺失证据不能用额外 fetch、
重放、回退或第二次正文读取补齐；固定安全错误不记录
requestId、URL、头、私有正文或原始协议错误内容。

`platformTaskBodyContract.test.mjs` 有 20 条纯测试，覆盖固定槽、32 × 256 KiB 和完整 8 MiB 草稿
预算、摘要前快照、换行保留、严格原始回执及计划器守卫。回执字符串必须先通过既有 128 KiB
词法 decoder 才做语义确认；重复／转义键、不安全／非规范数值、超过 16 层深度或超量 token
均在 JSON.parse 前失败。`platformTaskBodyRequest.test.mjs` 独立覆盖固定 Task 绑定 POST 传输规范。
`scripts/generate-platform-task-save-assets.mjs` 使用 Node 内置类型剥离处理固定四份 TypeScript 源；
`--check` 与六项 `platformTaskSaveAssets.test.mjs` 测试拒绝镜像／导入图漂移。Node 24.21 已验证
生成、检查及运行，22.22 仅验证输出 ESM 运行；经官方 SHA-256 核验的 Node 22.23.3 已通过生成器
`--check` 与全部六项测试，输出字节与 24.21 一致。修改 TypeScript 源后重新生成，再运行不改写文件的检查：

```bash
node scripts/generate-platform-task-save-assets.mjs
node scripts/generate-platform-task-save-assets.mjs --check
```

显示信息 SQL／浏览器 runner 精确选择一条 ignored 明文宿主用例，核确认元数据、竞争修订冲突
和撤权，并比较保留 Artifact 文件及不变的引用／顺序／条数。它与 mock UI、原文保存和 TLS
浏览器验收分开，库存不构成通过结果；UI 不增加数据库权限或 HTTP API。

TLS 浏览器验收需 Chrome 146+，且 **不能已有旧 `~/.pki/nssdb`**：Chromium 会优先使用该库，
而非夹具的私有 XDG NSS 目录。遇到此环境必须拒绝，不得删除或修改用户信任库、覆盖 HOME，
或跳过证书校验。合适的一次性工作机先验证不信任测试 CA，再只将该 CA 导入自己临时 NSS 库，
重新启动浏览器并正常校验证书。本机旧 NSS 仍在正文 SQL 建立前正确拒绝原账号；下面独立容器
通过结果不改变宿主信任。CI 通过 `scripts/test-platform-browser-ci.sh`
安装临时固定版本工具后必须执行四个 mock、四个 SQL／浏览器 runner、六项 CDP 和八项挂载传输 Chrome 用例；
接入不等于远端 CI 已通过。默认 Rust／源码检查、mock UI、真实 SQL／浏览器和真实
TLS 结果须在[项目进度](project-status.md)中分开记录。
[先前远端 CI](https://github.com/Team-silvortex/cyanrex-lab/actions/runs/40689737062)及最终 gate 已绿，
仅覆盖 `f0b5048`，不覆盖之后这些未提交改动。

### 隔离浏览器 TLS 工作机

宿主账号旧 NSS 阻挡原选择时，可显式使用 `scripts/test-platform-browser-container.sh`，输入
从 `docker/platform-browser-tests.Dockerfile` 预先构建的本地镜像、既有 Node22／Chrome／Playwright
工具及已编译测试。该脚本不构建／拉取镜像，也不修复宿主信任；真实镜像账号使用原默认 HOME，
不挂载宿主 HOME／NSS、不覆盖系统库。容器禁外部网络、根只读、capability 全空、禁止提权，
源码／工具只读挂载，临时目录和 SQL 使用有界私有 tmpfs。
默认 preflight 仅核账号／旧 NSS 缺失、运行时版本／ABI、准确选择和实际浏览器启动，不建立 SQL
也不构成 TLS 通过。提供已存在的绝对路径：

```bash
bash scripts/test-platform-browser-container.sh \
  --image cyanrex-platform-browser-tests:local \
  --node-dir /absolute/node-v22.23.3-linux-x64 \
  --chrome-dir /absolute/google-chrome \
  --playwright-dir /absolute/node_modules/playwright \
  --session-test /absolute/repo/engine/target/debug/deps/platform_browser_session_tdd-HASH \
  --body-test /absolute/repo/engine/target/debug/deps/platform_browser_task_body_tdd-HASH
```

只有明确追加 `--run-tls` 才初始化一次性容器 PostgreSQL 并执行两条原 TLS 选择：先拒绝不可信
CA，再只接受私有测试 CA，正常校验证书和 Secure Cookie。收尾须核对仅初始数据库／管理角色、
无其他客户端并确认 PostgreSQL 已停止。修正有界 Fetch 生命周期后，2026-11-13 最终容器命令
退出零：原 Session TLS **3.47s**、正文 TLS **5.22s** 均通过严格 CA／Secure Cookie／当前权限／
SQL／文件核验。收尾仅初始数据库／一个管理员／零其他 `client backend`，五个 PostgreSQL 自身
后台不算客户端；fast-stop 确认数据库停止，容器已移除，镜像／工具保留。原账号旧 NSS 拒绝不变。
修正前正文／显示信息的 `reply-task-event-loading-aborted-response` 确有本机复现，旧远端 CI
故障唯一根因仍未证实；不重试掩盖、不回退或放宽断言。此本地结果不覆盖未推送代码的远端验证；
该入口只隔离测试运行时，不宣称部署验收或共享内核安全隔离。

### 2026-10-26 本地显示信息保存验证

未提交的 0.6.3 工作树通过 `quality-gate.sh --backend-only`：636 项公共检查、1451 项默认
Rust 测试通过，1030 项忽略，无警告。三个 mock API Chrome 套件各通过 12 项；另行通过
13 条精确一次性 SQL 选择：新增显示信息浏览器用例、原明文 Session 和只读 Task 浏览器各一条，
以及十条 Task 换版用例。独立存储核对确认仅推进一次修订／事件、Artifact 文件不变，旧修订
不能覆盖新版本，撤销后的 Session 不能写入。显示信息契约 20 项已含在公共数量中；另一个仍未
挂载的内容保存帮助层通过 36 项单测，不代表浏览器原文保存验收。保持拒绝正文未结束的响应头
用例在修复清屏前实际失败、修复后通过；合成生命周期和受控迟到 fetch 仍保留各自限制。
已检查桌面／360px 截图；浏览器 TLS 仍受上述环境限制，CI 接入不是远端通过结果。
仅 socket 的 PostgreSQL 18 夹具已停止，56 MiB 生成数据已删除，日志及截图留在仓库外。
本切片未改版本、提交或推送。

依赖 Next 页面的套件使用**生产前端构建**，构建时令 `NEXT_PUBLIC_ENGINE_URL` 指向纯夹具地址；测试时设置匹配的
`CYANREX_UI_ENGINE_URL` 和临时前端的 `CYANREX_UI_BASE_URL`。默认无法找到运行时或浏览器时，
再指定 `CYANREX_PLAYWRIGHT_MODULE`、`CYANREX_CHROMIUM_PATH`。执行前阅读该套件 helper：这些
变量和夹具不意味着连接真实后端。部分 WebSocket 夹具会干扰开发 HMR，因此应使用生产模式。

本地 payload/编辑器边界可执行：

```bash
npm --prefix frontend run test:task-payload-browser
npm --prefix frontend run test:multi-language-editor-browser
npm --prefix frontend run test:editor-intelligence-browser
```

`node --test scripts/tests/leseRuntime.test.mjs` 离线核对 Lese 源码修订、包锁、摘要和 Wasm 接口。
用 `npm --prefix frontend run test:lese-task-browser` 可单独运行 Lese 验收，需要支持 Wasm JSPI 的浏览器。
`leseBody.browser.mjs` 用合成文档核对六种语言、桌面和触屏、人工接手、恢复和迟到的回执。
模型回复来自离线文件夹具。默认回归不读取模型密钥。
测试在六种语言下展开引导，确认授权前不加载模块，并验证摘要不符或缺失 JSPI 时拒绝编辑。
还会用含特殊字符的标题核对 256 字节边界，对照页面与下载的草稿 JSON，在实际 Wasm Effect
交付前切换路由。返回页面并重新授权后释放旧调用，先检查新草稿，再提交新任务。
从工作台进入时，还会验证助手默认只显示计划。测试让编译或单步响应延后再收起面板，检查旧操作不会恢复授权。
接手时分别让 Monaco 正常加载和延迟加载，确认首次输入写入当前文本项，已经移到标题的光标不会被抢走。
测试也会在添加文本项前后分别接手。添加前确认光标回到标题，旧正文保持原样。添加后在触屏上直接输入，
等先前的应答返回，再下载草稿核对条目编号和手写正文。

[整理清单](local-files.md#用-lese-整理清单)与[审阅文本](editor.md#用-lese-审阅文本)共用以下离线检查。
先完成生产前端构建，浏览器套件使用上面的 Wasm JSPI 环境和本地测试地址。

```bash
cd frontend
node --experimental-strip-types --test tests/{fileOrganization,documentReview,reviewNotes,reviewNotesCopy,localLeseCopy,localLeseAgent}.test.mjs
node --test --test-concurrency=1 tests/leseFiles.browser.mjs tests/leseDocument.browser.mjs tests/leseNotes.browser.mjs
```

- `leseFiles` 用断网书签和单文件版核对类型、名称、大小、同名原件、勾选范围、恢复顺序、接手时机。
  单独保存清单再重开，顺序保留，临时回执和恢复机会不保留。预览检查还覆盖 512 KiB 边界、六语窄屏和跨页定位。
- `leseDocument` 使用合成纪要，核对触屏与 Monaco 的选区、手改后回读的换行符、条目切换、过期结果和不支持 JSPI 时的提示。
- `leseNotes` 跨页和查找词摘录，返回同一处原文，核对同一行的不同摘录、重写说明、停止与迟到回执。
  下载文件应与预览逐字节一致，另一份草稿确认导入后只新增一项。模拟发起下载失败，仍能读到预览。
  三组都只核对本地动作。触屏使用浏览器模拟，未覆盖实体手机或正式审阅提交。

单独核对[资料汇编](editor.md#用-lese-汇编资料)时，在仓库根目录运行以下离线回归。
浏览器套件沿用上面的本机页面和 Wasm JSPI 环境，资料使用合成文档。

```bash
node --experimental-strip-types --test frontend/tests/documentAssembly.test.mjs frontend/tests/reviewedDraft.test.mjs
npm --prefix frontend run test:lese-task-browser
```

- `documentAssembly.test.mjs` 核对勾选顺序、重名标记、纯文件名目录、单项及整稿大小限制，
  并检查原件原位保留且末尾只新增一项。`reviewedDraft.test.mjs` 核对一次确认、两处回读和失败后不自动重试。
- `leseAssembly.browser.mjs` 从工作区草稿进入，核对键盘排序、取消预览、六语窄屏和同名目录。
  检查目录预览与新条目都不含正文。打开合稿手写修改，下载并重开草稿，独立核对原件和新稿。
- `leseAssemblyHandback.browser.mjs` 分别在写入前和写入后接手。写入前应无新增项。
  写入后若未能核对，应保留一项并提示检查。迟到的回复不能抹掉手写修改，也不能补报核对成功。
  页面核对和下载复查都不证明服务端保存。

[本机草稿](editor.md#本机草稿)由 `frontend/tests/localDraft.test.mjs` 和 `personalEntry.test.mjs` 核对协调器、存储回执和离线地址范围。
下列浏览器套件还会运行 `personalEntry.browser.mjs`、`localDraftPreview.browser.mjs` 和 `localDraftStore.browser.mjs`。
它们在临时 Chrome 配置中分别验证正式网页、独立文件和存储。网页场景包含切换模拟工作区账号、关闭回环文件服务、
暂停候选版确认并在断网时重启浏览器。模拟账号只验证页面隔离。浏览器退出测试无法证明系统掉电后的磁盘持久性。

`npm --prefix frontend run test:documents` 覆盖语言回退、取消读取和 Markdown 解析。
前端 CI 在生产构建后通过 `bash scripts/test-frontend-task-browser-ci.sh` 执行完整 Task payload
和文档浏览器套件。只检查阅读体验时，可针对本机生产构建运行 `npm --prefix frontend run test:documents-browser`，
核对章节定位、窄屏焦点与跨文档切换。包装器要求已有支持 JSPI 的 Chrome，在独占临时目录固定安装官方 Playwright 1.62.1，
只启动并清理自己的回环 Next 服务，不重试测试，也不改变账号信任。本地可显式提供
`CYANREX_PLAYWRIGHT_MODULE`（版本 1.62.1）与 `CYANREX_CHROMIUM_PATH` 复用工具。
前端脚本查找 Chrome 限时 3 秒，单次 `--version` 检查含冷启动共限时 10 秒。进程退出后，
两个输出流须在 3 秒内关闭，且不能超过原定截止时间。无论成功、失败或取消，脚本只清理自己的进程组。
`chrome-version-pipe-timeout` 表示截止时进程已退出、输出流仍未关闭。旧版的
`chrome-version-timeout` 无法区分这种情况和启动缓慢。`frontendTaskBrowserCi.test.mjs` 验证慢启动，
`chromeProbeChild.test.mjs` 验证子进程占用管道、输出限长及进程清理。

项目版本检查器在 GNU awk 与 mawk 下仍须保持标准错误输出为空。保留警告和严格的版本匹配检查。
Lese 用例还会悬挂真实 Effect，分别撤销授权、进行同代人工修改和整稿替换，确认旧操作不能改写当前草稿。
这些夹具不代表服务端保存或认证验收。

payload helper 使用真实页面和 Monaco，仅允许模拟的身份/未读读取，拒绝 payload 网络写入及
WebSocket。这证明本地行为边界，不是服务端保存测试。其它浏览器套件会模拟认证、课堂、学习、事件、
设置、Runner 管理和安全交互的 Engine 路由；它们不证明尚未挂载的正常应用／SDK Task 保存，
上方独立平台宿主的 SQL／TLS 验收属于另一条路径。

### 0.5.3 的生成 Monaco 清理器夹具

DOMPurify 后续改动为默认 `test:tooling` 增加资源生成边界单测，并将公共离线依赖守卫扩展到
DOMPurify 3.4.16 下限，与 sharp、source-map-js 一并检查。单测核对受支持版本、原始 chunk 摘要
和语法结构、官方 ESM 的隔离包装、第三方代码块以外字节不变、确定性新 chunk URL 及引用改写。
不支持的输入必须直接失败，测试不授权修改 `node_modules` 或悄悄升级 Monaco；联网生产 npm
审计仍独立执行，沿用原阈值。
工具单测另注入准备及补丁写入失败，检查 `public` 之外的私有暂存和发布前原资源保留；不声称
最终发布具备原子性。
公共 Docker 输入守卫另要求从依赖阶段取得生成资源，并从构建上下文排除宿主机 Monaco 资源目录；
此源码检查不是实际 Docker 镜像构建。

仓库只保存 Monaco 的 SHA-256 清单。安装时先在私有目录生成并完整校验，再替换公开资源。
开发、构建和启动前会核验已有内容，缺失或变更时用已安装的依赖恢复。`check:monaco` 只读。
有意升级依赖时可运行 `node frontend/scripts/sync-monaco-assets.mjs --print-manifest`
查看候选清单，不会发布文件。审阅差异后再更新 `frontend/scripts/monaco-assets.sha256`。

安装依赖与锁文件一致且 Playwright/Chromium 可用时，从仓库根目录先生成本地资源，再显式选择
浏览器夹具：

```bash
node frontend/scripts/sync-monaco-assets.mjs
npm --prefix frontend run check:monaco
npm --prefix frontend run test:dompurify-browser
```

原 0.5.3 夹具包含十项用例，其中九项通过测试插桩取得实际生成 AMD chunk 中 Monaco 使用的同一
DOMPurify 实例，不只检查根 npm 包。覆盖修复版本、安全格式保留及可执行标记移除、元素处理前后和属性处理后
的移除钩子（含保留的自定义元素）、rawtext 根节点拒绝、健康根节点身份，以及真实 Monaco hover
渲染。测试插桩不写入生成的生产资源。

第十项加载未修改的 AMD loader 与编辑器入口、新摘要 chunk 和语言注册图。发往合成来源
`monaco-fixture.invalid` 的请求全部被拦截，只由本地生成文件提供响应；拒绝意外的来源或路径。
前九项拒绝所有网络请求；全部用例均不产生外网访问、不启动 Next 或 Engine。可使用上方相同的
Playwright/Chromium 路径配置，但不要求生产前端构建或 Engine URL。这是组件/浏览器回归，
不是应用可利用性、已部署清理器版本或端到端验收的证明。浏览器执行为 opt-in；默认前端门禁运行
纯工具单测，不包含这十项浏览器用例。用例库存不等于通过结果，分日期执行结果仍见
[项目进度](project-status.md)。

### Unreleased 净化器回归后续验证

当前契约要求 DOMPurify 3.5.0。相同的 `test:dompurify-browser` 入口保留原用例，并增加不同 DOM
输出模式下 attached shadow root 的模板重组、钩子移除父节点或尚未遍历的兄弟节点、XHTML SMIL
目标属性。安全文本／动画对照和 shadow root 存在性断言防止空结果误通过。这些测试使用实际生成的
Monaco 实例，阻止外网请求，不求值模板表达式，也不验证 Next.js 漏洞。须先按上文重新生成匹配资源；
用例仍需显式执行，不代表已部署环境验收。

3.5.0 的后续验证还以两项无执行能力的数学标记用例，在反复 HTML 解析后检查嵌套表单和孤立闭合
标签重组。不启用 `SAFE_FOR_TEMPLATES` 的对照必须重组标记，启用后的净化器须移除标记并保留
安全格式。不加载模板引擎、不执行输入表达式；验证对象是重新生成的 Monaco 副本。

真实传输另行验证。ignored 的 `runner_agent_client_tdd` 用例启动回环 HTTP 服务并使用支持 BPF
目标的 Linux Clang，只编译、不挂载程序。事件流压力夹具检查真实节奏发送、过载和阻塞连接。
两者都不证明真实局域网浏览器/教师/学生流程、TLS 部署或 VM 隔离。

### 显式隔离联合节点发现

0.7.0 收录的 [F2a 本机身份](federation-node-identity.md)新增默认 `federation_identity_tdd`、
`federation_identity_cli_args_tdd`、`federation_identity_cli_tdd` 及私有格式／向量／故障单测。
只使用临时本机文件和真实子进程，不验证网络／SQL／握手权限；CLI 成功用例要求正常非 root
进程环境，所有者重映射必须拒绝，不能放宽安全检查。

0.8.0 的 F2b 增加 `federation_node_proof_tdd`、时间及输入单测，以及禁止重复使用已消费状态的编译失败测试。
两个临时节点和独立编码的对端覆盖签名方向、协议及指纹不符、旧回复和本机密钥变化。
在 Linux 运行 `cargo test --locked --manifest-path engine/Cargo.toml --test federation_node_proof_tdd`。
同一套测试用 OpenSSL 临时证书和真实的内存 rustls 握手覆盖 F2c。检查分片、合并、关闭、角色及连接错配，
并拒绝恢复会话、TLS 1.2 和不匹配的 ALPN。F2d 覆盖独立编码的对端批准签名、跨轮重放、将本端签名
反射回本端及本机密钥变化。另有单测检查从本端证明完成起算的 120 秒期限。
F2e 的 `federation_node_proof_tdd` 和单测用临时目录验证配对记录重开、本机和对端换钥、重新批准与
离线撤销，检查退役及撤销的指纹不能复用。这些测试不涉及局域网对端、数据库或桌面面板。

F2f 将 `federation_pair_cli_tdd` 加入 Linux 默认 Cargo 测试。它用临时 TLS 证书让两个
`cyanrex-pair` 进程在 `127.0.0.1` 上完成批准，分别检查两端保存的记录，并验证单端保存成功后的补存。可单独运行
`cargo test --locked --manifest-path engine/Cargo.toml --test federation_pair_cli_tdd`。
回环测试不覆盖物理局域网互通或桌面集成。

F1b 首次收录于 0.6.6，F1c–F1i 收录于 0.6.7，F1j–F1o 收录于 **0.6.8**；下文旧标签保留
实施阶段和分日期证据，不表示仍待源码收录或已经部署验收。

Linux IPv4 适配器包含默认运行的 `federation_mdns_*_tdd` 用例。基础隔离套件通过真实 UDP
验证七项 F1b 和三项 F1q 行为。请使用下方带隔离检查的脚本运行。

```bash
./scripts/test-federation-mdns-netns.sh
```

需要已缓存的锁定 Cargo 依赖、Node、Python 3、Linux user／network namespace，以及
`unshare`、`nsenter`、`ip` 和 `setpriv`。runner 创建两个匿名网络命名空间和两条一次性虚拟链路，
均无宿主网络连接或默认路由。Python 标准库对端仅是测试夹具，不新增应用运行时依赖。
九条普通用例在零 capability 下运行。仅地址移除用例在临时命名空间内保留 `net_admin`。
不支持 namespace 属于前置失败，不能回退宿主网络。

覆盖准确查询与完整 DNS／TXT → F0 → 缓存链路、TTL／端口／目的地／尺寸拒绝、另一接口流量、
同来源 goodbye、取消、描述符释放及地址移除。结束时停止自有对端进程，销毁 namespace 并移除
其虚拟链路／路由；私有构建证据保留于输出的 `/tmp/cyanrex-mdns-netns-*` 目录。
不使用应用数据库、真实局域网对端、凭据或生产 payload。这不是通用 mDNS 互通、物理局域网部署、
配对或穿透验收；配置边界见[联合节点发现](federation-discovery.md)。

未发布 F1c 的纯参数／输出及无网络命令测试为 `federation_discovery_cli_{args,output}_tdd` 和
`federation_discovery_cli_tdd`。真实 CLI 目标默认显式忽略，须使用
`scripts/test-federation-mdns-netns.sh --with-cli` 在上述隔离拓扑中一并选择。
该模式额外要求已有 `getsubids`、`newuidmap`、`newgidmap` 对一个 subordinate UID／GID 的授权；
不创建账户或修改宿主映射。在子进程命名空间内清组，再使用嵌套非零身份，保留产品进程门禁。
前置条件不足即失败，不跳过正向对照，也不回退宿主网络。

未发布 F1d `federation_mdns_announcement_tdd` 属于默认纯测试：独立 DNS 字段、名称／端点／时间／
大小边界、goodbye 原数据不变及解析／缓存组合；私有 writer 单元另测包硬上限。
这不新增 UDP、互通或真实发布验收。

未发布 F1e `federation_mdns_probe_tdd` 新增纯 probe 字节／时间及逐包声明测试，覆盖不完整 DNS-SD 链、
question／known-answer／Authority 区分、压缩名称、畸形尾部与准确 framing 上限。
私有 decoder 测试保留原 class 位与 section；不验收调度、真实 QU 单播接收、胜负／退避或名称可用性。

未发布 F1f 新增准确目的地／来源私有单元和十条默认忽略的
`federation_mdns_unicast_network_tdd`。显式使用
`scripts/test-federation-mdns-netns.sh --with-unicast`，可组合 `--with-cli`。九条新普通用例
要求全部 capability 集合为零及 no-new-privileges；独立新地址删除仅保留命名空间内 `net_admin`。
新删除成功后，自有父 namespace 仅恢复夹具地址，再执行未改动的原删除用例。不加新标志时，
原零参数／`--with-cli` 选择仍为七／十三条。覆盖准确本机单播 → F1e 保守观察、两打开顺序的组播
隔离、两个本机接口、TTL／端口／外部来源／空包／大小拒绝及正向对照、所有 reuse 组合下的相同
本机／通配／双栈占用与反向冲突、Drop／失败打开 FD 释放、有界静默和 UDP 发送／TCP 打开计数不变。
这不是产品 probe 发送、物理局域网／系统 daemon 互通、整流程额度或名称可用证明。

未发布 F1g 新增默认纯时序／租约／预算／分类／MTU／poll 失败测试，以及独立默认忽略的
`federation_mdns_probing_network_tdd`。只能通过
`scripts/test-federation-mdns-netns.sh --with-probe` 选择，可组合原两个开关。十三条新零
capability 用例捕获准确源端口、TTL 和完整 probe 布局，验证三次间隔发送／最终收听、发 1／2／3
次后的匹配单播防御、组播防御／竞争、无关响应、端口冲突、取消、过期声明及 TXT 合法但超过
指定 MTU 的报文。每例检查精确 UDP 发送差额、TCP 不增、描述符／监听清理及无后续公告。
真实接收时间使用保守的 240 ms 下界容差；纯单元硬验准确 250 ms 和亚毫秒边界。对端至多捕获
四包／2.2 秒，至多一次固定目标回复。这是受限隔离探测，不是物理局域网、完整 mDNS 互通、
进程级重试／冷却、公告生命周期、认证或名称归属验收。

未发布 F1h 新增纯有限 gate／固定生命周期单测、纯控制器准入及私有 guard 顺序回归。
`federation_mdns_controller_network_tdd` 默认全部忽略；只有 `--with-controller` 选择八条新隔离
用例，可组合原三个开关；不带新开关的原选择保持不变。七条普通用例要求五组 capability 全零，
覆盖纯构造／Drop、无效来源／timeout、预取消、过期声明、socket 失败、冷却取消，以及冲突 →
提前冷却 → 显式静默重试。核验准确计数／FD／端口、永久关闭及无公告；首个重试包须在冲突
返回至少五秒后到达，不使用容差。一条独立受限 NET_ADMIN 用例在冲突后改名自有接口：冷却
内不得查询，冷却后原 pin 必须返回 `InterfaceChanged`、关闭且不再发包。自有父命名空间仅恢复
该接口名后再跑原地址删除用例。不修改宿主接口、路由、账户或 daemon；只验证对象内历史，
不是进程级限速、保留 I/O 的发布生命周期或物理局域网验收。

未发布 F1i 新增纯复核窗口、原边界移交及保留入口回归，另有默认忽略的
`federation_mdns_retained_network_tdd`。显式 `--with-retained` 增加十一条隔离用例，可组合原四个
开关。十条普通用例要求五组 capability 全零：静默保留两个准确监听／FD 和排他端口，反复复核
保持同一 socket inode；close／Drop 释放；排队的迟到组播响应／提案和单播响应关闭；取消锁定；
反复复核不续 250 ms；坏包失败；早期冲突不返回句柄；无效／预取消前置零 I/O。迟到包用例在
静默移交后由原对端注入合成包，夹具确认已排队再复核。另有一条仅 NET_ADMIN 用例在静默后改名自有
指定接口，要求 `InterfaceChanged`、释放并永久关闭；父命名空间恢复准确原名后再跑旧变更用例。
每例检查准确 UDP／TCP 计数、FD／端口清理及无第四次 probe／公告／goodbye。不表示宿主联网、
账户、对端协议、启动、控制器移交或发布能力发生变化。

0.6.8 收录的 F1j 新增原控制器边界移交纯测试和默认忽略的
`federation_mdns_controller_retained_network_tdd`。显式 `--with-controller-retained` 增加十条
隔离用例，可组合全部旧选择器；默认选择不变。九条普通用例要求五组 capability 全零，覆盖
静默终态控制器保留同一 socket inode 且不发第四包、Drop 释放、冲突／冷却后显式保留静默重试、
排队迟到组播／单播响应和组播提案、取消、不续期复核窗口及占端口零发送拒绝。一条仅
NET_ADMIN 用例在移交后改名自有接口，要求永久释放，并在旧变更测试前恢复准确原名。
原对端 RPC 与捕获限制不变；不证明进程级限速、发布、配对或物理局域网／已部署验收。

0.6.8 收录的 F1k 新增纯 `federation_probe_cli_{args,output}_tdd` 和不使用宿主网络的
`federation_probe_cli_command_tdd`，覆盖新 23 参数形状、准确字节／数量界限、原始重复／未知
字段解码、端点／名称／时间／TXT 准备、固定惰性观察、门禁优先级及坏管道，并保留旧浏览测试。
`federation_probe_cli_network_tdd` 默认全部忽略，只有显式 `--with-probe-cli` 选择十条新用例。
该开关独立要求与 `--with-cli` 相同的已有 subordinate-ID 映射及嵌套非 root、零 capability
进程，不隐式选择旧 CLI 用例。覆盖准确静默提案／时序／输出、首／第三包后的单播响应、竞争
提案、畸形包、占端口零发送、身份先于过期输入拒绝、缺接口和 SIGINT／SIGTERM 清理且无伪
静默输出。真实流量仅在断网 namespace 内，不验收宿主局域网、发布、自动重试或配对。

0.6.8 收录的 F1l 默认 `federation_mdns_announcement_schedule_tdd` 为纯计算，不打开 socket。
覆盖两个调用方报告意图、完成后计间隔、纳秒时钟／等待边界、冻结 F0／timeout、取消、
错误调用顺序和永久关闭。源码守卫阻止其接入活动探测、保留上下文、socket、CLI 与启动。
这些检查不验收实际公告送达、查询响应、冲突解决或撤回。

0.6.8 收录的 F1m 默认 `federation_mdns_response_conflict_tdd` 仍为纯计算，覆盖三个冻结唯一
tuple、各 RR 区段、重复／相同／不同记录、TXT 原字节差异、SRV 数值及压缩／大小写折叠
名称等值、接收头兼容、零长度 TXT 和完整包／记录／question 界限。前面的冲突不能隐藏
后续畸形已知 IN RDATA；未知类型／非 IN 数据保持 opaque，旧 probe 行为不变。源码守卫
防止接入 I/O；这些用例不证明活动发送器、持续冲突解决、TTL rescue、跨类型 CNAME 逻辑
或局域网验收。

0.6.8 收录的 F1n 默认 `federation_mdns_query_plan_tdd` 覆盖准确／ANY 直接匹配、仅 Answer
抑制、奇数／到期裁剪 TTL、不累加低 TTL、全部已知 IN 校验、压缩名称和分立上下文原因。
无匹配与全部被抑制保持不同，未支持的路由／序列情况不能变成空成功；共享私有记录校验
须同时回归旧 F1m 冲突用例。这些测试不证明 I/O、实际查询响应、NSEC／附加记录、持续
缓存、时序、限速或物理局域网验收。

0.6.8 收录的 F1o 默认 `federation_mdns_query_response_tdd` 检查 Answer／Additional 分区、全部
直接／已知集合组合、无复活的依赖抑制、规范冻结数据、新鲜／奇数／裁剪 TTL 及上下文／错误
优先级。独立字节夹具锁定旧公告、probe 与 goodbye 布局。源码守卫阻止响应准备接入真实
I/O、CLI 或启动；不证明 MTU、网络响应送达或完整 responder 验收。

0.7.8 的 F1p／F1q 在 `federation_mdns_query_response_tdd` 中覆盖有效期和公告计划。
库测试 `federation_mdns::runtime::tests::publication` 使用模拟来源和时钟，将准备好的报文交给
实际接收解析器与候选缓存。上述隔离套件验证预生成回复、同名和异名撤回，以及根据收到的查询
现场生成回复。独立接收器先收完初始公告，再启动浏览端，避免用初始公告误判查询成功。
上述 F1q 测试的对端网络操作仅由测试夹具执行。

在 Linux 上运行 `bash scripts/test-federation-mdns-netns.sh --with-publication` 可显式追加
22 项隔离验收，包括 [F1r](federation-discovery.md#f1r-局域网限时公告) 的八项、[F1s](federation-discovery.md#f1s-同时公告与发现) 的五项和 [F1t](federation-discovery.md#f1t-实时候选列表) 的九项。Rust 发送端和独立测试对端
通过原有两条通道核对三次探测、两次间隔公告、延迟 PTR 应答与单次撤回，并检查取消、冲突、
同值响应、QU 查询、限频、端口占用和 MTU 边界。组合模式还核对准确查询次数、被动发现、
候选过期与移除，以及已有候选时发生的取消和冲突。实时模式还覆盖探测中停止、应答后的撤回间隔、
等待撤回时的冲突与取消、列表更新与过期、慢读者和释放句柄时的通道关闭。脚本不会回退到宿主局域网。
默认门禁覆盖命令行解析、进程拒绝、输出格式、时序和本地前置条件。映射身份下的真实命令行收发
和物理局域网互通仍待验证。

### F1u 桌面面板检查

在仓库根目录运行 `bash scripts/test-lan-panel.sh` 检查 [Linux 局域网面板](federation-discovery.md#f1u-linux-局域网面板)。
脚本检查发现和 0.8.1 的 [F2g 桌面配对流程](federation-node-identity.md#f2g-桌面配对与密钥管理)，
包括通过模拟工作进程在隔离的 Xvfb 显示器上检验真实的 GTK 4 界面。
检查六种桌面语言的词典键和占位符是否一致。在查看实时节点、输入指纹、核对码和交换签名时切换语言，
确认原值与待确认的操作保持不变，且没有启动新操作。
以下是可单独运行的部分检查。

```bash
node scripts/tests/lanLanguages.test.mjs
node scripts/tests/lanPanel.test.mjs
node scripts/tests/lanPanelModel.test.mjs
node scripts/tests/lanPairCodec.test.mjs
node scripts/tests/lanPairPanel.test.mjs
gjs -m desktop/lan/tests/transport.mjs
gjs -m desktop/lan/tests/pair-transport.mjs
```

构建面板工作进程后，还可单独运行 `gjs -m desktop/lan/tests/worker.mjs`。它通过实际面板管道
启动 Rust 子进程，故意传入不匹配的 UID 和无效声明，检查联网前是否以退出码 77 拒绝。

0.8.2 桌面表单与 Rust 共用离线样例 `engine/tests/fixtures/desktop-watch.json`。
Node 测试逐项核对本机预览生成的完整参数。运行
`cargo test --locked --manifest-path engine/Cargo.toml --test federation_probe_cli_args_tdd`
可在不打开套接字的情况下解析参数、编解码公告并验证协议选择与过期处理。
GTK 测试覆盖两种模式的草稿和勾选过期，还会将模拟公告与本机配对表比对，检查重复声明、协议变化、
时钟回拨和没有新发现事件时的过期处理。六种语言下均通过模拟进程检查公告过期或冲突时表单失效、
旧按钮点击无效、已替换和已撤销的指纹只读，以及待批准时仍显示身份未验证。
加上 `--native` 后还会核对换钥后显示的指纹，
并分别检查单端保存、替换和撤销后的两端记录。

Node 测试还覆盖确认、迟到事件、截止时间、候选校验及终态判断。GJS 传输测试使用模拟
子进程核对管道关闭、截断或超长的输出行以及进程退出。配对时要确认仅选候选不能发起证明或批准，
换钥与撤销针对正确的指纹，停止发现后仍可单独控制已启动的配对。这些离线检查不涵盖物理局域网互通、
映射身份下的真实收发或桌面安装验收。

构建 `cyanrex-lan-worker`、`cyanrex-node` 和 `cyanrex-pair` 后，可作为普通用户运行
`bash scripts/test-lan-panel.sh --native`。除上述检查外，还需 `setpriv`、`timeout` 和 OpenSSL。
测试在临时私有目录内生成身份与证书。真实 GTK 控件覆盖本机创建、重开和换钥。
双端控制器使用模拟发现数据和仅供测试的回环适配器，通过实际 Rust 子进程验证 TLS、单端补存、
旧密钥替换及离线撤销。

在单端保存、另一端补存、本机换钥、对端确认替换和本机撤销后，测试分别为两端启动全新的 GTK 进程。
通过**配对与密钥**加载原目录，核对各自的修订号、指纹、协议、替换关系和可用操作。
模拟公告会更改名称与地址，再用不同指纹复用相同的名称与地址。只有指纹匹配时才显示对应记录，
所有公告始终标为身份未验证。测试还逐字节比对读取前后的配对表和摘要，并检查有未完成写入标记时
新进程会拒绝加载。另用独立临时配置目录核对[启动恢复](federation-node-identity.md#启动时恢复本机身份)。
一端换钥后，旧偏好必须停在指纹核对步骤。另一端须读取最新撤销记录，忘记目录后再次启动应保持空白。
这些检查覆盖应用重启。物理双机的局域网发现与配对仍需在两台 Linux 设备上验收。

## 真实与发布验收

`test-live-kernel-smoke.sh` 使用模拟；**`live-kernel-smoke.sh` 是另一回事，会进行真实特权操作**。
只有在明确指定的一次性 Linux 环境中，审阅目标、凭据、空挂载要求和清理流程后才能运行后者。
它把观测到的内核事件绑定到本次程序、卸载精确 pin 并拒绝残留。候选验收证据必须匹配所声明的包
元数据、修订和镜像内容。

同样，`test-distribution-tools.sh` 不是安装，而 `distribution-install-smoke.sh` 可能启动真实服务栈。
SSH 夹具通过也不授权远程 apply。执行这些操作前阅读[离线部署与发布验收](../../docker/README-DEPLOY.md)、[验收说明](acceptance.md)
和[课堂连接](classroom-connection.md)。真实特权运行、模拟工具检查、依赖公告审计和 benchmark
必须分别记录，不能混为一种证据。

## 证据与维护

未发布的 **C2-L 存储验证**通过 436 项默认 Rust（忽略 416 项）、111 项公共脚本，另通过 176 项
精确 PostgreSQL 用例：新增 21 项及此前 155 项资源回归。数据库为全新私有 socket PostgreSQL 16
实例，不是部署服务；没有执行内容 Session/浏览器适配或迁移。清理与限定范围见项目进度对应日期记录。

未发布的 **C2-K 纯契约验证**通过 428 项默认 Rust（忽略 395 项）、110 项公共脚本，含 26 项新增
元数据/快照回归；没有重跑 PostgreSQL 或浏览器测试。

此前的 **C2-J 后端开发验收**通过 402 条默认 Rust、92 条公共脚本和原有 155 条资源数据库
用例；此前的**任务 payload/编辑器验收**通过 164 条默认前端及 35 条浏览器用例。它们是
2026-10-03 分别进行的限定范围验证，不能相加后宣称新的一次端到端验收。后端该轮未重跑全部
认证源/生命周期数据库套件，浏览器 mock 也不能证明真实服务端保存。完整限定和此前各阶段见
[项目进度](project-status.md)。

每次新执行都应保留日期、源码修订/工作树状态、选中测试、精确环境、通过/失败/忽略数、夹具边界和
清理状态；重复执行同一用例不增加覆盖。保留[历史测试网络](testing-network.md) 及其报告，不改写
旧失败、数量或源码指纹。runner、边界或测试环境变化时更新本指南，并同步[英文版](../en/testing-guide.md)。
