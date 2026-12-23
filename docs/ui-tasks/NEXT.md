# 下一步只执行下一张卡

当前任务：[10-F](10-F.md) 待执行

上轮已知：`codex/desktop-ui @ 7f187d3`（10-E 桌面矩阵完成，无代码改动；10-D 视觉矩阵 19 通过；10-C Rust 180 通过；10-B 全量 Playwright 101 通过）。

验证：隔离临时 APPDATA 下开发版冷启动到可见主窗口 7.2s；单实例第二次启动退出且进程数 1；损坏库错误态窗口正常显示；截图 `output/visual/10-E/dev-startup.png`、`dev-corrupt-library.png`。
未测：深色、慢库、原生右键、托盘、全局快捷键、快速收藏窗、安装版（需 GUI 操作或签名构建）。
缺口：无桌面回归失败；安装版与托盘/快捷键/快速窗待人工验收。
阻塞：无。
下一步：执行 10-F，先读 AGENTS.md、RULES.md、NEXT.md、10-F.md。
结果文件：docs/ui-tasks/10-E.result.md