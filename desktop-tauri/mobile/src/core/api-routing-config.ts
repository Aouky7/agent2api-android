import { apiCall } from './client'
import { t } from './i18n'

/* ─────────────────── 基础类型（与 server/config camelCase 契约一致） ─────────────────── */

export type RouteProviderScope = 'all' | 'selected'
export type RouteMemberAccountScope = 'all' | 'selected'
export type RouteAccountOrderMode = 'followGroup' | 'manual'
export type RoutePriority = 'sticky' | 'consumption'

export type RouteProfile = {
  providerScope?: RouteProviderScope
  providers: string[]
  disabledProviders: string[]
  accountOrder: Record<string, string[]>
  accountOrderMode?: Record<string, RouteAccountOrderMode>
  excludedAccounts: string[]
  strategy?: string
  sticky?: string
  priority?: string
  busyPolicy?: string
}

export type RouteMember = {
  id: string
  provider: string
  model: string
  included: boolean
  accountScope?: RouteMemberAccountScope
  accounts: string[]
  excludedAccounts?: string[]
  accountOrderMode?: RouteAccountOrderMode
}

export type RouteModelMatcher = { mode: 'exact' | 'prefix' | 'suffix' | 'contains'; pattern: string }

export type RouteGroup = {
  id: string
  name: string
  model: string
  description: string
  ownedBy?: string
  matchers?: RouteModelMatcher[]
  strategy: string
  sticky: string
  priority?: string
  busyPolicy?: string
  members: RouteMember[]
}

export type RouteModelChoice = {
  provider: string
  providerLabel: string
  model: string
  name: string
  accountCount: number
  enabled?: boolean
  isAlias?: boolean
  targetModel?: string
  reasoning?: string
  serviceTier?: string
  capabilities: {
    supportsToolCall?: boolean | null
    supportsImages?: boolean | null
    supportsVideo?: boolean | null
    supportsReasoning?: boolean | null
    maxInputTokens?: number | null
    maxOutputTokens?: number | null
  }
}

export type RouteGroups = {
  groups: Array<{ group: RouteGroup; revision: string }>
  newRevision: string
  catalog: RouteModelChoice[]
}

export type RoutePreviewInput = {
  model: string
  group?: RouteGroup
  profile?: RouteProfile
  global?: boolean
  needs?: { tools?: boolean; images?: boolean; video?: boolean }
  failFirst?: boolean
}

export type RouteWorkspaceAccount = {
  id: string
  name?: string
  nickname?: string
  displayName?: string
  email?: string
  provider: string
  providerLabel?: string
  enabled?: boolean
  priority?: number
}

export type RouteProviderInfo = {
  id: string
  label: string
  accountCount: number
  custom?: boolean
  available?: boolean
}

export type RouteEntry = {
  candidateId?: string
  memberId?: string | null
  model?: string | null
  id: string
  name: string
  provider: string
  providerLabel?: string
  state: string
  reason: string
  resetAt?: number | null
  priority?: number
}

export type RouteDecision = {
  strategy?: string
  sticky?: string
  priority?: string
  stickyHit?: boolean
  picked?: string
  pickedCandidate?: string
  scope?: string
  stickyId?: string
  sessionId?: string
  sessionSource?: string
  configSnapshot?: {
    groupId?: string
    groupName?: string
    members?: Array<Omit<RouteMember, 'accounts'> & { accountCount: number }>
    capturedAt: number
    scope: string
    strategy: string
    sticky: string
    priority?: string
    providerScope?: RouteProviderScope
    accountCount?: number
    providerCount?: number
  }
  orderedTotal?: number
  blockedTotal?: number
  queuedTotal?: number
  blockedByReason?: Record<string, number>
  ordered?: RouteEntry[]
  blocked?: RouteEntry[]
  localQueueWaitMs?: number
  localQueueReason?: string
  parallel?: {
    enabled?: boolean
    targetKey?: string
    concurrency?: number
    refillAttempts?: number
    spreadMode?: string
    triggerMode?: string
    attemptsStarted?: number
    failedCount?: number
    cancelledCount?: number
    winnerBatch?: string
    winnerAccount?: string
    winnerProvider?: string
  }
  compactRoute?: { source?: string; target?: string; client?: string }
  titleRoute?: { source?: string; target?: string; client?: string }
  visionCompatibility?: { mode?: string; calls?: unknown[]; target?: { model?: string } }
}

export type RoutePreview = {
  model: string | null
  customized: boolean
  settings: Record<string, unknown>
  queue: { strategy: string; sticky: string; priority?: string; pickedId?: string; ordered: RouteEntry[]; blocked: RouteEntry[] }
  group?: RouteGroup | null
  preview: boolean
}

export type RouteSettingsExt = {
  routingStrategy: string
  routingSticky: string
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

export type AccountSortingSnapshot = {
  rules?: Record<string, unknown>
  accountOrder?: Record<string, string[]>
  updatedAt?: number
  [key: string]: unknown
}

export type RoutingWorkspace = {
  model: string | null
  customized: boolean
  globalCustomized?: boolean
  globalAccountControl?: boolean
  legacyGlobalParticipation?: { revision: string; accounts: Array<{ id: string; name: string; provider: string; providerLabel?: string }> } | null
  configuredModels: string[]
  models: string[]
  modelLastUsed?: Record<string, number>
  profile: RouteProfile
  inheritedProfile?: RouteProfile
  providers: RouteProviderInfo[]
  accounts: RouteWorkspaceAccount[]
  sorting?: AccountSortingSnapshot
  queue: { strategy: string; sticky: string; priority?: string; pickedId: string; ordered: RouteEntry[]; blocked: RouteEntry[]; lastRequestModel?: string }
  settings: RouteSettingsExt
  globalSettings?: RouteSettingsExt
  revision?: string
  accountStates?: Record<string, { model: string; resetAt: number; limitedModels: number }>
  metrics?: {
    available?: boolean
    running?: number
    todayRequests?: number
    todaySuccessRate?: number | null
    averageDurationMs?: number | null
    accountRunning?: Record<string, number>
  }
  gateway?: { port: number; host: string }
  stickyCount?: number
  snapshotRev?: string
  unchanged?: false
  updatedAt: number
}

export type RoutingWorkspaceUnchanged = { unchanged: true; snapshotRev?: string; updatedAt: number }

export type RouteAttempt = {
  candidateId?: string
  memberId?: string
  provider?: string
  providerLabel?: string
  account?: string
  accountId?: string
  accountName?: string
  model?: string
  reasoning?: string
  reason?: string
  stickyHit?: boolean
  startedAt?: number | null
  responseAt?: number | null
  finishedAt?: number | null
  status?: number | null
  error?: string | null
  notice?: string | null
  bodyBytes?: number | null
  parallelBatch?: string
  parallelOutcome?: 'winner' | 'cancelled' | 'failed'
  errorPolicy?: {
    ruleId?: string
    ruleName?: string
    kind?: string
    action?: string
    cooldownMs?: number
    cooldownScope?: string
    [key: string]: unknown
  }
  retries?: Array<{ reason?: string; status?: number | null; delayMs?: number; error?: string | null }>
}

export type ReplayRow = {
  traceKey?: string
  id: string
  ts: number
  model: string
  clientModel?: string
  upstreamModel?: string
  provider?: string
  providerLabel?: string
  accountId?: string
  accountName?: string
  client?: string
  clientLabel?: string
  status: number
  error?: string | null
  durationMs?: number
  attempts?: number
  attemptDetails?: RouteAttempt[]
  phase?: string
  phaseStartedAt?: number | null
  phaseElapsedMs?: number | null
  firstResponseMs?: number | null
  promptTokens?: number
  completionTokens?: number
  totalTokens?: number
  cacheReadTokens?: number
  apiKeyName?: string
  isTest?: boolean
  route?: RouteDecision | null
  [key: string]: unknown
}

/* ─────────────────── HTTP API ─────────────────── */

function qs(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

export function fetchRoutingWorkspace(
  model?: string,
  options?: { rev?: string; signal?: AbortSignal },
): Promise<RoutingWorkspace | RoutingWorkspaceUnchanged> {
  return apiCall(`/api/routing/workspace${qs({ model: model?.trim() || undefined, rev: options?.rev })}`, {
    signal: options?.signal,
  })
}

export type SaveProfilePayload =
  | { model: string | null; profile: RouteProfile | null; revision?: string; orderChange?: { kind: 'provider' } | { kind: 'account'; provider: string } }
  | { migrateGlobalAccounts: string }

export function saveRoutingProfile(payload: SaveProfilePayload): Promise<RoutingWorkspace> {
  return apiCall('/api/routing/profile', { method: 'PUT', body: payload as Record<string, unknown> })
}

export function fetchRoutingGroups(signal?: AbortSignal): Promise<RouteGroups> {
  return apiCall('/api/routing/groups', { signal })
}

export function saveRoutingGroup(payload: {
  id: string
  group: RouteGroup | null
  revision: string
}): Promise<RouteGroups> {
  return apiCall('/api/routing/groups', { method: 'PUT', body: payload as unknown as Record<string, unknown> })
}

export function previewRouting(input: RoutePreviewInput, signal?: AbortSignal): Promise<RoutePreview> {
  return apiCall('/api/routing/preview', { method: 'POST', body: input as unknown as Record<string, unknown>, signal })
}

export type FlowQueryParams = {
  model?: string
  minutes: 5 | 10 | 30 | 60
  scope?: 'window' | 'running'
  search?: string
  detail?: '' | 'requests' | 'sessions' | 'models'
  offset?: number
  limit?: number
}

export type FlowListResponse = {
  entries?: Array<ReplayRow & { latest?: unknown }>
  matched?: number
  available?: boolean
}

export type FlowModelsResponse = {
  models?: string[]
  available?: boolean
}

export function fetchRoutingFlow(params: FlowQueryParams & { detail: 'models' }): Promise<FlowModelsResponse>
export function fetchRoutingFlow(params: FlowQueryParams & { detail: 'requests' }): Promise<FlowListResponse>
export function fetchRoutingFlow(params: FlowQueryParams): Promise<FlowListResponse | FlowModelsResponse>
export function fetchRoutingFlow(params: FlowQueryParams): Promise<FlowListResponse | FlowModelsResponse> {
  return apiCall(`/api/routing/flow${qs({ ...params })}`)
}

export function fetchRoutingReplays(params: {
  model?: string
  offset: number
  limit: number
  status?: string
  includeCount?: 0 | 1
}): Promise<{ entries?: ReplayRow[]; matched?: number; available?: boolean }> {
  return apiCall(`/api/routing/replays${qs({ ...params })}`)
}

export function fetchRoutingTraceRequest(query: { id: string; ts?: number }): Promise<ReplayRow> {
  return apiCall(`/api/routing/trace/request${qs({ id: query.id, ts: query.ts })}`)
}

export type StickyCandidateState =
  | 'usable'
  | 'cooldown'
  | 'limiter-deprioritized'
  | 'limiter-blocked'
  | 'disabled'
  | 'no-credentials'
  | 'model-unavailable'

export type StickyCandidate = {
  candidateId: string
  accountId: string
  memberId?: string | null
  accountName: string
  provider: string
  providerLabel: string
  targetModel: string
  viaMapping: boolean
  current: boolean
  selectable: boolean
  state: StickyCandidateState
  reason: string
}

export type StickyCandidatesResponse = {
  id: string
  model: string
  currentCandidateId: string
  apiKeyId?: string | null
  apiKeyName?: string | null
  keyStatus: 'active' | 'default' | 'disabled' | 'missing'
  groupName?: string | null
  notice?: string | null
  candidates: StickyCandidate[]
}

export type StickyRebindResult = {
  success: boolean
  id: string
  model: string
  candidateId: string
  accountId: string
  accountName: string
}

export function fetchRoutingStickyCandidates(id: string): Promise<StickyCandidatesResponse> {
  return apiCall(`/api/routing/sticky/candidates${qs({ id })}`)
}

export function rebindRoutingSticky(payload: { id: string; candidateId: string }): Promise<StickyRebindResult> {
  return apiCall('/api/routing/sticky/rebind', { method: 'POST', body: payload })
}

/* ─── 特殊请求路由：压缩上下文 / 标题生成 / 图片兼容 ─── */

export type CompactRoute = { client: string; source: string; target: string; enabled: boolean }
export type CompactConfig = { enabled: boolean; rules: CompactRoute[] }
export type CompactView = {
  config: CompactConfig
  revision: string
  clients: { id: string; label: string }[]
  models: Array<{ id: string; name?: string; providerLabel?: string; provider?: string; kind?: string }>
  maxRules: number
}

export type TitleRule = { enabled: boolean; clients: string[]; model: string; fallback: 'original' | 'error' }
export type TitleConfig = { enabled: boolean; rules: TitleRule[] }
export type TitleView = {
  config: TitleConfig
  revision: string
  clients: { id: string; label: string; supported: boolean }[]
  models: Array<{ id: string; name?: string; providerLabel?: string; provider?: string; kind?: string }>
}

export type VisionTarget = { provider: string; model: string; reasoning: string }
export type VisionModelRef = { provider: string; model: string }
export type VisionRuleItem = {
  enabled: boolean
  models: VisionModelRef[]
  mode: 'assist' | 'reroute'
  source: 'shared' | 'custom'
  target: VisionTarget | null
  reuseResults: boolean
  preferCurrentRoute: boolean
  fallback: 'stop' | 'designated'
  targets: VisionTarget[]
}
export type VisionConfig = {
  enabled: boolean
  rules: VisionRuleItem[]
  assist: { models: VisionModelRef[]; source: 'shared' | 'custom'; target: VisionTarget | null; reuseResults: boolean }
  reroute: { models: VisionModelRef[]; preferCurrentRoute: boolean; fallback: 'stop' | 'designated'; targets: VisionTarget[] }
  unknownCapability: 'try_original' | 'compat'
  timeoutSeconds: number
}
export type VisionView = {
  config: VisionConfig
  revision: string
  models: Array<{ provider: string; providerLabel: string; model: string; name: string; capabilities: { supportsImages?: boolean | null } }>
  publicModels?: Array<{
    id: string
    name?: string
    provider?: string
    providerLabel?: string
    providers?: string[]
    capabilities?: { supportsImages?: boolean | null }
    supportsVision?: boolean
  }>
  sharedTarget: VisionTarget | null
  maxTargets: number
  maxModels: number
  legacyExpanded: boolean
}

export function fetchCompactRoutes(signal?: AbortSignal): Promise<CompactView> {
  return apiCall('/api/models/compact-routes', { signal })
}
export function saveCompactRoutes(payload: { config: CompactConfig; revision: string }): Promise<CompactView> {
  return apiCall('/api/models/compact-routes', { method: 'PUT', body: payload as unknown as Record<string, unknown> })
}
export function fetchTitleRoutes(signal?: AbortSignal): Promise<TitleView> {
  return apiCall('/api/models/title-routes', { signal })
}
export function saveTitleRoutes(payload: { config: TitleConfig; revision: string }): Promise<TitleView> {
  return apiCall('/api/models/title-routes', { method: 'PUT', body: payload as unknown as Record<string, unknown> })
}
export function fetchVisionCompat(signal?: AbortSignal): Promise<VisionView> {
  return apiCall('/api/vision-compatibility', { signal })
}
export function saveVisionCompat(payload: { config: VisionConfig; revision: string }): Promise<VisionView> {
  return apiCall('/api/vision-compatibility', { method: 'PUT', body: payload as unknown as Record<string, unknown> })
}

/* ─────────────────── 标签与草稿工具 ─────────────────── */

/** 全局、模型档案、路由组统一三档：order / rotate / provider。 */
export const STRATEGY_OPTIONS = [
  { value: 'order', label: '顺序优先', subtitle: '优先使用排在前面的健康账号，最稳定' },
  { value: 'rotate', label: '全局轮询', subtitle: '按请求依次轮流分发到不同账号' },
  { value: 'provider', label: '提供商内轮询（家内轮询）', subtitle: '先按提供商顺序，再在同家账号内轮转' },
]

export const STICKY_OPTIONS = [
  { value: 'auto', label: '自动识别会话粘性', subtitle: '自动识别多轮对话并尽量固定同一账号' },
  { value: 'session', label: '整段会话固定账号', subtitle: '同一对话期间优先始终绑定同一个账号' },
  { value: 'turn', label: '单轮工具链内固定', subtitle: '同一轮工具调用内固定账号，下轮重新选' },
  { value: 'off', label: '关闭粘性（每轮重选）', subtitle: '每次请求都重新按策略选号，不保留跨请求绑定' },
]

export const PRIORITY_OPTIONS = [
  { value: 'sticky', label: '会话粘滞优先', subtitle: '同一对话优先留在原账号，保持缓存命中' },
  { value: 'consumption', label: '消耗顺序优先', subtitle: '队首临期积分或高优账号变化时优先切换' },
]

export const strategyText = (value?: string) =>
  STRATEGY_OPTIONS.find(item => item.value === value)?.label || value || '—'
export const stickyText = (value?: string) =>
  STICKY_OPTIONS.find(item => item.value === value)?.label || value || '—'
export const priorityText = (value?: string) =>
  PRIORITY_OPTIONS.find(item => item.value === value)?.label || value || '—'

export function newRouteId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID()
  return `route-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** 后端 normalize_model：去首尾空格 + ASCII 小写。 */
export const normalizeRouteModel = (text: string) => text.trim().replace(/[A-Z]/g, ch => ch.toLowerCase())

export const matcherModeLabel = (mode: RouteModelMatcher['mode']): string =>
  ({ exact: t('精确匹配'), prefix: t('前缀匹配'), suffix: t('后缀匹配'), contains: t('包含匹配') })[mode] || mode

export function editableProfile(workspace: RoutingWorkspace): RouteProfile {
  const clone = JSON.parse(JSON.stringify(workspace.profile)) as RouteProfile
  if (!workspace.model) {
    clone.strategy = workspace.settings.routingStrategy
    clone.sticky = workspace.settings.routingSticky
    clone.priority = workspace.settings.routingPriority || 'sticky'
  }
  return normalizeProfileForSave(clone)
}

/** 去掉 undefined，只保留后端 camelCase 白名单字段，避免 deny_unknown_fields 报错。 */
export function normalizeProfileForSave(profile: RouteProfile): RouteProfile {
  const providers = [...new Set(profile.providers || [])]
  const providerSet = new Set(providers)
  const orderEntries = Object.entries(profile.accountOrder || {}).filter(([key]) => providerSet.has(key))
  const modeEntries = Object.entries(profile.accountOrderMode || {}).filter(([key]) => providerSet.has(key))
  return {
    providerScope: profile.providerScope === 'all' ? 'all' : 'selected',
    providers,
    disabledProviders: [
      ...new Set(
        (profile.disabledProviders || []).filter(id => profile.providerScope !== 'selected' || providerSet.has(id)),
      ),
    ],
    accountOrder: Object.fromEntries(orderEntries.map(([k, v]) => [k, [...new Set(v || [])]])),
    accountOrderMode: Object.fromEntries(modeEntries) as Record<string, RouteAccountOrderMode>,
    excludedAccounts: [...new Set(profile.excludedAccounts || [])],
    ...(profile.strategy ? { strategy: profile.strategy } : {}),
    ...(profile.sticky ? { sticky: profile.sticky } : {}),
    ...(profile.priority ? { priority: profile.priority } : {}),
    ...(profile.busyPolicy ? { busyPolicy: profile.busyPolicy } : {}),
  }
}

export function normalizeGroupForSave(group: RouteGroup): RouteGroup {
  const ownedBy = (group.ownedBy || '').trim()
  const priority = group.priority && group.priority.trim() ? group.priority : undefined
  return {
    id: group.id,
    name: group.name.trim(),
    model: normalizeRouteModel(group.model),
    description: (group.description || '').trim(),
    ...(ownedBy ? { ownedBy } : {}),
    matchers: (group.matchers || []).map(m => ({ mode: m.mode, pattern: normalizeRouteModel(m.pattern) })),
    strategy: group.strategy || 'order',
    sticky: group.sticky || 'auto',
    ...(priority ? { priority } : {}),
    ...(group.busyPolicy ? { busyPolicy: group.busyPolicy } : {}),
    members: group.members.map(member => ({
      id: member.id,
      provider: member.provider,
      model: member.model,
      included: member.included !== false,
      accountScope: member.accountScope === 'all' ? 'all' : 'selected',
      accounts: [...new Set(member.accounts || [])],
      excludedAccounts: [...new Set(member.excludedAccounts || [])],
      accountOrderMode: member.accountOrderMode === 'manual' ? 'manual' : 'followGroup',
    })),
  }
}

const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/

export function routeGroupFieldsError(
  fields: Pick<RouteGroup, 'name' | 'model' | 'description' | 'ownedBy' | 'matchers'>,
  reserved: string[],
  originalModel = '',
): string {
  if (CONTROL_RE.test(fields.model)) return t('对外模型 ID 格式不正确')
  const alias = normalizeRouteModel(fields.model)
  if (!fields.name.trim() || !alias) return t('请填写组名和对外模型 ID')
  if (Array.from(alias).length > 256) return t('对外模型 ID 格式不正确')
  if (
    reserved.some(
      value => normalizeRouteModel(value) === alias && normalizeRouteModel(value) !== normalizeRouteModel(originalModel),
    )
  ) {
    return t('对外模型 ID 已被占用，请换一个名称')
  }
  const owner = (fields.ownedBy || '').trim()
  if (owner.length > 64 || CONTROL_RE.test(owner)) return t('归属厂商不能超过 64 个字符或包含控制字符')
  if ((fields.description || '').length > 500) return t('说明不能超过 500 个字符')
  const matchers = fields.matchers || []
  if (
    matchers.length > 64 ||
    matchers.some(({ pattern }) => CONTROL_RE.test(pattern) || !normalizeRouteModel(pattern) || Array.from(pattern.trim()).length > 256)
  ) {
    return t('匹配文本不能为空或包含控制字符，最长 256 个字符，最多添加 64 条规则')
  }
  if (new Set(matchers.map(m => `${m.mode}\0${normalizeRouteModel(m.pattern)}`)).size !== matchers.length) {
    return t('模型匹配规则重复，请删除重复项')
  }
  return ''
}

export function groupDraftError(group: RouteGroup, reserved: string[], originalModel = ''): string {
  const base = routeGroupFieldsError(group, reserved, originalModel)
  if (base) return base
  if (!group.strategy || !['order', 'rotate', 'provider'].includes(group.strategy)) return t('请选择有效的路由策略')
  if (!group.sticky || !['auto', 'session', 'turn', 'off'].includes(group.sticky)) return t('请选择有效的会话粘性')
  if (!group.members.length) return t('请至少添加一个成员模型')
  const keys = new Set<string>()
  for (const member of group.members) {
    const key = `${member.provider}\0${member.model.toLowerCase()}`
    if (keys.has(key)) return t('同一提供商的同一模型不能重复加入')
    keys.add(key)
    if (CONTROL_RE.test(member.model) || !member.model.trim() || member.model.trim() !== member.model) {
      return t('成员模型名格式不正确')
    }
  }
  return ''
}

export function profileDraftError(profile: RouteProfile): string {
  if (profile.providerScope === 'selected') {
    const invalid = profile.disabledProviders.some(id => !profile.providers.includes(id))
    if (invalid) return t('停用提供商必须保留在当前路由列表中')
  }
  for (const provider of Object.keys(profile.accountOrder || {})) {
    if (!profile.providers.includes(provider)) return t('账号顺序中的提供商不在当前路由名单中，请刷新或调整名单')
  }
  return ''
}

/* ─────────────────── 模型改写识别（与 Web routing-exec-rewrite 同源） ─────────────────── */

export type RequestRewrite = {
  kind: 'compact' | 'title' | 'vision'
  label: string
  from: string
  to: string
  detail: string
}

const REWRITE_CLIENT_LABEL: Record<string, string> = { zcode: 'ZCode', 'claude-code': 'Claude Code', codex: 'Codex' }
const clientText = (client?: string) => (client ? REWRITE_CLIENT_LABEL[client] || client : t('客户端未记录'))

export const requestModel = (row: ReplayRow) => row.clientModel || row.model || t('模型未记录')

export function requestRewrite(row: ReplayRow): RequestRewrite | null {
  const route = row.route
  if (!route) return null
  const compact = route.compactRoute
  if (compact?.source && compact.target) {
    return {
      kind: 'compact',
      label: t('压缩上下文'),
      from: compact.source,
      to: compact.target,
      detail: t('{client} 的上下文压缩请求', { client: clientText(compact.client) }),
    }
  }
  const title = route.titleRoute
  if (title?.source && title.target) {
    return {
      kind: 'title',
      label: t('标题生成'),
      from: title.source,
      to: title.target,
      detail: t('{client} 的标题请求', { client: clientText(title.client) }),
    }
  }
  const vision = route.visionCompatibility
  if (vision?.mode) {
    const calls = Array.isArray(vision.calls) ? vision.calls.length : 0
    const assist = vision.mode === 'assist_call' || vision.mode === 'assist'
    return {
      kind: 'vision',
      label: t('图片兼容'),
      from: requestModel(row),
      to: assist ? t('辅助识图 · {n} 次读图', { n: calls }) : vision.target?.model || t('视觉模型接管'),
      detail: assist ? t('读图结果交回原模型继续回答') : t('整次请求交给视觉模型'),
    }
  }
  return null
}

/* ─────────────────── 回放与追踪纯函数（移植自 Web routing-trace-model / exec-model） ─────────────────── */

export type TraceAttempt = RouteAttempt & { index: number; inferred?: boolean }
export type TraceCandidate = RouteEntry & { kind: 'available' | 'skipped' }
export type TraceState = 'running' | 'success' | 'failed' | 'unknown' | 'pending'

export const requestKey = (row: ReplayRow) => row.traceKey || `${row.id}:${row.ts}`
export const isTraceRunning = (row: ReplayRow) => row.status === 0 && row.error == null
export const isTraceSuccess = (row: ReplayRow) => row.status >= 200 && row.status < 300 && row.error == null
export const isTraceCancelled = (row: ReplayRow) =>
  row.status === 499 || (row.status === 408 && (row.error === '客户端在响应完成前断开连接' || row.error === '请求已被手动终止'))

export function tracePhase(phase?: string): string {
  return phase === 'waiting'
    ? t('等待响应')
    : phase === 'streaming'
      ? t('响应中')
      : phase === 'retrying'
        ? t('重试中')
        : phase === 'queued'
          ? t('排队中')
          : phase === 'connecting'
            ? t('连接中')
            : t('进行中')
}

export const requestStateLabel = (row: ReplayRow) =>
  isTraceRunning(row)
    ? tracePhase(row.phase)
    : isTraceCancelled(row)
      ? t('已取消')
      : isTraceSuccess(row)
        ? t('成功')
        : t('失败')

export function errorText(value?: string | null, limit = 0): string {
  const plain = (value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  return limit > 0 && plain.length > limit ? `${plain.slice(0, limit)}…` : plain
}

export function traceAttempts(row: ReplayRow): TraceAttempt[] {
  const entries = Array.isArray(row.attemptDetails) ? row.attemptDetails : []
  if (entries.length) return entries.map((entry, index) => ({ ...entry, index }))
  if (!row.provider && !row.accountId && !row.upstreamModel) return []
  return [
    {
      index: Math.max(0, (row.attempts || 1) - 1),
      provider: row.provider,
      accountId: row.accountId,
      account: row.accountName,
      model: row.upstreamModel,
      inferred: true,
    },
  ]
}

export function traceCandidates(row: ReplayRow): TraceCandidate[] {
  const blocked = Array.isArray(row.route?.blocked) ? row.route!.blocked! : []
  const ordered = Array.isArray(row.route?.ordered) ? row.route!.ordered! : []
  const seen = new Set<string>()
  return [...ordered.map(entry => ({ ...entry, kind: 'available' as const })), ...blocked.map(entry => ({ ...entry, kind: entry.state === 'tried' ? ('available' as const) : ('skipped' as const) }))].filter(
    entry => {
      const key = entry.candidateId || `${entry.memberId || ''}:${entry.id}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    },
  )
}

export function attemptState(row: ReplayRow, attempt: TraceAttempt): TraceState {
  if (attempt.parallelOutcome === 'cancelled') return 'pending'
  if (attempt.parallelOutcome === 'winner') return 'success'
  if (attempt.parallelOutcome === 'failed') return 'failed'
  const entries = traceAttempts(row)
  const last =
    attempt.index === Math.max(...entries.map(item => item.index)) &&
    (attempt.index + 1 >= (row.attempts || 1) || attempt.inferred)
  if (attempt.error || (attempt.status != null && (attempt.status < 200 || attempt.status >= 300))) return 'failed'
  if (last && isTraceRunning(row)) return 'running'
  if (last && !isTraceSuccess(row)) return attempt.finishedAt != null || attempt.responseAt != null ? 'failed' : 'unknown'
  if (attempt.status != null || attempt.responseAt != null || (last && isTraceSuccess(row))) return 'success'
  return 'unknown'
}

export function attemptLabel(row: ReplayRow, attempt: TraceAttempt): string {
  if (attempt.parallelOutcome === 'cancelled') return t('并发取消 · 不计失败')
  if (attempt.parallelOutcome === 'winner') return t('并发胜出')
  const state = attemptState(row, attempt)
  if (state === 'running') return tracePhase(row.phase)
  if (state === 'failed') return t('尝试失败')
  if (state === 'success') return attempt.index + 1 >= (row.attempts || 1) ? t('最终承载') : t('上游已响应')
  return t('结果未记录')
}

export function attemptDurationMs(attempt: TraceAttempt): number | null {
  if (attempt.startedAt != null && attempt.finishedAt != null) return Math.max(0, attempt.finishedAt - attempt.startedAt)
  return null
}

export const execAttemptName = (attempt: TraceAttempt) =>
  attempt.account || attempt.accountName || attempt.accountId || t('账号未记录')

export function execAttemptMatches(candidate: TraceCandidate, attempt: TraceAttempt): boolean {
  if (candidate.candidateId && attempt.candidateId) return candidate.candidateId === attempt.candidateId
  if (candidate.memberId && attempt.memberId && candidate.memberId !== attempt.memberId) return false
  if (candidate.provider && attempt.provider && candidate.provider !== attempt.provider) return false
  if (candidate.model && attempt.model && candidate.model !== attempt.model) return false
  return attempt.accountId
    ? candidate.id === attempt.accountId
    : Boolean(candidate.name && candidate.name === (attempt.account || attempt.accountName))
}

export function execLastAttempt(row: ReplayRow, attempts = traceAttempts(row)): TraceAttempt | undefined {
  const winner = attempts.find(attempt => attempt.parallelOutcome === 'winner')
  if (winner) return winner
  const last = attempts[attempts.length - 1]
  return last && (last.inferred || last.index + 1 >= (row.attempts || 1)) ? last : undefined
}

export function execCarrier(row: ReplayRow) {
  const attempts = traceAttempts(row)
  const candidates = traceCandidates(row)
  const last = execLastAttempt(row, attempts)
  const pickedId = row.accountId || row.route?.picked
  const candidate = candidates.find(item =>
    row.route?.pickedCandidate
      ? (item.candidateId || `${item.memberId || ''}:${item.id}`) === row.route.pickedCandidate
      : last
        ? execAttemptMatches(item, last)
        : Boolean(pickedId && item.id === pickedId),
  )
  const running = isTraceRunning(row)
  const cancelled = isTraceCancelled(row)
  const success = isTraceSuccess(row)
  const provider = candidate?.providerLabel || last?.providerLabel || row.providerLabel || candidate?.provider || last?.provider || row.provider || ''
  const name = row.accountName || last?.account || last?.accountName || candidate?.name || pickedId || last?.accountId
  const carrying = Boolean(name && (success || (running && (last ? attemptState(row, last) !== 'failed' : row.phase !== 'retrying'))))
  let reason =
    errorText(last?.reason || candidate?.reason) ||
    (last?.stickyHit || row.route?.stickyHit ? t('命中会话粘滞') : t('选路原因未记录'))
  const previous = last && attempts.find(attempt => attempt.index === last.index - 1)
  if (previous && attemptState(row, previous) === 'failed') {
    reason = `${t('{account} 尝试失败后切换到此账号', { account: execAttemptName(previous) })}；${reason}`
  }
  if (cancelled) {
    return { label: t('本次结果'), name: t('请求已取消'), reason: errorText(row.error) || t('客户端已取消请求'), carrying: false }
  }
  if (!running && !success) {
    return {
      label: t('本次结果'),
      name: t('请求未成功完成'),
      reason: errorText(row.error || last?.error || last?.notice) || t('失败原因未记录'),
      carrying: false,
    }
  }
  if (!carrying) {
    return {
      label: running ? t('当前状态') : t('最终承载'),
      name: running ? tracePhase(row.phase) : t('账号未记录'),
      reason: t('尚未记录承载账号'),
      carrying: false,
    }
  }
  return { label: running ? t('当前承载') : t('最终承载'), name: provider ? `${provider} · ${name}` : String(name), reason, carrying: true }
}

export type ExecAccount = {
  key: string
  name: string
  provider: string
  model?: string | null
  current: boolean
  label: string
  tone: 'accent' | 'fail' | 'muted'
  reason: string
}

export function execAccounts(row: ReplayRow): ExecAccount[] {
  const attempts = traceAttempts(row)
  const candidates = traceCandidates(row)
  const carrier = execCarrier(row)
  const fromAttempt = (attempt: TraceAttempt, candidate?: TraceCandidate): ExecAccount => {
    const current =
      carrier.carrying &&
      (carrier.label
        ? lastAttemptMatchesCarrier(attempts, attempt, row)
        : Boolean(candidate && candidate.id === (row.accountId || row.route?.picked)))
    const parallelCancelled = attempt.parallelOutcome === 'cancelled'
    const cancelled = parallelCancelled || (isTraceCancelled(row) && attempt === traceAttempts(row).slice(-1)[0])
    const state = attemptState(row, attempt)
    const winnerLabel = attempt.parallelOutcome === 'winner' ? t('并发胜出') : null
    return {
      key: candidate ? candidate.candidateId || `${candidate.memberId || ''}:${candidate.id}` : `attempt:${attempt.index}`,
      name: candidate?.name || execAttemptName(attempt),
      provider: candidate?.providerLabel || candidate?.provider || attempt.providerLabel || attempt.provider || '',
      model: candidate?.model || attempt.model,
      current,
      label: parallelCancelled
        ? t('并发取消')
        : cancelled
          ? t('已取消')
          : winnerLabel || (state === 'failed' ? t('尝试失败') : state === 'success' ? (current ? t('最终承载') : t('上游已响应')) : state === 'running' ? tracePhase(row.phase) : t('结果未记录')),
      tone: cancelled ? 'muted' : attempt.parallelOutcome === 'winner' ? 'accent' : state === 'failed' ? 'fail' : 'muted',
      reason:
        (parallelCancelled ? errorText(attempt.notice) || t('其他候选已率先返回有效内容，主动取消，不计入失败') : '') ||
        errorText(
          cancelled
            ? row.error
            : state === 'failed'
              ? attempt.error || attempt.notice
              : attempt.reason || candidate?.reason || attempt.notice,
        ) ||
        (attempt.status != null ? `HTTP ${attempt.status}` : t('没有保存调用明细')),
    }
  }
  const entries = candidates.map((candidate): ExecAccount => {
    const attempt = [...attempts].reverse().find(item => execAttemptMatches(candidate, item))
    if (attempt) return fromAttempt(attempt, candidate)
    const current = carrier.carrying && Boolean(candidate.id && candidate.id === (row.accountId || row.route?.picked))
    return {
      key: candidate.candidateId || `${candidate.memberId || ''}:${candidate.id}`,
      name: candidate.name || candidate.id || t('账号未记录'),
      provider: candidate.providerLabel || candidate.provider,
      model: candidate.model,
      current,
      label: current ? (isTraceRunning(row) ? t('当前承载') : t('最终承载')) : candidate.kind === 'skipped' ? t('已跳过') : t('未调用'),
      tone: current ? 'accent' : 'muted',
      reason: current
        ? carrier.reason
        : candidate.kind === 'skipped'
          ? errorText(candidate.reason) || t('当时被候选过滤规则跳过')
          : errorText(candidate.reason) || t('候选队列中未被调用'),
    }
  })
  const candidateKeys = new Set(entries.map(item => item.key))
  const missing = attempts
    .filter(attempt => !candidates.some(candidate => execAttemptMatches(candidate, attempt)))
    .map(attempt => ({ ...fromAttempt(attempt), key: `attempt:${attempt.index}:${attempt.accountId || ''}` }))
  void candidateKeys
  return [...entries, ...missing]
}

function lastAttemptMatchesCarrier(attempts: TraceAttempt[], attempt: TraceAttempt, row: ReplayRow): boolean {
  const last = execLastAttempt(row, attempts)
  return last ? last.index === attempt.index : false
}

export function execScopeLabel(row: ReplayRow): string {
  const snapshot = row.route?.configSnapshot
  if (snapshot?.groupId) return `${t('自定义路由组')} · ${snapshot.groupName || snapshot.scope}`
  const scope = snapshot?.scope ?? row.route?.scope
  return scope == null ? t('未记录') : scope ? `${t('模型独立配置')} · ${scope}` : t('继承全局配置')
}

export function requestSummary(row: ReplayRow): string {
  const switches = Math.max(0, (row.attempts || 1) - 1)
  if (isTraceRunning(row)) return t('请求仍在处理中，当前阶段：{phase}', { phase: tracePhase(row.phase) })
  if (!isTraceSuccess(row)) return errorText(row.error, 180) || t('请求未成功完成')
  if (row.route?.parallel?.enabled) {
    const info = row.route.parallel
    return t('并发发出 {started} 路，{account} 率先响应胜出（取消 {cancelled} 路，失败 {failed} 路）', {
      started: info.attemptsStarted ?? row.attempts ?? 1,
      account: info.winnerAccount || row.accountName || row.providerLabel || row.provider || '—',
      cancelled: info.cancelledCount ?? 0,
      failed: info.failedCount ?? 0,
    })
  }
  if (switches) return t('经过 {n} 次切换后成功，最终承载：{account}', { n: switches, account: row.accountName || row.providerLabel || '—' })
  if (row.route?.stickyHit) return t('命中会话粘性，沿用原账号完成请求')
  return t('请求成功完成，未发生账号切换')
}

export function stateLabel(state?: string): string {
  return state === 'usable'
    ? t('可用')
    : state === 'cooldown'
      ? t('冷却中')
      : state === 'concurrency'
        ? t('并发已满')
        : state === 'rate-limit'
          ? t('速率已满')
          : state === 'disabled'
            ? t('已禁用')
            : state === 'no-credentials'
              ? t('无凭证')
              : state === 'limiter'
                ? t('限制器跳过')
                : state === 'excluded'
                  ? t('未参与')
                  : state === 'tried'
                    ? t('已尝试')
                    : t('未就绪')
}
