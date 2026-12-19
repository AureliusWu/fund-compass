<script setup lang="ts">
import { ref, defineAsyncComponent } from 'vue'
import { useRouter } from 'vue-router'
import { showToast } from 'vant'
import Chart from '@/components/Chart.vue'
import EmptyPanel from '@/components/EmptyPanel.vue'
import Glyph from '@/shell/CompassIcon.vue'
import { pct, num, colorOf } from '@/utils/format'
import { exportHoldingsCSV, exportPeriodAttributionCSV } from '@/utils/export'
import { MANUAL_ASSET_CLASSES } from '@/utils/manualAssets'
import { CLASS_COLORS } from '@/utils/assetclass'
import { useAssetLedger } from './assets/useAssetLedger'

const router = useRouter()
const OwnerPortfolioMigrationPanel = defineAsyncComponent(() => import('@/components/OwnerPortfolioMigrationPanel.vue'))
const OwnerFullSyncPanel = defineAsyncComponent(() => import('@/components/OwnerFullSyncPanel.vue'))
const fullSyncPanelOpen = ref(false)

const {
  watch, localReadError, localAuthorityReady, localAuthorityKnown, isLegacy, isPortfolio, manualAssets,
  portfolioCostUnknown, canEditManual, manualShow, manualName, manualClass, manualValue, manualNote,
  manualSyncing, manualStorageStatus, manualStorageKnown, manualSaving, legacySyncEnabled, manualStatus,
  openManual, saveManual, delManual, uploadManual, downloadManual, dim, holdingInput, holdings, valuation,
  costs, portfolioReady, unpricedNames, missingCostNames, todayCoverage, total, attr, attrDim,
  assetClass, classPieOption, classBars, byAccount, pieOption, rateOf, shareText, diagLoading, styleBox,
  stressRes, stressNote, rebalance, corrMatrix, diagErr, rankedCorrPairs, unknownCorrCount, highCorrExists,
  runDiagnostics, loading, snapshotSaving, refresh, portfolioHistory, emptyPortfolio, snaps, historyPage,
  expandedHistory, historyPageCount, historyRows, toggleHistory, snapChart, periodAttr, observationReady,
  doSnap, exportHistory,
} = useAssetLedger()

const signedNum = (value: number | null, digits = 2) => value == null ? '--' : `${value >= 0 ? '+' : ''}${num(value, digits)}`

function openPortfolioLab() {
  if (!portfolioReady.value) return
  router.push('/portfolio-lab')
}

</script>

<template>
  <div class="page assets-page">
    <header class="asset-top">
      <h2>资产总览</h2>
      <button type="button" class="section-link" :disabled="!portfolioReady || emptyPortfolio || loading"
        :title="portfolioReady && !emptyPortfolio ? '打开组合实验室' : '完成资产录入和净值核对后开启'"
        @click="openPortfolioLab"><Glyph name="lab" :size="17"/> 组合实验室 <Glyph name="chevron" :size="15" /></button>
    </header>
    <div class="page-body">
      <OwnerPortfolioMigrationPanel v-if="watch.authorityState !== 'legacy' && localAuthorityKnown || watch.authorityState === 'blocked'" />
      <template v-if="['v5', 'v6'].includes(watch.localSyncFormat ?? '') || watch.authorityState === 'blocked'">
        <van-button size="small" plain data-action="open-full-sync" @click="fullSyncPanelOpen = !fullSyncPanelOpen">{{ fullSyncPanelOpen ? '关闭共同基线协调' : '完整基金与手工资产协调' }}</van-button>
        <OwnerFullSyncPanel v-if="fullSyncPanelOpen" />
      </template>
      <div v-if="isLegacy && (manualStorageStatus === 'invalid' || manualStorageStatus === 'storage-error')" class="coverage-warning" role="alert">手工资产本地读取或保存失败；原始存储未被清空，也未同步。请先保留备份并修复本地记录。</div>
      <section class="card manual-card">
        <div class="manual-head">
          <span>{{ isPortfolio && watch.localSyncFormat === 'v6' ? '手工资产 · 共同工作区副本' : '手工资产 · 本机输入' }}</span>
          <div class="manual-actions">
            <van-button v-if="isLegacy" size="small" plain icon="down" :disabled="!watch.hasToken || !legacySyncEnabled" :loading="manualSyncing" @click="downloadManual" aria-label="下载合并">下载合并</van-button>
            <van-button v-if="isLegacy" size="small" plain icon="upgrade" :disabled="!watch.hasToken || !legacySyncEnabled" :loading="manualSyncing" @click="uploadManual" aria-label="上传">上传</van-button>
            <van-button size="small" type="primary" icon="plus" :disabled="!canEditManual || manualSaving" @click="openManual()" aria-label="新增">新增</van-button>
          </div>
        </div>
        <div class="class-ref" role="status">{{ isPortfolio && watch.localSyncFormat === 'v6' ? '完整共同工作区副本；保存仅改本机，上传和 ACK 需单独确认' : manualStatus }}。<template v-if="isLegacy">旧版云同步需在自选页单独明确开启，保存 Token 不代表同意上传。</template><template v-else-if="isPortfolio && watch.localSyncFormat === 'v6'">基金与手工资产可在完整同步面板显式核对；余额观察只留本机，不写旧存储或 Gist，不授予分析资格。</template><template v-else-if="isPortfolio">手工资产与余额观察只写共同工作区；当前尚未接入云确认，不写旧存储或 Gist。</template><template v-else>资产来源尚未核定，不把独立旧存储的未知金额按 0 展示。</template></div>
        <div class="manual-row" v-for="a in manualAssets" :key="a.id">
          <span class="manual-name">{{ a.name }}<em>{{ a.cls }}</em></span>
          <span class="manual-value">{{ num(a.value, 2) }}</span>
          <button type="button" class="manual-icon-button" :disabled="!canEditManual || manualSaving" :aria-label="`编辑 ${a.name}`" @click="openManual(a)"><van-icon name="edit" color="var(--teal)" size="18" /></button>
          <button type="button" class="manual-icon-button" :disabled="!canEditManual || manualSaving" :aria-label="`移出 ${a.name}`" @click="delManual(a.id)"><van-icon name="cross" color="var(--text-muted)" size="18" /></button>
        </div>
        <div class="class-ref" v-if="!manualAssets.length && canEditManual">可把现金、股票、黄金等非基金资产手工纳入总览；金额 0 是有效输入。</div>
        <div v-if="watch.hasPendingLocalWorkspaceEdit" class="coverage-warning" role="alert"><p>本机写入结果未知，原请求标识保留。请只手动核对原回执，不要重复保存或追加观察。</p><button type="button" data-action="reconcile-portfolio-local" @click="watch.reconcileLocalWorkspaceEdit().catch(() => showToast('原本机请求仍未核定；原标识保留，未重新发送'))">核对原本机写入</button></div>
      </section>
      <van-loading v-if="loading" style="text-align:center;padding:40px" />
      <section v-else-if="localReadError || !localAuthorityReady" class="coverage-warning" role="alert"><p>本机持仓权威无法安全读取，资产总览已暂停；未知记录不会按 0 或空组合处理。请到自选页核对本机工作区，未回退旧存储。</p><p v-if="holdings.length">保留 {{ holdings.length }} 条先前已知账户持仓，未当作本次完整组合展示。</p><p v-if="snaps.length">已保留 {{ snaps.length }} 个历史快照；本次没有生成新的组合快照。</p><button type="button" class="section-link" @click="refresh">重新读取本机记录</button></section>
      <EmptyPanel v-else-if="emptyPortfolio" icon="assets" title="还没有持仓"
        message="在自选基金中录入账户、持有份额和单位成本，即可查看资产分布与收益。">
        <button type="button" class="action-btn" @click="router.push('/watch')">管理自选持仓 <Glyph name="arrow" :size="17"/></button>
      </EmptyPanel>
      <template v-else>
        <!-- 总资产 -->
        <div class="hero card">
          <div class="hero-inner">
            <div class="k">{{ !manualStorageKnown ? '总资产（本地手工资产未知）' : total.value == null ? '总资产（数据未完整或金额超限）' : '总资产（估算市值）' }}</div>
            <div class="big">{{ num(total.value, 2) }}</div>
            <div class="priced-subtotal" v-if="total.value == null">
              已定价小计 {{ num(total.pricedValue, 2) }}，不代表组合总资产
            </div>
            <div class="hero-row">
              <div>
                <span class="kk">累计收益<span v-if="!costs.complete || portfolioCostUnknown">（成本未完整）</span></span>
                <span class="vv" :style="{ color: colorOf(total.profit) }">
                  {{ signedNum(total.profit) }}
                  <em :style="{ color: colorOf(total.rate) }">{{ pct(total.rate) }}</em>
                </span>
              </div>
              <div style="text-align:right">
                <span class="kk">今日估算<span v-if="!todayCoverage.complete">（{{ todayCoverage.covered }}/{{ todayCoverage.total }}）</span></span>
                <span class="vv" :style="{ color: colorOf(total.today) }">
                  {{ signedNum(total.today) }}
                </span>
                <span class="coverage-mini" v-if="!todayCoverage.complete">数据未完整</span>
              </div>
            </div>
          </div>
          <!-- 金脊远山 -->
          <svg class="hero-ridge" viewBox="0 0 400 28" preserveAspectRatio="none">
            <path d="M0 28 L0 14 Q60 6 120 14 Q180 22 240 8 Q300 -4 360 14 Q380 18 400 10 L400 28Z" fill="#C8A75B" opacity="0.08" />
            <path d="M0 16 Q60 8 120 16 Q180 24 240 10 Q300 -2 360 16 Q380 20 400 12" fill="none" stroke="#C8A75B" stroke-opacity="0.12" stroke-width="1.5" />
          </svg>
        </div>

        <div class="valuation-warning" role="alert" v-if="!portfolioReady">
          <span v-if="!holdingInput.complete">存在份额未知、输入无效或账户重复的持仓，不能把筛选后的记录当成完整组合。请在自选页核对本机输入。</span>
          <b v-if="!valuation.complete">净值覆盖 {{ valuation.pricedCount }}/{{ valuation.totalCount }} 笔持仓</b>
          <span v-if="!valuation.complete">未定价：{{ unpricedNames.join('、') }}。缺失净值不会当成 0。</span>
          <b v-if="!costs.complete">成本覆盖 {{ costs.knownCount }}/{{ costs.totalCount }} 笔持仓</b>
          <span v-if="!costs.complete">成本缺失：{{ missingCostNames.join('、') }}。缺失成本不会当成 0。</span>
          <span v-if="!manualStorageKnown">手工资产存储未知，不能把未读出的金额按 0 纳入完整组合。</span>
          <span v-if="isPortfolio && manualAssets.length">手工资产只提供当前余额，未提供成本；不把余额冒充成本或制造零收益。余额完整时仍可显式记录观察。</span>
          <span v-if="isPortfolio && portfolioCostUnknown && !manualAssets.length">零份持仓身份仍保留；缺失单位成本保持未知，不借其他账户补齐成本。余额完整时仍可显式记录观察。</span>
          <span v-if="total.pricedValue == null || total.knownCost == null">金额合计超出可安全计算范围，已隐藏精确组合结果。</span>
          <span>已暂停累计盈亏、快照、组合诊断和组合实验。</span>
        </div>

        <!-- V3-10 组合历史曲线 -->
        <div class="card">
          <div class="dim-head">
            <span class="sec-t">组合历史</span>
            <div class="snap-actions">
              <van-button size="small" plain icon="down" :disabled="isPortfolio ? !portfolioHistory.length : !isLegacy || !snaps.length" @click="exportHistory" aria-label="导出">导出</van-button>
              <van-button size="small" plain icon="photograph" :disabled="snapshotSaving || (isPortfolio ? !observationReady : !isLegacy || !portfolioReady)" :loading="snapshotSaving" @click="doSnap">{{ isPortfolio ? '记录余额观察' : '拍快照' }}</van-button>
            </div>
          </div>
          <template v-if="snapChart">
            <Chart :option="snapChart" label="资产历史趋势" height="220px" />
            <div v-if="!isPortfolio" class="snap-hint">共 {{ snaps.length }} 个快照 · {{ snaps[0].date.slice(0,10) }} ~ {{ snaps[snaps.length-1].date.slice(0,10) }}。{{ portfolioReady ? '每天打开资产页会自动记录一次，手动快照会覆盖当天数值。' : '本次因净值或成本未完整，未自动写入快照。' }}</div>
          </template>
          <van-empty v-else :description="isPortfolio ? '至少两条余额记录后显示曲线；打开页面不会自动新增或覆盖记录。' : portfolioReady ? '快照已开始记录，累计两天后显示组合曲线。' : '净值或成本未完整，本次不会写入自动快照。'" image-size="60" />
          <template v-if="isPortfolio">
            <p class="snap-hint">共 {{ portfolioHistory.length }} 条，曲线按原始追加顺序，清单倒序展示。新记录采用上海日期、保留精确观察时间；旧 UTC 日期与不透明持仓标识原样归档，不推断为新身份。旧成本保留原口径，可能是手工资产余额代理，不代表真实购入成本。余额变化不等于现金流调整收益，缺成本显示 --，不会补零或连接断点。</p>
            <div class="history-ledger" v-if="portfolioHistory.length" aria-label="余额观察与旧历史">
              <details v-for="row in historyRows" :key="row.id" @toggle="toggleHistory(row.id, $event)">
                <summary>{{ row.date }} · {{ row.kind === 'legacy' ? 'UTC 旧档' : '上海余额观察' }} · 余额 {{ num(row.value, 2) }} · 成本 {{ num(row.cost, 2) }}</summary>
                <template v-if="expandedHistory.has(row.id)">
                  <p>{{ row.observed_at ?? '旧档没有观察时刻，保持未知' }} · {{ row.id }}</p>
                  <ul><li v-for="(part, index) in row.holdings" :key="index">{{ part.name }} · {{ 'key' in part ? part.key : part.id }} · {{ 'kind' in part ? part.kind === 'manual' ? '手工资产' : '基金账户' : '旧不透明标识' }} · 余额 {{ num(part.value, 2) }} · 成本 {{ num(part.cost, 2) }}</li></ul>
                  <p v-if="row.holdings === null">旧档未提供持仓明细。</p>
                </template>
              </details>
              <div class="history-paging"><button type="button" :disabled="historyPage === 0" @click="historyPage--">上一页</button><span>{{ historyPage + 1 }} / {{ historyPageCount }}</span><button type="button" :disabled="historyPage + 1 >= historyPageCount" @click="historyPage++">下一页</button></div>
            </div>
          </template>
        </div>

        <div class="act-row">
          <van-button class="lt-btn" plain icon="cluster-o" size="small"
            @click="router.push('/lookthrough')" aria-label="持仓穿透">持仓穿透</van-button>
          <van-button class="lt-btn" plain icon="down" size="small"
            @click="exportHoldingsCSV(holdings)" aria-label="导出 CSV">导出 CSV</van-button>
        </div>

        <!-- Only priced fund holdings participate in the account/type chart. -->
        <div v-if="holdings.length" class="card">
          <div class="dim-head">
            <span class="sec-t">基金持仓分布</span>
            <div class="pill-tabs">
              <button type="button" :aria-pressed="dim === 'account'" @click="dim = 'account'">按账户</button>
              <button type="button" :aria-pressed="dim === 'type'" @click="dim = 'type'">按类型</button>
            </div>
          </div>
          <Chart v-if="valuation.complete && total.value != null" :option="pieOption" label="基金持仓分布" height="200px" />
          <div v-else class="coverage-placeholder">净值覆盖完整后才计算账户和类型权重。</div>
        </div>

        <!-- V3-13 大类资产 -->
        <template v-if="assetClass.classes.length">
          <div class="sec">大类资产</div>
          <div class="card">
            <div class="dim-head"><span class="sec-t">资产类别</span></div>
            <Chart :option="classPieOption" label="资产类别分布" height="200px" />
            <div class="class-bars">
              <div class="class-bar" v-for="b in classBars" :key="b.cls">
                <span class="cb-lbl">{{ b.cls }}</span>
                <van-progress :percentage="Math.min(b.actual, 100)" :show-pivot="false"
                  :color="CLASS_COLORS[b.cls]" track-color="var(--border)" style="flex:1;margin:0 8px" />
                <span class="cb-pct">{{ b.actual.toFixed(1) }}%</span>
              </div>
            </div>
            <div class="class-ref">参考：{{ classBars.map((b) => `${b.cls}~${b.ref}%`).join(' / ') }}</div>
            <div class="class-tip" v-if="assetClass.tip">{{ assetClass.tip }}</div>
          </div>
        </template>

        <!-- V4-3 组合诊断 -->
        <div class="sec">组合诊断</div>
        <div class="card">
          <van-button class="diagnose" plain icon="gem-o" size="small" :loading="diagLoading" :disabled="!portfolioReady" @click="runDiagnostics" block>
            运行诊断（风格箱 · 压力测试 · 再平衡 · 相关性）
          </van-button>
          <div class="diag-err" v-if="diagErr">{{ diagErr }}</div>

          <!-- 风格箱 -->
          <template v-if="styleBox.length">
            <div class="diag-sub">风格箱</div>
            <div class="diag-note">按基金类型近似分类，同一基金合并账户。占比按基金持仓总市值计算。</div>
            <div class="style-grid">
              <div class="style-box" v-for="s in styleBox" :key="s.code">
                <span class="sb-name">{{ s.name }}</span>
                <span class="sb-style">{{ s.style }}</span>
                <span class="sb-pct">{{ s.pct.toFixed(1) }}%</span>
              </div>
            </div>
          </template>

          <!-- 压力测试 -->
          <template v-if="stressRes.length || stressNote">
            <div class="diag-sub">压力测试</div>
            <p v-if="stressNote" class="diag-note" role="status">{{ stressNote }}</p>
            <div v-if="stressRes.length" class="stress-grid">
              <div class="st-card" v-for="s in stressRes" :key="s.name">
                <div class="st-name">{{ s.name }}</div>
                <div class="st-desc">{{ s.desc }}</div>
                <div class="st-pnl" :style="{ color: colorOf(s.pnl) }">
                  {{ s.pnl > 0 ? '+' : '' }}{{ s.pnl.toLocaleString('zh-CN', { maximumFractionDigits: 0 }) }}
                </div>
                <div class="st-pct" :style="{ color: colorOf(s.pnlPct) }">
                  {{ s.pnlPct > 0 ? '+' : '' }}{{ s.pnlPct.toFixed(2) }}%
                </div>
              </div>
            </div>
            <div v-if="stressRes.length" class="diag-note">按大类资产进行历史场景模拟，现金假设不变。金额单位为元，模拟结果不代表未来表现。</div>
          </template>

          <!-- 再平衡路线图 -->
          <template v-if="rebalance.length">
            <div class="diag-sub">再平衡参考</div>
            <div class="diag-note">当前占比 → 参考占比。按固定参考配置比较，未使用个人目标。</div>
            <div class="rb-row" v-for="r in rebalance" :key="r.cls">
              <span class="rb-cls">{{ r.cls }}</span>
              <span class="rb-cur">{{ r.current.toFixed(1) }}%</span>
              <span class="rb-arr">→</span>
              <span class="rb-tgt">{{ r.target }}%</span>
              <span class="rb-act" :style="{
                color: r.action === '偏高' ? 'var(--warn)' : r.action === '偏低' ? 'var(--teal)' : 'var(--text-secondary)',
              }">{{ r.action }}</span>
              <span class="rb-detail">{{ r.detail }}</span>
            </div>
          </template>

          <!-- 相关性矩阵 -->
          <template v-if="corrMatrix && corrMatrix.pairs.length">
            <div class="diag-sub">相关性矩阵</div>
            <div class="corr-pairs">
              <div class="corr-pair" v-for="p in rankedCorrPairs.slice(0, 10)" :key="p.a + p.b">
                <span class="cp-names">{{ p.aName }} ↔ {{ p.bName }}</span>
                <van-progress v-if="p.corr != null" :percentage="((p.corr + 1) / 2) * 100" :show-pivot="false"
                  :color="p.corr > 0.7 ? 'var(--danger)' : p.corr > 0.4 ? 'var(--warn)' : 'var(--teal)'"
                  track-color="var(--border)" style="flex:1;margin:0 8px" />
                <span v-if="p.corr != null" class="cp-val" :style="{
                  color: p.corr > 0.7 ? 'var(--danger)' : p.corr > 0.4 ? 'var(--warn)' : 'var(--teal)',
                }">{{ p.corr.toFixed(2) }}</span>
                <span v-else class="cp-unknown">无法计算（共同 {{ p.samples }} 个日收益）</span>
              </div>
            </div>
            <div class="corr-note" v-if="highCorrExists">
              ⚠ 部分持仓相关性 &gt; 0.8，组合分散化效果较弱
            </div>
            <div class="corr-note" v-else-if="unknownCorrCount === corrMatrix.pairs.length">所有组合均因共同净值日期不足或序列无波动而无法计算。</div>
            <div class="corr-note" v-else>已计算的基金相关性未超过 0.8<span v-if="unknownCorrCount">；另有 {{ unknownCorrCount }} 组为未知</span>。</div>
          </template>
        </div>

        <!-- 账户明细 -->
        <div class="sec">账户明细</div>
        <div class="acc card" v-for="g in byAccount" :key="g.key">
          <div class="acc-top">
            <span class="acc-name">{{ g.key }}</span>
            <span class="acc-share">{{ shareText(g.value) }}</span>
          </div>
          <div class="acc-grid">
            <div><div class="kk">市值</div><div class="vg">{{ num(g.value, 2) }}</div></div>
            <div><div class="kk">收益</div><div class="vg" :style="{ color: colorOf(g.profit) }">{{ signedNum(g.profit, 0) }}<em :style="{ color: colorOf(rateOf(g)) }">{{ pct(rateOf(g)) }}</em></div></div>
            <div><div class="kk">今日<span v-if="!g.todayComplete">（未完整）</span></div><div class="vg" :style="{ color: colorOf(g.today) }">{{ signedNum(g.today, 0) }}</div></div>
            <div><div class="kk">持仓</div><div class="vg">{{ g.count }} 只</div></div>
          </div>
        </div>
        <!-- V3-8 收益归因 -->
        <template v-if="attr && attr.holdings.length">
          <div class="sec">收益归因</div>
          <div class="card">
            <div class="dim-head">
              <span class="sec-t">贡献拆解</span>
              <div class="pill-tabs">
                <button type="button" :aria-pressed="attrDim === 'account'" @click="attrDim = 'account'">按账户</button>
                <button type="button" :aria-pressed="attrDim === 'type'" @click="attrDim = 'type'">按类型</button>
              </div>
            </div>
            <div v-if="!todayCoverage.complete" class="atr-note" role="status">
              今日涨跌仅覆盖 {{ todayCoverage.covered }}/{{ todayCoverage.total }}，贡献拆解已暂停，不以 0 补缺失值。
            </div>
            <template v-else-if="attrDim === 'account'">
              <div class="atr-row" v-for="g in attr.byAccount" :key="g.account">
                <span class="atr-nm">{{ g.account }}</span>
                <span class="atr-w">{{ g.weight.toFixed(1) }}%</span>
                <van-progress :percentage="Math.min(g.weight, 100)" :show-pivot="false"
                  color="#4C7E67" track-color="var(--border)" style="flex:1;margin:0 8px" />
                <span class="atr-d" :style="{ color: colorOf(g.dayContrib) }">{{ g.dayContrib != null ? (g.dayContrib >= 0 ? '+' : '') + g.dayContrib.toFixed(2) + 'bp' : '--' }}</span>
              </div>
            </template>
            <template v-else>
              <div class="atr-row" v-for="g in attr.byType" :key="g.type">
                <span class="atr-nm">{{ g.type }}</span>
                <span class="atr-w">{{ g.weight.toFixed(1) }}%</span>
                <van-progress :percentage="Math.min(g.weight, 100)" :show-pivot="false"
                  color="#4C7E67" track-color="var(--border)" style="flex:1;margin:0 8px" />
                <span class="atr-d" :style="{ color: colorOf(g.dayContrib) }">{{ g.dayContrib != null ? (g.dayContrib >= 0 ? '+' : '') + g.dayContrib.toFixed(2) + 'bp' : '--' }}</span>
              </div>
            </template>
            <div v-if="todayCoverage.complete" class="atr-note">bp = 基点（万分比），今日估算贡献</div>
          </div>

          <div class="card">
            <div class="dim-head">
              <span class="sec-t">近30日归因</span>
              <div class="period-tools" v-if="periodAttr">
                <span class="period-range">{{ periodAttr.startDate.slice(5) }} ~ {{ periodAttr.endDate.slice(5) }}</span>
                <van-button size="small" plain icon="down" @click="exportPeriodAttributionCSV(periodAttr)" aria-label="导出">导出</van-button>
              </div>
            </div>
            <template v-if="periodAttr">
              <div class="period-head">
                <div>
                  <div class="kk">区间收益</div>
                  <div class="period-v" :style="{ color: colorOf(periodAttr.delta) }">
                    {{ periodAttr.delta >= 0 ? '+' : '' }}{{ num(periodAttr.delta, 2) }}
                    <em>{{ pct(periodAttr.returnPct) }}</em>
                  </div>
                </div>
                <div>
                  <div class="kk">期初 / 期末</div>
                  <div class="period-small">{{ num(periodAttr.startValue, 0) }} → {{ num(periodAttr.endValue, 0) }}</div>
                </div>
              </div>
              <div class="period-sub">按账户</div>
              <div class="atr-row" v-for="g in periodAttr.byAccount.slice(0, 5)" :key="g.account">
                <span class="atr-nm">{{ g.account }}</span>
                <span class="atr-w">{{ g.contribPct.toFixed(2) }}%</span>
                <van-progress :percentage="Math.min(Math.abs(g.contribPct), 100)" :show-pivot="false"
                  :color="g.delta >= 0 ? '#C44536' : '#3D8B63'" track-color="var(--border)" style="flex:1;margin:0 8px" />
                <span class="atr-d" :style="{ color: colorOf(g.delta) }">{{ g.delta >= 0 ? '+' : '' }}{{ num(g.delta, 0) }}</span>
              </div>
              <div class="period-sub">按类型</div>
              <div class="atr-row" v-for="g in periodAttr.byType.slice(0, 5)" :key="g.type">
                <span class="atr-nm">{{ g.type }}</span>
                <span class="atr-w">{{ g.contribPct.toFixed(2) }}%</span>
                <van-progress :percentage="Math.min(Math.abs(g.contribPct), 100)" :show-pivot="false"
                  :color="g.delta >= 0 ? '#C44536' : '#3D8B63'" track-color="var(--border)" style="flex:1;margin:0 8px" />
                <span class="atr-d" :style="{ color: colorOf(g.delta) }">{{ g.delta >= 0 ? '+' : '' }}{{ num(g.delta, 0) }}</span>
              </div>
              <div class="period-best" v-if="periodAttr.best || periodAttr.worst">
                <span v-if="periodAttr.best">最佳 {{ periodAttr.best.name }}：<b :style="{ color: colorOf(periodAttr.best.delta) }">{{ periodAttr.best.delta >= 0 ? '+' : '' }}{{ num(periodAttr.best.delta, 0) }}</b></span>
                <span v-if="periodAttr.worst">最弱 {{ periodAttr.worst.name }}：<b :style="{ color: colorOf(periodAttr.worst.delta) }">{{ periodAttr.worst.delta >= 0 ? '+' : '' }}{{ num(periodAttr.worst.delta, 0) }}</b></span>
              </div>
              <div class="atr-note">基于组合快照明细，反映区间资产变动贡献；申赎/手工调仓会影响归因。</div>
            </template>
            <van-empty v-else description="需要至少两条含持仓明细的快照，之后会自动显示近30日归因。" image-size="50" />
          </div>

          <div class="card">
            <div class="dim-head"><span class="sec-t">集中度</span></div>
            <div class="conc">
              <div><span>最大持仓</span><b>{{ attr.concentration.top1.toFixed(1) }}%</b></div>
              <div><span>前3 集中</span><b>{{ attr.concentration.top3.toFixed(1) }}%</b></div>
              <div><span>前5 集中</span><b>{{ attr.concentration.top5.toFixed(1) }}%</b></div>
            </div>
            <div class="conc-warn" v-if="attr.concentration.top1 > 40">⚠ 最大持仓超过 40%，集中度偏高</div>
            <div class="conc-warn" v-else-if="attr.concentration.top3 > 70">⚠ 前三持仓超过 70%，适当分散可降低波动</div>
          </div>

          <div class="card" v-if="attr.bestDay || attr.worstDay">
            <div class="dim-head"><span class="sec-t">今日贡献排行</span></div>
            <div class="atr-row" v-if="attr.bestDay">
              <span class="atr-nm">{{ attr.bestDay.name }}<em>最佳</em></span>
              <span class="atr-w">{{ attr.bestDay.weight.toFixed(1) }}%</span>
              <span class="atr-d" :style="{ color: colorOf(attr.bestDay.dayReturn) }">{{ pct(attr.bestDay.dayReturn) }} · {{ (attr.bestDay.dayContrib! >= 0 ? '+' : '') + attr.bestDay.dayContrib!.toFixed(2) }}bp</span>
            </div>
            <div class="atr-row" v-if="attr.worstDay">
              <span class="atr-nm">{{ attr.worstDay.name }}<em>最差</em></span>
              <span class="atr-w">{{ attr.worstDay.weight.toFixed(1) }}%</span>
              <span class="atr-d" :style="{ color: colorOf(attr.worstDay.dayReturn) }">{{ pct(attr.worstDay.dayReturn) }} · {{ (attr.worstDay.dayContrib! >= 0 ? '+' : '') + attr.worstDay.dayContrib!.toFixed(2) }}bp</span>
            </div>
          </div>
        </template>
        <div class="tip">同一只基金可分账户录入，请在自选页管理持仓。净值、成本或今日涨跌缺失时显示为 --。</div>
      </template>
    </div>

    <van-dialog v-model:show="manualShow" title="手工资产" show-cancel-button :before-close="(action: string) => action === 'confirm' ? saveManual() : true">
      <div style="padding:8px 4px">
        <van-field v-model="manualName" label="名称" placeholder="如 现金、股票账户、黄金" />
        <van-field v-model="manualValue" type="number" label="市值" placeholder="0.00" />
        <van-field v-model="manualNote" label="备注" placeholder="可留空" />
        <div class="manual-chips">
          <button type="button" :aria-pressed="manualClass === c" v-for="c in MANUAL_ASSET_CLASSES" :key="c"
            :class="['chip', { on: manualClass === c }]"
            @click="manualClass = c">{{ c }}</button>
        </div>
      </div>
    </van-dialog>
  </div>
</template>

<style scoped src="./assets/assets.css"></style>
