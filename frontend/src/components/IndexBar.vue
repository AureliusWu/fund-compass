<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted } from 'vue'
import { getIndices, cachedIndices, type IndexQuote } from '@/utils/indices'
import { colorOf } from '@/utils/format'

const items = ref<IndexQuote[]>(cachedIndices())
let timer: ReturnType<typeof setInterval> | null = null

const hasPrices = computed(() => items.value.some(item => item.price != null))
let loading = false
async function tick() {
  if (document.hidden || loading) return
  loading = true
  try { items.value = await getIndices() }
  catch { items.value = cachedIndices() }
  finally { loading = false }
}

function onVisible() { if (!document.hidden) tick() }

onMounted(() => {
  tick()
  timer = setInterval(tick, 30000)
  document.addEventListener('visibilitychange', onVisible)
})
onUnmounted(() => {
  if (timer) clearInterval(timer)
  document.removeEventListener('visibilitychange', onVisible)
})

const fmt = (n: number | null) => (n != null && Number.isFinite(n) ? n.toFixed(2) : '--')
const sign = (c: number | null) => (c != null && Number.isFinite(c) && c >= 0 ? '+' : '')
const statusText = (it: IndexQuote) => {
  if (it.status === 'fresh') return ''
  if (it.status === 'cached') return '短时缓存'
  if (it.status === 'stale') return it.sourceTime ? `已过期 · ${it.sourceTime}` : '已过期'
  return '暂不可用'
}
</script>

<template>
  <div v-if="hasPrices" class="ibar surface" aria-label="指数行情">
    <div class="ibar-inner">
      <div class="item" v-for="it in items" :key="it.name">
        <span class="nm">{{ it.name }}</span>
        <span class="px" :style="{ color: colorOf(it.changePct) }">{{ fmt(it.price) }}</span>
        <span class="ch" :style="{ color: colorOf(it.changePct) }">
          {{ it.changePct != null && Number.isFinite(it.changePct) ? sign(it.changePct) + fmt(it.changePct) + '%' : '--' }}
        </span>
        <span v-if="statusText(it)" class="st" :title="statusText(it)">{{ statusText(it) }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ibar { overflow-x:auto; scrollbar-width:thin }
.ibar-inner { display:flex; min-width:max-content; padding:15px 0 }
.item { flex:1; min-width:130px; display:grid; grid-template-columns:auto auto; gap:2px 10px; justify-content:center; align-items:baseline; padding:0 12px }
.item + .item { border-left:1px solid var(--border) }
.nm,.st { font-size:13px; color:var(--text-muted); grid-column:1/-1 }
.px { font-size:19px; font-weight:600 }
.ch { font-size:13px; font-weight:500 }
.st { font-size:12px }
@media(max-width:920px){.item{grid-template-columns:auto;min-width:116px;gap:0}.px{font-size:16px}}
</style>
