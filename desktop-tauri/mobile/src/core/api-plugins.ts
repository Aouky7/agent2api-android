import { apiCall } from './client'
import type { TaskPlugin, TaskPluginsPayload } from '../../../ui-shared/task-plugins-types'
import type {
  ScriptOperation,
  ScriptPackage,
  ScriptPluginsState,
  ScriptRecommendation,
  ScriptUpdate,
  ScriptUpdatesState,
} from '../../../ui-shared/plugins'

/* ─── 插件系统（与 Web 管理面板同一套 /api/plugins* 接口） ─────────── */

export type PluginPackSource = {
  kind?: string
  repository?: string
  source_id?: string
  source_name?: string
  catalog_url?: string
}

export type PluginLoadStatus = {
  phase?: string
  error?: string | null
  previousError?: string | null
  updatedAt?: number
}

export type PluginProvider = {
  id?: string
  label?: string
  enabled?: boolean
  loaded?: boolean
  overridden_by?: string | null
}

export type PluginPack = {
  id: string
  name?: string
  description?: string | null
  version?: string
  enabled?: boolean
  signed?: boolean
  installedAt?: number
  entryPresent?: boolean
  homepage?: string | null
  icon?: string | null
  source?: PluginPackSource | null
  wasmOrigins?: string[]
  wasmRequires?: string[]
  providers?: PluginProvider[]
  startup?: PluginLoadStatus | null
  unavailableReason?: string | null
  compatibilityError?: string | null
  supportState?: string
  updateRequired?: boolean
  requiredVersion?: string | null
}

export type PluginUpdate = {
  id: string
  available?: boolean
  current?: string
  latest?: string | null
  notes?: string | null
  page?: string | null
  reason?: string | null
  error?: boolean
  checked?: boolean
  checkedAt?: number
  sourceKind?: 'official' | 'community_wasm' | 'custom_source'
  sourceId?: string | null
  sourceName?: string | null
}

export type PluginOperation = {
  id: string
  operationId?: string
  action?: string
  stage?: string
  active?: boolean
  done?: boolean
  received?: number
  total?: number
  percent?: number | null
  version?: string
  error?: string | null
  hostError?: string | null
  updatedAt?: number
  result?: { pack?: PluginPack; installNotice?: string | null; hostError?: string | null } | null
}

export type PluginHostState = {
  running?: boolean
  ready?: boolean
  providers?: string[]
  crashes?: number
  disabled?: boolean
  lastError?: string | null
}

export type PluginStoreItem = {
  id: string
  name?: string
  description?: string | null
  version?: string | null
  category?: string
  sourceKind?: 'official' | 'community_wasm' | 'custom_source'
  sourceId?: string | null
  sourceName?: string | null
  icon?: string | null
  homepage?: string | null
  page?: string | null
  repository?: string | null
  notes?: string | null
  origins?: string[]
  requires?: string[]
  requireSigned?: boolean
  downloads?: number | null
  stars?: number | null
  publishedAt?: string | null
  platforms?: Array<{ target?: string; size?: number; url?: string; current?: boolean }>
  error?: boolean
  reason?: string | null
  providers?: Array<{ id?: string; label?: string }>
}

export type PluginSourceState = {
  id: string
  name?: string
  url?: string
  enabled?: boolean
  checked?: boolean
  checkedAt?: number
  error?: boolean
  reason?: string | null
  plugins?: PluginStoreItem[]
}

export type PluginCatalogState = {
  plugins?: PluginStoreItem[]
  checked?: boolean
  checking?: boolean
  checkedAt?: number
  error?: boolean
  reason?: string | null
  stale?: boolean
}

export type PluginsInstalledPayload = {
  scope?: string
  packs?: PluginPack[]
  updates?: PluginUpdate[]
  host?: PluginHostState | null
  startup?: PluginStartupSnapshot | null
  target?: string
  maxPackBytes?: number
  supportsPackPreview?: boolean
  pluginsDir?: string
  providerStoreCounts?: {
    total?: number
    agent2apiTotal?: number
    agent2apiOfficial?: number
    agent2apiCommunity?: number
    magpieTotal?: number
    magpieOfficial?: number
    magpieRecommended?: number
    magpieCommunity?: number
    customTotal?: number
  }
  unpublishedStoreCount?: number
  taskUpdateCount?: number
  collectorUpdateCount?: number
  operations?: PluginOperation[]
  scripts?: ScriptPluginsState
  capacity?: { limit?: number; used?: number; [key: string]: unknown }
}

export type PluginsStorePayload = {
  scope?: string
  catalog?: PluginCatalogState | null
  communityWasmCatalog?: {
    enabled?: boolean
    available?: boolean
    checked?: boolean
    error?: boolean
    reason?: string | null
    plugins?: PluginStoreItem[]
  } | null
  customSources?: PluginSourceState[]
  scripts?: {
    recommendations?: ScriptRecommendation[]
    catalog?: {
      checking?: boolean
      marketCheckedAt?: number
      marketError?: string | null
      githubError?: string | null
      marketRetryAt?: number
      githubRetryAt?: number
    } | null
  }
}

export type PluginStartupSnapshot = {
  pending?: boolean
  booting?: boolean
  error?: string | null
  packs?: Array<{ id: string; name?: string; script?: boolean; startup?: PluginLoadStatus }>
  providers?: Record<string, { id?: string; label?: string; packId?: string; available?: boolean }>
}

export type PluginProgressPayload = {
  operations?: PluginOperation[]
  maxPackBytes?: number
}

export type PluginPackPreview = {
  id: string
  name: string
  version: string
  description?: string | null
  signed?: boolean
  sha256?: string
  previousVersion?: string | null
  enabled?: boolean
  kind?: 'provider' | 'task_script' | 'local_collector'
  origins?: string[]
  requires?: string[]
  domains?: string[]
  declaresNotify?: boolean
  allowedRoots?: Array<{ label?: string; rel?: string }>
}

export type PluginMutation = {
  packs?: PluginPack[]
  host?: PluginHostState | null
  pack?: PluginPack
  installNotice?: string | null
  hostError?: string | null
}

export type PluginInstallResult =
  | { operation?: PluginOperation; kind?: string }
  | { kind: 'task_script'; taskPlugin?: { id?: string; name?: string; version?: string } }
  | { kind: 'local_collector'; collectorPack?: { id?: string; collectorId?: string; name?: string; version?: string } }

export type PluginSettings = {
  channelMode?: 'follow' | 'custom'
  checkMode?: 'follow' | 'custom'
  autoCheck?: boolean
  interval?: number
  stable?: boolean
  beta?: boolean
  autoUpdate?: boolean
}

export type AccountOriginPermission = {
  pack: string
  provider: string
  available?: boolean
  authorized?: boolean
  grantPresent?: boolean
  callerDigest?: string
  declarationDigest?: string
  basePath?: string
  hostSuffix?: string
  routes?: Array<{ method?: string; path?: string }>
}

export type PluginPermissionsPayload = {
  accountOrigins?: AccountOriginPermission[]
  managedTasks?: unknown[]
  saved?: boolean
}

export type CollectorPack = {
  id: string
  packId?: string
  name?: string
  description?: string | null
  version?: string
  signed?: boolean
  enabled?: boolean
  detected?: boolean
  source?: PluginPackSource | null
  sourceInfo?: PluginPackSource | null
  homepage?: string | null
  iconUrl?: string
  pathHint?: string | null
  pathNote?: string | null
  requests?: number
  allowedRoots?: unknown[]
  customPaths?: string[]
}

export type CollectorsPayload = {
  enabled?: boolean
  packs?: CollectorPack[]
  store?: PluginStoreItem[]
  updates?: PluginUpdate[]
  updatableCount?: number
}

export type ThirdPartyPrepareResult = {
  token?: string
  pack?: {
    id?: string
    name?: string
    version?: string
    sha256?: string
    description?: string | null
    signed?: boolean
    origins?: string[]
    requires?: string[]
    previousVersion?: string | null
  }
  kind?: string
  error?: string
}

export type ThirdPartyConfirmResult = {
  kind?: string
  operation?: PluginOperation
  taskPlugin?: { id?: string; name?: string; version?: string }
  collectorPack?: { id?: string; collectorId?: string; name?: string; version?: string }
}

/* ─── 读取 ─────────────────────────────────────────────────── */

export function fetchPluginsInstalled(signal?: AbortSignal): Promise<PluginsInstalledPayload> {
  return apiCall<PluginsInstalledPayload>('/api/plugins?scope=installed&icons=url', { signal })
}

export function fetchPluginsStore(signal?: AbortSignal): Promise<PluginsStorePayload> {
  return apiCall<PluginsStorePayload>('/api/plugins?scope=store&icons=url', { signal })
}

export function fetchPluginProgress(signal?: AbortSignal): Promise<PluginProgressPayload> {
  return apiCall<PluginProgressPayload>('/api/plugins/progress', { signal })
}

export function fetchPluginStartup(signal?: AbortSignal): Promise<PluginStartupSnapshot> {
  return apiCall<PluginStartupSnapshot>('/api/plugins/startup', { signal })
}

export function checkPluginUpdates(signal?: AbortSignal): Promise<{ updates?: PluginUpdate[]; error?: boolean; reason?: string | null }> {
  return apiCall('/api/plugins/update', { signal })
}

export function fetchPluginSettings(signal?: AbortSignal): Promise<PluginSettings> {
  return apiCall<PluginSettings>('/api/plugins/settings', { signal })
}

export function savePluginSettings(patch: Partial<PluginSettings>): Promise<PluginSettings> {
  return apiCall<PluginSettings>('/api/plugins/settings', { method: 'PATCH', body: patch })
}

export function fetchPluginPermissions(pack: string, signal?: AbortSignal): Promise<PluginPermissionsPayload> {
  return apiCall<PluginPermissionsPayload>(`/api/plugins/permissions?pack=${encodeURIComponent(pack)}`, { signal })
}

export function savePluginPermissions(patch: {
  pack: string
  provider: string
  callerDigest: string
  declarationDigest: string
  authorized: boolean
  confirmed: boolean
}): Promise<PluginPermissionsPayload> {
  return apiCall<PluginPermissionsPayload>('/api/plugins/permissions', { method: 'PATCH', body: patch })
}

/* ─── 安装 / 更新 / 启停 / 卸载 ───────────────────────────── */

/** 上传前预览：网关解析 zip，返回包信息（不安装）。 */
export function previewPluginPack(packB64: string): Promise<{ preview: PluginPackPreview }> {
  return apiCall<{ preview: PluginPackPreview }>('/api/plugins/install?preview=true', {
    method: 'POST',
    body: { packB64 },
  })
}

export function installPluginPack(
  packB64: string,
  expected: { id: string; version: string; sha256: string },
): Promise<PluginInstallResult> {
  const params = new URLSearchParams({
    background: 'true',
    expected_id: expected.id,
    expected_version: expected.version,
    expected_sha256: expected.sha256,
  })
  return apiCall<PluginInstallResult>(`/api/plugins/install?${params.toString()}`, {
    method: 'POST',
    body: { packB64 },
  })
}

export function installPluginFromRelease(id: string): Promise<{ operation?: PluginOperation }> {
  return apiCall<{ operation?: PluginOperation }>('/api/plugins/install-from-release', {
    method: 'POST',
    body: { id },
  })
}

export function updatePlugin(id: string): Promise<{ operation?: PluginOperation }> {
  return apiCall<{ operation?: PluginOperation }>('/api/plugins/update', {
    method: 'POST',
    body: { id },
  })
}

export function uninstallPlugin(id: string): Promise<PluginMutation> {
  return apiCall<PluginMutation>('/api/plugins/uninstall', { method: 'POST', body: { id } })
}

export function setPluginEnabled(id: string, enabled: boolean): Promise<PluginMutation> {
  return apiCall<PluginMutation>('/api/plugins/enable', { method: 'POST', body: { id, enabled } })
}

export function reloadPlugin(id: string): Promise<PluginMutation> {
  return apiCall<PluginMutation>('/api/plugins/reload', { method: 'POST', body: { id } })
}

export function setPluginProviderEnabled(id: string, provider: string, enabled: boolean): Promise<PluginMutation> {
  return apiCall<PluginMutation>('/api/plugins/provider', { method: 'POST', body: { id, provider, enabled } })
}

/* ─── 第三方源 / 远程安装 ─────────────────────────────────── */

export function fetchPluginSources(signal?: AbortSignal): Promise<{ sources?: PluginSourceState[] }> {
  return apiCall('/api/plugins/sources', { signal })
}

export function addPluginSource(name: string, url: string): Promise<{ refreshError?: string | null }> {
  return apiCall('/api/plugins/sources', { method: 'POST', body: { name, url } })
}

export function refreshPluginSources(): Promise<unknown> {
  return apiCall('/api/plugins/sources/refresh', { method: 'POST', body: {} })
}

export function prepareThirdParty(
  input:
    | { sourceKind: 'github_repo'; repository: string }
    | { sourceKind: 'community_wasm'; id: string; category?: string }
    | { sourceKind: 'custom_source'; id: string; sourceId: string; category?: string },
): Promise<ThirdPartyPrepareResult> {
  return apiCall<ThirdPartyPrepareResult>('/api/plugins/third-party/prepare', { method: 'POST', body: input })
}

export function confirmThirdParty(token: string, sha256: string): Promise<ThirdPartyConfirmResult> {
  return apiCall<ThirdPartyConfirmResult>('/api/plugins/third-party/confirm', {
    method: 'POST',
    body: { token, sha256 },
  })
}

/* ─── Magpie 脚本插件 ────────────────────────────────────── */

export type ScriptInstallInput = {
  id?: string
  name: string
  source: string
  version?: string
}

/** 安装 / 更新 Magpie 脚本插件（与 Web 面板同一接口）。 */
export function installScriptPlugin(input: ScriptInstallInput): Promise<{ operation?: ScriptOperation }> {
  return apiCall<{ operation?: ScriptOperation }>('/api/plugins/scripts/install', {
    method: 'POST',
    body: {
      id: input.id,
      name: input.name,
      source: input.source,
      version: input.version || '',
      trusted: true,
      checkinAllowed: true,
    },
  })
}

/** 启停 / 重载 / 卸载 / 单个提供商启停。 */
export function changeScriptPlugin(input: {
  id: string
  action: 'enable' | 'reload' | 'remove' | 'provider'
  enabled?: boolean
  provider?: string
}): Promise<{ operation?: ScriptOperation }> {
  return apiCall<{ operation?: ScriptOperation }>('/api/plugins/scripts/change', {
    method: 'POST',
    body: input,
  })
}

export function checkScriptUpdates(signal?: AbortSignal): Promise<ScriptUpdatesState> {
  return apiCall<ScriptUpdatesState>('/api/plugins/scripts/check', { signal })
}

export function refreshScriptCatalog(): Promise<unknown> {
  return apiCall('/api/plugins/scripts/catalog/refresh', { method: 'POST', body: {} })
}

/** 强制刷新全部插件源（Agent2API 官方/社区/自定义源与 Magpie 目录）。 */
export function refreshPluginRelease(signal?: AbortSignal): Promise<unknown> {
  return apiCall('/api/plugins/release', { signal })
}

export type { ScriptOperation, ScriptPackage, ScriptPluginsState, ScriptRecommendation, ScriptUpdate, ScriptUpdatesState }

/* ─── 定时任务插件 ────────────────────────────────────────── */

export function installTaskPluginFromStore(id: string): Promise<{ plugin?: TaskPlugin }> {
  return apiCall<{ plugin?: TaskPlugin }>('/api/task-plugins/install-store', { method: 'POST', body: { id } })
}

export function patchTaskPlugin(
  id: string,
  patch: { enabled?: boolean; notifyAllowed?: boolean; captchaAllowed?: boolean },
): Promise<{ plugin?: TaskPlugin }> {
  return apiCall<{ plugin?: TaskPlugin }>(`/api/task-plugins/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  })
}

export function deleteTaskPlugin(id: string): Promise<{ deleted?: string }> {
  return apiCall<{ deleted?: string }>(`/api/task-plugins/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function parseTaskScript(rawScript: string): Promise<{
  plugin?: { id?: string; name?: string; version?: string; description?: string; domains?: string[]; declaresNotify?: boolean }
}> {
  return apiCall('/api/task-plugins/parse', { method: 'POST', body: { rawScript } })
}

export function importTaskScript(rawScript: string): Promise<{ plugin?: TaskPlugin }> {
  return apiCall<{ plugin?: TaskPlugin }>('/api/task-plugins/import', { method: 'POST', body: { rawScript } })
}

export type { TaskPlugin, TaskPluginStoreItem, TaskPluginsPayload } from '../../../ui-shared/task-plugins-types'

/* ─── 用量采集插件 ────────────────────────────────────────── */

export function fetchCollectors(signal?: AbortSignal): Promise<CollectorsPayload> {
  return apiCall<CollectorsPayload>('/api/local-collectors', { signal })
}

export function installCollectorFromStore(id: string): Promise<{ collectorPack?: unknown }> {
  return apiCall('/api/local-collectors/install-store', { method: 'POST', body: { id } })
}

export function setCollectorEnabled(id: string, enabled: boolean): Promise<unknown> {
  return apiCall('/api/local-collectors/enable', { method: 'POST', body: { id, enabled } })
}

export function uninstallCollector(id: string): Promise<unknown> {
  return apiCall('/api/local-collectors/uninstall', { method: 'POST', body: { id } })
}
