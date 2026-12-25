import { Capacitor, registerPlugin } from '@capacitor/core'
import { isPackaged, nativePlatform } from './servers'

export type FloatingStyle = 'ball' | 'ghost'

export type KeepAliveStatus = {
  /** 已关闭电池优化（进入白名单） */
  batteryIgnoring: boolean
  /** 已授予「显示在其他应用上层」权限 */
  overlayGranted: boolean
  /** Android 13+ 通知权限 */
  notificationGranted: boolean
  /** 用户打开了「悬浮窗保活」 */
  floatingEnabled: boolean
  floatingStyle: FloatingStyle
  /** 悬浮球当前是否真的显示在屏幕上 */
  floatingVisible: boolean
  gatewayRunning: boolean
  gatewayReady: boolean
  gatewayPhase: string
  wakeLockHeld: boolean
  autostart: boolean
  manufacturer: string
  sdkInt: number
}

type KeepAlivePlugin = {
  status(): Promise<KeepAliveStatus>
  configure(options: { floating?: boolean; style?: FloatingStyle }): Promise<KeepAliveStatus>
  requestOverlayPermission(): Promise<KeepAliveStatus>
  requestIgnoreBatteryOptimization(): Promise<KeepAliveStatus>
  requestNotificationPermission(): Promise<KeepAliveStatus>
  openAppSettings(): Promise<KeepAliveStatus>
}

const KeepAlive = registerPlugin<KeepAlivePlugin>('KeepAlive')

/** 仅本地网关版（Android）可用；其它平台返回 null。 */
export function keepAlivePlugin(): KeepAlivePlugin | null {
  if (!isPackaged() || nativePlatform() !== 'android') return null
  if (!Capacitor.isPluginAvailable('KeepAlive')) return null
  return KeepAlive
}

export async function keepAliveStatus(): Promise<KeepAliveStatus | null> {
  const api = keepAlivePlugin()
  if (!api) return null
  try {
    return await api.status()
  } catch {
    return null
  }
}

export async function configureKeepAlive(options: {
  floating?: boolean
  style?: FloatingStyle
}): Promise<KeepAliveStatus | null> {
  const api = keepAlivePlugin()
  if (!api) return null
  return api.configure(options)
}

export async function requestOverlayPermission(): Promise<KeepAliveStatus | null> {
  const api = keepAlivePlugin()
  if (!api) return null
  return api.requestOverlayPermission()
}

export async function requestIgnoreBatteryOptimization(): Promise<KeepAliveStatus | null> {
  const api = keepAlivePlugin()
  if (!api) return null
  return api.requestIgnoreBatteryOptimization()
}

export async function requestKeepAliveNotificationPermission(): Promise<KeepAliveStatus | null> {
  const api = keepAlivePlugin()
  if (!api) return null
  return api.requestNotificationPermission()
}

export async function openKeepAliveAppSettings(): Promise<KeepAliveStatus | null> {
  const api = keepAlivePlugin()
  if (!api) return null
  return api.openAppSettings()
}

/** 设置页「后台运行」一行的摘要文案。 */
export function keepAliveSummary(status: KeepAliveStatus | null): string {
  if (!status) return '电池优化 · 悬浮窗保活 · 自启动'
  if (status.floatingEnabled && !status.overlayGranted) return '悬浮窗未授权'
  const parts: string[] = []
  if (status.batteryIgnoring) parts.push('电池无限制')
  if (status.floatingEnabled) {
    parts.push(status.floatingStyle === 'ghost' ? '隐藏窗口' : '悬浮球')
  }
  if (parts.length === 0) return '电池优化 · 悬浮窗保活 · 自启动'
  return parts.join(' · ')
}
