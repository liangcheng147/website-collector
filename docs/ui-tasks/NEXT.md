# 下一步只执行下一张卡

当前任务：[08-A](08-A.md) 待执行

上轮已知：`codex/desktop-ui @ 7ce9808`（07 阶段全部完成；06-A 至 06-R、06-S.1、07-A 至 07-H 已提交，07-I 仅验证记录）。

验证：07-I 开发构建启动冒烟通过（临时 APPDATA，进程启动后清理）；`npm run build` 0、Rust 全量 140 通过、07-H 目标 Vitest 196 通过、Playwright 24 通过。
未测：真实二次启动、托盘隐藏/恢复、Alt+F4、开机项、全局快捷键冲突、双窗并发、隐藏主窗保存、退出失败人工验收；数据与备份页登记给 08。
缺口：无未修复功能缺口。
阻塞：无。
下一步：执行 08-A，先读 AGENTS.md、RULES.md、NEXT.md、08-A.md。
结果文件：docs/ui-tasks/07-I.result.md