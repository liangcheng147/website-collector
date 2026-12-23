# 下一步只执行下一张卡

当前任务：[10-F.1](10-F.1.md) 待执行（跨语言 URL 归一化，插入在 10-G 之前）

上轮已知：`codex/desktop-ui @ d65926e`（10-F 功能矩阵完成；修复隐藏选择未裁剪；06-A 至 06-R、06-S.1、07-A 至 07-H 已提交，07-I、08-A 至 08-J、09-A 至 09-H、10-A 至 10-E 已记录）。

验证：`stage10-func` 2 通过（10,000 条滚到底部、隐藏选择裁剪）；Vitest 602 通过；`npm run build` 0。
缺口：Unicode 主机与 punycode 未归一化，重复检测会漏判；已拆 `10-F.1`。
阻塞：无。
下一步：执行 10-F.1，先读 AGENTS.md、RULES.md、NEXT.md、10-F.1.md。
结果文件：docs/ui-tasks/10-F.result.md