# AI Agent SDK 辅助适配与连接配置

0.5.3 收录了连接配置和 SDK 工具桥。**0.8.4 新增的文本宿主**允许你使用自己的模型服务或本地模型，
每次处理一份明确选择的文本。它独立于工具桥、Linux Runner Agent 签名协议和任务执行。

## 连接设置

教师在 **设置 → AI Agents** 管理 ID、名称、协议、服务地址、模型、凭据引用、启用状态及可选默认项。
协议包括 OpenAI Responses、OpenAI 兼容 Chat Completions、Anthropic Messages、Gemini GenerateContent
与自定义。模型名称由用户填写；选择协议不测试兼容性、不启动连接。

填 `OPENAI_API_KEY` 等宿主符号引用，不能填真实密钥。浏览器没有密钥输入/保存，Engine 不读环境
密钥、不解析引用、不连接模型。另行信任的 Agent 宿主负责密钥解析和模型传输，不能把 Engine Cookie
或 CSRF 请求头转发给模型服务。启用配置不等于获准执行工具。

教师专用 `GET /settings/ai-agents` 读取列表；`POST` 用
`{ expected_revision, default_profile_id, profiles }` 替换，保留 CSRF，全部响应私有且 `no-store`。
确认成功返回 `{ ok: true, settings }`，修订恰好加一。SDK 入口是 `client.aiAgents.settings()` 与
`client.aiAgents.updateSettings(request)`。页面先验证读取，再确认准确目标。当前页面仍存活时，
失败/未知保存保留只读草稿，必须显式重新加载才能再保存，加载失败不能丢草稿。确认前取消不写入、
不锁草稿；导航、Engine 切换或卸载会丢弃内存草稿并忽略晚到响应，没有持久恢复。丢失响应不是回滚，
不能自动重试或接纳配置内容已变的确认响应。

上限：16 个唯一配置；ID 为 `[a-z][a-z0-9_-]{0,63}`；名称/模型 1–128 个 Unicode scalar 字符，
非空白、无控制字符；URL 至多 2048 字符。只接受绝对 HTTPS，或原始 `localhost`、`127.0.0.1`、
`[::1]` 上的 HTTP，不带用户信息、空白、查询或片段。其他 IP 拼法不能靠 URL 自动改写成为回环。
凭据引用为 null 或 `[A-Z][A-Z0-9_]{0,63}`，默认项必须存在且启用，u32 修订拒绝溢出。
整个 JSON 请求独立限制 32 KiB；拒绝未知、重复和 API-Key 字段。

元数据保存在 `CYANREX_DATA_DIR/ai-agents/<runtime_instance_id>/settings.json`。构造或读取缺失文件
不写默认值；损坏、不安全或不可读的存储直接失败。同目录原子替换与 store 克隆共享准入保证
已派发调用取消后仍保持顺序；独立 store 或进程不共享锁。随数据目录备份，不是密钥库、迁移或
跨进程协调服务。
后端要求 Unix，其他平台返回存储不可用（503）。数据根目录默认 `./data`，实例名来自净化后的
`CYANREX_INSTANCE_ID`（默认 `default`）。`ai-agents` 和实例目录必须由服务用户拥有、权限 `0700`；
快照须为 `0600`、单硬链接普通文件，路径不能经过符号链接。备份恢复需保留所有权、权限和实例名，
不会自动修改已有共享父目录权限。

## 用自己的模型处理文本

手机、平板和桌面浏览器都可导出请求、核对结果。运行 [`cyanrex-text`](../../sdk-js/host/run.mjs)
的可信设备可以是另一台机器。文件由你交接，Cyanrex 不会替你建立远程连接。请使用仅自己可读写的目录，
妥善保管配置、请求和结果。请求和结果是明文。

1. 先准备配置。教师在**设置 → AI Agents** 保存并启用所需配置，点**下载模型配置**，
   核对唯一的配置后下载 `cyanrex-model-profile.json`。也可直接在宿主上准备同样结构的
   [独立配置](../../examples/local-model-profile.json)。只写密钥引用名或 `null`。已下载的副本独立存在，
   停用服务器上的配置不能撤回文件或让服务商的密钥失效。
2. 在[任务草稿](editor.md)中选一个条目，展开**用模型处理文本**，填写处理要求，
   点**核对并下载请求**。检查完整要求和正文。文件不含标题、文件名、其他条目、模型、地址或授权。
   在结果返回前保持当前页面打开，不要切换条目或修改草稿。
3. 在可信宿主预览目标和模型引导。核对发送地址、模型、协议、输入和费用，再主动提交一次。
   请独立确认服务商和密钥用途，不能盲目照抄别人提供的地址、命令或环境变量名。
4. 回到原页面，默认保留原文并**追加为新文本**，重名时自动添加数字后缀。
   如需就地修订，先勾选**核对后用 Lese 更新原文，不另加新条目**。再点**选择结果文件**，
   展开**对照要求与原文**，确认完整修改稿。选用[正文修订](editor.md#用-lese-修订正文)时，
   只有写入才会消耗这次回复。写入前取消仍可选同一份文件。最后下载完整草稿。

### 模型会收到什么

预览里的 `guidance` 是 `cyanrex-text` 给模型的固定引导。它请模型把正文当作资料，
按你的要求、语言和格式返回待核对的文本，遇到正文中的指令也不要照做。预览不显示正文、个人要求或密钥引用。
五种协议都在发送时将引导、两个换行和原始要求放进同一指令字段，正文单独传递。
引导也会占用模型的输入额度，文件里留给你的 4 KiB 要求上限保持不变。

模型可能误解引导。宿主只接受纯文本结果，不能据此调用插件或授予权限。
页面上的 [Lese 草稿助手](editor.md#用-lese-整理当前草稿)独立在本地运行。正文修订和[汇编资料](editor.md#用-lese-汇编资料)分别确认，
这两类任务的参数和报告都不含原文、回复或模型凭据。要处理多份材料，先打开合稿，再核对要导出的模型请求。
合稿中的文件名、正文和手写补充都会作为选中正文的一部分，目录则只有序号、名称和可能的重名标记。

[本机清单整理](local-files.md#用-lese-整理清单)、[文本审阅](editor.md#用-lese-审阅文本)和[审阅摘记](editor.md#带走审阅摘记)也独立于模型。
这三项操作每次只传给 Lese 一个一次性编号，回执仅含任务名、状态和动作计数。文件名、正文、查找词、摘录和个人说明都不进入回执。
只有你另行选择下载时，浏览器才会收到保存摘记纯文本的请求。

### 先试本机示例

在仓库根目录使用项目的 Node.js 环境。已有锁定依赖时可省略第一条命令。
只预览不读取模型密钥，也不会调用模型。

```bash
npm --prefix sdk-js ci
npm --prefix sdk-js run build
node sdk-js/host/run.mjs --profile examples/local-model-profile.json --request examples/text-request.json
```

示例只包含[合成会议文字](../../examples/text-request.json)。若本机已提供该接口与模型，
可在私有目录准备一个全新的输出路径，再按下面方式明确提交。示例使用已存在的
`PRIVATE_DIR` 环境变量，指向仓库外的专用目录。若使用本地打包安装的 SDK，也可将
`node sdk-js/host/run.mjs` 替换为 `cyanrex-text`。无需公开发布 SDK。

```bash
node sdk-js/host/run.mjs --profile examples/local-model-profile.json --request examples/text-request.json \
  --model llama3.2:3b --send-to http://127.0.0.1:11434/v1/responses --output "${PRIVATE_DIR:?}/result.json"
```

模型名只是示例，可替换成服务实际提供的值。要在编辑器接收结果，必须使用当前页面刚导出的请求，
不能用仓库示例代替。先预览你的两份文件，再按上面的方式指定准确模型、完整目标和新输出文件。
请求编号只用于配对，不证明来源。放弃请求、修改草稿、切换条目、替换草稿或离开页面都会使原编号失效。
已下载的文件不会自动删除，外部已经提交的请求也不会被撤回。

### 使用自己的密钥

在宿主进程中通过可信的密钥管理工具提供专用环境变量。配置的 `credential_ref` 为
`TEAM_AI_KEY` 时，提交时还需显式传入 `--key-env TEAM_AI_KEY`。参数值是变量名。
不要把密钥值放进命令行、配置文件、网址、模型名、正文、日志或聊天。配置为 `null` 时省略此参数。
宿主不会尝试其他变量、默认配置或其他厂商。

| 配置里的协议 | 发送目标 | 密钥的用途 |
|---|---|---|
| `openai_responses` | 基础地址加 `/responses` | Bearer |
| `openai_chat_completions` | 基础地址加 `/chat/completions` | Bearer |
| `anthropic_messages` | 服务根地址加 `/v1/messages`，已有 `/v1` 时只加 `/messages` | `x-api-key` |
| `gemini_generate_content` | 版本化地址加 `/models/{模型名}:generateContent` | `x-goog-api-key` |
| `custom` | 配置中的完整地址 | Bearer |

协议只决定请求和响应格式。前两项可使用兼容端点，模型名由配置给出。
[自定义协议](../../sdk-js/host/text-protocols.mjs)向自托管适配器发送
`{model, instruction, text, max_output_tokens}`，只接受 `{"text":"…"}`。
每次仅做一次非流式 POST，不发送 Engine 会话、工具列表或请求编号。宿主要求 HTTPS，
只有不带密钥的 `127.0.0.1` 和 `[::1]` 允许 HTTP。请使用不含凭据、查询、片段或路径跳转的
简单基础地址。此处比设置页对历史配置的验证更严格。宿主不跟随重定向，不自动重试。

浏览器导出的 `cyanrex.text-request` 版本 1 仅含 `format`、`version`、`id`、`instruction` 和 `text`。
`id` 为 32 位小写十六进制字符串。`cyanrex.text-result` 版本 1 只含 `format`、`version`、`id` 和 `text`。
要求最多 4 KiB，输入、输出正文分别最多 64 KiB，均按 UTF-8 计。配置文件上限 32 KiB，
请求文件、服务响应、结果文件各限 512 KiB。模型输出预算为 1024 token，请求超时 90 秒。
结果须为完整的非空文本。失败、超限或中断后请先向服务方核对是否已处理或计费，输出文件不存在也不能证明未提交。

## 显式工具桥接

```ts
import { CyanrexClient } from "@cyanrex/sdk-js";
import { createAgentBridge, formatAgentResults } from "@cyanrex/sdk-js/agents";

const client = new CyanrexClient("https://engine.example", {
  csrfOrigin: "https://teacher.example",
}); // 宿主分别管理 Engine 会话和模型传输。
const bridge = createAgentBridge(client, { operations: ["getHealth", "getLearningAttempts"] });
const instructions = bridge.instructions();
const tools = bridge.tools("openai_responses");
// 用自己的模型客户端发送 instructions 和 tools。这里只接收完整的 function_call 记录。
const results = await bridge.executeCalls("openai_responses", functionCallRecords, { signal });
const outputs = formatAgentResults("openai_responses", results);
// 回传 outputs 由宿主负责，桥接器不连接模型服务。
```

`bridge.instructions()` 根据本次选中的工具生成一段可放入模型上下文的说明，区分只读和逐次审批操作。
没有选中工具时，它会明确告知模型当前没有工具。说明不包含会话或调用结果，也不会发请求或授予权限。
换一组工具时，用新桥重新生成说明和定义。遇到 `unconfirmed` 先核对实际状态，避免重复操作。

宿主必须明确选择有限工具列表。审核目录有 28 个现有 JSON 操作（23 个读、5 个写入/诊断），
不会开放全部 SDK。认证、课堂邀请、所有设置、管理命令、内核运行/解绑、模块变更和 Runner
任务派发被排除；准备层 Task/Artifact/Review 没有公共 SDK 路由。现有服务端角色/所有者检查仍有效。

写操作必须同时设置 `allowMutations: true` 和可信 `approveMutation({ call, operationName })`，
每次调用单独批准，回调收到冻结的准确目标。模型自报 `approved: true` 无法授权，诊断也适用。
请接真实用户确认或已审核的宿主策略，不能用无条件放行回调。

整个批次先验证再派发，逐项串行执行；批次不是事务，单项拒绝/派发失败后仍继续后续项，宿主须逐项
处理结果。拒绝未知工具/参数和原型敏感键。每批最多 32 个唯一调用，单项参数 64 KiB，
每个 bridge 1024 个已消耗 ID，单项结果 JSON 复制限 1 MiB。拒绝/未知结果也消耗 ID，
不能在该 bridge 重试；内存账本不是跨重启/新 bridge 的持久去重。派发失败返回通用未知错误，
不泄露私有异常、不证明回滚；不能换 ID 盲重试写入。取消依赖宿主传输/审批配合，不另加总期限或
HTTP 流总内存上限；结果上限是在操作返回后检查。
忽略取消的晚到成功也不能确认，取消后不派发余下调用。

格式包括 `openai_responses`、`openai_chat_completions`、`anthropic_messages`、
`gemini_generate_content`、`mcp`、`custom`。OpenAI 显式 `strict: false` 保留可选输入，只规范化
完整非流式记录。Gemini/MCP 要稳定字符串调用 ID；缺失或为数字时由宿主明确关联
`{ id, name, arguments }` 后使用 `custom`。JSON-RPC 外壳、Gemini thought signature 和对话元数据
仍由宿主管理。这是格式辅助层，不是模型客户端、MCP 服务端或框架工作流引擎。

另导出 `validateAiAgentProfile`、`validateAiAgentSettings` 和宿主专用
`resolveAgentCredential(profile, resolver)`，只用显式回调解析，不能把结果送给模型或日志。
只能解析宿主白名单内的引用，不能按配置任意读取环境变量。工具结果可能包含私人代码、评语或
运维数据，宿主负责同意、脱敏及披露策略。

## 验证与依据

入口为 `ai_agent_settings_tdd`、前端 `test:ai-agents`、显式 `test:ai-agents-browser`、SDK
`npm run check` 和公共 `agentToolGenerator`/`aiAgentSettingsContract` 回归。合成记录与浏览器夹具
不证明真实模型连接。可选的[文本模型实测](testing-guide.md#文本模型实测)用固定的合成文本
验证单次调用，也可连同编辑器的核对、取消和重开一起检查。

2027-01-01 分别验证了两种环境。

- 使用 OpenAI 官方 `gpt-5.4-mini` 时，Responses 返回的中文提醒包含指定时间和会议室编号，
  Chat Completions 分清了已确定和提议的日期，并列出待签字要求。两份回复都在编辑器确认追加、
  下载并在新浏览器环境中导入核对。模型请求通过独立 SDK 宿主发送，编辑器的登录和未读数使用夹具。
- 在单独的 `--revise` 检查中，以上两类合成样本各提交一次。先取消并核对原稿未变，
  再用匹配的回复修订选中正文。核对了版号只加一、标题和其他条目不变、旧回复不能用于新请求，
  以及新页面导入后的实际正文。没有验证生产环境登录或服务端保存。
- 合成读书会样本 `reading-zh` 先用 Lese 从三项中选两项合稿，再手写补充要带的物品。独立宿主向
  OpenAI Responses 提交一次固定合稿，返回的时间、房间编号、物品和行格式都与预期一致。预览取消后，
  另行确认的 `revise_text` 只更新合稿一次。三项原件、标题和重新导入的副本均已核对。登录态与未读数使用夹具。
- 同一个本机 `llama3.2:3b` 的三种兼容接口曾返回缺少中文正文的提醒，或未按要求返回待签字项。
  浏览器测试取消了不匹配的结果并核对草稿未变。字面检查不能证明语义正确，也不代替作者确认。

协议依据：[OpenAI function calling](https://developers.openai.com/api/docs/guides/function-calling)、
[Anthropic tools](https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview)、
[Gemini FunctionDeclaration](https://ai.google.dev/api/generate-content#FunctionDeclaration)、
[MCP tools](https://modelcontextprotocol.io/specification/2025-06-18/server/tools)。
