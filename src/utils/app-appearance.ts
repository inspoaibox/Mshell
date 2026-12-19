import { shallowRef } from 'vue'

export type AppColorTheme = 'light' | 'dark' | 'auto'
export const appearances = ['modern', 'terminal', 'minimal', 'aurora', 'orbit', 'zen'] as const
export type AppAppearance = typeof appearances[number]
export const navigationModes = ['auto', 'icons', 'text', 'both'] as const
export type NavigationMode = typeof navigationModes[number]
export const navigationMode = shallowRef<NavigationMode>('auto')

export function normalizeNavigation(value?: string): NavigationMode {
  return navigationModes.find(mode => mode === value) ?? 'auto'
}

export const currentAppearance = shallowRef<AppAppearance>('modern')

const COLOR_THEME_CLASSES = ['dark', 'light-theme']
const APPEARANCE_CLASSES = appearances.map(name => 'app-appearance-' + name)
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
  return appearances.find(name => name === appearance) ?? 'modern'
}

export function applyAppearance(appearance?: string): AppAppearance {
  const root = document.documentElement
  const normalizedAppearance = normalizeAppearance(appearance)

  root.classList.remove(...APPEARANCE_CLASSES)
  root.classList.add(`app-appearance-${normalizedAppearance}`)

  currentAppearance.value = normalizedAppearance
  return normalizedAppearance
}

export function applyAppShellTheme(options?: {
  theme?: AppColorTheme
  appearance?: string
  navigationMode?: string
}): { resolvedTheme: 'light' | 'dark'; appearance: AppAppearance } {
  navigationMode.value = normalizeNavigation(options?.navigationMode)
  return {
    resolvedTheme: applyColorTheme(options?.theme || 'dark'),
    appearance: applyAppearance(options?.appearance)
  }
}
