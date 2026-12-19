<script setup lang="ts">
import { computed, ref } from 'vue'
import Glyph from '@/shell/CompassIcon.vue'
import type { Overview } from './summary'

const props = defineProps<{ data: Overview; stale: boolean }>()
const palette = ['#147c69', '#56af98', '#edb455', '#568cbb', '#8f80b5', '#dc866c']
const highlighted = ref('')
const segments = computed(() => {
  let offset = 0
  return props.data.types.map(({ label, count }, i) => {
    const share = count / props.data.total * 100
    const section = { label, count, share, offset, color: palette[i] }
    offset += share
    return section
  })
})
const current = computed(() => segments.value.find(t => t.label === highlighted.value))
</script>
<template>
  <section class="landscape" aria-label="基金库概览">
    <div>
      <h2>基金库概览</h2>
      <p class="total"><strong>{{ data.total.toLocaleString('zh-CN') }}</strong> 只基金</p>
      <p class="snapshot"><Glyph name="date" :size="15" />{{ stale ? '历史快照' : '数据日期' }} {{ data.updated }}</p>
    </div>
    <router-link to="/screen" class="action-btn">筛选基金 <Glyph name="arrow" :size="17" /></router-link>
  </section>
  <section class="surface distribution" aria-labelledby="type-title">
    <h2 id="type-title">基金类型分布</h2>
    <div class="type-body">
      <div class="ring" aria-hidden="true">
        <svg viewBox="0 0 120 120" fill="none">
          <circle v-for="s in segments" :key="s.label" cx="60" cy="60" r="50" pathLength="100"
            :stroke="s.color" :stroke-width="highlighted === s.label ? 17 : 13"
            :opacity="current && current.label !== s.label ? .52 : 1"
            :stroke-dasharray="Math.max(s.share - .55, s.share * .5) + ' 100'"
            :stroke-dashoffset="-s.offset" transform="rotate(-90 60 60)" />
        </svg>
        <span><strong>{{ current ? current.share.toFixed(1) + '%' : data.types.length }}</strong>
          {{ current ? current.label : '基金类型' }}</span>
      </div>
      <div class="legend" @mouseleave="highlighted = ''">
        <router-link v-for="s in segments" :key="s.label" :to="{ path:'/screen',query:{ type:s.label } }"
          @mouseenter="highlighted = s.label" @focus="highlighted = s.label" @blur="highlighted = ''">
          <i :style="{ background:s.color }"></i>{{ s.label }} <b>{{ s.count.toLocaleString('zh-CN') }}</b>
        </router-link>
      </div>
    </div>
  </section>
</template>
<style scoped>
.landscape { padding:clamp(26px,2.2vw,38px); display:flex; flex-direction:column; align-items:flex-start; justify-content:space-between; gap:23px; background:#faf6ec url('./river.webp') center center/cover no-repeat; border-radius:var(--radius-lg); box-shadow:inset 0 0 0 1px #496c570e; color:#163c33 }
h2,.total,.snapshot { margin:0 }
h2 { font-size:17px; font-weight:650 }
.total { display:flex; align-items:baseline; gap:10px; font-size:15px; font-weight:550; margin:6px 0 8px }
.total strong { font-size:clamp(42px,3.5vw,58px); line-height:1.16; font-weight:650; letter-spacing:-.035em }
.snapshot { font-size:13px; color:#48635c; display:flex; gap:6px; align-items:center }
.landscape .action-btn { gap:16px; height:40px; padding-inline:19px; background:#116859 }
.landscape .action-btn:hover { background:#075546 }
[data-theme=dark] .landscape { background-image:linear-gradient(90deg,#132f2be8,#1b3935a6 43%,#102f2f38),url('./river.webp'); color:#f3faf7 }
[data-theme=dark] .snapshot { color:#dcebe5 }
.distribution { display:flex; flex-direction:column; padding:var(--pad) }
.type-body { flex:1; display:flex; gap:clamp(12px,1.7vw,28px); align-items:center; justify-content:space-between; margin-top:12px }
.ring { position:relative; width:46%; max-width:184px; aspect-ratio:1 }
.ring svg { width:100%; height:100%; display:block }
.ring circle { transition:stroke-width .18s,opacity .18s }
.ring span,.ring strong { display:block }
.ring span { font-size:12px; text-align:center; position:absolute; top:50%; width:100%; transform:translateY(-50%); color:var(--text-muted) }
.ring strong { color:var(--ink); font-size:clamp(21px,1.7vw,27px); font-weight:650; line-height:1.3; margin-bottom:2px }
.legend { flex:1; min-width:112px; display:grid }
.legend a { display:flex; align-items:center; gap:9px; font-size:13px; line-height:1.4; min-height:27px; color:var(--text-secondary); white-space:nowrap }
.legend a:hover,.legend a:hover b { color:var(--teal); text-decoration:underline }
.legend i { width:9px; height:9px; border-radius:3px }
.legend b { margin-left:auto; color:var(--ink); font-size:14px; font-weight:550 }
@media(max-width:1199px){.ring{width:43%}.type-body{gap:12px}.legend a{gap:6px}.landscape{background-position:58% 55%}}
@media(max-width:749px){
 .landscape { background-position:58% 50%; gap:18px; min-height:195px; padding:21px }
 .total { margin:4px 0 7px; gap:6px; font-size:13px }
 .total strong { font-size:38px }.snapshot{font-size:12px;gap:4px}
 .landscape .action-btn { font-size:13px; height:37px; padding:0 15px }
 h2{font-size:16px}
 .distribution { order:3 }
 .type-body { justify-content:space-evenly; gap:26px }
 .ring{width:45%;max-width:156px}
 .legend{max-width:240px}
 .legend a{min-height:31px}
}
@media(max-width:430px){
 .landscape { background-image:linear-gradient(90deg,#faf7eddb,#faf7edb3 39%,#faf7ed00 70%),url('./river.webp'); background-position:65% 50% }
}
@media(max-width:360px){.landscape{padding:17px}.type-body{gap:15px}.total strong{font-size:33px}}
</style>
