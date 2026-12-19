import { computed, onBeforeUnmount, ref } from 'vue'
import { WatchMutationError } from '@/utils/holding-editor'
import { showToast } from 'vant'
import { useWatchlistStore } from '@/stores/watchlist'

export function useWatchToggle() {
  const watch = useWatchlistStore()
  const watchWriting = ref(false)
  const watchDisabled = computed(() => watchWriting.value || !['legacy', 'idb'].includes(watch.authorityState) || watch.localStorageError)
  let pageMounted = true
  onBeforeUnmount(() => { pageMounted = false })
  async function toggleWatch(code: string, name: string) {
    if (watchDisabled.value) return
    watchWriting.value = true
    try {
      await watch.toggle(code, name)
      if (pageMounted) showToast(watch.has(code) ? '已加入自选' : '已移出自选')
    } catch (error) {
      if (!pageMounted) return
      showToast(error instanceof WatchMutationError && error.code === 'requires-confirmation'
        ? '该基金包含持仓或多个账户，请到“我的自选”核对后移除'
        : '写入结果尚未核定，请在本机工作区核对，勿自动重试')
    } finally { if (pageMounted) watchWriting.value = false }
  }
  return { watch, watchDisabled, toggleWatch }
}
