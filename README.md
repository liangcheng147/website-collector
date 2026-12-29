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

- 列表显示原网站是否仍在运营。原页面 404、410 或跳转到首页时，若同站首页或本次检测的其他同站页面可用，网站显示正常，详情保留原链接的响应。不同子域、端口和已识别的独立项目分开判定。
- 网站要求登录、会员、人机验证或明确限制访问时视为存活。只有通用 403、证书警告或未知跨站跳转时保留已有结论和时间，没有历史依据时显示待确认。可在检查详情手动确认原站可用。检测不会代答验证码、登录或自动放行证书。
- 一次检测中完成请求、首页核对、异常重试和浏览器复核。核实永久关闭、域名停放或出售时判为失效。联网正常且全站在重试和浏览器复核后仍出现连接或服务器故障，会推定失效。临时故障也可能触发推定，清理时默认不勾选此类站点。下次检测恢复后立即判活。
- 限流时暂停该主机请求。若关闭重试，单次网络或网关错误不能推定失效。断网、检测引擎故障、取消或证据不足都不新增失效。常规定时检测仍遵守设置。
- Windows 安装包包含 Node 和 Playwright 运行时。系统已安装 Edge 时优先以独立会话复核，启动失败时使用 WebView2。复核会向目标站点、首页及网页资源发送请求，不读取日常浏览器的登录信息。默认一次只复核一个页面。
- Windows 开发及打包命令自动准备浏览器运行时。手动运行以下命令可通过本机临时网页验证 Edge、WebView2、页面跳转、延迟加载、访问拦截和取消。

```bash
npm run prepare:review
cargo test --manifest-path src-tauri/Cargo.toml --lib --locked --features webview-smoke local_webview_review -- --ignored
```

## 发布流程

推送版本标签（如 `v0.9.5`）会自动触发 [GitHub Actions](.github/workflows/release.yml) 在云端构建安装包并创建 Release。

```bash
git tag -a v0.9.5 -m "归集 v0.9.5"
git push origin v0.9.5
```

## 许可证

[MIT](LICENSE)
