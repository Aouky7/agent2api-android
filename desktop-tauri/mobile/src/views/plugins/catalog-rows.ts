import { t } from '../../core/i18n'
import type {
  CollectorPack,
  CollectorsPayload,
  PluginPack,
  PluginStoreItem,
  PluginUpdate,
  PluginsStorePayload,
  TaskPluginsPayload,
} from '../../core/api-plugins'
import type { TaskPluginStoreItem } from '../../../../ui-shared/task-plugins-types'
import type {
  ScriptPackage,
  ScriptPluginsState,
  ScriptRecommendation,
  ScriptUpdate,
} from '../../../../ui-shared/plugins'
import { scriptPublisher } from '../../../../ui-shared/plugins-filters'
import {
  isRecommendationInstalled,
  recommendedDescription,
  scriptPluginDescription,
  scriptPluginName,
  scriptSourceLabel,
} from '../../../../ui-shared/plugins-script-display'

export type CatalogKind = 'provider' | 'scheduled_task' | 'local_collector'
export type CatalogBucket =
  | 'agent2api_official'
  | 'agent2api_community'
  | 'custom'
  | 'magpie_official'
  | 'magpie_recommended'
  | 'magpie_community'
export type CatalogRowSource = 'wasm' | 'script' | 'task' | 'collector'
export type CatalogSort = 'default' | 'updated' | 'downloads' | 'stars' | 'name'
export type CatalogStatus = 'all' | 'installed' | 'missing' | 'updatable'
export type CatalogEcosystem = 'all' | 'agent2api' | 'magpie' | 'custom'
export type AgentTier = 'all' | 'official' | 'community'
export type MagpieTier = 'all' | 'official' | 'recommended' | 'community'

export type CatalogFilterState = {
  eco: CatalogEcosystem
  agentTier: AgentTier
  magpieTier: MagpieTier
  onlyTrusted: boolean
  installStatus: CatalogStatus
  sortBy: CatalogSort
  keyword: string
  kind?: CatalogKind | 'all'
}

export type CatalogRow = {
  key: string
  source: CatalogRowSource
  kind: CatalogKind
  bucket: CatalogBucket
  id: string
  name: string
  version: string
  description: string
  icon?: string | null
  downloads: number
  stars: number
  publishedAt: string | null
  providers: Array<{ id?: string; label?: string }>
  installed: boolean
  updatable: boolean
  error: boolean
  installable: boolean
  reason?: string | null
  searchText: string
  wasmPack?: PluginPack
  wasmStore?: PluginStoreItem
  scriptPack?: ScriptPackage
  scriptRec?: ScriptRecommendation
  scriptUpdate?: ScriptUpdate
  taskPlugin?: TaskPluginsPayload['plugins'][number]
  taskStore?: TaskPluginStoreItem
  collectorPack?: CollectorPack
  collectorStore?: PluginStoreItem
  update?: PluginUpdate | null
  sourceLabel: string
  categoryLabel: string
  homepage?: string | null
  repository?: string | null
  notes?: string | null
  page?: string | null
  origins?: string[]
  requires?: string[]
  requireSigned?: boolean
  prerelease?: boolean
}

export type CatalogCounts = {
  total: number
  installed: number
  updatable: number
  providers: number
  scheduled: number
  collectors: number
  store: number
  buckets: Record<CatalogBucket, number>
  agent2api: number
  agent2apiOfficial: number
  agent2apiCommunity: number
  magpie: number
  magpieOfficial: number
  magpieRecommended: number
  magpieCommunity: number
  custom: number
}

const collator = new Intl.Collator('zh-CN')

const BUCKET_ORDER: Record<CatalogBucket, number> = {
  agent2api_official: 0,
  agent2api_community: 1,
  custom: 2,
  magpie_official: 3,
  magpie_recommended: 4,
  magpie_community: 5,
}

function sourceBucket(kind?: string): CatalogBucket {
  switch (kind) {
    case 'community_wasm': return 'agent2api_community'
    case 'custom_source':
    case 'github_repo':
    case 'local': return 'custom'
    default: return 'agent2api_official'
  }
}

function sourceLabelFor(kind?: string, sourceName?: string | null): string {
  switch (kind) {
    case 'community_wasm': return t('Agent2API 社区')
    case 'custom_source': return sourceName ? t('自定义源 · {name}', { name: sourceName }) : t('自定义源')
    case 'github_repo': return t('GitHub 仓库')
    case 'local': return t('本地导入')
    default: return t('官方')
  }
}

function storeBucket(item: PluginStoreItem): CatalogBucket {
  return sourceBucket(item.sourceKind)
}

function storeSourceLabel(item: PluginStoreItem): string {
  return sourceLabelFor(item.sourceKind, item.sourceName)
}

function scriptBucket(item: ScriptPackage | ScriptRecommendation): CatalogBucket {
  const publisher = scriptPublisher(item)
  // scriptPublisher 已将 recommended 归一为 official（上游 v3.7.10 合并官方与推荐分类）
  if (publisher === 'official') return 'magpie_official'
  return 'magpie_community'
}

function categoryLabel(kind: CatalogKind): string {
  if (kind === 'scheduled_task') return t('定时任务插件')
  if (kind === 'local_collector') return t('用量采集插件')
  return t('提供商插件')
}

function number(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function summaryText(summary?: Record<string, string> | null): string {
  return summary ? Object.values(summary).filter(Boolean).join(' ') : ''
}

function searchText(parts: Array<string | null | undefined>): string {
  return parts.filter(Boolean).join(' ').toLocaleLowerCase()
}

export function publishedAtMs(value?: string | null): number {
  if (!value) return 0
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function wasmPackError(pack: PluginPack): boolean {
  const phase = pack.startup?.phase
  return Boolean(
    pack.updateRequired
    || pack.entryPresent === false
    || phase === 'failed'
    || phase === 'timeout'
    || phase === 'blocked'
    || phase === 'unsupported',
  )
}

function scriptPackError(pack: ScriptPackage): boolean {
  const phase = pack.startup?.phase
  return Boolean(
    pack.error
    || phase === 'failed'
    || phase === 'timeout'
    || phase === 'blocked'
    || phase === 'unsupported',
  )
}

function scanWasmStore(storeData: PluginsStorePayload | null): PluginStoreItem[] {
  if (!storeData) return []
  const official = (storeData.catalog?.plugins || [])
    .filter(item => item.category !== 'scheduled_task' && item.category !== 'local_collector')
    .map(item => ({ ...item, sourceKind: item.sourceKind || 'official' as const }))
  const community = (storeData.communityWasmCatalog?.enabled !== false
    ? storeData.communityWasmCatalog?.plugins || []
    : [])
    .filter(item => item.category !== 'scheduled_task' && item.category !== 'local_collector')
    .map(item => ({ ...item, sourceKind: 'community_wasm' as const }))
  const custom = (storeData.customSources || [])
    .filter(source => source.enabled !== false)
    .flatMap(source => (source.plugins || [])
      .filter(item => item.category !== 'scheduled_task' && item.category !== 'local_collector')
      .map(item => ({
        ...item,
        sourceKind: 'custom_source' as const,
        sourceId: item.sourceId || source.id,
        sourceName: item.sourceName || source.name,
      })))
  return [...official, ...community, ...custom]
}

function scanTaskStore(tasks: TaskPluginsPayload | null): TaskPluginStoreItem[] {
  return tasks?.store || []
}

function scanCollectorStore(collectors: CollectorsPayload | null): PluginStoreItem[] {
  return collectors?.store || []
}

function buildWasmPackRow(
  pack: PluginPack,
  update: PluginUpdate | undefined,
  storeById: Map<string, PluginStoreItem>,
): CatalogRow {
  const store = storeById.get(pack.id)
  const name = pack.name || pack.id
  const description = pack.description || store?.description || ''
  const bucket = sourceBucket(pack.source?.kind)
  const sourceLabel = sourceLabelFor(pack.source?.kind, pack.source?.source_name)
  return {
    key: `wasm-installed:${pack.id}`,
    source: 'wasm',
    kind: 'provider',
    bucket,
    id: pack.id,
    name,
    version: pack.version || '',
    description,
    icon: pack.icon,
    downloads: number(store?.downloads),
    stars: number(store?.stars),
    publishedAt: null,
    providers: (pack.providers || []).map(provider => ({ id: provider.id, label: provider.label })),
    installed: true,
    updatable: Boolean(update?.available),
    error: wasmPackError(pack),
    installable: true,
    searchText: searchText([
      pack.id,
      name,
      description,
      sourceLabel,
      store?.repository,
      ...(pack.providers || []).map(provider => `${provider.id} ${provider.label || ''}`),
    ]),
    wasmPack: pack,
    update: update || null,
    sourceLabel,
    categoryLabel: categoryLabel('provider'),
    homepage: pack.homepage || store?.homepage || null,
    repository: store?.repository || null,
    origins: pack.wasmOrigins,
    requires: pack.wasmRequires,
    requireSigned: store?.requireSigned,
  }
}

function buildWasmStoreRow(item: PluginStoreItem): CatalogRow {
  const bucket = storeBucket(item)
  const sourceLabel = storeSourceLabel(item)
  const name = item.name || item.id
  const description = item.description || ''
  const installable = Boolean(item.version) && item.error !== true
  return {
    key: `${bucket}:${item.sourceId || ''}:${item.id}`,
    source: 'wasm',
    kind: 'provider',
    bucket,
    id: item.id,
    name,
    version: item.version || '',
    description,
    icon: item.icon,
    downloads: number(item.downloads),
    stars: number(item.stars),
    publishedAt: item.publishedAt || null,
    providers: item.providers?.map(provider => ({ id: provider.id, label: provider.label })) || [],
    installed: false,
    updatable: false,
    error: item.error === true,
    installable,
    reason: item.reason || null,
    searchText: searchText([
      item.id,
      name,
      description,
      sourceLabel,
      item.repository,
      item.sourceName,
      ...(item.providers || []).map(provider => `${provider.id} ${provider.label || ''}`),
    ]),
    wasmStore: item,
    sourceLabel,
    categoryLabel: categoryLabel('provider'),
    homepage: item.homepage || null,
    repository: item.repository || null,
    notes: item.notes || null,
    page: item.page || null,
    origins: item.origins,
    requires: item.requires,
    requireSigned: item.requireSigned,
  }
}

function buildScriptInstalledRow(
  pack: ScriptPackage,
  recommendations: ScriptRecommendation[],
  update: ScriptUpdate | undefined,
): CatalogRow {
  const matched = recommendations.filter(item => isRecommendationInstalled(item, [pack]))
  const name = scriptPluginName(pack, matched, t)
  const description = scriptPluginDescription(pack, matched, t)
  const bucket = scriptBucket(pack)
  const sourceLabel = scriptSourceLabel(pack, t)
  const rec = matched[0]
  return {
    key: `script-installed:${pack.id}`,
    source: 'script',
    kind: 'provider',
    bucket,
    id: pack.id,
    name,
    version: pack.version || '',
    description,
    icon: pack.icon,
    downloads: number(pack.downloads ?? rec?.downloads),
    stars: number(pack.stars ?? rec?.stars),
    publishedAt: null,
    providers: (pack.providers || []).map(provider => ({ id: provider.id, label: provider.label })),
    installed: true,
    updatable: Boolean(update?.available),
    error: scriptPackError(pack),
    installable: true,
    searchText: searchText([
      pack.id,
      pack.name,
      name,
      description,
      pack.repository,
      pack.source?.kind === 'github' ? pack.source.repository : '',
      sourceLabel,
      summaryText(pack.summary),
      summaryText(rec?.summary),
      ...(pack.providers || []).map(provider => `${provider.id} ${provider.label || ''}`),
    ]),
    scriptPack: pack,
    scriptRec: rec,
    scriptUpdate: update,
    sourceLabel,
    categoryLabel: categoryLabel('provider'),
    homepage: pack.repositoryUrl || (pack.repository ? `https://github.com/${pack.repository}` : null),
    repository: pack.repository || null,
  }
}

function buildScriptStoreRow(item: ScriptRecommendation): CatalogRow {
  const bucket = scriptBucket(item)
  const sourceLabel = scriptSourceLabel(item, t)
  const name = item.label ? t(item.label) : item.name
  const description = recommendedDescription(item, t)
  const installable = item.installable !== false
  return {
    key: `script:${item.name}:${item.source || ''}`,
    source: 'script',
    kind: 'provider',
    bucket,
    id: item.name,
    name,
    version: item.version || '',
    description,
    icon: item.icon,
    downloads: number(item.downloads),
    stars: number(item.stars),
    publishedAt: null,
    providers: item.providers.map(provider => ({ id: provider, label: provider })),
    installed: false,
    updatable: false,
    error: !installable,
    installable,
    reason: item.unavailableReason || null,
    searchText: searchText([
      item.name,
      item.source,
      item.label,
      description,
      sourceLabel,
      item.repository,
      summaryText(item.summary),
      ...item.providers,
    ]),
    scriptRec: item,
    sourceLabel,
    categoryLabel: categoryLabel('provider'),
    homepage: item.repositoryUrl || (item.repository ? `https://github.com/${item.repository}` : null),
    repository: item.repository || null,
  }
}

function buildTaskInstalledRow(
  plugin: TaskPluginsPayload['plugins'][number],
  updatable: boolean,
): CatalogRow {
  const sourceKind = plugin.sourceInfo?.kind || (plugin.source === 'local' ? 'local' : 'official')
  const bucket = sourceBucket(sourceKind)
  const sourceLabel = sourceLabelFor(plugin.sourceInfo?.kind, plugin.sourceInfo?.kind === 'custom_source' ? plugin.sourceInfo.source_name : null)
  return {
    key: `task-installed:${plugin.id}`,
    source: 'task',
    kind: 'scheduled_task',
    bucket,
    id: plugin.id,
    name: plugin.name || plugin.id,
    version: plugin.version || '',
    description: plugin.description || '',
    icon: plugin.icon,
    downloads: 0,
    stars: 0,
    publishedAt: null,
    providers: [],
    installed: true,
    updatable,
    error: false,
    installable: true,
    searchText: searchText([
      plugin.id,
      plugin.name,
      plugin.description,
      sourceLabel,
      plugin.defaultCron,
    ]),
    taskPlugin: plugin,
    sourceLabel,
    categoryLabel: categoryLabel('scheduled_task'),
  }
}

function buildTaskStoreRow(item: TaskPluginStoreItem): CatalogRow {
  const bucket = sourceBucket(item.sourceKind)
  const sourceLabel = sourceLabelFor(item.sourceKind, item.sourceName)
  const installable = item.upgradeAppRequired !== true
    && item.hostCompatible !== false
    && !item.installed
  return {
    key: `task-store:${item.sourceId || ''}:${item.id}`,
    source: 'task',
    kind: 'scheduled_task',
    bucket,
    id: item.id,
    name: item.name || item.id,
    version: item.version || '',
    description: item.description || '',
    icon: item.icon,
    downloads: number(item.downloads),
    stars: number(item.stars),
    publishedAt: item.publishedAt || null,
    providers: [],
    installed: false,
    updatable: false,
    error: item.upgradeAppRequired === true || item.hostCompatible === false,
    installable,
    reason: item.compatibilityReason || null,
    searchText: searchText([
      item.id,
      item.name,
      item.description,
      sourceLabel,
      item.repository,
      item.sourceName,
    ]),
    taskStore: item,
    sourceLabel,
    categoryLabel: categoryLabel('scheduled_task'),
    homepage: item.homepage || null,
    repository: item.repository || null,
    notes: item.notes || null,
    page: item.page || null,
    requireSigned: item.requireSigned,
    prerelease: item.prerelease,
  }
}

function buildCollectorInstalledRow(pack: CollectorPack, updatable: boolean): CatalogRow {
  const source = pack.sourceInfo || pack.source
  const bucket = sourceBucket(source?.kind)
  const sourceLabel = sourceLabelFor(source?.kind, source?.source_name)
  return {
    key: `collector-installed:${pack.id}`,
    source: 'collector',
    kind: 'local_collector',
    bucket,
    id: pack.id,
    name: pack.name || pack.id,
    version: pack.version || '',
    description: pack.description || '',
    icon: pack.iconUrl,
    downloads: 0,
    stars: 0,
    publishedAt: null,
    providers: [],
    installed: true,
    updatable,
    error: false,
    installable: true,
    searchText: searchText([
      pack.id,
      pack.name,
      pack.description,
      sourceLabel,
    ]),
    collectorPack: pack,
    sourceLabel,
    categoryLabel: categoryLabel('local_collector'),
    homepage: pack.homepage || null,
  }
}

function buildCollectorStoreRow(item: PluginStoreItem, updatable: boolean): CatalogRow {
  const bucket = storeBucket(item)
  const sourceLabel = storeSourceLabel(item)
  const installable = Boolean(item.version) && item.error !== true
  return {
    key: `collector-store:${item.sourceId || ''}:${item.id}`,
    source: 'collector',
    kind: 'local_collector',
    bucket,
    id: item.id,
    name: item.name || item.id,
    version: item.version || '',
    description: item.description || '',
    icon: item.icon,
    downloads: number(item.downloads),
    stars: number(item.stars),
    publishedAt: item.publishedAt || null,
    providers: [],
    installed: false,
    updatable: false,
    error: item.error === true,
    installable,
    reason: item.reason || null,
    searchText: searchText([
      item.id,
      item.name,
      item.description,
      sourceLabel,
      item.repository,
      item.sourceName,
    ]),
    collectorStore: item,
    sourceLabel,
    categoryLabel: categoryLabel('local_collector'),
    homepage: item.homepage || null,
    repository: item.repository || null,
    notes: item.notes || null,
    page: item.page || null,
    requireSigned: item.requireSigned,
  }
}

export function buildCatalogRows({
  packs,
  updates,
  storeData,
  scripts,
  tasks,
  collectors,
}: {
  packs: PluginPack[]
  updates: PluginUpdate[]
  storeData: PluginsStorePayload | null
  scripts: ScriptPluginsState | undefined
  tasks: TaskPluginsPayload | null
  collectors: CollectorsPayload | null
}): CatalogRow[] {
  const installedIds = new Set(packs.map(pack => pack.id))
  const installedTaskIds = new Set((tasks?.plugins || []).map(plugin => plugin.id))
  const installedCollectorIds = new Set((collectors?.packs || []).map(pack => pack.packId || pack.id))
  const scriptPackages = scripts?.packages || []
  const recommendations = storeData?.scripts?.recommendations || []
  const updateById = new Map(updates.map(update => [update.id, update]))
  const scriptUpdateById = new Map(
    (scripts?.updates?.updates || [])
      .filter(update => update.available === true)
      .map(update => [update.id, update]),
  )
  const taskUpdateIds = new Set((tasks?.updates || []).map(update => update.id))
  const collectorUpdateIds = new Set((collectors?.updates || []).map(update => update.id))

  const wasmStore = scanWasmStore(storeData)
  const storeById = new Map<string, PluginStoreItem>()
  for (const item of wasmStore) if (!storeById.has(item.id)) storeById.set(item.id, item)

  const rows: CatalogRow[] = []

  for (const pack of packs) rows.push(buildWasmPackRow(pack, updateById.get(pack.id), storeById))
  for (const pack of scriptPackages) {
    rows.push(buildScriptInstalledRow(pack, recommendations, scriptUpdateById.get(pack.id)))
  }
  for (const plugin of tasks?.plugins || []) {
    rows.push(buildTaskInstalledRow(plugin, taskUpdateIds.has(plugin.id)))
  }
  for (const pack of collectors?.packs || []) {
    rows.push(buildCollectorInstalledRow(pack, collectorUpdateIds.has(pack.packId || pack.id)))
  }

  for (const item of wasmStore) {
    if (!item.version || installedIds.has(item.id)) continue
    rows.push(buildWasmStoreRow(item))
  }
  for (const item of recommendations) {
    if (item.kind && item.kind !== 'provider') continue
    if (!item.providerVerified && item.providers.length === 0) continue
    if (isRecommendationInstalled(item, scriptPackages)) continue
    rows.push(buildScriptStoreRow(item))
  }
  for (const item of scanTaskStore(tasks)) {
    if (item.installed || installedTaskIds.has(item.id)) continue
    rows.push(buildTaskStoreRow(item))
  }
  for (const item of scanCollectorStore(collectors)) {
    if (installedCollectorIds.has(item.id)) continue
    rows.push(buildCollectorStoreRow(item, collectorUpdateIds.has(item.id)))
  }

  return rows
}

export function countRows(rows: CatalogRow[]): CatalogCounts {
  const buckets: Record<CatalogBucket, number> = {
    agent2api_official: 0,
    agent2api_community: 0,
    custom: 0,
    magpie_official: 0,
    magpie_recommended: 0,
    magpie_community: 0,
  }
  let installed = 0
  let updatable = 0
  let providers = 0
  let scheduled = 0
  let collectors = 0
  let store = 0
  for (const row of rows) {
    buckets[row.bucket] += 1
    if (row.installed) installed += 1
    else store += 1
    if (row.installed && row.updatable) updatable += 1
    if (row.kind === 'provider') providers += 1
    else if (row.kind === 'scheduled_task') scheduled += 1
    else collectors += 1
  }
  const agent2apiOfficial = buckets.agent2api_official
  const agent2apiCommunity = buckets.agent2api_community
  const magpieOfficial = buckets.magpie_official
  const magpieRecommended = buckets.magpie_recommended
  const magpieCommunity = buckets.magpie_community
  return {
    total: rows.length,
    installed,
    updatable,
    providers,
    scheduled,
    collectors,
    store,
    buckets,
    agent2api: agent2apiOfficial + agent2apiCommunity,
    agent2apiOfficial,
    agent2apiCommunity,
    magpie: magpieOfficial + magpieRecommended + magpieCommunity,
    magpieOfficial,
    magpieRecommended,
    magpieCommunity,
    custom: buckets.custom,
  }
}

export function sortCatalogRows(rows: CatalogRow[], sortBy: CatalogSort): CatalogRow[] {
  const list = [...rows]
  if (sortBy === 'updated') {
    return list.sort((a, b) =>
      publishedAtMs(b.publishedAt) - publishedAtMs(a.publishedAt)
      || b.downloads - a.downloads
      || b.stars - a.stars
      || Number(b.installed) - Number(a.installed)
      || collator.compare(a.name, b.name))
  }
  if (sortBy === 'name') return list.sort((a, b) => collator.compare(a.name, b.name))
  if (sortBy === 'downloads') {
    return list.sort((a, b) =>
      b.downloads - a.downloads
      || b.stars - a.stars
      || Number(b.installed) - Number(a.installed)
      || collator.compare(a.name, b.name))
  }
  if (sortBy === 'stars') {
    return list.sort((a, b) =>
      b.stars - a.stars
      || Number(b.installed) - Number(a.installed)
      || collator.compare(a.name, b.name))
  }
  return list.sort((a, b) =>
    Number(b.error) - Number(a.error)
    || Number(b.updatable) - Number(a.updatable)
    || Number(b.installed) - Number(a.installed)
    || BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket]
    || b.stars - a.stars)
}

function matchesFilter(row: CatalogRow, filter: CatalogFilterState): boolean {
  if (filter.kind && filter.kind !== 'all' && row.kind !== filter.kind) return false
  if (filter.eco === 'agent2api') {
    if (row.bucket !== 'agent2api_official' && row.bucket !== 'agent2api_community') return false
    if (filter.agentTier === 'official' && row.bucket !== 'agent2api_official') return false
    if (filter.agentTier === 'community' && row.bucket !== 'agent2api_community') return false
  } else if (filter.eco === 'magpie') {
    if (row.bucket !== 'magpie_official' && row.bucket !== 'magpie_recommended' && row.bucket !== 'magpie_community') return false
    if (filter.magpieTier === 'official' && row.bucket !== 'magpie_official') return false
    if (filter.magpieTier === 'recommended' && row.bucket !== 'magpie_recommended') return false
    if (filter.magpieTier === 'community' && row.bucket !== 'magpie_community') return false
  } else if (filter.eco === 'custom') {
    if (row.bucket !== 'custom') return false
  } else if (filter.onlyTrusted) {
    if (
      row.bucket !== 'agent2api_official'
      && row.bucket !== 'magpie_official'
      && row.bucket !== 'magpie_recommended'
    ) return false
  }
  if (filter.installStatus === 'installed' && !row.installed) return false
  if (filter.installStatus === 'missing' && row.installed) return false
  if (filter.installStatus === 'updatable' && !(row.installed && row.updatable)) return false
  return true
}

export function filterCatalogRows(rows: CatalogRow[], filter: CatalogFilterState): CatalogRow[] {
  const keyword = filter.keyword.trim().toLocaleLowerCase()
  const filtered = rows.filter(row => matchesFilter(row, filter) && (!keyword || row.searchText.includes(keyword)))
  return sortCatalogRows(filtered, filter.sortBy)
}

export function emptyCounts(): CatalogCounts {
  return countRows([])
}
