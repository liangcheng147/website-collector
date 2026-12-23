# 下一步只执行下一张卡

当前任务：[10-G](10-G.md) 待执行

上轮已知：`codex/desktop-ui @ 8e72d7d`（10-F.1 跨语言 URL 归一化完成；10-F 功能矩阵完成；06-A 至 06-R、06-S.1、07-A 至 07-H 已提交，07-I、08-A 至 08-J、09-A 至 09-H、10-A 至 10-F 已记录）。

验证：Rust 180 通过（data:: 43）；Vitest 603 通过（58 文件，url.spec 5 个）；`npm run build` 0。
缺口：无跨语言 URL 去重缺口；`check::normalize_url` 与 `data::normalize_url` 仍未统一，已记录。
阻塞：无。
下一步：执行 10-G，先读 AGENTS.md、RULES.md、NEXT.md、10-G.md。
结果文件：docs/ui-tasks/10-F.1.result.md