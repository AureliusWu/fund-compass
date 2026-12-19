import { createApp } from 'vue'
import { createPinia } from 'pinia'
// The shell only uses text toasts. Pages rendering icons pull in the
// embedded icon font through their Vant components.
import 'vant/es/style/base.css'
import 'vant/es/overlay/index.css'
import 'vant/es/popup/index.css'
import 'vant/es/toast/index.css'
import App from './App.vue'
import router from './router'
import './styles.css'
import { initTheme } from './utils/theme'

// 暗黑模式初始化（早于 mount，避免闪烁）
initTheme()

// Vant 组件由 unplugin-vue-components + VantResolver 按需自动引入（见 vite.config），
// 不再 app.use(Vant) 全量注册，首屏 JS 大幅减小。
const app = createApp(App)
app.config.errorHandler = (error, _instance, info) => {
  console.error('Unhandled Vue error:', info, error)
  window.dispatchEvent(new CustomEvent('fund-compass-error'))
}
app.use(createPinia())
app.use(router)
app.mount('#app')
