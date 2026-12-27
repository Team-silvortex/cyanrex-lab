# Cyanrex 下一代架构书

长期架构提案 v0.5 · 初稿 2026-09-27 · 历史实现对照 2026-10-03 · 功能网络校准 **2026-12-27**

目标仓库：`Team-silvortex/cyanrex-lab` · 本轮不重置 Cyanrex 软件版本线。

**Cyanrex 是本地优先的去中心化协作平台。** 一个人可以独立工作，也可以和其他成员建立工作区、会议室和自治组织。通用界面使用组织自定的称谓。教师、学生和 eBPF 课程保留在教学范例中。

**0.8.8 进展。** [独立工作身份与自治小组](work-groups.md)把下面的共同成员模型落实到一台可信电脑。身份由本人保管，组内资格独立授予，代言可单独终止。小组档案以明文留在宿主，只有具名成员明确接受后才完成交接。更广泛的组织和恢复模型仍为设计目标。

## 2026-12-26 共同成员、组织自治和 LeseLang

[Space 设计书](https://chatgpt.com/space/page_df9d171ac64c819198eda0399c8929ed)记录了成员自治、群体自部署和可选云分身的设计决定。[第五次功能网络校准](current-capability-network.md)分开记录 v0.8.8 标签、后续本机架构回归与待实现设计。早期作为 Nuis OS 工作协作环境前身的设想保留为历史背景。

| 从用户的问题定位设计 | 张量坐标与当前边界 |
|---|---|
| 没有平台账号，一群人能否自行协作？ | ID08 独立身份可以在可信本机加入小组。WK12 本人交付另用工作区会话。OP05 多设备自部署待验，ID07 只管可选产品资格 |
| 谁能在设备全丢后恢复身份？ | ID09 默认仅本人。ID10 由本人事先另开多人独立找回 |
| 找回了身份，还能读哪一版？ | WK13 个人保管、WK14 逐版核对可读性，分别评估身份和资料的永久丢失 |
| 组织管理员换人后谁能继续查阅？ | OR05、OR06 已验小组明文档案逐份试读和接任。组织加密资产的授权与实际解密仍要分别核对 |
| 哪些资料可给云分身？ | CT01 可替换托管、CT02 可选 Pro 关联、CT03 按资产授权。CT04 备份、CT05 同步、CT06 迁移分别验收 |

这 16 个原设计坐标中，ID08、WK12、OR05、OR06 已有上述局部实现。新列 OR07、OR08、WK16 记录入组、发言委托和原操作回执。两个自治小组持续同一段讨论（MS06）仍待验证。

### 群体自部署是协作主线

**设计目标。** 一群人应能在自己选择的设备和服务器上，从零建立并长期运营一个组织。即使所有成员都没有 Silvortex 账号，组织也能自行吸纳成员、制定规则、组织会议、交付资料、撤销权限和交接档案。个人、组织和联盟都可以选择自己的部署方式。

| 在哪里工作 | 谁决定协作规则 | 断开 Silvortex 后 |
|---|---|---|
| 个人设备 | 本人选择工作身份并保管私人资料 | 可继续本机工作。已在本机的资料不要求产品登录或续订 |
| 自部署组织 | 群体管理本方成员、角色、会议、任务和存储 | 只要成员能访问自管服务，就能继续协作，包括邀请新成员和更换负责人 |
| 多个组织共同工作 | 各方分别确认代表、共享范围、保管方和退出条件 | 各方通过自行选择的连接协作。无需官方成员目录、中央审批或共同订阅 |

**规模扩大时**，由群体按需增加容量、分配管理职责，或与其他自治部署联合。成员名册、权限判定、共享记录和恢复能力留在参与方控制范围内。[云分身](#云分身与可替换的托管服务)可以自托管。Silvortex Pro 的槽位限制只适用于它提供的托管服务，不限制自部署组织的规模、成员数或合作关系。

**首轮验收建议。** 保持局域网连通，从一套从未登录过 Silvortex 的新部署开始，禁用外网。创建组织、邀请两名成员、讨论纪要、交付指定版本、更换负责人、撤销旧委托，重启后核对档案和权限。全程不需要官方账号、在线激活、官方中继或模型服务。
再单独切断通往自管服务的连接。个人可继续写作，共享结果应标为待核对。重连后检查原回执和现行授权。这个场景检验部署独立性，大规模容量与故障恢复需另行实测。

### 从个人工作开始

**WK11 已验证的范围。** 从登录页打开[本机草稿](editor.md#本机草稿)并完成离线准备，无需登录或配置模型即可保存纪要，断网重启后在同一浏览器配置解锁原修订。中断的候选版本仍需用户核对。该入口为 E120。
从普通任务页转入需要显式导出、确认导入和另行保存（E100）。E101 的首条实现见[交付一份本机正文](editor.md#交付一份本机正文)。0.8.8 支持本人留存所选版的单项副本，并在宿主确认交付和只读核对原版。代表他人交付尚未开放。
断线时应能继续私人工作，清楚区分本地改动、最后确认的共享状态和未知结果。重连先核对原记录。长期可靠性需要断电、断网、恢复与撤销演练。

本机资料库 FL06 和草稿 WK11 各有自己的页面会话（WK15）。FL07–FL10 将可交换的引用、会话快照、私有上传和原件授权分开。收件人确认后由浏览器保存原件（FL05）。[开发顺序](development-order.md)列出断线和撤销用例。

### 产品资格与工作身份

个人使用同一个客户端，今天以自己名义写纪要，明天受甲组织委托审阅，也可以在乙组织以独立成员身份参加会议。切换身份时，界面要能说明**我以谁的名义，在什么任务上，依据哪份授权做什么**。

| 问题 | 由谁回答 | 边界 |
|---|---|---|
| 这份产品可以使用哪些服务 | 未来的 Silvortex 产品认证，类似产品序列号 | 订阅本身不授予资料或任务权限。另行建立的 [Pro 云分身关联](#silvortex-pro-云分身)可授予指定资料的访问和解密权 |
| 我以谁的名义参加工作 | 个人或组织持有的工作身份，必要时附带代表授权 | 可以独立于产品账号向任务方出示证明。选择某个身份不会自动获得成员资格 |
| 这次操作能否生效 | 该任务认可的成员、资源和动作规则 | 按目标组织、任务、修订和当前授权核定。甲方的角色不能带入乙方 |

**本机解锁**只打开一份私人副本。产品认证与工作认证是两套独立关系，草稿口令不充当其中任何一种。
现有 `/auth/login` 仍服务于当前部署。已有[成员与角色模型](../../engine/src/models/collaboration/identity.rs)和[会话命令](collaboration-session-commands.md)可用于后续核对。它们尚未实现跨组织的自主工作身份。

### 本地协调器

建议让本地协调器保留每次工作的上下文。私人写作无需联网。用户决定交付时，先展示所选身份、被代表方、目标工作区、任务及确切修订。改变任何一项都要重新核对。离线时只能显示上次确认的共享结果，不能把本机保存当成对方接收。重新连线后先核对原结果和现有权限。

[本机草稿](../../frontend/src/features/tasks/localDraft/coordinator.ts)和[本机资料库](local-files.md)网站版各自创建一个[本地协调器](../../frontend/src/features/personal/coordinator.ts)。两者共用锁定、解锁、修订切换和中断恢复逻辑，分别使用独立的数据库、加密上下文和解锁状态。资料库保存清单，原件关联只在当前页面有效。

页面负责内容编辑和用户确认。[页面会话](../../frontend/src/features/personal/useRecordSession.ts)统一处理重开、忙碌状态、离页锁定和迟到的结果。离页时草稿页立即隐藏并清空编辑器。资料库只在普通的未保存编辑页保留临时选择的文件，且要求没有打开提示框，也没有正在处理的记录操作。

锁定立即使旧操作失效。浏览器已开始的读取可能稍后才结束，返回的旧数据不会进入新页面或触发下载。生成正文交付副本后，协调器在下载前再次核对原修订。[记录层](../../frontend/src/features/personal/record.ts)与 [IndexedDB](../../frontend/src/features/personal/indexedStore.ts) 在同一事务中核对旧记录并写入，再独立读回确认。写入结果不明时重开核对。该流程不需要守护进程或工作凭证，也不涉及跨节点写入。改动后可运行[本机与工作区检查](testing-guide.md#local-workspace)。

可借鉴 [Holochain Conductor](https://developer.holochain.org/resources/glossary/#conductor) 在设备上组织多个应用与身份上下文的做法。
[W3C DID](https://www.w3.org/TR/did-core/#authentication) 和 [可验证凭证](https://www.w3.org/TR/vc-data-model-2.0/) 分别提供身份验证和资格出示的参考。
[Matrix 房间规则](https://spec.matrix.org/latest/rooms/v12/#authorisation-rules) 可供设计局部授权，[Fabric 背书策略](https://hyperledger-fabric.readthedocs.io/en/latest/endorsement-policies.html) 可供研究多方共同批准。上述参考均未引入运行时依赖。私人写作无需全局账本。

### 工作身份的建立与恢复

**设计约定，尚未实现。** 工作身份是协作中可持续使用的虚拟身份。持有者可以更换设备，同一设备也可以服务多个身份。
身份用来证明谁在行动。私人资料、组织档案、设备配对分别管理。恢复工作身份不会自动恢复任何一份资料的解密能力。

**全部设备遗失时，由本人提前决定恢复方式。**

| 遗失前的设置 | 可用的恢复途径 | 哪些条件不足以找回 |
|---|---|---|
| 仅本人，默认 | 本人使用单独保存的离线恢复凭据 | 凭据也丢失，即使产品账号可用也无法接管旧身份 |
| 本人另行开启多人独立找回 | 保留本人途径。即使本人凭据丢失，达到约定人数的指定协助者也可共同找回 | 确认人数不足、使用失效名单、重复计入同一人或拼凑不同申请的确认 |

开启前应显示协助者和所需人数，明确提示**达到人数的协助者可以共同接管该身份**。不能在丢失后临时指定人选。
恢复资格本身不授予资料阅读权。取得身份控制权的人可能凭该身份申请访问，资料保管方仍需核对新设备和当前权限。

**建议流程。** 本机创建身份时可先独立工作。加入组织时，由对方核对身份并建立本地成员关系。现有 [PrincipalRef](../../engine/src/models/collaboration/references.rs) 包含身份管理方和主体编号。同名、相同产品账号或[设备配对](federation-node-identity.md)都不能合并两方记录。
旧设备仍可用时，单独确认新设备和退役设备。全部遗失时，按事先设置恢复，替换遗失设备的授权。各方分别确认变更，未确认时标为待核对。若无法证明连续性，可新建身份并重新受邀，保留旧署名和历史回执。

### 资料由谁保管

**设计约定，尚未实现。** 作者、代表方和资料保管方可以不同。个人管理私人资料的加密和备份。组织决定本方档案由谁保管、如何交接和恢复。
**资产归组织，加密和解密权限落实到具体管理员的个人工作身份。** 每份授权应能指明哪位管理员、代表哪个组织、能对哪些资产执行什么操作。同一人管理甲乙两个组织时，分别核对两份授权。岗位名称、共用账号或服务器本身都不能替代具体持权人。

| 资料 | 谁能查阅 | 换人或退出时 |
|---|---|---|
| 本机私人笔记 | 由个人决定。组织职务和产品资格均不赋权 | 仍需可用副本和解锁条件。现有[本机草稿](editor.md#本机草稿)口令无法重置 |
| 甲组织托管的档案，包括保密会议归档 | 甲的现任最高管理员可查阅全部甲方托管资料。其他成员按具体授权查阅，普通管理角色不自带全量阅读权 | 作者离开后甲仍能交接。最高管理员换任时，应让继任者可读留存档案，停止向前任提供新访问 |
| 甲乙联合任务 | 交付前标明由谁保管、各方能看到哪一版。若双方各存一份，则各自最高管理员可查阅本方托管的副本 | 一方结束合作不抹除另一方已合法接收的副本。上级组织或联盟不能凭隶属关系读取下级档案 |

最高管理员的查阅权仅限本组织托管范围，不包含以作者名义签署、接管成员身份或解锁其私人副本。行使查阅权仍需有效的解密途径。任命新管理员无法重建已遗失的解密材料。撤销无法收回已读明文或已导出的副本。
建议将查阅记入组织可核对的记录。即使前任在换机后找回了自己的工作身份，组织仍按当前授权核定查阅权。身份互认、密钥保管和离线撤销的具体机制仍待设计。

### 组织自定交接规则

**组织决定由谁持权、需要几人同意、是否安排替补以及愿意承担哪些风险。** 单人管理、多人分别持权和共同批准都可作为配置选项。平台不预设强制人数，不代选继任者，也不保留替组织解密的通用凭据。

**建议先提供交接预演。** GUI 和 Lese 都能提出同一个问题：“如果现在撤掉小林，这批档案还有谁能打开？”预演只读，在操作者权限内按资产和版本列出影响，不读取正文。组织可以自行决定哪些风险只提示、哪些操作需另行批准。

| 已知情况 | 应显示的结果 | 组织可以做什么 |
|---|---|---|
| 撤销后没有其他已知持权人 | 列出可能失去访问途径的档案 | 另行授权、按本方规则继续撤销，或另做安排 |
| 小周已有授权，尚未验证 | 已授权，恢复能力待验证 | 由小周用自己的身份在自管环境中试读指定版本 |
| 试读成功 | 标明验证过的版本、时间和责任人 | 留存回执。其他版本、附件或备份分别核对 |
| 自管节点不可达，或授权已变更 | 状态待核对，不能沿用旧结论 | 重新核对权限与原操作回执 |

风险提示本身不赋权，也不应妨碍按组织规则紧急撤销。撤销最后一份已知授权提示的是风险，不能据此断定资料已永久丢失。

### 允许永久不可恢复

**个人和组织可以选择不另设恢复途径，并承担相应后果。** 创建身份、加密归档或移除最后一条途径时，建议明确显示哪些身份、版本和附件可能永久失去。不得暗中为平台、最高管理员或托管方保留通用解锁手段。

| 情况 | 应如何说明 |
|---|---|
| 服务离线、确认人数暂时不足、一次解锁失败 | 目前无法核实或解锁。保留原记录，不宣告永久丢失 |
| 仍有事先授权的独立途径 | 显示其确切范围。例如云分身仍能读第 4 版正文，但不含附件，也不能据此接管工作身份 |
| 工作凭据永久遗失，全部身份恢复途径均已失效 | 原工作身份无法找回。可以另建身份、重新受邀，不继承原授权，不改写署名 |
| 只剩密文，所有有效解密和恢复途径均确认永久丢失 | 该版本无法解密。重置产品账号、重新任命管理员或更换云服务均不能还原正文 |

身份和资料的结果要分别判断。本人可能找回身份却丢失原稿，也可能丢失身份而保有独立副本。无法盘点外部备份时，只说明已核对的范围。不可恢复不触发自动删除或覆盖。

### 凭证遗失的影响

**越容易丢失的凭证，单独依赖它的资料就应越不重要。** 重要性由资料保管方按损失后果判断。公开章程也可能必须长期保存，短期便签也可能涉及隐私。分别评估丢失后能否恢复，以及被别人捡到后能读到什么。

| 例子 | 凭证遗失 | 凭证被他人取得 |
|---|---|---|
| 临时会话和可重建的个人偏好 | 可重新开始，最多损失当次进度 | 只影响该会话的有限范围，不能据此变更恢复方式或调取重要档案 |
| 个人长期保留的原稿 | 本人能在原设备之外验证备份和解锁途径 | 获准解密的云账号若被接管，授权范围内的备份也有泄露风险。未关联的原稿仍须隔离 |
| 组织正式档案 | 在作者和前任管理员的设备都不可用时，按组织预留的途径演练交接 | 敏感查阅应重新确认当前权限与操作者。前任的旧会话、个人恢复凭据均不能单独取回档案 |

**建议验收。** 先移除原设备，实测能否恢复指定版本。再只提供一份遗失的日常凭证，核对其权限上限。副本和唯一解锁材料若只在同一设备，丢机时会同时失去。现有单槽草稿仅确认本机写入，即使记得口令，丢失唯一副本也无法还原正文。恢复方案可参考 [NIST SP 800-57 第 1 部分附录 B](https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-57pt1r5.pdf#page=148)。

**交付示例。** 私人纪要写到第 4 版，只交付第 3 版。界面和 Lese 都应先说明“第 3 版将由甲组织保管，甲组织最高管理员可查阅”。交付后核对甲方回执。第 4 版、私人历史和解锁材料仍留在个人侧。组织托管的会议在记录开始前就应显示相同的可见范围。

**联合验收场景。** 全部设备遗失期间，甲撤回审阅委托，乙保留独立参会资格。找回后先核对原提交回执，拒绝用旧委托补交。乙单独确认后可继续参会。甲的最高管理员仍能查阅已归档的第 3 版，不能取得私人第 4 版。没有个人备份时，找回身份也无法据此重建第 4 版。

技术参考见 [W3C 身份恢复](https://www.w3.org/TR/did-core/#did-recovery)、[验证关系](https://www.w3.org/TR/did-core/#verification-relationships) 和 [IETF 群组访问控制](https://www.rfc-editor.org/rfc/rfc9750.html#section-6.4)。恢复默认值和最高管理员的查阅范围由 Cyanrex 自行定义。

### 参加组织和代表他人是两种关系

- **ID06** 让人、AI 和组织都能成为成员。以同一份成员名册、角色和资源规则决定参与范围。保留来源与责任记录，显示名称与模型选择不赋权。
- **OR01、OR02** 允许组织同时加入多个组织，保留内部自治。各方分别定义层级、称谓、角色、资源范围和具体动作。归属默认不传递权限，循环关系不增加权限。退出一个联盟不应影响另一份独立的成员关系。
- **AI07、MS05** 区分个人委托与独立参会。个人 Copilot 可绑定账号或明确授权的应用。目标是让用户自行决定是否通过 Lese 持续委托几乎所有应用操作，并能随时接手。独立参会时使用自己的角色，自动操作还受宿主授权约束。每次记录由谁、代表谁、依据哪份授权作出变更。

例如同一位助手受托整理私人笔记，同时也是会议成员。群里请它发纪要，不能据此取得私人草稿。撤销代办后，它仍保留独立的参会资格。已经披露的副本需另行处理。

**待裁定。** OR03 提议让组织预演和修订章程。OR04 涉及联合工作区的代表任期、替换与共同决策。是否采用表决、会签或其他方式，以及跨会议室记忆的共享条件，仍需共同设计。

### Lese 是原生交互协议

LeseLang 是 Silvortex 的公共技术底座。Cyanrex 应同时设计 GUI 与 Lese 的操作描述、授权、可观察结果和人工接手方式（**UI08**）。应用掌握协作规则。通用的操作描述、核对与接手机制可反馈给 Lese。模型与厂商由使用者选择。

**UI09** 让用户从模板开始，按需展开角色、动作、作用域和期限。Copilot 可在获准读取的范围内生成差异预览。没有模型时也能手动完成配置。手动编辑与委托修改应遵循同一套规则。权限扩大须由有权者决定，旧预览不能覆盖后来的手动改动。

长期检验是让未经 Cyanrex 专门适配的客户端只凭已公开的 Lese 契约和应用自描述，在两种语言下完成同一项有界编辑，识别拒绝并交还控制。Kyuubiki、Viento Studio、Gewyvern、Suzaku-map 和未来的 ns-nova 各自验证适配，跨产品验收单独记录。

### 云分身与可替换的托管服务

**设计约定，尚未实现。云分身是本人在云端的延续，权责归本人。** 同一个人在桌面、手机或云分身上使用同一工作身份，组织只认一份成员关系。启用分身不增加会议席位，也不产生独立的机器人身份。关闭分身后，原有工作账号和自部署协作仍可继续使用。

个人或群体可以自建、扩展或更换托管服务。例如小林可以在自家的 NAS 上运行兼容服务，甲组织可以只在内网提供托管。即使组织和分身用同一台服务器，停用分身也不应撤销成员身份。自托管无需 Silvortex 账号、官方注册中心或 Pro 许可。

**关联生效后，本人的云账号也有权访问、解密获准的资料。** 个人账号、工作身份关联清单和私人数据均属用户隐私。提供存储空间或运维服务本身不赋予解密权。各组织只能核对与本方协作有关的身份和授权。

#### 托管服务如何扩展

**建议公开一套带版本的托管接口和兼容性样例。** 本地协调器负责核对工作身份、委托、资产范围及回执。托管服务只声明自己能提供哪些操作和容量。GUI 和 Lese 通过同一接口配置，无需按厂商重写协作逻辑。

| 需要验证的能力 | 接入和退出时的要求 |
|---|---|
| 接入自建服务 | 可手动指定服务，核对身份、接口版本、容量和支持的操作。只支持备份的服务仅开放备份，不自动改用其他云 |
| 备份和恢复 | 按版本存取所选内容和清单，核对回执。提供可在原服务之外读取的导出格式，明确解锁条件和缺失项 |
| 增量同步 | 区分新增、变更和删除。授权按具体人及资产核定。服务不可达时保留本机变更，不静默转交其他服务 |
| 迁移和撤销 | 单独确认目标服务和范围，迁移选定版本，核对新服务上的内容，再处理旧关联。旧授权、会话和待执行操作不能直接复制过去 |

**建议验收。** 在无法访问 Silvortex 的网络中，用两套独立实现完成同一份纪要的备份、迁移和换机恢复。关闭原服务，验证目标副本、附件清单和原署名。再关闭全部托管服务，确认自管组织仍能接纳新成员、撤销授权并继续工作。若迁移中断，保留最后确认的副本并显示未完成项。

#### 个人与组织资产的授权

**个人换机。** 本人允许云账号备份并解密私人纪要第 4 版正文，排除录音、附件和后续修订。即使原设备全部丢失，只要能在新设备上证明对该云账号的控制，关联和授权仍有效，就能读回已备份的正文。工作身份的控制权按原恢复规则另行核对。云账号不能凭资料授权代签审阅意见。

**组织资产的云分身。** 管理员以自己的身份为获准的组织资产启用分身。即使采用企业账号，组织仍要明确授权到人。先核对管理员对资产的加密、解密权限，再核对组织允许同步的范围和本人选择的范围。只有双方都允许的部分进入该管理员的云分身，保管责任和资料归属保持不变。
每项操作都要能追溯到具体责任人、所代表的组织、实际操作者、授权和资料范围。助手通过 Lese 执行时，也保留委托关系。组织内的责任记录只需本方认可的成员标识，避免暴露个人云账号、其他组织关系或无关正文。

**交接示例。** 甲组织将第 3 版档案从小林交给小周。常规交接可以先授权小周本人，确认小周能在自管服务上读回第 3 版，再撤销小林对该档案的授权及其分身后续访问。小周可自行决定是否按授权另行开启云分身。小周不会获得小林的账号、私人第 4 版或乙组织身份。历史回执仍保留当时的责任人。

**建议的关联规则**

| 环节 | 操作和边界 |
|---|---|
| 关联 | 核对托管服务、分身所属个人、工作账号及范围。关联多个身份后，各份成员关系、角色和委托仍然独立 |
| 选择资产 | 可按账号、组织、任务、资产、版本、附件、期限和动作逐步细化。列明哪些资料云账号能解密，哪些会持续同步。组织托管资料还须满足组织的授权规则，最高管理员查阅档案和将档案复制到个人云空间需分别授权 |
| 委托管理 | GUI 与 Lese 使用同一规则。个人助手可按持续委托预览差异、执行并核对结果。例如“持续备份我的会议纪要正文，排除附件，月底停止”。管理备份规则、让模型阅读内容和扩大授权分别核定 |
| 撤销和换绑 | 撤销生效后停止该关联的新传输和解密。旧队列、授权和回执不能沿用到复用该槽位的新账号。区分撤销访问、删除云副本和本机删除，已导出的明文无法收回 |

建议只同步必要的身份资料和关联证明。用于建立关联的工作凭据、工作身份恢复权、代签权和组织角色均不随资料授权转移。需要长期可恢复时，建议另留一条独立于云服务的途径。密钥保管、服务端可见的最少元数据和账号找回后的再核验机制仍待设计。

**建议分别开启两种能力。**

| 选择 | 用户得到什么 | 需要核对的结果 |
|---|---|---|
| 备份 | 可在保留期内取回指定版本 | 先确认该版所有选定内容已保存。恢复时先生成独立副本，核对后再决定是否替换原件 |
| 同步 | 多台设备继续处理同一项工作 | 记录双方上次确认的共同版本。离线分头修改或一端删除、另一端修改时保留差异，不按设备时钟覆盖 |

本机写入完成、云端备份完成、另一台设备已接收、工作区已接纳需要四份不同的证据。同步删除不能顺带清除保留期内的备份。停止同步、清除云端历史和删除本机副本应分别确认。
换账号时暂停原账号的传输，原队列不能投递到新账号。服务中断或额度不足时继续本机工作，显示上次确认的云端版号。
已有[本机草稿](editor.md#本机草稿)仍只在本机保存。其 JSON 导出含明文，不直接用作云端备份。可对照 [Syncthing 的版本保留说明](https://docs.syncthing.net/users/versioning.html)区分同步与历史恢复。

#### Silvortex Pro 云分身

Silvortex Pro 是可选的托管方案。个人账号由本人掌控。用户可用工作凭据将多个工作账号关联到 Pro 账号，在槽位上限内自行选择同步哪些身份和资产。订阅变化不改动工作身份、成员资格和本机副本。

建议每个不同的工作账号占一个槽位。增加设备、增选文件或同一账号换凭据不重复占位。满额时保留原关联，由用户选择如何处理。具体槽位上限、订阅结束后的导出期限、额度与清理规则待定。

## 2026-12-24 从讨论到共同完成一件事

**设计目标**是让人和受邀的模型助手在自托管工作区内围绕同一份工作协作。用户可以只讨论和交付会议纪要，也可以选择代码、课程材料或报告。
eBPF 教学继续作为领域范例。平台承担身份、会话、任务、版本和决定的管理。客户端面向多种系统，插件按实际操作环境声明能力。

12 月 24 日的[历史清单](https://github.com/Team-silvortex/cyanrex-lab/blob/da100393fe6a9cb7c013aad6e40ec62fb62e4750/docs/current-capability-network.json)以 v0.8.4 和另列的本地 Lese 接手样本为依据。下文保留各阶段当时的事实与判断。

**先区分三个起点。** 从普通草稿出发，E014 缺少工作区保存。默认私有任务页仍缺邀请入口 E083。后续版本另有显式配置的邀请入口 E158。
如果已经拿到保存的版本，显式接入的审阅路由能通过 E062、E063、E064 完成人工邀请、独立意见和所有者接纳。接纳记录不会改变任务状态。

| 使用者关心的问题 | 目前能到哪里 | 还要作出的决定 |
|---|---|---|
| 我在和谁一起工作 | 可选审阅路由在同一权威下支持逐人邀请、活动记录和文字会话 | 谁管理成员，离开后能否重读旧内容，是否需要独立于分享的会话 |
| 同事看到的是哪一版 | 已保存的任务能固定修订、附件和原始字节。普通草稿停在本地 | 从哪个入口保存和邀请，怎样核对丢失的写入回执 |
| 谁可以替我做事 | Lese 0.5.1 只能操作已授权的草稿控件。独立 BYOK 宿主一次处理一项文本 | 哪些动作可登记，何时要求确认，接手后怎样识别已经完成的步骤 |
| 另一台设备凭什么读取 | 两端配对后还要按参与者与分享逐页授权。同一人的副本仅支持读取 | 谁能授予跨权威访问，撤销多久生效，离线时怎样呈现证据不足 |

**交互原则。** 默认只显示当前讨论、正在处理的内容和一个明确的下一步。需要作决定时再展开目标版本、收件人、模型将看到的内容与可撤销范围。
用文字区分本地草稿、已保存、已分享、审阅通过与已接纳。接手时保留已发生的编辑，并标明仍未核对的结果。

**候选验收。** 一位所有者分别邀请两人审阅同一份会议纪要。三人独立登录，每人只看到自己有权看到的内容。
撤销其中一份，另一份继续有效。所有者只接纳自己选定的有效意见。换版、断线和进程重启后核对同一回执，无法确认时停止写入。
这一场景不依赖模型、插件执行、代码或远端节点。它尚未在默认入口完成现场验收。

可分别评估群组会话、厂商无关的模型协助、跨页面自动化，以及独立节点之间的协作。自动发现、直连和自托管加密中继仍受各自授权与可用性约束。
这些选择尚未排期。模型引导、节点指纹、插件描述和运维身份各自有明确用途，均不能替另一方作出审阅决定。

## 2026-11-13 新增联合方向

[提案 #4](https://github.com/Team-silvortex/cyanrex-lab/issues/4)将目标扩展为独立运营的节点与工作区，
局域网优先发现和直连；直连失败时使用明确配置的自托管加密中继。
设计不依赖唯一官方中心，也不产生全局教师权威。[联合契约与阶段](federation-discovery.md)
区分未发布的纯 F0 候选筛选，以及后续身份证明、配对、穿透和工作区授权。
本补充不改写历史基线，也不表示后续连接已经实现。

## 0. 范围、依据与关键决定

本书基于 `Team-silvortex/cyanrex-lab` 的 `main` 快照：`f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d`，提交日期 2026-09-25，版本 0.4.3。核查包括架构与状态文档、Rust 路由/服务/领域结构、SQL 迁移、Runner 与 Agent 协议、模块清单、SDK 稳定策略及前端依赖/功能边界。此次为静态核查，没有启动特权 Engine、访问已有数据库或重跑应用测试。

新定位来自本次用户明确要求：把 eBPF 教学系统的通用能力提升为 Identity、Workspace、Artifact、Task、Run、Review、Event、Capability、Agent 等协作模型。教学模式继续作为首个正式领域包，既有工作流不因重命名而消失。

本书中的目标模型、模块、API 路径、协议及阶段编号均为提案。Lese、yalivia、ns-nova 与其他 Nuis 工具链本轮未单独核查；集成点表达所需契约，不代表已有接口或实现。

建议确立六项决定：

1. **Workspace 成为协作与授权边界，身份不再绑定终身 teacher/student 角色。**
2. **Artifact、Task、Run、Review 分开建模。** 工作目标、内容版本、一次执行和一次判断不能合并成一个 attempt。
3. **AI Agent 与执行节点分开。** 现有 Runner Agent 是节点执行客户端，不自动等同于具有规划能力的 AI。
4. **通用控制面保持无特权，领域执行由独立执行环境承担。** 首期保留显式 legacy 本地模式，逐步完成实际进程分离。
5. **核心状态与业务事件可持久恢复。** 现有事件中心继续作为遥测能力，不能直接充当可靠工作流日志。
6. **先做模块化单体，再按运行与隔离需要拆进程。** 首期不引入分布式微服务或要求 Nuis OS 已完成。

### 0.1 当前施工位置与交付边界

截至 2026-10-03，Cyanrex 已从本书的初稿阶段推进到身份与资源准备层、以及本地任务内容编辑；
产品沿原有版本线到 0.4.9，不重置版本。本文保留初始 0.4.3 核查证据和长期提案，当前完整能力、
发布边界及验证记录分别以[项目状态](project-status.md)、[系统架构](architecture.md)和
[开发历史](development-history.md)为准。这里的更新不代表重跑应用验收或修改部署。

| 路线部分 | 当前实现位置 | 尚未交付的阶段目标 |
|---|---|---|
| C0 与 C-M1 | 核心类型、固定源码盘点和旧权限离线投影已进入 0.4.4 | 实际部署数据/降级来源/运行资源盘点及恢复演练，不可由源码推导 |
| C1 身份与授权 | 0.4.4–0.4.7 逐步具备身份注册、成员/部署策略、事务审计、持久 Session、生命周期命令、空库初始化和只读对账 | 现用 AuthService 接入、恢复和经审阅的单一写入权威切换 |
| C2-A 至 C2-F | 0.4.8 收录领域目录解耦、Task/Artifact/Review 存储及 Session 私人 Task/Artifact 命令 | 公共平台 HTTP/SDK 与界面闭环、旧 attempt 迁移和教学兼容投影 |
| C2-G 至 C2-J | 0.4.9 收录确切任务输入、Session 私人人工 Review、目录任务准入和 Draft 输入换版 | 分享/跨用户审阅、类型化证据/策略执行、Task 验收和真实用户协作 |
| 任务 payload 界面 | 0.4.9 收录的本地任务草稿持有可选文本；14 种语言配置，代码只是内容项之一 | 服务端内容元数据契约、公共授权适配、显式保存/冲突界面和端到端验收 |
| C3 至 C6 | 保留原本地 Runner、远程只编译 Agent 和内部 SDK 作为基础 | 持久通用 Run、业务流投递、隔离 Worker、AI 委派和生态集成都尚未形成闭环 |

身份与运维准备层的契约从 [ADR-001](collaboration-foundation.md)延伸至
[持久认证来源](collaboration-auth-source.md)、[会话协作命令](collaboration-session-commands.md)、
[显式初始化](collaboration-provisioning.md)和[只读对账](collaboration-reconciliation.md)。
这些组件已有自己的事务与失败边界，但没有切换现用登录、账号和教学数据库。

任务基础见[目录边界](task-domain-boundary.md)、[Task](task-instance-store.md)、
[Artifact](artifact-revision-store.md)、[Review](review-record-store.md)与各自会话命令。
0.4.9 收录的[准确任务输入](session-task-inputs.md)、[私人人工审阅](session-review-commands.md)、
[目录任务](session-catalog-tasks.md)和[Draft 输入换版](session-task-revisions.md)仍是准备层。
目录定义固定和私人意见不等于策略已执行，也不授予跨用户权限或验收 Task。
Task Schema 2 只允许全新独立命名空间安装，不自动迁移 Schema 1；内容发布与任务引用换版分开，
失败不能作为清理文件或盲目重试的依据。

[任务 payload 编辑器](editor.md)的主入口为 `/tasks/new`，`/editor` 进入同一容器。
内容只在页面内存中，下载不等于服务端保存；没有外部 LSP、项目文件系统或通用执行。
近期先完成一条私人、非教学的内容保存链路，再建设共享审阅和验收；详细顺序见
[下一阶段决策点](project-status.md#下一阶段决策点)。这一切不代表 C2 或 C-M5 已整体验收。

0.5.3 收录的 2026-10-07 [C2-O 草稿发布计划](task-draft-publication.md)补上严格 Rust 导入、
有界文本发布值和给定准确内容的清单映射；它不执行发布，不接入浏览器，也不改变上方历史版本记录。
同版收录的 [C2-P](session-task-draft-publication.md)提供内部逐步发布与内存确认前缀，
[C2-Q](session-task-draft-observation.md)只观察未知目标当前状态；
[C2-R](session-task-draft-checkpoint.md)另提供有界元数据检查点，解析结果仍只是数据。
[C2-S](session-task-draft-inspection.md)可另以显式工作区和当前 Session 检查一个检查点目标，
不要求原尝试仍存，但也不认证原调用者、原始字节或存储代次；它不替代 C2-Q 的原会话要求。
这些切片不构成持久意图日志、重启恢复或重试协议；Session 签发、部署接线和浏览器保存仍须单独审阅。

0.5.4 收录的 [C2-T](session-task-draft-intent.md)另加真实 Ready/零确认尝试的不可变意图登记，
记录绑定当前所有者与精确账号代次，并允许同一绑定的新 Session 读取；不恢复尝试或证明资源提交。
旧 C2-P 仍不依赖日志。0.5.4 收录的 [C2-U](session-task-draft-dispatch.md)通过消耗原尝试的
存活包装器，另行提供先确认 Unknown 步骤、再在绑定身份下共同提交资源/标记的路径；不升级
Schema 1，不从记录恢复包装器，重启恢复和公共保存仍须独立推进。

0.5.4 收录的 [C2-V](session-task-draft-journal-inspection.md)再单独提供当前 Session 下的 Schema 2
日志检查，返回完整已提交前缀计数及可选 Unknown 目标，不读取实际资源。新 Session 仍须匹配
精确所有者/账号代次；记录缺失或全步骤已记录都不复活包装器，也不授权重试或清理。

0.5.4 收录的 [C2-W](session-task-draft-journal-observation.md)再单独观察一个已记录目标，在同一
授权事务中读取实际资源并复验原完整日志/首次身份。不含正文的输出保留记录状态与当前元数据
结果的区别，不提供回执或恢复；C2-V 继续只读日志，公共保存与未知结果处理仍需独立推进。

后续 Linux 施工仍须遵守以下门槛：

1. 在进入实际数据迁移前补齐部署盘点：区分 PostgreSQL、文件和易失状态，保留已有改动，不把 C0 的源码盘点当作部署盘点。
2. 保持稳定身份、成员关系、显式部署权和单一写入权威；用教师、学生和管理员样例验证权限不扩大，不以名称替换充当迁移。
3. 先备份并在独立测试库验证恢复，再做 C-M2 的 attempt 离线转换；覆盖失败、通过后再失败、多修订评语和重复源码，只发布脱敏对账证据。
4. 公共适配、UI 保存和旧 API 兼容读分别验收。在线切换写入另行制定维护窗口、增量对账和回退方案，不能在现用库试迁移，也不能使用尽力双写。
5. C-M4 先用无内核加载的只编译 Run 验证持久化、租约、取消和恢复，再扩展通用执行；不把 Runner Agent 当成 AI Agent 或开放任意远程代码。
6. 每个阶段分别报告实际交付、数据/权限差异、测试证据和未通过项。真实内核与特权验收在专用环境进行，不拿教学或生产实例试清理、重置或故障注入。

施工范围以明确选定的阶段为限。本书不是删除旧表、扩大权限、停服、运行特权迁移或自动发布的授权。
配套设计与构建边界见 [Viento Studio 下一代架构书](https://github.com/Team-silvortex/viento-studio/blob/main/docs/NEXT_ARCHITECTURE.zh-CN.md)。

## 1. 初始架构与能力核查基线

本节固定描述 2026-09-25 的 0.4.3 源码；表中的“当前”“尚无”均相对于该历史基线，不代表
2026-10-03 工作树。后续已经实现的身份、任务、制品、审阅及编辑器能力见第 0.1 节和项目状态。

### 1.1 运行拓扑和模块边界

现有系统由 Next.js/React 前端、Rust/Axum Engine、PostgreSQL、本地 Linux 编译/内核工具、可选远程编译 Agent 组成。浏览器负责交互，Engine 同时承担认证、授权、持久化、业务和特权 eBPF 执行。源码层有控制/执行接口边界，但运行拓扑尚未完成无特权控制服务与特权执行服务分离。[C1][c-architecture] [C2][c-state]

| 模块 | 当前已核实能力 | 下一代归宿 |
|---|---|---|
| `frontend/` | 工作台、Monaco、学习/教学、事件、设置、结构化终端、四语界面 | 通用协作 Shell + eBPF/教学领域工作台 |
| `application.rs`、`routes/` | 按公共、认证、教师和 Agent 协议组织路由；Session/CSRF/角色守卫 | 传输适配与授权上下文，保留旧端点适配器 |
| `AuthService`、`ClassroomService` | 密码/TOTP、Cookie 会话、教师权威、邀请与接入发现 | Identity、Membership、Invite、Policy 服务 |
| `LearningStore`、`learning_catalog` | 五个内置实验、尝试、进度、自动反馈、教师评语、历史提交恢复 | 教学领域包 + Task/Run/Review 投影 |
| `ScriptStore` | 用户源码脚本与数据库/文件存储 | Artifact 与版本管理入口 |
| `EventBus` | 用户事件历史、实时队列、保留策略、未读/导出/删除、持久化 | 遥测/通知通道；可靠业务事件另建事务边界 |
| `RunnerManager`、`RunnerDriver` | 本地执行租约、配额、超时、诊断/补全、挂载查询与卸载接口 | 调度/租约服务 + eBPF 执行适配器 |
| Agent Registry/Queue/Client | 签名注册、心跳、领取、租约同步、取消、结果；探针和编译检查 | ComputeNode、WorkerSession、JobLease 与持久任务队列 |
| `ModuleManager`、`CommandDispatcher` | 声明目录发现、内存 start/stop、有限管理命令 | 扩展目录与通用语义动作注册表 |
| `sdk-js/`、OpenAPI | 类型化客户端、生成操作层、契约漂移与兼容性检查 | 继续作为正式兼容面；增量增加通用 API |

现有 CommandDispatcher 只有列出模块、启动/停止模块、进入实验四类命令；`RunExperiment` 返回 eBPF 工作区路径，不直接执行程序。模块 start/stop 只改变内存状态，清单发现不会运行模块代码。两者是通用化的基础，但目前不是通用自动化总线或可执行插件系统。[C3][c-command] [C4][c-modules]

### 1.2 初始数据模型及耦合点

| 当前实体 | 当前关键字段/事实 | 局限 |
|---|---|---|
| User/Session | `users.username` 主键；密码摘要、TOTP；Session 所属 username | 显示/登录名与持久所有者耦合，缺少通用 Principal ID |
| AuthRole | `Admin/Teacher/Student`；旧 admin 等价教师部署权威 | 角色由实例配置决定，缺少 Workspace 作用域 |
| LabDefinition | `id/position/title/summary/doc_slug/template_id`，实验规则在服务代码中 | 课程目录、任务模板与验收规则耦合 |
| LabAttempt | ID、username、lab/template、源码及摘要、执行成功/阶段、挂载证据、completed、自动反馈、评语 | 同时承载输入快照、运行结果与审阅 |
| TeacherFeedback | reviewer、comment、revision、updated_at | 已有乐观版本；当前保存的是最新评语，不等于完整修订历史 |
| UserScript | ID、username、title、script、创建/更新时间 | 可变内容记录，尚无独立不可变 ArtifactRevision |
| Event | username、时间、来源、类型、kernel/platform、严重性、颜色、payload | 公开事件无 event ID/游标；数据库虽有 BIGSERIAL，线上恢复契约未暴露它 |
| RunnerLease | runner_id、username、backend、开始/截止时间 | 是容量/执行租约，不能代表长寿命挂载归属 |
| RunnerAgent | agent_id、版本、隔离声明、能力、容量、健康、心跳 | 当前注册表在内存；能力自报不能替代实际隔离验证 |
| RunnerJob | job_id、kind、状态、目标/执行 agent、可选 owner、源码、结果、租约/期限 | 内存队列，重启不能可靠恢复正在执行的工作 |

这些模型可直接在领域结构和 SQL 迁移中交叉核对。现有数据库有用户、会话、事件、脚本、学习尝试及评语列；没有通用 Workspace/Task/Artifact/Review 表。[C5][c-learning-model] [C6][c-event-model] [C7][c-runner-job] [C8][c-migrations]

### 1.3 初始已有能力与禁止混淆的边界

- 本地 eBPF 工作台已有 Clang 检查/补全、bpftool 与部分 Aya tracepoint 路径、挂载管理和事件观察；源码断点是观测探针，不暂停内核程序。
- 本地 Runner 明确为 `shared_kernel`；配额、按用户命名空间和目录隔离不等于独立内核沙箱。
- 独立 Runner Agent 已支持 `control_probe` 和可选的只编译 `ebpf_compile_check`；不会远程加载 eBPF，不返回目标文件。`/ebpf/run` 仍在本机执行。
- RunnerDriver 已抽出执行、检查、补全、清单和 detach，但挂载验证、事件流、环境探测和编译设置仍有本机耦合，不能认为换一个 driver 就完成远程迁移。
- EventBus 有用户隔离、有界队列和历史恢复，但目前不是持久游标重放，也不是 exactly-once 协议。
- Engine 仍是单进程；挂载、模块、注册表、队列及部分降级状态不跨副本共享。已有数据库故障降级策略依服务/操作而异，不能一概当作可靠持久化。
- SDK/OpenAPI 是可用的内部契约；文档记录 63 个非 Agent 操作、77 项受保护命名路径。公共 Registry 发布、长期支持及制品验收不能由“源码版本为 0.4.3”推导。[C1][c-architecture] [C9][c-runner-agent] [C10][c-status]

## 2. 愿景、核心工作流与非目标

用户进入 Workspace，能够知道“谁在做什么、用哪份内容、在哪执行、产生了什么、谁确认过、下一步需要谁”。人类可以直接完成任务，也可授权 AI 分解工作、提出修改、调用计算资源和提交结果。

核心交互是：**建立协作空间 → 发布/引用内容 → 定义任务与验收 → 分配给人或 Agent → 在合适环境运行 → 留存证据 → 审阅 → 继续迭代。** Task 可以纯人工完成；Artifact 可以没有 Task；Run 可以有多个输入输出；这些关系不应被教学场景固定死。

Nuis OS 未来可把身份、资源与工具服务接入这些边界。现阶段 Cyanrex 作为可独立部署的软件交付，用普通浏览器和现有 Linux 计算节点即可工作。

非目标：

- 不在首期实现完整操作系统、通用云调度平台或企业聊天产品的全部功能。
- 不在通用内核写死 teacher/student、lab、eBPF、评分规则或课堂布局。
- 不因拥有 Agent 注册和能力字符串就承诺可以执行任意程序或提供多租户隔离。
- 不要求所有工作都通过 AI 完成，也不让 AI 对自己的输出默认拥有最终批准权。
- 不承诺任意分布式外部动作只执行一次、取消即回滚，或系统重启后自动恢复所有物理环境。

## 3. 核心抽象及关系

| 抽象 | 定义 | 关键边界 |
|---|---|---|
| Identity / Principal | 能被认证、授权和归责的主体；human、agent、service、machine | 稳定 ID 与登录名、显示名、认证提供方分离 |
| Workspace | 成员、策略、工作与内容的协作边界 | 同一主体可在不同空间具有不同授权 |
| Membership / Grant | 成员关系与具体动作/资源授权 | 全局部署权限独立于空间内工作角色 |
| Artifact / ArtifactRevision | 稳定内容身份和不可变版本；可为文档、源码、设计快照、数据、产物、报告 | 访问控制作用于逻辑内容；摘要不是访问凭据 |
| Task / TaskDefinition | 工作目标实例和可复用流程/验收定义 | 一个任务可有零到多个 Run，不等于一次运行 |
| Run | 固定输入、环境要求和执行契约的一次执行记录 | 重试产生新 Run，记录 `retryOf`，不改写历史 |
| Review | 某主体对确切版本/执行证据作出的判断 | 人工、规则和 AI 评估分开标识 |
| Event | 可关联到主体、空间、对象和原因的事实 | 业务事实、审计、遥测和通知具有不同保留策略 |
| CapabilityDefinition | 动作或技术能力的类型化定义 | 区分“允许做”与“能够做” |
| Agent | 以 Principal 身份工作、具有工具/委派策略的自动化参与者 | Agent 配置与一次工作会话分开，不固有管理员权限 |
| ComputeNode / WorkerSession | 提供算力/设备/工具链的节点与其当前连接 | Worker 运行任务；机器连通不证明环境可用或隔离达标 |
| EnvironmentInstance | 分配给工作负载的具体执行环境 | 所有者、生命周期、隔离和清理证据可追踪 |
| Lease / RuntimeResource | 短期执行权，以及运行后仍存活的资源 | Run 结束不代表挂载、容器、设备占用已经释放 |

特别区分两种 Capability：`Grant(action, scope, conditions)` 表示被允许的动作；`CapabilityOffer(name, version, limits, evidence)` 表示执行环境具备的技术能力。只有同时满足授权和技术条件才允许派发，不能根据节点声称 `ebpf.attach` 就给它或调用者授权。

## 4. 模块分层与部署边界

```mermaid
flowchart TB
    UI[协作 GUI / 领域工作台] --> API[API / 语义命令 / Lese 适配]
    AI[AI Agent / Viento / SDK] --> API
    API --> Policy[Identity / Workspace / Policy]
    API --> Work[Artifact / Task / Review 服务]
    API --> Runs[Run 编排与租约]
    Work --> DB[(事务数据库与内容存储)]
    Runs --> DB
    DB --> Events[Outbox / 业务事件流]
    Events --> UI
    Runs --> Gateway[Worker 协议与资源网关]
    Gateway --> Workers[执行节点与 EnvironmentInstance]
    Workers --> EBPF[eBPF 领域执行器]
    Workers --> General[构建 / 测试 / 仿真 / yalivia 适配]
    Domain[教学与其他领域包] --> Work
    Domain --> Runs
```

| 模块 | 拥有的数据与行为 | 明确不拥有 |
|---|---|---|
| Identity & Policy | Principal、认证关联、Membership、Grant、委派 | 源码执行、领域验收细节 |
| Artifact Service | 元数据、不可变版本、关系、可见性、内容保留 | Task 状态或执行调度 |
| Work Service | TaskDefinition、Task、依赖、分配、验收策略 | 节点内部运行生命周期 |
| Review Service | Review、版本条件、审阅者权限、判断来源 | 静默改写被审阅内容 |
| Execution Control | Run、资源选择、租约、取消、恢复与状态核对 | 直接在控制进程执行内核代码 |
| Worker Gateway | 节点身份、心跳、领取、结果、资源协议 | 根据 Agent 自报授予 Workspace 权限 |
| Domain Packages | 教学/eBPF/构建/研究等专属模型、视图、验证器 | 任意修改核心表、绕过核心授权 |
| Events & Projections | 业务事件投递、通知、读模型、搜索和遥测适配 | 用有损遥测推导已提交业务事实 |
| Integration Layer | Viento、Lese、yalivia、ns-nova、Nuis 适配 | 一套重复的身份/任务事实库 |

首期继续使用 Rust/Axum、Next.js 与 PostgreSQL，先在 `models/services/routes` 内抽出边界。可以保留一个通用服务进程；需要特权的执行器另起受管进程/环境。旧 Engine 一体模式必须标记为 legacy 可信本机模式，不能通过模块改名声称它已变成无特权控制面。

## 5. 关键数据模型与约束

### 5.1 最小核心表/记录

下表是目标 Schema 草案，不是对现有数据库的描述。

| 记录 | 关键字段 |
|---|---|
| `Principal` | `id, kind, displayName, status, createdAt` |
| `IdentityBinding` | `principalId, issuer, subject, legacyUsername?` |
| `Workspace` | `id, name, kind, policyVersion, revision, createdBy` |
| `Membership` | `workspaceId, principalId, roleRefs, status` |
| `CapabilityGrant` | `id, principalId, workspaceId?, actions, resourceScope, conditions, expiresAt?, delegatedBy?` |
| `Artifact` | `id, workspaceId, kind, title, ownerId, visibility, headRevisionId, revision` |
| `ArtifactRevision` | `id, artifactId, parentRefs, contentRef, digest, mediaType, schemaRef, createdBy, provenance` |
| `TaskDefinition` | `id, version, packageRef, inputSchema, outputSchema, workflow, acceptancePolicy` |
| `Task` | `id, workspaceId, definitionRef?, title, descriptionRef?, assigneeRefs, dependencies, inputRefs, status, revision` |
| `Run` | `id, workspaceId, taskId?, requestedBy, onBehalfOf?, agentSessionId?, inputRevisionRefs, executionSpec, environmentRef?, state, stateVersion, retryOf?, outputRevisionRefs` |
| `Review` | `id, workspaceId, targetRefs, reviewerId, reviewerKind, verdict, commentRef?, evidenceRefs, policyVersion, revision, supersedes?` |
| `AgentProfile` | `id, principalId, operatorId, adapterRef, toolPolicyRef, budgetPolicy, modelConfigRef?` |
| `AgentSession` | `id, agentId, workspaceId, taskId?, delegationRef, contextRefs, status, usage, startedAt, endedAt?` |
| `ComputeNode` | `id, machinePrincipalId, approvedOffers, labels, enrollmentPolicy` |
| `WorkerSession` | `id, nodeId, protocolVersion, credentialRef, epoch, health, reportedOffers, lastHeartbeat, expiresAt` |
| `EnvironmentInstance` | `id, nodeId, ownerRef, isolationKind, verifiedProperties, imageOrToolchainDigest, lifecycle, resetEvidenceRef?` |
| `RunLease` | `id, runId, workerSessionId, fencingToken, expiresAt, state` |
| `RuntimeResource` | `id, runId, environmentId, ownerId, kind, runtimeHandle, state, cleanupEvidenceRef?` |
| `EventEnvelope` | `eventId, schemaVersion, workspaceId, aggregateRef, aggregateRevision, actorId, type, occurredAt, recordedAt, correlationId, causationId, payloadRef?` |

时间字段只记录实际已知事实；导入旧记录时未知的开始时间、结束时间、执行节点或工具链版本保持 unknown，并记录来源，不能补造运行历史。

### 5.2 数据不变量

- 持久所有权使用 Principal ID；`username` 作为兼容身份映射继续保留。会话认证方案可先不变，不为引入 ID 强迫所有用户更换密码或 TOTP。
- 核心资源必须有 Workspace 或明确的实例级作用域。跨空间引用需要专门 Grant，不因为知道 UUID 就能访问。
- ArtifactRevision 发布后不可原地修改；编辑形成新版本。内容 blob 可按摘要去重，但权限不能跟着全局 blob 共享。
- Run 固定输入 revision、执行器版本与环境需求；结果输出也注册为 ArtifactRevision。自动检查成功与人工业务批准分别记录。
- Review 绑定具体版本。输入变化后可保留旧 Review，但不能把它展示为对新版本的批准。
- Task 状态、Run 状态、Review 判断各自独立。一个 Run 失败可以重试；Task 是否完成由其验收策略决定。
- Run 状态转换以 `stateVersion` 与有效 lease epoch 比较更新；租约失效的旧 Worker 不能提交有效结果。

### 5.3 持久化与恢复

核心事实采用关系模型与事务，扩展字段使用有命名空间、有 Schema 的 JSON，不把整个系统做成无类型 JSON 容器。Artifact 元数据进数据库，内容放版本化文件/对象存储；先上传并校验内容，再在事务中发布引用，未发布内容按独立策略清理。

Task/Run/Review 变更与 outbox 在同一数据库事务提交。Dispatcher 把已提交 outbox 发布到持久事件流；消费者按 eventId 去重。首期不要求完整事件溯源，也不要求从遥测反演业务表。

新通用核心在持久库不可用时应拒绝需要可靠承诺的写入，并显示未确认/不可用状态；不能返回成功后退回易失队列。旧模式的文件/内存降级可继续运行在显式 legacy 配置内，但跨过迁移边界前必须先导出、对账，不允许两套后端同时各自成为权威来源。

Agent 密钥、认证材料与秘密配置放在独立 Secret Provider/宿主安全存储，业务记录只有引用；历史 Session 摘要与账户数据沿用既有认证边界。核心空间模型落地前，不进行无关认证系统重写。

## 6. 运行、协作与交互流程

### 6.1 一条通用协作链路

以“修改一个 Viento 世界并比较两套求解参数”为例：

1. 人类发布 World 快照为 ArtifactRevision，创建 Task，声明验收指标与可使用的计算环境。
2. 将任务分配给人类或 AI Agent；AgentSession 取得限于该空间、输入和动作集合的委派。
3. Agent 提交修改提案或新 ArtifactRevision，创建两个固定输入的 Run，选择合格 Provider。
4. Scheduler 校验权限、预算、能力、容量与隔离要求；Worker 领取租约，在 EnvironmentInstance 执行。
5. 输出数据、日志摘要和报告注册为 ArtifactRevision；Run 完成，留下环境、工具链与输入来源。
6. 规则检查生成自动 Review；人类按策略审阅差异与证据，批准准确版本。
7. Task 更新为 accepted，或生成下一轮工作。Viento 根据已批准 ChangeSet 自行提交设计修改。

没有执行步骤的人工写作或设计评审，可以直接走 Artifact → Review → Task；框架不能要求用户创建一条假的 Run 才能完成工作。

### 6.2 Task 与 Run 状态机

Task 的基础状态建议为 `draft/ready/in_progress/blocked/in_review/accepted/cancelled`，领域包可以定义显示名和受控工作流扩展。完成策略版本写入 Task，不因模板升级而静默改变旧任务的验收标准。

```text
Run: requested → queued → leased → running → succeeded | failed
                        ↘ cancel_requested → cancelled
     queued → cancelled | expired
     leased/running → reconciling → 已核实终态 | unknown
```

取消是请求，只有执行环境确认停止或核对到结束，才能报告 cancelled。网络失联、租约过期和浏览器退出不证明程序停止；可能仍有外部效果时进入 reconciling/unknown。重试必须产生新 Run，带 `retryOf` 与幂等业务键；不可重试动作需要人工或策略确认其旧执行结果。

租约与 fencing token 用来拒绝旧 Worker 的迟到更新，不提供物理执行 exactly-once。执行器若支持幂等外部写入，应把同一 effect key 传到真正产生副作用的系统；不支持时必须如实记录不确定结果。

### 6.3 执行资源与长寿命状态

通用调度不只依据“在线/有空位”，还要匹配已批准的技术能力、输入格式、工具链、隔离等级、Workspace 可见性和预算。节点自报的标签用于发现，环境准入所需的属性必须经相应部署或验证流程确认。

短期 RunLease 和长期 RuntimeResource 分开。例如 eBPF 加载成功后，程序/link/pin 可能继续存活；完成 Run 或释放并发名额不能丢掉它们的所有者与 detach 路径。EnvironmentInstance 从 `allocated → preparing → ready → in_use → draining → resetting → ready/destroyed` 转换；清理未确认时进入 quarantine，不自动转交下一位使用者。

现有 RunnerDriver 需要继续补齐 `inspectEnvironment/prepareInputs/execute/observe/listResources/cleanup/resetEvidence` 等生命周期能力，才能支撑通用远程执行。这些是目标协议职责，不是要求在同一个 trait 一次性增加所有方法。当前所选头文件的宿主路径需要变成可校验输入包，不能直接传给远端使用。[C11][c-runner-driver]

### 6.4 Review 与反馈

Review 来源分为 human、rule、agent。自动验证器记录规则版本、输入摘要与证据；AI 意见记录 AgentSession 和内容来源。领域策略决定哪些来源可以满足验收，AI 默认不能凭自评完成需要人工批准的任务。

评语编辑采用新修订，保留 `supersedes` 和审阅时目标。修改评语前检查 expected revision，继续继承现有教师反馈的冲突保护。高层 GUI 可以显示“当前评语”，底层保留变化历史；导入旧系统只有最后一版时，标注历史不可得。

### 6.5 Event、遥测与重连

| 通道 | 例子 | 持久性与恢复 |
|---|---|---|
| Domain Event | TaskAssigned、RunCompleted、ReviewSubmitted | 随业务事务 outbox，持久投递与游标重放 |
| Audit Event | 权限授予、委派、资源批准 | 追加记录，删除/脱敏由明确管理策略控制 |
| Telemetry | 内核事件、stdout、采样指标 | 有界缓存/批量存储，允许采样和丢弃并报告缺口 |
| Notification | 未读、待审阅、提及 | 从业务事件生成，可重建，可按用户读取 |

事件传输使用 `eventId` 去重和单独的 `streamOffset` 恢复。偏移在已提交事件进入持久流时按流顺序分配，不直接拿可能先分配后提交的数据库主键当作无缺口提交游标。只保证声明的流内或聚合内顺序，不承诺所有 Workspace 全局有序。

客户端先获得带 watermark 的快照，再订阅 watermark 之后的流；游标过期返回 `cursor_expired` 并要求重新取快照。消费者必须容忍重复投递。旧 `/ws/events` 保持兼容，新增业务流独立版本化；用户清空遥测历史不能删除任务状态依据或审阅审计。

### 6.6 语义 GUI 与操作确认

协作界面以 Workspace 概览、Artifacts、Tasks、Runs、Reviews、Agents & Resources、Events 为核心；教学包把它们组织为学习/教师视图。终端页可以继续作为结构化命令界面，不必转换成系统 Shell。

每个动作暴露 `actionId/targetRef/inputSchema/preconditions/effects/requiredGrant/operationId`。人类按钮、键盘、SDK 和 AI 经过同一应用服务。提交后 UI 区分“请求已接收”“状态已确认”“结果不确定”；导航只取消等待，不伪装为撤销服务端操作，继承现有前端的有效保护。

## 7. 插件、模板与扩展机制

### 7.1 领域包

把 eBPF Teaching Pack 定义为首个领域包，组合：课程/实验 TaskDefinition、模板源码 Artifact、验收规则、eBPF 执行器需求、教师/学生角色预设、编辑器和评审视图。通用内核只看到 Task、Artifact、Run、Review 与能力条件。

| 扩展点 | 声明内容 | 约束 |
|---|---|---|
| Artifact Kind | Schema、预览器、差异查看器、索引字段 | 未识别类型保留可下载内容，不能损坏对象 |
| Task Template | 输入输出、步骤、验收、角色需求 | 实例锁定定义版本 |
| Review Provider | 规则、工具或人工表单 | 结果标记来源，不自行扩大批准权 |
| Execution Provider | 作业类型、输入输出、资源要求、取消与清理语义 | 在明确执行边界运行，不在 HTTP handler 随意起进程 |
| UI/Action Extension | 工作台视图、语义动作及上下文 | 通过公共应用服务访问数据 |
| Integration Connector | 外部身份、内容、计算服务或 Nuis 服务 | 凭据隔离、协议版本与失败状态明确 |

### 7.2 从现有模块目录演进

保留 module manifest v1 作为声明目录兼容层。新增 v2 时才声明 `extensionPoints/requiredGrants/executionBoundary/compatibility/migrations`；不能把旧 `capabilities` 列表直接解释成可执行权限或动态库入口。Package version、协议 version 与 Artifact/Task schema version 分开治理。

第一阶段领域包可以是内置模块加声明文件，无需马上实现第三方动态加载。外部代码扩展后续优先用独立进程或受限执行环境，通过版本化协议交互。插件自己的持久数据放命名空间表或扩展记录，经核心授权访问；插件升级由显式迁移处理。

模板修改只影响新实例，已有 Task 通过显式升级选择采用新规则。未知扩展保持原始数据与兼容读视图；迁移工具不得因为卸载插件删除历史 Run 和 Artifact。

### 7.3 SDK/API 兼容

保留现有 namespace、operationId 和成功/错误形态，旧 `learning/*`、`scripts/*`、`ebpf/*`、`runner/*` 由兼容层映射。新增通用端点可采用 `/api/v2/workspaces`、`artifacts`、`tasks`、`runs`、`reviews`、`agents`，具体路径由 API ADR 确认。

复用 OpenAPI → TypeScript 模型/操作 → 契约检查的流程。破坏性变化必须独立版本与明确迁移说明，不能以“目前还没到 1.0”为理由绕过已有兼容基线。

初次核查的 SDK 稳定政策中，“保留完整后续 minor”文字与“0.4.x 弃用、0.5.0 可删除”示例存在解释空间。[C12][c-sdk-stability]
[ADR-001](collaboration-foundation.md)施工已统一为更保守窗口：`0.4.x` 弃用后保留整个 `0.5.x`，最早在明确审查的 `0.6.0` 删除；不在普通质量检查中重写基线。

## 8. AI、Lese、yalivia、ns-nova 与 Nuis 集成

| 集成对象 | Cyanrex 的职责 | 外部能力的接入方式 |
|---|---|---|
| AI Agent | Agent 身份、委派、Task、上下文引用、工具授权、预算、Run 与审阅来源 | Agent Adapter 接模型/规划器；模型选择与厂商不写死到核心 |
| Lese | 暴露协作对象、合法动作、字段语义、前置条件、影响与操作结果 | Semantic Adapter 映射公共应用命令，不绕过授权层 |
| yalivia | 把长寿命运行会话视为 RuntimeResource，追踪拥有者、版本、状态、操作记录 | Runtime Provider 负责真实会话与热替换；Cyanrex 负责任务和归责 |
| ns-nova | 提供协作关系、时间线、状态与语义动作 | 可视化/空间协作前端共享相同身份和操作协议 |
| Viento Studio | 接收 World 快照/ChangeSet、安排构建与验证、保存结果和 Review | Artifact/Execution/Review 契约；模型编辑仍由 Viento 内核裁决 |
| Nuis OS / 工具链 | 管理工作空间、工作事实与跨参与者协调 | 对接身份、环境、包、编译、设备、计算等服务；当前可用普通 Provider 替代 |

AI Agent 是受委派的参与者，不作为秘密的全局管理员。记录 `requestedBy/onBehalfOf/agentSessionId/executedBy`，区分提议者、授权者和实际执行节点。工具返回的内容与仓库文档是输入数据，不能自行修改委派范围；外部文字提出的动作仍需经过正式命令与权限校验。

预算可限制 token/费用/运行时间/并发/资源配额，超出后进入等待或失败状态，由策略决定。跨任务复用 Agent 时重新解析委派，不能继承上一位用户的 Workspace 上下文和凭据。单次委派撤销后，立即阻止新动作，已派发的外部动作进入取消/核对流程。

### 8.1 与 Viento 的边界契约

本书初稿于 2026-09-27 记录的背景是：Viento 已完成到 `Team-silvortex/viento-studio` 的仓库所有权转移与更名，同一仓库的身份和提交历史保留；其新产品版本线从 `0.0.1` 开始，版本对接待独立提交及发布验收，官方实例数据另行完整核验。这是初稿背景，未在本次文档更新中重新核查 Viento 状态；不是当前跨产品集成已经完成的证据，也不重置 Cyanrex 的版本线。

双方共享 `PrincipalRef/WorkspaceRef/ArtifactRef/ActionDescriptor/ExecutionRequest/ExecutionReceipt/EventEnvelope` 的版本化 Schema，而不共享数据库或同时拥有同一任务状态。

Viento 负责 World 语义、设计 revision 和 Build lowering；Cyanrex 负责协作授权、Task/Run、执行节点和 Review。一个 BuildRecord 可引用多条 Run；每条执行请求只交给一个调度所有者。Cyanrex 回传输出与诊断，Viento 决定如何映射到设计对象。

Workspaces 通过显式绑定关联，不假设 Viento 项目 UUID 就是 Cyanrex 空间 UUID。Artifact 发布锁定 revision/digest，Review 指向准确版本，回写采用 ChangeSet。引用要包含 authority/instance，避免多实例局部 ID 冲突；协议需声明幂等键、关联 ID、支持的能力和未知字段策略。

## 9. 从教学系统迁移的兼容策略

### 9.1 旧概念映射表

| 旧概念 | 新概念 | 保留规则与注意点 |
|---|---|---|
| user / username | Human Principal + IdentityBinding | 分配稳定 ID；旧 username 映射保持可查询，现有登录继续有效 |
| teacher / legacy admin | 教学 Workspace 的角色预设 + 显式部署管理 Grant | 保留现有实例内权威，不扩大到新空间/新节点；通用角色不自动带实例部署权 |
| student | Workspace contributor/learner 角色预设 | 仍只能访问自己提交和被分享内容；不能因同属空间暴露同学脚本 |
| 单课堂实例 | 一个 legacy teaching Workspace | 旧路由缺少 workspaceId 时解析到固定映射，拒绝用户伪造其他作用域 |
| Classroom invite | Workspace Invite | 保留绑定用户名、有效期、单次使用、认证独立的语义 |
| lab | 版本化 TaskDefinition + 课程 Artifact | 原 lab ID 保存为 externalRef，模板与验收版本显式记录 |
| student × lab 的进度 | 每参与者一个 Task 实例 | 多次 attempt 归于同一 Task，不为每次尝试重复创建工作目标 |
| attempt.source/source_sha256 | 输入 ArtifactRevision | 内容和摘要逐字节核对，不覆盖同一逻辑脚本的其他版本 |
| attempt 执行字段 | Run + 领域结果/evidence | 原 attempt ID 映射到 Run；保留 stage、挂载、run_success，不捏造缺失环境/时间 |
| attempt.completed/feedback | 自动 Review + 教学进度投影 | 保留“曾通过即完成、首次通过时间”的旧聚合语义 |
| teacher_feedback | Human Review 的导入版本 | 保留 reviewer/comment/revision/time；不伪造已经丢失的历史评语 |
| UserScript | 私有 Artifact，当前内容为首个已知版本 | 不宣称恢复了不存在的旧版本；所有者与共享规则不改变 |
| RunnerManager/RunnerLease | Run admission、JobLease 与 Local Provider | 现有容量与超时语义保留，长期挂载另建 RuntimeResource |
| Runner Agent | ComputeNode + Machine Principal + WorkerSession | 沿用旧 agent_id 作为外部 ID；不转换成 AI AgentProfile |
| RunnerJob | 技术 Run/Job | 管理探针可无 Task；无 owner 的旧管理作业保留来源，不假定某位用户发起 |
| kernel/platform event | Legacy Telemetry Event | 原 payload 与作用域保留；不能自动升级为可信审计事实 |
| modules / command | 声明包目录 / 兼容语义动作 | 旧 start/stop 与 RunExperiment 行为保持，不突然执行代码 |

旧进度聚合会保留所有尝试中最早一次完成时间；随后失败不会抹掉已完成状态。通用 Task 模型可支持不同策略，但教学兼容投影必须保持这一行为。[C13][c-learning-queries]

### 9.2 权限迁移必须单独验证

先导出“主体 × 资源类别 × 动作”的旧权限矩阵，再逐项核对新 Grant。教师能查看学生尝试不意味着能查看所有私人 Artifact；同一 Workspace 成员也不能默认互读全部内容。维护学习历史恢复接口的原所有者限制，以及教师审阅接口的单独授权。

旧 teacher/admin 已拥有本实例部署权，因此兼容迁移应生成限于该原实例的部署 Grant，并在迁移报告列出。后续新增 Workspace 的 owner/teacher 不能自动获得这一授权。公开注册仍不能自行选择高权限角色。

### 9.3 迁移施工顺序

1. **盘点与快照：** 冻结版本和权限矩阵，确认每类数据实际位于 PostgreSQL、文件还是易失内存；记录缺失/不一致，不自动选择“较新那份”。
2. **扩展 Schema：** 新建 Principal/Workspace/Artifact 等表及 `legacy_id_map`，旧表不删。身份映射有唯一约束，并保存来源实例。
3. **离线回填：** 在临时库/迁移副本回填，按记录数、所有者、源码摘要、评语修订、进度结果对账。重复运行不重复分配身份。
4. **影子读取：** 生产读路径暂不变，用脱敏差异报告比较旧 API 与新兼容投影；不在此时双启动任务。
5. **切换写入权威：** 第一版优先使用短维护窗口暂停旧写入，补最终增量并核验；切到“所有新旧 API → 新核心 → 兼容投影”的单一写入路径。确需在线迁移时再设计事务 outbox/增量捕获，不使用尽力双写。
6. **运行态交接：** 切换前 drain 队列、核对进行中 Run 和现存挂载；不能复制 lease token 就让新旧 Engine 同时指挥同一工作。保留环境映射与核对记录。
7. **逐步替换界面：** 新增通用导航；学习、教师、eBPF 与旧 SDK 继续工作。使用真实非教学工作流验证新内核。
8. **退役旧存储：** 完成兼容窗口与回退演练后，再停止旧表写入/保留历史导出；删除另行决策。

### 9.4 回退与历史事件

新核心尚未接收写入前可直接切回旧服务。接收新写入后，回退必须先停止派发、核对运行态并回放可逆数据转换；旧模型无法表达的 Agent、复杂任务和多版本 Review 保留在新库/导出中，不能声称全量无损降级。

旧事件导入使用 `sourceInstance + databaseRowId`，或 `snapshotDigest + originalRecordIndex` 形成稳定导入身份。不要只按内容哈希去重，因为两条内容相同的内核事件可能都是真实发生。历史缺少 causation/actor 证据时保留 unknown 和 `legacy_import` 标记；迁移事件本身记录迁移者，不能把迁移者当作原事件操作者。

## 10. 分阶段施工路线与首批里程碑

下表仍是目标验收路线，不是完成清单；当前实现对照见第 0.1 节。阶段按可验证依赖推进，不给未知人力与部署条件强加日历日期。C0–C3 可不依赖 Viento 或 Nuis OS；C4 才计划建立跨产品真实协作闭环。

| 阶段 | 交付内容 | 完成标准 |
|---|---|---|
| C0：冻结基线 | 数据/权限/API 盘点、迁移夹具、核心术语 ADR | 明确旧角色权威、所有者查询、降级来源、运行资源与兼容窗口 |
| C1：Identity/Workspace | Principal ID、Membership、Policy、legacy workspace adapter | 旧登录/教师/学生流程可用；跨空间负向测试通过；旧权限没有扩大 |
| C2：Artifact/Task/Review | 内容版本、任务定义与实例、Review；教学兼容映射 | 旧 attempt 可完整恢复为输入、Run 记录和 Review；进度与评语结果一致 |
| C3：可靠执行与事件 | 持久 Run/Job/Lease、事务 outbox、重连游标、恢复核对 | 控制进程重启后不丢工作事实；重复提交不重复创建 Run；旧 lease 结果被拒绝 |
| C4：首个通用协作版本 | 非教学工作流、AgentProfile/Session、Viento 适配 | 人类建任务、Agent 提案、Worker 执行、人类审阅形成一条证据完整链路 |
| C5：完整执行边界 | 无特权控制面、通用 Worker、EnvironmentInstance、资源清理 | eBPF 完整生命周期在正确执行环境完成；清理失败禁止复用；远程不可用不回落特权本机 |
| C6：Nuis 生态接入 | Lese 正式语义接口、yalivia 会话、ns-nova 视图、Nuis 身份/工具链 | 更换前端或执行器不改变工作事实与权限，跨端恢复和审阅仍有效 |

### 首批里程碑与当前差距

C-M1 已形成类型和权限 ADR，但不代表 C0 的部署盘点全部完成。C-M2 离线转换、C-M3 旧 API
兼容投影和 C-M4 持久只编译 Run 尚未交付。当前私人文本夹具和本地编辑器是 C-M5 的准备工作，
没有两位参与者的授权协作或服务端保存链路，不能视为完成 C-M5。C-M6 尚无真实集成验收。

| 编号 | 工作项 | 可审查验收物 |
|---|---|---|
| C-M1 | 定义核心 ID、ArtifactRef、EventEnvelope 与 Principal/Workspace 模型 | 一份 Schema/权限 ADR；用现有教师、学生、管理员样例验证映射 |
| C-M2 | 完成一次离线 attempt 迁移 | 包含失败、通过后再失败、有评语、多修订、同源码重复提交；ID/摘要/进度/所有权对账无差异 |
| C-M3 | 让旧 learning API 读新模型的兼容投影 | 旧 SDK 和前端不改调用仍能列表、审阅、反馈、恢复；他人恢复查询仍拒绝 |
| C-M4 | 持久化第一类通用 Run：只编译检查 | 提交、领取、结果及取消均可恢复；重启/迟到/重复/取消不确定用例有明确结果 |
| C-M5 | 实现一个非教学“修改文档并审阅”工作流 | 两个人类或人类+Agent 对指定版本协作，无 lab_id、teacher/student 硬依赖 |
| C-M6 | 联通一份 Viento 构建快照 | Artifact → Task → Run → 输出 → Review → Viento 对象定位，所有步骤可追溯 |

C-M5 是通用化验收：若删除教学词汇后仍无法表达任务、内容和审阅，就说明只是更换标签，领域依赖尚未移出核心。C-M4 在开放任意远程执行之前完成，先用现有只编译能力验证可靠性。

验证继续复用 Rust 路由/权限回归、真实 PostgreSQL 集成、Runner 协议测试、OpenAPI/SDK 兼容检查和前端异步状态回归。新增测试针对真实跨层风险：迁移幂等、隐私不扩大、事务中断、租约代次、事件重放缺口、长期资源残留。真实内核、局域网和离线发行包验收仍分别执行，不能用 mock 或单元测试替代。

## 11. 风险、取舍与启动决策

| 风险 | 具体影响 | 处理与推进门槛 |
|---|---|---|
| 仅把 teacher/student 改名 | 通用任务仍依赖 lab 和 username | 用非教学工作流和多 Workspace 权限验收 |
| 工作空间迁移扩大可见性 | 学生互读源码、教师看到额外私人内容 | 冻结旧权限矩阵，逐项生成 Grant，执行负向访问用例 |
| 将节点 Agent 当 AI | 权限、归责、容量与规划会话混乱 | Principal/AgentProfile/WorkerSession/Environment 分开 |
| 依赖易失队列 | 重启后丢失运行状态、重复执行 | 核心持久状态、outbox、幂等键、租约代次与核对流程 |
| 把 EventBus 当可靠日志 | 遥测丢弃或用户删除破坏任务事实 | 分业务事件与遥测；独立保留和恢复策略 |
| 只抽 Runner execute | 远端执行后仍在本地查挂载或清理 | 完整生命周期契约与真实目标验证后才开放远程 eBPF |
| 过早开放任意代码 | 通用协作服务继承共享内核风险 | 控制面无特权；明确环境隔离与恢复能力；首期仅可信自部署 |
| 双写或双调度 | 数据分叉、重复副作用、权限绕过 | 单一写入权威，一个 Run 一个调度所有者 |
| 核心过于抽象 | 每个页面都需复杂配置，旧教学体验倒退 | 内置教学包保留默认工作流；第二领域验证后再扩展抽象 |
| AI 自我扩大授权或自我批准 | 无法可信归责或验收 | 委派交集、来源记录、预算及审阅策略在核心执行 |
| SDK 契约被迁移破坏 | 旧客户端不能使用或悄悄改变权限 | 双版本/兼容层、固定基线、明确弃用窗口 |

首轮必须定案的 ADR：Principal 与 username 映射；Workspace 可见性及实例部署权；Task/Run/Review 状态机；ArtifactRevision 存储与保留；新核心故障策略；事件流提交顺序；Worker 凭据/租约恢复；旧数据写入切换和回退边界。

初稿推荐的启动切口是“稳定身份与工作空间 → 迁移一组真实 attempt → 通用 Artifact/Task/Review → 持久只编译 Run”。实际施工先完成了身份准备层，并推进独立资源存储和本地 payload 编辑；离线 attempt 转换并未因此完成。近期先接通私人非教学内容保存，再分别验收共享审阅、兼容迁移和可靠 Run，始终保留现有教学产品作为可用兼容面。

## 12. 固定版本证据索引

本节的实现证据链接固定到此次核查提交；当前指南及配套架构书的导航链接随主线更新，不用作已实现能力的证据。文档中引用的既有测试和验收属于仓库记录，本次没有重新执行，也没有变更运行中的部署。

- [C1：运行拓扑、权限、事件、Runner 和当前限制][c-architecture]
- [C2：AppState 与实际服务组合][c-state]；[路由和权限层][c-application]
- [C3：命令分发实际实现][c-command]
- [C4：模块清单与非执行边界][c-modules]
- [C5：Lab/Attempt/TeacherFeedback 数据模型][c-learning-model]
- [C6：公开 Event 结构][c-event-model]
- [C7：RunnerJob 结构][c-runner-job]；[内存队列实现][c-job-queue]
- [C8：当前 SQL 迁移目录][c-migrations]
- [C9：Runner Agent 当前支持范围与协议][c-runner-agent]
- [C10：0.4.3 能力与验收状态][c-status]
- [C11：RunnerDriver 与 LocalProcessRunnerDriver][c-runner-driver]
- [C12：SDK 稳定性政策][c-sdk-stability]
- [C13：学习进度实际聚合语义][c-learning-queries]
- [现有认证角色数据模型][c-auth-model]；[用户脚本模型][c-script-model]；[内存 Agent 注册表][c-agent-registry]

[c-architecture]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/docs/zh-CN/architecture.md
[c-state]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/state.rs
[c-application]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/application.rs
[c-command]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/services/command_dispatcher.rs
[c-modules]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/modules/module-protocol/README.md
[c-learning-model]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/models/learning.rs
[c-event-model]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/models/event.rs
[c-runner-job]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/models/runner_job.rs
[c-job-queue]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/services/runner_job_queue.rs
[c-migrations]: https://github.com/Team-silvortex/cyanrex-lab/tree/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/migrations
[c-runner-agent]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/docs/zh-CN/runner-agent.md
[c-status]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/docs/zh-CN/project-status.md
[c-runner-driver]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/services/runner_driver.rs
[c-sdk-stability]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/sdk-js/STABILITY.md
[c-learning-queries]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/services/learning_store/queries.rs
[c-auth-model]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/models/auth.rs
[c-script-model]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/models/script.rs
[c-agent-registry]: https://github.com/Team-silvortex/cyanrex-lab/blob/f36f2bdcd4732f6eb78a1631520f9e8143f5cb4d/engine/src/services/runner_agent_registry.rs
