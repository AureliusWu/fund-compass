import { computed, onBeforeUnmount, onMounted, reactive, ref, watch as observe } from 'vue'
import { showConfirmDialog, showToast } from 'vant'
import {
  ApiError,
  getV8Decision,
  getV8DecisionDiff,
  type V8DecisionDiff,
  type V8DecisionResult,
} from '@/api/client'
import { useWatchlistStore } from '@/stores/watchlist'
import { useOwnerAnalysisStore } from '@/stores/ownerAnalysis'
import { fetchEstimates, loadCachedEstimates, type Estimate } from '@/utils/estimate'
import { pct } from '@/utils/format'
import { getToken } from '@/utils/gist'
import { entryId } from '@/utils/gist'
import { positionKind, WatchMutationError } from '@/utils/holding-editor'
import { ownerSession, ownerSessionGeneration } from '@/stores/ownerSession'
import {
  filterAndSortWatchDecisions,
  watchEstimateCaption,
  watchEstimateSemanticLabel,
  type WatchDecisionFilter,
  type WatchDecisionLoadState,
  type WatchDecisionSort,
  type WatchDecisionSource,
} from '@/components/watchlist/decisionView'
import { estimateChangeForDisplay, estimateFreshness } from '@/utils/presentation'

import { useFundPicker } from './useFundPicker'
import { useDisplayClock } from '@/composables/useDisplayClock'

interface Row { name: string; type: string | null }

export function useWatchlistData() {
  const watch = useWatchlistStore()
  const ownerAnalysis = useOwnerAnalysisStore()
  const rows = reactive<Record<string, Row>>({})
  const estimates = reactive<Record<string, Estimate | null>>({})
  const decisions = reactive<Record<string, V8DecisionResult>>({})
  const decisionDiffs = reactive<Record<string, V8DecisionDiff>>({})
  const decisionLoadStates = reactive<Record<string, WatchDecisionLoadState>>({})
  const decisionDiffLoadStates = reactive<Record<string, WatchDecisionLoadState>>({})
  const loading = ref(watch.items.length === 0 && watch.hasToken && watch.legacySyncEnabled)
  const refreshing = ref(false)
  const decisionsLoading = ref(false)
  const estimatesLoading = ref(false)
  const decisionFilter = ref<WatchDecisionFilter>('all')
  const decisionSort = ref<WatchDecisionSort>('action')
  const decisionEpochs: Record<string, number> = {}
  let decisionBatches = 0

  const showSync = ref(false)
  const token = ref(getToken())
  const editingCode = ref('')
  const { importShow, importQuery, importResults, importLoading, error: importError, onImportInput } = useFundPicker()
  const writing = ref(false)
  const storageReady = computed(() => ['legacy', 'idb'].includes(watch.authorityState) && !watch.localStorageError)
  const editDisabled = computed(() => !storageReady.value || writing.value)
  let mounted = true
  let refreshVersion = 0
  let estimateVersion = 0
  const estimateEpochs = new Map<string, number>()
  const now = useDisplayClock()
  onBeforeUnmount(() => { mounted = false; refreshVersion++ })

  function holdingCaption(code: string) {
    const records = watch.recordsFor(code).filter(entry => positionKind(entry) === 'holding')
    return records.length ? `持仓记录 ${records.length} 个账户（含 0 份记录）` : '仅关注 · 未录入持仓'
  }

  const decisionSources = computed<WatchDecisionSource[]>(() => {
    return watch.items.map((item) => {
      const estimate = estimates[item.code]
      const typeOrName = rows[item.code]?.type || rows[item.code]?.name || item.name
      // Any account edit may change the shared fund-only denominator.
      const confirmed = ownerAnalysis.resultFor(item.code)
      const localPending = watch.hasLocalChanges() && !confirmed
      return {
        code: item.code,
        name: rows[item.code]?.name || item.name || item.code,
        type: rows[item.code]?.type || null,
        result: confirmed ?? (localPending ? null : decisions[item.code] || null),
        diff: confirmed || localPending ? null : decisionDiffs[item.code] || null,
        load: confirmed ? { kind: 'ready' } : localPending ? { kind: 'error', message: '本地持仓尚未确认；旧快照不能作为当前行动' } : decisionLoadStates[item.code] || { kind: decisionsLoading.value ? 'loading' : 'idle' },
        diffLoad: confirmed ? { kind: 'error', message: '本轮分析未提供同来源历史比较，不推断首次或动作未变' }
          : localPending ? { kind: 'error', message: '本地修改未形成确认版本，不比较为当前持仓变化' } : decisionDiffLoadStates[item.code] || { kind: decisionsLoading.value ? 'loading' : 'idle' },
        change: displayChange(item.code),
        changeCaption: watchEstimateCaption(typeOrName, estimate),
      }
    })
  })

  const decisionRows = computed(() => filterAndSortWatchDecisions(
    decisionSources.value,
    decisionFilter.value,
    decisionSort.value,
  ))

  function failedLoadState(error: unknown, kind: 'decision' | 'diff'): WatchDecisionLoadState {
    if (error instanceof ApiError && error.kind === 'redacted') {
      return { kind: 'redacted', message: '私人数据未公开；不表示快照不存在' }
    }
    if (error instanceof ApiError && error.status === 404) {
      return {
        kind: 'missing',
        message: kind === 'decision' ? '尚未生成 V8 决策快照' : '尚无历史变化快照',
      }
    }
    return {
      kind: 'error',
      message: kind === 'decision' ? 'V8 决策请求失败' : '历史变化请求失败',
    }
  }

  async function loadDecisions(items = watch.items) {
    const sessionGeneration = ownerSessionGeneration.value
    // items may be a one-fund incremental refresh; pruning must always follow the
    // complete current watchlist or a new item would erase valid snapshots for all others.
    const activeCodes = new Set(watch.items.map((item) => item.code))
    for (const code of Object.keys(rows)) {
      if (activeCodes.has(code)) continue
      delete rows[code]
      delete estimates[code]
      estimateEpochs.delete(code)
      decisionEpochs[code] = (decisionEpochs[code] || 0) + 1
    }
    Object.keys(decisions).forEach((key) => { if (!activeCodes.has(key)) delete decisions[key] })
    Object.keys(decisionDiffs).forEach((key) => { if (!activeCodes.has(key)) delete decisionDiffs[key] })
    Object.keys(decisionLoadStates).forEach((key) => { if (!activeCodes.has(key)) delete decisionLoadStates[key] })
    Object.keys(decisionDiffLoadStates).forEach((key) => { if (!activeCodes.has(key)) delete decisionDiffLoadStates[key] })
    if (!items.length) { decisionsLoading.value = false; estimatesLoading.value = false; return }
    decisionBatches++
    decisionsLoading.value = true
    try {
      await Promise.allSettled(items.map(async (item) => {
        const epoch = (decisionEpochs[item.code] || 0) + 1
        decisionEpochs[item.code] = epoch
        delete decisions[item.code]
        delete decisionDiffs[item.code]
        decisionLoadStates[item.code] = { kind: 'loading', message: '正在载入 V8 决策快照' }
        decisionDiffLoadStates[item.code] = { kind: 'loading', message: '正在核对快照变化' }
        const decisionTask = getV8Decision(item.code).then((decision) => {
          if (!mounted || sessionGeneration !== ownerSessionGeneration.value || decisionEpochs[item.code] !== epoch || !watch.has(item.code)) return
          if (decision.code !== item.code || decision.decision?.fund_code !== item.code) {
            decisionLoadStates[item.code] = { kind: 'error', message: 'V8 快照代码与自选基金不一致' }
          } else {
            decisions[decision.code] = decision
            decisionLoadStates[item.code] = { kind: 'ready' }
            rows[decision.code] = { name: decision.name || decision.code, type: decision.type ?? null }
          }
        }).catch((error) => {
          if (!mounted || sessionGeneration !== ownerSessionGeneration.value || decisionEpochs[item.code] !== epoch || !watch.has(item.code)) return
          decisionLoadStates[item.code] = failedLoadState(error, 'decision')
        })
        const diffTask = getV8DecisionDiff(item.code).then((diff) => {
          if (!mounted || sessionGeneration !== ownerSessionGeneration.value || decisionEpochs[item.code] !== epoch || !watch.has(item.code)) return
          decisionDiffs[item.code] = diff
          decisionDiffLoadStates[item.code] = { kind: 'ready' }
        }).catch((error) => {
          if (!mounted || sessionGeneration !== ownerSessionGeneration.value || decisionEpochs[item.code] !== epoch || !watch.has(item.code)) return
          decisionDiffLoadStates[item.code] = failedLoadState(error, 'diff')
        })
        await Promise.allSettled([decisionTask, diffTask])
      }))
    } catch { /* 后端不可用时保留估值 */ }
    finally {
      if (sessionGeneration !== ownerSessionGeneration.value) return
      decisionBatches = Math.max(0, decisionBatches - 1)
      decisionsLoading.value = decisionBatches > 0
    }
  }

  observe(ownerSessionGeneration, () => {
    Object.keys(decisions).forEach(key => { delete decisions[key] })
    Object.keys(decisionDiffs).forEach(key => { delete decisionDiffs[key] })
    for (const item of watch.items) {
      decisionEpochs[item.code] = (decisionEpochs[item.code] || 0) + 1
      decisionLoadStates[item.code] = { kind: 'redacted', message: '请登录私人会话查看快照' }
      decisionDiffLoadStates[item.code] = { kind: 'redacted', message: '请登录私人会话查看变化' }
    }
    decisionBatches = 0
    decisionsLoading.value = false
    if (ownerSession.value) void loadDecisions()
  }, { flush: 'sync' })

  function loadOne(code: string, fallbackName: string | null) {
    const current = rows[code]
    rows[code] = {
      name: current?.name || fallbackName || code,
      type: current?.type ?? null,
    }
  }

  function hydrateLocal(items = watch.items) {
    items.forEach((item) => loadOne(item.code, item.name))
    loadCachedEstimates(items.map((item) => item.code)).forEach((value, code) => {
      if (estimates[code] == null) estimates[code] = value
    })
  }

  async function loadEstimates(items = watch.items) {
    const codes = items.map(item => item.code)
    if (!codes.length) return
    const version = ++estimateVersion
    codes.forEach(code => estimateEpochs.set(code, version))
    estimatesLoading.value = true
    try {
      const values = await fetchEstimates(codes)
      if (!mounted) return
      for (const code of codes) {
        if (estimateEpochs.get(code) === version && watch.has(code)) estimates[code] = values.get(code) ?? null
      }
    } finally {
      for (const code of codes) if (estimateEpochs.get(code) === version) estimateEpochs.delete(code)
      estimatesLoading.value = estimateEpochs.size > 0
    }
  }

  async function refreshItems(items = watch.items) {
    await Promise.allSettled([loadEstimates(items), loadDecisions(items)])
  }

  function itemKey(items = watch.items) {
    return items.map((item) => item.code).sort().join(',')
  }

  async function refresh() {
    const version = ++refreshVersion
    const localItems = [...watch.items]
    const localKey = itemKey(localItems)
    hydrateLocal(localItems)
    if (localItems.length || !watch.hasToken) loading.value = false
    try {
      // Local rows remain usable while the other reads complete.
      await Promise.allSettled([refreshItems(localItems), watch.load(true)])
      if (!mounted || version !== refreshVersion) return
      const syncedItems = [...watch.items]
      hydrateLocal(syncedItems)
      loading.value = false
      if (itemKey(syncedItems) !== localKey) await refreshItems(syncedItems)
    } finally {
      if (mounted && version === refreshVersion) {
        loading.value = false
        refreshing.value = false
      }
    }
  }

  function estimateText(code: string) {
    const value = displayChange(code)
    return value == null ? '—' : pct(value)
  }

  function displayChange(code: string) {
    return estimateChangeForDisplay(estimates[code], now.value)
  }

  function estimateMeta(code: string) {
    const estimate = estimates[code]
    if (!estimate) return estimatesLoading.value ? '估值更新中' : '暂无估值'
    if (estimate.status === 'unavailable') return '数据不可用'
    if (estimateFreshness(estimate, now.value) === 'expired') return '数据过期'
    const sourceTime = estimate.kind === 'official_nav'
      ? estimate.valueDate || estimate.estTime || estimate.navDate
      : estimate.estTime
    const time = sourceTime ? sourceTime.slice(5) : ''
    const label = estimate.cached ? '缓存估值' : estimate.label
    const semanticLabel = watchEstimateSemanticLabel(rows[code]?.type || rows[code]?.name, estimate)
    const cachePrefix = estimate.cached ? `${label} · ` : ''
    return `${cachePrefix}${semanticLabel}${time ? ' · ' + time : ''}`
  }

  async function remove(code: string) {
    if (editDisabled.value) return
    const records = watch.recordsFor(code)
    const expected = records.map(entry => {
      const id = entry.id || entryId(entry.code, entry.account)
      return { id, snapshot: watch.entrySnapshot(id)! }
    })
    writing.value = true
    try {
      await showConfirmDialog({ title: '移除基金及全部账户？', message: `将移除 ${code} 的 ${records.length} 条账户记录，包括持仓份额、成本与目标。不影响其他基金。`, confirmButtonText: '确认全部移除' })
    } catch { writing.value = false; return }
    if (!mounted || !storageReady.value) { writing.value = false; return }
    try { await watch.remove(code, undefined, { confirmed: true, expected }) }
    catch (cause) { if (mounted) showToast(cause instanceof WatchMutationError ? cause.message : '本机写入结果尚未核定；请在本机工作区核对，勿自动重试'); return }
    finally { if (mounted) writing.value = false }
    if (!mounted) return
    estimateEpochs.delete(code)
    delete rows[code]
    delete estimates[code]
    delete decisions[code]
    delete decisionDiffs[code]
    delete decisionLoadStates[code]
    delete decisionDiffLoadStates[code]
    decisionEpochs[code] = (decisionEpochs[code] || 0) + 1
    showToast('已移除')
  }

  async function doImport(code: string, name: string) {
    if (editDisabled.value || watch.has(code)) return
    writing.value = true
    try { await watch.add(code, name) }
    catch (cause) { if (mounted) showToast(cause instanceof WatchMutationError ? cause.message : '本机写入结果尚未核定；请在本机工作区核对，勿自动重试'); return }
    finally { if (mounted) writing.value = false }
    if (!mounted) return
    loadOne(code, name)
    importResults.value = importResults.value.filter(fund => fund.code !== code)
    showToast('已添加')
    void refreshItems(watch.items.filter(item => item.code === code))
  }

  async function saveToken() {
    try { watch.setToken(token.value); showToast(token.value ? '已保存 Token；云同步仍需明确启用' : '已清空 Token 并关闭同步') }
    catch { showToast('Token 保存失败，云同步保持关闭') }
  }
  async function changeLegacySync(enabled: boolean) {
    if (watch.authorityState !== 'legacy') return
    if (enabled) {
      try {
        await showConfirmDialog({ title: '启用旧版 Gist 同步？', message: '此操作授权把全部自选、账户持仓、份额、成本和目标权重上传至 GitHub Gist，并自动备份后续编辑。它不是新版私人存储，也不会生成已确认持仓版本。', confirmButtonText: '明确启用' })
      } catch { return }
    }
    if (!mounted || watch.authorityState !== 'legacy') return
    try { watch.setLegacySyncEnabled(enabled) }
    catch { showToast('同步设置保存失败，保持关闭') }
  }
  async function upload() {
    const success = await watch.manualUpload()
    if (mounted) showToast(success ? '旧版 Gist 已备份；不是新版确认版本' : '未上传：请检查授权、Token，或先下载合并')
  }
  async function download() {
    const success = await watch.manualDownload()
    if (mounted && success) await refresh()
    if (mounted) showToast(success ? '旧版 Gist 已下载；不是新版确认版本' : '未下载：请检查授权和 Token')
  }

  hydrateLocal()
  onMounted(refresh)
  return {
    watch, rows, estimates, loading, refreshing, decisionsLoading, decisionFilter, decisionSort, decisionRows,
    showSync, token, editingCode, editDisabled, holdingCaption, estimateText, displayChange, estimateMeta,
    refresh, remove, importShow, importQuery, importResults, importLoading, importError, onImportInput, doImport,
    saveToken, changeLegacySync, upload, download,
  }
}
