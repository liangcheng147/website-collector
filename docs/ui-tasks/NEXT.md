# 下一步只执行下一张卡

当前任务：[09-C](09-C.md) 待执行

上轮已知：`codex/desktop-ui @ 5a301fd`（09-B 状态栏完成；06-A 至 06-R、06-S.1、07-A 至 07-H 已提交，07-I、08-A 至 08-J、09-A 已记录）。

验证：Vitest 全量 590 通过（56 文件，新增 StatusBar 5 个）、`vue-tsc` 0、`npm run lint` 0、`npm run build` 0、Playwright smoke+navigation 14 通过 2 失败。
已知问题：`smoke.spec.ts` 的 add-site 测试输入顺序与 `AddEditModal.vue`（链接在前、名称在后）不一致，属既有测试问题，与状态栏无关。
未测：真实 900×600/1200×800 截图人工比对、长时间检测百分比刷新、保存失败与 Toast 叠层。
缺口：无状态栏未实现项。
阻塞：无。
下一步：执行 09-C，先读 AGENTS.md、RULES.md、NEXT.md、09-C.md。
结果文件：docs/ui-tasks/09-B.result.md