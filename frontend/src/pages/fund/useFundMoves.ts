import { computed, type Ref } from 'vue'
import type { FundDetail } from '@/api/client'
import { useDisplayClock } from '@/composables/useDisplayClock'
import { estimateDataFreshness, latestNavMove, preferredDailyMove, type Estimate } from '@/utils/estimate'

export function useFundMoves(detail: Ref<FundDetail | null>, est: Ref<Estimate | null>) {
  const now = useDisplayClock()
  const navMove = computed(() => latestNavMove(detail.value?.nav_history))
  const category = computed(() => detail.value?.type || detail.value?.name)
  const primaryMove = computed(() => preferredDailyMove(est.value, navMove.value, category.value, now.value))
  const estimateExpired = computed(() =>
    est.value != null && est.value.status !== 'unavailable'
    && primaryMove.value == null && estimateDataFreshness(est.value, now.value) === 'expired',
  )
  const modelMove = computed(() => est.value?.kind === 'overseas_model'
    ? preferredDailyMove(est.value, null, category.value, now.value)
    : null)
  const showModelLine = computed(() =>
    primaryMove.value?.label === '净' && modelMove.value != null
    && est.value?.estChange != null && est.value?.estNav != null,
  )
  const usingNav = computed(() => navMove.value && primaryMove.value?.date === navMove.value.date)
  const officialNav = computed(() => usingNav.value ? navMove.value?.nav : est.value?.valueNav)
  const baseDate = computed(() => usingNav.value ? navMove.value?.prevDate : est.value?.baseNavDate)
  return { primaryMove, estimateExpired, showModelLine, officialNav, baseDate }
}
