import { App } from '@capacitor/app'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { apiCall } from './client'
import { notifyGatewayUpdate } from './local-gateway'
import { localGatewayAvailable, nativePlatform } from './servers'

declare const __APP_VERSION__: string

export const APP_VERSION: string =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : '3.5.0-beta.8'

const UPDATE_WEBSITE = 'https://agent2api.dev'
const UPDATE_CDN = 'https://cdn.agent2api.dev'

/* ─── 本地网关版的自有更新通道 ───────────────────────────────────
 * 自打包版（把网关打进 APK）不从上游更新通道拿包：官方 APK 与我们的签名不同，
 * 下载了也装不上，而且官方包没有本机网关。自打包版改成读我们自己的发布库
 * （GitHub Aouky7/agent2api-android）的最新 Release：
 *   · 发布 tag 形如 v3.7.5-android.2，对应 versionCode = (3*10000+7*100+5)*1000+2；
 *   · 与当前安装包的 versionCode（App.getInfo().build）比大小决定要不要更新；
 *   · 安装包是 Release 里名为 Agent2API-LocalGateway-*-arm64.apk 的资产，
 *     sha256 取资产的 digest 字段（没有就退回去读同名 .sha256 资产）。
 * 结果在 localStorage 缓存 30 分钟，避免每次进页面都打 GitHub API。
 */
export const LOCAL_REPO = 'Aouky7/agent2api-android'
const LOCAL_RELEASES_LATEST = `https://api.github.com/repos/${LOCAL_REPO}/releases/latest`
const LOCAL_RELEASE_PAGE = `https://github.com/${LOCAL_REPO}/releases`
const LOCAL_ASSET_PATTERN = /^Agent2API-LocalGateway-.*-arm64\.apk$/i
const LOCAL_UPDATE_CACHE_KEY = 'agent2api.localUpdate'
const LOCAL_UPDATE_TTL_MS = 30 * 60 * 1000
const LOCAL_UPDATE_NOTIFIED_KEY = 'agent2api.localUpdateNotified'
const LOCAL_UPDATE_CHANNEL_KEY = 'agent2api.updateChannel'
const LOCAL_UPDATE_MIRROR_KEY = 'agent2api.updateMirror'
const LOCAL_RELEASE_TIMEOUT_MS = 10_000

export type UpdateChannel = 'direct' | 'mirror' | 'custom'
export type UpdateChannelConfig = { channel: UpdateChannel; mirror: string }

/**
 * 公共 GitHub 反代（2026-12 社区实测仍有可用节点）。它们时好时坏，且只影响安装包
 * 下载：失败会自动换下一条并回退直连，最终仍按 Release 的 SHA-256 校验整包。
 */
export const PUBLIC_UPDATE_MIRRORS: ReadonlyArray<{ prefix: string; label: string }> = [
  { prefix: 'https://gh-proxy.com/', label: 'gh-proxy.com' },
  { prefix: 'https://gh-proxy.org/', label: 'gh-proxy.org' },
]

/** 规范化镜像前缀：仅 https、不能带账号 / 查询串 / #，补齐结尾的 /。无效返回 null。 */
export function normalizeMirrorPrefix(raw: string): string | null {
  const text = raw.trim()
  if (!text) return null
  try {
    const url = new URL(text)
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null
    const path = url.pathname.replace(/\/+$/, '') + '/'
    return `${url.origin}${path}`
  } catch {
    return null
  }
}

export function getUpdateChannelConfig(): UpdateChannelConfig {
  try {
    const channel = localStorage.getItem(LOCAL_UPDATE_CHANNEL_KEY)
    const mirror = localStorage.getItem(LOCAL_UPDATE_MIRROR_KEY) || ''
    if (channel === 'mirror' || channel === 'custom') return { channel, mirror }
  } catch {
    /* ignore */
  }
  return { channel: 'direct', mirror: '' }
}

export function saveUpdateChannelConfig(config: UpdateChannelConfig): void {
  try {
    localStorage.setItem(LOCAL_UPDATE_CHANNEL_KEY, config.channel)
    localStorage.setItem(LOCAL_UPDATE_MIRROR_KEY, config.mirror)
  } catch {
    /* ignore */
  }
}

type LocalDownloadAttempt = { url: string; sourceUrl: string; label: string }

/** 直连 / 镜像（公共或自定义）+ 直连兜底的候选顺序。 */
function localDownloadAttempts(sourceUrl: string, config: UpdateChannelConfig): LocalDownloadAttempt[] {
  const direct: LocalDownloadAttempt = { url: sourceUrl, sourceUrl, label: '直连 GitHub' }
  if (config.channel === 'direct') return [direct]
  let mirrors: ReadonlyArray<{ prefix: string; label: string }> = []
  if (config.channel === 'mirror') {
    mirrors = PUBLIC_UPDATE_MIRRORS
  } else {
    const prefix = normalizeMirrorPrefix(config.mirror)
    if (prefix) {
      let label = prefix
      try {
        label = new URL(prefix).host
      } catch {
        /* ignore */
      }
      mirrors = [{ prefix, label }]
    }
  }
  return [...mirrors.map(m => ({ url: m.prefix + sourceUrl, sourceUrl, label: m.label })), direct]
}

async function fetchTextWithTimeout(
  input: string,
  init: RequestInit,
  signal?: AbortSignal,
): Promise<{ status: number; ok: boolean; text: string }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), LOCAL_RELEASE_TIMEOUT_MS)
  const onAbort = () => controller.abort()
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener('abort', onAbort, { once: true })
  }
  try {
    const response = await fetch(input, { ...init, signal: controller.signal })
    // fetch 在收到响应头时就 resolve，超时计时必须覆盖完整正文读取（防止半开连接卡死 JSON 解析）
    const text = await response.text()
    return { status: response.status, ok: response.ok, text }
  } catch (error) {
    if (controller.signal.aborted && !(signal?.aborted)) {
      throw new Error('连接 GitHub 超时（10 秒），请检查网络或切换下载通道后重试')
    }
    throw error
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

function isAllowedWebsiteDownload(value: string): boolean {
  try {
    const url = new URL(value)
    if (url.username || url.password || url.search || url.hash) return false
    if (url.origin === UPDATE_WEBSITE) return url.pathname.startsWith('/downloads/')
    if (url.origin === UPDATE_CDN) {
      return (
        url.pathname.startsWith('/agent2api/installers/') ||
        url.pathname.startsWith('/agent2api/plugins/')
      )
    }
    return false
  } catch {
    return false
  }
}

export function resolveUpdatePageUrl(
  value?: string | null,
  options?: {
    platform?: 'android' | 'ios' | 'web'
    version?: string | null
    prerelease?: boolean
  },
): string {
  // 本地网关版：发布页就是本仓库的 GitHub Release，原样保留
  if (value && value.startsWith(`https://github.com/${LOCAL_REPO}/releases`)) {
    return value
  }
  let target: URL
  try {
    const parsed = value ? new URL(value) : new URL(`${UPDATE_WEBSITE}/downloads`)
    target =
      parsed.origin === UPDATE_WEBSITE && !parsed.username && !parsed.password && !parsed.hash
        ? parsed
        : new URL(`${UPDATE_WEBSITE}/downloads`)
  } catch {
    target = new URL(`${UPDATE_WEBSITE}/downloads`)
  }
  if (target.pathname === '/downloads' || target.pathname === '/downloads/') {
    if (
      (options?.platform === 'android' || options?.platform === 'ios') &&
      !target.searchParams.has('platform')
    ) {
      target.searchParams.set('platform', options.platform)
    }
    if (options?.version && !target.searchParams.has('version')) {
      const normalized = options.version.replace(/^v/i, '')
      if (normalized) {
        target.searchParams.set('version', `v${normalized}`)
      }
    }
    if (options?.version && typeof options.prerelease === 'boolean' && !target.searchParams.has('channel')) {
      target.searchParams.set('channel', options.prerelease ? 'beta' : 'stable')
    }
  }
  return target.href
}

export type MobileUpdateAsset = {
  name?: string
  size?: number
  url?: string
  /** 本地网关版：Release 资产附带的 sha256（下载后由原生侧校验） */
  sha256?: string
}

export type MobileUpdateInfo = {
  currentVersion: string
  latestVersion: string | null
  hasUpdate: boolean | null
  notes: string
  publishedAt: string
  pageUrl: string
  prerelease: boolean
  asset: MobileUpdateAsset | null
}

export type ApkUpdateInfo = MobileUpdateInfo

type RawCheckResult = {
  updateSource?: string
  latestVersion?: string | null
  hasUpdate?: boolean | null
  notes?: string | null
  publishedAt?: string | null
  pageUrl?: string | null
  prerelease?: boolean
  androidAsset?: MobileUpdateAsset | null
  iosAsset?: MobileUpdateAsset | null
  checked?: boolean
  channelChanged?: boolean
}

function normalizeUpdateResult(raw: RawCheckResult): MobileUpdateInfo {
  const platform = nativePlatform()
  const rawAsset =
    platform === 'ios'
      ? raw.iosAsset
      : platform === 'android'
        ? raw.androidAsset
        : null
  if (rawAsset?.url && !isAllowedWebsiteDownload(rawAsset.url)) {
    throw new Error('官网安装包校验地址不合法，请重新检查')
  }
  const asset = rawAsset && rawAsset.url ? rawAsset : null
  const prerelease = Boolean(raw.prerelease)
  const latestVersion = raw.latestVersion || null
  const hasUpdate =
    platform === 'web'
      ? raw.hasUpdate === true
        ? true
        : raw.hasUpdate === false
          ? false
          : null
      : raw.hasUpdate === true && asset !== null
        ? true
        : raw.hasUpdate === false
          ? false
          : null
  return {
    currentVersion: APP_VERSION,
    latestVersion,
    hasUpdate,
    notes: raw.notes || '',
    publishedAt: raw.publishedAt || '',
    pageUrl: resolveUpdatePageUrl(raw.pageUrl, {
      platform,
      version: latestVersion,
      prerelease,
    }),
    prerelease,
    asset,
  }
}

type LocalReleaseAsset = {
  name?: string
  size?: number
  browser_download_url?: string
  digest?: string | null
}

type LocalRelease = {
  tag_name?: string
  body?: string | null
  published_at?: string
  html_url?: string
  prerelease?: boolean
  assets?: LocalReleaseAsset[]
}

/** 本仓库 Release 资产的下载地址（github.com/<repo>/releases/download/…） */
export function isLocalReleaseAsset(url: string): boolean {
  try {
    const u = new URL(url)
    return (
      u.protocol === 'https:' &&
      u.hostname === 'github.com' &&
      u.pathname.startsWith(`/${LOCAL_REPO}/releases/download/`) &&
      !u.search &&
      !u.hash &&
      !u.username &&
      !u.password
    )
  } catch {
    return false
  }
}

/**
 * 发布 tag → versionCode：v3.7.5-android.2 → (3*10000 + 7*100 + 5)*1000 + 2 = 30705002。
 * 与打包脚本 android-local/tools/build_apk.py 的算法一致。
 */
export function releaseTagToCode(tag: string): number | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-android\.(\d+))?$/i.exec(tag.trim())
  if (!m) return null
  const base = Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3])
  const build = m[4] ? Number(m[4]) : 0
  // base*1000 + 构建号：给每个上游版本留 1000 个构建位（0–999），跨 patch 单调递增。
  // 必须大于旧 base*10 序列（如 3.8.0-android.7 = 308007 < 3.8.0-android.8 = 30800008）。
  return base * 1000 + build
}

/** 当前安装包的 versionCode（@capacitor/app：Android 上 build 就是 versionCode） */
async function currentVersionCode(): Promise<number> {
  try {
    const info = await App.getInfo()
    const code = Number(info.build ?? '')
    return Number.isFinite(code) ? code : 0
  } catch {
    return 0
  }
}

async function fetchLocalRelease(signal?: AbortSignal): Promise<LocalRelease | null> {
  const res = await fetchTextWithTimeout(
    LOCAL_RELEASES_LATEST,
    { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' },
    signal,
  )
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`检查更新失败（GitHub HTTP ${res.status}）`)
  return JSON.parse(res.text) as LocalRelease
}

async function readAssetSha256(
  release: LocalRelease,
  asset: LocalReleaseAsset,
  signal?: AbortSignal,
): Promise<string> {
  let value = String(asset.digest ?? '').replace(/^sha256:/i, '')
  if (/^[0-9a-f]{64}$/i.test(value)) return value.toLowerCase()
  // 老接口/旧资产没有 digest：读 Release 里同名的 .sha256 资产
  const checksum = (release.assets ?? []).find(
    a => a.name === `${asset.name}.sha256` && a.browser_download_url,
  )
  if (checksum?.browser_download_url) {
    try {
      const r = await fetchTextWithTimeout(checksum.browser_download_url, {}, signal)
      value = r.ok ? (r.text.match(/[0-9a-fA-F]{64}/) ?? [''])[0] : ''
    } catch {
      value = ''
    }
  }
  return value.toLowerCase()
}

async function localUpdateFromRelease(
  release: LocalRelease | null,
  signal?: AbortSignal,
): Promise<MobileUpdateInfo> {
  if (!release || !release.tag_name) {
    return {
      currentVersion: APP_VERSION,
      latestVersion: null,
      hasUpdate: false,
      notes: '',
      publishedAt: '',
      pageUrl: LOCAL_RELEASE_PAGE,
      prerelease: false,
      asset: null,
    }
  }
  const tag = String(release.tag_name)
  const latestCode = releaseTagToCode(tag)
  const code = await currentVersionCode()
  const asset = (release.assets ?? []).find(
    a =>
      a.name &&
      LOCAL_ASSET_PATTERN.test(a.name) &&
      a.browser_download_url &&
      isLocalReleaseAsset(a.browser_download_url),
  )
  let sha256 = ''
  if (asset) sha256 = await readAssetSha256(release, asset, signal)
  const trusted = /^[0-9a-f]{64}$/.test(sha256)
  // 有可安装资产与可信 sha256 才报「可更新」，避免提示可更新却跳外部网页（与 normalizeUpdateResult 口径一致）
  const hasUpdate =
    latestCode !== null && code > 0 && asset && trusted ? latestCode > code : null
  return {
    currentVersion: APP_VERSION,
    latestVersion: tag,
    hasUpdate,
    notes: String(release.body || ''),
    publishedAt: String(release.published_at || ''),
    pageUrl: String(release.html_url || LOCAL_RELEASE_PAGE),
    prerelease: Boolean(release.prerelease),
    asset:
      asset && trusted
        ? {
            name: asset.name,
            size: asset.size,
            url: asset.browser_download_url,
            sha256,
          }
        : null,
  }
}

type LocalUpdateCache = { at?: number; info?: MobileUpdateInfo }

/**
 * 用**当前安装包**的 versionCode 重新判定有没有新版本。
 *
 * 应用内更新装完后 localStorage 不会清：旧版本写下的缓存里 `hasUpdate: true`
 * 会原样复活，界面继续弹「发现新版本」，要点一次「重新检查」才消失。
 * 缓存里的 `latestVersion` 是 Release tag，换算成 versionCode 后与当前安装包
 * 一比就知道还有没有更新 —— 这一步不依赖网络，离线也能判对。
 */
function reconcileLocalUpdate(info: MobileUpdateInfo, installedCode: number): MobileUpdateInfo {
  if (!(installedCode > 0) || !info.latestVersion) return info
  const latestCode = releaseTagToCode(info.latestVersion)
  if (latestCode === null) return info
  const hasUpdate = latestCode > installedCode
  return hasUpdate === info.hasUpdate ? info : { ...info, hasUpdate }
}

function readLocalUpdateCache(): MobileUpdateInfo | null {
  try {
    const raw = localStorage.getItem(LOCAL_UPDATE_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as LocalUpdateCache
    if (!parsed?.info || typeof parsed.at !== 'number') return null
    if (Date.now() - parsed.at > LOCAL_UPDATE_TTL_MS) return null
    return parsed.info
  } catch {
    return null
  }
}

function writeLocalUpdateCache(info: MobileUpdateInfo): void {
  try {
    localStorage.setItem(
      LOCAL_UPDATE_CACHE_KEY,
      JSON.stringify({ at: Date.now(), info } as LocalUpdateCache),
    )
  } catch {
    /* ignore */
  }
}

/**
 * 本地网关版的更新检查带着 30 分钟缓存；需要强制刷新时用 checkMobileUpdate()。
 */
export async function getCachedMobileUpdate(
  signal?: AbortSignal,
): Promise<MobileUpdateInfo | null> {
  if (localGatewayAvailable()) {
    const cached = readLocalUpdateCache()
    if (cached) {
      // 缓存可能是更新前的安装包写下的：按当前安装版本重算，必要时回写
      const info = reconcileLocalUpdate(cached, await currentVersionCode())
      if (info !== cached) writeLocalUpdateCache(info)
      return info
    }
    try {
      const info = await localUpdateFromRelease(await fetchLocalRelease(signal), signal)
      writeLocalUpdateCache(info)
      return info
    } catch {
      return null
    }
  }
  const raw = await apiCall<RawCheckResult>(
    `/api/update/status?current=${encodeURIComponent(APP_VERSION)}`,
    { quiet: true, signal },
  )
  if (!raw.checked || raw.channelChanged) return null
  return normalizeUpdateResult(raw)
}

export async function checkMobileUpdate(signal?: AbortSignal): Promise<MobileUpdateInfo> {
  if (localGatewayAvailable()) {
    const info = await localUpdateFromRelease(await fetchLocalRelease(signal), signal)
    writeLocalUpdateCache(info)
    return info
  }
  const raw = await apiCall<RawCheckResult>(
    `/api/update/check?current=${encodeURIComponent(APP_VERSION)}`,
    { signal, quiet: true },
  )
  if (raw.channelChanged && raw.checked === false) {
    throw new Error('更新通道已变化，请再次点击检查')
  }
  return normalizeUpdateResult(raw)
}

/**
 * 本地网关版发现新版本时弹一条系统通知。同一个版本号只通知一次
 * （记在 localStorage），避免每次检查都重复打扰。
 */
export function maybeNotifyLocalUpdate(info: MobileUpdateInfo | null): void {
  if (!info || info.hasUpdate !== true || !info.latestVersion) return
  if (!localGatewayAvailable()) return
  try {
    if (localStorage.getItem(LOCAL_UPDATE_NOTIFIED_KEY) === info.latestVersion) return
    localStorage.setItem(LOCAL_UPDATE_NOTIFIED_KEY, info.latestVersion)
  } catch {
    /* ignore */
  }
  void notifyGatewayUpdate(
    'Agent2API 本地网关有新版本',
    `发现 ${info.latestVersion}，点开「设置 → 应用 → 应用更新」可下载安装`,
  )
}

export const checkApkUpdate = checkMobileUpdate

type PluginListenerHandle = { remove: () => Promise<void> }

type ApkUpdaterPlugin = {
  download(options: {
    url: string
    sha256: string
    size: number
    /** 仅本地网关版：原始 Release 资产地址；url 为镜像地址时用于原生侧校验拼接关系 */
    sourceUrl?: string
  }): Promise<{
    path: string
    size: number
  }>
  cancel(): Promise<void>
  canInstall(): Promise<{ allowed: boolean }>
  openInstallPermissionSettings(): Promise<void>
  install(): Promise<void>
  downloaded(): Promise<{ exists: boolean; size: number }>
  addListener(
    event: 'downloadProgress',
    handler: (data: { received: number; total: number; percent: number; resumedFrom?: number }) => void,
  ): Promise<PluginListenerHandle>
}

const ApkUpdater = registerPlugin<ApkUpdaterPlugin>('ApkUpdater')
/** 本地网关版专用的下载/安装插件：允许从本仓库的 GitHub Release 下载安装包 */
const LocalApkUpdater = registerPlugin<ApkUpdaterPlugin>('LocalApkUpdater')

function updaterPlugin(): ApkUpdaterPlugin | null {
  if (nativePlatform() !== 'android') return null
  if (localGatewayAvailable() && Capacitor.isPluginAvailable('LocalApkUpdater')) {
    return LocalApkUpdater
  }
  if (!Capacitor.isPluginAvailable('ApkUpdater')) return null
  return ApkUpdater
}

export function canSelfUpdate(): boolean {
  return updaterPlugin() !== null
}

export type DownloadProgress = {
  received: number
  total: number
  percent: number
  /** 原生侧从这个字节数续传（仅本地网关版） */
  resumedFrom?: number
}

export async function hasDownloadedApk(): Promise<{ exists: boolean; size: number }> {
  const api = updaterPlugin()
  if (!api) return { exists: false, size: 0 }
  return api.downloaded().catch(() => ({ exists: false, size: 0 }))
}

export async function downloadApk(
  url: string,
  onProgress?: (progress: DownloadProgress) => void,
  integrity?: { sha256?: string; size?: number },
  options?: {
    config?: UpdateChannelConfig
    /** 每次尝试一条线路前回调：用于显示“正在尝试 gh-proxy.com（2/3）” */
    onAttempt?: (attempt: { label: string; index: number; total: number }) => void
  },
): Promise<{ path: string; size: number }> {
  const api = updaterPlugin()
  if (!api) {
    throw new Error(
      nativePlatform() === 'ios'
        ? 'iOS 端请点击打开官网页面获取更新'
        : '当前运行在网页端，刷新页面即可获取最新界面',
    )
  }
  let sha256 = ''
  let size = 0
  let localSourceUrl: string | null = null
  if (isLocalReleaseAsset(url)) {
    // 自打包版：安装包来自本仓库的 GitHub Release，校验值随 Release 资产给出
    sha256 = (integrity?.sha256 || '').toLowerCase()
    size = Number(integrity?.size || 0)
    if (!/^[0-9a-f]{64}$/.test(sha256) || !Number.isSafeInteger(size) || size <= 0) {
      throw new Error('安装包校验摘要无效，已中止下载')
    }
    localSourceUrl = url
  } else {
    if (!isAllowedWebsiteDownload(url)) {
      throw new Error('更新包必须来自官网可信地址')
    }
    const plan = await apiCall<{ url: string; sha256: string; size: number }>(
      '/api/update/download-plan',
      { method: 'POST', body: { url } },
    )
    if (
      plan.url !== url ||
      !isAllowedWebsiteDownload(plan.url) ||
      !/^[0-9a-fA-F]{64}$/.test(plan.sha256 || '') ||
      !Number.isSafeInteger(plan.size) ||
      plan.size <= 0
    ) {
      throw new Error('安装包校验摘要无效，已中止下载')
    }
    sha256 = plan.sha256
    size = plan.size
  }

  const attempts: Array<{ url: string; sourceUrl?: string; label: string }> = localSourceUrl
    ? localDownloadAttempts(localSourceUrl, options?.config ?? getUpdateChannelConfig())
    : [{ url, label: '官网下载' }]

  let handle: PluginListenerHandle | null = null
  if (onProgress) {
    handle = await api.addListener('downloadProgress', data => onProgress(data))
  }
  try {
    onProgress?.({ received: 0, total: size, percent: 0 })
    let lastError: unknown = null
    for (let i = 0; i < attempts.length; i++) {
      const attempt = attempts[i]
      options?.onAttempt?.({ label: attempt.label, index: i, total: attempts.length })
      try {
        return await api.download({
          url: attempt.url,
          sha256,
          size,
          ...(attempt.sourceUrl ? { sourceUrl: attempt.sourceUrl } : {}),
        })
      } catch (error) {
        lastError = error
        const message = error instanceof Error ? error.message : String(error)
        // 用户取消就不要再换线路；其它失败（超时、HTTP 错误、校验不一致、中断）可以试下一条
        if (/已取消/.test(message)) throw error
      }
    }
    const detail = lastError instanceof Error ? lastError.message : String(lastError || '未知错误')
    throw new Error(
      attempts.length > 1 ? `所有下载线路都失败了：${detail}` : detail,
    )
  } finally {
    if (handle) void handle.remove()
  }
}

export async function cancelApkDownload(): Promise<void> {
  await updaterPlugin()?.cancel().catch(() => {})
}

export async function installDownloadedApk(): Promise<'needs_permission' | 'launched'> {
  const api = updaterPlugin()
  if (!api) throw new Error('当前平台不支持应用内安装')
  const { allowed } = await api.canInstall()
  if (!allowed) {
    await api.openInstallPermissionSettings()
    return 'needs_permission'
  }
  await api.install()
  return 'launched'
}


export type ReleaseNoteItem = {
  tag: string
  title: string
  date: string
  body: string
  htmlUrl: string
}

let releaseNotesCache: { at: number; items: ReleaseNoteItem[] } | null = null
const RELEASE_NOTES_TTL_MS = 10 * 60 * 1000

/** 拉取本仓库已发布的 Release 更新日志（10 分钟内存缓存，避免重复打开打满 GitHub 限额）。 */
export async function fetchReleaseNotes(limit = 8): Promise<ReleaseNoteItem[]> {
  if (releaseNotesCache && Date.now() - releaseNotesCache.at < RELEASE_NOTES_TTL_MS) {
    return releaseNotesCache.items
  }
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), LOCAL_RELEASE_TIMEOUT_MS)
  try {
    const res = await fetch(`https://api.github.com/repos/${LOCAL_REPO}/releases?per_page=20`, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    })
    if (!res.ok) throw new Error(`GitHub 返回 HTTP ${res.status}`)
    const raw = await res.json()
    if (!Array.isArray(raw)) throw new Error('更新日志数据格式异常')
    const items: ReleaseNoteItem[] = raw
      .filter(r => r && typeof r === 'object' && !r.draft && typeof r.tag_name === 'string')
      .slice(0, Math.max(1, limit))
      .map(r => {
        const tag = String(r.tag_name)
        const body = String(r.body || '').trim()
        return {
          tag,
          title: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : tag,
          date: String(r.published_at || '').slice(0, 10),
          body: body.slice(0, 6000),
          htmlUrl: typeof r.html_url === 'string' && r.html_url.startsWith('https://github.com/')
            ? r.html_url
            : `${LOCAL_RELEASE_PAGE}/tag/${encodeURIComponent(tag)}`,
        }
      })
    releaseNotesCache = { at: Date.now(), items }
    return items
  } finally {
    window.clearTimeout(timer)
  }
}
