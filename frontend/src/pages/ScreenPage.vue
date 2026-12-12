<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, watch as observe } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { showToast } from 'vant'
import { getFunds, type FundListItem } from '@/api/client'
import { useWatchlistStore } from '@/stores/watchlist'
import { loadScreener, screenerFreshness, filterAndSortRank, rankMetric, type ScreenerDataset, type ScreenFund, type ScreenPresetId } from '@/utils/screener'
import { loadManagerDataset, managerSnapshotFreshness, type Manager, type ManagerDataset } from '@/utils/managers'
import { pct, colorOf } from '@/utils/format'
import { parseQuery, applySpec, specSummary } from '@/utils/nlselect'
import type { FilterSpec } from '@/utils/nlselect'
import { exportRankCSV } from '@/utils/export'

const router = useRouter()
const route = useRoute()
const watch = useWatchlistStore()
const watchWriting = ref(false)
const watchDisabled = computed(() => watchWriting.value || !['legacy', 'idb'].includes(watch.authorityState) || watch.localStorageError)
let pageMounted = true
onBeforeUnmount(() => { pageMounted = false })
const mode = ref<'rank' | 'basic' | 'manager' | 'nl'>('rank') // 默认排行（自带数据、不依赖后端）
const q = ref('')
const type = ref('')

// ── 基础模式（后端列表，覆盖 ETF/货币/封闭等全量，按类型+关键词）──
const TYPES = ['', '股票型', '混合型', '债券型', '指数型', 'QDII', 'ETF', '货币型', 'FOF']
const items = ref<FundListItem[]>([])
const total = ref<number | null>(null)
const page = ref(1)
const loading = ref(false)
const finished = ref(false)
const basicError = ref(false)
let basicRequest: AbortController | null = null
// Paging always belongs to the submitted search, even while editing the next query.
let basicQuery = { q: '', type: '' }

function cancelBasic() {
  basicRequest?.abort()
  basicRequest = null
  loading.value = false
}
onBeforeUnmount(cancelBasic)

async function loadBasic() {
  if (mode.value !== 'basic' || finished.value || basicRequest) return
  const controller = new AbortController()
  basicRequest = controller
  loading.value = true
  basicError.value = false
  try {
    const r = await getFunds({ ...basicQuery, page: page.value, page_size: 20 }, controller.signal)
    if (controller.signal.aborted) return
    total.value = r.total
    items.value.push(...r.items)
    page.value++
    finished.value = items.value.length >= r.total || r.items.length === 0
  } catch {
    if (!controller.signal.aborted) basicError.value = true
  } finally {
    if (basicRequest === controller) {
      basicRequest = null
      loading.value = false
    }
  }
}
function resetBasic() {
  cancelBasic()
  basicQuery = { q: q.value.trim(), type: type.value }
  page.value = 1
  items.value = []
  total.value = null
  finished.value = false
  void loadBasic()
}

// ── 排行模式（V6-P4：决策质量筛选 + 场景预设）──
const RANK_TYPES = ['', '股票型', '混合型', '债券型', '指数型', 'QDII', 'FOF']
const PRESETS: { id: ScreenPresetId; label: string }[] = [
  { id: '', label: '全部' },
  { id: 'broad', label: '宽基指数' },
  { id: 'sector', label: '行业主题' },
  { id: 'qdii', label: 'QDII' },
  { id: 'bond', label: '债基' },
]
const SORTS = [
  { k: 'quality' as const, label: '综合质量' },
  { k: 'r1y' as const, label: '近1年' },
  { k: 'r3y' as const, label: '近3年' },
  { k: 'stable' as const, label: '低波动' },
  { k: 'r6m' as const, label: '近6月' },
  { k: 'r3m' as const, label: '近3月' },
  { k: 'ytd' as const, label: '今年来' },
  { k: 'fee' as const, label: '低费率' },
]
type SortKey = (typeof SORTS)[number]['k']
const sortKey = ref<SortKey>('quality')
const preset = ref<ScreenPresetId>('')
const minR1y = ref('')
const minR3y = ref('')
const maxFee = ref('')
const minQuality = ref('')
const rankAll = ref<ScreenFund[]>([])
const rankUpdated = ref('')
const rankAgeDays = ref(0)
const rankStale = ref(false)
const rankLoading = ref(false)
const rankErr = ref('')

async function ensureRank() {
  if (rankAll.value.length || rankLoading.value) return
  rankLoading.value = true; rankErr.value = ''
  try {
    const d = await loadScreener()
    rankAll.value = d.funds; rankUpdated.value = d.updated
    rankAgeDays.value = d.ageDays; rankStale.value = d.stale
  } catch {
    rankErr.value = '暂无排行数据（待富集任务生成后可用）'
  } finally {
    rankLoading.value = false
  }
}

const ranked = computed(() => {
  const minY = parseFloat(minR1y.value)
  const min3 = parseFloat(minR3y.value)
  const maxF = parseFloat(maxFee.value)
  const minQ = parseFloat(minQuality.value)
  return filterAndSortRank(rankAll.value, {
    type: type.value || undefined,
    preset: preset.value || undefined,
    keyword: q.value,
    minR1y: Number.isFinite(minY) ? minY : undefined,
    minR3y: Number.isFinite(min3) ? min3 : undefined,
    maxFee: Number.isFinite(maxF) ? maxF : undefined,
    minQuality: !rankStale.value && Number.isFinite(minQ) ? minQ : undefined,
    sortKey: rankStale.value && sortKey.value === 'quality' ? 'r1y' : sortKey.value,
  })
})
const rankedTop = computed(() => ranked.value.slice(0, 200))
function metric(f: ScreenFund): number | null {
  if (rankStale.value && sortKey.value === 'quality') return null
  return rankMetric(f, sortKey.value)
}

function pickPreset(id: ScreenPresetId) {
  preset.value = id
  if (id === 'qdii') type.value = 'QDII'
  else if (id === 'bond') type.value = '债券型'
  else if (id === 'broad' || id === 'sector') type.value = '指数型'
}

// ── 基金经理模式 ──
const managersAll = ref<Manager[]>([])
const managerDataset = ref<ManagerDataset | null>(null)
const managerAge = ref<{ ageDays: number | null; stale: boolean }>({ ageDays: null, stale: true })
const mgrLoading = ref(false)
const mgrErr = ref('')
const expanded = ref('')
let managerGeneration = 0
let managerController: AbortController | null = null
let managerAgeTimer: ReturnType<typeof setTimeout> | null = null
function refreshManagerAge() {
  if (managerAgeTimer) clearTimeout(managerAgeTimer)
  managerAge.value = managerSnapshotFreshness(managerDataset.value?.collectedOn ?? null)
  if (!managerDataset.value || mode.value !== 'manager') return
  // A local midnight timer updates the visible age without polling the source.
  const now = Date.now()
  const nextBeijingDay = Math.floor((now + 8 * 3_600_000) / 86_400_000) * 86_400_000 + 86_400_000 - 8 * 3_600_000
  managerAgeTimer = setTimeout(refreshManagerAge, nextBeijingDay - now + 1)
}
function cancelManagerLoad() {
  managerGeneration++
  managerController?.abort()
  managerController = null
  mgrLoading.value = false
  if (managerAgeTimer) clearTimeout(managerAgeTimer)
  managerAgeTimer = null
}
async function ensureManagers() {
  if (managersAll.value.length) { refreshManagerAge(); return }
  if (mgrLoading.value) return
  const generation = ++managerGeneration
  const controller = new AbortController()
  managerController = controller
  mgrLoading.value = true; mgrErr.value = ''
  try {
    const dataset = await loadManagerDataset({ signal: controller.signal })
    if (generation !== managerGeneration || controller.signal.aborted) return
    managerDataset.value = dataset
    managersAll.value = dataset.managers
    refreshManagerAge()
    if (route.query.mode === 'manager' && typeof route.query.q === 'string') {
      const managerId = typeof route.query.manager_id === 'string' ? route.query.manager_id : ''
      expanded.value = managersAll.value.find((manager) =>
        managerId ? manager.id === managerId : manager.name === route.query.q,
      )?.id || ''
    }
  }
  catch { if (generation === managerGeneration) mgrErr.value = '暂无基金经理数据（待富集任务生成后可用）' }
  finally { if (generation === managerGeneration) { mgrLoading.value = false; managerController = null } }
}
onBeforeUnmount(cancelManagerLoad)
const managerResults = computed(() => {
  const k = q.value.trim()
  if (!k || !managersAll.value.length) return []
  const managerId = typeof route.query.manager_id === 'string' ? route.query.manager_id : ''
  if (managerId) return managersAll.value.filter((manager) => manager.id === managerId)
  return managersAll.value.filter((m) => m.name.includes(k) || m.company.includes(k)).slice(0, 30)
})

// ── 自然语言模式（V3-6：用户一句话 → LLM 解析 → 套用排行筛选）──
const nlQuery = ref('')
const nlSpec = ref<FilterSpec | null>(null)
const nlLoading = ref(false)
const nlErr = ref('')
const nlDone = ref(false)
const nlProposalQuery = ref('')
const nlDataset = ref<ScreenerDataset | null>(null)
const nlFiltered = ref<ScreenFund[]>([])
const nlTop = computed(() => nlFiltered.value.slice(0, 200))
let nlGeneration = 0
let nlController: AbortController | null = null

function cancelNlSearch(message = '') {
  nlGeneration++
  nlController?.abort()
  nlController = null
  nlLoading.value = false; nlDone.value = false
  nlSpec.value = null; nlDataset.value = null; nlProposalQuery.value = ''
  nlFiltered.value = []; nlErr.value = message
}

observe(nlQuery, () => {
  if (nlLoading.value || nlSpec.value || nlDone.value) cancelNlSearch('需求已修改，请重新解析并核对条件')
})
onBeforeUnmount(() => cancelNlSearch())

async function runNlSearch() {
  const q = nlQuery.value.trim()
  if (!q || nlLoading.value) return
  cancelNlSearch()
  const generation = nlGeneration
  const controller = new AbortController()
  nlController = controller
  nlLoading.value = true
  try {
    // Check the real dataset before starting an optional, potentially paid POST.
    const dataset = await loadScreener({ signal: controller.signal })
    if (generation !== nlGeneration) return
    if (!dataset.funds.length) throw new Error('暂无可用排行数据，未调用 AI')
    if (dataset.stale || screenerFreshness(dataset.updated).stale) throw new Error('排行数据已过期，AI 选基已暂停')
    const spec = await parseQuery(q, { signal: controller.signal })
    if (generation !== nlGeneration || controller.signal.aborted) return
    nlSpec.value = spec
    nlDataset.value = dataset
    nlProposalQuery.value = q
    rankAll.value = dataset.funds; rankUpdated.value = dataset.updated
    rankAgeDays.value = dataset.ageDays; rankStale.value = dataset.stale
    if (spec.unsupported?.length) nlErr.value = '包含未支持条件，未执行筛选。请修改需求后重新解析。'
  } catch (e) {
    if (generation === nlGeneration) nlErr.value = e instanceof Error ? e.message : '解析失败'
  } finally {
    if (generation === nlGeneration) { nlLoading.value = false; nlController = null }
  }
}

function confirmNlSearch() {
  if (!nlSpec.value || !nlDataset.value || nlLoading.value || nlProposalQuery.value !== nlQuery.value.trim()) return
  if (screenerFreshness(nlDataset.value.updated).stale) {
    cancelNlSearch('排行数据已过期，未执行筛选')
    return
  }
  try {
    nlFiltered.value = applySpec(nlDataset.value.funds, nlSpec.value)
    nlDone.value = true
  } catch (error) { nlErr.value = error instanceof Error ? error.message : '筛选失败' }
}

function switchMode(m: 'rank' | 'basic' | 'manager' | 'nl') {
  if (mode.value === 'basic' && m !== 'basic') cancelBasic()
  if (mode.value === 'nl' && m !== 'nl') cancelNlSearch()
  if (mode.value === 'manager' && m !== 'manager') cancelManagerLoad()
  mode.value = m
  if (m === 'rank') ensureRank()
  else if (m === 'manager') ensureManagers()
  else if (m === 'nl') ensureRank() // NL 依赖排行数据，静默预加载
  else if (!items.value.length || basicQuery.q !== q.value.trim() || basicQuery.type !== type.value) resetBasic()
}
function pick(t: string) {
  type.value = t
  if (mode.value === 'basic') resetBasic()
}
async function toggleWatch(code: string, name: string) {
  if (watchDisabled.value) return
  watchWriting.value = true
  try {
    await watch.toggle(code, name)
    if (pageMounted) showToast(watch.has(code) ? '已加入自选' : '已移出自选')
  } catch { if (pageMounted) showToast('本机写入结果尚未核定；请在本机工作区核对，勿自动重试') }
  finally { if (pageMounted) watchWriting.value = false }
}

onMounted(() => {
  watch.load().catch(() => {})
  if (route.query.mode === 'manager' && typeof route.query.q === 'string') {
    mode.value = 'manager'
    q.value = route.query.q
    ensureManagers()
  } else {
    ensureRank()
  }
})
</script>

<template>
  <div class="page">
    <van-nav-bar title="选基" />
    <div class="modebar" role="group" aria-label="选基方式">
      <button type="button" :aria-pressed="mode === 'rank'" :class="{ on: mode === 'rank' }" @click="switchMode('rank')">排行筛选</button>
      <button type="button" :aria-pressed="mode === 'nl'" :class="{ on: mode === 'nl' }" @click="switchMode('nl')">AI 选基</button>
      <button type="button" :aria-pressed="mode === 'basic'" :class="{ on: mode === 'basic' }" @click="switchMode('basic')">全部 / 搜索</button>
      <button type="button" :aria-pressed="mode === 'manager'" :class="{ on: mode === 'manager' }" @click="switchMode('manager')">基金经理</button>
    </div>
    <van-search v-if="mode !== 'nl'" v-model="q"
      :placeholder="mode === 'manager' ? '输入基金经理姓名（如 张坤）' : mode === 'rank' ? '在排行里搜代码/名称' : '代码 / 名称 / 拼音'"
      @search="mode === 'basic' && resetBasic()" @clear="mode === 'basic' && resetBasic()" />
    <div class="chips" role="group" aria-label="基金类型" v-if="mode !== 'manager' && mode !== 'nl'">
      <button type="button" :aria-pressed="type === t" v-for="t in (mode === 'rank' ? RANK_TYPES : TYPES)" :key="t" class="chip" :class="{ on: type === t }" @click="pick(t)">
        {{ t || '全部' }}
      </button>
    </div>

    <!-- 排行模式 -->
    <template v-if="mode === 'rank'">
      <div class="chips sorts" role="group" aria-label="排行排序">
        <button type="button" :aria-pressed="sortKey === s.k" v-for="s in SORTS" :key="s.k" class="chip sm" :class="{ on: sortKey === s.k }" @click="sortKey = s.k">{{ s.label }}</button>
      </div>
      <div class="filters">
        <label>近1年≥<input v-model="minR1y" type="number" inputmode="decimal" placeholder="%" /></label>
        <label>费率≤<input v-model="maxFee" type="number" inputmode="decimal" placeholder="%" /></label>
      </div>
      <div class="page-body" style="padding-top:6px">
        <van-loading v-if="rankLoading" style="text-align:center;padding:40px" />
        <van-empty v-else-if="rankErr" :description="rankErr" />
        <template v-else>
          <div v-if="rankStale" class="stale-warning">
            排行数据已过期（{{ rankUpdated }}，{{ rankAgeDays }} 天），仅供历史参考；综合质量筛选和 AI 选基已停用。
          </div>
          <div class="hint">命中 {{ ranked.length }} 只{{ ranked.length > 200 ? '（显示前 200，缩小筛选看更多）' : '' }} · 数据 {{ rankUpdated }}<button type="button" class="exp-link" @click="exportRankCSV(rankedTop)">导出 CSV</button></div>
          <van-cell v-for="f in rankedTop" :key="f.c" :title="f.n" :label="f.c + ' · ' + f.t" @click="router.push('/fund/' + f.c)">
            <template #value>
              <div class="rk-val">
                <span class="rk-m" :style="{ color: sortKey === 'fee' ? '#5A6A60' : colorOf(metric(f)) }">
                  {{ sortKey === 'fee' ? (f.fee != null ? f.fee + '%' : '--') : pct(metric(f)) }}
                </span>
                <span class="rk-sub">近1年 {{ pct(f.r1y) }} · 费 {{ f.fee != null ? f.fee + '%' : '--' }}</span>
              </div>
            </template>
            <template #right-icon>
              <button type="button" class="watch-toggle" :disabled="watchDisabled" :aria-label="(watch.has(f.c) ? '移出自选 ' : '加入自选 ') + f.c" @click.stop="toggleWatch(f.c, f.n)"><van-icon :name="watch.has(f.c) ? 'star' : 'star-o'" :color="watch.has(f.c) ? '#C8A75B' : '#A8B2A8'" size="20" /></button>
            </template>
          </van-cell>
        </template>
      </div>
    </template>

    <!-- 基金经理模式 -->
    <template v-else-if="mode === 'manager'">
      <div class="page-body" style="padding-top:8px">
        <div v-if="managerDataset && !mgrLoading && !mgrErr" class="hint" data-testid="manager-provenance">
          来源：天天基金经理索引 · 采集日 {{ managerDataset.collectedOn }} ·
          {{ managerAge.ageDays == null ? '采集年龄未知' : '已采集 ' + managerAge.ageDays + ' 天' }}。
          指标基准日未知，任职回报仅供历史参考，不代表当前表现。
        </div>
        <div v-if="managerDataset && managerAge.stale && !mgrLoading && !mgrErr" class="stale-warning">
          {{ managerAge.ageDays == null ? '采集日期无法核验' : '经理索引已超过 7 天' }}，关联基金和任职信息仅供历史查阅。
        </div>
        <van-loading v-if="mgrLoading" style="text-align:center;padding:40px" />
        <van-empty v-else-if="mgrErr" :description="mgrErr" />
        <van-empty v-else-if="!q.trim()" description="输入基金经理姓名搜索（如 张坤、葛兰）" />
        <van-empty v-else-if="!managerResults.length" description="未找到该基金经理" />
        <van-cell-group v-else inset>
          <template v-for="m in managerResults" :key="m.id">
            <van-cell :title="m.name"
              :label="m.company + ' · 采集时在管 ' + m.codes.length + ' 只 · 历史任职回报 ' + (m.ret || '--') + ' · ' + (m.scale || '--')"
              is-link @click="expanded = expanded === m.id ? '' : m.id" />
            <div v-if="expanded === m.id" class="mgr-funds">
              <div class="mgr-fund" v-for="(c, i) in m.codes" :key="c" @click="router.push('/fund/' + c)">
                <span class="mf-nm">{{ m.names[i] || c }}</span><span class="mf-code">{{ c }}</span>
              </div>
            </div>
          </template>
        </van-cell-group>
      </div>
    </template>

    <!-- 自然语言模式（V3-6） -->
    <template v-else-if="mode === 'nl'">
      <div class="nl-box card">
        <textarea v-model="nlQuery" placeholder="用中文描述你想找的基金，例如：近3年收益超50%的混合型基金，按近3年排序"
          rows="3" @keydown.ctrl.enter="runNlSearch" @keydown.meta.enter="runNlSearch"></textarea>
        <van-button class="nl-btn" size="small" type="primary" :loading="nlLoading"
          @click="runNlSearch" :disabled="!nlQuery.trim()">解析条件</van-button>
        <van-button v-if="nlLoading" size="small" @click="cancelNlSearch('请求已取消，可以重新解析')">取消</van-button>
        <span class="nl-hint">Ctrl+Enter 解析；先核对条件再筛选。仅发送输入需求到你配置的 AI 服务；BYOK 调用可能收费，取消不保证免计费；无后台调用或自动重试。</span>
      </div>
      <div class="page-body" style="padding-top:8px">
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
    <div v-else class="page-body" style="padding-top:8px">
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

<style scoped>
.watch-toggle { display: inline-grid; place-items: center; padding: 8px; margin-left: 4px; min-width: 40px; min-height: 40px; border: 0; border-radius: var(--radius-sm); background: transparent; color: var(--ink); cursor: pointer; }
.watch-toggle:disabled { opacity: .45; cursor: not-allowed; }.watch-toggle:focus-visible { outline: 2px solid var(--teal); outline-offset: 2px; }
.modebar button, .chip, .exp-link, .retry-btn { border: 0; padding: 0; background: transparent; font: inherit; cursor: pointer; }
button:focus-visible { outline: 2px solid var(--teal); outline-offset: 2px; }
.modebar { display: flex; flex-wrap: wrap; background: var(--card-bg); padding: 4px 12px 0; gap: 0 clamp(4px, 3vw, 18px); }
.modebar button { min-height: 44px; white-space: nowrap; font-size: 14px; color: var(--text-muted); border-bottom: 2px solid transparent; }
.modebar button.on { color: var(--teal); font-weight: 600; border-bottom-color: var(--teal); }
.chips { display: flex; gap: 8px; overflow-x: auto; padding: 8px 16px; background: var(--card-bg); }
.chips.sorts { padding-top: 0; }
.chip { flex: none; min-height: 32px; font-size: 13px; padding: 4px 12px; border-radius: 14px; background: var(--chip-bg); color: var(--text-secondary); white-space: nowrap; }
.chip.sm { font-size: 12px; padding: 3px 10px; }
.chip.on { background: var(--teal); color: #fff; }
.filters { display: flex; flex-wrap: wrap; gap: 12px; padding: 4px 16px 8px; background: var(--card-bg); }
.filters label { font-size: 12px; color: var(--text-secondary); display: flex; align-items: center; gap: 4px; }
.filters input { width: 64px; height: 28px; border: 1px solid var(--border); border-radius: 6px; padding: 0 8px; font-size: 13px; background: var(--card-bg); color: var(--text); }
.hint { font-size: 12px; color: var(--text-muted); margin-bottom: 8px; display: flex; justify-content: space-between; align-items: center; }
.stale-warning { margin-bottom: 8px; padding: 9px 11px; border: 1px solid rgba(200, 150, 62, 0.35); border-radius: 8px; background: var(--nl-tag-warn-bg); color: #9A6A1F; font-size: 12px; line-height: 1.55; }
.load-error { display: flex; align-items: center; justify-content: center; gap: 12px; color: var(--text-secondary); font-size: 14px; }
.retry-btn { min-height: 44px; padding: 0 16px; border-radius: var(--radius-sm); background: var(--chip-bg); color: var(--teal); }
.exp-link { min-height: 36px; flex-shrink: 0; color: var(--teal); font-weight: 500; }
.rk-val { display: flex; flex-direction: column; align-items: flex-end; }
.rk-m { font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; }
.rk-sub { font-size: 11px; color: var(--text-hint); }
.mgr-funds { background: var(--mgr-bg); padding: 4px 16px; }
.mgr-fund { display: flex; justify-content: space-between; align-items: center; padding: 8px 0; font-size: 13px; border-bottom: 0.5px solid var(--border); }
.mgr-fund:last-child { border-bottom: none; }
.mf-nm { color: var(--text); }
.mf-code { color: var(--text-muted); font-variant-numeric: tabular-nums; }
/* ── NL 模式 ── */
.nl-box { margin: 8px 16px; display: flex; flex-direction: column; gap: 8px; background: var(--card-bg); }
.nl-box textarea { width: 100%; border: 1px solid var(--border); border-radius: 8px; padding: 10px; font-size: 14px; resize: vertical; font-family: inherit; background: var(--card-bg); color: var(--text); }
.nl-box .nl-btn { align-self: flex-start; }
.nl-hint { font-size: 11px; color: var(--text-hint); }
.nl-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.nl-tag { font-size: 11px; padding: 2px 8px; border-radius: 10px; background: var(--nl-tag-bg); color: var(--teal); }
.nl-tag.warn { background: var(--nl-tag-warn-bg); color: #C8963E; }
</style>
