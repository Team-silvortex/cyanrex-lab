# 联合节点身份与持钥证明

[English](../en/federation-node-identity.md)

[提案 #4](https://github.com/Team-silvortex/cyanrex-lab/issues/4)把[发现](federation-discovery.md)、持钥证明和操作者批准分开。
**F2a** 自 0.7.0 起提供 Linux 本机密钥存储与查看。源码 **0.8.0** 收录 F2b 至 F2f。
**F2b** 支持离线持钥验证，
**F2c** 将证明绑定到一条专用 TLS 连接，**F2d** 供双方操作者明确批准本轮配对。
**F2e** 在本机保存配对，支持密钥轮换与撤销。**[F2f 双节点配对命令](#f2f-双节点配对命令)** 将这些操作接入独立的 Linux 命令行工具。
0.8.1 的 **[F2g](#f2g-桌面配对与密钥管理)** 在 Linux 桌面面板接入局域网配对和本机密钥管理。

## 显式本机操作

仅 Linux 的 `services::federation_identity` 提供两条基本身份操作：

- `create_node_identity(&Path)` 在已准备好的目录内创建一个新签名身份。
- `read_node_identity(&Path)` 只读取公开描述，不创建或修复任何内容。

两者只返回 `NodePublicIdentity`：32 字节原始 Ed25519 公钥及既有 64 位小写 hex 外形的
`NodeFingerprint`。不返回私钥句柄、密钥导出、任意签名方法、`AuthorityId`、Session、成员资格、
地址或教师角色；不挂载到 Engine、平台宿主或发现流程。

独立 `cyanrex-node` 命令只接受以下固定顺序：

```text
cyanrex-node identity-init --uid N --gid N --groups GIDS|none --directory ABS
cyanrex-node identity-show --uid N --gid N --groups GIDS|none --directory ABS
```

操作者须预先准备自己的 `0700` 目录，使用规范绝对路径，并明确提供实际非 root 数字 UID／GID
及排序、不重复的补充组白名单；`none` 表示没有补充组。命令在存储前及输出前复用平台的单主线程、
身份／能力和 no-new-privileges 检查，不替用户降权或修改组。`--help` 不访问身份或存储。
没有环境变量默认目录、凭据、模式或数据库入口。可用 `cargo build --manifest-path engine/Cargo.toml
--locked --bin cyanrex-node` 选择构建，但不会自动加入现有发布包或启动流程。

成功 stdout 为一行不超过 512 字节的 JSON，恰含 `schema_version: 1`、`algorithm: "ed25519"`、
`public_key`（64 位小写 hex）、`node_fingerprint`（64 位小写 hex）、`local_only: true` 及
`paired: false`。错误固定且不回显输入：参数退出 64、进程策略拒绝 77、存储／输出失败 74，
不支持的平台退出 69。公开指纹是可关联的元数据，不是秘密，也不是远端持有私钥的证据。
`paired: false` 表示命令本身没有执行配对。`identity-show` 会显示换钥后的当前公钥。
要查询对端记录，使用 `Pairings::read` 或 `cyanrex-pair show`。

## 密钥及指纹格式

通过已锁定的 `ring 0.17.14` 使用操作系统随机源生成密钥；其受检
[`Ed25519KeyPair::from_pkcs8`](https://docs.rs/ring/0.17.14/ring/signature/struct.Ed25519KeyPair.html)
要求 PKCS#8 v2，并核对内含公私钥一致。文件总量不超过 **1,024 字节**：

```text
b"cyanrex.federation.node-identity.ed25519.v1\0" || PKCS#8-v2-DER
```

未知 magic／版本／算法、截断、DER 尾随数据、超限、PKCS#8 v1、公私不一致均拒绝。
受检库仍接受其文档注明的旧 v2 公钥标签，所以不声称所有可接受 DER 均为规范编码。
公开编码及指纹固定为：

```text
public_key = raw 32-byte Ed25519 public key
node_fingerprint = lowerhex(SHA256(
  b"cyanrex.federation.node-fingerprint.v1\0ed25519\0" || public_key
))
```

不散列 JSON、PEM、私钥编码、用户名或 Authority UUID。
[RFC 8032 §7.1 公共向量](https://www.rfc-editor.org/rfc/rfc8032.html#section-7.1)仅用于测试，
不安装示例部署私钥。`ring`、`zeroize` 仅以已锁版本变成显式直接依赖，不升级依赖图中的包版本。

## 私有文件与不确定性

逐级使用目录描述符打开路径且不跟随符号链接。祖先须属于 root／当前 UID，不能组／其他可写；
允许 `/tmp` 这类 root 所有且 sticky 的祖先。最终目录须为当前 UID 所有、准确 `0700`。
不规范化路径、不换目录、不隐式 mkdir、不修复既有权限。

操作持有原目录上的非阻塞 advisory `flock`（创建独占、读取共享），忙碌／不支持则拒绝，
不等待或降级。无需锁文件即可串行合作初始化者，但不能限制忽略该锁的同 UID／root 写入者。

创建用 `O_EXCL` 预留 `node-identity-v1.pending`，写入有界秘密封装，把新文件改为 `0400`，
同步并回读原 inode，再用 Linux `renameat2(RENAME_NOREPLACE)` 发布为 `node-identity-v1.pk8`。
同步目录后再次核验正式字节、公开身份、原 inode 和可见目录才返回成功。
文件系统不支持则失败，不退回可覆盖 rename，见[Linux rename 约定](https://man7.org/linux/man-pages/man2/rename.2.html)。

任意类型的正式／pending 条目已存在，都拒绝初始化；pending 也阻止读取，不认领、不清理、不修复、
不续传。读取只接受当前用户所有、`0400`、单链接的普通文件，并在解码前后检查有界准确字节及
描述符／路径元数据。硬链接、符号链接、特殊文件、根目录／inode 漂移及放宽权限均拒绝。

尝试预留后的存储失败保守视为未确认（明确已存在的条目为占用），部分／已发布文件均保留。
输出或最终进程检查也可能在持久化之后失败：保留目录并另行检查，不能自动重试初始化或推断回滚。
后续 `identity-show` 成功只是当前观察，不补发前次确认。初始化不会替换任何密钥。没有清理、恢复、备份导入或删钥 API。

**私钥没有落盘加密。** `0400` 是访问控制，不是磁盘加密，也不防同 UID／root。复制它会克隆身份，
丢失则丢失该身份。自有字节缓冲用 `Zeroizing`，但库／系统副本、swap 和 core dump 不保证擦除。
同步文件操作没有墙钟截止时间，也不保证一般断电／分布式文件系统事务语义。

## F2b 单轮持钥证明

双方各自选定本机公开身份、预期对端指纹和同一个非零协议版本。从发现列表复制的指纹仍是对方的声明。
调用方要另行复核候选有效期及本地策略。F2f 只接受下文的 F2c 连接证明，不使用离线证明配对。

1. 双方各自调用 `services::federation_identity::proof` 中的 `ProofChallenge::begin`，只交换
   `as_bytes()` 返回的挑战。挑战含本次由操作系统随机源生成的 32 字节随机数。
2. 双方各调用一次 `respond(directory, peer_challenge)`。先核对对方公钥、双方目标指纹及协议，
   再按 F2a 的读取规则打开本机密钥并在检查范围内签名。密钥不符、文件不安全或有 pending 项都拒绝输出。
   双方只交换 64 字节的回复。
3. 双方各调用一次 `PendingVerification::verify(peer_response)`。验证通过才返回 `PeerKeyProof`，
   其中包含双方公开身份、协议及两端一致的完整核对码 `comparison_code()`。
   可通过独立可信渠道比对。核对码是公开值，不能用作授权凭据。

每端从生成随机数前起计时，整轮共用 30 秒。Linux
[`CLOCK_BOOTTIME`](https://man7.org/linux/man-pages/man3/clock_gettime.3.html) 把系统挂起时间计入期限。
读时钟失败、时间倒退或达到期限均丢弃结果，同步文件操作本身可能晚于期限返回。
回复和验证即使出错也会消费各自状态，丢弃状态即可取消。在另一次明确发起的流程中可以收到旧挑战，
但旧签名无法通过新一轮验证。此处没有持久化的重放记录。

### 实验性字节格式

| 字节 | 内容 |
|---|---|
| 0–4 | ASCII `CXNP` 和一个格式版本字节 `01` |
| 5–6 | 选定的协议版本，无符号 16 位大端序 |
| 7–38 | 发送方的 Ed25519 原始公钥 |
| 39–70 | 预期接收方的 F2a 指纹，32 字节原值 |
| 71–102 | 发送方随机数，不得为全零或与另一端相同 |

只接受精确长度。Linux 依赖 `curve25519-dalek 5.1.0` 的 `decompress_nist_full` 在签名前检查对方公钥点。
[`ring`](https://docs.rs/ring/0.17.14/ring/signature/index.html) 对 `cyanrex.federation.node-proof.v1\0ed25519\0`
依次拼接签名方、接收方的完整挑战做 Ed25519 签名和验证。每个 `\0` 代表一个零字节。
核对码将 `cyanrex.federation.node-comparison.v1\0` 与按字节升序排列的两个挑战拼接，计算 SHA-256，
再转为小写十六进制。签名区分方向，核对码两端相同。

## F2c 专用 TLS 连接上的持钥证明

需要确认对方在当前加密连接上持有选定密钥时，使用 `services::federation_identity::proof::tls`。
两端各自交出一条全新 `rustls::Connection` 的所有权。宿主负责核验端点与证书策略，完成握手并发完握手记录，
在 TLS 记录边界移交连接。若在握手末尾提前读到后续密文，即使只有首条证明记录的前缀，也要先留在 rustls 外部，
移交后再送入 `receive`。宿主需确保该连接只用于本轮证明，库无法追溯移交前的全部使用历史。

1. 完整握手须协商 TLS 1.3 和专用 ALPN `cyanrex-node-proof/2`。恢复的会话、平台 HTTP 协议或仍有待收发的应用数据都会被拒绝。
2. 向 `TlsProof::begin` 传入连接、密钥目录、本机公开身份、选定的对端指纹和协议版本，发送返回的密文。
   按序将收到的密文交给 `receive`，允许分片或合并的 TLS 记录。返回 `Progress::More` 时，发完输出后继续接收，
   即使本端已发出 TLS 关闭通知，也要等对端的回复。
3. **即使返回 `Progress::Complete`，仍须发完本次输出。** 收到合格挑战后，本端发出一次签名回复和
   TLS 关闭通知 `close_notify`。只有收到有效回复及对端关闭通知，才会得到 `TlsPeerProof`。
   该结果只记录本端验证成功，最后一批数据仍可能未送达。
4. 完成、出错或取消后，宿主都要关闭底层传输，不在同一连接重试，也不回退到 F2b。空输入代表提前断流。
   接管连接后，每个方向的密文总量上限为 8 KiB。每个方向只允许 103 字节挑战和 64 字节签名作为应用数据。
   分片共享原有的 30 秒证明窗口。宿主需另外限制握手和传输等待时间，并在对端无响应时终止等待。

挑战的格式字节为 `02`。库按 [RFC 9266 第 2 节](https://www.rfc-editor.org/rfc/rfc9266.html#section-2)，
使用 `EXPORTER-Channel-Binding` 和空上下文从当前连接直接取得 32 字节 `tls-exporter` 绑定值。
签名依次覆盖 `cyanrex.federation.node-proof.v2\0ed25519\0`、签名方的单字节 ASCII 角色（客户端 `C` 或服务端 `S`）、
绑定值、签名方与接收方的完整挑战。核对码依次拼接 `cyanrex.federation.node-comparison.v2\0`、绑定值、
客户端和服务端的完整挑战，再取 SHA-256 的小写十六进制值。绑定值不会作为应用字段发送。
RFC 9266 在这里规定的是连接绑定值的取得方式，节点证明协议本身仍处于实验阶段。

## F2d 双方批准

宿主发完 F2c 的最后一批密文并关闭证明连接后，可展示核验过的对端指纹、协议版本和完整的 64 位核对码。
双方应通过独立可信渠道比对。宿主负责取得本端操作者的明确决定。把证明里的字段自动填入 `approve`
无法证明有人实际核对过。

1. 拒绝时调用 `TlsPeerProof::decline`，消费本轮证明，不打开密钥，也不发送消息。取消时丢弃本地状态即可。
   没有收到签名时，对方的决定仍然未知。
2. 同意时调用 `TlsPeerProof::approve`，传入密钥目录、选定的对端指纹、协议版本和独立比对过的核对码。
   三项信息必须完全一致才能签名。成功后得到 `PendingApproval` 和一份 64 字节的 Ed25519 签名。
   离线的 `PeerKeyProof` 不能进入这一步。
3. 双方另外交换签名。库不提供送达服务。每端只可调用一次 `PendingApproval::verify`，
   验证对方签名并复核本机存储身份，成功后才返回 `MutualApproval`。结果仅记录本端在这一轮看到的两份同意。

每端从 F2c 验证成功的最后一次时钟采样起计时，展示提示、签名和等待对方回复共用 120 秒。
读时钟失败、时钟回退或达到时限均丢弃结果。核对不符、验签失败都会消费本次尝试，再次尝试需重新完成持钥证明。
已经发出的签名无法通过取消收回，本端超时也不能据此推断对端是否收到。

签名内容按顺序拼接 `cyanrex.federation.pairing-approval.v1\0ed25519\0`、两字节大端序协议版本、
签名方与接收方各 32 字节的原始公钥、F2c 核对码的 64 个小写十六进制 ASCII 字符。
接收方根据本轮证明在本机重建这些字段。签名不含墙钟时间戳，也不另带身份声明。

## F2e 本机配对记录

两个节点各自决定是否保存配对。以 A 换钥、B 核对新身份为例，只有 A 的写入成功时，
B 仍保留原记录。双方需要通过独立可信渠道核对原指纹、新指纹及本轮核对码。
库无法证明新密钥和旧密钥归同一个人所有。操作者不确定时，应先在本机撤销旧指纹。

| 操作 | Linux Rust 库 `services::federation_identity::pairing` |
| --- | --- |
| 启用 | 在已有身份目录调用 `Pairings::initialize(directory, expected_local)`，明确指定本机指纹。此后用 `Pairings::read` 读取当前快照。读取失败不会新建空表。 |
| 保存 | 双方分别调用 `book.pair(directory, approval)`，各自消费一次 `MutualApproval`。保存前仍检查原 120 秒期限。成功后得到含新修订号的快照和 `Active` 记录。 |
| 核验 | `Pairings::verify_peer(directory, proof)` 消费新的 `TlsPeerProof`，要求本端验证完成后未满 30 秒、当前本机和对端公钥一致、协议完全匹配、对端仍为 `Active`。结果只描述这次检查。 |
| A 本机换钥 | `book.rotate_local_key(directory)` 在同一目录生成新密钥。已有活动记录变成 `NeedsApproval`，A 必须与各对端重新完成证明和批准，再用 `pair` 恢复。 |
| B 确认 A 换钥 | `book.rotate_peer_key(directory, old_pin, approval)` 要求明确指定旧指纹，并提交与新密钥完成的双方批准。新指纹必须从未使用，协议不可降级。一次更新中旧记录变成 `Rotated`，`successor()` 指向新记录。 |
| 离线撤销 | `book.revoke(directory, pin)` 将 `Active` 或 `NeedsApproval` 变成 `Revoked`，不需要对方在线。`Rotated` 和 `Revoked` 均为终态，旧批准和新一轮批准都不能恢复这些指纹。 |

快照可用 `peers()`、`find()` 和 `retired_local_keys()` 查阅。每次修改都会在目录独占锁内重新比较
完整快照，包括随机登记表标识和修订号。遇到 `Stale` 须重新查看变化、重新决定。每个目录最多记录
256 个对端指纹（含历史）和 32 次本机换钥。额度用完仍可撤销，不淘汰历史。
发现流程不使用这张表。换钥、撤销不会通知其他节点、结束远端会话或变更工作区权限。

### 存储与中断

- 当前密钥签署 `node-pairings-v1.bin`（`0400`）。文件含登记表标识、修订号、本机公钥历史、
  对端公钥、协议、状态和换钥指向。没有私钥、地址、核对码或操作者资料。
- `node-pairings-v1.head`（`0600`）每次追加 32 字节 SHA-256 摘要。读取时核对文件长度和
  最后一条摘要，能发现单独还原旧快照的情况。它不提供完整审计或针对整目录回滚的保护。
- 文件操作使用相对目录描述符和非阻塞锁。先独占预留 `node-pairings-v1.pending`，同步新文件和摘要，
  再用 [renameat2](https://man7.org/linux/man-pages/man2/rename.2.html) 发布快照，
  [同步目录](https://man7.org/linux/man-pages/man2/fsync.2.html)并回读验证。多文件更新没有整体断电原子性。
  发现 pending、缺失配套文件、签名错误或当前密钥不符时，拒绝使用该记录和密钥。
  `UnconfirmedWrite` 表示结果未知。保留整个目录，不要重试、手工删除文件或退回旧副本。
- 换代私钥以 `node-identity-v1-N.pk8`（`0400`）独占创建。旧私钥文件仍保留，当前实现只使用最新一代。
  旧程序、旧副本或同 UID／root 仍可能使用旧密钥。请勿混用前后版本或单独恢复文件。
  本地换钥不能替代其他节点各自撤销旧指纹。

## F2f 双节点配对命令

`cyanrex-pair` 每次只执行一项操作。可以在同一台 Linux 机器上用两个目录演练，或在同一私网子网内的两台机器上配对。**先通过独立可信渠道核实双方指纹和协议版本**。发现列表只提供线索。配对仅记录节点身份，不会授予工作区权限。

### 两端分别准备

从仓库根目录构建。以下 Bash 示例按固定顺序传参。请将示例 UID、GID、补充组和绝对路径换为本机实际值。两端各用自己的 `0700` 目录。没有身份时先用 `identity-init` 创建一次，已有身份直接查看。

```bash
cargo build --locked --manifest-path engine/Cargo.toml --bin cyanrex-node --bin cyanrex-pair --bin cyanrex-discovery
bin=engine/target/debug
id_args=(--uid 1000 --gid 1000 --groups 27,1000 --directory /home/alex/node-a)
"$bin/cyanrex-node" identity-show "${id_args[@]}"
```

将本机 `node_fingerprint` 填入 `LOCAL_PIN`，核实过的对端指纹填入 `PEER_PIN`，均为 64 位小写十六进制。首次启用配对才运行 `init`，已有表只运行 `show`。输出 `registry` 包含本机指纹、修订号 `revision` 和对端记录。

```bash
pair="$bin/cyanrex-pair"
local_args=("${id_args[@]}" --local-node "$LOCAL_PIN")
"$pair" init "${local_args[@]}"
"$pair" show "${local_args[@]}"
```

接收端 A 另备 TLS 服务端证书链 `CERT` 和匹配的私钥 `KEY`，与节点签名密钥分开。证书的 IP SAN 须含接收地址。连接端 B 用 `CA` 指定受信任的签发机构，校验服务端证书和有效期。三个变量都指向各自机器上的 PEM 文件绝对路径。文件须归当前用户所有，单一硬链接，权限 `0400` 或 `0600`，每份最多 16 KiB，直属目录为本人所有的 `0700` 目录，路径不经符号链接。

### 选择一种连接方式

在 A 启动接收，看到 `ready` 后在 B 连接。每个终端只运行对应一行。以下协议版本 3 和端口 4433 是示例。回环演练只使用 `127.0.0.1`，无需公告。`accept-local` 也支持端口 0，此时 B 使用 `ready.port`。

```bash
# A
"$pair" accept-local "${local_args[@]}" --peer-node "$PEER_PIN" --protocol 3 --port 4433 --cert "$CERT" --key "$KEY"
# B
"$pair" connect-local "${local_args[@]}" --peer-node "$PEER_PIN" --protocol 3 --port 4433 --ca "$CA"
```

局域网模式下，A 在接收期间另行使用 [`watch-lan`](federation-discovery.md#f1t-实时候选列表) 或桌面面板限时公告。示例中 A 的实例名为 `node-one`，公告使用 A 当前指纹、`192.168.1.10:4433`、包含版本 3 的协议范围及空的 `required_capabilities`。B 等公告生效后再连接。将两端网卡与地址换成实际值。

```bash
# A
"$pair" accept-lan "${local_args[@]}" --peer-node "$PEER_PIN" --protocol 3 --port 4433 \
  --interface enp3s0 --address 192.168.1.10 --peer-address 192.168.1.11 --cert "$CERT" --key "$KEY"
# B
"$pair" connect-lan "${local_args[@]}" --peer-node "$PEER_PIN" --protocol 3 --port 4433 \
  --interface enp3s0 --address 192.168.1.11 --peer-address 192.168.1.10 --instance node-one --ca "$CA"
```

B 重新查找 2 秒，连接前后都要有唯一、仍有效且匹配选择的候选。双方绑定所选网卡并核对地址。绑定不可用时退出。A 最多等 60 秒，只接受一次连接，来源不符即结束。B 的连接时限为 5 秒。TLS 1.3 握手和双方节点证明共用 30 秒，完成后关闭连接。程序不会自动重连或改选端点。

### 两端分别核对和保存

1. 对照两端 `review` 中的本机和对端指纹、协议，通过独立可信渠道比对完整的 64 位 `comparison_code`。有疑问输入 `decline`。同意时输入 `approve OTHER_CODE`，用对方提供的完整核对码替换占位符。
2. 通过该渠道交换各自 `approval` 中的 `signature`。双方分别输入 `peer OTHER_SIGNATURE`，填入对方的 128 位小写十六进制签名。每次提示只输入一行。签名一旦交给对方就无法收回。核对、签名和写入共用原有的 120 秒期限。
3. `saved` 只确认本机保存成功。`remote_saved` 为 `null`。双方分别用 `show` 检查。输出中断时先用 `identity-show` 和 `show` 确认本机状态。遇到 `UnconfirmedWrite` 按上文保留现场，不要自动重试。

**只有一端保存成功时**，若另一端确认缺少记录，双方可重新完成一轮证明。已有 `active` 记录的一端在命令末尾加 `--confirm-existing REVISION`，输入 `confirm-existing OTHER_CODE`，再照常交换签名。它返回 `confirmed_existing`，保留本机记录和修订号。缺记录的一端按普通流程保存。过期修订号、已撤销记录和协议不符均被拒绝。

### 本机换钥和离线撤销

先用 `show` 查本机当前修订号。每项操作都要单独确认，输入 `decline` 可以取消。

| 操作 | 命令与确认 |
| --- | --- |
| 本机换钥 | `"$pair" rotate-local "${local_args[@]}" --revision "$REVISION"`，输入 `rotate LOCAL_PIN`。更新 `LOCAL_PIN`、`local_args` 和公告中的指纹。原有活动记录变为 `needs_approval`。 |
| 对端确认换钥 | 双方核实新指纹后重新配对。接受新指纹的一方更新 `PEER_PIN`，在连接或接收命令末尾加 `--replace OLD_PEER_PIN`，输入 `replace OLD_PEER_PIN OTHER_CODE`，再交换签名。旧指纹变为 `rotated`。不能与 `--confirm-existing` 同用。 |
| 本机撤销 | `"$pair" revoke "${local_args[@]}" --revision "$REVISION" --peer-node "$PEER_PIN"`，输入 `revoke PEER_PIN`。本机记录永久变为 `revoked`，对方不会收到通知。 |

## F2g 桌面配对与密钥管理

**0.8.1 版**

双方分别在 Linux 设备上[构建并打开 GTK 面板](federation-discovery.md#f1u-linux-局域网面板)。
面板用 `cyanrex-lan-worker` 执行发现，按需调用 `cyanrex-node` 和 `cyanrex-pair` 管理身份及配对。
如需在一台机器上回环演练，请使用 [F2f 命令](#f2f-双节点配对命令)。

### 两端准备

1. 打开**配对与密钥**，输入本人所有的 `0700` 目录的绝对路径。加载已有身份，或在空目录中确认创建一次新身份。核对本机指纹。
2. 查看本机配对表。只有从未建立配对表时才初始化。读取失败时请先检查目录，切勿覆盖文件来绕过错误。
3. 回到发现页，双方各自使用同一子网内的本机私网 IPv4 地址，约定相同的协议号。
   [0.8.2 桌面表单](federation-discovery.md#f1u-linux-局域网面板)在核对时会填入已加载的公开指纹和起止时间。
   启动前请检查指纹。使用自定义 JSON 时，请自行填写当前指纹，`required_capabilities` 留空。
   公告中不要填写 TLS 路径、核对码或批准签名。

### 启动时恢复本机身份

配对记录保存在各自的身份目录里。默认情况下，面板每次打开时目录为空。
在**配对与密钥**中输入原目录，选择**加载身份**，核对本机指纹后选择**查看配对表**。
只加载身份时，列表会提示**配对表未加载**。

- 选择**记住此目录**后，下次启动会自动打开配对页，先核对本机公开指纹，再读取最新配对表。
  两步都成功后才使用这份身份。面板不会恢复上次的批准、启动发现或连接任何节点。
- 目录不可用、配对表读取失败或指纹变化时，恢复停止。请核对原目录，切勿重新初始化。
  如果确实换过密钥，请手动加载并核对新旧指纹，读取配对表，再选择**忘记目录**和**记住此目录**。
- **忘记目录**只清除启动偏好，保留已加载的身份、密钥和配对记录。切换到其他目录前也可先忘记原目录。

每个用户只记住一处。偏好文件为 `$XDG_CONFIG_HOME/cyanrex-lab/lan-identity-v1.json`
（通常在 `~/.config` 下）。应用子目录权限为 `0700`，文件权限为 `0600`。
文件只包含目录路径与本机公开指纹。请保护本机账号，能改写此文件的同一用户也能更换偏好。

### 识别附近节点的指纹

附近节点列表会显示本次比对采用的本机配对表修订号。
面板按公告中的完整指纹匹配，改名或换地址后仍能识别。其他指纹即使使用相同名称或地址也不会继承记录。
每行公告都标有**身份未验证**，人工核对与交换签名期间也会显示这一提示。
指纹匹配无法证明发送者身份、对方是否保存过配对或双方是否有工作区权限。

| 本机比对结果 | 操作建议 |
|---|---|
| 配对表未加载 | 加载身份并查看配对表。配对保存后或在面板外修改记录后，请重新读取。 |
| 本机身份不符 | 核对本轮使用的身份，停止发现并更正本机公告后再配对。 |
| 无匹配的本机记录 | 通过独立渠道核对指纹。若对方更换了密钥，请明确选择要替换的旧指纹。 |
| 已配对指纹 | 可查看记录。仅在需要协助对方补存时重新确认。 |
| 本机密钥已更换，待重新批准 | 双方须重新批准。 |
| 旧指纹已被替换或本机已撤销 | 只能查看，不能再次配对。面板不会自动改选新指纹。 |
| 协议不兼容 | 对照公告与本机记录的版本。已有活动记录要求版本相同，重新批准也不能降低版本。 |
| 公告已过期 | 等待新的有效公告。本机保存的配对记录不受影响。 |
| 指纹声明冲突 | 多条公告声明同一指纹，或相同名称和端点同时对应不同指纹。相关行均不可选。 |
| 名称或端点冲突 | 不同指纹共用同一名称或端点。请等待冲突消除。 |
| 此公告无法比对 | 核对本机身份、时钟和地址。指向本机或缺少唯一直连地址的公告不可选。 |

如果填写配对表单时公告过期或发生冲突，面板会收起表单，只显示原因。后续公告不会恢复旧确认。
请重新选择并独立核对指纹。

读取配对表或在本机撤销后，已有行会更新，无需重启发现。切换身份目录会清除比对结果。
面板不会根据匹配记录自动填写需要独立核对的对端指纹。

### 从实时列表开始配对

1. 两端分别选择对方节点旁的**配对**或**查看**。候选仍未验证，启动配对时必须仍在有效列表中。
   核对地址和协议版本，输入通过独立可信渠道向对方取得的完整指纹。
2. A 选择接收，填写服务端证书链和配套 TLS 私钥的 PEM 文件绝对路径。
   B 选择连接，填写可信 CA 的 PEM 文件绝对路径。文件须符合 [F2f 证书要求](#两端分别准备)。
   先启动 A，等 A 显示已就绪后再启动 B。B 会在连接前重新查找对端。
3. 专用证明连接关闭后，双方通过可信渠道核对两端显示的指纹、协议和完整的 64 位核对码。
   确认无误后分别输入对方提供的核对码并批准。有任何不符都应拒绝。
4. 双方通过该渠道手工交换批准签名，各自输入对方的 128 位小写十六进制签名完成核验。
   批准与保存共用原来的 120 秒期限。两端分别查看本机记录。回执只确认本机结果，配对不授予工作区权限。

**停止发现不会取消已经启动的配对。** 如需取消，请单独操作。已发出的签名无法收回。
结果不明确时先检查双方的本机记录。如果只有一端保存成功，双方重新发起证明。
已有活动记录的一端选择再次确认（`--confirm-existing`），保持本机记录不变，缺少记录的一端正常保存。

### 本机密钥管理

- **换钥**前先停止发现，输入当前本机完整指纹确认。下次公告前请在表单中核对新指纹，或自行更新自定义 JSON。原有活动对端都要重新批准。
  接受对端的新密钥时，明确指定要替换的旧指纹（`--replace`），再独立核对新指纹。双方重新完成证明与批准。
- **撤销**可离线进行，须输入对端完整指纹确认。撤销在本机配对表中永久生效。换钥和撤销都不会自动更新其他节点。

## 验证及下一条边界

默认 Cargo 覆盖公共向量／格式／故障注入单测、`federation_identity_tdd`、
`federation_identity_cli_args_tdd` 和真实本机子进程 `federation_identity_cli_tdd`。
只使用自有临时合成状态，检查创建／重开、不覆盖／并发初始化、不安全路径／文件、六个中断阶段、
确定性交错、路径／inode 替换及同 inode 改写、有界不回显参数和损坏输出管道。子进程成功用例要求正常非 root 进程环境；
不能为了通过所有者重映射的沙箱而放宽目录权限检查。

`federation_node_proof_tdd` 在内存中交换临时身份的消息，并用独立编码器和
[公开测试向量](https://www.rfc-editor.org/rfc/rfc8032.html#section-7.1)校验互操作。
F2c 用真实的内存 TLS 握手和独立对端验证。即使两个挑战相同，使用另一条连接的绑定值签出的回复也会被拒绝。
F2d 测试覆盖独立编码、拒绝、核对不符、本端签名被原样送回、跨轮重放、超时和本机存储变化。
F0／F1 仍只产生 `UnverifiedPeerCandidate`。持钥证明不能认证操作者、公告地址或能力。仍需独立协议评审、
宿主接入、消息送达及独立的 `WorkspaceGrant` 决策。F2e 覆盖进程重开、并发写入、换钥、离线撤销和写入中断。
F2f 的 `federation_pair_cli_tdd` 使用两个真实进程、临时身份和回环 TCP 验证独立保存、单侧补存、换钥和撤销。
局域网候选与子网判断使用合成输入。测试不接入应用数据库，尚未在两台实际局域网设备上验收。
