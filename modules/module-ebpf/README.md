# module-ebpf

[简体中文](README.zh-CN.md)

This directory is discovered through its versioned `module.json` manifest. Its declared integration
surface covers:

- attach eBPF program
- detach eBPF program
- stream syscall/network/latency events

Starting this catalog entry only changes Engine control state. The Engine runs no code from this
directory. Its existing eBPF services retain authority over runtime operations. Linux kernel
requirements apply to the runtime host, including when a user opens the editor on a different OS.

The [built-in teaching pack](../../docs/en/task-domain-boundary.md#built-in-ebpf-teaching-pack)
owns templates, assessment rules and teaching views. Its [lesson converter](../../docs/en/task-draft-publication.md#ebpf-lessons)
is available from the task editor without starting this entry. Importing lesson text or selecting
the C editor grants none of the capabilities listed in `module.json`.
