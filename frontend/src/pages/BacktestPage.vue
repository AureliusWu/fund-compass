<script setup lang="ts">
import Chart from '@/components/Chart.vue'
import EmptyPanel from '@/components/EmptyPanel.vue'
import Glyph from '@/shell/CompassIcon.vue'
import { colorOf, num, pct as fp } from '@/utils/format'
import { useBacktest } from './backtest/useBacktest'

const {
  picked, bt, loading, err, valid, calibration, calibrationLoading, calibrationFailed, detailFailed,
  dcaAmount, dca, localListLoading, localListUnavailable, fundOpts, run, ann, sm, strategy,
  comparisonOption, heatOption, rollingOption, sweep,
} = useBacktest()
</script>

<template>
  <div class="page">
    <div class="page-body">
      <section class="card query">
        <header><h2>策略回测</h2>
          <button class="section-link" type="button" @click="$router.push('/outcomes')">实盘验证 <Glyph name="chevron" :size="15"/></button>
        </header>
        <div class="form-line">
          <van-field v-model="picked" aria-label="基金代码" placeholder="输入 6 位基金代码" inputmode="numeric" clearable
            @keydown.enter.prevent="run" />
          <van-button type="primary" :loading="loading" @click="run" :disabled="!picked.trim()">开始回测</van-button>
        </div>
        <p v-if="picked.trim() && !valid" class="local-list-state">基金代码应为 6 位数字</p>
        <p v-if="localListLoading" class="local-list-state" role="status">正在核对本机基金列表；公开回测仍可按代码查询。</p>
        <p v-else-if="localListUnavailable" class="local-list-state local-list-error" role="alert">本机基金列表无法安全读取，不代表没有记录。未回退旧存储；请到自选页检查本机工作区，或手工输入代码进行公开回测。</p>
        <div class="chip-row" v-if="fundOpts.length">
          <button type="button" class="chip" v-for="f in fundOpts.slice(0, 12)" :key="f.code"
            :aria-pressed="picked === f.code" :class="{ on: picked === f.code }" @click="picked = f.code; run()">
            {{ f.name }}
          </button>
        </div>
      </section>
      <div class="failure" v-if="err" role="alert">{{ err }}</div>
      <p v-if="loading" class="note" role="status">正在读取 {{ picked.trim() }} 的回测结果…</p>
      <EmptyPanel v-else-if="!err && !bt" title="选择基金，查看历史表现" icon="history"
        message="用同一段历史数据比较择时策略、买入持有和按月等额定投。历史表现仅供参考。">
        <button type="button" class="section-link" @click="$router.push('/screen')">从排行查找代码 <Glyph name="arrow" :size="16" /></button>
      </EmptyPanel>

      <template v-if="bt && sm">
        <!-- 摘要卡片 -->
        <div class="sec">回测摘要 · {{ bt.name }} {{ bt.code }}</div>
        <p class="range" v-if="strategy.length">{{ strategy[0].date }} 至 {{ strategy[strategy.length - 1].date }} · 胜率按策略累计净值不低于基准的观测点占比计算</p>
        <div class="summary-cards">
          <div class="sc">
            <div class="sc-label">策略收益</div>
            <div class="sc-val" :style="{ color: colorOf(sm.strategyRet) }">{{ fp(sm.strategyRet) }}</div>
          </div>
          <div class="sc">
            <div class="sc-label">超额收益</div>
            <div class="sc-val" :style="{ color: colorOf(sm.excess) }">{{ fp(sm.excess) }}</div>
          </div>
          <div class="sc">
            <div class="sc-label">年化收益</div>
            <div class="sc-val" :style="{ color: colorOf(sm.annualRet) }">{{ sm.annualRet != null ? fp(sm.annualRet) : '--' }}</div>
          </div>
          <div class="sc">
            <div class="sc-label">最大回撤</div>
            <div class="sc-val" style="color:var(--success)">{{ sm.strategyDD != null ? sm.strategyDD.toFixed(2) + '%' : '--' }}</div>
          </div>
          <div class="sc">
            <div class="sc-label">夏普比率</div>
            <div class="sc-val">{{ sm.sharpe != null ? sm.sharpe.toFixed(2) : '--' }}</div>
          </div>
          <div class="sc">
            <div class="sc-label">胜率</div>
            <div class="sc-val">{{ sm.winRate != null ? sm.winRate.toFixed(1) + '%' : '--' }}</div>
          </div>
        </div>

        <div class="card friction" v-if="bt.assumptions">
          <div class="friction-head">
            <span>真实摩擦口径</span>
            <em>{{ !bt.stress ? '暂无压力测试' : bt.stress.stable === true ? '高成本压力稳定' : '高成本压力未通过' }}</em>
          </div>
          <div class="friction-grid">
            <span>无摩擦 {{ fp(bt.strategy_gross?.total_return) }}</span>
            <span>摩擦损耗 {{ bt.friction_cost == null ? '--' : fp(-bt.friction_cost) }}</span>
            <span>高成本下降 {{ bt.stress?.return_drop == null ? '--' : fp(-bt.stress.return_drop) }}</span>
          </div>
          <div class="note">
            申购 {{ (bt.assumptions.buy_fee * 100).toFixed(2) }}% ·
            赎回 {{ (bt.assumptions.sell_fee * 100).toFixed(2) }}% ·
            滑点 {{ (bt.assumptions.slippage * 100).toFixed(2) }}% ·
            现金年化 {{ (bt.assumptions.annual_cash_yield * 100).toFixed(1) }}% ·
            最短持有 {{ bt.assumptions.min_hold_months }} 月
          </div>
        </div>

        <div class="sec">算法自校准</div>
        <p v-if="calibrationLoading" class="note">正在核对校准结果…</p>
        <p v-else-if="calibrationFailed || !calibration" class="note">本次未取得校准结果</p>
        <div class="card calibration" v-if="calibration">
          <div class="cal-head">
            <span>{{ calibration.available ? (calibration.accepted ? '候选通过' : '保留当前参数') : '样本不足' }}</span>
            <em :class="{ pass: calibration.accepted }">{{ calibration.accepted ? '已通过留出验证' : '未晋级' }}</em>
          </div>
          <div class="cal-grid" v-if="calibration.validation">
            <div>
              <span>当前参数超额</span>
              <b :style="{ color: colorOf(calibration.validation.baseline.outperform) }">{{ fp(calibration.validation.baseline.outperform) }}</b>
            </div>
            <div>
              <span>候选参数超额</span>
              <b :style="{ color: colorOf(calibration.validation.candidate.outperform) }">{{ fp(calibration.validation.candidate.outperform) }}</b>
            </div>
            <div>
              <span>验证区间</span>
              <b>{{ calibration.validation_points }} 点</b>
            </div>
          </div>
          <div class="cal-reason">{{ calibration.reason }}</div>
          <div class="note">训练段选择参数，最后 30% 历史仅用于验证；单基金通过后仍需跨基金门槛才能进入线上版本。</div>
        </div>

        <!-- 回测对比图 -->
        <div class="sec">策略对比</div>
        <div class="card" v-if="comparisonOption">
          <div class="row mb">
            <span>每月定投金额（元）</span>
            <van-stepper v-model="dcaAmount" :step="500" :min="100" :max="50000" />
          </div>
          <Chart :option="comparisonOption" label="策略、持有与定投收益曲线" height="260px" />
          <p v-if="dca" class="note">共 {{ dca.periods }} 期 · 累计投入 {{ num(dca.invested,2) }} 元 · 期末市值 {{ num(dca.value,2) }} 元</p>
          <p class="note">曲线起点为 100。定投按买入持有基准每月首个观测点等额投入，以当期市值除以累计投入计算，不含额外定投费用。</p>
        </div>

        <p class="note" v-else>缺少日期一致的有效净值，暂不绘制对比曲线。</p>

        <!-- 年度收益 -->
        <div class="sec" v-if="heatOption">分年收益</div>
        <div class="card" v-if="heatOption">
          <Chart :option="heatOption" label="分年收益柱状图" height="200px" />
          <p class="note">按年内各观测区间计算，首尾年份可能只有部分月份。基准缺失时不计算超额。</p>
          <table class="ann-tbl" v-if="ann.length">
            <thead><tr><th>年</th><th>策略</th><th>基准</th><th>超额</th></tr></thead>
            <tbody>
              <tr v-for="a in ann" :key="a.year">
                <td>{{ a.year }}</td>
                <td :style="{ color: colorOf(a.strategy) }">{{ fp(a.strategy) }}</td>
                <td :style="{ color: colorOf(a.benchmark) }">{{ fp(a.benchmark) }}</td>
                <td :style="{ color: colorOf(a.excess) }">{{ fp(a.excess) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- 滚动指标 -->
        <div class="sec" v-if="rollingOption">滚动指标（12个月）</div>
        <div class="card" v-if="rollingOption">
          <Chart :option="rollingOption" label="滚动年化与夏普比率" height="220px" />
        </div>

        <!-- MA 参数扫描 -->
        <div class="sec" v-if="sweep.length || detailFailed">MA 周期参数扫描</div>
        <p v-if="detailFailed" class="note">未取得日净值，暂时无法扫描参数。</p>
        <div class="card" v-if="sweep.length">
          <table class="ann-tbl">
            <thead><tr><th>MA 周期</th><th>总收益</th><th>夏普</th><th>最大回撤</th></tr></thead>
            <tbody>
              <tr v-for="s in sweep" :key="s.period">
                <td>{{ s.period }} 日</td>
                <td :style="{ color: colorOf(s.ret) }">{{ fp(s.ret) }}</td>
                <td>{{ num(s.sharpe, 2) }}</td>
                <td style="color:var(--success)">{{ s.drawdown.toFixed(2) }}%</td>
              </tr>
            </tbody>
          </table>
          <div class="note">基于净值序列模拟 MA 交叉择时，未计摩擦成本；仅供参考。</div>
        </div>

        <!-- 最佳/最差年份 -->
        <div class="sec" v-if="sm.bestYear && sm.worstYear">区间内分年表现</div>
        <div class="card" v-if="sm.bestYear && sm.worstYear">
          <van-cell title="最佳年份" :value="sm.bestYear.year + ' · ' + fp(sm.bestYear.strategy)" value-class="red" />
          <van-cell title="最差年份" :value="sm.worstYear.year + ' · ' + fp(sm.worstYear.strategy)" value-class="green" />
        </div>
      </template>

    </div>
  </div>
</template>

<style scoped src="./backtest/backtest.css"></style>
