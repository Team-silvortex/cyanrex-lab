# module-ebpf

本目录通过其版本化 `module.json` 清单被发现。它声明的集成范围包括：

- attach eBPF 程序
- detach eBPF 程序
- 流式传输 syscall／network／latency 事件

启动该目录条目只改变 Engine 控制状态，不执行本目录中的代码。
既有 Engine eBPF 服务仍是具有权威性的实现。Linux 内核要求适用于实际运行宿主，
用户可以在其他操作系统的浏览器里打开编辑器。

[内置教学包](../../docs/zh-CN/task-domain-boundary.md#内置-ebpf-教学包)负责模板、评估规则和教学视图。
任务编辑器中的[教学包转换器](../../docs/zh-CN/task-draft-publication.md#ebpf-教学包)无需启动本目录条目即可使用。
导入教学文本或选择 C 编辑器不会授予 `module.json` 中列出的任何能力。
