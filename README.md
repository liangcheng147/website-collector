# 归集（Website Collector）

一个本地优先的网站收藏管家。整理、分类、检测你的收藏链接，支持多级分类、标签体系与回收站。

![Tauri](https://img.shields.io/badge/Tauri-v2-24C8DB) ![Vue](https://img.shields.io/badge/Vue-3-42B883) ![Rust](https://img.shields.io/badge/Rust-stable-orange) ![License](https://img.shields.io/badge/License-MIT-blue)

## 当前源码的功能

发布版的功能以对应版本说明为准。

- **侧栏** 顶部固定全部网站和未分类，底部固定失效链接和回收站。中间的分类与标签共用滚动区，默认展示 6 个常用标签。拖动分隔线调宽，双击恢复 190 像素。
- **快速收藏** 按 `Ctrl+N` 添加。可用剪贴板网址，或每行粘贴一个链接，批量跳过无效和重复项。连续添加会保留分类和标签。
- **星标与历史** 在列表点星号置顶。打开「访问与添加」查看最近访问、经常访问、最近添加和 90 天未访问。老收藏缺少日期时不会凭空推算添加时间。
- **查找与整理** 按 `Ctrl+F` 搜索名称、网址、备注、分类与标签。多个词用空格分隔。支持三级分类、拖拽、批量整理、保存组合筛选。列表设置可调整列和行高。
- **快捷键** `Ctrl+K` 打开命令面板。列表内可用方向键选择、`Enter` 打开、`F2` 编辑、`Delete` 移入回收站、`Ctrl+Z` 撤销最近一次移动或移入回收站。
- **检测** 可按分类、标签、所选或全部检测，分别判断网站存活和原链接状态。定时检测默认关闭，仅在软件运行时执行，可限定为未检测或超过 30 天未检测的站点。
- **导入导出** 支持浏览器书签 HTML、Markdown、JSON。导入前预览新增、冲突、重复和无效数量。HTML 合并，Markdown 可合并或覆盖，JSON 用于整库恢复。
- **外观** 支持亮色、暗色、跟随系统、配色与界面缩放。
- **浏览器扩展** 在「设置 → 浏览器扩展」开启本机服务并复制通信密钥。配套 Chrome / Edge 扩展支持工具栏弹窗，以及在当前网页内右键收藏网页、链接或选中文字，可编辑分类、标签、星标和备注。扩展为独立本地测试版，安装与独立构建见 [extension/README.md](extension/README.md)。

## 技术栈

| 层 | 技术 |
|---|---|
| 前端 | Vue 3 · TypeScript · Pinia · Vite |
| 桌面框架 | Tauri 2 |
| 后端 | Rust |
| 测试 | Vitest（前端） · cargo test（Rust） |

## 安装

从 [Releases](https://github.com/liangcheng147/website-collector/releases) 下载对应安装包：

- `SiteCollector_<版本>_x64-setup.exe` — NSIS 安装器（推荐）
- `SiteCollector_<版本>_x64_en-US.msi` — MSI 安装包

> 依赖 [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) 运行时（Windows 10/11 通常已内置）。

## 开发环境

需要安装 [Node.js](https://nodejs.org/)（建议 22.13+）与 [Rust](https://www.rust-lang.org/)（stable）。

```bash
# 安装依赖
npm ci

# 启动开发模式（热更新）
npm run tauri dev

# 运行测试
npm run lint
npm test
npm run build
npx playwright install chromium
npx playwright test
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

浏览器扩展有独立依赖、测试和版本号，安装与加载方式见 [extension/README.md](extension/README.md)：

```bash
npm --prefix extension ci
npm --prefix extension run check
npm --prefix extension test
npm --prefix extension run pack
```

本地完整打包需要更新签名私钥。仅验证安装器时可跳过更新产物，详见 [开发说明](AGENTS.md)。

### 结构说明

```
src/                  # 前端源码
  components/         # Vue 组件
  store/              # Pinia 状态
  composables/        # 组合式函数
  api.ts              # Tauri IPC 调用
src-tauri/            # Rust 后端
  src/                # Tauri 命令
  tauri.conf.json     # 应用配置
```

## 数据存储

程序优先使用可执行文件旁的 `data/`，不可写时回退到用户数据目录。可在设置里查看实际位置。收藏库是 `websites.json`，已有库每天首次修改前（按 UTC 日界）以及每次导入前自动备份，默认保留 10 份。建议将 JSON 另存到其他磁盘用于迁移和灾难恢复。

默认仅记录从归集成功打开的链接的最近访问时间和累计次数。可在设置里关闭记录或清除当前库的访问记录，已有备份保留原内容。搜索历史单独存于本机，可在筛选面板清空。获取标题、图标、检查链接与软件更新时会发起网络请求。

## 存活检测

- 识别到登录、会员权限或人机验证时显示“正常”，并说明原因。检测不会登录账号或代答验证码，也无法保证页面内容符合预期。
- 检测会结合响应头、页面提示、可见控件、表单位置和动态变化识别安全验证。仅加载验证码脚本不会直接判定需要验证。无法确认的验证页或明确拒绝访问时显示“待确认”，不会计入连接失败次数。能识别验证服务时，详情会显示服务名称。
- 原链接返回 404、410 时显示“页面异常”。部分站点会用 521、503 等响应要求浏览器验证，识别到验证页时显示“正常”并注明原因。其余服务器错误由浏览器复核原链接，复核仍报错时显示“页面异常”，证据不足时显示“待确认”。同源首页可用不能证明原链接正常。
- 拒绝访问、限流、证书异常或证据不足时显示“待确认”。同一轮内重复网址复用结果，遇到限流暂停该主机剩余请求。联网检查失败时停止本轮检测。
- Windows 使用独立的隐藏 WebView2 复核可疑结果，包括只有加载占位内容的 HTML。页面跳转后重新观察，每 500 毫秒采样一次，通常稳定 1.5 秒后判断，疑似验证页延长至 3.5 秒，单次复核最多等待 15 秒。持续空白、仍在加载或仅跳回首页时保留“待确认”。详情会区分验证门槛与实际渲染内容。
- 原链接、适用的首页及浏览器复核均连接失败，且联网检查通过，才计入失败轮次。至少 3 轮、计数间隔至少 30 分钟、首尾跨度至少 24 小时才判为“失效”。旧版缺少证据的失效记录需重新检测。无法完成浏览器复核时不新增失效判定。
- 同一时间只运行一个浏览器复核。取消检测会关闭正在复核的窗口并跳过排队任务，已经发出的普通 HTTP 请求可能仍会完成。三个不同主机连续连接异常时会立即重新检查网络。
- 检测会向联网检查站点、收藏链接及必要的首页发起请求。浏览器复核会加载网页资源，使用独立的隐私会话。

Windows 可用以下命令单独验证 WebView2。测试用本地 HTTP 服务模拟登录页、延迟跳转和加载、502 错误与持续空白，检查取消后有无残留复核窗口。

```bash
cargo test --manifest-path src-tauri/Cargo.toml --lib --locked --features webview-smoke local_webview_review -- --ignored
```

## 发布流程

推送版本标签（如 `v0.9.3`）会自动触发 [GitHub Actions](.github/workflows/release.yml) 在云端构建安装包并创建 Release。

```bash
git tag -a v0.9.3 -m "归集 v0.9.3"
git push origin v0.9.3
```

## 许可证

[MIT](LICENSE)
