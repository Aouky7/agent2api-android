import { apiCall } from './client'
import { watchClaimVerification } from './claim-verification'
import { locale } from './i18n'
import type { UsageQueryRow } from '../../../ui-shared/usage-query-state'
import type { UsageQueryStart, UsageQueryTask } from '../../../ui-shared/usage-query-task'
import type { UsageQuerySettings } from '../../../ui-shared/usage-query-settings'
import type { CreditExpirySummary } from '../../../ui-shared/credit-expiry'

/* ─── 会话与账号 ─────────────────────────────────────────── */

export type AccountFeatureFlags = {
  usage?: boolean
  usageDetail?: boolean
  creditDetail?: boolean
  creditExpiry?: boolean
  [key: string]: unknown
}

export type ProviderSummary = {
  id?: string
  label?: string
  count?: number
  category?: 'agent' | 'web'
  source?: 'builtin' | 'plugin'
  loginAvailable?: boolean
}

export type RateLimitInfo = {
  status?: number | string
  code?: string | number
  resetAt?: number
  kind?: string
  message?: string
}

export type Account = {
  id: string
  detailsLoaded?: boolean
  provider?: string
  name?: string
  displayName?: string
  nameCustom?: boolean
  nickname?: string
  email?: string
  enabled?: boolean
  available?: boolean
  hasCredentials?: boolean
  priority?: number
  edition?: string
  editionLabel?: string
  tokenExpiresAt?: number
  expiresAt?: number
  hasAccessToken?: boolean
  accessTokenExpiresAt?: number | null
  hasRefreshToken?: boolean
  refreshTokenLongLived?: boolean
  refreshExpiresAt?: number | null
  refreshTokenExpiresAt?: number | null
  canRefresh?: boolean
  needsRelogin?: boolean
  needsReloginReason?: string
  isGuest?: boolean
  rateLimits?: Record<string, RateLimitInfo>
  routingCooldowns?: Record<string, RateLimitInfo>
  providerCooldown?: RateLimitInfo
  breakerUntil?: number
  breakerFailures?: number
  upstreamCooldownUntil?: number | null
  upstreamBlockedReason?: string
  claimPlans?: Record<string, unknown>
  proxy?: {
    source?: string
    id?: string
    label?: string
    protocol?: string
    host?: string
    port?: number | null
    config?: {
      source?: string
      proxyId?: string
    } | null
  } | null
  maxConcurrent?: number
  maxRpm?: number
  rpmWaitSeconds?: number
  balanceQuery?: { scheme?: string; [key: string]: unknown } | null
  usageQuery?: Partial<UsageQuerySettings>
  [key: string]: unknown
}

export type AccountListSummary = {
  total?: number
  enabled?: number
  disabled?: number
  available?: number
  limited?: number
  rateLimited?: number
  needsRelogin?: number
}

export type SessionPayload = {
  health?: {
    upstreamConfigured?: boolean
    upstreamBaseUrl?: string | null
    authSource?: string | null
    unavailableReason?: string | null
  }
  accounts?: {
    currentAccountId?: string | null
    currentAccountIds?: Record<string, string | null>
    accounts?: Account[]
    total?: number
    summary?: AccountListSummary
    providerIcons?: Record<string, string>
    providers?: ProviderSummary[]
  }
  providerIcons?: Record<string, string>
  providerIconsRev?: string
  providerIconsUnchanged?: boolean
  accountFeatures?: Record<string, AccountFeatureFlags>
  claimVerificationProviders?: string[]
  accountVerificationProviders?: string[]
  lastRequestModel?: string | null
  routedAccountId?: string | null
  defaultModel?: string | null
  proxies?: { optionCount?: number; clashAvailable?: boolean; clashError?: string | null }
  models?: Array<{ id?: string; name?: string; provider?: string; providerLabel?: string }>
}

export function fetchSession(
  signal?: AbortSignal,
  options?: { accountsIndex?: boolean; iconsRev?: string },
): Promise<SessionPayload> {
  const params = new URLSearchParams()
  if (options?.accountsIndex !== false) params.set('accounts', 'index')
  if (options?.iconsRev) params.set('iconsRev', options.iconsRev)
  const qs = params.toString()
  return apiCall<SessionPayload>(qs ? `/api/session?${qs}` : '/api/session', { signal })
}

export function fetchAccounts(signal?: AbortSignal): Promise<{
  accounts?: Account[]
  providers?: ProviderSummary[]
  currentAccountId?: string | null
  currentAccountIds?: Record<string, string | null>
}> {
  return apiCall('/api/accounts', { signal })
}

export function fetchAccount(id: string, signal?: AbortSignal): Promise<Account> {
  return apiCall(`/api/accounts/${encodeURIComponent(id)}`, { signal })
}

export function setAccountEnabled(id: string, enabled: boolean): Promise<unknown> {
  return apiCall(`/api/accounts/${encodeURIComponent(id)}`, { method: 'PATCH', body: { enabled } })
}

export function updateAccountPatch(
  id: string,
  patch: {
    name?: string
    enabled?: boolean
    priority?: number
    proxy?: unknown
    maxConcurrent?: number
    maxRpm?: number
    rpmWaitSeconds?: number
    usageQuery?: UsageQuerySettings
  },
): Promise<unknown> {
  return apiCall(`/api/accounts/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch })
}

export function deleteAccount(id: string): Promise<unknown> {
  return apiCall(`/api/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function refreshAccount(id: string): Promise<unknown> {
  return apiCall('/api/accounts/refresh', { method: 'POST', body: { id } })
}

export function refreshExpiringAccounts(): Promise<unknown> {
  return apiCall('/api/accounts/refresh-expiring', { method: 'POST' })
}

export function promoteAccount(id: string): Promise<unknown> {
  return apiCall('/api/accounts/current', { method: 'POST', body: { id } })
}

export function clearAccountRateLimits(
  id: string,
  model?: string,
  includeProvider = true,
): Promise<unknown> {
  return apiCall(`/api/accounts/${encodeURIComponent(id)}/rate-limits/clear`, {
    method: 'POST',
    body: model ? { model } : { includeProvider },
  })
}

/* ─── 账号余额与额度 ─────────────────────────────────────── */

/** 服务端把余额读数放在 `usage` 里；保留少量旧字段兼容老快照。 */
export type UsageRow = UsageQueryRow & {
  provider?: string
  ok?: boolean
  summary?: string | null
  balance?: string | number | null
  remaining?: string | number | null
  total?: string | number | null
  used?: string | number | null
  unit?: string | null
  percentUsed?: number | null
  updatedAt?: number | null
  items?: Array<{
    label?: string
    used?: string | number | null
    total?: string | number | null
    remaining?: string | number | null
    unit?: string | null
  }>
}

export type DailyBurnSample = {
  at: number
  kind: 'first' | 'burn' | 'gain' | 'reset' | 'unchanged'
  delta?: number
  balance: number
}

export type DailyBurnSummary = {
  status: 'normal' | 'sampling'
  used: number
  added: number
  resets: number
  unit: string
  firstAt: number
  firstBalance: number
  currentAt: number
  currentBalance: number
  samples?: DailyBurnSample[]
}

export type GroupDailyBurnSummary = {
  used: number
  counted: number
  sampling: number
  total: number
  unit: string
  lowEstimate: boolean
}

export type GroupRatioReading = {
  label: string
  percent: number | null
  unlimited: boolean
  shortWindow?: boolean
}

export type GroupBalanceData = {
  counted: number
  total: number
  sum: number | null
  unlimited: number
  unit: string
  failed: number
  verificationRequired?: number
  uncountable: number
  pending: number
  partial: number
  scope?: 'group' | 'filtered'
  additive: boolean
  ratio: {
    percent: number
    hasShortWindow: boolean
    adjusted: boolean
    windows: GroupRatioReading[]
  } | null
  expiring?: CreditExpirySummary
}

export type UsageSnapshot = {
  at?: number
  results?: UsageRow[]
  queries?: UsageQueryTask[]
  dailyBurn?: Record<string, DailyBurnSummary>
  dailyBurnRev?: number
  resultsRev?: string
  resultsUnchanged?: boolean
  partial?: boolean
}

export function fetchUsageSnapshot(
  signal?: AbortSignal,
  ids?: string[],
  options?: { resultsRev?: string },
): Promise<UsageSnapshot> {
  const resultsRev = options?.resultsRev?.trim()
  if (ids) {
    return apiCall<UsageSnapshot>('/api/accounts/usage/snapshot', {
      method: 'POST',
      body: resultsRev ? { ids, resultsRev } : { ids },
      signal,
    })
  }
  const path = resultsRev
    ? `/api/accounts/usage/snapshot?resultsRev=${encodeURIComponent(resultsRev)}`
    : '/api/accounts/usage/snapshot'
  return apiCall<UsageSnapshot>(path, { signal })
}

export function fetchAccountUsage(id: string): Promise<{ results?: UsageRow[] }> {
  return apiCall<{ results?: UsageRow[] }>(`/api/accounts/usage?id=${encodeURIComponent(id)}`)
}

export function startUsageQuery(
  target?: string | string[],
  replace = true,
): Promise<UsageQueryStart> {
  if (Array.isArray(target)) {
    return apiCall<UsageQueryStart>('/api/accounts/usage/start', {
      method: 'POST',
      body: { ids: target, replace },
    })
  }
  return apiCall<UsageQueryStart>('/api/accounts/usage/start', {
    method: 'POST',
    body: { id: target || null, replace },
  })
}

export function cancelUsageQuery(
  id: string,
  requestId: string,
): Promise<{ cancelled?: boolean }> {
  return apiCall<{ cancelled?: boolean }>('/api/accounts/usage/cancel', {
    method: 'POST',
    body: { id, requestId },
  })
}

/* ─── 动态添加账号 ───────────────────────────────────────── */

import type {
  LoginQr,
  PluginCaptchaConfig,
  PluginCaptchaEngine,
} from '../../../ui-shared/plugin-captcha-frames'

export type DynamicLoginPromptOption = {
  value: string
  label: string
}

export type DynamicLoginField = {
  key?: string
  name?: string
  label?: string
  placeholder?: string
  type?: string
  secret?: boolean
  optional?: boolean
  required?: boolean
  description?: string
  hint?: string
  default?: string
  defaultValue?: string
  options?: DynamicLoginPromptOption[]
  when?: { key: string; op?: 'eq' | 'neq'; value: string }
}

export type SmsChallenge =
  | (PluginCaptchaConfig & { type: PluginCaptchaEngine })
  | { type: 'external'; url: string }

export type SmsConfig = {
  phoneLabel: string
  phonePlaceholder: string
  countryCodes: Array<{ value: string; label: string }>
  phoneMinLength: number
  phoneMaxLength: number
  codeMinLength: number
  codeMaxLength: number
  resendAfterSeconds: number
  expiresAfterSeconds: number
  challenge?: PluginCaptchaConfig & { type: Exclude<PluginCaptchaEngine, 'geetest'> }
}

export type DynamicLoginMethod = {
  methodIndex?: number
  index?: number
  id?: string
  type?: string
  kind?: string
  label?: string
  title?: string
  description?: string
  instructions?: string
  unavailableReason?: string
  localOnly?: boolean
  desktopOnly?: boolean
  embeddedOnly?: boolean
  manualCallback?: boolean
  callbackInput?: 'url' | 'code'
  browserMode?: 'none' | 'external' | 'embedded'
  prompts?: DynamicLoginField[]
  fields?: DynamicLoginField[]
  inputs?: DynamicLoginField[]
  dynamicPrompts?: boolean
  file?: {
    field: string
    accept: string
    maxBytes: number
    binary: boolean
  }
  sms?: SmsConfig
}

export type DynamicLoginStart = {
  state?: string
  flow?: string
  provider?: string
  methodIndex?: number
  managedLogin?: boolean
  url?: string
  authUrl?: string
  instructions?: string
  browserMode?: string
  manualCallback?: boolean
  callbackInput?: 'url' | 'code'
  pollIntervalMs?: number
  interactionType?: string
}

export type SmsInteractionStep = {
  id: string
  type: 'sms'
  title: string
  sms: {
    config: SmsConfig
    phone: string
    countryCode: string
    sent: boolean
    expired: boolean
    retryAfterSeconds: number
    expiresAfterSeconds: number
    message?: string
    challenge: SmsChallenge | null
  }
}

export type GenericInteractionStep = {
  id: string
  type?: 'generic'
  title: string
  message: string
  fields: Array<{
    key: string
    label: string
    type: 'text' | 'select'
    secret: boolean
    optional: boolean
    options: Array<{ value: string; label: string }>
  }>
  captcha?: PluginCaptchaConfig | null
  qr?: LoginQr | null
}

export type ManagedInteractionStep = {
  id: string
  type: 'managed'
  provider: string
  flow: string
  methodIndex: number
  status: 'preparing' | 'ready' | 'processing'
  title: string
  message: string
  fields: []
  expiresAt: number
  remainingMs: number
  captcha: null | {
    engine: 'aliyun'
    protocol: 'v2'
    configId: string
    prefix: string
    sceneId: string
    region: string
  }
  browser: null | {
    url: string
    browserMode: 'external' | 'embedded'
    manualCallback: boolean
    callbackInput: 'url'
  }
}

export type LoginInteractionStep = SmsInteractionStep | GenericInteractionStep | ManagedInteractionStep

export type DynamicLoginWait = {
  pending?: boolean
  done?: boolean
  saved?: boolean | null
  error?: string
  instructions?: string
  hint?: string
  session?: {
    accountId?: string
    nickname?: string
    provider?: string
  } | null
}

export function fetchLoginMethods(provider: string, signal?: AbortSignal): Promise<{
  methods?: DynamicLoginMethod[]
  provider?: string
  label?: string
}> {
  return apiCall(
    `/api/session/login/methods?provider=${encodeURIComponent(provider)}&locale=${encodeURIComponent(locale())}`,
    { signal },
  )
}

export function startDynamicLogin(input: {
  provider: string
  methodIndex: number
  inputs: Record<string, string>
}): Promise<DynamicLoginStart> {
  return apiCall('/api/session/login/start', {
    method: 'POST',
    body: { ...input, mode: 'external' },
    quiet: true,
  })
}

export function waitDynamicLogin(state: string, signal?: AbortSignal): Promise<DynamicLoginWait> {
  return apiCall(`/api/session/login/wait?state=${encodeURIComponent(state)}`, {
    signal,
    quiet: true,
  })
}

export function cancelDynamicLogin(state: string): Promise<{ canceled?: boolean }> {
  return apiCall('/api/session/login/cancel', {
    method: 'POST',
    body: { state },
    quiet: true,
  })
}

export function fetchLoginInteraction(
  state: string,
  signal?: AbortSignal,
): Promise<{ interaction: LoginInteractionStep | null }> {
  return apiCall(`/api/session/login/interaction?state=${encodeURIComponent(state)}`, {
    signal,
    quiet: true,
  })
}

export function submitLoginInteraction(
  body: Record<string, unknown>,
): Promise<{ accepted?: boolean; accountId?: string }> {
  return apiCall('/api/session/login/interaction', {
    method: 'POST',
    body,
    quiet: true,
  })
}

export function submitDynamicCallback(
  state: string,
  callbackUrl: string,
): Promise<{ accountId?: string; accepted?: boolean; retryable?: boolean; nextUrl?: string; hint?: string }> {
  return apiCall('/api/session/login/callback', {
    method: 'POST',
    body: { state, callbackUrl },
    quiet: true,
  })
}

export function createAccountDirect(input: {
  provider: string
  methodIndex: number
  name?: string
  inputs: Record<string, string>
  authFileContent?: string
  authFileB64?: string
  authFileName?: string
  bundlePassword?: string
}): Promise<{
  account?: { id?: string; provider?: string }
  warning?: string
  batch?: boolean
  added?: number
  updated?: number
  skipped?: number
  failed?: number
}> {
  return apiCall('/api/accounts', { method: 'POST', body: input })
}

/* ─── 签到中心 ───────────────────────────────────────────── */

export type CheckinAccountItem = {
  id: string
  name?: string
  provider?: string
  providerLabel?: string
  enabled?: boolean
  todayDone?: boolean
  lastAt?: number | null
  lastOutcome?: string | null
  lastMessage?: string | null
  lastCredit?: number | null
  streak?: number | null
}

export type CheckinProviderGroup = {
  provider: string
  label?: string
  todayDone?: number
  todayEligible?: number
  accounts?: CheckinAccountItem[]
}

export type CheckinCenterPayload = {
  daily?: {
    todayDone?: number
    todayEligible?: number
    providers?: CheckinProviderGroup[]
    accounts?: CheckinAccountItem[]
  }
  auto?: {
    enabled?: boolean
  }
}

export type CheckinRunResult = {
  total?: number
  succeeded?: number
  alreadyDone?: number
  failed?: number
  /** 批量没签完时的原因：时间预算用完（`deadline`）或被叫停（`cancelled`）；签完了没有这个键 */
  stopped?: 'deadline' | 'cancelled'
  /** 批量没签完时，还有多少个账号没轮到 */
  remaining?: number
  results?: Array<{
    id?: string
    name?: string
    provider?: string
    outcome?: string
    message?: string
    credit?: number | null
  }>
}

/** 批量没签完时的说明，拼在完成提示后面；签完了是空串 */
export function checkinStoppedNote(result?: CheckinRunResult | null): string {
  if (!result?.stopped) return ''
  const left = result.remaining ?? 0
  return result.stopped === 'cancelled'
    ? `，已停止，还有 ${left} 个没轮到`
    : `，这一轮先停下，还有 ${left} 个没轮到，再点一次接着签`
}

export function fetchHomeCheckinSummary(signal?: AbortSignal): Promise<CheckinCenterPayload> {
  return apiCall('/api/checkin-center?view=summary', { signal })
}

export function fetchCheckinCenter(signal?: AbortSignal): Promise<CheckinCenterPayload> {
  return apiCall('/api/checkin-center', { signal })
}

export async function runCheckin(id?: string): Promise<CheckinRunResult> {
  const stop = watchClaimVerification(id)
  try {
    return await apiCall('/api/accounts/checkin', { method: 'POST', body: id ? { id } : {} })
  } finally {
    stop()
  }
}

export function setAutoCheckin(enabled: boolean): Promise<unknown> {
  return apiCall('/api/auto-checkin', { method: 'POST', body: { enabled } })
}

/* ─── 统计与总览 ─────────────────────────────────────────── */

/** 与 Web 报表共用的用量读数形状（/api/stats/summary）。字段都可缺省。 */
export type StatsUsage = {
  requests?: number
  success?: number | null
  failures?: number | null
  successRate?: number | null
  totalTokens?: number
  promptTokens?: number | null
  completionTokens?: number | null
  cacheReadTokens?: number | null
  cacheRate?: number | null
  tokenDetailsComplete?: boolean
  costUsd?: number
  unpricedRequests?: number
  lastUsedAt?: number | null
}

export type StatsOverview = StatsUsage & {
  successful?: number
  tokens?: number
  activeDays?: number
  streak?: number
  topModel?: { model?: string; tokens?: number; percentage?: number } | null
}

/** 排行 / 环形图 / 来源透视共用的一条。 */
export type StatsDimension = StatsUsage & {
  id?: string
  label?: string
  model?: string
  tokens?: number
  source?: string
  filterValue?: string
  state?: 'enabled' | 'disabled' | 'deleted'
  provider?: string
  providerLabel?: string
  mergedSources?: string[]
}

export type StatsSlice = StatsUsage & {
  id?: string
  model?: string
  label?: string
  tokens?: number
}

export type StatsDay = StatsUsage & {
  date?: string
  tokens?: number
  models?: StatsSlice[]
  clients?: StatsSlice[]
  apiKeys?: StatsSlice[]
}

export type StatsHour = StatsUsage & {
  hour?: string
  rate?: number
  hitTokens?: number
  inputTokens?: number
  tokensPerSec?: number | null
  speedDecodeTokens?: number
  speedDecodeMs?: number
  speedSamples?: number
  models?: StatsSlice[]
}

export type CacheRateWindow = { inputTokens?: number; hitTokens?: number; rate?: number }
export type StatsHeatmapDay = { date?: string; requests?: number; tokens?: number; costUsd?: number }
export type StatsHeatmapWeek = { year?: number; week?: number; requests?: number; tokens?: number; costUsd?: number }
export type StatsHeatmapMonth = { year?: number; month?: number; requests?: number; tokens?: number; costUsd?: number }

export type StatsSourceDetail = {
  id?: string
  label?: string
  filterValue?: string
  source?: string
  requests?: number
  totalTokens?: number
  costUsd?: number
  unpricedRequests?: number
  detailsComplete?: boolean
  modelsComplete?: boolean
  apiKeysComplete?: boolean
  clients?: StatsDimension[]
  models?: StatsDimension[]
  apiKeys?: StatsDimension[]
}

export type StatsSummary = {
  range?: string
  startDate?: string
  endDate?: string
  origin?: string
  hasLocalDirect?: boolean
  currency?: 'usd' | 'cny'
  exchangeRate?: number
  fx?: { rate: number; updatedAt: number; stale: boolean; fallback: boolean }
  overview?: StatsOverview
  models?: StatsDimension[]
  providers?: StatsDimension[]
  accounts?: StatsDimension[]
  clients?: StatsDimension[]
  clientIps?: StatsDimension[]
  apiKeys?: StatsDimension[]
  apiKeyDetail?: StatsSourceDetail | null
  clientDetail?: StatsSourceDetail | null
  heatmap?: StatsHeatmapDay[]
  heatmapWeeks?: StatsHeatmapWeek[]
  heatmapMonths?: StatsHeatmapMonth[]
  cacheRates?: Record<string, CacheRateWindow>
  cacheTrend24h?: StatsHour[]
  dailyTrend?: StatsDay[]
}

export type StatsRange = 'today' | 'yesterday' | '7' | '30' | 'month' | 'all' | 'custom'
export type StatsOrigin = 'all' | 'gateway' | 'local_direct'

/** 报表查询条件：origin 仅影响网关转发/本机直连的来源筛选；apiKey/client/view 用于来源明细。 */
export type StatsQueryOptions = {
  origin?: StatsOrigin
  startDate?: string
  endDate?: string
  apiKey?: string
  client?: string
  view?: 'sourceDetail'
}

export function statsQueryString(range: StatsRange, options: StatsQueryOptions = {}): string {
  const params = new URLSearchParams({ range })
  if (options.startDate) params.set('startDate', options.startDate)
  if (options.endDate) params.set('endDate', options.endDate)
  if (options.origin && options.origin !== 'all') params.set('origin', options.origin)
  if (options.apiKey !== undefined) params.set('apiKey', options.apiKey)
  if (options.client !== undefined) params.set('client', options.client)
  if (options.view) params.set('view', options.view)
  return params.toString()
}

export function fetchStatsSummary(
  range: StatsRange,
  signal?: AbortSignal,
  options: StatsQueryOptions = {},
): Promise<StatsSummary> {
  return apiCall<StatsSummary>(`/api/stats/summary?${statsQueryString(range, options)}`, { signal })
}

/* ─── 模型管理与测试 ─────────────────────────────────────── */

export type ManageModel = {
  id?: string
  name?: string
  provider?: string
  providerLabel?: string
  source?: string
  kind?: string
  enabled?: boolean
  aliases?: string[]
  supports_image_generation?: boolean
  supports_image_editing?: boolean
  effectiveProtocol?: string
  supports_embeddings?: boolean
  supports_rerank?: boolean
  supports_decisions?: boolean
  toolCallingMode?: string | null
  reasoningLevels?: string[] | null
  pricing?: import('./pricing').ModelPricingInfo | null
  credits?: unknown
  capabilities?: Record<string, unknown> | null
  capOverrides?: unknown
  capSources?: Record<string, unknown> | null
  reasoningDefaultLevel?: unknown
  reasoningFixedLevel?: unknown
  reasoningBindingSupported?: unknown
  reasoningSource?: unknown
  modelsDevCanonical?: unknown
  modelsDevLevelsProvider?: unknown
  output_modalities?: string[]
  visibility?: unknown
  upstreamStatus?: string | null
  refreshedAt?: number
  protocol?: string
  providerProtocol?: string
  imagesEditStyle?: string
  effectiveImagesEditStyle?: string
  providerImagesEditStyle?: string
}

export type ManageMapping = {
  alias?: string
  target?: string
  provider?: string
  enabled?: boolean
  isDefault?: boolean
  dangling?: boolean
  reasoning?: string
  ownedBy?: string | null
  carried?: boolean
}

export type ManageView = {
  models?: ManageModel[]
  mappings?: ManageMapping[]
  providers?: Array<{
    provider?: string
    providerLabel?: string
    settingsAvailable?: boolean
    count?: number
    source?: string
    refreshedAt?: number
  }>
  reasoningLevels?: string[]
  autoEnableNewModels?: boolean
  pricingSettings?: {
    currency?: 'usd' | 'cny'
    providerPricing?: Record<string, { priceRate?: number | null; rateWindows?: Array<{ start: string; end: string; rate: number; days?: number[] }> }>
    fx?: { rate?: number; updatedAt?: number; stale?: boolean; fallback?: boolean }
  } & Record<string, unknown>
}

export function fetchManageModels(signal?: AbortSignal): Promise<ManageView> {
  return apiCall<ManageView>('/api/models/manage', { signal })
}

export function setModelEnabled(payload: {
  id: string
  provider: string
  enabled: boolean
}): Promise<ManageView> {
  return apiCall<ManageView>('/api/models/state', { method: 'POST', body: payload })
}

export type ModelRefreshItem = {
  id?: string
  provider: string
  providerLabel?: string
  accountId?: string
  status: 'refreshed' | 'failed' | 'skipped' | string
  message?: string
  count?: number
  refreshedAt?: number
  fixed?: boolean
  durationMs?: number
}

export type ModelRefreshResponse = {
  results?: ModelRefreshItem[]
  refreshed?: number
  skipped?: number
  failed?: number
  runId?: string
}

export function refreshModelsCatalog(payload?: {
  accounts?: Record<string, string>
  providers?: string[]
}): Promise<ModelRefreshResponse> {
  return apiCall<ModelRefreshResponse>('/api/models/refresh', {
    method: 'POST',
    body: payload || {},
  })
}

export function setModelStatesBatch(payload: {
  provider: string
  items: Array<{ id: string; enabled: boolean }>
}): Promise<ManageView> {
  return apiCall<ManageView>('/api/models/state/batch', { method: 'POST', body: payload })
}

export function setAutoEnableNewModels(autoEnableNewModels: boolean): Promise<ManageView> {
  return apiCall<ManageView>('/api/models/auto-enable', {
    method: 'POST',
    body: { autoEnableNewModels },
  })
}

export function addCustomModel(payload: { provider: string; id: string }): Promise<ManageView> {
  return apiCall<ManageView>('/api/models/custom', { method: 'POST', body: payload })
}

export function removeCustomModel(payload: { provider: string; id: string }): Promise<ManageView> {
  return apiCall<ManageView>('/api/models/custom/remove', { method: 'POST', body: payload })
}

export type CapabilityPatchValue = number | boolean | string[] | null

export function setModelCapabilities(payload: {
  provider: string
  id: string
  capabilities: Record<string, CapabilityPatchValue>
}): Promise<ManageView> {
  return apiCall<ManageView>('/api/models/capabilities', { method: 'POST', body: payload })
}

export function fetchCustomProviderUpstreamModels(
  providerId: string,
): Promise<{ models?: unknown[] }> {
  return apiCall<{ models?: unknown[] }>('/api/custom-providers/fetch-models', {
    method: 'POST',
    body: { providerId },
  })
}

export function removeCustomProviderById(
  id: string,
): Promise<{ removed?: number; accountsRemoved?: number; keysUpdated?: number; keysUnrestricted?: number }> {
  return apiCall('/api/custom-providers/remove', { method: 'POST', body: { id } })
}

export function saveModelMapping(payload: {
  alias: string
  target: string
  provider?: string
  enabled?: boolean
  reasoning?: string | null
  ownedBy?: string | null
  create?: boolean
}): Promise<ManageView> {
  return apiCall<ManageView>('/api/models/mappings', { method: 'POST', body: payload })
}

export function removeModelMapping(payload: {
  alias: string
  target: string
  provider?: string
}): Promise<ManageView> {
  return apiCall<ManageView>('/api/models/mappings/remove', { method: 'POST', body: payload })
}

export type CustomProviderModelRecord = {
  id: string
  kind?: string
  enabled?: boolean
  reasoning?: string
  serviceTier?: string
  protocol?: string
  imagesEditStyle?: string
  capabilities?: Record<string, unknown>
  effectiveCapabilities?: Record<string, unknown>
  capOverrides?: unknown
  capSources?: Record<string, unknown>
  reasoningDefaultLevel?: unknown
  reasoningFixedLevel?: unknown
  reasoningBindingSupported?: unknown
  reasoningSource?: unknown
  modelsDevCanonical?: unknown
  modelsDevLevelsProvider?: unknown
  supports_image_generation?: boolean
  supports_image_editing?: boolean
  supports_embeddings?: boolean
  supports_rerank?: boolean
  supports_decisions?: boolean
  reasoningLevels?: string[] | null
  pricing?: import('./pricing').ModelPricingInfo | null
}

export type CustomProviderMappingRecord = {
  alias: string
  target: string
  enabled?: boolean
  reasoning?: string
  serviceTier?: string
}

export type CustomProviderRecord = CustomProviderSummary

export function createCustomProvider(payload: {
  name: string
  protocol: string
  baseUrl: string
  urlSuffix?: string
  presetKey?: string
  headers?: Record<string, string>
  anthropicToolType?: string
  clientEmulation?: string
  balanceScheme?: string
  apiKey?: string
  noAuth?: boolean
  accountName?: string
  models?: Array<{ id: string; enabled?: boolean; reasoning?: string; protocol?: string }>
}): Promise<{ provider?: CustomProviderRecord; account?: Account }> {
  return apiCall<{ provider?: CustomProviderRecord; account?: Account }>('/api/custom-providers', {
    method: 'POST',
    body: payload,
  })
}

export function addCustomProviderAccount(payload: {
  provider: string
  name?: string
  apiKey?: string
  noAuth?: boolean
}): Promise<{ account?: Account }> {
  return apiCall<{ account?: Account }>('/api/accounts', {
    method: 'POST',
    body: payload,
  })
}

export function saveCustomProviderModels(payload: {
  providerId: string
  models: Array<{
    id: string
    enabled: boolean
    reasoning: string
    serviceTier?: string
    protocol?: string
    imagesEditStyle?: string
    capabilities?: Record<string, unknown>
  }>
  mappings: Array<{
    alias: string
    target: string
    enabled: boolean
    reasoning: string
    serviceTier?: string
  }>
}): Promise<{ provider?: CustomProviderRecord }> {
  return apiCall<{ provider?: CustomProviderRecord }>('/api/custom-providers/models', {
    method: 'POST',
    body: payload,
  })
}

export type ModelTestImage = {
  id: string
  url?: string
  mime?: string
  width?: number
  height?: number
  revised_prompt?: string
}

export type ModelTestResponse = {
  ok?: boolean
  success?: boolean
  status?: number
  durationMs?: number
  duration_ms?: number
  firstByteMs?: number
  firstResponseMs?: number
  ttfb_ms?: number | null
  accountId?: string
  account_id?: string
  accountName?: string
  account_name?: string
  provider?: string
  model?: string
  upstream_model?: string | null
  upstream_reasoning?: string | null
  protocol?: string
  reply?: string
  content?: string
  reasoning?: string
  images?: ModelTestImage[]
  error?: string
  usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number }
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
}

export function testModelOnline(
  payload: {
    provider: string
    model: string
    account_id?: string
    prompt?: string
    system_prompt?: string
    reasoning?: string
    stream?: boolean
    proxy?: string
    size?: string
    images?: string[]
    timeout_secs?: number
    test_id?: string
    protocol?:
      | 'chat_completions'
      | 'responses'
      | 'anthropic'
      | 'gemini'
      | 'images_generations'
      | 'images_edits'
      | 'embeddings'
      | 'rerank'
      | 'decisions'
      | 'systemone'
      | 'tts'
      | 'transcription'
  },
  options?: AbortSignal | { signal?: AbortSignal; apiKey?: string },
  legacyApiKey?: string,
): Promise<ModelTestResponse> {
  const signal = options instanceof AbortSignal ? options : options?.signal
  const apiKey =
    legacyApiKey !== undefined
      ? legacyApiKey
      : options instanceof AbortSignal
        ? undefined
        : options?.apiKey
  return apiCall<ModelTestResponse>('/api/models/test', {
    method: 'POST',
    body: payload,
    signal,
    ...(apiKey !== undefined ? { apiKey } : {}),
  })
}

export function terminateModelTest(testId: string): Promise<unknown> {
  return apiCall(`/api/stats/requests/terminate?id=${encodeURIComponent(testId)}`, {
    method: 'POST',
    body: {},
  })
}

export function fetchModelAccessKeys(): Promise<{ keys?: unknown[]; routingGroups?: unknown[] }> {
  return apiCall<{ keys?: unknown[]; routingGroups?: unknown[] }>('/api/model-access/keys')
}

/* ─── 模型行为指纹 ───────────────────────────────────────── */

export type FingerprintVerdict =
  | 'match'
  | 'mismatch'
  | 'drift'
  | 'blind'
  | 'not_model'
  | 'unscorable'
  | 'error'

export type SavedFingerprintRecord = {
  provider: string
  model: string
  verdict: FingerprintVerdict
  top_model?: string
  probability?: number | null
  summary?: string
  reference_model?: string | null
  bank_built_at?: string
  updated_at_ms?: number
}

export type FingerprintBankStatus = {
  ready?: boolean
  built_at?: string | null
  model_count?: number
  models?: Array<{ id: string; display_name: string; family?: string; family_name?: string }>
  error?: string | null
}

export type FingerprintChallenge = {
  id: string
  expected_count: number
  lang: string
  prompt: string
}

export type FingerprintCandidate = {
  model: string
  display_name: string
  family: string
  family_name: string
  score: number
  probability: number | null
  relative_share: number
}

export type FingerprintAnalysis = {
  decision: 'scored' | 'partial' | 'not_model' | 'unscorable'
  verdict: FingerprintVerdict
  prediction: string
  prediction_name: string
  family_prediction?: string
  family_prediction_name?: string
  reference_model?: string | null
  probability: number | null
  probability_status?: string
  can_supplement?: boolean
  used_outputs: number
  total_outputs: number
  results?: FingerprintCandidate[]
  summary: string
  bank_built_at?: string
  bank_model_count?: number
}

export function fetchFingerprintStatus(): Promise<{
  status?: FingerprintBankStatus
  sample_probe?: string
}> {
  return apiCall('/api/models/fingerprint/status')
}

export function refreshFingerprintBank(): Promise<{
  updated?: boolean
  message?: string
  status?: FingerprintBankStatus
}> {
  return apiCall('/api/models/fingerprint/refresh', { method: 'POST', body: {} })
}

export function generateFingerprintChallenges(
  count: number,
  usedLengths?: number[],
): Promise<{ challenges?: FingerprintChallenge[] }> {
  return apiCall('/api/models/fingerprint/challenges', {
    method: 'POST',
    body: { count, ...(usedLengths?.length ? { used_lengths: usedLengths } : {}) },
  })
}

export function analyzeFingerprint(payload: {
  outputs: Array<{ text: string; expected_count: number }>
  reference_model?: string | null
}): Promise<{ analysis?: FingerprintAnalysis; status?: FingerprintBankStatus }> {
  return apiCall('/api/models/fingerprint/analyze', { method: 'POST', body: payload })
}

export function fetchFingerprintRecords(): Promise<{
  records?: SavedFingerprintRecord[]
  bank_built_at?: string | null
}> {
  return apiCall('/api/models/fingerprint/records')
}

export function saveFingerprintRecord(record: SavedFingerprintRecord): Promise<unknown> {
  return apiCall('/api/models/fingerprint/records', { method: 'POST', body: record })
}

export function deleteFingerprintRecord(payload: {
  provider: string
  model: string
}): Promise<unknown> {
  return apiCall('/api/models/fingerprint/records/delete', { method: 'POST', body: payload })
}

/* ─── 路由与候选队列 ─────────────────────────────────────── */

export type RouteSettings = {
  routingStrategy?: string
  routingSticky?: string
  routingPriority?: string
  routingBusyPolicy?: string
  routingFailoverBackoff?: boolean
  routingSink?: boolean
  routingBreakerEnabled?: boolean
  routingBreakerThreshold?: number
  routingBreakerTimeoutSeconds?: number
  routingBreakerSuccessThreshold?: number
  providerPrefixedModels?: boolean
}

export type RouteQueueEntry = {
  id: string
  name: string
  provider: string
  providerLabel?: string
  state: string
  reason: string
  resetAt?: number | null
  priority?: number | null
}

export type RouteQueuePayload = {
  strategy?: string
  sticky?: string
  priority?: string
  busyPolicy?: string
  model?: string | null
  lastRequestModel?: string | null
  pickedId?: string
  ordered?: RouteQueueEntry[]
  blocked?: RouteQueueEntry[]
}

export function fetchRoutingConfig(signal?: AbortSignal): Promise<RouteSettings> {
  return apiCall<RouteSettings>('/api/routing', { signal })
}

export function saveRoutingConfig(patch: Partial<RouteSettings>): Promise<RouteSettings> {
  return apiCall<RouteSettings>('/api/routing', { method: 'PUT', body: patch })
}

export function fetchRoutingQueue(model?: string, signal?: AbortSignal): Promise<RouteQueuePayload> {
  const query = model?.trim() ? `?model=${encodeURIComponent(model.trim())}` : ''
  return apiCall<RouteQueuePayload>(`/api/routing/queue${query}`, { signal })
}

/* ─── 网关 API Key ───────────────────────────────────────── */

export type KeyUsageMetric = 'tokens' | 'requests'

export type KeyUsageLimit = {
  metric: KeyUsageMetric
  daily?: number | null
  weekly?: number | null
  monthly?: number | null
  total?: number | null
}

export type KeyUsageWindow = {
  tokens: number
  requests: number
  resetsAt?: number
}

export type KeyUsageSnapshot = {
  daily: KeyUsageWindow
  weekly: KeyUsageWindow
  monthly: KeyUsageWindow
  total: KeyUsageWindow
  exceeded: boolean
  exceededPeriod?: 'daily' | 'weekly' | 'monthly' | 'total' | null
  exceededReason?: string | null
}

export type KeyAccountOption = {
  id: string
  name?: string
  provider: string
  providerLabel?: string
  enabled?: boolean
}

export type KeyRoutingGroupOption = {
  id: string
  name: string
  model: string
  memberCount?: number
}

export type GatewayKey = {
  id?: string
  name?: string
  key?: string
  masked?: string
  enabled?: boolean
  createdAt?: number
  expiresAt?: number | null
  expired?: boolean
  allowedProviders?: string[]
  allowedAccounts?: string[]
  allowedRoutingGroups?: string[]
  allowedModels?: string[]
  providerListMode?: 'allow' | 'deny'
  accountListMode?: 'allow' | 'deny'
  routingGroupListMode?: 'allow' | 'deny'
  modelListMode?: 'allow' | 'deny'
  maxConcurrent?: number | null
  inFlight?: number
  usageLimit?: KeyUsageLimit | null
  usage?: KeyUsageSnapshot | null
}

export type KeysPayload = {
  keys?: GatewayKey[]
  authRequired?: boolean
  providers?: ProviderSummary[]
  accounts?: KeyAccountOption[]
  routingGroups?: KeyRoutingGroupOption[]
  modelsByProvider?: Record<string, string[]>
  created?: GatewayKey
}

export function fetchKeys(signal?: AbortSignal): Promise<KeysPayload> {
  return apiCall<KeysPayload>('/api/keys', { signal })
}

export function createKey(payload: {
  name: string
  key?: string
  allowedProviders: string[]
  allowedAccounts?: string[]
  allowedRoutingGroups?: string[]
  allowedModels: string[]
  providerListMode?: 'allow' | 'deny'
  accountListMode?: 'allow' | 'deny'
  routingGroupListMode?: 'allow' | 'deny'
  modelListMode?: 'allow' | 'deny'
  expiresAt?: number | null
  maxConcurrent?: number | null
  usageLimit?: KeyUsageLimit | null
}): Promise<KeysPayload & { created?: GatewayKey }> {
  return apiCall('/api/keys', { method: 'POST', body: payload })
}

export function updateKey(
  id: string,
  patch: {
    name?: string
    enabled?: boolean
    allowedProviders?: string[]
    allowedAccounts?: string[]
    allowedRoutingGroups?: string[]
    allowedModels?: string[]
    providerListMode?: 'allow' | 'deny'
    accountListMode?: 'allow' | 'deny'
    routingGroupListMode?: 'allow' | 'deny'
    modelListMode?: 'allow' | 'deny'
    expiresAt?: number | null
    maxConcurrent?: number | null
    usageLimit?: KeyUsageLimit | null
  },
): Promise<KeysPayload> {
  return apiCall<KeysPayload>(`/api/keys/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  })
}

export function deleteKey(id: string): Promise<KeysPayload> {
  return apiCall<KeysPayload>(`/api/keys/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function cloneKey(id: string): Promise<KeysPayload> {
  return apiCall<KeysPayload>(`/api/keys/${encodeURIComponent(id)}/clone`, {
    method: 'POST',
    body: {},
  })
}

export function resetKeyUsage(id: string): Promise<KeysPayload> {
  return apiCall<KeysPayload>(`/api/keys/${encodeURIComponent(id)}/reset-usage`, {
    method: 'POST',
    body: {},
  })
}

/* ─── 代理池（供账号出站代理选择） ───────────────────────── */

export type ProxyPoolItem = {
  id: string
  name: string
  source: string
  enabled: boolean
  protocol: string
  host: string
  port: number | null
}

export function fetchProxyPool(signal?: AbortSignal): Promise<{ items?: ProxyPoolItem[] }> {
  return apiCall('/api/proxies/pool', { signal })
}

export type GatewayConfig = {
  apiKey?: string | null
  apiKeySet?: boolean
  locale?: string | null
  defaultModel?: string | null
  newAccountsDisabledByDefault?: boolean
}

export function fetchGatewayConfig(signal?: AbortSignal): Promise<GatewayConfig> {
  return apiCall<GatewayConfig>('/api/config', { signal })
}

export function saveGatewayConfig(
  patch: { newAccountsDisabledByDefault?: boolean },
): Promise<GatewayConfig> {
  return apiCall<GatewayConfig>('/api/config', {
    method: 'POST',
    body: patch,
  })
}

export type CustomProviderSummary = {
  id?: string
  name?: string
  label?: string
  protocol?: string
  baseUrl?: string
  urlSuffix?: string
  presetKey?: string
  enabled?: boolean
  imagesEditStyle?: string
  createdAt?: number
  headers?: Record<string, string>
  extraBody?: Record<string, unknown>
  extraBodyMode?: 'default' | 'override' | string
  models?: CustomProviderModelRecord[]
  mappings?: CustomProviderMappingRecord[]
}

export function fetchCustomProviders(signal?: AbortSignal): Promise<{ providers?: CustomProviderSummary[] }> {
  return apiCall<{ providers?: CustomProviderSummary[] }>('/api/custom-providers', { signal })
}

export function updateCustomProvider(patch: {
  id: string
  name?: string
  protocol?: string
  baseUrl?: string
  enabled?: boolean
  urlSuffix?: string
  imagesEditStyle?: string
  headers?: Record<string, string>
  extraBody?: Record<string, unknown>
  extraBodyMode?: 'default' | 'override'
}): Promise<{ provider?: CustomProviderSummary }> {
  return apiCall<{ provider?: CustomProviderSummary }>('/api/custom-providers/update', {
    method: 'POST',
    body: patch,
  })
}

export type AccountStatusFilter = 'all' | 'enabled' | 'disabled' | 'limited' | 'relogin' | 'expired'
export type AccountExpiryFilter = 'all' | 'soon' | 'expired' | 'longlived'
export type AccountUsageFilter = 'all' | 'has' | 'verification' | 'unqueried' | 'failed'

export type AccountQueryFilters = {
  q?: string
  status?: AccountStatusFilter
  providers?: string[]
  collapsed?: string[]
  expiry?: AccountExpiryFilter
  usage?: AccountUsageFilter
  offset?: number
  pageSize?: number
}

export type AccountQueryCounts = {
  status: Record<AccountStatusFilter, number>
  expiry: Record<AccountExpiryFilter, number>
  usage: Record<AccountUsageFilter, number>
}

export type AccountQueryGroup = {
  id?: string
  provider?: string
  label?: string
  count?: number
  total?: number
  enabled?: number
  disabled?: number
  limited?: number
  matched?: number
  balance?: GroupBalanceData | null
  dailyBurn?: GroupDailyBurnSummary | null
}

export type AccountQueryResponse = {
  mobile?: boolean
  counts?: AccountQueryCounts
  groups?: AccountQueryGroup[]
  accounts: Account[]
  matchedIds?: string[]
  providers?: Array<{ id?: string; label?: string }>
  currentAccountId?: string | null
  currentAccountIds?: Record<string, string | null>
  total?: number
  displayTotal?: number
  offset?: number
  pageSize?: number
  summary?: AccountListSummary
}

export function queryAccounts(
  filters: AccountQueryFilters,
  signal?: AbortSignal,
): Promise<AccountQueryResponse> {
  const { pageSize = 50, offset = 0, ...rest } = filters
  return apiCall<AccountQueryResponse>('/api/accounts/query', {
    method: 'POST',
    body: {
      mobile: true,
      pageSize,
      offset,
      utcOffsetMinutes: -new Date().getTimezoneOffset(),
      ...rest,
    },
    signal,
  })
}

export * from './api-extras'
export * from './api-checkin'
export * from './api-zcode'
export * from './api-routing'
export * from './api-features'
