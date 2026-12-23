# 下一步只执行下一张卡

当前任务：[09-H](09-H.md) 待执行

上轮已知：`codex/desktop-ui @ 036922c`（09-G 图标与空闲完成；06-A 至 06-R、06-S.1、07-A 至 07-H 已提交，07-I、08-A 至 08-J、09-A 至 09-F 已记录）。

验证：Rust 全量 180 通过（favicon 14 个）、Vitest 全量 602 通过（58 文件，useFavicon 4 个）、`vue-tsc` 0、`npm run lint` 0、`npm run build` 0。
未测：真实 10 万行滚动图标并发、最小化窗口 CPU/网络采样、真实退出资源释放、Playwright。
缺口：无图标队列/退避/隐藏暂停未实现项。
阻塞：无。
下一步：执行 09-H，先读 AGENTS.md、RULES.md、NEXT.md、09-H.md。
结果文件：docs/ui-tasks/09-G.result.md