import { ipcMain } from 'electron'
import { fail2banManager } from '../managers/Fail2BanManager'
import type { Fail2BanSshdConfig } from '../../src/types/fail2ban'

export function registerFail2BanHandlers() {
  ipcMain.handle('fail2ban:getOverview', async (_event, connectionId: string) => {
    try {
      return { success: true, data: await fail2banManager.getOverview(connectionId) }
    } catch (error: any) {
      return { success: false, error: error?.message || 'Fail2Ban 检测失败' }
    }
  })

  ipcMain.handle('fail2ban:install', async (_event, connectionId: string) => {
    try {
      return { success: true, data: await fail2banManager.install(connectionId) }
    } catch (error: any) {
      return { success: false, error: error?.message || 'Fail2Ban 安装失败' }
    }
  })

  ipcMain.handle(
    'fail2ban:enableSshd',
    async (_event, connectionId: string, config: Fail2BanSshdConfig) => {
      try {
        return { success: true, data: await fail2banManager.enableSshd(connectionId, config) }
      } catch (error: any) {
        return { success: false, error: error?.message || '启用 SSH 防护失败' }
      }
    }
  )

  ipcMain.handle('fail2ban:disableSshd', async (_event, connectionId: string) => {
    try {
      return { success: true, data: await fail2banManager.disableSshd(connectionId) }
    } catch (error: any) {
      return { success: false, error: error?.message || '停用 SSH 防护失败' }
    }
  })

  ipcMain.handle(
    'fail2ban:unban',
    async (_event, connectionId: string, jail: string, ip: string) => {
      try {
        return { success: true, data: await fail2banManager.unban(connectionId, jail, ip) }
      } catch (error: any) {
        return { success: false, error: error?.message || '解封失败' }
      }
    }
  )
}
