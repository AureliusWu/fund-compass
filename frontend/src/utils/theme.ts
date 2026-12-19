const KEY = 'sinan_theme'
export type Theme = 'light' | 'dark'
let local: Theme | null = null

function stored(): Theme | null {
  try {
    const t = localStorage.getItem(KEY)
    return t === 'dark' || t === 'light' ? t : null
  } catch { return null }
}
export function getTheme(): Theme {
  return local ?? stored() ?? (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
}
export function applyTheme(t: Theme): void {
  document.documentElement.dataset.theme = t
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#182628' : '#ffffff')
  window.dispatchEvent(new Event('compass-theme'))
}
export function setTheme(t: Theme): void {
  local = t
  try { localStorage.setItem(KEY,t) } catch { /* session-only choice */ }
  applyTheme(t)
}
export function toggleTheme(): Theme {
  const next = getTheme() === 'dark' ? 'light' : 'dark'
  setTheme(next)
  return next
}
export function initTheme(): void {
  applyTheme(getTheme())
  window.matchMedia?.('(prefers-color-scheme: dark)')?.addEventListener?.('change', () => {
    if (!local && !stored()) applyTheme(getTheme())
  })
  window.addEventListener('storage', event => {
    if (event.key !== KEY && event.key !== null) return
    local = null
    applyTheme(getTheme())
  })
}
