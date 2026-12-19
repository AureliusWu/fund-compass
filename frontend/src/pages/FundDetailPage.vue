<script setup lang="ts">
import { pct, num, colorOf, signalColor } from '@/utils/format'
import { FREE_TEXT_AI_UNAVAILABLE, PROVIDERS } from '@/utils/ai'
import StarRating from '@/components/StarRating.vue'
import DecisionCard from '@/components/DecisionCard.vue'
import FundDetailV8Panel from '@/components/FundDetailV8Panel.vue'
import Chart from '@/components/Chart.vue'
import DcaCalc from '@/components/DcaCalc.vue'
import Glyph from '@/shell/CompassIcon.vue'
import HistoryFallback from './fund/HistoryFallback.vue'
import { useFundDetail } from './fund/useFundDetail'

const {
  router, watch, watchDisabled, code, detail, score, signal, bt, decision, est, estDone,
  holdings, holdingsDone, loading, refreshing, error, openManager, holdMax, holdingsReportDate, COMP_NAMES,
  interp, aiCfg, aiReady, cfgShow, curDef, saveCfg, similar, simLoading, simError, simDone, loadSimilar,
  loadData, refreshData, btOption, backtestExcess, navOption, valuationDisplay, primaryMove, estimateExpired,
  showModelLine, officialNav, baseDate, toggleWatch,
} = useFundDetail()

function back() {
  if (window.history.state?.back) router.back()
  else void router.replace('/screen')
}
</script>

<template>
  <div class="page fund-page">
    <van-nav-bar :title="detail?.name || '基金详情'" left-arrow @click-left="back">
      <template #right>
        <button type="button" v-if="detail && !error" class="icon-button" aria-label="刷新基金详情" :disabled="loading || refreshing" @click="refreshData"><Glyph name="refresh" :size="17"/></button>
        <button type="button" class="watch-toggle" :disabled="watchDisabled" :aria-label="watch.has(code) ? '移出自选' : '加入自选'" @click="toggleWatch"><van-icon :name="watch.has(code) ? 'star' : 'star-o'" :color="watch.has(code) ? '#C8A75B' : ''" size="20" /></button>
      </template>
    </van-nav-bar>
    <van-pull-refresh v-model="refreshing" @refresh="refreshData">
    <div class="page-body">
      <div v-if="loading" class="detail-skeleton">
        <van-skeleton title avatar :row="3" />
        <van-skeleton title :row="4" />
        <van-skeleton title :row="3" />
      </div>
      <div v-else-if="error" class="detail-error">
        <HistoryFallback :code="code" />
        <div role="alert">{{ error }}</div>
        <button type="button" class="action-btn" @click="loadData(true)">重试</button>
        <button type="button" class="section-link" @click="router.push('/screen')">返回筛选</button>
      </div>
      <template v-else-if="detail">
        <div v-if="detail.stale" class="data-warning">数据源暂不可用，当前展示 {{ detail.updated_at || detail.latest_nav_date }} 的历史缓存；评分与决策已降级。</div>
        <FundDetailV8Panel :code="code" :local-holding-pending="watch.hasLocalChanges()" />

        <div class="legacy-divider" role="separator">
          <span>历史详情与旧版指标</span>
          <em>与 V8 不可变决策快照分开展示</em>
        </div>
        <div class="est card">
          <div class="est-head">
            <span class="est-label">{{ estimateExpired ? '估值数据过期' : (primaryMove?.label === '净' ? '最新净值涨跌' : (est?.label || '盘中估值')) }}</span>
            <span class="est-time">{{ estimateExpired ? `${est?.estTime || est?.valueDate || '时间未知'} · 已过期` : (primaryMove?.date || est?.estTime || (estDone ? '' : '加载中…')) }}</span>
          </div>
          <div class="est-main" v-if="primaryMove && primaryMove.change != null">
            <div class="est-chg" :style="{ color: colorOf(primaryMove.change) }">{{ pct(primaryMove.change) }}</div>
            <div class="est-side">
              <div v-if="primaryMove.label === '净'">最新净值 <b>{{ num(officialNav) }}</b></div>
              <div v-else>估算净值 <b>{{ num(est?.estNav) }}</b></div>
              <div>基准净值 <b>{{ num(primaryMove.baseNav) }}</b><em v-if="baseDate && primaryMove.label === '净'"> @{{ baseDate }}</em></div>
            </div>
          </div>
          <div class="est-empty" v-if="primaryMove?.sourceNote">{{ primaryMove.sourceNote }}</div>
          <div class="est-empty" v-if="showModelLine">
            下一净值模型：{{ pct(est!.estChange) }}，估算净值 {{ num(est!.estNav) }}。{{ est!.sourceNote }}
          </div>
          <div class="reliability" v-if="est?.kind === 'overseas_model'">
            <span>{{ est.modelVersion || '持仓穿透模型' }}</span>
            <span>覆盖 {{ num(est.modelWeight, 1) }}%</span>
            <span>{{ est.confidence || '样本积累中' }}</span>
            <span v-if="est.errorBand != null">历史约 ±{{ num(est.errorBand, 2) }}%</span>
          </div>
          <div class="est-empty" v-if="!primaryMove && estDone">
            {{ estimateExpired ? '估值数据已过期，以最新正式净值为准。' : '暂无估值，以最新净值为准。' }}
          </div>
          <van-loading v-if="!estDone" size="18" style="padding:6px 0" />
        </div>

        <van-cell-group inset>
          <van-cell title="代码" :value="detail.code" />
          <van-cell title="类型" :value="detail.type || '--'" />
          <van-cell title="最新净值"
            :value="num(detail.latest_nav) + (detail.latest_nav_date ? ' @' + detail.latest_nav_date : '')" />
          <van-cell title="规模" :value="detail.scale != null ? detail.scale + ' 亿' : '--'" />
          <van-cell title="经理">
            <template #value>
              <button v-if="detail.manager" type="button" class="manager-link" @click="openManager">
                {{ detail.manager + (detail.manager_worktime ? ' · ' + detail.manager_worktime : '') }}
              </button>
              <span v-else>--</span>
            </template>
          </van-cell>
        </van-cell-group>

        <div class="sec">收益</div>
        <div class="grid4">
          <div><div class="k">近1月</div><div class="v" :style="{ color: colorOf(detail.ret_1m) }">{{ pct(detail.ret_1m) }}</div></div>
          <div><div class="k">近6月</div><div class="v" :style="{ color: colorOf(detail.ret_6m) }">{{ pct(detail.ret_6m) }}</div></div>
          <div><div class="k">近1年</div><div class="v" :style="{ color: colorOf(detail.ret_1y) }">{{ pct(detail.ret_1y) }}</div></div>
          <div><div class="k">近3年</div><div class="v" :style="{ color: colorOf(detail.ret_3y) }">{{ pct(detail.ret_3y) }}</div></div>
        </div>

        <div class="sec">净值走势</div>
        <div class="card">
          <Chart v-if="detail.nav_history?.length" :option="navOption" label="基金净值走势" height="256px" />
          <span class="note" v-else>暂无可展示的净值记录</span>
        </div>

        <van-button class="report-btn" aria-label="生成体检报告" block plain icon="description" size="small"
          @click="router.push('/report/' + code)">生成体检报告</van-button>

        <div class="sec">旧版决策建议</div>
        <div v-if="decision" class="data-warning">以下为公开基金信息形成的旧版参考，不使用本机持仓、成本或目标权重，也不代表新输入已确认或已保存为 V8 决策。</div>
        <DecisionCard v-if="decision" :decision="decision" />

        <div class="sec">旧版智能解读</div>
        <div class="card interp" v-if="interp">
          <div class="verdict" :class="interp.tone">{{ interp.verdict }}</div>
          <div class="isec" v-for="(x, i) in interp.sections" :key="i">
            <span class="ih">{{ x.h }}</span><span class="it">{{ x.t }}</span>
          </div>
          <div class="ai-hint" role="status">{{ FREE_TEXT_AI_UNAVAILABLE }}</div>
          <div class="ai-bar">
            <van-button size="mini" plain type="primary" disabled>AI 自由文本解读已暂停</van-button>
            <van-button size="mini" plain @click="cfgShow = true">配置 AI</van-button>
            <span v-if="aiReady" class="ai-prov">{{ curDef.label }}</span>
          </div>
          <div class="ai-hint">上为规则解读，免费离线。已有 AI 配置与解读缓存保留，暂停期间不展示旧 AI 解读或调用模型。</div>
          <div class="disc">以上为数据解读，仅供个人参考，不构成投资建议。</div>
        </div>

        <div class="sec">十大重仓股</div>
        <div class="card" v-if="holdings.length">
          <div class="hd" v-for="(s, i) in holdings" :key="s.code + i">
            <span class="hd-rk">{{ i + 1 }}</span>
            <span class="hd-nm">{{ s.name }}<em>{{ s.code }}</em></span>
            <span class="hd-bar"><i :style="{ width: (s.ratio / holdMax * 100) + '%' }"></i></span>
            <span class="hd-rt">{{ s.ratio.toFixed(2) }}%</span>
            <span class="hd-ch" :style="{ color: colorOf(s.change) }">{{ s.change != null ? pct(s.change) : '--' }}</span>
          </div>
          <div class="hd-note">条形为占净值比例，右侧为个股当日涨跌。重仓股季度披露<span v-if="holdingsReportDate">（披露日 {{ holdingsReportDate }}）</span>，数据来源天天基金。</div>
        </div>
        <div class="card" v-else-if="holdingsDone"><van-empty description="暂无重仓股（QDII/债基/货基常无）" image-size="60" /></div>
        <van-loading v-else size="18" style="display:block;text-align:center;padding:14px" />

        <div class="sec">定投测算</div>
        <div class="card">
          <DcaCalc :nav-history="detail.nav_history" :latest-nav="detail.latest_nav" />
        </div>

        <template v-if="score">
          <div class="sec">综合评分</div>
          <div class="card">
            <div class="scorehead">
              <div class="bigscore">{{ score.score ?? '--' }}</div>
              <div>
                <StarRating :star="score.star" />
                <div class="rank" v-if="score.rank_in_type">同类 {{ score.rank_in_type }}/{{ score.rank_total }}</div>
              </div>
            </div>
            <div class="score-trace">数据覆盖 {{ Math.round(score.coverage * 100) }}% · {{ score.score_version }}</div>
            <div class="comp" v-for="(c, k) in score.components" :key="k">
              <span class="cn">{{ COMP_NAMES[k] }} <em>{{ Math.round(c.effective_weight * 100) }}%</em></span>
              <van-progress v-if="c.score != null" :percentage="Math.round(c.score)" :show-pivot="false"
                color="#4C7E67" track-color="var(--border)" style="flex:1;margin:0 10px" />
              <span v-else class="score-missing">数据不足</span>
              <span class="cv">{{ c.score ?? '--' }}</span>
            </div>
          </div>
        </template>

        <div class="sec">同类基金</div>
        <div class="card">
          <p v-if="simError" class="tip" role="alert">排行加载失败，请重试。</p>
          <van-button v-if="!simDone" size="small" block plain icon="bar-chart-o" :loading="simLoading"
            @click="loadSimilar">{{ detail.ret_1y == null ? '查看同类基金' : '查看同类近1年收益更高的基金' }}</van-button>
          <template v-else-if="similar.length">
            <button type="button" class="sim" v-for="f in similar" :key="f.c" @click="router.push('/fund/' + f.c)">
              <span class="sim-nm">{{ f.n }}<em>{{ f.c }}</em></span>
              <span class="sim-r" :style="{ color: colorOf(f.r1y) }">{{ pct(f.r1y) }}</span>
              <span class="sim-fee">费 {{ f.fee != null ? f.fee + '%' : '--' }}</span>
            </button>
            <div class="sim-note">{{ detail.ret_1y == null ? '缺少本基金近1年收益，仅展示同类基金。' : '同类型中近1年收益高于本基金的记录，来自选基排行。' }}</div>
          </template>
          <van-empty v-else description="暂无符合条件的同类数据" image-size="50" />
        </div>

        <template v-if="bt">
          <div class="sec">策略回测</div>
          <div class="card" v-if="bt.available && bt.strategy && bt.benchmark">
            <div class="bt-row">
              <div><div class="k">择时策略</div><div class="v strategy-value">{{ pct(bt.strategy.total_return) }}</div><div class="kk">回撤 {{ bt.strategy.max_drawdown }}%</div></div>
              <div><div class="k">一直持有</div><div class="v benchmark-value">{{ pct(bt.benchmark.total_return) }}</div><div class="kk">回撤 {{ bt.benchmark.max_drawdown }}%</div></div>
               <div><div class="k">超额/胜率</div><div class="v" :style="{ color: colorOf(bt.outperform) }">{{ pct(bt.outperform) }}</div><div class="kk">胜率 {{ bt.win_rate == null ? '--' : bt.win_rate + '%' }}</div></div>
            </div>
            <Chart v-if="bt.strategy.curve?.length" :option="btOption" label="策略与持有净值走势" height="200px" />
            <div class="bt-note">{{ bt.start }} ~ {{ bt.end }} · 月度调仓 {{ bt.rebalances }} 次。{{ bt.assumptions ? '已按回测假设计入交易费用与滑点。' : '费用假设未知。' }}历史表现仅供参考。</div>
          </div>
          <div class="card" v-else><van-empty :description="bt.reason || '无法回测'" image-size="60" /></div>
        </template>

        <template v-if="signal">
          <div class="sec">当前信号</div>
          <div class="card">
            <div class="sighead">
              <span class="stamp sig-stamp"
                :class="signal.signal === '买入' ? 'stamp-buy' : signal.signal === '减仓' ? 'stamp-sell' : 'stamp-hold'"
                :style="{ color: signalColor(signal.signal) }">{{ signal.signal }}</span>
              <span class="advice">{{ signal.advice }}</span>
            </div>
            <van-cell-group>
              <van-cell title="估值" :value="valuationDisplay"
                :label="signal.layers.valuation.source === 'index_pe_pb' && signal.layers.valuation.pb != null && signal.layers.valuation.pb_pct != null ? '基于 ' + signal.layers.valuation.index_name + ' · PB ' + signal.layers.valuation.pb + '（分位 ' + signal.layers.valuation.pb_pct + '%）' : ''" />
              <van-cell title="趋势" :value="signal.layers.trend.label" />
              <van-cell title="情绪"
                :value="signal.layers.sentiment.label + (signal.layers.sentiment.rsi != null ? ' · RSI ' + signal.layers.sentiment.rsi : '')" />
            </van-cell-group>
            <div class="sig-disc">
              {{ signal.disclaimer || '择时信号仅为风险 / 时机参考，非买卖指令。' }}
              <template v-if="bt && bt.available && bt.strategy && bt.benchmark">
                本基金回测：择时 {{ pct(bt.strategy.total_return) }} vs 一直持有 {{ pct(bt.benchmark.total_return) }}
                <em v-if="backtestExcess == null">（超额数据不足，暂不比较）</em>
                <em v-else-if="backtestExcess === 0">（本次历史回测收益持平）</em>
                <em v-else :style="{ color: colorOf(backtestExcess) }">（本次历史区间{{ backtestExcess > 0 ? '择时跑赢' : '择时跑输' }} {{ Math.abs(backtestExcess).toFixed(2) }}%）</em>。
                历史回测不代表未来表现，勿据此直接作买卖决策。
              </template>
            </div>
          </div>
        </template>
      </template>
    </div>
    </van-pull-refresh>

    <van-dialog v-model:show="cfgShow" title="AI 配置" show-cancel-button @confirm="saveCfg">
      <div style="padding:10px 14px">
        <div class="prov-chips">
          <button type="button" :aria-pressed="aiCfg.provider === p.id" v-for="p in PROVIDERS" :key="p.id" :class="['pchip', { on: aiCfg.provider === p.id }]"
            @click="aiCfg.provider = p.id">{{ p.label }}</button>
        </div>
        <van-field v-model="aiCfg.apiKey" type="password" label="Key" :placeholder="curDef.keyHint" />
        <van-field v-model="aiCfg.baseUrl" label="Base URL" :placeholder="curDef.baseUrl || '必填'" />
        <van-field v-model="aiCfg.model" label="模型" :placeholder="curDef.model || '必填'" />
        <div class="kd-hint">Key 仅存本机浏览器，浏览器直连该服务商按量计费。Base URL / 模型留空用默认值。<a v-if="curDef.getKeyUrl" :href="curDef.getKeyUrl" target="_blank" rel="noopener">获取 {{ curDef.label }} Key</a></div>
      </div>
    </van-dialog>
  </div>
</template>

<style scoped src="./fund/detail.css"></style>
