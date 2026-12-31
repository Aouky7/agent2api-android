import { Capacitor, registerPlugin } from '@capacitor/core'
import { apiCall, authHeaders, refreshPanelAuthIfExpiring, url } from './client'

/* ─── 代理池与代理设置（网关作用域 /api/proxies/pool） ─────── */

export type ProxyPoolItem = {
  id: string
  name: string
  source: string
  enabled: boolean
  protocol: string
  host: string
  port: number | null
  username: string
  password: string
  nonDirect?: boolean
  lastTest: { success?: boolean; ip?: string; durationMs?: number; at?: number; error?: string | null } | null
  resolved: { protocol?: string; host?: string; port?: number | null; label?: string } | null
  resolveError: string | null
  usedBy?: Array<{ id?: string; name?: string; provider?: string; providerLabel?: string }>
  usedByServices?: string[]
}

export type ProxyPoolPayload = {
  items?: ProxyPoolItem[]
  removed?: string
  changes?: number
  syncError?: string | null
  imported?: { imported?: number; skipped?: number; total?: number }
}

export type ProxyTestResult = {
  success?: boolean
  ip?: string
  durationMs?: number | string
  error?: string
  items?: ProxyPoolItem[]
}

export type ProxySettings = {
  testUrl?: string
  defaults?: { testUrl?: string }
}

export type ProxyDraftInput = {
  name: string
  protocol: 'http' | 'socks5'
  host: string
  port: number
  username: string
  password: string
  enabled: boolean
  nonDirect: boolean
}

export function normalizeProxyHost(raw: string): string {
  let h = raw.trim()
  for (const scheme of ['socks5h://', 'socks5://', 'https://', 'http://']) {
    if (h.toLowerCase().startsWith(scheme)) h = h.slice(scheme.length).trim()
  }
  h = h.replace(/\/+$/, '')
  if (!h || /\s/.test(h)) throw new Error('代理主机地址无效，请只填主机名或 IP（不要带路径）')
  return h
}

export function proxyDraftToPayload(d: ProxyDraftInput): Record<string, unknown> {
  const name = d.name.trim()
  if (!name) throw new Error('请填写代理名称')
  if (d.username.trim().length > 200 || d.password.length > 200) throw new Error('代理账号和密码不能超过 200 个字符')
  const host = normalizeProxyHost(d.host)
  const port = Number(d.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('代理端口必须是 1–65535 的整数')
  return {
    name,
    source: 'manual',
    protocol: d.protocol,
    host,
    port,
    username: d.username.trim(),
    password: d.password,
    enabled: d.enabled,
    nonDirect: d.nonDirect,
  }
}

export const fetchProxyPool = (signal?: AbortSignal) =>
  apiCall<ProxyPoolPayload>('/api/proxies/pool', { signal })
export const createProxyPoolItem = (body: Record<string, unknown>) =>
  apiCall<ProxyPoolPayload>('/api/proxies/pool', { method: 'POST', body })
export const updateProxyPoolItem = (body: Record<string, unknown>) =>
  apiCall<ProxyPoolPayload>('/api/proxies/pool/update', { method: 'POST', body })
export const setProxyPoolItemEnabled = (id: string, enabled: boolean) =>
  apiCall<ProxyPoolPayload>('/api/proxies/pool/enable', { method: 'POST', body: { id, enabled } })
export const removeProxyPoolItem = (id: string) =>
  apiCall<ProxyPoolPayload>('/api/proxies/pool/remove', { method: 'POST', body: { id } })
export const testProxyPoolItem = (id: string) =>
  apiCall<ProxyTestResult>('/api/proxies/pool/test', { method: 'POST', body: { id } })
export const testProxyDraft = (proxy: Record<string, unknown>) =>
  apiCall<ProxyTestResult>('/api/proxies/test', { method: 'POST', body: { proxy } })
export const fetchProxySettings = (signal?: AbortSignal) =>
  apiCall<ProxySettings>('/api/proxies/settings', { signal })
export const saveProxySettings = (testUrl: string) =>
  apiCall<ProxySettings>('/api/proxies/settings', { method: 'POST', body: { testUrl } })

/* ─── 整库备份与恢复（/api/backup/*） ─────────────────────── */

type BackupFileBridge = {
  save(options: { data: string; name: string; mime?: string }): Promise<{ saved?: boolean; canceled?: boolean; path?: string }>
}

const BackupFilePlugin = registerPlugin<BackupFileBridge>('BackupFile')

function backupFilenameFromDisposition(header: string | null): string {
  if (header) {
    const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header)
    if (m) {
      try {
        return decodeURIComponent(m[1])
      } catch {
        return m[1]
      }
    }
  }
  const now = new Date()
  const pad = (v: number) => String(v).padStart(2, '0')
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `agent2api-backup-${stamp}.a2ab`
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error || new Error('读取备份数据失败'))
    reader.onload = () => {
      const s = typeof reader.result === 'string' ? reader.result : ''
      const idx = s.indexOf(',')
      resolve(idx >= 0 ? s.slice(idx + 1) : s)
    }
    reader.readAsDataURL(blob)
  })
}

export type BackupDownloadResult = {
  filename: string
  bytes: number
  saved: boolean
  path?: string
  tables: string[]
  includedKeys: string[]
}

export async function exportDatabaseToDevice(includeLogs: boolean, password: string): Promise<BackupDownloadResult> {
  try {
    await refreshPanelAuthIfExpiring()
  } catch {
    /* 用现有令牌继续尝试 */
  }
  const response = await fetch(url('/api/backup/download'), {
    method: 'POST',
    cache: 'no-store',
    headers: authHeaders({ 'Content-Type': 'application/json', Accept: '*/*' }),
    body: JSON.stringify({ includeLogs: includeLogs !== false, password: password || '' }),
  })
  if (!response.ok) {
    const text = await response.text().catch(() => '')
    let detail = `HTTP ${response.status}`
    try {
      const parsed = JSON.parse(text) as { error?: unknown }
      const e = parsed?.error
      detail = typeof e === 'string' ? e : ((e as { message?: string })?.message || detail)
    } catch {
      if (text.trim()) detail = text.slice(0, 200)
    }
    throw new Error(detail)
  }
  const parseHeader = (h: string | null): string[] => {
    try {
      const v = JSON.parse(h || '[]')
      return Array.isArray(v) ? v.map(String) : []
    } catch {
      return []
    }
  }
  const tables = parseHeader(response.headers.get('x-backup-tables'))
  const includedKeys = parseHeader(response.headers.get('x-backup-keys'))
  const filename = backupFilenameFromDisposition(response.headers.get('content-disposition'))
  const hasNativeBackup = Capacitor.isPluginAvailable('BackupFile')
  // 原生 BackupFile 插件上限 64MB 且需 Base64 过桥，先按 Content-Length / blob 体积拦截避免 WebView OOM
  const NATIVE_BACKUP_MAX_BYTES = 64 * 1024 * 1024
  if (hasNativeBackup) {
    const lenHeader = Number(response.headers.get('content-length') || 0)
    if (lenHeader > NATIVE_BACKUP_MAX_BYTES) {
      throw new Error('备份包超过手机端导出上限（64MB）。请先关闭「包含历史请求日志」或清理更早的历史记录后再导出')
    }
  }
  const blob = await response.blob()

  if (hasNativeBackup) {
    if (blob.size > NATIVE_BACKUP_MAX_BYTES) {
      throw new Error('备份包超过手机端导出上限（64MB）。请先关闭「包含历史请求日志」后再导出')
    }
    const base64 = await blobToBase64(blob)
    const saved = await BackupFilePlugin.save({ data: base64, name: filename, mime: 'application/octet-stream' })
    if (!saved?.saved && saved?.canceled) {
      return { filename, bytes: blob.size, saved: false, tables, includedKeys }
    }
    return { filename, bytes: blob.size, saved: true, path: saved?.path, tables, includedKeys }
  }

  // 浏览器 / PWA 环境：常规 Blob 下载
  const href = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = href
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(href), 10_000)
  return { filename, bytes: blob.size, saved: true, path: '浏览器下载目录', tables, includedKeys }
}

export type BackupRestoreResult = {
  tables?: Array<{ table?: string; rows?: number }>
  safetyBackup?: string
  warning?: string
  reencryptedSecrets?: number
  localKeysPreserved?: boolean
}

export async function importDatabaseFromFile(password: string, file: File): Promise<BackupRestoreResult> {
  try {
    await refreshPanelAuthIfExpiring()
  } catch {
    /* 继续尝试 */
  }
  const form = new FormData()
  form.append('password', password || '')
  form.append('backup', file)
  // 注意：不要手动设置 Content-Type，让浏览器自动生成 multipart boundary
  const response = await fetch(url('/api/backup/upload'), {
    method: 'POST',
    cache: 'no-store',
    headers: authHeaders({ Accept: 'application/json' }),
    body: form,
  })
  const text = await response.text()
  let payload: Record<string, unknown> | null = null
  try {
    payload = JSON.parse(text) as Record<string, unknown>
  } catch {
    payload = null
  }
  const ok = response.status >= 200 && response.status < 300
  if (!ok || payload?.success === false) {
    if (response.status === 413) throw new Error('备份文件超过 2GB 上限，请改用精简导出（不含日志）后重试')
    const e = payload?.error
    const msg = typeof e === 'string' ? e : ((e as { message?: string } | undefined)?.message || `HTTP ${response.status}`)
    throw new Error(msg)
  }
  return ((payload && Object.prototype.hasOwnProperty.call(payload, 'data') ? payload.data : payload) || {}) as BackupRestoreResult
}

export type BackupProgress = { active: boolean; phase: string; percent: number }

export const fetchBackupProgress = async (signal?: AbortSignal): Promise<BackupProgress> => {
  const raw = await apiCall<Record<string, unknown>>('/api/backup/progress', { signal })
  const src = (raw?.data && typeof raw.data === 'object' ? (raw.data as Record<string, unknown>) : raw) || {}
  return {
    active: Boolean(src.active ?? src.running),
    phase: String(src.phase || src.message || src.label || ''),
    percent: Math.max(0, Math.min(100, Number(src.percent ?? src.progress ?? 0) || 0)),
  }
}

/* ─── 云同步（/api/cloud-sync*） ───────────────────────────── */

export type CloudSyncStatus = {
  lastSyncAt?: number
  lastAction?: string
  lastError?: string
  lastErrorSource?: string
  lastUploadAt?: number
}

export type CloudSyncView = {
  provider: string
  webdav: { baseUrl: string; username: string; hasPassword: boolean; userAgent: string }
  s3: {
    region: string
    bucket: string
    accessKeyId: string
    endpoint: string
    urlStyle?: string
    hasSecretKey: boolean
    userAgent: string
  }
  hasSyncPassword: boolean
  enabled: boolean
  autoSync: boolean
  autoSyncIntervalMinutes: number
  remoteRoot: string
  profile: string
  status: CloudSyncStatus
  remotePath: string
  keyFingerprint: string | null
}

export type CloudRemoteInfo = {
  empty?: boolean
  remotePath?: string
  version?: number
  appVersion?: string
  deviceName?: string
  createdAt?: string
  compatible?: boolean
  incompatibleReason?: string
  keyFingerprint?: string | null
  localKeyFingerprint?: string | null
  keyRequired?: boolean
  hasKeyArtifact?: boolean
}

export type CloudForm = {
  provider: string
  webdavBaseUrl: string
  webdavUsername: string
  webdavPassword: string
  webdavUserAgent: string
  s3Region: string
  s3Bucket: string
  s3AccessKeyId: string
  s3SecretAccessKey: string
  s3Endpoint: string
  s3UrlStyle: string
  s3UserAgent: string
  syncPassword: string
  enabled: boolean
  autoSync: boolean
  autoSyncIntervalMinutes: number
  remoteRoot: string
  profile: string
}

export const S3_URL_STYLE_OPTIONS = [
  { id: 'auto', label: '自动识别（推荐）' },
  { id: 'virtual_host', label: '虚拟主机风格（bucket.endpoint）' },
  { id: 'path', label: '路径风格（endpoint/bucket）' },
]

export const CLOUD_WEBDAV_PRESETS = [
  { label: '坚果云', baseUrl: 'https://dav.jianguoyun.com/dav/', hint: '坚果云需使用「第三方应用密码」（网页版账户信息 → 安全选项生成）。' },
  { label: 'Nextcloud', baseUrl: 'https://', hint: '地址形如 https://域名/remote.php/dav/files/用户名/ 。' },
  { label: '群晖 NAS', baseUrl: 'http://', hint: '需在群晖 WebDAV Server 中启用服务（默认端口 5005）。' },
]

export function cloudFormFromView(view: CloudSyncView): CloudForm {
  return {
    provider: view.provider === 's3' ? 's3' : 'webdav',
    webdavBaseUrl: view.webdav?.baseUrl || '',
    webdavUsername: view.webdav?.username || '',
    webdavPassword: '',
    webdavUserAgent: view.webdav?.userAgent || '',
    s3Region: view.s3?.region || '',
    s3Bucket: view.s3?.bucket || '',
    s3AccessKeyId: view.s3?.accessKeyId || '',
    s3Endpoint: view.s3?.endpoint || '',
    s3UrlStyle: view.s3?.urlStyle || 'auto',
    s3SecretAccessKey: '',
    s3UserAgent: view.s3?.userAgent || '',
    syncPassword: '',
    enabled: Boolean(view.enabled),
    autoSync: Boolean(view.autoSync),
    autoSyncIntervalMinutes: view.autoSyncIntervalMinutes || 5,
    remoteRoot: view.remoteRoot || '',
    profile: view.profile || '',
  }
}

export function cloudPayloadOf(form: CloudForm): Record<string, unknown> {
  return {
    provider: form.provider,
    webdavBaseUrl: form.webdavBaseUrl,
    webdavUsername: form.webdavUsername,
    webdavPassword: form.webdavPassword,
    webdavUserAgent: form.webdavUserAgent,
    s3Region: form.s3Region,
    s3Bucket: form.s3Bucket,
    s3AccessKeyId: form.s3AccessKeyId,
    s3SecretAccessKey: form.s3SecretAccessKey,
    s3Endpoint: form.s3Endpoint,
    s3UrlStyle: form.s3UrlStyle || 'auto',
    s3UserAgent: form.s3UserAgent,
    syncPassword: form.syncPassword,
    enabled: form.enabled,
    autoSync: form.autoSync,
    autoSyncIntervalMinutes: Number(form.autoSyncIntervalMinutes) || 5,
    remoteRoot: form.remoteRoot,
    profile: form.profile,
  }
}

export const fetchCloudSync = (signal?: AbortSignal) => apiCall<CloudSyncView>('/api/cloud-sync', { signal })
export const saveCloudSync = (payload: Record<string, unknown>) =>
  apiCall<CloudSyncView>('/api/cloud-sync', { method: 'PUT', body: payload })
export const testCloudSync = (payload: Record<string, unknown>) =>
  apiCall<Record<string, unknown>>('/api/cloud-sync/test', { method: 'POST', body: payload })
export const fetchCloudRemote = (signal?: AbortSignal) =>
  apiCall<CloudRemoteInfo>('/api/cloud-sync/remote', { signal })
export const cloudSyncUpload = () =>
  apiCall<{ bytes?: number; rows?: Record<string, number> }>('/api/cloud-sync/upload', { method: 'POST', body: {} })
export const cloudSyncDownload = () =>
  apiCall<{ deviceName?: string; safetyBackup?: string }>('/api/cloud-sync/download', { method: 'POST', body: {} })
export const importCloudSyncKey = (password: string) =>
  apiCall<Record<string, unknown>>('/api/cloud-sync/import-key', { method: 'POST', body: { password } })
