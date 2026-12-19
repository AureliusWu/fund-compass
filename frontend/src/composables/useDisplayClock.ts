import { onBeforeUnmount, onMounted, ref } from 'vue'

// Age visible observations without issuing a market request. Recheck as
// soon as a background tab or an installed PWA becomes visible again.
export function useDisplayClock() {
  const now = ref(Date.now())
  let timer: ReturnType<typeof setInterval> | undefined
  function sync() {
    clearInterval(timer)
    if (typeof document !== 'undefined' && document.hidden) return
    now.value = Date.now()
    timer = setInterval(() => { now.value = Date.now() }, 30_000)
  }
  onMounted(() => {
    if (typeof document !== 'undefined') document.addEventListener?.('visibilitychange', sync)
    sync()
  })
  onBeforeUnmount(() => {
    clearInterval(timer)
    if (typeof document !== 'undefined') document.removeEventListener?.('visibilitychange', sync)
  })
  return now
}
