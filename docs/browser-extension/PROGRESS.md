# 浏览器集成实现记录

开发分支 codex/browser-extension。任务说明见 [EXECUTION.md](./EXECUTION.md)。
测试平台：Windows 10 专业版 19045，Node 24.14.0，Rust 1.97.1；Chrome 159.0.8154.112，Edge 159.0.4402.78。
- 01 区分托盘左右键并联动关闭设置。关闭单测 8 项通过。Windows 托盘仍需实机操作。
- 02 扩展收藏事务。临时库创建、更新、去重、网址校验及版本冲突测试通过。
- 03 本机服务。真实回环 HTTP 测试通过，含鉴权、端口、轮换、并发和关停。Windows DPAPI 存取通过。
- 04 桌面独立设置分区。模拟 IPC 回归 900×600 和 1200×800 均通过。
- 05 MV3 工程及通信。扩展地址、受限网页和最近项单测 3 项通过。表单与打包在 06 接入。
- 06 收藏表单、分类标签、重复编辑、选文、保存反馈完成。版本引用绑定网址与库并在 10–20 分钟后过期。ZIP 在 Chromium 与 Rust 临时库连接测试通过。
- 07 浏览器实测与回归。Chromium 实载 ZIP 解压目录，用真实工具栏和 Rust 临时库验证；Chrome 159 与 Edge 159 使用模拟 API 检查界面。桌面 Playwright 首次 240 通过、3 性能项跳过，2 项导航用例更新分区清单后连同相关测试 5 项复测全过。
- 08 构建与交接。根项目 lint、677 项单测（59 文件）、生产构建和 Playwright 242 项通过（3 项性能基准跳过）均通过；Rust 测试 219 项通过、1 项实机扩展夹具忽略。扩展 check、9 项单测和 pack 通过；ZIP 根直接含 manifest.json，排除源码映射、开发密钥、模拟配置和 node_modules，产物 extension/guiji-connect-v0.1.0.zip。ZIP 解压到临时目录配 Rust 临时库实测：Chromium 与 Edge 159 全流程通过；Chrome 159 品牌版忽略命令行 --load-extension，改在独立临时配置的 chrome://extensions 手动加载，确认扩展 0.1.0 已启用、Service Worker 已注册、配对弹窗打开且无页面错误。Chrome 159 与 Edge 159 的模拟 API 界面回归通过。根 dist、Tauri 配置和发布工作流均不打包扩展；新增仅手动触发的 Browser Extension 构建工作流，不上传发布。未测：手动 Browser Extension 工作流未在 GitHub Actions 云端触发（未推送）；Windows 系统托盘左右键及隐藏后设置/检测/星标/最近访问/退出、浏览器原生右键菜单与选中文字和链接重叠时的实际分组。下一卡：无，等待用户确认。
- 修复：首次开启被端口占用阻断后，端口输入与“应用”不再禁用；可保存新端口后再开启服务，或直接改端口后开启。Playwright 新增 2 项端口占用恢复用例（900×600、1200×800）通过；便携包 `portable-0.7.2-r2/` 随附解压后的 `extension/` 与 ZIP，避免误选源码目录或直接选择 ZIP。
- 修复：受限页面（浏览器内部页、非 HTTP(S) 等）也先查询本机服务状态，标题栏按实际连通显示“已连接/未连接”；在线时只提示页面无法收藏，离线时显示连接错误并可从“重新连接”恢复。Chrome 159 与 Edge 159 模拟 API 渲染回归、Chromium 与 Edge 159 真 MV3 + Rust 临时库 smoke 均通过；重新 pack 并同步便携包 `extension/` 与 ZIP。
- 发布准备：桌面端版本升至 0.8.0（`package.json`、`package-lock.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、`src-tauri/tauri.conf.json` 同步），README 与 Release 说明补充浏览器扩展集成；扩展保持独立版本 0.1.0。
