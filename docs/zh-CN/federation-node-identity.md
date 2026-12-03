# 联合节点的本机身份

[English](../en/federation-node-identity.md)

**F2a，收录于 0.7.0 源码；引入时源码 0.6.9，2026-12-03。** 这是[提案 #4](https://github.com/Team-silvortex/cyanrex-lab/issues/4)
下首个本机身份切片，与[未验证发现](federation-discovery.md)分离，不是加密连接或已配对节点注册表。

## 显式本机操作

仅 Linux 的 `services::federation_identity` 提供两条独立同步操作：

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
后续 `identity-show` 成功只是当前观察，不补发前次确认。不提供清理、恢复、替换、轮换、备份导入或删钥 API。

**私钥没有落盘加密。** `0400` 是访问控制，不是磁盘加密，也不防同 UID／root。复制它会克隆身份，
丢失则丢失该身份。自有字节缓冲用 `Zeroizing`，但库／系统副本、swap 和 core dump 不保证擦除。
同步文件操作没有墙钟截止时间，也不保证一般断电／分布式文件系统事务语义。

## 验证及下一条边界

默认 Cargo 覆盖公共向量／格式／故障注入单测、`federation_identity_tdd`、
`federation_identity_cli_args_tdd` 和真实本机子进程 `federation_identity_cli_tdd`。
只使用自有临时合成状态，检查创建／重开、不覆盖／并发初始化、不安全路径／文件、六个中断阶段、
确定性交错、路径／inode 替换及同 inode 改写、有界不回显参数和损坏输出管道。子进程成功用例要求正常非 root 进程环境；
不能为了通过所有者重映射的沙箱而放宽目录权限检查。

不验证 socket、SQL、证书信任、握手、防重放或已部署联合网络。
F0／F1 仍只产生 `UnverifiedPeerCandidate`。双方新鲜证明／批准、轮换／撤销、身份绑定的
直连／中继加密，以及另行限定的 `WorkspaceGrant` 仍是后续工作。
