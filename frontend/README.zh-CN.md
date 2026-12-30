# cyanrex 前端

用于 Cyanrex 协作的 Next.js 工作区，支持 eBPF 教学等场景。
本页介绍当前源码。[0.6.0 发布验证](../reports/releases/0.6.0/README.md)及带日期的浏览器测试数量仅适用于当时验证的版本。

页面组合共享组件和功能控制器；运行时端点位于 `src/config/`，特权行为仍留在 Engine。
完整前端／Engine 边界见[系统架构](../docs/zh-CN/architecture.md)。

## 选择入口与阅读文档

在登录页和工作台的**在本机工作**区域，选择**本机草稿**或**本机资料库**，均可免登录在新标签页打开。
**新建任务草稿**会进入工作区编辑页。离开该页前请下载任务草稿。

窄屏导航菜单浮在当前页面上。展开后按 Tab 可进入第一项，按 Esc 可回到菜单按钮。
再次选择当前页时，焦点也会回到菜单按钮。从最后一项按 Tab 可进入正文。键盘的第一个链接可以跳过导航。
调整窗口大小时，如果正在使用的导航控件被隐藏，焦点会移到菜单按钮或当前页链接。正文里的焦点保持原位。

在 `/learn/…` 阅读文档时，有至少三个二级标题的文章会显示**本页目录**。选择章节可跳到对应标题，
按 Esc 可收起目录。遇到宽表格，按 Tab 移入表格，再用左右方向键阅读。
如果译文为空，页面会尝试其他语言并标明来源。没有可读正文时，仍可返回课程目录。
在正文里选择 **English** 或 **简体中文**，继续阅读文内链接或刷新页面时会沿用所选版本，工作区语言保持不变。
随文档提供的 JSON 会在新标签页打开。未随附的仓库文件可直接复制路径，或展开带点状下划线的名称查看路径。
加粗文字里的链接和具名引用可以直接打开。代码示例中的链接语法会按原文显示。

在 `frontend/` 运行 `npm run test:documents`，无需启动应用即可核对语言回退、目录和正文解析。
启动已构建的前端后，用 `npm run test:documents-browser` 检查阅读页，或用 `npm run test:layout-browser`
和 `npm run test:learning-browser` 检查更广的页面布局与学习场景。将 `CYANREX_UI_BASE_URL` 设为页面地址，
将 `CYANREX_UI_ENGINE_URL` 设为构建时使用的 Engine 地址，便于浏览器测试提供模拟响应。
可单独运行 `node --test --test-name-pattern="short desktop sidebar|leaving compact navigation|choosing the current page|crossing the sidebar" tests/taskNavigation.browser.mjs`
检查短窗口侧栏和窄屏菜单的键盘顺序。若已安装 Playwright 的 Firefox 或 WebKit，运行这条命令时可设置
`CYANREX_TASK_TEST_BROWSER=firefox` 或 `CYANREX_TASK_TEST_BROWSER=webkit`，并取消设置 `CYANREX_CHROMIUM_PATH`。

## 本机草稿

从 `/login` 或 `/dashboard` 选择[本机草稿](../docs/zh-CN/editor.md#本机草稿)。
`/personal/draft.html` 独立于工作区会话。网页与站点同源。它不读取工作区账号或调用 Engine。
[本地协调器](src/features/tasks/localDraft/coordinator.ts)绑定一次打开的修订，页面只获取可展示的快照。

写作时按 Ctrl+S 或 Cmd+S 保存失败，提示会出现在输入框旁，选区和未保存的改动都会保留。
若导入时无法读取所选文件，可重新选择一份能打开的副本。

- `npm run dev` 启动前和 `npm run build` 完成后生成 `public/personal/`。开发中改动入口后运行 `npm run build:personal`。
  草稿和文件库各自注册离线组件。每个组件只返回自己的预打包页面，允许已支持的语言片段，不缓存登录响应或用户内容。
- 本机页面打包时按项目内的逻辑路径解析依赖。将 `node_modules` 链接到共享的 npm 安装目录时，导出页面也不会写入该目录的真实路径。
- 从 `frontend/` 运行 `node scripts/build-local-draft-preview.mjs` 另行生成 `../out/cyanrex-local-draft.html`。
  该单文件无需服务器或离线组件。网页和文件使用不同的存储区。
- 运行 `npm run test:editor-languages` 检查存储、协调器、离线组件和翻译。构建后从仓库根目录运行
  `bash scripts/test-frontend-task-browser-ci.sh`，用临时 Chrome 配置核对登录页、工作台、离线重启、换账号与中断恢复。

## 已实现页面

- `/dashboard`：任务草稿、本机工作与工作区常用入口
- `/ebpf`：Monaco 编辑器、模板、脚本持久化、运行时控制和 attachment 管理
- `/helper`：Engine 与 eBPF 环境诊断
- `/modules`：模块目录和生命周期控制
- `/events`：事件筛选、导出、删除和实时更新
- `/settings`：每用户事件保留／编译器设置、性能指标、Runner 管理和 AI 连接元数据
- `/terminal`：教师管理的模块命令总线和 eBPF 工作区交接（兼容旧管理员；不是系统 shell）
- `/login`、`/register`、`/otp-setup`、`/account`：账户和 TOTP 流程

0.8.0 的网页界面支持英语、简体中文、西班牙语、日语和韩语。0.8.1 版新增**繁體中文**（`zh-Hant`）。
可在登录页或侧栏选择界面语言，当前浏览器会记住选择。本地编辑器说明和安全确认也随之切换。
[0.5.9 翻译核对](../docs/zh-CN/localization.md)覆盖当时的五种语言和 865 条文案。

课程正文目前提供英语和简体中文。缺少繁体中文正文时，先尝试简体中文，再尝试英语。
缺少韩语正文时优先显示英语。页面会提示实际使用的正文语言。
`npm run test:korean-browser` 覆盖生产页面切换、撤销、确认、小屏布局、偏好保存和课程回退。
范围见[翻译说明](../docs/zh-CN/localization.md)。

本地 Task 工作台压缩标题与整份草稿操作区，限制内容列表占屏，给当前编辑器留出更多空间。
语言能力说明保留在源码下方，“仅本地”提示与危险操作确认仍可见；手机导航单独滚动，
关闭按钮不会跟着滚走。`npm run test:task-layout-browser` 检查真实尺寸、六种语言、32 项选择
以及编辑器／模型／撤销不变，使用下方相同的可选浏览器配置。

设置页将事件／编译器的保存和重载放在字段附近，指标刷新只放在性能卡片内。
桌面并排显示设置和性能，小屏改为纵向排列；Runner、AI 元数据和文档入口独立分区，
始终挂载，不使用 hash 导航。缩放、切换语言或刷新指标都保留未保存的设置和 AI 草稿。
`npm run test:settings-layout-browser` 使用已构建前端和模拟 Engine 流量，检查这些边界、
确认后的写入、读取失败和六种语言手机控件。

事件页将筛选字段、历史刷新／导出和危险删除分区，控件高度至少 44 px；长 payload 在卡片内
滚动，不截断内容。缩放或切换语言保留筛选、日期和导出格式，账号全部事件的已读范围与
已确认的服务端删除截止时间保持不变。`npm run test:event-layout-browser` 用受控 Engine
响应检查窄屏尺寸、精确下载、删除确认和已读失败，不操作现用事件或内核程序。

**2026-10-13**、源码 **0.5.9** 之后的未发布布局验证：**369 条公共检查、250 条前端测试、
107 条生产页面浏览器用例、101 条控制器浏览器用例**通过。同一份中文、单内容 TypeScript 草稿在 390／320 × 900 px
下，编辑区起点为 **874／886 px**，此前为 **1,464／1,558 px**。相同窄屏尺寸下，受控设置页
保存按钮起点为 **479／471 px**，此前为 **1,067／1,115 px**。浏览器 Engine 响应是受控夹具，
不是部署验收。

## 开发

```bash
npm ci
npm run dev
```

验证生产构建：

```bash
npm run build
```

## 本地性能检查

在 `frontend/` 下用 Node 22.23+ 或 24 运行 `node scripts/bench-task-draft.mjs`，
分别测量单项和 32 项草稿的标题修改、正文更新、首次快照和重复快照。大草稿中有 31 项
各 256 KiB 的正文保持不变。快照计时不含文件解析。

异步读文件和准备保存前，调用 `snapshotTaskDraft` 隔离外部输入。它仅复用草稿模块验证并冻结的
内容项，弱映射只保存字节数。8 MiB 上限包含 UTF-8 元数据、JSON 转义和分隔符。
实际导入和导出草稿文件仍使用 `parseTaskDraft` 与 `serializeTaskDraft`。修改共享的保存逻辑后，
在仓库根目录运行 `node scripts/generate-platform-task-save-assets.mjs`，它只更新 Rust 平台宿主
内嵌资源中内容变化的文件。

执行 `npm run build` 后运行 `node scripts/bench-web-start.mjs`，可查看各路由的首屏脚本体积。
每个路由内的共享文件只计一次，逐文件计算 gzip 大小。生产构建使用一份键表和六列译文，
切换语言时无需额外请求。

测浏览器耗时时，在另一终端运行 `npm run start -- --hostname 127.0.0.1 --port 3217`，
按下文配置 Playwright，再运行 `node scripts/bench-web-start.mjs --browser`。
预热一次后测量九轮，每轮使用新的浏览器上下文和模拟 Engine 读取。
结果包括任务页就绪、首次打开编辑器、切换六种语言，以及在大草稿标题和正文中各输入 24 个字符的用时。
输入用时包含浏览器自动化开销，排除导入和导出。请在同一台机器、相近负载下比较不同构建。
[2026-12-13 测量记录](../reports/benchmarks/2026-12-13-web-draft/result.json)包含每轮浏览器用时和优化前后的脚本体积。

### 首次打开编辑器与输入

新建空草稿或只写标题时不会下载 Monaco。首次打开编辑器会并行请求本地入口脚本、已校验的核心脚本和样式。
在空任务的“添加文本”按钮上按下鼠标主键，或悬停、保持键盘焦点 180 毫秒，会提前下载这三个文件。
即使最终没有点击，也可能产生约 1 MiB 流量。触屏滚动和浏览器报告的省流模式会跳过预取。
实际打开编辑器时才运行加载器、创建文档。只有文件名带内容哈希的核心脚本可缓存一年，入口和样式仍会检查更新。

在上述本地生产构建上运行 `node scripts/bench-monaco.mjs`。可用 `CYANREX_UI_BASELINE_URL` 指向第二个
本地回环地址，九轮测试中交替安排两个构建的顺序。[对比记录](../reports/benchmarks/2026-12-13-monaco/result.json)
将直接点击与悬停 600 毫秒后点击分开统计。均从点击开始计时，资源时间为负数表示提前下载。
就绪要求编辑器已挂载、文件名输入框已启用。之后的两次动画帧回调用来观察渲染进度，无法精确测量像素显示的时刻。
同一组 32 项草稿另测输入总耗时和浏览器脚本耗时。测试不复用浏览器缓存。

首次打开时，Monaco 加载完成后在下一帧创建模型。后台标签页暂停绘制时，100 毫秒定时器会接手。
后续切换文档无需等待。生成资源时，Monaco 0.55.1 的上下文条件解析器改用私有 Symbol 识别解析失败，
省去加载核心脚本时采集调用栈的开销。升级 Monaco 时需复核标记的初始化、五处引用和生成资源清单。

在上述环境中运行 `node scripts/bench-monaco.mjs --typing`，用已就绪的编辑器逐组对照 19 轮。
每轮在短正文或英文、中文、混合长文中部连续输入 24 个 ASCII 字符。对已校验且不可变的草稿项，
只额外记录其正文的 UTF-8 字节数。局部编辑按 2,048 个 UTF-16 单元分块比对未变内容，
对变动区间的两端补齐完整字符后重新校验。导入仍执行完整校验。
[脚本执行与正文输入实测](../reports/benchmarks/2026-12-13-monaco-execution/result.json)
分别记录 Chrome 连接和未连接调试器的结果。Playwright 下启动脚本耗时的降幅不能直接套用到日常打开页面的速度上。

## 编译器与编辑器智能回归

`npm run test:compiler-check` 运行可移植的请求／期限／取消测试，纳入 CI 和前端质量门禁。
`npm run test:compiler-diagnostics-browser` 还会在 Chromium 中，用受控 fetch 响应和暂停时钟
运行真实 React hook。它通过已安装 Next.js／TypeScript 依赖构建临时夹具，不需要运行中的
应用、Engine、账户、网络访问或内核工作。设置 `CYANREX_PLAYWRIGHT_MODULE` 指向已安装
Playwright 模块；必要时设置 `CYANREX_CHROMIUM_PATH` 指向 Chromium 程序；这里不新增 vendored 副本。

既有 `npm run test:safety-browser` 包含生产编辑器的远程过期／取消和显式源码转交确认。
它需要另行启动本地生产前端，地址为 `CYANREX_UI_BASE_URL`（默认 `http://localhost:3217`）；
Engine 请求仍是夹具。这不是真实 Engine／Agent 或 LAN 验收。见[问题排查 03](../docs/zh-CN/functional-network-bug-hunt-03.md)。

`npm run test:semantic-completion` 覆盖编辑器持有的传输／缓存／取消，也纳入 CI 和前端质量门禁。
`npm run test:editor-intelligence-browser` 在 React StrictMode 下，使用模拟 Monaco 模型／fetch
和暂停时钟，运行实际控制器与语言提供器实现。它需要相同的可选 Playwright／Chromium 配置，
而不需要运行中的 Engine。生产安全测试还会在真实 Monaco 中插入语义建议和多行片段，并验证
元数据错误后的显式本地头文件检查。不同测试边界见[问题排查 04](../docs/zh-CN/functional-network-bug-hunt-04.md)。

## 手动运行与 attachment 回归

`npm run test:runtime-request` 覆盖私密传输、完整 body 期限和运行时响应验证，纳入 CI 和前端质量门禁。
`npm run test:runtime-lifecycle-browser` 在 React StrictMode 下，用模拟响应和暂停浏览器时钟运行
实际控制器；覆盖重复准入、导航／草稿变化、迟到响应和清单核对，不需要运行中的前端或 Engine。
它需要上述相同的可选 Playwright／Chromium 配置。

`npm run test:runtime-safety-browser` 使用另行构建并启动的前端、真实 Monaco 和模拟的 Engine
HTTP／WebSocket 流量。设置 `CYANREX_UI_BASE_URL`，并让 `CYANREX_UI_ENGINE_URL` 匹配构建时的
`NEXT_PUBLIC_ENGINE_URL`。与 `test:safety-browser`、`test:auth-session-browser` 一起运行，可覆盖
确认／导航保留。测试不加载真实程序，也不联系现用 Engine。浏览器取消不等于内核回滚；
决定是否重试不确定操作前，应刷新清单。证据与剩余限制见[问题排查 05](../docs/zh-CN/functional-network-bug-hunt-05.md)。

## 调试会话与事件恢复回归

`npm run test:breakpoint-lifecycle-browser` 使用真实 React hook、模拟编辑器模型和 socket，以及
暂停时钟；检查会话／Engine 变化、已声明的插桩行、有界命中历史、重连和精确编辑器／模型清理。
`npm run test:breakpoint-safety-browser` 使用已构建应用和真实 Monaco，浏览器可选设置与运行时
测试相同。另行运行既有 `test:event-stream-browser`，可覆盖事件中心共享的恢复控制器。

扩展后的可移植 `test:event-stream` 仍纳入 CI 和质量门禁。浏览器测试仍是可选项，并模拟全部
Engine 流量；不加载内核程序。F9／行号栏变化用于准备之后的手动运行；清空请求的断点不会
移除已经在内核运行的 probe。见[问题排查 06](../docs/zh-CN/functional-network-bug-hunt-06.md)及
[事件恢复](../docs/zh-CN/event-stream.md)。

## 事件历史与读取确认回归

`npm run test:event-page` 覆盖筛选验证、响应解析和私密请求期限，纳入 CI 和前端质量门禁。
`npm run test:event-page-browser` 在 React StrictMode 下挂载真实 Events 页面、Sidebar 和确认组件。
只有路由／页面存储和 Engine 传输使用夹具，并提供受控响应和暂停时钟；不需要运行中的服务器。
它使用上述可选 Playwright／Chromium 设置，以及已安装的 Next.js／TypeScript 工具链。

`npm run test:event-actions-browser` 运行已构建前端的原生 JSON 下载、四语言 320 px 非法区间
控件和显式读取确认重试。与既有事件、确认、运行时、断点和退出登录生产浏览器测试一起运行。
全部 Engine 请求均被模拟。读取确认仍影响当前账户的全部事件；没有增加筛选 ID 或持久读取
确认。见[问题排查 07](../docs/zh-CN/functional-network-bug-hunt-07.md)。
