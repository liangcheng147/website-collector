<script setup lang="ts">
// 启动骨架：复用真实主页的三段布局（顶栏 / 侧栏 / 列表），不放假数量、不放写入口。
</script>

<template>
  <div class="boot-skeleton" data-testid="boot-skeleton" aria-hidden="true">
    <div class="boot-topbar">
      <span class="boot-block boot-search" />
      <span class="boot-block boot-chip" />
      <span class="boot-block boot-chip" />
      <span class="boot-block boot-pill" />
    </div>
    <div class="boot-body">
      <aside class="boot-side">
        <span v-for="i in 7" :key="i" class="boot-block boot-side-row" :class="{ short: i % 3 === 0 }" />
      </aside>
      <main class="boot-main">
        <div class="boot-table-head">
          <span v-for="i in 6" :key="i" class="boot-block boot-head-cell" :class="{ wide: i === 1 }" />
        </div>
        <div v-for="i in 8" :key="i" class="boot-row">
          <span class="boot-block boot-row-check" />
          <span class="boot-block boot-row-name" :class="{ short: i % 4 === 0 }" />
          <span class="boot-block boot-row-url" />
          <span class="boot-block boot-row-tag" />
          <span class="boot-block boot-row-status" />
        </div>
      </main>
    </div>
  </div>
</template>

<style scoped>
.boot-skeleton {
  grid-column: 1 / -1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--bg);
}
.boot-topbar {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 50px;
  padding: 0 14px;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}
.boot-body { flex: 1; min-height: 0; display: grid; grid-template-columns: 190px 1fr; }
.boot-side {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 10px;
  background: var(--rail);
  border-right: 1px solid var(--line);
}
.boot-main { min-width: 0; padding: 12px; background: var(--bg); }
.boot-table-head {
  display: grid;
  grid-template-columns: 40px 1.2fr 1.4fr 1fr 80px;
  gap: 12px;
  height: 34px;
  align-items: center;
  padding: 0 10px;
  border-bottom: 1px solid var(--line);
}
.boot-row {
  display: grid;
  grid-template-columns: 40px 1.2fr 1.4fr 1fr 80px;
  gap: 12px;
  height: 40px;
  align-items: center;
  padding: 0 10px;
  border-bottom: 1px solid var(--line);
}
.boot-block {
  display: block;
  height: 10px;
  border-radius: var(--radius-sm);
  background: var(--side);
}
.boot-search { width: min(320px, 42%); height: 24px; }
.boot-chip { width: 76px; height: 24px; }
.boot-pill { width: 72px; height: 28px; margin-left: auto; background: var(--soft); }
.boot-side-row { width: 100%; height: 12px; background: var(--rail-hover); }
.boot-side-row.short { width: 64%; }
.boot-head-cell { height: 8px; background: var(--line); }
.boot-head-cell.wide { width: 70%; }
.boot-row-check { width: 14px; height: 14px; }
.boot-row-name { width: 72%; }
.boot-row-name.short { width: 48%; }
.boot-row-url { width: 88%; background: var(--hover); }
.boot-row-tag { width: 56%; background: var(--tag); }
.boot-row-status { width: 46%; background: var(--hover); }
</style>
