<script setup lang="ts">
import type { DecisionResp } from '@/api/client'

defineProps<{ decision: DecisionResp }>()

const ACTION_STYLE: Record<string, { background:string; color:string }> = {
  '买入': { background:'var(--danger-soft)', color:'var(--danger)' },
  '分批定投': { background:'var(--success-soft)', color:'var(--teal)' },
  '观望': { background:'var(--chip-bg)', color:'var(--text-muted)' },
  '加仓': { background:'var(--danger-soft)', color:'var(--danger)' },
  '持有': { background:'var(--chip-bg)', color:'var(--text-secondary)' },
  '减仓': { background:'var(--gold-soft)', color:'var(--gold)' },
  '卖出': { background:'var(--chip-bg)', color:'var(--text-secondary)' },
}

function actionStyle(action: string) {
  return ACTION_STYLE[action] || ACTION_STYLE['观望']
}
</script>

<template>
  <div class="decision card">
    <div class="head">
      <span class="action" :style="actionStyle(decision.action)">{{ decision.action }}</span>
      <span class="conf" :class="'conf-' + decision.confidence">强度 {{ decision.strength }}/100 · 置信 {{ decision.confidence }}</span>
    </div>
    <div class="facts">
      <span>数据 {{ decision.data_status }}</span>
      <span>{{ decision.position_level }}</span>
      <span>趋势 {{ decision.trend_state }}</span>
    </div>
    <div class="data-time">数据时间 {{ decision.data_time || '未知' }} · 计算时间 {{ decision.calculated_at || '未知' }}</div>
    <div class="summary">{{ decision.summary }}</div>
    <div class="block" v-if="decision.reasons?.length">
      <div class="lbl">依据</div>
      <ul><li v-for="(r, i) in decision.reasons" :key="'r' + i">{{ r }}</li></ul>
    </div>
    <div class="block warn" v-if="decision.risks?.length">
      <div class="lbl">风险</div>
      <ul><li v-for="(r, i) in decision.risks" :key="'k' + i">{{ r }}</li></ul>
    </div>
    <div class="pos"><b>操作方式：</b>{{ decision.investment_method }}<br>{{ decision.position_rule }}</div>
    <div class="block" v-if="decision.change_conditions?.length">
      <div class="lbl">结论变化条件</div>
      <ul><li v-for="(item, i) in decision.change_conditions" :key="'c' + i">{{ item }}</li></ul>
    </div>
    <div class="next">{{ decision.next_check }}</div>
    <div class="disc">{{ decision.disclaimer || '数据辅助分析，不构成投资建议。' }}</div>
  </div>
</template>

<style scoped>
.decision { margin-bottom: 4px; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; }
.action {
  font-size: 18px; font-weight: 700; padding: 6px 14px; border-radius: 8px;
  font-family: 'Noto Serif SC', 'PingFang SC', serif;
}
.conf { font-size: 12px; color: var(--text-secondary); white-space: nowrap; }
.conf-高 { color: var(--teal); font-weight: 600; }
.conf-中 { color: var(--warn); }
.conf-低 { color: var(--text-muted); }
.summary { font-size: 14px; line-height: 1.6; color: var(--text); margin-bottom: 10px; }
.facts { display: flex; flex-wrap: wrap; gap: 6px; margin: -2px 0 8px; }.facts span { padding: 3px 7px; border-radius: 999px; background: var(--bg-soft, #F2F6F1); color: var(--text-secondary); font-size: 12px; }.data-time { color: var(--text-hint); font-size: 12px; line-height: 1.5; margin-bottom: 8px; }
.block { font-size: 12px; color: var(--text-secondary); margin: 8px 0; }
.block ul { margin: 4px 0 0; padding-left: 18px; line-height: 1.6; }
.lbl { font-size: 12px; font-weight: 600; color: var(--teal); margin-bottom: 2px; }
.block.warn .lbl { color: var(--danger); }
.pos { font-size: 12px; color: var(--text-secondary); background: var(--bg-soft, #F2F6F1); border-radius: 8px; padding: 8px 10px; margin-top: 8px; line-height: 1.5; }
.next { font-size: 12px; color: var(--text-hint); margin-top: 8px; }
.disc { font-size: 12px; color: var(--text-hint); margin-top: 8px; line-height: 1.5; }
</style>
