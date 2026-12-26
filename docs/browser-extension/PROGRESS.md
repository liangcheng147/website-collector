# 浏览器集成实现记录

开发分支 codex/browser-extension。任务说明见 [EXECUTION.md](./EXECUTION.md)。
- 01 区分托盘左右键并联动关闭设置。关闭单测 8 项通过。Windows 托盘仍需实机操作。
- 02 扩展收藏事务。临时库创建、更新、去重、网址校验及版本冲突测试通过。
- 03 本机服务。真实回环 HTTP 测试通过，含鉴权、端口、轮换、并发和关停。Windows DPAPI 存取通过。
