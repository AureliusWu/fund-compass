<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { chartOptions } from './charts/presentation'
import type { ECharts } from 'echarts/core'

const props = defineProps<{ option: Record<string, unknown>; height?: string; label?: string }>()
const el = ref<HTMLDivElement | null>(null)
const failed = ref(false)
let chart: ECharts | null = null
let observer: IntersectionObserver | undefined
let bounds: ResizeObserver | undefined
let disposed = false
let opening: Promise<void> | null = null
let frame = 0

// Only fetch the extra renderers used by this chart. Load them alongside
// the line engine so the first paint does not wait on serial imports.
const extra = computed(() => {
  const series = props.option.series
  const types = (Array.isArray(series) ? series : [series]).map(item => item?.type)
  return (types.includes('bar') ? 1 : 0) | (types.includes('pie') ? 2 : 0)
})
function loadEngine(kinds: number) {
  return Promise.all([
    import('./charts/engine'),
    kinds & 1 ? import('./charts/bar') : undefined,
    kinds & 2 ? import('./charts/pie') : undefined,
  ])
}

function render() {
  if (!chart) return
  const dark = document.documentElement.dataset.theme === 'dark'
  const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false
  chart.setOption(chartOptions(props.option, dark, motion), { notMerge:true, lazyUpdate:true })
}
function resize() {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(() => chart?.resize())
}
function attach() {
  if (opening) return opening
  opening = connect().finally(() => { opening = null })
  return opening
}
async function connect() {
  if (disposed || chart) return
  failed.value = false
  try {
    const kinds = extra.value
    const [{ init }] = await loadEngine(kinds)
    if (!disposed && extra.value !== kinds) await loadEngine(extra.value)
    if (disposed || !el.value) return
    chart = init(el.value)
    render()
    if (typeof ResizeObserver === 'function') {
      bounds = new ResizeObserver(resize)
      bounds.observe(el.value)
    } else window.addEventListener('resize', resize)
  } catch {
    chart?.dispose()
    chart = null
    failed.value = true
  }
}
// The story exporter may be used before the chart enters the viewport.
async function prepareExport() {
  observer?.disconnect()
  await attach()
  if (!chart || disposed) throw new Error('图表尚未就绪，请重试')
  const dark = document.documentElement.dataset.theme === 'dark'
  chart.setOption(chartOptions(props.option, dark, true), { notMerge:true, lazyUpdate:false })
  chart.getZr().flush()
}
defineExpose({ prepareExport })
onMounted(() => {
  window.addEventListener('compass-theme', render)
  if (typeof IntersectionObserver !== 'function' || !el.value) { void attach(); return }
  observer = new IntersectionObserver(entries => {
    if (entries.some(e => e.isIntersecting)) {
      observer?.disconnect()
      void attach()
    }
  }, { rootMargin: '240px' })
  observer.observe(el.value)
})
// All parents supply a new computed option when a series changes.
watch(() => props.option, (next, previous) => {
  if (!chart || next === previous) return
  // When a parent changes chart family, install its renderer before updating.
  void loadEngine(extra.value).then(() => { if (next === props.option) render() })
    .catch(() => {
      if (disposed || next !== props.option) return
      chart?.dispose()
      chart = null
      bounds?.disconnect()
      failed.value = true
    })
})
onBeforeUnmount(() => {
  disposed = true
  observer?.disconnect()
  bounds?.disconnect()
  window.removeEventListener('compass-theme', render)
  window.removeEventListener('resize', resize)
  if (frame) cancelAnimationFrame(frame)
  chart?.dispose()
  chart = null
})
</script>
<template>
  <div class="chart-container">
    <div ref="el" role="img" :aria-label="label || '数据图表'" :style="{ width:'100%', height:height || '220px' }"></div>
    <button v-if="failed" class="retry-chart" @click="attach">图表加载失败，点此重试</button>
  </div>
</template>
<style scoped>
.chart-container { min-width:0; position:relative }
.retry-chart { position:absolute; inset:0; width:100%; background:var(--chip-bg); color:var(--teal); border-radius:12px }
</style>
