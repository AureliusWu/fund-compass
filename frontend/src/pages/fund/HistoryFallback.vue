<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { pct, colorOf } from '@/utils/format'
import { loadScreener, type ScreenFund } from '@/utils/screener'
import { overview } from '../home/summary'
import Glyph from '@/shell/CompassIcon.vue'

const props = defineProps<{ code:string }>()
const snapshot = computed(() => overview && Object.values(overview.rankings).flat().find(f => f.c === props.code))
const result = shallowRef<ScreenFund>()
const item = computed(() => result.value || snapshot.value)
const date = ref(overview?.updated ?? '')
const error = ref('')
const loading = ref(false)
const controller = new AbortController()
onBeforeUnmount(() => controller.abort())
async function lookup() {
  if (loading.value) return
  error.value = ''
  loading.value = true
  try {
    const dataset = await loadScreener({ signal:controller.signal })
    if (controller.signal.aborted) return
    result.value = dataset.funds.find(f => f.c === props.code)
    date.value = dataset.updated
    if (!result.value) error.value = '排行快照中没有此基金'
  } catch { if (!controller.signal.aborted) error.value = '暂时无法读取排行快照' }
  finally { loading.value = false }
}
</script>
<template>
  <section class="surface fallback">
    <template v-if="item">
      <span>历史排行快照 · {{ date }}</span>
      <h2>{{ item.n }}</h2>
      <small>{{ code }} · {{ item.t }}</small>
      <div class="fields">
        <div>近1年 <b :style="{ color:colorOf(item.r1y) }">{{ pct(item.r1y) }}</b></div>
        <div>近3年 <b :style="{ color:colorOf(item.r3y) }">{{ pct(item.r3y) }}</b></div>
        <div>费率 <b>{{ item.fee == null ? '—' : item.fee + '%' }}</b></div>
      </div>
      <p>仅供历史查阅。当前净值、估值和决策尚未核验。</p>
    </template>
    <template v-else>
      <p v-if="error" role="status">{{ error }}</p>
      <button type="button" :disabled="loading" class="section-link" @click="lookup">
        {{ loading ? '读取中…' : '查阅 ' + code + ' 的历史排行快照' }} <Glyph name="chevron" :size="16"/>
      </button>
    </template>
  </section>
</template>
<style scoped>
.fallback { padding:var(--pad); font-size:14px; color:var(--text-muted); max-width:680px; margin:auto }
.fallback h2 { font-size:20px; margin:10px 0 0; color:var(--ink) }
.fallback span { font-size:13px; color:var(--warn) }
.fields { display:grid; gap:10px; grid-template-columns:repeat(3,1fr); margin-block:18px }
.fields b { display:block; color:var(--ink); font-size:17px; overflow-wrap:anywhere }
p { font-size:13px; margin:5px 0 0 }
</style>
