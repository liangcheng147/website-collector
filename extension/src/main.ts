import { createApp } from 'vue'
import App from './App.vue'
import './style.css'

if (location.search) document.body.classList.add('window')
createApp(App).mount('#app')
