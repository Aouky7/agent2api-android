import { Capacitor, registerPlugin } from '@capacitor/core'
import { isPackaged, nativePlatform } from './servers'

export type GatewayStatus = {
  running: boolean
  ready: boolean
  port: number
  base: string
  lastError: string
  exitCode: number
  phase: string
  logs: string[]
  lan: boolean
  autostart: boolean
}

type LocalGatewayPlugin = {
  status(): Promise<GatewayStatus>
  start(): Promise<GatewayStatus>
  stop(): Promise<GatewayStatus>
  configure(options: {
    port?: number
    lan?: boolean
    autostart?: boolean
  }): Promise<GatewayStatus>
  clearLogs(): Promise<GatewayStatus>
  /** 发现新版本时发一条系统通知（同一版本由调用方去重） */
  notifyUpdate(options: { title?: string; text?: string }): Promise<void>
}

const LocalGateway = registerPlugin<LocalGatewayPlugin>('LocalGateway')

export function gatewayPlugin(): LocalGatewayPlugin | null {
  if (!isPackaged() || nativePlatform() !== 'android') return null
  if (!Capacitor.isPluginAvailable('LocalGateway')) return null
  return LocalGateway
}

export async function gatewayStatus(): Promise<GatewayStatus | null> {
  const api = gatewayPlugin()
  if (!api) return null
  try {
    return await api.status()
  } catch {
    return null
  }
}

export async function startGateway(): Promise<GatewayStatus | null> {
  const api = gatewayPlugin()
  if (!api) return null
  return api.start()
}

export async function stopGateway(): Promise<GatewayStatus | null> {
  const api = gatewayPlugin()
  if (!api) return null
  return api.stop()
}

export async function configureGateway(options: {
  port?: number
  lan?: boolean
  autostart?: boolean
}): Promise<GatewayStatus | null> {
  const api = gatewayPlugin()
  if (!api) return null
  return api.configure(options)
}

export async function clearGatewayLogs(): Promise<GatewayStatus | null> {
  const api = gatewayPlugin()
  if (!api) return null
  return api.clearLogs()
}

export async function notifyGatewayUpdate(title: string, text: string): Promise<void> {
  const api = gatewayPlugin()
  if (!api) return
  try {
    await api.notifyUpdate({ title, text })
  } catch {
    /* 通知失败不影响更新检查 */
  }
}
