<script setup lang="ts">
import { colorOf } from '@/utils/format'
import { storyCoverageDateText, type StoryData } from '@/utils/story'
import { FREE_TEXT_AI_UNAVAILABLE } from '@/utils/ai'
import Chart from '@/components/Chart.vue'
import EmptyPanel from '@/components/EmptyPanel.vue'
import { useStory } from './story/useStory'

const {
  loading, story, inputError, zeroHoldingCount, emptyDescription, exporting, exportErr,
  cardRef, chart, barOption, doExport,
} = useStory()

const fp = (n: number | null | undefined) => n != null ? (n >= 0 ? '+' : '') + n.toFixed(2) + '%' : '--'
const fn = (n: number | null | undefined) => n != null && Number.isFinite(n)
  ? n.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
  : '--'
const signedFn = (n: number | null | undefined) => n != null && Number.isFinite(n)
  ? (n >= 0 ? '+' : '') + fn(n)
  : '--'

function totalValueLabel(data: StoryData): string {
  const coverage = data.coverage.valuation
  if (coverage.futureDate.length) return '总市值（日期异常）'
  if (coverage.stale.length) return '总市值（含旧净值）'
  if (coverage.freshnessUnknown.length || coverage.dated !== coverage.covered) return '净值市值（日期/新鲜度未知）'
  if (coverage.dates.length > 1) return '净值市值（跨日期）'
  return '总市值'
}

function totalProfitLabel(data: StoryData): string {
  const coverage = data.coverage.valuation
  if (coverage.futureDate.length) return '累计收益（日期异常）'
  if (coverage.stale.length) return '累计收益（含旧净值）'
  if (coverage.freshnessUnknown.length || coverage.dated !== coverage.covered || coverage.dates.length > 1) {
    return '累计收益（非同日口径）'
  }
  return '累计收益'
}
</script>

<template>
  <div class="page">
    <van-nav-bar title="数据故事">
      <template #right>
        <van-button size="small" plain icon="down" aria-label="导出长图" :loading="exporting" :disabled="loading || !story" @click="doExport">导出长图</van-button>
      </template>
    </van-nav-bar>

    <div class="page-body">
      <van-loading v-if="loading" style="text-align:center;padding:40px" />
      <section v-else-if="inputError" class="sc-coverage-warning" role="alert">{{ inputError }}</section>
      <EmptyPanel v-else-if="!story" icon="book" title="暂无可生成的组合周报" :message="emptyDescription">
        <button type="button" class="action-btn" @click="$router.push('/watch')">管理自选持仓</button>
      </EmptyPanel>

      <div v-if="story && zeroHoldingCount" class="sc-coverage-warning" role="status">另有 {{ zeroHoldingCount }} 条 0 份持仓记录；不计入正持仓金额和排行，可在自选页继续编辑。</div>

      <template v-if="story">
        <div class="story-card" ref="cardRef">
          <!-- 头部 -->
          <div class="sc-header">
            <div class="sc-brand">司南基金 · 组合周报</div>
            <div class="sc-date">报告生成于 {{ new Date(story.generated).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }) }}</div>
          </div>

          <!-- 总览 -->
          <div class="sc-section">
            <div class="sc-sec-title">组合总览</div>
            <div class="sc-overview">
              <div class="sc-ov">
                <span class="sco-label">{{ totalValueLabel(story) }}</span>
                <span class="sco-val big">{{ fn(story.totalValue) }}</span>
              </div>
              <div class="sc-ov">
                <span class="sco-label">{{ totalProfitLabel(story) }}</span>
                <span class="sco-val" :style="{ color: colorOf(story.totalProfit) }">
                  {{ signedFn(story.totalProfit) }}
                  <em>{{ fp(story.totalRate) }}</em>
                </span>
              </div>
              <div class="sc-ov">
                <span class="sco-label">单日变动合计</span>
                <span class="sco-val" :style="{ color: colorOf(story.todayEst) }">
                  {{ signedFn(story.todayEst) }}
                </span>
              </div>
              <div class="sc-ov">
                <span class="sco-label">持仓数量</span>
                <span class="sco-val">{{ story.holdingCount }} 只</span>
              </div>
            </div>
            <div class="sc-trace">
              <div>
                净值覆盖 {{ story.coverage.valuation.covered }}/{{ story.coverage.valuation.total }}
                · 数据日期 {{ storyCoverageDateText(story.coverage.valuation) }}
              </div>
              <div>成本覆盖 {{ story.coverage.cost.covered }}/{{ story.coverage.cost.total }}</div>
              <div>
                单日变动覆盖 {{ story.coverage.today.covered }}/{{ story.coverage.today.total }}
                · 数据日期 {{ storyCoverageDateText(story.coverage.today) }}
              </div>
            </div>
            <div class="sc-coverage-warning" v-if="!story.coverage.valuation.publishable || !story.coverage.cost.publishable || !story.coverage.today.publishable || story.coverage.valuation.stale.length || story.coverage.valuation.freshnessUnknown.length || story.coverage.valuation.dates.length > 1">
              <div v-if="!story.coverage.valuation.complete">
                缺失净值：{{ story.coverage.valuation.missing.join('、') || '未知持仓' }}；总市值保留为 --。
                <template v-if="story.coverage.valuation.covered > 0">已定价小计 {{ fn(story.pricedValue) }}，不代表组合总市值。</template>
              </div>
              <div v-if="story.coverage.valuation.futureDate.length">未来净值日期已拒绝：{{ story.coverage.valuation.futureDate.join('、') }}；总市值与累计收益保留为 --。</div>
              <div v-if="story.coverage.valuation.stale.length">旧净值：{{ story.coverage.valuation.stale.join('、') }}；金额基于旧数据，不代表当前市值。</div>
              <div v-if="story.coverage.valuation.freshnessUnknown.length">净值新鲜度未知：{{ story.coverage.valuation.freshnessUnknown.join('、') }}。</div>
              <div v-if="story.coverage.valuation.complete && story.coverage.valuation.dated < story.coverage.valuation.covered && !story.coverage.valuation.futureDate.length">部分净值缺少有效数值日期，日期保持未知。</div>
              <div v-if="story.coverage.valuation.dates.length > 1">净值来自不同市场日期，金额按各自最近可用净值计算。</div>
              <div v-if="!story.coverage.cost.complete">缺失成本：{{ story.coverage.cost.missing.join('、') || '未知持仓' }}；累计收益保留为 --。</div>
              <div v-if="!story.coverage.today.complete">单日变动数据未完整，不发布部分持仓合计。</div>
              <div v-else-if="!story.coverage.today.publishable">
                单日变动未通过日期/新鲜度门禁，不发布合计：
                <template v-if="story.coverage.today.dates.length > 1">来源跨日期；</template>
                <template v-if="story.coverage.today.dated < story.coverage.today.covered">日期缺失；</template>
                <template v-if="story.coverage.today.futureDate.length">未来日期；</template>
                <template v-if="story.coverage.today.stale.length">旧数据；</template>
                <template v-if="story.coverage.today.freshnessUnknown.length">新鲜度未知；</template>
              </div>
            </div>
          </div>

          <!-- 信号分布 -->
          <div class="sc-section" v-if="Object.keys(story.signalDist).length">
            <div class="sc-sec-title">信号分布</div>
            <div class="sc-chips">
              <span v-for="(cnt, sig) in story.signalDist" :key="sig" class="sc-chip"
                :style="{ background: { '买入':'var(--danger-soft)', '定投':'var(--gold-soft)', '持有':'var(--chip-bg)', '减仓':'var(--success-soft)' }[sig] || 'var(--chip-bg)' }">
                {{ sig }} {{ cnt }}
              </span>
            </div>
            <div class="sc-trace">
              <div>可信信号覆盖 {{ story.coverage.signal.covered }}/{{ story.coverage.signal.total }} · 数据日期 {{ storyCoverageDateText(story.coverage.signal) }}</div>
              <div>可信评分覆盖 {{ story.coverage.score.covered }}/{{ story.coverage.score.total }} · 数据日期 {{ storyCoverageDateText(story.coverage.score) }}</div>
            </div>
            <div class="sc-missing" v-if="!story.coverage.signal.complete || !story.coverage.score.complete">未通过 70% 覆盖、新鲜度、有效日期或评分资格门禁的旧版证据统一显示为“未知”。</div>
          </div>

          <!-- 持仓收益排行 -->
          <div class="sc-section" v-if="barOption">
            <div class="sc-sec-title">持仓收益对比</div>
            <Chart ref="chart" :option="barOption" label="持仓排行" :height="Math.min(760, Math.max(220, story.holdings.length * 44 + 40)) + 'px'" />
          </div>
          <div class="sc-section" v-else-if="story.holdingCount > 0">
            <div class="sc-sec-title">持仓收益对比</div>
            <div class="sc-missing">持仓收益覆盖 {{ story.coverage.returns.covered }}/{{ story.coverage.returns.total }}，未通过覆盖、同日日期与新鲜度门禁，暂不排名。</div>
          </div>

          <!-- 极值 -->
          <div class="sc-section" v-if="story.bestHolding || story.worstHolding || story.bestToday || story.worstToday">
            <div class="sc-sec-title">持仓亮点</div>
            <van-cell v-if="story.bestHolding" title="🏆 最佳持仓" :value="story.bestHolding.name" :label="fp(story.bestHolding.rate)" />
            <van-cell v-if="story.worstHolding" title="📉 需关注" :value="story.worstHolding.name" :label="fp(story.worstHolding.rate)" />
            <van-cell v-if="story.bestToday" title="🔥 单日最强" :value="story.bestToday.name"
              :label="(story.bestToday.today! >= 0 ? '+' : '') + story.bestToday.today!.toFixed(2)" />
            <van-cell v-if="story.worstToday" title="❄ 单日最弱" :value="story.worstToday.name"
              :label="(story.worstToday.today! >= 0 ? '+' : '') + story.worstToday.today!.toFixed(2)" />
          </div>

          <!-- 自由文本 AI 暂停，不生成或伪装降级摘要 -->
          <div class="sc-section">
            <div class="sc-sec-title">AI 摘要暂不可用</div>
            <div class="sc-summary" role="status">{{ FREE_TEXT_AI_UNAVAILABLE }}</div>
          </div>

          <!-- 免责声明 -->
          <div class="sc-disclaimer">以上内容基于历史数据与模型估算，仅供个人参考，不构成投资建议。投资有风险，决策需谨慎。</div>
        </div>

        <!-- 操作按钮 -->
        <div class="act-row">
          <van-button plain icon="gem-o" size="small" disabled block>AI 自由文本摘要已暂停</van-button>
        </div>
        <div class="export-err" v-if="exportErr">{{ exportErr }}</div>
      </template>
    </div>
  </div>
</template>

<style scoped src="./story/story.css"></style>
