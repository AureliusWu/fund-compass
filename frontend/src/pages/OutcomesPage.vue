<script setup lang="ts">
import OverseasAccuracyPanel from '@/components/OverseasAccuracyPanel.vue'
import Icon from '@/components/Icon.vue'
import { colorOf, pct } from '@/utils/format'
import { useOutcomes } from './outcomes/useOutcomes'

const {
  ownerSession, loading, error, data, dimension, horizon, accuracy, portfolio, portfolioLoading,
  portfolioError, exportOpen, exportActions, loadPrivateOutcomes, retryPortfolio, onExport, rows, labelOf,
} = useOutcomes()
</script>

<template>
  <div class="page">
    <van-nav-bar title="实盘验证" left-arrow @click-left="$router.back()">
      <template #right><button type="button" aria-label="导出结果" class="section-link" :disabled="!data && !accuracy" @click="exportOpen = true"><Icon name="export" :size="18" />导出</button></template>
    </van-nav-bar>
    <div class="page-body outcomes-page">
      <van-loading v-if="loading" class="center" />
      <div v-else-if="error" class="card login-status" role="status">
        <span>{{ error }}</span>
        <button v-if="ownerSession" type="button" class="section-link" @click="loadPrivateOutcomes">重试</button>
        <button v-else type="button" class="section-link" @click="$router.push('/watch')">前往自选</button>
      </div>
      <template v-else-if="data">
        <div class="overview">
          <div><b>{{ data.total }}</b><span>已记录</span></div>
          <div><b>{{ data.mature }}</b><span>已有结果</span></div>
          <div><b>{{ data.pending }}</b><span>等待成熟</span></div>
        </div>

        <div class="control-band">
          <van-tabs v-model:active="dimension" shrink>
            <van-tab title="按动作" name="action" />
            <van-tab title="按置信度" name="confidence" />
            <van-tab title="按类型" name="type" />
          </van-tabs>
          <div class="horizons">
            <button v-for="n in [5, 20, 60]" :key="n" :aria-pressed="horizon === n" :class="{ on: horizon === n }" @click="horizon = n">{{ n }}日</button>
          </div>
        </div>

        <div v-if="rows.length" class="result-list">
          <div v-for="row in rows" :key="labelOf(row)" class="result-row">
            <div class="result-name"><b>{{ labelOf(row) }}</b><span>{{ row.samples }} 个成熟样本</span></div>
            <div class="metric"><span>命中</span><b>{{ Number.isFinite(row.hit_rate) ? row.hit_rate.toFixed(1) + '%' : '—' }}</b></div>
            <div class="metric"><span>平均收益</span><b>{{ pct(row.average_return) }}</b></div>
            <div class="metric"><span>同类超额</span><b>{{ pct(row.average_excess) }}</b></div>
            <div class="metric"><span>平均回撤</span><b>{{ pct(row.average_drawdown) }}</b></div>
          </div>
        </div>
        <van-empty v-else description="该周期还没有成熟样本" />
        <div class="method-note">仅使用决策日之后公布的净值。少量样本只展示事实，不触发模型晋级。</div>

        <p class="method-note" v-if="portfolioLoading" role="status">正在读取组合结果…</p>
        <p class="method-note" v-else-if="portfolioError" role="status">
          组合结果暂不可用
          <button type="button" class="section-link" @click="retryPortfolio">重试</button>
        </p>
        <section class="portfolio-outcomes" v-else-if="portfolio">
          <div class="po-head"><b>组合建议结果</b><span>{{ portfolio.mature }} 成熟 · {{ portfolio.pending }} 等待</span></div>
          <div v-for="item in portfolio.items.slice(0, 5)" :key="item.id" class="po-row">
            <div><b>{{ item.snapshot_date }}</b><span>{{ item.items.length }} 只 · {{ item.strategy_version }}</span></div>
            <div v-for="(outcome, key) in item.returns" :key="key"><span>{{ key }}日</span><b :style="{ color: colorOf(outcome.return) }">{{ pct(outcome.return) }}</b></div>
          </div>
          <div v-if="!portfolio.items.length" class="po-empty">暂无组合建议快照</div>
        </section>

      </template>
      <OverseasAccuracyPanel @loaded="accuracy = $event" />
    </div>
    <van-action-sheet v-model:show="exportOpen" :actions="exportActions" cancel-text="取消" @select="onExport" />
  </div>
</template>

<style scoped src="./outcomes/results.css"></style>
