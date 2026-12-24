# 精确版本审阅者授权意向

[English](../en/review-delegation-intent.md)

0.7.4 收录的 **R0** 属于[提案 #6](https://github.com/Team-silvortex/cyanrex-lab/issues/6)，
只是纯意向契约，**不是已签发授权，也不是跨用户协作链路**。原有
[私人 Review 命令](session-review-commands.md)保持仅限本人，不扩大权限。
后续目标是两名独立参与者明确共享一个工作版本，分别归属地记录 Review，再显式接纳该版本。
代码、教学角色及 Run 都不是前提；手动 Task 可以没有 payload 或领域定义。

## 契约

`engine/src/models/collaboration/review_delegation.rs` 中的 `TaskReviewDelegationIntent` 记录：

- 版本 1、完整 Workspace 限定的 Task 引用及精确 revision。
- 不同所有者／审阅者的 principal 和账号 incarnation（`ReviewParticipantRef`），不是文件
  下载授权或凭据。相同 principal 换账号、不同 principal 共用账号都拒绝。
- 零至 32 个有序的 Artifact revision／digest 精确引用。零个支持无 payload 的工作；
  同一 Artifact ID 即使换 revision 也不能重复。不同 ID 的相同字节不合并所有权。
- 精确 namespaced policy／version，不是已安装策略或验收结论。
- 必填的 `not_before`／`expires_at` UTC Unix 秒：左闭右开，最长七天，最大日期限于
  9999 年。`contains(now)` 只比较传入数据，不读取时钟。

principal 必须属于 Task 的 Authority，全部 Artifact 必须属于同一 Workspace。这仅验证
结构，不证明人类身份、有效账号、成员资格、所有权或字节可用。
有界 `from_json` 最多接受 32 KiB，每层记录都只能是具名对象；缺失、null、重复、未知字段，
不支持的版本、位置数组、浮动引用、无效 ID／digest／revision 及超长列表都返回固定脱敏错误。
直接使用通用 serde 的上层自行承担总输入字节及错误输出限制。

`describes_task_snapshot` 只比较传入的 Task 引用、revision、所有者 principal 和完整有序
inputs，不认证账号 incarnation、不限制 Task 状态、不读取字节、不检查撤销，也不产生
可复用权限。即便快照匹配且处于有效期，也不能授权读取或 Review。

## R1d 所有者预检

在 Unix 上，可信宿主通过 `DurableAuthSource::review_delegation_preflight_workspace`
配置工作区、明确的 R1b SQL 来源、已持有的附件工作区、精确的审阅策略版本及可选的
任务定义目录。使用目录时要核对完整定义。手动模式只接受没有定义的任务。

`preflight_session_review_delegation` 在同一份 Source 事务中，用所有者当前 Session
检查拟议的委托。双方都须具备有效的人类账号、匹配的身份绑定和有效的工作区成员资格。
审阅者可以离线。整个流程无需教学角色、代码或 Run。

- 当前任务必须属于发起人，版本和全部输入都要按原顺序匹配。即使只改了标题，只要
  版本递增，就需要新的委托意向。
- 任务存储格式 2 支持二进制附件。仅无附件的手动格式 2 任务可同时省略附件来源及
  附件工作区。格式 3 还会核验文本清单和编码。
- 只要配置了附件根目录，空任务也要核验原目录。预检按稳定顺序加锁，核对每项附件的
  所有者、指定版本和实际字节。已有新版不影响完整的旧版，也不能用新版替代指定版本。
- 返回成功前再次核对任务、SQL 来源、审阅者、已配置的根目录和所有者权限。最后用
  同一次数据库取时检查 Session 和委托意向是否仍然有效。

预检在事务提交后只返回 `Ok(())`，不查询账本，不发放权限或可复用回执，不返回正文，
也不修改任务。预检结果无法证明某条委托当前有效或已撤销。正式签发必须在自己的事务中
重新核验，并在后续命令间持续绑定原始 Source 和根目录。

## 运行边界

独立的 [R1a／R1b／R1c 账本](review-delegation-store.md)保存可信意向／历史，可固定 SQL 来源，
支持所有者凭会话查看和撤销元数据。[R1e](review-delegation-store.md) 在独立账本中核验所有者会话并签发委托。
R0 仍为纯契约。[R2a](review-delegation-store.md) 在每次共享读取时核对指定审阅者的当前会话和原始委托。
[R2b](review-delegation-store.md) 须由所有者明确邀请，指定审阅者可以提交一份独立意见，所有者可查看当前有效的意见。
[R3](review-delegation-store.md) 另行记录所有者对审阅通过版本的明确接纳。
0.7.5 的 [R4a](review-http.md) 为指定的两名参与人提供独立 HTTP 接口。
R4b1 用宿主原有存储检查分享条件，预检不创建委托。

R0 不进行 IO、取时、身份分配、Session 检查、持久化、授权签发／撤销、共享读取、Review
写入或 Task 接纳。不增加 SQL schema、HTTP／SDK／UI／宿主接线、监听器、联邦或部署权限。
所有者接纳命令把原始 source 事务、当前 actor Session、双方有效人类账号／incarnation 和成员
资格、精确 Task 所有者／revision、全部 Artifact 所有权／字节及当前授权／撤销检查，一起
保持到最终确认。共享读取、独立归属的 Review 与所有者接纳是不同权限。旧私人 `Approved`、
复制授权或元数据匹配不能制造权限或早先回执；未知送达不等于回滚，也不允许重试。
在[当前功能网络](current-capability-network.md)中，R0 本身不授予访问权，WK07 需要另行签发。
WK09 和 WK10 分别记录人工意见与所有者决定。WK08 的通用规则验收仍待实现。

## 定向检查

```bash
cargo test --manifest-path engine/Cargo.toml --locked --test review_delegation_intent_tdd
node --test scripts/tests/reviewDelegationIntent.test.mjs
```

这些选择纯契约／结构回归，不代表真实 Session、PostgreSQL 授权、跨用户字节读取、共享
Review、接纳、浏览器或局域网部署验收。

R1d 默认回归运行 `cargo test --manifest-path engine/Cargo.toml --locked --test session_review_delegation_preflight_tdd`
和 `node --test scripts/tests/sessionReviewDelegationPreflight.test.mjs`。独占 PostgreSQL 验证
另见[测试指南](testing-guide.md)。
