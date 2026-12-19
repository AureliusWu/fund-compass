export const pictograms = {
  overview: 'M4 3h5a1 1 0 0 1 1 1v6H3V4a1 1 0 0 1 1-1ZM14 3h6a1 1 0 0 1 1 1v4h-7ZM3 14h7v7H4a1 1 0 0 1-1-1ZM14 12h7v8a1 1 0 0 1-1 1h-6Z',
  screen: 'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M11 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0M17 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0M11 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  star: 'M12 2.8l2.84 5.75 6.35.92-4.6 4.48 1.09 6.33L12 17.29l-5.68 2.99 1.09-6.33-4.6-4.48 6.35-.92Z',
  assets: 'M20 8V6a2 2 0 0 0-2-2H5a2 2 0 1 0 0 4h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V6m18 6h-5a2 2 0 1 0 0 4h5',
  compare: 'M12 3v18M3 7h5v12H3zM16 5h5v14h-5z',
  history: 'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2',
  lab: 'M9 3h6m-5 0v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3m-7 12h10',
  pie: 'M10 3a9 9 0 1 0 11 11H10ZM14 2v8h8a9 9 0 0 0-8-8Z',
  target: 'M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 6-6m0 0V2l-3 3v4h4l3-3Z',
  book: 'M12 6q-4-3-10-1v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  pulse: 'M2 12h5l3-8 4 16 3-8h5',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4M18 18l1 1M5 19l1.4-1.4M18 6l1-1',
  moon: 'M21 13A9 9 0 0 1 11 3a9.2 9.2 0 1 0 10 10Z',
  menu: 'M4 6h16M4 12h16M4 18h16',
  more: 'M5 11a1 1 0 1 1 0 2 1 1 0 1 1 0-2m7 0a1 1 0 1 1 0 2 1 1 0 1 1 0-2m7 0a1 1 0 1 1 0 2 1 1 0 1 1 0-2',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  chevron: 'm9 6 6 6-6 6',
  close: 'M6 6l12 12M6 18 18 6',
  plus: 'M12 4v16m-8-8h16',
  date: 'M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3Zm2-3v6m8-6v6M3 11h18',
  refresh: 'M20 11a8 8 0 0 0-14-4l-2 3m0-6v6h6m-6 3a8 8 0 0 0 14 4l2-3m0 6v-6h-6',
  chart: 'M3 19h18M6 15v-4m6 4V5m6 10V8',
  folder: 'M3 7a2 2 0 0 1 2-2h4l3 3h7q2 0 2 2v8q0 2-2 2H5q-2 0-2-2Z',
  trend: 'M3 17l6-6 4 4 8-9m-6 0h6v6',
  check: 'm4 12 5 5L20 6',
  down: 'm5 9 7 7 7-7',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5m0-9v.3',
}
export type Glyph = keyof typeof pictograms
export interface Destination { to: string; label: string; icon: Glyph; short?: string }
export const primary: Destination[] = [
  { to: '/', label: '市场概览', icon: 'overview', short: '首页' },
  { to: '/screen', label: '基金筛选', icon: 'screen', short: '选基' },
  { to: '/watch', label: '我的自选', icon: 'star', short: '自选' },
]
export const tools: Destination[] = [
  { to: '/assets', label: '我的资产', icon: 'assets' },
  { to: '/compare', label: '基金对比', icon: 'compare' },
  { to: '/backtest', label: '回测实验室', icon: 'history' },
  { to: '/portfolio-lab', label: '组合实验室', icon: 'lab' },
  { to: '/lookthrough', label: '持仓穿透', icon: 'pie' },
  { to: '/outcomes', label: '实盘验证', icon: 'target' },
  { to: '/story', label: '数据故事', icon: 'book' },
]
export const system: Destination = { to: '/operations', label: '运行状态', icon: 'pulse' }
