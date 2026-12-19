import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  getHealth,
  normalizeWorkerRuntime,
  type Health,
  type WorkerCronReason,
  type WorkerCronResult,
  type WorkerHealth,
} from '@/api/client'
import { fetchTaskStatuses, type TaskStatus } from '@/utils/taskStatus'

import { requestJson } from '@/api/request'

export function useOperations() {
  const backend = ref<Health | null>(null)
  const worker = ref<WorkerHealth | null>(null)
  const tasks = ref<TaskStatus[]>([])
  const backendLoading = ref(true)
  const workerLoading = ref(true)
  const tasksLoading = ref(true)
  const loading = computed(() => backendLoading.value || workerLoading.value || tasksLoading.value)
  const failed = computed(() => [
    !backendLoading.value && !backend.value && '后端',
    !workerLoading.value && !worker.value && '推送服务',
    !tasksLoading.value && (!tasks.value.length || tasks.value.some(t => t.note === '状态暂不可用')) && '任务记录',
  ].filter(Boolean).join('、'))
  const WORKER_HEALTH = (import.meta.env.VITE_WORKER_HEALTH as string) || 'https://sinan-estimate-push.ligugu69.workers.dev/health'
  const text = (value: unknown) => value == null || value === '' ? '暂无记录' : String(value)

  const CRON_RESULT_LABELS: Record<WorkerCronResult, string> = {
    sent: '已发送',
    sent_with_warning: '已发送（有警示）',
    skipped: '已跳过',
    failed: '失败',
  }
  const CRON_REASON_LABELS: Record<WorkerCronReason, string> = {
    weekend: '非交易日',
    empty_watchlist: '自选为空',
    already_sent: '今日已发送',
    no_fresh_estimate: '无新鲜估值',
    official_nav_only: '仅有正式净值',
    no_publishable_intraday: '无可发布盘中估值',
    notification_already_claimed: '通知已被其他运行领取',
  }

  const normalizedWorkerRuntime = computed(() => normalizeWorkerRuntime(worker.value?.runtime))
  const lastCronAt = computed(() => normalizedWorkerRuntime.value.lastCronAt)
  const lastCronResult = computed(() => normalizedWorkerRuntime.value.lastCronResult)
  const lastAttemptAt = computed(() => normalizedWorkerRuntime.value.lastAttemptAt)
  const legacyCronContract = computed(() => normalizedWorkerRuntime.value.legacyCronContract)
  const cronResultText = computed(() => {
    const result = lastCronResult.value
    if (!worker.value) return '状态未知'
    if (!result) return '暂无自然调度记录'
    return result === 'not_sent' ? '尚未发送' : CRON_RESULT_LABELS[result] ?? result
  })
  const cronReasonText = computed(() => {
    const runtime = normalizedWorkerRuntime.value
    if (legacyCronContract.value) return '兼容旧 Worker 字段'
    const reason = runtime.lastCronReason
    if (reason) return CRON_REASON_LABELS[reason] ?? reason
    if (runtime.lastCronResult === 'failed') return '详情见最近错误'
    if (runtime.lastCronResult === 'sent_with_warning') return '详情见最近警示'
    return ''
  })

  let version = 0
  let controller: AbortController | undefined
  function load(force = false) {
    const request = ++version
    const active = () => request === version
    controller?.abort()
    controller = new AbortController()
    backend.value = worker.value = null
    tasks.value = []
    backendLoading.value = workerLoading.value = tasksLoading.value = true
    void getHealth().then(value => { if (active()) backend.value = value })
      .catch(() => {}).finally(() => { if (active()) backendLoading.value = false })
    void requestJson<WorkerHealth>(WORKER_HEALTH, { signal:controller.signal }, 8000)
      .then(value => { if (active()) worker.value = value })
      .catch(() => {}).finally(() => { if (active()) workerLoading.value = false })
    void fetchTaskStatuses(force).then(values => { if (active()) tasks.value = values })
      .catch(() => {}).finally(() => { if (active()) tasksLoading.value = false })
  }
  onMounted(() => load())
  onBeforeUnmount(() => { version++; controller?.abort() })

  return { backend, worker, tasks, text, loading, backendLoading, workerLoading, tasksLoading, failed,
    cronResultText, cronReasonText, lastCronAt, lastCronResult, lastAttemptAt, load }
}
