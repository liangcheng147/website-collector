# AGENTS.md

本地优先的网站收藏桌面应用（Tauri 2 + Vue 3 + Rust）。前端是 `src/`，Rust 后端是 `src-tauri/`。

## 命令

- 完整开发（带桌面窗口 + 热更新）：`npm run tauri dev`
- 仅前端（浏览器，无 Tauri 运行时，需要桩接 `invoke`）：`npm run dev`
- 前端检查与测试：`npm run lint`、`npm test`。浏览器回归用 `npx playwright test`，首次运行先执行 `npx playwright install chromium`。
- Rust 测试：`cargo test --locked --manifest-path src-tauri/Cargo.toml`
- 类型检查 + 构建：`npm run build`（先 `vue-tsc --noEmit` 再做 `vite build`，缺一不可）
- 打包安装器：`npm run tauri build`（产物触发前会先跑 `npm run build`）

`.github/workflows/ci.yml` 在推送到 master 或向 master 提交 PR 时检查 ESLint、Vitest、类型与生产构建、Playwright 和 Rust 测试。`.github/workflows/release.yml` 由 `v*` 标签触发，运行前端单测，Tauri 打包前自动执行 `npm run build`。

## 关键约束与坑

- Vite 固定端口 **1420**（`strictPort: true`，见 `vite.config.ts`）。`tauri dev` 依赖此端口，改端口会启动失败。设置 `TAURI_DEV_HOST` 时 HMR 走 1421。
- `src/api.ts` 是前端与 Rust 的唯一契约：每个 `invoke('xxx', ...)` 必须对应 `src-tauri/src/commands.rs` 里一个 `#[tauri::command]`。新增或改名时同步 `src-tauri/src/lib.rs` 的注册表、`src/types.ts` 和 e2e 桩。注意 Rust 字段序列化为 camelCase。
- 应用窗口是**无边框 + 透明**（`tauri.conf.json` 中 `decorations: false`、`transparent: true`），标题栏是前端手写的（`api.ts` 里的 `minimize_window` / `toggle_maximize_window` / `close_window`）。改窗口/拖拽相关样式要注意透明背景的坑。
- 优先在可执行文件旁的 `data/` 保存 JSON，安装位置不可写时回退到用户数据目录。用 `get_data_location` 查看生效路径。没有后端服务或数据库，不要假设有网络 API。
- 交互检测由 `src/store/checker.ts` 调度。先用 `check_connectivity_cmd` 检查联网，再用 `check_site_once_cmd` 请求原页面。网络失败经重试和 `verify_site_webview_cmd` 复核，连续两轮失败才标记失效。勿将访问受限、HTTP 错误或根域名可达当作原页面失效。
- 本机（Windows + VS BuildTools 18）编译 Rust 时链接器缺 `legacy_stdio_definitions.lib`：它只存在于 MSVC 的 `lib\onecore\x64` 而非桌面 `lib\x64`，且 `LIB` 环境变量默认不含该路径，导致 `cargo build`/`cargo clippy`/`cargo test` 报 LNK1181。跑 `cargo` 前先把 `C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\VC\Tools\MSVC\14.51.36231\lib\onecore\x64` 加进 `LIB` 环境变量（或在 VS 开发者提示符里运行）。CI 云端机器不受影响。

## 架构速记

- `src/store/app.ts` 组装 Pinia，`state.ts` 定义共享状态。站点、分类、标签、检测、选择、回收站和设置各有独立模块。普通保存经 `persist()` 和 `src/services/persistence.ts` 串行写入。
- `src/composables/` 中的 `useTableLayout` 管理列宽、密度与虚拟滚动，`useSidebarResize` 管理侧栏宽度，`useSchedule` 仅在应用运行时调度。
- `src/components/`：Vue 组件。
- `src-tauri/src/`：Rust 命令与逻辑。`commands.rs`（IPC 入口）、`data.rs`（读写/合并）、`check.rs` + `verify.rs`（检测）、`md.rs`（Markdown 导入导出）、`settings.rs`、`config.rs`。
- `src-tauri/capabilities/` 控制插件权限。使用新的插件能力时只放行所需窗口和操作。

## 修改与验证

- 共享逻辑优先用有类型的 Store 动作或组合式函数。组件负责显示和用户交互，颜色沿用主题变量。侧栏与表格改动至少验证 900×600 和 1200×800 两个窗口。
- 新增 JSON 字段要为旧库、回收站及备份提供兼容默认值。读取失败时保留文件并停止写入。导入先预览，确认时检查版本并备份。异步结果只应用到仍匹配的库、站点和 URL。
- 改行为时补回归测试。数据读写用临时目录，浏览器用模拟 IPC，避免接触用户收藏。提交前检查 Git 差异和相应的构建、测试结果。仅在明确要求发布时改版本、推送标签。

## 发布

推送 `v*` 标签（`git tag v0.1.x && git push origin v0.1.x`）触发 GitHub Actions 云端构建 NSIS/MSI 安装包并建 Release。本地无需手动构建发布产物。

**本地打包必须先设置 updater 签名私钥**：`src-tauri/tauri.conf.json` 里 `bundle.createUpdaterArtifacts: true`，同时 `plugins.updater.pubkey` 已配置。这种组合下 `npm run tauri build` 在缺少 `TAURI_SIGNING_PRIVATE_KEY` 环境变量时会**直接构建失败**（不是静默降级）。所以本地二选一：

- 要出可在线更新的产物：先设好私钥（PowerShell 示例）

  ```powershell
  $env:TAURI_SIGNING_PRIVATE_KEY = "<私钥 PEM 全文>"
  $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "<私钥密码>"
  npm run tauri build
  ```

- 只是本地验证能不能编译/跑安装包，跳过签名产物：

  ```powershell
  npm run tauri build -- --config '{"bundle":{"createUpdaterArtifacts":false}}'
  ```

CI 侧由 `.github/workflows/release.yml` 从 GitHub Secrets 注入这两个变量，无需在 runner 上手动设置。
