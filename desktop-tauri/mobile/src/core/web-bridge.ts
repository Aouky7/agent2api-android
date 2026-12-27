import { Capacitor, registerPlugin } from '@capacitor/core'
import {
  activeServerId,
  apiBase,
  openExternalUrl,
  readServerAuth,
  storeServerAuth,
} from './servers'
import { readApiKey, refreshPanelAuthIfExpiring } from './client'
import { store } from './store'

/**
 * Web 设置桥接：把 App 当前网关会话交给原生 WebPanelActivity（内嵌 WebView），
 * 免登打开网关自带的网页版管理面板并直达指定设置分类。
 *
 * 与跨源 iframe 相比，原生 WebView 以网关地址作为顶层 origin：
 *   · 同源 Cookie（SameSite=Lax）正常回带；
 *   · 同时写入 web_shim 官方 localStorage 键（agent2api.panelAuth），
 *     请求头 x-panel-token 兜底；
 *   · 关闭页面前把 Web 端续期轮换后的最新令牌带回 App，写回 App 存储。
 */

type OpenBridgeResult = {
  accessToken?: string
  refreshToken?: string
  expiresAt?: number
}

type WebPanelBridgePlugin = {
  open(options: {
    baseUrl: string
    accessToken: string
    refreshToken: string
    expiresAt: number
    apiKey: string
    category: string
    title: string
    dark: boolean
  }): Promise<OpenBridgeResult>
}

const WebPanelBridge = registerPlugin<WebPanelBridgePlugin>('WebPanelBridge')

export function canNativeWebBridge(): boolean {
  return Capacitor.isPluginAvailable('WebPanelBridge')
}

export type WebSettingsCategoryMeta = {
  id: string
  label: string
  subtitle: string
  icon: 'sliders' | 'moon' | 'server' | 'shield' | 'accounts' | 'bell' | 'database' | 'activity' | 'spark'
  iconTone: 'blue' | 'green' | 'amber' | 'violet' | 'rose'
}

/**
 * 与 ui-islands/src/islands/settings-model.ts 的 CATEGORIES 对应
 * （不含仅桌面壳存在的 server 分类，网关服务器在 App 原生设置里管理）。
 */
export const WEB_SETTINGS_CATEGORIES: ReadonlyArray<WebSettingsCategoryMeta> = [
  { id: 'general', label: '通用', subtitle: '启动行为、AI 账号授权方式与新手引导', icon: 'sliders', iconTone: 'blue' },
  { id: 'display', label: '显示', subtitle: '显示模式、界面缩放、语言、计量单位、品牌与侧边栏菜单', icon: 'moon', iconTone: 'violet' },
  { id: 'gateway', label: '网关与转发', subtitle: '网络访问、请求超时、排队与心跳保活、图片压缩、系统提示词与调试', icon: 'server', iconTone: 'blue' },
  { id: 'security', label: '隐私与跨域', subtitle: '隐私脱敏、关键词替换、网关 CORS 跨域与只读额度接口', icon: 'shield', iconTone: 'green' },
  { id: 'account', label: '账户与防护', subtitle: '管理员账号、面板登录、机器人校验、IP 黑名单与第三方登录', icon: 'accounts', iconTone: 'amber' },
  { id: 'notifications', label: '通知事件', subtitle: '通知触发事件与渠道开关（Webhook / Telegram / Bark）', icon: 'bell', iconTone: 'rose' },
  { id: 'data', label: '数据与备份', subtitle: '整库备份与恢复、云同步、账号导入导出、数据保留与存储', icon: 'database', iconTone: 'amber' },
  { id: 'system', label: '版本信息', subtitle: '运行环境、安装路径、开关状态、关键计数与诊断信息复制', icon: 'activity', iconTone: 'green' },
  { id: 'about', label: '关于与更新', subtitle: '上游版本信息、检查软件更新与更新日志', icon: 'spark', iconTone: 'violet' },
]

/**
 * 打开原生 WebView 桥接页（非原生环境自动回落系统浏览器打开网关首页）。
 */
export async function openWebSettingsBridge(
  options: { category?: string; title?: string } = {},
): Promise<void> {
  const serverBase = (apiBase() || store.getState().server?.base || '').trim().replace(/\/+$/, '')
  if (!serverBase) {
    store.toast('请先配置网关服务器地址', 'danger')
    return
  }

  if (!canNativeWebBridge()) {
    await openExternalUrl(`${serverBase}/`)
    return
  }

  try {
    await refreshPanelAuthIfExpiring()
  } catch {
    /* 续期失败时仍带上现有令牌尝试 */
  }

  const auth = readServerAuth(activeServerId())
  const state = store.getState()
  try {
    const result = await WebPanelBridge.open({
      baseUrl: serverBase,
      accessToken: auth?.access || '',
      refreshToken: auth?.refresh || '',
      expiresAt: Number(auth?.expiresAt || 0),
      apiKey: readApiKey(),
      category: options.category || '',
      title: options.title || 'Web 面板设置',
      dark: state.resolvedDark,
    })
    if (result?.accessToken && result?.refreshToken) {
      const expiresIn =
        result.expiresAt && result.expiresAt > Date.now()
          ? Math.max(1, Math.round((result.expiresAt - Date.now()) / 1000))
          : undefined
      storeServerAuth(activeServerId(), result.accessToken, result.refreshToken, expiresIn)
    }
  } catch (error) {
    store.toast(error instanceof Error ? error.message : '打开 Web 设置失败', 'danger')
  }
}

export async function openWebSettingsInBrowser(): Promise<void> {
  const serverBase = (apiBase() || store.getState().server?.base || '').trim().replace(/\/+$/, '')
  if (!serverBase) {
    store.toast('请先配置网关服务器地址', 'danger')
    return
  }
  await openExternalUrl(`${serverBase}/`)
}
