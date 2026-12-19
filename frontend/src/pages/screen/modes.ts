import type { ScreenPresetId } from '@/utils/screener'

export type ScreenMode = 'rank' | 'basic' | 'manager' | 'nl'
export const RANK_TYPES = ['', '股票型', '混合型', '债券型', '指数型', 'QDII', 'FOF']
export const PRESETS: { id: ScreenPresetId; label: string }[] = [
  { id: '', label: '全部' },
  { id: 'broad', label: '宽基指数' },
  { id: 'sector', label: '行业主题' },
  { id: 'qdii', label: 'QDII' },
  { id: 'bond', label: '债基' },
]
export const SORTS = [
  { k: 'quality' as const, label: '综合质量' },
  { k: 'r1y' as const, label: '近1年' },
  { k: 'r3y' as const, label: '近3年' },
  { k: 'stable' as const, label: '低波动' },
  { k: 'r6m' as const, label: '近6月' },
  { k: 'r3m' as const, label: '近3月' },
  { k: 'ytd' as const, label: '今年来' },
  { k: 'fee' as const, label: '低费率' },
]
export type SortKey = (typeof SORTS)[number]['k']
