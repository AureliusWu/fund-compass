import { computed, onBeforeUnmount, ref, shallowRef, type Ref } from 'vue'
import type { ScreenMode } from './modes'
import { useRoute } from 'vue-router'
import { loadManagerDataset, managerSnapshotFreshness, type Manager, type ManagerDataset } from '@/utils/managers'

export function useManagers(mode: Ref<ScreenMode>, q: Ref<string>) {
  const route = useRoute()
  const managersAll = shallowRef<Manager[]>([])
  const managerDataset = shallowRef<ManagerDataset | null>(null)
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
      if (route.query.mode === 'manager' && route.query.q === q.value.trim()) {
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
    if (managerId && route.query.q === k) return managersAll.value.filter((manager) => manager.id === managerId)
    return managersAll.value.filter((m) => m.name.includes(k) || m.company.includes(k)).slice(0, 30)
  })

  return { managerDataset, managerAge, mgrLoading, mgrErr, expanded, cancelManagerLoad, ensureManagers, managerResults }
}
