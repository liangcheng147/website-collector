# 归集浏览器扩展

本地测试版 0.1.0，支持 Chrome 和 Edge。需要配套的桌面程序，旧版如没有“设置 → 浏览器扩展”则无法连接。

## 首次使用

1. 如果原版归集仍在运行，从托盘彻底退出。启动本分支构建的 website-collector.exe。测试版使用当前归集的数据目录设置，请先核对收藏库和备份。不要直接覆盖原安装目录。
2. 打开 **设置 → 浏览器扩展**，开启浏览器集成。看到服务运行中后，核对端口，复制通信密钥。
3. 将 guiji-connect-v0.1.0.zip 解压到固定文件夹。也可以使用本地构建的 extension/dist 文件夹。
4. 打开 chrome://extensions 或 edge://extensions，启用开发者模式，选择“加载已解压的扩展程序”，选中直接包含 manifest.json 的文件夹。将归集固定到浏览器工具栏。更新时替换该目录的构建文件并点击扩展管理页的重新加载。
5. 在普通网页点归集图标，核对端口，粘贴通信密钥，测试连接后保存设置。测试连接本身不会保存。重新配对使用右上角齿轮。
6. 点击工具栏图标或右键网页、链接、选中文字，检查标题、分类、标签、星标和备注，再按“保存收藏”。从带选文的链接调用时优先处理选中文字。浏览器有可能把重叠的上下文菜单项归入同一子菜单。右键优先在当前页右上角显示独立的扩展浮层。点 × 或按 Esc 关闭，已修改的表单在关闭或再次右键时会请求确认。切换到桌面应用可保留原标签页，刷新、导航或关闭网页会销毁该页的未保存输入。页面太小或无法加载浮层时回退到独立小窗口。再次收藏同一网址会编辑已有记录；多个重复项需核对所选记录。

桌面端完全退出后扩展不会自动唤起。需要常驻时，在“设置 → 常规”选择最小化到托盘。关闭服务保留端口和密钥，重新生成密钥会使旧连接失效。端口占用时在两端改为同一可用端口。浏览器内部页面、非 HTTP(S) 页面及带账号密码的网址不支持收藏。

## 编辑冲突与更换连接

- 遇到保存冲突时点击“重新核对”。如果所选记录没有变化，扩展保留草稿。记录有变化时，确认后才会载入最新内容，并按原记录 ID 定位。原记录消失后需重新选择，全部消失时可点“重新收藏”进入新增表单。以上操作都需要再点保存才会写入。
- 在编辑期间更换连接，扩展先查询目标库的当前网址。切换到不同收藏库前会请求确认。取消或读取失败时，点击左上角返回即可继续编辑原草稿。
- 如果另一弹窗已更换连接，旧弹窗的提交会被拦截。可先复制需要保留的内容再重开弹窗，或在连接设置里重新配对。

## 数据和权限

- 申请 activeTab、contextMenus、storage、scripting 和本机 127.0.0.1 的访问权限。仅在用户使用右键菜单后在当前标签页插入浮层。公开入口限 index.html，嵌入时凭绑定标签页的一次性标识加载，密钥和表单在扩展自己的框架里处理。使用工具栏或右键时读取目标信息，点保存才写入收藏。右键窗口用一次性标识读取浏览器会话内的上下文，不把网址或选文放在窗口地址中。
- 桌面服务固定监听 IPv4 回环，默认端口 29120。每台设备首次开启生成独立密钥，Windows 上用当前用户 DPAPI 保护，配置位于应用的本机数据目录 browser-connection.dat。扩展的密钥和最近项存储在当前浏览器本地，不经同步。不要分享通信密钥、浏览器配置目录或含密钥的截图。
- 仅发送四类请求，分别为状态、指定网址查询、保存和显示已运行主窗。保存冲突会保留草稿，需要重新核对。备注上限 200 个 UTF-16 单元。新分类为一级分类，新分类和新标签随收藏一起创建。最近项只统计该浏览器和当前库成功保存的分类及标签。
- 解压版使用 manifest.key 公钥固定扩展 ID，须与桌面服务的允许来源匹配。未来变更分发身份时需同步检查两端。扩展没有云服务或自动更新逻辑。

## 独立构建与验证

建议使用 Node.js 24，在仓库根目录运行。构建时直接复用桌面图标。

~~~powershell
npm --prefix extension ci
npm --prefix extension run check
npm --prefix extension test
npm --prefix extension run pack
~~~

pack 先执行类型检查和 Vite 构建，然后校验 ZIP 的根目录清单、入口、图标、版本、源码映射和非发布文件。检查会沿弹窗和后台脚本的引用查找依赖，拒绝缺失的文件和未引用的资源。产物为 extension/dist 和扩展目录下的版本化 ZIP。安装和运行不需要 Node.js。

`.github/workflows/extension.yml` 只能在 Actions 页面手动运行（Browser Extension）。上传 ZIP 前会运行单测、打包并用 Chromium 加载解压后的扩展，检查设置页、样式及后台监听，再用模拟数据测试界面。流程不监听 `v*` 标签，也不会触发桌面发布或上架商店。`extension/package.json` 的版本独立于桌面端。

真实 MV3 联调在单独的 Chromium 配置目录进行，Rust 测试进程只操作随机临时库。先按仓库 AGENTS.md 配置 LIB 并运行 cargo test --locked --manifest-path src-tauri/Cargo.toml，然后在仓库根执行。

~~~powershell
Push-Location extension
npx playwright install chromium
Pop-Location
npm --prefix extension run smoke -- --load-only
npm --prefix extension run render -- --chromium
$env:GUIJI_FIXTURE = (Get-ChildItem src-tauri/target/debug/deps/website_collector_lib-*.exe |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
npm --prefix extension run smoke
npm --prefix extension run render
~~~

smoke 用解压后的扩展测试通信、工具栏弹窗、编辑和并发冲突，默认使用 Playwright Chromium；设置环境变量 `GUIJI_CHANNEL=msedge` 可用本机 Edge 实载同一 ZIP。Windows 品牌版 Chrome 会忽略命令行 `--load-extension`，需要在 `chrome://extensions` 的开发者模式中手动加载解压目录。render 使用本机安装的 Chrome 和 Edge，模拟扩展 API，检查不同宽度、深浅色、重复记录和失败重试。这些脚本都不会安装到日常浏览器。原生右键菜单、浏览器实际上下文分组和 Windows 系统托盘仍需要桌面实测。
