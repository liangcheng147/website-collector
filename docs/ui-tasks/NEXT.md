# 下一步只执行下一张卡

当前任务：[08-F](08-F.md) 待执行

上轮已知：`codex/desktop-ui @ 3132134`（08-E2 迁移执行完成；06-A 至 06-R、06-S.1、07-A 至 07-H 已提交，07-I、08-A 至 08-E1 已记录）。

验证：Rust 全量 163 通过（新增 4 个执行测试）、Vitest 全量 580 通过、`vue-tsc` 0、`npm run lint` 0、`npm run build` 0。
未测：真实跨盘/双窗迁移、断电级故障注入、Playwright（本卡只新增迁移面板执行入口）。
缺口：无未修复功能缺口。
阻塞：无。
下一步：执行 08-F，先读 AGENTS.md、RULES.md、NEXT.md、08-F.md。
结果文件：docs/ui-tasks/08-E2.result.md