<script setup lang="ts">
import { defineAsyncComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getTheme, toggleTheme } from './utils/theme'
import { primary, tools, system } from './shell/navigation'
import Brand from './shell/Brand.vue'
import Glyph from './shell/CompassIcon.vue'
import { APP_VERSION } from '@/version'

const SearchDialog = defineAsyncComponent(() => import('./shell/SearchDialog.vue'))
const route = useRoute()
const router = useRouter()
const theme = ref(getTheme())
const searchOpen = ref(false)
const more = ref<HTMLDialogElement>()
const appError = ref(false)
const navError = ref(false)
const loadingRoute = ref(false)
const date = ref('')
const clock = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month:'long', day:'numeric', weekday:'long' })
let timer: ReturnType<typeof setInterval>
const hooks = [
  router.beforeEach(() => { loadingRoute.value = true }),
  router.afterEach(() => {
    loadingRoute.value = false
    navError.value = false
    more.value?.close()
    searchOpen.value = false
  }),
  router.onError(() => { loadingRoute.value = false; navError.value = true }),
]

function syncTheme() { theme.value = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light' }
function syncDate() { date.value = clock.format(new Date()) }
function fail() { appError.value = true }
function reload() { window.location.reload() }
function onShortcut(e: KeyboardEvent) {
  if (e.key.toLowerCase() !== 'k' || !(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing) return
  if (document.querySelector('dialog[open], .van-overlay:not([style*="display: none"])')) return
  e.preventDefault()
  searchOpen.value = true
}
onMounted(() => {
  syncDate()
  timer = setInterval(syncDate, 60_000)
  window.addEventListener('fund-compass-error', fail)
  window.addEventListener('compass-theme', syncTheme)
  window.addEventListener('keydown', onShortcut)
})
onBeforeUnmount(() => {
  clearInterval(timer)
  hooks.forEach(stop => stop())
  window.removeEventListener('fund-compass-error', fail)
  window.removeEventListener('compass-theme', syncTheme)
  window.removeEventListener('keydown', onShortcut)
})
</script>

<template>
  <a class="skip" href="#main-content" @click.prevent="($refs.main as HTMLElement).focus()">跳到主要内容</a>
  <aside class="rail">
    <Brand />
    <nav aria-label="主导航">
      <router-link v-for="item in primary" :key="item.to" :to="item.to">
        <Glyph :name="item.icon" />{{ item.label }}
      </router-link>
    </nav>
    <nav aria-label="研究工具">
      <h2>研究工具</h2>
      <router-link v-for="item in tools" :key="item.to" :to="item.to">
        <Glyph :name="item.icon" />{{ item.label }}
      </router-link>
    </nav>
    <div class="rail-foot">
      <router-link :to="system.to"><Glyph name="pulse" />运行状态</router-link>
      <small>司南基金 · v{{ APP_VERSION }}</small>
    </div>
  </aside>
  <div class="app">
    <header class="toolbar">
      <div class="toolbar-inner">
        <div class="location">
          <strong>{{ [...primary, ...tools].find(d => d.to === route.path)?.label || route.meta.title }}</strong>
          <span class="today"><Glyph name="date" :size="15" />{{ date }}</span>
        </div>
        <Brand />
        <div class="toolbar-actions">
          <button class="search-trigger" aria-label="搜索基金" aria-haspopup="dialog" @click="searchOpen = true">
            <Glyph name="search" :size="19" /><span>搜索基金名称或代码</span><kbd>Ctrl K</kbd>
          </button>
          <button class="theme-toggle" :aria-label="theme === 'dark' ? '切换浅色模式' : '切换深色模式'" @click="theme = toggleTheme()">
            <Glyph :name="theme === 'dark' ? 'sun' : 'moon'" />
          </button>
          <button type="button" class="open-tools" aria-haspopup="dialog" aria-label="更多功能"
            :class="{ active: [...tools, system].some(i => i.to === route.path) }" @click="more?.showModal()">
            <Glyph name="menu" :size="22"/>
          </button>
        </div>
      </div>
      <div v-if="loadingRoute" role="progressbar" aria-label="加载页面" class="route-progress"></div>
    </header>
    <main id="main-content" ref="main" tabindex="-1">
      <router-view v-slot="{ Component, route: current }">
        <component :is="Component" :key="current.name === 'screen' ? current.fullPath : current.path" class="app-main" />
      </router-view>
    </main>
    <div v-if="appError || navError" class="app-error" role="alert">
      <span>{{ navError ? '页面加载失败，请检查网络后重试' : '页面运行异常，请刷新后重试' }}</span>
      <button @click="reload">刷新</button>
      <button aria-label="关闭" @click="appError = navError = false"><Glyph name="close" :size="16" /></button>
    </div>
  </div>
  <nav class="mobile-tabs" aria-label="移动导航">
    <router-link v-for="item in primary" :key="item.to" :to="item.to">
      <Glyph :name="item.icon" :size="21" />{{ item.short }}
    </router-link>
  </nav>
  <dialog ref="more" class="more-dialog" aria-label="更多功能" @click.self="more?.close()">
    <section>
      <header>更多功能<button class="icon-button" aria-label="关闭" @click="more?.close()"><Glyph name="close"/></button></header>
      <router-link v-for="item in [...tools, system]" :key="item.to" :to="item.to" @click="more?.close()">
        <Glyph :name="item.icon" />{{ item.label }}<Glyph name="chevron" :size="15" />
      </router-link>
    </section>
  </dialog>
  <SearchDialog v-if="searchOpen" @close="searchOpen = false" />
</template>
<style src="./shell/shell.css"></style>
