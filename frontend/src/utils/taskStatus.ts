export interface TaskConfig {
  id: string
  label: string
  workflow: string
  cadence: string
  staleHours: number
  manual?: boolean
  event?: string
}

export interface TaskStatus {
  manual?: boolean
  id: string
  label: string
  cadence: string
  workflow: string
  status: string
  conclusion: string | null
  url: string
  updatedAt: string | null
  ageMinutes: number | null
  ok: boolean
  stale: boolean
  note: string
}

interface WorkflowRun {
  status?: string
  conclusion?: string | null
  html_url?: string
  updated_at?: string | null
  run_started_at?: string | null
  created_at?: string | null
}

const REPO = 'AureliusWu/fund-compass'
const conclusionLabels = new Map([
  ['failure', '最近运行失败'], ['cancelled', '最近运行已取消'], ['skipped', '最近运行已跳过'],
  ['timed_out', '最近运行超时'], ['action_required', '等待人工处理'], ['neutral', '中性结果'],
  ['stale', '运行已过期'], ['startup_failure', '启动失败'],
])
const TASK_CACHE_KEY = 'sinan_task_status_v2'
const TASK_CACHE_TTL = 10 * 60 * 1000

export const SCHEDULED_TASKS: TaskConfig[] = [
  { id: 'enrich', label: '持仓与选基富集', workflow: 'enrich-holdings.yml', cadence: '每周一 09:00', staleHours: 8 * 24, event: 'schedule' },
  { id: 'managers', label: '经理富集', workflow: 'enrich-managers.yml', cadence: '每周一 09:20', staleHours: 8 * 24, event: 'schedule' },
  { id: 'calibration', label: '策略校准', workflow: 'calibrate-strategy.yml', cadence: '每周一 09:40', staleHours: 8 * 24, event: 'schedule' },
  { id: 'universe', label: '基金全集', workflow: 'fund-universe.yml', cadence: '每周一 10:20', staleHours: 8 * 24, event: 'schedule' },
  { id: 'overseas-accuracy', label: '海外精度', workflow: 'overseas-accuracy.yml', cadence: '交易日实际运行时取证', staleHours: 72, event: 'schedule' },
  { id: 'release', label: '主分支 CI 检查', workflow: 'ci.yml', cadence: '主分支更新后', staleHours: 30 * 24 },
  { id: 'estimate-push', label: '估值推送', workflow: 'manual-estimate-push.yml', cadence: '人工应急', staleHours: 0, manual: true, event: 'workflow_dispatch' },
  { id: 'signal-notify', label: '信号通知', workflow: 'notify.yml', cadence: '人工应急', staleHours: 0, manual: true, event: 'workflow_dispatch' },
]

function cacheGet(): TaskStatus[] | null {
  try {
    const raw = localStorage.getItem(TASK_CACHE_KEY)
    if (!raw) return null
    const data = JSON.parse(raw)
    if (!Number.isFinite(data?.t) || data.t > Date.now() || Date.now() - data.t > TASK_CACHE_TTL
      || !Array.isArray(data.v) || data.v.length !== SCHEDULED_TASKS.length
      || !SCHEDULED_TASKS.every((c, i) => data.v[i]?.id === c.id && data.v[i].workflow === c.workflow)) return null
    return SCHEDULED_TASKS.map((config, i) => {
      const row: TaskStatus = data.v[i]
      return normalizeTaskStatus(config, row.status === 'unknown' ? null : {
        status: row.status, conclusion: row.conclusion, updated_at: row.updatedAt, html_url: row.url,
      })
    })
  } catch { return null }
}

function cacheSet(value: TaskStatus[]): void {
  try { localStorage.setItem(TASK_CACHE_KEY, JSON.stringify({ t: Date.now(), v: value })) } catch { /* ignore */ }
}

export function normalizeTaskStatus(config: TaskConfig, run: WorkflowRun | null, now = Date.now()): TaskStatus {
  if (!run) {
    return {
      manual: !!config.manual,
      id: config.id,
      label: config.label,
      cadence: config.cadence,
      workflow: config.workflow,
      status: 'unknown',
      conclusion: null,
      url: `https://github.com/${REPO}/actions/workflows/${config.workflow}`,
      updatedAt: null,
      ageMinutes: null,
      ok: false,
      stale: !config.manual,
      note: config.manual ? '按需手动运行' : '暂无运行记录',
    }
  }

  const observed = run.updated_at || run.run_started_at || run.created_at || null
  const updatedAt = observed && Number.isFinite(Date.parse(observed)) ? observed : null
  const timestamp = updatedAt ? Date.parse(updatedAt) : NaN
  const ageMinutes = Number.isFinite(timestamp) && timestamp <= now + 300_000
    ? Math.max(0, Math.round((now - timestamp) / 60000)) : null
  const stale = ageMinutes == null || (!config.manual && ageMinutes > config.staleHours * 60)
  const status = run.status || 'unknown'
  const conclusion = run.conclusion ?? null
  const completedOk = status === 'completed' && conclusion === 'success'
  const runningOk = status === 'queued' || status === 'in_progress'
  const ok = (completedOk || runningOk) && !stale
  const note = runningOk
    ? (stale ? '运行记录可能过期' : status === 'queued' ? '排队中' : '运行中')
    : conclusion === 'success'
      ? (stale ? '最近成功，但可能过期' : '最近成功')
      : conclusionLabels.get(conclusion || '') ?? '状态未知'

  return {
    manual: !!config.manual,
    id: config.id,
    label: config.label,
    cadence: config.cadence,
    workflow: config.workflow,
    status,
    conclusion,
    url: (typeof run.html_url === 'string' && /^https:\/\/github\.com\/AureliusWu\/fund-compass\/actions\/runs\/\d+(?:\/attempts\/\d+)?$/.test(run.html_url) && run.html_url) || `https://github.com/${REPO}/actions/workflows/${config.workflow}`,
    updatedAt,
    ageMinutes,
    ok,
    stale,
    note,
  }
}

async function fetchTask(config: TaskConfig): Promise<TaskStatus> {
  const query = new URLSearchParams({ branch: 'main', per_page: '1' })
  if (config.event) query.set('event', config.event)
  const url = `https://api.github.com/repos/${REPO}/actions/workflows/${config.workflow}/runs?${query}`
  const res = await fetch(url, {
    headers: { Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(6000),
  })
  if (!res.ok) throw new Error(`GitHub Actions ${res.status}`)
  const data = await res.json()
  const run = Array.isArray(data?.workflow_runs) ? data.workflow_runs[0] : null
  return normalizeTaskStatus(config, run)
}


let pending: Promise<TaskStatus[]> | undefined
export async function fetchTaskStatuses(force = false): Promise<TaskStatus[]> {
  if (pending) return pending
  if (!force) {
    const cached = cacheGet()
    if (cached) return cached
  }
  pending = queryTasks().finally(() => { pending = undefined })
  return pending
}

async function queryTasks(): Promise<TaskStatus[]> {
  const settled = await Promise.allSettled(SCHEDULED_TASKS.map(fetchTask))
  const statuses = settled.map((r, i) => (
    r.status === 'fulfilled'
      ? r.value
      : { ...normalizeTaskStatus(SCHEDULED_TASKS[i], null), note:'状态暂不可用' }
  ))
  if (settled.every(result => result.status === 'fulfilled')) cacheSet(statuses)
  return statuses
}
