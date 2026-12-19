import type { AppAppearance, NavigationMode } from '../utils/app-appearance'
import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { TerminalBackgroundConfig } from '@/types/terminal-background'

export interface AppSettings {
  general: {
    language: 'zh-CN' | 'en-US'
    theme: 'light' | 'dark' | 'auto'
    appearance: AppAppearance
    navigationMode?: NavigationMode
    startWithSystem: boolean
    minimizeToTray: boolean
    closeToTray: boolean
    enableAuditLog: boolean
    enableSystemLog: boolean
  }
  terminal: {
    defaultFontSize: number
    defaultFontFamily: string
    defaultTheme: string
    scrollback: number
    cursorStyle: 'block' | 'underline' | 'bar'
    cursorBlink: boolean
    rendererType: 'auto' | 'webgl' | 'canvas' | 'dom'
    background?: TerminalBackgroundConfig
  }
  sftp: {
    maxConcurrentTransfers: number
    defaultLocalPath: string
    confirmBeforeDelete: boolean
    showHiddenFiles: boolean
  }
  security: {
    savePasswords: boolean
    sessionTimeout: number
    verifyHostKey: boolean
  }
}

export const useSettingsStore = defineStore('settings', () => {
  const settings = ref<AppSettings>({
    general: {
      language: 'en-US',
      theme: 'auto',
      appearance: 'modern',
      navigationMode: 'auto',
      startWithSystem: false,
      minimizeToTray: false,
      closeToTray: false,
      enableAuditLog: true,
      enableSystemLog: true
    },
    terminal: {
      defaultFontSize: 14,
      defaultFontFamily: 'Consolas, monospace',
      defaultTheme: 'dark',
      scrollback: 1000,
      cursorStyle: 'block',
      cursorBlink: true,
      rendererType: 'auto',
      background: {
        enabled: false,
        source: 'url',
        image: '',
        opacity: 18,
        fit: 'cover'
      }
    },
    sftp: {
      maxConcurrentTransfers: 3,
      defaultLocalPath: '',
      confirmBeforeDelete: true,
      showHiddenFiles: false
    },
    security: {
      savePasswords: true,
      sessionTimeout: 0,
      verifyHostKey: true
    }
  })

  function updateSettings(updates: Partial<AppSettings>) {
    settings.value = { ...settings.value, ...updates }
  }

  return {
    settings,
    updateSettings
  }
})
