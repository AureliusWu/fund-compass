<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { rankMetric, type ScreenFund } from '@/utils/screen-rank'
import { colorOf, pct } from '@/utils/format'
import Glyph from '@/shell/CompassIcon.vue'
import { SORTS, type SortKey } from './modes'
import { metricText } from './metric'

const props = defineProps<{
  funds: ScreenFund[]; sort: SortKey; disabled: boolean; has: (code: string) => boolean
}>()
const emit = defineEmits<{ toggle: [code: string, name: string] }>()
const router = useRouter()
const sortLabel = computed(() => props.sort === 'stable' ? '稳定分' : SORTS.find(s => s.k === props.sort)?.label)
const isScore = computed(() => props.sort === 'quality' || props.sort === 'stable')
const period = computed(() => props.sort === 'r1y' ? 'r6m' : 'r1y')
</script>
<template>
  <div class="rank-list" role="list" aria-label="基金排行结果">
    <div class="rank-row captions" aria-hidden="true">
      <span>序号</span><span>基金名称</span><span class="column">{{ period === 'r6m' ? '近6月' : '近1年' }}</span>
      <span class="column">{{ sort === 'r3y' ? '近3月' : '近3年' }}</span>
      <span class="cost">{{ sort === 'fee' ? '今年来' : '费率' }}</span><span>{{ sortLabel }}</span><span>自选</span>
    </div>
    <div v-for="(f,i) in funds" :key="f.c" class="rank-row" role="listitem">
      <span class="position" :class="{ podium:i < 3 }">{{ i + 1 }}</span>
      <button type="button" class="fund-link" @click="router.push('/fund/' + f.c)">
        <strong>{{ f.n }}</strong>
        <small>{{ f.c }}<i></i>{{ f.t }}</small>
      </button>
      <span class="column" :style="{ color:colorOf(f[period]) }">{{ pct(f[period]) }}</span>
      <span class="column" :style="{ color:colorOf(sort === 'r3y' ? f.r3m : f.r3y) }">{{ pct(sort === 'r3y' ? f.r3m : f.r3y) }}</span>
      <span class="cost">{{ sort === 'fee' ? pct(f.ytd) : metricText(f,'fee') }}</span>
      <div class="metric">
        <strong :class="{ score:isScore }" :style="{ color:isScore ? 'var(--teal)' : sort === 'fee' ? '' : colorOf(rankMetric(f,sort)) }">{{ metricText(f,sort) }}</strong>
        <small>{{ period === 'r6m' ? '近6月' : '近1年' }} {{ pct(f[period]) }}</small>
      </div>
      <button type="button" class="toggle" :disabled="disabled" :aria-label="(has(f.c) ? '移出自选 ' : '加入自选 ') + f.c"
        :aria-pressed="has(f.c)" @click.stop="emit('toggle', f.c, f.n)">
        <Glyph name="star" :size="19" />
      </button>
    </div>
  </div>
</template>
<style scoped>
.rank-row { position:relative; display:grid; grid-template-columns:44px minmax(0,1fr) 13% 13% 11% 13% 56px; align-items:center; padding:0 16px; min-height:66px; border-top:1px solid var(--border); text-align:right; font-size:14px; font-variant-numeric:tabular-nums }
.rank-row:not(.captions):hover { background:var(--card-bg-hover) }
.captions { min-height:40px; color:var(--text-muted); background:var(--bg); font-size:12px; }
.captions span:nth-child(2) { text-align:left; padding-left:10px }
.captions :is(span:first-child,span:last-child) { text-align:center }
.fund-link { text-align:left; padding:9px 10px; line-height:1.4; overflow-wrap:anywhere }
.fund-link::after { content:'';position:absolute;inset:0 74px 0 0 }
.fund-link:hover { color:var(--teal) }
.fund-link strong { font-size:14px; font-weight:600; display:block }
small { display:block; color:var(--text-hint); font-size:12px; margin-top:4px }
small i { display:inline-block; height:10px; border-left:1px solid var(--border-strong); margin-inline:9px }
.position { font-size:13px; color:var(--text-muted); text-align:center }
.podium { font-weight:700; color:var(--gold) }
.toggle { height:44px; width:44px; margin-inline:auto; color:var(--text-hint); border-radius:10px }
.toggle:hover { background:var(--gold-soft) }
.toggle[aria-pressed=true] { color:var(--gold) }
.toggle[aria-pressed=true] svg { fill:var(--gold-hl) }
.toggle:disabled { opacity:.5 }
.score { border-radius:7px; padding:4px 9px; background:var(--teal-soft) }
.metric small { display:none }
@media(max-width:1050px){.rank-row{grid-template-columns:38px minmax(0,1fr) 14% 14% 16% 50px}.cost{display:none}}
@media(max-width:680px){
 .rank-row{grid-template-columns:25px minmax(0,1fr) 103px 44px; padding:0 4px;min-height:72px}
 .captions{min-height:38px}.column{display:none}.captions span:first-child{font-size:10px}
 .fund-link{padding:10px 4px 10px 6px}.fund-link::after{right:48px}
 .metric small{display:block;font-size:11px;margin-top:6px}.metric strong{font-size:14px}
 .captions span:nth-child(2){padding-left:6px}.score{padding:2px 6px}
}
@media(max-width:360px){.rank-row{grid-template-columns:minmax(0,1fr) 96px 40px}.position,.captions span:first-child{display:none}.toggle{width:40px}}
</style>
