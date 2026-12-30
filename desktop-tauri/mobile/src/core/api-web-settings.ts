import { apiCall } from './client'

/**
 * 从 Web 设置页原生移植到 App 的配置接口与类型（全部走现有网关管理 REST 接口）。
 * 字段名、端点与保存载荷与 desktop-tauri/ui-islands 的 Web 设置保持一致。
 */

/* ─── 排队等待 /api/queue ───────────────────────────────── */

export const QUEUE_FIELDS = [
  {
    key: 'queueMaxWaits',
    label: '排队等待次数',
    unit: '次',
    min: 0,
    max: 10,
    hint: '上游繁忙建议稍后重试时，网关最多替请求等待几次。默认 2 次；填 0 表示不等待、直接返回 503。',
  },
  {
    key: 'queueWaitSeconds',
    label: '排队等待秒数',
    unit: '秒',
    min: 0,
    max: 120,
    hint: '每次等待的时长。默认 0 = 跟随上游建议（上游没给建议时用 15 秒）；填 0–120 秒可强制固定时长。',
  },
] as const

/* ─── 流式心跳保活 /api/stream-keepalive ────────────────── */

export type StreamKeepaliveData = {
  enabled: boolean
  seconds: number
  minSeconds: number
  maxSeconds: number
}

/* ─── 会话图片压缩 /api/image-compress ──────────────────── */

export const IMAGE_COMPRESS_FIELDS = [
  {
    key: 'imageCompressMaxEdge',
    label: '长边像素上限',
    unit: '像素',
    min: 256,
    max: 8192,
    hint: '图片最长边超过该值就等比缩小（只缩不放）。默认 2048；调小更省流量，细节会减少。',
  },
  {
    key: 'imageCompressQuality',
    label: '重编码质量',
    unit: '',
    min: 40,
    max: 95,
    hint: '缩放后存为 JPEG 的质量。默认 80，数值越小体积越小、画质越低。',
  },
  {
    key: 'imageCompressThresholdKb',
    label: '触发阈值',
    unit: 'KB',
    min: 0,
    max: 10240,
    hint: '小于该体积的图片保持原样（默认 512KB）；填 0 表示所有内嵌图片都过一遍。',
  },
] as const

/* ─── 网页工具调用 /api/web-tool-emulation ─────────────── */

export type WebToolSettings = {
  enabled: boolean
  providers: Array<{ id: string; label: string; models: unknown[] }>
}

export const fetchQueue = (signal?: AbortSignal) => apiCall<Record<string, unknown>>('/api/queue', { signal })
export const saveQueue = (patch: Record<string, number>) =>
  apiCall<Record<string, unknown>>('/api/queue', { method: 'PUT', body: patch })

export const fetchStreamKeepalive = (signal?: AbortSignal) =>
  apiCall<StreamKeepaliveData>('/api/stream-keepalive', { signal })
export const saveStreamKeepalive = (patch: { enabled?: boolean; seconds?: number }) =>
  apiCall<StreamKeepaliveData>('/api/stream-keepalive', { method: 'PUT', body: patch })

export const fetchImageCompress = (signal?: AbortSignal) =>
  apiCall<Record<string, unknown>>('/api/image-compress', { signal })
export const saveImageCompress = (patch: Record<string, boolean | number>) =>
  apiCall<Record<string, unknown>>('/api/image-compress', { method: 'PUT', body: patch })

export const fetchWebTools = (signal?: AbortSignal) =>
  apiCall<WebToolSettings>('/api/web-tool-emulation', { signal })
export const saveWebTools = (enabled: boolean) =>
  apiCall<WebToolSettings>('/api/web-tool-emulation', { method: 'PUT', body: { enabled } })

/* ─── 数据保留 /api/retention ───────────────────────────── */

export type RetentionFieldDef = {
  key: string
  label: string
  unit: string
  min: number
  max: number
  hint: string
}

export const RETENTION_FIELDS: ReadonlyArray<RetentionFieldDef> = [
  {
    key: 'logRetentionDays',
    label: '事件日志保留天数',
    unit: '天',
    min: 1,
    max: 99999,
    hint: '登录 / 账号切换 / 429 切换等系统事件保留天数。',
  },
  {
    key: 'logRetentionCount',
    label: '日志保留数量上限',
    unit: '条',
    min: 1,
    max: 100_000_000,
    hint: '默认 10000 条，超出后清理最旧的事件日志。',
  },
  {
    key: 'requestLogRetentionDays',
    label: '请求日志保留天数',
    unit: '天',
    min: 1,
    max: 99999,
    hint: '逐条模型调用记录保留天数，同时受数量上限限制。',
  },
  {
    key: 'requestLogRetentionCount',
    label: '请求日志保留数量上限',
    unit: '条',
    min: 1,
    max: 100_000_000,
    hint: '默认 100 万条，超出后清理最旧记录；不影响按天聚合报表。',
  },
  {
    key: 'dailyAggregateRetentionDays',
    label: '按天聚合保留天数',
    unit: '天',
    min: 1,
    max: 99999,
    hint: '热力图与按天趋势数据的保留天数（默认近似全量保留）。',
  },
]

export const fetchRetention = (signal?: AbortSignal) =>
  apiCall<Record<string, unknown>>('/api/retention', { signal })
export const saveRetention = (patch: Record<string, number | boolean>) =>
  apiCall<Record<string, unknown>>('/api/retention', { method: 'PUT', body: patch })

/* ─── IP 黑名单与防爆破 /api/panel/ip-blacklist ─────────── */

export type IpBanScope = 'panel' | 'all'
export type IpBlacklistSettings = {
  enabled: boolean
  maxFailures: number
  banMinutes: number
  progressive: boolean
  scope: IpBanScope
  exemptLoopback: boolean
}
export type IpBlacklistEntry = {
  ip: string
  source: 'auto' | 'manual'
  reason: string
  bannedAt: number
  expiresAt: number | null
  remainingSeconds: number | null
  strikes: number
}
export type IpBlacklistSnapshot = {
  settings: IpBlacklistSettings
  entries: IpBlacklistEntry[]
  clientIp: string
  progressiveCapMinutes: number
}

export const fetchIpBlacklist = (signal?: AbortSignal) =>
  apiCall<IpBlacklistSnapshot>('/api/panel/ip-blacklist', { signal })
export const saveIpBlacklistSettings = (patch: Partial<IpBlacklistSettings>) =>
  apiCall<IpBlacklistSnapshot>('/api/panel/ip-blacklist/settings', { method: 'PUT', body: patch })
export const banIpAddress = (payload: { ip: string; durationMinutes: number | null; reason?: string }) =>
  apiCall<IpBlacklistSnapshot>('/api/panel/ip-blacklist/ban', { method: 'POST', body: payload })
export const unbanIpAddress = (ip: string) =>
  apiCall<IpBlacklistSnapshot>('/api/panel/ip-blacklist/unban', { method: 'POST', body: { ip } })

export const changePanelUsername = (currentPassword: string, newUsername: string) =>
  apiCall<{ ok?: boolean; username?: string }>('/api/panel/change-username', {
    method: 'POST',
    body: { currentPassword, newUsername },
  })

/* ─── 系统提示词规则 /api/prompt/rules ──────────────────── */

export type PromptMode = 'passthrough' | 'custom' | 'append'
export type PromptField = 'provider' | 'client' | 'model' | 'upstream_model'
export type PromptOperator = 'is' | 'is_not' | 'contains' | 'not_contains' | 'glob' | 'regex'
export type PromptLogic = 'all' | 'any'
export type PromptCondition = { id: string; field: PromptField; op: PromptOperator; values: string[] }
export type PromptContent = { mode: PromptMode; file: string; text: string }
export type PromptContentView = PromptContent & {
  effectiveText: string
  source: 'none' | 'builtin' | 'inline' | 'file'
  lines: number
  fileError: string | null
}
export type PromptRule = PromptContent & {
  id: string
  name: string
  enabled: boolean
  logic: PromptLogic
  conditions: PromptCondition[]
}
export type PromptRuleView = PromptRule & PromptContentView
export type PromptConfig = { rules: PromptRule[]; fallback: PromptContent }
export type PromptConfigView = { rules: PromptRuleView[]; fallback: PromptContentView }
export type PromptOption = { id: string; label: string }
export type PromptView = {
  config: PromptConfigView
  revision: string
  providers: PromptOption[]
  clients: PromptOption[]
  models: string[]
  upstreamModels?: string[]
  maxRules: number
  maxConditions: number
  maxValues: number
  maxTextBytes: number
  configError: string | null
}

export const fetchPromptRules = (signal?: AbortSignal) =>
  apiCall<PromptView>('/api/prompt/rules', { signal })
export const savePromptRules = (config: PromptConfig, revision: string) =>
  apiCall<PromptView>('/api/prompt/rules', { method: 'PUT', body: { config, revision } })

export function randomToken(): string {
  try {
    const bytes = crypto.getRandomValues(new Uint8Array(12))
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  } catch {
    return Math.random().toString(36).slice(2) + Date.now().toString(36)
  }
}

export function promptConfigPayload(config: PromptConfig): PromptConfig {
  const content = (c: PromptContent): PromptContent => ({ mode: c.mode, file: c.file || '', text: c.text ?? '' })
  return {
    fallback: content(config.fallback),
    rules: config.rules.map(rule => ({
      ...content(rule),
      id: rule.id,
      name: rule.name,
      enabled: rule.enabled,
      logic: rule.logic,
      conditions: rule.conditions.map(c => ({ id: c.id, field: c.field, op: c.op, values: [...c.values] })),
    })),
  }
}

export function isPromptModelField(field: PromptField): boolean {
  return field === 'model' || field === 'upstream_model'
}

export function promptOperators(field: PromptField): PromptOperator[] {
  return isPromptModelField(field)
    ? ['is', 'is_not', 'contains', 'not_contains', 'glob', 'regex']
    : ['is', 'is_not']
}

export function promptModeHint(mode: PromptMode): string {
  switch (mode) {
    case 'custom':
      return '替换：移除客户端的系统提示词与开发者指令，改用这里的提示词。'
    case 'append':
      return '追加：保留客户端提示词，再追加这份提示词。'
    default:
      return '透传：保留客户端提示词，不追加或替换。'
  }
}

export function promptSourceLabel(content?: PromptContentView): string {
  if (!content || content.mode === 'passthrough') return '原样出站'
  const label = content.source === 'inline' ? '自定义正文' : content.source === 'file' ? '提示词文件' : '内置默认'
  return content.lines ? `${label} · ${content.lines} 行` : label
}

export function promptBasicError(
  config: PromptConfig,
  view: Pick<PromptView, 'maxRules' | 'maxConditions' | 'maxValues' | 'maxTextBytes'>,
): string {
  if (config.rules.length > view.maxRules) return `规则数量已达上限（${view.maxRules}）`
  for (const rule of config.rules) {
    if (!rule.name.trim()) return '规则名称不能为空'
    if (rule.conditions.length < 1 || rule.conditions.length > view.maxConditions) {
      return `规则「${rule.name}」的条件数量需为 1–${view.maxConditions} 条`
    }
    for (const cond of rule.conditions) {
      if (cond.values.length < 1 || cond.values.length > view.maxValues) {
        return `规则「${rule.name}」的每条条件需要 1–${view.maxValues} 个匹配值`
      }
      if (cond.values.some(v => !v.trim())) return `规则「${rule.name}」存在空白匹配值`
    }
    if (view.maxTextBytes > 0 && new Blob([rule.text]).size > view.maxTextBytes) {
      return `规则「${rule.name}」的提示词正文超出大小上限`
    }
  }
  return ''
}

/* ─── 客户端识别 /api/client-identification ─────────────── */

export type ClientRule = {
  id: string
  enabled: boolean
  header: string
  matchType: 'product' | 'prefix' | 'contains' | 'exact'
  pattern: string
  clientId: string
}
export type CustomClient = { id: string; name: string }
export type ClientSettings = { acceptDeclarations: boolean; clients: CustomClient[]; rules: ClientRule[] }
export type ClientIdentificationView = {
  config: ClientSettings
  revision: string
  builtins: { id: string; name: string; value: string; products: string[] }[]
  headers: string[]
  declarationHeader: string
  maxRules: number
  maxClients: number
}

export const fetchClientIdentification = (signal?: AbortSignal) =>
  apiCall<ClientIdentificationView>('/api/client-identification', { signal })
export const saveClientIdentification = (config: ClientSettings, revision: string) =>
  apiCall<ClientIdentificationView>('/api/client-identification', {
    method: 'PUT',
    body: { config, revision },
  })

export function blankClientRule(header = 'user-agent'): ClientRule {
  return {
    id: `rule-${randomToken()}`,
    enabled: true,
    header,
    matchType: header === 'user-agent' ? 'product' : 'exact',
    pattern: '',
    clientId: '',
  }
}

export function clientConfigError(config: ClientSettings, view: ClientIdentificationView): string {
  if (config.rules.length > view.maxRules) return '识别规则数量已达上限'
  if (config.clients.length > view.maxClients) return '自定义客户端数量已达上限'
  const names = new Set(
    view.builtins.flatMap(c => [c.name, c.id, c.value, ...c.products]).map(n => String(n).toLowerCase()),
  )
  for (const client of config.clients) {
    const name = client.name
    if (!name.trim() || name.trim() !== name || name.length > 80) {
      return '客户端名称不能为空或首尾带空格，最长 80 个字符'
    }
    if (names.has(name.toLowerCase())) return `客户端名称重复或与内置名称冲突：${name}`
    names.add(name.toLowerCase())
  }
  const clientIds = new Set([...view.builtins, ...config.clients].map(c => c.id))
  for (const rule of config.rules) {
    if (!rule.pattern.trim() || rule.pattern.trim() !== rule.pattern || rule.pattern.length > 256) {
      return '匹配内容不能为空、首尾不能有空格，且最长 256 个字符'
    }
    if (!clientIds.has(rule.clientId)) return '每条规则都要选择归属客户端'
    if (!view.headers.includes(rule.header)) return '规则包含不可用的识别请求头'
    if (rule.matchType === 'product' && (rule.header !== 'user-agent' || !/^[a-z0-9_. -]+$/i.test(rule.pattern))) {
      return '产品名不能包含斜杠或版本号，请改用前缀匹配'
    }
  }
  return ''
}
/* ─── IP 白名单 /api/panel/ip-whitelist ─────────────────── */

export type IpWhitelistSettings = {
  enabled: boolean
  scope: 'all' | 'panel' | 'gateway'
  exemptLoopback: boolean
}

export type IpWhitelistEntry = {
  cidr: string
  note?: string
  createdAt?: number
}

export type IpWhitelistSnapshot = {
  settings: IpWhitelistSettings
  entries: IpWhitelistEntry[]
  envEntries: string[]
  envDisabled: boolean
  clientIp?: string | null
}

export const fetchIpWhitelist = (signal?: AbortSignal) =>
  apiCall<IpWhitelistSnapshot>('/api/panel/ip-whitelist', { signal })
export const saveIpWhitelistSettings = (patch: Partial<IpWhitelistSettings>) =>
  apiCall<IpWhitelistSnapshot>('/api/panel/ip-whitelist/settings', { method: 'PUT', body: patch })
export const addIpWhitelistEntry = (payload: { cidr: string; note?: string }) =>
  apiCall<IpWhitelistSnapshot>('/api/panel/ip-whitelist/add', { method: 'POST', body: payload })
export const removeIpWhitelistEntry = (cidr: string) =>
  apiCall<IpWhitelistSnapshot>('/api/panel/ip-whitelist/remove', { method: 'POST', body: { cidr } })
export const clearIpWhitelist = () =>
  apiCall<IpWhitelistSnapshot>('/api/panel/ip-whitelist/clear', { method: 'POST', body: {} })

/* ─── 关键词替换（指纹清洗）规则 /api/sanitize ───────────── */

export type SanitizeRule = {
  id: string
  name: string
  enabled: boolean
  matchType: 'literal' | 'regex'
  pattern: string
  replacement: string
  repeat: boolean
  roles?: string[]
}

export type SanitizeServerState = {
  sanitizeBlacklistFingerprints: boolean
  sanitizeToolDescriptions?: boolean
  sanitizeFingerprintRules: SanitizeRule[]
  sanitizeFingerprintProviders: string[]
  defaultRules?: SanitizeRule[]
  defaultProviders?: string[]
  customRules?: boolean
  saved?: boolean
  providerOptions?: Array<{ id: string; label: string }>
  roleOptions?: string[]
  limits?: {
    maxRules?: number
    maxNameChars?: number
    maxPatternChars?: number
    maxReplacementChars?: number
  }
}

export type SanitizeSavePatch = {
  sanitizeBlacklistFingerprints?: boolean
  sanitizeToolDescriptions?: boolean
  sanitizeFingerprintRules?: SanitizeRule[] | null
  sanitizeFingerprintProviders?: string[] | null
}

export const fetchSanitizeState = (signal?: AbortSignal) =>
  apiCall<SanitizeServerState>('/api/sanitize', { signal })
export const saveSanitizeState = (patch: SanitizeSavePatch) =>
  apiCall<SanitizeServerState>('/api/sanitize', { method: 'PUT', body: patch })
