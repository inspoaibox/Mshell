export type AppColorTheme = 'light' | 'dark' | 'auto'
export type AppAppearance = 'modern' | 'terminal' | 'minimal' | 'aurora'

const COLOR_THEME_CLASSES = ['dark', 'light-theme']
const APPEARANCE_CLASSES = [
  'app-appearance-modern',
  'app-appearance-terminal',
  'app-appearance-minimal',
  'app-appearance-aurora'
]

const DARK_MODE_QUERY = '(prefers-color-scheme: dark)'
let systemTheme: MediaQueryList | undefined

export function resolveColorTheme(theme: AppColorTheme): 'light' | 'dark' {
  if (theme === 'auto') {
    return (systemTheme ?? window.matchMedia(DARK_MODE_QUERY)).matches ? 'dark' : 'light'
  }

  return theme
}

function handleSystemThemeChange(event: MediaQueryListEvent) {
  setColorClasses(event.matches ? 'dark' : 'light')
}

function setColorClasses(theme: 'dark' | 'light') {
  const root = document.documentElement
  root.classList.remove(...COLOR_THEME_CLASSES)
  root.classList.add(theme === 'dark' ? 'dark' : 'light-theme')
}

export function applyColorTheme(theme: AppColorTheme): 'light' | 'dark' {
  if (theme === 'auto' && !systemTheme) {
    systemTheme = window.matchMedia(DARK_MODE_QUERY)
    systemTheme.addEventListener('change', handleSystemThemeChange)
  } else if (theme !== 'auto' && systemTheme) {
    systemTheme.removeEventListener('change', handleSystemThemeChange)
    systemTheme = undefined
  }
  const resolvedTheme = resolveColorTheme(theme)
  setColorClasses(resolvedTheme)
  return resolvedTheme
}

export function normalizeAppearance(appearance?: string): AppAppearance {
  if (appearance === 'aurora') return 'aurora'
  if (appearance === 'minimal') return 'minimal'
  return appearance === 'terminal' ? 'terminal' : 'modern'
}

export function applyAppearance(appearance?: string): AppAppearance {
  const root = document.documentElement
  const normalizedAppearance = normalizeAppearance(appearance)

  root.classList.remove(...APPEARANCE_CLASSES)
  root.classList.add(`app-appearance-${normalizedAppearance}`)

  return normalizedAppearance
}

export function applyAppShellTheme(options?: {
  theme?: AppColorTheme
  appearance?: string
}): { resolvedTheme: 'light' | 'dark'; appearance: AppAppearance } {
  return {
    resolvedTheme: applyColorTheme(options?.theme || 'dark'),
    appearance: applyAppearance(options?.appearance)
  }
}
