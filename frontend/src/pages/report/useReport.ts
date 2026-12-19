import { computed, ref, shallowRef, onBeforeUnmount, onMounted } from 'vue'
import { showToast } from 'vant'
import { useFundsStore } from '@/stores/funds'
import { fetchEstimate, type Estimate } from '@/utils/estimate'
import { templateInterpret } from '@/utils/interpret'
import { useFundMoves } from '../fund/useFundMoves'

export function useReport(code: string) {
  const funds = useFundsStore()
  const result = shallowRef<Awaited<ReturnType<typeof funds.analyze>>>()
  const detail = computed(() => result.value?.detail ?? null)
  const score = computed(() => result.value?.score ?? null)
  const signal = computed(() => result.value?.signal ?? null)
  const bt = computed(() => result.value?.backtest ?? null)
  const est = ref<Estimate | null>(null)
  const { primaryMove, estimateExpired, showModelLine, officialNav } = useFundMoves(detail, est)
  const loading = ref(true)
  const error = ref('')
  const busy = ref(false)
  const card = ref<HTMLElement>()
  const today = ref('')
  let version = 0
  let disposed = false

  async function load() {
    const request = ++version
    const active = () => !disposed && request === version
    loading.value = true
    error.value = ''
    est.value = null
    void fetchEstimate(code).then(e => { if (active()) est.value = e }).catch(() => {})
    try {
      // Reuse the same public observation as the detail page, including
      // on a direct visit. Never request a personal decision for a report.
      const report = await funds.analyze(code)
      if (!active()) return
      result.value = report
      today.value = new Date().toLocaleString('zh-CN', { hour12:false }).replace(/\//g, '-')
    } catch {
      if (active()) error.value = '暂时无法生成报告，请稍后重试'
    } finally { if (active()) loading.value = false }
  }
  onMounted(load)
  onBeforeUnmount(() => { disposed = true; version++ })

  const verdict = computed(() =>
    detail.value ? templateInterpret(detail.value, score.value, signal.value, bt.value).verdict : '',
  )
  const valSigText = computed(() => {
    const v = signal.value?.layers?.valuation
    if (!v) return ''
    if (v.source === 'index_pe_pb' && v.index_name && v.pe != null && v.pe_pct != null) {
      return '估值' + v.label + '（' + v.index_name + ' PE' + v.pe + ' 分位' + v.pe_pct + '%）'
    }
    return '估值' + v.label
  })

  async function exportReport(share = false) {
    const element = card.value
    if (busy.value || !element || disposed) return
    busy.value = true
    try {
      const { toBlob } = await import('html-to-image')
      if (disposed) return
      const blob = await toBlob(element, { pixelRatio:2, backgroundColor:'#ffffff', skipFonts:true })
      if (disposed) return
      if (!blob) throw new Error('No image')
      const file = new File([blob], '司南体检_' + (detail.value?.name || code) + '.png', { type:'image/png' })
      if (share && navigator.share && navigator.canShare?.({ files:[file] })) {
        await navigator.share({ files:[file], title:'司南基金 · 体检报告' })
        return
      }
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = file.name
      try { document.body.appendChild(link); link.click() }
      finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000) }
      showToast(share ? '当前设备不支持直接分享，已开始下载图片' : '已开始下载图片')
    } catch (cause) {
      if (disposed || (cause instanceof Error && cause.name === 'AbortError')) return
      showToast(share ? '分享失败，请尝试保存图片' : '导出失败，请重试')
    } finally { busy.value = false }
  }

  return { detail, score, signal, bt, est, loading, error, busy, card, today, verdict, valSigText,
    primaryMove, estimateExpired, showModelLine, officialNav, load, exportReport }
}
