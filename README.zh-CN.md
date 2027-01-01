# <img src="frontend/public/cyanrex.svg" alt="" width="38" height="38" align="top"> Cyanrex Lab

**一起审阅同一版任务，留下讨论和结论。**

Cyanrex 是一个自托管的协作与教学平台。你可以在手机、平板或电脑的浏览器里
起草观星计划、整理会议纪要或编写练习。代码和实验按需加入，插件按操作所在的环境判断兼容性。

**[试用草稿](#试试示例草稿)** · [双人审阅](#两个人一起审阅) · [文档](docs/zh-CN/README.md) · [English](README.md)

<picture>
  <source media="(max-width: 600px) and (prefers-reduced-motion: no-preference)" srcset=".github/media/mobile-zh.webp">
  <source media="(max-width: 600px)" srcset=".github/media/mobile-zh.png">
  <source media="(prefers-reduced-motion: no-preference)" srcset=".github/media/stargazing-zh.webp">
  <img width="100%" src=".github/media/stargazing-zh.png" alt="星空观测夜第 4 版。审阅者问在哪个门集合，你回复晚七点半北门见、自己带望远镜，对方答应带星图。将回复标为已读后，审阅仍在进行。">
</picture>

[重看 13 秒](.github/media/stargazing-zh.webp) · [静态图](.github/media/stargazing-zh.png) · [示例 JSON](examples/stargazing-zh.json)

版本：`0.9.3`

演示使用真实审阅界面和离线示例数据。**双人会话需要宿主单独启用消息功能。**
默认 Docker 环境可以体验本地草稿和教学应用。

## 试试示例草稿

已经登录的用户可以打开**任务草稿**（`/tasks/new`），直接[修改集合时间](#修改集合时间)。
也可以从工作台[预览 Lese 计划](docs/zh-CN/editor.md#用-lese-整理当前草稿)。授权后需另行确认启动，随时接手会保留已完成的编辑。
如果老师发了[课堂入口](docs/zh-CN/classroom-connection.md)，请用自己的账号登录。

下面的教学应用部署需要一台装有 Docker Compose 的可信 Linux 或 WSL2 主机，访问它的设备可以使用其他系统。
请先阅读[安全指南](docs/zh-CN/security.md)。
教学引擎有访问 Linux 内核的特权。请勿将它暴露给不可信网络，互不信任的使用者应当各用独立环境。

```bash
git clone https://github.com/Team-silvortex/cyanrex-lab.git
cd cyanrex-lab
./start.sh start --mode docker
./start.sh status
```

打开 [localhost:3000](http://localhost:3000)。首次启动会在 `docker/.env` 中生成 `admin` 的密码和 TOTP 密钥。
把密钥导入验证器，妥善保管这个文件。单人使用时，你就是教师。新用户注册默认关闭。

### 修改集合时间

1. 打开**任务草稿**。如果页面里已有要保留的内容，请先下载备份。打开文件会替换整份草稿。
2. 点击**打开任务草稿**，从仓库的 `examples/` 目录选择 [stargazing-zh.json](examples/stargazing-zh.json)，确认后就能看到集合安排和器材清单。
3. 在 `观星计划.md` 里把 **19:30** 改为 **19:15**，点击**下载任务草稿**，确认浏览器已保存 JSON 文件。
4. 重新打开刚下载的文件。集合时间应该是 **19:15**，器材清单也还在。

任务编辑器只在当前页面的内存里保留改动，离开前请下载副本。编辑时不会自动上传或运行内容。
需要加密保存、离线重开时，可从登录页或工作台打开[本机草稿](docs/zh-CN/editor.md#本机草稿)。等页面提示可离线使用后，将编辑器加入书签。请保管好口令，导出的 JSON 是明文。
使用独立自托管宿主时，可[交付一份本机正文](docs/zh-CN/editor.md#交付一份本机正文)到自己的私有草稿，并在断线后核对结果。
从当前源码构建的网站还可以打开[本机资料库](docs/zh-CN/local-files.md)，加密保存一份文件清单，断网后继续整理。原件留在原处。只想分享部分条目时，可导出明文快照。
从空白开始时，可在工作台打开 [Lese 草稿助手](docs/zh-CN/editor.md#用-lese-整理当前草稿)，查看步骤，授权后写入标题并添加一个空白文本项。运行中随时可以接手。
用当前源码构建时，还能把观星计划和清单[按顺序汇编成一份新稿](docs/zh-CN/editor.md#用-lese-汇编资料)，或只列文件名。原件保留，新稿可以手写修改或[继续交给 Lese 修订](docs/zh-CN/editor.md#用-lese-修订正文)。
在[插件目录](docs/zh-CN/task-draft-publication.md#插件的系统兼容性)可查看当前系统能用哪些插件。
也可以[用自己的模型](docs/zh-CN/ai-agent-integration.md#用自己的模型处理文本)整理一份选中的文本，核对后将结果追加到草稿。
[编辑器指南](docs/zh-CN/editor.md)介绍了文本导入、Android 操作和 14 种编辑器语言配置。

个人实例用完后可执行 `./start.sh stop`。启动失败时，先运行 `./start.sh diagnose`，再查阅[排障指南](docs/zh-CN/troubleshooting.md)。
如果使用解压后的离线包，请按包内的 `README-DEPLOY.md` 或[部署指南](docker/README-DEPLOY.zh-CN.md)操作。

## 两个人一起审阅

| 本地草稿 · 教学应用 | 共享版本 · 另行配置的审阅服务 |
| --- | --- |
| [![任务编辑器中的观星计划和器材清单](.github/media/draft-zh.webp)](.github/media/draft-zh.webp) | [![第 4 版的文字消息和审阅进度并排显示](.github/media/thread-zh.png)](.github/media/thread-zh.png) |
| 自己编写，下载 JSON 副本。 | 选定服务器上的任务版本，邀请一名同伴讨论。 |

准备一个[启用审阅的 Linux 回环宿主](docs/zh-CN/platform-loopback-host.md#可选的邀请与审阅)和两个账号。
可以从已保存的任务开始，也可以先[交付一份本机正文](docs/zh-CN/editor.md#交付一份本机正文)到自己的私有草稿。
单独保存不会分享。默认平台宿主和教学应用的配置保持原样。

1. **邀请同伴。** 在 `/platform/` 打开已保存的任务，点**分享此版本**，将只读分享改为**邀请审阅一次**。
   核对收件人、有效期和这一版的全部正文，再确认发送。
2. **商量细节。** 双方分别登录，从[审阅与消息](docs/zh-CN/review-http.md#从已保存版本发出邀请)的收件箱或发件箱进入讨论。
   页面可见时会自动检查新消息，每次可加载最多 20 条历史消息。
3. **给这一版下结论。** 审阅者可以选择通过、要求修改或仅评论。通过后，所有者可以接纳这一版。
   聊天和标记已读都不会改变审阅结论。

每次分享都有自己的会话，已读状态只有本人可见。所有者可以[单独撤销一次分享](docs/zh-CN/review-http.md#所有者发件箱)，其他分享保持有效。

[消息中心](docs/zh-CN/review-http.md#消息中心)可以查找未读会话。
Linux [配对设备同步库](docs/zh-CN/review-http.md#已配对设备间的只读消息同步)允许同一参与者在另一台已授权设备上拉取一段会话的只读副本。
该功能需要原生应用接入，网页端暂无跨节点操作入口。
也可将已有的 [Gewyvern 发布检查报告](docs/zh-CN/review-http.md#审阅-gewyvern-报告)在本地转为待审阅的摘要草稿。

## 探索更多用法

| 想做什么 | 从哪里开始 |
| --- | --- |
| 学习或授课 | 在 `/learn` 查看五个入门实验，在 `/ebpf` 动手练习。参阅[学生指南](docs/zh-CN/student-guide.md)或[教师指南](docs/zh-CN/teacher-guide.md)。 |
| 用自己的身份组队 | 在可信电脑上[离线建身份、邀请成员、交接会议纪要](docs/zh-CN/work-groups.md)。单独启动本机小组宿主，无需产品账号。 |
| 自己部署 | 教学使用 [Docker 环境](docker/README.zh-CN.md)。管理本机私有任务可以单独启动[低权限 Linux 宿主](docs/zh-CN/platform-loopback-host.md)，仅监听本机回环地址。 |
| 配对两台电脑 | [Linux 桌面面板](docs/zh-CN/federation-discovery.md)显示附近节点。配对前请[核对双方身份](docs/zh-CN/federation-node-identity.md#f2f-双节点配对命令)，工作区访问需另行授权。 |
| 接入应用或 AI 助手 | 从引擎的 [OpenAPI 契约](engine/openapi/openapi.json)和 [JavaScript SDK](sdk-js/README.zh-CN.md)开始。由接入方选择开放哪些工具、如何调用模型服务。 |
| 分发大文件 | 在启用文件的宿主上[向审阅人分享快照](docs/zh-CN/conversation-files.md)。原件单独授权，由收件人确认下载。详见[分发指南](docs/zh-CN/large-file-distribution.md)。 |

主网页、登录会话与任务管理页、Linux 桌面面板支持简体中文、繁體中文、English、Español、日本語和 한국어。
审阅页提供简体中文、繁體中文、英语和韩语，课程正文提供简体中文和英语。详见[翻译覆盖范围](docs/zh-CN/localization.md)。

## 参与开发

[项目现状](docs/zh-CN/project-status.md) · [架构速览](docs/zh-CN/architecture-map.md) ·
[功能网络](docs/zh-CN/current-capability-network.md) · [专题参考目录](docs/zh-CN/reference-index.md) · [更新日志](CHANGELOG.md)

先阅读[贡献指南](CONTRIBUTING.zh-CN.md)和[测试流程](TDD.zh-CN.md)。
安装 `cargo-audit` 后，在仓库根目录执行 `./scripts/quality-gate.sh --security`。
数据库、浏览器和真实内核验收方法见[测试指南](docs/zh-CN/testing-guide.md)。

[报告问题](https://github.com/Team-silvortex/cyanrex-lab/issues/new?template=bug_report.yml) ·
[提议新功能](https://github.com/Team-silvortex/cyanrex-lab/issues/new?template=feature_request.yml) ·
[私密报告安全问题](SECURITY.zh-CN.md) · [行为准则](CODE_OF_CONDUCT.zh-CN.md) · [Apache 2.0 许可证](LICENSE)

---

**为什么是青龙？** 向 IDA、Ghidra 和安全工具圈里的那些红龙致个意。暴龙也是龙嘛。
今晚七点半，北门见。系着黄围巾的那只青色暴龙就是 Cyanrex。
