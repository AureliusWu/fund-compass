import { onBeforeUnmount, onMounted, ref } from 'vue'

const day = 86_400_000
const cst = 8 * 3_600_000

// Re-evaluate dated snapshots after midnight, including sleeping PWA windows.
export function useBeijingDay() {
  const now = ref(Date.now())
  let timer: ReturnType<typeof setTimeout>
  function update() {
    clearTimeout(timer)
    now.value = Date.now()
    timer = setTimeout(update, day - ((now.value + cst) % day) + 1)
  }
  onMounted(() => {
    update()
    if (typeof document !== 'undefined') document.addEventListener?.('visibilitychange', update)
  })
  onBeforeUnmount(() => {
    clearTimeout(timer)
    if (typeof document !== 'undefined') document.removeEventListener?.('visibilitychange', update)
  })
  return now
}
