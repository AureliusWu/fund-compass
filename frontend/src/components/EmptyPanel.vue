<script setup lang="ts">
import Glyph from '@/shell/CompassIcon.vue'
import type { Glyph as IconName } from '@/shell/navigation'

defineProps<{ icon: IconName; title: string; message?: string }>()
</script>
<template>
  <section class="surface empty-panel">
    <div class="emblem"><Glyph :name="icon" :size="30" /></div>
    <h2>{{ title }}</h2>
    <p v-if="message">{{ message }}</p>
    <div v-if="$slots.default" class="empty-actions"><slot /></div>
  </section>
</template>
<style scoped>
.empty-panel { display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; padding:clamp(32px,6vw,78px) 20px; color:var(--ink); background:linear-gradient(0deg,var(--card-bg) 54%,var(--teal-soft)) }
.emblem { position:relative; display:grid; place-items:center; width:66px; height:66px; border-radius:22px; background:var(--card-bg); color:var(--teal); box-shadow:0 4px 18px #17473312; margin-bottom:18px }
.emblem::before,.emblem::after { content:''; position:absolute; width:12px; height:12px; border-radius:4px; background:var(--gold-hl); transform:rotate(24deg); top:8px; right:-16px; opacity:.85 }
.emblem::after { left:-13px; top:44px; height:9px; width:9px; background:var(--teal-light) }
h2 { font-size:18px; margin:0; font-weight:650 }
p { margin:8px 0 0; font-size:14px; color:var(--text-muted); max-width:480px; line-height:1.7 }
.empty-actions { display:flex; flex-wrap:wrap; justify-content:center; gap:18px; margin-top:20px }
@media(max-width:600px){h2{font-size:17px}p{font-size:13px}}
</style>
