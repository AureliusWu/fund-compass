<script setup lang="ts">
import { computed, ref } from 'vue'
import { colorOf, pct } from '@/utils/format'
import { useWatchToggle } from '@/composables/useWatchToggle'
import Glyph from '@/shell/CompassIcon.vue'
import type { Overview } from './summary'

const props = defineProps<{ data: Overview; stale: boolean }>()
const { watch, watchDisabled, toggleWatch } = useWatchToggle()
const sorts = [
  { key:'quality', label:'综合质量' },
  { key:'r1y', label:'近1年' },
  { key:'fee', label:'低费率' },
] as const
const selected = ref<keyof Overview['rankings']>('quality')
const sort = computed(() => props.stale && selected.value === 'quality' ? 'r1y' : selected.value)
const list = computed(() => props.data.rankings[sort.value])
</script>

<template>
  <section class="surface ranking" aria-labelledby="ranking-title">
    <header>
      <h2 id="ranking-title">基金排行</h2>
      <div class="pill-tabs" role="group" aria-label="首页排行排序">
        <button v-for="o in sorts" :key="o.key" type="button" :aria-pressed="o.key === sort"
          :disabled="o.key === 'quality' && stale" @click="selected = o.key">{{ o.label }}</button>
      </div>
      <router-link :to="{ path:'/screen', query:{sort} }" class="section-link">全部 <Glyph name="chevron" :size="15"/></router-link>
    </header>
    <p v-if="stale" class="stale" role="status">快照已过期，仅供历史查阅。综合质量排行已暂停。</p>
    <table>
      <thead><tr>
        <th>排名</th><th>基金名称</th><th class="wide">近3年</th><th :class="{ wide:sort !== 'r1y', active:sort === 'r1y' }">近1年</th>
        <th v-if="sort !== 'r1y'" class="active">{{ sort === 'quality' ? '质量分' : '费率' }}</th><th>自选</th>
      </tr></thead>
      <tbody>
        <tr v-for="(f,i) in list" :key="f.c">
          <td><span class="numbering">{{ i+1 }}</span></td>
          <td>
            <router-link :to="'/fund/' + f.c" class="fund-name" :title="f.n">
              <strong>{{ f.n }}</strong><small>{{ f.c }}<i></i>{{ f.t }}</small>
            </router-link>
          </td>
          <td :style="{ color:colorOf(f.r3y) }" class="wide">{{ pct(f.r3y) }}</td>
          <td :style="{ color:colorOf(f.r1y) }" :class="{ wide:sort !== 'r1y' }">{{ pct(f.r1y) }}</td>
          <td v-if="sort === 'fee'">{{ f.fee == null ? '—' : f.fee + '%' }}</td>
          <td v-else-if="sort === 'quality'"><span class="score">{{ data.scores[f.c] != null ? data.scores[f.c] + ' 分' : '—' }}</span></td>
          <td>
            <button type="button" :aria-pressed="watch.has(f.c)" :aria-label="(watch.has(f.c) ? '移出自选 ' : '加入自选 ') + f.c"
              :disabled="watchDisabled" @click="toggleWatch(f.c, f.n)"><Glyph name="star" :size="19"/></button>
          </td>
        </tr>
      </tbody>
    </table>
    <footer>{{ data.updated }} 快照<span>历史表现不代表未来收益</span></footer>
  </section>
</template>

<style scoped>
.ranking { display:flex; flex-direction:column }
header,footer { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:16px var(--pad) }
h2 { font-size:17px; font-weight:650; margin:0 }
header .pill-tabs { margin-right:auto; margin-left:6px }
header button:disabled { opacity:.5 }
.stale { margin:0; padding:10px var(--pad); font-size:13px; background:var(--gold-soft); color:var(--warn) }
table { width:100%; border-collapse:collapse; text-align:right; font-size:14px; table-layout:fixed; line-height:1.4; flex:1 }
th,td { font-weight:500; padding:0 6px; border-bottom:1px solid var(--border); white-space:nowrap }
th { color:var(--text-muted); font-size:13px; height:40px; background:var(--bg) }
th.active { color:var(--teal); font-weight:600 }
td { height:67px }
:is(td,th):first-child { width:9%; text-align:center }
:is(td,th):last-child { width:10%; text-align:center }
:is(td,th):nth-child(2) { text-align:left }
:is(td,th):not(:first-child,:last-child,:nth-child(2)) { width:15% }
tbody tr { position:relative }
tbody tr:hover { background:var(--card-bg-hover) }
.numbering { color:var(--ink-muted); display:inline-grid; place-items:center; width:24px; height:24px; font-size:13px; font-weight:550 }
tr:nth-child(-n+3) .numbering { color:var(--gold); background:var(--gold-soft); border-radius:7px; font-weight:700 }
.fund-name { display:block; color:var(--ink); padding:9px 0 }
.fund-name::after { content:''; position:absolute; inset:0 10% 0 0 }
.fund-name:hover { color:var(--teal) }
.fund-name strong { display:block; font-size:14px; font-weight:600; text-overflow:ellipsis; overflow:hidden }
small { display:flex; align-items:center; gap:9px; font-size:12px; margin-top:4px; color:var(--text-muted) }
small i { width:1px; height:10px; background:var(--border-strong) }
.score { font-size:14px; font-weight:650; color:var(--teal); background:var(--teal-soft); border-radius:7px; padding:4px 9px }
td button { width:40px; height:42px; border-radius:10px; color:var(--text-hint) }
td button:hover { color:var(--gold);background:var(--gold-soft) }
td button[aria-pressed=true] { color:var(--gold) }
td button[aria-pressed=true] svg { fill:var(--gold-hl) }
td button:disabled { opacity:.5 }
footer { color:var(--text-muted); font-size:12px; padding-block:13px }
@media(max-width:1220px){
 .wide:first-of-type,.wide:nth-child(3){display:none}
 :is(td,th):not(:first-child,:last-child,:nth-child(2)){width:19%}
}
@media(max-width:1020px){
 .wide{display:none}
 :is(td,th):last-child { width:50px }
 .fund-name::after { right:50px }
 header{gap:8px}
 header .pill-tabs{margin-left:0}
}
@media(max-width:750px){
 h2{font-size:16px}
 :is(td,th):first-child{width:38px}
 :is(td,th):not(:first-child,:last-child,:nth-child(2)){width:84px}
 :is(td,th):last-child{width:44px}
 .fund-name::after { right:44px }
 .fund-name strong { white-space:normal; font-size:14px; overflow-wrap:anywhere }
 .score{padding:3px 7px}
 th{height:35px;font-size:12px}
 td,th{padding-inline:2px}
 td{height:64px}
 header{padding:12px 14px; gap:6px; flex-wrap:wrap}
 .pill-tabs button{padding-inline:6px}
 footer{font-size:11px; gap:5px; flex-wrap:wrap}
}
@media(max-width:375px){.pill-tabs{order:3; width:100%}.pill-tabs button{flex:1}:is(td,th):first-child{width:31px}}
</style>
