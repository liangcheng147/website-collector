# 下一步只执行下一张卡

当前任务：[09-B](09-B.md) 待执行

上轮已知：`codex/desktop-ui @ 032d120`（09-A 性能基线完成，无代码改动；阶段 08 全部完成）。

验证：生产构建 + 模拟 IPC 测量 1k/10k/100k：首次有效界面 347/413/1230ms，搜索 35/26/29ms，批量标记+保存 364/565/27174ms；`cargo test` 180 通过、Vitest 593 通过、`vue-tsc` 0、`npm run lint` 0、`npm run build` 0。
未测：真实 Tauri 冷/热启动、托盘恢复、快速收藏窗、空闲 CPU/内存、长时切页趋势、真实 Rust 写入耗时。
缺口：100k 批量保存 27.2s，超过 1s 目标，待 09 阶段优化或限制。
阻塞：无。
下一步：执行 09-B，先读 AGENTS.md、RULES.md、NEXT.md、09-B.md。
结果文件：docs/ui-tasks/09-A.result.md