<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'
import { pct, num, colorOf, stars } from '@/utils/format'
import { useReport } from './report/useReport'

const route = useRoute()
const router = useRouter()
const code = route.params.code as string
const COMP: Record<string, string> = { return:'收益', risk:'风险', management:'管理', cost:'成本' }
const {
  detail, score, signal, bt, est, loading, error, busy, card, today, verdict, valSigText,
  primaryMove, estimateExpired, showModelLine, officialNav, load, exportReport,
} = useReport(code)
function back() {
  if (window.history.state?.back) router.back()
  else void router.replace('/fund/' + code)
}
</script>

<template>
  <div class="page">
    <van-nav-bar title="体检报告" left-arrow @click-left="back" />
    <div class="page-body">
      <van-loading v-if="loading" style="text-align:center;padding:40px" />
      <van-empty v-else-if="error" :description="error">
        <button type="button" class="action-btn" @click="load">重试</button>
      </van-empty>
      <template v-else-if="detail">
        <div class="report" ref="card">
          <div class="r-head">
            <span class="brand">司南基金</span>
            <span class="r-title">基金体检报告</span>
          </div>

          <div class="r-name">{{ detail.name }}</div>
          <p v-if="detail.stale" class="stale">历史缓存 · {{ detail.updated_at || detail.latest_nav_date || '日期未知' }}，仅供查阅</p>
          <div class="r-meta">
            {{ detail.code }} · {{ detail.type || '--' }}
            <template v-if="detail.scale != null"> · {{ detail.scale }}亿</template>
            <template v-if="detail.manager"> · {{ detail.manager }}{{ detail.manager_worktime ? '（' + detail.manager_worktime + '）' : '' }}</template>
          </div>

          <div class="r-hero">
            <div class="hb">
              <div class="hk">综合评分</div>
              <div class="hv green">{{ score?.score ?? '--' }}<small>/100</small></div>
              <div class="hs">{{ stars(score?.star) }}</div>
              <div class="hr" v-if="score?.rank_in_type">同类 {{ score.rank_in_type }}/{{ score.rank_total }}</div>
            </div>
            <div class="hb" style="text-align:right">
              <div class="hk">{{ estimateExpired ? '估值数据过期' : (primaryMove?.label === '净' ? '最新净值涨跌' : (est?.label || '盘中估值')) }}</div>
              <div class="hv" :style="{ color: colorOf(primaryMove?.change) }">{{ primaryMove && primaryMove.change != null ? pct(primaryMove.change) : '--' }}</div>
              <div class="hr" v-if="primaryMove?.label === '净'">最新净值 {{ num(officialNav) }}</div>
              <div class="hr" v-else-if="!estimateExpired">估算净值 {{ est ? num(est.estNav) : '--' }}</div>
              <div class="hr" v-if="estimateExpired">{{ est?.estTime || est?.valueDate || '时间未知' }} · 已过期</div>
              <div class="hr" v-else-if="primaryMove?.date">{{ primaryMove.date }}</div>
              <div class="hr" v-if="primaryMove?.sourceNote">{{ primaryMove.sourceNote }}</div>
              <div class="hr" v-if="showModelLine">下一净值模型 {{ pct(est!.estChange) }} · {{ num(est!.estNav) }}</div>
              <div class="hr" v-if="estimateExpired">估值数据已过期，以最新正式净值为准。</div>
            </div>
          </div>

          <div class="r-sec">评分四维</div>
          <div class="r-comp" v-for="(c, k) in score?.components" :key="k">
            <span class="cn">{{ COMP[k] }}</span>
            <span v-if="c.score != null" class="bar"><i :style="{ width: Math.round(c.score) + '%' }"></i></span>
            <span v-else class="bar-missing">数据不足</span>
            <span class="cv">{{ c.score ?? '--' }}</span>
          </div>

          <div class="r-sec">区间收益</div>
          <div class="r-grid">
            <div><span class="gk">近1月</span><span class="gv" :style="{ color: colorOf(detail.ret_1m) }">{{ pct(detail.ret_1m) }}</span></div>
            <div><span class="gk">近6月</span><span class="gv" :style="{ color: colorOf(detail.ret_6m) }">{{ pct(detail.ret_6m) }}</span></div>
            <div><span class="gk">近1年</span><span class="gv" :style="{ color: colorOf(detail.ret_1y) }">{{ pct(detail.ret_1y) }}</span></div>
            <div><span class="gk">近3年</span><span class="gv" :style="{ color: colorOf(detail.ret_3y) }">{{ pct(detail.ret_3y) }}</span></div>
          </div>

          <template v-if="signal">
            <div class="r-sec">择时信号</div>
            <div class="r-sig">
              <span class="sg" :style="{ color: colorOf(signal.signal === '买入' ? 1 : signal.signal === '减仓' ? -1 : 0) }">{{ signal.signal }}</span>
              <span class="sl">
                {{ valSigText }} · 趋势{{ signal.layers.trend.label }} · 情绪{{ signal.layers.sentiment.label }}
              </span>
            </div>
          </template>

          <template v-if="bt && bt.available && bt.strategy && bt.benchmark">
            <div class="r-sec">策略回测与一直持有</div>
            <div class="r-grid">
              <div><span class="gk">策略收益</span><span class="gv" :style="{ color: colorOf(bt.strategy.total_return) }">{{ pct(bt.strategy.total_return) }}</span></div>
              <div><span class="gk">持有收益</span><span class="gv" :style="{ color: colorOf(bt.benchmark.total_return) }">{{ pct(bt.benchmark.total_return) }}</span></div>
              <div><span class="gk">超额</span><span class="gv" :style="{ color: colorOf(bt.outperform) }">{{ pct(bt.outperform) }}</span></div>
              <div><span class="gk">胜率</span><span class="gv">{{ bt.win_rate == null ? '--' : bt.win_rate + '%' }}</span></div>
            </div>
          </template>

          <div class="r-verdict">{{ verdict }}</div>

          <div class="r-foot">
            数据来自天天基金 · 生成于 {{ today }}<br />
            本报告为数据整理，仅供个人参考，不构成投资建议。
          </div>
        </div>

        <div class="acts">
          <van-button block type="primary" :loading="busy" @click="exportReport(false)">保存图片</van-button>
          <van-button block plain type="primary" :loading="busy" @click="exportReport(true)">分享</van-button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped src="./report/report.css"></style>
