<script setup lang="ts">
import { colorOf, num, pct } from '@/utils/format'
import Chart from '@/components/Chart.vue'
import EmptyPanel from '@/components/EmptyPanel.vue'
import { usePortfolioDraft } from './portfolio/usePortfolioDraft'

const {
  items, loading, running, error, result, coverage, unpricedItems,
  missingCostItems, portfolioReady, portfolioValue, targetReady, analysisReady, targetSummary, targetValidationError,
  updateTarget, run, curveOption, changed,
} = usePortfolioDraft()
</script>

<template>
  <div class="page">
    <van-nav-bar title="组合实验室" left-arrow @click-left="$router.back()" />
    <div class="page-body lab-page">
      <van-loading v-if="loading" class="center" />
      <div v-else-if="changed || (error && !items.length)" role="alert" class="coverage-error">
        {{ error || '本机持仓已变化或读取失败，请核对后重新打开组合实验室。' }}
      </div>
      <EmptyPanel v-else-if="!items.length" icon="lab" title="暂无基金持仓"
        message="在自选中录入持仓后，可在本机核对当前权重、编辑目标草稿。私人组合分析暂未启用。">
        <button type="button" class="action-btn" @click="$router.push('/watch')">管理自选持仓</button>
      </EmptyPanel>
      <template v-else>
        <section class="coverage-error" role="status">
          <b>本机组合草稿</b>
          <span>当前只在本机显示持仓与编辑目标；不会自动发送私人权重、账户、成本或组合金额。</span>
          <span>组合回测与再平衡暂未启用，待受限 Owner 分析接口及输入确认流程完成后开放。</span>
          <span>已定价组合金额：{{ portfolioValue == null ? '--' : num(portfolioValue, 2) }}。目标修改仅为此页草稿，尚未保存。</span>
        </section>
        <section v-if="!portfolioReady" class="coverage-error" role="alert">
          <b>组合实验已暂停</b>
          <span v-if="unpricedItems.length">净值覆盖 {{ coverage.pricedCount }}/{{ coverage.totalCount }} 只；未定价：{{ unpricedItems.map((item) => item.name).join('、') }}。</span>
          <span v-if="missingCostItems.length">成本缺失：{{ missingCostItems.map((item) => item.name).join('、') }}。</span>
          <span>缺失净值不会按 0 生成权重；账户/份额、净值或成本未完整时不会进入组合实验。</span>
        </section>
        <section class="weights-band">
          <div class="band-head"><b>组合权重</b><span :class="{ warn: !targetReady }">{{ targetSummary }}</span></div>
          <div v-for="item in items" :key="item.code" class="weight-row">
            <div class="fund"><b>{{ item.name }}</b><span>{{ item.code }} · 当前 {{ item.current != null ? item.current.toFixed(1) + '%' : '--' }}</span></div>
            <label class="target-input-wrap">
              <span class="sr-only">{{ item.name }}目标权重</span>
              <input
                :value="item.target ?? ''"
                type="number"
                inputmode="decimal"
                min="0"
                max="100"
                step="0.1"
                placeholder="未设置"
                :aria-invalid="item.target == null || item.target < 0 || item.target > 100"
                @input="updateTarget(item, $event)"
              >
              <em>%</em>
            </label>
          </div>
          <div v-if="targetValidationError" class="target-error" role="alert">{{ targetValidationError }}</div>
          <van-button block type="primary" size="small" :loading="running" :disabled="!analysisReady" @click="run">私人组合分析待启用</van-button>
          <div v-if="error" class="error" role="alert">{{ error }}</div>
        </section>

        <template v-if="result">
          <div class="summary-grid">
            <div><span>再平衡收益</span><b :style="{ color: colorOf(result.backtest.strategy.total_return) }">{{ pct(result.backtest.strategy.total_return) }}</b></div>
            <div><span>最大回撤</span><b>{{ pct(result.backtest.strategy.max_drawdown) }}</b></div>
            <div><span>组合波动</span><b>{{ pct(result.risk.annual_volatility) }}</b></div>
            <div><span>有效持仓</span><b>{{ num(result.risk.effective_holdings, 1) }}</b></div>
          </div>

          <section class="result-band">
            <div class="band-head"><b>历史路径</b><span>{{ result.backtest.start }} ~ {{ result.backtest.end }}</span></div>
            <Chart :option="curveOption" label="组合历史曲线" height="250px" />
            <div class="footline">换手 {{ pct(result.backtest.turnover) }} · 摩擦 {{ result.backtest.friction_cost.toFixed(3) }}%</div>
          </section>

          <section class="result-band">
            <div class="band-head"><b>风险贡献</b><span>相关集中 {{ result.risk.correlation_concentration.toFixed(1) }}%</span></div>
            <div v-for="row in result.risk.contributions" :key="row.code" class="risk-row">
              <div><b>{{ row.name }}</b><span>仓位 {{ row.weight.toFixed(1) }}%</span></div>
              <div class="risk-bar"><i :style="{ width: Math.max(0, Math.min(100, row.risk_contribution)) + '%' }"></i></div>
              <strong>{{ row.risk_contribution.toFixed(1) }}%</strong>
            </div>
          </section>

          <section class="result-band">
            <div class="band-head"><b>再平衡清单</b><span>预计成本 {{ num(result.rebalance.estimated_cost, 2) }}</span></div>
            <div class="risk-change">
              波动 {{ pct(result.rebalance.risk_change.current_volatility) }} → {{ pct(result.rebalance.risk_change.suggested_volatility) }}
              <b :style="{ color: colorOf(result.rebalance.risk_change.delta) }">{{ pct(result.rebalance.risk_change.delta) }}</b>
            </div>
            <div v-for="row in result.rebalance.actions" :key="row.code" class="action-row">
              <div><b>{{ row.action }} · {{ row.name }}</b><span>{{ row.current_weight.toFixed(1) }}% → {{ row.suggested_weight.toFixed(1) }}%</span></div>
              <strong :style="{ color: colorOf(row.delta) }">{{ pct(row.delta) }}</strong>
              <small>{{ row.reason }}</small>
            </div>
          </section>

          <section class="result-band">
            <div class="band-head"><b>压力情景</b><span>按当前基金类型与仓位</span></div>
            <div v-for="scenario in result.stress" :key="scenario.name" class="stress-row">
              <span>{{ scenario.name }}</span>
              <b :style="{ color: colorOf(scenario.return) }">{{ pct(scenario.return) }}</b>
              <em v-if="scenario.pnl != null">{{ num(scenario.pnl, 0) }}</em>
            </div>
          </section>
        </template>
      </template>
    </div>
  </div>
</template>

<style scoped src="./portfolio/draft.css"></style>
