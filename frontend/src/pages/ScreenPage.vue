<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { colorOf, pct } from '@/utils/format'
import { specSummary } from '@/utils/nlselect'
import { exportRankCSV } from '@/utils/export'
import Glyph from '@/shell/CompassIcon.vue'
import RankResults from './screen/RankResults.vue'
import { RANK_TYPES, SORTS, PRESETS, type ScreenMode } from './screen/modes'
import { useManagers } from './screen/useManagers'
import { useProposal } from './screen/useProposal'
import { useRank } from './screen/useRank'
import { useSearch } from './screen/useSearch'
import { useWatchToggle } from '@/composables/useWatchToggle'

const router = useRouter()
const route = useRoute()
const { watch, watchDisabled, toggleWatch } = useWatchToggle()
const modes = [
  { id:'rank', label:'排行筛选' }, { id:'basic', label:'全部 / 搜索' },
  { id:'manager', label:'基金经理' }, { id:'nl', label:'AI 选基' },
] as const
const mode = ref<ScreenMode>(modes.find(m => m.id === route.query.mode)?.id ?? 'rank')
const q = ref(typeof route.query.q === 'string' ? route.query.q : '')
const type = ref(RANK_TYPES.find(t => t === route.query.type) ?? '')
const {
  rankLoading, rankErr, rankStale, rankUpdated, sortKey, effectiveSort, preset, minR1y, minR3y,
  minQuality, maxFee, ensureRank, cancelRank, acceptSnapshot, ranked, rankedTop, displayed, more, reset,
} = useRank(q, type, route.query.sort)
const { TYPES, items, total, loading, finished, basicError, cancelBasic, resetBasic, loadBasic, resumeBasic } = useSearch(mode, q, type)
const { managerDataset, managerAge, mgrLoading, mgrErr, expanded, cancelManagerLoad, ensureManagers, managerResults } = useManagers(mode, q)
const { nlQuery, nlLoading, nlErr, nlSpec, nlDone, nlProposalQuery, nlDataset, nlFiltered, nlTop,
  runNlSearch, cancelNlSearch, confirmNlSearch } = useProposal(acceptSnapshot)
const extraCount = computed(() => [minR1y.value, minR3y.value, maxFee.value, rankStale.value ? '' : minQuality.value, preset.value]
  .filter(v => v !== '').length)

function switchMode(next: ScreenMode) {
  if (mode.value !== next) {
    cancelRank()
    cancelBasic()
    cancelManagerLoad()
    cancelNlSearch()
    mode.value = next
  }
  if (next === 'rank') {
    if (!RANK_TYPES.includes(type.value)) type.value = ''
    void ensureRank()
  } else if (next === 'manager') void ensureManagers()
  else if (next === 'basic') resumeBasic()
}
function pick(t: string) {
  type.value = t
  preset.value = ''
  if (mode.value === 'basic') resetBasic()
}
function clear() {
  q.value = ''
  if (mode.value === 'basic') resetBasic()
}

onMounted(() => {
  watch.load().catch(() => {})
  switchMode(mode.value)
})
</script>

<template>
  <div class="page screen-page">
    <section class="surface criteria">
      <div class="search-bar">
        <div class="modebar" role="group" aria-label="选基方式">
          <button type="button" v-for="m in modes" :key="m.id" :aria-pressed="mode === m.id" @click="switchMode(m.id)">{{ m.label }}</button>
        </div>
        <van-search v-if="mode !== 'nl'" v-model="q" aria-label="搜索"
          :placeholder="mode === 'manager' ? '搜索经理姓名或公司' : mode === 'rank' ? '搜索基金名称或代码' : '代码 / 名称 / 拼音'"
          @search="mode === 'basic' && resetBasic()" @clear="clear" :show-action="mode === 'basic'">
          <template #action><button type="button" class="section-link" @click="resetBasic">搜索</button></template>
        </van-search>
      </div>
      <div v-if="mode === 'rank' || mode === 'basic'" class="chips" role="group" aria-label="基金类型">
        <span class="criteria-label">基金类型</span>
        <button type="button" v-for="t in (mode === 'rank' ? RANK_TYPES : TYPES)" :key="t" class="chip"
          :aria-pressed="type === t" @click="pick(t)">{{ t || '全部' }}</button>
      </div>
      <template v-if="mode === 'rank'">
        <div class="chips" role="group" aria-label="排行排序">
          <span class="criteria-label">排序方式</span>
          <button type="button" v-for="s in SORTS" :key="s.k" class="chip" :aria-pressed="effectiveSort === s.k"
            :disabled="s.k === 'quality' && rankStale" @click="sortKey = s.k">{{ s.label }}</button>
        </div>
        <details class="advanced">
          <summary><Glyph name="screen" :size="16" />更多筛选{{ extraCount ? ' (' + extraCount + ')' : '' }}<Glyph name="down" :size="14" /></summary>
          <div class="chips" role="group" aria-label="预设条件">
            <span class="criteria-label">快捷预设</span>
            <button type="button" v-for="item in PRESETS" :key="item.id" class="chip" :aria-pressed="preset === item.id"
              @click="preset = item.id; type = ''">{{ item.label }}</button>
          </div>
          <div class="filters">
            <label>近1年 ≥<input v-model="minR1y" aria-label="近1年收益下限" type="number" step="any" placeholder="%" /></label>
            <label>近3年 ≥<input v-model="minR3y" aria-label="近3年收益下限" type="number" step="any" placeholder="%" /></label>
            <label>费率 ≤<input v-model="maxFee" aria-label="费率上限" type="number" step="any" placeholder="%" /></label>
            <label>质量分 ≥<input v-model="minQuality" :disabled="rankStale" aria-label="质量分下限" type="number" placeholder="分" /></label>
          </div>
        </details>
        <button type="button" class="reset section-link" @click="reset">重置</button>
      </template>
    </section>

    <section v-if="mode === 'rank'" class="surface results" :aria-busy="rankLoading">
      <div v-if="rankLoading" class="waiting" role="status"><van-loading />正在加载基金快照…</div>
      <div v-else-if="rankErr" class="load-error" role="alert">
        {{ rankErr }}<button type="button" class="retry-btn" @click="ensureRank">重试</button>
      </div>
      <template v-else>
        <div v-if="rankStale" class="stale-warning" role="status">
          {{ rankUpdated }} 的数据已过期，仅供历史参考。综合质量筛选和 AI 选基已停用。
        </div>
        <div class="result-head">
          <h2 role="status">筛选结果 <span>{{ ranked.length.toLocaleString('zh-CN') }} 只</span></h2>
          <span class="as-of">数据日期 {{ rankUpdated }}</span>
          <button v-if="ranked.length" type="button" class="section-link" @click="exportRankCSV(rankedTop)">
            导出{{ ranked.length > 200 ? '前 200 条' : ' CSV' }}</button>
        </div>
        <div v-if="!ranked.length" class="waiting">没有符合条件的基金<button type="button" class="section-link" @click="reset">清空条件</button></div>
        <RankResults v-else :funds="displayed" :sort="effectiveSort" :disabled="watchDisabled"
          :has="watch.has" @toggle="toggleWatch" />
        <div class="results-footer" v-if="ranked.length">
          <button v-if="displayed.length < rankedTop.length" type="button" class="section-link" @click="more">显示更多 <Glyph name="down" :size="15" /></button>
          <span>已显示 {{ displayed.length }} 只{{ ranked.length > 200 ? '，最多展示前 200 只' : '' }}</span>
        </div>
      </template>
    </section>

    <!-- 基金经理模式 -->
    <template v-else-if="mode === 'manager'">
      <div class="surface other-results">
        <div v-if="managerDataset && !mgrLoading && !mgrErr" class="hint" data-testid="manager-provenance">
          来源：天天基金经理索引 · 采集日 {{ managerDataset.collectedOn }} ·
          {{ managerAge.ageDays == null ? '采集年龄未知' : '已采集 ' + managerAge.ageDays + ' 天' }}。
          指标基准日未知，任职回报仅供历史参考，不代表当前表现。
        </div>
        <div v-if="managerDataset && managerAge.stale && !mgrLoading && !mgrErr" class="stale-warning">
          {{ managerAge.ageDays == null ? '采集日期无法核验' : '经理索引已超过 7 天' }}，关联基金和任职信息仅供历史查阅。
        </div>
        <van-loading v-if="mgrLoading" style="text-align:center;padding:40px" />
        <van-empty v-else-if="mgrErr" :description="mgrErr"><button class="action-btn" @click="ensureManagers">重试</button></van-empty>
        <van-empty v-else-if="!q.trim()" description="输入基金经理姓名搜索（如 张坤、葛兰）" />
        <van-empty v-else-if="!managerResults.length" description="未找到该基金经理" />
        <van-cell-group v-else inset>
          <template v-for="m in managerResults" :key="m.id">
            <van-cell :title="m.name"
              :label="m.company + ' · 采集时在管 ' + m.codes.length + ' 只 · 历史任职回报 ' + (m.ret || '--') + ' · ' + (m.scale || '--')"
              is-link @click="expanded = expanded === m.id ? '' : m.id" />
            <div v-if="expanded === m.id" class="mgr-funds">
              <button class="mgr-fund" type="button" v-for="(c, i) in m.codes" :key="c" @click="router.push('/fund/' + c)">
                <span class="mf-nm">{{ m.names[i] || c }}</span><span class="mf-code">{{ c }}</span>
              </button>
            </div>
          </template>
        </van-cell-group>
      </div>
    </template>

    <!-- 自然语言模式（V3-6） -->
    <template v-else-if="mode === 'nl'">
      <div class="nl-box surface">
        <textarea aria-label="选基需求" v-model="nlQuery" placeholder="用中文描述你想找的基金，例如：近3年收益超50%的混合型基金，按近3年排序"
          rows="3" @keydown.ctrl.enter="runNlSearch" @keydown.meta.enter="runNlSearch"></textarea>
        <van-button class="nl-btn" size="small" type="primary" :loading="nlLoading"
          @click="runNlSearch" :disabled="!nlQuery.trim()">解析条件</van-button>
        <van-button v-if="nlLoading" size="small" @click="cancelNlSearch('请求已取消，可以重新解析')">取消</van-button>
        <span class="nl-hint">按 Ctrl+Enter 解析，核对后才会筛选。仅将输入的需求发送到你配置的 AI 服务。调用可能收费，取消仍可能计费，不会自动调用或重试。</span>
      </div>
      <div class="surface other-results">
        <van-loading v-if="nlLoading" style="text-align:center;padding:40px" />
        <template v-else>
          <van-empty v-if="nlErr" :description="nlErr" />
          <div v-if="nlSpec" class="card">
            <div class="nl-hint">原需求：{{ nlProposalQuery }} · 排行数据 {{ nlDataset?.updated }}</div>
            <div class="nl-hint">AI 仅提出条件，不能证明已完整理解需求；请核对以下全部生效条件。</div>
            <div class="nl-tags">
              <span class="nl-tag" v-for="t in specSummary(nlSpec)" :key="t">{{ t }}</span>
              <span class="nl-tag warn" v-for="u in (nlSpec.unsupported || [])" :key="u">不支持：{{ u }}</span>
            </div>
            <van-button v-if="!nlDone" size="small" type="primary" :disabled="!!nlErr || !!nlSpec.unsupported?.length" @click="confirmNlSearch">确认条件并筛选</van-button>
          </div>
          <template v-if="nlDone">
            <van-empty v-if="!nlFiltered.length" description="没有匹配的基金，试试放宽条件" image-size="50" />
            <template v-else>
              <div class="hint">命中 {{ nlFiltered.length }} 只{{ nlFiltered.length > 200 ? '（显示前 200）' : '' }}</div>
              <van-cell v-for="f in nlTop" :key="f.c" :title="f.n" :label="f.c + ' · ' + f.t"
                @click="router.push('/fund/' + f.c)">
                <template #value>
                  <div class="rk-val">
                    <span class="rk-m" :style="{ color: colorOf(f.r1y) }">{{ pct(f.r1y) }}</span>
                    <span class="rk-sub">近3年 {{ pct(f.r3y) }} · 费 {{ f.fee != null ? f.fee + '%' : '--' }}</span>
                  </div>
                </template>
                <template #right-icon>
                  <button type="button" class="watch-toggle" :disabled="watchDisabled" :aria-label="(watch.has(f.c) ? '移出自选 ' : '加入自选 ') + f.c" @click.stop="toggleWatch(f.c, f.n)"><van-icon :name="watch.has(f.c) ? 'star' : 'star-o'" :color="watch.has(f.c) ? '#C8A75B' : '#A8B2A8'" size="20" /></button>
                </template>
              </van-cell>
            </template>
          </template>
          <van-empty v-else-if="!nlSpec && !nlErr" description="输入需求后解析并核对筛选条件" image-size="60" />
        </template>
      </div>
    </template>

    <!-- 基础模式（后端全量） -->
    <div v-else class="surface other-results">
      <div v-if="total != null" class="hint" role="status">共 {{ total }} 只</div>
      <van-list v-model:loading="loading" :error="basicError" :finished="finished"
        :finished-text="total === 0 ? '未找到匹配的基金，请调整搜索条件' : '没有更多了'" @load="loadBasic">
        <van-cell v-for="it in items" :key="it.code" :title="it.name" :label="it.code + ' · ' + it.type"
          @click="router.push('/fund/' + it.code)">
          <template #right-icon>
            <button type="button" class="watch-toggle" :disabled="watchDisabled" :aria-label="(watch.has(it.code) ? '移出自选 ' : '加入自选 ') + it.code" @click.stop="toggleWatch(it.code, it.name)"><van-icon :name="watch.has(it.code) ? 'star' : 'star-o'" :color="watch.has(it.code) ? '#C8A75B' : '#A8B2A8'" size="20" /></button>
          </template>
        </van-cell>
      </van-list>
      <div v-if="basicError" class="load-error" role="alert">
        基金列表加载失败
        <button type="button" class="retry-btn" @click="loadBasic">重试</button>
      </div>
    </div>
  </div>
</template>

<style scoped src="./screen/filters.css"></style>
