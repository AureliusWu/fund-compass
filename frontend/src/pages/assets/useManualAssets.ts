import { computed, ref, watch as observe, onBeforeUnmount } from 'vue'
import { showConfirmDialog, showToast } from 'vant'
import { useWatchlistStore } from '@/stores/watchlist'
import type { OwnerPortfolioLocal } from '@/utils/ownerPortfolioLocal'
import type { AssetClass } from '@/utils/assetclass'
import { loadSnapshots } from '@/utils/snapshots'
import { getLegacySyncConsent, getLegacySyncGeneration, subscribeLegacySyncConsent } from '@/utils/cloud-consent'
import {
  getManualAssetStorageStatus, loadManualAssets, pullManualAssets, pushManualAssets,
  removeManualAsset, upsertManualAsset, type ManualAsset,
} from '@/utils/manualAssets'

export function useManualAssets() {
  const watch = useWatchlistStore()
  const localReadError = ref(false)
  const localAuthorityKnown = ref(false)
  const localAuthorityReady = computed(() => ['legacy', 'idb'].includes(watch.authorityState) && !watch.localStorageError)
  // Authority must be resolved before touching either legacy business slot. An
  // adopted IDB workspace must never silently mix in these independent LS files.
  const legacyManualAssets = ref<ManualAsset[]>([])
  const legacySnaps = ref<ReturnType<typeof loadSnapshots>>([])
  const isLegacy = computed(() => localAuthorityKnown.value && localAuthorityReady.value && watch.authorityState === 'legacy')
  const isPortfolio = computed(() => localAuthorityKnown.value && localAuthorityReady.value && watch.authorityState === 'idb'
    && ['v5', 'v6'].includes(watch.localSyncFormat ?? '') && watch.portfolioState != null)
  const manualAssets = computed(() => isPortfolio.value
    ? watch.portfolioState!.manual.filter(row => !row.deleted).map(row => ({ id: row.key, name: row.values.name,
      cls: row.values.cls, value: row.values.value, note: row.values.note ?? undefined, updated_at: row.updated_at }))
    : isLegacy.value ? legacyManualAssets.value : [])
  const portfolioCostUnknown = computed(() => isPortfolio.value && (manualAssets.value.length > 0
    || watch.activeHoldings.some(row => !row.deleted && row.position_kind === 'holding' && row.shares === 0 && row.cost == null)))
  const canEditManual = computed(() => (isLegacy.value || isPortfolio.value) && !watch.hasPendingLocalWorkspaceEdit)
  const manualShow = ref(false)
  const manualId = ref('')
  const manualName = ref('')
  const manualClass = ref<AssetClass>('现金')
  const manualValue = ref('')
  const manualNote = ref('')
  let manualPortfolioSource: OwnerPortfolioLocal | null = null
  const manualSyncing = ref(false)
  const manualStorageStatus = ref<ReturnType<typeof getManualAssetStorageStatus>>('idle')
  const manualStorageKnown = computed(() => isPortfolio.value || isLegacy.value
    && manualStorageStatus.value !== 'invalid' && manualStorageStatus.value !== 'storage-error')
  const manualSaving = ref(false)
  const legacySyncEnabled = ref(getLegacySyncConsent())
  const manualStatus = ref('正在核对资产权威存储，尚未读取独立资产文件')
  let disposed = false
  const unsubscribeConsent = subscribeLegacySyncConsent(consent => {
    legacySyncEnabled.value = consent
    if (!consent) manualStatus.value = '云同步已关闭，本地手工资产保留'
  })
  observe(() => [watch.authorityState, watch.localSyncFormat], () => {
    manualShow.value = false
    manualPortfolioSource = null
    if (!isLegacy.value) { legacyManualAssets.value = []; legacySnaps.value = [] }
  }, { flush: 'sync' })
  onBeforeUnmount(() => { disposed = true; unsubscribeConsent() })

  function readLocalAssets() {
    if (isLegacy.value) {
      legacyManualAssets.value = loadManualAssets()
      manualStorageStatus.value = getManualAssetStorageStatus()
      legacySnaps.value = loadSnapshots()
      manualStatus.value = '默认仅保存在本机，未同步到云端'
    } else {
      manualStatus.value = isPortfolio.value ? '共同工作区本机输入，尚未同步到云端'
        : '手工资产与历史尚未并入共同工作区；请先完成下方显式迁移'
    }
  }

  function openManual(asset?: { id: string; name: string; cls: AssetClass; value: number; note?: string }) {
    if (!canEditManual.value || manualSaving.value) return
    manualId.value = asset?.id || ''
    manualName.value = asset?.name || ''
    manualClass.value = asset?.cls || '现金'
    manualValue.value = asset ? String(asset.value) : ''
    manualNote.value = asset?.note || ''
    manualPortfolioSource = isPortfolio.value ? watch.portfolioState : null
    manualShow.value = true
  }

  function saveManual(): boolean | Promise<boolean> {
    if (!canEditManual.value || manualSaving.value) return false
    const raw = String(manualValue.value).trim()
    const value = raw === '' ? null : Number(raw)
    if (value == null || !Number.isFinite(value) || value < 0) {
      showToast('请填写有效的非负金额；空值不会按 0 保存')
      return false
    }
    if (isPortfolio.value) return savePortfolioManual(value)
    if (!isLegacy.value) return false
    const previous = legacyManualAssets.value
    const next = upsertManualAsset(previous, {
      id: manualId.value || undefined,
      name: manualName.value,
      cls: manualClass.value,
      value,
      note: manualNote.value,
    })
    manualStorageStatus.value = getManualAssetStorageStatus()
    if (next === previous) { showToast('本地保存失败，原记录保留，未同步'); return false }
    legacyManualAssets.value = next
    manualStatus.value = '已保存在本机，未同步到云端'
    showToast('已保存在本机，未同步')
    return true
  }

  async function savePortfolioManual(value: number): Promise<boolean> {
    if (!manualPortfolioSource || watch.portfolioState !== manualPortfolioSource) {
      showToast('共同工作区已变化；原表单未覆盖新记录，请重新打开后核对'); return false
    }
    manualSaving.value = true
    try {
      const key = manualId.value || `asset:${crypto.randomUUID()}`
      await watch.editPortfolio({ type: 'save_manual', key, values: { name: manualName.value.trim() || manualClass.value,
        cls: manualClass.value as '现金' | '权益' | '商品', value, note: manualNote.value.trim() || null }, updated_at: new Date().toISOString() })
      if (!disposed) { manualStatus.value = '已保存在共同工作区本机，未同步到云端'; showToast('已保存在本机，未同步') }
      return true
    } catch { if (!disposed) showToast('本机保存未核定；请手动核对原请求，不会自动重放'); return false }
    finally { if (!disposed) manualSaving.value = false }
  }

  async function delManual(id: string) {
    if (!canEditManual.value || manualSaving.value) return
    const assets = manualAssets.value
    const asset = assets.find(item => item.id === id)
    if (!asset) return
    const original = watch.portfolioState
    manualSaving.value = true
    try {
      await showConfirmDialog({
        title: '移出手工资产？',
        message: '将从本机资产中移出“' + asset.name + '”，金额 ' + asset.value.toLocaleString('zh-CN') + '。确认后才会修改记录。',
        confirmButtonText: '确认移出',
      })
    } catch { return }
    finally { manualSaving.value = false }
    if (disposed || !canEditManual.value) return
    if (watch.portfolioState !== original || assets !== manualAssets.value) {
      showToast('资产记录已变化，请重新核对后移出')
      return
    }
    if (isPortfolio.value) {
      manualSaving.value = true
      void watch.editPortfolio({ type: 'remove_manual', key: id, updated_at: new Date().toISOString() }).then(() => {
        if (!disposed) { manualStatus.value = '已在共同工作区保留删除标记，未同步到云端'; showToast('已在本机移出，删除标记保留') }
      }).catch(() => { if (!disposed) showToast('本机移出未核定；请手动核对原请求，不会自动重放') })
        .finally(() => { if (!disposed) manualSaving.value = false })
      return
    }
    if (!isLegacy.value) return
    const previous = legacyManualAssets.value
    const next = removeManualAsset(previous, id)
    manualStorageStatus.value = getManualAssetStorageStatus()
    if (next === previous) { showToast('本地保存失败，原记录保留，未同步'); return }
    legacyManualAssets.value = next
    manualStatus.value = '已在本机移出，未同步到云端'
  }

  async function uploadManual() {
    if (!isLegacy.value) { showToast('共同工作区禁止旧版 Gist 资产读写；原本机记录保留'); return }
    if (!getLegacySyncConsent()) { showToast('请先明确开启旧版云同步；本地数据未发送'); return }
    if (!watch.hasToken || manualSyncing.value) return
    const generation = getLegacySyncGeneration()
    const baseline = legacyManualAssets.value
    manualSyncing.value = true
    try {
      const success = await pushManualAssets(baseline)
      if (disposed || !isLegacy.value || generation !== getLegacySyncGeneration() || !getLegacySyncConsent()) return
      if (legacyManualAssets.value !== baseline) { showToast('本地记录已变化，当前草稿未确认云备份'); return }
      showToast(success ? '手工资产已上传' : '上传失败，请先下载合并后重试')
      if (success) manualStatus.value = '已上传旧版 Gist 云备份'
    }
    catch { if (!disposed) showToast('手工资产上传失败，本地记录保留') }
    finally { manualSyncing.value = false }
  }

  async function downloadManual() {
    if (!isLegacy.value) { showToast('共同工作区禁止旧版 Gist 资产读写；原本机记录保留'); return }
    if (!getLegacySyncConsent()) { showToast('请先明确开启旧版云同步；未下载或覆盖本地数据'); return }
    if (!watch.hasToken || manualSyncing.value) return
    const generation = getLegacySyncGeneration()
    const baseline = legacyManualAssets.value
    manualSyncing.value = true
    try {
      const cloud = await pullManualAssets()
      if (disposed || !isLegacy.value || generation !== getLegacySyncGeneration() || !getLegacySyncConsent()) return
      if (legacyManualAssets.value !== baseline) { showToast('本地记录已变化，迟到下载未应用，当前草稿未同步'); return }
      manualStorageStatus.value = getManualAssetStorageStatus()
      if (cloud) {
        legacyManualAssets.value = cloud
        showToast('旧版手工资产已下载合并；不是新版确认版本')
        manualStatus.value = '已合并旧版 Gist 云备份到本机；不是新版确认版本'
      } else showToast('未合并：本地记录已变化、云数据冲突或为空；原记录保留')
    } catch { if (!disposed) showToast('手工资产下载失败，本地记录保留') }
    finally { manualSyncing.value = false }
  }

  return {
    watch, localReadError, localAuthorityKnown, localAuthorityReady, isLegacy, isPortfolio, manualAssets,
    portfolioCostUnknown, canEditManual, manualShow, manualName, manualClass, manualValue, manualNote,
    manualSyncing, manualStorageStatus, manualStorageKnown, manualSaving, legacySyncEnabled, manualStatus,
    legacySnaps, readLocalAssets, openManual, saveManual, delManual, uploadManual, downloadManual,
  }
}
