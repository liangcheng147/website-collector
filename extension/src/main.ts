import { createApp } from 'vue'
import App from './App.vue'
import './style.css'

import { captured, embedded } from './panel'

async function mount() {
  // An arbitrary web page may embed the public HTML entry, but cannot mount
  // the editor without a one-use capture bound to the invoking tab.
  const initial = embedded && captured
    ? await chrome.runtime.sendMessage({ type: 'claim', key: captured })
    : undefined
  if (embedded && !initial) return
  const fallback = !embedded && !!captured && new URLSearchParams(location.search).has('fallback')
  if (embedded || fallback) document.body.classList.add('panel')
  else if (location.search) document.body.classList.add('window')
  const app = document.getElementById('app')!
  createApp(App, { initial }).mount(app)
  if (!embedded && !fallback) return

  let last = 0
  function resize() {
    const main = app.querySelector('main')
    const height = Math.ceil(app.getBoundingClientRect().height + (main ? main.scrollHeight - main.clientHeight : 0))
    const desired = Math.min(590, Math.max(height, 160))
    if (last === desired) return
    last = desired
    if (embedded) window.parent.postMessage({ guiji: 'size', height: desired }, '*')
    else void chrome.windows.getCurrent().then(win => {
      if (win.type === 'popup' && win.id && desired === last) {
        void chrome.windows.update(win.id, { height: desired + Math.max(0, outerHeight - innerHeight) })
      }
    })
  }
  new ResizeObserver(resize).observe(app)
  new MutationObserver(resize).observe(app, { childList: true, subtree: true })
  resize()
}
void mount()
