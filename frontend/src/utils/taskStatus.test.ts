import { describe, expect, it, vi } from 'vitest'

import { normalizeTaskStatus, fetchTaskStatuses, SCHEDULED_TASKS, type TaskConfig } from './taskStatus'

const cfg: TaskConfig = {
  id: 'estimate-push',
  label: '估值推送',
  workflow: 'manual-estimate-push.yml',
  cadence: '人工应急',
  staleHours: 72,
}

const NOW = Date.parse('2026-07-04T08:00:00Z')

describe('normalizeTaskStatus', () => {
  it('成功且未过期为 ok', () => {
    const s = normalizeTaskStatus(cfg, {
      status: 'completed',
      conclusion: 'success',
      updated_at: '2026-07-04T07:30:00Z',
      html_url: 'https://example.test/run',
    }, NOW)
    expect(s.ok).toBe(true)
    expect(s.stale).toBe(false)
    expect(s.ageMinutes).toBe(30)
    expect(s.note).toBe('最近成功')
  })

  it('成功但超过 staleHours 标记过期', () => {
    const s = normalizeTaskStatus(cfg, {
      status: 'completed',
      conclusion: 'success',
      updated_at: '2026-06-30T07:30:00Z',
    }, NOW)
    expect(s.ok).toBe(false)
    expect(s.stale).toBe(true)
    expect(s.note).toBe('最近成功，但可能过期')
  })

  it('失败结论不是 ok', () => {
    const s = normalizeTaskStatus(cfg, {
      status: 'completed',
      conclusion: 'failure',
      updated_at: '2026-07-04T07:50:00Z',
    }, NOW)
    expect(s.ok).toBe(false)
    expect(s.stale).toBe(false)
    expect(s.note).toBe('最近运行失败')
  })

  it('无运行记录返回 unknown', () => {
    const s = normalizeTaskStatus(cfg, null, NOW)
    expect(s.status).toBe('unknown')
    expect(s.ok).toBe(false)
    expect(s.stale).toBe(true)
    expect(s.note).toBe('暂无运行记录')
  })

  it('人工工作流不因长时间未运行而误报过期', () => {
    const manual = { ...cfg, staleHours: 0, manual: true }
    const s = normalizeTaskStatus(manual, null, NOW)
    expect(s.stale).toBe(false)
    expect(s.note).toBe('按需手动运行')
  })

  it('current manual contract queries workflow_dispatch instead of old schedules', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ workflow_runs: [] }),
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.resetModules()
    const { fetchTaskStatuses } = await import('./taskStatus')

    await fetchTaskStatuses(true)

    const urls = fetchMock.mock.calls.map(([url]) => String(url))
    expect(urls.find((url) => url.includes('manual-estimate-push.yml'))).toContain('event=workflow_dispatch')
    expect(urls.find((url) => url.includes('notify.yml'))).toContain('event=workflow_dispatch')
    expect(urls.some((url) => url.includes('calibrate-strategy.yml'))).toBe(true)
    expect(urls.some((url) => url.includes('fund-universe.yml'))).toBe(true)
    expect(urls.some((url) => url.includes('ci.yml'))).toBe(true)
    expect(urls.some((url) => url.includes('deploy.yml'))).toBe(false)
    expect(urls.some((url) => url.includes('post-deploy-smoke.yml'))).toBe(false)
    for (const workflow of [
      'enrich-holdings.yml', 'enrich-managers.yml', 'calibrate-strategy.yml',
      'fund-universe.yml', 'overseas-accuracy.yml',
    ]) {
      expect(urls.find((url) => url.includes(workflow))).toContain('event=schedule')
    }
    expect(urls.find((url) => url.includes('ci.yml'))).not.toContain('event=')
    vi.unstubAllGlobals()
  })
})


it('keeps a missing manual run separate from a failed request and shares overlapping reads', async () => {
  const fetch = vi.fn(async (url:string) => {
    if (url.includes('notify.yml')) throw new Error('offline')
    return { ok:true, json:async () => ({ workflow_runs:[] }) }
  })
  const write = vi.fn()
  vi.stubGlobal('fetch', fetch)
  vi.stubGlobal('localStorage', { getItem:() => null, setItem:write })
  try {
    const [one,two] = await Promise.all([fetchTaskStatuses(true),fetchTaskStatuses()])
    expect(one).toEqual(two)
    expect(fetch).toHaveBeenCalledTimes(SCHEDULED_TASKS.length)
    expect(one.find(t => t.id === 'signal-notify')).toMatchObject({ manual:true, note:'状态暂不可用' })
    expect(one.find(t => t.id === 'estimate-push')).toMatchObject({ manual:true, note:'按需手动运行' })
    expect(write).not.toHaveBeenCalled()
  } finally { vi.unstubAllGlobals() }
})

it('discards invalid clocks and uses a known workflow URL when a run link is not trusted', () => {
  for (const updated_at of ['invalid','2026-07-05T00:00:00Z']) {
    const result = normalizeTaskStatus(cfg, {
      updated_at, status:'completed', conclusion:'success', html_url:'https://example.test/other',
    }, NOW)
    expect(result.ageMinutes).toBeNull()
    expect(result.ok).toBe(false)
    expect(result.url).toBe('https://github.com/AureliusWu/fund-compass/actions/workflows/manual-estimate-push.yml')
  }
})
