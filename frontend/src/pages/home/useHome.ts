import { computed, onBeforeUnmount, onMounted, ref, watch as observe } from 'vue'
import { ApiError, getHealth, getV8Decision, type SignalResp, type V8DecisionResult } from '@/api/client'
import { useAppStore } from '@/stores/app'
import { useWatchlistStore } from '@/stores/watchlist'
import { useOwnerAnalysisStore } from '@/stores/ownerAnalysis'
import { ownerSession, ownerSessionGeneration } from '@/stores/ownerSession'
import { useFundsStore } from '@/stores/funds'
import type { HomeDecisionError } from '@/components/homeActionCenter'
import { getSourceSummary, recordSource, type SourceStatus } from '@/utils/resilience'
import type { TaskStatus } from '@/utils/taskStatus'
import { loadAlerts, markRead, markAllRead, dismissAlert, type Alert } from '@/utils/alert-inbox'
import { combineTemperature, sourceFreshness, visibleUnreadAlerts } from '@/utils/source-status'
import type { NavMove } from '@/utils/estimate'
import { temperatureLabel } from '@/utils/terminology'

export function useHome() {
  const app = useAppStore()
  const watch = useWatchlistStore()
  const ownerAnalysis = useOwnerAnalysisStore()
  const funds = useFundsStore()
  const backendOk = ref<boolean | null>(null)
  const healthText = ref('检查中')
  const sources = ref<SourceStatus[]>([])
  const tasks = ref<TaskStatus[]>([])
  const taskLoading = ref(false)
  const taskTarget = ref<HTMLElement>()
  const hydrating = ref(true)
  let retired = false
  let revision = 0
  let observer: IntersectionObserver | undefined
  const sigs = ref<Record<string, string>>({})
  const alerts = ref<Alert[]>(loadAlerts())
  const refreshing = ref(false)
  const v8Decisions = ref<V8DecisionResult[]>([])
  const v8Errors = ref<HomeDecisionError[]>([])
  const v8Requested = ref(watch.items.length)
  const v8Loading = ref(true)
  let v8RequestVersion = 0
  const SIGNAL_SNAPSHOT_KEY = 'sinan_signal_snapshot_v1'

  function loadSignalSnapshot(): Record<string, string> {
    try {
      const record = JSON.parse(localStorage.getItem(SIGNAL_SNAPSHOT_KEY) || '{}')
      return record && typeof record === 'object' && !Array.isArray(record) ? record : {}
    }
    catch { return {} }
  }

  // 温度统一表示“拥挤/回撤风险”：越高越热。偏多动作对应较低温，减仓信号对应高温。
  const SIG_WEIGHT: Record<string, number> = { 买入: 20, 定投: 40, 持有: 55, 减仓: 85, 观察: 50 }

  const watchTemp = computed(() => {
    const values = Object.values(sigs.value)
    return values.length
      ? Math.round(values.reduce((sum, signal) => sum + (SIG_WEIGHT[signal] ?? 45), 0) / values.length)
      : null
  })

  const dist = computed(() => {
    const result: Record<string, number> = { 买入: 0, 定投: 0, 持有: 0, 减仓: 0 }
    Object.values(sigs.value).forEach((signal) => { if (signal in result) result[signal]++ })
    return result
  })

  const combinedTemp = computed(() => {
    return combineTemperature(app.marketTemp?.status === 'unavailable' ? null : app.marketTemp?.score, watchTemp.value)
  })

  const tempLabel = computed(() => {
    return combinedTemp.value == null ? app.tempLoading ? '计算中' : '暂无数据' : temperatureLabel(combinedTemp.value)
  })

  const tempTone = computed(() => {
    const score = combinedTemp.value
    if (score == null) return 'unknown'
    return score <= 40 ? 'cool' : score <= 60 ? 'calm' : score <= 80 ? 'warm' : 'hot'
  })

  const visibleAlerts = computed(() => visibleUnreadAlerts(alerts.value))

  type Light = 'green' | 'yellow' | 'red'
  const statusLights = computed<{ label: string; state: Light; text: string; detail: string }[]>(() => {
    const failedSources = sources.value.filter((source) => !source.ok)
    const expiredSources = sources.value.filter((source) => sourceFreshness(source) === 'expired')
    const staleSources = sources.value.filter((source) => sourceFreshness(source) === 'stale')
    const sourceState: Light = !sources.value.length || staleSources.length
      ? 'yellow'
      : expiredSources.length === sources.value.length ? 'red' : expiredSources.length ? 'yellow' : 'green'
    const scheduled = tasks.value.filter(task => !task.manual)
    const failedTasks = scheduled.filter(task => !task.ok && task.status !== 'unknown')
    const unknown = !scheduled.length || scheduled.some(task => task.status === 'unknown')
    const taskState: Light = failedTasks.some(task => !task.stale) ? 'red' : unknown || failedTasks.length ? 'yellow' : 'green'
    return [
      { label: '服务', state: backendOk.value == null ? 'yellow' : backendOk.value ? 'green' : 'red', text: backendOk.value ? '正常' : backendOk.value == null ? '检查中' : '异常', detail: healthText.value },
      { label: '数据', state: sourceState, text: !sources.value.length ? '待核验' : sourceState === 'green' ? '正常' : sourceState === 'yellow' ? '降级' : '异常', detail: [...new Set([...failedSources, ...staleSources, ...expiredSources])].map((source) => source.label).join('、') || (sources.value.length ? '公开数据源正常' : '暂无数据源记录') },
      { label: '任务', state: taskState, text: taskLoading.value ? '检查中' : taskState === 'red' ? '异常' : unknown ? '待核验' : taskState === 'yellow' ? '延迟' : '正常', detail: failedTasks.map((task) => task.label).join('、') || (unknown ? '未取得全部调度记录' : '定时任务正常') },
    ]
  })

  async function loadWatchSignals(items: typeof watch.items, valid: () => boolean) {
    const previous = loadSignalSnapshot()
    const current: Record<string, SignalResp> = {}
    const signals: Record<string, string> = {}
    sigs.value = {}
    if (!items.length) return
    const [{ fetchEstimates, isOverseasLike, latestNavMove }, { alertFundTypeOrName, runAllChecks }] = await Promise.all([
      import('@/utils/estimate'), import('@/utils/alerts'),
    ])
    if (!valid()) return
    const [estimates] = await Promise.all([
      fetchEstimates(items.map(item => item.code)),
      Promise.allSettled(items.map(async item => {
        const signal = await funds.signal(item.code)
        current[item.code] = signal
        signals[item.code] = signal.signal
      })),
    ])
    if (!valid()) return
    sigs.value = signals
    try { localStorage.setItem(SIGNAL_SNAPSHOT_KEY, JSON.stringify(signals)) } catch { /* storage unavailable */ }
    const navMoves: Record<string, NavMove | null> = {}
    const typeNames: Record<string, string | null> = {}
    await Promise.all(items.map(async (item) => {
      const estimate = estimates.get(item.code) ?? null
      const typeOrName = alertFundTypeOrName(current[item.code]?.type, item.name, estimate)
      typeNames[item.code] = typeOrName
      if (!isOverseasLike(typeOrName, estimate)) return
      try {
        const detail = await funds.detail(item.code)
        typeNames[item.code] = alertFundTypeOrName(
          current[item.code]?.type,
          detail.type || detail.name || item.name,
          estimate,
        )
        navMoves[item.code] = latestNavMove(detail.nav_history)
      } catch { navMoves[item.code] = null }
    }))

    if (!valid()) return
    await runAllChecks(items.map((item) => ({
      code: item.code,
      name: item.name || item.code,
      prevSignal: previous[item.code],
      currentSignal: current[item.code],
      estimate: estimates.get(item.code) ?? null,
      navMove: navMoves[item.code] ?? null,
      typeOrName: typeNames[item.code],
    }))).then((newAlerts) => {
      if (valid() && newAlerts.length) alerts.value = loadAlerts()
    })
  }

  async function loadV8ActionCenter() {
    const requestVersion = ++v8RequestVersion
    const items = [...watch.items]
    v8Requested.value = items.length
    v8Decisions.value = []
    v8Errors.value = []
    v8Loading.value = true

    if (!items.length) {
      v8Loading.value = false
      return
    }

    await Promise.all(items.map(async (item) => {
      try {
        const decision = await getV8Decision(item.code)
        if (requestVersion !== v8RequestVersion) return
        v8Decisions.value = [...v8Decisions.value, decision]
      } catch (error) {
        if (requestVersion !== v8RequestVersion) return
        const kind = error instanceof ApiError && error.kind === 'redacted' ? 'redacted'
          : error instanceof ApiError && error.kind === 'http' && error.status === 404
          ? 'missing'
          : 'failed'
        v8Errors.value = [...v8Errors.value, {
          code: item.code,
          name: item.name,
          kind,
        }]
      }
    }))

    if (requestVersion === v8RequestVersion) v8Loading.value = false
  }

  observe(ownerSessionGeneration, () => {
    v8RequestVersion++
    v8Decisions.value = []
    v8Errors.value = watch.items.map(item => ({ code: item.code, name: item.name, kind: 'redacted' }))
    v8Requested.value = watch.items.length
    v8Loading.value = false
    if (ownerSession.value) void loadV8ActionCenter()
  }, { flush: 'sync' })

  const codes = computed(() => watch.items.map(item => item.code).join(','))
  let watchVersion = 0
  async function analyzeCurrent() {
    const version = ++watchVersion
    const key = codes.value
    const valid = () => !retired && version === watchVersion && key === codes.value
    await Promise.allSettled([loadWatchSignals([...watch.items], valid), loadV8ActionCenter()])
  }
  observe(codes, () => {
    if (!hydrating.value) void analyzeCurrent()
  })
  async function refreshWatchHome(force: boolean, request: number) {
    hydrating.value = true
    try { await watch.load(force) } catch { /* keep the local watchlist */ }
    if (retired || request !== revision) return
    hydrating.value = false
    await analyzeCurrent()
  }

  async function refreshBackend(request: number) {
    try {
      const result = await getHealth()
      if (retired || request !== revision) return
      backendOk.value = true
      healthText.value = `API ${result.version}`
      recordSource('backend', '后端 API', true)
    } catch {
      if (retired || request !== revision) return
      backendOk.value = false
      healthText.value = '后端未连接'
      recordSource('backend', '后端 API', false)
    }
  }

  async function refreshTasks(force: boolean) {
    observer?.disconnect()
    if (retired || taskLoading.value) return
    taskLoading.value = true
    try {
      const { fetchTaskStatuses } = await import('@/utils/taskStatus')
      if (!retired) tasks.value = await fetchTaskStatuses(force)
    }
    catch { tasks.value = [] }
    finally { taskLoading.value = false }
  }
  async function refreshHome(force = false) {
    const request = ++revision
    await Promise.allSettled([
      refreshBackend(request),
      app.loadMarketTemp(force),
      refreshWatchHome(force, request),
      force ? refreshTasks(true) : undefined,
    ])
    if (retired || request !== revision) return
    sources.value = getSourceSummary()
    refreshing.value = false
  }

  function onMarkAllRead() {
    markAllRead()
    alerts.value = loadAlerts()
  }

  function onMarkOne(id: string) {
    markRead(id)
    alerts.value = loadAlerts()
  }

  function onDismiss(id: string) {
    dismissAlert(id)
    alerts.value = loadAlerts()
  }

  onMounted(() => {
    void refreshHome(false)
    // The service checks are below the fold. Do not compete with the
    // watchlist or request all workflows on a short visit.
    if (typeof IntersectionObserver !== 'undefined' && taskTarget.value) {
      observer = new IntersectionObserver(entries => {
        if (!retired && entries.some(e => e.isIntersecting)) void refreshTasks(false)
      }, { rootMargin: '120px' })
      observer.observe(taskTarget.value)
    } else void refreshTasks(false)
  })
  onBeforeUnmount(() => {
    retired = true
    v8RequestVersion++
    observer?.disconnect()
  })
  return {
    app, watch, ownerAnalysis, hydrating, taskTarget, refreshing, refreshHome, visibleAlerts, onMarkAllRead,
    onDismiss, onMarkOne, combinedTemp, tempTone, tempLabel, watchTemp, dist, statusLights,
    v8Decisions, v8Errors, v8Requested, v8Loading,
  }
}
