import { createApp } from "vue";
import { createPinia } from "pinia";
import App from "./App.vue";
import "@fontsource-variable/geist";
import "./styles/main.css";
import { markBootStarted } from "./services/boot";

// 在 Vue 挂载前通知原生侧：前端脚本已开始执行，慢加载时不要误判为脚本失败。
void markBootStarted();

const app = createApp(App);
app.use(createPinia());
app.mount("#app");
