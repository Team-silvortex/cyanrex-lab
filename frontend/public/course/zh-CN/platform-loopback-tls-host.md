# 原生 HTTPS 回环会话宿主

**源码 0.6.4 已收录**的 Linux `cyanrex-platform serve-loopback-tls`，按
[宿主提案 3](https://github.com/Team-silvortex/cyanrex-lab/issues/3)，经原生 TLS 直接运行
原三条 [Session 路由](platform-session-router.md)、[私人索引](platform-task-index-connection.md)、[内容 GET](platform-task-content-connection.md)
及[手动空 Draft POST](platform-task-create-connection.md)，另加[Draft 清单 PUT](platform-task-replace-connection.md)。复用[明文回环宿主](platform-loopback-host.md)
的原存储、进程及 HTTP 边界，不经本地明文代理。仅支持 `127.0.0.1`、`::1` 的 1024–65535
端口，不增加局域网／DNS 监听、正常应用文本保存或部署验收。

0.6.4 经同一明文／TLS 启动显式挂载[原绑定私人文本 POST](platform-text-artifact-connection.md)；
原工作区构造器仍不启用发布。

可选尾部开关按 `[--task-text-publication] [--notify-systemd] [--session-ui]` 排列。通知仅增加
[服务状态报告](platform-host-notifications.md)，不证明客户端信任或持续健康。三个开关均默认关闭，
不带开关的启动不变。显式 `--session-ui` 在 `/platform/` 及十二个编译内嵌 JS／CSS
资源提供[固定 Session／私人 Task 壳](platform-loopback-host.md#可选浏览器-session-壳)，仅供配置的准确 HTTPS Origin 使用。
0.8.1 版支持六种语言，包括繁体中文（`zh-Hant`）。只有同时启用 `--task-text-publication` 才开放既有固定槽正文编辑；不是 Next.js、
教学登录、CORS 服务或代理，也不增加数据库权限。

两个开关均启用时另提供三个[本机草稿交付模块](platform-loopback-host.md#本机草稿交付与回执)。回执核对限定原协议、主机和端口。HTTP 和 HTTPS 的核对单不能混用。现有交付恢复实测覆盖回环 HTTP，尚未单独验证 HTTPS 上的丢失响应场景。

## 显式私有输入

要[启用邀请和审阅](platform-loopback-host.md#可选的邀请与审阅)，用 `--review-config ABS` 替换 `--config ABS`，加上 `--task-text-publication --session-ui`。TLS 参数保持原位。私有配套文件引用原格式 3 工作区。审阅命令角色和会话账本要单独准备。下方默认命令不会挂载这些路由。

不带可选开关时，命令固定为 15 个参数：

```text
cyanrex-platform serve-loopback-tls --uid UID --gid GID --groups GID,...|none --config /absolute/private/input.json --bind 127.0.0.1:PORT --cert /absolute/private/chain.pem --key /absolute/private/key.pem
```

bind 政策不变：规范 `127.0.0.1:PORT` 或 `[::1]:PORT`，拒绝 DNS、通配、映射 IPv6、其余
127/8、低端口和自动选端口。私有 JSON 仍为完整格式 3，Origin 必须准确等于 `https://` 加规范
bind authority。TLS 参数不新增 JSON 字段、格式版本、环境回退，也不改变原诊断命令。

接触秘密之前，进程守卫仍核真实非 root 身份、补充组及 effective／permitted／inheritable／
ambient capabilities 为零，并设置 `no_new_privs=1`。格式／Origin 拒绝先于 TLS 文件访问；
材料加载校验在观察 Artifact 根、创建运行时和数据库连接之前，失败也复查进程。原目录／五
标记／根守卫、唯一声明式存储打开、私有角色选择、信号注册及最终绑定／Ready 顺序共用原实现。

JSON、证书、私钥各自独立复用原描述符相对、防符号链接读取：每文件最多 **16 KiB**，当前
身份所有、单硬链接、0400 或 0600 普通文件，最终父目录须为其所有的 0700。证书也须符合
该私有文件政策。符号链接、FIFO、硬链接、宽权限、不安全祖先及快照变化均拒绝，不修复。
每次启动读取一次，不热重载，也不构成三个文件的原子事务；加载至内存不等于所有原 PEM／
口令缓冲均被安全清零。文件读取及 PEM／DER／密钥解析都是同步启动步骤，字节／数量限制
不提供可抢占或硬性时间期限；两秒握手限制仅针对后续网络步骤。

## 证书材料与客户端信任

证书文件含 1–8 个 `CERTIFICATE` PEM 块，叶证书在前。私钥仅含一个未加密 PKCS8
`PRIVATE KEY`、PKCS1 `RSA PRIVATE KEY` 或 SEC1 `EC PRIVATE KEY` 块。块外仅允许 ASCII
空白，额外文本、混合类型、多私钥、加密私钥及尾部垃圾均拒绝。BEGIN／END 标记须准确独占
一行，可用 LF 或 CRLF；标记行末填充不是块外空白。宿主不调用子进程，不展开
shell、不查系统默认证书，也不自动生成材料。

显式 ring provider 必须确认密钥与证书匹配，未知匹配结果不算成功；启动还解析叶证书，校验
IP SAN 与准确 bind IP 相符。这不是完整 PKI 校验，不证明信任、证书链签名、时效、EKU 或
撤销状态。`platform loopback host ready` 仅表示启动及绑定完成，不证明客户端会信任该证书。
客户端须使用明确可信 CA，正常校验证书链、时效和准确 IP；不要关闭验证来让登录成功。
CA 安装、证书签发／续期及客户端信任分发仍由外部管理。

IP 客户端通常没有 DNS SNI；本模式允许不带 SNI，拒绝全部 DNS SNI，即使证书也含该 DNS
名字。支持 TLS 1.2、1.3；ALPN 只可选 `http/1.1`，混合 offer 选它，只有 h2 则失败；无
ALPN 按 HTTP/1.1 处理。没有 HTTP/2、Upgrade 或明文回退。TLS 客户端证书不是认证入口，
每项操作仍由当前 Session 命令授权。禁用 Session cache、ticket、early data 和 key log，
不安装进程全局 crypto provider。

## 准入与停止

共用的 16 连接快速失败预算在派生任务和 TLS 握手前取得，持有至 HTTP 响应写出。独立两秒
完整握手期限覆盖完全空闲和部分输入；停止时取消未完成握手，失败／超时只关闭其连接。
成功 TLS 才进入原 HTTP/1.1 驱动，另有两秒完整请求头期限、32 个头、16 KiB 解析缓冲、
单个准确 Host 和每连接一条请求限制。

握手或解析失败不执行业务，也不保证私有 JSON／HTTP 头；有效 TLS 后的 Host 守卫错误
保留空的私有 400。转发头不选择 HTTPS、authority 或存储。显式选定的八条工作区路由保留严格合同；
创建只接受 `schema_version: 1`、`task_id`、`title`，不要求 payload、代码或 Run。登录正文／
速率不变。换版 PUT 只接版本、预期修订及完整标题／已有引用清单；独立私人 `POST /platform/v1/text-artifacts` 保留严格五键、
2 MiB／两秒报文限制及解码后 256 KiB 文本限制，16 KiB 解析缓冲不是正文总上限。
两个 CLI 模式默认使用 `with_text_publication_capacities`，登录／生命周期／索引／内容／创建／换版／
发布七通道各四名额，可配 1–16；全部七容量验证后才拆分同一保留存储 Arc。
启用 Task 绑定发布时，`with_task_text_publication_capacities` 额外提供第八通道，正文 POST 和回执 GET 共用其中的四个名额。
原构造器仍是七路由／六通道且关闭发布，`with_replace_capacities` 仍验证六容量。
全局 16 连接不保证 28 请求并发，四个真实文本文件任务名额仍独立。组合角色保留旧权限，
仅额外三项 Artifact INSERT，见[明文宿主](platform-loopback-host.md)。
不接旧连接池 Artifact 读取、状态写入、通用文本保存或 SDK/OpenAPI，不给已分派命令或完整连接加新总超时。

沿用 30 秒软性信号排空及一秒运行时关闭等待。同步文件访问和已分派阻塞工作意味着不能保证
硬性进程退出期限。停止／断开不证明 SQL 回滚，不还原 OTP、不补偿 Session，也不授予重试。
两模式共用原 Ready／stopped／failed 固定提示及 serve 专用私有 panic hook；普通错误不披露
PEM、口令、路径或 token。

## Cookie 与验证边界

确认 HTTPS 登录给原 Path `/platform/v1`、host-only HttpOnly SameSite=Strict Cookie 增加
Secure；确认退出用同一 Secure 政策清除。JSON 不返回 token。明文回环保留原无 Secure
政策，不是 TLS 失败时的回退。

Secure 不提供 Cookie 端口隔离，真实 TCP／TLS 交付也不证明浏览器收到。不要混用该 Cookie
host 上的无关服务，也不要把 HTTPS 回环描述为已完成 Cookie 安全域规划。独立 HTTPS
host／域名、授权局域网及更广泛的浏览器接入仍属后续；特权教学 Engine 及其 Cookie 不变。
可选壳调用既有专用 Session 登录／检查／经确认退出、本人私人 Task 索引／内容 GET 和清单 PUT；
双开关启用后再调用 Task 绑定文本 POST。显式每页 20 项及惰性纯文本／空 payload 重开，
不接 Run 或正常 Next.js 本地草稿。
沿用[明文宿主的读取上限与校验](platform-loopback-host.md#可选浏览器-session-壳)：索引报文 128 KiB、
内容报文 50 MiB、16,384 帧、解码后 32 × 256 KiB，展示前严格核作用域／修订／引用和本地 SHA-256。
Session 变化及 pagehide 清除旧私人数据，迟到代次不能恢复它；十秒等待期限或无效回执保留未知，
不证明回滚或授予重试。输入秘密交出时即清空，不宣称安全内存清零，也不增加自动写入重试。

**0.6.4** 显示信息保存切片只以既有预期修订 PUT 保存本人手动 Draft 的标题／显示文件名／语言提示，
不改引用、顺序、字节或条数。预览／离开确认默认取消，不静默丢 dirty／未知工作；单次 PUT
正文最多 64 KiB，只有严格匹配的 HTTP 200 元数据回执确认保存，回执限制 128 KiB／4,096 帧、
浏览器等待十秒，不代表新鲜正文读取。显示信息 401／403 响应头立即清私人 DOM，pagehide 同样
将工作隔离于封闭页面内存，不跨 Session 恢复或重放，明确丢弃后才可继续。
仅元数据变化仍只发一次 PUT，不发文本 POST。

**0.6.6** 正文保存还要求默认关闭的 `--task-text-publication`。本人手动 Draft 保留固定槽数量
及顺序，未改槽和 textarea 未变前后缀保留原 CRLF／混合换行。任一正文改变时，确认后按既有槽
顺序 POST 全部槽，每次携带同一完整原 Task／manifest 基线。严格 HTTP 201 Artifact 回执须匹配
原 Task 标题及准确标识／owner／scope／字节摘要；全部确认后才以原修订 PUT 新标题和新引用，
严格 HTTP 200 才确认 Task 保存。发布前缀不代表 Task 已挂接，也不是整份草稿事务；成功视图
使用确认元数据和冻结的已提交文本，不是新鲜正文读取。
取消、未知、冲突、401／403 响应头及 pagehide 封闭计划并保留前缀；失权／离页清私人 DOM，
晚到确认不能恢复工作，不自动重试、收编、删除或跨 Session 恢复。沿用明文宿主的 13 资源、
生成镜像和有界传输；不改变 Cookie／DNS／局域网、SDK、HTTP API 或数据库权限。

```bash
cargo test --manifest-path engine/Cargo.toml --locked --bin cyanrex-platform
cargo test --manifest-path engine/Cargo.toml --locked --test platform_serve_loopback_tls_defaults_tdd
bash scripts/test-platform-loopback-tls-host.sh
bash scripts/test-platform-text-publication-host.sh
bash scripts/test-platform-task-reader-browser.sh
bash scripts/test-platform-task-metadata-browser.sh
bash scripts/test-platform-task-body-browser.sh
bash scripts/test-platform-browser-session.sh
bash scripts/test-platform-browser-tasks.sh
bash scripts/test-platform-browser-task-metadata.sh
bash scripts/test-platform-browser-task-body.sh
```

原生 TLS 测试需要 OpenSSL 有界生成一次性 CA／证书／私钥，产品宿主不调用它；不安装
系统 CA，不提交私钥。默认私有合成路由验证传输／材料，不证明 SQL 授权。八条准确 SQL
选择要求一次性 `CYANREX_TEST_DATABASE_URL` 管理权限及运行角色口令认证，其中五条验证真实
HTTPS 子进程、Secure Cookie、对端拒绝、原对象漂移、权限和可观测排空，三条验证可选明文／
TLS 通知；不证明已部署局域网或浏览器工作流，这些原生 TLS 用例不等于浏览器 TLS 验收。
发布 runner 另清点六条真实 SQL／工作区／明文／TLS 选择，库存不构成通过运行或浏览器验收。

浏览器 Session runner 清点明文与 TLS 两条真实 SQL／浏览器选择；须显式提供一次性
`CYANREX_TEST_DATABASE_URL`、绝对 `CYANREX_PLAYWRIGHT_MODULE`、`CYANREX_CHROMIUM_PATH`，
以及 OpenSSL、`certutil` 和可用的隔离浏览器／NSS 信任环境。不安装用户／系统 CA，也不忽略
证书错误。本机 legacy NSS 仍正确拒绝原账号，下面单独的隔离工作机通过结果不关闭该守卫。
只读 Task runner 另选一条明文宿主 SQL／浏览器用例，不是 TLS 验收；Task UI 与显示信息夹具各
列举 12 条 mock API 用例，显示信息 SQL／浏览器 runner 再选独立明文用例。CI 必须执行四个 mock、
四个 SQL／浏览器 runner、六项 CDP 和八项挂载传输 Chrome 用例；接线不等于远端验收。
正文 mock runner 另有 13 条用例；独立 SQL／浏览器 runner 必须分别选择明文和 TLS。
2026-11-13 明文选择已通过两次确认发布、独立 Task 换版、准确 SQL／文件及首 POST 冲突／撤权拒绝。
TLS 选择在数据库建立前拒绝本机旧 NSS，不改 HOME／信任、不回退明文。独立明文部分前缀选择
覆盖第二步 503 与 401，两条均通过准确 SQL／文件／UI 核验；其自身不代表迟到确认／真实 BFCache 或 TLS 正文验收。
[离线隔离工作机入口](testing-guide.md#隔离浏览器-tls-工作机)使用真实镜像账号与容器私有 SQL／信任，
不挂载宿主 HOME／NSS。默认 preflight 不是 TLS 通过，须明确 `--run-tls` 才执行两条原 TLS 选择；
2026-11-13 修正挂载 Fetch 生命周期后，隔离环境中的两条原 Session／正文 TLS 选择均通过。
最终容器命令退出零，核准确 CA／Secure Cookie／SQL／文件，仅初始数据库／一个管理员／零其他
client backend，并确认 PostgreSQL 停止；五个 PostgreSQL 自身后台不误计为客户端。
不改宿主 HOME／NSS／系统信任；这只是限定浏览器／TLS 验收，不是部署局域网、Cookie host 规划
或真实丢失 ACK／BFCache 覆盖。分日期旧证据保留原范围。
