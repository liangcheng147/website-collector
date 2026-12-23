# UI 改造最终交接

- 日期：2026-12-23
- 分支：`codex/desktop-ui`
- 起点：`7bd8322`（v0.5.0）
- 阶段 01–10 交付：`2786343`
- 阶段 11 修复交付：`ec64447`
- 阶段 11 文档交付：`docs/repair-11/`（各卡 `11-*.result.md`、`UI-*.result.md`）

## 交付范围

阶段 01–10 全部完成：

- 01–05：主题、启动、工具栏/侧栏/列表、管理页、重复链接与健康。
- 06：单条/批量表单、导入导出（MD/HTML/CSV/JSON）、撤销与风险确认。
- 07：设置中心、托盘/开机启动、快速收藏窗、全局快捷键、单实例、校验写入协议。
- 08：数据目录模式、备份分类/锁定/轮换、迁移预检与执行、迁移包、恢复、维护修复、故障回归。
- 09：性能基线、状态栏、提示队列、空状态、动效与拖拽、图标队列、复测。
- 10：前端质量、浏览器回归、Rust 回归、视觉矩阵、桌面冒烟、功能矩阵、文件数据矩阵、性能与累计差异、最终报告。

阶段 11 审查修复全部完成（除 11-J1 真机验收跳过）：

| 卡 | 内容 | 提交 |
| --- | --- | --- |
| 11-A | 已有库合并与切换回退 | `8d1f9dc` |
| 11-B | 普通导入按勾选生成计划 | `ef8e81e` |
| 11-C | 替换数据后的保存指纹 | `42fa28b` |
| 11-D1 | 统一写入与预览冲突校验 | `ddefa12` |
| 11-D2 | 多窗口刷新与未保存编辑 | `96504c0` |
| 11-E | ZIP 迁移包完整应用 | `b924c5b` |
| 11-F | 备份策略读取活动库目录 | `23bcb5c` |
| 11-G1 | 重复组忽略状态持久化 | `1a672f8` |
| 11-G2 | 未来版本只读保护 | `b08c178` |
| 11-H1 | 托盘彻底退出与资源释放 | `f807872` |
| 11-H2 | 真实文件拖入可信路径 | `62a089c` |
| UI-01 | 检测范围选择器加宽 | `aafe15a` |
| UI-02 | 设置图标单行导航 | `aaf3fc3` |
| UI-03 | 链接健康空状态矩阵 | `a1f188b` |
| UI-04 | 设置内容区与留白 | `d736625` |
| UI-05 | 设置单一底栏与预览守卫 | `e1c6e68` |
| UI-06 | 空占位与表格空行分离 | `ac6535e` |
| 11-I1 | 数据往返与故障回归 | `553d36c` |
| 11-I2 | 视觉/布局矩阵与真实裁剪断言 | `cc7f1b6` |
| 11-J1 | 真机验收 | 跳过（未测，`8eb4fae` 记录） |
| 11-J2 | 性能基线与最终交付 | `ec64447` |

## 质量门禁（最终代码 `ec64447`）

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `npm run lint` | 0 | 无告警 |
| `npm test` | 0 | 638 通过（59 文件） |
| `npm run build` | 0 | 类型检查 + 生产构建通过（主包 810.88 kB 提示） |
| `cargo test --locked` | 0 | 201 通过 |
| `npx playwright test` | 0 | 139 通过 + 3 跳过（perf 需 `RUN_PERF=1`） |

## 性能基线（1k / 5k / 10k）

| 条数 | 启动 | 搜索 | 筛选 | 滚动 | 批量 | 保存（前端模拟 IPC） | 保存（真实磁盘） | 读取（真实磁盘） |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1,000 | 726ms | 242ms | 191ms | 60ms | 256ms | 179ms | 32ms | 54ms |
| 5,000 | 720ms | 305ms | 132ms | 98ms | 154ms | 148ms | 131ms | 240ms |
| 10,000 | 815ms | 285ms | 169ms | 123ms | 194ms | 146ms | 260ms | 483ms |

- 复现：`$env:RUN_PERF='1'; npx playwright test e2e/perf-benchmark.spec.ts --workers=1`
- 真实磁盘：`$env:RUN_PERF='1'; cargo test --offline --manifest-path src-tauri/Cargo.toml perf_disk -- --nocapture`
- 证据：`output/playwright/perf/perf.json`（本地未跟踪）

## 证据位置

- 阶段 10 视觉：`output/visual/10-D/`
- 阶段 10 桌面：`output/visual/10-E/`
- 阶段 11 UI：`output/playwright/ui-06/{before,after}/`、`output/playwright/visual-matrix/<尺寸>/01-03.png`
- 阶段 11 性能：`output/playwright/perf/perf.json`
- 各卡结果：`docs/repair-11/*.result.md`、`docs/ui-tasks/0X-*.result.md`

## 已知缺陷与未测

1. **11-J1 真机验收未做**：冷/热启动、托盘、全局快捷键、快速收藏窗、原生右键/IME、真实系统缩放无人工证据（用户取消，构建被中断）。
2. P1：100k 批量保存约 33s（未复测，不作为门槛）；首次有效界面约 1.5s。
3. 真实安装版（NSIS/MSI）与便携版冒烟未做；真实多窗口并发写盘无 GUI 验证。
4. `parse_csv` dead_code 警告；主包 `index-*.js` 810.88 kB（>500kB 提示）。
5. URL 归一化仍是多套实现：Rust `check.rs::normalize_url`（仅 trim + 补 https）与 `data.rs::normalize_url`（完整规则）；前端 `normalizeUrl`（去重）与 `AddEditModal.normalizeInput`（保存校验）。
6. 真实系统 DPI 缩放未测（仅 CSS zoom / deviceScaleFactor 近似）。

## 后续建议

1. 在隔离 Windows 测试账户/独立数据目录补做 11-J1，并按生产参考指标记录（首个有效界面 ≤1500ms、冷启动 ≤3s、热启动 ≤1s、托盘恢复 ≤200ms、快速收藏 ≤300ms）。
2. 处理 100k 性能 P1（批量写入合并/增量持久化）。
3. 拆分 vendor chunk、清理 `parse_csv`、统一 URL 归一化。

不自动发布、不打标签、不改版本号。