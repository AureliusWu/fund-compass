<script setup lang="ts">
import { useRouter } from 'vue-router'
import Chart from '@/components/Chart.vue'
import EmptyPanel from '@/components/EmptyPanel.vue'
import Glyph from '@/shell/CompassIcon.vue'
import { num } from '@/utils/format'
import { useLookthrough } from './lookthrough/useLookthrough'

const router = useRouter()
const { lt, loading, visibleError, refresh, topStocks, stockMax, indOption, coverPct, top10Share, SOURCE_LABEL } = useLookthrough()
function back() {
  if (window.history.state?.back) router.back()
  else void router.replace('/assets')
}
</script>

<template>
  <div class="page">
    <van-nav-bar title="持仓穿透" left-arrow @click-left="back" />
    <div class="page-body">
      <van-loading v-if="loading" style="text-align:center;padding:40px" />
      <section v-else-if="visibleError" class="load-error surface" role="alert">
        <p>{{ visibleError }}</p>
        <p v-if="lt">先前已知的穿透结果已保留，未当作本次新结果展示。</p>
        <button type="button" class="section-link" @click="refresh">重新读取</button>
      </section>
      <EmptyPanel v-else-if="!lt || !lt.stocks.length" icon="pie" title="暂无可穿透的持仓"
        message="录入基金份额后，可按已披露的持仓查看行业分布、重仓股和重叠持有情况。">
        <button type="button" class="action-btn" @click="router.push('/watch')">管理自选持仓 <Glyph name="arrow" :size="17"/></button>
      </EmptyPanel>
      <template v-else>
        <div class="card sum">
          <div class="sum-row">
            <div><div class="k">穿透覆盖</div><div class="v">{{ coverPct }}%</div></div>
            <div><div class="k">前十大集中度</div><div class="v">{{ top10Share.toFixed(1) }}%</div></div>
            <div><div class="k">穿透个股</div><div class="v">{{ lt.stocks.length }}</div></div>
          </div>
          <div class="src">数据：{{ SOURCE_LABEL[lt.source] }}</div>
          <div class="src">
            个股披露期：{{ lt.stockDisclosureDates.length ? lt.stockDisclosureDates.join(' / ') : '未提供' }}
            <template v-if="lt.hasUndatedStockFallback">；前十大回退数据未提供披露期</template>
            ；并非实时持仓
          </div>
          <div v-if="lt.industries.length" class="src">
            行业披露期：{{ lt.industryDisclosureDates.length ? lt.industryDisclosureDates.join(' / ') : '未提供' }}；并非实时持仓
          </div>
        </div>

        <template v-if="lt.industries.length">
          <div class="sec">行业分布（穿透后）</div>
          <div class="card"><Chart :option="indOption" label="持仓行业占比" height="200px" /></div>
        </template>

        <div class="sec">个股暴露 Top {{ topStocks.length }}（穿透后占组合）</div>
        <div class="card">
          <div class="st" v-for="(s, i) in topStocks" :key="s.code + i">
            <span class="st-rk">{{ i + 1 }}</span>
            <span class="st-nm">{{ s.name }}<em>{{ s.code }}<i v-if="s.funds > 1"> · {{ s.funds }}只基金</i></em></span>
            <span class="st-bar"><i :style="{ width: (s.pct / stockMax * 100) + '%' }"></i></span>
            <span class="st-pct">{{ s.pct.toFixed(2) }}%</span>
            <span class="st-val">{{ num(s.value, 0) }}</span>
          </div>
          <div class="note">个股占比 = Σ 基金市值 × 个股占该基金净值比例 ÷ 组合总市值。持仓来自最近公开季报，不代表今日实时仓位；前十大来源时为近似（未覆盖前十之外）。</div>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped src="./lookthrough/lookthrough.css"></style>
