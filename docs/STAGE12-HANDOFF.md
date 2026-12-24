# 归集｜阶段 12 执行交接

## 给接手 AI 的指令

在本地分支 `codex/stage12-handoff` 上继续，首先执行 **12-01**。代码基线为 `161f160`，起点为 `codex/desktop-ui` 的 `5987921`。下面的编号是本次交接拆分，不需要恢复旧任务文档。用户要求使用 Git，**未经用户最后明确确认，禁止合并到任何分支**。本轮不推送、不打标签、不发布、不改版本。

每次只读一张任务卡涉及的文件，完成一个可验证的小改动后立即提交。一次会话做一张卡，下一会话从最后一条进度继续。若已有实现满足示例，补缺失测试即可。不要因任务卡存在而重写已通过的实现。不要启动子会话重复扫描仓库，不向对话粘贴完整 diff、截图数据、依赖目录或构建日志。

### 开始前

在项目根目录用 PowerShell 执行，并阅读根目录 AGENTS.md。

```powershell
git branch --show-current
git log -4 --oneline
git merge-base --is-ancestor 161f160 HEAD
git status --short -- src src-tauri/src e2e docs/STAGE12-HANDOFF.md
git diff --cached --stat
```

分支不符或第三条退出码非零时先核对工作区，禁止重置。当前机器已有 105 个旧文档删除记录，另有未跟踪的 output/ 和 dist-portable/，均与本轮提交分开。不要还原、收录或清空。禁止使用 git add .、git add -A、git clean、git reset --hard。若同一文件有用户修改，用 git add -p 只选自己的块。禁止读取或改写用户真实收藏和偏好。

每张卡结束后检查差异，指定文件暂存，提交前检查暂存范围。示例仅用于只改了迁移模块的情况。

```powershell
git diff --stat -- src-tauri/src/migrate.rs
git add -- src-tauri/src/migrate.rs
git diff --cached --check
git diff --cached --stat
git commit -m "fix(12-01): 迁移回退保护并发写入并增加故障测试"
git log -1 --oneline
```

若已有其他人的暂存改动，不要混入提交。将本卡结果追加到文末进度表，记录代码提交号、测试结果、风险和下一卡，用单独的文档提交保存进度。测试失败先修本卡，若受环境阻塞则记录阻塞原因，不能写成已通过。命令输出重定向至临时目录，只读最后 20 行及首个失败的上下文。进程中断时先看 Git 状态和已运行进程，避免重复启动。

## 当前检查点

代码已完成首轮修改，处于 **迁移异常路径补验和桌面验收前**。接手者从下表的剩余工作开始，不重复阶段 01 至 11。

|范围|161f160 已做|剩余工作|
|---|---|---|
|迁移与 ZIP|库和设置临时写完再替换，新增图标和备份记录路径，失败时尝试还原。不会递归删除目标目录|12-01 补并发、回退失败和 ZIP 故障验证|
|导入、恢复、保存|主窗和快速窗读取快照，保存校验版本和回执，导入绑定源文件，JSON 统一整库恢复，MD 按选择生成计划，匹配改用索引|12-02、03 补全端到端拒绝、选择和跨窗口用例|
|工作区|常规管理入口保留左下角“管理中心”，收起侧栏后仍需可达。空列表隐藏宽表格，操作居中。输入框与标签统一外层焦点。调整弹窗滚动和设置按钮位置|12-04 验证实际缩放、空库和键盘操作|
|链接健康|失败重试按上次站点 ID 执行|12-05 验证不会扩大范围|
|验收|ESLint、前端类型检查和构建通过。前端单测 640 通过，Rust 203 通过，浏览器 141 通过、3 项性能测试按配置跳过|浏览器整套运行期间有保存逻辑修改，最终代码仍需重新完整回归。未验证 Windows 安装版和系统 DPI|

## 12-01｜迁移回退和并发保护，优先处理

只看 `src-tauri/src/migrate.rs` 的 execute_migration、apply_migration_package、replace_json、restore_json、rollback_added 和同文件 tests。偏好读写见 config.rs，锁见 commands.rs。沿用 tmp_dir 创建独立源目录、目标目录、应用配置目录和解包目录。禁止把实际路径传给测试。

1. 在现有 execute_migration_switch_failure_restores_target_and_preference 基础上，准备源 A、目标 B，不同 settings.json，目标含同名图标、锁定备份和 unrelated.txt。让临时配置目录下的 data-dir.json 为目录，强制偏好写入失败。逐字节比较 B 的库、设置、同名图标、备份和无关文件。新增图标和新增备份应撤回。源 A 仍可读。保留程序主动创建的安全快照，不能用目录文件数相同代替逐项比较。
2. 在目标预检之后、创建之前模拟另一进程创建同名目录并放入 sentinel.txt。使用可测试的小函数或仅测试用的注入点，不用 sleep 竞速。预期迁移失败且 sentinel.txt 未变。已有目标在预检后被其他窗口更新时，在正式替换前复查原内容，发现不同即中止。
3. 对 ZIP 单独注入“已写入库、图标和第一份备份，第二份写入失败”。若原本无库，应撤回本次创建的库。若有旧库，恢复原字节。测试重名备份、锁定备份和新增备份三种情况。仅把 settings.json 设为目录会在预检被拦截，不能证明写入中途能回退。
4. 重点检查 restore_json 对已被外部修改的库或设置是否仍直接覆盖或删除。回退前核对本次实际写入的内容，已变化则保留，报告具体路径。restore_preference 目前忽略返回值，需把恢复失败传到最终错误。若原内容无法写回，保留可辨认的恢复副本并告知位置。模拟恢复失败，断言错误包含“回退未完成”，不能提示已还原。清理只针对本次拥有的文件。

先运行 Rust 测试命令末尾追加 `migrate::tests`，通过后跑完整 Rust。若需拆开，用 12-01a 处理目录迁移，12-01b 处理 ZIP，分别提交。

## 12-02｜导入预览与确认

范围为 `src/components/ImportExportModal.vue`、同名 spec、`src/services/importPlan.ts` 和 `e2e/stage06-helpers.ts`。仅涉及 Rust 校验时读 commands.rs 和 data.rs 对应函数。

|输入与操作|必须观察到的结果|
|---|---|
|原库 C，MD 文件含 A、B。选择覆盖，仅勾选 B，点击确认再取消，之后重新确认|取消零写入。确认时检查实际发给 save_data 的 data.sites 仅有 B，保存后重载也只有 B。全不选时禁用确认，不能生成空库|
|预览 CSV A 再切换 HTML B，再试一次 B 读取失败|不能继续确认 A。只显示 B 或本次错误，旧选择、旧预览和旧来源全部失效|
|普通选择文件和整库恢复分别输入含 version=2、未知字段的 JSON，当前只支持版本 1|两个入口都明确拒绝，目标文件字节、内存和保存状态不变。用临时目录做 Rust 测试|
|模拟 save_data 返回下面的拒绝回执，或返回成功但缺少 stamp|保留当前库和预览，显示可操作错误，不关闭、不显示已保存、不调用替换。CSV 和 MD 各测一次|
|预览后把源文件内容 foo 改为 bar，保持长度相同，或预览后修改目标库|确认时拒绝并要求重新预览。不得用确认时刚取到的新版本替旧预览授权|

模拟拒绝回执示例，放在对应测试的 IPC 分支，成功用例维持现有逻辑。

```ts
if (cmd === 'save_data' && args.importing && rejectImport) {
  return { ok: false, reason: 'stale' }
}
```

检查前端 createBackup 与后端 save_library_in 的导入备份是否重复。手动、自动、恢复快照用途不同，先核对来源和产品语义，不能直接删保护。若只需一次备份，确保同一写锁内、写入前完成，备份失败零写入，补测试。

执行 `npx vitest run src/components/ImportExportModal.spec.ts src/services/importPlan.spec.ts` 和 `npx playwright test e2e/collection.spec.ts e2e/stage06-forms.spec.ts --reporter=list`。

## 12-03｜跨窗口和恢复

范围为 `src/services/persistence.ts`、`src/store/app.ts`、QuickAddWindow、BackupManagerModal、SettingsModal 和各自 spec。IPC 定义与 Rust 命令、注册表、类型、浏览器模拟必须一致。

1. 主窗读到版本 S1，快速窗新增 B 写成 S2，主窗仍用 S1 保存 A。应得到 stale，磁盘仍为 S2，提示重载。模拟 read_snapshot 抛错，禁止再用 load_data 加 get_data_stamp 拼装快照。缺回执停写。
2. 备份完整恢复、仅补缺失、设置页恢复、JSON 整库恢复分别测试。成功收到 `{ data, stamp: S3 }` 后立即编辑，第一次保存必须携带 S3。预览后修改源备份或换库时应拒绝。旧库迟到回执不得覆盖新库版本。检查失败后按钮能再次使用。
3. 核查批量导入与恢复的同一窗口重复点击。用延迟 Promise 模拟第一次请求未完成，再点一次只允许一个写入。测试使用模拟数据和可控 Promise，不依赖固定延时。

执行 `npx vitest run src/services/persistence.spec.ts src/store/integration.spec.ts src/components/QuickAddWindow.spec.ts src/components/BackupManagerModal.spec.ts src/components/SettingsModal.spec.ts`。

## 12-04｜用户截图对应的界面验收

先看 `e2e/visual-matrix.spec.ts` 新增两条用例，再按需看 SiteTable、TopBar、Sidebar、SettingsModal、AddEditModal、TagInput 和 src/styles/main.css。遵循当前主题，不改配色方案或重新设计整页。

|场景|操作与验收|
|---|---|
|横向滚动后出现大块空白|900×600，侧栏展开，列表横向滚到最右，搜索不存在的词。另做从启动就零条收藏的场景。空时无残留表头或横向滚动条，提示在右侧内容区居中，左右均完整。零条时“添加网站”“导入书签”均可点，有数据无匹配时显示“清除筛选”。恢复列表后表头、列宽、滚动和右键正常|
|紫色双框和标签窄框|暮紫主题，应用缩放 150%，打开添加网站。鼠标和 Tab 依次进入网址、名称、标签，输入中文后回车添加。输入时只见完整外层焦点，光标旁无小矩形，圆角不穿出。键盘焦点仍清楚，禁止全局关闭 outline。滚动正文后保存、取消仍完整可点|
|管理与设置|侧栏展开、折叠各一次。主工具栏不重复显示管理按钮，设置齿轮仍打开设置。左下管理入口可达，失效清理仍有入口。设置导航无重叠和横向滚动，外观页取消、应用始终可达，切换显示模式后主题名和色块完整|
|检测范围与健康页|选“长期未检测”，触发器和弹出选项文字完整。503 条中 501 条正常、2 条未检测，健康页无异常时提示居中，不能在第一列留下小虚线框|

必测 900×600 和 1200×800，先 100%，再 150%。再用 1200×800、200% 做压力测试。四套主题至少各检查一次，含深浅两种模式。沿用 mock-settings 的 zoom 数值，避免同时给 body 设置 zoom 造成重复缩放。原生系统 DPI 另记。断言元素矩形完全在可视内容区内，并核对实际点击，不能仅断言存在。截图放 output/stage12/，按场景、尺寸、缩放命名，不提交。

执行 `npx playwright test e2e/visual-matrix.spec.ts e2e/ui-01.spec.ts e2e/ui-02.spec.ts e2e/ui-04.spec.ts e2e/stage02-context-menu.spec.ts --reporter=list`。使用模拟 IPC，Vite 端口固定 1420。

## 12-05｜检测范围与性能

1. 在 ManageHealth、store/checker 和 e2e/ui-03.spec.ts 验证“按上次范围重试”。构造 A、B 未检，C 正常，设置默认全部。断网导致 A、B 检测失败，恢复后重试。记录请求 URL 集合，必须只有 A、B。若 B 已删除，只请求 A。切库后不得复用旧 ID，空集合不能退回全部。
2. 用合成数据测 importPlan，已有和新增各 100、250、500 条，先预热，再各测 5 次记中位数。覆盖相同 URL、疑似相同、同批重复和保留两者。结果数量正确优先，避免每行重复遍历全库。不要把历史单次耗时当作固定门槛。
3. 性能用例为可选开关，单独运行，避免与构建并行。记录数据量、启动、搜索、筛选、滚动、批量和保存结果。浏览器桩计时不能代表桌面冷启动。

```powershell
$env:RUN_PERF = '1'
try { npx playwright test e2e/perf-benchmark.spec.ts --workers=1 --reporter=list }
finally { Remove-Item Env:RUN_PERF -ErrorAction SilentlyContinue }
```

## 12-06｜最终验证与停点

在最终提交上依次执行，避免构建、测试互相争用。Windows 本机运行 Rust 前设置链接库路径。浏览器未安装时按 AGENTS.md 安装 Chromium。

```powershell
npm run lint
npm test
npm run build
$env:LIB = "C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\VC\Tools\MSVC\14.51.36231\lib\onecore\x64;$env:LIB"
cargo test --locked --manifest-path src-tauri/Cargo.toml
npx playwright test --reporter=list
git diff --check 161f160..HEAD
git log --oneline 161f160..HEAD
git status --short -- src src-tauri/src e2e docs/STAGE12-HANDOFF.md
```

每项单独检查退出码。记录失败和重试原因，区分跳过、未测、通过。构建须同时经过 vue-tsc 和 Vite。现有大分块提示单列记录，不为消警大改依赖。

Windows 原生验证仅在隔离账户或临时虚拟机、确认数据目录为测试目录时执行。不得直接从当前用户的便携目录启动。检查冷启动透明白框和白屏、系统 DPI 100%/150%、窗口拖动、关闭与退出、快速收藏、管理和设置空白处右键无网页刷新菜单、输入框复制粘贴可用。无隔离条件则标明未测，不能用浏览器截图代替。无需签名或制作安装器。

最终交给用户分支名、提交列表、通过和跳过数量、未验证项、截图路径及建议。**停在当前分支，等待用户明确合并指令。** 不执行 merge、rebase、cherry-pick、push 或 tag。

## 进度

|卡号|代码提交|验证|下一步|
|---|---|---|---|
|12-00 首轮实现|161f160|前端 640、Rust 203、浏览器 141 通过，性能 3 跳过，构建与 lint 通过|12-01a 目录迁移异常路径|
|12-01a 目录迁移异常路径|a3b461c|Rust 208 通过；补并发创建目标、预检后库被改、回退不覆盖外部修改、恢复失败留副本且报“回退未完成”、偏好恢复失败上报|12-01b ZIP 中途写入失败回退|
|12-01b ZIP 中途写入失败回退|99790a0|Rust 210 通过；无库时撤回新建库，有库恢复原字节，重名备份撤回、锁定备份保留、新增备份撤回|12-02 导入预览与确认|
|12-02 导入预览与确认|2f48111|Vitest 31 + importPlan 8 通过；Playwright collection/stage06 16 通过；Rust 211 通过；空选禁用确认、取消零写入、切源失效、拒绝回执与缺失回执保留预览、同长度改动拒绝；去除前端重复手动备份|12-03 跨窗口和恢复|
|12-03 跨窗口和恢复|5027f89|Vitest 109 通过；read_snapshot 失败不降级拼装、跨窗口 stale 保留 S2、恢复返回指纹立即生效、重复点击只写一次、失败可重试|12-04 界面验收|
|12-04 界面验收|a903106|Playwright 44 通过（含新增 17 条）；900/1200 的 100/150/200%、四主题深浅、空库/空筛选/缩放焦点/管理入口/健康空态截图写入 output/stage12/|12-05 检测范围与性能|
|12-05 检测范围与性能|701d07d|Vitest checker 31 通过；Playwright ui-03 8 通过；importPlan 100/250/500 中位 0.7–3.3 ms；性能基线 1k/5k/10k 通过（启动 600–673 ms，搜索 206–230 ms）|12-06 最终验证与停点|
|12-02 类型修正|eb2d598|导入测试的 DataStamp 标注修正后 vitest 32 通过，`npm run build` 通过|12-06 最终验证与停点|
|12-06 最终验证|eb2d598 / 1d49c49|lint 通过；前端 60 文件 662 通过；构建（vue-tsc + Vite）通过；Rust 211 通过；浏览器 159 通过、3 项性能按开关跳过；`git diff --check` 干净。Windows 原生安装版/系统 DPI 未测（无隔离账户或虚拟机）|停在 codex/stage12-handoff，等待合并指令|
