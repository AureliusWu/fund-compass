<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { loadScreener, type ScreenFund } from '@/utils/screener'
import Glyph from './CompassIcon.vue'

const emit = defineEmits<{ close: [] }>()
const router = useRouter()
const dialog = ref<HTMLDialogElement>()
const field = ref<HTMLInputElement>()
const value = ref('')
const keyword = computed(() => value.value.trim().toLowerCase())
const funds = shallowRef<ScreenFund[] | null>(null)
const state = ref<'ready' | 'loading' | 'failed'>('ready')
const selected = ref(-1)
const controller = new AbortController()
const matches = computed(() => {
  const found: ScreenFund[] = []
  if (!keyword.value) return found
  for (const f of funds.value ?? []) {
    if (f.c.includes(keyword.value) || f.n.toLowerCase().includes(keyword.value)) {
      found.push(f)
      if (found.length === 7) break
    }
  }
  return found
})
async function load() {
  if (state.value === 'loading' || funds.value) return
  state.value = 'loading'
  try {
    const set = await loadScreener({ signal: controller.signal })
    if (!controller.signal.aborted) { funds.value = set.funds; state.value = 'ready' }
  } catch { if (!controller.signal.aborted) state.value = 'failed' }
}
watch(keyword, k => { selected.value = -1; if (k) void load() })
function move(by: number) {
  if (!matches.value.length) return
  const n = matches.value.length
  selected.value = selected.value < 0 ? (by > 0 ? 0 : n - 1) : (selected.value + n + by) % n
}
function open(code?: string) {
  if (!keyword.value) return
  void router.push(code ? '/fund/' + code : { path: '/screen', query: { q: value.value.trim() } })
  dialog.value?.close()
}
function enter(event: KeyboardEvent) {
  if (event.isComposing) return
  event.preventDefault()
  open(matches.value[selected.value]?.c)
}
onMounted(() => { dialog.value?.showModal(); field.value?.focus() })
onBeforeUnmount(() => { controller.abort(); dialog.value?.close() })
</script>
<template>
  <dialog class="quick-search" ref="dialog" aria-label="搜索基金" @close="emit('close')" @click.self="dialog?.close()">
    <div>
      <header>
        <Glyph name="search" />
        <input autofocus type="search" ref="field" v-model="value" placeholder="输入基金名称或代码" aria-label="基金名称或代码"
          maxlength="64" autocomplete="off" role="combobox" aria-autocomplete="list" aria-controls="matches"
          :aria-expanded="!!matches.length" :aria-activedescendant="selected >= 0 ? 'match-' + selected : undefined"
          @keydown.enter="enter" @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)">
        <button class="icon-button" aria-label="关闭搜索" @click="dialog?.close()"><Glyph name="close" :size="18"/></button>
      </header>
      <p v-if="!keyword">在基金排行榜中搜索，也可以直接前往<router-link to="/screen" @click="dialog?.close()">基金筛选</router-link>。</p>
      <p v-else-if="state === 'loading'" role="status">正在读取基金名单…</p>
      <p v-else-if="state === 'failed'" role="alert">名单加载失败。<button @click="load">重试</button></p>
      <p v-else-if="!matches.length" role="status">排行中未找到，可在选基页使用「全部 / 搜索」。</p>
      <div id="matches" role="listbox" aria-label="匹配结果">
        <button v-for="(item,i) in matches" :key="item.c" role="option" :aria-selected="i === selected"
          :id="'match-' + i" @click="open(item.c)" @pointermove="selected = i">
          <span>{{ item.n }}</span><small>{{ item.c }} · {{ item.t }}</small>
        </button>
      </div>
      <button v-if="keyword" class="all" @click="open()">在选基页查看结果 <Glyph name="arrow" :size="16" /></button>
    </div>
  </dialog>
</template>
<style scoped>
.quick-search { width:min(520px,94vw);margin:12vh auto auto;max-height:75dvh; }
header,button { display:flex;align-items:center;gap:12px; }
header { padding:12px 14px 12px 22px; color:var(--teal); border-bottom:1px solid var(--border) }
input { flex:1; min-width:0; font-size:16px; background:transparent; border:none; color:var(--ink); outline:none }
p { margin:0; padding:28px 20px; font-size:14px; text-align:center; color:var(--text-muted) }
p button,p a { display:inline; color:var(--teal) }
[role=option],.all { width:100%; text-align:left; min-height:56px; padding:12px 22px; justify-content:space-between; font-size:14px; }
[role=option]:hover,[aria-selected=true] { background:var(--teal-mist) }
small { flex:none;color:var(--text-muted);font-size:12px }
.all { border-top:1px solid var(--border);color:var(--teal);font-weight:600 }
@media(max-width:600px){.quick-search{margin-top:4dvh;max-height:82dvh} [role=option]{display:grid;gap:4px}}
</style>
